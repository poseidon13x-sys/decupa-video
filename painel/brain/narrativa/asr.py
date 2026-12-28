# -*- coding: utf-8 -*-
"""Transcrição do lote da fala (fala 2.0, F2.2) — nuvem (ElevenLabs) ou local
(WhisperX), com cache por sha256 do WAV.

`transcrever_lote(fontes, aud, trd, *, modo, modelo_whisper, cache_dir,
params, emitir, paralelo=3, ...)` deixa `<trd>/<id>.transcript.json` pronto
para cada fonte que deu certo (e `<trd>/<id>.diarizacao.json` quando a Eleven
separou os falantes — o `_diarizar_lote` do pipeline pula esses sozinho) e
devolve um relatório. Nunca levanta por causa de UMA fonte: o que não deu
fica `estado: "erro"` no relatório e numa linha `FONTE`.

Modo:
  - `whisperx`  sempre local;
  - `eleven`    nuvem (sem chave → local, com AVISO);
  - `auto`      nuvem só com chave E consentimento (`nuvem_consentida`,
                 que o pipeline resolve de `falas/config.json` ›
                 `DECUPA_FALA_NUVEM=1`); senão local.

Nuvem: até `paralelo` envios ao mesmo tempo; batimento `PROGRESS` a cada 15 s
(«transcrevendo na nuvem (ElevenLabs) · 2 em andamento · 45 s») para o
vigia de silêncio da corrente não achar que travou; `PROGRESS k/N transcrito
<nome> (ElevenLabs · 42 s)` por arquivo. Disjuntor: 2 falhas de rede (ou chave
recusada / créditos acabados) param os envios; o que falhou ou não chegou a
ir cai UMA vez no WhisperX, com um AVISO leigo. A resposta BRUTA vai para o
cache ANTES de apagar a transcrição na Eleven (apaga salvo
`manter_na_eleven`); custo registrado como `transcricao_fala`
(`elevenlabs/scribe_v2`, estimado).

Local: modelo carregado uma vez, cascata `cuda/float16 → cuda/int8_float16 →
cpu/int8`, lote 8 (4 com menos de 6 GB livres na placa ou depois de um
estouro de memória), o modelo de transcrição é LIBERADO antes do alinhamento
(`del` + `gc` + `empty_cache`), `PROGRESS` com o nome do arquivo.

Cache (`cache_dir`, compartilhado entre lotes do mesmo projeto):
  `<sha256_wav>.eleven.scribe_v2.<hash8 dos parâmetros>.json` (resposta bruta
  da Eleven — reconverte sozinha quando o conversor evoluir) e
  `<sha256_wav>.whisperx.<modelo>.json` (transcript pronto).

Saída no stdout (protocolo do painel/corrente): `PROGRESS k/N ...`,
`AVISO ...`, `FONTE {"id","nome","elo":"fala","estado":"transcrito|cache|erro",
"fonte_asr":"eleven|whisperx"}`.
"""
from __future__ import annotations

import concurrent.futures as CF
import gc
import hashlib
import importlib
import json
import os
import pathlib
import re
import time

from brain.narrativa import asr_eleven as ELEVEN

MODOS = ("auto", "eleven", "whisperx")
PARALELO = 3
HEARTBEAT_S = 15.0
FALHAS_REDE_DISJUNTOR = 2
TIPOS_REDE = ("rede", "servidor", "limite")
CASCATA = (("cuda", "float16"), ("cuda", "int8_float16"), ("cpu", "int8"))
LOTE_WHISPER = 8
LOTE_WHISPER_REDUZIDO = 4
VRAM_MIN_LOTE_CHEIO = 6 * 1024 ** 3     # < 6 GB livres na placa → lote 4
ENV_NUVEM = "DECUPA_FALA_NUVEM"
FERRAMENTA_CUSTO = "transcricao_fala"
MODELO_CUSTO_ELEVEN = "elevenlabs/" + ELEVEN.MODELO


def _imprimir(linha):
    print(linha, flush=True)


# ------------------------------------------------------------ DLLs do torch
def preparar_dlls_torch(torch_mod=None):
    """Põe `torch\\lib` no INÍCIO do PATH e em `os.add_dll_directory`.

    O ctranslate2 (motor do WhisperX) traz o cuDNN mas NÃO o cuBLAS: ele vem
    das DLLs do torch. `add_dll_directory` sozinho não basta para as DLLs que
    o ctranslate2 carrega por nome via `LoadLibrary` — daí o PATH também.
    Devolve a pasta usada, ou None (sem torch). Nunca levanta."""
    try:
        if torch_mod is None:
            import torch as torch_mod  # noqa: F811 — import pesado, só aqui
        lib = str(pathlib.Path(torch_mod.__file__).resolve().parent / "lib")
    except Exception:
        return None
    if not os.path.isdir(lib):
        return None
    partes = [p for p in os.environ.get("PATH", "").split(os.pathsep) if p]
    normal = os.path.normcase(os.path.normpath(lib))
    partes = [p for p in partes if os.path.normcase(os.path.normpath(p)) != normal]
    os.environ["PATH"] = os.pathsep.join([lib] + partes)
    adicionar = getattr(os, "add_dll_directory", None)
    if adicionar is not None:
        try:
            adicionar(lib)
        except OSError:
            pass
    return lib


# ------------------------------------------------------------------ modo
def nuvem_consentida_ambiente(env=None):
    """`DECUPA_FALA_NUVEM=1` no ambiente ou no `.env` do projeto."""
    if env is not None:
        return str(env.get(ENV_NUVEM) or "").strip() == "1"
    try:
        from brain.ia import chaves
        valor = chaves.ler(ENV_NUVEM)
    except Exception:
        valor = os.environ.get(ENV_NUVEM)
    return str(valor or "").strip() == "1"


def resolver_modo(modo, tem_chave, consentida):
    """(`eleven`|`whisperx`, motivo leigo ou ""): «auto» só vira nuvem com
    chave E consentimento; «eleven» sem chave cai no local com motivo."""
    modo = str(modo or "auto").strip().lower()
    if modo not in MODOS:
        modo = "auto"
    if modo == "whisperx":
        return "whisperx", ""
    if modo == "eleven":
        if tem_chave:
            return "eleven", ""
        return "whisperx", ("falta a chave da ElevenLabs (Ajustes › Chaves) — "
                            "vou transcrever no computador (WhisperX)")
    if tem_chave and consentida:
        return "eleven", ""
    return "whisperx", ""


# ----------------------------------------------------------------- cache
def pasta_cache(pasta=None, livro=None, cache_dir=None):
    """`--cache-asr` › `<livro>/falas/cache/asr` › `<pasta>/analise_fala/cache/asr`."""
    if cache_dir:
        return str(cache_dir)
    if livro:
        return os.path.join(str(livro), "falas", "cache", "asr")
    return os.path.join(str(pasta or "."), "analise_fala", "cache", "asr")


def hash_parametros(params):
    corpo = json.dumps(params or {}, sort_keys=True, ensure_ascii=False)
    return hashlib.sha1(corpo.encode("utf-8")).hexdigest()[:8]


def _seguro(texto):
    return re.sub(r"[^A-Za-z0-9_.-]", "_", str(texto or ""))


def arquivo_cache_eleven(cache_dir, sha, params):
    return os.path.join(cache_dir, "%s.eleven.%s.%s.json" % (
        sha, ELEVEN.MODELO, hash_parametros(params)))


def arquivo_cache_whisperx(cache_dir, sha, modelo):
    return os.path.join(cache_dir, "%s.whisperx.%s.json" % (sha, _seguro(modelo)))


def _ler_json(caminho):
    try:
        with open(caminho, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def _gravar_json(caminho, dado):
    os.makedirs(os.path.dirname(os.path.abspath(caminho)), exist_ok=True)
    tmp = "%s.%d.tmp" % (caminho, os.getpid())
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(dado, fh, ensure_ascii=False)
        os.replace(tmp, caminho)
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


# ------------------------------------------------------------- relatório
class _Lote:
    """Estado de uma chamada de `transcrever_lote` (contagem, saída, custo)."""

    def __init__(self, fontes, emitir, relogio):
        self.fontes = list(fontes)
        self.total = len(self.fontes)
        self.feitos = 0
        self.emitir = emitir
        self.relogio = relogio
        self.rel = {"pedido": None, "modo": None, "consentimento_nuvem": False,
                    "eleven_modelo": None, "whisper_modelo": None,
                    "por_audio": {}, "contagem": {"eleven": 0, "whisperx": 0,
                                                  "cache": 0, "erro": 0},
                    "custo_eleven_usd": 0.0, "avisos": [], "tempo_s": 0.0}

    def progresso(self, texto):
        self.emitir("PROGRESS %d/%d %s" % (self.feitos, self.total, texto))

    def aviso(self, texto):
        self.rel["avisos"].append(texto)
        self.emitir("AVISO " + texto)

    def fonte(self, f, estado, fonte_asr, **extra):
        info = self.rel["por_audio"].setdefault(f["id"], {})
        info.update({"estado": estado, "fonte_asr": fonte_asr})
        info.update(extra)
        chave = "cache" if estado == "cache" else ("erro" if estado == "erro" else fonte_asr)
        if chave in self.rel["contagem"]:
            self.rel["contagem"][chave] += 1
        evento = {"id": f["id"], "nome": nome_da_fonte(f), "elo": "fala",
                  "estado": estado, "fonte_asr": fonte_asr}
        self.emitir("FONTE " + json.dumps(evento, ensure_ascii=False))


def nome_da_fonte(f):
    return os.path.basename(str(f.get("original") or f.get("id") or ""))


def _sha(caminho):
    try:
        return ELEVEN.sha256_arquivo(caminho)
    except OSError:
        return None


# ----------------------------------------------------------------- nuvem
def _escrever_eleven(bruto, f, wav, sha, trd):
    tr = ELEVEN.para_transcript(bruto, arquivo=wav, sha256_audio=sha)
    _gravar_json(os.path.join(trd, "%s.transcript.json" % f["id"]), tr)
    turnos = ELEVEN.turnos(bruto).get("turnos") or []
    if turnos:
        _gravar_json(os.path.join(trd, "%s.diarizacao.json" % f["id"]),
                     {"fonte": ELEVEN.FONTE, "turnos": turnos})
    return tr


def _rodar_eleven(lote, itens, *, trd, cache_dir, params, chave, paralelo,
                  manter, abrir, registrar, heartbeat_s):
    """Envia `itens` [(fonte, wav, sha)] à Eleven. Devolve [(item, motivo)] do
    que precisa cair no WhisperX."""
    fila = list(itens)
    em_voo, inicio, falhas = {}, {}, []
    falhas_rede, disjuntor = 0, ""
    t0 = lote.relogio()
    ultimo_batimento = t0

    def trabalho(item):
        f, wav, sha = item
        bruto = ELEVEN.transcrever_arquivo(wav, chave=chave, params=params, abrir=abrir)
        # cache ANTES de apagar lá: a resposta bruta é a única cópia depois
        _gravar_json(arquivo_cache_eleven(cache_dir, sha, params), bruto)
        apagada = None
        if not manter:
            apagada = ELEVEN.apagar(bruto.get("transcription_id"), chave=chave, abrir=abrir)
        return bruto, apagada

    pool = CF.ThreadPoolExecutor(max_workers=max(1, int(paralelo or 1)))
    try:
        while fila or em_voo:
            while fila and not disjuntor and len(em_voo) < max(1, int(paralelo or 1)):
                item = fila.pop(0)
                fut = pool.submit(trabalho, item)
                em_voo[fut] = item
                inicio[fut] = lote.relogio()
            if not em_voo:
                break
            agora = lote.relogio()
            espera = max(0.05, heartbeat_s - (agora - ultimo_batimento))
            prontos, _ = CF.wait(list(em_voo), timeout=espera,
                                 return_when=CF.FIRST_COMPLETED)
            for fut in prontos:
                item = em_voo.pop(fut)
                f, wav, sha = item
                gasto = lote.relogio() - inicio.pop(fut, lote.relogio())
                try:
                    bruto, apagada = fut.result()
                except ELEVEN.ErroEleven as exc:
                    falhas.append((item, exc.mensagem))
                    if exc.tipo in TIPOS_REDE:
                        falhas_rede += 1
                    if not exc.recuperavel:
                        disjuntor = exc.mensagem
                    elif falhas_rede >= FALHAS_REDE_DISJUNTOR:
                        disjuntor = ELEVEN._MSG["rede"]
                    continue
                except Exception as exc:  # noqa: BLE001 — uma fonte não derruba o lote
                    falhas.append((item, "falha inesperada (%s)" % type(exc).__name__))
                    continue
                try:
                    tr = _escrever_eleven(bruto, f, wav, sha, trd)
                except Exception as exc:  # noqa: BLE001
                    falhas.append((item, "resposta da nuvem ilegível (%s)" % type(exc).__name__))
                    continue
                dur = float(tr.get("dur_s") or 0.0)
                custo = ELEVEN.custo_usd(dur, params.get("keyterms"))
                lote.rel["custo_eleven_usd"] += custo
                if registrar is not None:
                    try:
                        registrar(FERRAMENTA_CUSTO, MODELO_CUSTO_ELEVEN, "usd", custo,
                                  detalhe="fala · %s · %.0f s de áudio" % (nome_da_fonte(f), dur),
                                  estimado=True)
                    except Exception:
                        pass
                lote.feitos += 1
                lote.progresso("transcrito %s (ElevenLabs · %.0f s)" % (nome_da_fonte(f), gasto))
                lote.fonte(f, "transcrito", "eleven", sha256_audio=sha,
                           tempo_s=round(gasto, 1), dur_s=dur, custo_usd=custo,
                           apagada_na_eleven=apagada,
                           transcription_id=tr.get("transcription_id"))
            agora = lote.relogio()
            if em_voo and agora - ultimo_batimento >= heartbeat_s:
                ultimo_batimento = agora
                lote.progresso("transcrevendo na nuvem (ElevenLabs) · %d em andamento · %.0f s"
                               % (len(em_voo), agora - t0))
    finally:
        pool.shutdown(wait=True)
    if disjuntor:
        falhas.extend((item, "não enviado: " + disjuntor) for item in fila)
    return falhas


# ----------------------------------------------------------------- local
def _sem_memoria(exc):
    texto = ("%s %s" % (type(exc).__name__, exc)).lower()
    return "out of memory" in texto or "outofmemory" in texto or "cuda_error_out_of_memory" in texto


def _cuda_ok(torch_mod):
    try:
        return bool(torch_mod is not None and torch_mod.cuda.is_available())
    except Exception:
        return False


def cascata(torch_mod):
    return list(CASCATA) if _cuda_ok(torch_mod) else [("cpu", "int8")]


def lote_inicial(torch_mod, device):
    if device != "cuda":
        return LOTE_WHISPER
    try:
        livre, _total = torch_mod.cuda.mem_get_info()
        return LOTE_WHISPER_REDUZIDO if livre < VRAM_MIN_LOTE_CHEIO else LOTE_WHISPER
    except Exception:
        return LOTE_WHISPER


def liberar(torch_mod):
    """Depois de o chamador soltar as referências (`modelo = None`/`del`):
    gc + `torch.cuda.empty_cache()` — a VRAM volta para o Premiere."""
    gc.collect()
    if _cuda_ok(torch_mod):
        try:
            torch_mod.cuda.empty_cache()
        except Exception:
            pass


def _rotulo_device(device):
    return "GPU" if device == "cuda" else "CPU"


def _segmentos(res):
    return [
        {"start": round(s.get("start", 0), 3), "end": round(s.get("end", 0), 3),
         "text": s.get("text", "").strip(),
         "words": [{"word": w.get("word"), "start": round(w["start"], 3),
                    "end": round(w["end"], 3), "score": round(w.get("score", 0), 3)}
                   for w in s.get("words", []) if "start" in w]}
        for s in res.get("segments") or []]


def _rodar_whisperx(lote, itens, *, trd, cache_dir, modelo, whisperx_mod, torch_mod):
    """Transcreve `itens` [(fonte, wav, sha)] no computador. Fase 1: ASR de
    todos com o modelo carregado UMA vez (cascata). Fase 2: modelo liberado,
    alinhamento palavra a palavra. Devolve [(item, motivo)] do que falhou."""
    wx = whisperx_mod
    if wx is None:
        try:
            wx = importlib.import_module("whisperx")
        except Exception as exc:  # noqa: BLE001
            motivo = ("o componente de transcrição no computador não está instalado "
                      "(%s)" % type(exc).__name__)
            return [(item, motivo) for item in itens]
    niveis = cascata(torch_mod)
    nivel = 0
    device, compute = niveis[nivel]
    lote_asr = lote_inicial(torch_mod, device)
    modelo_asr = None
    brutos, falhas = [], []
    for item in itens:
        f, wav, sha = item
        lote.progresso("transcrevendo %s (WhisperX · %s)" % (nome_da_fonte(f), _rotulo_device(device)))
        t0 = lote.relogio()
        try:
            audio = wx.load_audio(wav)
        except Exception as exc:  # noqa: BLE001 — arquivo ruim não muda a placa
            falhas.append((item, "não consegui ler o áudio (%s)" % type(exc).__name__))
            continue
        while True:
            try:
                if modelo_asr is None:
                    modelo_asr = wx.load_model(modelo, device, compute_type=compute,
                                               language="pt", vad_method="silero")
                res = modelo_asr.transcribe(audio, batch_size=lote_asr, language="pt")
                brutos.append((item, res.get("segments") or [], device, compute,
                               lote.relogio() - t0, len(audio) / 16000.0))
                break
            except Exception as exc:  # noqa: BLE001 — cascata deliberada
                if _sem_memoria(exc) and lote_asr > LOTE_WHISPER_REDUZIDO:
                    lote_asr = LOTE_WHISPER_REDUZIDO
                    liberar(torch_mod)
                    lote.aviso("a placa de vídeo ficou sem memória; transcrevendo em lotes menores")
                    continue
                if nivel + 1 < len(niveis):
                    modelo_asr = None
                    liberar(torch_mod)
                    nivel += 1
                    device, compute = niveis[nivel]
                    lote_asr = lote_inicial(torch_mod, device)
                    lote.aviso("a transcrição em %s/%s não deu (%s); tentando %s/%s"
                               % (niveis[nivel - 1][0], niveis[nivel - 1][1],
                                  str(exc)[:80], device, compute))
                    continue
                falhas.append((item, "a transcrição falhou (%s)" % str(exc)[:120]))
                break
        del audio
    # o modelo de transcrição sai da memória ANTES do alinhamento
    modelo_asr = None
    liberar(torch_mod)
    if not brutos:
        return falhas

    disp_alinhar = "cuda" if any(b[2] == "cuda" for b in brutos) and _cuda_ok(torch_mod) else "cpu"
    alinhador = meta = None
    for item, segmentos, dev, comp, t_asr, dur in brutos:
        f, wav, sha = item
        t0 = lote.relogio()
        feito = False
        while not feito:
            try:
                if alinhador is None:
                    alinhador, meta = wx.load_align_model(language_code="pt", device=disp_alinhar)
                audio = wx.load_audio(wav)
                res = wx.align(segmentos, alinhador, meta, audio, disp_alinhar,
                               return_char_alignments=False)
                del audio
                feito = True
            except Exception as exc:  # noqa: BLE001
                if disp_alinhar == "cuda":
                    alinhador = meta = None
                    liberar(torch_mod)
                    disp_alinhar = "cpu"
                    lote.aviso("o alinhamento na placa de vídeo não deu (%s); seguindo na CPU"
                               % str(exc)[:80])
                    continue
                falhas.append((item, "o alinhamento falhou (%s)" % str(exc)[:120]))
                break
        if not feito:
            continue
        saida = {"segmentos": _segmentos(res), "fonte": "whisperx", "modelo": modelo,
                 "device": dev, "compute": comp, "dur_s": round(dur, 2),
                 "sha256_audio": sha}
        _gravar_json(os.path.join(trd, "%s.transcript.json" % f["id"]), saida)
        if sha:
            try:
                _gravar_json(arquivo_cache_whisperx(cache_dir, sha, modelo), saida)
            except OSError:
                pass
        gasto = t_asr + (lote.relogio() - t0)
        lote.feitos += 1
        lote.progresso("transcrito %s (WhisperX · %.0f s)" % (nome_da_fonte(f), gasto))
        lote.fonte(f, "transcrito", "whisperx", sha256_audio=sha, tempo_s=round(gasto, 1),
                   dur_s=round(dur, 2), device=dev, compute=comp)
    alinhador = meta = None
    liberar(torch_mod)
    return falhas


# ------------------------------------------------------------------ lote
def transcrever_lote(fontes, aud, trd, *, modo="auto", modelo_whisper="large-v3",
                     cache_dir=None, params=None, emitir=None, paralelo=PARALELO,
                     nuvem_consentida=None, chave_eleven=None, manter_na_eleven=False,
                     wavs=None, registrar=None, abrir=None, whisperx_mod=None,
                     torch_mod=None, relogio=None, heartbeat_s=HEARTBEAT_S):
    """Transcreve o que falta do lote (ver docstring do módulo).

    `fontes` = [{id, original, ...}]; o WAV de cada uma é `wavs[id]` ou
    `<aud>/<id>.wav`. `params` = `asr_eleven.parametros(...)` (keyterms,
    falantes). `chave_eleven=None` lê a chave (ambiente › .env);
    `nuvem_consentida=None` lê `DECUPA_FALA_NUVEM`. `registrar` = callback de
    custo com a assinatura de `brain.util.custos.registrar`.

    -> {pedido, modo, consentimento_nuvem, eleven_modelo, whisper_modelo,
        por_audio{id: {estado, fonte_asr, sha256_audio?, tempo_s?, dur_s?,
        custo_usd?, device?, compute?, motivo?}}, contagem{eleven, whisperx,
        cache, erro}, custo_eleven_usd, avisos[], tempo_s}"""
    emitir = emitir or _imprimir
    relogio = relogio or time.time
    lote = _Lote(fontes, emitir, relogio)
    t_inicio = relogio()
    params = dict(params if params is not None else ELEVEN.parametros())
    cache_dir = str(cache_dir or os.path.join(trd, "..", "cache", "asr"))
    lote.rel["pedido"] = str(modo or "auto")
    lote.rel["whisper_modelo"] = modelo_whisper
    wavs = dict(wavs or {})

    def wav_de(f):
        return wavs.get(f["id"]) or os.path.join(aud, "%s.wav" % f["id"])

    pendentes = []
    for f in lote.fontes:
        tp = os.path.join(trd, "%s.transcript.json" % f["id"])
        if os.path.exists(tp):
            fonte_asr = str((_ler_json(tp) or {}).get("fonte") or "whisperx")
            lote.feitos += 1
            lote.fonte(f, "cache", fonte_asr)
            continue
        pendentes.append(f)
    if not pendentes:
        lote.rel["modo"] = "cache"
        lote.rel["tempo_s"] = round(relogio() - t_inicio, 2)
        return lote.rel

    consentida = (nuvem_consentida_ambiente() if nuvem_consentida is None
                  else bool(nuvem_consentida))
    lote.rel["consentimento_nuvem"] = consentida
    pedido = lote.rel["pedido"]
    if chave_eleven is None and pedido in ("auto", "eleven"):
        chave_eleven = ELEVEN.obter_chave()
    efetivo, motivo = resolver_modo(pedido, bool(chave_eleven), consentida)
    lote.rel["modo"] = efetivo
    if motivo:
        lote.aviso(motivo[:1].upper() + motivo[1:])

    itens = []
    for f in pendentes:
        wav = wav_de(f)
        sha = _sha(wav)
        if sha is None:
            lote.feitos += 1
            lote.fonte(f, "erro", efetivo, motivo="áudio não encontrado")
            continue
        itens.append((f, wav, sha))

    para_local = []
    if efetivo == "eleven":
        lote.rel["eleven_modelo"] = ELEVEN.MODELO
        a_enviar = []
        for item in itens:
            f, wav, sha = item
            bruto = _ler_json(arquivo_cache_eleven(cache_dir, sha, params))
            if isinstance(bruto, dict):
                try:
                    _escrever_eleven(bruto, f, wav, sha, trd)
                except Exception:  # noqa: BLE001 — cache torto = manda de novo
                    a_enviar.append(item)
                    continue
                lote.feitos += 1
                lote.progresso("transcrição reaproveitada %s (ElevenLabs)" % nome_da_fonte(f))
                lote.fonte(f, "cache", "eleven", sha256_audio=sha)
                continue
            a_enviar.append(item)
        if a_enviar:
            lote.progresso("transcrevendo na nuvem (ElevenLabs) · %d arquivo(s)" % len(a_enviar))
            falhas = _rodar_eleven(lote, a_enviar, trd=trd, cache_dir=cache_dir, params=params,
                                   chave=chave_eleven, paralelo=paralelo,
                                   manter=manter_na_eleven, abrir=abrir,
                                   registrar=registrar, heartbeat_s=heartbeat_s)
            if falhas:
                motivos = []
                for _item, m in falhas:
                    if m not in motivos:
                        motivos.append(m)
                lote.aviso("A transcrição na nuvem (ElevenLabs) não deu certo em %d arquivo(s): "
                           "%s Vou transcrever esses no computador (WhisperX), o que demora mais."
                           % (len(falhas), " / ".join(motivos[:2])))
                for item, m in falhas:
                    lote.rel["por_audio"].setdefault(item[0]["id"], {})["motivo_nuvem"] = m
                para_local = [item for item, _m in falhas]
    else:
        para_local = itens

    a_transcrever = []
    for item in para_local:
        f, wav, sha = item
        pronto = _ler_json(arquivo_cache_whisperx(cache_dir, sha, modelo_whisper))
        if isinstance(pronto, dict) and pronto.get("segmentos") is not None:
            _gravar_json(os.path.join(trd, "%s.transcript.json" % f["id"]), pronto)
            lote.feitos += 1
            lote.progresso("transcrição reaproveitada %s (WhisperX)" % nome_da_fonte(f))
            lote.fonte(f, "cache", "whisperx", sha256_audio=sha)
            continue
        a_transcrever.append(item)
    if a_transcrever:
        if torch_mod is None:
            try:
                import torch as torch_mod  # noqa: F811
            except Exception:
                torch_mod = None
        falhas = _rodar_whisperx(lote, a_transcrever, trd=trd, cache_dir=cache_dir,
                                 modelo=modelo_whisper, whisperx_mod=whisperx_mod,
                                 torch_mod=torch_mod)
        for item, m in falhas:
            lote.feitos += 1
            lote.aviso("não consegui transcrever %s: %s" % (nome_da_fonte(item[0]), m))
            lote.fonte(item[0], "erro", "whisperx", sha256_audio=item[2], motivo=m)
    lote.rel["custo_eleven_usd"] = round(lote.rel["custo_eleven_usd"], 6)
    lote.rel["tempo_s"] = round(relogio() - t_inicio, 2)
    return lote.rel
