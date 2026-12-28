from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FLUXO = (ROOT / "extension-vibe/js/v4/fluxo.js").read_text(encoding="utf-8")
LIVRE_JSX = (ROOT / "jsx/livre.jsx").read_text(encoding="utf-8")


def test_diretor_oferece_correcao_e_grading_com_lapis_dos_mesmos_presets():
    assert '"Correção de cor automática"' in FLUXO
    assert '"Aplicar Grading"' in FLUXO
    assert 'VIBE.dock.abrirAjustes("correcao")' in FLUXO
    assert 'VIBE.dock.abrirAjustes("grading")' in FLUXO
    assert 'campoMontar("Acabamento", listaAcabamento' in FLUXO


def test_acabamento_reutiliza_acoes_livre_e_sempre_corrige_antes_do_grading():
    inicio = FLUXO.index("async function aplicarAcabamentoDiretor")
    fim = FLUXO.index("\n  }", inicio)
    bloco = FLUXO[inicio:fim]
    assert 'livreCorSelecionarTodosVideos' in bloco
    assert 'VIBE.acoes.correcao.rodar' in bloco
    assert 'VIBE.acoes.grading.rodar' in bloco
    assert bloco.index('VIBE.acoes.correcao.rodar') < bloco.index('VIBE.acoes.grading.rodar')
    assert 'rodar(ajCor, function (k, n, etapa)' in bloco
    assert '{ filaPaiId: filaPaiId }' in bloco


def test_cancelamento_do_acabamento_interrompe_o_diretor_em_vez_de_virar_aviso():
    inicio = FLUXO.index("async function aplicarAcabamentoDiretor")
    fim = FLUXO.index("\n  function _ritmoResultado", inicio)
    bloco = FLUXO[inicio:fim]
    assert bloco.count("if (eCor === CANCELADO) { throw eCor; }") == 1
    assert bloco.count("if (eGrade === CANCELADO) { throw eGrade; }") == 1
    chamada = FLUXO.index("await aplicarAcabamentoDiretor", fim)
    assert "idFilaDiretor" in FLUXO[chamada:chamada + 180]


def test_seletor_de_cor_pega_so_clipes_com_midia_da_sequencia_ativa():
    assert "function livreCorSelecionarTodosVideos()" in LIVRE_JSX
    assert "cl.projectItem.getMediaPath()" in LIVRE_JSX
    assert "cl.setSelected(1, 1)" in LIVRE_JSX


def test_pipeline_aguarda_acabamento_depois_dos_efeitos():
    fx = FLUXO.index("resFx = await aplicarEfeitosDiretor")
    acabamento = FLUXO.index("await aplicarAcabamentoDiretor", fx)
    foco = FLUXO.index("await ponte.ativarSeq(alvoMont)", acabamento)
    assert fx < acabamento < foco
