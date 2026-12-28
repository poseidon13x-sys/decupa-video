# -*- coding: utf-8 -*-
"""Efeitos do cookbook + cola/corte na batida aceitam item composto (spec §F3)."""
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
LIVRE = (RAIZ / "extension-vibe" / "js" / "v4" / "livre.js").read_text(encoding="utf-8")
# jsx mora na raiz do repo (jsx/), nao em extension-vibe/jsx (que nao existe).
EDITAR = (RAIZ / "jsx" / "editar.jsx").read_text(encoding="utf-8")

def test_dump_marca_composto():
    assert "composto" in EDITAR

def test_resolvedor_tem_predicado():
    corpo = LIVRE.split("function resolverAlvosTimeline")[1].split("\n  function ")[0]
    assert "aceitaComposto" in corpo

def test_familias_liberadas_usam_predicado():
    # efeitos do cookbook (_fxAcao/_fxPrevoo) e cola/corte na batida
    assert LIVRE.count("aceitaComposto") >= 4

def test_gate_de_midia_tem_toast_leigo():
    assert "não funciona em sequência aninhada" in LIVRE
