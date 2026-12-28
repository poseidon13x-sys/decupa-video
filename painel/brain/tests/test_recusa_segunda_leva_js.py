# -*- coding: utf-8 -*-
"""Fatia 3B — segunda leva de recusa com ação.

Mesmo critério da 3A, sem afrouxar: a frase precisa BARRAR um gesto do editor,
estar no caminho de todo dia e existir uma ação concreta que RESOLVE. As
famílias que o mapa (docs/qa/2026-08-08-recusa-com-acao-o-que-sobrou.md) marcou
como dependentes de algo que ainda não existe continuam secas — e este arquivo
prova que continuam.
"""
import re
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
FLUXO_JS = V4 / "fluxo.js"
TAKES_JS = V4 / "takes.js"
AJUSTES_JS = V4 / "ajustes.js"
LIVRE_JS = V4 / "livre.js"
CALIBRADOR_JS = V4 / "calibrador-decupagem.js"


def _janela(arquivo, trecho, antes=320, depois=560):
    fonte = arquivo.read_text(encoding="utf-8")
    i = fonte.find(trecho)
    assert i >= 0, f"sumiu a mensagem «{trecho}» de {arquivo.name}"
    return fonte[max(0, i - antes):i + depois]


# (arquivo, mensagem, destino, tipo) — o botão abre a tela que resolve
LEVAM_PARA_UMA_TELA = [
    (AJUSTES_JS, "Marque um ou mais cards pelo botão + na aba Takes antes de calibrar.",
     "takes", "info"),
    (CALIBRADOR_JS, "Marque um ou mais cards pelo botão + antes de calibrar.",
     "takes", "info"),
    (TAKES_JS, "essa seleção só tem fala — a Livre usa B-roll (movimento), então não virou pool",
     "montar-fala", "erro"),
    # o final «para criar esta pool» separa esta da irmã que é lançada como
    # Error e cai no quadro da própria Livre (livre.js:691)
    (LIVRE_JS, "A seleção tem Fala. Use Produzir ▸ Fala; deixe apenas clipes de imagem para criar esta pool.",
     "montar-fala", "erro"),
    (FLUXO_JS, "Crie uma grade em Montar antes de colar na batida.",
     "montar-som", "info"),
]


def test_as_recusas_desta_leva_levam_para_a_tela_que_resolve():
    for arquivo, trecho, destino, tipo in LEVAM_PARA_UMA_TELA:
        janela = _janela(arquivo, trecho)
        assert "VIBE.recusa.avisar" in janela, f"{arquivo.name}: «{trecho}» ainda é toast seco"
        assert f'destino: "{destino}"' in janela, (
            f"{arquivo.name}: «{trecho}» precisa levar para {destino}")
        assert f'tipo: "{tipo}"' in janela, (
            f"{arquivo.name}: «{trecho}» mudou de tom sem motivo (era {tipo})")


# (arquivo, mensagem, rótulo) — a ação é do próprio chamador e refaz o gesto
GESTOS_PROPRIOS = [
    (FLUXO_JS, "A trilha lida pertence a outra sequência.", "Ler a trilha desta timeline"),
    # a mesma frase abre a linha da camada em fx-mini; o «Use «Recolocar»
    # aponta a recusa, não o rótulo da lista.
    # wp5e (26/08): a recusa deixou de mandar pro botão solto «Usar markers da
    # batida» (que morreu) e passa a nomear a escolha real do card.
    (FLUXO_JS, "As guias da batida não estão na régua desta timeline. Escolha «Automático, na batida»",
     "Recolocar a grade nesta timeline"),
    (FLUXO_JS, "Marque in/out na timeline (a região a preencher) antes.",
     "Ler a timeline de novo"),
    (TAKES_JS, "Não consegui ler o caminho do arquivo escolhido.", "Escolher outro arquivo"),
    (LIVRE_JS, "Não consegui ler o caminho do arquivo escolhido.", "Escolher outro arquivo"),
    (LIVRE_JS, "Selecione clipes de vídeo na timeline primeiro.", "Ler a seleção de novo"),
    (AJUSTES_JS, "Essa pasta não tem uma decupagem de movimento.", "Escolher outra pasta"),
    (AJUSTES_JS, "Não consegui ler esse arquivo — ele precisa ser um .json de memória.",
     "Escolher outro arquivo"),
]


def test_as_recusas_que_se_refazem_na_propria_tela_trazem_o_gesto():
    for arquivo, trecho, rotulo in GESTOS_PROPRIOS:
        janela = _janela(arquivo, trecho, antes=360, depois=620)
        assert "VIBE.recusa.avisar" in janela, f"{arquivo.name}: «{trecho}» ainda é toast seco"
        assert f'"{rotulo}"' in janela, f"{arquivo.name}: «{trecho}» precisa oferecer «{rotulo}»"
        assert "aoAgir" in janela, f"{arquivo.name}: «{trecho}» precisa de uma ação de verdade"


def test_as_duas_portas_de_abrir_o_arquivo_de_memoria_oferecem_o_mesmo_gesto():
    """Ler pelo disco (CEP) e ler pelo navegador falham diferente e resolvem igual."""
    fonte = AJUSTES_JS.read_text(encoding="utf-8")
    assert fonte.count('ui.toast("Não consegui abrir o arquivo."') == 0, (
        "sobrou toast seco de arquivo ilegível")
    janela = _janela(AJUSTES_JS, "Não consegui abrir o arquivo.", antes=120, depois=260)
    assert "VIBE.recusa.avisar" in janela and '"Escolher outro arquivo"' in janela
    assert "catch (e) { outroArquivo(); }" in fonte, "a rota do disco precisa do gesto"
    assert "rd.onerror = outroArquivo" in fonte, "a rota do navegador precisa do mesmo gesto"


# A janela destes três começa NA frase (antes=40, só o `VIBE.recusa.avisar(`):
# olhar para trás pegaria o «tentar de novo» da faixa de falha que já existe ao
# lado e daria verde de graça.
def test_a_trilha_de_outra_sequencia_chama_a_leitura_de_verdade():
    """O botão só vale se dispara a MESMA função do «Ler a trilha desta timeline»."""
    janela = _janela(FLUXO_JS, "A trilha lida pertence a outra sequência.",
                     antes=40, depois=400)
    assert "lerTrilhaDaTimeline(" in janela, "o botão precisa reler a trilha, não só avisar"


def test_a_grade_fora_da_timeline_chama_o_replantio_de_verdade():
    janela = _janela(FLUXO_JS, "As guias da batida não estão na régua desta timeline. Escolha «Automático, na batida»",
                     antes=40, depois=700)
    assert '"replantar"' in janela, "o botão precisa recolocar a grade, não só avisar"
    # handleCamBtn é async: a falha do replantio tem que aparecer, não sumir
    assert "erroLeigo(eRep)" in janela, "replantio que falha não pode morrer calado"


def test_o_in_out_da_regiao_refaz_o_preenchimento():
    janela = _janela(FLUXO_JS, "Marque in/out na timeline (a região a preencher) antes.",
                     antes=40, depois=400)
    assert "autofill(runner, prog)" in janela, "o botão precisa reler a timeline e seguir"


# As famílias que o mapa mandou não tocar: o teste guarda a decisão.
CONTINUAM_SECAS = [
    (V4 / "portas.js", "Escolha um som primeiro (clique numa linha da lista)."),
    (FLUXO_JS, "Marque pelo menos uma família de efeito ou desligue os efeitos."),
    (FLUXO_JS, "Digite o BPM (ou bata o TAP) antes de criar a grade."),
    (FLUXO_JS, "A grade escolhida não existe mais — escolha outra na lista"),
    (V4 / "largada-ui.js", "Abra Montar ▸ Fala para escolher os arquivos."),
]


def test_o_que_o_mapa_mandou_nao_tocar_continua_seco():
    for arquivo, trecho in CONTINUAM_SECAS:
        janela = _janela(arquivo, trecho, antes=160, depois=240)
        assert "VIBE.recusa.avisar" not in janela, (
            f"{arquivo.name}: «{trecho}» ganhou botão que não resolve")


def test_a_segunda_leva_nao_inventou_botao_de_mentira():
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
    # 3A: 17. 3B: 15 recusas convertidas em 14 chamadas — as duas rotas de
    # leitura do arquivo de memória dividem o mesmo aviso.
    assert total >= 31, f"3A trouxe 17 e 3B prometeu 15; achei {total}"


def test_vazio_de_custos_nomeia_o_recorte_e_o_proximo_gesto():
    fonte = AJUSTES_JS.read_text(encoding="utf-8")
    assert '"Nenhum gasto no recorte «" + recorte + "». "' in fonte
    assert "Desligue «este projeto»" in fonte
    assert "Troque o período acima" in fonte


def test_os_arquivos_mexidos_continuam_es5_e_compilam():
    for arquivo in (FLUXO_JS, TAKES_JS, AJUSTES_JS, LIVRE_JS, CALIBRADOR_JS):
        out = subprocess.run(["node", "--check", str(arquivo)],
                             capture_output=True, text=True, timeout=120)
        assert out.returncode == 0, arquivo.name + ": " + out.stdout + out.stderr
