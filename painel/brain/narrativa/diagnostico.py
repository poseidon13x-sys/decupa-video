# -*- coding: utf-8 -*-
"""Diagnóstico honesto do motor da Narrativa (fala por IA).

Roda DENTRO da venv da Narrativa (o painel chama
``ponte.rodarPython(<BRAIN>/narrativa/diagnostico.py, [], {venv: true})``) e
imprime UMA linha de JSON puro em stdout, sempre saindo 0:

    {"ok": bool, "python": "3.12.x", "interpretador": "...", "torch": "2.13.0"|null,
     "cuda": bool, "device": "NVIDIA GeForce RTX 3070"|"CPU",
     "whisperx": "3.8.6"|null, "ffmpeg": bool, "motivo": ""|"<o que falta>"}

Por que existe: até aqui "instalada" queria dizer só ``os.path.exists`` do
python.exe -- ninguém conferia se torch/whisperx de fato carregam, nem se a
build tem CUDA. O produto passa a DIZER A VERDADE: a wheel de torch do lock
(``brain/locks/windows-x64-narrativa.txt``) é a CPU-only do PyPI, então
``cuda`` é False por construção e a cascata cuda->cpu de ``n1_transcrever.py``
cai no CPU. Nada aqui baixa, instala ou conserta: só olha e conta.

Regras de ouro deste arquivo:
  - stdout é SÓ o JSON (uma linha). Qualquer ruído de import vai pro stderr.
  - saída 0 SEMPRE. Um diagnóstico que quebra não serve pra nada.
  - cada import perigoso mora num try; nada de stacktrace vazando pro painel.
  - o JSON sai em ASCII puro (escapes de unicode): imune à codepage do
    console do Windows, que nem sempre é UTF-8.
"""
from __future__ import annotations

import contextlib
import json
import os
import sys

# O interpretador é o da venv (fora do repo) e o cwd varia conforme quem
# chama, então "brain" não está no sys.path por acidente: derivamos o repo
# do próprio arquivo.
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

CHAVES = ("ok", "python", "interpretador", "torch", "cuda", "device",
          "whisperx", "ffmpeg", "motivo")


def _garantir_repo_no_path() -> None:
    if REPO and REPO not in sys.path:
        sys.path.insert(0, REPO)


def _curto(erro: BaseException, limite: int = 200) -> str:
    """Erro em uma linha e sem stacktrace -- isto vai pra tela de gente."""
    texto = "%s: %s" % (erro.__class__.__name__, erro)
    texto = " ".join(texto.split())
    return texto if len(texto) <= limite else texto[: limite - 1] + "…"


def _versao(modulo, distribuicao: str) -> str | None:
    """Versão do pacote. "2.13.0+cpu" vira "2.13.0": o sufixo local diz qual
    build é (e isso já é assunto do campo ``cuda``), não qual versão."""
    bruta = getattr(modulo, "__version__", None)
    if not bruta:
        try:
            from importlib.metadata import version
            bruta = version(distribuicao)
        except Exception:
            bruta = None
    if not bruta:
        return None
    return str(bruta).split("+", 1)[0].strip() or None


def _resolver_ffmpeg_defensivo():
    """O ffmpeg do produto, se der pra achar o resolvedor. Nunca levanta."""
    _garantir_repo_no_path()
    try:
        from brain.util.ffmpeg import resolver_ffmpeg
        return resolver_ffmpeg
    except Exception:
        pass
    try:
        from util.ffmpeg import resolver_ffmpeg
        return resolver_ffmpeg
    except Exception:
        return None


def _tem_ffmpeg() -> bool:
    resolver = _resolver_ffmpeg_defensivo()
    if resolver is None:
        return False
    try:
        caminho = resolver()
    except Exception:
        return False
    # sem caminho absoluto o resolvedor devolve só o nome ("ffmpeg") pra o
    # erro estourar honesto lá na frente -- isso NÃO conta como instalado.
    return bool(caminho) and os.path.isfile(caminho)


def _vazio() -> dict:
    return {
        "ok": False,
        "python": "%d.%d.%d" % sys.version_info[:3],
        "interpretador": sys.executable or "",
        "torch": None,
        "cuda": False,
        "device": "CPU",
        "whisperx": None,
        "ffmpeg": False,
        "motivo": "",
    }


def diagnosticar() -> dict:
    """Fatos do motor de fala, sem tocar em nada. Nunca levanta."""
    dados = _vazio()

    torch = None
    erro_torch = None
    try:
        import torch  # type: ignore[no-redef]
    except Exception as e:
        erro_torch = _curto(e)

    if torch is not None:
        dados["torch"] = _versao(torch, "torch")
        try:
            dados["cuda"] = bool(torch.cuda.is_available())
        except Exception as e:
            dados["cuda"] = False
            print("cuda.is_available() falhou: %s" % _curto(e), file=sys.stderr)
        if dados["cuda"]:
            dados["device"] = "GPU"
            try:
                nome = str(torch.cuda.get_device_name(0) or "").strip()
                if nome:
                    dados["device"] = nome
            except Exception as e:
                print("get_device_name(0) falhou: %s" % _curto(e), file=sys.stderr)

    whisperx = None
    erro_whisperx = None
    try:
        import whisperx  # type: ignore[no-redef]
    except Exception as e:
        erro_whisperx = _curto(e)

    if whisperx is not None:
        dados["whisperx"] = _versao(whisperx, "whisperx")

    dados["ffmpeg"] = _tem_ffmpeg()
    dados["ok"] = torch is not None and whisperx is not None
    dados["motivo"] = _motivo(erro_torch, erro_whisperx, dados["ffmpeg"])
    return dados


def _motivo(erro_torch, erro_whisperx, tem_ffmpeg: bool) -> str:
    """O que falta, em português de gente -- sem stacktrace, sem jargão."""
    if erro_torch and erro_whisperx:
        return ("a Narrativa está instalada, mas o motor não carregou — "
                "torch: %s · whisperx: %s" % (erro_torch, erro_whisperx))
    if erro_torch:
        return "torch não carregou: %s" % erro_torch
    if erro_whisperx:
        return ("a Narrativa está instalada, mas o motor de fala (whisperx) "
                "não carregou: %s" % erro_whisperx)
    if not tem_ffmpeg:
        return ("o motor de fala carregou, mas não achei o ffmpeg — a "
                "Narrativa precisa dele pra tirar o áudio do vídeo")
    return ""


def main(argv=None) -> int:
    """Imprime o JSON e sai 0. SEMPRE 0: quem chama lê o campo ``ok``."""
    verdadeiro_stdout = sys.stdout
    try:
        # import de torch/whisperx costuma cuspir aviso; se algum cuspir em
        # stdout, o JSON deixaria de ser a única linha. Desviamos pro stderr.
        with contextlib.redirect_stdout(sys.stderr):
            dados = diagnosticar()
    except Exception as e:                      # rede de segurança final
        dados = _vazio()
        dados["motivo"] = "não consegui conferir o motor (%s)" % _curto(e)
    try:
        linha = json.dumps(dados, ensure_ascii=True, sort_keys=False)
    except Exception:
        linha = json.dumps(_vazio(), ensure_ascii=True)
    verdadeiro_stdout.write(linha + "\n")
    try:
        verdadeiro_stdout.flush()
    except Exception:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
