# -*- coding: utf-8 -*-
"""Etapa 8 «Gerar ideia» da aba «Produzir» — lado do PAINEL (sub-fatias F4.8a
núcleo + F4.8b dobras e atalhos; spec `docs/ux-produzir/SPEC-PRODUZIR.md`
§2.8, §3.1, §4.3 (R7), §4.4, §5 e R3/R13; decisão 20 e P12).

O comportamento mora no teste Node (`extension-vibe/tests/produzir-ideia.test.js`).
Aqui ficam os gates que só o pytest segura: ES5 estrito, a cadeia de
integração (index4 · allowlist · mapa de estado), e — o coração da fatia — o
ANTI-DRIFT dos gates: os ~20 portões continuam DENTRO de `rodarDiretor` como
última defesa, o checklist da etapa LÊ os mesmos dados pelas mesmas portas, e
este arquivo PINA verbatim as linhas dos gates no `fluxo.js` REAL. Se o
copy/condição mudar no motor, o guardião cai ANTES de o checklist mentir.
As portas novas do `fluxo.js` (`gerarIdeia`, `lerGridReal`, `montando`,
`ehCamadaMarkers` na F4.8a; `confirmarReceitaDoPedido` e `familiasDeEfeito`
na F4.8b) são APPENDS no fim do arquivo — o corpo de `rodarDiretor` e as
linhas do forense ficam byte a byte como estavam. E o contrato de VIDA da
montagem está pinado (H1): o promise da porta resolve na ENTREGA do job
(`registrarPesado`), o fim REAL é o finally zerando `mont.montando`, e as
notícias do `est` saem ANTES do finally — por isso «rodando» é derivado de
`montando()` e o fim publica por notícia adiada + vigia, nunca pelo resolve.

F4.8b soma três guardiões próprios: o anti-clobber da dobra Acabamento (a
escrita durável + `esquecerConfigDiretor`, o conserto do bug real da F4.5,
com a whitelist `DIR_FX_FAMILIAS` pinada por âncora e NUNCA copiada no
módulo); a copy dos 3 grupos do pedido escrito pinada no motor e espelhada
no módulo (a CLI `diretor_texto_cli.py` é o motor — o módulo nunca
interpreta); e a ÚNICA exceção do R13 — o atalho nomeado
`VIBE.nav.irAba("livre")`, com count exato, proibindo qualquer segunda
implementação (`burst_plan`/`rodarLivre`/`.rodar(`).
"""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
MOD = V4 / "produzir-ideia.js"
FLUXO = V4 / "fluxo.js"
PONTE = V4 / "ponte.js"
ESTADO = V4 / "estado.js"
MOSTRADOR = V4 / "fala_mostrador.js"
PRODUZIR_UI = V4 / "produzir-ui.js"
LIVRE = V4 / "livre.js"
INDEX = RAIZ / "extension-vibe" / "index4.html"
ALLOWLIST = RAIZ / "release" / "package-allowlist.json"
STATE_MAP = RAIZ / "docs" / "release" / "CLICK-PATH-STATE-MAP.md"


def _fonte():
    return MOD.read_text(encoding="utf-8")


def _fluxo():
    return FLUXO.read_text(encoding="utf-8")


def test_modulo_novo_e_es5_estrito():
    src = _fonte()
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_a_etapa_na_ordem_das_dependencias():
    html = INDEX.read_text(encoding="utf-8")
    assert "js/v4/produzir-ideia.js" in html
    assert html.index("js/v4/produzir-resumo.js") < html.index("js/v4/produzir-ideia.js"), \
        "a etapa 8 entra depois da 7, na ordem da linha"
    assert html.index("js/v4/produzir-fala.js") < html.index("js/v4/produzir-ideia.js")
    assert html.index("js/v4/produzir-ideia.js") < html.index("js/v4/produzir-ui.js")
    for antes in ("js/v4/fluxo.js", "js/v4/ponte.js", "js/v4/project-store.js",
                  "js/v4/estado.js", "js/v4/fala_mostrador.js"):
        assert html.index(antes) < html.index("js/v4/produzir-ideia.js"), \
            "a etapa 8 consome %s — ele carrega antes" % antes




# ------------------------------------------------------------------ anti-drift
def test_os_gates_continuam_dentro_de_rodar_diretor_verbatim():
    """SPEC §5 linha 29 + §10: o motor É a última defesa. O checklist lê os
    mesmos dados; estas linhas pinadas são o elo — mudou o gate, caiu aqui."""
    fluxo = _fluxo()
    corpo = fluxo[fluxo.index("async function rodarDiretor(d, selCam, runner, prog, irma) {"):]
    for linha in (
        # trava síncrona + o contrato do selCam (só .value)
        "if (mont.montando) { return; }   "
        "// trava SÍNCRONA: dois cliques no mesmo tick viram uma montagem",
        "var idSel = selCam ? selCam.value : \"\";",
        "camadaMusicaId: selCam ? selCam.value : \"\",",
        # projeto configurado
        "if (!pasta) { return VIBE.recusa.avisar("
        "\"Traga o material do projeto em Produzir ▸ Brutos primeiro.\",",
        # pedido entendido
        "if (String(d.textoPedido || \"\").trim() &&",
        "(!d.textoReceita || d.textoPedidoConfirmado !== d.textoPedido)) {",
        "return ui.toast(\"Entenda e confirme a receita do pedido antes de montar.\", \"info\");",
        # efeitos sem família
        "if (d.efeitos && d.efeitos.ligado && !(d.efeitos.permitidos || []).length) {",
        "return ui.toast(\"Marque pelo menos uma família de efeito ou desligue os efeitos.\", \"info\");",
        # a região armada (fonte + validade + troca de origem)
        "var regiao = (ponte.lerMemoria() || {}).regiaoArmada || null;",
        "\"A região armada está incompleta. Desarme-a e escolha a região de novo.\")), \"erro\");",
        "var origemMontagem = regiao ? \"musica\" : d.cutOrigin;",
        # grade plantada
        "\"Falta a grade na batida: adicione ela logo acima (da música ou pelo playhead) — "
        "é nela que o Diretor corta.\", \"info\");",
        "return ui.toast(\"Não achei uma grade da música nesta sequência. "
        "Crie a grade acima ou volte para «Preencher meus cortes».\", \"info\");",
        # takes decupados
        "var poolDiretor = d.fonte === \"memoria\" ? _ouroMultiEvento() : null;",
        "if (d.fonte === \"memoria\" && (!poolDiretor || !poolDiretor.takes.length)) {",
        "return VIBE.recusa.avisar(\"Não achei takes decupados — rode a Decupagem (movimento) "
        "primeiro; é de lá que o Diretor tira os takes.\",",
        # grade da região sumiu
        "return ui.toast(\"A grade da região armada não existe mais. "
        "Desarme a região e escolha outra.\", \"info\");",
        # fala: adotada pendente / sem ouro / roteiro vazio / teto
        "return VIBE.recusa.avisar(\"A fala selecionada ainda precisa do botão "
        "«Transcrever/adotar» na aba Fala.\",",
        "return ui.toast(\"A Fala está ligada, mas não achei fala ouro. "
        "Use «Decupar fala agora» nas opções do Diretor.\", \"info\");",
        "return ui.toast(\"A Fala está ligada, mas o roteiro está vazio. "
        "Adicione pelo menos um trecho ouro.\", \"info\");",
        "catch (eRoteiro) { return ui.toast(\"Confira o teto da fala antes de montar.\", \"info\"); }",
        "if (contaFala.estouro) {",
    ):
        assert linha in corpo, "gate de rodarDiretor mudou de forma: %s" % linha


def test_o_desarmar_da_regiao_tem_uma_porta_e_um_toast_so():
    """R7: a região NUNCA se autolimpa; desarmar é o ✕. A porta e o toast do
    fluxo são os pinados aqui — a etapa usa OS MESMOS (o Node prova o uso)."""
    fluxo = _fluxo()
    assert "ponte.salvarMemoria({ regiaoArmada: null });" in fluxo
    assert "ui.toast(\"Região desarmada. O Diretor voltou a montar a seleção completa.\", \"info\");" in fluxo
    src = _fonte()
    assert "salvarMemoria({ regiaoArmada: null })" in src
    assert "Região desarmada. O Diretor voltou a montar a seleção completa." in src
    assert src.count("salvarMemoria") == 1, \
        "a ÚNICA escrita de memória da etapa 8 é o desarme da região"


def test_as_portas_novas_sao_appends_e_nao_reescrevem_o_motor():
    fluxo = _fluxo()
    # 1) gerarIdeia: provisiona `mont` e devolve o rodarDiretor de sempre
    pos = fluxo.index("VIBE.montagemUI.gerarIdeia = function (opts) {")
    bloco = fluxo[pos:pos + 1600]
    assert "if (!mont) {" in bloco, "gerarIdeia provisiona mont quando a estação nunca montou"
    assert "return rodarDiretor(d, selCam, runner, prog, true);" in bloco, \
        "a porta devolve o motor de sempre — nada reescrito"
    assert "VIBE.diretorSnapshot.resolver(" in bloco and "fxProgresso(" in bloco and "novoRunner()" in bloco
    assert "opts.host.appendChild(prog.el);" in bloco
    assert "opts.host.appendChild(runner.cancelEl);" in bloco, \
        "no Manual, cancelar a Ideia precisa morar junto do progresso real do runner"
    # 2) lerGridReal: markers = a lista da camada; música = o grid_<id> real
    pos2 = fluxo.index("VIBE.fluxoGrade.lerGridReal = function (camadaId, sequenceId) {")
    bloco2 = fluxo[pos2:pos2 + 1200]
    assert "ehCamadaMarkers(cam)" in bloco2 and "cortesDaCamada(cam)" in bloco2
    assert "markerNome(cam)" in bloco2, "o nome grid_<id> continua morando num lugar só"
    assert "evalJsx(\"editarLerGrid\"" in bloco2
    # 3) montando(): a janela honesta é a MESMA flag síncrona do duplo-clique
    assert "VIBE.montagemUI.montando = function () { return !!(mont && mont.montando); };" in fluxo
    # 4) o classificador do funil de origem, exportado — não copiado
    assert "VIBE.montagemUI.ehCamadaMarkers = ehCamadaMarkers;" in fluxo
    # 5) os appends moram DEPOIS de todo o resto (nenhuma linha existente andou)
    assert pos > fluxo.index("VIBE.fluxoAudioLivre = { rodar: rodarTratamentoAudioLivre };"), \
        "as portas novas são APPEND no fim do arquivo — o miolo não desloca"
    # 6) uma definição só de cada
    assert fluxo.count("VIBE.montagemUI.gerarIdeia = ") == 1
    assert fluxo.count("VIBE.fluxoGrade.lerGridReal = ") == 1
    assert fluxo.count("VIBE.montagemUI.montando = ") == 1
    assert fluxo.count("VIBE.montagemUI.ehCamadaMarkers = ") == 1
    # 7) F4.8b: os dois appends novos também moram no bloco do fim
    pos3 = fluxo.index("VIBE.montagemUI.confirmarReceitaDoPedido = function (receita) {")
    assert pos3 > pos, "confirmarReceitaDoPedido é append DEPOIS de gerarIdeia"
    pos4 = fluxo.index("VIBE.montagemUI.familiasDeEfeito = function () {")
    assert pos4 > pos, "familiasDeEfeito é append no bloco F4.8"
    assert fluxo.count("VIBE.montagemUI.confirmarReceitaDoPedido = ") == 1
    assert fluxo.count("VIBE.montagemUI.familiasDeEfeito = ") == 1


def test_a_porta_confirmar_receita_e_o_caminho_do_motor():
    """F4.8b: «Confirmar receita» da etapa 8 é o MESMO caminho do botão da
    estação Montar (fluxo.js:8936-8944) — aplicarReceitaDiretorTexto traduz e
    persistirRascunhoDiretor grava; nada é reinterpretado no painel. E o
    detalhe que morde: a foto re-hidratada zera textoPedido enquanto não há
    confirmação (pedidoInicialSeguro) — a porta relê draft.request ANTES de
    empatar textoPedido com textoPedidoConfirmado pro gate :9601-9603."""
    fluxo = _fluxo()
    pos = fluxo.index("VIBE.montagemUI.confirmarReceitaDoPedido = function (receita) {")
    bloco = fluxo[pos:pos + 2600]
    assert "if (!mont) {" in bloco, "a porta provisiona mont como gerarIdeia"
    assert "var d = VIBE.diretorSnapshot.resolver(" in bloco
    assert "aplicarReceitaDiretorTexto(d, receita);" in bloco
    assert "d.textoPedidoConfirmado = d.textoPedido;" in bloco
    assert "return persistirRascunhoDiretor(d, true);" in bloco
    assert "draft.request" in bloco, \
        "o pedido cru é relido do draft — a foto re-hidratada nasce vazia"
    # B2 do review: pedido vazio (draft E foto) NUNCA vira confirmação — a
    # porta devolve null sem gravar (senão um confirmedInterpretation órfão
    # entraria no durável a partir de RAM velha)
    guarda = 'if (!d.textoPedido.replace(/^\\s+|\\s+$/g, "")) { return null; }'
    assert guarda in bloco, "a guarda de vazio da porta sumiu"
    assert bloco.index(guarda) < bloco.index("aplicarReceitaDiretorTexto(d, receita);"), \
        "a guarda corta ANTES de aplicar/persistir qualquer coisa"
    # a razão pinada verbatim: o guarda que zera o pedido não confirmado
    assert 'return (draft && draft.confirmedInterpretation) ? ' \
        'String(pedidoInicial || "") : "";' in fluxo
    # ... e o caminho da estação continua intacto (o pinado do botão real)
    assert "aplicarReceitaDiretorTexto(d, d.textoResultado.receita);" in fluxo
    # o módulo usa a porta — nunca aplica receita nem persiste por conta
    src = _fonte()
    assert ".confirmarReceitaDoPedido(" in src
    for proibido in ("aplicarReceitaDiretorTexto", "textoPedidoConfirmado",
                     "aplicarReceita(", "interpretar_pedido"):
        assert proibido not in src, \
            "a etapa 8 reimplementou o confirmar: %s" % proibido


def test_a_dobra_acabamento_usa_a_whitelist_do_motor_sem_copia():
    """F4.8b: as famílias válidas são as do gate :9606-9608 — a whitelist
    DIR_FX_FAMILIAS pinada por âncora e exportada (familiasDeEfeito); o
    módulo NUNCA carrega uma cópia da lista. E toda escrita da dobra manda a
    estação Montar esquecer a foto velha (o conserto do clobber da F4.5)."""
    fluxo = _fluxo()
    assert 'var DIR_FX_FAMILIAS = ["flash", "bounce", "glitch", "flicker"];' in fluxo, \
        "a whitelist do motor mudou de forma — realinhe a dobra Acabamento"
    pos = fluxo.index("VIBE.montagemUI.familiasDeEfeito = function () {")
    bloco = fluxo[pos:pos + 700]
    assert "DIR_FX_FAMILIAS" in bloco and "DIR_FX_NOMES" in bloco, \
        "a porta devolve a lista e o nome leigo DO MOTOR"
    # o conserto do clobber continua exportado e com o corpo de sempre
    assert "function esquecerConfigDiretor() { if (mont) { mont.diretor = null; } }" in fluxo
    assert "esquecerConfigDiretor: esquecerConfigDiretor," in fluxo
    src = _fonte()
    assert ".familiasDeEfeito(" in src, "a dobra lê as famílias pela porta"
    assert ".esquecerConfigDiretor(" in src, \
        "toda escrita da etapa avisa a estação (anti-clobber)"
    for copia in ('"flash"', '"bounce"', '"glitch"', '"flicker"',
                  '"Clarão"', '"Impacto"', '"Flicker"'):
        assert copia not in src, \
            "a etapa 8 copiou a whitelist do motor: %s" % copia
    # a chave durável tem o shape que diretorConfigAtual relê (:6025-6034)
    for campo in ("enabled:", "selected:", "colorCorrection:", "grading:"):
        assert campo in src, "o shape durável dos efeitos perdeu %s" % campo


def test_a_copy_dos_tres_grupos_do_pedido_e_a_do_motor():
    """F4.8b: a resposta do «Entender o pedido» usa a MESMA copy da estação
    Montar (fluxo.js:8932-8968) — pinada verbatim no motor E no módulo: se o
    fluxo mudar de fala, este guardião cai e as duas superfícies andam
    juntas. O resumo da receita vem da porta (diretorTextoUI.resumoReceita),
    nunca de linhas remontadas."""
    fluxo = _fluxo()
    src = _fonte()
    for copy in ("Entendi assim",
                 "Preciso que você diferencie no texto: ",
                 "Ainda não consigo aplicar Glow pelo Diretor. Retire o Glow "
                 "ou escolha Flash, Impacto, Glitch ou Flicker.",
                 "Não consegui transformar esse pedido numa receita segura. "
                 "Reescreva com outras palavras.",
                 "✓ Receita confirmada — a próxima confirmação será a prévia "
                 "dos cortes.",
                 "Descreva o vídeo antes de pedir a interpretação.",
                 "Confirmar receita"):
        assert copy in fluxo, "a copy do motor mudou de lugar: %s" % copy
        assert copy in src, "o módulo perdeu a copy do motor: %s" % copy
    assert "resumoReceita: resumoReceitaDiretorTexto," in fluxo, \
        "o resumo real da receita continua exportado"
    assert ".resumoReceita(" in src, "o módulo monta o resumo pela porta"
    # os 3 grupos são decididos pela CLI — o módulo só espelha
    for grupo in ('"entendi"', '"preciso_confirmar"', '"nao_consigo_ainda"'):
        assert grupo in src


def test_o_atalho_pra_livre_e_atalho_e_nunca_segunda_implementacao():
    """Ação 19 do aceite + R13: «Outros modos ▾» e o refinar ▾ apontam pras
    ferramentas REAIS da aba Livre (VIBE.acoes) — proibido reimplementar
    (burst_plan/rodarLivre/.rodar) e proibido rodar a ferramenta daqui."""
    src = _fonte()
    for proibido in ("burst_plan", "rodarLivre", "fluxoLivre", ".rodar(",
                     "burst_grid", "planoBurst"):
        assert proibido not in src, \
            "a etapa 8 reimplementou um modo da Livre: %s" % proibido
    # os atalhos apontam ferramentas que EXISTEM na Livre
    livre = LIVRE.read_text(encoding="utf-8")
    for acao in ("VIBE.acoes.burst = {", "VIBE.acoes.tapaburaco = {",
                 "VIBE.acoes.colabatida = {", "VIBE.acoes.tratamentoaudio = {"):
        assert acao in livre, "a ferramenta apontada sumiu da Livre: %s" % acao
    for id_acao in ('"burst"', '"tapaburaco"', '"colabatida"', '"tratamentoaudio"'):
        assert id_acao in src, "o atalho nomeado perdeu o id real: %s" % id_acao


def test_o_contrato_da_entrega_e_do_fim_real_esta_pinado():
    """H1 (anti-drift): o promise de rodarDiretor resolve na ENTREGA do job
    (registrarPesado) — o fim REAL é o finally zerando mont.montando, e as
    notícias do est saem ANTES do finally. É deste contrato que a etapa
    deriva «rodando» (montando()) e publica o fim sem gesto: notícia do
    estado ⇒ cheque ADIADO; vigia de 1,5s pros fins sem notícia."""
    fluxo = _fluxo()
    # a entrega: sem fila roda já; com fila, adia — nos dois casos o await de
    # rodarDiretor volta ANTES do fim da montagem
    assert "if (!fila || !fila.registrar) { iniciar(null); return null; }" in fluxo
    assert "setTimeout(function () { iniciar(trab.id); }, 0);" in fluxo
    # o fim real: o finally zera a flag que montando() lê
    assert "_filaProcessoId = null; prog.mostrar(false); runner.running(false); " \
        "mont.montando = false;" in fluxo
    # ... e a recusa de pré-voo zera pelo finally externo, também antes do resolve
    assert "if (!entregouParaFila) {" in fluxo
    # o canal das notícias: estado.js::salvar notifica os assinantes
    estado = ESTADO.read_text(encoding="utf-8")
    assert "try { _subs[i](_estado); } catch (e) {}" in estado
    assert "assinar: function (fn) { _subs.push(fn); return fn; }," in estado
    src = _fonte()
    assert ".montando()" in src, "«rodando» é derivado da fonte real do motor"
    assert "VIBE.estado.assinar" in src, "o fim chega pela notícia, sem gesto"
    assert "setTimeout(conferirFimDaMontagem, 0)" in src, \
        "as notícias saem ANTES do finally: só um cheque ADIADO vê o fim"
    assert "setInterval" in src and "clearInterval" in src, \
        "o vigia de 1,5s cobre os fins sem notícia (cancelamento)"


def test_o_forense_continua_intacto():
    fluxo = _fluxo()
    assert "VIBE.diretorForense.sessaoDiretor({ pasta: pasta, alvo: alvo, d: d," in fluxo, \
        "a linha pinada pelo test_diretor_forense_js continua no lugar"


def test_a_etapa_le_pelas_portas_e_nao_abre_segundo_motor():
    fluxo = _fluxo()
    ponte = PONTE.read_text(encoding="utf-8")
    mostrador = MOSTRADOR.read_text(encoding="utf-8")
    # as portas que o checklist consome continuam exportadas
    assert "camadasDoAlvo: camadasDoAlvo," in fluxo
    assert "ehNomeEdicaoVibe: ehNomeEdicaoVibe," in fluxo
    assert "origemInicialDiretor: origemInicialDiretor" in fluxo, \
        "a MESMA função que hidrata d.cutOrigin decide a origem do checklist"
    assert "eventosSelecionados: eventosSelecionados," in ponte
    assert "VIBE.falaContador = falaContador;" in mostrador
    assert "VIBE.falaMontarRoteiro = falaMontarRoteiro;" in mostrador
    src = _fonte()
    for uso in (".gerarIdeia(", ".lerGridReal(", ".eventosSelecionados(",
                ".camadasDoAlvo(", ".pastaTrabalho()", ".lerManifesto()",
                "VIBE.diretorSnapshot.resolver(", ".ehCamadaMarkers(", ".montando()",
                "falaContador", "falaMontarRoteiro"):
        assert uso in src, "o checklist deixou de ler pela porta %s" % uso
    # M1/M2: o funil de origem do motor (markers × música) e a região que o
    # força pra música são espelhados, nunca copiados
    assert 'if (regiao && regiao.camadaId) { return "musica"; }' in src, \
        "a região armada força a origem música (fluxo.js:9619)"
    # e nada de segundo caminho pro motor/disco/host
    for proibido in ("rodarDiretor", "evalJsx", "readFileSync",
                     "env.fs", "existsSync", "duplicarSeq", "criarEditPlan",
                     "vincularEditPlanAoHost"):
        assert proibido not in src, \
            "a etapa 8 abriu um segundo caminho pro motor: %s" % proibido
    assert ".patch(" not in src, "o espelho legado do painel não ganha writer novo"
    # F4.8b: as DUAS exceções ganham porta e count exato —
    # 1. a CLI do pedido escrito (a CLI é o motor; um call site só, com a
    #    trava ocupado() do painel e SEM fila nova)
    assert src.count(".rodarPython(") == 1, \
        "a etapa 8 só roda a CLI do pedido escrito — um call site"
    assert '"/diretor_texto_cli.py"' in src
    assert ".ocupado(" in src, "ponte ocupada = toast padrão, sem fila nova"
    assert "Tem outro trabalho rodando agora. Quando ele terminar, clique de " in src
    assert ".gravarTmp(" in src, "a entrada da CLI viaja por arquivo, como na estação"
    # 2. a escrita durável das dobras (Acabamento + Observações), sempre
    #    seguida do esquecer (anti-clobber — o Node prova a ordem)
    assert src.count(".salvarRascunhoDiretor(") == 2, \
        "duas escritas só: os efeitos da dobra e o request das Observações"
    assert src.count("request: alvo, confirmedInterpretation: null") == 1, \
        "trocar o texto DESCONFIRMA a receita velha (uma vez, no gravar do pedido)"


def test_a_falha_e_lida_de_onde_o_motor_a_persiste():
    fluxo = _fluxo()
    assert "mostrarFalhaEstacao(\"montar\", e, \"Tentar de novo\", function () " \
        "{ rodarDiretor(d, selCam, runner, prog, irma); });" in fluxo
    src = _fonte()
    assert "falha" in src and "\"montar\"" in src
    assert "Tentar de novo" in src


def test_a_unica_navegacao_e_o_atalho_nomeado_pra_livre():  # R13 / decisão 27
    """R13 com a ÚNICA exceção ratificada (ação 19 do aceite, F4.8b): os
    atalhos nomeados («Outros modos ▾» e o refinar ▾) abrem a aba Livre por
    UM call site — `VIBE.nav.irAba("livre")` — e mais nada navega."""
    src = _fonte()
    for proibido in ("trocarModo", "irEstacao", "VIBE.estacoes", "montarAba",
                     "abrirFerramenta", "irMontarFala"):
        assert proibido not in src, "R13: a etapa 8 não muda a tela do editor (%s)" % proibido
    assert src.count("irAba") == 1, \
        "R13: UMA exceção só — o atalho nomeado pra Livre (count exato)"
    assert 'VIBE.nav.irAba("livre")' in src, \
        "a exceção é EXATAMENTE o atalho pra aba Livre"
    assert src.count("VIBE.nav") == 1
    # os atalhos de conserto são etapas da MESMA linha
    for etapa in ("\"brutos\"", "\"musica\"", "\"decup\"", "\"fala\""):
        assert "abrirEtapa(" + etapa + ")" in src


def test_a_etapa_8_nao_edita_o_estado_das_vizinhas():
    src = _fonte()
    for proibido in ('marcarEtapa("brutos"', 'marcarEtapa("proxies"',
                     'marcarEtapa("decup"', 'marcarEtapa("musica"',
                     'marcarEtapa("estilo"', 'marcarEtapa("fala"',
                     'marcarEtapa("resumo"', "produzirBrutos.", "produzirProxies.",
                     "produzirDecupagem.", "produzirMusica.", "produzirEstilo.",
                     "produzirFala.", "produzirResumo."):
        assert proibido not in src, "a etapa 8 mexeu na vizinha: %s" % proibido
    assert 'marcarEtapa("ideia"' in src
    ui = PRODUZIR_UI.read_text(encoding="utf-8")
    assert ui.count("produzirEtapas") <= 6, "plugue, não reforma da casca"


def test_o_texto_visivel_fala_a_lingua_do_produto():
    src = _fonte()
    # R1: a palavra «rascunho» nunca aparece. A única ocorrência tolerada é o
    # NOME da porta do store (salvarRascunhoDiretor) — precedente das etapas
    # 5 e 6 (test_produzir_estilo_js/test_produzir_fala_js).
    assert "rascunho" not in src.replace("salvarRascunhoDiretor", "<porta>").lower(), \
        "R1: a palavra «rascunho» nunca aparece"
    for termo in ("VIDEO:", "video_via_", "extension-video", "Editor"):
        assert termo not in src
    # o CTA como está NO FONTE (as aspas internas são escapadas no literal JS)
    assert '▶ Gerar ideia — nasce numa cópia (\\"EDIÇÃO B\\", \\"C\\"…) — ' \
        'a sua fica intacta' in src, "o CTA prometido pela §2.8 sumiu"
    for copy in (
                 "✂ montando só: ",
                 "✕ Desarmar região",
                 "montando a ideia…",
                 "Não consegui montar a ideia",
                 "Tentar de novo",
                 "aberta agora · a sua ficou intacta",
                 "🎲 criar outra ideia",
                 "regerar",
                 "refinar ▾",
                 "grade plantada (",
                 "pode repetir take",
                 " takes para até ",
                 "montar repetindo",
                 "não achei uma grade de markers nesta sequência",
                 "a que existe é de markers",
                 "o resto é conferido na hora — nada é montado antes da prévia.",
                 # F4.8b — as dobras e os atalhos da §2.8
                 "Acabamento ▾",
                 "efeitos no corte · correção de cor · grading",
                 "Observações ▾",
                 "Outros modos ▾",
                 "Quem aparece mais?",
                 "geral",
                 "Entender o pedido",
                 "entendendo o pedido…",
                 "juntar takes em sequência, sem batida",
                 "é o mesmo motor, não uma segunda versão",
                 "preencher buracos",
                 "colar na batida",
                 "tratar fala + música",
                 "Marque pelo menos uma família de efeito ou desligue os efeitos.",
                 # A1 do review — a verdade do pedido pendente: pelo caminho
                 # da dobra o gate :9601-9603 é inalcançável (a re-hidratação
                 # zera o pedido não confirmado) — a montagem parte SEM ele
                 "ele não entra na montagem: o Diretor monta sem ele, sem avisar."):
        assert copy in src, "copy da §2.8 perdido: %s" % copy
    # ... e a promessa falsa não volta: o Diretor NÃO avisa por este caminho
    assert "o Diretor avisa antes de montar" not in src, \
        "A1: o gate é inalcançável pela dobra — não prometa recusa/toast"
    # F4.8a prometia os consertos «na próxima parte desta obra» — a F4.8b os
    # entregou: nada aqui aponta mais pro futuro
    assert "próxima parte desta obra" not in src, \
        "a promessa da F4.8a devia ter virado conserto real na F4.8b"
    # P12 é estimativa conservadora: o «vai» virou «pode» de propósito —
    # o CPM pode agrupar batidas e cortar menos que os espaços contados
    assert "vai repetir take" not in src, \
        "a conta do painel é estimativa: «pode repetir», nunca «vai»"
