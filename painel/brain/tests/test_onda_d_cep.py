"""Contratos visiveis da ONDA D no painel CEP.

Os asserts de fonte protegem hierarquia e texto aprovados no mockup. Os fluxos
com estado puro continuam cobertos pelos harnesses Node dos modulos reais.
"""

from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
V4 = ROOT / "extension-vibe" / "js" / "v4"
CSS = ROOT / "extension-vibe" / "css" / "v4.css"


def _js(nome):
    return (V4 / nome).read_text(encoding="utf-8")


def test_regressoes_de_memoria_salvamento_e_mapa_ficam_bloqueadas():
    fluxo = _js("fluxo.js")
    finalizar = fluxo[fluxo.index("VIBE.estacoes.finalizar"):]
    assert "refi = { mem: carregarMem(), editPlan: contextoEditPlanAtivo() };" in finalizar
    assert "Não consegui salvar a configuração. Nada foi iniciado. Salve o projeto e tente de novo." in fluxo
    assert "achei a bin de novo, mas não consegui gravar" in fluxo
    assert "return null;" in fluxo[fluxo.index("async function reResolverBin"):fluxo.index("async function decuparFluxoSegue")]
    assert "A timeline ativa não é deste fluxo." in fluxo


def test_identidade_do_projeto_protege_resultados_pesados():
    fluxo = _js("fluxo.js")
    assert "function capturarIdentidadeProjeto" in fluxo
    assert "function projetoDoTrabalhoContinuaAtivo" in fluxo
    # alarme falso "o projeto mudou" (host capengando pós-deletar timeline):
    # a conferência re-lê a identidade UMA vez antes de negar
    guarda = fluxo[fluxo.index("function projetoDoTrabalhoContinuaAtivo"):
                   fluxo.index("function lerResultadosPendentes")]
    assert "setTimeout" in guarda
    assert guarda.count("capturarIdentidadeProjeto()") == 2
    assert "function guardarResultadoPendente" in fluxo
    assert "O resultado ficou pronto para o projeto " in fluxo
    assert "Reabra o projeto " in fluxo
    assert "oferecerResultadoPendente" in fluxo


def test_cancelamento_parcial_e_cancelar_processamento_dizem_a_verdade():
    livre = _js("livre.js")
    dock = _js("dock.js")
    trecho = livre[livre.index('VIBE.acoes.decuparsel = {'):livre.index("// ------------------------------------------------ SPEED RAMP")]
    ao_take = trecho[trecho.index("function aoTake"):trecho.index("var mock")]
    assert "TAKE apenas acumula o plano" in trecho
    assert "livreDecupSelAplicar" not in ao_take
    assert "VIBE.decupSelCEP.commit" in trecho
    assert "_rampVerificarHelperUXP" not in trecho
    assert "decupsel_commit" not in livre
    assert "Acervo criado; timeline não alterada" in trecho
    assert "cancelado" in dock
    assert "Cancelar processamento" in fluxo_e_dock()


def test_decupar_selecao_entrega_os_limites_calculados_da_peca_ao_helper():
    livre = _js("livre.js")
    trecho = livre[livre.index('VIBE.acoes.decuparsel = {'):livre.index("// ------------------------------------------------ SPEED RAMP")]
    assert "timelineInTicks: timelineInTicks" in livre
    assert "timelineOutTicks: timelineOutTicks" in livre
    assert "mediaInTicks: mediaInTicks" in livre
    assert "mediaOutTicks: mediaOutTicks" in livre
    assert "ticksExatos: exato" in livre


def fluxo_e_dock():
    return _js("fluxo.js") + _js("dock.js")


def test_casca_nova_troca_etapas_por_modulos_sem_perder_recuperacao_local():
    fluxo = _js("fluxo.js")
    nav = _js("nav.js")
    # cutover F6 (decisão 28): a barra final é PRODUZIR | TAKES | LIVRE. As
    # sub-abas Som/Fala/Diretor IA foram embora com a aba Montar.
    #
    # WP5c (26/08): o que este pino protege é a CASCA — os registros de aba e
    # estação. Ele lia o arquivo inteiro, e isso passou a dar falso positivo:
    # «Diretor IA» voltou a existir em nav.js como o NOME DE UMA FERRAMENTA da
    # aba Livre (`FERRAMENTAS`, id `diretoria`, decisão do dono de 26/08), que
    # é outra coisa — abre uma janela do plugin, não uma sub-aba. A leitura
    # agora é feita só nos registros da casca, que é o que a decisão 28 mata.
    casca = nav[nav.index("var MODULOS = ["):nav.index("var ESTACAO_TXT = {")]
    for texto in ("Produzir", "Takes", "Livre"):
        assert texto in nav
    for morto in ('nome: "Som"', 'nome: "Fala"', 'nome: "Diretor IA"'):
        assert morto not in casca, f"a sub-aba morta «{morto}» voltou pra casca"
    assert "ui.stepper" not in nav
    assert "Próximo: Decupar" not in nav
    assert "Não concluí esta etapa:" in fluxo
    assert "mostrarFalhaEstacao" in fluxo


def test_briefing_mostra_uma_pergunta_e_botao_honesto():
    ui = _js("briefing-ui.js")
    assert "Preparar projeto — 1 minuto" in ui
    assert "Responder depois" in ui
    assert "bf-resumo-resposta" in ui
    assert "Ir para Montar ▸ Fala" in ui
    assert "Abra Montar ▸ Fala para marcar os arquivos" in ui


def test_wizard_conteudo_delega_musica_e_fala_pro_briefing():
    # adendo 17/jul: "tem música?"/"tem gente falando?" têm UM dono — o
    # briefing. As opções PRÓPRIAS do wizard (Sim/Não · Sim, no projeto/Ainda
    # não) morreram; sem resposta a pergunta DO briefing aparece inline, e
    # "trocar" reabre essa mesma pergunta. O setup só DERIVA na conclusão.
    fluxo = _js("fluxo.js")
    ui = _js("briefing-ui.js")
    # negativo: as versões próprias do wizard não existem mais
    assert '"Sim, no projeto"' not in fluxo
    assert "segMus" not in fluxo
    assert "segFala" not in fluxo
    assert "tem_fala: wiz.temFala" not in fluxo
    assert "tem_musica: wiz.temMusica" not in fluxo
    # positivo: o wizard reusa as perguntas DO briefing (padrão perguntaEvento)
    assert "VIBE.briefingUI.perguntaMusica" in fluxo
    assert "VIBE.briefingUI.perguntaFalas" in fluxo
    assert "já veio do briefing ✓" in fluxo
    # setup derivado do briefing na hora de concluir (verdade única)
    assert "function conteudoDoBriefing" in fluxo
    trecho_setup = fluxo[fluxo.index("var setup = {"):fluxo.index("var setup = {") + 700]
    assert "tem_fala: bfConcluir.temFala" in trecho_setup
    assert "tem_musica: bfConcluir.temMusica" in trecho_setup
    # a pergunta de falas do briefing avisa quem a reusa (re-render da linha)
    assert "function perguntaFalas(aoResponder, comDepois)" in ui


def test_navegacao_espera_identidade_e_ajudas_sao_leigas():
    nav = _js("nav.js")
    assert "lendo o projeto…" in nav
    assert "Refinar: Preencher buracos e colar cortes na batida." not in nav
    assert 'refinar: "Preencher buracos e colar cortes na batida."' in nav
    assert 'finalizar: "Ajustar áudio e gerar roteiro ou narração."' in nav
    for jargao in ("pool", "playhead", "track", "lettering", ".mogrt", "Screen"):
        assert jargao not in nav[nav.index("var FERRAMENTAS"):nav.index("var POOLS")]


def test_decupar_proxy_diretor_e_grade_seguem_hierarquia_aprovada():
    fluxo = _js("fluxo.js")
    assert "Começar por Decupar movimento" in fluxo
    assert "Abrir Montar ▸ Fala" in fluxo
    assert "Outras opções de proxy" in fluxo
    assert "Analisar sem proxy — mais lento e pode pesar no computador" in fluxo
    # 19/jul (reorg dropdown 2 eixos): o Montar virou fluxo ÚNICO — "Como cortar?"
    # + abas (Cortar/Fala/Efeitos/Grade) + selo + UM botão. Os dois botões
    # idênticos, a seção separada do Diretor e o toggle escondido morreram.
    assert 'campoMontar("Como cortar?"' in fluxo
    assert "Juntar takes em sequência — sem usar a batida" in fluxo   # capacidade preservada
    assert "Criar ideia irmã" in fluxo
    assert "Criar outra versão" not in fluxo
    assert "Papel da fala" in fluxo
    assert "Montar na batida (recomendado)" not in fluxo   # botão duplicado removido
    assert "Montar com Diretor IA" not in fluxo             # seção separada removida
    assert "Usar o Diretor Criativo neste rascunho" not in fluxo   # toggle escondido removido
    assert "diretorAberto" not in fluxo
    # 17\jul: a expansao inline da grade morreu com o PREPARAR — conferir/editar
    # reabre o assistente "Grade na batida" no passo 2 (mesma porta de criar).
    assert "data-btn='conferir'" in fluxo
    assert "abrirAssistenteGrade" in fluxo


def test_diretor_planeja_antes_do_modal():
    # 17/jul: o Montar PLANEJA primeiro (diretor.py só escreve JSONs inertes) e
    # o modal único confirma com a PRÉVIA REAL dos cortes antes de plantar.
    # (renderDiretor vem ANTES de rodarDiretor no fonte; o recorte vai até o
    # próximo marco depois da função — a estação Refinar.)
    fluxo = _js("fluxo.js")
    corpo = fluxo[fluxo.index("async function rodarDiretor"):fluxo.index("VIBE.estacoes.refinar")]
    assert corpo.index("rodarPython") < corpo.index("ui.modal")
    assert "previaDiretor" in corpo
    assert "corpoEl" in corpo
    assert corpo.index("ui.modal") < corpo.index("aplicarClips")
    assert "planejando os cortes" in corpo
    assert "nada foi montado — o plano ficou no disco e é inofensivo" in corpo


def test_textos_so_aplicam_quando_existe_resultado():
    fluxo = _js("fluxo.js")
    assert "Aplicar como marcadores" in fluxo
    assert "function textosGeradosDisponiveis" in fluxo
    assert "aplicar.setAttribute(\"disabled\", \"1\")" in fluxo
    assert "function textoSemFala" in fluxo
    assert "Nenhum roteiro saiu" in fluxo
    assert "Nenhuma narração saiu" in fluxo
    assert "textoSemFala(d.tarefa)" in fluxo


def test_nomes_semantica_e_clamp_da_livre():
    nav = _js("nav.js")
    livre = _js("livre.js")
    dock = _js("dock.js")
    css = CSS.read_text(encoding="utf-8")
    assert "Decupar só a seleção" in nav and "Decupar só a seleção" in livre
    assert "Colar cortes na batida" in nav and "Colar cortes na batida" in livre
    assert "na sequência toda" in nav
    assert "Favoritos — atalhos rápidos, fora da sequência" in dock
    assert ".lvx-desc" in css and "text-overflow: ellipsis" in css


def test_estilo_es5_nos_arquivos_da_onda():
    for nome in ("fluxo.js", "briefing.js", "briefing-ui.js", "nav.js", "ui.js", "livre.js", "dock.js",
                 "waveform.js", "grade.js", "previa.js", "portao.js", "fala_mostrador.js",
                 # rodada B (confiabilidade R3/R4): módulos tocados entram na vigilância
                 "ponte.js", "fila.js", "fila-ui.js", "ajustes.js", "estado.js",
                 "sequence-context.js", "custos.js", "gen-prompt.js", "gen-api.js", "gen-estado.js", "gen.js",
                 "eleven.js", "narracao.js",
                 # botao Grading (camada de ajuste + look + brilho)
                 "grading.js", "portas.js"):
        fonte = _js(nome)
        assert "const " not in fonte
        assert "let " not in fonte
        assert "=>" not in fonte
        assert "?." not in fonte
