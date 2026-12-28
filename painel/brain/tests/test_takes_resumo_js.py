# -*- coding: utf-8 -*-
"""Sub-aba «Resumo do evento» na aba Takes — lado do PAINEL (spec
`docs/ux-produzir/FEATURE-RESUMO-EVENTO.md` §7, com a EMENDA do §9).

O comportamento do módulo é testado em Node
(`extension-vibe/tests/takes-resumo-*.test.js`). Aqui ficam os gates que só o
pytest segura: ES5 estrito (não há linter no repo), a ordem de carga no
`index4.html`, o tamanho da costura na aba Takes e a EMENDA da decisão 26.d —
o disparo automático ao fim da decupagem CAIU; só o botão manual gera resumo.
"""
import re
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
MOD = V4 / "takes-resumo.js"
TAKES_JS = V4 / "takes.js"
INDEX = RAIZ / "extension-vibe" / "index4.html"


def test_modulo_novo_e_es5_estrito():
    src = MOD.read_text(encoding="utf-8")
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_o_modulo_antes_do_consumidor():
    html = INDEX.read_text(encoding="utf-8")
    assert html.index("js/v4/takes-resumo.js") < html.index("js/v4/takes.js")


def test_a_aba_takes_ganha_so_a_costura_da_busca_e_a_sub_aba():
    """§7.4/§11: a ÚNICA superfície nova em `takes.js` é a busca por fonte."""
    src = TAKES_JS.read_text(encoding="utf-8")
    assert "VIBE.views.takes.buscarPorFonte" in src
    assert "VIBE.takesResumo.montarSubAba" in src
    # a busca é reusada, não reimplementada
    assert "function matchBusca(t)" in src
    assert "baseName(t.src)" in src
    # nada de rolar até o take (o card não tem id no DOM e o grid é lazy)
    assert "scrollIntoView" not in src


def test_o_resumo_nao_dispara_sozinho_no_meio_da_decupagem():
    """EMENDA da decisão 26.d: o automático incondicional CAIU. O módulo não
    escuta evento de decupagem e só chama o motor uma vez — pelo botão."""
    src = MOD.read_text(encoding="utf-8")
    assert "decupagemAtualizada" not in src
    assert src.count("rodarPython(") == 1, "o motor só é chamado de um lugar: o botão"
    # trava de 1 processo Python (§9): se há trabalho rodando, o botão espera
    assert "ocupado" in src


def test_o_painel_ramifica_pelos_estados_que_o_motor_devolve():
    """O CLI sai SEMPRE com código 0; quem decide o que mostrar é o painel."""
    src = MOD.read_text(encoding="utf-8")
    for estado in ("sem-takes", "sem-chave", "falhou", "pronto"):
        assert '"%s"' % estado in src, "falta ramificar o estado %r do motor" % estado
    assert "resumo_evento_cli.py" in src


def test_o_renderizador_escapa_antes_de_qualquer_transformacao():
    """R4/R8: texto de IA em cima de transcrição é entrada não confiável e o
    painel é um Chromium com Node ligado."""
    src = MOD.read_text(encoding="utf-8")
    assert "escapar(md)" in src, "mdParaHtml escapa o texto inteiro ANTES de parsear"
    for entidade in ("&amp;", "&lt;", "&gt;", "&quot;"):
        assert entidade in src, "falta escapar %r" % entidade
    # o marcador de citação de bloco é lido JÁ escapado (&gt;), prova de que o
    # escape vem primeiro
    assert re.search(r"\^&gt;", src), "o parser trabalha em cima do texto já escapado"


def test_o_texto_visivel_fala_a_lingua_do_produto():
    src = MOD.read_text(encoding="utf-8")
    assert "rascunho" not in src.lower()
    for termo in ("VIDEO:", "video_via_", "extension-video"):
        assert termo not in src
