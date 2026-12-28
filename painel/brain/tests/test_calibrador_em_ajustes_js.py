# -*- coding: utf-8 -*-
"""Ajustes informa calibragem fixa; curadoria dos Takes continua separada."""
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
TAKES = (RAIZ / "extension-vibe" / "js" / "v4" / "takes.js").read_text(encoding="utf-8")
AJUSTES = (RAIZ / "extension-vibe" / "js" / "v4" / "ajustes.js").read_text(encoding="utf-8")


def test_takes_nao_monta_mais_o_controle():
    assert "criarControle" not in TAKES, "o controle do calibrador saiu da aba Takes"
    assert "_calibradorControle" not in TAKES


def test_ajustes_mostra_somente_calibragem_padrao():
    assert "Calibragem padrão ativa" in AJUSTES
    assert "wrap.appendChild(calSecao())" not in AJUSTES


def test_ajustes_explica_que_reclassificar_nao_calibra():
    assert "reclassificar" in AJUSTES.lower()
    assert "não altera a calibragem" in AJUSTES


def test_ajustes_nao_oferece_acao_de_calibrar():
    assert 'wrap.appendChild(ajtSec("takes", "Calibrar decupagem"))' not in AJUSTES
    assert "wrap.appendChild(calSecao())" not in AJUSTES
