# -*- coding: utf-8 -*-
"""Decisão de produto do dono (16/ago/2026): Título/lettering e modelos .mogrt
NÃO fazem parte do release comercial — é feature futura, não pronta. Estes
testes exigem a AUSÊNCIA das superfícies da feature (opção do dropdown, botão
de .mogrt, módulos dedicados, tile da Livre, entrypoint JSX, estilos) e, ao
mesmo tempo, garantem que Roteiro e Narração permanecem intactos."""
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[2]
V4 = ROOT / "extension-vibe" / "js" / "v4"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8-sig")


# ------------------------------------------------- módulos dedicados saíram
def test_modulos_dedicados_de_titulos_nao_existem():
    for relativo in (
        "extension-vibe/js/v4/titulos.js",
        "brain/editar/titulo_mogrt.py",
        "brain/editar/titulos_scan.py",
    ):
        assert not (ROOT / relativo).exists(), (
            "%s deveria ter saído do release" % relativo
        )


def test_painel_v4_nao_carrega_script_de_titulos():
    index = _read(ROOT / "extension-vibe" / "index4.html")
    assert "titulos.js" not in index


# ------------------------------------------------- Livre: sem tile nem ação
def test_livre_nao_tem_ferramenta_titulo():
    nav = _read(V4 / "nav.js")
    livre = _read(V4 / "livre.js")
    assert '{ id: "titulo"' not in nav
    assert "VIBE.acoes.titulo" not in livre
    assert "VIBE.titulos" not in livre
    assert "editarImportarMGT" not in livre
    assert "biblioteca de títulos" not in livre


# ------------------------------------- Textos e roteiro: dropdown sem títulos
def test_secao_textos_do_fluxo_oferece_so_roteiro_e_narracao():
    fluxo = _read(V4 / "fluxo.js")
    assert 'v: "titulos"' not in fluxo
    assert "Títulos / lettering" not in fluxo
    assert "Escolher modelo de título" not in fluxo
    assert "mogrt" not in fluxo.casefold()
    # Roteiro e Narração permanecem no mesmo dropdown
    assert 'v: "roteiro"' in fluxo
    assert 'v: "tts"' in fluxo


def test_texto_py_nao_aceita_tarefa_titulos():
    from brain.editar import texto

    with pytest.raises(SystemExit):
        texto.main(["vibe_projeto.json", "saida", "--tarefa", "titulos"])




# ------------------------------------------------- JSX: sem inserção de mogrt
def test_jsx_nao_tem_insercao_de_mogrt():
    editar = _read(ROOT / "jsx" / "editar.jsx")
    assert "editarImportarMGT" not in editar
    assert "importMGT" not in editar
    # o roteiro aplicado como marcadores permanece
    assert "function editarMarcadores(" in editar


# ------------------------------------------------- estilos da biblioteca 2.0
def test_css_da_biblioteca_mogrt_saiu():
    css = _read(ROOT / "extension-vibe" / "css" / "v4.css")
    assert ".tg-" not in css
    assert "TITULO 2.0" not in css


# ------------------------------------------------- instaladores e artefatos








# ------------------------------------------------- o que PRECISA permanecer
def test_roteiro_e_narracao_permanecem_no_cerebro_e_no_painel():
    texto_py = _read(ROOT / "brain" / "editar" / "texto.py")
    assert "def roteiro_blocos(" in texto_py
    assert "def escrever_roteiro_txt(" in texto_py
    assert "elevenlabs" in texto_py.casefold()          # motor TTS permanece
    fluxo = _read(V4 / "fluxo.js")
    assert "Roteiro (marcadores)" in fluxo
    assert "Narração (TTS)" in fluxo
