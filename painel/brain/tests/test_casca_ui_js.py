# -*- coding: utf-8 -*-
"""Contrato de produto da Fatia 1: a moldura muda, o conteúdo legado é reaproveitado."""
import re
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
NAV = (V4 / "nav.js").read_text(encoding="utf-8")
CSS = (RAIZ / "extension-vibe" / "css" / "v4.css").read_text(encoding="utf-8")
INDEX = (RAIZ / "extension-vibe" / "index4.html").read_text(encoding="utf-8")
FILA_UI = (V4 / "fila-ui.js").read_text(encoding="utf-8")
FLUXO = (V4 / "fluxo.js").read_text(encoding="utf-8")
LIVRE = (V4 / "livre.js").read_text(encoding="utf-8")
TAKES = (V4 / "takes.js").read_text(encoding="utf-8")
BRIEFING_UI = (V4 / "briefing-ui.js").read_text(encoding="utf-8")
PONTE = (V4 / "ponte.js").read_text(encoding="utf-8")


def _corpo(nome, proximo):
    return NAV[NAV.index(f"function {nome}"):NAV.index(f"function {proximo}")]


def test_navegacao_tem_tres_modulos_planos_e_sem_trilho_de_etapas():
    """Cutover F6: a barra final é PRODUZIR | TAKES | LIVRE (+ ⚙ no topo)."""
    assert 'var MODULOS = [' in NAV
    for modulo, rotulo in (
        ("produzir", "Produzir"),
        ("takes", "Takes"),
        ("livre", "Livre"),
    ):
        assert f'id: "{modulo}"' in NAV
        assert f'nome: "{rotulo}"' in NAV
    registro = re.search(r"var MODULOS = \[(.*?)\n  \];", NAV, re.S)
    assert registro
    for morto in ("preparar", "montar", "config"):
        assert morto not in registro.group(1), \
            f"«{morto}» não é mais um módulo da barra (cutover F6)"
    shell = _corpo("montarShell", "marcarModulo")
    assert '"Fluxo"' not in shell
    assert "ui.stepper" not in NAV
    assert "fluxo-stepper" not in NAV
    assert "passo 2 de 5" not in NAV
    assert "Próximo: Decupar" not in NAV


def test_textos_visiveis_apontam_para_os_modulos_novos():
    antigos = (
        (BRIEFING_UI, "Abrir Decupar para marcar falas"),
        (BRIEFING_UI, "Abra Decupar para marcar as falas"),
        (BRIEFING_UI, "Não consegui abrir o Decupar"),
        (BRIEFING_UI, "passo 1 do Decupar"),
        (FILA_UI, "Abra Decupar para continuar"),
        (FLUXO, "Próximo: Decupar"),
        (FLUXO, "Próximo: Refinar"),
        (FLUXO, "Próximo: Finalizar"),
        (FLUXO, "Começar guarda o formato"),
        (FLUXO, "falas já marcadas no Decupar"),
        (FLUXO, "Pronto — ir pra Decupar"),
        (FLUXO, "Indo para Decupar"),
        (FLUXO, "Resolver no Começar"),
        (FLUXO, "Decupar: escolha movimento"),
        (FLUXO, "rode pelo Decupar"),
        (FLUXO, "Configure o projeto em Começar"),
        (FLUXO, "Refinar: preencha buracos"),
        (FLUXO, "Finalizar: ajustes de áudio"),
        (LIVRE, "Ouro/Variações nascem do <b>Fluxo</b>"),
        (LIVRE, "ir pro Fluxo"),
        (LIVRE, "estação Montar do Fluxo"),
        (LIVRE, "bin dos brutos em Começar"),
        (NAV, 'nome: "Começar"'),
        (NAV, 'nome: "Decupar"'),
        (NAV, 'nome: "Refinar"'),
        (NAV, 'nome: "Finalizar"'),
        (NAV, "no Fluxo, vale para a região marcada"),
        (NAV, "A geração por IA fica no Fluxo"),
        (NAV, "Diretor IA do Fluxo"),
        (PONTE, "escolha outra em Começar"),
        (TAKES, "Ir para Decupar"),
    )
    for fonte, texto in antigos:
        assert texto not in fonte

    for fonte, texto in (
        (BRIEFING_UI, "Ir para Montar ▸ Fala"),
        (BRIEFING_UI, "Abra Montar ▸ Fala para marcar os arquivos"),
        (BRIEFING_UI, "Não consegui abrir Montar ▸ Fala"),
        (FILA_UI, "Abra Produzir ▸ Brutos para continuar"),
        (FLUXO, "Continuar no Preparar"),
        (FLUXO, "Ir para Montar"),
        (FLUXO, "Continuar no Montar"),
        (FLUXO, "Ir para Livre"),
        (LIVRE, "Ouro/Variações nascem em <b>Produzir ▸ Decupagem</b>"),
        (LIVRE, "ir pra Decupagem"),
        (NAV, "Diretor IA da etapa «Gerar ideia»"),
        (TAKES, "Ir para Produzir ▸ Decupagem"),
    ):
        assert texto in fonte


def test_as_subabas_do_montar_morreram_com_a_aba():
    """Cutover F6: sem aba Montar não há sub-abas Som/Fala/Diretor no nav.js."""
    assert "SUBABAS_MONTAR" not in NAV
    assert "montar-subabas" not in NAV
    for morto in ("renderMontar", "renderPreparar", "escolherCategoriaLegada"):
        assert f"function {morto}" not in NAV


def test_conteudo_antigo_e_reaproveitado_sem_reescrever_fluxo():
    """A moldura encolheu; o MOTOR legado continua sendo reaproveitado inteiro."""
    livre = _corpo("renderLivre", "renderConfig")
    produzir = _corpo("renderProduzir", "irMontarFala")
    # A Livre mantém somente as ferramentas próprias; a estação «finalizar»
    # continua registrada como motor interno, sem superfície pública.
    assert "VIBE.views.livre" in livre
    assert 'renderEstacaoLegada("finalizar"' not in livre
    assert "Textos e roteiro" not in livre
    assert "function renderEstacaoLegada" in NAV
    # a aba nova não reimplementa tela nenhuma: ela hospeda o módulo dela
    assert "VIBE.produzirUi.render" in produzir
    # e as estações montar/refinar continuam declaradas porque seguem rodando
    # como SERVIÇO INVISÍVEL — produzir-musica.js monta VIBE.estacoes.montar
    # num host display:none pra poder usar fluxoGrade.aplicarCamada.
    for estacao in ("comecar", "decupar", "montar", "refinar", "finalizar"):
        assert f'id: "{estacao}"' in NAV
    musica = (RAIZ / "extension-vibe" / "js" / "v4" / "produzir-musica.js").read_text(encoding="utf-8")
    assert "VIBE.estacoes.montar(" in musica
    assert 'style.display = "none"' in musica
    assert "VIBE.fluxoGrade.aplicarCamada" in musica


def test_topo_mostra_projeto_e_sequencia_e_fila_continua_global():
    shell = _corpo("montarShell", "marcarModulo")
    assert "projeto-contexto" in shell
    assert "sequencia-contexto" in shell
    assert "VIBE.sequenceContext" in NAV
    assert "VIBE.filaUI.el" in shell
    assert shell.index("VIBE.filaUI.el") > shell.index('content = ui.h("main", "vibe-content")')
    assert shell.index("VIBE.dock.el") > shell.index("VIBE.filaUI.el")
    assert '<script src="js/v4/sequence-context.js"></script>' in INDEX
    assert ".modulos" in CSS
    assert ".montar-subabas" in CSS
    assert ".projeto-contexto" in CSS
    assert ".sequencia-contexto" in CSS


def test_faixa_unica_mostra_tempo_e_falha_com_saida_mesmo_durante_outro_trabalho():
    assert "function tempoRestante" in FILA_UI
    assert '"calculando tempo…"' in FILA_UI
    assert "fq-falha-global" in FILA_UI
    assert '" falhou · resolver"' in FILA_UI


def test_livre_preserva_a_mesma_view_e_o_mesmo_mosaico():
    livre = _corpo("renderLivre", "renderConfig")
    assert "VIBE.views.livre(content" in livre
    assert "FERRAMENTAS" in NAV
    # Contrato já consolidado: os 20 tiles não são recriados nem filtrados pela casca.
    assert NAV.count('{ id: "') >= 20


def test_livre_nao_expoe_mais_o_bloco_textos_e_roteiro():
    """Decisão direta do editor em 24/08: cortar somente essa superfície."""
    livre = _corpo("renderLivre", "renderConfig")
    assert 'renderEstacaoLegada("finalizar"' not in livre
    assert "Textos e roteiro" not in livre


def test_casca_dev_nao_cria_404_de_favicon_e_ajuda_tem_alvo_minimo():
    """O harness local deve abrir limpo e o alvo circular cumprir 24x24 px."""
    assert '<link rel="icon" href="data:,">' in INDEX
    ajuda = CSS[CSS.index(".help-btn {"):CSS.index(".help-btn:hover")]
    assert "width: 24px" in ajuda
    assert "height: 24px" in ajuda
