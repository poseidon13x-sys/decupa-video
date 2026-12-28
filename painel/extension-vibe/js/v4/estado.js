/* DECUPA.VIDEO v4 — estado.js
   Estado rápido da interface em localStorage. Dados de domínio antigos ainda
   permanecem como espelhos de compatibilidade por dois ciclos; novos donos
   duráveis entram pelo project-store.js sobre vibe_projeto.json.

   Assinantes (VIBE.estado.assinar) são notificados a cada salvar() — é assim que a
   faixa de status e o trilho se reconstroem sozinhos.

   Hints de 1ª visita ficam em localStorage "v4.hint.<id>": são preferência de
   interface, não intenção editorial do projeto. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};
  var CHAVE = "v4.estado";
  var CHAVE_MIGRACAO = "v4.estado.legado.adotado";
  // o editor mexeu na aba Takes ANTES do id do projeto assentar? (migração boot)
  var _takesTocadoSessao = false;
  // chave por projeto: "v4.estado::<id>". Sem id ainda (boot antes da identidade
  // resolver) cai na chave legada (compat com o estado antigo, sem sufixo).
  var _projetoId = "";
  var _legadoPendente = false;
  var _ouvintesProjeto = [];
  function chaveDe(id) { return id ? (CHAVE + "::" + id) : CHAVE; }
  function agora() { return Date.now ? Date.now() : new Date().getTime(); }
  function avisar(texto, tipo) {
    try {
      if (VIBE.ui && typeof VIBE.ui.toast === "function") { VIBE.ui.toast(texto, tipo || "info"); return; }
    } catch (e) {}
    try {
      if (window.setTimeout) {
        window.setTimeout(function () {
          try { if (VIBE.ui && typeof VIBE.ui.toast === "function") { VIBE.ui.toast(texto, tipo || "info"); } } catch (e2) {}
        }, 0);
      }
    } catch (e3) {}
  }

  function padrao() {
    return {
      versao: 1,
      // navegação (restaurada na abertura)
      nav: {
        aba: "produzir",
        estacao: "comecar",
        montarAba: "som",
        ferramenta: null,
        livreScroll: 0,   // posição do scroll da LIVRE (restaurada ao reabrir)
        feitas: { comecar: false, decupar: false, montar: false, refinar: false, finalizar: false }
      },
      // último retorno leigo de ferramenta (LIVRE/dock) — registro visível na LIVRE
      retorno: null,
      // ÂNCORA de identidade do projeto (único store que sobrevive à troca de pasta):
      // guids = GUID próprio por-caminho (fallback do documentID); ultimo* = o que o
      // painel viu por último, pra detectar save-as/rename/troca de projeto.
      projeto: { guids: {}, ultimoPath: "", ultimoId: "", ultimoDir: "", ultimoNome: "" },
      // faixa de status: começa VAZIA ("—") — fluxo.atualizarStatusReal() preenche
      // com o manifest/memória reais do projeto (nada de número inventado na tela)
      pool: { simbolo: "", nome: "", count: null },
      contexto: { projectId: "", sequenceId: "" },
      grade: { projectId: "", sequenceId: "", bpm: null },
      ultimaAcao: "",
      // ultima falha (rodape): fica visivel ate a proxima acao (que comeca com
      // "…", ou seja, uma acao NOVA) ou ate o usuario clicar pra dispensar.
      // Um "sucesso" comum (acao que nao comeca uma etapa nova) NAO some com ela.
      // quando = carimbo de nascimento (validade R4); rec = dado persistido que
      // permite RECONSTRUIR o botao de recuperacao depois de um reload.
      falha: { id: "", estacao: "", motivo: "", texto: "", vista: true, quando: 0, rec: null },
      pools: [],   // pools nomeadas do usuário (Fase E)
      // grupos da grade da LIVRE (item 6): id do grupo -> aberto(true)/recolhido(false).
      // 1o grupo ("Corrigir e refinar") sempre abre; os demais usam isto (default recolhido).
      gruposLivre: {}
    };
  }

  var _estado = padrao();
  var _subs = [];

  // Fronteira oficial do localStorage daqui pra frente. Os campos de domínio
  // que ainda existem em _estado continuam legíveis pros consumidores antigos,
  // mas não entram nesta projeção e não devem ganhar writers novos.
  function copiarSeguro(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return null; }
  }
  function preferenciasCosmeticas() {
    var nav = _estado.nav || {};
    return {
      nav: {
        aba: nav.aba || "produzir",
        estacao: nav.estacao || "comecar",
        montarAba: nav.montarAba || "som",
        ferramenta: nav.ferramenta || null,
        livreScroll: Number(nav.livreScroll) || 0,
        takes: copiarSeguro(nav.takes || {}) || {}
      },
      gruposLivre: copiarSeguro(_estado.gruposLivre || {}) || {}
    };
  }

  // merge recursivo (objetos entram fundo; arrays e primitivos substituem)
  function mesclar(base, novo) {
    if (!novo || typeof novo !== "object") { return base; }
    for (var k in novo) {
      if (!novo.hasOwnProperty(k)) { continue; }
      var v = novo[k];
      if (v && typeof v === "object" && !(v instanceof Array) && base[k] && typeof base[k] === "object") {
        mesclar(base[k], v);
      } else {
        base[k] = v;
      }
    }
    return base;
  }

  function carregar() {
    try {
      var raw = localStorage.getItem(chaveDe(_projetoId));
      if (_projetoId && localStorage.getItem(CHAVE_MIGRACAO) !== "1") {
        // A chave antiga so pode ser adotada pelo primeiro projeto apos a migracao.
        // Mesmo sem estado antigo, o marcador impede que um projeto seguinte copie
        // uma chave que tenha sido criada por compatibilidade durante o boot.
        _legadoPendente = true;
      }
      if (!raw && _projetoId && _legadoPendente) {
        raw = localStorage.getItem(CHAVE);
      }
      _estado = raw ? mesclar(padrao(), JSON.parse(raw)) : padrao();
    } catch (e) {
      _estado = padrao();
      avisar("A memória deste projeto estava inválida; comecei com uma memória limpa.", "info");
    }
    return _estado;
  }
  function podarEstados(chaveAtual) {
    var itens = [], i, k, raw, dado, tempo;
    try {
      for (i = 0; i < localStorage.length; i++) {
        k = localStorage.key(i);
        if (!k || k.indexOf(CHAVE + "::") !== 0) { continue; }
        raw = localStorage.getItem(k); dado = null;
        try { dado = raw ? JSON.parse(raw) : null; } catch (eParse) { dado = null; }
        tempo = dado && Number(dado.lastUsedAt);
        itens.push({ chave: k, tempo: isFinite(tempo) && tempo > 0 ? tempo : 0 });
      }
      itens.sort(function (a, b) { return b.tempo - a.tempo; });
      var manter = {}, limite = 50;
      manter[chaveAtual] = true;
      for (i = 0; i < itens.length && i < limite; i++) { manter[itens[i].chave] = true; }
      for (i = 0; i < itens.length; i++) {
        if (!manter[itens[i].chave] && itens[i].chave !== chaveAtual) { localStorage.removeItem(itens[i].chave); }
      }
    } catch (e) {
      // A poda e uma defesa de quota; uma implementacao de localStorage incompleta
      // nao deve impedir o painel de continuar aberto.
    }
  }
  function salvar() {
    var chave = chaveDe(_projetoId), texto, gravou = false, falhouQuota = false;
    _estado.lastUsedAt = agora();
    try { texto = JSON.stringify(_estado); } catch (eJson) { texto = ""; }
    try {
      if (!texto) { throw new Error("estado invalido"); }
      localStorage.setItem(chave, texto); gravou = true;
    } catch (e) {
      falhouQuota = true;
      podarEstados(chave);
      try { localStorage.setItem(chave, texto); gravou = true; } catch (e2) {}
    }
    if (gravou && _legadoPendente && _projetoId) {
      try {
        localStorage.setItem(CHAVE_MIGRACAO, "1");
        localStorage.removeItem(CHAVE);
        _legadoPendente = false;
      } catch (e3) {}
    }
    if (gravou) { podarEstados(chave); }
    if (falhouQuota) {
      avisar(gravou ? "O painel limpou memórias de projetos antigos para abrir espaço." :
        "Não consegui guardar as preferências deste projeto; confira o espaço do painel.", gravou ? "info" : "erro");
    }
    for (var i = 0; i < _subs.length; i++) {
      try { _subs[i](_estado); } catch (e) {}
    }
    return gravou;
  }

  VIBE.estado = {
    dados: function () { return _estado; },
    get: function (k) { return k ? _estado[k] : _estado; },
    set: function (k, v) { _estado[k] = v; salvar(); return v; },
    patch: function (obj) {                                          // merge parcial + salva
      if (obj && obj.nav && obj.nav.takes) { _takesTocadoSessao = true; }
      mesclar(_estado, obj); salvar();
    },
    // Snapshot da aba Takes é VALOR ATÔMICO: substitui, nunca mescla. O merge
    // do patch preservava eixos DESATIVADOS (chave ausente no snapshot novo) e
    // o filtro antigo ressuscitava a cada remontagem da aba (fóssil 24/jul).
    substituirNavTakes: function (snap) {
      _takesTocadoSessao = true;
      _estado.nav = _estado.nav || {};
      _estado.nav.takes = (snap && typeof snap === "object") ? snap : {};
      salvar();
    },
    // registra "última ação" no status. A falha so sai por dono explicito.
    acao: function (txt) {
      _estado.ultimaAcao = txt;
      salvar();
    },
    zerarAcao: function () { _estado.ultimaAcao = ""; salvar(); },  // no boot: só ações da sessão atual
    // falha persistente: um dono logico compartilhado pela estacao, fila e rodape.
    falhar: function (txt, meta) {
      meta = meta || {};
      var antigo = _estado.falha || {}, id = meta.id || (antigo.id && !antigo.vista ? antigo.id :
        "falha-" + agora());
      _estado.falha = { id: id, estacao: String(meta.estacao || ((_estado.nav || {}).estacao || "")),
        motivo: String(meta.motivo || txt || "Não consegui concluir."),
        texto: String(txt || meta.motivo || "Não consegui concluir."), vista: false,
        quando: agora(), rec: meta.rec || null };
      salvar();
    },
    iniciarFalha: function (id) {
      if (_estado.falha && (!id || _estado.falha.id === id)) { _estado.falha.vista = true; }
      salvar();
    },
    sucessoFalha: function (id) {
      if (_estado.falha && _estado.falha.id === id) { _estado.falha.vista = true; }
      salvar();
    },
    dispensarFalha: function () { if (_estado.falha) { _estado.falha.vista = true; } salvar(); },
    carregar: carregar,
    salvar: salvar,
    assinar: function (fn) { _subs.push(fn); return fn; },
    assinarProjeto: function (fn) { if (typeof fn === "function") { _ouvintesProjeto.push(fn); } return fn; },
    preferenciasCosmeticas: preferenciasCosmeticas,
    reset: function () { _estado = padrao(); salvar(); },
    // troca o projeto ativo: recarrega o estado chaveado por projeto (com migracao
    // leiga do valor antigo na 1a vez) e notifica os assinantes. Pools, wizard,
    // setup etc. passam a ser POR PROJETO; favoritos do dock continuam globais
    // (v4.favoritos, fora deste modulo).
    definirProjeto: function (id) {
      id = id || "";
      if (id === _projetoId) { return _estado; }
      var anterior = _projetoId;
      // Boot: o que o editor mexeu ANTES do id assentar (chave global) migra
      // pra chave do projeto — descartar era o "reset pra seleção anterior".
      var takesDaSessao = null;
      if (anterior === "" && _takesTocadoSessao && _estado && _estado.nav && _estado.nav.takes) {
        try { takesDaSessao = JSON.parse(JSON.stringify(_estado.nav.takes)); } catch (eCp) {}
      }
      _projetoId = id;
      carregar();
      if (takesDaSessao) {
        _estado.nav = _estado.nav || {};
        _estado.nav.takes = takesDaSessao;
      }
      salvar();
      for (var i = 0; i < _ouvintesProjeto.length; i++) {
        try { _ouvintesProjeto[i](id, anterior); } catch (e) {}
      }
      return _estado;
    },
    projetoAtual: function () { return _projetoId; },
    // ---- hints de 1ª visita ----
    hintVisto: function (id) { try { return localStorage.getItem("v4.hint." + id) === "1"; } catch (e) { return false; } },
    marcarHint: function (id) { try { localStorage.setItem("v4.hint." + id, "1"); } catch (e) {} }
  };

  carregar();
})();
