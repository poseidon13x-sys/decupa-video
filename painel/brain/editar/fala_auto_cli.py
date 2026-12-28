# -*- coding: utf-8 -*-
"""Entrada pequena do painel para costurar automaticamente a fala ouro."""

from __future__ import annotations

import argparse
from copy import deepcopy
import json
from pathlib import Path
import sys


_RAIZ = Path(__file__).resolve().parents[2]
if str(_RAIZ) not in sys.path:
    sys.path.insert(0, str(_RAIZ))

from brain.editar.fala_costura import costurar_auto  # noqa: E402


def _palavras_do_take(take):
    palavras = deepcopy(take.get("palavras") or [])
    if palavras:
        return palavras
    texto = str(take.get("texto") or "").strip()
    if not texto:
        return []
    return [{
        "word": texto,
        "start": float(take.get("in", 0.0) or 0.0),
        "end": float(take.get("out", take.get("in", 0.0)) or 0.0),
    }]


def _takes_ouro(manifesto):
    originais = manifesto.get("originais") or {}
    saida = []
    for take in manifesto.get("takes") or []:
        if take.get("pilha") != "ouro":
            continue
        palavras = _palavras_do_take(take)
        if not palavras:
            continue
        src_manifesto = take.get("src") or take.get("orig") or ""
        src_original = take.get("orig") or originais.get(src_manifesto) or src_manifesto
        saida.append({
            "src": src_original,
            "in": float(take.get("in", palavras[0]["start"])),
            "out": float(take.get("out", palavras[-1]["end"])),
            "texto": str(take.get("texto") or "").strip(),
            "palavras": palavras,
        })
    return saida


def gerar_roteiro_auto(caminho_manifesto, teto_s, *, seed=0, cliente_llm=None):
    """Lê só os takes ouro e devolve o ``roteiro_fala`` fiel ao manifesto."""
    with Path(caminho_manifesto).open(encoding="utf-8") as arquivo:
        manifesto = json.load(arquivo)
    takes = _takes_ouro(manifesto)
    if not takes:
        raise ValueError("não achei nenhum trecho de fala ouro neste projeto")
    return costurar_auto(
        takes, float(teto_s), cliente_llm=cliente_llm, seed=int(seed))


def main(argv=None, *, cliente_llm=None, saida=None):
    parser = argparse.ArgumentParser(description="Costura a fala ouro do DECUPA.VIDEO")
    parser.add_argument("manifesto")
    parser.add_argument("teto_s", type=float)
    parser.add_argument("--seed", type=int, default=0)
    args = parser.parse_args(argv)
    roteiro = gerar_roteiro_auto(
        args.manifesto, args.teto_s, seed=args.seed, cliente_llm=cliente_llm)
    print(json.dumps(roteiro, ensure_ascii=False), file=saida or sys.stdout, flush=True)
    return roteiro


if __name__ == "__main__":
    main()
