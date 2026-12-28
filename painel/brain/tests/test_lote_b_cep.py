"""Contratos do Lote B: entrega honesta e atualização viva do painel CEP."""

from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
COLETAR_JSX = RAIZ / "jsx" / "coletar.jsx"
FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
TAKES_JS = RAIZ / "extension-vibe" / "js" / "v4" / "takes.js"
LIVRE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "livre.js"
FILA_UI_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fila-ui.js"


def test_importar_decupado_recusa_ok_sem_sequencia_nova():
    src = COLETAR_JSX.read_text(encoding="utf-8")
    assert "var importou = app.project.importFiles([xmlPath], 1, alvo, 0);" in src
    assert "if (!importou || novas.length === 0)" in src
    assert 'return "ERRO:importFiles não criou sequência nova (xml=" + basename + ")";' in src


def test_fluxo_valida_entrega_antes_de_concluir_e_oferece_reimportacao():
    src = FLUXO_JS.read_text(encoding="utf-8")
    assert "function validarEntregaDecupagem(tipo, resumo)" in src
    assert "dec[tipo === \"fala\" ? \"fala\" : \"movimento\"]" in src
    assert "manifestoCorrespondente" in src
    assert '"resultado pronto; falta importar"' in src
    assert "registrarReimportacaoFila(idFilaManual" in src
    assert "ponte.importarXml(entrega.xml, true)" in src
    validar = src.index("var entrega = validarEntregaDecupagem(tipo, resumo);")
    concluir = src.index("fila.concluir(idFilaManual)", validar)
    assert validar < concluir

    fila_ui = FILA_UI_JS.read_text(encoding="utf-8")
    assert 'botao("importar XML"' in fila_ui
    assert "VIBE.filaFluxos.reimportar(m.atual)" in fila_ui


def test_evento_de_decupagem_atualiza_takes_e_livre():
    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    takes = TAKES_JS.read_text(encoding="utf-8")
    livre = LIVRE_JS.read_text(encoding="utf-8")
    assert "VIBE.eventos =" in fluxo
    assert 'VIBE.eventos.emitir("decupagemAtualizada"' in fluxo
    assert 'VIBE.eventos.assinar("decupagemAtualizada"' in takes
    assert "VIBE.views.takes(view._container, view._ctx)" in takes
    assert 'VIBE.eventos.assinar("decupagemAtualizada"' in livre
    assert "remonta()" in livre


def test_conclusao_atualiza_o_status_real():
    src = FLUXO_JS.read_text(encoding="utf-8")
    emitir = src.index('VIBE.eventos.emitir("decupagemAtualizada"')
    atualizar = src.index("VIBE.atualizarStatusReal()", emitir)
    assert emitir < atualizar


def test_caminho_automatico_tambem_guarda_acao_de_reimportar():
    src = FLUXO_JS.read_text(encoding="utf-8")
    inicio = src.index("function rodarDecupagemAuto(")
    fim = src.index("function esperarPonteLivre(", inicio)
    auto = src[inicio:fim]
    # rodada B (R4): o texto virou constante-contrato FALHA_IMPORT_PENDENTE —
    # é por ela que a reimportação se reconstrói depois de um reload
    assert "FALHA_IMPORT_PENDENTE" in auto
    assert "registrarReimportacaoFila(idFila" in auto
    assert "ponte.importarXml(entrega.xml, !!abrir)" in auto
    assert "fila.resolverFalha(idFila)" in auto
