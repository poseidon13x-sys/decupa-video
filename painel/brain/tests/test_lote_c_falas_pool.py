"""Contratos do Lote C: uma unica fonte de verdade para marcar fala."""

from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"


def _escolha_fala() -> str:
    src = FLUXO_JS.read_text(encoding="utf-8")
    inicio = src.index("function decuparEscolhaFala(")
    fim = src.index("function decuparPoolFala(", inicio)
    return src[inicio:fim]


def test_escolher_usa_diretamente_as_falas_marcadas_do_manifesto_bruto():
    escolha = _escolha_fala()
    assert "var selecao = dividirPorFala(manifest);" in escolha
    assert "Analisar as falas marcadas" in escolha
    assert 'decuparEstimativa(host, "fala", dividirPorFala(manifest).fala)' in escolha


def test_pool_hibrida_redundante_nao_e_mais_aberta():
    escolha = _escolha_fala()
    assert "decuparPoolFala(host, manifest)" not in escolha


def test_revisar_abre_a_mesma_tela_canonica_do_passo_inicial():
    escolha = _escolha_fala()
    assert '"Revisar marcações de fala"' in escolha
    assert "decuparMarcarFalas(host, manifest" in escolha
    assert "somenteMarcar: true" in escolha


def test_tela_canonica_persiste_na_memoria_absoluta():
    src = FLUXO_JS.read_text(encoding="utf-8")
    assert "function marcarFalas(idents, on)" in src
    assert "patch.falas_marcadas[idents[i]] = !!on" in src
    assert "ponte.salvarMemoria(patch)" in src
