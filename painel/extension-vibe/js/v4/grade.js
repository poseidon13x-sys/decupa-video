/* grade.js — assistente "Grade na batida" (spec 2026-07-17).
   3 passos: Música → Conferir → Guardar (wp5e 26/08: o modal GUARDA a grade e
   nunca planta marker — quem põe/tira guia da régua é «Onde os cortes vão
   cair?», em produzir-musica.js). Conferência visual/auditiva ANTES de
   guardar: waveform detalhada, luzinha na batida prevista, chips de candidatos
   de BPM, 1ª batida e drops editáveis. O motor (analisar_trilha.py) e o
   contrato da camada NÃO mudam — a aplicação reusa VIBE.fluxoGrade (fluxo.js). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var PROPORCOES = [
    { f: 0.5,     exato: true  },
    { f: 2,       exato: true  },
    { f: 2 / 3,   exato: false },
    { f: 0.75,    exato: false },
    { f: 4 / 3,   exato: false },
    { f: 1.5,     exato: false }
  ];

  // ================================================================
  //  núcleo puro (testado em brain/tests/test_grade_js.py)
  // ================================================================
  function _candidatosBpm(detectado) {
    var out = [{ bpm: Math.round(detectado), detectado: true, exato: true }], i, b;
    function tem(lista, bpm) {
      for (var k = 0; k < lista.length; k++) { if (lista[k].bpm === bpm) { return true; } }
      return false;
    }
    for (i = 0; i < PROPORCOES.length; i++) {
      b = Math.round(detectado * PROPORCOES[i].f);
      if (b < 60 || b > 200) { continue; }
      if (tem(out, b)) { continue; }
      out.push({ bpm: b, detectado: false, exato: PROPORCOES[i].exato });
      if (out.length >= 6) { break; }
    }
    out.sort(function (a, c) { return a.bpm - c.bpm; });
    return out;
  }

  function _precisaReanalise(bpmAtual, bpmNovo) {
    var razao = bpmNovo / bpmAtual;
    var exatos = [0.25, 0.5, 1, 2, 4], i;
    for (i = 0; i < exatos.length; i++) {
      if (Math.abs(razao - exatos[i]) < 1e-6) { return false; }
    }
    return true;
  }

  function _fmtT(s) {
    if (!(s >= 0)) { s = 0; }
    var m = Math.floor(s / 60), ss = Math.round(s % 60);
    if (ss === 60) { m++; ss = 0; }
    return m + ":" + (ss < 10 ? "0" : "") + ss;
  }

  function _resumoLeigo(g) {
    var drops = g.drops || [], nd = drops.length, i;
    var txtDrops = nd + (nd === 1 ? " drop" : " drops");
    if (nd) {
      var ts = [];
      for (i = 0; i < nd; i++) { ts.push(_fmtT(drops[i])); }
      txtDrops += " (" + ts.join(", ") + ")";
    }
    return "grade de " + g.bpm + " BPM · 1ª batida em " +
      String(g.primeira.toFixed(3)).replace(".", ",") + "s · " +
      txtDrops + " · até o " + g.ateOndeTxt +
      (g.durS > 0 ? " (" + _fmtT(g.durS) + ")" : "");
  }

  function clonar(o) { return JSON.parse(JSON.stringify(o)); }

  function dropsDe(a) {
    var brutos = (a.drops instanceof Array) ? a.drops : (a.drop_s != null ? [a.drop_s] : []);
    var out = [], i, t;
    for (i = 0; i < brutos.length; i++) {
      t = (brutos[i] && typeof brutos[i] === "object") ? Number(brutos[i].t) : Number(brutos[i]);
      if (isFinite(t) && t >= 0) { out.push(t); }
    }
    out.sort(function (x, y) { return x - y; });
    return out;
  }

  function dentro(t, ini, fim) { return isFinite(t) && t >= ini - 1e-9 && t <= fim + 1e-9; }
  function recortarSecoes(secoes, ini, fim) {
    var out = {}, nome, faixa, a, b;
    secoes = secoes || {};
    for (nome in secoes) {
      if (!secoes.hasOwnProperty(nome)) { continue; }
      faixa = secoes[nome];
      if (!(faixa instanceof Array) || faixa.length < 2) { continue; }
      a = Math.max(ini, Number(faixa[0]) || 0);
      b = Math.min(fim, Number(faixa[1]) || 0);
      if (b > a) { out[nome] = [a, b]; }
    }
    return out;
  }
  function recortarFills(fills, ini, fim) {
    var out = [], i, t;
    fills = fills instanceof Array ? fills : [];
    for (i = 0; i < fills.length; i++) {
      t = Number(fills[i] && fills[i].t);
      if (dentro(t, ini, fim)) { out.push(clonar(fills[i])); }
    }
    return out;
  }
  function primeiraNoRecorte(fase, bpm, ini, fim) {
    fase = Number(fase) || 0;
    if (!(bpm > 0)) { return Math.max(ini, fase); }
    var per = 60.0 / bpm;
    if (fase < ini) { fase += Math.ceil((ini - fase) / per - 1e-9) * per; }
    while (fase - per >= ini - 1e-9) { fase -= per; }
    return Math.min(fim, Math.max(ini, fase));
  }
  function snapBatida(t, bpm, fase) {
    t = Number(t) || 0;
    if (!(bpm > 0)) { return t; }
    var per = 60.0 / bpm;
    return fase + Math.round((t - fase) / per) * per;
  }

  // ---- máquina de estados do assistente (pura, serializável) ----
  function _novoEstado(opts) {
    opts = opts || {};
    var mp = opts.musicaProjeto || null, m = mp || opts.musicaBriefing || null;
    var bind = opts.musicaBinding || null;
    var path = m ? (m.sourcePath || m.path || m.caminho || "") : "";
    var sourceIn = Number(m && m.sourceIn), sourceOut = Number(m && m.sourceOut);
    if (!isFinite(sourceIn) || sourceIn < 0) { sourceIn = 0; }
    if (!isFinite(sourceOut) || !(sourceOut > sourceIn)) { sourceOut = null; }
    return {
      passo: 1,
      musica: path ? { path: path, origem: mp ? "projeto" : "briefing" } : null,
      soundtrackId: mp ? (mp.id || null) : null,
      sourceIn: sourceIn, sourceOut: sourceOut,
      snapRecorte: true, analiseValida: !!(mp && mp.analise), gradeValida: false,
      analise: mp && mp.analise ? clonar(mp.analise) : null,
      bpm: null, bpmDetectado: null,
      primeira: 0, drops: [],
      durS: 0, secoes: {}, fills: [],
      manual: false, reanalisando: false, bpmPedido: null, aviso: "",
      ateModo: "musica", ateSegundos: 0,
      camadaId: opts.camadaId || null,
      // grade-alvo desta sessão: id da grade aberta em "conferir / editar";
      // null quando o assistente abriu pra fazer uma grade NOVA.
      editandoGradeId: opts.editandoGradeId || null,
      info: bind ? {
        path: caminhoNormalizado(bind.sourcePath || path),
        sequenceId: bind.sequenceId || "",
        trackItemId: bind.trackItemId || "",
        mediaNodeId: bind.mediaNodeId || "",
        nodeId: bind.mediaNodeId || "",
        track: Number(bind.trackIndex != null ? bind.trackIndex : bind.track) || 0,
        startSeq: Number(bind.startSeq) || 0,
        sourceIn: Number(bind.sourceIn) || 0,
        sourceOut: Number(bind.sourceOut),
        inPoint: Number(bind.sourceIn) || 0,
        origemMusica: "projeto"
      } : null
    };
  }

  function nomeMusicaCurto(p) {
    return nomeMusica(p).replace(/\.[^.]+$/, "");
  }
  function _planoTrocaMusica(st, nova) {
    st = st || {}; nova = nova || {};
    var antiga = caminhoNormalizado(st.musica && st.musica.path);
    var novaPath = caminhoNormalizado(nova.path);
    var info = st.info || {};
    // "trocar" (modal + substituir por identidade) só faz sentido quando há
    // um CLIPE DE VERDADE na timeline por trás da música atual. Uma
    // candidata "do projeto" ainda não confirmada nesta sessão (ou um
    // binding órfão — activeId apontando pro trackItem que um Ctrl+Z
    // desfez) não tem trackItemId/sequenceId nenhum: não existe nada pra
    // proteger, então escolher outra música é uma inserção nova, não uma
    // troca — sem isso, o Premiere recusa pra sempre "não achei a música
    // que seria substituída" e o assistente trava em loop.
    var temClipeReal = !!(info.trackItemId || info.sequenceId);
    var trocar = !!(antiga && novaPath && temClipeReal && antiga.toLowerCase() !== novaPath.toLowerCase());
    return {
      trocar: trocar,
      texto: trocar ? "substituir " + nomeMusicaCurto(antiga) + " por " +
        nomeMusicaCurto(novaPath) : "",
      startSeq: Number(info.startSeq) || 0,
      alvo: trocar ? {
        sourcePath: antiga,
        sequenceId: info.sequenceId || "",
        trackItemId: info.trackItemId || "",
        mediaNodeId: info.mediaNodeId || info.nodeId || "",
        track: Number(info.track) || 0
      } : null
    };
  }

  // Multigrade: escolher outra música NEM SEMPRE é trocar. Com o assistente
  // aberto numa grade ("conferir / editar"), música diferente substitui aquela
  // grade. Aberto SEM grade em edição ("+ Nova grade"), com grades já na
  // timeline, a segunda música é uma grade NOVA — a primeira fica onde está.
  VIBE.gradeDecisao = {
    decidirMusicaEscolhida: function (st, gradesDaSequencia, novaPath) {
      function canon(p) { return String(p || "").replace(/\\/g, "/").toLowerCase(); }
      var aberta = st && st.editandoGradeId ? String(st.editandoGradeId) : "";
      var grades = gradesDaSequencia || [], i;
      if (aberta) {
        for (i = 0; i < grades.length; i++) {
          if (String(grades[i].id) === aberta) {
            return canon(grades[i].fonteAudio) === canon(novaPath) ? "mesma" : "substituir";
          }
        }
        return "substituir";
      }
      // re-confirmar a MESMA música (re-análise, retomar assistente) não cria
      // uma segunda grade idêntica: seguir normal, sem apagar o estado atual.
      if (canon(st && st.musica && st.musica.path) === canon(novaPath)) { return "mesma"; }
      return grades.length ? "adicionar" : "mesma";
    }
  };

  // A grade nova não herda NADA da anterior: trilha, clipe na timeline e
  // análise pertencem à grade que continua lá.
  function _paraGradeNova(st) {
    var s = _novoEstado({});
    s.snapRecorte = st ? st.snapRecorte !== false : true;
    return s;
  }

  function _aoAnalisar(st, a) {
    var s = clonar(st);
    var escolhaEditor = !!(s.reanalisando && s.bpmPedido > 0);
    var confianca = VIBE.portao.confiancaBatida(a, escolhaEditor);
    if (!confianca.ok) { return _aoFalhaAnalise(s, confianca.motivo, a); }
    var sug = Math.round(Number(a.sugestao) || 0);
    var durFonte = Number(a.dur_s) > 0 ? Number(a.dur_s) : (Number(s.durS) || 0);
    var ini = Math.max(0, Number(s.sourceIn) || 0);
    var fim = Number(s.sourceOut);
    if (!isFinite(fim) || !(fim > ini)) { fim = durFonte > ini ? durFonte : ini; }
    if (durFonte > 0) { fim = Math.min(fim, durFonte); }
    s.passo = 2; s.manual = false; s.aviso = "";
    s.bpm = (s.reanalisando && s.bpmPedido) ? s.bpmPedido : sug;
    if (!s.reanalisando || s.bpmDetectado == null) { s.bpmDetectado = sug; }
    s.sourceIn = ini; s.sourceOut = fim;
    s.primeira = primeiraNoRecorte(a.fase_s, s.bpm, ini, fim);
    if (!s.reanalisando) {
      s.drops = dropsDe(a).filter(function (t) { return dentro(t, ini, fim); });
    }
    if (durFonte > 0) { s.durS = durFonte; }
    s.secoes = recortarSecoes(a.secoes, ini, fim);
    s.fills = recortarFills(a.fills, ini, fim);
    s.analiseValida = true; s.gradeValida = true;
    s.analise = {
      bpm: s.bpm, bpmDetectado: s.bpmDetectado,
      firstBeat: s.primeira, dropTimes: s.drops.slice(),
      secoes: clonar(s.secoes), fills: clonar(s.fills),
      sourceIn: ini, sourceOut: fim, sourceDuration: durFonte
    };
    s.reanalisando = false; s.bpmPedido = null;
    return s;
  }

  function _aoFalhaAnalise(st, motivo, a) {
    var s = clonar(st);
    s.passo = 2; s.manual = true; s.reanalisando = false; s.bpmPedido = null;
    s.aviso = String(motivo || "não consegui ler a batida");
    s.bpm = null; s.bpmDetectado = null;
    s.analiseValida = false; s.gradeValida = false; s.analise = null;
    s.drops = []; s.secoes = {}; s.fills = [];
    if (a && Number(a.dur_s) > 0) {
      s.durS = Number(a.dur_s);
      if (!(Number(s.sourceOut) > Number(s.sourceIn || 0))) { s.sourceOut = s.durS; }
    }
    return s;
  }

  function _aoEscolherBpm(st, novo) {
    var s = clonar(st);
    novo = Math.round(Number(novo) || 0);
    if (!(novo > 0)) { return s; }
    if (s.manual || !(s.bpm > 0) || !_precisaReanalise(s.bpm, novo)) {
      // múltiplo exato (ou modo manual): reprojeção local imediata — a fase vale
      s.bpm = novo; s.reanalisando = false; s.bpmPedido = null;
      if (s.manual) {
        s.bpmDetectado = null; s.analiseValida = true; s.gradeValida = true;
        s.analise = { bpm: novo, bpmDetectado: null,
          firstBeat: Number(s.primeira) || Number(s.sourceIn) || 0,
          dropTimes: s.drops.slice(), secoes: {}, fills: [],
          sourceIn: Number(s.sourceIn) || 0,
          sourceOut: Number(s.sourceOut) || Number(s.durS) || 0,
          sourceDuration: Number(s.durS) || 0, origem: "editor" };
      }
    } else {
      // proporção (⅔, ×1,5…) ou digitado: re-detectar a fase pro tempo novo
      s.reanalisando = true; s.bpmPedido = novo;
    }
    return s;
  }

  function _podeAplicar(st) {
    return !!(st && st.analiseValida === true && st.gradeValida === true && Number(st.bpm) > 0);
  }

  function _aoMexerPrimeira(st, t) {
    var s = clonar(st);
    t = Number(t);
    s.primeira = isFinite(t) ? Math.max(Number(s.sourceIn) || 0, t) : (Number(s.sourceIn) || 0);
    if (s.sourceOut != null) { s.primeira = Math.min(s.primeira, Number(s.sourceOut)); }
    s.gradeValida = true;
    return s;
  }

  function _aoMexerDrop(st, idx, t) {
    var s = clonar(st);
    t = Number(t);
    if (idx >= 0 && idx < s.drops.length && isFinite(t) &&
        t >= (Number(s.sourceIn) || 0) && (s.sourceOut == null || t <= Number(s.sourceOut))) {
      s.drops[idx] = t; s.gradeValida = true;
    }
    return s;
  }

  function _aoMexerJanela(st, sourceIn, sourceOut, comSnap) {
    var s = clonar(st), dur = Number(s.durS) || 0;
    var ini = Number(sourceIn), fim = Number(sourceOut), troca;
    if (!isFinite(ini)) { ini = Number(s.sourceIn) || 0; }
    if (!isFinite(fim)) { fim = Number(s.sourceOut); }
    if (!isFinite(fim)) { fim = dur; }
    if (ini > fim) { troca = ini; ini = fim; fim = troca; }
    ini = Math.max(0, ini); fim = Math.max(ini + 0.05, fim);
    if (dur > 0) { ini = Math.min(ini, Math.max(0, dur - 0.05)); fim = Math.min(fim, dur); }
    if (comSnap !== false && s.bpm > 0) {
      ini = snapBatida(ini, s.bpm, Number(s.primeira) || 0);
      fim = snapBatida(fim, s.bpm, Number(s.primeira) || 0);
      ini = Math.max(0, ini); if (dur > 0) { fim = Math.min(dur, fim); }
      if (!(fim > ini)) { fim = Math.min(dur || (ini + 0.05), ini + (60.0 / s.bpm)); }
    }
    if (Math.abs(ini - (Number(s.sourceIn) || 0)) < 1e-9 &&
        Math.abs(fim - Number(s.sourceOut)) < 1e-9) { return s; }
    s.sourceIn = ini; s.sourceOut = fim; s.analiseValida = false; s.gradeValida = false;
    s.analise = null; s.drops = []; s.secoes = {}; s.fills = [];
    return s;
  }

  // camada final = MESMO shape que addPorMusica montava (contrato intocado)
  function _paraCamada(st, info) {
    info = info || {};
    var sourceIn = Number(st.sourceIn);
    if (!isFinite(sourceIn) || sourceIn < 0) { sourceIn = Number(info.inPoint) || 0; }
    var sourceOut = Number(st.sourceOut);
    if (!isFinite(sourceOut) || !(sourceOut > sourceIn)) {
      sourceOut = sourceIn + (Number(info.dur) || Number(st.durS) || 0);
    }
    var durJanela = Math.max(0, sourceOut - sourceIn);
    var offsetTL = (Number(info.startSeq) || 0) - sourceIn;
    var drops = st.drops.slice().sort(function (x, y) { return x - y; });
    var durS = durJanela || Number(info.dur) || Number(st.durS) || 0;
    var fim = Number(info.fimTimeline) > 0 ? Number(info.fimTimeline)
      : (Number(info.startSeq) || 0) + durS;
    var digitada = st.ateModo === "digitada" && Number(st.ateSegundos) > 0;
    return {
      bpm: st.bpm,
      primeiraBatida: offsetTL + (Number(st.primeira) || 0),
      fonteAudio: info.path || (st.musica ? st.musica.path : ""),
      clipeMusicaNodeId: info.nodeId || "",
      clipeMusicaTrackItemId: info.trackItemId || "",
      clipeMusicaSequenceId: info.sequenceId || "",
      clipeMusicaTrack: Number(info.track) || 0,
      clipeMusicaStartSeq: Number(info.startSeq) || 0,
      origemMusica: info.origemMusica || (st.musica ? st.musica.origem : ""),
      duracaoModo: digitada ? "digitada" : "musica",
      duracaoValor: digitada ? Number(st.ateSegundos) : 0,
      musica: {
        dur_s: durS,
        drops: drops,
        drop_s: drops.length ? drops[0] : null,
        secoes: st.secoes || {},
        fills: st.fills || [],
        fase_s: Number(st.primeira) || 0,
        sourceIn: sourceIn,
        sourceOut: sourceOut,
        analise: st.analise ? clonar(st.analise) : null,
        offset_timeline: offsetTL,
        fim_timeline: fim
      }
    };
  }

  // faixa sã de BPM (batidas por minuto), escolhida pelo editor em 20/jul: fora
  // dela não é batida de música. É a MESMA que o lerBpmManual do fluxo aplica ao
  // valor digitado — o TAP e o campo têm que concordar, senão o toque escreveria
  // um número que o criar depois recusa.
  var TAP_BPM_MIN = 40, TAP_BPM_MAX = 300;

  // TAP: mediana dos últimos 8 intervalos (mesma régua do PREPARAR antigo)
  function _tapPush(taps, agora) {
    if (taps.length && agora - taps[taps.length - 1] > 2500) { taps.length = 0; }
    taps.push(agora);
    if (taps.length < 2) { return null; }
    var iv = [], i;
    for (i = Math.max(1, taps.length - 8); i < taps.length; i++) { iv.push(taps[i] - taps[i - 1]); }
    iv.sort(function (a, b) { return a - b; });
    var med = iv.length % 2 ? iv[(iv.length - 1) / 2] : (iv[iv.length / 2 - 1] + iv[iv.length / 2]) / 2;
    // mediana 0 (dois toques no mesmo ms — duplo-clique, mouse com repetição)
    // daria 60000/0 = Infinity no campo; 1 ms daria 60000 BPM. Descarta a leitura
    // impossível em vez de escrever lixo com o botão de criar aceso.
    if (!(med > 0)) { return null; }
    var bpm = Math.round(60000 / med);
    if (bpm < TAP_BPM_MIN || bpm > TAP_BPM_MAX) { return null; }
    return bpm;
  }

  // ================================================================
  //  UI — assistente em 3 passos (mockup-contrato 2026-07-17)
  // ================================================================
  var sessao = null, rascunhoTimer = null;
  // Aceite S4 (26/08): confirmarMusica atravessa QUATRO saltos assíncronos
  // (edicaoPronta → criar a ST → inserir a música → analisar) lendo e
  // escrevendo a variável de módulo `sessao`. Qualquer abrir() no meio do
  // caminho (grade.js::abrir zera `sessao` na primeira linha) fazia a cadeia
  // continuar sobre OUTRA sessão — ou morrer calada. O token é a identidade:
  // quem começou o gesto só escreve se a sessão ainda for a dele.
  var sessaoSeq = 0;
  function tokenDaSessao() { return sessao ? sessao.token : 0; }

  function fluxoGrade() { return VIBE.fluxoGrade || null; }
  function msgErro(e) { return (e && e.message) ? e.message : String(e); }
  // identidade de clipe/sequência da música que o JSX (jsx/editar.jsx) devolve
  // quando o binding memorizado (musicaBinding do projeto, ou rascunho salvo)
  // ficou ÓRFÃO — o Premiere confirma que aquele trackItemId/sequenceId
  // específico não existe mais na timeline (removido numa sessão anterior,
  // Ctrl+Z fora desta sessão, limpeza manual…), mas a MÚSICA (o arquivo)
  // continua escolhida. Mesma família dos BUG2/3/4 de R3/R4
  // (grade-trocar-musica.test.js, commits 1f4f647/d4f9988/8236a02): pede
  // autocura (replantar a mesma música e tentar de novo), não um beco sem
  // saída pro editor.
  function _identidadeOrfaMusica(e) {
    var msg = msgErro(e) || "";
    return /clipe da m.sica mudou|N.o encontrei o clipe da m.sica|trilha da m.sica n.o existe mais|n.o achei a sequ.ncia da m.sica/i.test(msg);
  }
  // traduz os retornos crus do JSX pra linguagem leiga — usado depois que a
  // autocura já tentou e não resolveu; o que sobra pro editor tem que ser
  // instrução, não rastro de erro interno ("ERRO ..." cru na UI = bug, regra
  // da casa).
  function leigoErroMusica(e) {
    var msg = msgErro(e) || "";
    if (/n.o achei a m.sica que seria substitu.da/i.test(msg)) {
      return "Não encontrei a música anterior na timeline pra trocar — pode ter sido removida ou movida. Tente escolher a música de novo.";
    }
    if (_identidadeOrfaMusica(msg)) {
      return "Não encontrei o clipe da música na timeline — pode ter sido removido ou movido. Tente escolher a música de novo.";
    }
    if (/m.sica n.o encontrada|n.o conseguiu importar a m.sica/i.test(msg)) {
      return "Não encontrei o arquivo de música no disco. Confira se ele ainda está no lugar certo.";
    }
    return msg;
  }
  function toast(msg, tipo) { if (VIBE.ui && VIBE.ui.toast) { VIBE.ui.toast(msg, tipo); } }
  function nomeMusica(p) { return String(p || "").replace(/\\/g, "/").split("/").pop() || "música escolhida"; }
  function caminhoNormalizado(p) { return String(p || "").replace(/\\/g, "/"); }
  function urlDeArquivo(p) {
    var u = String(p || "");
    if (u.indexOf("file:") === 0) { return u; }
    return encodeURI("file:///" + u.replace(/\\/g, "/").replace(/^\/+/, ""));
  }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (txt != null) { e.textContent = txt; }
    return e;
  }
  function botao(txt, cls, aoClicar) {
    var b = el("button", cls || "btn sec", txt);
    b.type = "button";
    if (aoClicar) { b.addEventListener("click", aoClicar); }
    return b;
  }
  function fmtSeg(s) { return String((Number(s) || 0).toFixed(3)).replace(".", ","); }

  // ---- rascunho na memória do projeto, chaveado por sequência ----
  // F9A: projeto + sequenceID são o dono. Um rascunho da Ember em outra
  // timeline não pode reaparecer quando o editor abre uma sequência diferente.
  function idProjetoAtual() {
    try { return (VIBE.ponte.projetoAtual && VIBE.ponte.projetoAtual().id) || ""; } catch (e) { return ""; }
  }
  function idSequenciaAtual() {
    try { return String((sessao && sessao.ctx && sessao.ctx.sequenceId) || ""); }
    catch (e) { return ""; }
  }
  function rascunhoAindaNoDono(carimbo) {
    var projetoDono = String(carimbo && carimbo.projetoId || "");
    var sequenciaDona = String(carimbo && carimbo.sequenceId || "");
    var contextoAtual = null, sequenciaHost = "";
    if (projetoDono && idProjetoAtual() !== projetoDono) { return false; }
    try {
      contextoAtual = VIBE.sequenceContext && VIBE.sequenceContext.atual ?
        VIBE.sequenceContext.atual() : null;
      sequenciaHost = String(contextoAtual && contextoAtual.sequenceID || "");
    } catch (e) { sequenciaHost = ""; }
    if (sequenciaDona && sequenciaHost && sequenciaDona !== sequenciaHost) { return false; }
    return true;
  }
  function carimbarEstado() {
    var carimbo = clonar(sessao.st);
    carimbo.projetoId = idProjetoAtual();
    carimbo.sequenceId = idSequenciaAtual();
    carimbo.criadoEm = Date.now();
    return carimbo;
  }
  // Multigrade: o rascunho é por GRADE-ALVO, não por sequência. Duas grades na
  // mesma timeline não podem se sobrescrever no meio do caminho.
  function chaveRascunho(sequenceId, editandoGradeId) {
    return String(sequenceId || "") + "::" + (editandoGradeId ? String(editandoGradeId) : "nova");
  }
  function gradeAlvoAtual() {
    return (sessao && sessao.st && sessao.st.editandoGradeId) || null;
  }
  function gravarRascunhoDaSequencia(carimbo) {
    var sequenceId = String(carimbo && carimbo.sequenceId || ""), mapa = {};
    if (!sequenceId) { return null; }
    mapa[chaveRascunho(sequenceId, carimbo.editandoGradeId)] = carimbo;
    return VIBE.ponte.salvarMemoria({ gradeAssistentePorSequencia: mapa });
  }
  function gravarRascunho(carimbo) {
    if (!rascunhoAindaNoDono(carimbo)) { return null; }
    if (VIBE.projectStore && VIBE.projectStore.salvarTrilha && carimbo.musica && carimbo.musica.path) {
      var salvo = VIBE.projectStore.salvarTrilha({
        id: carimbo.soundtrackId || null,
        sourcePath: caminhoNormalizado(carimbo.musica.path),
        sourceIn: Number(carimbo.sourceIn) || 0,
        sourceOut: carimbo.sourceOut == null ? null : Number(carimbo.sourceOut),
        analise: carimbo.analiseValida ? carimbo.analise : null,
        origem: carimbo.musica.origem || "grade"
      });
      carimbo.soundtrackId = salvo.soundtracks.activeId;
      if (sessao) { sessao.st.soundtrackId = carimbo.soundtrackId; }
      gravarRascunhoDaSequencia(carimbo);
      return salvo;
    }
    return gravarRascunhoDaSequencia(carimbo);
  }
  function salvarRascunho() {
    if (!sessao || !VIBE.ponte || !VIBE.ponte.salvarMemoria) { return; }
    if (rascunhoTimer) { clearTimeout(rascunhoTimer); }
    var carimbo = clonar(sessao.st);
    carimbo.projetoId = idProjetoAtual();
    carimbo.sequenceId = idSequenciaAtual();
    carimbo.criadoEm = Date.now();
    rascunhoTimer = setTimeout(function () {
      rascunhoTimer = null;
      try { gravarRascunho(carimbo); } catch (e) {}
    }, 400);
  }
  function limparRascunho() {
    if (rascunhoTimer) { clearTimeout(rascunhoTimer); rascunhoTimer = null; }
    try {
      var sequenceId = idSequenciaAtual(), alvo = gradeAlvoAtual(), mapa = {};
      if (sequenceId) { mapa[chaveRascunho(sequenceId, alvo)] = { passo: 0,
        projetoId: idProjetoAtual(), sequenceId: sequenceId,
        editandoGradeId: alvo, criadoEm: Date.now() }; }
      if (sequenceId) { VIBE.ponte.salvarMemoria({ gradeAssistentePorSequencia: mapa }); }
    } catch (e) {}
  }
  function lerRascunho(editandoGradeId) {
    try {
      var mem = VIBE.ponte.lerMemoria() || {};
      var sequenceId = idSequenciaAtual();
      var r = sequenceId && (mem.gradeAssistentePorSequencia || {})[
        chaveRascunho(sequenceId, editandoGradeId)];
      return r && String(r.sequenceId || "") === sequenceId &&
        VIBE.portao.rascunhoAproveitavel(r, idProjetoAtual(), Date.now()) ? r : null;
    } catch (e) { return null; }
  }

  // ---- estado carregado de uma camada existente (editar reabre no passo 2) ----
  function estadoDeCamada(cam) {
    var mus = cam.musica || {};
    var offset = Number(mus.offset_timeline) || 0;
    var st = _novoEstado({});
    st.passo = 2;
    st.camadaId = cam.id;
    st.editandoGradeId = cam.id || null;
    st.musica = { path: cam.fonteAudio || "", origem: cam.origemMusica || "timeline" };
    st.soundtrackId = cam.soundtrackId || null;
    st.sourceIn = mus.sourceIn != null ? Number(mus.sourceIn) : Math.max(0, -offset);
    st.sourceOut = mus.sourceOut != null ? Number(mus.sourceOut) :
      (st.sourceIn + (Number(mus.dur_s) || 0));
    st.bpm = Number(cam.bpm) || null;
    st.bpmDetectado = Number(cam.bpm) || null;
    st.primeira = Math.max(0, (Number(cam.primeiraBatida) || 0) - offset);
    st.drops = dropsDe(mus);
    st.durS = Number(mus.dur_s) || 0;
    st.secoes = mus.secoes || {};
    st.fills = mus.fills || [];
    st.analise = mus.analise || null;
    st.analiseValida = !!st.analise;
    st.gradeValida = true;
    st.ateModo = cam.duracaoModo === "digitada" ? "digitada" : "musica";
    st.ateSegundos = Number(cam.duracaoValor) || 0;
    st.info = {
      path: cam.fonteAudio || "", nodeId: cam.clipeMusicaNodeId || "",
      trackItemId: cam.clipeMusicaTrackItemId || "",
      // _paraCamada grava sequenceId e track junto do resto da identidade do
      // clipe (mapa §_paraCamada) — sem eles de volta, aplicarJanelaNoHost
      // (que EXIGE info.sequenceId && info.trackItemId) recusa toda
      // atualização de grade já plantada com "Não encontrei o clipe da
      // música na timeline", mesmo a música estando exatamente ali.
      sequenceId: cam.clipeMusicaSequenceId || "",
      track: Number(cam.clipeMusicaTrack) || 0,
      startSeq: offset + st.sourceIn, inPoint: st.sourceIn,
      dur: Math.max(0, st.sourceOut - st.sourceIn),
      origemMusica: cam.origemMusica || "timeline",
      fimTimeline: Number(mus.fim_timeline) || 0
    };
    return st;
  }

  // ---- barra de progresso honesta (rótulo + relógio que nunca para) ----
  function mostrarProgresso(rotulo) {
    esconderProgresso();
    if (!sessao || !sessao.progHost) { return; }
    var box = el("div", "gd-prog");
    var bar = el("div", "gd-prog-bar"); bar.appendChild(el("i", null));
    var lbl = el("div", "gd-prog-lbl", rotulo);
    box.appendChild(bar); box.appendChild(lbl);
    sessao.progHost.appendChild(box);
    var t0 = Date.now();
    sessao.progTimer = setInterval(function () {
      if (!box.isConnected) { esconderProgresso(); return; }
      lbl.textContent = rotulo + " " + Math.round((Date.now() - t0) / 1000) + "s";
    }, 500);
    sessao.progEl = box;
  }
  function esconderProgresso() {
    if (!sessao) { return; }
    if (sessao.progTimer) { clearInterval(sessao.progTimer); sessao.progTimer = null; }
    if (sessao.progEl && sessao.progEl.parentNode) { sessao.progEl.parentNode.removeChild(sessao.progEl); }
    sessao.progEl = null;
  }

  // ---- pré-escuta no próprio painel (Audio do Chromium + RAF na luzinha) ----
  function pararAudio() {
    if (!sessao) { return; }
    if (sessao.raf) { cancelAnimationFrame(sessao.raf); sessao.raf = null; }
    if (sessao.audio) { try { sessao.audio.pause(); } catch (e) {} }
    sessao.tocando = false;
    if (sessao.btnTocar) { sessao.btnTocar.textContent = "▶ tocar"; }
  }
  function tocarPausar() {
    if (!sessao) { return; }
    if (sessao.tocando) { pararAudio(); return; }
    var s = sessao.st;
    if (!s.musica || !s.musica.path) { toast("Sem arquivo de música pra tocar.", "info"); return; }
    try {
      if (!sessao.audio) {
        sessao.audio = new Audio(urlDeArquivo(s.musica.path));
        sessao.audio.addEventListener("error", function () {
          pararAudio();
          toast("Não consegui tocar este arquivo aqui no painel — a conferência visual continua valendo.", "info");
        });
        sessao.audio.addEventListener("ended", function () { pararAudio(); });
      }
      var iniEscuta = Number(s.sourceIn) || 0;
      var fimEscuta = Number(s.sourceOut);
      if (!(fimEscuta > iniEscuta)) { fimEscuta = Number(s.durS) || 0; }
      if (!(sessao.posEscuta >= iniEscuta) || (fimEscuta > iniEscuta && sessao.posEscuta >= fimEscuta)) {
        sessao.posEscuta = iniEscuta;
      }
      try { sessao.audio.currentTime = sessao.posEscuta; } catch (eSeek) {}
      var p = sessao.audio.play();
      if (p && p.catch) {
        p.catch(function () {
          pararAudio();
          toast("Não consegui tocar este arquivo aqui no painel — a conferência visual continua valendo.", "info");
        });
      }
      sessao.tocando = true;
      if (sessao.btnTocar) { sessao.btnTocar.textContent = "pausar"; }
      var passoRaf = function () {
        if (!sessao || !sessao.tocando || !sessao.audio) { return; }
        sessao.posEscuta = sessao.audio.currentTime || 0;
        if (fimEscuta > iniEscuta && sessao.posEscuta >= fimEscuta) {
          try { sessao.audio.currentTime = iniEscuta; } catch (eVolta) {}
          sessao.posEscuta = iniEscuta;
          if (sessao.wv) { sessao.wv.setPlayhead(iniEscuta); }
          pararAudio();
          return;
        }
        if (sessao.wv) { sessao.wv.setPlayhead(sessao.posEscuta); }
        sessao.raf = requestAnimationFrame(passoRaf);
      };
      sessao.raf = requestAnimationFrame(passoRaf);
    } catch (e) {
      toast("Não consegui tocar a música aqui no painel.", "info");
    }
  }
  function buscarEscuta(t) {
    if (!sessao) { return; }
    var ini = Number(sessao.st.sourceIn) || 0, fim = Number(sessao.st.sourceOut);
    sessao.posEscuta = Math.max(ini, Number(t) || 0);
    if (fim > ini) { sessao.posEscuta = Math.min(fim, sessao.posEscuta); }
    if (sessao.audio) { try { sessao.audio.currentTime = sessao.posEscuta; } catch (e) {} }
    if (sessao.wv) { sessao.wv.setPlayhead(sessao.posEscuta); }
  }

  // ================================================================
  //  render
  // ================================================================
  // Stepper (padronização visual 17/ago/2026): três passos com a MESMA
  // anatomia — bolinha do número + rótulo — e três estados distinguíveis de
  // relance: feito (tique), atual (aceso, aria-current) e pendente (neutro).
  // Antes era um pill azul mais dois textos soltos, sem cara de stepper.
  function stepperEl(passo) {
    // wp5e (26/08): o 3º passo se chama «Guardar» — o modal GRAVA a grade no
    // projeto e para por aí. Quem põe (ou tira) guia da régua é «Onde os cortes
    // vão cair?» no card «música e batida». «Aplicar» prometia régua.
    var nomes = ["Música", "Conferir", "Guardar"], wrap = el("div", "gd-stepper"), i;
    wrap.setAttribute("role", "list");
    wrap.setAttribute("aria-label", "Passos da grade na batida");
    for (i = 0; i < 3; i++) {
      var atual = (i + 1) === passo, feito = (i + 1) < passo;
      var p = el("span", "gd-step" + (atual ? " on" : "") + (feito ? " done" : ""));
      p.setAttribute("role", "listitem");
      if (atual) { p.setAttribute("aria-current", "step"); }
      p.appendChild(el("i", "gd-step-num", feito ? "✓" : String(i + 1)));
      p.appendChild(el("span", "gd-step-lbl", nomes[i]));
      wrap.appendChild(p);
    }
    return wrap;
  }

  // tile de ícone da casa (mesma anatomia do .fx-chk da Preparar): quadradinho
  // arredondado com o SVG do set. Sem VIBE.icons carregado ele fica vazio —
  // decorativo, nunca essencial pra entender a tela.
  function tileIcone(nome, classe, tamanho) {
    var t = el("span", classe);
    try {
      if (VIBE.icons && VIBE.icons.svg) { t.innerHTML = VIBE.icons.svg(nome, tamanho || 16); }
    } catch (e) {}
    t.setAttribute("aria-hidden", "true");
    return t;
  }

  // caixa padronizada: tile + (rótulo pequeno / nome forte). Substitui o
  // "do projeto: nome.mp3" corrido, que não tinha ritmo tipográfico nenhum.
  function caixaEl(icone, rotulo, nome) {
    var c = el("div", "gd-fonte gd-caixa");
    c.appendChild(tileIcone(icone, "gd-caixa-ic", 16));
    var txt = el("span", "gd-caixa-txt");
    txt.appendChild(el("span", "gd-caixa-rot", rotulo));
    txt.appendChild(el("b", "gd-caixa-nome", nome));
    c.appendChild(txt);
    return c;
  }

  function render() {
    if (!sessao) { return; }
    var host = sessao.host;
    pararAudio();
    esconderProgresso();
    if (sessao.wv) { sessao.wv.destruir(); sessao.wv = null; }
    sessao.audio = null;
    host.innerHTML = "";
    var cab = el("div", "gd-cab");
    cab.appendChild(tileIcone("montar", "gd-cab-ic", 15));
    cab.appendChild(el("b", "gd-titulo", "Grade na batida"));
    cab.appendChild(botao("fechar", "btn-mini gd-fechar", function () { fechar(); }));
    host.appendChild(cab);
    host.appendChild(stepperEl(sessao.st.passo));
    var linhaST = linhaSequenciaDeTrabalho();
    if (linhaST) { host.appendChild(linhaST); }
    sessao.progHost = el("div", "gd-prog-host");
    if (sessao.st.passo === 1) { renderPasso1(host); }
    else if (sessao.st.passo === 2) { renderPasso2(host); }
    else { renderPasso3(host); }
    host.appendChild(sessao.progHost);
  }

  // Sem isto, «Uma que está no projeto» abria um passo vazio em projeto novo: só
  // aparecia a música que o painel já tinha guardado antes.
  function listarMusicasDoProjeto(host, s) {
    var ponte = VIBE.ponte;
    if (!sessao || sessao.origemInicial !== "projeto" || !ponte || !ponte.evalJsx || !ponte.jsonDe) { return; }
    var lista = el("div", "gd-chips gd-origens"), minha = sessao;
    host.appendChild(lista);
    Promise.resolve().then(function () { return ponte.evalJsx("editarMusicasDoProjeto", []); })
      .then(function (r) {
        var info = ponte.jsonDe(r), atual = caminhoNormalizado((s.musica && s.musica.path) || "");
        var musicas = ((info && info.musicas) || []).filter(function (m) {
          return m && m.path && caminhoNormalizado(m.path) !== atual;
        });
        if (sessao !== minha || !musicas.length) { return; }
        lista.appendChild(el("span", "gd-origens-rot", "No projeto"));
        musicas.forEach(function (m) {
          lista.appendChild(botao(m.nome || nomeMusica(m.path), "gd-chip", function () {
            confirmarMusica({ path: m.path, origem: "projeto" });
          }));
        });
      })["catch"](function () {});
  }

  // ---- PASSO 1 — música ----
  function renderPasso1(host) {
    var s = sessao.st;
    host.appendChild(el("p", "gd-note",
      "Escolha a música — eu coloco na sequência (se ainda não está) e leio a batida sozinho."));
    if (s.musica && (s.musica.origem === "briefing" || s.musica.origem === "projeto") && s.musica.path) {
      host.appendChild(caixaEl("audio",
        s.musica.origem === "projeto" ? "do projeto" : "do briefing",
        nomeMusica(s.musica.path)));
      host.appendChild(botao("Usar esta música e ler a batida",
        "btn cta fam-tea gd-btn-grande gd-btn-pri", function () {
          confirmarMusica({ path: s.musica.path, origem: s.musica.origem,
            infoPronta: s.info && s.info.trackItemId ? s.info : null });
        }));
    }
    listarMusicasDoProjeto(host, s);
    // grupo rotulado: as duas origens alternativas eram chips soltos atrás de um
    // "outras origens:" perdido no meio — agora são um bloco com título próprio.
    var outras = el("div", "gd-chips gd-origens");
    outras.appendChild(el("span", "gd-origens-rot", "Outras origens"));
    outras.appendChild(botao("escolher arquivo…", "gd-chip", escolherArquivo));
    outras.appendChild(botao("clipe selecionado na timeline", "gd-chip", usarClipeSelecionado));
    host.appendChild(outras);
    host.appendChild(el("p", "gd-mini",
      "quando terminar de ler a batida, o passo 2 abre pronto pra você conferir de olho e de ouvido."));
    consumirOrigemInicial(s);
  }

  // Quem abriu o assistente já pode ter perguntado a origem lá fora (a etapa
  // «Música e batida» da aba Produzir abre com essa pergunta e hospeda esta
  // tela dentro dela). Nesse caso o passo 1 dispara a MESMA ação do chip
  // correspondente, em vez de pedir a resposta de novo — UMA vez por sessão:
  // um redesenho do passo 1 (remontar, voltar de uma tela) não pode reabrir a
  // janela de arquivo nem reler o clipe sozinho. Sem origemInicial nada disso
  // acontece e o passo 1 continua exatamente como sempre foi.
  function consumirOrigemInicial(s) {
    if (!sessao || !sessao.origemInicial) { return; }
    var inicial = sessao.origemInicial;
    if (sessao.origemUsada) {
      // wp5h / aceite S4 (26/08): confirmar a música CRIA ou ATIVA a sequência
      // de trabalho, e a troca de sequência redesenha o assistente — o passo 1
      // voltava PARADO esperando um clique que já tinha sido dado (a música
      // escolhida foi justamente o que disparou a criação da ST). Na Fila
      // («configuro tudo antes, sem gates») isso vira beco.
      //
      // Medição de 26/08 (S4 «armar», origem ARQUIVO): a retomada valia só pra
      // origem «projeto» e o beco continuou. O critério certo não é a ORIGEM,
      // é se ainda há efeito colateral a repetir: com o CAMINHO da música já
      // na mão não há janela do sistema pra reabrir nem clipe pra reler — em
      // QUALQUER origem. Sem o caminho, arquivo/timeline continuam inertes.
      // Uma vez a mais por sessão, nunca um laço de re-análises.
      if (sessao.origemRetomada || sessao.confirmando) { return; }
      if (!(s && s.musica && s.musica.path)) { return; }
      sessao.origemRetomada = true;
      confirmarMusica({ path: s.musica.path, origem: s.musica.origem,
        infoPronta: s.info && s.info.trackItemId ? s.info : null });
      return;
    }
    sessao.origemUsada = true;
    if (inicial === "arquivo") { escolherArquivo(); return; }
    if (inicial === "timeline") { usarClipeSelecionado(); return; }
    if (inicial === "projeto" && s && s.musica && s.musica.path) {
      confirmarMusica({ path: s.musica.path, origem: s.musica.origem,
        infoPronta: s.info && s.info.trackItemId ? s.info : null });
    }
  }

  function escolherArquivo() {
    // porta única de escolher música (som-ui.js): no Mac o <input type="file">
    // do CEP volta sem f.path (ou abre o Finder com tudo cinza) e a escolha
    // morria calada — a porta usa showOpenDialogEx com filtro vazio e nunca
    // falha em silêncio. Fora do Mac ela mesma cai no <input> de sempre.
    if (VIBE.somArquivo && VIBE.somArquivo.escolherMusica) {
      VIBE.somArquivo.escolherMusica(function (p) {
        confirmarMusica({ path: p, origem: "arquivo" });
      }, function (m) { if (m) { toast(m, "info"); } });
      return;
    }
    var inp = document.createElement("input");
    inp.type = "file"; inp.accept = "audio/*,.wav,.mp3,.aif,.aiff,.m4a"; inp.style.display = "none";
    inp.addEventListener("change", function () {
      var f = inp.files && inp.files[0], path = f && (f.path || f.name);
      if (inp.parentNode) { inp.parentNode.removeChild(inp); }
      if (!path) { return; }
      confirmarMusica({ path: path, origem: "arquivo" });
    });
    document.body.appendChild(inp); inp.click();
  }

  function usarClipeSelecionado() {
    var ponte = VIBE.ponte;
    Promise.resolve().then(function () { return ponte.evalJsx("editarTrilhaSelecionada", []); }).then(function (r) {
      var info = ponte.jsonDe(r);
      if (!info || !info.path) { throw new Error("Selecione o clipe da música na timeline."); }
      confirmarMusica({ path: caminhoNormalizado(info.path), origem: "timeline", infoPronta: {
        path: caminhoNormalizado(info.path), nodeId: info.mediaNodeId || info.nodeId || "",
        mediaNodeId: info.mediaNodeId || info.nodeId || "", trackItemId: info.trackItemId || "",
        sequenceId: info.sequenceId || "", track: Number(info.track),
        startSeq: Number(info.startSeq) || 0,
        inPoint: Number(info.sourceIn != null ? info.sourceIn : info.inPoint) || 0,
        sourceIn: Number(info.sourceIn != null ? info.sourceIn : info.inPoint) || 0,
        sourceOut: Number(info.sourceOut), dur: Number(info.dur) || 0, origemMusica: "timeline"
      } });
    }).catch(function (e) {
      toast(msgErro(e) || "Selecione o clipe da música na timeline.", "info");
    });
  }

  function gradesDaSequencia() {
    var fg = fluxoGrade();
    try { return (fg && fg.gradesDaSequencia && fg.gradesDaSequencia()) || []; }
    catch (e) { return []; }
  }
  // ST (26/08): em qual sequência a estação está trabalhando (a cópia de
  // trabalho) e de qual origem ela veio — é o fluxo quem sabe (alvoAtual)
  function sequenciaDeTrabalhoAtual() {
    var fg = fluxoGrade();
    try { return (fg && fg.alvoAtual) ? fg.alvoAtual() : null; } catch (e) { return null; }
  }
  function ehDecupagemST(alvo) {
    try { return !!(VIBE.sequenciaTrabalho && VIBE.sequenciaTrabalho.ehDecupagem(alvo)); }
    catch (e) { return false; }
  }
  // linha stateful do card: «Trabalhando em «X [IDEIA A]» (a partir de «X»)»
  function linhaSequenciaDeTrabalho() {
    var api = VIBE.sequenciaTrabalho, id = idSequenciaAtual(), frase = "";
    try { frase = (api && api.fraseTrabalho && id) ? api.fraseTrabalho(id) : ""; } catch (e) { frase = ""; }
    if (!frase) { return null; }
    var p = el("p", "gd-st fx-note");
    p.textContent = frase;
    return p;
  }

  function confirmarMusica(m) {
    // Aceite S4 (26/08, 3ª rodada): NENHUM caminho de clique pode terminar
    // mudo. Recusar é permitido; recusar em silêncio, não — o editor clicava
    // em «Usar esta música e ler a batida» e o card ficava idêntico, sem toast,
    // sem erro, sem «analisando a batida…».
    if (!sessao) {
      toast("O assistente da batida foi fechado. Reabra «Música e batida» e tente de novo.", "info");
      return;
    }
    if (sessao.confirmando) {
      toast("Já estou lendo essa música — só um instante.", "info");
      return;
    }
    // a sessão ainda é a minha? Identidade pelo OBJETO (o token seria uma
    // segunda verdade): quem começou o gesto só escreve na sessão dele
    var minhaSessao = sessao, meuToken = tokenDaSessao();
    function minha() { return sessao === minhaSessao && tokenDaSessao() === meuToken; }
    var ponte = VIBE.ponte, fg = fluxoGrade();
    m.path = caminhoNormalizado(m.path);
    // "adicionar": o assistente não está editando grade nenhuma e já existem
    // grades na timeline — esta música vira uma grade NOVA, sem modal de troca
    // e sem herdar a trilha/clipe da anterior.
    if (VIBE.gradeDecisao.decidirMusicaEscolhida(sessao.st, gradesDaSequencia(),
        m.path) === "adicionar") {
      sessao.st = _paraGradeNova(sessao.st);
    }
    var planoTroca = _planoTrocaMusica(sessao.st, m);
    if (planoTroca.trocar && !m._trocaConfirmada) {
      VIBE.ui.modal({
        titulo: "Trocar música",
        corpo: planoTroca.texto + ". Vou manter o ponto da timeline e refazer a grade desta região.",
        ok: "Substituir e analisar",
        cancelar: "Voltar",
        familia: "lar",
        aoOk: function () {
          m._trocaConfirmada = true;
          if (sessao) { sessao.confirmando = false; }
          confirmarMusica(m);
        },
        aoCancelar: function () { if (sessao) { sessao.confirmando = false; } }
      });
      sessao.confirmando = true;   // o modal na tela JÁ é o gesto em voo
      return;
    }
    var musicaAntes = sessao.st.musica ? clonar(sessao.st.musica) : null;
    sessao.st.musica = { path: m.path, origem: m.origem || "briefing" };
    // Aceite S4 (26/08, 2ª rodada): ativar a ST reaproveitada redesenha o
    // passo 1 no MEIO deste gesto, e o redesenho chamava a retomada — dois
    // «Trabalhando em «IDEIA C»» com 288 ms de diferença e duas cadeias
    // brigando pela mesma sessão. Enquanto o gesto está no ar, ninguém começa
    // outro; quem redesenha só desenha.
    sessao.confirmando = true;
    // solta na PRÓPRIA sessão, sempre: se dependesse de `minha()`, um remonte
    // no meio do gesto deixaria a flag presa em true e o próximo clique seria
    // recusado para sempre (hipótese (a) do aceite S4)
    function soltarGesto() { minhaSessao.confirmando = false; }
    mostrarProgresso("analisando a batida…");
    var projetoP = (fg && fg.capturarIdentidade) ? fg.capturarIdentidade() : Promise.resolve(null);
    var prep;
    if (m.infoPronta) { prep = Promise.resolve(m.infoPronta); }
    else if (ponte && ponte.disponivel && ponte.disponivel()) {
      prep = Promise.resolve().then(function () {
        // a música cai na SEQUÊNCIA DE TRABALHO — a guarda do fluxo cria a ST
        // (popup de formato por cima de tudo) quando a ativa é decupagem ou
        // qualquer sequência que não é do plugin (regra do dono, 26/08)
        return (fg && fg.edicaoPronta) ? fg.edicaoPronta({ escrever: true, motivo: "musica" }) : true;
      }).then(function (ok) {
        if (!ok) { throw { gdParou: true }; }
        var alvoST = sequenciaDeTrabalhoAtual();
        if (alvoST && alvoST.sequenceId) {
          // guarda do painel (o jsx também recusa): nunca numa decupagem
          if (ehDecupagemST({ id: alvoST.sequenceId, nome: alvoST.sequenceName })) {
            throw new Error("«" + alvoST.sequenceName + "» é uma sequência de decupagem — a música só entra numa cópia de trabalho");
          }
          sessao.ctx.sequenceId = alvoST.sequenceId;
          sessao.ctx.sequenceName = alvoST.sequenceName;
          sessao.ctx.origem = alvoST.origem || null;
        }
        return ponte.evalJsx("editarInserirMusica", [m.path, String(planoTroca.startSeq),
          planoTroca.alvo ? JSON.stringify(planoTroca.alvo) : "",
          VIBE.env.atalhoDesfazer(), String((alvoST && alvoST.sequenceId) || "")]).then(function (r) {
          var ins = ponte.jsonDe(r);
          if (ins && ins.path) {
            return { path: caminhoNormalizado(ins.path), nodeId: ins.mediaNodeId || ins.nodeId || "",
              mediaNodeId: ins.mediaNodeId || ins.nodeId || "", trackItemId: ins.trackItemId || "",
              sequenceId: ins.sequenceId || "", track: Number(ins.track),
              startSeq: Number(ins.startSeq) || 0,
              inPoint: Number(ins.sourceIn != null ? ins.sourceIn : ins.inPoint) || 0,
              sourceIn: Number(ins.sourceIn != null ? ins.sourceIn : ins.inPoint) || 0,
              sourceOut: Number(ins.sourceOut), dur: Number(ins.dur) || 0, origemMusica: m.origem };
          }
          return { path: m.path, nodeId: "", startSeq: 0, inPoint: 0, dur: 0, origemMusica: m.origem };
        // .catch (não o 2º arg de .then): jsonDe(r) LANÇA pra resposta "ERRO
        // ..." (não-JSON) — isso acontece DENTRO do handler de sucesso acima,
        // então só um .catch encadeado pega; o 2º arg de .then só pegaria uma
        // rejeição da promise do evalJsx em si (ex.: falha de comunicação).
        }).catch(function (eIns) {
          if (planoTroca.trocar) {
            // o clipe que a troca ia proteger pode ter sido removido da
            // timeline sem o projeto saber (limpeza manual, sessão anterior,
            // Ctrl+Z fora desta sessão — mesma família dos BUG2/3/4 de R3/R4).
            // Antes de devolver um erro cru pro editor, autocura 1x na hora:
            // tenta a MESMA música nova como inserção fresca (sem
            // "substituir" — nada real pra proteger, já que o alvo não foi
            // achado). Só cai no gdTroca de sempre (revert + aviso leigo) se
            // isso TAMBÉM falhar — nunca dois cliques pra um caso recuperável.
            return ponte.evalJsx("editarInserirMusica", [m.path, String(planoTroca.startSeq), "",
              VIBE.env.atalhoDesfazer(), String(idSequenciaAtual())])
              .then(function (r2) {
                var ins2 = ponte.jsonDe(r2);
                if (!ins2 || !ins2.trackItemId) { throw new Error("inserção fresca sem trackItemId"); }
                return { path: caminhoNormalizado(ins2.path), nodeId: ins2.mediaNodeId || ins2.nodeId || "",
                  mediaNodeId: ins2.mediaNodeId || ins2.nodeId || "", trackItemId: ins2.trackItemId || "",
                  sequenceId: ins2.sequenceId || "", track: Number(ins2.track),
                  startSeq: Number(ins2.startSeq) || 0,
                  inPoint: Number(ins2.sourceIn != null ? ins2.sourceIn : ins2.inPoint) || 0,
                  sourceIn: Number(ins2.sourceIn != null ? ins2.sourceIn : ins2.inPoint) || 0,
                  sourceOut: Number(ins2.sourceOut), dur: Number(ins2.dur) || 0, origemMusica: m.origem };
              }).catch(function () {
                throw { gdTroca: true, message: msgErro(eIns) };
              });
          }
          toast("Não consegui colocar a música na sequência (" + leigoErroMusica(eIns) +
            ") — sigo lendo a batida, mas confira a trilha antes de montar.", "info");
          return { path: m.path, nodeId: "", startSeq: 0, inPoint: 0, dur: 0, origemMusica: m.origem };
        });
      });
    } else {
      prep = Promise.resolve({ path: m.path, nodeId: "", startSeq: 0, inPoint: 0, dur: 0, origemMusica: m.origem });
    }
    Promise.all([prep, projetoP]).then(function (rs) {
      if (!minha()) { throw { gdOutraSessao: true }; }
      sessao.st.info = rs[0];
      if (rs[0]) {
        // o in/out do clipe só preenche recorte VAZIO — nunca atropela o
        // começo/fim que o editor já arrastou na onda (bug medido 17/08).
        var temRecorteFeito = Number(sessao.st.sourceOut) > (Number(sessao.st.sourceIn) || 0);
        if (!temRecorteFeito) {
          sessao.st.sourceIn = Number(rs[0].sourceIn != null ? rs[0].sourceIn : rs[0].inPoint) || 0;
          if (Number(rs[0].sourceOut) > sessao.st.sourceIn) { sessao.st.sourceOut = Number(rs[0].sourceOut); }
        }
      }
      sessao.projeto = rs[1];
      try { gravarRascunho(carimbarEstado()); }
      catch (eMemoria) {
        throw { gdMemoria: true, message: "Não consegui guardar esta música no projeto. " + msgErro(eMemoria) };
      }
      var args = [ponte.BRAIN + "/editar/analisar_trilha.py", rs[0].path, "--completa"];
      return fg ? fg.analisarTrilha(args) : Promise.reject(new Error("abra a etapa «Música e batida» primeiro"));
    }).then(function (a) {
      if (!minha()) { return; }
      soltarGesto();
      esconderProgresso();
      if (!a) {
        // análise vazia era o terceiro jeito de sumir em silêncio: o passo 1
        // ficava congelado com a música escolhida e nenhuma explicação
        toast("Li a música mas não recebi a batida de volta. Tente «Usar esta música e ler a batida» de novo.", "erro");
        render();
        return;
      }
      sessao.st = _aoAnalisar(sessao.st, a);
      salvarRascunho();
      render();               // passo 2 abre pronto (auto-avança)
    }).catch(function (e) {
      // sessão trocada no meio: quem assumiu é quem desenha (nunca as duas)
      if (e && e.gdOutraSessao) { return; }
      if (!minha()) { return; }
      soltarGesto();
      esconderProgresso();
      if (e && e.gdParou) {
        // Aceite S4 (26/08): AQUI o assistente parava calado. A guarda da
        // edição (fluxo.js::edicaoProntaPraGrade) recusou — ela avisa o porquê
        // — mas o passo 1 ficava congelado, e congelado com o texto de ANTES
        // da sequência de trabalho nascer. Redesenhar é obrigatório: é o
        // render que atualiza «Trabalhando em «X»» e devolve o botão vivo.
        render();
        return;
      }
      if (e && e.gdTroca) {
        sessao.st.musica = musicaAntes;
        // a troca falhou porque o trackItemId/sequenceId em sessao.st.info NÃO
        // existe de verdade na timeline (JSX acabou de confirmar isso). Manter
        // esse info "real" pro próximo clique faz _planoTrocaMusica decidir
        // "trocar" de novo, tentar de novo, falhar de novo — loop pra sempre
        // (BUG4, R4). Derruba só a identidade órfã; o path sobrevive pra UI.
        sessao.st.info = musicaAntes ?
          { path: musicaAntes.path, nodeId: "", startSeq: 0, inPoint: 0,
            dur: (sessao.st.info && Number(sessao.st.info.dur)) || 0,
            origemMusica: musicaAntes.origem } : null;
        toast("Não troquei a música. " + leigoErroMusica(e), "erro");
        render();
        return;
      }
      if (e && e.gdMemoria) { toast(e.message, "erro"); render(); return; }
      sessao.st.info = sessao.st.info ||
        { path: m.path, nodeId: "", startSeq: 0, inPoint: 0, dur: 0, origemMusica: m.origem };
      sessao.st = _aoFalhaAnalise(sessao.st, msgErro(e));
      salvarRascunho();
      render();               // MESMA tela do passo 2, em modo manual
    });
  }

  // ---- PASSO 2 — conferir (o coração; também é o único modo manual) ----
  // v2 anti-overwhelming (mockup-contrato 2026-07-17, commit 583107e): onda
  // quieta, transporte em 1 linha, BPM protagonista, resumo de 1 linha com os
  // "ajustes finos" recolhidos, UM botão grande. Arrastar na onda vale SEMPRE.
  function renderPasso2(host) {
    var s = sessao.st;
    if (s.manual) {
      var aviso = el("div", "gd-aviso");
      aviso.appendChild(el("b", null, /confiável|confianca|confiança/i.test(s.aviso || "")
        ? "não achei batida confiável" : "não consegui ler a batida"));
      aviso.appendChild(el("span", null,
        " — bata o TAP ou digite o BPM e arraste a linha azul até a 1ª batida. (" + (s.aviso || "sem detalhe") + ")"));
      host.appendChild(aviso);
    }
    // waveform + luzinha (arrastar 1ª batida/drops na onda, aberto ou fechado)
    var wvHost = el("div", "gd-wv-host");
    host.appendChild(wvHost);
    var wv = VIBE.waveform.criar(wvHost, { durS: s.durS || 0, altura: 96 });
    sessao.wv = wv;
    wv.setJanela(s.sourceIn, s.sourceOut == null ? s.durS : s.sourceOut);
    wv.aoMexerJanela(function (sourceIn, sourceOut, tipo) {
      // snap SÓ no release (":fim") — snapar a cada mousemove puxava a alça
      // de volta pra batida no meio do arrasto e o FIM ficava "impegável"
      // (regressão medida 17/08; spec em brain/tests/test_som_recorte_js.py)
      var soltou = String(tipo || "").slice(-4) === ":fim";
      sessao.st = _aoMexerJanela(sessao.st, sourceIn, sourceOut,
        soltou ? sessao.st.snapRecorte : false);
      buscarEscuta(sessao.st.sourceIn);
      atualizarPasso2(false);
    });
    wv.aoArrastarPrimeira(function (t) {
      sessao.st = _aoMexerPrimeira(sessao.st, t);
      atualizarPasso2(true);
    });
    wv.aoMexerDrop(function (i, t) {
      sessao.st = _aoMexerDrop(sessao.st, i, t);
      atualizarPasso2(true);
    });
    wv.aoClicar(function (t) { buscarEscuta(t); });
    if (s.musica && s.musica.path) { wv.setPeaksDe(s.musica.path, function () {}); }

    // transporte em 1 linha: tocar · luzinha · legenda · contagem à direita
    var transporte = el("div", "gd-transporte");
    sessao.btnTocar = botao("▶ tocar", "gd-chip gd-tocar", tocarPausar);
    transporte.appendChild(sessao.btnTocar);
    if (wv.luzEl && wv.luzEl.parentNode) { wv.luzEl.parentNode.removeChild(wv.luzEl); }
    if (wv.luzEl) { transporte.appendChild(wv.luzEl); }
    transporte.appendChild(el("span", "gd-mini", "luzinha = batida prevista"));
    sessao.contagemEl = el("span", "gd-mini gd-direita", "");
    transporte.appendChild(sessao.contagemEl);
    host.appendChild(transporte);

    // ações em destaque (pedido do dono 26/08): as três ações que ele mais usa
    // viviam escondidas — o «re-analisar este recorte» só aparecia na linha do
    // recorte quando a análise caía, e os dois «marcar aqui» moravam dentro do
    // accordion «ajustes finos», que nasce FECHADO. Agora sobem pra logo
    // abaixo da onda, ao lado do «▶ tocar». MESMOS handlers de sempre: aqui só
    // mudou o lugar e o destaque, não existe segunda implementação.
    sessao.destaqueEl = el("div", "gd-acoes-destaque");
    host.appendChild(sessao.destaqueEl);

    // zona protagonista: a pergunta do momento (BPM)
    var hero = el("div", "gd-hero");
    hero.appendChild(el("div", "gd-hero-titulo", "O BPM tá certo? ouça — não casou, troque:"));
    sessao.chipsBpmHost = el("div", "gd-chips");
    hero.appendChild(sessao.chipsBpmHost);
    sessao.tapInfoEl = el("div", "gd-mini", "");
    hero.appendChild(sessao.tapInfoEl);
    sessao.digitarHost = el("div", "gd-chips gd-digitar", "");
    sessao.digitarHost.style.display = "none";
    hero.appendChild(sessao.digitarHost);
    host.appendChild(hero);

    // resumo de 1 linha + "ajustes finos" recolhido (estado só na sessão)
    sessao.resumoEl = el("div", "gd-resumo");
    host.appendChild(sessao.resumoEl);
    sessao.recorteEl = el("div", "gd-resumo");
    host.appendChild(sessao.recorteEl);
    sessao.finosEl = el("div", "gd-finos");
    host.appendChild(sessao.finosEl);

    // A ação de aplicar só nasce depois que há uma grade válida. Confiança zero
    // mantém TAP e BPM digitado abertos, mas não oferece um botão verde falso.
    sessao.ctaHost = el("div", "gd-cta-host");
    host.appendChild(sessao.ctaHost);
    montarCta();
    // links discretos (botões com cara de link, decisão do mockup)
    var links = el("div", "gd-links");
    links.appendChild(botao("‹ trocar música", "gd-link", function () {
      sessao.st.passo = 1; salvarRascunho(); render();
    }));
    // o «re-analisar» discreto que ficava aqui saiu: virou o botão em destaque
    // «↻ re-analisar este recorte» logo abaixo da onda (montarDestaque). Dois
    // atalhos pro MESMO handler é justamente o escondido/duplicado que o dono
    // mandou tirar (pedido 26/08).
    host.appendChild(links);

    atualizarPasso2(false);
  }

  function montarCta() {
    var host = sessao && sessao.ctaHost, s = sessao && sessao.st;
    if (!host) { return; }
    host.innerHTML = "";
    if (!_podeAplicar(s)) { return; }
    // wp5e: o passo 3 se chama «Guardar» — «aplicar» prometia régua
    host.appendChild(botao("Continuar › guardar", "gd-cta", function () {
      if (!(sessao.st.bpm > 0)) { toast("Digite o BPM (ou bata o TAP) antes de continuar.", "info"); return; }
      if (!sessao.st.analiseValida) {
        toast("Re-analise este recorte antes de continuar.", "info"); return;
      }
      sessao.st.passo = 3; salvarRascunho(); render();
    }));
  }

  // atualização fina do passo 2 (sem reconstruir a waveform); o resumo
  // re-renderiza a cada mexida (arrasto, chip, marcar, remover)
  function atualizarPasso2(veioDoArrasto) {
    if (!sessao || sessao.st.passo !== 2) { return; }
    var s = sessao.st;
    if (sessao.wv) {
      sessao.wv.setJanela(s.sourceIn, s.sourceOut == null ? s.durS : s.sourceOut);
      sessao.wv.setGrade(s.analiseValida ? (s.bpm || 0) : 0, s.primeira);
      if (!veioDoArrasto) {
        sessao.wv.setPrimeira(s.analiseValida ? s.primeira : null);
        sessao.wv.setDrops(s.analiseValida ? s.drops.slice() : []);
      }
    }
    if (sessao.chipsBpmHost) { montarChipsBpm(); }
    if (sessao.destaqueEl) { montarDestaque(); }
    if (sessao.resumoEl) { montarResumo(); }
    if (sessao.recorteEl) { montarRecorte(); }
    if (sessao.finosEl) { montarFinos(); }
    if (sessao.contagemEl) { montarContagem(); }
    montarCta();
    salvarRascunho();
  }

  // resumo curtinho dos drops pro rótulo do botão em destaque: sem drop
  // nenhum ele diz "nenhum" (a mesma palavra dos ajustes finos), com um diz a
  // hora e com vários diz quantos — o botão não pode virar uma lista.
  function txtDropsCurto() {
    var d = sessao.st.drops || [];
    if (!d.length) { return "nenhum"; }
    if (d.length === 1) { return _fmtT(d[0]); }
    return d.length + " drops";
  }

  // linha de ações em destaque, logo abaixo da onda. Re-desenha junto com o
  // resto do passo 2 (mesma família de montarResumo/montarRecorte/montarFinos)
  // porque os rótulos mostram o VALOR de agora: marcar, arrastar na onda ou
  // re-analisar atualiza o botão na hora.
  function montarDestaque() {
    var d = sessao.destaqueEl, s = sessao.st;
    if (!d) { return; }
    d.innerHTML = "";
    var bRe = botao("↻ re-analisar este recorte", "gd-acao-pri", reanalisarDoZero);
    bRe.setAttribute("aria-label", "re-analisar a batida deste recorte");
    d.appendChild(bRe);
    var b1 = botao("1ª batida · " + fmtSeg(s.primeira) + "s · marcar aqui", "gd-acao-pri", marcarPrimeiraAgora);
    b1.setAttribute("aria-label", "marcar 1ª batida onde a música está");
    d.appendChild(b1);
    var b2 = botao("drop · " + txtDropsCurto() + " · marcar aqui", "gd-acao-pri", marcarDropAgora);
    b2.setAttribute("aria-label", "marcar drop onde a música está");
    d.appendChild(b2);
  }

  function montarRecorte() {
    var r = sessao.recorteEl, s = sessao.st;
    var ini = Number(s.sourceIn) || 0, fim = Number(s.sourceOut);
    if (!(fim > ini)) { fim = Number(s.durS) || ini; }
    r.innerHTML = "";
    r.appendChild(document.createTextNode("recorte "));
    r.appendChild(el("b", null, _fmtT(ini) + " → " + _fmtT(fim)));
    r.appendChild(document.createTextNode(" · "));
    r.appendChild(botao("snap na batida: " + (s.snapRecorte ? "ligado" : "desligado"), "gd-chip", function () {
      sessao.st.snapRecorte = !sessao.st.snapRecorte;
      montarRecorte(); salvarRascunho();
    }));
    // o «re-analisar este recorte» que morava aqui (e só quando a análise
    // caía) subiu pra linha de destaque, ao lado do «▶ tocar» — ver
    // montarDestaque(). Mesmo handler, um botão só na tela.
  }

  function montarChipsBpm() {
    var hostChips = sessao.chipsBpmHost, s = sessao.st, i;
    hostChips.innerHTML = "";
    if (s.bpmDetectado > 0) {
      var cands = _candidatosBpm(s.bpmDetectado);
      for (i = 0; i < cands.length; i++) {
        (function (c) {
          var rot = String(c.bpm) + (c.detectado ? " · detectado" : "");
          hostChips.appendChild(botao(rot, "gd-chip" + (s.bpm === c.bpm ? " on" : ""), function () {
            escolherBpm(c.bpm);
          }));
        })(cands[i]);
      }
    } else if (s.bpm > 0) {
      hostChips.appendChild(botao(String(s.bpm), "gd-chip on", function () {}));
    }
    hostChips.appendChild(botao("TAP", "gd-chip ghost", aoTap));
    hostChips.appendChild(botao("digitar…", "gd-chip ghost", mostrarDigitarBpm));
  }

  function txtAteOnde() {
    var s = sessao.st;
    return (s.ateModo === "digitada" && s.ateSegundos > 0)
      ? String(s.ateSegundos).replace(".", ",") + "s"
      : "o fim da música";
  }

  function montarResumo() {
    var r = sessao.resumoEl, s = sessao.st, i;
    r.innerHTML = "";
    if (!s.analiseValida) {
      r.appendChild(el("b", null, "batida e drops aguardam nova leitura"));
      return;
    }
    r.appendChild(document.createTextNode("1ª batida "));
    r.appendChild(el("b", null, fmtSeg(s.primeira) + "s"));
    var nd = s.drops.length;
    r.appendChild(document.createTextNode(" · "));
    r.appendChild(el("b", null, nd ? nd + (nd === 1 ? " drop" : " drops") : "nenhum drop"));
    if (nd) {
      var ts = [];
      for (i = 0; i < nd; i++) { ts.push(_fmtT(s.drops[i])); }
      r.appendChild(document.createTextNode(" (" + ts.join(", ") + ")"));
    }
    r.appendChild(document.createTextNode(" · até "));
    r.appendChild(el("b", null, txtAteOnde()));
    r.appendChild(botao("ajustes finos " + (sessao.finosAberto ? "▴" : "▾"), "gd-abrir", function () {
      sessao.finosAberto = !sessao.finosAberto;
      montarResumo(); montarFinos();
    }));
  }

  // accordion "ajustes finos": as 3 linhas de sempre, compactas, rótulo à
  // esquerda — os handlers são os MESMOS da tela antiga, só realocados
  function montarFinos() {
    var f = sessao.finosEl, s = sessao.st;
    f.style.display = sessao.finosAberto ? "" : "none";
    f.innerHTML = "";
    if (!sessao.finosAberto) { return; }
    // os dois «marcar aqui» que moravam AQUI viraram botões em destaque logo
    // abaixo da onda (montarDestaque) — pedido do dono 26/08. O que sobra aqui
    // é o que sempre foi informação: o valor de agora, os chips ✕ dos drops e
    // a dica de que dá pra arrastar direto na onda.
    var l1 = el("div", "gd-linha");
    l1.appendChild(el("span", "gd-rot", "1ª batida"));
    l1.appendChild(el("b", "gd-num", fmtSeg(s.primeira) + "s"));
    l1.appendChild(el("small", "gd-mini", "ou arraste a linha azul"));
    f.appendChild(l1);
    var l2 = el("div", "gd-linha");
    l2.appendChild(el("span", "gd-rot", "drops"));
    sessao.dropsHost = el("span", "gd-drops");
    l2.appendChild(sessao.dropsHost);
    montarChipsDrops();
    l2.appendChild(el("small", "gd-mini", "ou arraste o traço vermelho"));
    f.appendChild(l2);
    var l3 = el("div", "gd-linha");
    l3.appendChild(el("span", "gd-rot", "até onde"));
    sessao.ateHost = el("span", "gd-ate");
    l3.appendChild(sessao.ateHost);
    montarChipsAte();
    f.appendChild(l3);
  }

  function montarContagem() {
    var c = sessao.contagemEl, s = sessao.st;
    c.innerHTML = "";
    if (!s.analiseValida) { c.appendChild(document.createTextNode("re-analise para contar")); return; }
    if (!(s.bpm > 0)) { c.appendChild(document.createTextNode("sem BPM, sem marcadores")); return; }
    var per = (60.0 / s.bpm) * passoPadrao();
    var n = Math.floor((fimLocal() - s.primeira) / per) + 1;
    if (!(n > 0)) { n = 0; }
    c.appendChild(el("b", null, String(n)));
    c.appendChild(document.createTextNode(" marcadores"));
  }

  function montarChipsDrops() {
    var hostD = sessao.dropsHost, s = sessao.st, i;
    hostD.innerHTML = "";
    if (!s.drops.length) { hostD.appendChild(el("span", "gd-mini", "nenhum")); }
    for (i = 0; i < s.drops.length; i++) {
      (function (idx) {
        var chip = el("span", "gd-drop-chip", _fmtT(s.drops[idx]) + " ");
        var x = botao("✕", "gd-drop-x", function () {
          sessao.st.drops.splice(idx, 1);
          atualizarPasso2(false);
        });
        x.setAttribute("aria-label", "remover drop em " + _fmtT(s.drops[idx]));
        chip.appendChild(x);
        hostD.appendChild(chip);
      })(i);
    }
  }

  function montarChipsAte() {
    var hostA = sessao.ateHost, s = sessao.st;
    hostA.innerHTML = "";
    hostA.appendChild(botao("fim da música", "gd-chip" + (s.ateModo === "musica" ? " on" : ""), function () {
      sessao.st.ateModo = "musica"; atualizarPasso2(false);
    }));
    hostA.appendChild(botao("digitar duração…", "gd-chip" + (s.ateModo === "digitada" ? " on" : ""), function () {
      var seg = janelaDigitar("Quantos segundos de grade?", s.ateSegundos || "");
      if (seg == null) { return; }
      var v = parseFloat(String(seg).replace(",", "."));
      if (!(v > 0)) { toast("Digite um número de segundos maior que zero.", "info"); return; }
      sessao.st.ateModo = "digitada"; sessao.st.ateSegundos = v;
      atualizarPasso2(false);
    }));
    if (s.ateModo === "digitada" && s.ateSegundos > 0) {
      hostA.appendChild(el("span", "gd-num", String(s.ateSegundos).replace(".", ",") + "s"));
    }
  }

  function janelaDigitar(rotulo, valorInicial) {
    // prompt nativo funciona no CEP e no Chrome do harness — 1 campo, leigo
    try { return window.prompt(rotulo, valorInicial == null ? "" : String(valorInicial)); }
    catch (e) { return null; }
  }

  function mostrarDigitarBpm() {
    var hostDig = sessao.digitarHost;
    if (!hostDig) { return; }
    hostDig.style.display = "";
    hostDig.innerHTML = "";
    hostDig.appendChild(el("span", "gd-mut", "BPM digitado:"));
    var inp = el("input", "gd-input");
    inp.type = "text"; inp.value = sessao.st.bpm > 0 ? String(sessao.st.bpm) : "";
    hostDig.appendChild(inp);
    hostDig.appendChild(botao("usar este BPM", "gd-chip", function () {
      var v = Math.round(parseFloat(String(inp.value || "").replace(",", ".")));
      if (!(v >= 30 && v <= 300)) { toast("Digite um BPM entre 30 e 300.", "info"); return; }
      hostDig.style.display = "none";
      escolherBpm(v);
    }));
    try { inp.focus(); } catch (e) {}
  }

  function escolherBpm(novo) {
    if (!sessao) { return; }
    sessao.st = _aoEscolherBpm(sessao.st, novo);
    if (sessao.st.reanalisando) { reanalisar(novo); }
    else { atualizarPasso2(false); }
  }

  function reanalisar(bpmNovo) {
    var s = sessao.st, fg = fluxoGrade(), ponte = VIBE.ponte;
    if (!fg) { sessao.st.reanalisando = false; sessao.st.bpmPedido = null; return; }
    mostrarProgresso("re-ancorando no seu BPM…");
    var args = [ponte.BRAIN + "/editar/analisar_trilha.py", s.musica.path,
      "--completa", "--bpm-travado", String(bpmNovo)];
    fg.analisarTrilha(args).then(function (a) {
      if (!sessao) { return; }
      esconderProgresso();
      sessao.st = _aoAnalisar(sessao.st, a);
      atualizarPasso2(false);
    }, function (e) {
      if (!sessao) { return; }
      esconderProgresso();
      // falhou → mantém o estado anterior (o BPM antigo continua valendo)
      sessao.st.reanalisando = false; sessao.st.bpmPedido = null;
      toast("Não consegui re-ancorar no BPM novo — mantive tudo como estava. (" + msgErro(e) + ")", "erro");
      atualizarPasso2(false);
    });
  }

  function reanalisarDoZero() {
    var s = sessao.st;
    if (!s.musica || !s.musica.path) { toast("Escolha a música primeiro.", "info"); return; }
    // NÃO re-confirma a música: aquele caminho pode abrir grade NOVA (apagando
    // recorte/BPM/drops do editor) e sobrescrever o recorte pelo in/out do
    // clipe. Aqui só releio a batida, mantendo o estado inteiro.
    var fg = fluxoGrade(), ponte = VIBE.ponte;
    if (!fg) { toast("Abra a etapa «Música e batida» primeiro.", "info"); return; }
    mostrarProgresso("relendo a batida no recorte…");
    var args = [ponte.BRAIN + "/editar/analisar_trilha.py", s.musica.path, "--completa"];
    if (s.bpm > 0) { args.push("--bpm-travado", String(s.bpm)); }
    fg.analisarTrilha(args).then(function (a) {
      if (!sessao) { return; }
      esconderProgresso();
      sessao.st = _aoAnalisar(sessao.st, a);
      atualizarPasso2(false);
    }, function (e) {
      if (!sessao) { return; }
      esconderProgresso();
      sessao.st.reanalisando = false; sessao.st.bpmPedido = null;
      toast("Não consegui ler a batida neste recorte — mantive tudo como estava. (" + msgErro(e) + ")", "erro");
      atualizarPasso2(false);
    });
  }

  function aoTap() {
    if (!sessao) { return; }
    var bpm = _tapPush(sessao.taps, Date.now());
    if (sessao.tapInfoEl) {
      sessao.tapInfoEl.textContent = bpm
        ? ("TAP: " + bpm + " BPM (" + sessao.taps.length + " batidas) — parou de bater, eu uso esse BPM")
        : "continua batendo no ritmo da música…";
    }
    if (!bpm) { return; }
    if (sessao.tapTimer) { clearTimeout(sessao.tapTimer); }
    sessao.tapTimer = setTimeout(function () {
      if (!sessao) { return; }
      if (sessao.tapInfoEl) { sessao.tapInfoEl.textContent = ""; }
      escolherBpm(bpm);
    }, 1500);
  }

  function marcarPrimeiraAgora() {
    if (!sessao) { return; }
    var t = Number(sessao.posEscuta) || 0;
    if (!(t > 0)) {
      toast("Toque a música (ou clique na onda) até a 1ª batida, depois marque.", "info");
      return;
    }
    sessao.st = _aoMexerPrimeira(sessao.st, t);
    atualizarPasso2(false);
  }

  function marcarDropAgora() {
    if (!sessao) { return; }
    var t = Number(sessao.posEscuta) || 0;
    if (!(t > 0)) {
      toast("Toque a música (ou clique na onda) até o ponto do drop, depois marque.", "info");
      return;
    }
    var s = sessao.st, i;
    for (i = 0; i < s.drops.length; i++) {
      if (Math.abs(s.drops[i] - t) < 0.05) { toast("Esse drop já está marcado em " + _fmtT(t) + ".", "info"); return; }
    }
    s.drops.push(t);
    s.drops.sort(function (a, b) { return a - b; });
    atualizarPasso2(false);
  }

  function passoPadrao() {
    var fg = fluxoGrade();
    if (fg && fg.passoPadrao) {
      try { return Number(fg.passoPadrao()) || 1; } catch (e) { return 1; }
    }
    return 1;
  }

  function fimLocal() {
    var s = sessao.st;
    var fimRecorte = Number(s.sourceOut);
    if (!(fimRecorte > (Number(s.sourceIn) || 0))) { fimRecorte = Number(s.durS) || 0; }
    if (s.ateModo === "digitada" && s.ateSegundos > 0) {
      var f = s.primeira + s.ateSegundos;
      return fimRecorte > 0 ? Math.min(f, fimRecorte) : f;
    }
    return fimRecorte > 0 ? fimRecorte : (s.primeira + 300);   // sem duração conhecida: horizonte de 5 min
  }

  // ---- PASSO 3 — aplicar ----
  function renderPasso3(host) {
    var s = sessao.st;
    var digitada = s.ateModo === "digitada" && s.ateSegundos > 0;
    var resumo = el("div", "gd-fonte");
    resumo.appendChild(el("div", null, _resumoLeigo({
      bpm: s.bpm, primeira: s.primeira, drops: s.drops,
      ateOndeTxt: digitada ? "ponto digitado (" + String(s.ateSegundos).replace(".", ",") + "s)" : "fim da música",
      durS: digitada ? 0 : Math.max(0, Number(s.sourceOut) - (Number(s.sourceIn) || 0))
    })));
    resumo.appendChild(el("div", "gd-mini",
      "grade guardada no projeto (o Diretor e o Montar usam ela). As guias da batida só entram na régua " +
      "quando você escolher «Automático, na batida» em «Onde os cortes vão cair?» — " +
      "analisar não planta marker nenhum."));
    host.appendChild(resumo);
    var acoes = el("div", "gd-acoes");
    acoes.appendChild(botao("‹ voltar", "btn sec", function () {
      sessao.st.passo = 2; salvarRascunho(); render();
    }));
    // um rótulo só: «Atualizar a grade na sequência» prometia mexer na régua da
    // timeline — e a partir do wp5e isto aqui só GRAVA a grade no projeto.
    var aplicarBtn = botao("Guardar a grade",
      "btn cta fam-tea gd-btn-grande gd-btn-pri", function () { aplicar(aplicarBtn); });
    acoes.appendChild(aplicarBtn);
    host.appendChild(acoes);
  }

  function aplicar(btn) {
    var fg = fluxoGrade();
    if (!fg || !fg.aplicarCamada) {
      toast("A etapa «Música e batida» não está aberta — abra ela e tente de novo.", "erro");
      return;
    }
    var s = sessao.st;
    if (!(s.bpm > 0)) { toast("Digite o BPM (ou bata o TAP) antes de aplicar.", "info"); return; }
    if (!s.analiseValida) { toast("Re-analise este recorte antes de aplicar.", "info"); return; }
    var ancora = s.info ? (Number(s.info.startSeq) || 0) : 0;
    var infoAntes = clonar(s.info || {}), recorteAplicado = false;
    function restaurarRecorte() {
      if (!recorteAplicado) { return Promise.resolve(); }
      recorteAplicado = false;
      var ini = Number(infoAntes.sourceIn != null ? infoAntes.sourceIn : infoAntes.inPoint) || 0;
      var fim = Number(infoAntes.sourceOut);
      if (!(fim > ini)) { fim = ini + (Number(infoAntes.dur) || 0); }
      return aplicarJanelaCom(infoAntes, ini, fim);
    }
    if (btn) { btn.setAttribute("disabled", "1"); }
    aplicarJanelaNoHostComAutocura().then(function (infoRelida) {
      if (!sessao) { throw new Error("O editor de trilha foi fechado."); }
      recorteAplicado = !!(VIBE.ponte && VIBE.ponte.disponivel && VIBE.ponte.disponivel());
      sessao.st.info = infoRelida || sessao.st.info || {};
      var extra = _paraCamada(sessao.st, sessao.st.info);
      extra.soundtrackId = sessao.st.soundtrackId || "";
      extra._janelaMusicaAnterior = infoAntes;
      // modo "manter": se as guias já estão na régua, ficam em sincronia; senão a
      // grade só é guardada — plantar é gesto do editor («Usar markers da batida»)
      return fg.aplicarCamada(extra, sessao.st.camadaId, ancora, sessao.projeto || null,
        undefined, { modo: "manter" });
    }).then(function (r) {
      if (r && r.ok) { recorteAplicado = false; return r; }
      return restaurarRecorte().then(function () { return r; });
    }).then(function (r) {
      if (btn) { btn.removeAttribute("disabled"); }
      if (!sessao) { return; }
      if (r && (r.ok || r.pendente)) {
        if (VIBE.briefing && VIBE.briefing.absorver) {
          VIBE.briefing.absorver({ bpm: sessao.st.bpm, legacyLayerId: sessao.st.camadaId || "",
            soundtrackId: sessao.st.soundtrackId || "" });
        }
        limparRascunho();
        fechar({ gradeGuardada: true, bpm: Number(sessao.st.bpm) || 0 });
      }
      // cancelado no aviso de posição → fica no passo 3, nada aplicado
    }).catch(function (e) {
      restaurarRecorte().then(function () {
        if (btn) { btn.removeAttribute("disabled"); }
        toast(leigoErroMusica(e), "erro");
      }, function (eVolta) {
        if (btn) { btn.removeAttribute("disabled"); }
        toast("A Grade não entrou e eu também não consegui restaurar o recorte anterior. (" + msgErro(eVolta) + ")", "erro");
      });
    });
  }

  // aplicarJanelaNoHost, com autocura: se a identidade do clipe memorizada
  // (sessao.st.info — vinda de musicaBinding, de um rascunho salvo, ou de um
  // "infoPronta" do passo 1) ficou órfã — o Premiere confirma que aquele
  // trackItemId/sequenceId específico não existe mais —, replanta a MESMA
  // música (editarInserirMusica é idempotente por caminho: se já existir um
  // clipe com esse arquivo na timeline, devolve ele mesmo; senão importa e
  // insere fresco) e tenta aplicar a janela 1x mais com a identidade nova,
  // no MESMO clique. Só propaga o erro (leigo) se isso TAMBÉM falhar.
  function aplicarJanelaNoHostComAutocura() {
    return aplicarJanelaNoHost().catch(function (e) {
      if (!_identidadeOrfaMusica(e)) { throw e; }
      var s = sessao && sessao.st, ponte = VIBE.ponte;
      var path = caminhoNormalizado((s && s.info && s.info.path) || (s && s.musica && s.musica.path));
      if (!s || !ponte || !ponte.evalJsx || !path) { throw e; }
      var startSeq = s.info ? (Number(s.info.startSeq) || 0) : 0;
      return ponte.evalJsx("editarInserirMusica", [path, String(startSeq), "",
        VIBE.env.atalhoDesfazer(), String((s.info && s.info.sequenceId) || idSequenciaAtual())]).then(function (r) {
        var ins = ponte.jsonDe(r);
        if (!ins || !ins.trackItemId) { throw new Error("inserção fresca sem trackItemId"); }
        s.info = { path: caminhoNormalizado(ins.path), nodeId: ins.mediaNodeId || ins.nodeId || "",
          mediaNodeId: ins.mediaNodeId || ins.nodeId || "", trackItemId: ins.trackItemId || "",
          sequenceId: ins.sequenceId || "", track: Number(ins.track) || 0,
          startSeq: Number(ins.startSeq) || 0,
          inPoint: Number(ins.sourceIn != null ? ins.sourceIn : ins.inPoint) || 0,
          sourceIn: Number(ins.sourceIn != null ? ins.sourceIn : ins.inPoint) || 0,
          sourceOut: Number(ins.sourceOut), dur: Number(ins.dur) || 0,
          origemMusica: (s.info && s.info.origemMusica) || "projeto" };
        return aplicarJanelaCom(s.info, Number(s.sourceIn) || 0, Number(s.sourceOut));
      }).catch(function () { throw e; });
    });
  }

  function aplicarJanelaNoHost() {
    var s = sessao.st, info = s.info || {}, ponte = VIBE.ponte;
    if (!ponte || !ponte.evalJsx || !info.sequenceId || !info.trackItemId) {
      if (ponte && ponte.disponivel && ponte.disponivel()) {
        return Promise.reject(new Error("Não encontrei o clipe da música na timeline. Selecione-o de novo na etapa Música."));
      }
      info.path = caminhoNormalizado(info.path || (s.musica && s.musica.path));
      info.sourceIn = Number(s.sourceIn) || 0; info.inPoint = info.sourceIn;
      info.sourceOut = Number(s.sourceOut);
      info.dur = Math.max(0, info.sourceOut - info.sourceIn);
      info.fimTimeline = (Number(info.startSeq) || 0) + info.dur;
      return Promise.resolve(info);
    }
    return aplicarJanelaCom(info, Number(s.sourceIn) || 0, Number(s.sourceOut));
  }

  function aplicarJanelaCom(info, sourceIn, sourceOut) {
    var s = sessao && sessao.st, ponte = VIBE.ponte;
    return ponte.evalJsx("editarAplicarJanelaTrilha", [
      info.sequenceId, info.trackItemId, info.mediaNodeId || info.nodeId || "",
      caminhoNormalizado(info.path || (s && s.musica && s.musica.path)), String(Number(info.track) || 0),
      String(Number(info.startSeq) || 0), String(Number(sourceIn) || 0), String(Number(sourceOut))
    ]).then(function (r) {
      var relido = ponte.jsonDe(r);
      if (!relido || !relido.trackItemId) { throw new Error("O Premiere não confirmou o recorte da música."); }
      relido.path = caminhoNormalizado(relido.path);
      relido.nodeId = relido.mediaNodeId || relido.nodeId || "";
      relido.inPoint = Number(relido.sourceIn) || 0;
      relido.origemMusica = info.origemMusica || (s && s.musica && s.musica.origem) || "timeline";
      return relido;
    });
  }

  // um redesenho global da estação Montar não pode engolir o assistente:
  // a estação devolve o host novo e a sessão viva se redesenha nele.
  function remontar(host) {
    if (!sessao || !host) { return false; }
    sessao.host = host;
    render();
    return true;
  }

  function fechar(resultado) {
    pararAudio();
    esconderProgresso();
    if (sessao && sessao.wv) { sessao.wv.destruir(); }
    var ctx = sessao ? sessao.ctx : null;
    sessao = null;
    if (ctx && ctx.aoFechar) { ctx.aoFechar(resultado); }
  }

  // ---- porta de entrada ----
  function novaSessao(host, ctx, st) {
    return { st: st, host: host, ctx: ctx, token: ++sessaoSeq, wv: null, audio: null, raf: null,
      tocando: false, posEscuta: Number(st.sourceIn) || 0, taps: [], tapTimer: null,
      finosAberto: false,      // accordion "ajustes finos" fecha por padrão; só na sessão
      // origem já respondida por quem abriu (ver consumirOrigemInicial): vale
      // uma vez por sessão, nunca a cada render do passo 1
      origemInicial: (ctx && ctx.origemInicial) ? String(ctx.origemInicial) : "",
      origemUsada: false,
      progHost: null, progEl: null, progTimer: null, projeto: null };
  }

  function opcoesEstado(ctx) {
    ctx = ctx || {};
    // A grade-alvo chega de quem abriu o assistente ("conferir / editar" manda
    // o id da grade clicada). Sem alvo é grade nova — e grade nova não pode
    // adotar a primeira grade salva por acaso.
    var alvo = ctx.editandoGradeId ? String(ctx.editandoGradeId) : null;
    return {
      musicaProjeto: ctx.musicaProjeto,
      musicaBriefing: ctx.musicaBriefing,
      musicaBinding: ctx.musicaBinding,
      camadaId: alvo,
      editandoGradeId: alvo
    };
  }

  function renderRetomada(host, ctx, ras) {
    host.innerHTML = "";
    var cab = el("div", "gd-cab");
    cab.appendChild(tileIcone("montar", "gd-cab-ic", 15));
    cab.appendChild(el("b", "gd-titulo", "Grade na batida"));
    host.appendChild(cab);
    host.appendChild(el("p", "gd-note", "Você tinha uma grade no meio do caminho: " +
      nomeMusica(ras.musica.path) + (ras.bpm > 0 ? " · " + ras.bpm + " BPM" : "") + "."));
    var acoes = el("div", "gd-acoes");
    acoes.appendChild(botao("continuar de onde parei", "btn cta fam-tea gd-btn-grande gd-btn-pri", function () {
      sessao = novaSessao(host, ctx, ras);
      render();
    }));
    acoes.appendChild(botao("começar de novo", "btn sec", function () {
      limparRascunho();
      sessao = novaSessao(host, ctx, _novoEstado(opcoesEstado(ctx)));
      render();
    }));
    host.appendChild(acoes);
  }

  function abrir(host, ctx) {
    ctx = ctx || {};
    if (sessao) { pararAudio(); esconderProgresso(); if (sessao.wv) { sessao.wv.destruir(); } sessao = null; }
    if (ctx.camada) {
      sessao = novaSessao(host, ctx, estadoDeCamada(ctx.camada));
      render();
      return;
    }
    var alvoAberto = ctx.editandoGradeId ? String(ctx.editandoGradeId) : null;
    var ras = lerRascunho(alvoAberto);
    // R4: rascunho reprovado no filtro (vencido ou de OUTRO projeto) é limpo
    // na hora — não fica assombrando o vibe_projeto.json (mapa §5.3)
    if (!ras) {
      var cru = null;
      try {
        var memCru = VIBE.ponte.lerMemoria() || {};
        cru = (memCru.gradeAssistentePorSequencia || {})[
          chaveRascunho(idSequenciaAtual(), alvoAberto)] || null;
      } catch (eCru) { cru = null; }
      if (cru && cru.passo >= 2) { limparRascunho(); }
    }
    var fonteCtx = ctx.musicaProjeto || ctx.musicaBriefing;
    var pathBrief = fonteCtx ? (fonteCtx.sourcePath || fonteCtx.path || fonteCtx.caminho || "") : "";
    if (ras && (!pathBrief || caminhoNormalizado(ras.musica.path) === caminhoNormalizado(pathBrief))) {
      renderRetomada(host, ctx, ras);
      return;
    }
    if (ras) { limparRascunho(); }   // a música do briefing mudou: o rascunho da antiga morre
    sessao = novaSessao(host, ctx, _novoEstado(opcoesEstado(ctx)));
    render();
  }

  VIBE.grade = {
    abrir: abrir,
    ativa: function () { return !!sessao; },
    remontar: remontar,
    _candidatosBpm: _candidatosBpm,
    _precisaReanalise: _precisaReanalise,
    _fmtT: _fmtT,
    _resumoLeigo: _resumoLeigo,
    _novoEstado: _novoEstado,
    _aoAnalisar: _aoAnalisar,
    _aoFalhaAnalise: _aoFalhaAnalise,
    _aoEscolherBpm: _aoEscolherBpm,
    _podeAplicar: _podeAplicar,
    _aoMexerPrimeira: _aoMexerPrimeira,
    _aoMexerDrop: _aoMexerDrop,
    _aoMexerJanela: _aoMexerJanela,
    _planoTrocaMusica: _planoTrocaMusica,
    _paraGradeNova: _paraGradeNova,
    _paraCamada: _paraCamada,
    _estadoDeCamada: estadoDeCamada,
    _tapPush: _tapPush,
    _identidadeOrfaMusica: _identidadeOrfaMusica,
    _leigoErroMusica: leigoErroMusica,
    // seam de teste do contrato VISUAL do stepper (mesma família dos _internos
    // já expostos): monta a marcação dos 3 passos sem abrir sessão nenhuma.
    _stepperEl: stepperEl
  };
})();
