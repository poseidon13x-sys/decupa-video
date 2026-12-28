# -*- coding: utf-8 -*-
"""Abertura e troca atômica preservam o isolamento entre projetos."""
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
NAV = (V4 / "nav.js").read_text(encoding="utf-8")
PONTE = (V4 / "ponte.js").read_text(encoding="utf-8")
FILA = (V4 / "fila.js").read_text(encoding="utf-8")


def test_boot_identifica_projeto_automaticamente_e_retry_so_existe_na_falha():
    assert "Sincronizar com o projeto" not in NAV
    boot = NAV.split("function boot()")[1].split("\n  function ")[0]
    assert "mostrarLendoProjeto()" in boot
    assert "checarProjeto(" in boot
    assert "mostrarProjetoNaoSincronizado" not in NAV
    falha = NAV.split("function mostrarFalhaProjeto()")[1].split("\n  function ")[0]
    assert '"Tentar de novo"' in falha
    assert "VIBE.ponte.faxinaAbertura" in NAV
    rodape = PONTE[PONTE.rfind("// A identidade só é lida"):]
    assert "projetoInfo().then" not in rodape
    assert "faxinaAbertura: faxinaAbertura" in PONTE


def test_boot_nunca_le_base_sem_id_e_fila_so_reidrata_depois_da_identidade():
    ler = PONTE[PONTE.index("function lerMemoria()"):PONTE.index("function salvarMemoria(")]
    assert "var mp = caminhoMemoria()" in ler
    assert "if (!mp)" in ler
    assert "return {};" in ler
    assert "ativarProjeto" in FILA
    fim = FILA[FILA.index("function iniciarReidrata"):]
    assert "if (!VIBE.env || !VIBE.env.isCEP) { iniciarReidrata(); }" in fim
    assert "VIBE.estado.assinarProjeto(aoTrocarProjeto)" in FILA


def test_troca_de_projeto_recarrega_navegacao_e_nao_reusa_fila_anterior():
    assert "VIBE.estado.definirProjeto(projeto.id)" in PONTE
    assert "VIBE.sequenceContext.suspenderProjeto(projeto.id)" in PONTE
    assert "VIBE.sequenceContext.projetoPronto" in NAV
    assert "VIBE.dock.suspender(true)" in NAV
    assert "VIBE.dock.suspender(false)" in NAV
    assert "_dados = { versao: 1, pausada: false, trabalhos: [] };" in FILA
    assert "var geracao = ++_reidratacaoGeracao;" in FILA
    assert "_filaPronta = sincronizarProdutores(reidratar(true, true, true), geracao);" in FILA
    assert 'addEventListener("focus"' in NAV
    assert 'addEventListener("visibilitychange"' in NAV
