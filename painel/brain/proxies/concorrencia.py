# -*- coding: utf-8 -*-
"""Prova prática do tamanho do pool de proxies.

O número não vem de núcleos do processador. Cada candidato roda a receita real
em amostras de 0,4 s do material atual, mede vazão e para na primeira perda de
ganho, falha de encoder ou falta de memória. O resultado só vive neste processo.
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import os
import subprocess
import threading
import time
import uuid

from brain.proxies import receita

_CACHE_N: dict[str, int] = {}
_CACHE_LOCK = threading.Lock()
_GANHO_MINIMO = 0.03
_AMOSTRA_S = 0.4
_TIMEOUT_PROVA = 60
_MARCAS_MEMORIA = (
    "out of memory",
    "cuda_error_out_of_memory",
    "not enough memory",
    "insufficient memory",
    "insufficient video memory",
    "device memory allocation failed",
    "failed to allocate",
    "cannot allocate memory",
)


def limpar_cache() -> None:
    with _CACHE_LOCK:
        _CACHE_N.clear()


def solicitacao(valor: str | None = None):
    """`1` é o caminho antigo; `auto` prova; inteiro >1 é teto da prova."""
    bruto = os.environ.get("DECUPAR_PROXY_CONC", "1") if valor is None else valor
    texto = str(bruto or "1").strip().lower()
    if texto == "auto":
        return "auto"
    try:
        return max(1, int(texto))
    except (TypeError, ValueError):
        return 1


def eh_falha_memoria(valor) -> bool:
    if isinstance(valor, dict):
        partes = list(valor.get("motivos") or [])
        partes += [valor.get("stderr") or "", valor.get("erro") or ""]
        texto = " ".join(map(str, partes))
    else:
        texto = str(valor or "")
    texto = texto.lower()
    return any(marca in texto for marca in _MARCAS_MEMORIA)


def _chave(trabalhos, escala: str, codec: str, teto) -> str:
    assinaturas = set()
    for trabalho in trabalhos:
        caminho = trabalho.get("caminho")
        probe = trabalho.get("probe") or {}
        assinaturas.add("{}|{}".format(
            trabalho.get("via") or "cpu",
            receita._chave_prova(caminho, probe, codec)))
    return "{}|{}|{}|{}".format(
        codec, escala, teto, ";".join(sorted(assinaturas)))


def _rodar(cmd, timeout=_TIMEOUT_PROVA):
    return subprocess.run(
        cmd, capture_output=True, text=True, timeout=timeout,
        encoding="utf-8", errors="replace",
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def _provar_item(trabalho, escala: str, codec: str, executar) -> dict:
    caminho = trabalho["caminho"]
    pasta = os.path.join(os.path.dirname(caminho), "Proxies")
    os.makedirs(pasta, exist_ok=True)
    saida = os.path.join(
        pasta, ".decupa-prova-pool-{}-{}.mov".format(os.getpid(), uuid.uuid4().hex))
    cmd = receita.montar_comando(
        caminho, saida, trabalho.get("probe") or {}, escala,
        trabalho.get("via") or "cpu", codec=codec)
    cmd[-1:-1] = ["-t", str(_AMOSTRA_S)]
    try:
        resultado = executar(cmd, _TIMEOUT_PROVA)
        erro = resultado.stderr or ""
        ok = resultado.returncode == 0 and os.path.getsize(saida) > 0
        return {"ok": ok, "erro": erro, "falha_memoria": eh_falha_memoria(erro)}
    except (OSError, subprocess.TimeoutExpired) as exc:
        return {"ok": False, "erro": str(exc),
                "falha_memoria": eh_falha_memoria(exc)}
    finally:
        try:
            if os.path.exists(saida):
                os.remove(saida)
        except OSError:
            pass


def _medir_n(trabalhos, n: int, escala: str, codec: str, executar) -> dict:
    amostras = [trabalhos[i % len(trabalhos)] for i in range(n)]
    inicio = time.perf_counter()
    executor = ThreadPoolExecutor(max_workers=n)
    futuros = [
        executor.submit(_provar_item, item, escala, codec, executar)
        for item in amostras
    ]
    try:
        resultados = [futuro.result() for futuro in futuros]
    except BaseException:
        for futuro in futuros:
            futuro.cancel()
        # Não espera aqui: o chamador encerra imediatamente todos os ffmpegs
        # registrados, inclusive os que estavam provando N.
        executor.shutdown(wait=False, cancel_futures=True)
        raise
    else:
        executor.shutdown(wait=True)
    segundos = max(time.perf_counter() - inicio, 1e-9)
    return {
        "ok": all(item["ok"] for item in resultados),
        "itens": len(resultados),
        "segundos": segundos,
        "falha_memoria": any(item["falha_memoria"] for item in resultados),
        "erros": [item["erro"] for item in resultados if not item["ok"]],
    }


def provar_n(chave: str, medir, teto: int) -> int:
    with _CACHE_LOCK:
        if chave in _CACHE_N:
            return _CACHE_N[chave]

    melhor_n = 1
    base = medir(1)
    if not base.get("ok"):
        with _CACHE_LOCK:
            _CACHE_N[chave] = 1
        return 1
    melhor_vazao = float(base.get("itens") or 1) / max(
        float(base.get("segundos") or 0), 1e-9)

    for candidato in range(2, teto + 1):
        medida = medir(candidato)
        if medida.get("falha_memoria") or not medida.get("ok"):
            break
        vazao = float(medida.get("itens") or candidato) / max(
            float(medida.get("segundos") or 0), 1e-9)
        if vazao < melhor_vazao * (1.0 + _GANHO_MINIMO):
            break
        melhor_n = candidato
        melhor_vazao = vazao

    with _CACHE_LOCK:
        _CACHE_N[chave] = melhor_n
    return melhor_n


def resolver_n(trabalhos, escala: str = "metade", codec: str = "h264",
               medir=None, executar=_rodar) -> int:
    """Resolve N com prova real e cache em memória; nunca consulta cpu_count."""
    pedido = solicitacao()
    if pedido == 1 or len(trabalhos) <= 1:
        return 1
    teto = len(trabalhos) if pedido == "auto" else min(int(pedido), len(trabalhos))
    chave = _chave(trabalhos, escala, codec, teto)
    medidor = medir or (
        lambda n: _medir_n(trabalhos, n, escala, codec, executar))
    return min(len(trabalhos), provar_n(chave, medidor, teto))
