# -*- coding: utf-8 -*-
"""Etapa 4 «Música e batida» da aba «Produzir» — lado do PAINEL
(fatias F4.4a + F4.4b; spec `docs/ux-produzir/SPEC-PRODUZIR.md` §2.4 inteiro,
§3.1, §3.4, §4.2, §4.3, §8 ações 11-14 e §9).

O comportamento mora nos testes Node
(`extension-vibe/tests/produzir-musica.test.js` para a parte A e
`extension-vibe/tests/produzir-musica-regua-e-drop.test.js` para a parte B).
Aqui ficam os gates que só o pytest segura: ES5 estrito, a cadeia de integração
do módulo (index4 · allowlist · mapa de estado), a prova de que a etapa REUSA o
assistente, o portão e as portas da Som que já existem em vez de abrir um
segundo motor, e a de que a conversão timeline→música do drop (decisão 26.a)
está escrita como conta, não adivinhada.
"""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
MUSICA = V4 / "produzir-musica.js"
PRODUZIR_UI = V4 / "produzir-ui.js"
PORTAO = V4 / "portao.js"
SOM = V4 / "som.js"
SOM_UI = V4 / "som-ui.js"
GRADE = V4 / "grade.js"
FLUXO = V4 / "fluxo.js"
JSX = RAIZ / "jsx" / "editar.jsx"
INDEX = RAIZ / "extension-vibe" / "index4.html"
ALLOWLIST = RAIZ / "release" / "package-allowlist.json"
STATE_MAP = RAIZ / "docs" / "release" / "CLICK-PATH-STATE-MAP.md"


def test_modulo_novo_e_es5_estrito():
    src = MUSICA.read_text(encoding="utf-8")
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(MUSICA)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_a_etapa_na_ordem_das_dependencias():
    html = INDEX.read_text(encoding="utf-8")
    assert "js/v4/produzir-musica.js" in html
    assert html.index("js/v4/produzir-decupagem.js") < html.index("js/v4/produzir-musica.js"), \
        "a etapa 4 entra depois da 3, na ordem da linha"
    assert html.index("js/v4/produzir-musica.js") < html.index("js/v4/produzir-ui.js")
    for antes in ("js/v4/portao.js", "js/v4/grade.js", "js/v4/som.js",
                  "js/v4/fluxo.js", "js/v4/ponte.js"):
        assert html.index(antes) < html.index("js/v4/produzir-musica.js"), \
            "a etapa 4 consome %s — ele carrega antes" % antes




def test_a_escolha_do_editor_e_por_sequencia():
    """As escolhas da etapa (origem e destrave) valem para UMA timeline. Chave
    achatada faria a sequência B herdar o «já destravei» da A e calar o aviso
    da batida difícil dela."""
    src = MUSICA.read_text(encoding="utf-8")
    assert "porSequencia: {}" in src
    assert "function marcaDaSequencia()" in src
    assert "function gravarMarca(patch)" in src
    assert "if (marcaDaSequencia().destrave) { return null; }" in src


def test_sair_da_aba_cala_a_escuta_do_assistente():
    """Trocar de aba com a tela profunda aberta não pode deixar a música
    tocando sem tela. O `render` do assistente começa por `pararAudio`."""
    src = MUSICA.read_text(encoding="utf-8")
    parar = src[src.index("function parar()"):src.index("function origemPorId")]
    assert "VIBE.grade.remontar(hostProfundo())" in parar
    grade = GRADE.read_text(encoding="utf-8")
    render = grade[grade.index("function render() {"):grade.index("// ---- PASSO 1")]
    assert "pararAudio();" in render, "a promessa do remontar mora aqui"


def test_a_etapa_entra_pelo_mesmo_plugue_das_fatias_anteriores():
    src = MUSICA.read_text(encoding="utf-8")
    assert "VIBE.produzirEtapas.musica" in src
    ui = PRODUZIR_UI.read_text(encoding="utf-8")
    assert ui.count("produzirEtapas") <= 6, "plugue, não reforma da casca"


def test_a_etapa_reusa_o_assistente_e_o_portao_que_ja_existem():
    """§2.4-i: a tela profunda é o assistente ATUAL reenquadrado; §2.4-c: a
    confiança da batida é o portão único. Nada disso é reescrito aqui."""
    src = MUSICA.read_text(encoding="utf-8")
    for porta in ("VIBE.portao.confiancaBatida",
                  "VIBE.grade.abrir",
                  "VIBE.grade.remontar",
                  "VIBE.som.abrirAnaliseAutomatica",
                  "VIBE.fluxoGrade.abrirAssistente",
                  "VIBE.fluxoGrade.camadasDaSequencia",
                  "VIBE.fluxoGrade.regiaoDaCamada",
                  "VIBE.estacoes.montar"):
        assert porta in src, "porta real não usada: %s" % porta
    # nada de segundo motor de batida dentro do painel: quem roda o
    # analisar_trilha.py é o assistente, pela rota que já existe
    for proibido in ("rodarPython", "evalJsx", "BRAIN +", "_tapPush(",
                     "_candidatosBpm(", "editarPlantarMarkers", "60000 /"):
        assert proibido not in src, "motor reimplementado no painel: %s" % proibido
    # as âncoras do reuso continuam vivas nos arquivos donos
    assert "function confiancaBatida(analise, manual)" in PORTAO.read_text(encoding="utf-8")
    grade = GRADE.read_text(encoding="utf-8")
    assert "abrir: abrir," in grade and "remontar: remontar," in grade
    assert "abrirAssistente: function (host, aoFechar)" in FLUXO.read_text(encoding="utf-8")


def test_a_origem_e_respondida_uma_vez_so():
    """§2.4-a: a etapa pergunta a origem e ENTREGA a resposta ao assistente
    (`ctx.origemInicial`), que dispara a mesma ação do chip correspondente do
    passo 1. A guarda de consumo é o que impede um re-render de reabrir a
    janela de arquivo sozinho."""
    src = MUSICA.read_text(encoding="utf-8")
    assert "origemInicial: origem" in src, "o cartão da etapa leva a resposta junto"
    grade = GRADE.read_text(encoding="utf-8")
    assert "consumirOrigemInicial" in grade
    assert "origemInicial: (ctx && ctx.origemInicial)" in grade, \
        "a origem entra na SESSÃO, não num estado global"
    assert "sessao.origemUsada" in grade, "vale uma vez por sessão, nunca a cada render"
    # e o passo 1 continua com os três caminhos de sempre, clicáveis
    for chip in ("escolher arquivo…", "clipe selecionado na timeline",
                 "Usar esta música e ler a batida"):
        assert chip in grade, "o passo 1 de sempre não pode ter sumido: %r" % chip


def test_a_grade_real_continua_morando_em_mem_camadas():
    """A etapa LÊ a grade de sempre; ela não guarda uma segunda cópia (nem no
    mem.produzir.musica, nem em estado próprio).

    F4.4b: a etapa passou a ESCREVER uma coisa na grade — o drop (decisão
    26.a). A regra não afrouxou: escrever «por fora» continua proibido. O drop
    entra pela MESMA porta do «Atualizar a grade na sequência» do assistente
    (`VIBE.fluxoGrade.aplicarCamada`, fluxo.js:6689), que grava na memória, na
    grade canônica e refaz os markers. Escrever `mem.camadas` direto seria pior
    que não escrever: a estação Montar mantém `mont.mem` em memória e o próximo
    `salvarMem()` dela apagaria o drop sem avisar ninguém.
    """
    src = MUSICA.read_text(encoding="utf-8")
    assert "camadasDaSequencia" in src
    for proibido in ("salvarMemoria({ camadas", "_paraCamada(",
                     "salvarGrade(", "salvarTrilha("):
        assert proibido not in src, "a etapa escreveu grade por fora: %s" % proibido
    assert "VIBE.fluxoGrade.aplicarCamada({ musica: musicaNova }, str(cam.id), null, null," in src, \
        "o drop entra pela porta canônica da grade, com a camada certa"
    assert "async function aplicarCamada(extra, idExistente" in FLUXO.read_text(encoding="utf-8"), \
        "a porta que a etapa usa continua existindo com essa assinatura"
    # o contrato de persistência da etapa é curto de propósito — e por SEQUÊNCIA
    assert "produzir: { musica: {" in src
    assert "porSequencia: copia(estado.porSequencia)" in src
    assert "estado.destrave" not in src and "estado.origem" not in src, \
        "escolha achatada vaza de uma timeline pra outra"


def test_o_escopo_usa_o_mesmo_contrato_invisivel_da_regiao():
    """§4.3: `mem.regiaoArmada` é o contrato que o Diretor lê. A etapa arma e
    desarma pela MESMA escrita do cartão «Montar por região» — e sem a
    navegação que aquele cartão faz (R13)."""
    src = MUSICA.read_text(encoding="utf-8")
    assert "regiaoArmada" in src
    assert "Região armada — o Diretor vai montar só " in src
    som = SOM_UI.read_text(encoding="utf-8")
    assert "Região armada — o Diretor vai montar só " in som, \
        "o copy real do cartão da Som mudou"
    assert "regiaoArmada: { camadaId:" in som
    fluxo = FLUXO.read_text(encoding="utf-8")
    assert "salvarMemoria({ regiaoArmada: null })" in fluxo, \
        "desarmar continua sendo regiaoArmada: null"


def test_a_etapa_nao_navega_nem_troca_de_modo():  # R13 / decisão 27
    src = MUSICA.read_text(encoding="utf-8")
    for proibido in ("trocarModo", "irAba", "irEstacao", "VIBE.nav",
                     "VIBE.estado.patch", "nav: {"):
        assert proibido not in src, "R13: a etapa 4 não muda a tela do editor (%s)" % proibido


def test_o_texto_visivel_fala_a_lingua_do_produto():
    src = MUSICA.read_text(encoding="utf-8")
    assert "rascunho" not in src.lower(), "R1: a palavra «rascunho» nunca aparece"
    for termo in ("VIDEO:", "video_via_", "extension-video"):
        assert termo not in src
    # pergunta e cards são os do protótipo ratificado (GATE F2)
    assert "Qual música comanda o vídeo?" in src
    for card in ("Uma que está no projeto", "Um arquivo do computador",
                 "O clipe selecionado na timeline"):
        assert card in src
    # wp5h: os três rótulos pra MESMA tela profunda («▶ ouvir com a batida»,
    # «ajustar batida», «Reanalisar este trecho») viraram UM — «trocar»
    # (o próprio texto só é proibido como STRING do painel — nos comentários,
    # que contam a história, ele aparece entre «»)
    for morto in ("▶ ouvir com a batida", "Reanalisar este trecho"):
        assert ('"' + morto) not in src, "redundância de volta: %s" % morto
    assert 'var ROTULO_TROCAR = "trocar";' in src
    assert "Não achei a batida com confiança nessa faixa." in src
    for saida in ("👆 bater o TAP no ritmo", "digitar o BPM",
                  "usar meus markers como régua"):
        assert saida in src
    assert "qualquer um dos três destrava o resto" in src
    assert "＋ outra música" in src


def test_o_card_musica_e_cortes_tem_tres_linhas_e_nada_mais():
    """wp5h (26/08, print print_20260826_182633_490.png): «tá meio complexo,
    parece tudo variação da mesma coisa». O card virou TRÊS linhas — Música,
    Cortes, Trecho — e uma dica leiga só. Spec:
    docs/superpowers/specs/2026-08-26-wp5h-card-musica-cortes-design.md."""
    src = MUSICA.read_text(encoding="utf-8")
    for rotulo in (
        # as três linhas
        'var ROT_MUSICA = "Música";',
        'var ROT_CORTES = "Cortes";',
        'var ROT_TRECHO = "Trecho";',
        # (linha 1) a música, o drop e as portas
        'var ROTULO_DROP = "drop no playhead";',
        "＋ outra música",
        # (linha 2) UM seletor, com a contagem no rótulo do chip
        "🎼 na batida",
        "📍 nos meus markers",
        '"📍 nos meus markers" + (n ? " · " + n : "")',
        "ver as ",
        "guias da batida na régua",
        "guias da batida retiradas",
        # as ferramentas dos markers (decisão 26.c), só neste braço
        "Quantizar meus markers",
        "Desfazer quantização",
        "Apagar meus markers",
        "Apagar guias do DECUPA",
        "Já marquei — ler meus markers",
        # cortes EXTRAS (acento/virada) — não é o que «na batida» faz
        'var ROTULO_EXTRAS = "Sugerir cortes extras";',
        "limpar só as sugestões",
        # (linha 3) o intervalo REAL, nunca «só esta parte»
        '"só de " + fmtMS(r.inicio) + " a " + fmtMS(r.fim)',
        "a música toda",
        "✕ desarmar",
        # a dica única
        "var DICA_PADRAO =",
        "var DICA_TECLA_M =",
        "As guias da batida não estão na régua desta timeline.",
        "recolocar as guias",
        # o resumo de uma linha da Fila e o fole
        "function pintarResumoFila(raiz, cam)",
        "function abrirNaFila()",
        "abrirNaFila: abrirNaFila,",
        "function naFila(opts)",
        "opts.configOnly === true",
    ):
        assert rotulo in src, "faltou o copy do card «Música e cortes»: %s" % rotulo
    # «Adicionar N sugestões» é montado com o número real — nunca fixo
    assert '"Adicionar " + prontas' in src
    # e a redundância que o dono apontou no print não volta
    for morto in (
        "ver os cortes na régua",              # o título que dizia o que o eco já diz
        "Sugerir cortes pela música",          # virou «Sugerir cortes extras»
        "Onde os cortes vão cair?",            # virou o rótulo «Cortes»
        "O que vai virar montagem?",           # virou o rótulo «Trecho»
        "só esta parte",                       # agora o rótulo diz QUAL parte
        "Automático: o DECUPA acha os pontos na música",   # subtítulo por chip
        "Markers: os cortes caem exatamente onde VOCÊ marcar.",
        "Régua fixa 1/16",
        "Quer que os cortes sigam eles?",      # a 💡 que repetia o seletor
        "seguir no automático",
        "dicaMarkers",                         # e o estado que só ela usava (patch.dicaMarkers)
        "grade plantada na régua ✓",           # a terceira voz sobre a régua
    ):
        assert ('"' + morto) not in src, "redundância de volta no card: %s" % morto
    # uma dica leiga por card: um só ponto de montagem, um só 💡 no render
    assert src.count('el("div", "pzm-dica")') == 1
    assert src.count('"💡 " + texto') == 1


def test_a_prova_na_regua_nunca_escreve_sem_confirmacao():
    """§2.4-d: sugerir CALCULA; plantar é outro clique, com o número na cara.
    O botão que planta é o adicionarSugestoes da Som, nunca o sugerirMais."""
    src = MUSICA.read_text(encoding="utf-8")
    assert 'function sugerirCortes() { return chamarSom("sugerirMais"); }' in src
    assert 'function adicionarSugestoes() { return chamarSom("adicionarSugestoes"); }' in src
    som = SOM.read_text(encoding="utf-8")
    # do lado da Som: sugerirMais é uma LEITURA (ler("sugestoes")); quem planta
    # marker é o adicionarSugestoes, e só ele chama o editarPlantarMarkers
    assert 'sugerirMais: function () { return ler("sugestoes"); }' in som
    assert 'VIBE.ponte.evalJsx("editarPlantarMarkers"' in som
    adicionar = som[som.index("function adicionarSugestoes()"):som.index("function quantizar()")]
    assert "editarPlantarMarkers" in adicionar, \
        "o plantio mora na função da confirmação — e só nela"


def test_limpar_so_as_sugestoes_e_porta_nova_sobre_host_que_ja_existe():
    """Resposta Q1 do orquestrador: PORTA NOVA, motor velho. Quem apaga é o
    editarLimparGridLote filtrando pelo NOME «trilha» — o mesmo nome com que o
    painel planta (som.js) e o mesmo laço do precedente vivo (fluxo.js)."""
    som = SOM.read_text(encoding="utf-8")
    assert "function limparSugestoes()" in som
    assert "limparSugestoes: limparSugestoes" in som
    limpar = som[som.index("function limparSugestoes()"):som.index("function promoverDrop()")]
    assert 'evalJsx("editarLimparGridLote"' in limpar
    assert '["trilha", "400", ctx.sequenceID]' in limpar, \
        "filtra por nome e apaga em lote, no padrão do fluxo.js:6476-6481"
    assert "editarApagarMarkersLote" not in limpar, \
        "limpar sugestão NUNCA pode virar apagar tudo"
    # o nome plantado e o nome apagado são o mesmo — é isso que faz a promessa
    # «os seus ficam» ser verdade
    assert '[csv, "trilha", "3", ctx.sequenceID]' in som
    jsx = JSX.read_text(encoding="utf-8")
    assert "function editarLimparGridLote(nome, maxStr, sequenceId)" in jsx
    assert "var bate = nome ? (m.name === nome)" in jsx, \
        "o host filtra por nome: é a única razão de os markers do editor ficarem"
    # a etapa não fala com o host: ela chama a porta da Som
    src = MUSICA.read_text(encoding="utf-8")
    assert 'function limparSugestoes() { return chamarSom("limparSugestoes"); }' in src


def test_o_drop_religado_converte_timeline_para_musica():
    """Decisão 26.a + nota técnica obrigatória da §2.4-f. As duas pontas usam
    relógios DIFERENTES:
      - `som.js::promoverDrop` devolve `r.t`, tempo da TIMELINE;
      - `musica.drops` guarda tempo DENTRO DA MÚSICA (grade.js::_aoMexerDrop só
        aceita entre sourceIn e sourceOut; a sessão do assistente escreve
        `sessao.posEscuta`, que é `audio.currentTime`).
    A conta vem de quem escreve a camada: `_paraCamada` grava
    `offset_timeline = startSeq − sourceIn`, então timeline = musica + offset e
    a volta é `musica = timeline − offset`. Somar sourceIn de novo contaria o
    recorte duas vezes (o brief da fatia trazia essa versão; o código mandou).
    """
    grade = GRADE.read_text(encoding="utf-8")
    assert "var offsetTL = (Number(info.startSeq) || 0) - sourceIn;" in grade, \
        "a definição do offset mudou — a conversão do drop precisa ser revista"
    assert "primeiraBatida: offsetTL + (Number(st.primeira) || 0)," in grade, \
        "é este par que prova o sentido da conta (timeline = musica + offset)"
    assert "offset_timeline: offsetTL," in grade
    assert "var t = Number(sessao.posEscuta) || 0;" in grade, \
        "o drop do assistente é tempo dentro da música (audio.currentTime)"

    src = MUSICA.read_text(encoding="utf-8")
    assert "function tempoNaMusica(cam, tTimeline)" in src
    conta = src[src.index("function tempoNaMusica(cam, tTimeline)"):
                src.index("function gradeDoTempo(tTimeline)")]
    assert "var m = t - off;" in conta, "a conta é uma subtração só"
    for errado in ("t - off + ini", "+ ini;", "m + ini", "ini + m"):
        assert errado not in conta, \
            "somar sourceIn de novo poria o drop adiantado pelo tamanho do recorte"
    # o sourceIn entra só como LIMITE do recorte, nunca como parcela da conta
    assert "if (m < ini - 0.001" in conta
    # e ela é recusável: fora do recorte, ninguém escreve
    assert 'return { ok: false, motivo: "fora", t: m };' in conta
    # grade legada sem sourceOut E sem dur_s não tem teto: sem este corte,
    # qualquer tempo caberia na música e o drop entraria chutado
    assert 'return { ok: false, motivo: "sem-limite" };' in conta
    assert "não sei o tamanho dessa música" in src, \
        "e o recado de sem-limite é outro: reanalisar a faixa, não «está fora»"


def test_o_drop_grava_um_de_cada_vez():
    """Achado do review adversarial: `aplicarCamada` tem gaps assíncronos antes
    de um merge cego (`cam[k] = extra[k]`, fluxo.js:6703). Dois cliques
    próximos leriam os drops atuais antes de qualquer escrita pousar e o
    último a resolver apagaria o drop do outro — com os dois markers roxos na
    régua e os dois avisos dizendo «pronto». Mesma guarda de ocupado que o
    `som.js::ler` já usa."""
    src = MUSICA.read_text(encoding="utf-8")
    assert "var _gravandoDrop = false;" in src
    marcar = src[src.index("function marcarDrop()"):src.index("function soltarDrop(r)")]
    assert "if (_gravandoDrop) {" in marcar, "a guarda tem que ser a PRIMEIRA coisa"
    assert marcar.index("if (_gravandoDrop) {") < marcar.index("promoverDrop"), \
        "guardar depois de promover já teria pintado o marker à toa"
    assert "_gravandoDrop = true;" in marcar
    assert ".then(soltarDrop, soltarDrop);" in marcar, \
        "solta nos DOIS ramos: sucesso e falha"
    # e o botão não fica clicável-mas-inerte (R6)
    assert "acaoDrop.disabled = _gravandoDrop;" in src
    # sair da aba zera a guarda: a ida ao host pode terminar sem tela
    parar = src[src.index("function parar()"):src.index("function origemPorId")]
    assert "_gravandoDrop = false;" in parar
    som = SOM.read_text(encoding="utf-8")
    assert "if (estado.ocupado) { return Promise.reject(" in som, \
        "o padrão copiado continua vivo no som.js"
    # o número cru vem da Som (o texto arredondado da mensagem não serviria)
    som = SOM.read_text(encoding="utf-8")
    assert "ultimoDrop: { t: Number(x.r.t), guid: String(x.r.guid || \"\")," in som


def test_o_drop_chega_ate_o_diretor():
    """A corrente inteira da decisão 26.a, ponta a ponta: a etapa escreve em
    `musica.drops`, o painel lê de lá e o motor Python também. Se qualquer elo
    mudar de nome, este teste cai antes de o drop sumir em silêncio."""
    src = MUSICA.read_text(encoding="utf-8")
    assert "musicaNova.drops = brutos;" in src
    assert "musicaNova.drop_s = brutos.length ? brutos[0] : null;" in src
    fluxo = FLUXO.read_text(encoding="utf-8")
    assert "function dropsDaMusica(musica)" in fluxo
    assert "musica.drops instanceof Array" in fluxo
    diretor = (RAIZ / "brain" / "editar" / "diretor.py").read_text(encoding="utf-8")
    assert "def _drops_da_camada(cam):" in diretor
    assert 'brutos = musica.get("drops")' in diretor


def test_o_braco_dos_markers_reusa_as_portas_da_som():
    """§2.4-e / decisão 26.c: as três irmãs são as funções que já existem —
    nenhuma régua nova, nenhum modal novo, nenhum lote novo."""
    src = MUSICA.read_text(encoding="utf-8")
    for chamada in ('chamarSom("lerMeusCortes")', 'chamarSom("quantizar")',
                    'chamarSom("desfazerQuantizacao")',
                    'chamarSom("apagarMeusMarkers")',
                    'chamarSom("sugerirMais")', 'chamarSom("adicionarSugestoes")',
                    'chamarSom("limparSugestoes")'):
        assert chamada in src, "porta da Som não reusada: %s" % chamada
    som = SOM.read_text(encoding="utf-8")
    # a confirmação do destrutivo continua morando com quem apaga
    apagar = som[som.index("function apagarMeusMarkers()"):som.index("function limparSugestoes()")]
    assert "VIBE.ui.modal({" in apagar
    assert "não dá pra desfazer pelo painel" in apagar
    # o desfazer só aparece com quantização DESTA timeline nesta sessão — a
    # mesma condição do cartão da Som
    assert "function temQuantizacaoPraDesfazer()" in src
    assert 'str(uq.sequenceID) === str(st.contexto.sequenceID)' in src


def test_a_etapa_nao_mantem_uma_segunda_lista_de_markers():
    """O que está na régua quem sabe é a Som (som.js::dados). A etapa LÊ esse
    estado e assina as mudanças dele; guardar uma cópia aqui daria duas
    verdades sobre a mesma régua."""
    src = MUSICA.read_text(encoding="utf-8")
    assert "VIBE.som.dados()" in src
    assert "VIBE.som.assinar(" in src
    assert "_largarSom" in src, "e larga a assinatura ao sair da aba"
    for proibido in ("estado.markers", "markers: [],", "porSequencia[k].markers"):
        assert proibido not in src, "segunda lista de markers no painel: %s" % proibido


def test_a_etapa_4_nao_edita_o_estado_das_vizinhas():
    src = MUSICA.read_text(encoding="utf-8")
    for proibido in ('marcarEtapa("brutos"', 'marcarEtapa("proxies"',
                     'marcarEtapa("decup"', "produzirBrutos.", "produzirProxies.",
                     "produzirDecupagem."):
        assert proibido not in src, "a etapa 4 mexeu na vizinha: %s" % proibido
    assert 'marcarEtapa("musica"' in src
