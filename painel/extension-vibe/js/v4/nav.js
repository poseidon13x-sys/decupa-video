/* DECUPA.VIDEO v4 — nav.js
   Casca plana: PRODUZIR | TAKES | LIVRE (+ ⚙ Ajustes). O conteúdo legado
   continua sendo desenhado por fluxo.js; esta camada apenas muda onde ele
   mora — e, desde o cutover, quais superfícies ainda têm porta. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var ui = VIBE.ui, icons = VIBE.icons, est = VIBE.estado;
  var _desmontarVista = [];

  function desmontarVistaAtual() {
    var lista = _desmontarVista.slice(); _desmontarVista = [];
    for (var i = lista.length - 1; i >= 0; i--) {
      if (typeof lista[i] === "function") { try { lista[i](); } catch (e) {} }
    }
  }
  function guardarDesmontagem(fn) {
    if (typeof fn === "function") { _desmontarVista.push(fn); }
  }

  // ---------- dados de navegação ----------
  var MODULOS = [
    { id: "produzir", nome: "Produzir" },
    { id: "takes", nome: "Takes" },
    { id: "livre", nome: "Livre" }
  ];
  // As 5 estações continuam declaradas de propósito: «comecar»/«decupar» ainda
  // são alcançadas por caminhos internos, e «montar»/«refinar» seguem rodando
  // como SERVIÇO INVISÍVEL (produzir-musica.js monta VIBE.estacoes.montar num
  // host display:none porque a etapa 4 depende de fluxoGrade.aplicarCamada).
  // Podar este registro apagaria do feature-contract handlers que estão VIVOS.
  var ESTACOES = [
    { id: "comecar",   nome: "Material (motor)",   icone: "comecar",   familia: "lar", fase: "Fase C" },
    { id: "decupar",   nome: "Decupagem (motor)",  icone: "decupar",   familia: "lar", fase: "Fase C" },
    { id: "montar",    nome: "Montagem (motor)",   icone: "montar",    familia: "vio", fase: "Fase C" },
    { id: "refinar",   nome: "Acabamento (motor)", icone: "refinar",   familia: "gld", fase: "Fase C" },
    { id: "finalizar", nome: "Livre",     icone: "finalizar", familia: "blu", fase: "Fase C" }
  ];
  var ESTACAO_TXT = {
      comecar: "Wizard de 3 passos: material → formato → conteúdo. Cria a timeline dos brutos («DECUPA.VIDEO ▸ BRUTOS») e vira o resumo do projeto (sempre revisitável).",
      decupar: "Movimento (B-roll) e fala (depoimento) como botões grandes: mostra a estimativa e roda num clique só. O resultado abre sozinho («DECUPA.VIDEO ▸ DECUPADO …»).",
    montar: "Grade na batida (da música ou TAP) + Diretor IA monta rascunhos A/B/C. Os controles atuais ganham língua leiga.",
    refinar: "Preencher buracos e colar cortes na batida.",
    finalizar: "Ajustar áudio e gerar roteiro ou narração."
  };
  // WP5c — a ajuda leiga da aba Livre, uma frase por VERBETE. O nome fica
  // (o export é pinado e há call-site fora daqui), mas o conteúdo mudou de
  // nível: o wp5a tinha um verbete por GRUPO; agora as ex-etapas do Manual
  // são FERRAMENTAS de verdade, então cada uma tem o seu — e é daqui que sai
  // o «ajuda» delas em FERRAMENTAS (a MESMA frase no tile e no «?»). Os
  // grupos que sobraram continuam com o verbete deles. Quem pinta o «?» do
  // cabeçalho é livre.js — ui.ajudaBtn(VIBE.nav.AJUDA_GRUPOS_LIVRE[id]);
  // chave sem verbete simplesmente não ganha «?».
  var AJUDA_GRUPOS_LIVRE = {
    estudio: "O trabalho pesado do material: decupar, o Diretor IA e o resumo.\nCada botão abre uma janela do plugin — nada fica aberto ocupando a aba.",
    decuparfala: "Transcreve os clipes selecionados na timeline, cria um novo acervo e abre o resultado em Takes › FALAS.",
    diretoria: "O Diretor IA monta uma ideia com os takes escolhidos lá em cima.\nA música e a batida abrem na mesma janela, porque é delas que sai o ritmo do corte.",
    resumoacervo: "O texto do que aconteceu no evento, lido dos takes já decupados.\nServe de guia pra montagem e pra escolher o que entra.",
    acabamento: "O que passa por cima do corte pronto: cor, look, efeitos, transições, som e narração.",
    corrigir: "Conserta o que já está na timeline: cor de um take, buraco, take trocado, enquadramento.",
    montarritmo: "Solta takes na timeline no ritmo da batida — um, uma rajada, ou a sequência inteira."
  };

  // famílias redistribuídas (11/jul): cor POR FERRAMENTA pra memorização —
  // a mesma cor+ícone segue a ferramenta no tile da LIVRE, no chip do dock e
  // no pop-up ✏. Irmãs de propósito dividem cor (batida = violeta).
  // desc = 1 linha curta do que a ferramenta faz (fica no tile, em destaque).
  var FERRAMENTAS = [
    { id: "burst",       nome: "Burst",           icone: "burst",       familia: "lar", fase: "Fase E", desc: "rajada de cortes rápidos", ajuda: "Rajada de cortes rápidos do conjunto de takes onde o cursor está.\nNada é sobrescrito — vai numa faixa acima ou num vão livre." },
    { id: "surpresa",    nome: "Take surpresa",   icone: "surpresa",    familia: "tea", fase: "Fase E", desc: "1 take do conjunto, na batida", ajuda: "1 clique solta 1 take onde o cursor está, cortado na grade.\nClicou de novo, vem outro." },
    { id: "trocar",      nome: "Trocar",          icone: "trocar",      familia: "blu", fase: "Fase E", desc: "outro take no lugar do corte", ajuda: "Troca o clipe sob o cursor por outro de mesma duração.\nClique repetido percorre as alternativas." },
    { id: "janela",      nome: "Início · Meio · Fim", icone: "janela",  familia: "gld", fase: "Fase E", desc: "desliza o pedaço do take", ajuda: "Descobre de qual take decupado o corte veio.\nDesliza a janela pro início, meio ou fim do take — mesma duração, sempre dentro do take." },
    { id: "tapaburaco",  nome: "Tapa-buraco",     icone: "tapaburaco",  familia: "lar", fase: "Fase E", desc: "preenche vãos na sequência toda", ajuda: "Com clipes selecionados, olha os vãos entre eles; com região marcada (in/out), só ali; sem nada marcado, varre a sequência toda.\nPreenche com o melhor take ainda não usado." },
    { id: "colabatida",  nome: "Colar cortes na batida",  icone: "colabatida",  familia: "vio", fase: "Fase E", desc: "na seleção ou sob o cursor", ajuda: "Com seleção, puxa todos os cortes selecionados pra batida mais próxima.\nSem seleção, puxa só o corte mais próximo do cursor; em Produzir ▸ Música e batida, vale para a região marcada." },
    { id: "cortebatida", nome: "Corte na batida", icone: "cortebatida", familia: "vio", fase: "Fase E", desc: "lâmina na batida", ajuda: "Lâmina na batida mais próxima do cursor.\nCorta no tempo sem caçar o quadro." },
    { id: "cobrir",      nome: "Cobrir B-roll",   icone: "cobrir",      familia: "tea", fase: "Fase E", desc: "b-roll por cima da fala", ajuda: "Cobre a fala sob o cursor com um take do conjunto.\nVai numa faixa acima (padrão institucional)." },
    { id: "minidiretor", nome: "Mini-diretor",    icone: "minidiretor", familia: "ia",  fase: "Fase E", desc: "IA monta uns compassos", ajuda: "Monta um trecho curto a partir do cursor com o conjunto de takes.\nO Diretor IA da etapa «Gerar ideia» monta o vídeo inteiro." },
    { id: "decuparsel",  nome: "Decupar só a seleção", icone: "decupar", familia: "lar", fase: "Fase E", desc: "decupa a seleção no local", ajuda: "Decupa só os clipes selecionados: lâmina e cor por pilha.\nDescartados ficam desabilitados; nada é apagado." },
    { id: "speedramp",   nome: "Speed ramp",       icone: "speedramp",   familia: "lar", fase: "Fase E", desc: "acelera entrada ou saída", ajuda: "Aplica velocidade alterada (rampa linear) nos clipes de vídeo selecionados.\nEntrada (IN) ou saída (OUT) — não tem as duas juntas; nunca traz áudio." },
    { id: "flash",       nome: "Flash",            icone: "flash",       familia: "gld", fase: "Fase E", desc: "pulso direto no clipe", ajuda: "Aplica o pulso diretamente no próprio clipe tratado; não cria cópia de mídia crua.\nRecusa clipe com velocidade alterada, invertido ou em câmera lenta; nunca mexe no áudio." },
    { id: "glow",        nome: "Glow",             icone: "glow",        familia: "gld", fase: "Fase E", desc: "brilho suave, bloom ou neon", ajuda: "Aplica brilho nativo no clipe selecionado inteiro.\nSuave, bloom ou neon; nunca mexe no áudio." },
    { id: "exposicao",   nome: "Dupla exposição",  icone: "exposicao",   familia: "vio", fase: "Fase E", desc: "mídia-fonte no modo clarear", ajuda: "Cria uma camada clara por cima da mídia-fonte, com a mesma duração e sem áudio.\nNão clona efeitos, corte de quadro ou máscaras: se houver tratamento, recusa sem alterar." },
    { id: "bounce",      nome: "Bounce",           icone: "bounce",      familia: "tea", fase: "Fase E", desc: "batida de escala no quadro", ajuda: "Cria um repique curto de escala no vídeo selecionado.\nA duração do clipe e o áudio ficam intactos." },
    { id: "glitch",      nome: "Glitch",           icone: "glitch",      familia: "vio", fase: "Fase E", desc: "pulso digital no corte", ajuda: "Cria um pulso digital no vídeo selecionado.\nPulso, prisma ou VHS; Ctrl+Z desfaz." },
    { id: "flicker",     nome: "Flicker",          icone: "flicker",     familia: "blu", fase: "Fase E", desc: "skip, flip ou jitter", ajuda: "Cria uma sequência curta de skip, flip ou jitter.\nÉ um efeito próprio, separado do Burst." },
    { id: "enquadrar",   nome: "Enquadrar",       icone: "enquadrar",   familia: "blu", fase: "Fase F", desc: "altura, mosaico, inverter", ajuda: "Enquadrar pela altura, mosaico vertical, inverter e pan.\nPorta dos painéis de origem." },
    { id: "transicoes",  nome: "Transições",      icone: "transicoes",  familia: "vio", fase: "Fase F", desc: "overlay + som nos cortes", ajuda: "Overlay + SFX casados nos cortes da seleção.\nCatálogo com hover-preview e slider de intensidade." },
    { id: "gen", nome: "Transição IA · Beta", icone: "gen", familia: "ia", fase: "Fase F",
      desc: "gera uma ponte entre dois takes",
      ajuda: "Captura os dois lados do corte e gera uma transição em vídeo.\nA geração usa a key separada do OpenRouter e mostra o custo antes." },
    { id: "narracao", nome: "Narração", icone: "narracao", familia: "ia",
      fase: "Fase F", desc: "gera voz e coloca no cursor",
      ajuda: "Escreva o texto, escolha a voz e gere.\nO áudio entra no cursor, na primeira faixa livre; Ctrl+Z desfaz." },
    { id: "tratamentoaudio", nome: "Tratar fala + música", icone: "finalizar", familia: "blu", fase: "Fase E", desc: "4 ajustes — pode levar", ajuda: "Selecione exatamente dois clipes de áudio: a fala e a música.\nNo clique, nivela e limpa a voz, apara silêncios e abaixa a música durante a fala." },
    // Entram no FIM do catálogo de propósito: os 20 primeiros são congelados
    // por teste para o editor nunca perder a memória muscular de onde cada
    // botão fica. Quem manda na posição visual é GRUPOS_TILES, não esta ordem.
    { id: "correcao",    nome: "CORREÇÃO DE COR", icone: "correcao",    familia: "tea", fase: "Fase E", desc: "equilibra os takes selecionados", ajuda: "Analisa cada take de vídeo selecionado e corrige os nove controles básicos do Lumetri.\nO lápis escolhe Conservador, Tonal ou Adaptativo e guarda o preset no projeto." },
    { id: "grading",     nome: "Grading",          icone: "grading",     familia: "gld", fase: "Fase F", desc: "o look por cima de tudo", ajuda: "Cria uma camada de ajuste acima de tudo e aplica o look do canal na sequência inteira.\nLUT, bloom e halation ligam e desligam no lápis." },
    // WP5c (26/08): as ex-etapas do Manual viraram FERRAMENTAS de verdade —
    // tiles com ★ na Livre. Diretor e Resumo abrem a janela hospedada; Decupar
    // fala fotografa a seleção e pede apenas o nome do novo acervo. Entram no
    // FIM pelo mesmo motivo dos outros:
    // memória muscular de onde cada botão fica. Os ids são estáveis pra
    // sempre (favorito guarda id cru) e a ajuda é o verbete da Livre.
    { id: "decuparfala",  nome: "Decupar fala",     icone: "fala",        familia: "lar", fase: "Fase E", desc: "decupa a fala da seleção na timeline", ajuda: AJUDA_GRUPOS_LIVRE.decuparfala },
    { id: "diretoria",    nome: "Diretor IA",       icone: "montar",      familia: "ia",  fase: "Fase E", desc: "monta uma ideia com seus takes", ajuda: AJUDA_GRUPOS_LIVRE.diretoria },
    { id: "resumoacervo", nome: "Resumo do acervo", icone: "acervos",     familia: "blu", fase: "Fase E", desc: "o que aconteceu, em texto", ajuda: AJUDA_GRUPOS_LIVRE.resumoacervo }
  ];
  var POOLS = [
    { simbolo: "✦", nome: "Ouro",       count: 43 },
    { simbolo: "◆", nome: "Variações",  count: 81 },
    { simbolo: "?", nome: "Dúvida",     count: 29 },
    { simbolo: "✕", nome: "Descartados", count: 67 },
    { simbolo: "",  nome: "Seleção na timeline" },
    { simbolo: "",  nome: "Aleatório", icone: "dado" }
  ];

  var root, content, projetoContexto, sequenciaContexto, avisoAutoSave;
  var _tabs = null, _assinaturaAbas = "";
  var _projetoSincronizado = false;
  var _ouvintesContextoLigados = false;
  var _contextoAssinado = false;
  var _gradeOrfaAvisada = "";

  // ---------- boot ----------
  function boot() {
    root = document.getElementById("vibe-root");
    if (!root) { return; }
    est.carregar();
    est.zerarAcao();   // "última ação" é só da sessão atual — não herda a de ontem
    montarShell();
    if (VIBE.env && VIBE.env.isCEP) {
      ligarAtualizacaoDeContexto();
      mostrarLendoProjeto();
      checarProjeto(function (_mudou, ok) {
        if (!ok) { return; }
        _projetoSincronizado = true;
        renderEstadoAtual();
        atualizarContextoTopo();
      });
    } else {
      _projetoSincronizado = true;
      try { if (VIBE.fila && VIBE.fila.ativarProjeto) { VIBE.fila.ativarProjeto(); } } catch (eF) {}
      irAba(normalizarModulo((est.dados().nav || {}).aba, (est.dados().nav || {}).estacao), true);
      atualizarContextoTopo();
    }
  }

  // reconciliação não-bloqueante (delegada pro fluxo.js, que tem os avisos/modais)
  var _chkProj = false, _chkDepois = [], _chkGeracao = 0;
  function chaveProjeto() {
    var p = (est.dados() && est.dados().projeto) || {};
    return String(p.ultimoId || "") + "|" + String(p.ultimoPath || "");
  }
  function mostrarLendoProjeto() {
    if (!content) { return; }
    content.innerHTML = "";
    content.appendChild(ui.h("div", "construcao-desc projeto-lendo projeto-provisorio", "lendo o projeto…"));
  }
  function mostrarFalhaProjeto() {
    if (!content) { return; }
    content.innerHTML = "";
    content.appendChild(ui.h("div", "construcao-desc projeto-provisorio", "Não consegui ler o projeto aberto."));
    var tentar = ui.h("button", "btn sec", "Tentar de novo");
    tentar.type = "button";
    tentar.addEventListener("click", function () {
      mostrarLendoProjeto();
      checarProjeto();
    });
    content.appendChild(tentar);
  }
  function avisarDepois(lista, mudou, ok) {
    for (var i = 0; i < lista.length; i++) {
      var fn = lista[i];
      if (typeof fn !== "function") { continue; }
      try { fn(mudou, ok !== false); } catch (e) {}
    }
  }
  function projetoLendoVisivel() {
    return !!(content && content.querySelector && content.querySelector(".projeto-lendo"));
  }
  function projetoProvisorioVisivel() {
    return !!(content && content.querySelector && content.querySelector(".projeto-provisorio"));
  }
  function renderEstadoAtual() {
    var dados = est.dados() || {}, nav = dados.nav || {};
    var aba = normalizarModulo(nav.aba, nav.estacao);
    try { marcarModulo(aba); } catch (eM) {}
    try { renderAbaResolvida(aba); }
    catch (eR) { try { mostrarFalhaProjeto(); } catch (eF) {} }
    atualizarContextoTopo();
  }
  function checarProjeto(aoPronto) {
    if (aoPronto) { _chkDepois.push(aoPronto); }
    if (_chkProj) { return; }
    if (!VIBE.projetoGuarda) {
      var semGuarda = _chkDepois.splice(0);
      avisarDepois(semGuarda, false, true);
      renderEstadoAtual();
      return;
    }
    var antes = chaveProjeto();
    _chkProj = true;
    var geracao = ++_chkGeracao, terminou = false, timer = null;
    function finalizar() {
      if (terminou || !_chkProj || geracao !== _chkGeracao) { return false; }
      terminou = true;
      _chkProj = false;
      if (timer !== null) { try { clearTimeout(timer); } catch (eT) {} }
      return true;
    }
    var verificacao;
    try { verificacao = VIBE.projetoGuarda({ silencioso: true }); }
    catch (e) {
      finalizar();
      avisarDepois(_chkDepois.splice(0), false, false);
      mostrarFalhaProjeto();
      return;
    }
    timer = setTimeout(function () {
      if (!finalizar()) { return; }
      var depoisTimeout = _chkDepois.splice(0);
      avisarDepois(depoisTimeout, false, false);
      if (projetoLendoVisivel()) { mostrarFalhaProjeto(); }
    }, 10000);
    Promise.resolve(verificacao)
      .then(function () {
        if (!finalizar()) { return; }
        // após reconciliar (id/dir frescos), migra _decupar legado se houver (idempotente)
        try { if (VIBE.ponte && VIBE.ponte.migrarLegado) { VIBE.ponte.migrarLegado(); } } catch (e) {}
        try { if (VIBE.ponte && VIBE.ponte.faxinaAbertura) { VIBE.ponte.faxinaAbertura(); } } catch (eF) {}
        var mudou = antes !== chaveProjeto();
        try {
          if (VIBE.sequenceContext && VIBE.sequenceContext.projetoPronto) {
            // Focus/visibility do MESMO projeto já pronto só atualiza o topo.
            // Reemitir projetoPronto aqui invalida cada fotografia da ação e
            // pode esgotar até o retry controlado sem qualquer troca real.
            if (mudou || !VIBE.sequenceContext.pronto || !VIBE.sequenceContext.pronto()) {
              var projetoPronto = VIBE.ponte && VIBE.ponte.projetoAtual ? VIBE.ponte.projetoAtual() : null;
              VIBE.sequenceContext.projetoPronto(projetoPronto && projetoPronto.id);
            }
          }
        } catch (eContexto) {}
        // Só agora a ponte conhece a pasta/id reais; corrige o cartão que foi
        // pintado durante o boot antes de decidir se a memória está vazia.
        try { if (VIBE.briefingUI && VIBE.briefingUI.projetoPronto) { VIBE.briefingUI.projetoPronto(); } } catch (eB) {}
        _projetoSincronizado = true;
        var depois = _chkDepois.splice(0);
        avisarDepois(depois, mudou, true);
        // Re-render só quando o projeto MUDOU ou uma tela provisória (lendo/
        // falha) está na frente: re-render sem mudança destruía o DOM no meio
        // do clique do editor (o "clique morto" de 24/jul).
        if (mudou || projetoProvisorioVisivel()) { renderEstadoAtual(); }
        else { atualizarContextoTopo(); }
      }, function () {
        if (!finalizar()) { return; }
        _chkDepois.splice(0);
        mostrarFalhaProjeto();
      });
  }

  // Sino de notificações: o histórico dos toasts (que somem em 3,2s) fica no
  // store de VIBE.ui; aqui é só a janelinha pra reler. Badge = quantos chegaram
  // sem o editor ver. Pedido 2026-07-19 ("as notificações somem antes de eu ler").
  function montarSino() {
    var sinoWrap = ui.h("div", "sino-wrap");
    var sino = ui.h("button", "sino", icons.svg("sino", 17));
    sino.setAttribute("title", "Notificações");
    var badge = ui.h("span", "sino-badge");
    sino.appendChild(badge);
    var painel = ui.h("div", "sino-painel");
    painel.addEventListener("click", function (ev) { ev.stopPropagation(); });
    sinoWrap.appendChild(sino);
    sinoWrap.appendChild(painel);

    function p2(n) { return (n < 10 ? "0" : "") + n; }
    function fmtHora(d) {
      try { return p2(d.getHours()) + ":" + p2(d.getMinutes()) + ":" + p2(d.getSeconds()); }
      catch (e) { return ""; }
    }
    function atualizarBadge() {
      var n = ui.notifNaoVistos ? ui.notifNaoVistos() : 0;
      badge.innerHTML = n > 99 ? "99+" : String(n);
      badge.style.display = n > 0 ? "" : "none";
    }
    function preencher() {
      painel.innerHTML = "";
      var cab = ui.h("div", "sino-cab");
      cab.appendChild(ui.h("b", null, "Notificações"));
      var limpar = ui.h("button", "sino-limpar", "limpar");
      limpar.addEventListener("click", function () {
        if (ui.notifLimpar) { ui.notifLimpar(); }
        preencher(); atualizarBadge();
      });
      cab.appendChild(limpar);
      painel.appendChild(cab);
      var lista = ui.notifLista ? ui.notifLista() : [];
      if (!lista.length) {
        painel.appendChild(ui.h("div", "sino-vazio",
          "Nada ainda. As mensagens que aparecem e somem no canto ficam guardadas aqui."));
        return;
      }
      var corpo = ui.h("div", "sino-lista");
      lista.forEach(function (it) {
        var linha = ui.h("div", "sino-item sino-" + (it.tipo || "ok"));
        var ic = icons.svg(it.tipo === "erro" ? "aviso" : "check", 12);
        // it.msg é a MESMA mensagem do toast (carrega nome de acervo, vindo de
        // arquivo). O sino guarda ela por muito mais tempo que os 3,2s do toast,
        // então o innerHTML aqui era o sink mais duradouro dos dois. Só o ícone,
        // a hora e o "×N" — que são nossos — continuam sendo markup.
        linha.innerHTML = ic + "<span class='sino-hora'>" + fmtHora(it.ts) + "</span>";
        var msgEl = ui.h("span", "sino-msg");
        msgEl.textContent = (it.msg == null) ? "" : String(it.msg);
        if (it.vezes && it.vezes > 1) {
          var vezesEl = ui.h("span", "sino-x");
          vezesEl.textContent = " ×" + it.vezes;
          msgEl.appendChild(vezesEl);
        }
        linha.appendChild(msgEl);
        corpo.appendChild(linha);
      });
      painel.appendChild(corpo);
    }
    function abrir(forcar) {
      var aberto = sinoWrap.classList.contains("aberto");
      var vai = (forcar == null) ? !aberto : !!forcar;
      sinoWrap.classList.toggle("aberto", vai);
      if (vai) { preencher(); if (ui.notifVisto) { ui.notifVisto(); } }
    }
    sino.addEventListener("click", function (ev) { ev.stopPropagation(); abrir(); });
    document.addEventListener("click", function () {
      if (sinoWrap.classList.contains("aberto")) { abrir(false); }
    });
    if (ui.notifAoMudar) {
      ui.notifAoMudar(function () {
        atualizarBadge();
        if (sinoWrap.classList.contains("aberto")) { preencher(); }
      });
    }
    atualizarBadge();
    return sinoWrap;
  }

  function montarShell() {
    root.innerHTML = "";

    if (!VIBE.env.isCEP) {
      root.appendChild(ui.h("div", "dev-banner",
        icons.svg("aviso", 14) + " modo dev — sem Premiere; caminhos e ações são simulados"));
    }

    var head = ui.h("header", "vibe-head");
    var top = ui.h("div", "vibe-topbar");
    var logo = ui.h("div", "logo");
    logo.setAttribute("aria-label", "DECUPA.VIDEO");
    logo.appendChild(ui.h("span", "logo-bar"));
    logo.appendChild(ui.h("span", "logo-decupa", "DECUPA."));
    logo.appendChild(ui.h("span", "logo-video", "VIDEO"));
    top.appendChild(logo);
    top.appendChild(montarSino());
    var gear = ui.h("button", "gear", icons.svg("config", 18));
    gear.setAttribute("title", "Ajustes");
    gear.addEventListener("click", function () { irAba("config"); });
    top.appendChild(gear);
    head.appendChild(top);

    var contexto = ui.h("div", "topo-contexto");
    projetoContexto = ui.h("div", "projeto-contexto", "Projeto: identificando…");
    sequenciaContexto = ui.h("div", "sequencia-contexto", "Sequência: lendo…");
    contexto.appendChild(projetoContexto);
    contexto.appendChild(sequenciaContexto);
    // Aviso honesto: projeto aberto de dentro da pasta de cópias automáticas
    // do Premiere. Fica junto do nome do projeto (o editor vê ao abrir) e some
    // sozinho quando ele salvar em outro lugar — não é modal de uma vez só.
    avisoAutoSave = ui.h("div", "aviso-autosave hidden");
    contexto.appendChild(avisoAutoSave);
    head.appendChild(contexto);
    pintarAvisoAutoSave();

    _tabs = ui.h("nav", "modulos");
    _assinaturaAbas = "";
    pintarModulos();
    head.appendChild(_tabs);
    root.appendChild(head);

    content = ui.h("main", "vibe-content");
    root.appendChild(content);

    // fila pesada GLOBAL: o mesmo componente compartilhado pelos quatro módulos,
    // entre o conteúdo rolável e o dock ★. Quando vazia, o próprio host some.
    if (VIBE.filaUI && VIBE.filaUI.el) { root.appendChild(VIBE.filaUI.el()); }

    // dock ★ de favoritos GLOBAL (reforma 2026-07-10): fixo no rodapé, visível
    // em TODAS as abas e views de estação, acima da faixa de status.
    if (VIBE.dock && VIBE.dock.el) { root.appendChild(VIBE.dock.el()); }

    root.appendChild(ui.statusBar().el);
  }

  function marcarModulo(aba) {
    pintarModulos();
    Array.prototype.forEach.call(root.querySelectorAll(".modulo"), function (t) {
      t.classList.toggle("on", t.getAttribute("data-modulo") === aba);
    });
    var g = root.querySelector(".gear");
    if (g) { g.classList.toggle("on", aba === "config"); }
  }

  // Aba «Produzir» atrás da flag de dev: sem ela não há botão nem rota — a
  // navegação cai pro Takes. A conferência mora aqui porque a memória do
  // projeto só fica legível depois que a identidade resolve, bem depois de
  // montar a casca.
  function produzirLigado() {
    try { return !!(VIBE.produzir && VIBE.produzir.ligado && VIBE.produzir.ligado()); }
    catch (e) { return false; }
  }
  function modulosVisiveis() {
    var ligada = produzirLigado();
    var lista = [];
    MODULOS.forEach(function (modulo) {
      if (modulo.id === "produzir" && !ligada) { return; }
      lista.push(modulo);
    });
    return lista;
  }
  // A barra é REPINTADA por atacado (innerHTML + appendChild), nunca operada
  // com removeChild/insertBefore: obra nenhuma pode derrubar a navegação —
  // irAba e abrirFerramenta chamam marcarModulo sem rede embaixo — e a
  // repintura só acontece quando o conjunto de abas realmente muda.
  function pintarModulos() {
    try {
      if (!_tabs) { return false; }
      var lista = modulosVisiveis();
      var assinatura = "";
      lista.forEach(function (modulo) { assinatura += modulo.id + "|"; });
      if (assinatura === _assinaturaAbas) { return true; }
      _assinaturaAbas = assinatura;
      _tabs.innerHTML = "";
      lista.forEach(function (modulo) {
        var b = ui.h("button", "modulo", modulo.nome);
        b.type = "button";
        b.setAttribute("data-modulo", modulo.id);
        b.addEventListener("click", function () { irAba(modulo.id); });
        _tabs.appendChild(b);
      });
      return true;
    } catch (e) { return false; }
  }

  function irAba(aba, semSalvar) {
    if (VIBE.dock && VIBE.dock.recolher) { VIBE.dock.recolher(); }
    var nav = (est.dados() || {}).nav || {};
    aba = normalizarModulo(aba, nav.estacao);
    marcarModulo(aba);
    if (!semSalvar) { est.patch({ nav: { aba: aba } }); }
    if (aba !== "config" && VIBE.env && VIBE.env.isCEP && !_projetoSincronizado) {
      mostrarLendoProjeto();
      checarProjeto();
      return;
    }
    renderAbaResolvida(aba);
    atualizarContextoTopo();
  }

  function renderAbaResolvida(aba) {
    // Transicoes usa scrolls internos. Ao sair da ferramenta, restaura o
    // comportamento rolavel normal das demais abas.
    if (content && content.classList && content.classList.remove) {
      content.classList.remove("pt-host");
    }
    if (aba === "produzir") { renderProduzir(); }
    else if (aba === "takes") { renderTakes(); }
    else if (aba === "livre") { renderLivre(); }
    else if (aba === "config") { renderConfig(); }
  }

  // ---------- módulos planos ----------
  // REDE de migração: só LEITURA, zero escrita. O que estava salvo no disco de
  // ontem (preparar/montar/fluxo/lixo/ausente) é traduzido na hora pro módulo
  // que existe hoje; nenhum projeto salvo é reescrito no boot. Os dois pontos
  // de entrada já passam por aqui: o boot (dev e CEP) e o atualizarStepper que
  // fluxo.js chama.
  function normalizarModulo(aba, estacao) {
    if (aba === "config") { return "config"; }
    if (aba === "takes" || aba === "livre") { return aba; }
    if (aba === "fluxo" && estacao === "finalizar") { return "livre"; }
    // com a flag desligada a aba em obra não existe: quem tinha ela salva cai
    // no Takes em vez de ficar preso numa tela ausente
    return produzirLigado() ? "produzir" : "takes";
  }

  function renderEstacaoLegada(id, destino, titulo, opcoes) {
    var eObj = filtrar(ESTACOES, id);
    if (!eObj) { return null; }
    var bloco = ui.h("section", "modulo-bloco modulo-legado modulo-" + id);
    if (titulo) { bloco.appendChild(ui.h("h2", "modulo-bloco-titulo", titulo)); }
    if (VIBE.estacoes && VIBE.estacoes[id]) {
      guardarDesmontagem(VIBE.estacoes[id](bloco, eObj, opcoes || {}));
      if (VIBE.fluxoFalha && VIBE.fluxoFalha.render) {
        try { VIBE.fluxoFalha.render(bloco.querySelector(".fx-host"), id); } catch (eF) {}
      }
    } else {
      if (ui.emConstrucao) {
        bloco.appendChild(ui.emConstrucao(eObj.familia, eObj.icone, eObj.nome, eObj.fase, ESTACAO_TXT[id]));
      } else {
        bloco.appendChild(ui.h("p", "construcao-desc", eObj.nome + ": conteúdo indisponível."));
      }
    }
    destino.appendChild(bloco);
    return bloco;
  }

  // ---------- TAKES ----------
  function renderTakes() {
    desmontarVistaAtual();
    content.innerHTML = "";
    if (VIBE.views && VIBE.views.takes) {
      guardarDesmontagem(VIBE.views.takes(content, { irAba: irAba }));
      return;
    }
    var head = ui.h("div", "tool-head fam-tea");
    head.appendChild(icons.el("takes", 20));
    head.appendChild(ui.h("b", "tool-name", "Navegador de takes"));
    head.appendChild(ui.ajudaBtn("Todos os takes com hover-scrub, filtros multi-eixo e reclassificação.\nO resultado filtrado vira pool com 1 toque."));
    content.appendChild(head);

    var srch = ui.h("div", "srch", icons.svg("buscar", 14) + '<span>buscar… ("noiva", "prato", fala…)</span>');
    content.appendChild(srch);

    var filtros = [
      ["Pilha", [["✦ Ouro", 43, true], ["◆ Variações", 81, false], ["? Dúvida", 29, false], ["✕ Descartados", 67, false]]],
      ["Tema", [["pessoas", 12, true], ["comida", 5, false], ["ambiente", 8, false], ["detalhe", 3, false]]],
      ["Enquadramento", [["close", 9, false], ["médio", 14, false], ["aberto", 7, false]]],
      ["Movimento", [["estático", 6, false], ["suave", 11, true], ["intenso", 4, false], ["órbita", 2, false]]]
    ];
    filtros.forEach(function (g) {
      var fx = ui.h("div", "fx");
      fx.appendChild(ui.h("div", "fx-lbl", g[0]));
      var ch = ui.h("div", "chips");
      g[1].forEach(function (c) { ch.appendChild(ui.chip(c[0], c[1], c[2], { familia: "vio" })); });
      fx.appendChild(ch);
      content.appendChild(fx);
    });

    content.appendChild(ui.emConstrucao("tea", "takes", "Grid de takes + hover-scrub", "Fase D",
      "O grid navegável (vinheta em hover-scrub por sprites de 12 frames), player do proxy, duplo-clique pra timeline e reclassificação em 1 clique entram na Fase D. Os filtros acima já mostram a gramática (E entre eixos, OU dentro do eixo)."));
  }

  // ---------- LIVRE ----------
  function ferramentaPorId(id) {
    for (var i = 0; i < FERRAMENTAS.length; i++) {
      if (FERRAMENTAS[i].id === id) { return FERRAMENTAS[i]; }
    }
    return null;
  }

  function renderFerramenta(id) {
    desmontarVistaAtual();
    var ferr = ferramentaPorId(id);
    if (!ferr || !VIBE.tools || !VIBE.tools[id]) {
      est.patch({ nav: { ferramenta: null } });
      renderLivre();
      return;
    }
    if (content.classList && content.classList.remove) { content.classList.remove("pt-host"); }
    content.innerHTML = "";
    var cab = ui.h("div", "tool-head gen-tool-head " + ui.famClass(ferr.familia));
    var voltar = ui.h("button", "btn sec gen-voltar", icons.svg("voltar", 15) + " Voltar");
    voltar.type = "button";
    voltar.addEventListener("click", function () {
      est.patch({ nav: { ferramenta: null } });
      renderLivre();
    });
    cab.appendChild(voltar);
    cab.appendChild(ui.h("h2", "gen-tool-titulo", ferr.nome));
    content.appendChild(cab);
    VIBE.tools[id](content, ferr);
  }

  function abrirFerramenta(id) {
    var ferr = ferramentaPorId(id);
    if (!ferr || !VIBE.tools || !VIBE.tools[id]) { return; }
    marcarModulo("livre");
    est.patch({ nav: { aba: "livre", ferramenta: id } });
    renderFerramenta(id);
  }

  function renderLivre() {
    desmontarVistaAtual();
    var navAtual = (est.dados() || {}).nav || {};
    if (navAtual.ferramenta && VIBE.tools && VIBE.tools[navAtual.ferramenta]) {
      renderFerramenta(navAtual.ferramenta);
      return;
    }
    if (content.classList && content.classList.remove) { content.classList.remove("pt-host"); }
    content.innerHTML = "";
    if (VIBE.views && VIBE.views.livre) {
      guardarDesmontagem(VIBE.views.livre(content, { irAba: irAba }));
    }
    else {
      content.appendChild(ui.h("p", "construcao-desc",
        "A aba Livre não carregou (livre.js) — feche e reabra o painel."));
    }
    // Decisão do dono (24/08): a Livre termina nas ferramentas próprias;
    // nenhuma estação legada é montada nesta aba.
  }

  // ---------- CONFIG (⚙) ----------
  function renderConfig() {
    desmontarVistaAtual();
    content.innerHTML = "";
    // a view real do ⚙ mora em ajustes.js (Fase G)
    if (VIBE.ajustes && VIBE.ajustes.render) {
      guardarDesmontagem(VIBE.ajustes.render(content, {}));
      return;
    }
    // fallback mínimo (só se ajustes.js não carregou)
    var head = ui.h("div", "tool-head fam-blu");
    head.appendChild(icons.el("config", 20));
    head.appendChild(ui.h("b", "tool-name", "Ajustes"));
    content.appendChild(head);
    var kv = ui.h("div", "kv");
    kv.innerHTML =
      '<div><span>Ambiente</span><b>' + (VIBE.env.isCEP ? "Premiere (CEP)" : "Navegador (dev)") + "</b></div>" +
      '<div><span>Projeto</span><b class="mono">' + VIBE.config.PROJECT + "</b></div>";
    content.appendChild(kv);
  }

  // ---------- PRODUZIR (obra, atrás da flag de dev) ----------
  function renderProduzir() {
    desmontarVistaAtual();
    content.innerHTML = "";
    if (VIBE.produzirUi && VIBE.produzirUi.render) {
      guardarDesmontagem(VIBE.produzirUi.render(content, { irAba: irAba }));
      return;
    }
    content.appendChild(ui.h("p", "construcao-desc",
      "A aba Produzir não carregou (produzir-ui.js) — feche e reabra o painel."));
  }

  // ---------- a PORTA da aba Produzir (cutover F6 · fatia B2) ----------
  // Todo atalho que apontava para uma estação do fluxo velho entra por aqui, e
  // o pouso é preciso em três passos, nesta ordem de propósito:
  //   1) ABRE a etapa certa da linha ANTES de navegar — assim a aba é pintada
  //      uma vez só, já com o bloco expandido (abrir depois pintaria duas);
  //   2) leva o editor até a aba Produzir;
  //   3) ROLA a tela até o bloco, pela âncora [data-etapa] que a linha pinta.
  //
  // Três armadilhas que esta função existe pra desviar:
  //   - abrirEtapa é TOGGLE (produzir.js:199): chamado com a etapa JÁ aberta,
  //     ele FECHA a etapa. Um atalho repetido não pode fechar o que o editor
  //     acabou de pedir — daí a conferência antes de abrir;
  //   - o id da etapa de decupagem é «decup», não «decupagem»: quem valida é o
  //     registro real, então um id errado vira recusa explícita (false) em vez
  //     de um no-op silencioso;
  //   - já estando na Produzir, chamar irAba REMONTA a aba inteira e leva
  //     junto o áudio em reprodução e os relógios de progresso das etapas
  //     (produzir-ui.js:434). A linha já se repinta sozinha no abrirEtapa —
  //     ela assina o produzir.js —, então aqui não há nada a repintar.
  // E daqui NUNCA sai troca de MODO (R13 / decisão 27): quem manda no modo é o
  // interruptor — e desde o WP5a existe UM modo só (a Fila), então trocar de
  // modo deixou de ser gesto possível. Esta porta continua não tocando nele.
  //
  // WP5a — o pouso passou a ter DOIS destinos, porque o trabalho se mudou:
  //   - 4/5/6/7/8 (música, estilo, fala, resumo, ideia) viraram CARDS
  //     HOSPEDADOS nos grupos da aba Livre, sobre a pool do topo. O atalho
  //     leva à Livre, abre o grupo e rola até o card;
  //   - 1/2/3 (brutos, proxies, decupagem) continuam sendo CAIXAS da Fila:
  //     o atalho leva à Produzir e rola até a caixa — sem MARCAR nada; a
  //     marcação é gesto do editor.
  // O nome da porta fica (são 9 call-sites, vários sem «else»); o destino
  // muda num lugar só, nestas duas tabelas.
  // WP5c: o card não mora mais aberto na aba — cada ex-etapa do Manual virou
  // FERRAMENTA e o trabalho dela acontece dentro do POP-UP dela. A tabela
  // passa a dizer QUAL ferramenta abrir (e qual card rolar até, porque o
  // pop-up do Diretor IA carrega dois).
  var FERRAMENTA_DA_ETAPA = {
    musica: { ferramenta: "diretoria",    card: "musica" },
    estilo: { ferramenta: "diretoria",    card: "ideia" },   // o estilo mora na mini-config da ideia
    ideia:  { ferramenta: "diretoria",    card: "ideia" },
    resumo: { ferramenta: "resumoacervo", card: "resumo" },
    fala:   { ferramenta: "diretoria",    card: "fala" }
  };
  // etapa da linha -> chave da caixa da Fila (produzir-fila.js::caixas)
  var CAIXA_DA_ETAPA = { brutos: "backup", proxies: "proxies", decup: "movimento" };

  // A Livre é do outro dono: nada aqui exige que ela exponha
  // abrirFerramentaPopup. Com a porta presente, a janela da ferramenta abre e
  // a tela rola até o card dentro dela; sem ela, o pouso na aba ainda
  // acontece. Nunca um erro no console por isso.
  //
  // Duas armadilhas, as mesmas da porta da Produzir logo abaixo:
  //   - já estando na Livre, chamar irAba REMONTA a aba inteira (rolagem
  //     perdida, mosaico repintado à toa). A pergunta «já estou lá?» é feita
  //     ao DOM — o mosaico de tiles está na tela? —, não a um nome de classe.
  //     WP5c: perguntar pelo CARD não serve mais, porque o card só existe
  //     enquanto a janela da ferramenta está aberta;
  //   - com uma ferramenta de porta aberta (enquadrar/transições) a Livre
  //     pinta a ferramenta, não o mosaico. O atalho fecha a ferramenta antes,
  //     pelo mesmo caminho do «‹ Voltar» dela.
  function irCardDaLivre(destino) {
    var alvo = '[data-etapa="' + destino.card + '"]';
    var naTela = false;
    try { naTela = !!(document.querySelector && document.querySelector(".lvx-tile")); }
    catch (eNaTela) { naTela = false; }
    if (naTela) {
      // o dock cobre o rodapé, e é de dentro dele que nascem boa parte das
      // recusas (os tiles da Livre): sem recolher, o que a rolagem acabou de
      // trazer fica atrás dele
      if (VIBE.dock && VIBE.dock.recolher) { VIBE.dock.recolher(); }
      marcarModulo("livre");
    } else {
      if (((est.dados() || {}).nav || {}).ferramenta) {
        est.patch({ nav: { ferramenta: null } });
      }
      irAba("livre");
    }
    // A MESMA guarda de projeto do irAba (e do irProduzir logo abaixo): no
    // CEP, enquanto migrarLegado/faxinaAbertura/projetoPronto não rodaram,
    // nenhuma aba pinta — e abrir a janela de uma ferramenta contra um projeto
    // não reconciliado seria pior ainda. A aba já ficou marcada no estado; a
    // janela e a rolagem esperam a leitura terminar.
    if (VIBE.env && VIBE.env.isCEP && !_projetoSincronizado) { return true; }
    try {
      if (VIBE.livre && typeof VIBE.livre.abrirFerramentaPopup === "function") {
        VIBE.livre.abrirFerramentaPopup(destino.ferramenta);
      }
    } catch (ePopup) {}
    rolarAte(alvo);
    return true;
  }

  function irProduzir(etapaId, foco) {
    if (!produzirLigado()) { return false; }
    var linha = VIBE.produzir;
    if (!linha || !linha.abrirEtapa || !linha.etapaPorId || !linha.dados) { return false; }
    var etapa = linha.etapaPorId(String(etapaId == null ? "" : etapaId));
    if (!etapa) { return false; }
    // etapa que se mudou pra Livre: o pouso inteiro é lá, e a linha da Produzir
    // não é tocada (nem a etapa aberta, nem o modo)
    if (FERRAMENTA_DA_ETAPA[etapa.id]) { return irCardDaLivre(FERRAMENTA_DA_ETAPA[etapa.id]); }
    var aberta = "";
    try { aberta = String((linha.dados() || {}).aberta || ""); } catch (eLinha) { aberta = ""; }
    if (aberta !== etapa.id) { linha.abrirEtapa(etapa.id); }
    var navSalvo = (est.dados() || {}).nav || {};
    var jaEhProduzir = normalizarModulo(navSalvo.aba, navSalvo.estacao) === "produzir";
    // A MESMA guarda de projeto do irAba (:436-440). Sem ela, o atalho pintava
    // a Produzir ANTES de migrarLegado/faxinaAbertura/projetoPronto rodarem —
    // e o conserto do checarProjeto não vinha, porque ele só repinta se a tela
    // provisória ainda estiver lá, e o próprio atalho já a tinha substituído.
    // Projeto igual ao da sessão anterior: as etapas verdes do projeto errado
    // ficavam na tela. Delegar ao irAba resolve os dois: ele marca o botão,
    // grava a aba e segura a pintura — quando o projeto termina de ser lido, a
    // aba nasce com a etapa que este atalho já deixou aberta no estado.
    var lendoProjeto = !!(VIBE.env && VIBE.env.isCEP && !_projetoSincronizado);
    if (!jaEhProduzir || lendoProjeto) {
      irAba("produzir");
    } else {
      // o dock cobre o rodapé, e é de dentro dele que nasce boa parte das
      // recusas (os tiles da Livre). O irAba recolhe na primeira linha; por
      // este caminho não passamos por lá, então recolhe aqui — senão a etapa
      // que a rolagem acabou de trazer fica atrás do dock aberto.
      if (VIBE.dock && VIBE.dock.recolher) { VIBE.dock.recolher(); }
      marcarModulo("produzir");
      // só quando a Produzir NÃO está na tela (tela de leitura do projeto,
      // aviso de licença) é que vale pedir a pintura — o mesmo jeito de
      // perguntar de projetoLendoVisivel()/projetoProvisorioVisivel().
      if (!produzirNaTela()) { renderAbaResolvida("produzir"); }
    }
    // rolar só depois de a linha estar de fato na tela: sem ela, a âncora
    // não existe e a rolagem queimaria sem efeito nenhum. São DUAS âncoras
    // possíveis, e a primeira que existir ganha: a caixa da Fila
    // ([data-caixa], o que o editor vê hoje) e a âncora da etapa
    // ([data-etapa], que a linha pinta quando ela está na tela).
    if (produzirNaTela()) {
      var caixa = CAIXA_DA_ETAPA[etapa.id];
      rolarAte(caixa ? '[data-caixa="' + caixa + '"]' : "", foco);
    }
    return true;
  }
  function produzirNaTela() {
    return !!(content && content.querySelector && content.querySelector(".pz-raiz"));
  }
  // Rolar até o bloco é parte do atalho: abrir a etapa e deixar o editor
  // procurando o bloco na tela não é «levar até». Aceita mais de um seletor —
  // a primeira âncora que EXISTIR na tela ganha, e as demais são ignoradas.
  function rolarAte(seletor) {
    if (!document.querySelector) { return; }
    for (var i = 0; i < arguments.length; i++) {
      var alvo = String(arguments[i] == null ? "" : arguments[i]);
      if (!alvo) { continue; }
      var no = null;
      try { no = document.querySelector(alvo); } catch (eSel) { no = null; }
      if (no && no.scrollIntoView) {
        try { no.scrollIntoView({ block: "start" }); } catch (eRolar) {}
        return;
      }
    }
  }

  // O nome fica; o destino muda num lugar só. Dos 9 call-sites deste atalho,
  // UM está vivo (recusa.js) — os outros 8 são código sem host, e 4 deles são
  // um «if (VIBE.nav.irMontarFala) {…}» SEM else: apagar o nome viraria botão
  // morto silencioso. O papel da fala na edição mora no card do Diretor IA;
  // «Decupar fala» ficou reservado à transcrição da seleção.
  function irMontarFala() {
    return irProduzir("fala", '[data-etapa="fala"]');
  }

  // ---------- util ----------
  function filtrar(arr, id) {
    for (var i = 0; i < arr.length; i++) { if (arr[i].id === id) { return arr[i]; } }
    return null;
  }

  function nomeProjetoAtual() {
    var dados = est.dados() || {}, projeto = dados.projeto || {};
    return String(projeto.ultimoNome || "Projeto sem nome");
  }

  function formatarFps(valor) {
    var n = Number(valor || 0);
    if (!n) { return "fps não informado"; }
    var texto = (Math.round(n * 1000) / 1000).toString().replace(".", ",");
    return texto + " fps";
  }

  // Caminho do projeto ativo: o mesmo que a ponte já ancorou no estado. Não
  // existe rota nova pro Premiere só por causa do aviso.
  function caminhoProjetoAtual() {
    var dados = est.dados() || {}, projeto = dados.projeto || {};
    return String(projeto.ultimoPath || "");
  }
  function pintarAvisoAutoSave() {
    if (!avisoAutoSave) { return false; }
    var naPasta = false;
    try {
      naPasta = !!(VIBE.projetoAutoSave &&
        VIBE.projetoAutoSave.naPastaDeAutoSave(caminhoProjetoAtual()));
    } catch (e) { naPasta = false; }
    if (naPasta) {
      avisoAutoSave.innerHTML = icons.svg("aviso", 13) + " " +
        VIBE.projetoAutoSave.AVISO;
      avisoAutoSave.className = "aviso-autosave";
    } else {
      avisoAutoSave.textContent = "";
      avisoAutoSave.className = "aviso-autosave hidden";
    }
    return naPasta;
  }

  function pintarContextoTopo(ctx) {
    if (projetoContexto) { projetoContexto.textContent = "Projeto: " + nomeProjetoAtual(); }
    pintarAvisoAutoSave();
    if (!sequenciaContexto || !ctx) { return ctx || null; }
    var formato = (ctx.w && ctx.h) ? (ctx.w + "×" + ctx.h + " · ") : "";
    sequenciaContexto.textContent = "Sequência: " + ctx.nome + " · " + formato + formatarFps(ctx.fps);
    avisarGradeOrfa(ctx);
    return ctx;
  }

  function avisarGradeOrfa(ctx) {
    if (!ctx || !VIBE.sequenceContext || !VIBE.sequenceContext.gradeOrfaPendente ||
        !VIBE.ponte || !VIBE.ponte.lerMemoria) { return; }
    var orfa = null;
    try { orfa = VIBE.sequenceContext.gradeOrfaPendente(VIBE.ponte.lerMemoria() || {}); }
    catch (e) { orfa = null; }
    if (!orfa || _gradeOrfaAvisada === orfa.chave) { return; }
    _gradeOrfaAvisada = orfa.chave;
    ui.modal({
      titulo: "Grade antiga sem timeline",
      corpo: VIBE.sequenceContext.mensagemGradeOrfa(orfa),
      ok: "Adotar",
      cancelar: "Descartar",
      familia: "lar",
      aoOk: function () {
        VIBE.sequenceContext.decidirGradeOrfa(orfa, ctx, "adotar");
        renderEstadoAtual();
      },
      aoCancelar: function () {
        VIBE.sequenceContext.decidirGradeOrfa(orfa, ctx, "descartar");
        renderEstadoAtual();
      },
      // Fechar no X/fundo não decide pelo editor. A grade segue desligada e a
      // pergunta volta apenas na próxima abertura do painel.
      aoFecharSemEscolha: function () {}
    });
  }

  function atualizarContextoTopo(ctxResolvido) {
    pintarAvisoAutoSave();
    if (!sequenciaContexto) { return Promise.resolve(null); }
    if (ctxResolvido) { return Promise.resolve(pintarContextoTopo(ctxResolvido)); }
    if (!VIBE.sequenceContext || !VIBE.sequenceContext.capturar) {
      sequenciaContexto.textContent = "Sequência: não consegui consultar";
      return Promise.resolve(null);
    }
    sequenciaContexto.textContent = "Sequência: lendo…";
    return VIBE.sequenceContext.capturar("mostrar no topo").then(function (ctx) {
      return pintarContextoTopo(ctx);
    }, function () {
      if (sequenciaContexto) { sequenciaContexto.textContent = "Sequência: nenhuma ativa"; }
      return null;
    });
  }

  function ligarAtualizacaoDeContexto() {
    if (_ouvintesContextoLigados || !window.addEventListener) { return; }
    _ouvintesContextoLigados = true;
    if (!_contextoAssinado && VIBE.sequenceContext && VIBE.sequenceContext.assinar) {
      _contextoAssinado = true;
      VIBE.sequenceContext.assinar(function (evento) {
        if (!evento) { return; }
        if (evento.tipo === "projeto-trocando") {
          _projetoSincronizado = false;
          _gradeOrfaAvisada = "";
          if (projetoContexto) { projetoContexto.textContent = "Projeto: carregando…"; }
          if (sequenciaContexto) { sequenciaContexto.textContent = "Sequência: aguardando o projeto…"; }
          mostrarLendoProjeto();
          try { if (VIBE.dock && VIBE.dock.suspender) { VIBE.dock.suspender(true); } } catch (eDock) {}
          return;
        }
        if (evento.tipo === "projeto-pronto") {
          _projetoSincronizado = true;
          try { if (VIBE.dock && VIBE.dock.suspender) { VIBE.dock.suspender(false); } } catch (eDock2) {}
          if (projetoProvisorioVisivel()) { renderEstadoAtual(); }
          return;
        }
        if (evento.tipo === "contexto" && evento.contexto) {
          atualizarContextoTopo(evento.contexto);
        }
      });
    }
    window.addEventListener("focus", function () {
      checarProjeto(function (_mudou, ok) { if (ok) { atualizarContextoTopo(); } });
    });
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        checarProjeto(function (_mudou, ok) { if (ok) { atualizarContextoTopo(); } });
      }
    });
  }

  // Compatibilidade temporária: fluxo.js ainda chama este nome depois de certas
  // ações. A casca plana apenas redesenha o módulo atual; não recria um trilho.
  function atualizarStepper() {
    var nav = (est.dados() || {}).nav || {};
    var modulo = normalizarModulo(nav.aba, nav.estacao);
    if (modulo !== "config") { renderAbaResolvida(modulo); }
  }

  VIBE.nav = {
    boot: boot, irAba: irAba, irProduzir: irProduzir, irMontarFala: irMontarFala,
    atualizarStepper: atualizarStepper, abrirFerramenta: abrirFerramenta,
    MODULOS: MODULOS,
    ESTACOES: ESTACOES, FERRAMENTAS: FERRAMENTAS, POOLS: POOLS,
    AJUDA_GRUPOS_LIVRE: AJUDA_GRUPOS_LIVRE
  };

  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", boot); }
  else { boot(); }
})();
