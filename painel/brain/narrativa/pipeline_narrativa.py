# -*- coding: utf-8 -*-
"""Pipeline de PRODUÇÃO da Decupa Narrativa — chamado pelo painel DECUPA.VIDEO.

Roda no python do .venv-narrativa (torch/whisperx), não no py -3.12 do sistema.

Contrato com o painel (igual ao decupar_pipeline.py):
  stdout: "PROGRESS k/n etapa" · "AVISO ..." · "RESUMO {json}" · "XML <caminho>"
  --estimar: só "ESTIMATIVA {json}" (pico = WAV temporário ~2 MB/min; permanente
  = JSONs ~0,05 MB/min).

Fluxo (decisões aprovadas 02/jul/2026 — SEM motor de score de fala):
  1 áudio WAV 16k → 2 transcrição word-level (`asr.transcrever_lote`: nuvem
  ElevenLabs com consentimento, senão WhisperX local; cache por sha256 do WAV)
  → 3 Silero respiros → 4 diarização (a da Eleven vem junto; senão pyannote se
  HF_TOKEN) — o falante minoritário só é diretor atrás da câmera se
  `_quem_e_diretor` confirmar (pouco tempo, turnos curtos, perguntas); senão
  as palavras dele viram `outra_voz` (marcador) → 5 takes de fala (vãos
  >1,2 s separam; pontas aparadas na palavra) + unidades e limpeza de vícios
  pelo perfil (limpo|natural|verbatim) → 6 grupos de repetição pela IA
  (`--modelo-ia`, padrão = recomendado «grosso» do catálogo; Qwen legado com
  `--modelo-ia qwen/qwen3-235b-a22b-2507`; sem chave: similaridade local
  como piso) ∪ emenda local entre takes (`variantes.grupos_entre_takes`);
  antes disso, as variantes DENTRO de cada take (`variantes.grupos_no_take`)
  → 7 PILHAS PELA NOTA (`variantes.escolher`: completude, fluência, ASR,
  cobertura, posição; incompleta nunca vence completa; 1 palavra nunca vence;
  empate < 0,05 → juiz Jev se houver, senão a ÚLTIMA): vencedora=ouro, as
  outras=variação, abortada/bastidor/diretor/só-pista=lixo, curtinha=dúvida
  → 8 XML DECUPADO_FALA (4 tracks padrão) + manifest com transcript (a
  memória pro editor automático); com --livro, a nota heurística dos trechos
  vai para `falas/melhores.json`. Decisões em analise_fala/decisoes_motor.jsonl.

Fala 2.0 (flags ADITIVAS; sem elas a linha de comando é a de sempre):
  --asr auto|eleven|whisperx  --perfil limpo|natural|verbatim  --jev auto|on|off
  --modelo-ia <id>  (o --modelo continua sendo o do Whisper)
  --keyterms "a;b"  --falantes N  --cache-asr DIR  --manter-na-eleven
  --audio-de DIR (lê WAV de outra pasta e nunca escreve nela)
  --transcricoes-de DIR (reaproveita transcrições de outra pasta, só leitura)
  --sem-sprites
Com --livro, `<livro>/falas/config.json` vale quando a flag não vem; ordem:
flag › config › .env (`DECUPA_FALA_NUVEM=1`, só o consentimento) › padrão.
"""
import argparse
import contextlib
import copy
from copy import deepcopy
import difflib
import hashlib
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import time
import urllib.request

_ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(_ROOT))

# cache de IA offline: amarra HF/torch/NLTK ao que veio em modelos/ ANTES dos
# imports pesados (huggingface_hub captura HF_HOME no próprio import)
from brain.cache_offline import amarrar_cache  # noqa: E402
amarrar_cache()

from brain.narrativa import asr as ASR  # noqa: E402 — transcrição (nuvem/local)

# ctranslate2 precisa achar as DLLs do torch: cuDNN pelo add_dll_directory e o
# cuBLAS pelo PATH (ele carrega por nome) — `preparar_dlls_torch` faz os dois.
try:
    import torch
except Exception:
    torch = None
if torch is not None:
    ASR.preparar_dlls_torch(torch)

from brain import decupar_ouro as D  # noqa: E402 — gerar_xml/SEQ/ORDEM_TRACKS
from brain.narrativa.n1_vad_fillers import (  # noqa: E402
    achar_fillers, classificar_vaos, rodar_vad)
from brain.narrativa.n1_diarizar import achar_token  # noqa: E402
from brain.narrativa import asr_eleven as ELEVEN  # noqa: E402
from brain import acervo_selecao as ACERVO_SELECAO  # noqa: E402
from brain.falas import config as CFG_FALA  # noqa: E402
from brain.falas import limpeza as LIMPEZA  # noqa: E402
from brain.falas import unidades as UNIDADES  # noqa: E402
from brain.util.custos import registrar as registrar_custo  # noqa: E402
from brain.util.ffmpeg import resolver_ffmpeg, resolver_ffprobe  # noqa: E402
from brain.visao.sprite import montar_tile  # noqa: E402 — thumbnail dos takes de fala

MODELO_QWEN = "qwen/qwen3-235b-a22b-2507"
API_URL = "https://openrouter.ai/api/v1/chat/completions"
VAO_TAKE_S = 1.2        # vão maior que isso separa takes de fala
PAD_IN_S, PAD_OUT_S = 0.12, 0.25   # silencio aparado nas pontas, folga natural
CURTO_PALAVRAS = 3      # take com menos palavras que isso vira dúvida
DIRETOR_FRAC = 0.6      # take com >=60% de palavras do minoritário = voz do diretor
PRAZO_PREVIA_S = 30     # uma prévia (sprite) que passa disso é abandonada
# `_quem_e_diretor`: o minoritário só é o diretor atrás da câmera se falar
# pouco, em turnos curtos e fazendo perguntas (senão é um 2º entrevistado).
DIRETOR_MAX_FRAC_TEMPO = 0.25
DIRETOR_MAX_MEDIANA_TURNO_S = 6.0
DIRETOR_MIN_FRAC_PERGUNTAS = 0.40
_INTERROGATIVAS = (
    ("o", "que"), ("que",), ("como",), ("quando",), ("onde",), ("por", "que"),
    ("porque",), ("qual",), ("quais",), ("quem",), ("quanto",), ("quanta",),
    ("quantos",), ("quantas",), ("será",), ("conta",), ("fala",), ("me", "conta"),
    ("me", "fala"), ("descreve",), ("explica",))
# totais de custo da rodada (zerados em cada `rodar`) — manifesto e RESUMO
_CUSTO_RODADA = {"eleven_usd": 0.0, "openrouter_usd": 0.0, "jev_usd": 0.0,
                 "estimado": False}


def _escrever_json_atomico(path, dado, **kwargs):
    tmp = path + ".tmp"
    bak = path + ".bak"
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(dado, fh, **kwargs)
        if os.path.exists(path):
            try:
                shutil.copyfile(path, bak)
            except OSError:
                pass
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


def _p(k, n, etapa):
    print(f"PROGRESS {k}/{n} {etapa}", flush=True)


def _registrar_memoria(pasta, campo, manifest_path, identidade=None):
    """Merge do caminho do manifest em <pasta>/vibe_projeto.json (memória única do
    painel DECUPA.VIDEO). Cria o arquivo se faltar; preserva as outras chaves. Carimba a
    identidade do dono (id/nome) como fallback — o painel refina donoPath depois."""
    mp = os.path.join(pasta, "vibe_projeto.json")
    try:
        mem = json.load(open(mp, encoding="utf-8")) if os.path.exists(mp) else {}
    except Exception:
        try:
            mem = json.load(open(mp + ".bak", encoding="utf-8"))
        except Exception:
            mem = {}
    mem.setdefault("versao", 1)
    dec = mem.get("decupagens")
    if not isinstance(dec, dict):
        dec = mem["decupagens"] = {}
    # grava RELATIVO quando o manifest mora na propria pasta: a pasta de trabalho
    # e auto-contida (sobrevive a migracao/adocao/copia pra outro lugar)
    p_abs = os.path.abspath(manifest_path)
    if os.path.dirname(p_abs) == os.path.abspath(pasta):
        dec[campo] = os.path.basename(p_abs)
    else:
        dec[campo] = manifest_path
    if identidade and (identidade.get("id") or identidade.get("donoNome")):
        ident = mem.get("identidade")
        if not isinstance(ident, dict):
            ident = mem["identidade"] = {}
        if identidade.get("id"):
            ident["id"] = identidade["id"]
        if identidade.get("donoNome"):
            ident["donoNome"] = identidade["donoNome"]
        ident.setdefault("fonte", "brain")
    _escrever_json_atomico(mp, mem, ensure_ascii=False, indent=1)


def _key_openrouter():
    k = os.environ.get("OPENROUTER_API_KEY")
    if k:
        return k.strip()
    env = _ROOT / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8", errors="replace").splitlines():
            if line.strip().startswith("OPENROUTER_API_KEY"):
                return line.split("=", 1)[1].strip()
    return None


def estimar(manifest, keyterms=None):
    """`nuvem_usd` (aditivo) = quanto custaria transcrever na ElevenLabs."""
    minutos = sum(max(0.0, (c.get("out_origem") or 0) - (c.get("in_origem") or 0))
                  for c in manifest["clipes"]) / 60.0
    return {"minutos": round(minutos, 1), "pico_mb": round(minutos * 2.0, 1),
            "perm_mb": round(minutos * 0.05, 1),
            "nuvem_usd": round(ELEVEN.custo_usd(minutos * 60.0, keyterms), 4)}


def _ffprobe_res(path):
    try:
        out = subprocess.run(
            [resolver_ffprobe(), "-v", "error", "-select_streams", "v:0",
             "-show_entries", "stream=width,height", "-of", "csv=p=0", path],
            capture_output=True, text=True, timeout=30).stdout.strip()
        w, h = out.split(",")[:2]
        return [int(w), int(h)]
    except Exception:
        return [1920, 1080]


# Espelho de RE_AUDIO em extension-vibe/js/v4/fala.js e do accept em fala-ui.js:
# mudou uma extensão, mude as três.
_EXT_AUDIO = re.compile(r"\.(mp3|wav|m4a|aac|flac|ogg|aif|aiff|wma)$", re.I)


def _tem_video(path):
    """True se o arquivo tem stream de vídeo.

    Só a resposta de um ffprobe que TERMINOU BEM vale. Se ele nem rodou ou
    voltou com erro (HD desligado, arquivo ilegível), a extensão decide — mídia
    offline não pode virar classificação errada.
    """
    try:
        r = subprocess.run(
            [resolver_ffprobe(), "-v", "error", "-select_streams", "v:0",
             "-show_entries", "stream=codec_type", "-of", "csv=p=0", path],
            capture_output=True, text=True, timeout=30)
        if r.returncode == 0:
            return bool(r.stdout.strip())
    except Exception:
        pass
    return not _EXT_AUDIO.search(str(path))


def _tem_audio(path):
    """True se a fonte tem stream de áudio; mídia offline não vira chute em vídeo."""
    try:
        r = subprocess.run(
            [resolver_ffprobe(), "-v", "error", "-select_streams", "a:0",
             "-show_entries", "stream=codec_type", "-of", "csv=p=0", path],
            capture_output=True, text=True, timeout=30)
        if r.returncode == 0:
            return bool(r.stdout.strip())
    except Exception:
        pass
    return bool(_EXT_AUDIO.search(str(path)))


def _midias_das_fontes(fontes, tem_video=None):
    """{src: "video"|"audio"} — uma resposta por src (janelas compartilham).

    A sonda padrão é resolvida na chamada, não na assinatura: amarrada no `def`
    ela congelaria a função de hoje e trocar `_tem_video` no módulo não teria
    efeito nenhum.
    """
    tem_video = tem_video or _tem_video
    midias = {}
    for f in fontes:
        src = f.get("src", f["id"])
        if src not in midias:
            midias[src] = "video" if tem_video(f["original"]) else "audio"
    return midias


def _audios_das_fontes(fontes, tem_audio=None):
    """{src: bool} — presença de áudio, uma sonda por fonte compartilhada."""
    tem_audio = tem_audio or _tem_audio
    audios = {}
    for f in fontes:
        src = f.get("src", f["id"])
        if src not in audios:
            audios[src] = bool(tem_audio(f["original"]))
    return audios


def _pausas_do_take(vad, local_in, local_out, deslocamento):
    """Vãos internos do take (classe != micro), em coords da FONTE, cortada=False."""
    out = []
    for v in (vad or {}).get("vaos") or []:
        if v.get("classe") == "micro":
            continue
        ini, fim = float(v["start"]), float(v["end"])
        if ini >= local_in - 0.001 and fim <= local_out + 0.001:
            out.append({"start": round(ini + deslocamento, 3),
                        "end": round(fim + deslocamento, 3),
                        "dur": round(fim - ini, 3),
                        "classe": v["classe"], "cortada": False})
    return out


def _marcar_vicios(palavras, fillers, tol=0.02):
    """Marca vicio=True nas palavras que a análise apontou como filler."""
    for f in fillers or []:
        for w in palavras:
            if (abs(float(w["start"]) - float(f["start"])) <= tol and
                    abs(float(w["end"]) - float(f["end"])) <= tol):
                w["vicio"] = True


def _wav(fonte_path, wav_path, inicio=None, fim=None):
    if os.path.exists(wav_path):
        return
    parte = wav_path + ".part"
    cmd = [resolver_ffmpeg(), "-hide_banner", "-loglevel", "error", "-y"]
    if inicio is not None and fim is not None:
        cmd += ["-ss", str(inicio), "-t", str(float(fim) - float(inicio))]
    # A normalizacao acontece somente no WAV temporario usado pela analise.
    # O original e o audio da timeline nunca sao gravados ou substituidos.
    cmd += ["-i", fonte_path, "-vn", "-af",
            "loudnorm=I=-16:TP=-1.5:LRA=11", "-ac", "1", "-ar", "16000",
             "-c:a", "pcm_s16le", "-f", "wav", parte]
    subprocess.run(cmd, check=True, timeout=600)
    os.replace(parte, wav_path)


def _transcrever_lote(fontes, aud, trd, modelo):
    """Compatibilidade: a rota antiga (só WhisperX local) agora é
    `asr.transcrever_lote(modo="whisperx")` — cascata cuda/float16 →
    cuda/int8_float16 → cpu/int8 e modelo liberado antes do alinhamento."""
    return ASR.transcrever_lote(fontes, aud, trd, modo="whisperx",
                                modelo_whisper=modelo, torch_mod=torch)


def _diarizar_lote(fontes, aud, trd, token, wavs=None):
    from pyannote.audio import Pipeline
    import soundfile as sf

    pipe = Pipeline.from_pretrained("pyannote/speaker-diarization-3.1",
                                    use_auth_token=token)
    if torch.cuda.is_available():
        pipe.to(torch.device("cuda"))
    for i, f in enumerate(fontes):
        dp = os.path.join(trd, f"{f['id']}.diarizacao.json")
        if os.path.exists(dp):
            continue
        _p(i, len(fontes), "separando falantes (pyannote)")
        wav_path = ((wavs or {}).get(f["id"])
                    or os.path.join(aud, f"{f['id']}.wav"))
        # Pyannote 4 decodifica caminhos com TorchCodec. No Windows isso exige
        # DLLs FFmpeg shared e pode quebrar mesmo com o WAV valido. O pipeline
        # ja produz WAV PCM; decodificamos com soundfile e entregamos o tensor,
        # como a rota avulsa n1_diarizar.py ja faz.
        dados, sr = sf.read(wav_path, dtype="float32", always_2d=True)
        dia = pipe({"waveform": torch.from_numpy(dados.T).contiguous(),
                    "sample_rate": sr})
        turnos = [{"start": round(t.start, 3), "end": round(t.end, 3), "falante": sp}
                  for t, _, sp in dia.itertracks(yield_label=True)]
        json.dump({"turnos": turnos}, open(dp, "w", encoding="utf-8"))


CONF_PALAVRA_NUVEM = 0.5   # palavra da Eleven com confiança >= isto abre voz


def _asr_de_nuvem(transcript):
    """A transcrição veio da Eleven (ou do cache dela)?"""
    return str((transcript or {}).get("fonte") or "").strip().lower() == ELEVEN.FONTE


def _intervalos_das_palavras(palavras, conf_min=CONF_PALAVRA_NUVEM, vao=VAO_TAKE_S):
    """Intervalos [ini, fim] das palavras com confiança >= conf_min, agrupadas
    por vão <= `vao` (o mesmo critério que separa os takes). Palavra sem
    `score` conta como confiável."""
    ivs = []
    for w in palavras:
        try:
            a, b = float(w["start"]), float(w["end"])
        except (KeyError, TypeError, ValueError):
            continue
        sc = w.get("score")
        try:
            if sc is not None and float(sc) < conf_min:
                continue
        except (TypeError, ValueError):
            pass
        ivs.append([a, max(a, b)])
    ivs.sort()
    grupos = []
    for a, b in ivs:
        if grupos and a - grupos[-1][1] <= vao:
            grupos[-1][1] = max(grupos[-1][1], b)
        else:
            grupos.append([a, b])
    return grupos


def _intervalos_de_voz(transcript, vad):
    """Onde há voz para cortar takes. Com ASR local (WhisperX) = só o VAD, como
    sempre. Com a Eleven, = VAD ∪ intervalos das palavras dela: o Silero perde
    voz baixa/distante que a Eleven transcreveu com confiança alta, e essa
    palavra não pode sumir da entrega. O VAD continua sendo quem classifica
    pausas/respiros (`vaos`)."""
    segs = [[float(a), float(b)] for a, b in (vad.get("fala") or [])]
    if _asr_de_nuvem(transcript):
        palavras = [w for s in transcript.get("segmentos") or [] for w in s.get("words") or []]
        segs += _intervalos_das_palavras(palavras)
    return sorted(segs)


def _takes_de_fala(transcript, vad):
    """Funde trechos de fala separados por vãos <= VAO_TAKE_S; apara nas palavras.

    Cada take leva `pausa_fim` (s): o silêncio depois da última palavra até a
    próxima palavra da fonte (ou o fim do áudio); None quando não dá pra saber."""
    palavras = [w for s in transcript["segmentos"] for w in s["words"]]
    if not palavras:
        return []
    blocos = []
    for ini, fim in _intervalos_de_voz(transcript, vad):
        if blocos and ini - blocos[-1][1] <= VAO_TAKE_S:
            blocos[-1][1] = max(blocos[-1][1], fim)
        else:
            blocos.append([ini, fim])
    try:
        dur = float(vad.get("dur_s") or transcript.get("dur_s") or 0.0) or None
    except (TypeError, ValueError):
        dur = None
    inicios = sorted(float(w["start"]) for w in palavras)
    takes = []
    for ini, fim in blocos:
        ws = [w for w in palavras if ini - 0.3 <= (w["start"] + w["end"]) / 2 <= fim + 0.3]
        if not ws:
            continue
        fim_ult = float(ws[-1]["end"])
        seguinte = next((a for a in inicios if a >= fim_ult - 1e-6 and a > float(ws[-1]["start"])),
                        None)
        if seguinte is not None:
            pausa_fim = round(max(0.0, seguinte - fim_ult), 3)
        elif dur is not None:
            pausa_fim = round(max(0.0, dur - fim_ult), 3)
        else:
            pausa_fim = None
        takes.append({"in": max(0.0, ws[0]["start"] - PAD_IN_S),
                      "out": ws[-1]["end"] + PAD_OUT_S,
                      "texto": " ".join(w["word"].strip() for w in ws),
                      "palavras": ws, "pausa_fim": pausa_fim})
    return takes


def _sprite_do_take_fala(pasta, original, midia, src, in_s, out_s,
                         prazo=PRAZO_PREVIA_S):
    """Fallback de thumbnail pros takes de fala (achado da Rodada 1 de testes
    de usuário, 17/ago): o "caminho comum" de sprite (brain.visao.sprite via
    decupar_pipeline.py, chamado só na decupagem de MOVIMENTO) nunca roda pra
    fala — o card ficava sem prévia nenhuma. Aqui é o fallback: extrai um
    tile leve (mesma forma 4x3=12 frames que o navegador de takes já espera
    em background-size 400%/300%, ver takes.js:prepararFilmeSprite — não
    precisa ser muito, só pra dar pra ver o que tem no vídeo) do arquivo que
    o chamador passar em `original` — o `rodar` passa o PROXY quando ele já
    existe (`_leitura_da_previa`), senão o arquivo de origem. Nunca derruba
    o take se o ffmpeg falhar (arquivo ilegível, sem stream de vídeo etc.) nem
    se passar de `prazo` segundos — sem sprite é o mesmo estado de antes desta
    correção, não regressão."""
    if midia != "video":
        return None   # fonte só-áudio: nada pra ver
    tile_path = None
    try:
        dur = max(0.1, float(out_s) - float(in_s))
        nome = "%s_%s.jpg" % (re.sub(r"[^A-Za-z0-9_.-]", "_", src),
                              ("%.1f" % float(in_s)).replace(".", "_"))
        tile_path = os.path.join(pasta, "sprites", "fala", nome)
        with _prazo_do_ffmpeg(prazo):
            montar_tile(original, float(in_s), dur, tile_path, n=12, cols=4, cell_w=256)
        if not os.path.exists(tile_path):
            return None
        return "sprites/fala/" + nome
    except subprocess.TimeoutExpired:
        print(f"AVISO prévia de {src} passou de {prazo} s — o take fica sem prévia",
              flush=True)
        _apagar_quieto(tile_path)
        return None
    except Exception as e:
        print(f"AVISO sprite de fala falhou para {src}: {str(e)[:120]}", flush=True)
        return None


def _apagar_quieto(caminho):
    if caminho and os.path.exists(caminho):
        try:
            os.remove(caminho)
        except OSError:
            pass


@contextlib.contextmanager
def _prazo_do_ffmpeg(prazo):
    """Dá prazo ao ffmpeg de `brain.visao.sprite` SEM editar aquele módulo:
    troca o `_run` dele, só enquanto dura a prévia, por um com `timeout` (o
    `subprocess.run` mata o ffmpeg quando estoura e levanta TimeoutExpired)."""
    try:
        from brain.visao import sprite as _SPRITE
    except Exception:
        _SPRITE = None
    antigo = getattr(_SPRITE, "_run", None)
    if not prazo or antigo is None:
        yield
        return

    def _run_com_prazo(cmd):
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, timeout=prazo,
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))

    _SPRITE._run = _run_com_prazo
    try:
        yield
    finally:
        _SPRITE._run = antigo


def _leitura_da_previa(original, analise):
    """A prévia lê do PROXY quando ele existe (mesma duração, real-time) — o
    original 4K custava minutos no «montando entrega»; senão, do original."""
    if analise and analise != original and os.path.isfile(str(analise)):
        return analise
    return original


def _frac_diretor(take, turnos_min):
    if not turnos_min:
        return 0.0
    n = sum(1 for w in take["palavras"]
            if any(t["start"] <= (w["start"] + w["end"]) / 2 <= t["end"]
                   for t in turnos_min))
    return n / max(1, len(take["palavras"]))


def _falante_do_take(take, turnos):
    """Identifica quem ocupa mais tempo no bloco, sem alterar a transcricao."""
    por_falante = {}
    inicio, fim = float(take["in"]), float(take["out"])
    for turno in turnos or []:
        try:
            sobreposicao = max(
                0.0,
                min(fim, float(turno["end"]))
                - max(inicio, float(turno["start"])),
            )
            falante = str(turno.get("falante") or "")
        except (KeyError, TypeError, ValueError):
            continue
        if falante and sobreposicao > 0:
            por_falante[falante] = por_falante.get(falante, 0.0) + sobreposicao
    if not por_falante:
        return ""
    return max(sorted(por_falante), key=por_falante.get)


def _normal(palavra):
    return re.sub(r"[^\w]", "", str(palavra or "").lower())


def _turno_e_pergunta(textos):
    """Turno que termina em «?» ou abre com interrogativa/pedido de relato
    («o que», «como», «conta pra gente»…)."""
    if not textos:
        return False
    if str(textos[-1]).strip().endswith("?"):
        return True
    toks = [_normal(t) for t in textos[:3]]
    toks = [t for t in toks if t]
    for inter in _INTERROGATIVAS:
        if tuple(toks[:len(inter)]) == inter:
            return True
    return False


def _mediana(valores):
    v = sorted(valores)
    if not v:
        return 0.0
    m = len(v) // 2
    return v[m] if len(v) % 2 else (v[m - 1] + v[m]) / 2.0


def _analise_falantes(turnos, palavras):
    """Números que decidem quem é o diretor: tempo por falante, minoritário,
    fração do tempo dele, mediana dos turnos dele e fração de perguntas."""
    tempo = {}
    for t in turnos or []:
        try:
            f = str(t.get("falante") or "")
            d = max(0.0, float(t["end"]) - float(t["start"]))
        except (KeyError, TypeError, ValueError, AttributeError):
            continue
        if f:
            tempo[f] = tempo.get(f, 0.0) + d
    info = {"falantes": len(tempo), "minoritario": None, "frac_tempo": 0.0,
            "mediana_turno_s": 0.0, "frac_perguntas": 0.0, "turnos": 0}
    if len(tempo) < 2:
        return info
    total = sum(tempo.values()) or 1.0
    mino = min(sorted(tempo), key=tempo.get)
    turnos_min = [t for t in turnos if str(t.get("falante") or "") == mino]
    perguntas = 0
    for t in turnos_min:
        ini, fim = float(t["start"]), float(t["end"])
        textos = [w.get("word") for w in palavras or []
                  if ini - 0.05 <= (float(w["start"]) + float(w["end"])) / 2 <= fim + 0.05]
        if _turno_e_pergunta(textos):
            perguntas += 1
    info.update({"minoritario": mino, "frac_tempo": round(tempo[mino] / total, 3),
                 "mediana_turno_s": round(_mediana([float(t["end"]) - float(t["start"])
                                                    for t in turnos_min]), 2),
                 "frac_perguntas": round(perguntas / max(1, len(turnos_min)), 3),
                 "turnos": len(turnos_min)})
    return info


def _quem_e_diretor(turnos, palavras, ha_entrevistador="auto"):
    """O falante minoritário é o diretor atrás da câmera (as falas dele vão pro
    lixo)? Só se falar < 25 % do tempo E a mediana dos turnos dele for ≤ 6 s E
    ≥ 40 % dos turnos dele forem perguntas. Um casal 55/45 ou um 2º
    entrevistado narrando NÃO é diretor — as palavras dele ficam como
    `outra_voz` (marcador) pela limpeza. `ha_entrevistador` (config) força:
    True = o minoritário é o diretor; False = nunca há diretor.
    -> id do falante (rótulo da diarização) ou None."""
    info = _analise_falantes(turnos, palavras)
    mino = info["minoritario"]
    if not mino or ha_entrevistador is False:
        return None
    if ha_entrevistador is True:
        return mino
    if (info["frac_tempo"] < DIRETOR_MAX_FRAC_TEMPO
            and info["mediana_turno_s"] <= DIRETOR_MAX_MEDIANA_TURNO_S
            and info["frac_perguntas"] >= DIRETOR_MIN_FRAC_PERGUNTAS):
        return mino
    return None


def _carimbar_falantes(palavras, turnos):
    """Palavra sem `falante` (WhisperX) ganha o do turno da diarização que
    contém o meio dela — é o que a limpeza usa para `outra_voz`. A Eleven já
    manda o falante por palavra; esse fica como veio."""
    if not turnos:
        return
    for w in palavras or []:
        if w.get("falante"):
            continue
        try:
            meio = (float(w["start"]) + float(w["end"])) / 2
        except (KeyError, TypeError, ValueError):
            continue
        for t in turnos:
            try:
                if float(t["start"]) <= meio <= float(t["end"]):
                    w["falante"] = str(t.get("falante") or "") or None
                    break
            except (KeyError, TypeError, ValueError):
                continue
        if w.get("falante") is None:
            w.pop("falante", None)


# ------------------------------------------------------------ custos
def _zerar_custos():
    _CUSTO_RODADA.update({"eleven_usd": 0.0, "openrouter_usd": 0.0, "jev_usd": 0.0,
                          "estimado": False})


def _somar_custo(categoria, valor, estimado):
    try:
        _CUSTO_RODADA[categoria + "_usd"] += float(valor or 0.0)
    except (TypeError, ValueError, KeyError):
        pass
    if estimado:
        _CUSTO_RODADA["estimado"] = True


def _registrador(categoria):
    """Callback de custo que soma na rodada e grava em custos.jsonl pelo
    `registrar_custo` do módulo (buscado na hora — os testes trocam)."""
    def _registrar(ferramenta, modelo, unidade, valor, **kwargs):
        _somar_custo(categoria, valor, kwargs.get("estimado"))
        return registrar_custo(ferramenta, modelo, unidade, valor, **kwargs)
    return _registrar


def _custo_da_rodada():
    c = dict(_CUSTO_RODADA)
    usd = c["eleven_usd"] + c["openrouter_usd"] + c["jev_usd"]
    return {"usd": round(usd, 6), "estimado": bool(c["estimado"] or c["eleven_usd"] > 0),
            "eleven_usd": round(c["eleven_usd"], 6),
            "openrouter_usd": round(c["openrouter_usd"], 6),
            "jev_usd": round(c["jev_usd"], 6)}


def _qwen_grupos(takes_glob):
    """Uma chamada: agrupa tentativas repetidas + marca incompletas/bastidor.

    Rota LEGADA (Qwen3, `--modelo-ia qwen/qwen3-235b-a22b-2507`): passa pelo
    cliente comum `brain.ia.openrouter` em modo legado (`politica=None`) — o
    corpo sai byte a byte igual ao de sempre, com as mesmas 3 tentativas
    (espera 4 s / 8 s) e o mesmo registro de custo «narrativa»."""
    from brain.ia import openrouter as OR

    key = _key_openrouter()
    if not key:
        return None
    itens = [{"id": i, "fonte": t["src"], "texto": t["texto"][:400]}
             for i, t in enumerate(takes_glob)]
    prompt = (
        "Estas são falas transcritas de takes BRUTOS de depoimento/entrevista em "
        "português, na ordem de gravação. O entrevistado às vezes regrava a mesma "
        "fala várias vezes (tentativas). Responda SÓ um objeto JSON:\n"
        '{"grupos": [[ids da MESMA fala tentada de novo]], '
        '"incompletas": [ids de tentativa abortada/cortada no meio], '
        '"bastidor": [ids que são conversa de bastidor/instrução de gravação, '
        "não depoimento]}\n"
        "Regras: só agrupe quando o CONTEÚDO é claramente a mesma fala regravada "
        "(mesmo assunto reformulado conta). Fala única não entra em grupos. "
        "Ids fora de qualquer lista são depoimento normal.\n\nTAKES:\n"
        + json.dumps(itens, ensure_ascii=False))
    registrar = _registrador("openrouter")
    for tent in range(3):
        try:
            # catálogo vazio = «modelo fora do catálogo»: temperature vai, como
            # sempre foi (o legado não depende do catálogo vivo)
            resposta = OR.chat(
                MODELO_QWEN, [{"role": "user", "content": prompt}], chave=key,
                url=API_URL, timeout=180, retries=1, registrar=registrar,
                ferramenta="narrativa", detalhe="agrupamento de falas",
                politica=None, temperatura=0, max_tokens=2000, json_objeto=True,
                catalogo={"modelos": []})
            txt = resposta["texto"]
            m = re.search(r"\{.*\}", txt, re.S)
            out = json.loads(m.group(0) if m else txt)
            return {"grupos": [list(map(int, g)) for g in out.get("grupos", [])],
                    "incompletas": set(map(int, out.get("incompletas", []))),
                    "bastidor": set(map(int, out.get("bastidor", [])))}
        except Exception as e:
            print(f"AVISO qwen tentativa {tent+1}: {str(e)[:100]}", flush=True)
            time.sleep(4 * (tent + 1))
    return None


def _grupos_local(takes_glob):
    """Fallback sem OpenRouter: similaridade de texto em janela de vizinhança."""
    grupos, usado = [], set()
    for i, a in enumerate(takes_glob):
        if i in usado:
            continue
        g = [i]
        for j in range(i + 1, min(i + 7, len(takes_glob))):
            if j in usado:
                continue
            r = difflib.SequenceMatcher(None, a["texto"].lower(),
                                        takes_glob[j]["texto"].lower()).ratio()
            if r >= 0.6:
                g.append(j)
                usado.add(j)
        if len(g) > 1:
            usado.update(g)
            grupos.append(g)
    return {"grupos": grupos, "incompletas": set(), "bastidor": set()}


def _texto_limpo(take):
    """Texto do take SEM as palavras que a limpeza manda cortar (`vicio`)."""
    palavras = take.get("palavras") or []
    if not palavras:
        return str(take.get("texto") or "")
    return " ".join(str(w.get("word") or "").strip() for w in palavras
                    if not w.get("vicio")).strip()


def _fecha_take(take):
    unidades = take.get("unidades") or []
    if unidades:
        return bool(unidades[-1].get("fecha"))
    ultima = str(((take.get("palavras") or [{}])[-1] or {}).get("word") or "").strip()
    return ultima.endswith((".", "!", "?", "…"))


def _itens_grupos_ia(takes_glob):
    return [{"id": i, "fonte": t.get("src"), "texto": _texto_limpo(t)[:400],
             "dur_s": round(max(0.0, float(t["out"]) - float(t["in"])), 1),
             "fecha": _fecha_take(t)}
            for i, t in enumerate(takes_glob)]


def _instr_grupos():
    from brain.ia import grupos_fala as GF
    return (GF.INSTRUCOES + " Cada take traz `dur_s` (duração) e `fecha` "
            "(true = termina fechando a frase; false = pode ter sido cortado). "
            "O texto já vem sem as hesitações.")


CACHE_GRUPOS_VERSAO = 1


def pasta_cache_grupos(livro=None, cache_asr=None):
    """Onde a resposta da IA de grupos fica guardada: `<livro>/.ia_cache/grupos`
    (projeto) ou, na bancada (sem livro, com `--cache-asr`), na raiz da bancada
    = a pasta-mãe do cache da transcrição. Sem nenhum dos dois: sem cache."""
    if livro:
        return os.path.join(str(livro), ".ia_cache", "grupos")
    if cache_asr:
        base = os.path.dirname(os.path.abspath(str(cache_asr).rstrip("/\\")))
        return os.path.join(base, ".ia_cache", "grupos")
    return None


def chave_cache_grupos(takes_glob, modelo, esforco="low"):
    """sha1 da ENTRADA da IA de grupos (modelo, esforço, instrução, esquema e os
    itens exatamente como vão no pedido)."""
    from brain.ia import grupos_fala as GF
    corpo = {"v": CACHE_GRUPOS_VERSAO, "modelo": str(modelo), "esforco": str(esforco),
             "instr": _instr_grupos(), "esquema": GF.ESQUEMA_GRUPOS,
             "itens": _itens_grupos_ia(takes_glob)}
    return hashlib.sha1(json.dumps(corpo, ensure_ascii=False, sort_keys=True,
                                   default=_json_padrao).encode("utf-8")).hexdigest()


def _gravar_cache_grupos(arq, dado):
    """Grava atômico (temporário + replace), sem .bak: é só cache."""
    tmp = "%s.%d.tmp" % (arq, os.getpid())
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(dado, fh, ensure_ascii=False)
    os.replace(tmp, arq)


def _grupos_ia_com_cache(takes_glob, modelo, session_id=None, pasta_cache=None,
                         sem_cache=False, esforco="low"):
    """`_grupos_ia` com cache em disco por hash da entrada: mesma entrada →
    mesma resposta (rodadas reprodutíveis e sem custo). `sem_cache` força a
    chamada e regrava. -> (resposta | None, "cache"|"ia"|None)"""
    arq = None
    if pasta_cache and takes_glob:
        arq = os.path.join(pasta_cache, chave_cache_grupos(takes_glob, modelo, esforco) + ".json")
        if not sem_cache and os.path.isfile(arq):
            try:
                doc = json.load(open(arq, encoding="utf-8"))
                r = doc["resposta"]
                return ({"grupos": [list(g) for g in r.get("grupos") or []],
                         "incompletas": set(r.get("incompletas") or []),
                         "bastidor": set(r.get("bastidor") or [])}, "cache")
            except Exception:  # noqa: BLE001 — cache ruim = pergunta de novo
                pass
    res = _grupos_ia(takes_glob, modelo, session_id=session_id)
    if res is None:
        return None, None
    if arq:
        try:
            os.makedirs(pasta_cache, exist_ok=True)
            _gravar_cache_grupos(arq, {
                "modelo": str(modelo), "em": time.strftime("%Y-%m-%dT%H:%M:%S"),
                "resposta": {"grupos": [sorted(int(x) for x in g) for g in res.get("grupos") or []],
                             "incompletas": sorted(int(x) for x in res.get("incompletas") or []),
                             "bastidor": sorted(int(x) for x in res.get("bastidor") or [])}})
        except Exception:  # noqa: BLE001 — disco cheio não para a fala
            pass
    return res, "ia"


def _grupos_ia(takes_glob, modelo, session_id=None, esforco="low"):
    """Grupos de retake pelo cliente comum (`brain.ia`), padrão GPT-6 Luna:
    json_schema `{grupos, incompletas, bastidor}`, política da fala (sem coleta
    de dados, parâmetros exigidos), transcrição PRIMEIRO, texto LIMPO (sem as
    palavras `vicio`) + duração e «fecha a frase» por take, ids saneados.
    Custo como «narrativa» / «agrupamento de falas». None = sem chave ou a IA
    não serviu (o chamador cai na similaridade local)."""
    from brain.ia import grupos_fala as GF
    from brain.ia import openrouter as OR

    key = _key_openrouter()
    if not key:
        return None
    if not takes_glob:
        return {"grupos": [], "incompletas": set(), "bastidor": set()}
    itens = _itens_grupos_ia(takes_glob)
    instr = _instr_grupos()
    try:
        resposta = OR.chat_json(
            modelo, GF.ESQUEMA_GRUPOS,
            dado="TAKES:\n" + json.dumps(itens, ensure_ascii=False),
            usuario=instr, chave=key, esforco=esforco, max_tokens=GF.MAX_TOKENS,
            temperatura=0, session_id=session_id, registrar=_registrador("openrouter"),
            ferramenta="narrativa", detalhe="agrupamento de falas", timeout=180,
            retries=3, nome_esquema="grupos_de_fala",
            aviso=lambda t: print("AVISO grupos: " + t, flush=True))
    except Exception as e:  # noqa: BLE001 — IA fora do ar não para a fala
        print(f"AVISO agrupamento pela IA falhou: {str(e)[:120]}", flush=True)
        return None
    return GF.sanear(resposta["dados"], len(takes_glob))


# ------------------------------------------------ passos 6–7 (fala 2.0, F4)
# Take inteiro só vira retake de outro pela emenda de unidades
# (`variantes.grupos_entre_takes`) quando as unidades casadas cobrem quase
# todo UM dos dois takes — um take longo nunca perde para um vizinho só
# porque a frase da ponta se parece.
COBERTURA_EMENDA_TAKE = 0.6
PAUSA_LONGA_S = 0.7     # `qualidade.pausas_longas`: vão interno que se nota
ARQUIVO_DECISOES = os.path.join("analise_fala", "decisoes_motor.jsonl")
MOTIVO_LIXO_LEIGO = {"bastidor": "conversa de bastidor", "diretor": "voz do diretor",
                     "incompleta": "tentativa abortada", "pista": "só pista de retake"}
# «incompleta» da IA de grupos (25/09, bancada DEPOIMENTOS: 10 depoimentos bons no
# lixo só por isso) NUNCA manda sozinha para o lixo. Frase fechada (pontuação
# final ou pausa >= RESPIRO_FIM_S depois da última palavra, com >= 4 palavras)
# segue como qualquer take (ouro/variação); aberta vai para a DÚVIDA; lixo só
# se além disso for bastidor/diretor ou tiver < CURTO_PALAVRAS palavras.
MOTIVO_INCOMPLETA_DUVIDA = "incompleta → dúvida"
RESPIRO_FIM_S = 0.45
PALAVRAS_FECHADA = 4
_FIM_FRASE = re.compile(r"[.!?…]+[\"'”’)]*$")


def _logar_decisao(pasta, registro):
    """Uma linha em `<pasta>/analise_fala/decisoes_motor.jsonl` (o mesmo
    arquivo onde o Jev registra as perguntas dele). Sem texto de fala: só
    índices de take, notas e o que foi aplicado. Falha de disco não para."""
    try:
        caminho = os.path.join(pasta, ARQUIVO_DECISOES)
        os.makedirs(os.path.dirname(caminho), exist_ok=True)
        linha = dict({"ts": time.strftime("%Y-%m-%dT%H:%M:%S")}, **registro)
        with open(caminho, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(linha, ensure_ascii=False, separators=(",", ":"),
                                default=_json_padrao) + "\n")
    except Exception:  # noqa: BLE001
        pass


class _Uniao(object):
    """União-busca de índices de take (grupos transitivos)."""

    def __init__(self):
        self.pai = {}

    def achar(self, x):
        self.pai.setdefault(x, x)
        while self.pai[x] != x:
            self.pai[x] = self.pai[self.pai[x]]
            x = self.pai[x]
        return x

    def unir(self, a, b):
        ra, rb = self.achar(a), self.achar(b)
        if ra != rb:
            self.pai[max(ra, rb)] = min(ra, rb)

    def grupos(self):
        por = {}
        for x in list(self.pai):
            por.setdefault(self.achar(x), []).append(x)
        return sorted((sorted(g) for g in por.values() if len(g) > 1), key=lambda g: g[0])


def _json_padrao(obj):
    if isinstance(obj, (set, tuple)):
        return sorted(obj) if isinstance(obj, set) else list(obj)
    return str(obj)


def _juizes_variantes(jev_ef, pasta, sessao):
    """(juiz do agrupamento, juiz do desempate) no formato de `variantes`.

    off → nenhum; auto → só o desempate (empate < 0,05 entre as melhores);
    on → os dois (a zona cinzenta do agrupamento também pergunta). Sem chave
    da OpenRouter não há juiz — nada é pago e a regra decide (a última)."""
    if jev_ef not in ("auto", "on"):
        return None, None
    chave = _key_openrouter()
    if not chave:
        return None, None
    juiz = {"modo": "on", "chave": chave, "registrar": _registrador("jev"),
            "log": pasta, "session_id": sessao}
    return (juiz if jev_ef == "on" else None), juiz


def _variantes_no_take(takes_glob, perfil, juiz_grupos, juiz_escolha):
    """Variantes DENTRO de cada take (`variantes.grupos_no_take` + escolha):
    as unidades ganham grupo_variante/papel/rank/score e as palavras das
    tentativas não escolhidas no mesmo take viram `reinicio` (vicio no
    natural/limpo, marcador no verbatim). Muda `takes_glob` no lugar."""
    from brain.falas import variantes as VAR
    novo, rel = VAR.aplicar_no_manifesto(
        {"takes": takes_glob, "limpeza": {"perfil": perfil}},
        {"perfil": perfil, "jev": juiz_grupos, "jev_escolha": juiz_escolha,
         "so_no_take": True})
    for tk, feito in zip(takes_glob, novo.get("takes") or []):
        tk["unidades"] = feito.get("unidades") or []
        tk["palavras"] = feito.get("palavras") or []
    return novo.get("variantes") or {}, rel


def _grupos_emenda(takes_glob, juiz_grupos):
    """Grupos de TAKES a partir das unidades casadas na emenda entre takes da
    mesma fonte (`variantes.grupos_entre_takes`). Só liga dois takes quando
    as unidades casadas cobrem ≥ COBERTURA_EMENDA_TAKE das palavras de um
    deles. -> (grupos [[t...]], relatório do juiz, avisos)."""
    from brain.falas import variantes as VAR
    ag = VAR.grupos_entre_takes(takes_glob, jev=juiz_grupos)
    uf = _Uniao()
    for g in ag.get("grupos") or []:
        por_take = {}
        for t, k in g:
            por_take.setdefault(t, set()).add(k)
        cobertos = {}
        for t, ks in por_take.items():
            tk = takes_glob[t]
            us = tk.get("unidades") or []
            n = len(tk.get("palavras") or []) or 1
            casadas = sum(int(us[k]["i1"]) - int(us[k]["i0"]) for k in ks if k < len(us))
            cobertos[t] = casadas / float(n)
        ts = sorted(por_take)
        for a in ts:
            for b in ts:
                if a < b and max(cobertos[a], cobertos[b]) >= COBERTURA_EMENDA_TAKE:
                    uf.unir(a, b)
    return uf.grupos(), ag.get("jev") or {}, ag.get("avisos") or []


def _unir_grupos(n, *listas):
    """União (transitiva) de várias listas de grupos de índices de take;
    índice fora de 0..n-1 é descartado (resposta de IA malformada)."""
    uf = _Uniao()
    for lista in listas:
        for g in lista or []:
            try:
                ids = sorted(set(int(x) for x in g))
            except (TypeError, ValueError):
                continue
            ids = [i for i in ids if 0 <= i < n]
            for a, b in zip(ids, ids[1:]):
                uf.unir(a, b)
    return uf.grupos()


def _ids_validos(ids, n):
    """Conjunto de índices de take 0..n-1 (o resto da resposta é ignorado)."""
    out = set()
    for x in ids or []:
        try:
            i = int(x)
        except (TypeError, ValueError):
            continue
        if 0 <= i < n:
            out.add(i)
    return out


def _unidade_tem_conteudo(u, palavras):
    for w in palavras[int(u.get("i0", 0)):int(u.get("i1", 0))]:
        if isinstance(w, dict) and w.get("vicio_tipo") != "hesitacao":
            return True
    return False


def _so_pistas(tk):
    """Take cujas unidades com conteúdo são todas pista de retake («desculpa,
    vou de novo»): não tem fala nenhuma para aproveitar."""
    pal = tk.get("palavras") or []
    us = [u for u in tk.get("unidades") or [] if _unidade_tem_conteudo(u, pal)]
    return bool(us) and all("pista_retake" in (u.get("flags") or []) for u in us)


def _take_completo(tk):
    from brain.falas import variantes as VAR
    us = tk.get("unidades") or []
    if not us:
        return _fecha_take(tk)
    ult = us[-1]
    return (bool(ult.get("fecha")) and "incompleta" not in (ult.get("flags") or [])
            and not VAR.reticencias(tk.get("texto")))


def _qualidade(tk, incompleta_ia=False):
    """`qualidade{asr_media, vicios_por_min, palavras_por_s, pausas_longas,
    completa}` do take (a heurística do livro e o painel leem)."""
    pal = [w for w in tk.get("palavras") or [] if isinstance(w, dict)]
    dur = max(0.1, float(tk["out"]) - float(tk["in"]))
    notas = []
    for w in pal:
        try:
            if w.get("score") is not None:
                notas.append(float(w["score"]))
        except (TypeError, ValueError):
            continue
    return {"asr_media": round(sum(notas) / len(notas), 3) if notas else None,
            "vicios_por_min": round(sum(1 for w in pal if w.get("vicio")) / (dur / 60.0), 2),
            "palavras_por_s": round(len(pal) / dur, 2),
            "pausas_longas": sum(1 for p in tk.get("pausas") or []
                                 if float(p.get("dur") or 0.0) >= PAUSA_LONGA_S),
            "completa": bool(_take_completo(tk) and not incompleta_ia)}


def _membro_take(t, tk):
    """Um take inteiro como membro de `variantes.escolher`: a «unidade» cobre
    o take todo, fecha/incompleta vêm da última unidade."""
    us = tk.get("unidades") or []
    ult = us[-1] if us else {}
    pal = tk.get("palavras") or []
    flags = ["incompleta"] if "incompleta" in (ult.get("flags") or []) else []
    unidade = {"id": "take%d" % t, "h": t, "i0": 0, "i1": len(pal),
               "in": float(tk["in"]), "out": float(tk["out"]),
               "texto": tk.get("texto") or "",
               "fecha": bool(ult.get("fecha")) if us else _fecha_take(tk),
               "flags": flags}
    return {"id": str(t), "t": t, "k": 0, "unidade": unidade, "palavras": pal,
            "pausas": tk.get("pausas") or [], "fonte": tk.get("src"), "ordem": t}


def _frase_fechada(tk):
    """O take termina fechando a frase: >= PALAVRAS_FECHADA palavras e a última
    com pontuação final, ou silêncio >= RESPIRO_FIM_S depois dela (`pausa_fim`)."""
    pal = [w for w in tk.get("palavras") or [] if isinstance(w, dict)]
    if len(pal) < PALAVRAS_FECHADA:
        return False
    if _FIM_FRASE.search(str(pal[-1].get("word") or "").strip()):
        return True
    try:
        return tk.get("pausa_fim") is not None and float(tk["pausa_fim"]) >= RESPIRO_FIM_S
    except (TypeError, ValueError):
        return False


def _motivo_lixo(i, tk, res):
    if i in res["bastidor"] and _bastidor_corroborado(i, tk, res):
        return "bastidor"
    if tk["frac_diretor"] >= DIRETOR_FRAC:
        return "diretor"
    if i in res["incompletas"] and len(tk.get("palavras") or []) < CURTO_PALAVRAS:
        return "incompleta"
    if _so_pistas(tk):
        return "pista"
    return None


# Pedaço (25/09, bancada DEPOIMENTOS): num grupo, o trecho que é só um pedaço de
# outro trecho do grupo nunca fica ouro — vai para «variação».
PEDACO_COBERTURA = 0.4      # dur(menor) <= 40 % da dur(maior)
PEDACO_PALAVRAS = 6         # <= 6 palavras quando o maior tem >= 3× mais
PEDACO_FATOR_PALAVRAS = 3


def _tokens_take(tk):
    return [t for t in (UNIDADES.normalizar(w.get("word")) for w in tk.get("palavras") or []
                        if isinstance(w, dict)) if t]


def _dur_take(tk):
    return max(0.0, float(tk["out"]) - float(tk["in"]))


def _e_pedaco(menor, maior):
    """`menor` é pedaço de `maior`: texto contido nele (sequência contígua de
    palavras), ou duração <= PEDACO_COBERTURA da dele, ou <= PEDACO_PALAVRAS
    palavras quando o maior tem >= PEDACO_FATOR_PALAVRAS× mais."""
    ta, tb = _tokens_take(menor), _tokens_take(maior)
    if not ta or len(tb) <= len(ta):
        return False
    if (" " + " ".join(ta) + " ") in (" " + " ".join(tb) + " "):
        return True
    db = _dur_take(maior)
    if db > 0 and _dur_take(menor) <= PEDACO_COBERTURA * db:
        return True
    return len(ta) <= PEDACO_PALAVRAS and len(tb) >= PEDACO_FATOR_PALAVRAS * len(ta)


def _pedacos_do_grupo(g, takes_glob, fora_de):
    """{t: maior} — para cada membro, o maior membro VÁLIDO (fora do lixo e da
    dúvida) do qual ele é pedaço. O maior válido nunca é pedaço de ninguém."""
    validos = [t for t in g if not fora_de[t]]
    out = {}
    for t in g:
        cands = [m for m in validos if m != t and _e_pedaco(takes_glob[t], takes_glob[m])]
        if cands:
            out[t] = max(cands, key=lambda m: (len(_tokens_take(takes_glob[m])),
                                               _dur_take(takes_glob[m]), -m))
    return out


# «bastidor» vindo SÓ da IA de grupos (25/09, bancada DEPOIMENTOS: a mesma entrada
# deu 19 e 28 bastidores em duas rodadas) precisa de corroboração para ir ao
# lixo: voz do diretor, pista lexical de retake/bastidor, ou o Jev (noul
# >= LIMIAR_JEV_BASTIDOR). Sem ela, vai para a dúvida.
MOTIVO_BASTIDOR_DUVIDA = "bastidor (IA) → dúvida"
LIMIAR_JEV_BASTIDOR = 0.7
PISTAS_BASTIDOR = (
    "peraí", "perai", "pera aí", "pera lá", "espera aí", "de novo", "corta", "corta essa",
    "desculpa", "errei", "me perdi", "vou repetir", "deixa eu repetir", "posso repetir",
    "deixa eu refazer", "tá gravando", "ta gravando", "está gravando", "tá gravado",
    "gravando", "pode começar", "posso começar", "pode falar", "já pode")
INSTR_JEV_BASTIDOR = (
    "The PASSAGE comes from the raw footage of an event video, where people give "
    "short testimonies to the camera. Is this off-camera/backstage talk (instructions, "
    "setup, chatting with the crew, asking to start over) rather than a testimony?")
CRIT_JEV_BASTIDOR = {
    "true": "YES when the passage is mostly backstage talk that would never be used in the edit.",
    "false": "NO when the passage is a testimony (even with stumbles or a restart inside it)."}
FERRAMENTA_JEV_BASTIDOR = "falas_variantes"


def _pistas_bastidor_norm():
    return [" ".join(t for t in (UNIDADES.normalizar(x) for x in p.split()) if t)
            for p in PISTAS_BASTIDOR]


def _pista_de_bastidor(tk):
    """Pista lexical: unidade com `pista_retake` ou uma das PISTAS_BASTIDOR no texto."""
    if any("pista_retake" in (u.get("flags") or []) for u in tk.get("unidades") or []
           if isinstance(u, dict)):
        return True
    texto = " " + " ".join(_tokens_take(tk)) + " "
    return any((" " + g + " ") in texto for g in _pistas_bastidor_norm() if g)


def _bastidor_corroborado(i, tk, res):
    if float(tk.get("frac_diretor") or 0.0) >= DIRETOR_FRAC or _pista_de_bastidor(tk):
        return True
    nota = (res.get("bastidor_jev") or {}).get(i)
    try:
        return nota is not None and float(nota) >= LIMIAR_JEV_BASTIDOR
    except (TypeError, ValueError):
        return False


def _jev_bastidor(takes_glob, res, juiz, pasta):
    """Pergunta ao Jev (em lote, com cache) só sobre os «bastidor» da IA que
    ainda não têm corroboração local. -> {i: nota do SIM}. Sem juiz: {}."""
    if not juiz or not juiz.get("chave"):
        return {}
    alvos = [i for i in sorted(res.get("bastidor") or ())
             if 0 <= i < len(takes_glob)
             and float(takes_glob[i].get("frac_diretor") or 0.0) < DIRETOR_FRAC
             and not _pista_de_bastidor(takes_glob[i])]
    if not alvos:
        return {}
    try:
        from brain.ia import jev as JEV
        pergunta = {"bastidor": JEV.noul(INSTR_JEV_BASTIDOR, CRIT_JEV_BASTIDOR)}
        itens = [{"id": str(i), "state": {"passage": str(takes_glob[i].get("texto") or "")[:2000]}}
                 for i in alvos]
        r = JEV.em_lotes(itens, pergunta, chave=juiz["chave"], registrar=juiz.get("registrar"),
                         ferramenta=FERRAMENTA_JEV_BASTIDOR, detalhe="bastidor da IA de grupos",
                         log=pasta, etapa="bastidor", session_id=juiz.get("session_id"))
    except Exception as e:  # noqa: BLE001 — sem juiz, a regra decide (dúvida)
        print(f"AVISO juiz do bastidor indisponível: {str(e)[:120]}", flush=True)
        return {}
    out = {}
    for i in alvos:
        v = ((((r or {}).get("itens") or {}).get(str(i)) or {}).get("respostas") or {}).get("bastidor")
        try:
            if isinstance(v, dict) and v.get("valor") is not None:
                out[i] = float(v["valor"])
        except (TypeError, ValueError):
            continue
    return out


def _motivo_duvida(i, tk, res):
    """Take que não é lixo mas também não concorre: «bastidor» da IA sem
    corroboração, ou «incompleta» da IA com a frase aberta."""
    if i in res["bastidor"]:
        return MOTIVO_BASTIDOR_DUVIDA
    if _incompleta_em_duvida(i, tk, res):
        return MOTIVO_INCOMPLETA_DUVIDA
    return None


def _incompleta_em_duvida(i, tk, res):
    """A IA disse «incompleta», o take não é lixo por outro motivo e a frase
    não fecha → vai para a dúvida (não concorre no grupo)."""
    return i in res["incompletas"] and not _frase_fechada(tk)


def _fmt_nota(x):
    return ("%.2f" % float(x)).replace(".", ",")


def _pilhas_por_score(takes_glob, grupos, res, juiz_escolha):
    """Passo 7 — pilhas pela NOTA (substitui «a última vence»).

    Em cada grupo de retake, os takes de bastidor/diretor/só-pista (e a
    «incompleta» da IA com < 3 palavras) vão para o lixo e não concorrem; a
    «incompleta» da IA cuja frase não fecha (`_frase_fechada`) vai para a
    dúvida (`motivo_pilha` «incompleta → dúvida») e também não concorre;
    entre os outros, `variantes.escolher` (vetos: incompleta nunca vence
    completa, 1 palavra nunca vence quando há alternativa; Δ < 0,05 → juiz se
    houver, senão a ÚLTIMA). Vencedora = ouro, as outras = variação. Fora de
    grupo: lixo/dúvida pelos mesmos motivos; < 3 palavras = dúvida; o resto =
    ouro.
    -> (pilha_de {i: pilha}, motivo_de {i: motivo_pilha}, variante_de {i:
    dict}, decisoes [...], relatório do juiz)."""
    from brain.falas import variantes as VAR
    pilha_de, motivo_de, variante_de, decisoes = {}, {}, {}, []
    jev_rel = {"consultas": 0, "respondidas": 0, "custo": 0.0}
    lixo_de = {i: _motivo_lixo(i, tk, res) for i, tk in enumerate(takes_glob)}
    duvida_de = {i: (None if lixo_de[i] else _motivo_duvida(i, tk, res))
                 for i, tk in enumerate(takes_glob)}
    fora_de = dict((i, lixo_de[i] or ("duvida" if duvida_de[i] else None))
                   for i in lixo_de)
    for gi, g in enumerate(grupos, 1):
        membros = {t: _membro_take(t, takes_glob[t]) for t in g}
        validos = [t for t in g if not fora_de[t]]
        esc = None
        if validos:
            esc = VAR.escolher([membros[t] for t in validos], jev=juiz_escolha)
            for k in ("consultas", "respondidas", "custo"):
                jev_rel[k] += (esc.get("jev") or {}).get(k) or 0
        vencedora = int(esc["escolhida"]) if esc and esc.get("escolhida") is not None else None
        ranking = list((esc or {}).get("ranking") or [])
        pedaco_de = _pedacos_do_grupo(g, takes_glob, fora_de)
        vencedora_nota = vencedora
        motivo_venc = None
        if vencedora in pedaco_de:
            # a vencedora era só um pedaço: fica a melhor versão inteira
            alt = next((int(r["id"]) for r in ranking
                        if not fora_de[int(r["id"])] and int(r["id"]) not in pedaco_de), None)
            if alt is not None:
                ranking.sort(key=lambda r: int(r["id"]) != alt)
                motivo_venc = "a versão inteira (a de maior nota era pedaço dela)"
                vencedora = alt
        invalidos = sorted((t for t in g if fora_de[t]),
                           key=lambda t: (-VAR.score(membros[t], list(membros.values())), t))
        for t in invalidos:
            ranking.append({"id": str(t), "score": VAR.score(membros[t], list(membros.values())),
                            "veto": fora_de[t]})
        nota_venc = None
        for r in ranking:
            if vencedora is not None and int(r["id"]) == vencedora:
                nota_venc = r["score"]
        for rank, r in enumerate(ranking, 1):
            t = int(r["id"])
            escolhida = t == vencedora
            if lixo_de[t]:
                pilha_de[t], motivo_de[t] = "lixo", lixo_de[t]
                motivo = "descartada: %s" % MOTIVO_LIXO_LEIGO[lixo_de[t]]
            elif duvida_de[t]:
                pilha_de[t], motivo_de[t] = "duvida", duvida_de[t]
                motivo = ("na dúvida: a IA achou que é bastidor"
                          if duvida_de[t] == MOTIVO_BASTIDOR_DUVIDA else
                          "na dúvida: a frase parece não terminar")
            elif t in pedaco_de and t == vencedora_nota:
                # teria ficado ouro pela nota, mas é só um pedaço do maior
                pilha_de[t], motivo_de[t] = "variacao", "pedaço de %d" % pedaco_de[t]
                motivo = "pedaço de %d" % pedaco_de[t]
            elif escolhida:
                pilha_de[t], motivo_de[t] = "ouro", "vencedora"
                motivo = (motivo_venc or esc["motivo"]) if len(validos) > 1 else                     "a única versão válida do grupo"
            else:
                pilha_de[t], motivo_de[t] = "variacao", "variacao"
                veto = r.get("veto")
                if veto == "incompleta":
                    motivo = "vetada: frase incompleta"
                elif veto == "uma_palavra":
                    motivo = "vetada: uma palavra só"
                else:
                    motivo = "ficou outra versão (nota %s × %s)" % (
                        _fmt_nota(r["score"]), _fmt_nota(nota_venc if nota_venc is not None else 0))
            variante_de[t] = {"grupo": gi, "rank": rank, "de": len(g),
                              "score": round(float(r["score"]), 4), "escolhida": escolhida,
                              "criterio": ("pedaco" if motivo_venc else
                                           (esc or {}).get("criterio") if esc else None),
                              "motivo": motivo}
        decisoes.append({"grupo": gi, "membros": list(g), "validos": validos,
                         "descartados": dict((t, lixo_de[t]) for t in g if lixo_de[t]),
                         "duvida": [t for t in g if duvida_de[t]],
                         "pedacos": dict(pedaco_de),
                         "escolhida": vencedora,
                         "criterio": "pedaco" if motivo_venc else (esc or {}).get("criterio"),
                         "motivo": ("nenhuma versão válida" if not esc else
                                    (motivo_venc or esc["motivo"]) if len(validos) > 1 else
                                    "a única versão válida do grupo"),
                         "ranking": [[int(r["id"]), round(float(r["score"]), 4)] for r in ranking]})
    for i, tk in enumerate(takes_glob):
        if i in pilha_de:
            continue
        if lixo_de[i]:
            pilha_de[i], motivo_de[i] = "lixo", lixo_de[i]
        elif duvida_de[i]:
            pilha_de[i], motivo_de[i] = "duvida", duvida_de[i]
        elif len(tk["palavras"]) < CURTO_PALAVRAS:
            pilha_de[i], motivo_de[i] = "duvida", "curta"
        else:
            pilha_de[i], motivo_de[i] = "ouro", "unica"
    jev_rel["custo"] = round(jev_rel["custo"], 6)
    return pilha_de, motivo_de, variante_de, decisoes, jev_rel


def _heuristica_no_livro(livro, escopo):
    """Com --livro: recalcula a nota heurística dos trechos DESTA entrega em
    `<livro>/falas/melhores.json`, sob a trava do próprio arquivo, fundindo
    com o que já existe (notas de IA/Jev e de outras entregas ficam). Mesmo
    gravador do `ranquear_falas_cli`. Nunca derruba a entrega."""
    if not livro or not escopo:
        return 0
    try:
        from brain.falas import heuristica as HEUR
        from brain.falas import ranquear_falas_cli as RANQ
        lista = [t for t in RANQ.carregar_trechos(livro, escopo.get("acervo"), escopo.get("lote"))
                 if t.get("id")]
        if not lista:
            return 0
        heur = dict((t["id"], HEUR.pontuar_heuristico(t)) for t in lista)
        RANQ._mesclar(livro, False, heur, HEUR.impressao_textos(lista), escopo=escopo)
        return len(heur)
    except Exception as exc:  # noqa: BLE001
        print("AVISO notas das falas não foram atualizadas (%s)" % str(exc)[:120], flush=True)
        return 0


def _slug(texto, n=3):
    pal = [re.sub(r"[^a-z0-9]", "", p.lower()) for p in texto.split()[:n]]
    s = "-".join(p for p in pal if p)
    return "".join(ch for ch in s if ord(ch) < 128)[:24]


def _fontes_limitadas(manifest):
    """Cada janela P1 vira audio curto; sem janela mantem a rota antiga."""
    fontes = []
    for fonte in ACERVO_SELECAO.fontes_para_fala(manifest):
        janelas = fonte.get("janelas") or []
        if not janelas:
            item = dict(fonte)
            item["src"] = fonte["id"]
            fontes.append(item)
            continue
        for indice, janela in enumerate(janelas):
            item = dict(fonte)
            item["id"] = "%s__j%d" % (fonte["id"], indice + 1)
            item["src"] = fonte["id"]
            item["janela"] = janela
            fontes.append(item)
    return fontes


def _saida_fala_existente(manifest, takes):
    """Monta a entidade adotável sem fabricar XML ou nova fala na timeline."""
    segmentos = []
    for take in sorted(takes, key=lambda item: (
            float(item.get("timeline_in", 0.0)), str(item.get("cut_id") or ""))):
        janela = take.get("speech_window") or {}
        fonte_in = float(janela.get("in", 0.0))
        timeline_in = float(janela.get("timelineStart", 0.0))
        palavras = []
        for palavra in take.get("palavras") or []:
            source_start = float(palavra.get("start", 0.0))
            source_end = float(palavra.get("end", source_start))
            palavras.append({
                "word": palavra.get("word"),
                "sourceStart": round(source_start, 3),
                "sourceEnd": round(source_end, 3),
                "timelineStart": round(timeline_in + source_start - fonte_in, 3),
                "timelineEnd": round(timeline_in + source_end - fonte_in, 3),
                "score": palavra.get("score"),
            })
        segmentos.append({
            "cutId": str(janela.get("cutId") or ""),
            "sourcePath": take.get("source_path") or "",
            "sourceStart": round(float(take["in"]), 3),
            "sourceEnd": round(float(take["out"]), 3),
            "timelineStart": round(float(take["timeline_in"]), 3),
            "timelineEnd": round(float(take["timeline_out"]), 3),
            "text": str(take.get("texto") or "").strip(),
            "words": palavras,
        })
    texto = " ".join(s["text"] for s in segmentos if s["text"]).strip()
    return {
        "schema": int(manifest.get("schema") or 1),
        "mode": "existingTimeline",
        "status": "ready",
        "sequenceId": str(manifest.get("sequenceId") or ""),
        "sequenceName": str(manifest.get("sequenceName") or ""),
        "fps": float(manifest.get("fps") or 30.0),
        "cuts": deepcopy(manifest.get("cuts") or []),
        "seams": deepcopy(manifest.get("seams") or []),
        "transcript": {"text": texto, "segments": segmentos},
    }


def _entregar(pasta, man_path, fala_manifesto, acervo_manifest, manifest,
              livro=None, livro_rotulo="", livro_lote=""):
    """A entrega da fala (spec FALAS §4.1/D10): grava o manifesto, embute no
    acervo quando há `--acervo-manifest` e PUBLICA no livro quando há `--livro`
    — nesse caso `_registrar_memoria` (que reescreve vibe_projeto.json fora da
    trava) não roda: o livro é o índice. Sem `--livro`, tudo como antes.
    -> escopo da entrada no livro ({"acervo": nome} | {"lote": id}) ou None."""
    _escrever_json_atomico(man_path, fala_manifesto, ensure_ascii=False, indent=1)
    if acervo_manifest:
        ACERVO_SELECAO.publicar_fala(acervo_manifest, fala_manifesto)
    if livro:
        from brain.falas import livro as LIVRO
        pasta_analise = os.path.join(pasta, "analise_fala")
        if acervo_manifest:
            nome = ""
            try:
                with open(acervo_manifest, encoding="utf-8") as fh:
                    nome = str((json.load(fh) or {}).get("acervo_nome") or "").strip()
            except Exception:
                nome = ""
            nome = nome or os.path.splitext(os.path.basename(acervo_manifest))[0]
            LIVRO.publicar(livro, "acervo", acervo_manifest, acervo=nome,
                           rotulo=livro_rotulo or nome, pasta_analise=pasta_analise)
            return {"acervo": nome}
        lote = livro_lote or os.path.basename(os.path.abspath(pasta))
        LIVRO.publicar(livro, "lote", man_path, lote=lote,
                       rotulo=livro_rotulo, pasta_analise=pasta_analise)
        return {"lote": lote}
    if not acervo_manifest:
        _registrar_memoria(pasta, "fala", man_path,
                           {"id": manifest.get("projeto_id", ""),
                            "donoNome": manifest.get("projeto_nome", "")})
    return None


def _config_efetiva(livro, flags, env=None):
    """Configuração da fala desta rodada: flag › `<livro>/falas/config.json`
    (só com --livro) › `.env`/ambiente (`DECUPA_FALA_NUVEM=1`, só para o
    consentimento de nuvem) › padrão. Devolve o dict de `falas.config` com
    `origem{chave: flag|config|env|padrao}`."""
    if env is None:
        env = dict(os.environ)
        if ASR.nuvem_consentida_ambiente():
            env[ASR.ENV_NUVEM] = "1"
    if livro:
        return CFG_FALA.resolver(livro, flags, env=env)
    flags = CFG_FALA.normalizar(dict((k, v) for k, v in (flags or {}).items()
                                     if v is not None))
    cfg = copy.deepcopy(CFG_FALA.PADRAO)
    origem = dict((k, "padrao") for k in CFG_FALA.PADRAO if k != "schema")
    if str(env.get(ASR.ENV_NUVEM) or "").strip() == "1":
        cfg["nuvemConsentida"] = True
        origem["nuvemConsentida"] = "env"
    for k, v in flags.items():
        if k == "modelos":
            cfg["modelos"].update(v)
        else:
            cfg[k] = v
        origem[k] = "flag"
    cfg["origem"] = origem
    return cfg


def _modelo_grosso(cfg):
    """`--modelo-ia` › config › recomendado «grosso» do catálogo."""
    origem = (cfg.get("origem") or {}).get("modelos")
    escolhido = str(((cfg.get("modelos") or {}).get("grosso")) or "").strip()
    if origem in ("flag", "config") and escolhido:
        return escolhido
    try:
        from brain.ia import catalogo as CAT
        rec, aviso = CAT.recomendado("grosso")
        if aviso:
            print("AVISO " + aviso, flush=True)
        if rec:
            return rec
    except Exception:
        pass
    return escolhido or CFG_FALA.MODELOS_PADRAO["grosso"]


def _juiz_de_vicios(pasta):
    """Juiz Jev da limpeza (`--jev on`): a mesma pergunta do `limpeza_cli`
    (instruções em inglês; state = só a unidade com o trecho entre [[ ]]),
    com o custo somado na rodada. None se o cliente do Jev não carregar."""
    try:
        from brain.falas import limpeza_cli as LCLI
        from brain.ia import jev as JEV
    except Exception as exc:  # noqa: BLE001
        print("AVISO juiz de vícios indisponível (%s); segui sem ele"
              % type(exc).__name__, flush=True)
        return None
    registrar = _registrador("jev")

    def juiz(pedidos):
        itens = [{"id": str(p["id"]), "state": LCLI.state_jev(p), "tipo": p.get("tipo")}
                 for p in pedidos]

        def perguntas(item):
            return {"cortar": JEV.noul(
                LCLI.PERGUNTA_JEV % LCLI._TIPO_EN.get(item.get("tipo"), "disfluency"),
                LCLI.CRITERIO_JEV)}

        res = JEV.em_lotes(itens, perguntas, registrar=registrar,
                           ferramenta=LCLI.FERRAMENTA_JEV, detalhe="limpeza de vícios",
                           log=pasta, etapa="limpeza")
        saida = []
        for p in pedidos:
            r = (((res or {}).get("itens") or {}).get(str(p["id"])) or {}).get("respostas") or {}
            v = r.get("cortar")
            saida.append(v.get("valor") if isinstance(v, dict) else None)
        return saida

    return juiz


def _copiar_transcricoes(fontes, origem, trd):
    """`--transcricoes-de DIR`: traz transcript/vad/diarização de outra pasta
    para a desta rodada (só LÊ a origem; o que já existe aqui fica)."""
    copiados = 0
    for f in fontes:
        for sufixo in ("transcript", "vad", "diarizacao"):
            nome = "%s.%s.json" % (f["id"], sufixo)
            src, dst = os.path.join(origem, nome), os.path.join(trd, nome)
            if os.path.isfile(src) and not os.path.exists(dst):
                shutil.copyfile(src, dst)
                copiados += 1
    return copiados


def _eventos_do_take(transcript, local_in, local_out, deslocamento):
    out = []
    for e in (transcript or {}).get("eventos") or []:
        try:
            ini, fim = float(e["start"]), float(e["end"])
        except (KeyError, TypeError, ValueError):
            continue
        if fim >= local_in and ini <= local_out:
            ev = dict(e)
            ev["start"] = round(ini + deslocamento, 3)
            ev["end"] = round(fim + deslocamento, 3)
            out.append(ev)
    return out


class ErroFala(RuntimeError):
    """Falha que o editor precisa ler (sai como `ERRO <frase>`)."""


def rodar(manifest_path, pasta, ordem, modelo, acervo_manifest=None,
          speech_layer_out=None, livro=None, livro_rotulo="", livro_lote="",
          asr=None, perfil=None, jev=None, modelo_ia=None, keyterms=None,
          falantes=None, cache_asr=None, manter_na_eleven=False, audio_de=None,
          transcricoes_de=None, sem_sprites=False, sem_cache_grupos=False):
    t_rodada = time.time()
    tempos = {}
    marco = [time.time()]

    def _medir(etapa):
        agora = time.time()
        tempos[etapa] = round(tempos.get(etapa, 0.0) + agora - marco[0], 2)
        marco[0] = agora

    _zerar_custos()
    manifest = json.load(open(manifest_path, encoding="utf-8"))
    aud = os.path.join(pasta, "analise_fala", "audio")
    trd = os.path.join(pasta, "analise_fala", "transcripts")
    os.makedirs(aud, exist_ok=True)
    os.makedirs(trd, exist_ok=True)

    flags = {"asr": asr, "perfil": perfil, "jev": jev,
             "keyterms": list(keyterms) if keyterms is not None else None}
    if modelo_ia:
        flags["modelos"] = {"grosso": modelo_ia}
    cfg = _config_efetiva(livro, flags)
    perfil_ef = cfg["perfil"]
    jev_ef = cfg["jev"]
    ha_entrevistador = cfg.get("ha_entrevistador", "auto")

    fontes = _fontes_limitadas(manifest)
    if not fontes:
        for c in manifest["clipes"]:
            base = os.path.splitext(os.path.basename(c["original"]))[0]
            fontes.append({"id": base, "src": base, "original": c["original"],
                           "analise": c.get("proxy") or c["original"]})
    N = len(fontes)

    # 1) áudio — com --audio-de, o WAV de lá é LIDO (nunca escrito)
    wavs = {}
    for i, f in enumerate(fontes):
        _p(i, N, "extraindo áudio")
        if audio_de:
            candidato = os.path.join(audio_de, f"{f['id']}.wav")
            if os.path.isfile(candidato):
                wavs[f["id"]] = candidato
                continue
        janela = f.get("janela") or {}
        destino = os.path.join(aud, f"{f['id']}.wav")
        _wav(f["analise"], destino, janela.get("in"), janela.get("out"))
        wavs[f["id"]] = destino
    _medir("audio")

    # 2) transcrição — nuvem (com consentimento) ou local; cache por sha256
    if transcricoes_de:
        _copiar_transcricoes(fontes, transcricoes_de, trd)
    cache_dir = ASR.pasta_cache(pasta=pasta, livro=livro, cache_dir=cache_asr)
    params = ELEVEN.parametros(cfg.get("keyterms") or None, falantes=falantes)
    rel_asr = ASR.transcrever_lote(
        fontes, aud, trd, modo=cfg["asr"], modelo_whisper=modelo,
        cache_dir=cache_dir, params=params, emitir=None, paralelo=ASR.PARALELO,
        nuvem_consentida=bool(cfg.get("nuvemConsentida")),
        manter_na_eleven=manter_na_eleven, wavs=wavs,
        registrar=_registrador("eleven"), torch_mod=torch)
    _p(N, N, "transcrição ok")
    _medir("transcricao")
    fontes_ok = [f for f in fontes
                 if os.path.exists(os.path.join(trd, f"{f['id']}.transcript.json"))]
    if not fontes_ok:
        raise ErroFala("nenhum áudio foi transcrito — veja os avisos acima")
    fontes = fontes_ok

    # 3) VAD/respiros
    for i, f in enumerate(fontes):
        vp = os.path.join(trd, f"{f['id']}.vad.json")
        if os.path.exists(vp):
            continue
        _p(i, N, "mapeando silencios (Silero)")
        fala, dur = rodar_vad(wavs.get(f["id"]) or os.path.join(aud, f"{f['id']}.wav"))
        tr = json.load(open(os.path.join(trd, f"{f['id']}.transcript.json"),
                            encoding="utf-8"))
        json.dump({"dur_s": round(dur, 2), "fala": fala,
                   "vaos": classificar_vaos(fala, dur),
                   "fillers": achar_fillers(tr)},
                  open(vp, "w", encoding="utf-8"))
    _medir("vad")

    # 4) diarização — a da Eleven já veio; pyannote só no que falta
    token = achar_token()
    faltam_dia = [f for f in fontes
                  if not os.path.exists(os.path.join(trd, f"{f['id']}.diarizacao.json"))]
    if faltam_dia:
        if token:
            try:
                _diarizar_lote(faltam_dia, aud, trd, token, wavs=wavs)
            except Exception as e:
                print(f"AVISO diarização falhou: {str(e)[:120]}", flush=True)
        else:
            print("AVISO sem HF_TOKEN — voz do diretor não será separada "
                  "(1 passo: token grátis HuggingFace no .env)", flush=True)
    _medir("diarizacao")

    # 5) takes de fala por fonte + unidades + limpeza de vícios (perfil)
    juiz = _juiz_de_vicios(pasta) if jev_ef == "on" else None
    limpeza_total = {"vicios": 0, "marcadores": 0, "consultas": 0, "respondidas": 0,
                     "avisos": []}
    fontes_dia = {}
    diretores = {}
    _p(0, 1, "montando takes de fala")
    takes_glob = []
    for _i, f in enumerate(fontes):
        _p(_i, max(1, len(fontes)), "montando takes de fala")
        tr = json.load(open(os.path.join(trd, f"{f['id']}.transcript.json"),
                            encoding="utf-8"))
        vad = json.load(open(os.path.join(trd, f"{f['id']}.vad.json"),
                             encoding="utf-8"))
        dp = os.path.join(trd, f"{f['id']}.diarizacao.json")
        turnos = []
        turnos_min = []
        diretor = None
        if os.path.exists(dp):
            doc_dia = json.load(open(dp, encoding="utf-8"))
            turnos = doc_dia.get("turnos") or []
            fontes_dia[f["id"]] = str(doc_dia.get("fonte") or "pyannote")
            palavras_todas = [w for s in tr.get("segmentos") or [] for w in s.get("words") or []]
            diretor = _quem_e_diretor(turnos, palavras_todas, ha_entrevistador)
            if diretor:
                turnos_min = [t for t in turnos if t.get("falante") == diretor]
        diretores[f["id"]] = diretor
        for tk in _takes_de_fala(tr, vad):
            janela = f.get("janela") or {}
            deslocamento = float(janela.get("in", 0.0))
            local_in, local_out = float(tk["in"]), float(tk["out"])
            if janela.get("out") is not None:
                duracao_janela = max(
                    0.0, float(janela["out"]) - deslocamento)
                local_in = max(0.0, min(local_in, duracao_janela))
                local_out = max(local_in, min(local_out, duracao_janela))
            # Vícios são marcados aqui, antes das cópias deslocadas: as palavras
            # do take e os fillers do VAD ainda falam a mesma língua (coords
            # locais), e `dict(palavra)` leva o carimbo junto de graça. A
            # limpeza 2.0 (abaixo) recalcula tudo e mantém esta regra embutida.
            _marcar_vicios(tk.get("palavras") or [], vad.get("fillers"))
            _carimbar_falantes(tk.get("palavras") or [], turnos)
            tk["pausas"] = _pausas_do_take(vad, local_in, local_out, deslocamento)
            frac_diretor = round(_frac_diretor(tk, turnos_min), 2)
            palavras_fonte = []
            for palavra in tk.get("palavras") or []:
                palavra_fonte = dict(palavra)
                palavra_fonte["start"] = float(palavra["start"]) + deslocamento
                palavra_fonte["end"] = float(palavra["end"]) + deslocamento
                palavras_fonte.append(palavra_fonte)
            eventos = _eventos_do_take(tr, local_in, local_out, deslocamento)
            tk["src"] = f.get("src", f["id"])
            tk["audio_id"] = f["id"]
            tk["preview_in"] = local_in
            tk["preview_out"] = local_out
            tk["falante"] = _falante_do_take(tk, turnos)
            tk["in"] = local_in + deslocamento
            tk["out"] = local_out + deslocamento
            tk["palavras"] = palavras_fonte
            tk["frac_diretor"] = frac_diretor
            if eventos:
                tk["eventos"] = eventos
            if janela.get("timelineStart") is not None:
                timeline_base = float(janela["timelineStart"])
                tk["timeline_in"] = timeline_base + local_in
                tk["timeline_out"] = timeline_base + local_out
                tk["cut_id"] = str(janela.get("cutId") or "")
                tk["source_path"] = f.get("original") or ""
                tk["speech_window"] = dict(janela)
            tk["unidades"] = UNIDADES.segmentar(tk["palavras"], tk["pausas"])
            rel_limpeza = LIMPEZA.marcar_take(
                tk, perfil_ef, jev=juiz,
                opcoes={"cortar_regionalismos": bool(cfg.get("cortar_regionalismos")),
                        "ha_entrevistador": ha_entrevistador, "diretor": diretor})
            limpeza_total["vicios"] += rel_limpeza["vicios"]
            limpeza_total["marcadores"] += rel_limpeza["marcadores"]
            limpeza_total["consultas"] += rel_limpeza["jev"]["consultas"]
            limpeza_total["respondidas"] += rel_limpeza["jev"]["respondidas"]
            for aviso in rel_limpeza["avisos"]:
                if aviso not in limpeza_total["avisos"]:
                    limpeza_total["avisos"].append(aviso)
                    print("AVISO limpeza: " + aviso, flush=True)
            takes_glob.append(tk)
    _p(1, 1, "takes ok")
    _medir("takes")

    if speech_layer_out:
        if manifest.get("mode") != "existingTimeline":
            raise ValueError("a saída de fala existente exige uma speechLayer da timeline")
        camada = _saida_fala_existente(manifest, takes_glob)
        _escrever_json_atomico(
            speech_layer_out, camada, ensure_ascii=False, indent=1)
        _p(1, 1, "fala da timeline adotada")
        print("SPEECH_LAYER " + speech_layer_out, flush=True)
        return speech_layer_out

    # 6) grupos de repetição
    sessao = "decupa-fala-" + hashlib.sha1(
        os.path.abspath(pasta).encode("utf-8", errors="replace")).hexdigest()[:12]
    juiz_grupos, juiz_escolha = _juizes_variantes(jev_ef, pasta, sessao)
    _logar_decisao(pasta, {"etapa": "rodada", "takes": len(takes_glob), "perfil": perfil_ef,
                           "jev": jev_ef, "juiz": bool(juiz_escolha)})
    # 6a) variantes DENTRO do take (antes da IA: o texto limpo que ela recebe
    #     já sai sem a tentativa abandonada)
    try:
        variantes_topo, rel_var = _variantes_no_take(takes_glob, perfil_ef,
                                                     juiz_grupos, juiz_escolha)
    except Exception as e:  # noqa: BLE001 — variante nunca derruba a fala
        print(f"AVISO variantes dentro do take falharam: {str(e)[:120]}", flush=True)
        variantes_topo, rel_var = {}, {"grupos": 0, "variacoes": 0, "reinicio_palavras": 0,
                                       "jev": {}, "avisos": [], "decisoes": []}
    for aviso in rel_var.get("avisos") or []:
        print("AVISO variantes: " + aviso, flush=True)
    if rel_var.get("decisoes"):
        _logar_decisao(pasta, {"etapa": "variantes_no_take", "decisoes": rel_var["decisoes"],
                               "reinicio_palavras": rel_var.get("reinicio_palavras", 0)})
    # 6b) grupos de takes pela IA (texto limpo) ∪ emenda local
    modelo_grupos = _modelo_grosso(cfg)
    fonte_grupos = None
    if modelo_grupos == MODELO_QWEN:
        _p(0, 1, "agrupando repetições (Qwen3)")
        res = _qwen_grupos(takes_glob)
    else:
        _p(0, 1, "agrupando repetições (IA)")
        res, fonte_grupos = _grupos_ia_com_cache(
            takes_glob, modelo_grupos, session_id=sessao,
            pasta_cache=pasta_cache_grupos(livro, cache_asr), sem_cache=sem_cache_grupos)
        if fonte_grupos == "cache":
            print("PROGRESS 1/1 agrupamento reaproveitado do cache", flush=True)
    resposta_ia = res
    piso = []
    if res is None:
        print("AVISO sem OpenRouter/IA — agrupamento local por similaridade",
              flush=True)
        res = _grupos_local(takes_glob)
        piso = res["grupos"]
        modelo_grupos = "local"
    res = {"grupos": res.get("grupos") or [],
           "incompletas": _ids_validos(res.get("incompletas"), len(takes_glob)),
           "bastidor": _ids_validos(res.get("bastidor"), len(takes_glob))}
    try:
        emenda, jev_emenda, avisos_emenda = _grupos_emenda(takes_glob, juiz_grupos)
    except Exception as e:  # noqa: BLE001
        print(f"AVISO agrupamento local falhou: {str(e)[:120]}", flush=True)
        emenda, jev_emenda, avisos_emenda = [], {}, []
    for aviso in avisos_emenda:
        print("AVISO variantes: " + aviso, flush=True)
    grupos = _unir_grupos(len(takes_glob), res["grupos"], emenda)
    _logar_decisao(pasta, {
        "etapa": "grupos", "fonte": "local" if resposta_ia is None else "ia",
        "cache": fonte_grupos == "cache",
        "modelo": modelo_grupos, "takes": len(takes_glob),
        "resposta": (None if resposta_ia is None else
                     {"grupos": resposta_ia.get("grupos"),
                      "incompletas": resposta_ia.get("incompletas"),
                      "bastidor": resposta_ia.get("bastidor")}),
        "piso": piso, "emenda": emenda, "aplicado": grupos})
    _p(1, 1, "grupos ok")
    _medir("grupos")

    # 7) pilhas pela NOTA (variantes.escolher); bastidor/diretor/só-pista →
    #    lixo; «incompleta» da IA → dúvida (fechada segue normal; < 3 palavras
    #    → lixo); < 3 palavras → dúvida
    grupo_de = {}
    for gi, g in enumerate(grupos):
        for tid in g:
            grupo_de[tid] = gi + 1
    try:
        res["bastidor_jev"] = _jev_bastidor(takes_glob, res, juiz_escolha, pasta)
    except Exception:  # noqa: BLE001
        res["bastidor_jev"] = {}
    if res["bastidor"]:
        _logar_decisao(pasta, {
            "etapa": "bastidor_ia", "ia": sorted(res["bastidor"]),
            "jev": res["bastidor_jev"],
            "lixo": sorted(i for i in res["bastidor"]
                           if _bastidor_corroborado(i, takes_glob[i], res))})
    pilha_de, motivo_de, variante_de, decisoes, jev_pilhas = _pilhas_por_score(
        takes_glob, grupos, res, juiz_escolha)
    if decisoes:
        _logar_decisao(pasta, {"etapa": "pilhas", "decisoes": decisoes})
    jev_var = {"consultas": 0, "respondidas": 0}
    for r in (rel_var.get("jev") or {}, jev_emenda or {}, jev_pilhas or {}):
        jev_var["consultas"] += int(r.get("consultas") or 0)
        jev_var["respondidas"] += int(r.get("respondidas") or 0)

    # 8) XML + manifest (prévias: PROGRESS por take, prazo, proxy, fail-soft)
    _p(0, 1, "montando entrega")
    seqinfo = manifest.get("sequencia") or {}
    orig_de = {f.get("src", f["id"]): f["original"] for f in fontes}
    leitura_de = {f.get("src", f["id"]): _leitura_da_previa(f["original"], f.get("analise"))
                  for f in fontes}
    midias = _midias_das_fontes(fontes)
    audios = _audios_das_fontes(fontes)
    pilhas = {k: [] for k in D.ORDEM_TRACKS}
    takes_man = []
    n_takes = len(takes_glob)
    for i, tk in enumerate(takes_glob):
        p = pilha_de[i]
        midia_tk = midias.get(tk["src"], "video")
        pilhas[p].append({"orig": orig_de[tk["src"]], "in": tk["in"],
                          "out": tk["out"],
                          "midia": midia_tk,
                          "com_audio": bool(audios.get(tk["src"])),
                          # O texto continua no manifesto/Takes. Se entrar no
                          # <clipitem><name>, o Premiere cria um master com esse
                          # apelido e o arquivo parece ter sido renomeado.
                          "nome": os.path.basename(orig_de[tk["src"]])})
        sprite = None
        if not sem_sprites:
            if midia_tk == "video":
                _p(i, n_takes, "montando entrega · prévias")
            sprite = _sprite_do_take_fala(pasta, leitura_de[tk["src"]], midia_tk,
                                          tk["src"], tk["in"], tk["out"])
        take_man = {"src": tk["src"], "in": round(tk["in"], 3),
                    "out": round(tk["out"], 3), "pilha": p,
                    "grupo": grupo_de.get(i), "texto": tk["texto"],
                    "frac_diretor": tk["frac_diretor"],
                    "falante": tk.get("falante", ""),
                    "audio_id": tk.get("audio_id", tk["src"]),
                    "com_audio": bool(audios.get(tk["src"])),
                    "preview_in": round(tk.get("preview_in", tk["in"]), 3),
                    "preview_out": round(tk.get("preview_out", tk["out"]), 3),
                    "pausas": tk.get("pausas", []),
                    "palavras": tk["palavras"],
                    "sprite": sprite,
                    "unidades": tk.get("unidades", []),
                    "motivo_pilha": motivo_de.get(i),
                    "variante": variante_de.get(i),
                    "qualidade": _qualidade(tk, i in res["incompletas"]
                                            and not _frase_fechada(tk))}
        if tk.get("eventos"):
            take_man["eventos"] = tk["eventos"]
        takes_man.append(take_man)
    _medir("previas")
    origs = sorted({i["orig"] for pl in pilhas.values() for i in pl})
    orientacoes = D._orientacoes(origs)
    resolucoes = D._resolucoes(origs, orientacoes=orientacoes)
    # Sondado só aqui: a rota da fala da timeline já saiu antes e não paga por
    # uma resposta que jogaria fora.
    midia_por_orig = {orig_de[s]: midias.get(s, "video") for s in orig_de}
    # Fonte só-áudio não tem o que sondar — ffprobe devolveria vazio e cairia no
    # padrão mesmo, então o padrão entra direto.
    for _i, orig in enumerate(origs):
        _p(_i, max(1, len(origs)), "montando entrega")
        if midia_por_orig.get(orig) == "audio":
            resolucoes[orig] = [1920, 1080]
        elif orig not in resolucoes:
            resolucoes[orig] = _ffprobe_res(orig)
    seq_saida = dict(D.SEQ)
    if seqinfo:
        seq_saida.update({k: seqinfo[k] for k in ("fps", "w", "h")
                          if seqinfo.get(k)})
    else:
        primeiro_video = next((o for o in origs
                               if midia_por_orig.get(o) != "audio"), None)
        if primeiro_video and primeiro_video in resolucoes:
            seq_saida["w"], seq_saida["h"] = resolucoes[primeiro_video][:2]
        normal_primeiro = str(primeiro_video or "").replace("\\", "/").casefold()
        for clipe in manifest.get("clipes") or []:
            caminho = str(clipe.get("original") or "").replace("\\", "/").casefold()
            if caminho == normal_primeiro and clipe.get("fps"):
                seq_saida["fps"] = float(clipe["fps"])
                break
    xml_path = os.path.join(pasta, "DECUPADO_FALA.xml")
    xml = D.gerar_xml(pilhas, resolucoes, seq_nome="DECUPADO_FALA",
                      ordenar_cronologico=(ordem == "cronologica"),
                      seq=seq_saida, orientacoes=orientacoes)
    with open(xml_path, "w", encoding="utf-8") as fh:
        fh.write(xml)
    man_path = os.path.join(pasta, "DECUPADO_FALA_manifest.json")
    fontes_diarizacao = sorted(set(fontes_dia.values()))
    diarizacao_fonte = (fontes_diarizacao[0] if len(fontes_diarizacao) == 1
                        else ("misto" if fontes_diarizacao else None))
    por_audio = {}
    for fid, info in (rel_asr.get("por_audio") or {}).items():
        item = dict(info)
        if fid in diretores:
            item["diretor"] = diretores[fid]
        por_audio[fid] = item
    custo = _custo_da_rodada()
    fala_manifesto = {"sequencia": seq_saida, "originais": orig_de,
                      "resolucoes": resolucoes, "orientacoes": orientacoes,
                      "midias": midias, "audios": audios,
                      "takes": takes_man,
                      "modelo_grupos": modelo_grupos,
                      "diarizacao": bool(token) or bool(fontes_dia),
                      "diarizacao_fonte": diarizacao_fonte,
                      "asr": {"modo": rel_asr.get("modo"), "pedido": cfg["asr"],
                              "consentimento_nuvem": bool(cfg.get("nuvemConsentida")),
                              "eleven_modelo": rel_asr.get("eleven_modelo"),
                              "whisper_modelo": modelo,
                              "por_audio": por_audio},
                      "limpeza": {"versao": LIMPEZA.VERSAO, "perfil": perfil_ef,
                                  "lexico": LIMPEZA.assinatura_lexico(), "jev": jev_ef,
                                  "regionalismos": ("cortar" if cfg.get("cortar_regionalismos")
                                                    else "manter")},
                      "variantes": dict(variantes_topo, grupos_takes=len(grupos),
                                        jev_desempate=bool(juiz_escolha)),
                      "custo": custo}
    escopo_livro = _entregar(pasta, man_path, fala_manifesto, acervo_manifest, manifest,
                             livro=livro, livro_rotulo=livro_rotulo, livro_lote=livro_lote)
    _heuristica_no_livro(livro, escopo_livro)
    _p(1, 1, "entrega ok")
    _medir("entrega")
    tempo_total = round(time.time() - t_rodada, 2)
    try:
        _escrever_json_atomico(
            os.path.join(pasta, "analise_fala", "tempos.json"),
            {"schema": 1, "etapas": tempos, "total_s": tempo_total,
             "em": time.strftime("%Y-%m-%dT%H:%M:%S")}, ensure_ascii=False, indent=1)
    except OSError:
        pass
    resumo = {k: {"takes": len(pilhas[k]),
                  "min": round(sum(i["out"] - i["in"] for i in pilhas[k]) / 60, 1)}
              for k in D.ORDEM_TRACKS}
    contagem = rel_asr.get("contagem") or {}
    resumo["motor"] = {
        "asr": {"eleven": int(contagem.get("eleven", 0)),
                "whisperx": int(contagem.get("whisperx", 0)),
                "cache": int(contagem.get("cache", 0))},
        "perfil": perfil_ef,
        "vicios": {"vicio": limpeza_total["vicios"], "marcador": limpeza_total["marcadores"]},
        "retakes": {"grupos": len(grupos),
                    "variacoes": sum(1 for p in pilha_de.values() if p == "variacao"),
                    "no_take": int(rel_var.get("grupos") or 0)},
        "jev": {"perguntas": limpeza_total["consultas"] + jev_var["consultas"],
                "usadas": limpeza_total["respondidas"] + jev_var["respondidas"]},
        "custo_usd": custo["usd"], "custo_estimado": custo["estimado"],
        "tempo_s": tempo_total}
    print("RESUMO " + json.dumps(resumo), flush=True)
    print("XML " + xml_path, flush=True)
    return xml_path


def _lista_keyterms(texto):
    """`--keyterms "a;b"` → ["a", "b"] (vazios somem)."""
    return [t.strip() for t in str(texto or "").split(";") if t.strip()]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("manifest")
    ap.add_argument("pasta")
    ap.add_argument("--estimar", action="store_true")
    ap.add_argument("--ordem", choices=("cronologica", "tema"), default="cronologica")
    ap.add_argument("--modelo", default="large-v3",
                    help="modelo do Whisper (transcrição local)")
    ap.add_argument("--acervo-manifest", default="")
    ap.add_argument("--speech-layer-out", default="",
                    help="grava a fala existente adotada sem gerar/importar XML")
    # spec FALAS (26/08): publica no livro de falas do projeto ao terminar
    ap.add_argument("--livro", default="", help="pasta de trabalho do projeto (_decupar/<id>)")
    ap.add_argument("--livro-rotulo", default="")
    ap.add_argument("--livro-lote", default="")
    ap.add_argument("--criar-acervo-fala", default="",
                    help="registra um acervo de fala com este nome e o usa como --acervo-manifest")
    # fala 2.0 — todas ADITIVAS: sem elas, `rodar` recebe o que sempre recebeu
    ap.add_argument("--asr", choices=("auto", "eleven", "whisperx"), default=None,
                    help="auto = nuvem só com chave E consentimento; senão local")
    ap.add_argument("--perfil", choices=("limpo", "natural", "verbatim"), default=None)
    ap.add_argument("--jev", choices=("auto", "on", "off"), default=None)
    ap.add_argument("--modelo-ia", default=None,
                    help="modelo da IA que agrupa as repetições (id da OpenRouter)")
    ap.add_argument("--keyterms", default=None, help='termos separados por ";"')
    ap.add_argument("--falantes", type=int, default=None)
    ap.add_argument("--cache-asr", default=None)
    ap.add_argument("--manter-na-eleven", action="store_true")
    ap.add_argument("--audio-de", default=None,
                    help="lê os WAV desta pasta (nunca escreve nela)")
    ap.add_argument("--transcricoes-de", default=None,
                    help="reaproveita transcrições desta pasta (só leitura)")
    ap.add_argument("--sem-sprites", action="store_true")
    ap.add_argument("--sem-cache-grupos", action="store_true",
                    help="pergunta de novo à IA de grupos (ignora e regrava o cache)")
    args = ap.parse_args()
    manifest = json.load(open(args.manifest, encoding="utf-8"))
    if args.estimar:
        termos = _lista_keyterms(args.keyterms) if args.keyterms is not None else None
        if termos is None and args.livro:
            termos = CFG_FALA.ler(args.livro).get("keyterms") or None
        print("ESTIMATIVA " + json.dumps(estimar(manifest, termos)), flush=True)
        return
    os.makedirs(args.pasta, exist_ok=True)
    acervo_manifest = args.acervo_manifest or None
    if args.criar_acervo_fala and not acervo_manifest:
        if not args.livro:
            print("ERRO --criar-acervo-fala precisa de --livro (a pasta de trabalho do projeto)",
                  flush=True)
            return
        from brain import acervos as ACERVOS
        acervo_manifest = ACERVOS.registrar_acervo_fala(args.livro, args.criar_acervo_fala)
        print("ACERVO " + acervo_manifest, flush=True)
    extras = {}
    for nome in ("asr", "perfil", "jev", "modelo_ia", "falantes", "cache_asr",
                 "audio_de", "transcricoes_de"):
        valor = getattr(args, nome)
        if valor is not None:
            extras[nome] = valor
    if args.keyterms is not None:
        extras["keyterms"] = _lista_keyterms(args.keyterms)
    if args.manter_na_eleven:
        extras["manter_na_eleven"] = True
    if args.sem_sprites:
        extras["sem_sprites"] = True
    if args.sem_cache_grupos:
        extras["sem_cache_grupos"] = True
    try:
        rodar(args.manifest, args.pasta, args.ordem, args.modelo,
              acervo_manifest=acervo_manifest,
              speech_layer_out=args.speech_layer_out or None,
              livro=args.livro or None, livro_rotulo=args.livro_rotulo,
              livro_lote=args.livro_lote, **extras)
    except ErroFala as exc:
        print("ERRO " + str(exc), flush=True)
        sys.exit(1)


if __name__ == "__main__":
    main()
