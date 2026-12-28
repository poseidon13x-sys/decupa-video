# -*- coding: utf-8 -*-
"""Etapa 3 (Conteúdo) com as DUAS rotas de proxy (decisão do editor 31/07):
pelo plugin (mesmo motor ffmpeg + prova de via da Preparação automática) ou
pelo Premiere — e o reconhecimento é UM só (varrer/anexar), venha o proxy de
onde vier."""
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
FLUXO = (RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js").read_text(encoding="utf-8")


def _corpo(nome):
    ini = FLUXO.index("function " + nome)
    fim = FLUXO.index("\n  function ", ini + 10)
    return FLUXO[ini:fim]


def test_card_oferece_as_duas_rotas():
    assert "Proxies: pelo plugin ou pelo Premiere" in FLUXO
    assert "Gerar proxies pelo plugin" in FLUXO
    assert "Conferir proxies na bin" in FLUXO      # a rota Premiere continua viva
    assert "Gere os proxies pelo Premiere</b><br>Na bin" not in FLUXO  # card antigo morreu


def test_gerar_pelo_plugin_usa_o_motor_da_preparacao():
    corpo = _corpo("gerarProxiesPeloPlugin")
    assert '/proxies/gerar.py"' in corpo
    assert '"--lista"' in corpo
    # só os SEM proxy entram (varrer antes); anexa e relê DEPOIS de gerar —
    # proxy é vínculo por projeto, arquivo no disco não conta até o attach
    assert corpo.index("proxies.varrer(") < corpo.index("rodarPython")
    assert corpo.index("rodarPython") < corpo.index("anexarExistentes")
    # trava de operação do passo 3: não concorre com conferir/finalizar
    assert 'iniciarOperacaoPasso3("proxies-plugin")' in corpo
    assert 'finalizarOperacaoPasso3("proxies-plugin")' in corpo
    # falha honesta: erro vira wiz.proxyErro + toast, nunca sucesso calado
    assert "wiz.proxyErro = erroLeigo(e)" in corpo


def test_status_do_wizard_conhece_o_estado_gerando():
    corpo = _corpo("statusProxiesWizard")
    assert "proxyGerando" in corpo
    assert "gerando" in corpo
