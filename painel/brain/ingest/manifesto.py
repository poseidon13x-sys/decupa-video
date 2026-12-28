# -*- coding: utf-8 -*-
"""Manifesto da pasta: a ponte entre o disco e os pipelines de decupagem.

Monta o manifest v2 (mesmo schema que o `coletar.jsx` emite de dentro do host)
a partir de uma PASTA, via ffprobe — é o que permite decupar com o Premiere
fechado (spec 2026-07-26 §3 etapa 2).

Política de corrupção (regra do editor): um arquivo só vira "ilegível" depois
de ffprobe 2× E decodificação de teste falharem. E se mais de 20% do lote for
marcado ilegível, o problema é do AMBIENTE (ffmpeg ausente, disco desmontado),
não do material — a corrente PARA em vez de descartar o lote.
"""
from __future__ import annotations

import json
import os
import re
import subprocess

try:
    from brain.util.ffmpeg import resolver_ffmpeg, resolver_ffprobe
except ImportError:                  # rodando com brain/ como raiz do sys.path
    try:
        from util.ffmpeg import resolver_ffmpeg, resolver_ffprobe
    except ImportError:              # carregado avulso: nome puro, como antes
        def resolver_ffmpeg():
            return "ffmpeg"
        def resolver_ffprobe():
            return "ffprobe"

FFPROBE = resolver_ffprobe()
FFMPEG = resolver_ffmpeg()
_TIMEOUT_PROBE = 60
_TIMEOUT_DECODE = 120
LIMIAR_SANIDADE = 0.2  # >20% ilegíveis = erro de ambiente


def _rodar(cmd, timeout):
    # encoding EXPLÍCITO: sem isto o Python decodifica a saída do ffprobe com o
    # codepage do Windows (cp1252) e estoura em qualquer pasta com acento
    # ("FUNCIONÁRIOS SF"). Só passava porque o painel injeta PYTHONIOENCODING —
    # rodando de outro jeito, a sonda morria e o arquivo virava "ilegível".
    return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout,
                          encoding="utf-8", errors="replace",
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def _fracao(txt):
    """'30000/1001' -> 29.97002997; '25/1' -> 25.0; lixo -> 0."""
    try:
        num, _, den = str(txt or "").partition("/")
        n = float(num)
        d = float(den) if den else 1.0
        return n / d if d else 0.0
    except (ValueError, ZeroDivisionError):
        return 0.0


def _rotacao(stream):
    # displaymatrix (side_data) é o caminho moderno; tags.rotate o legado
    for sd in stream.get("side_data_list") or []:
        if "rotation" in sd:
            try:
                return int(sd["rotation"]) % 360
            except (TypeError, ValueError):
                pass
    try:
        return int((stream.get("tags") or {}).get("rotate", 0)) % 360
    except (TypeError, ValueError):
        return 0


def _timecode(dados, v):
    for fonte in (v.get("tags") or {}, (dados.get("format") or {}).get("tags") or {}):
        tc = fonte.get("timecode") or ""
        if re.match(r"^\d\d:\d\d:\d\d[:;]\d\d$", str(tc)):
            return str(tc)
    return ""


def sondar(caminho: str, executar=_rodar) -> dict | None:
    """ffprobe do arquivo → campos que a Preparação usa. None = não sondável."""
    cmd = [FFPROBE, "-v", "error", "-print_format", "json",
           "-show_format", "-show_streams", caminho]
    try:
        r = executar(cmd, _TIMEOUT_PROBE)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if r.returncode != 0:
        return None
    try:
        dados = json.loads(r.stdout or "{}")
    except json.JSONDecodeError:
        return None
    streams = dados.get("streams") or []
    v = next((s for s in streams if s.get("codec_type") == "video"), None)
    if not v:
        return None
    fmt = dados.get("format") or {}
    dur = 0.0
    for cand in (fmt.get("duration"), v.get("duration")):
        try:
            dur = float(cand)
            break
        except (TypeError, ValueError):
            continue
    audios = [s for s in streams if s.get("codec_type") == "audio"]
    nb = v.get("nb_frames")
    try:
        nb = int(nb)
    except (TypeError, ValueError):
        nb = 0
    return {
        "duracao": dur,
        "fps": _fracao(v.get("r_frame_rate")),
        "fps_txt": str(v.get("r_frame_rate") or ""),
        "fps_medio": _fracao(v.get("avg_frame_rate")),
        "largura": int(v.get("width") or 0),
        "altura": int(v.get("height") or 0),
        "codec": str(v.get("codec_name") or ""),
        "frames": nb,
        "audios": [{"canais": int(a.get("channels") or 0),
                    "taxa": int(a.get("sample_rate") or 0)} for a in audios],
        "timecode": _timecode(dados, v),
        "rotacao": _rotacao(v),
        "pixel_format": str(v.get("pix_fmt") or ""),
        "profile": str(v.get("profile") or ""),
        "bits": int(v.get("bits_per_raw_sample") or 0),
        "field_order": str(v.get("field_order") or ""),
        "sar": str(v.get("sample_aspect_ratio") or ""),
        "dar": str(v.get("display_aspect_ratio") or ""),
        "color_range": str(v.get("color_range") or ""),
        "color_space": str(v.get("color_space") or ""),
        "color_transfer": str(v.get("color_transfer") or ""),
        "color_primaries": str(v.get("color_primaries") or ""),
        "bytes": int(fmt.get("size") or 0),
    }


def _decode_teste(caminho: str, executar=_rodar) -> bool:
    """Decodifica os primeiros frames de verdade — o desempate da corrupção."""
    cmd = [FFMPEG, "-v", "error", "-i", caminho, "-frames:v", "3", "-f", "null", "-"]
    try:
        r = executar(cmd, _TIMEOUT_DECODE)
    except (OSError, subprocess.TimeoutExpired):
        return False
    return r.returncode == 0


def classificar(caminho: str, executar=_rodar) -> tuple[str, dict | None]:
    """('ok', probe) | ('ilegivel', None) — com a escalada completa da spec."""
    probe = sondar(caminho, executar)
    if probe is None:
        probe = sondar(caminho, executar)        # 2ª tentativa (falha passageira)
    if probe is not None:
        return "ok", probe
    if _decode_teste(caminho, executar):          # ffprobe falhou mas decodifica?
        return "ok", None                         # legível, sem metadados confiáveis
    return "ilegivel", None


def checar_sanidade(total: int, ilegiveis: int) -> str:
    """'' = ok; senão a mensagem de erro de ambiente (corrente deve PARAR)."""
    if total >= 5 and ilegiveis / float(total) > LIMIAR_SANIDADE:
        return ("Leitura de mídia indisponível: {}/{} arquivos não puderam ser lidos. "
                "Isso indica um problema no ambiente (ffmpeg/disco), não no material. "
                "Nenhum arquivo foi descartado.").format(ilegiveis, total)
    return ""


def caminho_proxy_de(original: str) -> str:
    """Onde o DECUPA ESCREVE o proxy (convenção `Proxies/<base>_Proxy.mov`).
    Pra LER o que já existe use `proxy_existente_de` — o disco pode ter o
    `.mp4` do Media Encoder ou a pasta `Proxy` da câmera (wp9)."""
    base = os.path.splitext(os.path.basename(original))[0]
    return os.path.join(os.path.dirname(original), "Proxies", base + "_Proxy.mov")


def proxy_existente_de(original: str):
    """O proxy que já existe no disco para este original (resolvedor único de
    `proxies_camera`), ou None. Import tardio: `proxies_camera` importa este
    módulo."""
    from brain.ingest import proxies_camera
    return proxies_camera.resolver_proxy_de(original)


def gerar_manifest_pasta(itens: list[dict], destino: str, preset: str = "bruto") -> dict:
    """itens = [{caminho, probe}] já classificados 'ok'. Schema v2 do coletar.jsx."""
    clipes = []
    for i, item in enumerate(itens):
        caminho = item["caminho"]
        probe = item.get("probe") or {}
        proxy = proxy_existente_de(caminho)
        clipes.append({
            "id": i,
            "nome": os.path.basename(caminho),
            "original": caminho.replace("\\", "/"),
            "proxy": proxy.replace("\\", "/") if proxy else None,
            "pode_proxy": True,
            "original_seguro": True,
            "aviso_original": None,
            "bytes": int(probe.get("bytes") or 0),
            "fps": float(probe.get("fps") or 0.0),
            "in_origem": 0.0,
            "out_origem": float(probe.get("duracao") or 0.0),
        })
    return {
        "versao": 2,
        "preset": preset,
        "variante_evento": None,
        "gate_blur": False,
        "projeto_dir": destino.replace("\\", "/"),
        "sequencia": None,
        "clipes": clipes,
    }
