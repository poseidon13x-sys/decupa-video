# -*- coding: utf-8 -*-
"""Receita ffmpeg do proxy (spec §4).

Invariantes de vínculo do Premiere (o que o attachProxy exige na prática):
mesma taxa de quadros e mesma duração/contagem de frames do original, e áudio
com o mesmo desenho de canais. Por isso: `-fps_mode passthrough` (preserva os
timestamps → mesma contagem), áudio AAC SEM forçar -ac/-ar (o encoder preserva
canais e taxa por stream), container MOV (carrega trilha de timecode).

VIAS (onde cada etapa acontece):
    cuda   decodifica, redimensiona e codifica na placa NVIDIA — o quadro nunca
           sai da VRAM. Medido em 27/jul: 7,1x mais rápido que `nvenc` em HEVC
           5888x3312. É o padrão quando a máquina passa na prova.
    qsv    a mesma ideia na Intel (decode + scale_qsv + encode em hardware).
    amf    AMD: esta receita compatível decodifica em hardware e codifica em
           hardware, mas traz o quadro à CPU para redimensionar. O ffmpeg atual
           também oferece vpp_amf; ele só entra depois de prova em placa AMD.
    nvenc  só a codificação na placa. Era o padrão antigo; a medição mostrou
           que empata com `cpu`, porque o gargalo é decodificar e redimensionar.
    videotoolbox  Apple (Mac): decodifica e codifica no hardware do chip;
           o redimensionamento desce pra CPU, como no amf.
    vtenc  Apple híbrido: só a CODIFICAÇÃO no VideoToolbox, decodificação no
           processador. É a rede pro Mac em que o decode de hardware recusa o
           material (provado 17/08 no M1 Pro: -hwaccel videotoolbox falhou em
           H.264 4K girado; o híbrido passou ~2x mais rápido que o cpu).
    prores_videotoolbox  motor ProRes da Apple; a prova real decide se existe.
    cpu    h264_mf por software no Windows; libx264 no macOS. É a referência
           para máquina sem placa sem obrigar o bundle Windows a virar GPL.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile

try:
    from brain.util.ffmpeg import resolver_ffmpeg
except ImportError:                  # rodando com brain/ como raiz do sys.path
    try:
        from util.ffmpeg import resolver_ffmpeg
    except ImportError:              # carregado avulso: nome puro, como antes
        def resolver_ffmpeg():
            return "ffmpeg"

ESCALAS = {"original": 1, "metade": 2, "quarto": 4, "adaptativa": 0}
VIAS = ("cuda", "qsv", "amf", "nvenc", "videotoolbox", "vtenc",
        "prores_videotoolbox", "cpu")
_LEGADO = {"h264_nvenc": "nvenc", "libx264": "cpu", "": "cpu", "auto": "cpu"}
_cache_via: dict[str, str] = {}


def _rodar(cmd, timeout=20):
    # encoding explícito: ver a nota em brain/ingest/manifesto.py::_rodar
    return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout,
                          encoding="utf-8", errors="replace",
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def normalizar_via(via: str) -> str:
    v = str(via or "").strip().lower()
    return v if v in VIAS else _LEGADO.get(v, "cpu")


def _eh_macos() -> bool:
    return sys.platform == "darwin"


def _prores_hw_ativo() -> bool:
    return os.environ.get("DECUPAR_PRORES_HW", "auto").strip().lower() != "off"


def _video_cpu_h264() -> list[str]:
    """Encoder H.264 de contingência compatível com a licença do bundle.

    No Windows, Media Foundation já faz parte do sistema e o build LGPL do
    FFmpeg expõe ``h264_mf``. ``-hw_encoding 0`` fixa a rota de software para
    esta via continuar sendo um fallback CPU de verdade. No macOS preservamos
    o ``libx264`` que já foi validado na bancada existente.
    """
    if sys.platform == "win32":
        return ["-c:v", "h264_mf", "-hw_encoding", "0",
                "-rate_control", "quality", "-quality", "70"]
    return ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23"]


def _fator_escala(probe, escala) -> int:
    if escala != "adaptativa":
        return ESCALAS.get(escala, 2)
    w = int((probe or {}).get("largura") or 0)
    h = int((probe or {}).get("altura") or 0)
    # Mantem fontes medias perto de 720/828p e evita proxy 2K para UHD/6K.
    if not max(w, h):
        return 2
    return 2 if max(w, h) / 2 <= 1600 else 4


def _dimensoes(probe, escala) -> tuple[int, int] | None:
    """Dimensões pares do proxy. Os filtros de hardware não aceitam expressão
    como `trunc(iw/4/2)*2` — precisam do número, e ele vem do probe."""
    fator = _fator_escala(probe, escala)
    w = int((probe or {}).get("largura") or 0)
    h = int((probe or {}).get("altura") or 0)
    if not (w and h):
        return None
    return (w // fator // 2 * 2, h // fator // 2 * 2)


# --------------------------------------------------------------- montagem
def _entrada(via: str) -> list:
    if via == "cuda":
        return ["-hwaccel", "cuda", "-hwaccel_output_format", "cuda"]
    if via == "qsv":
        return ["-hwaccel", "qsv", "-hwaccel_output_format", "qsv"]
    if via == "amf":
        # sem -hwaccel_output_format: o quadro desce pra memória do sistema,
        # porque o redimensionamento AMD acontece na CPU
        return ["-hwaccel", "d3d11va"]
    if via == "videotoolbox":
        # Apple: decodifica em hardware; o quadro desce pra memória do sistema
        # (redimensionamento na CPU, como no amf) e sobe pro encoder de hardware.
        return ["-hwaccel", "videotoolbox"]
    return []


def _dominancia(probe) -> str:
    ordem = str((probe or {}).get("field_order") or "").lower()
    if ordem in ("tt", "tb", "tff"):
        return "tff"
    if ordem in ("bb", "bt", "bff"):
        return "bff"
    return ""


def _filtro(via: str, fator: int, dim, dominancia: str = "") -> str:
    if via in ("cuda", "qsv"):
        nome = "scale_cuda" if via == "cuda" else "scale_qsv"
        # format=nv12 é obrigatório: o material é 10 bits e o H.264 destes
        # codificadores é 8 bits — sem isto a transcodificação falha
        if fator > 1 and dim:
            return "{}={}:{}:format=nv12".format(nome, dim[0], dim[1])
        return "{}=format=nv12".format(nome)
    if fator > 1:
        # dimensões pares (H.264 4:2:0 recusa ímpar); trunc garante isso pra
        # qualquer resolução de câmera, inclusive as "tortas" (5888x3312 etc.)
        escala = "scale=trunc(iw/{f}/2)*2:trunc(ih/{f}/2)*2".format(f=fator)
        return ("setfield={},".format(dominancia) + escala + ":interl=1") \
            if dominancia else escala
    return "setfield={}".format(dominancia) if dominancia else ""


def _video(via: str, codec: str = "h264") -> list:
    if codec == "prores":
        if via == "prores_videotoolbox":
            return ["-c:v", "prores_videotoolbox", "-profile:v", "0",
                    "-vendor", "apl0"]
        return ["-c:v", "prores_ks", "-profile:v", "0", "-vendor", "apl0"]
    if via in ("cuda", "nvenc"):
        return ["-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", "-cq", "28", "-b:v", "0"]
    if via == "qsv":
        return ["-c:v", "h264_qsv", "-preset", "veryfast", "-global_quality", "28"]
    if via == "amf":
        return ["-c:v", "h264_amf", "-quality", "speed", "-rc", "cqp",
                "-qp_i", "26", "-qp_p", "26"]
    if via in ("videotoolbox", "vtenc"):
        # h264_videotoolbox não tem CRF; -q:v (1-100, maior = melhor) é o
        # controle de qualidade do encoder da Apple. 55 ≈ o alvo visual do
        # crf 23 pra proxy.
        return ["-c:v", "h264_videotoolbox", "-q:v", "55"]
    return _video_cpu_h264()


def montar_comando(origem: str, saida_part: str, probe: dict,
                   escala: str = "metade", via: str = "cpu",
                   codec: str = "h264") -> list[str]:
    """Linha de comando completa do ffmpeg para UM proxy (saída .part)."""
    via = normalizar_via(via)
    codec = "prores" if str(codec).lower() == "prores" else "h264"
    if codec == "prores" and (
            via != "prores_videotoolbox" or not _prores_hw_ativo()):
        via = "cpu"
    fator = _fator_escala(probe, escala)
    dim = _dimensoes(probe, escala)
    dominancia = _dominancia(probe)
    # scale_cuda/scale_qsv + H.264 de hardware não mantiveram a dominância no
    # caso sintético interlaçado. Nessa fonte, vínculo correto vale mais que GPU.
    if dominancia:
        via = "cpu"
    if via in ("cuda", "qsv") and fator > 1 and dim is None:
        # sem probe não há número pro filtro de hardware; melhor cair pra um
        # caminho que funciona do que montar um comando que vai falhar
        via = "nvenc" if via == "cuda" else "cpu"

    cmd = [resolver_ffmpeg(), "-y", "-hide_banner", "-v", "error"]
    cmd += _entrada(via)
    cmd += ["-i", origem, "-map", "0:v:0", "-map", "0:a?", "-map_metadata", "0",
            "-fps_mode", "passthrough"]
    filtro = _filtro(via, fator, dim, dominancia)
    if filtro:
        cmd += ["-vf", filtro]
    cmd += _video(via, codec)
    if dominancia:
        cmd += ["-flags", "+ilme+ildct", "-top", "1" if dominancia == "tff" else "0"]
    if codec == "prores":
        cmd += ["-pix_fmt", "yuv422p10le", "-c:a", "pcm_s16le"]
    else:
        if via not in ("cuda", "qsv"):
            cmd += ["-pix_fmt", "yuv420p"]
        cmd += ["-c:a", "aac", "-b:a", "192k"]
    tc = str((probe or {}).get("timecode") or "")
    if tc:
        cmd += ["-timecode", tc]
    return cmd + ["-f", "mov", saida_part]


# --------------------------------------------------------------- detecção
def _amostra(pasta: str, executar) -> str | None:
    """Um vídeo real minúsculo — só assim dá pra provar a DECODIFICAÇÃO."""
    alvo = os.path.join(pasta, "amostra.mp4")
    cmd = [resolver_ffmpeg(), "-y", "-hide_banner", "-v", "error",
           "-f", "lavfi", "-i", "color=c=black:s=640x360:r=30:d=0.4"]
    cmd += _video_cpu_h264()
    cmd += ["-pix_fmt", "yuv420p", alvo]
    try:
        r = executar(cmd, 40)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return alvo if r.returncode == 0 and os.path.exists(alvo) else None


def _provar(via: str, amostra: str, pasta: str, executar,
            probe: dict | None = None, limite_s: float | None = None,
            codec: str = "h264") -> bool:
    """Roda a receita DE PRODUÇÃO nesta máquina. Se ela não transcodificar uma
    amostra de meio segundo, também não vai transcodificar o cartão."""
    saida = os.path.join(pasta, "prova_{}.mov".format(via))
    cmd = montar_comando(
        amostra, saida, probe or {"largura": 640, "altura": 360},
        "metade", via, codec=codec)
    if limite_s:
        cmd[-1:-1] = ["-t", str(limite_s)]
    try:
        r = executar(cmd, 60)
    except (OSError, subprocess.TimeoutExpired):
        return False
    try:
        return r.returncode == 0 and os.path.getsize(saida) > 0
    except OSError:
        return False


def _chave_prova(origem: str | None, probe: dict | None,
                 codec: str = "h264") -> str:
    if not origem or not os.path.exists(origem):
        return "{}|sintetica:h264:yuv420p:640x360".format(codec)
    p = probe or {}
    return "|".join([
        codec,
        str(p.get("codec") or os.path.splitext(origem)[1]).lower(),
        str(p.get("pixel_format") or "").lower(),
        str(p.get("profile") or "").lower(),
        "{}x{}".format(int(p.get("largura") or 0), int(p.get("altura") or 0)),
        str(p.get("field_order") or "").lower(),
    ])


def detectar_via(origem: str | None = None, probe: dict | None = None,
                  executar=_rodar, codec: str = "h264") -> str:
    """Qual cadeia de fato FUNCIONA nesta máquina, provada na prática.

    `ffmpeg -encoders` lista o que foi COMPILADO, não o que existe: numa
    máquina com placa NVIDIA ele lista `h264_amf` e `h264_qsv` do mesmo jeito.
    A escolha antiga confiava nessa lista, então num PC sem NVIDIA ela elegia
    `h264_nvenc`, todo arquivo falhava e o lote inteiro caía em contingência —
    zero proxies, sem ninguém entender por quê.

    O resultado fica em memória: uma detecção por execução da corrente (~2 s),
    e não em disco, porque troca de placa ou de driver mudaria a resposta.
    """
    codec = "prores" if str(codec).lower() == "prores" else "h264"
    # O SO somente elimina uma impossibilidade conhecida. No Mac, quem aprova
    # o motor ProRes e a receita real; ser Mac nunca basta.
    if codec == "prores" and (not _prores_hw_ativo() or not _eh_macos()):
        return "cpu"
    chave = _chave_prova(origem, probe, codec)
    if chave in _cache_via:
        return _cache_via[chave]
    via = "cpu"
    pasta = tempfile.mkdtemp(prefix="vibe_via_")
    try:
        real = bool(origem and os.path.exists(origem))
        amostra = origem if real else _amostra(pasta, executar)
        probe_amostra = probe if real else {"largura": 640, "altura": 360}
        if amostra:
            # videotoolbox é o último candidato de hardware: só existe no Mac,
            # e lá as vias de placa PC falham a prova rápido — quem decide é a
            # prova, nunca o sistema operacional (regra desta função).
            candidatos = (("prores_videotoolbox",) if codec == "prores" else
                           ("cuda", "qsv", "amf", "nvenc",
                            "videotoolbox", "vtenc"))
            for cand in candidatos:
                if _provar(
                        cand, amostra, pasta, executar, probe_amostra,
                        0.4 if real else None, codec=codec):
                    via = cand
                    break
    finally:
        shutil.rmtree(pasta, ignore_errors=True)
    _cache_via[chave] = via
    return via


NOME_VIA = {
    "cuda": "placa NVIDIA (cadeia completa)",
    "qsv": "placa Intel (cadeia completa)",
    "amf": "placa AMD (decodificação e codificação)",
    "nvenc": "placa NVIDIA (somente codificação)",
    "videotoolbox": "aceleração da Apple (VideoToolbox)",
    "vtenc": "aceleração da Apple (codificação; decode no processador)",
    "prores_videotoolbox": "motor ProRes da Apple",
    "cpu": "processador",
}
