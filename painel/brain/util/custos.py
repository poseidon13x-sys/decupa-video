# -*- coding: utf-8 -*-
"""Escritor best-effort do livro-razão de custos de IA."""
from datetime import datetime
import json
import os
from pathlib import Path
import sys


# brain/util/custos.py -> util -> brain -> raiz do PROJECT
_PROJECT_ROOT = Path(__file__).resolve().parents[2]


def _arquivo():
    return _PROJECT_ROOT / "custos.jsonl"


def registrar(ferramenta, modelo, unidade, valor, detalhe=None,
              estimado=False, projeto=None, tokens=None):
    """Acrescenta uma linha e devolve bool; telemetria nunca lança ao chamador.

    `tokens` (aditivo, opcional) é o dict de contagem que o cliente comum de IA
    (`brain/ia/openrouter.py`) manda — `{entrada, saida, raciocinio,
    cache_lida}`; sem ele a linha sai exatamente como sempre saiu."""
    try:
        registro = {
            "ts": datetime.now().isoformat(timespec="seconds"),
            "projeto": str(projeto or os.environ.get("VIBE_PROJETO_NOME") or "?"),
            "ferramenta": str(ferramenta or "?"),
            "modelo": str(modelo or "?"),
            "unidade": str(unidade),
            "valor": valor,
            "estimado": bool(estimado),
        }
        if detalhe is not None:
            registro["detalhe"] = detalhe
        if tokens is not None:
            registro["tokens"] = tokens
        linha = json.dumps(registro, ensure_ascii=False, separators=(",", ":"))
        with open(_arquivo(), "a", encoding="utf-8") as arquivo:
            arquivo.write(linha + "\n")
        return True
    except Exception as exc:  # custo nunca pode derrubar edição/visão/narrativa
        try:
            print("AVISO custos: não consegui registrar (%s)" % exc,
                  file=sys.stderr, flush=True)
        except Exception:
            pass
        return False
