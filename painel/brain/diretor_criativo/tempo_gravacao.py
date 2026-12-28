# -*- coding: utf-8 -*-
"""Extrai a HORA DE GRAVAÇÃO (creation_time) dos arquivos ORIGINAIS via ffprobe.

Por que existe: o modo cronológico (`cronologico.ordenar_por_gravacao`) ordena o
vídeo pela linha do tempo do EVENTO lendo `Take.timestamp_gravacao`. Esse campo só
é preenchido se o manifesto trouxer `creation_time` no take — e até 2026-07-19
NADA extraía isso dos arquivos (0/N em todo projeto; o cronológico degradava pra
ordem por nome de arquivo). Câmeras (Sony/Panasonic/GoPro) gravam `creation_time`
no metadado do arquivo; este módulo lê e devolve epoch em segundos.

REGRA DE OURO (provada ao vivo 2026-07-19): ler SEMPRE do ORIGINAL, NUNCA do proxy.
O proxy é transcodificado dias depois, então o `creation_time` dele é a hora do
transcode, não da gravação (ex.: original 2026-07-10T08:22Z vs proxy
2026-07-12T04:28Z). O caller passa o caminho do original (via `manifest["originais"]`).

`subprocess.run` é injetável (`_run`) pra testar sem ffprobe real.
"""
from __future__ import annotations

import datetime as _dt
import subprocess
from typing import Any, Callable

try:
    from brain.util.ffmpeg import resolver_ffprobe
except ImportError:                  # rodando com brain/ como raiz do sys.path
    try:
        from util.ffmpeg import resolver_ffprobe
    except ImportError:              # carregado avulso: nome puro, como antes
        def resolver_ffprobe():
            return "ffprobe"


def _iso_para_epoch(iso: str) -> float | None:
    """ISO-8601 do ffprobe -> epoch (s). None se vazio/ilegível. Nunca levanta."""
    s = (iso or "").strip()
    if not s:
        return None
    try:
        # ffprobe entrega "2026-07-10T08:22:16.000000Z"; normaliza o Z pro fromisoformat
        norm = s[:-1] + "+00:00" if s.endswith(("Z", "z")) else s
        return _dt.datetime.fromisoformat(norm).timestamp()
    except Exception:
        pass
    for fmt in ("%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M:%S"):
        try:
            return _dt.datetime.strptime(s, fmt).replace(
                tzinfo=_dt.timezone.utc).timestamp()
        except Exception:
            continue
    return None


def ler_creation_time(path: str, *, _run: Callable = subprocess.run) -> str | None:
    """String ISO do `creation_time` do arquivo (tag de formato; senão de stream).
    None se não achar. Nunca levanta — ausência de metadado é caso normal."""
    for entrada in ("format_tags=creation_time", "stream_tags=creation_time"):
        try:
            r = _run([resolver_ffprobe(), "-v", "error", "-show_entries", entrada,
                      "-of", "default=nokey=1:noprint_wrappers=1", str(path)],
                     capture_output=True, text=True, timeout=30)
            out = getattr(r, "stdout", "") or ""
        except Exception:
            out = ""
        for linha in out.splitlines():
            linha = linha.strip()
            if linha:
                return linha
    return None


def epoch_de(path: str, *, _run: Callable = subprocess.run) -> float | None:
    """Epoch (s) da hora de gravação do arquivo ORIGINAL, ou None."""
    return _iso_para_epoch(ler_creation_time(path, _run=_run) or "")


def _parece_proxy(caminho: str) -> bool:
    c = str(caminho or "").lower()
    return "_proxy" in c or "/proxies/" in c or "\\proxies\\" in c


def enriquecer_takes(takes: list[dict[str, Any]], originais: dict[str, Any] | None,
                     *, _run: Callable = subprocess.run) -> dict[str, Any]:
    """Carimba `timestamp_gravacao` (epoch s) + `ts_origem` em cada take, lendo o
    ORIGINAL do `src`. Esse é o campo canônico que os DOIS leitores consomem:
    `diretor_criativo_adapter` (`bruto.get("timestamp_gravacao")`) e o
    `adaptador_manifest._ts_gravacao` (via `_TS_CHAVES`).

    - `originais`: mapa src -> caminho do arquivo ORIGINAL (do manifesto). Se um src
      não estiver no mapa, cai no próprio `src` (em alguns manifestos o `src` já é o
      caminho original).
    - Cacheia por arquivo (um probe por original, não por take — 186 takes podem ser
      ~20 arquivos).
    - NÃO sobrescreve `timestamp_gravacao` já presente (back-fill é idempotente).
    - Muta os dicts de `takes` no lugar. Retorna resumo leigo pra transparência.
    """
    cache: dict[str, float | None] = {}
    com = 0
    proxies_evitados = 0
    for t in takes:
        if not isinstance(t, dict):
            continue
        if t.get("timestamp_gravacao") is not None:
            com += 1
            continue
        src = t.get("src")
        orig = (originais or {}).get(src)
        if orig is None:
            orig = src
        if orig is None:
            continue
        chave = str(orig)
        if chave not in cache:
            if _parece_proxy(chave):
                # nunca probar proxy: a hora dele é a do transcode, não da gravação
                proxies_evitados += 1
                cache[chave] = None
            else:
                cache[chave] = epoch_de(chave, _run=_run)
        ts = cache[chave]
        if ts is not None:
            t["timestamp_gravacao"] = ts
            t["ts_origem"] = "media_created"
            com += 1
    return {"n": len(takes), "com_hora": com, "sem_hora": len(takes) - com,
            "arquivos_probados": len([v for v in cache.values() if v is not None]),
            "proxies_evitados": proxies_evitados}
