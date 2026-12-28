# -*- coding: utf-8 -*-
"""Os recursos de IA em beta precisam declarar o estado no painel."""

from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
NAV_JS = RAIZ / "extension-vibe" / "js" / "v4" / "nav.js"
GEN_JS = RAIZ / "extension-vibe" / "js" / "v4" / "gen.js"


def test_transicao_ia_declara_beta_no_tile_e_no_titulo_da_ferramenta():
    nav = NAV_JS.read_text(encoding="utf-8")

    assert 'id: "gen", nome: "Transição IA · Beta"' in nav
    assert 'cab.appendChild(ui.h("h2", "gen-tool-titulo", ferr.nome));' in nav
    assert "Em breve" not in nav


def test_porta_declara_beta_para_transicao_e_geracao_guiada_por_quadro():
    gen = GEN_JS.read_text(encoding="utf-8")

    assert 'h("span", "gen-beta", "Beta")' in gen
    assert gen.count('h("span", "gen-beta", "Beta")') == 1
    assert '"Geração guiada por quadro"' in gen
    assert 'modoTexto = modo === "transicao" ? "Transição IA" : modo === "img2vid" ?' in gen
    trecho_modo = gen[gen.index("modoTexto ="):gen.index("portaAtual.modo.textContent = modoTexto;")]
    assert "Beta" not in trecho_modo
    assert "Em breve" not in gen
