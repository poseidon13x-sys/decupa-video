# -*- coding: utf-8 -*-
"""F2.1 — transcrição de fala pela ElevenLabs Scribe v2 (nuvem).

Módulo isolado: ainda NÃO é chamado pelo pipeline. Quem integra é
``asr.py::transcrever_lote`` (cache por sha256, paralelismo, disjuntor, custo).

O que sai daqui tem o MESMO formato do ``transcript.json`` do WhisperX
(``{"segmentos": [{"start","end","text","words": [{"word","start","end",
"score"}]}]}``) mais campos aditivos: ``fonte``, ``modelo``,
``versao_conversor``, ``idioma``, ``idioma_prob``, ``dur_s``, ``sha256_audio``,
``transcription_id``, ``falantes[]``, ``eventos[]``; segmentos e palavras
ganham ``falante``. Eventos de áudio (risos, aplausos…) NUNCA entram em
``words`` nem no texto — ficam só em ``eventos``.

Contrato HTTP (conferido na doc em 25/09/2026):
  POST https://api.elevenlabs.io/v1/speech-to-text, cabeçalho ``xi-api-key``,
  multipart com ``model_id=scribe_v2``, ``language_code=pt`` (ISO-639-1; a
  resposta costuma devolver ``por``), ``diarize``, ``timestamps_granularity=
  word``, ``tag_audio_events``, ``no_verbatim=false`` (vícios preservados — quem
  decide cortar é a limpeza do DECUPA), ``temperature=0``, ``seed`` fixo e
  ``keyterms`` repetido. Apagar: DELETE /v1/speech-to-text/transcripts/{id}
  (retenção zero só existe no plano empresarial).

Uso de linha de comando:
  python brain/narrativa/asr_eleven.py --testar
      → RESUMO {"ok", "modelo", "latencia_ms", "motivo"} (custa ≈ US$ 0,0002)
  python brain/narrativa/asr_eleven.py --arquivo X.wav --saida X.transcript.json
      [--keyterms "Nome A,Nome B"] [--manter-na-eleven]

A chave NUNCA é impressa, gravada em arquivo ou posta em mensagem de erro.
"""
from __future__ import annotations

import argparse
import email.utils
import hashlib
import json
import math
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

_ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

try:
    from brain.util.ffmpeg import resolver_ffmpeg
except ImportError:  # brain/ como raiz do sys.path
    try:
        from util.ffmpeg import resolver_ffmpeg
    except ImportError:
        def resolver_ffmpeg():
            return "ffmpeg"


URL_BASE = "https://api.elevenlabs.io"
URL_TRANSCREVER = URL_BASE + "/v1/speech-to-text"
URL_APAGAR = URL_BASE + "/v1/speech-to-text/transcripts/%s"
MODELO = "scribe_v2"
FONTE = "eleven"
VERSAO_CONVERSOR = 1
SEED = 20260925
ENV_CHAVE = "ELEVENLABS_API_KEY"

PRECO_USD_HORA = 0.22
PRECO_KEYTERMS_USD_HORA = 0.05

VAO_NOVO_SEGMENTO_S = 1.0
VAO_MESMO_TURNO_S = 1.0
PALAVRAS_PARA_FECHAR_FRASE = 20
DUR_MIN_PALAVRA_S = 0.02
ESPERA_MAX_S = 120.0
_PONTUACAO_FINAL = re.compile(r"[.!?…]+[\"'»”)\]]*$")
_FALANTE_ELEVEN = re.compile(r"^speaker_(\d+)$", re.IGNORECASE)

# ganchos para teste (o teste troca por um relógio falso)
_dormir = time.sleep


# ─────────────────────────────── erros ────────────────────────────────

class ErroEleven(Exception):
    """Falha da Eleven com mensagem leiga.

    ``tipo``: chave | cota | arquivo | limite | servidor | rede | resposta |
    sem_chave | audio. ``recuperavel`` diz se vale cair para o WhisperX local
    (chave/cota recusadas também caem, mas o lote inteiro deve parar de tentar a
    nuvem — é o disjuntor de quem integra)."""

    def __init__(self, tipo, mensagem, status=None, codigo=None,
                 recuperavel=True, tentativas=1):
        super().__init__(mensagem)
        self.tipo = tipo
        self.mensagem = mensagem
        self.status = status
        self.codigo = codigo
        self.recuperavel = recuperavel
        self.tentativas = tentativas

    def como_dict(self):
        return {"tipo": self.tipo, "mensagem": self.mensagem,
                "status": self.status, "codigo": self.codigo,
                "tentativas": self.tentativas}


_MSG = {
    "chave": "A ElevenLabs recusou a chave (confira em Ajustes › Chaves se ela "
             "está certa e tem permissão de Speech-to-Text).",
    "cota": "Os créditos da ElevenLabs acabaram. Recarregue a conta ou "
            "transcreva no computador (WhisperX).",
    "arquivo": "A ElevenLabs não aceitou este arquivo de áudio.",
    "limite": "A ElevenLabs está recebendo pedidos demais agora; tentei de novo "
              "e não deu.",
    "servidor": "A ElevenLabs está com problema no servidor; tentei de novo e "
                "não deu.",
    "rede": "Não consegui falar com a ElevenLabs (internet ou tempo esgotado).",
    "resposta": "A ElevenLabs devolveu uma resposta que não entendi.",
    "sem_chave": "Falta a chave da ElevenLabs (Ajustes › Chaves).",
    "audio": "Não consegui preparar o áudio para enviar.",
}

_CODIGOS_COTA = ("quota_exceeded", "insufficient_credits", "payment_required",
                 "credits", "quota")


# ─────────────────────────────── chave ────────────────────────────────

def _ler_env_arquivo(caminho, nome):
    try:
        texto = pathlib.Path(caminho).read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None
    for linha in texto.splitlines():
        linha = linha.strip()
        if linha.startswith("export "):
            linha = linha[7:].strip()
        if not linha or linha.startswith("#") or "=" not in linha:
            continue
        k, v = linha.split("=", 1)
        if k.strip().lstrip("\ufeff") == nome:
            v = v.strip().strip('"').strip("'")
            return v or None
    return None


def obter_chave():
    """Chave da ElevenLabs ou None (o valor nunca é impresso).

    Usa ``brain.ia.chaves.ler`` (leitor comum: ambiente → ``.env`` da raiz, ou o
    ``.env`` apontado por ``DECUPAR_DOTENV``). Se o módulo comum não carregar,
    faz a mesma leitura aqui."""
    try:
        from brain.ia import chaves as _chaves
        ler = getattr(_chaves, "ler", None)
    except Exception:
        ler = None
    if callable(ler):
        try:
            v = ler(ENV_CHAVE)
        except Exception:
            v = None
        return v.strip() if isinstance(v, str) and v.strip() else None
    v = os.environ.get(ENV_CHAVE)
    if v and v.strip():
        return v.strip()
    alternativo = os.environ.get("DECUPAR_DOTENV")
    return _ler_env_arquivo(alternativo or (_ROOT / ".env"), ENV_CHAVE)


# ───────────────────────────── parâmetros ─────────────────────────────

def parametros(keyterms=None, *, idioma="pt", falantes=None, seed=SEED,
               diarizar=True, eventos=True):
    """Campos do formulário (ordem estável). ``keyterms`` vira campo repetido.

    Termos vazios, repetidos ou com ≥ 50 caracteres são descartados (limite da
    API); no máximo 1000."""
    p = {
        "model_id": MODELO,
        "language_code": idioma,
        "diarize": "true" if diarizar else "false",
        "timestamps_granularity": "word",
        "tag_audio_events": "true" if eventos else "false",
        "no_verbatim": "false",
        "temperature": "0",
        "seed": str(int(seed)),
    }
    if falantes:
        p["num_speakers"] = str(max(1, min(32, int(falantes))))
    termos = []
    vistos = set()
    for t in keyterms or []:
        t = " ".join(str(t).split())
        if not t or len(t) >= 50 or t.casefold() in vistos:
            continue
        vistos.add(t.casefold())
        termos.append(t)
        if len(termos) >= 1000:
            break
    if termos:
        p["keyterms"] = termos
    return p


def custo_usd(dur_s, keyterms=None):
    """US$ estimado: 0,22/h (+0,05/h quando houver keyterms)."""
    horas = max(0.0, float(dur_s or 0.0)) / 3600.0
    preco = PRECO_USD_HORA + (PRECO_KEYTERMS_USD_HORA if keyterms else 0.0)
    return round(horas * preco, 6)


# ───────────────────────────── multipart ──────────────────────────────

def _cabecalho_campo(fronteira, nome):
    return ("--%s\r\nContent-Disposition: form-data; name=\"%s\"\r\n\r\n"
            % (fronteira, nome)).encode("utf-8")


def montar_multipart(params, caminho_audio, *, fronteira=None, mime=None):
    """Devolve ``(fronteira, prefixo, sufixo, tamanho_total)``.

    O arquivo não é lido para a memória: o corpo é ``prefixo`` + bytes do
    arquivo + ``sufixo`` e vai em fluxo com ``Content-Length`` exato."""
    fronteira = fronteira or ("decupa" + uuid.uuid4().hex)
    partes = []
    for nome, valor in params.items():
        valores = valor if isinstance(valor, (list, tuple)) else [valor]
        for v in valores:
            partes.append(_cabecalho_campo(fronteira, nome))
            partes.append(str(v).encode("utf-8") + b"\r\n")
    nome_arq = os.path.basename(caminho_audio)
    if mime is None:
        mime = "audio/flac" if nome_arq.lower().endswith(".flac") else "audio/wav"
    partes.append(("--%s\r\nContent-Disposition: form-data; name=\"file\"; "
                   "filename=\"%s\"\r\nContent-Type: %s\r\n\r\n"
                   % (fronteira, nome_arq.replace('"', "_"), mime)).encode("utf-8"))
    prefixo = b"".join(partes)
    sufixo = ("\r\n--%s--\r\n" % fronteira).encode("utf-8")
    total = len(prefixo) + os.path.getsize(caminho_audio) + len(sufixo)
    return fronteira, prefixo, sufixo, total


def _corpo_em_fluxo(prefixo, caminho_audio, sufixo, bloco=1 << 16):
    yield prefixo
    with open(caminho_audio, "rb") as f:
        while True:
            b = f.read(bloco)
            if not b:
                break
            yield b
    yield sufixo


# ─────────────────────────────── áudio ────────────────────────────────

def sha256_arquivo(caminho, bloco=1 << 20):
    h = hashlib.sha256()
    with open(caminho, "rb") as f:
        while True:
            b = f.read(bloco)
            if not b:
                break
            h.update(b)
    return h.hexdigest()


def _ffmpeg(args, timeout=600):
    return subprocess.run(
        [resolver_ffmpeg(), "-hide_banner", "-loglevel", "error", "-nostdin", "-y"]
        + args,
        stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=timeout,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def _preparar_audio(caminho, pasta_tmp):
    """Converte para FLAC mono 16 kHz; se falhar, WAV (o próprio, se já for
    .wav, ou um convertido). Devolve ``(caminho_envio, formato)``."""
    flac = os.path.join(pasta_tmp, "audio.flac")
    try:
        r = _ffmpeg(["-i", caminho, "-vn", "-ac", "1", "-ar", "16000",
                     "-c:a", "flac", flac])
        if r.returncode == 0 and os.path.isfile(flac) and os.path.getsize(flac) > 0:
            return flac, "flac"
    except Exception:
        pass
    if caminho.lower().endswith(".wav"):
        return caminho, "wav"
    wav = os.path.join(pasta_tmp, "audio.wav")
    try:
        r = _ffmpeg(["-i", caminho, "-vn", "-ac", "1", "-ar", "16000",
                     "-c:a", "pcm_s16le", wav])
        if r.returncode == 0 and os.path.isfile(wav) and os.path.getsize(wav) > 0:
            return wav, "wav"
    except Exception:
        pass
    raise ErroEleven("audio", _MSG["audio"], recuperavel=True)


# ──────────────────────────────── HTTP ────────────────────────────────

def _abrir_padrao(req, timeout):
    return urllib.request.urlopen(req, timeout=timeout)


def _detalhe_erro(corpo):
    """(codigo, mensagem_da_api) do corpo de erro, sem nunca lançar."""
    try:
        j = json.loads(corpo.decode("utf-8", "replace") if isinstance(corpo, bytes) else corpo)
    except Exception:
        return "", ""
    d = j.get("detail") if isinstance(j, dict) else None
    if isinstance(d, dict):
        cod = str(d.get("code") or d.get("status") or d.get("type") or "")
        return cod, str(d.get("message") or "")
    if isinstance(d, list):
        return "validation_error", "; ".join(
            str(x.get("msg") or x) if isinstance(x, dict) else str(x) for x in d)[:300]
    if isinstance(d, str):
        return "", d[:300]
    return "", ""


def _retry_after(cabecalhos, padrao):
    v = None
    try:
        v = cabecalhos.get("Retry-After") if cabecalhos is not None else None
    except Exception:
        v = None
    if not v:
        return padrao
    v = str(v).strip()
    try:
        s = float(v)
    except ValueError:
        try:
            quando = email.utils.parsedate_to_datetime(v)
            s = quando.timestamp() - time.time()
        except Exception:
            return padrao
    return max(0.0, min(ESPERA_MAX_S, s))


def _classificar(status, codigo):
    cod = (codigo or "").lower()
    if status == 402 or any(c in cod for c in _CODIGOS_COTA):
        return "cota"
    if status in (401, 403):
        return "chave"
    if status in (400, 404, 413, 415, 422):
        return "arquivo"
    if status == 429:
        return "limite"
    if status and status >= 500:
        return "servidor"
    return "resposta"


def _sem_chave(texto, chave):
    """Garantia extra: a chave nunca vaza numa mensagem."""
    if chave and texto:
        texto = texto.replace(chave, "***")
    return texto


def _pedir(fazer_req, *, chave, abrir, timeout, tentativas):
    """Faz o pedido com a política de novas tentativas. Devolve
    ``(json, n_tentativas)`` ou lança ``ErroEleven``."""
    abrir = abrir or _abrir_padrao
    tentativas = max(1, int(tentativas))
    ultimo = None
    for n in range(1, tentativas + 1):
        req = fazer_req()
        espera = min(ESPERA_MAX_S, 2.0 * (2 ** (n - 1)))
        try:
            resp = abrir(req, timeout)
            try:
                corpo = resp.read()
            finally:
                fechar = getattr(resp, "close", None)
                if callable(fechar):
                    fechar()
            try:
                return json.loads(corpo.decode("utf-8") if isinstance(corpo, bytes) else corpo), n
            except Exception:
                raise ErroEleven("resposta", _MSG["resposta"], status=200,
                                 recuperavel=True, tentativas=n)
        except ErroEleven:
            raise
        except urllib.error.HTTPError as e:
            try:
                corpo = e.read() or b""
            except Exception:
                corpo = b""
            codigo, msg_api = _detalhe_erro(corpo)
            tipo = _classificar(e.code, codigo)
            msg = _MSG[tipo]
            if tipo == "arquivo" and msg_api:
                msg = "%s (%s)" % (msg, _sem_chave(msg_api, chave)[:200])
            ultimo = ErroEleven(tipo, msg, status=e.code, codigo=codigo or None,
                                recuperavel=tipo not in ("chave", "cota"),
                                tentativas=n)
            if tipo == "limite":
                espera = _retry_after(getattr(e, "headers", None), espera)
            elif tipo != "servidor":
                raise ultimo
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            ultimo = ErroEleven("rede", _MSG["rede"], codigo=type(e).__name__,
                                recuperavel=True, tentativas=n)
        if n < tentativas:
            _dormir(espera)
    raise ultimo


def transcrever_arquivo(caminho, *, chave, params, abrir=None, timeout=900,
                        tentativas=3):
    """Envia um arquivo de áudio para a Scribe v2 e devolve a resposta BRUTA.

    A resposta ganha a chave ``_decupa`` com o que o conversor precisa e a API
    não sabe: ``{arquivo, sha256_audio, formato_envio, bytes_enviados,
    latencia_ms, tentativas}``. Use ``para_transcript(bruto)`` e
    ``turnos(bruto)`` em seguida. Lança ``ErroEleven`` em falha."""
    if not chave:
        raise ErroEleven("sem_chave", _MSG["sem_chave"], recuperavel=True)
    caminho = str(caminho)
    sha = sha256_arquivo(caminho)
    t0 = time.time()
    with tempfile.TemporaryDirectory(prefix="decupa_eleven_") as tmp:
        envio, formato = _preparar_audio(caminho, tmp)
        fronteira, prefixo, sufixo, total = montar_multipart(params, envio)

        def fazer_req():
            return urllib.request.Request(
                URL_TRANSCREVER,
                data=_corpo_em_fluxo(prefixo, envio, sufixo),
                method="POST",
                headers={
                    "xi-api-key": chave,
                    "Accept": "application/json",
                    "Content-Type": "multipart/form-data; boundary=" + fronteira,
                    "Content-Length": str(total),
                    "User-Agent": "DECUPA-fala/2",
                })

        bruto, n = _pedir(fazer_req, chave=chave, abrir=abrir, timeout=timeout,
                          tentativas=tentativas)
    if not isinstance(bruto, dict):
        raise ErroEleven("resposta", _MSG["resposta"], recuperavel=True, tentativas=n)
    bruto["_decupa"] = {
        "arquivo": caminho,
        "sha256_audio": sha,
        "formato_envio": formato,
        "bytes_enviados": total,
        "latencia_ms": int(round((time.time() - t0) * 1000)),
        "tentativas": n,
    }
    return bruto


def apagar(transcription_id, *, chave=None, abrir=None, timeout=60):
    """Apaga a transcrição guardada na Eleven. Nunca lança; devolve bool
    (404 conta como apagada)."""
    if not transcription_id:
        return False
    chave = chave or obter_chave()
    if not chave:
        return False
    abrir = abrir or _abrir_padrao
    req = urllib.request.Request(
        URL_APAGAR % urllib.parse.quote(str(transcription_id), safe=""),
        method="DELETE", headers={"xi-api-key": chave, "Accept": "application/json"})
    try:
        resp = abrir(req, timeout)
        try:
            resp.read()
        except Exception:
            pass
        return True
    except urllib.error.HTTPError as e:
        return e.code == 404
    except Exception:
        return False


# ───────────────────────────── conversão ──────────────────────────────

def _num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _falante(speaker_id):
    """``speaker_0`` → ``SPEAKER_00`` (mesmo rótulo do pyannote)."""
    if speaker_id is None or speaker_id == "":
        return None
    m = _FALANTE_ELEVEN.match(str(speaker_id))
    if m:
        return "SPEAKER_%02d" % int(m.group(1))
    return str(speaker_id)


def _score(logprob):
    lp = _num(logprob)
    if lp is None:
        return 0.0
    try:
        s = math.exp(lp)
    except OverflowError:
        s = 1.0
    return round(min(1.0, max(0.0, s)), 3)


def _itens(bruto):
    """Lista de itens (word/spacing/audio_event) na ordem da API; junta os
    canais de uma resposta multicanal."""
    if isinstance(bruto.get("words"), list):
        return list(bruto["words"])
    itens = []
    for t in bruto.get("transcripts") or []:
        if isinstance(t, dict):
            itens.extend(t.get("words") or [])
    itens.sort(key=lambda w: _num(w.get("start")) or 0.0)
    return itens


def _sanear(itens):
    """Separa palavras e eventos e saneia os tempos das palavras: começos
    monotônicos, sem sobrepor a anterior, ``end ≥ start + 0,02``."""
    palavras, eventos = [], []
    ant_ini, ant_fim = 0.0, 0.0
    for w in itens:
        if not isinstance(w, dict):
            continue
        tipo = w.get("type") or "word"
        texto = str(w.get("text") or "").strip()
        if tipo == "spacing":
            continue
        ini, fim = _num(w.get("start")), _num(w.get("end"))
        if tipo == "audio_event":
            if texto:
                ini_e = max(0.0, ini if ini is not None else ant_fim)
                fim_e = max(ini_e, fim if fim is not None else ini_e)
                eventos.append({"texto": texto,
                                "tipo": texto.strip("()[] ").lower(),
                                "start": round(ini_e, 3), "end": round(fim_e, 3),
                                "falante": _falante(w.get("speaker_id"))})
            continue
        if not texto:
            continue
        if ini is None:
            ini = ant_fim
        ini = max(0.0, ini, ant_ini, ant_fim)
        if fim is None or fim < ini + DUR_MIN_PALAVRA_S:
            fim = ini + DUR_MIN_PALAVRA_S
        ini, fim = round(ini, 3), round(fim, 3)
        palavras.append({"word": texto, "start": ini, "end": fim,
                         "score": _score(w.get("logprob")),
                         "falante": _falante(w.get("speaker_id"))})
        ant_ini, ant_fim = ini, fim
    return palavras, eventos


def _segmentar(palavras):
    segmentos, atual = [], []
    for w in palavras:
        if atual:
            ult = atual[-1]
            novo = (w["falante"] != ult["falante"]
                    or w["start"] - ult["end"] >= VAO_NOVO_SEGMENTO_S - 1e-9
                    or (_PONTUACAO_FINAL.search(ult["word"])
                        and len(atual) >= PALAVRAS_PARA_FECHAR_FRASE))
            if novo:
                segmentos.append(atual)
                atual = []
        atual.append(w)
    if atual:
        segmentos.append(atual)
    return [{"start": s[0]["start"], "end": s[-1]["end"],
             "text": " ".join(w["word"] for w in s).strip(),
             "falante": s[0]["falante"], "words": s} for s in segmentos]


def para_transcript(bruto, *, arquivo=None, sha256_audio=None):
    """Resposta bruta da Eleven → transcript.json do DECUPA (ver docstring do
    módulo). Não altera ``bruto``."""
    meta = bruto.get("_decupa") or {}
    palavras, eventos = _sanear(_itens(bruto))
    segmentos = _segmentar(palavras)
    dur = _num(bruto.get("audio_duration_secs"))
    if dur is None:
        fins = [w["end"] for w in palavras] + [e["end"] for e in eventos]
        dur = max(fins) if fins else 0.0
    por_falante = {}
    for w in palavras:
        f = w["falante"]
        if f is None:
            continue
        info = por_falante.setdefault(f, {"id": f, "palavras": 0, "fala_s": 0.0})
        info["palavras"] += 1
        info["fala_s"] += w["end"] - w["start"]
    falantes = [dict(v, fala_s=round(v["fala_s"], 2))
                for _, v in sorted(por_falante.items())]
    idioma = bruto.get("language_code")
    if not idioma and isinstance(bruto.get("transcripts"), list) and bruto["transcripts"]:
        idioma = (bruto["transcripts"][0] or {}).get("language_code")
    prob = _num(bruto.get("language_probability"))
    saida = {
        "arquivo": arquivo or meta.get("arquivo"),
        "fonte": FONTE,
        "modelo": MODELO,
        "versao_conversor": VERSAO_CONVERSOR,
        "idioma": idioma,
        "idioma_prob": round(prob, 4) if prob is not None else None,
        "dur_s": round(dur, 2),
        "sha256_audio": sha256_audio or meta.get("sha256_audio"),
        "transcription_id": bruto.get("transcription_id"),
        "falantes": falantes,
        "eventos": eventos,
        "segmentos": segmentos,
    }
    if meta.get("latencia_ms") is not None:
        saida["latencia_ms"] = meta["latencia_ms"]
    return saida


def turnos(bruto):
    """Turnos de fala no formato de ``<id>.diarizacao.json``: palavras
    seguidas do mesmo falante com vão ≤ 1,0 s viram um turno."""
    palavras, _ = _sanear(_itens(bruto))
    saida = []
    for w in palavras:
        if w["falante"] is None:
            continue
        if (saida and saida[-1]["falante"] == w["falante"]
                and w["start"] - saida[-1]["end"] <= VAO_MESMO_TURNO_S + 1e-9):
            saida[-1]["end"] = max(saida[-1]["end"], w["end"])
            continue
        saida.append({"start": w["start"], "end": w["end"], "falante": w["falante"]})
    return {"fonte": FONTE, "turnos": saida}


# ──────────────────────────────── CLI ─────────────────────────────────

def _wav_de_teste(pasta):
    wav = os.path.join(pasta, "teste_1s.wav")
    r = _ffmpeg(["-f", "lavfi", "-i", "sine=frequency=440:duration=1",
                 "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav], timeout=60)
    if r.returncode != 0 or not os.path.isfile(wav):
        raise ErroEleven("audio", _MSG["audio"])
    return wav


def _registrar_custo(dur_s, keyterms, detalhe):
    try:
        from brain.util.custos import registrar
    except Exception:
        return
    registrar("transcricao_fala", "elevenlabs/" + MODELO, "usd",
              custo_usd(dur_s, keyterms), detalhe=detalhe, estimado=True)


def testar(*, chave=None, abrir=None):
    """Teste da chave com 1 s de áudio sintético. Devolve o dict do RESUMO."""
    chave = chave or obter_chave()
    if not chave:
        return {"ok": False, "modelo": MODELO, "latencia_ms": None,
                "motivo": _MSG["sem_chave"]}
    t0 = time.time()
    try:
        with tempfile.TemporaryDirectory(prefix="decupa_eleven_teste_") as tmp:
            wav = _wav_de_teste(tmp)
            bruto = transcrever_arquivo(wav, chave=chave,
                                        params=parametros(diarizar=False, eventos=False),
                                        abrir=abrir, timeout=120, tentativas=2)
        _registrar_custo(_num(bruto.get("audio_duration_secs")) or 1.0, None,
                         {"teste": True})
        apagar(bruto.get("transcription_id"), chave=chave, abrir=abrir)
        return {"ok": True, "modelo": MODELO,
                "latencia_ms": int(round((time.time() - t0) * 1000)), "motivo": ""}
    except ErroEleven as e:
        return {"ok": False, "modelo": MODELO,
                "latencia_ms": int(round((time.time() - t0) * 1000)),
                "motivo": _sem_chave(e.mensagem, chave), "tipo": e.tipo}
    except Exception as e:  # nunca imprime traceback com cabeçalhos
        return {"ok": False, "modelo": MODELO,
                "latencia_ms": int(round((time.time() - t0) * 1000)),
                "motivo": _sem_chave("Falha inesperada: %s" % type(e).__name__, chave),
                "tipo": "resposta"}


def main(argv=None, *, abrir=None):
    ap = argparse.ArgumentParser(description="Transcrição pela ElevenLabs Scribe v2")
    ap.add_argument("--testar", action="store_true",
                    help="testa a chave com 1 s de áudio (≈ US$ 0,0002)")
    ap.add_argument("--arquivo", help="áudio a transcrever")
    ap.add_argument("--saida", help="transcript.json de saída")
    ap.add_argument("--keyterms", default="", help="termos separados por vírgula")
    ap.add_argument("--falantes", type=int, default=None)
    ap.add_argument("--manter-na-eleven", action="store_true",
                    help="não apagar a transcrição guardada na ElevenLabs")
    a = ap.parse_args(argv)

    if a.testar:
        print("RESUMO " + json.dumps(testar(abrir=abrir), ensure_ascii=False), flush=True)
        return 0
    if not a.arquivo:
        ap.error("use --testar ou --arquivo")
    chave = obter_chave()
    termos = [t for t in a.keyterms.split(",") if t.strip()]
    resumo = {"ok": False, "modelo": MODELO, "arquivo": a.arquivo}
    try:
        print("PROGRESS 0/1 enviando para a ElevenLabs", flush=True)
        bruto = transcrever_arquivo(a.arquivo, chave=chave,
                                    params=parametros(termos, falantes=a.falantes),
                                    abrir=abrir)
        tr = para_transcript(bruto)
        tr["diarizacao"] = turnos(bruto)["turnos"]
        saida = a.saida or (os.path.splitext(a.arquivo)[0] + ".transcript.json")
        pathlib.Path(saida).write_text(json.dumps(tr, ensure_ascii=False, indent=1),
                                       encoding="utf-8")
        _registrar_custo(tr["dur_s"], termos, {"arquivo": os.path.basename(a.arquivo)})
        apagado = False if a.manter_na_eleven else apagar(tr.get("transcription_id"),
                                                          chave=chave, abrir=abrir)
        print("PROGRESS 1/1 transcrito", flush=True)
        resumo.update(ok=True, saida=saida, dur_s=tr["dur_s"],
                      custo_usd=custo_usd(tr["dur_s"], termos),
                      latencia_ms=tr.get("latencia_ms"), apagado_na_eleven=apagado,
                      segmentos=len(tr["segmentos"]), falantes=len(tr["falantes"]))
    except ErroEleven as e:
        resumo.update(motivo=_sem_chave(e.mensagem, chave), tipo=e.tipo)
    print("RESUMO " + json.dumps(resumo, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    sys.exit(main())
