# -*- coding: utf-8 -*-
"""Duplo-clique em take de acervo trazido importa SO aquele arquivo (spec §F1.2)."""
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
TAKES_JS = (RAIZ / "extension-vibe" / "js" / "v4" / "takes.js").read_text(encoding="utf-8")
# jsx mora na raiz do repo (jsx/), nao em extension-vibe/jsx (que nao existe).
TAKES_JSX = (RAIZ / "jsx" / "takes.jsx").read_text(encoding="utf-8")
EDITAR_JSX = (RAIZ / "jsx" / "editar.jsx").read_text(encoding="utf-8")
LIVRE_JSX = (RAIZ / "jsx" / "livre.jsx").read_text(encoding="utf-8")
MIDIA_JSX = (RAIZ / "jsx" / "midia.jsx").read_text(encoding="utf-8")

def test_jsx_importa_e_abre_no_source():
    assert "function takesImportarEAbrirNoSource" in TAKES_JSX
    corpo = TAKES_JSX.split("function takesImportarEAbrirNoSource")[1].split("\nfunction ")[0]
    assert "midiaAcharOuImportar" in corpo
    assert "DECUPAGEM/" in MIDIA_JSX        # no bin do acervo
    assert ".xml" not in corpo.lower()     # nunca o XMEML inteiro
    assert "_midiaIndexar" in MIDIA_JSX     # releitura normalizada após importar

def test_fallback_do_duplo_clique_usa_import_individual():
    assert "takesImportarEAbrirNoSource" in TAKES_JS


def test_clique_simples_em_take_de_acervo_marca_in_out():
    """CLIQUE SIMPLES (abrirPlayer) num take de acervo LAZY tambem precisa do import
    individual. `takesAbrirNoSource` so marca in/out quando acha o projectItem; sem ele
    cai em openFilePath, que abre o arquivo INTEIRO (jsx/takes.jsx:104) — foi o que o
    editor viu: sprite com o corte certo, Source sem in/out (24/jul)."""
    corpo = TAKES_JS.split("function abrirPlayer")[1].split("\n  // ---")[0]
    assert "eventoManifesto" in corpo, "abrirPlayer nao distingue take de acervo"
    assert "takesImportarEAbrirNoSource" in corpo, "clique simples nao importa: fica sem in/out"


def test_reorganizar_timeline_importa_xml_em_bin_proprio_e_nao_na_raiz():
    corpo = TAKES_JSX.split("function takesImportarXml")[1].split("\nfunction ")[0]

    assert '"DECUPAGEM"' in corpo
    assert '"REORGANIZADAS"' in corpo
    assert "app.project.importFiles([String(path)], true, alvo, false)" in corpo


def test_fallbacks_de_musica_e_takes_auxiliares_nao_importam_na_raiz():
    assert '"DECUPA.VIDEO \\u25B8 MÚSICAS"' in EDITAR_JSX
    assert '"DECUPAGEM/IMPORTADOS"' in EDITAR_JSX
    assert "app.project.importFiles([path], true, app.project.rootItem, false)" not in EDITAR_JSX
    assert '"DECUPAGEM/IMPORTADOS"' in LIVRE_JSX
    assert "app.project.importFiles([path], true, app.project.rootItem, false)" not in LIVRE_JSX
