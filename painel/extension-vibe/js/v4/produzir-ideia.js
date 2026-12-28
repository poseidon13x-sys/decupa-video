/* DECUPA.VIDEO v4 — produzir-ideia.js
   Etapa 8 «Gerar ideia» da aba «Produzir»: o checklist honesto do pré-voo, o
   eco da região armada (R7), o CTA que dispara o Diretor de sempre, a
   pós-criação («a cópia aberta agora · a sua ficou intacta») e — F4.8b — as
   dobras (Acabamento ▾ · Observações ▾ · Outros modos ▾), os chips de
   assuntos e os atalhos nomeados pra aba Livre.

   Spec: docs/ux-produzir/SPEC-PRODUZIR.md §2.8, §3.1, §4.3 (R7), §4.4, §5 e
   R3/R13; decisão 20 (a gramática dos itens) e P12 (consentimento de
   repetição no painel).

   SUB-FATIAS F4.8a (núcleo) + F4.8b (dobras e atalhos). O que este módulo
   carrega:
     - os ~20 gates continuam DENTRO do motor de montagem do fluxo.js como
       última defesa: o checklist LÊ os mesmos dados pelas mesmas portas e o
       pytest (test_produzir_ideia_js.py) pina verbatim as linhas dos gates —
       se o copy/condição mudar no motor, o guardião quebra e checklist+motor
       andam juntos. Nada de motor novo, nada de segundo caminho;
     - a montagem passa por UMA porta, VIBE.montagemUI.gerarIdeia (append no
       fim do fluxo.js): ela provisiona o estado da estação Montar quando ele
       nunca nasceu e devolve o motor de sempre. ATENÇÃO à forma do motor: o
       promise dessa porta resolve na ENTREGA do job (registrarPesado,
       fluxo.js:4194/:4198), não no fim da montagem — por isso «rodando» é
       DERIVADO da fonte real, VIBE.montagemUI.montando() (a mesma flag
       mont.montando que liga síncrona em :9591-9593 e zera no finally do fim
       verdadeiro, :10347/:10365). O fim chega sem gesto: a etapa assina
       VIBE.estado (estado.js::salvar notifica os assinantes — e as notícias
       do fim, est.acao/est.falhar, saem ANTES do finally, daí o cheque
       ADIADO) e mantém um vigia leve de 1,5s (o relógio-padrão das etapas 1
       e 3) pros fins que não soltam notícia (cancelamento). O progresso REAL
       do fluxo (prog.el/runner.cancelEl) entra num host DENTRO da etapa —
       mas a fase «rodando» tem texto próprio, porque o fxProgresso se
       auto-limpa quando sai do DOM (fluxo.js:714-717) e não repinta ao
       reanexar;
     - a conta do checklist é a conta do MOTOR: as camadas passam pelo mesmo
       funil do pré-voo (origem por VIBE.montagemUI.origemInicialDiretor — a
       função que hidrata d.cutOrigin — com a região armada forçando
       "musica", fluxo.js:9619; e o filtro markers×música de :9634-9636 via
       ehCamadaMarkers exportado). Os espaços do P12 são conservadores —
       avisar a mais, nunca a menos: grade de música conta n (o motor estica
       +1 compasso no fim, fix B5 :9782), markers contam n−1 vãos; o CPM
       pode agrupar batidas e reduzir os cortes de verdade, por isso a copy
       diz «pode repetir», nunca «vai»;
     - R7: mem.regiaoArmada NUNCA se autolimpa. A etapa só ECOA a região
       («✂ montando só: …») e o desarme é um gesto explícito no ✕ — a MESMA
       porta e o MESMO toast do fluxo (fluxo.js:8618-8624). Com região armada
       o motor troca a origem sozinho (fluxo.js:9619) — a etapa não decide;
     - P12: «menos takes bons que espaços na grade» não existe no motor — o
       consentimento mora no PRÓPRIO item do checklist (nunca modal) e só ele
       trava o CTA; os demais ⚠ não travam porque o motor é a defesa;
     - verde é DERIVADO do projeto (editPlan ativo com binding realized —
       memória de OUTRO dono, o project-store; a etapa só lê) e a falha é
       lida de VIBE.estado.dados().falha, onde mostrarFalhaEstacao("montar")
       persiste; «Tentar de novo» é a mesma porta da montagem;
     - R3: verde-reaberto é a pós-criação (a cópia anunciada + 🎲 + regerar +
       refinar ▾ com os atalhos reais) — nunca o checklist em branco;
     - F4.8b, Acabamento ▾: grava a chave durável draft.effects {enabled,
       selected, colorCorrection, grading} pela porta do project-store e
       manda a estação Montar ESQUECER a foto velha (esquecerConfigDiretor) —
       o conserto do clobber que foi bug real na F4.5; as famílias válidas
       vêm DO MOTOR (familiasDeEfeito = DIR_FX_FAMILIAS + nomes leigos),
       nunca de uma cópia aqui;
     - F4.8b, Observações ▾: o chat rebaixado — fechado por padrão e NUNCA
       bloqueia. ATENÇÃO à mecânica real do pedido não confirmado: pelo
       caminho da dobra o gate «Entenda e confirme…» é INALCANÇÁVEL —
       gerarIdeia re-hidrata a config e pedidoInicialSeguro ZERA o
       textoPedido sem confirmação, então a montagem parte IGNORANDO o
       pedido pendente, sem toast (comportamento ratificado do motor;
       reler draft.request no CTA ressuscitaria o bloqueio-eterno da
       Rodada 4). Confirmar é o ÚNICO caminho pro pedido entrar — e é isso
       que o item ⚠ do checklist diz, com estas palavras. A textarea
       persiste draft.request; trocar o texto DESCONFIRMA a receita velha
       (confirmedInterpretation: null) porque a foto re-hidratada
       empataria texto novo com receita velha (pedidoInicialSeguro). Quem
       ENTENDE é a CLI real (diretor_texto_cli.py — a mesma da estação, com
       a trava ocupado() do painel e SEM fila nova); quem CONFIRMA é a porta
       VIBE.montagemUI.confirmarReceitaDoPedido (o caminho do botão da
       estação). A resposta usa a copy do motor nos 3 grupos;
     - F4.8b, chips de assuntos («Quem aparece mais?»): a contagem das
       ocorrências APROVADAS em man.anotacoes.assuntos_nomeados dos acervos
       marcados (o mesmo dado de takes.js); o clique só PREENCHE o pedido
       nas Observações — passa pelo MESMO entender/confirmar, nunca um
       atalho por fora;
     - R13 com UMA exceção ratificada (ação 19 do aceite): os atalhos
       nomeados («Outros modos ▾» e o refinar ▾ do pós-criação) abrem a aba
       Livre por UM call site — as ferramentas apontadas são as REAIS de lá
       (VIBE.acoes: burst, tapaburaco, colabatida, tratamentoaudio), com
       toast honesto («é o mesmo motor, não uma segunda versão»); os demais
       consertos de 1 clique abrem OUTRA etapa da MESMA linha
       (VIBE.produzir.abrirEtapa) ou releem a sequência.

   FORA desta fatia (F5): «Gerar ideia» como elo headless da corrente/FILA
   (whitelist da fila, mini-config antecipada, aterrissagem) — esta etapa é
   só o modo Manual.

   WP5b (26/08) — HOOK OPCIONAL E INERTE corpo(sit, st, {gerar: fn}):
   este card agora também é HOSPEDADO dentro do grupo «Diretor IA» da aba
   Livre (wp5a), e lá a fonte do Diretor é a POOL escolhida no topo. Quem
   sabe qual é a pool é a Livre — este módulo NÃO pode conhecê-la (R13: os
   produzir-*.js não navegam nem olham outra aba). Então o anfitrião passa
   uma porta: quando opts.gerar vem, os botões que disparam a montagem
   («▶ Gerar ideia», «tentar de novo», «outra ideia», «regerar») chamam
   ESSA função com o MESMO opts que iríamos entregar a
   VIBE.montagemUI.gerarIdeia ({host, camadaId}) — e ela devolve o mesmo
   promise. Todo o resto continua igual: o host do progresso é o desta
   etapa, «rodando» segue derivando do motor, o vigia publica o fim.
   Sem opts.gerar (a Fila, o Manual, qualquer chamador de hoje) o
   comportamento é byte-a-byte o de antes, e VIBE.produzirIdeia.gerar()
   continua sendo a porta direta pro motor.

   Limite conhecido, escrito pra ninguém se surpreender: a leitura da grade
   real (lerGridReal) é cacheada por sessão — plantar/remover marcas com a
   etapa aberta só atualiza a conta ao reabrir a aba; o motor confere tudo de
   novo na hora de montar (a etapa avisa: «o resto é conferido na hora»). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  var CTA = "▶ Gerar ideia — nasce numa cópia (\"EDIÇÃO B\", \"C\"…) — a sua fica intacta";
  var CTA_TRAVADO = "falta decidir sobre a repetição de takes (logo acima)";
  var ECO_PREFIXO = "✂ montando só: ";
  var ECO_SEM_NOME = "região escolhida";
  var DESARMAR = "✕ Desarmar região";
  var TOAST_DESARMADA = "Região desarmada. O Diretor voltou a montar a seleção completa.";
  var RODANDO_T = "montando a ideia…";
  var RODANDO_D = "a prévia real abre antes de qualquer corte entrar na timeline — " +
    "nada é plantado sem você ver.";
  var FALHOU_T = "Não consegui montar a ideia";
  var TENTAR = "Tentar de novo";
  var PRONTO_SUFIXO = " aberta agora · a sua ficou intacta";
  var OUTRA = "🎲 criar outra ideia";
  var REGERAR = "regerar";
  var REFINAR = "refinar ▾";
  var ROTULO_GRADE = "qual grade da música usar";
  var ERRO_PORTA = "A montagem não carregou. Reabra o painel.";
  var ERRO_DESARMAR = "Não consegui desarmar a região: confira se o projeto está salvo.";

  // F4.8b — a dobra Acabamento (a chave durável draft.effects; famílias DO motor)
  var ACAB_ROTULO = "Acabamento ▾";
  var ACAB_NOTA = "efeitos no corte · correção de cor · grading";
  var FX_LIGAR = "efeitos no corte";
  var FX_CORRECAO = "correção de cor";
  var FX_GRADING = "grading (o visual do filme)";
  // o MESMO aviso do gate do motor (efeito ligado sem família)
  var FX_SEM_FAMILIA = "Marque pelo menos uma família de efeito ou desligue os efeitos.";
  var ERRO_GRAVAR_FX = "Não consegui guardar o acabamento no projeto. " +
    "O resto do pedido ficou como estava.";

  // F4.8b — a dobra Observações (o chat rebaixado; NUNCA bloqueia)
  var OBS_ROTULO = "Observações ▾";
  var OBS_NOTA = "escreva o que você quer — nada aqui segura a montagem; " +
    "o Diretor confere o pedido na hora de montar.";
  var OBS_DICA = "descreva o vídeo do seu jeito — ex.: \"só a pista, sem efeitos\"";
  var OBS_ENTENDER = "Entender o pedido";
  var OBS_ENTENDENDO = "entendendo o pedido…";
  // copy REAL da estação Montar (o pytest pina as duas pontas)
  var OBS_VAZIO = "Descreva o vídeo antes de pedir a interpretação.";
  var OBS_ENTENDI = "Entendi assim";
  var OBS_DIFERENCIE = "Preciso que você diferencie no texto: ";
  var OBS_QUAL = "qual assunto usar";
  var OBS_SEM_GLOW = "Ainda não consigo aplicar Glow pelo Diretor. Retire o Glow ou escolha Flash, Impacto, Glitch ou Flicker.";
  var OBS_REESCREVA = "Não consegui transformar esse pedido numa receita segura. Reescreva com outras palavras.";
  var OBS_CONFIRMAR = "Confirmar receita";
  var OBS_CONFIRMADA = "✓ Receita confirmada — a próxima confirmação será a prévia dos cortes.";
  var ERRO_PREPARAR_PEDIDO = "Não consegui preparar o pedido. " +
    "Confira se o projeto está salvo.";
  var ERRO_ENTENDER = "Não consegui entender o pedido: ";
  var ERRO_GRAVAR_PEDIDO = "Não consegui guardar o pedido no projeto. " +
    "O texto continua no campo.";
  var ERRO_CONFIRMAR = "Não consegui confirmar a receita: " +
    "confira se o projeto está salvo.";
  // a trava de 1-processo-por-vez do painel (a mesma copy da etapa Resumo)
  var TOAST_OCUPADO = "Tem outro trabalho rodando agora. Quando ele terminar, clique de novo — nada foi cancelado nem enfileirado.";

  // F4.8b — chips de assuntos e os atalhos nomeados
  var ASSUNTOS_T = "Quem aparece mais?";
  var CHIP_GERAL = "geral";
  var CHIP_PREFIXO = "só ";
  var OUTROS_ROTULO = "Outros modos ▾";
  var OUTROS_NOTA = "atalhos nomeados pra aba Livre";
  var OUTROS_BURST = "juntar takes em sequência, sem batida → abrir na aba Livre";
  var LIVRE_TOAST_1 = "A aba Livre abriu — procure «";
  var LIVRE_TOAST_2 = "»: é o mesmo motor, não uma segunda versão.";
  var ERRO_NAVEGAR = "Não consegui abrir a aba Livre. Abra-a pelo topo do painel.";
  var REFINO_BURACOS = "preencher buracos";
  var REFINO_BATIDA = "colar na batida";
  var REFINO_AUDIO = "tratar fala + música";

  // a copy dos itens do checklist (gramática da decisão 20; PT-BR leigo)
  var IT_PROJETO_OK = "projeto configurado";
  var IT_PROJETO_FALTA = "Configure o projeto primeiro — é dele que saem os takes.";
  var IT_PROJETO_ACAO = "ir para os Brutos";
  var IT_SEQ_VAZIA = "Nenhuma sequência aberta no Premiere.";
  var IT_SEQ_ACAO = "Ler a sequência aberta";
  var IT_GRADE_FALTA = "Falta a grade na batida — é nela que o Diretor corta.";
  var IT_GRADE_SUMIU = "A grade está guardada, mas não achei as marcas na timeline.";
  var IT_GRADE_LENDO = "conferindo a grade na timeline…";
  var IT_GRADE_SEM_MARKERS = "O corte está marcado pra sair dos seus markers, " +
    "mas não achei uma grade de markers nesta sequência.";
  var IT_GRADE_SEM_MUSICA = "Não achei uma grade da música nesta sequência — " +
    "a que existe é de markers.";
  var IT_GRADE_ACAO = "ir para Música e batida";
  var IT_TAKES_OK = "takes decupados";
  var IT_TAKES_FALTA = "Sem decupagem de movimento — é de lá que o Diretor tira os takes.";
  var IT_TAKES_ACAO = "ir para a Decupagem";
  var IT_REGIAO_INCOMPLETA =
    "A região armada está incompleta. Desarme-a e escolha a região de novo.";
  var IT_REGIAO_SUMIU =
    "A grade da região armada não existe mais. Desarme a região e escolha outra.";
  var IT_FALA_OFF = "fala desligada — só a música conduz";
  var IT_FALA_TIMELINE = "a fala da timeline conduz o vídeo";
  var IT_FALA_ADOTAR = "A fala adotada ainda precisa do «Transcrever/adotar» na aba Fala.";
  var IT_FALA_SEM_OURO = "A fala está ligada, mas ainda não há trecho ouro.";
  var IT_FALA_SEM_ROTEIRO = "A fala está ligada, mas o roteiro está vazio.";
  var IT_FALA_ESTOURO = "A fala passa do teto — remova ou encurte um trecho.";
  var IT_FALA_ACAO = "ir para a Fala";
  var IT_EFEITOS_OK = "acabamento coerente com o pedido";
  var IT_EFEITOS_AVISO = "Efeitos ligados sem família escolhida — " +
    "escolha as famílias no acabamento.";
  var IT_EFEITOS_ACAO = "abrir o acabamento";
  var IT_PEDIDO_OK = "pedido entendido";
  var IT_PEDIDO_SEM = "sem pedido escrito — a receita escolhida manda";
  var IT_PEDIDO_AVISO = "Você escreveu um pedido que ainda não foi confirmado — " +
    "ele não entra na montagem: o Diretor monta sem ele, sem avisar.";
  var IT_PEDIDO_ACAO = "entender e confirmar";
  var IT_REPETIR_ACAO = "montar repetindo";
  var IT_REPETIR_OK = "pode repetir take — você topou";
  var DECLARACAO = "o resto é conferido na hora — nada é montado antes da prévia.";

  // WP5f (F6/F7) — o balanço da última ideia, em leigo: vãos que ficaram
  // vazios (com os botões das outras pilhas e o «completar»), takes que
  // sobraram fora dos cortes (com o «resumir») e clipes que ficaram de fora.
  var BAL_VAZIO_1 = "faltou 1 vão";
  var BAL_VAZIO_N = "faltaram N vãos";
  var BAL_VAZIO_EXPLICA = " — o material escolhido não tinha take para ele; o Diretor não pôs nada ali (a cópia fica como estava), nada foi inventado.";
  var BAL_VAZIOS_EXPLICA = " — o material escolhido não tinha take para eles; o Diretor não pôs nada ali (a cópia fica como estava), nada foi inventado.";
  var BAL_COMPLETAR = "completar com o que marquei";
  var BAL_COMPLETAR_NOTA = "marque de onde podem vir os takes que faltaram — nada entra por conta própria.";
  var BAL_SOBRA_1 = "sobrou 1 take fora dos cortes";
  var BAL_SOBRA_N = "sobraram N takes fora dos cortes";
  var BAL_RESUMIR = "resumir para caber nos cortes";
  var BAL_RESUMIR_NOTA = "o Diretor escolhe quais dos seus takes entram, mantendo a sua ordem.";
  var BAL_FORA = "ficaram de fora (não estão na decupagem): ";
  var PILHAS_EXTRA = [
    { id: "duvida", rot: "Dúvida" },
    { id: "variacao", rot: "Variação" },
    { id: "descartado", rot: "Descartados" }
  ];

  // ---------------------------------------------------------------- atalhos
  function str(v) { return v == null ? "" : String(v); }
  function copia(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function fmtMinSeg(s) {
    var v = Math.max(0, Math.round(Number(s) || 0));
    return Math.floor(v / 60) + ":" + (v % 60 < 10 ? "0" : "") + (v % 60);
  }
  function toast(msg, tom) {
    try {
      if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(msg, tom); }
    } catch (e) {}
  }

  // ---------------------------------------------------------------- estado
  // Em RAM só o que é da SESSÃO: o consentimento do P12, a grade escolhida no
  // select, o último erro de porta, as dobras abertas e a resposta da CLI do
  // pedido (a mesma vida de d.textoResultado na estação — RAM, nunca disco).
  // Tudo o mais é DERIVADO na pintura, das fontes de sempre — um segundo
  // estado aqui seria a linha mostrando uma coisa e o motor montando outra.
  function estadoInicial() {
    return { consentiuRepetir: false, camadaEscolhida: "", erro: "",
      dobras: { acabamento: false, observacoes: false, outros: false, refinar: false },
      entendendo: false, entendido: null,
      completarCom: {} };     // WP5f: as pilhas marcadas para completar os vãos
  }
  var estado = estadoInicial();
  var _iniciado = false, _largar = null, _sincronizando = false;
  // o vigia do fim da montagem: a montagem NÃO morre com a aba (o processo é
  // do fluxo) e «rodando» é sempre DERIVADO do motor (montando()); o vigia só
  // existe pra PUBLICAR o fim na linha sem gesto do editor. A assinatura do
  // VIBE.estado é de módulo e única (estado.js não tem des-assinar) — o
  // handler é no-op quando nada está sendo vigiado.
  var _vigiando = false, _vigia = null, _estAssinado = false;
  var _grades = {}, _gradesLendo = {}, _hostMontagem = null;
  function dados() { return copia(estado); }

  // ------------------------------------------------------------- as portas
  function pasta() {
    try {
      if (VIBE.ponte && VIBE.ponte.pastaTrabalho) {
        return str(VIBE.ponte.pastaTrabalho() || "");
      }
    } catch (e) {}
    return "";
  }
  function memoria() {
    try {
      var p = VIBE.ponte;
      return (p && p.lerMemoria ? p.lerMemoria() : null) || {};
    } catch (e) { return {}; }
  }
  function linha() {
    try {
      if (VIBE.produzir && VIBE.produzir.dados) { return VIBE.produzir.dados() || {}; }
    } catch (e) {}
    return {};
  }
  function chipAtual(st) {
    try {
      if (VIBE.produzir && VIBE.produzir.chip) {
        return VIBE.produzir.chip(st.contexto || null, st.alvo || null) || {};
      }
    } catch (e) {}
    return {};
  }
  // a janela honesta da montagem: a MESMA flag síncrona que trava o
  // duplo-clique no motor (mont.montando) — exportada como montando() no
  // append do fluxo.js. O promise de gerarIdeia resolve na ENTREGA do job,
  // não no fim; quem diz «ainda rodando» é só esta fonte.
  function motorMontando() {
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.montando) {
        return VIBE.montagemUI.montando() === true;
      }
    } catch (e) {}
    return false;
  }
  function projeto() {
    try {
      if (VIBE.projectStore && VIBE.projectStore.lerProjeto) {
        return VIBE.projectStore.lerProjeto() || null;
      }
    } catch (e) {}
    return null;
  }
  function pedidoAtivo() {
    var p = projeto(), drafts = p && p.directorDrafts;
    if (!drafts || !drafts.activeId || !drafts.byId) { return null; }
    return drafts.byId[drafts.activeId] || null;
  }
  function espelhoPainel() {
    try {
      if (VIBE.estado && VIBE.estado.dados) { return VIBE.estado.dados() || {}; }
    } catch (e) {}
    return {};
  }
  // as camadas de grade DESTA sequência — a mesma conta do pré-voo do motor
  // (camadasDoAlvo + o personalizado calculado como no resto do código)
  function personalizadoDoChip(ctx) {
    var nome = str((ctx || {}).nome || (ctx || {}).sequenceName);
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.ehNomeEdicaoVibe) {
        return !VIBE.montagemUI.ehNomeEdicaoVibe(nome);
      }
    } catch (e) {}
    return true;
  }
  function camadasDoAlvoAtual(st, mem) {
    var ctx = st.contexto || {};
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.camadasDoAlvo) {
        return VIBE.montagemUI.camadasDoAlvo(mem.camadas || [],
          str(ctx.sequenceID), personalizadoDoChip(ctx)) || [];
      }
    } catch (e) {}
    return [];
  }
  // o classificador REAL do pré-voo (exportado no append do fluxo.js) — a
  // etapa nunca copia a regra do que é grade de markers
  function ehMarkers(cam) {
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.ehCamadaMarkers) {
        return VIBE.montagemUI.ehCamadaMarkers(cam) === true;
      }
    } catch (e) {}
    return false;
  }
  // a origem que o motor vai usar: a região armada força "musica"
  // (fluxo.js:9619); sem ela, a MESMA função que hidrata d.cutOrigin
  function origemDaMontagem(st, mem, regiao) {
    if (regiao && regiao.camadaId) { return "musica"; }
    var ctx = st.contexto || {};
    try {
      if (VIBE.diretorSnapshot && VIBE.diretorSnapshot.resolver) {
        var origem = str(VIBE.diretorSnapshot.resolver({ sequenceId: str(ctx.sequenceID),
          mem: mem, personalizado: personalizadoDoChip(ctx) }).origem);
        if (origem === "markers" || origem === "musica") { return origem; }
      }
    } catch (e) {}
    return "musica";
  }
  // o funil do pré-voo (fluxo.js:9634-9636): markers ⇒ só camadas de
  // markers; música ⇒ só grades de música — é sobre ESTA lista que o motor
  // decide, conta e recusa
  function camadasDaOrigem(camadas, origem) {
    var saida = [], i, deMarkers;
    for (i = 0; i < camadas.length; i++) {
      deMarkers = ehMarkers(camadas[i]);
      if (origem === "markers" ? deMarkers : !deMarkers) { saida.push(camadas[i]); }
    }
    return saida;
  }
  // os acervos marcados com os takes bons de cada um (a fonte única de Takes,
  // Livre e as duas montagens — ponte.js::eventosSelecionados)
  function acervosBons(mem, pastaAtual) {
    try {
      if (!VIBE.ponte || !VIBE.ponte.eventosSelecionados) { return []; }
      var info = VIBE.ponte.eventosSelecionados(mem, pastaAtual) || {};
      var sel = info.selecionados || [], saida = [], i, man, takes;
      for (i = 0; i < sel.length; i++) {
        man = sel[i].man || {};
        takes = man.takes instanceof Array ? man.takes.length : 0;
        saida.push({ nome: str(sel[i].nome), takes: takes });
      }
      return saida;
    } catch (e) { return []; }
  }
  function trechosOuro() {
    try {
      if (VIBE.fluxoFala && VIBE.fluxoFala.lerManifesto) {
        var info = VIBE.fluxoFala.lerManifesto();
        var takes = info && info.manifest && info.manifest.takes;
        if (takes instanceof Array) {
          return takes.filter(function (t) { return t && t.pilha === "ouro"; }).length;
        }
      }
    } catch (e) {}
    return 0;
  }
  // a leitura da fala com a MESMA precedência do motor (a da etapa 6): fala
  // adotada da timeline manda, depois a entidade do projeto, depois o espelho
  // legado do painel — lido, nunca escrito.
  function entidadeFalaAtiva() {
    var p = projeto(), draft = pedidoAtivo();
    if (!p || !draft || !draft.speechLayerId) { return null; }
    if (!p.speechLayers || !p.speechLayers.byId) { return null; }
    return p.speechLayers.byId[draft.speechLayerId] || null;
  }
  function papelValido(papel) {
    var v = str(papel);
    return (v === "off" || v === "camada" || v === "espinha") ? v : "";
  }
  function leituraDaFala() {
    var e = entidadeFalaAtiva();
    var adotada = e && str(e.mode) === "existingTimeline" ? e : null;
    var papel = adotada ? "espinha" :
      papelValido(e ? e.role : espelhoPainel().diretorFalaPapel);
    var ligada = papel === "camada" || papel === "espinha";
    var saida = { papel: papel || "off", ligada: ligada, adotada: !!adotada,
      adotadaPronta: !!(adotada && str(adotada.status) === "ready"),
      ouro: 0, blocos: 0, estouro: false };
    if (!ligada || adotada) { return saida; }
    saida.ouro = trechosOuro();
    var cfg = e && e.config ? e.config : (espelhoPainel().diretorFala || null);
    var blocos = cfg && cfg.blocos instanceof Array ? cfg.blocos : [];
    saida.blocos = blocos.length;
    if (blocos.length) {
      try {
        if (VIBE.falaMontarRoteiro && VIBE.falaContador) {
          var roteiro = VIBE.falaMontarRoteiro(blocos, cfg.teto_s, cfg.favoritos);
          saida.estouro = !!VIBE.falaContador(roteiro).estouro;
        }
      } catch (eTeto) { saida.estouro = true; }   // o gate do motor recusa igual
    }
    return saida;
  }
  // os efeitos na MESMA chave durável que diretorConfigAtual relê primeiro
  // (draft.effects); sem pedido, o espelho legado da memória.
  function leituraDosEfeitos(mem) {
    var draft = pedidoAtivo();
    if (draft && draft.effects) {
      return { ligado: draft.effects.enabled === true,
        familias: draft.effects.selected instanceof Array ?
          draft.effects.selected.length : -1 };
    }
    var legado = mem.diretorEfeitos || {};
    return { ligado: legado.ligado === true,
      familias: legado.permitidos instanceof Array ? legado.permitidos.length : -1 };
  }
  function leituraDoPedido() {
    var draft = pedidoAtivo();
    return { texto: str(draft && draft.request).replace(/^\s+|\s+$/g, ""),
      confirmado: !!(draft && draft.confirmedInterpretation) };
  }

  // ----------------------------------------- F4.8b · Acabamento (a dobra)
  // As famílias que o gate do motor aceita — a whitelist exportada
  // (DIR_FX_FAMILIAS + nome leigo); a etapa nunca carrega uma cópia.
  function familiasDoMotor() {
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.familiasDeEfeito) {
        return VIBE.montagemUI.familiasDeEfeito() || [];
      }
    } catch (e) {}
    return [];
  }
  // A leitura COMPLETA dos efeitos, com a MESMA precedência da hidratação do
  // motor (draft.effects primeiro; o espelho legado da memória como reserva;
  // sem escolha salva, TODAS as famílias — o default do motor).
  function efeitosAtuais(mem) {
    var fams = familiasDoMotor(), todas = [], i;
    for (i = 0; i < fams.length; i++) { todas.push(str(fams[i].id)); }
    var draft = pedidoAtivo();
    var efeitos = draft && draft.effects ? draft.effects : null;
    var legado = mem.diretorEfeitos || {};
    var brutos = (efeitos ? efeitos.selected : legado.permitidos) || todas;
    var permitidos = [], j;
    for (j = 0; j < brutos.length; j++) {
      if (todas.indexOf(str(brutos[j])) >= 0) { permitidos.push(str(brutos[j])); }
    }
    return {
      ligado: efeitos ? efeitos.enabled === true : legado.ligado === true,
      permitidos: permitidos,
      correcao: efeitos && efeitos.colorCorrection != null ?
        efeitos.colorCorrection === true : legado.correcao === true,
      grading: efeitos && efeitos.grading != null ?
        efeitos.grading === true : legado.grading === true
    };
  }
  // O anti-clobber (o bug real da F4.5): toda escrita desta etapa manda a
  // estação Montar esquecer a foto velha (mont.diretor) — senão a próxima
  // gravação de lá regravaria o pedido inteiro com os valores de antes.
  function esquecerFotoDoDiretor() {
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.esquecerConfigDiretor) {
        VIBE.montagemUI.esquecerConfigDiretor();
      }
    } catch (e) {}
  }
  // A escrita da dobra: só a chave durável dos efeitos viaja (o merge do
  // store preserva o resto do pedido) — no shape que diretorConfigAtual relê.
  function gravarEfeitos(fx) {
    estado.erro = "";
    try {
      if (!VIBE.projectStore || !VIBE.projectStore.salvarRascunhoDiretor) {
        throw new Error(ERRO_GRAVAR_FX);
      }
      VIBE.projectStore.salvarRascunhoDiretor({
        effects: { enabled: fx.ligado === true, selected: fx.permitidos.slice(),
          colorCorrection: fx.correcao === true, grading: fx.grading === true }
      });
    } catch (e) { estado.erro = ERRO_GRAVAR_FX; }
    esquecerFotoDoDiretor();
    publicar();
    return dados();
  }

  // -------------------------------------- F4.8b · Observações (o pedido)
  // A textarea persiste draft.request. Trocar o texto DESCONFIRMA a receita
  // velha de propósito: sem o confirmedInterpretation:null, a foto
  // re-hidratada empataria o texto NOVO com a receita VELHA
  // (pedidoInicialSeguro arma os dois iguais) e o gate «Entenda e confirme…»
  // deixaria passar uma receita que não é deste pedido.
  function gravarPedido(texto) {
    var alvo = str(texto).replace(/^\s+|\s+$/g, "");
    if (alvo === leituraDoPedido().texto) { return dados(); }
    estado.erro = "";
    estado.entendido = null;   // a resposta antiga era de OUTRO texto
    try {
      if (!VIBE.projectStore || !VIBE.projectStore.salvarRascunhoDiretor) {
        throw new Error(ERRO_GRAVAR_PEDIDO);
      }
      VIBE.projectStore.salvarRascunhoDiretor({
        request: alvo, confirmedInterpretation: null });
    } catch (e) { estado.erro = ERRO_GRAVAR_PEDIDO; }
    esquecerFotoDoDiretor();
    publicar();
    return dados();
  }
  // «Entender o pedido»: a CLI é o motor (a MESMA diretor_texto_cli.py da
  // estação, com a mesma entrada por arquivo). ocupado() = a trava de
  // 1-processo-por-vez do painel — toast padrão, SEM fila nova.
  function entenderPedido() {
    if (estado.entendendo) { return null; }
    var pedido = leituraDoPedido().texto;
    if (!pedido) { toast(OBS_VAZIO, "info"); return null; }
    var p = VIBE.ponte || {};
    try {
      if (p.ocupado && p.ocupado()) { toast(TOAST_OCUPADO, "info"); return null; }
    } catch (eOcupado) {}
    var selecionados = [];
    try {
      var info = p.eventosSelecionados(memoria(), pasta()) || {};
      selecionados = info.selecionados || [];
    } catch (eSelecao) { selecionados = []; }
    var entrada;
    try {
      entrada = p.gravarTmp("diretor_texto_" + Date.now() + ".json",
        JSON.stringify({ pedido: pedido, selecionados: selecionados }));
    } catch (eEntrada) {
      toast(ERRO_PREPARAR_PEDIDO, "erro");
      return null;
    }
    estado.erro = "";
    estado.entendendo = true;
    publicar();
    var execucaoP;
    try {
      execucaoP = p.rodarPython(p.BRAIN + "/diretor_texto_cli.py", [entrada],
        function () {}, {
          mock: { passos: ["entendendo o pedido", "conferindo opções"], msTotal: 700,
            ultimaJson: { grupo: "entendi", receita: { corte: "regras", fala: "off",
              efeitos: [], ousadia: "equilibrada", cronologico: false, assuntos: [] } } }
        });
    } catch (eRodar) {
      estado.entendendo = false;
      toast(ERRO_ENTENDER + (str(eRodar && eRodar.message) || "?"), "erro");
      publicar();
      return null;
    }
    return Promise.resolve(execucaoP).then(function (execucao) {
      estado.entendendo = false;
      estado.entendido = { pedido: pedido,
        resultado: (execucao && execucao.ultimaJson) || null,
        selecionados: selecionados };
      publicar();
      return dados();
    }, function (erro) {
      estado.entendendo = false;
      toast(ERRO_ENTENDER + (str(erro && erro.message) || "?"), "erro");
      publicar();
      return dados();
    });
  }
  // «Confirmar receita»: a porta nova do fluxo — o MESMO caminho do botão da
  // estação (aplicarReceita + persistir); a etapa nunca traduz receita.
  function confirmarReceita() {
    var ent = estado.entendido || {};
    var resultado = ent.resultado || {};
    if (resultado.grupo !== "entendi" || !resultado.receita) { return dados(); }
    if (ent.pedido !== leituraDoPedido().texto) { return dados(); }
    estado.erro = "";
    try {
      if (!VIBE.montagemUI ||
          typeof VIBE.montagemUI.confirmarReceitaDoPedido !== "function") {
        throw new Error(ERRO_CONFIRMAR);
      }
      if (!VIBE.montagemUI.confirmarReceitaDoPedido(resultado.receita)) {
        throw new Error(ERRO_CONFIRMAR);
      }
    } catch (e) { estado.erro = str(e && e.message) || ERRO_CONFIRMAR; }
    publicar();
    return dados();
  }
  // o resumo REAL da receita (fluxo.js::resumoReceitaDiretorTexto, exportado)
  function resumoDaReceita(receita, selecionados) {
    try {
      if (VIBE.diretorTextoUI && VIBE.diretorTextoUI.resumoReceita) {
        return VIBE.diretorTextoUI.resumoReceita(receita, selecionados) || [];
      }
    } catch (e) {}
    return [];
  }

  // ------------------------------------------ F4.8b · chips de assuntos
  // A contagem das ocorrências APROVADAS em man.anotacoes.assuntos_nomeados
  // dos acervos marcados — o mesmo dado que a aba Takes agrega; somado por
  // NOME (a mesma pessoa em dois acervos é um chip só).
  function assuntosAprovados() {
    var mapa = {}, ordem = [];
    try {
      var info = VIBE.ponte.eventosSelecionados(memoria(), pasta()) || {};
      var sel = info.selecionados || [], i, uid, a, k, nome, aprovadas;
      for (i = 0; i < sel.length; i++) {
        var assuntos = (((sel[i].man || {}).anotacoes || {}).assuntos_nomeados) || {};
        for (uid in assuntos) {
          if (!Object.prototype.hasOwnProperty.call(assuntos, uid)) { continue; }
          a = assuntos[uid] || {};
          if (!(a.ocorrencias instanceof Array)) { continue; }
          aprovadas = 0;
          for (k = 0; k < a.ocorrencias.length; k++) {
            if (a.ocorrencias[k] && a.ocorrencias[k].decisao === "aprovado") {
              aprovadas++;
            }
          }
          if (!aprovadas) { continue; }
          nome = str(a.nome) || "Assunto";
          if (!Object.prototype.hasOwnProperty.call(mapa, nome)) {
            mapa[nome] = 0;
            ordem.push(nome);
          }
          mapa[nome] += aprovadas;
        }
      }
    } catch (e) { return []; }
    var saida = [], j;
    for (j = 0; j < ordem.length; j++) {
      saida.push({ nome: ordem[j], n: mapa[ordem[j]] });
    }
    saida.sort(function (x, y) {
      return y.n - x.n || (x.nome < y.nome ? -1 : x.nome > y.nome ? 1 : 0);
    });
    return saida;
  }
  // O clique do chip só PREENCHE o pedido nas Observações — o caminho segue
  // sendo o MESMO entender/confirmar (nunca um atalho por fora).
  function usarAssunto(nome) {
    estado.dobras.observacoes = true;
    gravarPedido(nome ? CHIP_PREFIXO + nome : "");
    publicar();
    return dados();
  }

  // --------------------------------------- F4.8b · os atalhos pra Livre
  function nomeDaAcao(id, reserva) {
    try {
      var def = VIBE.acoes && VIBE.acoes[id];
      if (def && def.nome) { return str(def.nome); }
    } catch (e) {}
    return reserva;
  }
  // A ÚNICA navegação do módulo (a exceção ratificada do R13): o atalho
  // nomeado abre a aba Livre — a ferramenta apontada é a REAL de lá.
  function abrirNaLivre(recado) {
    estado.erro = "";
    try {
      VIBE.nav.irAba("livre");
      if (recado) { toast(recado, "info"); }
    } catch (e) { estado.erro = ERRO_NAVEGAR; }
    publicar();
    return dados();
  }
  function atalhoNomeadoPraLivre(idAcao, reserva) {
    return abrirNaLivre(LIVRE_TOAST_1 + nomeDaAcao(idAcao, reserva) + LIVRE_TOAST_2);
  }

  // ------------------------------------------------------- a região (R7)
  function regiaoArmada(mem) { return mem.regiaoArmada || null; }
  // o espelho fiel dos dois gates do motor (fluxo.js:9614-9617 e :9698-9704)
  function problemaDaRegiao(regiao, camadas) {
    if (!regiao) { return ""; }
    if (!regiao.camadaId || !isFinite(Number(regiao.inicio)) ||
        !isFinite(Number(regiao.fim)) ||
        !(Number(regiao.fim) > Number(regiao.inicio))) { return "incompleta"; }
    if (!camadas.length) { return ""; }   // sem lista não se acusa sumiço
    for (var i = 0; i < camadas.length; i++) {
      if (String(camadas[i].id) === String(regiao.camadaId)) { return ""; }
    }
    return "sumiu";
  }
  function desarmarRegiao() {
    estado.erro = "";
    try {
      VIBE.ponte.salvarMemoria({ regiaoArmada: null });
      toast(TOAST_DESARMADA, "info");
    } catch (e) {
      estado.erro = str(e && e.message) || ERRO_DESARMAR;
    }
    publicar();
    return dados();
  }

  // ------------------------------------------------ a grade real (assíncrona)
  // Cache de sessão: cada camada é conferida uma vez e o resultado publica a
  // linha de novo (uma vez só por camada — o laço termina sozinho). O motor
  // reconfere tudo na hora de montar.
  function conferirGrades(camadas, seqId) {
    var i;
    for (i = 0; i < camadas.length; i++) {
      (function (cam) {
        var id = str(cam.id);
        if (Object.prototype.hasOwnProperty.call(_grades, id) || _gradesLendo[id]) { return; }
        if (!VIBE.fluxoGrade || !VIBE.fluxoGrade.lerGridReal) {
          _grades[id] = null;
          return;
        }
        _gradesLendo[id] = true;
        var leitura;
        try { leitura = VIBE.fluxoGrade.lerGridReal(id, seqId); }
        catch (e) {
          delete _gradesLendo[id];
          _grades[id] = null;
          return;
        }
        Promise.resolve(leitura).then(function (g) {
          delete _gradesLendo[id];
          _grades[id] = g && Number(g.n) > 0 ? { n: Number(g.n) } : null;
          publicar();
        }, function () {
          delete _gradesLendo[id];
          _grades[id] = null;
          publicar();
        });
      })(camadas[i]);
    }
  }
  function gradesConhecidas(camadas) {
    var mapa = {}, i, id;
    for (i = 0; i < camadas.length; i++) {
      id = str(camadas[i].id);
      if (Object.prototype.hasOwnProperty.call(_grades, id)) { mapa[id] = _grades[id]; }
    }
    return mapa;
  }
  // P12: os espaços somados nas camadas que o Diretor vai usar (a lista já
  // veio do funil de origem; com região armada, só a camada dela — :9698).
  // A conta é CONSERVADORA — avisar a mais, nunca a menos: grade de música
  // conta n (o motor estica o fim em +1 compasso, fix B5 fluxo.js:9782 — os
  // vãos viram n); markers contam n−1 (o fim é o último marker, nada se
  // estica). O CPM pode agrupar batidas e reduzir os cortes de verdade —
  // por isso a copy do item diz «pode repetir», nunca «vai».
  function espacosNaGrade(camadas, regiao) {
    var ativos = camadas, i, total = 0, g, n;
    if (regiao && regiao.camadaId) {
      ativos = [];
      for (i = 0; i < camadas.length; i++) {
        if (String(camadas[i].id) === String(regiao.camadaId)) { ativos.push(camadas[i]); }
      }
    }
    for (i = 0; i < ativos.length; i++) {
      g = _grades[str(ativos[i].id)];
      n = g ? Number(g.n) : 0;
      if (!(n > 1)) { continue; }
      total += ehMarkers(ativos[i]) ? n - 1 : n;
    }
    return total;
  }

  // ------------------------------------------------------------- o checklist
  // PURA: recebe as leituras já feitas e devolve os itens. Os tipos seguem a
  // decisão 20 — ok (✓), falta (⚠ com conserto de 1 clique), aviso (⚠ sem
  // botão morto: o conserto é da F4.8b), info (·) e toggle (o P12).
  function itensPreVoo(f) {
    f = f || {};
    var itens = [], i;
    // projeto configurado (gate :9598-9600)
    if (f.pasta) {
      itens.push({ id: "projeto", tipo: "ok", texto: IT_PROJETO_OK });
    } else {
      itens.push({ id: "projeto", tipo: "falta", texto: IT_PROJETO_FALTA,
        conserto: { rotulo: IT_PROJETO_ACAO, acao: "brutos" } });
    }
    // sequência vinculada (decisão 18 — o chip é a régua)
    // Decisão 31: divergência de sequência NÃO bloqueia (o chip a trata como
    // recado calmo, estado "normal"), mas também não pode virar um ✓ verde com
    // o nome da OUTRA timeline — o editor leria «ok», clicaria Gerar ideia e
    // levaria a pergunta «Qual sequência devo usar?» no meio do trabalho. Aqui
    // ela vira AVISO: aparece, com o apoio do chip junto, e não trava nada.
    var chip = f.chip || {};
    if (chip.estado === "normal" && !str(chip.divergencia)) {
      itens.push({ id: "sequencia", tipo: "ok", texto: str(chip.titulo) });
    } else if (chip.estado === "normal") {
      itens.push({ id: "sequencia", tipo: "aviso",
        texto: str(chip.titulo) + " — " + str(chip.apoio) });
    } else {
      itens.push({ id: "sequencia", tipo: "falta",
        texto: str(chip.titulo) || IT_SEQ_VAZIA,
        conserto: { rotulo: IT_SEQ_ACAO, acao: "ler" } });
    }
    // grade plantada (gates :9629-9645; o n vem de lerGridReal — SPEC §4.4).
    // As camadas recebidas JÁ passaram pelo funil de origem do motor: o ✓ só
    // sai quando o motor aceitaria — grade de outra origem não conta.
    var camadas = f.camadas || [], grades = f.grades || {};
    if (!camadas.length) {
      itens.push({ id: "grade", tipo: "falta",
        texto: !f.gradeForaDaOrigem ? IT_GRADE_FALTA :
          (f.origem === "markers" ? IT_GRADE_SEM_MARKERS : IT_GRADE_SEM_MUSICA),
        conserto: { rotulo: IT_GRADE_ACAO, acao: "musica" } });
    } else {
      var marcas = 0, lendo = false, g;
      for (i = 0; i < camadas.length; i++) {
        g = grades[str(camadas[i].id)];
        if (g === undefined) { lendo = true; }
        else if (g && Number(g.n) > 0) { marcas += Number(g.n); }
      }
      if (lendo) {
        itens.push({ id: "grade", tipo: "info", texto: IT_GRADE_LENDO });
      } else if (!marcas) {
        itens.push({ id: "grade", tipo: "falta", texto: IT_GRADE_SUMIU,
          conserto: { rotulo: IT_GRADE_ACAO, acao: "musica" } });
      } else {
        itens.push({ id: "grade", tipo: "ok",
          texto: "grade plantada (" + marcas + " marcas)" });
      }
    }
    // takes decupados (gate :9648-9650) + o informativo dos acervos
    var sel = f.selecionados || [], takesBons = 0, partes = [];
    for (i = 0; i < sel.length; i++) {
      takesBons += Number(sel[i].takes) || 0;
      partes.push(str(sel[i].nome) + " ×" + (Number(sel[i].takes) || 0));
    }
    if (!sel.length || !takesBons) {
      itens.push({ id: "takes", tipo: "falta", texto: IT_TAKES_FALTA,
        conserto: { rotulo: IT_TAKES_ACAO, acao: "decup" } });
    } else {
      itens.push({ id: "takes", tipo: "ok", texto: IT_TAKES_OK });
      itens.push({ id: "acervos", tipo: "info",
        texto: sel.length + (sel.length === 1 ? " acervo" : " acervos") +
          " com takes bons (" + partes.join(" · ") + ")" });
    }
    // validade da região (gates :9613-9618 e :9698-9704)
    if (f.regiao && f.regiaoProblema) {
      itens.push({ id: "regiao", tipo: "falta",
        texto: f.regiaoProblema === "sumiu" ? IT_REGIAO_SUMIU : IT_REGIAO_INCOMPLETA,
        conserto: { rotulo: DESARMAR, acao: "desarmar" } });
    }
    // fala pronta (gates :9652-9674)
    var fala = f.fala || {};
    if (!fala.ligada && !fala.adotada) {
      itens.push({ id: "fala", tipo: "ok", texto: IT_FALA_OFF });
    } else if (fala.adotada) {
      if (fala.adotadaPronta) {
        itens.push({ id: "fala", tipo: "ok", texto: IT_FALA_TIMELINE });
      } else {
        itens.push({ id: "fala", tipo: "falta", texto: IT_FALA_ADOTAR,
          conserto: { rotulo: IT_FALA_ACAO, acao: "fala" } });
      }
    } else if (!fala.ouro) {
      itens.push({ id: "fala", tipo: "falta", texto: IT_FALA_SEM_OURO,
        conserto: { rotulo: IT_FALA_ACAO, acao: "fala" } });
    } else if (!fala.blocos) {
      itens.push({ id: "fala", tipo: "falta", texto: IT_FALA_SEM_ROTEIRO,
        conserto: { rotulo: IT_FALA_ACAO, acao: "fala" } });
    } else if (fala.estouro) {
      itens.push({ id: "fala", tipo: "falta", texto: IT_FALA_ESTOURO,
        conserto: { rotulo: IT_FALA_ACAO, acao: "fala" } });
    } else {
      itens.push({ id: "fala", tipo: "ok",
        texto: "fala pronta — " + fala.blocos +
          (fala.blocos === 1 ? " trecho" : " trechos") + " no roteiro" });
    }
    // acabamento coerente (gate :9606-9608; o conserto abre a dobra — F4.8b)
    var fx = f.efeitos || {};
    if (fx.ligado && fx.familias === 0) {
      itens.push({ id: "efeitos", tipo: "falta", texto: IT_EFEITOS_AVISO,
        conserto: { rotulo: IT_EFEITOS_ACAO, acao: "acabamento" } });
    } else {
      itens.push({ id: "efeitos", tipo: "ok", texto: IT_EFEITOS_OK });
    }
    // pedido entendido (o conserto abre as Observações — F4.8b — e NUNCA
    // trava o CTA). Honestidade da copy: pelo caminho da dobra o gate
    // :9601-9603 é inalcançável (pedidoInicialSeguro zera o pedido não
    // confirmado na re-hidratação) — a montagem parte SEM o pedido e sem
    // toast; o item diz exatamente isso.
    var pedido = f.pedido || {};
    if (pedido.texto && !pedido.confirmado) {
      itens.push({ id: "pedido", tipo: "falta", texto: IT_PEDIDO_AVISO,
        conserto: { rotulo: IT_PEDIDO_ACAO, acao: "observacoes" } });
    } else if (pedido.texto) {
      itens.push({ id: "pedido", tipo: "ok", texto: IT_PEDIDO_OK });
    } else {
      itens.push({ id: "pedido", tipo: "ok", texto: IT_PEDIDO_SEM });
    }
    // P12 — não existe no motor: o consentimento mora aqui, no próprio item.
    // A conta é conservadora («até N espaços»; a montagem PODE repetir): o
    // CPM pode agrupar batidas e cortar menos — avisar a mais, nunca a menos.
    var espacos = Number(f.espacos) || 0;
    if (takesBons > 0 && espacos > takesBons) {
      if (f.consentiuRepetir) {
        itens.push({ id: "repetir", tipo: "ok", texto: IT_REPETIR_OK });
      } else {
        itens.push({ id: "repetir", tipo: "toggle",
          texto: "menos takes bons que espaços na grade (" + takesBons +
            " takes para até " + espacos + " espaços) — a montagem pode " +
            "repetir take. Montar repetindo?",
          conserto: { rotulo: IT_REPETIR_ACAO, acao: "consentir" } });
      }
    }
    // as verdades assíncronas do host ficam com o motor — e a etapa declara
    itens.push({ id: "resto", tipo: "info", texto: DECLARACAO });
    return itens;
  }

  // as leituras de agora, no shape que itensPreVoo espera. As camadas que
  // viajam são as DA ORIGEM — a mesma lista sobre a qual o motor decide.
  function fontesAtuais() {
    var st = linha(), mem = memoria();
    var todas = camadasDoAlvoAtual(st, mem);
    var regiao = regiaoArmada(mem);
    var origem = origemDaMontagem(st, mem, regiao);
    var camadas = camadasDaOrigem(todas, origem);
    var seqId = str((st.contexto || {}).sequenceID);
    conferirGrades(camadas, seqId);
    return {
      pasta: pasta(),
      chip: chipAtual(st),
      camadas: camadas,
      origem: origem,
      gradeForaDaOrigem: todas.length > camadas.length,
      grades: gradesConhecidas(camadas),
      selecionados: acervosBons(mem, pasta()),
      regiao: regiao,
      regiaoProblema: problemaDaRegiao(regiao, camadas),
      fala: leituraDaFala(),
      efeitos: leituraDosEfeitos(mem),
      pedido: leituraDoPedido(),
      espacos: espacosNaGrade(camadas, regiao),
      consentiuRepetir: estado.consentiuRepetir
    };
  }

  // ------------------------------------------------------------- a situação
  // verde é do project-store (editPlan ativo com binding realized — memória
  // de OUTRO dono, gravada pelo motor em fluxo.js:10156-10159).
  function planoRealizado() {
    var p = projeto();
    if (!p || !p.editPlans) { return null; }
    var id = str(p.editPlans.activeId);
    if (!id || !p.editPlans.byId || !p.editPlans.byId[id]) { return null; }
    var seqs = p.hostBindings && p.hostBindings.sequences;
    var binding = seqs ? seqs[id] : null;
    if (!binding || str(binding.state) !== "realized") { return null; }
    return { nome: str(binding.targetSequenceName) || "a cópia da sua sequência" };
  }
  // a falha persistida por mostrarFalhaEstacao("montar", …) — com o mesmo
  // prazo de vida do cartão do fluxo (residuoVencido).
  function falhaAtiva() {
    var f = espelhoPainel().falha || {};
    if (str(f.estacao) !== "montar" || f.vista !== false) { return null; }
    try {
      if (VIBE.portao && VIBE.portao.residuoVencido &&
          VIBE.portao.residuoVencido(f.quando, Date.now())) { return null; }
    } catch (e) {}
    return { motivo: str(f.motivo || f.texto) };
  }
  // Hook da FILA (F5a, anti-briga de fonte única): o elo ideia da FILA
  // AUTOMATIZADA roda headless na corrente — mont.montando nunca liga. A
  // linha deriva «rodando» pela porta única do dono do modo FILA
  // (VIBE.produzirFila.etapaRodando(), só com plano vivo); ninguém guarda
  // cópia do plano aqui. Pós-aterrissagem (F5c) esta etapa deriva verde
  // SOZINHA, pelo binding realized que a porta de pouso grava — o mesmo
  // planoRealizado() de sempre, sem estado novo.
  function filaGerandoIdeia() {
    try {
      if (VIBE.produzirFila && VIBE.produzirFila.etapaRodando) {
        return VIBE.produzirFila.etapaRodando() === "ideia";
      }
    } catch (e) {}
    return false;
  }
  function estadoDaEtapa() {
    if (filaGerandoIdeia()) { return "rodando"; }
    if (motorMontando()) { return "rodando"; }
    if (falhaAtiva()) { return "falhou"; }
    if (planoRealizado()) { return "verde"; }
    return "aberto";
  }
  function resumoDaEtapa() {
    if (filaGerandoIdeia()) { return "a fila automatizada está gerando a ideia…"; }
    if (motorMontando()) { return RODANDO_T; }
    if (falhaAtiva()) { return ""; }
    var plano = planoRealizado();
    return plano ? "montada na \"" + plano.nome + "\"" : "";
  }

  function publicar() {
    try {
      if (VIBE.produzir && VIBE.produzir.marcarEtapa) {
        VIBE.produzir.marcarEtapa("ideia",
          { estado: estadoDaEtapa(), resumo: resumoDaEtapa() });
      }
    } catch (e) {}
  }
  // o material desta etapa muda por fora (a região armada na etapa 4, a
  // montagem disparada na estação Montar): a cada publicação da linha a etapa
  // confere a própria foto e só republica quando mudou de verdade — o mesmo
  // anti-laço das etapas 6 e 7.
  function sincronizar(st) {
    if (_sincronizando) { return; }
    var meu = ((st || {}).etapas || {}).ideia || {};
    if (str(meu.estado) === estadoDaEtapa() && str(meu.resumo) === resumoDaEtapa()) {
      return;
    }
    _sincronizando = true;
    try { publicar(); } finally { _sincronizando = false; }
  }

  // -------------------------------------------- o vigia do fim da montagem
  // O promise da porta resolve na ENTREGA do job (registrarPesado) — não no
  // fim. O fim REAL é mont.montando zerando no finally do motor, e ele
  // precisa PUBLICAR verde/falhou na linha sem gesto nenhum. Dois canais:
  //   1. as notícias do VIBE.estado (est.acao/est.falhar saem no fim — mas
  //      ANTES do finally zerar a flag: por isso todo cheque é ADIADO);
  //   2. um vigia leve de 1,5s (o relógio-padrão das etapas 1 e 3) pros fins
  //      que não soltam notícia (cancelamento no meio).
  function pararVigia() {
    if (_vigia && typeof clearInterval === "function") { clearInterval(_vigia); }
    _vigia = null;
  }
  function conferirFimDaMontagem() {
    if (!_vigiando) { return; }
    if (motorMontando()) { return; }
    _vigiando = false;
    pararVigia();
    publicar();
  }
  function aoNoticiaDoMotor() {
    if (!_vigiando) { return; }
    setTimeout(conferirFimDaMontagem, 0);
  }
  function assinarMotorUmaVez() {
    if (_estAssinado) { return; }
    try {
      if (VIBE.estado && VIBE.estado.assinar) {
        VIBE.estado.assinar(aoNoticiaDoMotor);
        _estAssinado = true;
      }
    } catch (e) {}
  }
  function vigiarMontagem() {
    assinarMotorUmaVez();
    _vigiando = true;
    // o mesmo guarda do relógio da etapa 1 (produzir-brutos.js:309-311):
    // sem setInterval no ambiente, ficam as notícias do est + cheques adiados
    if (_vigia || typeof setInterval !== "function") { return; }
    _vigia = setInterval(conferirFimDaMontagem, 1500);
    try { if (_vigia && _vigia.unref) { _vigia.unref(); } } catch (e) {}
  }
  // a entrega do job NÃO é o fim — mas uma recusa de pré-voo já zerou a flag
  // no finally do motor antes de o promise resolver: o cheque adiado devolve
  // o checklist na hora; a montagem viva segue com o vigia + as notícias.
  function aoEntregarJob() {
    setTimeout(conferirFimDaMontagem, 0);
  }

  // ------------------------------------------------------------- ações
  function hostMontagem() {
    if (!_hostMontagem) { _hostMontagem = el("div", "pzi-mont-host"); }
    return _hostMontagem;
  }
  // a lista de onde sai a escolha é a MESMA do checklist: as camadas da
  // origem que o motor vai usar
  function camadasParaMontar() {
    var st = linha(), mem = memoria();
    return camadasDaOrigem(camadasDoAlvoAtual(st, mem),
      origemDaMontagem(st, mem, regiaoArmada(mem)));
  }
  function camadaParaMontar() {
    var camadas = camadasParaMontar();
    if (!camadas.length) { return ""; }
    if (camadas.length === 1) { return str(camadas[0].id); }
    if (estado.camadaEscolhida) {
      for (var i = 0; i < camadas.length; i++) {
        if (str(camadas[i].id) === estado.camadaEscolhida) { return estado.camadaEscolhida; }
      }
    }
    return str(camadas[0].id);
  }
  // O CTA. UMA porta (VIBE.montagemUI.gerarIdeia = o motor de sempre, com os
  // ~20 gates dentro); «rodando» é derivado da flag síncrona do motor e o
  // vigia publica o fim — a etapa nunca inventa um fim por conta própria.
  //
  // WP5b: «porta» é o hook OPCIONAL do anfitrião (corpo(sit, st, {gerar})).
  // Quando vem, ela recebe o MESMO opts e devolve o mesmo promise — é a
  // Livre traduzindo a pool do topo em fonte do Diretor antes de chamar a
  // porta única. Sem hook (ou quando o argumento é o Event do clique, que
  // não é function) nada muda: vai direto pro motor, como sempre.
  // WP5f: extra são os gestos do balanço ({completarCom: [...]} ou
  // {resumir: true}); o consentimento P12 do checklist vira repetir.
  function gerar(porta, extra) {
    if (motorMontando()) { return dados(); }
    estado.erro = "";
    if (!VIBE.montagemUI || typeof VIBE.montagemUI.gerarIdeia !== "function") {
      estado.erro = ERRO_PORTA;
      publicar();
      return dados();
    }
    var host = hostMontagem();
    host.innerHTML = "";
    var opts = { host: host };
    var camadaId = camadaParaMontar();
    if (camadaId) { opts.camadaId = camadaId; }
    if (estado.consentiuRepetir) { opts.repetir = true; }
    if (extra && Array.isArray(extra.completarCom) && extra.completarCom.length) {
      opts.completarCom = extra.completarCom.slice();
    }
    if (extra && extra.resumir === true) { opts.resumir = true; }
    var saida;
    try {
      saida = (typeof porta === "function") ? porta(opts) : VIBE.montagemUI.gerarIdeia(opts);
    }
    catch (e) {
      estado.erro = str(e && e.message) || ERRO_PORTA;
      publicar();
      return dados();
    }
    // mont.montando já ligou SÍNCRONO na entrada do motor: publicar aqui já
    // marca «rodando» de verdade, lendo a fonte real
    vigiarMontagem();
    publicar();
    Promise.resolve(saida).then(aoEntregarJob, aoEntregarJob);
    return dados();
  }
  function consentirRepetir() {
    estado.consentiuRepetir = true;
    publicar();
    return dados();
  }
  function escolherGrade(camadaId) {
    estado.camadaEscolhida = str(camadaId);
    publicar();
    return dados();
  }
  // os consertos de 1 clique: outra etapa da MESMA linha (R13), a releitura,
  // ou — F4.8b — abrir a dobra onde o conserto mora (Acabamento/Observações)
  function agir(acao) {
    try {
      if (acao === "brutos") { return VIBE.produzir.abrirEtapa("brutos"); }
      if (acao === "musica") { return VIBE.produzir.abrirEtapa("musica"); }
      if (acao === "decup") { return VIBE.produzir.abrirEtapa("decup"); }
      if (acao === "fala") { return VIBE.produzir.abrirEtapa("fala"); }
      if (acao === "ler") {
        return VIBE.produzir.lerSequencia("conferir a sequência da ideia");
      }
    } catch (e) { return null; }
    if (acao === "desarmar") { return desarmarRegiao(); }
    if (acao === "consentir") { return consentirRepetir(); }
    if (acao === "acabamento" || acao === "observacoes") {
      estado.dobras[acao] = true;
      publicar();
      return dados();
    }
    return null;
  }

  // ---------------------------------------------------------------- tela
  function el(tag, classe, conteudo) {
    var e = document.createElement(tag);
    if (classe) { e.className = classe; }
    if (conteudo != null) { e.textContent = String(conteudo); }
    return e;
  }
  function protegido(fn) {
    return function () {
      try {
        var p = fn();
        if (p && p["catch"]) { p["catch"](function () {}); }
      } catch (e) {}
    };
  }
  function botao(rotulo, classe, aoClicar) {
    var b = el("button", classe, rotulo);
    b.type = "button";
    b.addEventListener("click", protegido(aoClicar));
    return b;
  }
  function caixaMarcada(rotulo, marcado, aoMudar) {
    var linha = el("label", "pzi-chk");
    var cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = marcado === true;
    cb.addEventListener("change", function () {
      try { aoMudar(cb.checked === true); } catch (e) {}
    });
    linha.appendChild(cb);
    linha.appendChild(el("span", "pzi-chk-t", rotulo));
    return linha;
  }

  // o eco R7: a etapa só ECOA a região (quem a lê e respeita é o motor,
  // fluxo.js:9613/:9619); o ✕ é o único desarme.
  function pintarEco(raiz, regiao) {
    var chip = el("div", "pzi-regiao");
    chip.appendChild(el("span", "pzi-regiao-t", ECO_PREFIXO +
      (str(regiao.nome) || ECO_SEM_NOME) + " · " +
      fmtMinSeg(regiao.inicio) + "→" + fmtMinSeg(regiao.fim)));
    chip.appendChild(botao(DESARMAR, "pzi-mini", desarmarRegiao));
    raiz.appendChild(chip);
  }

  var MARCA_DO_TIPO = { ok: "✓", falta: "⚠", aviso: "⚠", info: "·", toggle: "⚠" };
  function pintarChecklist(raiz, itens) {
    var lista = el("div", "pzi-lista"), i;
    for (i = 0; i < itens.length; i++) {
      (function (item) {
        var li = el("div", "pzi-item pzi-item-" + item.tipo);
        li.appendChild(el("span", "pzi-marca", MARCA_DO_TIPO[item.tipo] || "·"));
        li.appendChild(el("span", "pzi-item-t", item.texto));
        if (item.conserto) {
          li.appendChild(botao(item.conserto.rotulo, "pzi-mini", function () {
            return agir(item.conserto.acao);
          }));
        }
        lista.appendChild(li);
      })(itens[i]);
    }
    raiz.appendChild(lista);
  }

  function pintarSelectDeGrade(raiz, camadas) {
    if (camadas.length < 2) { return; }
    var caixa = el("div", "pzi-sel");
    caixa.appendChild(el("span", "pzi-sel-t", ROTULO_GRADE));
    var select = el("select", "pzi-sel-campo");
    for (var i = 0; i < camadas.length; i++) {
      var opcao = el("option", "", str(camadas[i].nome || camadas[i].id));
      opcao.value = str(camadas[i].id);
      select.appendChild(opcao);
    }
    select.value = camadaParaMontar();
    select.addEventListener("change", function () {
      escolherGrade(select.value);
    });
    caixa.appendChild(select);
    raiz.appendChild(caixa);
  }

  // os chips de assuntos: uma superfície própria, acima das dobras — o
  // clique preenche o pedido nas Observações (o poder do chat sem digitar)
  function pintarAssuntos(raiz) {
    var lista = assuntosAprovados();
    var caixa = el("div", "pzi-assuntos"), i;
    caixa.appendChild(el("span", "pzi-assuntos-t", ASSUNTOS_T));
    for (i = 0; i < lista.length; i++) {
      (function (assunto) {
        caixa.appendChild(botao(assunto.nome + " ×" + assunto.n, "pzi-chip",
          function () { return usarAssunto(assunto.nome); }));
      })(lista[i]);
    }
    caixa.appendChild(botao(CHIP_GERAL, "pzi-chip", function () {
      return usarAssunto("");
    }));
    raiz.appendChild(caixa);
  }

  // a moldura das dobras (fechadas por padrão; o recolher da casca as fecha)
  function pintarDobra(raiz, chave, rotulo, nota, pintarMiolo) {
    var caixa = el("div", "pzi-dobra");
    var cab = botao(rotulo, "pzi-dobra-cab", function () {
      estado.dobras[chave] = estado.dobras[chave] !== true;
      publicar();
    });
    cab.setAttribute("aria-expanded", estado.dobras[chave] === true ? "true" : "false");
    caixa.appendChild(cab);
    if (nota) { caixa.appendChild(el("small", "pzi-dobra-nota", nota)); }
    if (estado.dobras[chave] === true) {
      var miolo = el("div", "pzi-dobra-corpo");
      pintarMiolo(miolo);
      caixa.appendChild(miolo);
    }
    raiz.appendChild(caixa);
  }

  // Acabamento ▾ — cada mexida grava a chave durável e avisa a estação
  function pintarAcabamento(miolo) {
    var fx = efeitosAtuais(memoria());
    miolo.appendChild(caixaMarcada(FX_LIGAR, fx.ligado, function (v) {
      var novo = efeitosAtuais(memoria());
      novo.ligado = v;
      gravarEfeitos(novo);
    }));
    if (fx.ligado) {
      if (!fx.permitidos.length) {
        miolo.appendChild(el("small", "pzi-erro", FX_SEM_FAMILIA));
      }
      var fams = familiasDoMotor(), i;
      for (i = 0; i < fams.length; i++) {
        (function (fam) {
          miolo.appendChild(caixaMarcada(str(fam.nome),
            fx.permitidos.indexOf(str(fam.id)) >= 0, function (v) {
              var novo = efeitosAtuais(memoria());
              var pos = novo.permitidos.indexOf(str(fam.id));
              if (v && pos < 0) { novo.permitidos.push(str(fam.id)); }
              if (!v && pos >= 0) { novo.permitidos.splice(pos, 1); }
              gravarEfeitos(novo);
            }));
        })(fams[i]);
      }
    }
    miolo.appendChild(caixaMarcada(FX_CORRECAO, fx.correcao, function (v) {
      var novo = efeitosAtuais(memoria());
      novo.correcao = v;
      gravarEfeitos(novo);
    }));
    miolo.appendChild(caixaMarcada(FX_GRADING, fx.grading, function (v) {
      var novo = efeitosAtuais(memoria());
      novo.grading = v;
      gravarEfeitos(novo);
    }));
  }

  // Observações ▾ — o chat rebaixado; NUNCA bloqueia nada
  function pintarObservacoes(miolo) {
    var pedido = leituraDoPedido();
    var campo = el("textarea", "pzi-obs-campo");
    campo.value = pedido.texto;
    campo.setAttribute("rows", "3");
    campo.setAttribute("placeholder", OBS_DICA);
    campo.addEventListener("change", function () { gravarPedido(campo.value); });
    miolo.appendChild(campo);
    var entender = botao(estado.entendendo ? OBS_ENTENDENDO : OBS_ENTENDER,
      "pzi-mini", entenderPedido);
    if (estado.entendendo) {
      entender.disabled = true;
      entender.setAttribute("aria-disabled", "true");
    }
    miolo.appendChild(entender);
    pintarRespostaDoPedido(miolo, pedido);
  }
  function pintarRespostaDoPedido(miolo, pedido) {
    // o selo lê o DURÁVEL (draft.confirmedInterpretation) — a mesma fonte do
    // item «pedido entendido» do checklist
    if (pedido.texto && pedido.confirmado) {
      miolo.appendChild(el("div", "pzi-selo", OBS_CONFIRMADA));
    }
    var ent = estado.entendido;
    var r = ent && ent.resultado;
    if (!r || ent.pedido !== pedido.texto) { return; }   // resposta de OUTRO texto
    if (r.grupo === "entendi" && r.receita) {
      var caixa = el("div", "pzi-obs-resp");
      caixa.appendChild(el("b", "pzi-obs-t", OBS_ENTENDI));
      var linhas = resumoDaReceita(r.receita, ent.selecionados), i;
      for (i = 0; i < linhas.length; i++) {
        caixa.appendChild(el("div", "pzi-obs-l", str(linhas[i])));
      }
      if (!pedido.confirmado) {
        caixa.appendChild(botao(OBS_CONFIRMAR, "pzi-mini pzi-confirmar",
          confirmarReceita));
      }
      miolo.appendChild(caixa);
    } else if (r.grupo === "preciso_confirmar") {
      var nomes = [], lista = r.assuntos || [], j;
      for (j = 0; j < lista.length; j++) {
        nomes.push(str(lista[j] && lista[j].nome || "assunto") + " em " +
          str(lista[j] && lista[j].evento || "evento"));
      }
      miolo.appendChild(el("div", "pzi-obs-resp",
        OBS_DIFERENCIE + (nomes.join("; ") || OBS_QUAL) + "."));
    } else if (r.grupo === "nao_consigo_ainda") {
      miolo.appendChild(el("div", "pzi-obs-resp",
        r.codigo === "efeito_nao_disponivel" ? OBS_SEM_GLOW : OBS_REESCREVA));
    }
  }

  // Outros modos ▾ — o atalho NOMEADO (ação 19): mesmo motor, nunca cópia
  function pintarOutrosModos(miolo) {
    miolo.appendChild(botao(OUTROS_BURST, "pzi-mini pzi-atalho", function () {
      return atalhoNomeadoPraLivre("burst", "Burst");
    }));
  }

  // ------------------------------------------------------ WP5f · o balanço
  function balancoAtual() {
    try {
      if (VIBE.montagemUI && typeof VIBE.montagemUI.ultimoBalanco === "function") {
        return VIBE.montagemUI.ultimoBalanco() || null;
      }
    } catch (e) {}
    return null;
  }
  function pilhasMarcadas() {
    var out = [], i;
    for (i = 0; i < PILHAS_EXTRA.length; i++) {
      if (estado.completarCom[PILHAS_EXTRA[i].id] === true) { out.push(PILHAS_EXTRA[i].id); }
    }
    return out;
  }
  function marcarPilha(id) {
    estado.completarCom[id] = estado.completarCom[id] !== true;
    publicar();
    return dados();
  }
  function pintarBalanco(raiz, porta) {
    var b = balancoAtual();
    if (!b) { return; }
    var vazios = Array.isArray(b.vaos_vazios) ? b.vaos_vazios : [];
    var sobra = Number(b.sobra) || 0;
    var fora = Array.isArray(b.fora) ? b.fora : [];
    if (!vazios.length && !sobra && !fora.length) { return; }
    var caixa = el("div", "pzi-balanco"), i;
    if (vazios.length) {
      caixa.appendChild(el("div", "pzi-bal-t",
        (vazios.length === 1 ? BAL_VAZIO_1 : BAL_VAZIO_N.replace("N", String(vazios.length))) +
        " (nº " + vazios.join(", ") + ")" +
        (vazios.length === 1 ? BAL_VAZIO_EXPLICA : BAL_VAZIOS_EXPLICA)));
      var jaNaPool = (b.fonte && Array.isArray(b.fonte.pilhas)) ? b.fonte.pilhas : [];
      var linha = el("div", "pzi-bal-pilhas");
      for (i = 0; i < PILHAS_EXTRA.length; i++) {
        (function (pilha) {
          if (jaNaPool.indexOf(pilha.id) >= 0) { return; }
          var on = estado.completarCom[pilha.id] === true;
          var bt = botao(pilha.rot, "pzi-mini pzi-pilha" + (on ? " on" : ""), function () {
            return marcarPilha(pilha.id);
          });
          bt.setAttribute("aria-pressed", on ? "true" : "false");
          bt.setAttribute("data-pilha", pilha.id);
          linha.appendChild(bt);
        })(PILHAS_EXTRA[i]);
      }
      caixa.appendChild(linha);
      var marcadas = pilhasMarcadas();
      var completar = botao(BAL_COMPLETAR, "pzi-mini pzi-completar", function () {
        var agora = pilhasMarcadas();
        if (!agora.length) { return null; }
        return gerar(porta, { completarCom: agora });
      });
      if (!marcadas.length) {
        completar.disabled = true;
        completar.setAttribute("aria-disabled", "true");
        completar.title = BAL_COMPLETAR_NOTA;
      }
      caixa.appendChild(completar);
      caixa.appendChild(el("small", "pzi-ap", BAL_COMPLETAR_NOTA));
    }
    if (sobra > 0) {
      caixa.appendChild(el("div", "pzi-bal-t",
        sobra === 1 ? BAL_SOBRA_1 : BAL_SOBRA_N.replace("N", String(sobra))));
      if (b.ordem === "minha") {
        caixa.appendChild(botao(BAL_RESUMIR, "pzi-mini pzi-resumir", function () {
          return gerar(porta, { resumir: true });
        }));
        caixa.appendChild(el("small", "pzi-ap", BAL_RESUMIR_NOTA));
      }
    }
    if (fora.length) {
      caixa.appendChild(el("div", "pzi-bal-t", BAL_FORA + fora.join(", ")));
    }
    raiz.appendChild(caixa);
  }

  function pintarPreVoo(raiz, fontes, porta) {
    if (fontes.regiao && !fontes.regiaoProblema) { pintarEco(raiz, fontes.regiao); }
    var itens = itensPreVoo(fontes);
    pintarChecklist(raiz, itens);
    pintarSelectDeGrade(raiz, fontes.camadas);
    pintarAssuntos(raiz);
    pintarDobra(raiz, "acabamento", ACAB_ROTULO, ACAB_NOTA, pintarAcabamento);
    pintarDobra(raiz, "observacoes", OBS_ROTULO, OBS_NOTA, pintarObservacoes);
    pintarDobra(raiz, "outros", OUTROS_ROTULO, OUTROS_NOTA, pintarOutrosModos);
    var pendente = false;
    for (var i = 0; i < itens.length; i++) {
      if (itens[i].tipo === "toggle") { pendente = true; break; }
    }
    pintarBalanco(raiz, porta);
    // WP5f: o host do progresso/prévia fica ligado ao card em qualquer estado
    // (vazio quando parado) — a prévia nasce DENTRO do card mesmo quando o
    // gesto partiu do balanço (completar / resumir), sem cair no modal.
    raiz.appendChild(hostMontagem());
    var cta = botao(CTA, "pzi-cta", function () {
      if (cta.disabled) { return; }
      return gerar(porta);
    });
    if (pendente) {
      cta.disabled = true;
      cta.setAttribute("aria-disabled", "true");
      cta.title = CTA_TRAVADO;
    }
    raiz.appendChild(cta);
  }

  // a fase «rodando» tem texto próprio: o fxProgresso real mora no host, mas
  // o timer dele se auto-limpa fora do DOM — a etapa não depende da barra.
  function pintarRodando(raiz) {
    var caixa = el("div", "pzi-anda");
    caixa.appendChild(el("div", "pzi-anda-t", RODANDO_T));
    caixa.appendChild(el("small", "pzi-ap", RODANDO_D));
    caixa.appendChild(hostMontagem());
    raiz.appendChild(caixa);
  }

  function pintarFalha(raiz, falha, porta) {
    var caixa = el("div", "pzi-falha");
    caixa.appendChild(el("div", "pzi-falha-t", FALHOU_T));
    if (falha.motivo) { caixa.appendChild(el("small", "pzi-erro", falha.motivo)); }
    caixa.appendChild(botao(TENTAR, "pzi-cta", function () { return gerar(porta); }));
    raiz.appendChild(caixa);
  }

  // pós-criação (R3): o objeto da etapa é a montagem que existe — nunca o
  // checklist em branco. O refinar ▾ (F4.8b) abre os atalhos NOMEADOS pras
  // ferramentas reais da aba Livre — atalho, nunca segunda implementação.
  function pintarPosCriacao(raiz, fontes, plano, porta) {
    if (fontes.regiao && !fontes.regiaoProblema) { pintarEco(raiz, fontes.regiao); }
    var anuncio = el("div", "pzi-anuncio");
    anuncio.appendChild(el("span", "pzi-ok",
      "✓ \"" + plano.nome + "\"" + PRONTO_SUFIXO));
    var acoes = el("div", "pzi-acoes");
    acoes.appendChild(botao(OUTRA, "pzi-cta pzi-cta-curto",
      function () { return gerar(porta); }));
    acoes.appendChild(botao(REGERAR, "pzi-mini", function () { return gerar(porta); }));
    var refinar = botao(REFINAR, "pzi-mini", function () {
      estado.dobras.refinar = estado.dobras.refinar !== true;
      publicar();
    });
    refinar.setAttribute("aria-expanded",
      estado.dobras.refinar === true ? "true" : "false");
    acoes.appendChild(refinar);
    anuncio.appendChild(acoes);
    if (estado.dobras.refinar === true) {
      var menu = el("div", "pzi-refinar");
      menu.appendChild(botao(REFINO_BURACOS, "pzi-mini pzi-atalho", function () {
        return atalhoNomeadoPraLivre("tapaburaco", "Tapa-buraco");
      }));
      menu.appendChild(botao(REFINO_BATIDA, "pzi-mini pzi-atalho", function () {
        return atalhoNomeadoPraLivre("colabatida", "Colar cortes na batida");
      }));
      menu.appendChild(botao(REFINO_AUDIO, "pzi-mini pzi-atalho", function () {
        return atalhoNomeadoPraLivre("tratamentoaudio", "Tratar fala + música");
      }));
      anuncio.appendChild(menu);
    }
    raiz.appendChild(anuncio);
    pintarBalanco(raiz, porta);
    raiz.appendChild(hostMontagem());   // WP5f: idem — ver pintarPreVoo
  }

  // O corpo da etapa. Quem chama é a casca (produzir-ui.js) ou o anfitrião
  // que hospeda este card (a Livre, wp5a); a foto é derivada na hora — o
  // corpo nunca guarda um segundo estado.
  // opts.gerar (WP5b) é o hook OPCIONAL: quando vem, os botões que disparam
  // a montagem passam por ele. Ele NÃO fica guardado em lugar nenhum — vive
  // só nos closures desta pintura, então uma pintura sem opts volta a ser a
  // de sempre, sem estado velho grudado.
  function corpo(sit, st, opts) {
    injetarCss();
    var porta = (opts && typeof opts.gerar === "function") ? opts.gerar : null;
    var raiz = el("div", "pzi");
    if (estado.erro) { raiz.appendChild(el("div", "pzi-erro", estado.erro)); }
    if (motorMontando()) { vigiarMontagem(); pintarRodando(raiz); return raiz; }
    var falha = falhaAtiva();
    if (falha) { pintarFalha(raiz, falha, porta); return raiz; }
    var fontes = fontesAtuais();
    var plano = planoRealizado();
    if (plano) { pintarPosCriacao(raiz, fontes, plano, porta); return raiz; }
    pintarPreVoo(raiz, fontes, porta);
    return raiz;
  }

  function injetarCss() {
    if (!document.getElementById || document.getElementById("pzi-css")) { return; }
    var s = document.createElement("style");
    s.id = "pzi-css";
    s.textContent = [
      ".pzi-regiao{display:flex;align-items:center;gap:7px;padding:6px 9px;",
      "  margin:0 0 7px;border-radius:var(--raio);border:1px solid rgba(var(--rgb-vio),.55);",
      "  background:rgba(var(--rgb-vio),.08);}",
      ".pzi-regiao-t{flex:1;min-width:0;color:var(--txt);font-size:10.5px;line-height:1.4;}",
      ".pzi-lista{display:flex;flex-direction:column;gap:4px;}",
      ".pzi-item{display:flex;align-items:baseline;gap:6px;padding:3px 2px;",
      "  color:var(--txt);font-size:10.5px;line-height:1.45;}",
      ".pzi-marca{flex:none;width:12px;text-align:center;}",
      ".pzi-item-ok .pzi-marca{color:var(--cor-tea);}",
      ".pzi-item-falta .pzi-marca,.pzi-item-toggle .pzi-marca,",
      ".pzi-item-aviso .pzi-marca{color:var(--cor-lar2);}",
      ".pzi-item-info{color:var(--mut);}",
      ".pzi-item-t{flex:1;min-width:0;}",
      ".pzi-sel{display:flex;align-items:center;gap:7px;margin-top:7px;}",
      ".pzi-sel-t{color:var(--mut);font-size:10.5px;}",
      ".pzi-sel-campo{flex:1;min-width:0;font:inherit;font-size:10.5px;",
      "  background:var(--bg2);color:var(--txt);border:1px solid var(--linha2);",
      "  border-radius:var(--raio-sm);padding:3px 6px;}",
      ".pzi-balanco{margin:8px 0;padding:7px 9px;border-radius:var(--raio);",
      "  border:1px solid rgba(var(--rgb-lar),.55);background:rgba(var(--rgb-lar),.07);}",
      ".pzi-bal-t{color:var(--txt);font-size:10.5px;line-height:1.45;margin:2px 0;}",
      ".pzi-bal-pilhas{display:flex;flex-wrap:wrap;gap:5px;margin:4px 0;}",
      ".pzi-pilha.on{border-color:var(--cor-tea);color:var(--cor-tea2);background:rgba(var(--rgb-tea),.12);}",
      ".pzi-completar[disabled]{opacity:.55;cursor:not-allowed;}",
      ".pzi-cta{display:block;width:100%;margin-top:8px;padding:7px 9px;font:inherit;",
      "  font-size:11px;cursor:pointer;border-radius:var(--raio-sm);text-align:center;",
      "  border:1px solid rgba(var(--rgb-lar),.6);background:rgba(var(--rgb-lar),.12);",
      "  color:var(--txt-tit);}",
      ".pzi-cta:hover{border-color:rgba(var(--rgb-lar),.9);}",
      ".pzi-cta[disabled]{opacity:.55;cursor:default;}",
      ".pzi-cta-curto{width:auto;flex:1;margin-top:0;}",
      ".pzi-mini{flex:none;border:1px solid var(--linha2);background:var(--bg2);",
      "  color:var(--txt);border-radius:var(--raio-sm);padding:3px 8px;font:inherit;",
      "  font-size:10px;cursor:pointer;}",
      ".pzi-mini:hover{border-color:var(--mut);color:var(--txt-tit);}",
      ".pzi-mini[disabled]{opacity:.55;cursor:default;}",
      ".pzi-anda,.pzi-anuncio,.pzi-falha{padding:8px 9px;border-radius:var(--raio);",
      "  background:var(--bg-card);border:1px solid var(--linha2);}",
      ".pzi-anuncio{border-color:rgba(var(--rgb-tea),.35);}",
      ".pzi-ok{color:var(--txt-tit);font-size:11.5px;font-weight:700;}",
      ".pzi-anda-t{color:var(--txt-tit);font-size:11.5px;font-weight:700;}",
      ".pzi-falha-t{color:#ff9c8a;font-size:11.5px;font-weight:700;}",
      ".pzi-erro{display:block;color:var(--cor-lar2);font-size:10.5px;",
      "  line-height:1.45;margin:3px 0;}",
      ".pzi-ap{display:block;color:var(--mut);font-size:10.5px;line-height:1.45;",
      "  margin-top:3px;}",
      ".pzi-acoes{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:7px;}",
      ".pzi-mont-host{margin-top:7px;}",
      ".pzi-assuntos{display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin-top:8px;}",
      ".pzi-assuntos-t{color:var(--mut);font-size:10.5px;}",
      ".pzi-chip{flex:none;border:1px solid rgba(var(--rgb-vio),.5);",
      "  background:rgba(var(--rgb-vio),.08);color:var(--txt);cursor:pointer;",
      "  border-radius:999px;padding:2px 9px;font:inherit;font-size:10px;}",
      ".pzi-chip:hover{border-color:rgba(var(--rgb-vio),.9);color:var(--txt-tit);}",
      ".pzi-dobra{margin-top:7px;padding:6px 8px;border-radius:var(--raio);",
      "  border:1px solid var(--linha2);background:var(--bg-card);}",
      ".pzi-dobra-cab{display:block;width:100%;text-align:left;font:inherit;",
      "  font-size:10.5px;font-weight:700;color:var(--txt-tit);background:none;",
      "  border:none;padding:1px 0;cursor:pointer;}",
      ".pzi-dobra-nota{display:block;color:var(--mut);font-size:10px;line-height:1.4;}",
      ".pzi-dobra-corpo{display:flex;flex-direction:column;gap:5px;margin-top:6px;}",
      ".pzi-chk{display:flex;align-items:center;gap:6px;color:var(--txt);",
      "  font-size:10.5px;cursor:pointer;}",
      ".pzi-chk-t{flex:1;min-width:0;}",
      ".pzi-obs-campo{width:100%;min-height:44px;font:inherit;font-size:10.5px;",
      "  background:var(--bg2);color:var(--txt);border:1px solid var(--linha2);",
      "  border-radius:var(--raio-sm);padding:4px 6px;resize:vertical;}",
      ".pzi-obs-resp{display:flex;flex-direction:column;gap:3px;padding:6px 8px;",
      "  border-radius:var(--raio-sm);border:1px solid var(--linha2);",
      "  background:var(--bg2);color:var(--txt);font-size:10.5px;line-height:1.45;}",
      ".pzi-obs-t{color:var(--txt-tit);}",
      ".pzi-selo{color:var(--cor-tea);font-size:10.5px;line-height:1.45;}",
      ".pzi-confirmar{align-self:flex-start;border-color:rgba(var(--rgb-lar),.6);}",
      ".pzi-refinar{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px;}",
      ".pzi-atalho{text-align:left;}"
    ].join("");
    if (document.head && document.head.appendChild) { document.head.appendChild(s); }
  }

  // ------------------------------------------------------------- ações da casca
  function iniciar() {
    if (_iniciado) { return dados(); }
    _iniciado = true;
    try {
      if (VIBE.produzir && VIBE.produzir.assinar) {
        _largar = VIBE.produzir.assinar(sincronizar);
      }
    } catch (e) { _largar = null; }
    // reabrir a aba no MEIO de uma montagem: a fase «rodando» repinta na hora
    // (a fonte é o motor) e o vigia volta a esperar o fim pra publicar
    if (motorMontando()) { vigiarMontagem(); }
    publicar();
    return dados();
  }
  // O aviso da casca quando a etapa deixa de ser a aberta: fecha as dobras
  // abertas (Acabamento/Observações/Outros modos e o refinar ▾) — e a região
  // NUNCA se autolimpa aqui: desarmar é só o ✕ (R7). A resposta da CLI do
  // pedido fica (é da sessão, como d.textoResultado na estação).
  function recolher() {
    estado.erro = "";
    estado.dobras = { acabamento: false, observacoes: false,
      outros: false, refinar: false };
  }
  // Sair da aba solta a assinatura da linha, mata o relógio do vigia (o
  // relógio-padrão morre com a aba) e zera a sessão. A montagem em curso NÃO
  // é cancelada: o processo é do fluxo e sobrevive à aba — quem reabrir lê a
  // flag do motor, repinta «rodando» e o vigia volta a esperar o fim.
  function parar() {
    if (typeof _largar === "function") {
      try { _largar(); } catch (e) {}
    }
    _largar = null;
    pararVigia();
    _vigiando = false;
    _hostMontagem = null;
    _grades = {};
    _gradesLendo = {};
    estado = estadoInicial();
    _iniciado = false;
  }

  // O plugue da casca (o mesmo das fatias F4.x), por etapa.id — "ideia"
  // (produzir.js:43). O recolher é o hook opcional da casca.
  VIBE.produzirEtapas = VIBE.produzirEtapas || {};
  VIBE.produzirEtapas.ideia = {
    iniciar: iniciar, corpo: corpo, recolher: recolher, parar: parar
  };

  VIBE.produzirIdeia = {
    dados: dados,
    iniciar: iniciar,
    recolher: recolher,
    parar: parar,
    situacao: estadoDaEtapa,
    resumo: resumoDaEtapa,
    itensPreVoo: itensPreVoo,
    gerar: gerar,
    desarmarRegiao: desarmarRegiao,
    consentirRepetir: consentirRepetir,
    marcarPilha: marcarPilha,
    PILHAS_EXTRA: PILHAS_EXTRA,
    escolherGrade: escolherGrade,
    gravarPedido: gravarPedido,
    entenderPedido: entenderPedido,
    confirmarReceita: confirmarReceita,
    usarAssunto: usarAssunto,
    corpo: corpo
  };
})();
