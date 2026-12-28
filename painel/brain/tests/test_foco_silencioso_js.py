# -*- coding: utf-8 -*-
"""Contrato: reconciliar no foco sem mudanca NAO re-renderiza (clique morto 24/jul)."""
from pathlib import Path

NAV = (Path(__file__).resolve().parents[2] / "extension-vibe" / "js" / "v4" / "nav.js").read_text(encoding="utf-8")


def test_render_pos_reconciliacao_e_condicional():
    assert "if (mudou || projetoProvisorioVisivel())" in NAV
    # o render incondicional antigo nao pode voltar
    trecho = NAV.split("avisarDepois(depois, mudou, true);")[1][:300]
    assert "renderEstadoAtual();" not in trecho.split("if (mudou")[0]


def test_telas_provisorias_marcadas():
    assert NAV.count("projeto-provisorio") >= 3  # lendo + falha + detector
