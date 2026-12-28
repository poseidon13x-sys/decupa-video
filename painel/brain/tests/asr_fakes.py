# -*- coding: utf-8 -*-
"""Dublês da transcrição (fala 2.0) — sem rede, sem GPU, sem WhisperX real.

Usados por test_asr_*.py, test_whisperx_cascata.py e test_pipeline_narrativa_*.
Nada aqui abre a internet nem carrega torch: a Eleven responde com a fixture
gravada (`fixtures/falas/eleven_scribe_v2_pt.json`) e o WhisperX/torch são
objetos de mentira que anotam o que foi pedido."""
import json
import threading
import time
import wave
from pathlib import Path

FIX_ELEVEN = Path(__file__).resolve().parent / "fixtures" / "falas" / "eleven_scribe_v2_pt.json"


def bruto_eleven():
    return json.loads(FIX_ELEVEN.read_text(encoding="utf-8"))


def wav(caminho, segundos=0.2, valor=1):
    """WAV PCM de verdade (o sha256 muda com `valor`)."""
    caminho = Path(caminho)
    caminho.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(caminho), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(bytes([valor % 256, 0]) * int(16000 * segundos))
    return str(caminho)


class Resp:
    def __init__(self, corpo):
        self._corpo = corpo if isinstance(corpo, bytes) else json.dumps(corpo).encode("utf-8")

    def read(self):
        return self._corpo

    def close(self):
        pass


class AbrirEleven:
    """`abrir(req, timeout)` da asr_eleven: POST devolve a fixture (ou o que
    estiver na fila `respostas`), DELETE devolve {}. Anota tudo."""

    def __init__(self, respostas=None):
        self.respostas = list(respostas or [])
        self.pedidos = []
        self._trava = threading.Lock()

    def __call__(self, req, timeout):
        with self._trava:
            metodo = req.get_method()
            self.pedidos.append({"metodo": metodo, "url": req.full_url})
            if metodo == "DELETE":
                return Resp({})
            r = self.respostas.pop(0) if self.respostas else bruto_eleven()
        if isinstance(r, Exception):
            raise r
        return Resp(r)

    def posts(self):
        return [p for p in self.pedidos if p["metodo"] == "POST"]

    def deletes(self):
        return [p for p in self.pedidos if p["metodo"] == "DELETE"]


SEGMENTOS = [{"start": 0.0, "end": 1.0, "text": "olá mundo",
              "words": [{"word": "olá", "start": 0.0, "end": 0.4, "score": 0.9},
                        {"word": "mundo", "start": 0.5, "end": 1.0, "score": 0.8}]}]


class _Cuda:
    def __init__(self, dono, disponivel, livre):
        self.dono = dono
        self.disponivel = disponivel
        self.livre = livre

    def is_available(self):
        return self.disponivel

    def mem_get_info(self):
        return (self.livre, 8 * 1024 ** 3)

    def empty_cache(self):
        self.dono.eventos.append("empty_cache")

    def reset_peak_memory_stats(self):
        pass

    def max_memory_allocated(self):
        return 0


class TorchFalso:
    def __init__(self, cuda=True, livre=7 * 1024 ** 3, eventos=None):
        self.eventos = eventos if eventos is not None else []
        self.cuda = _Cuda(self, cuda, livre)


class _Modelo:
    def __init__(self, wx, device, compute):
        self.wx = wx
        self.device = device
        self.compute = compute

    def transcribe(self, audio, batch_size=8, language=None):
        self.wx.eventos.append(("transcribe", self.device, self.compute, batch_size))
        falha = self.wx.falhas_transcrever.get((self.device, self.compute, batch_size))
        if falha is None:
            falha = self.wx.falhas_transcrever.get((self.device, self.compute))
        if falha is not None:
            raise falha
        return {"segments": [{"start": s["start"], "end": s["end"], "text": s["text"]}
                             for s in self.wx.segmentos]}


class WhisperXFalso:
    """Imita `whisperx`: load_model / load_audio / load_align_model / align.
    `falhas_carregar[(device, compute)]` e `falhas_transcrever[(device,
    compute[, batch])]` = exceção a levantar; `falhas_alinhar[device]` idem."""

    def __init__(self, eventos=None, segmentos=None, proibido=False):
        self.eventos = eventos if eventos is not None else []
        self.segmentos = segmentos or SEGMENTOS
        self.falhas_carregar = {}
        self.falhas_transcrever = {}
        self.falhas_alinhar = {}
        self.falhas_audio = {}
        self.proibido = proibido

    def _checar(self):
        if self.proibido:
            raise AssertionError("o WhisperX não devia ter sido usado (cache)")

    def load_model(self, modelo, device, compute_type=None, language=None, vad_method=None):
        self._checar()
        self.eventos.append(("load_model", device, compute_type))
        falha = self.falhas_carregar.get((device, compute_type))
        if falha is not None:
            raise falha
        return _Modelo(self, device, compute_type)

    def load_audio(self, caminho):
        self._checar()
        falha = self.falhas_audio.get(Path(caminho).name)
        if falha is not None:
            raise falha
        return [0.0] * 32000     # 2 s a 16 kHz

    def load_align_model(self, language_code=None, device=None):
        self._checar()
        self.eventos.append(("load_align_model", device))
        return object(), {"idioma": language_code}

    def align(self, segmentos, modelo, meta, audio, device, return_char_alignments=False):
        self.eventos.append(("align", device))
        falha = self.falhas_alinhar.get(device)
        if falha is not None:
            raise falha
        return {"segments": [dict(s) for s in self.segmentos]}


class EmitirMemoria:
    """`emitir` que guarda as linhas (thread-safe)."""

    def __init__(self):
        self.linhas = []
        self._trava = threading.Lock()

    def __call__(self, linha):
        with self._trava:
            self.linhas.append(linha)

    def com(self, prefixo):
        return [l for l in self.linhas if l.startswith(prefixo)]

    def fontes(self):
        return [json.loads(l.split(" ", 1)[1]) for l in self.com("FONTE ")]


class RegistrarMemoria:
    def __init__(self):
        self.chamadas = []

    def __call__(self, *a, **kw):
        self.chamadas.append((a, kw))
        return True


def transcrever_lento(segundos, contador=None):
    """Substituto de `asr_eleven.transcrever_arquivo` que demora `segundos`
    e conta quantos rodam ao mesmo tempo."""
    contador = contador if contador is not None else {"agora": 0, "pico": 0}
    trava = threading.Lock()

    def _transcrever(caminho, *, chave, params, abrir=None, timeout=900, tentativas=3):
        with trava:
            contador["agora"] += 1
            contador["pico"] = max(contador["pico"], contador["agora"])
        try:
            time.sleep(segundos)
            bruto = bruto_eleven()
            bruto["transcription_id"] = "tid-" + Path(caminho).stem
            return bruto
        finally:
            with trava:
                contador["agora"] -= 1

    return _transcrever, contador


# ------------------------------------------------------------- pipeline
def palavras(frase, inicio=0.0, passo=0.4, dur=0.25, falante=None):
    """Palavras word-level sintéticas (tempos regulares)."""
    out, t = [], inicio
    for w in frase.split(" "):
        p = {"word": w, "start": round(t, 3), "end": round(t + dur, 3), "score": 0.9}
        if falante:
            p["falante"] = falante
        out.append(p)
        t += passo
    return out


def transcript_de(*blocos):
    """Transcript no formato do WhisperX: um segmento por bloco de palavras."""
    segs = []
    for ws in blocos:
        segs.append({"start": ws[0]["start"], "end": ws[-1]["end"],
                     "text": " ".join(w["word"] for w in ws), "words": ws})
    return {"segmentos": segs}


def vad_de(*blocos, dur=None):
    fala = [[ws[0]["start"], ws[-1]["end"]] for ws in blocos]
    return {"dur_s": dur or (fala[-1][1] + 1.0), "fala": fala, "vaos": [], "fillers": []}


def projeto_fala(tmp_path, arquivo="ENTREVISTA.wav", transcript=None, vad=None,
                 diarizacao=None, proxy=None, com_wav=True):
    """Pasta de lote pronta para `pipeline_narrativa.rodar` sem ffmpeg/Silero:
    WAV sintético, e os caches que o teste mandar (transcript/vad/diarização)."""
    pasta = Path(tmp_path) / "lote"
    aud = pasta / "analise_fala" / "audio"
    trd = pasta / "analise_fala" / "transcripts"
    aud.mkdir(parents=True, exist_ok=True)
    trd.mkdir(parents=True, exist_ok=True)
    src = Path(arquivo).stem
    if com_wav:
        wav(aud / (src + ".wav"))
    for sufixo, dado in (("transcript", transcript), ("vad", vad), ("diarizacao", diarizacao)):
        if dado is not None:
            (trd / ("%s.%s.json" % (src, sufixo))).write_text(
                json.dumps(dado, ensure_ascii=False), encoding="utf-8")
    original = str(Path(tmp_path) / arquivo)
    man = {"clipes": [{"original": original, "proxy": proxy}],
           "projeto_id": "PID-1", "projeto_nome": "Proj Teste"}
    man_path = Path(tmp_path) / "manifest_in.json"
    man_path.write_text(json.dumps(man, ensure_ascii=False), encoding="utf-8")
    return str(man_path), str(pasta), src


def preparar_pipeline(monkeypatch, P, chave_openrouter=None, vad=None):
    """Isola `pipeline_narrativa` da máquina: sem OpenRouter, sem HF_TOKEN, sem
    ffprobe (a extensão decide vídeo × áudio), sem torch, sem custos.jsonl real
    e sem rede. Devolve a lista onde os custos registrados caem."""
    custos = []
    monkeypatch.setattr(P, "_key_openrouter", lambda: chave_openrouter)
    monkeypatch.setattr(P, "achar_token", lambda: None)
    monkeypatch.setattr(P, "_ffprobe_res", lambda _p: [1920, 1080])
    monkeypatch.setattr(P, "torch", None)
    monkeypatch.setattr(P, "registrar_custo",
                        lambda *a, **kw: custos.append((a, kw)) or True)
    monkeypatch.delenv("DECUPA_FALA_NUVEM", raising=False)

    def sem_ffprobe(*a, **k):
        raise OSError("sem ffprobe no PATH")

    monkeypatch.setattr(P.subprocess, "run", sem_ffprobe)
    if vad is not None:
        monkeypatch.setattr(P, "rodar_vad", lambda _wav: (vad["fala"], vad["dur_s"]))
    import urllib.request as _ur

    def sem_rede(*a, **k):
        raise AssertionError("teste do pipeline não usa a rede")

    monkeypatch.setattr(_ur, "urlopen", sem_rede)
    return custos


def eleven_falso(monkeypatch, bruto=None):
    """Eleven sem rede: chave «k», transcrição = fixture, apagar = ok."""
    from brain.narrativa import asr_eleven as ELEVEN
    chamadas = []

    def transcrever(caminho, *, chave, params, abrir=None, timeout=900, tentativas=3):
        chamadas.append({"caminho": caminho, "params": params})
        dado = json.loads(json.dumps(bruto)) if bruto is not None else bruto_eleven()
        dado.setdefault("transcription_id", "tid-1")
        return dado

    monkeypatch.setattr(ELEVEN, "obter_chave", lambda: "k")
    monkeypatch.setattr(ELEVEN, "transcrever_arquivo", transcrever)
    monkeypatch.setattr(ELEVEN, "apagar", lambda *a, **k: True)
    return chamadas


def ler_manifesto(pasta):
    return json.loads((Path(pasta) / "DECUPADO_FALA_manifest.json").read_text(encoding="utf-8"))


def linha_resumo(saida):
    linhas = [l for l in saida.splitlines() if l.startswith("RESUMO ")]
    return json.loads(linhas[-1][len("RESUMO "):])
