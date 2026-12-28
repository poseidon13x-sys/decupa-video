/* DECUPA.VIDEO v4 — produzir-estilo.js
   Etapa 5 «Estilo» da aba «Produzir»: a receita do corte. Quatro cards com
   PROVA na própria música do editor (cada card pulsa no BPM medido), o dial de
   ousadia com o rótulo real do motor e a dobra «⚙ Eu ajusto tudo (modo régua)».

   Spec: docs/ux-produzir/SPEC-PRODUZIR.md §2.5, §3.1 (os estados), §4.2 (o que
   a etapa lê e escreve) e R2/R3/R13. Copy e interação vêm do protótipo
   ratificado pelo dono (GATE F2, docs/ux-produzir/prototipo/js/etapas.js, bloco
   «5 ESTILO») e do PRD §5.

   FATIA F4.5 — a etapa mais leve da linha: ela não tem tela profunda nenhuma
   (decisão 21 — «Eu ajusto tudo» já é o manual dela) e não guarda estado em
   disco. Tudo o que ela decide mora na memória do Diretor, que já existe.

   Quatro regras que este módulo carrega:
     - R2: a etapa NÃO pergunta. Os 4 cards são EXATAMENTE a whitelist do motor
       (VIBE.montagemUI.cerebroReceitaValida): cada id passa pela porta real
       antes de virar card, então um 5º id não entra nem por engano. O 5º id da
       lista do Diretor (o do vídeo corporativo) não é card — ele virou o papel
       «Espinha» da Fala (fluxo.js:5736-5737);
     - a prova é a música DELE: a duração do pulso é 60/bpm segundos, com o BPM
       da grade ativa — a mesma grade da etapa 4 (VIBE.produzirMusica.
       gradePrincipal). Sem batida lida, card estático e a verdade escrita. A
       etapa não tem um segundo caminho pra descobrir batida;
     - a escolha NÃO ganha memória nova. Ela é gravada nos MESMOS dois lugares
       que o fluxo.js grava em persistirCriativoDe (fluxo.js:5835-5845): a
       entidade «recipe» do projeto (project-store) e o mem.diretorCriativo
       legado. A leitura respeita a MESMA precedência de diretorConfigAtual
       (fluxo.js:6009-6021): a entidade do projeto primeiro, o legado depois —
       ler ao contrário faria a etapa mostrar um estilo que o Diretor ignora;
     - R13: nada aqui navega, nada troca de modo, nada abre outra aba.

   Portas reusadas (zero motor novo nesta fatia):
     VIBE.montagemUI.cerebroReceitaValida  → a whitelist das receitas
     VIBE.diretorCriativoUI.rotuloOusadia  → «segura/equilibrada/mais ousada»
     VIBE.diretorCriativoUI.normalizarOusadia → a faixa 0..1 do motor
     VIBE.produzirMusica.gradePrincipal    → a grade (e o BPM) da música ativa
     VIBE.projectStore.lerProjeto / salvarRascunhoDiretor
     VIBE.ponte.lerMemoria / salvarMemoria

   O que esta fatia NÃO entrega, e por isso está escrito na tela em vez de
   fingido: a prévia sticky do topo ainda não reage ao estilo. Ela é montada
   uma vez com dados fixos (produzir-ui.js::dadosDaPrevia, recipeKey "regras")
   e não há porta pra alimentá-la de fora; e a simulação (previa.js::
   simularReceita) nem lê ousadia. Enquanto for assim, a etapa diz isso. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  // Os 4 cards. Nome e apoio são o copy do protótipo ratificado; o id é o do
  // motor. As barras são o desenho do pulso (protótipo) — quem dá o ritmo é o
  // BPM medido, nunca este array.
  var RECEITAS = [
    { id: "festa_eletronica", nome: "Festa eletrônica",
      apoio: "frenético · rajadas no fill", barras: [18, 8, 21, 10, 16] },
    { id: "formatura", nome: "Formatura",
      apoio: "solene · deixa durar", barras: [14, 15, 13] },
    { id: "emocional", nome: "Emocional",
      apoio: "respira entre momentos", barras: [11, 16, 9] },
    { id: "nicho", nome: "Padrão do mercado",
      apoio: "afters e festas · genérico", barras: [13, 13, 14] }
  ];

  var NOTA_SEM_BPM = "a prova pulsa quando a música tiver batida lida — " +
    "a batida é lida na etapa 4.";
  var NOTA_CLIQUE = "clicar escolhe o estilo do corte — nada é montado agora.";
  var APOIO_OUSADIA = "Ousadia — segura fica na grade; ousada arrisca síncope e câmera lenta";
  var NOTA_PREVIA = "A prévia aqui de cima ainda não reage ao estilo nem à ousadia — " +
    "por enquanto a prova é o pulso dos cards.";
  var ROTULO_REGUA = "⚙ Eu ajusto tudo (modo régua)";
  var NOTA_REGUA = "narrativa · cortes por minuto · onde cortar no take · ritmo";
  var REGUA_SOB_RECEITA = "Com um estilo escolhido, a receita manda na " +
    "narrativa, nos cortes por minuto e em onde cortar.";
  var ROTULO_TIRAR = "tirar o estilo e ajustar na mão";
  var NOTA_NA_REGUA = "Você está na régua: eu corto pelas suas medidas. " +
    "Clicar num card lá em cima devolve o estilo.";
  var ERRO_PROJETO = "Não consegui guardar o estilo no projeto: confira se o " +
    "projeto está salvo.";
  // WP5f (F1/F9) — as três ordens do material, coisas DIFERENTES (decisão do
  // dono, 26/08): a receita decide · a hora de gravação do original · a ordem
  // em que os clipes estão na timeline (só existe com a seleção como fonte).
  var ORDENS = [
    { id: "ia", rot: "A IA decide" },
    { id: "cronologica", rot: "Cronológica — pela hora de gravação" },
    { id: "minha", rot: "A minha — a ordem da timeline" }
  ];
  var ROTULO_ORDEM = "Ordem do material";
  var NOTA_ORDEM = "A ordem cronológica não anula a receita: ela restringe somente a " +
    "ordem dos takes. Estilo, escolha de imagens, fala e acabamento continuam valendo. " +
    "Sem hora de gravação, a cronológica usa a ordem dos arquivos e avisa.";
  var NOTA_MINHA_DESLIGADA = "«A minha» só existe quando a fonte é a sua seleção na timeline.";
  var RESUMO_ORDEM = { cronologica: " · ordem cronológica", minha: " · na minha ordem" };

  // As opções são as do Diretor de hoje, verbatim (fluxo.js:9134-9172): esta
  // dobra é a MESMA régua, não uma segunda com outras palavras.
  var OPCOES_NARRATIVA = [
    { v: "arco", t: "Arco — abre no lugar, sobe pro clímax, fecha calmo" },
    { v: "capitulos", t: "Capítulos — blocos por assunto (tour do evento)" },
    { v: "cronologia", t: "Cronologia — ordem em que foi gravado" },
    { v: "livre", t: "Livre — a IA decide a ordem e os textos" }
  ];
  var OPCOES_CPM = [
    { v: "25", t: "25 · bem calmo" },
    { v: "35", t: "35 · respira" },
    { v: "41", t: "41 · padrão (medido do editor)" },
    { v: "55", t: "55 · acelerado" },
    { v: "70", t: "70 · frenético" }
  ];
  var OPCOES_CORTE = [
    { v: "", t: "Automático — pico do movimento quando der (padrão)" },
    { v: "inicio", t: "Início — a ação aparece desde o começo" },
    { v: "meio", t: "Meio — centrado no take" },
    { v: "fim", t: "Fim — o corte fecha onde a ação termina" }
  ];
  var OPCOES_RITMO = [
    { v: "calmo", t: "Calmo" },
    { v: "padrao", t: "Padrão" },
    { v: "intenso", t: "Intenso" }
  ];

  // ---------------------------------------------------------------- atalhos
  function str(v) { return v == null ? "" : String(v); }
  function ponte() { return VIBE.ponte || null; }
  function copia(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }

  // ---------------------------------------------------------------- estado
  // Estado curto de propósito: o gesto do editor na dobra, o registro de que
  // ele RESPONDEU esta etapa pela régua e o último erro de gravação. A escolha
  // em si mora na memória do Diretor — duas cópias dela seria a etapa
  // mostrando um estilo e o motor montando outro.
  function estadoInicial() {
    return { reguaGesto: "", reguaAjustada: false, erro: "" };
  }
  var estado = estadoInicial();
  var _iniciado = false;
  function dados() { return copia(estado); }

  function publicar() {
    try {
      if (VIBE.produzir && VIBE.produzir.marcarEtapa) {
        VIBE.produzir.marcarEtapa("estilo",
          { estado: estadoDaEtapa(), resumo: resumoDaEtapa() });
      }
    } catch (e) {}
  }

  // ------------------------------------------------------------- as portas
  function receitaValida(id) {
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.cerebroReceitaValida) {
        return str(VIBE.montagemUI.cerebroReceitaValida(id));
      }
    } catch (e) {}
    return "";
  }
  function normalizarOusadia(v) {
    try {
      if (VIBE.diretorCriativoUI && VIBE.diretorCriativoUI.normalizarOusadia) {
        return Number(VIBE.diretorCriativoUI.normalizarOusadia(v));
      }
    } catch (e) {}
    var n = Number(v);
    return isFinite(n) ? n : 0;
  }
  // Os três rótulos são do motor (fluxo.js::rotuloOusadia). Reescrevê-los aqui
  // criaria uma segunda régua de palavras que envelheceria sozinha.
  function rotuloOusadia(v) {
    var valor = v === undefined ? escolhida().ousadia : v;
    try {
      if (VIBE.diretorCriativoUI && VIBE.diretorCriativoUI.rotuloOusadia) {
        return str(VIBE.diretorCriativoUI.rotuloOusadia(valor));
      }
    } catch (e) {}
    return "";
  }
  function memoria() {
    try {
      var p = ponte();
      return (p && p.lerMemoria ? p.lerMemoria() : null) || {};
    } catch (e) { return {}; }
  }
  // A sequência da vez é a que a própria linha já fotografou no chip do topo
  // (§2.0) — o mesmo caminho da etapa 4, nunca uma segunda leitura do host.
  function contextoDaLinha() {
    try {
      if (VIBE.produzir && VIBE.produzir.dados) {
        var ctx = VIBE.produzir.dados().contexto;
        if (ctx && str(ctx.sequenceID)) {
          return { sequenceID: str(ctx.sequenceID), nome: str(ctx.nome || ctx.sequenceName) };
        }
      }
    } catch (e) {}
    return null;
  }
  // A estação Montar fotografa a config do Diretor UMA vez e vive dessa RAM.
  // Toda escrita daqui avisa pra ela esquecer a foto: senão a próxima gravação
  // feita por ela (aplicar uma grade na etapa 4 chega em guardarOrigemDiretor)
  // regravaria o pedido inteiro com os valores velhos e desfaria isto aqui em
  // silêncio.
  function esquecerConfigDoDiretor() {
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.esquecerConfigDiretor) {
        VIBE.montagemUI.esquecerConfigDiretor();
      }
    } catch (e) {}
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
  // A entidade «recipe» apontada pelo pedido ativo — é ela que o Diretor lê
  // ANTES do legado (fluxo.js:6009-6021).
  function receitaDoProjeto() {
    var p = projeto(), draft = pedidoAtivo();
    if (!p || !draft || !draft.recipeId || !p.recipes || !p.recipes.byId) { return null; }
    return p.recipes.byId[draft.recipeId] || null;
  }

  // ------------------------------------------------------- ler (a mesma ordem)
  function escolhida() {
    var doProjeto = receitaDoProjeto();
    if (doProjeto) {
      var ordemProjeto = ordemValida(doProjeto.order, doProjeto.chronological === true);
      return {
        ligado: doProjeto.creativeEnabled === true,
        receita: receitaValida(doProjeto.recipeKey),
        ousadia: normalizarOusadia(doProjeto.boldness),
        cronologico: ordemProjeto === "cronologica",
        ordem: ordemProjeto
      };
    }
    var legado = memoria().diretorCriativo || {};
    var ordemLegado = ordemValida(legado.ordem, legado.cronologico === true);
    return {
      ligado: legado.ligado === true,
      receita: receitaValida(legado.receita),
      ousadia: normalizarOusadia(legado.ousadia),
      cronologico: ordemLegado === "cronologica",
      ordem: ordemLegado
    };
  }
  // O card aceso. Sem cérebro ligado NÃO há card aceso: a whitelist devolve um
  // id válido pra qualquer entrada, e acender o «Padrão do mercado» por causa
  // disso seria dizer que o editor escolheu o que ele não escolheu.
  function selecionada() {
    var atual = escolhida();
    return atual.ligado ? atual.receita : "";
  }
  function receitaPorId(id) {
    var alvo = str(id), i;
    for (i = 0; i < RECEITAS.length; i++) {
      if (RECEITAS[i].id === alvo) { return RECEITAS[i]; }
    }
    return null;
  }

  // WP5f (F8): a ordem tem três valores; o booleano cronológico dos projetos
  // antigos migra na leitura (true -> cronologica) e continua sendo gravado,
  // derivado, para quem ainda o lê.
  function ordemValida(v, cronologico) {
    var alvo = str(v), i;
    for (i = 0; i < ORDENS.length; i++) {
      if (ORDENS[i].id === alvo) { return alvo; }
    }
    return cronologico === true ? "cronologica" : "ia";
  }

  // ------------------------------------------------------------- gravar (§4.2)
  // Os MESMOS dois lugares do persistirCriativoDe. O legado vai primeiro: se o
  // projeto novo recusar a escrita, a escolha do editor não se perde e a etapa
  // conta o que houve em vez de piscar como se tivesse guardado.
  function gravarCriativo(patch) {
    var atual = escolhida(), p = ponte();
    var ordem = patch.ordem === undefined ? atual.ordem : ordemValida(patch.ordem, false);
    if (patch.ordem === undefined && patch.cronologico !== undefined) {
      ordem = patch.cronologico === true ? "cronologica" : "ia";   // chamador antigo
    }
    var cfg = {
      ligado: patch.ligado === undefined ? atual.ligado : patch.ligado === true,
      receita: patch.receita === undefined ? atual.receita : receitaValida(patch.receita),
      ousadia: normalizarOusadia(patch.ousadia === undefined ? atual.ousadia : patch.ousadia),
      cronologico: ordem === "cronologica",
      ordem: ordem
    };
    estado.erro = "";
    try {
      if (p && p.salvarMemoria) { p.salvarMemoria({ diretorCriativo: cfg }); }
    } catch (e) { estado.erro = ERRO_PROJETO; }
    try {
      if (VIBE.projectStore && VIBE.projectStore.salvarRascunhoDiretor) {
        VIBE.projectStore.salvarRascunhoDiretor({ recipe: {
          recipeKey: cfg.receita,
          creativeEnabled: cfg.ligado,
          boldness: cfg.ousadia,
          chronological: cfg.cronologico,
          order: cfg.ordem
        } });
      }
    } catch (e2) { estado.erro = ERRO_PROJETO; }
    esquecerConfigDoDiretor();
    publicar();
    return cfg;
  }

  function escolher(id) {
    var receita = receitaPorId(id);
    if (!receita) { return null; }
    return gravarCriativo({ ligado: true, receita: receita.id });
  }
  function ajustarOusadia(v) {
    return gravarCriativo({ ousadia: v });
  }
  function ajustarOrdem(id) {
    return gravarCriativo({ ordem: ordemValida(id, false) });
  }
  // chamador antigo (booleano): vira uma das três ordens
  function ajustarCronologia(ligada) {
    return ajustarOrdem(ligada === true ? "cronologica" : "ia");
  }
  function tirarEstilo() {
    return gravarCriativo({ ligado: false });
  }

  // ------------------------------------------------------------- o modo régua
  // Não existe porta que hospede a superfície do modo régua: aqueles controles
  // moram num closure de renderDiretor (fluxo.js::abaCortar) e só aparecem com
  // o cérebro criativo DESLIGADO. O que existe — e é o que esta dobra usa — são
  // os CAMPOS do pedido do Diretor, que diretorConfigAtual lê de volta
  // (fluxo.js:5990-5993) e rodarDiretor manda pro motor.
  // De onde saem os cortes, com a precedência do MOTOR. O campo cutOrigin do
  // pedido não serve: guardarOrigemDiretor (fluxo.js:6680-6692) sempre grava
  // mem.diretorCutOriginPorSequencia, mas só regrava o pedido quando a
  // estação tem a config viva (a guarda "if (mont.diretor)") — e esta etapa acabou de
  // pedir pra ela esquecer. Depois de escolher o estilo e voltar pra etapa 4,
  // aquele campo fica obsoleto. Quem decide de verdade é origemInicialDiretor
  // (fluxo.js:5806), a MESMA função que hidrata d.cutOrigin: memória por
  // sequência primeiro, o pedido como reserva, e nada disso vale se a grade
  // correspondente não existe nesta timeline.
  function origemDoCorte() {
    var ctx = contextoDaLinha(), personalizado = true;
    try {
      if (VIBE.montagemUI && VIBE.montagemUI.ehNomeEdicaoVibe) {
        personalizado = !VIBE.montagemUI.ehNomeEdicaoVibe(str(ctx && ctx.nome));
      }
    } catch (e) {}
    try {
      if (VIBE.diretorSnapshot && VIBE.diretorSnapshot.resolver) {
        return str(VIBE.diretorSnapshot.resolver({ sequenceId: str(ctx && ctx.sequenceID),
          mem: memoria(), personalizado: personalizado }).origem);
      }
    } catch (e2) {}
    return "";
  }
  function regua() {
    var draft = pedidoAtivo() || {};
    var corte = str(draft.cutPosition);
    return {
      narrativa: str(draft.narrative) || "arco",
      cpm: draft.cpm != null && isFinite(Number(draft.cpm)) ? Number(draft.cpm) : 41,
      corte: corte && corte !== "automatico" ? corte : "",
      ritmo: str(draft.rhythm) || "padrao",
      // leitura só: com os cortes nos markers do editor o motor manda --cpm 0
      // (fluxo.js:9917), então prometer cortes por minuto ali seria mentira
      markers: origemDoCorte() === "markers"
    };
  }
  function gravarRegua(patch) {
    estado.erro = "";
    try {
      if (VIBE.projectStore && VIBE.projectStore.salvarRascunhoDiretor) {
        VIBE.projectStore.salvarRascunhoDiretor(patch);
      }
    } catch (e) { estado.erro = ERRO_PROJETO; }
    // ajustar a régua é RESPONDER esta etapa (decisão 21: «Eu ajusto tudo» é o
    // manual dela). O que se guarda é o gesto, nunca os valores.
    estado.reguaAjustada = true;
    lembrar();
    esquecerConfigDoDiretor();
    publicar();
    return regua();
  }
  function ajustarNarrativa(v) { return gravarRegua({ narrative: str(v) || "arco" }); }
  function ajustarCpm(v) { return gravarRegua({ cpm: Number(v) || 41 }); }
  function ajustarCorte(v) { return gravarRegua({ cutPosition: str(v) }); }
  function ajustarRitmo(v) { return gravarRegua({ rhythm: str(v) || "padrao" }); }
  // A dobra abre sozinha quando ela É a resposta da etapa (verde pela régua):
  // reabrir uma etapa concluída tem que mostrar o objeto editável dela, não um
  // título fechado (R3). O gesto explícito do editor manda mais que isso, nos
  // dois sentidos, e vale enquanto a aba estiver aberta.
  function reguaVisivel() {
    if (estado.reguaGesto === "aberta") { return true; }
    if (estado.reguaGesto === "fechada") { return false; }
    return estado.reguaAjustada === true && !selecionada();
  }
  function abrirRegua(aberta) {
    var alvo = aberta === undefined ? !reguaVisivel() : aberta === true;
    estado.reguaGesto = alvo ? "aberta" : "fechada";
    publicar();
    return alvo;
  }
  // Contrato mem.produzir.estilo: SÓ o gesto, nunca os valores. A receita, a
  // ousadia e as réguas moram na memória do Diretor (é de lá que o motor lê);
  // o que não dá pra redescobrir é se o editor RESPONDEU esta etapa pela régua
  // — sem isso, régua ajustada e projeto recém-aberto seriam a mesma coisa na
  // linha, porque todo campo dela tem um padrão.
  function lembrar() {
    try {
      var p = ponte();
      if (!p || !p.salvarMemoria) { return; }
      p.salvarMemoria({ produzir: { estilo: {
        regua: estado.reguaAjustada ? "ajustada" : ""
      } } });
    } catch (e) {}
  }
  function relembrar() {
    var meu = (memoria().produzir || {}).estilo || {};
    estado.reguaAjustada = str(meu.regua) === "ajustada";
  }

  // ------------------------------------------------------------- a prova
  // A batida medida tem UM dono no painel: a grade da etapa 4. Aqui só se lê.
  function bpm() {
    try {
      if (VIBE.produzirMusica && VIBE.produzirMusica.gradePrincipal) {
        var cam = VIBE.produzirMusica.gradePrincipal();
        var n = Number(cam && cam.bpm);
        if (isFinite(n) && n > 0) { return n; }
      }
    } catch (e) {}
    return 0;
  }
  // Uma batida = 60/bpm segundos. É esta conta que faz o card pulsar no ritmo
  // da música dele, e não num ritmo de enfeite.
  function duracaoPulso() {
    var n = bpm();
    if (!n) { return ""; }
    return (60 / n).toFixed(3) + "s";
  }

  // ------------------------------------------------------------- situação
  // Duas respostas fecham esta etapa: escolher um estilo ou ajustar a régua na
  // mão (decisão 21 — «Eu ajusto tudo» é o manual dela, não um beco).
  function estadoDaEtapa() {
    return (selecionada() || estado.reguaAjustada) ? "verde" : "aberto";
  }
  function resumoDaEtapa() {
    var id = selecionada(), receita = receitaPorId(id), rotulo, r;
    if (receita) {
      rotulo = rotuloOusadia();
      return receita.nome + (rotulo ? " · ousadia " + rotulo : "") +
        (RESUMO_ORDEM[escolhida().ordem] || "");
    }
    if (!estado.reguaAjustada) { return ""; }
    r = regua();
    return "ajuste na mão · " +
      (r.markers ? "cortes nos seus markers" : r.cpm + " cortes/min");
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
  function seletor(opcoes, valor, aoMudar) {
    var s = el("select", "pze-sel"), i, o;
    for (i = 0; i < opcoes.length; i++) {
      o = el("option", "", opcoes[i].t);
      o.value = opcoes[i].v;
      s.appendChild(o);
    }
    s.value = str(valor);
    s.addEventListener("change", protegido(function () { return aoMudar(s.value); }));
    return s;
  }
  function campo(rotulo, controle) {
    var f = el("div", "pze-campo");
    f.appendChild(el("div", "pze-campo-l", rotulo));
    f.appendChild(controle);
    return f;
  }

  function pintarCards(raiz, dur) {
    var atual = selecionada(), caixa = el("div", "pze-cards"), i;
    for (i = 0; i < RECEITAS.length; i++) {
      (function (receita) {
        // a porta REAL é o filtro: id que o motor não aceita não vira card
        if (receitaValida(receita.id) !== receita.id) { return; }
        var card = botao("", "pze-card" + (atual === receita.id ? " on" : ""),
          function () { return escolher(receita.id); });
        card.setAttribute("aria-pressed", atual === receita.id ? "true" : "false");
        card.appendChild(el("b", "pze-nm", receita.nome));
        var bar = el("div", "pze-bar"), j, barra;
        for (j = 0; j < receita.barras.length; j++) {
          barra = el("i", "pze-pulso");
          barra.style.height = receita.barras[j] + "px";
          if (dur) {
            barra.style.animationDuration = dur;
            barra.style.animationDelay =
              (j * (parseFloat(dur) / receita.barras.length)).toFixed(3) + "s";
          }
          bar.appendChild(barra);
        }
        card.appendChild(bar);
        card.appendChild(el("small", "pze-ap", receita.apoio));
        caixa.appendChild(card);
      })(RECEITAS[i]);
    }
    raiz.appendChild(caixa);
  }

  function pintarOusadia(raiz) {
    var atual = escolhida();
    raiz.appendChild(el("div", "pze-nota", APOIO_OUSADIA));
    var linha = el("div", "pze-slider");
    var dial = document.createElement("input");
    dial.type = "range";
    dial.className = "pze-dial";
    dial.min = "0"; dial.max = "1"; dial.step = "0.05";
    dial.value = String(atual.ousadia);
    dial.setAttribute("aria-label", "Ousadia");
    var marca = el("b", "pze-dose", rotuloOusadia(atual.ousadia));
    // feedback vivo enquanto arrasta: o rótulo do motor muda na hora; só o
    // soltar grava (é o mesmo par input/change do dial do Diretor).
    dial.addEventListener("input", function () {
      marca.textContent = rotuloOusadia(Number(dial.value));
    });
    dial.addEventListener("change", protegido(function () {
      return ajustarOusadia(Number(dial.value));
    }));
    linha.appendChild(dial);
    raiz.appendChild(linha);
    raiz.appendChild(marca);
  }

  function pintarContrato(raiz) {
    var markers = origemDoCorte() === "markers";
    raiz.appendChild(el("div", "pze-contrato", markers ?
      "Fonte dos cortes: seus markers. Seus markers mandam na posição e na quantidade dos cortes; a receita escolhe imagens, ordem e acabamento dentro desses espaços." :
      "Fonte dos cortes: batida. A receita e a ousadia podem sugerir a densidade e o ritmo da montagem."));
  }

  // WP5f (F9): três botões, uma implementação, dois hosts (a dobra «estilo» da
  // Fila e a janela «Diretor IA» da Livre). «A minha» só liga quando o host diz
  // que a fonte é a seleção da timeline (opts.fonteSelecao) — fora disso fica
  // desligada com o porquê em leigo.
  function pintarOrdem(raiz, opts) {
    var atual = escolhida(), box = el("div", "pze-ordem");
    var fonteSelecao = !!(opts && opts.fonteSelecao === true);
    box.appendChild(el("div", "pze-campo-l", ROTULO_ORDEM));
    var linha = el("div", "pze-ordem-acoes"), i;
    for (i = 0; i < ORDENS.length; i++) {
      (function (o) {
        var ligado = atual.ordem === o.id;
        var b = botao(o.rot, "pze-mini" + (ligado ? " on" : ""), function () {
          return ajustarOrdem(o.id);
        });
        b.setAttribute("aria-pressed", ligado ? "true" : "false");
        b.setAttribute("data-ordem", o.id);
        if (o.id === "minha" && !fonteSelecao) {
          b.disabled = true;
          b.setAttribute("aria-disabled", "true");
          b.title = NOTA_MINHA_DESLIGADA;
        }
        linha.appendChild(b);
      })(ORDENS[i]);
    }
    box.appendChild(linha);
    box.appendChild(el("div", "pze-nota",
      NOTA_ORDEM + (fonteSelecao ? "" : " " + NOTA_MINHA_DESLIGADA)));
    raiz.appendChild(box);
  }

  function pintarRegua(raiz) {
    var aberta = reguaVisivel();
    var dobra = el("div", "pze-dobra");
    dobra.appendChild(botao(ROTULO_REGUA + (aberta ? " ▾" : " ▸"),
      "pze-dobra-b", function () { return abrirRegua(); }));
    raiz.appendChild(dobra);
    if (!aberta) { return; }
    var corpoDobra = el("div", "pze-dobra-c");
    corpoDobra.appendChild(el("div", "pze-nota", NOTA_REGUA));
    if (selecionada()) {
      // régua desenhada embaixo de uma receita seria botão inerte: com o
      // cérebro ligado o motor ignora narrativa, cpm e posição de corte.
      corpoDobra.appendChild(el("div", "pze-nota", REGUA_SOB_RECEITA));
      corpoDobra.appendChild(botao(ROTULO_TIRAR, "pze-mini",
        function () { return tirarEstilo(); }));
      raiz.appendChild(corpoDobra);
      return;
    }
    var r = regua();
    corpoDobra.appendChild(campo("Narrativa — como o vídeo é contado",
      seletor(OPCOES_NARRATIVA, r.narrativa, ajustarNarrativa)));
    corpoDobra.appendChild(campo("Cortes por minuto — menos = cada cena dura mais",
      seletor(OPCOES_CPM, String(r.cpm), ajustarCpm)));
    corpoDobra.appendChild(campo("Onde cortar dentro de cada take",
      seletor(OPCOES_CORTE, r.corte, ajustarCorte)));
    corpoDobra.appendChild(campo("Ritmo", seletor(OPCOES_RITMO, r.ritmo, ajustarRitmo)));
    corpoDobra.appendChild(el("div", "pze-nota", NOTA_NA_REGUA));
    raiz.appendChild(corpoDobra);
  }

  // O corpo da etapa. Quem chama é a casca (produzir-ui.js), que passa a
  // situação da linha e o estado dela. Verde reaberto é o MESMO corpo, com o
  // card escolhido aceso (R3) — a etapa nunca volta em branco.
  function corpo(sit, st, opts) {
    injetarCss();
    var raiz = el("div", "pze");
    if (estado.erro) { raiz.appendChild(el("div", "pze-erro", estado.erro)); }
    var dur = duracaoPulso();
    pintarContrato(raiz);
    raiz.appendChild(el("div", "pze-nota", dur ?
      "cada card pulsa no ritmo medido da sua música (" + bpm() + " BPM)" :
      NOTA_SEM_BPM));
    pintarCards(raiz, dur);
    raiz.appendChild(el("div", "pze-nota", NOTA_CLIQUE));
    pintarOusadia(raiz);
    pintarOrdem(raiz, opts);
    raiz.appendChild(el("div", "pze-nota", NOTA_PREVIA));
    pintarRegua(raiz);
    return raiz;
  }

  function injetarCss() {
    if (!document.getElementById || document.getElementById("pze-css")) { return; }
    var s = document.createElement("style");
    s.id = "pze-css";
    s.textContent = [
      "@keyframes pze-bat{0%{transform:scaleY(.55);}50%{transform:scaleY(1);}",
      "  100%{transform:scaleY(.55);}}",
      ".pze-cards{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 6px;}",
      ".pze-card{flex:1 1 46%;min-width:128px;display:flex;flex-direction:column;",
      "  align-items:flex-start;gap:4px;text-align:left;cursor:pointer;",
      "  padding:8px 9px;border-radius:var(--raio);background:var(--bg-card);",
      "  border:1px solid var(--linha2);color:var(--txt);font:inherit;}",
      ".pze-card:hover{border-color:rgba(var(--rgb-lar),.6);}",
      ".pze-card.on{border-color:rgba(var(--rgb-lar),.9);",
      "  background:rgba(var(--rgb-lar),.12);}",
      ".pze-nm{color:var(--txt-tit);font-size:11.5px;}",
      ".pze-ap{color:var(--mut);font-size:10.5px;line-height:1.4;}",
      ".pze-bar{display:flex;align-items:flex-end;gap:3px;height:22px;}",
      ".pze-pulso{display:block;width:3px;border-radius:2px;",
      "  background:rgba(var(--rgb-lar),.85);transform-origin:bottom;",
      "  animation-name:pze-bat;animation-iteration-count:infinite;",
      "  animation-timing-function:ease-in-out;}",
      ".pze-nota{color:var(--mut);font-size:10.5px;line-height:1.45;margin:3px 0;}",
      ".pze-contrato{color:var(--txt);font-size:10.5px;line-height:1.45;margin:3px 0 8px;",
      "  padding:7px 8px;border:1px solid var(--linha2);border-radius:var(--raio-sm);background:var(--bg2);}",
      ".pze-ordem{margin:8px 0;}",
      ".pze-ordem-acoes{display:flex;flex-wrap:wrap;gap:5px;}",
      ".pze-mini.on{border-color:var(--cor-tea);color:var(--cor-tea2);background:rgba(var(--rgb-tea),.1);}",
      ".pze-erro{color:var(--cor-lar2);font-size:10.5px;line-height:1.45;margin:3px 0;}",
      ".pze-slider{margin:2px 0;}",
      ".pze-dial{width:100%;}",
      ".pze-dose{display:block;text-align:center;color:var(--txt-tit);font-size:11px;}",
      ".pze-dobra{margin-top:8px;}",
      ".pze-dobra-b{border:none;background:none;color:var(--mut2);font:inherit;",
      "  font-size:10.5px;padding:2px 0;cursor:pointer;}",
      ".pze-dobra-b:hover{color:var(--txt-tit);}",
      ".pze-dobra-c{border-left:2px solid var(--linha2);padding-left:8px;margin-top:4px;}",
      ".pze-campo{margin:5px 0;}",
      ".pze-campo-l{color:var(--mut2);font-size:10.5px;margin-bottom:2px;}",
      ".pze-sel{width:100%;background:var(--bg2);color:var(--txt);font:inherit;",
      "  font-size:10.5px;border:1px solid var(--linha2);border-radius:var(--raio-sm);",
      "  padding:3px 5px;}",
      ".pze-mini{border:1px solid var(--linha2);background:var(--bg-card);color:var(--txt);",
      "  border-radius:var(--raio-sm);padding:3px 8px;font:inherit;font-size:10px;",
      "  cursor:pointer;margin-top:4px;}",
      ".pze-mini:hover{border-color:var(--mut);color:var(--txt-tit);}"
    ].join("");
    if (document.head && document.head.appendChild) { document.head.appendChild(s); }
  }

  // ------------------------------------------------------------- ações
  function iniciar() {
    if (_iniciado) { return dados(); }
    _iniciado = true;
    relembrar();
    publicar();
    return dados();
  }
  function parar() {
    estado = estadoInicial();
    _iniciado = false;
  }

  // O plugue da casca (o mesmo que a F4.1 abriu), por etapa.id — "estilo"
  // (produzir.js:40).
  var plugue = { iniciar: iniciar, corpo: corpo, parar: parar };
  VIBE.produzirEtapas = VIBE.produzirEtapas || {};
  VIBE.produzirEtapas.estilo = plugue;

  VIBE.produzirEstilo = {
    RECEITAS: RECEITAS,
    dados: dados,
    iniciar: iniciar,
    parar: parar,
    situacao: estadoDaEtapa,
    resumo: resumoDaEtapa,
    escolhida: escolhida,
    selecionada: selecionada,
    escolher: escolher,
    ajustarOusadia: ajustarOusadia,
    ajustarCronologia: ajustarCronologia,
    ajustarOrdem: ajustarOrdem,
    ORDENS: ORDENS,
    rotuloOusadia: rotuloOusadia,
    tirarEstilo: tirarEstilo,
    bpm: bpm,
    duracaoPulso: duracaoPulso,
    regua: regua,
    abrirRegua: abrirRegua,
    ajustarNarrativa: ajustarNarrativa,
    ajustarCpm: ajustarCpm,
    ajustarCorte: ajustarCorte,
    ajustarRitmo: ajustarRitmo,
    corpo: corpo
  };
})();
