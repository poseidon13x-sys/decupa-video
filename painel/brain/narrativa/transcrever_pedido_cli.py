# -*- coding: utf-8 -*-
"""Transcreve um ditado curto para o campo de pedido do Diretor.

Reusa exatamente o transcritor WhisperX da decupagem de fala. O painel chama
este arquivo com o Python de ``.venv-narrativa`` e recebe um RESUMO pequeno;
nenhum áudio sai da máquina.
"""

from __future__ import annotations

import argparse
import json
import pathlib
import re
import sys


ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from brain.narrativa.n1_transcrever import transcrever  # noqa: E402


def texto_dos_segmentos(resultado: dict) -> str:
    partes = []
    for segmento in resultado.get("segmentos") or []:
        texto = re.sub(r"\s+", " ", str(segmento.get("text") or "")).strip()
        if texto:
            partes.append(texto)
    return " ".join(partes).strip()


def transcrever_pedido(wav: str, modelo: str = "large-v3") -> dict:
    caminho = pathlib.Path(wav)
    if not caminho.is_file():
        raise FileNotFoundError("não encontrei a gravação do pedido")
    resultado = transcrever(str(caminho), modelo, caminho.parent)
    texto = texto_dos_segmentos(resultado)
    if not texto:
        raise RuntimeError("não ouvi fala suficiente para preencher o pedido")
    return {
        "texto": texto,
        "segmentos": len(resultado.get("segmentos") or []),
        "modelo": modelo,
        "local": True,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("wav")
    parser.add_argument("--modelo", default="large-v3")
    args = parser.parse_args()
    print("PROGRESS 1/2 transcrevendo o pedido", flush=True)
    resumo = transcrever_pedido(args.wav, args.modelo)
    print("PROGRESS 2/2 preenchendo o texto", flush=True)
    print("RESUMO " + json.dumps(resumo, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
