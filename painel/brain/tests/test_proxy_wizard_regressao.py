"""Regressoes do conferidor manual de proxies no wizard Comecar."""

from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
PONTE = ROOT / "extension-vibe" / "js" / "v4" / "ponte.js"
FLUXO = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"


def test_varredura_de_proxy_grande_tem_tempo_realista_e_feedback_visivel():
    ponte = PONTE.read_text(encoding="utf-8")
    varredura = ponte[
        ponte.index("function proxVarrer") : ponte.index("function proxGerar")
    ]
    assert 'cfg.JSX + "/proxies.jsx", 120000' in varredura

    fluxo = FLUXO.read_text(encoding="utf-8")
    botao = fluxo[fluxo.index('ui.botao("Conferir proxies na bin"') :]
    assert "Conferindo proxies" in botao
    assert "finalizarOperacaoPasso3" in botao


def test_pronto_tem_trava_compartilhada_e_confirma_a_memoria_antes_de_avancar():
    fluxo = FLUXO.read_text(encoding="utf-8")
    passo = fluxo[fluxo.index("function wizPasso3") : fluxo.index("function fmtDoSetup")]

    assert "iniciarOperacaoPasso3" in passo
    assert "finalizarOperacaoPasso3" in passo
    assert "configuracaoSalvaConfere" in passo
    assert "catch (eTudo)" in passo
    assert "finally" in passo


def test_status_do_runner_some_quando_processamento_termina():
    fluxo = FLUXO.read_text(encoding="utf-8")

    assert 'var status = h("div", "fx-note hidden", "Processando…")' in fluxo
    assert 'status.className = "fx-note" + (on ? "" : " hidden")' in fluxo
    assert '".fx-note.hidden{display:none}"' in fluxo
