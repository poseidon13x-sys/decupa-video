# -*- coding: utf-8 -*-
"""Fatia 3A — as recusas do caminho principal passam a vir com o gesto que destrava.

Critério de entrada (não é para converter tudo de uma vez): a frase precisa
barrar um gesto do editor, aparecer no caminho de todo dia (preparar, decupar,
montar, takes) e existir uma ação concreta que RESOLVE. Onde não há ação de
verdade, o aviso continua seco — botão que não resolve é pior que nenhum.
"""
import re
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
FLUXO_JS = V4 / "fluxo.js"
TAKES_JS = V4 / "takes.js"


def _janela(fonte, trecho, antes=320, depois=520):
    i = fonte.find(trecho)
    assert i >= 0, f"sumiu a mensagem «{trecho}»"
    return fonte[max(0, i - antes):i + depois]


# (mensagem, destino, foco esperado) — o botão abre a tela que resolve
LEVAM_PARA_UMA_TELA = [
    ("N\\u00e3o achei a bin dos brutos \\u2014 configure em Come\\u00e7ar.",
     "preparar", ".modulo-comecar"),
    ("Decupe o movimento primeiro — não achei os takes ouro.",
     "preparar", ".modulo-decupar"),
    ("Não achei fala ouro neste projeto. Decupe a fala primeiro.",
     "preparar", ".modulo-decupar"),
    ("Configure o projeto no Preparar antes de transcrever.",
     "preparar", ".modulo-comecar"),
    ("Não achei takes decupados — rode a Decupagem (movimento) primeiro",
     "preparar", ".modulo-decupar"),
    ("Não achei seus markers nesta sequência.", "montar-som", None),
    ("A fala selecionada ainda precisa do botão «Transcrever/adotar» na aba Fala.",
     "montar-fala", None),
]


def test_as_recusas_do_fluxo_levam_para_a_tela_que_resolve():
    fonte = FLUXO_JS.read_text(encoding="utf-8")
    for trecho, destino, foco in LEVAM_PARA_UMA_TELA:
        janela = _janela(fonte, trecho)
        assert "VIBE.recusa.avisar" in janela, f"«{trecho}» ainda é toast seco"
        assert f'destino: "{destino}"' in janela, f"«{trecho}» precisa levar para {destino}"
        if foco:
            assert f'foco: "{foco}"' in janela, f"«{trecho}» precisa abrir em {foco}"


def test_o_pedido_de_trazer_o_material_virou_botao_nas_quatro_portas():
    """A mesma frase barra montagem, textos, TTS e autofill. Todas ganham o botão.

    Cutover F6: a frase deixou de mandar o editor pra uma aba que não existe —
    ela agora nomeia a etapa 1 da linha, que é onde o material entra. As quatro
    portas continuam sendo quatro, e continuam falando a mesma língua."""
    fonte = FLUXO_JS.read_text(encoding="utf-8")
    frase = "Traga o material do projeto em Produzir ▸ Brutos primeiro."
    assert fonte.count(f'ui.toast("{frase}"') == 0, "sobrou toast seco desta frase"
    assert fonte.count(f'VIBE.recusa.avisar("{frase}"') == 4, (
        "as quatro portas que pedem o material do projeto precisam do mesmo botão")
    assert "Configure o projeto no Preparar primeiro." not in fonte, (
        "a frase velha mandava abrir uma aba que morreu no cutover")


def test_a_seleccao_so_de_fala_manda_para_montar_fala():
    janela = _janela(TAKES_JS.read_text(encoding="utf-8"),
                     "A seleção só tem Fala. Use Produzir ▸ Fala;")
    assert "VIBE.recusa.avisar" in janela
    assert 'destino: "montar-fala"' in janela


# (arquivo, mensagem, rótulo do botão) — a ação é do próprio chamador
GESTOS_PROPRIOS = [
    (FLUXO_JS, "Não achei áudio nenhum nesta timeline.", "Ouvir a timeline de novo"),
    (FLUXO_JS, "Achei áudio na timeline, mas nenhum arquivo de música ",
     "Ouvir a timeline de novo"),
    (FLUXO_JS, "Selecione os clipes de voz na timeline pra limpar.",
     "Ler a seleção de novo"),
    (TAKES_JS, "Essa pasta não tem uma decupagem — aponte a pasta _decupar do projeto.",
     "Escolher outra pasta"),
    (TAKES_JS, "nenhum take no filtro atual pra virar pool", "Limpar os filtros"),
]


def test_as_recusas_que_se_resolvem_na_propria_tela_trazem_o_gesto():
    for arquivo, trecho, rotulo in GESTOS_PROPRIOS:
        janela = _janela(arquivo.read_text(encoding="utf-8"), trecho, antes=360, depois=560)
        assert "VIBE.recusa.avisar" in janela, f"«{trecho}» ainda é toast seco"
        assert f'"{rotulo}"' in janela, f"«{trecho}» precisa oferecer «{rotulo}»"
        assert "aoAgir" in janela, f"«{trecho}» precisa de uma ação de verdade"


def test_limpar_filtro_so_aparece_quando_limpar_resolve():
    """Mesma lei da tela vazia: sem filtro ligado, limpar filtro não resolve nada."""
    janela = _janela(TAKES_JS.read_text(encoding="utf-8"),
                     "nenhum take no filtro atual pra virar pool", antes=200, depois=560)
    assert "rotulosFiltrosAtivos()" in janela, (
        "o botão de limpar filtro só pode existir quando há filtro ligado")


def test_a_recusa_da_grade_da_musica_continua_seca_por_falta_de_acao():
    """A grade da música se cria na própria tela do Diretor: não há para onde levar."""
    fonte = FLUXO_JS.read_text(encoding="utf-8")
    trecho = "Não achei uma grade da música nesta sequência."
    janela = _janela(fonte, trecho, antes=120, depois=200)
    assert "VIBE.recusa.avisar" not in janela, (
        "sem ação que resolva, esta continua sendo um aviso simples")


def test_nenhuma_recusa_convertida_oferece_botao_de_mentira():
    """Toda chamada de avisar() com opções diz para onde vai OU o que faz."""
    alvo = re.compile(r"VIBE\.recusa\.avisar\(")
    total = 0
    for arquivo in sorted(V4.glob("*.js")):
        fonte = arquivo.read_text(encoding="utf-8")
        for m in alvo.finditer(fonte):
            total += 1
            janela = fonte[m.start():m.start() + 620]
            assert ("destino:" in janela or "aoAgir" in janela), (
                f"{arquivo.name} linha {fonte[:m.start()].count(chr(10)) + 1}: "
                "recusa sem destino nem ação")
    assert total >= 12, f"a fatia prometeu pelo menos 12 conversões; achei {total}"
    # o teto era 20 quando só existia a 3A. A 3B trouxe a segunda leva (mais 15,
    # em 14 chamadas) sob o mesmo critério — o freio continua, no lugar novo.
    assert total <= 40, f"profundidade acima de volume: {total} conversões é pressa"
