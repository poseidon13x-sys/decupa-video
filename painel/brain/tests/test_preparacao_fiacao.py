# -*- coding: utf-8 -*-
"""Fiação da Preparação automática: scripts carregados, contrato do plano
entre painel e cérebro, e os pontos que já morderam o projeto antes."""
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
INDEX = (RAIZ / "extension-vibe" / "index4.html").read_text(encoding="utf-8")
PONTE = (V4 / "ponte.js").read_text(encoding="utf-8")
FLUXO = (V4 / "fluxo.js").read_text(encoding="utf-8")
FILA = (V4 / "fila.js").read_text(encoding="utf-8")
LARGADA_UI = (V4 / "largada-ui.js").read_text(encoding="utf-8")
LARGADA = (V4 / "largada.js").read_text(encoding="utf-8")
PROXIES_JSX = (RAIZ / "jsx" / "proxies.jsx").read_text(encoding="utf-8")
COLETAR_JSX = (RAIZ / "jsx" / "coletar.jsx").read_text(encoding="utf-8")
DEBUG_JSX = (RAIZ / "jsx" / "_debug_proxy.jsx").read_text(encoding="utf-8")
PREPARAR_JSX = (RAIZ / "jsx" / "preparar.jsx").read_text(encoding="utf-8")


def test_scripts_carregam_antes_do_fluxo():
    for mod in ("largada.js", "largada-ui.js"):
        assert "js/v4/" + mod in INDEX, mod
    assert INDEX.index("js/v4/largada.js") < INDEX.index("js/v4/largada-ui.js")
    assert INDEX.index("js/v4/largada-ui.js") < INDEX.index("js/v4/fluxo.js")


def test_ponte_expoe_corrente():
    assert "corrente: corrente," in PONTE
    for fn in ("correnteDisparar", "correnteLer", "correnteCancelar", "correnteRetomar",
               "correnteListarOrigem", "correnteMarcarAterrissagem",
               "proxPresetsIngest", "proxGerarLista", "prepImportarPasta", "prepImportarXmls"):
        assert "function " + fn in PONTE, fn


def test_corrente_e_destacada_e_fora_da_lista_de_abate():
    """O processo da noite sobrevive ao fechamento do painel: detached + unref,
    e NÃO entra em registrarProcesso (que é varrido/morto na abertura)."""
    trecho = PONTE.split("function correnteDisparar")[1].split("function correnteCancelar")[0]
    assert "detached: true" in trecho
    assert 'stdio: "ignore"' in trecho
    assert "unref" in trecho
    assert "registrarProcesso" not in trecho


def test_disparo_recusa_corrente_ja_viva():
    trecho = PONTE.split("function correnteDisparar")[1].split("function correnteCancelar")[0]
    assert "correnteViva(jaTem)" in trecho
    assert "em andamento" in trecho


def test_heartbeat_do_painel_bate_com_o_do_cerebro():
    """90 s nos dois lados: régua diferente faria o painel oferecer 'Retomar'
    em cima de uma corrente viva (dois maestros na mesma pasta)."""
    from brain import corrente as mod
    assert mod._TRAVA_VIVA_S == 90
    trecho = PONTE.split("function correnteViva")[1].split("function correnteListarOrigem")[0]
    assert "90000" in trecho


def test_fila_aceita_o_tipo_preparacao():
    assert "preparacao: true" in FILA


def test_estacao_comecar_tem_entrada_e_preserva_o_wizard():
    assert "Preparação automática" in FLUXO
    assert "renderPreparacao" in FLUXO
    assert "renderWizard(host)" in FLUXO          # o fluxo antigo continua
    assert "VIBE.portao.wizDoSetup" in FLUXO


def test_botoes_da_preparacao_redesenham_a_tela_atual():
    """Se já estamos em Começar, só navegar para a mesma aba não redesenha."""
    trecho = FLUXO.split("function blocoPreparacao(host)")[1].split(
        "function enfileirarPreparacao")[0]
    assert trecho.count("renderPreparacao(host)") == 3
    assert 'irEstacao("comecar")' not in trecho


def test_bloco_da_preparacao_e_montado_dentro_do_render():
    """renderWizard/renderResumoProjeto começam com host.innerHTML = "" — um
    cartão anexado ANTES deles é apagado e nunca chega à tela (foi o que
    aconteceu na 1ª entrega). O bloco tem de ser montado DEPOIS da limpeza."""
    wiz = FLUXO.split("function renderWizard(host)")[1].split("\n  function ")[0]
    assert 'host.innerHTML = ""' in wiz
    assert wiz.index('host.innerHTML = ""') < wiz.index("blocoPreparacao(host)")
    assert wiz.index("blocoPreparacao(host)") < wiz.index("wizPasso1(host)")  # 1ª etapa

    res = FLUXO.split("function renderResumoProjeto(host, setup)")[1].split("\n  function ")[0]
    assert res.index('host.innerHTML = ""') < res.index("blocoPreparacao(host)")


def test_historico_da_preparacao_e_isolado_por_projeto():
    """Um projeto novo não pode herdar o cartão concluído da sessão anterior."""
    assert "function prepChaveDestinos()" in FLUXO
    assert "VIBE.estado.projetoAtual()" in FLUXO
    assert 'localStorage.getItem(prepChaveDestinos())' in FLUXO
    assert 'localStorage.setItem(prepChaveDestinos()' in FLUXO


def test_historico_preserva_lotes_separados_e_selecionaveis():
    assert "function prepPlanosConhecidos()" in FLUXO
    assert "function prepMostrarLotes(host, planoAtual)" in FLUXO
    assert "Cada lote mantém nome, andamento e recuperação próprios." in FLUXO
    assert "prepRegistrarDestino(plano)" in FLUXO
    assert "nomesEmUso" in FLUXO and "nomesEmUso" in LARGADA_UI


def test_escolha_de_arquivos_usa_input_file_e_nao_dialogo_do_cep():
    """Medido ao vivo (CDP 8098): `cep.fs.showOpenDialogEx` com multi-seleção +
    filtro de tipos devolve vazio — o editor selecionava e nada entrava. O
    caminho que funciona é <input type="file" multiple> lendo File.path, o mesmo
    do wizard (fluxo.js:1617); confirmado que o CEF expõe `path` em File."""
    fn = LARGADA_UI.split("function escolherArquivos")[1].split("\n  function ")[0]
    assert 'inp.type = "file"' in fn
    assert "inp.multiple = true" in fn
    assert ".path" in fn
    assert "showOpenDialogEx" not in fn


def test_escolha_de_arquivos_nunca_falha_em_silencio():
    """A 1ª versão engolia a exceção e devolvia [] — a falha virava 'nada
    aconteceu'. Agora todo caminho sem resultado passa por aoFalhar(motivo)."""
    fn = LARGADA_UI.split("function escolherArquivos")[1].split("\n  function ")[0]
    assert fn.count("aoFalhar(") >= 2


def test_os_dois_caminhos_aparecem_juntos_na_primeira_etapa():
    bloco = FLUXO.split("function blocoPreparacao(host)")[1].split("\n  function ")[0]
    assert "Começar pelo cartão" in bloco
    assert "Começar por uma pasta" in bloco
    assert 'novoForm("cartao")' in bloco and 'novoForm("pasta")' in bloco


def test_plano_concluido_continua_visivel_depois_de_aterrissar():
    """Uso real (27/jul): a corrente rodou inteira — 121 copiados, 121 proxies,
    282 takes de ouro, tudo importado — e o painel não mostrava NADA, porque
    prepPlanoRelevante descartava o plano assim que a aterrissagem terminava.
    O relatório ficava inalcançável e o trabalho parecia não ter acontecido."""
    fn = FLUXO.split("function prepPlanoRelevante")[1].split("\n  function ")[0]
    assert "dispensado" in fn                      # só sai quando o editor dispensa
    assert 'fase !== "concluida"' not in fn        # concluída NÃO descarta mais


def test_aterrissagem_configura_o_projeto_como_o_wizard():
    """Entregar material sem configurar o projeto deixa as estações seguintes
    cegas: o editor vê 'concluída' e Decupar/Montar não reconhecem nada. A
    aterrissagem cria somente a edição e grava o setup; BRUTOS não nasce."""
    fn = FLUXO.split("function prepConfigurarProjeto")[1].split("\n  // manda pro Media Encoder")[0]
    assert "NOME_BRUTOS" not in fn and "NOME_EDICAO" in fn
    assert fn.count("criarSequencia") == 1
    assert "concluirComecar" in fn
    assert "binNodeId" in fn                      # o setup precisa apontar pra bin
    assert "já estava configurado" in fn          # não atropela ajuste manual
    # falhar ao configurar não pode apagar o que já foi entregue
    assert "catch" in fn


def test_aterrissagem_registra_movimento_sem_apagar_lote_anterior():
    fn = FLUXO.split("function prepRegistrarDecupagens")[1].split(
        "function prepConfigurarProjeto")[0]
    assert "patch.acervos" in fn
    assert "plano.nomeLote" in fn
    assert "patch.acervos[" in fn
    assert "ponte.salvarMemoria(patch)" in fn


def test_preparacao_nao_cria_nem_preenche_timeline_brutos():
    automatica = FLUXO.split("function prepCriarSequencias")[1].split("\n  // manda pro Media Encoder")[0]
    manual = FLUXO.split("function wizPasso2(host)")[1].split("\n  // ---- Passo 3")[0]
    assert "NOME_BRUTOS" not in automatica
    assert automatica.count("criarSequencia") == 1
    assert "preencherBrutos" not in manual
    assert "Criar a timeline dos brutos" not in manual
    assert "Usar este formato" in manual
    assert 'var NOME_BRUTOS = "VIBE ▸ BRUTOS' not in FLUXO


def test_largada_expoe_as_quatro_caixas_e_nome_do_lote():
    """Os 4 itens do 'O que fazer' usam o MESMO card-checkbox (.fx-chk):
    fluxo único lê como família só (decisão do dono, 16/ago). Checkbox
    nativo saiu da seção — nenhum item pode parecer de outra geração."""
    # Renomeados de propósito na rodada 25-26/ago: "Backup" -> "IMPORTAR VÍDEOS"
    # e "Gerar proxies" -> "PROXY" (largada-ui.js). As chaves de dados
    # (form.etapas.backup / .proxies) não mudaram.
    for texto in ("IMPORTAR VÍDEOS", "PROXY", "Decupar movimento", "Decupar fala"):
        assert f'titulo: "{texto}"' in LARGADA_UI, texto
    secao = LARGADA_UI.split("// ---- o que fazer")[1].split("// ---- resumo")[0]
    assert secao.count("cardCaixa({") == 4
    assert "chk(" not in secao              # nenhum checkbox nativo na seção
    assert "Nome do lote" in LARGADA_UI
    assert "nomeLote" in LARGADA_UI


def test_planos_de_lotes_iguais_na_pasta_nao_compartilham_corrente_json():
    trecho = PONTE.split("function correnteCaminhoPlano")[1].split("\n  function correnteLer")[0]
    assert "idLote" in trecho
    assert '"lotes"' in trecho
    assert "corrente.json" in trecho


def test_formato_da_sequencia_vem_do_material():
    from brain import corrente as mod
    itens = [{"probe": {"largura": 3840, "altura": 2160, "fps": 29.97}} for _ in range(5)]
    itens.append({"probe": {"largura": 1920, "altura": 1080, "fps": 25.0}})   # o clipe fora do padrão
    fmt = mod.Corrente._formato_dominante(itens)
    assert (fmt["w"], fmt["h"]) == (3840, 2160)   # o raro não define a sequência
    assert fmt["variantes"] == 2
    assert mod.Corrente._formato_dominante([]) == {}


def test_aterrissagem_registra_a_decupagem_na_memoria_do_projeto():
    """Importar NÃO é decupar. A corrente roda com o Premiere fechado e grava o
    ponteiro na pasta do MATERIAL; a memória do painel é isolada POR PROJETO, ao
    lado do .prproj. Sem essa ponte o editor via "concluída" com 87 clipes
    importados e a aba Takes dizia "Ainda não há decupagem neste projeto" — foi
    o que aconteceu no Apadrinhamento em 28/jul."""
    fn = FLUXO.split("function prepRegistrarDecupagens")[1].split("\n  // Deixa o projeto")[0]
    assert "_manifest.json" in fn
    assert "DECUPADO_FALA_manifest" in fn        # fala e movimento são campos distintos
    assert "salvarMemoria" in fn
    assert "decupagens" in fn
    assert "não registrada" in fn                # falhar não pode ser silencioso
    # e a aterrissagem tem de CHAMAR isso
    trecho = FLUXO.split("function prepAterrissar")[1].split("function prepRegistrarDecupagens")[0]
    assert "prepRegistrarDecupagens(plano, resultado)" in trecho
    # o relatório precisa dizer que registrou — senão volta a ser invisível
    assert "Decupagem registrada no projeto" in LARGADA


def test_relatorio_diz_onde_o_material_foi_parar():
    fn = LARGADA.split("function linhasRelatorio")[1]
    assert "bin" in fn and "Sequência de decupagem" in fn
    assert "comProxy" in fn


def test_contagem_de_proxy_soma_o_que_ja_estava_anexado():
    """`anexados` conta só o que anexou AGORA; sem somar `jaTinha`, um lote
    inteiro já vinculado aparecia como 0 proxies no relatório."""
    trecho = FLUXO.split("function prepAterrissar")[1].split("function prepContingencia")[0]
    assert "jaTinha" in trecho
    assert "comProxy" in trecho


def test_aterrissagem_marca_estado_e_e_idempotente():
    trecho = FLUXO.split("function prepAterrissar")[1].split("function prepContingencia")[0]
    assert "_prepAterrissando[chavePlano]" in trecho
    assert "prepChaveRef(plano)" in trecho
    assert "marcarAterrissagem" in trecho
    assert "anexarExistentes" in trecho


def test_retomada_ganha_nova_linha_sem_trocar_de_lote():
    trecho = PONTE.split("function correnteRetomar")[1].split("\n  // marca no plano")[0]
    assert 'plano.filaId = "preparacao-"' in trecho
    assert "plano.idLote" in trecho
    assert "destino.filaId = plano.filaId" in trecho
    assert 'plano.estado.fase = "retomando"' in trecho
    assert 'plano.estado.erro = null' in trecho


def test_cancelamento_da_corrente_aparece_como_cancelado_na_fila():
    trecho = FLUXO.split("function prepAcompanhar")[1].split("function pintarPrepProgresso")[0]
    assert 'pr.fase === "cancelada"' in trecho
    assert "fila.descartar(_prepFilaId)" in trecho


def test_regra_sync_tolera_sufixo_legado_nos_tres_arquivos():
    """[SYNC:ehArquivoDeProxy] — o _Proxy_1 que o AME cria ao recusar sobrescrever
    tem de contar como proxy nos TRÊS, senão vira 'clipe sem proxy'."""
    for nome, txt in (("proxies.jsx", PROXIES_JSX), ("coletar.jsx", COLETAR_JSX),
                      ("_debug_proxy.jsx", DEBUG_JSX)):
        assert r"_proxy(_\d+)?\.\w+$" in txt, nome


def test_anexador_escolhe_candidato_mais_recente_nao_vazio():
    trecho = PROXIES_JSX.split("proxAnexarExistentes")[1]
    assert "_Proxy(_" in trecho
    assert "achadoMod" in trecho
    assert "tam > 0" in trecho


def test_contingencia_e_presets_de_ingest_existem():
    assert "$.global.proxGerarLista" in PROXIES_JSX
    assert "$.global.proxPresetsIngest" in PROXIES_JSX
    assert "IngestPresets" in PROXIES_JSX
    # anti-duplicata tambem na contingencia: saida existente nao re-encoda
    trecho = PROXIES_JSX.split("$.global.proxGerarLista")[1]
    assert "new File(outMov).exists" in trecho


def test_aterrissagem_jsx_e_idempotente():
    assert "$.global.prepImportarPasta" in PREPARAR_JSX
    assert "$.global.prepImportarXmls" in PREPARAR_JSX
    assert "_prJaImportado" in PREPARAR_JSX      # nao duplica master ja no projeto


def test_xml_da_aterrissagem_usa_importador_organizado_da_decupagem():
    fn = PONTE.split("function prepImportarXmls")[1].split("\n  function ")[0]
    assert "importarXml(" in fn
    assert "nomeBin" in fn
    assert 'evalJsx("prepImportarXmls"' not in fn


def test_sequencia_importada_mantem_nome_canonico_do_xml():
    fn = COLETAR_JSX.split("function _decupRotulo")[1].split("\n}")[0]
    assert "return base" in fn


def test_ui_em_linguagem_do_produto():
    """Texto da largada é comercial e impessoal: fala do sistema, não do usuário."""
    for proibido in ("dormir", "cansad", "noite toda", "amanhã de manhã"):
        assert proibido not in LARGADA_UI.lower(), proibido
    assert "O processamento continua mesmo com o painel ou o Premiere fechados." in LARGADA_UI


def test_pasta_sem_video_indica_o_proximo_gesto():
    assert "Escolha outra pasta acima ou confira se os vídeos" in LARGADA_UI
