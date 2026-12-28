"use strict";
// WP5c — as ferramentas do Manual viraram BOTÕES com janela.
//
// Decisão do dono (26/08, depois de ver o wp5a ao vivo): «as ferramentas que
// foram pro modo livre ficaram chapadas na aba Livre; eu queria que fossem
// BOTÕES, tudo junto na MESMA categoria (Decupar, Diretor IA e Resumo), e não
// abertos na aba — botões que abrem um popup/janela dentro do plugin, como
// outras funcionalidades; senão fica muito poluído.»
//
// O que este arquivo tranca:
//  · 4 grupos, na ordem, e o «estúdio» (grupo 0, aberto) com os 4 tiles —
//    decuparsel (id de sempre), decuparfala, diretoria e resumoacervo;
//  · nenhum card fica aberto inline na aba: `host` sumiu dos grupos;
//  · o clique no tile abre a JANELA — e é a MESMA janela das outras
//    ferramentas (dock.js::abrirAjustes pela exceção popupDireto, carregado
//    aqui de verdade), com título, «✕ fechar» e o card real dentro;
//  · abrir acorda o dono (iniciar) e fechar solta (recolher + parar);
//  · a faixa «sobre: …» fica no topo do card, dentro da janela, e a troca de
//    pool a remonta com a janela aberta;
//  · o card repinta pela porta genérica (VIBE.produzir.assinar) enquanto a
//    janela está aberta, e a assinatura morre com ela;
//  · fechar com o Diretor MONTANDO pergunta antes — «cancelar o processamento»
//    ou «deixar rodando» — e nunca fecha silenciosamente;
//  · VIBE.livre.abrirFerramentaPopup é honesta (true só quando a janela ficou
//    de pé) e é por ela que o deep link do nav.js entra;
//  · ★ favorito guarda o id CRU das ferramentas novas e o dock as pinta;
//  · sem VIBE.produzirEtapas a Livre continua de pé (a ordem dos <script>
//    carrega livre.js ANTES de produzir-*.js: o lookup é em tempo de abertura).
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");

// ------------------------------------------------------------------ DOM fake
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.type = ""; this.id = "";
  this.parentNode = null;
  this.isConnected = true;
  this.offsetParent = null;
  this.scrollTop = 0;
  var self = this;
  this.classList = {
    add: function (c) {
      if (String(self.className).split(/\s+/).indexOf(c) < 0) {
        self.className = (self.className ? self.className + " " : "") + c;
      }
    },
    remove: function (c) {
      self.className = String(self.className).split(/\s+/).filter(function (x) {
        return x && x !== c;
      }).join(" ");
    },
    contains: function (c) { return String(self.className).split(/\s+/).indexOf(c) >= 0; },
    toggle: function (c, liga) { if (liga) { self.classList.add(c); } else { self.classList.remove(c); } }
  };
}
Elemento.prototype.appendChild = function (f) { f.parentNode = this; this.children.push(f); return f; };
Elemento.prototype.removeChild = function (f) {
  this.children = this.children.filter(function (x) { return x !== f; });
  f.parentNode = null; return f;
};
Elemento.prototype.addEventListener = function (t, fn) { this.listeners[t] = fn; };
Elemento.prototype.removeEventListener = function () {};
Elemento.prototype.setAttribute = function (n, v) { this.attributes[n] = String(v); };
Elemento.prototype.getAttribute = function (n) {
  return Object.prototype.hasOwnProperty.call(this.attributes, n) ? this.attributes[n] : null;
};
Elemento.prototype.hasAttribute = function (n) {
  return Object.prototype.hasOwnProperty.call(this.attributes, n);
};
Elemento.prototype.removeAttribute = function (n) { delete this.attributes[n]; };
Elemento.prototype.click = function () { if (this.listeners.click) { this.listeners.click({
  preventDefault: function () {}, stopPropagation: function () {}
}); } };
Elemento.prototype.querySelector = function (seletor) { return buscar(this, seletor); };
Elemento.prototype.querySelectorAll = function () { return []; };
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});

// seletor mínimo do painel: ".classe" e '.classe[attr="valor"]'
function casa(no, seletor) {
  var m = /^\.([\w-]+)(?:\[([\w-]+)="([^"]*)"\])?$/.exec(String(seletor || ""));
  if (!m) { return false; }
  if (String(no.className || "").split(/\s+/).indexOf(m[1]) < 0) { return false; }
  if (m[2] && no.getAttribute(m[2]) !== m[3]) { return false; }
  return true;
}
function buscar(no, seletor) {
  var filhos = no.children || [], i, achado;
  for (i = 0; i < filhos.length; i++) {
    if (casa(filhos[i], seletor)) { return filhos[i]; }
    achado = buscar(filhos[i], seletor);
    if (achado) { return achado; }
  }
  return null;
}
function todos(no, achados) {
  achados = achados || [];
  (no.children || []).forEach(function (f) { achados.push(f); todos(f, achados); });
  return achados;
}
function porClasse(no, classe) {
  return todos(no).filter(function (e) {
    return String(e.className || "").split(/\s+/).indexOf(classe) >= 0;
  });
}
function texto(no) {
  if (no.textContent) { return String(no.textContent); }
  return String(no.innerHTML || "");
}
function respirar() {
  return new Promise(function (ok) { setTimeout(ok, 0); });
}

// ------------------------------------------------------------------ donos fake
// O contrato dos cards ex-Manual: {iniciar, corpo(sit, st, opts), parar, [recolher]}
function donoFake(id, comRecolher) {
  var reg = { id: id, iniciar: 0, parar: 0, recolher: 0, corpos: [], sits: [], sts: [], plugue: null };
  reg.plugue = {
    iniciar: function () { reg.iniciar += 1; },
    corpo: function (sit, st) {
      reg.corpos.push(1); reg.sits.push(sit); reg.sts.push(st);
      var e = new Elemento("div");
      e.className = "fake-" + id;
      return e;
    },
    parar: function () { reg.parar += 1; }
  };
  if (comRecolher) { reg.plugue.recolher = function () { reg.recolher += 1; }; }
  return reg;
}

// o catálogo real (nav.js) com os 3 ids novos no fim — aqui só o que os grupos
// do wp5c usam, porque quem manda na posição visual é GRUPOS_TILES
var FERRAMENTAS_FAKE = [
  { id: "decuparsel", nome: "Decupar só a seleção", icone: "decupar", familia: "lar", desc: "d" },
  { id: "correcao", nome: "CORREÇÃO DE COR", icone: "correcao", familia: "tea", desc: "d" },
  { id: "tapaburaco", nome: "Tapa-buraco", icone: "tapaburaco", familia: "lar", desc: "d" },
  { id: "trocar", nome: "Trocar", icone: "trocar", familia: "blu", desc: "d" },
  { id: "janela", nome: "Início · Meio · Fim", icone: "janela", familia: "gld", desc: "d" },
  { id: "enquadrar", nome: "Enquadrar", icone: "enquadrar", familia: "blu", desc: "d" },
  { id: "colabatida", nome: "Colar cortes na batida", icone: "colabatida", familia: "vio", desc: "d" },
  { id: "cobrir", nome: "Cobrir B-roll", icone: "cobrir", familia: "tea", desc: "d" },
  { id: "surpresa", nome: "Take surpresa", icone: "surpresa", familia: "tea", desc: "d" },
  { id: "burst", nome: "Burst", icone: "burst", familia: "lar", desc: "d" },
  { id: "cortebatida", nome: "Corte na batida", icone: "cortebatida", familia: "vio", desc: "d" },
  { id: "minidiretor", nome: "Mini-diretor", icone: "minidiretor", familia: "ia", desc: "d" },
  { id: "grading", nome: "Grading", icone: "grading", familia: "gld", desc: "d" },
  { id: "decuparfala", nome: "Decupar fala", icone: "fala", familia: "lar", desc: "decupa a fala da seleção na timeline" },
  { id: "diretoria", nome: "Diretor IA", icone: "montar", familia: "ia", desc: "monta uma ideia com seus takes" },
  { id: "resumoacervo", nome: "Resumo do acervo", icone: "acervos", familia: "blu", desc: "o que aconteceu, em texto" }
];
var IDS_POPUP = ["diretoria", "resumoacervo"];

function ambiente(opcoes) {
  opcoes = opcoes || {};
  var registro = {
    ajustes: [], rodados: [], modais: [], cancelamentos: 0,
    python: [], jsx: [], temporarios: [], abas: [], aberturasFala: [],
    donos: {}, publicar: null, memoria: opcoes.memoria || {},
    estado: {
      nav: {}, gruposLivre: opcoes.gruposLivre || {}, grade: { bpm: 124 },
      pool: opcoes.pool || { nome: "Ouro", simbolo: "✦", tipo: "pilha", pilha: "ouro" },
      pools: []
    },
    patches: []
  };
  // a raiz do painel: a aba Livre mora dentro dela e o dock pendura o pop-up
  // aqui do lado (é o #vibe-root do produto)
  registro.raiz = new Elemento("div");
  registro.raiz.id = "vibe-root";
  var doc = {
    head: new Elemento("head"), body: new Elemento("body"),
    createElement: function (t) { return new Elemento(t); },
    createTextNode: function (s) { var e = new Elemento("#text"); e.textContent = String(s); return e; },
    getElementById: function (id) { return id === "vibe-root" ? registro.raiz : null; },
    querySelector: function (seletor) { return buscar(registro.raiz, seletor); },
    querySelectorAll: function () { return []; }
  };
  var VIBE = {
    env: {
      isCEP: opcoes.isCEP === true,
      join: function () { return Array.prototype.slice.call(arguments).join("/").replace(/\\/g, "/").replace(/\/+/g, "/"); }
    },
    config: { BRAIN: "J:/DECUPA/brain" },
    ui: {
      h: function (tag, cls, html) {
        var e = doc.createElement(tag);
        if (cls) { e.className = cls; }
        if (html != null) { e.innerHTML = html; }
        return e;
      },
      famClass: function (f) { return "fam-" + (f || "lar"); },
      chip: function (rot, n, on, opts) {
        var e = doc.createElement("button");
        e.className = "chip" + (on ? " on" : "");
        e.textContent = typeof rot === "string" ? rot : "";
        if (opts && opts.onClick) { e.addEventListener("click", opts.onClick); }
        return e;
      },
      botao: function (rot) {
        var e = doc.createElement("button");
        e.className = "btn"; e.textContent = String(rot || "");
        return e;
      },
      ajudaBtn: function (txt) {
        var e = doc.createElement("button");
        e.className = "help-btn";
        e.setAttribute("title", "ajuda");
        e.ajuda = String(txt);
        return e;
      },
      modal: function (opts) {
        registro.modais.push(opts || {});
        var el = new Elemento("div"), linha = new Elemento("div");
        linha.className = "modal-row"; el.appendChild(linha);
        return { fechar: function () {}, escolher: function (fn) { if (fn) { fn(); } }, el: el };
      },
      toast: function (msg, tipo) { registro.toasts = registro.toasts || []; registro.toasts.push([msg, tipo]); }
    },
    icons: {
      el: function () { return doc.createElement("i"); },
      svg: function () { return "<svg></svg>"; }
    },
    estado: {
      dados: function () { return registro.estado; },
      patch: function (p) {
        registro.patches.push(p);
        if (p && p.gruposLivre) {
          for (var k in p.gruposLivre) {
            if (Object.prototype.hasOwnProperty.call(p.gruposLivre, k)) {
              registro.estado.gruposLivre[k] = p.gruposLivre[k];
            }
          }
        }
        if (p && p.pool) { registro.estado.pool = p.pool; }
      },
      set: function () {}, salvar: function () {}, acao: function () {}
    },
    ponte: {
      CANCELADO: {},
      lerMemoria: function () { return registro.memoria; },
      salvarMemoria: function (patch) {
        registro.memoriasSalvas = registro.memoriasSalvas || [];
        registro.memoriasSalvas.push(patch);
      },
      projetoInfo: function () { return Promise.resolve({}); },
      pastaTrabalho: function () { return opcoes.pasta == null ? null : opcoes.pasta; },
      eventosSelecionados: function () { return { todos: [], ativo: null }; },
      parseOk: function (resp) {
        resp = String(resp == null ? "" : resp);
        if (resp.indexOf("ERRO ") === 0) { throw new Error(resp.slice(5)); }
        return resp.indexOf("OK ") === 0 ? resp.slice(3) : resp;
      },
      evalJsx: function (nome, args) {
        registro.jsx.push([nome, args]);
        if (nome === "livreDecupSelPreparar" && opcoes.prep) {
          return Promise.resolve("OK " + JSON.stringify(opcoes.prep));
        }
        return Promise.resolve("{}");
      },
      jsonDe: function () { return { seq: {}, video: [], audio: [] }; },
      gravarTmp: function (nome, conteudo) {
        registro.temporarios.push({ nome: nome, conteudo: conteudo });
        return "J:/tmp/" + nome;
      },
      rodarPython: function (script, args, prog, opts) {
        registro.python.push({ script: script, args: args, prog: prog, opts: opts });
        if (opcoes.aoRodarPython) { return opcoes.aoRodarPython(script, args, prog, opts); }
        return Promise.resolve(opcoes.pythonResult || { resumo: { ouro: { takes: 2 }, variacao: { takes: 1 } } });
      },
      cancelar: function () { registro.cancelamentos += 1; }
    },
    nav: {
      FERRAMENTAS: FERRAMENTAS_FAKE,
      irAba: function (id) { registro.abas.push(id); return true; },
      AJUDA_GRUPOS_LIVRE: (opcoes.semAjuda === true ? null : {
        estudio: "O trabalho pesado do material: decupar, o Diretor IA e o resumo.",
        acabamento: "O que passa por cima do corte pronto."
      })
    },
    acoes: {},
    eventos: {
      assinar: function (nome, fn) {
        registro.eventos = registro.eventos || {};
        registro.eventos[nome] = registro.eventos[nome] || [];
        registro.eventos[nome].push(fn);
        return function () {};
      },
      emitir: function (nome) {
        var lista = ((registro.eventos || {})[nome] || []).slice();
        for (var i = 0; i < lista.length; i++) { lista[i](); }
      }
    },
    componentesRemotos: {
      exigirNarrativa: function () {
        registro.exigiuNarrativa = (registro.exigiuNarrativa || 0) + 1;
        return opcoes.narrativa !== false;
      }
    },
    takesFalas: {
      abrirEm: function (opts) { registro.aberturasFala.push(opts); }
    },
    produzir: {
      dados: function () { return { modo: "fila", etapas: {} }; },
      assinar: function (fn) {
        registro.publicar = fn;
        registro.largou = false;
        return function () { registro.largou = true; };
      }
    }
  };
  // as ferramentas de sempre continuam com def própria; as três do estúdio são
  // registradas pelo PRÓPRIO livre.js (é o que este arquivo confere)
  FERRAMENTAS_FAKE.forEach(function (f) {
    if (IDS_POPUP.indexOf(f.id) >= 0) { return; }
    VIBE.acoes[f.id] = { rodar: function () { return Promise.resolve(null); } };
  });

  if (opcoes.semDonos !== true) {
    VIBE.produzirEtapas = {};
    ["fala", "musica", "ideia", "resumo"].forEach(function (id) {
      var d = donoFake(id, id !== "resumo");
      registro.donos[id] = d;
      VIBE.produzirEtapas[id] = d.plugue;
    });
    VIBE.produzirResumo = {
      dados: function () { return { acervo: opcoes.acervo || "Evento (bin)" }; }
    };
  }
  if (opcoes.montando === true) {
    VIBE.montagemUI = { montando: function () { return true; } };
  }
  if (opcoes.fila) {
    VIBE.fila = opcoes.fila.api;
    VIBE.filaUI = opcoes.fila.ui;
  }

  var janela = { VIBE: VIBE, addEventListener: function () {} };
  janela.window = janela;
  // dock.js DE VERDADE: o pop-up é dele, e é justamente isso que o wp5c reusa
  raiz.carregarVibe(["dock.js", "livre.js"], {
    document: doc,
    window: janela,
    setInterval: function () { return 0; },
    clearInterval: function () {},
    setTimeout: function () { return 0; },
    clearTimeout: function () {},
    requestAnimationFrame: function () { return 0; }
  });
  registro.VIBE = VIBE;
  registro.doc = doc;
  return registro;
}

function pintar(opcoes) {
  var amb = ambiente(opcoes);
  amb.host = new Elemento("div");
  amb.raiz.appendChild(amb.host);
  amb.desmontar = amb.VIBE.views.livre(amb.host, {});
  return amb;
}
function popup(amb) { return buscar(amb.raiz, ".dk-pop"); }
function tile(amb, id) {
  return porClasse(amb.host, "lvx-tile").filter(function (t) {
    return t.getAttribute("data-acao") === id;
  })[0] || null;
}
function cardDe(amb, etapa) {
  return porClasse(amb.raiz, "lvx-card-hospedado").filter(function (c) {
    return c.getAttribute("data-etapa") === etapa;
  })[0] || null;
}
function fecharJanela(amb) {
  var cab = buscar(amb.raiz, ".dk-pop-cab");
  var x = cab ? porClasse(cab, "x")[0] : null;
  assert.ok(x, "toda janela tem o botão de fechar");
  x.click();
}

// ------------------------------------------------------------------ C1: grupos
test("a Livre tem 4 grupos e o estúdio é o grupo 0, com os 4 botões", function () {
  var amb = ambiente();
  var grupos = amb.VIBE.livreFatia7.gruposTiles();
  assert.deepEqual(grupos.map(function (g) { return g.id; }),
    ["estudio", "acabamento", "corrigir", "montarritmo"]);
  assert.deepEqual(grupos[0],
    { id: "estudio", nome: "Decupar · Diretor IA · Resumo",
      ids: ["decuparsel", "decuparfala", "diretoria", "resumoacervo"] });
});

test("nenhum grupo declara host: nada de card aberto na aba (C3)", function () {
  var amb = ambiente();
  amb.VIBE.livreFatia7.gruposTiles().forEach(function (g) {
    assert.equal(g.host, undefined, "o grupo «" + g.id + "» ainda hospeda card inline");
  });
});

test("na tela: o estúdio é o cabeçalho aberto e os outros 3 são toggles", function () {
  var amb = pintar();
  var abertos = porClasse(amb.host, "lvx-sec").filter(function (e) {
    return texto(e) !== "Ferramentas";
  });
  assert.deepEqual(abertos.map(texto), ["Decupar · Diretor IA · Resumo"]);
  var toggles = porClasse(amb.host, "lvx-sec-toggle").map(function (e) {
    return texto(e).replace(/^[▾▸]\s*/, "").split(" <span")[0];
  });
  assert.deepEqual(toggles, ["Acabamento", "Corrigir e refinar", "Montar e ritmo"]);
  assert.equal(porClasse(amb.host, "lvx-card-hospedado").length, 0,
    "a aba não mostra card nenhum aberto — só botões");
});

test("os 3 botões novos existem, com ★, e o decuparsel continua igual", function () {
  var amb = pintar();
  ["decuparsel", "decuparfala", "diretoria", "resumoacervo"].forEach(function (id) {
    var t = tile(amb, id);
    assert.ok(t, "falta o tile «" + id + "» no estúdio");
    assert.equal(porClasse(t, "lvx-star").length, 1, "«" + id + "» sem a estrela do dock");
  });
  assert.ok(amb.VIBE.acoes.decuparsel, "o id de sempre não mudou");
  IDS_POPUP.forEach(function (id) {
    assert.ok(amb.VIBE.acoes[id], "«" + id + "» tem que ser ferramenta de verdade");
  });
});

// ------------------------------------------------------------------ C2: as janelas hospedadas
test("só Diretor e Resumo declaram a exceção de janela hospedada",
  function () {
    var amb = ambiente();
    IDS_POPUP.forEach(function (id) {
      var def = amb.VIBE.acoes[id];
      assert.equal(def.popupDireto, true, "«" + id + "»: o clique ABRE a janela");
      assert.equal(def.semCabecalhoPopup, true);
      assert.equal(def.semRodapePopup, true);
      assert.equal(typeof def.popup, "function", "o corpo da janela é nosso");
    });
    assert.equal(amb.VIBE.acoes.decuparfala.popupDireto, undefined,
      "Decupar fala é uma ação: captura seleção e abre apenas o popup de nome");
  });

test("Decupar fala captura a seleção, pede o nome e entrega o novo acervo em FALAS",
  async function () {
    var amb = ambiente({
      isCEP: true,
      pasta: "J:/PROJETO/_decupar/casamento",
      prep: { schema: 1, sequenceGuid: "SEQ-1", sequenceName: "Cerimônia", fps: 30,
        clips: [{ orig: "J:/midia/C0001.MP4", proxy: "", srcIn: 2, srcOut: 14,
          t0: 10, t1: 22, track: 0 }] }
    });
    var execucao = amb.VIBE.acoes.decuparfala.rodar({}, function () {});
    await respirar();

    assert.deepEqual(JSON.parse(JSON.stringify(amb.jsx)), [["livreDecupSelPreparar", []]],
      "a seleção é fotografada antes de abrir o popup");
    assert.equal(amb.modais.length, 1);
    assert.equal(amb.modais[0].titulo, "Novo acervo de fala");
    var campo = porClasse(amb.modais[0].corpoEl, "lv-modal-inp")[0];
    assert.ok(campo, "o popup tem um campo de nome");
    assert.equal(campo.value, "Cerimônia · fala");
    amb.modais[0].aoOk();

    var mensagem = await execucao;
    assert.match(mensagem, /Cerimônia · fala/);
    assert.equal(amb.python.length, 1);
    assert.match(amb.python[0].script, /narrativa\/pipeline_narrativa\.py$/);
    assert.equal(amb.python[0].opts.venv, true);
    assert.equal(amb.python[0].args.indexOf("--acervo-manifest"), -1,
      "não reaproveita acervo existente");
    assert.deepEqual(JSON.parse(JSON.stringify(amb.python[0].args.slice(2, 6))),
      ["--ordem", "cronologica", "--criar-acervo-fala", "Cerimônia · fala"]);
    assert.ok(amb.python[0].args.indexOf("--livro") >= 0);
    assert.ok(amb.python[0].args[1].indexOf("/falas/lotes/") >= 0);
    var manifesto = JSON.parse(amb.temporarios[0].conteudo);
    assert.equal(manifesto.clipes.length, 1, "só a seleção entra no manifesto");
    assert.deepEqual(JSON.parse(JSON.stringify(amb.aberturasFala)), [{ acervo: "Cerimônia · fala" }]);
    assert.deepEqual(amb.abas, ["takes"]);
  });

test("Decupar fala recusa seleção vazia antes de pedir nome ou rodar Python",
  async function () {
    var amb = ambiente({ isCEP: true, pasta: "J:/PROJETO/_decupar/casamento",
      prep: { schema: 1, sequenceGuid: "SEQ-1", sequenceName: "Cerimônia", fps: 30, clips: [] } });
    await assert.rejects(amb.VIBE.acoes.decuparfala.rodar({}, function () {}),
      /Selecione na timeline os clipes que têm fala/);
    assert.equal(amb.modais.length, 0);
    assert.equal(amb.python.length, 0);
  });

test("Decupar fala respeita o gate da Narrativa e o cancelamento do nome",
  async function () {
    var prep = { schema: 1, sequenceGuid: "SEQ-1", sequenceName: "Cerimônia", fps: 30,
      clips: [{ orig: "J:/midia/C0001.MP4", proxy: "", srcIn: 2, srcOut: 14,
        t0: 10, t1: 22, track: 0 }] };
    var semNarrativa = ambiente({ isCEP: true, pasta: "J:/PROJETO/_decupar/casamento",
      prep: prep, narrativa: false });
    await assert.rejects(semNarrativa.VIBE.acoes.decuparfala.rodar({}, function () {}),
      function (e) { return e === semNarrativa.VIBE.ponte.CANCELADO; });
    assert.equal(semNarrativa.exigiuNarrativa, 1);
    assert.equal(semNarrativa.python.length, 0);

    var cancelado = ambiente({ isCEP: true, pasta: "J:/PROJETO/_decupar/casamento", prep: prep });
    var execucao = cancelado.VIBE.acoes.decuparfala.rodar({}, function () {});
    await respirar();
    cancelado.modais[0].aoCancelar();
    await assert.rejects(execucao, function (e) { return e === cancelado.VIBE.ponte.CANCELADO; });
    assert.equal(cancelado.python.length, 0);
  });

test("Decupar fala sugere nome novo e não integra silenciosamente em acervo existente",
  async function () {
    var prep = { schema: 1, sequenceGuid: "SEQ-1", sequenceName: "Cerimônia", fps: 30,
      clips: [{ orig: "J:/midia/C0001.MP4", proxy: "", srcIn: 2, srcOut: 14,
        t0: 10, t1: 22, track: 0 }] };
    var amb = ambiente({ isCEP: true, pasta: "J:/PROJETO/_decupar/casamento", prep: prep,
      memoria: { acervos: { "Cerimônia · fala": "acervo_cerimonia.json" } } });
    var execucao = amb.VIBE.acoes.decuparfala.rodar({}, function () {});
    await respirar();
    var modal = amb.modais[0], campo = porClasse(modal.corpoEl, "lv-modal-inp")[0];
    assert.equal(campo.value, "Cerimônia · fala 2", "o padrão já nasce como acervo novo");
    campo.value = "Cerimônia · fala";
    assert.equal(modal.validarOk(), false);
    assert.match(amb.toasts[0][0], /Já existe um acervo/);
    assert.equal(amb.python.length, 0);
    modal.aoCancelar();
    await assert.rejects(execucao, function (e) { return e === amb.VIBE.ponte.CANCELADO; });
  });

// ------------------------------------------------------------------ fila única
// Pedido do dono (24/09): «uma verdade só». Decupar só a seleção e Decupar fala
// rodam como cartão da MESMA fila do rodapé da Produzir — nada de faixa verde
// própria no topo — e a seleção SEMPRE pede o nome e cria o acervo.
function filaFake() {
  var f = { registros: [], atualizacoes: [], itens: [], fim: [], abriu: 0 };
  f.api = {
    registrarComInicio: function (dados, iniciar) { f.registros.push(dados); iniciar(dados.id); return dados; },
    atualizar: function (id, novo) { f.atualizacoes.push([id, novo]); },
    atualizarItem: function (id, o) { f.itens.push([id, o]); },
    concluir: function (id) { f.fim.push(["concluido", id]); },
    falhar: function (id, erro) { f.fim.push(["falha", id, erro]); },
    descartar: function (id) { f.fim.push(["cancelado", id]); }
  };
  f.ui = { abrir: function () { f.abriu += 1; } };
  return f;
}
var PREP_SELECAO = { schema: 1, sequenceGuid: "SEQ-1", sequenceName: "Cerimônia", fps: 30,
  clips: [{ orig: "J:/midia/C0001.MP4", proxy: "J:/midia/Proxies/C0001_Proxy.mov",
    srcIn: 2, srcOut: 14, t0: 10, t1: 22, track: 0 }] };

test("Decupar só a seleção não tem faixa própria: usa a fila do rodapé (usaFila)", function () {
  var amb = ambiente({ isCEP: true, pasta: "J:/PROJETO/_decupar/casamento" });
  assert.equal(amb.VIBE.acoes.decuparsel.usaFila, true);
  assert.equal(amb.VIBE.acoes.decuparfala.usaFila, true);
});

test("Decupar só a seleção pede o nome, entra na fila com régua por arquivo e cria o acervo",
  async function () {
    var fila = filaFake();
    var amb = ambiente({ isCEP: true, pasta: "J:/PROJETO/_decupar/casamento", prep: PREP_SELECAO,
      fila: fila, memoria: { acervos: { "Casamento": "ACERVO_casamento_manifest.json" },
        decupagens: { movimento: "ACERVO_casamento_manifest.json" } },
      aoRodarPython: function (script, args, prog, opts) {
        prog(0, 1, "analisando fontes");
        opts.aoLinha.FONTE({ id: "C0001", estado: "ritmo_ok", dt_ms: 900 });
        prog(1, 1, "analisando fontes");
        return Promise.resolve({ xml: "J:/x.xml", resumo: { ouro: { takes: 1 } } });
      } });
    // a Takes já tinha uma escolha explícita de lotes: o novo SOMA a ela
    amb.estado.nav.takes = { eventos: ["Casamento"], eventosConfirmados: true, busca: "noiva" };
    var execucao = amb.VIBE.acoes.decuparsel.rodar({}, function () {});
    await respirar();

    assert.deepEqual(JSON.parse(JSON.stringify(amb.jsx)), [["livreDecupSelPreparar", []]],
      "a seleção é lida antes de perguntar o nome");
    assert.equal(amb.modais.length, 1);
    assert.equal(amb.modais[0].titulo, "Criar acervo da seleção");
    var campo = porClasse(amb.modais[0].corpoEl, "lv-modal-inp")[0];
    assert.equal(campo.value, "Cerimônia · seleção", "o nome já vem sugerido pela sequência");
    assert.equal(fila.registros.length, 0, "nada entra na fila antes de ter nome");
    amb.modais[0].aoOk();

    var mensagem = await execucao;
    assert.match(mensagem, /Acervo “Cerimônia · seleção” criado/);
    assert.equal(fila.registros.length, 1);
    var cartao = fila.registros[0];
    assert.equal(cartao.tipo, "movimento");
    assert.equal(cartao.origem, "voce");
    assert.match(cartao.rotulo, /seleção · Cerimônia · seleção/);
    assert.deepEqual(JSON.parse(JSON.stringify(cartao.itens)),
      [{ id: "C0001", nome: "C0001.MP4", estado: "aguardando" }]);
    assert.equal(fila.abriu, 1, "a fila do rodapé abre sozinha");
    assert.deepEqual(JSON.parse(JSON.stringify(fila.itens)),
      [[cartao.id, { id: "C0001", estado: "ritmo_ok", dt_ms: 900 }]], "FONTE vira progresso do arquivo");
    assert.ok(fila.atualizacoes.some(function (a) {
      return a[0] === cartao.id && a[1].etapa === "analisando fontes" && a[1].feito === 1 && a[1].total === 1;
    }), "a etapa real do motor chega ao cartão");
    assert.deepEqual(fila.fim, [["concluido", cartao.id]]);

    var args = amb.python[0].args;
    assert.match(amb.python[0].script, /decupar_pipeline\.py$/);
    assert.equal(args[args.indexOf("--acervo") + 1], "Cerimônia · seleção");
    assert.ok(args.indexOf("--entrada-selecao") >= 0 && args.indexOf("--registrar-sem-ativar") >= 0);
    assert.equal(args.indexOf("LIVRE_SELECAO"), -1, "nada de saída sem acervo");
    var marcou = (amb.memoriasSalvas || []).filter(function (p) { return p.eventos_marcados; }).pop();
    assert.deepEqual(JSON.parse(JSON.stringify(marcou.eventos_marcados)), ["Casamento", "Cerimônia · seleção"],
      "o acervo novo aparece na Takes junto com o que já estava à mostra");
    assert.equal(marcou.eventos_marcados_confirmados, true);
    var aba = amb.patches.filter(function (p) { return p.nav && p.nav.takes; }).pop();
    assert.deepEqual(JSON.parse(JSON.stringify(aba.nav.takes)),
      { eventos: ["Casamento", "Cerimônia · seleção"], eventosConfirmados: true, busca: "noiva" },
      "a caixinha do lote novo já vem marcada na Takes, sem mexer no resto da aba");
  });

test("acervo novo da seleção respeita quem desmarcou tudo na Takes: marca só ele", async function () {
  var fila = filaFake();
  var amb = ambiente({ isCEP: true, pasta: "J:/PROJETO/_decupar/casamento", prep: PREP_SELECAO, fila: fila,
    memoria: { acervos: { "Casamento": "ACERVO_casamento_manifest.json" },
      decupagens: { movimento: "ACERVO_casamento_manifest.json" }, eventos_marcados: ["Casamento"] } });
  amb.estado.nav.takes = { eventos: [], eventosConfirmados: true };
  var execucao = amb.VIBE.acoes.decuparsel.rodar({}, function () {});
  await respirar();
  amb.modais[0].aoOk();
  await execucao;
  var marcou = (amb.memoriasSalvas || []).filter(function (p) { return p.eventos_marcados; }).pop();
  assert.deepEqual(JSON.parse(JSON.stringify(marcou.eventos_marcados)), ["Cerimônia · seleção"],
    "o que o editor desmarcou na Takes não volta marcado");
});

test("Decupar só a seleção recusa seleção vazia antes do nome e da fila", async function () {
  var fila = filaFake();
  var amb = ambiente({ isCEP: true, pasta: "J:/PROJETO/_decupar/casamento", fila: fila,
    prep: { schema: 1, sequenceGuid: "SEQ-1", sequenceName: "Cerimônia", fps: 30, clips: [] } });
  await assert.rejects(amb.VIBE.acoes.decuparsel.rodar({}, function () {}),
    /Selecione na timeline os clipes de vídeo/);
  assert.equal(amb.modais.length, 0);
  assert.equal(fila.registros.length, 0);
  assert.equal(amb.python.length, 0);
});

test("falha do motor na seleção fecha o cartão como falha, com o motivo", async function () {
  var fila = filaFake();
  var amb = ambiente({ isCEP: true, pasta: "J:/PROJETO/_decupar/casamento", prep: PREP_SELECAO, fila: fila,
    aoRodarPython: function () { return Promise.reject(new Error("o motor caiu no meio")); } });
  var execucao = amb.VIBE.acoes.decuparsel.rodar({}, function () {});
  await respirar();
  amb.modais[0].aoOk();
  await assert.rejects(execucao, /o motor caiu no meio/);
  assert.equal(fila.fim.length, 1);
  assert.equal(fila.fim[0][0], "falha");
  assert.match(fila.fim[0][2], /o motor caiu no meio/);
});

test("cancelar pelo cartão da fila para o motor e fecha como cancelado", async function () {
  var fila = filaFake(), amb;
  amb = ambiente({ isCEP: true, pasta: "J:/PROJETO/_decupar/casamento", prep: PREP_SELECAO, fila: fila,
    aoRodarPython: function () {
      var cartao = fila.registros[0];
      var r = amb.VIBE.filaAcoes.cancelar({ id: cartao.id });
      assert.equal(r.parou, true);
      return Promise.reject(amb.VIBE.ponte.CANCELADO);
    } });
  var execucao = amb.VIBE.acoes.decuparsel.rodar({}, function () {});
  await respirar();
  assert.equal(amb.VIBE.filaAcoes, undefined, "o ✕ só aparece quando o cartão existe");
  amb.modais[0].aoOk();
  await assert.rejects(execucao, function (e) { return e === amb.VIBE.ponte.CANCELADO; });
  assert.equal(amb.cancelamentos, 1, "o processo do motor recebeu o pedido de parada");
  assert.deepEqual(fila.fim.map(function (f) { return f[0]; }), ["cancelado"]);
  assert.equal(amb.VIBE.filaAcoes, null, "o ✕ some depois que o trabalho acaba");
});

test("Decupar fala roda como cartão de transcrição na fila e abre FALAS no fim", async function () {
  var fila = filaFake();
  var amb = ambiente({ isCEP: true, pasta: "J:/PROJETO/_decupar/casamento", fila: fila,
    prep: { schema: 1, sequenceGuid: "SEQ-1", sequenceName: "Cerimônia", fps: 30,
      clips: [{ orig: "J:/midia/C0001.MP4", proxy: "", srcIn: 2, srcOut: 14, t0: 10, t1: 22, track: 0 }] },
    aoRodarPython: function (script, args, prog) {
      prog(1, 2, "transcrevendo (WhisperX)");
      return Promise.resolve({ resumo: { ouro: { takes: 2 } } });
    } });
  var execucao = amb.VIBE.acoes.decuparfala.rodar({}, function () {});
  await respirar();
  assert.equal(fila.registros.length, 0, "o nome vem antes da fila");
  amb.modais[0].aoOk();
  var mensagem = await execucao;
  assert.match(mensagem, /Cerimônia · fala/);
  assert.equal(fila.registros.length, 1);
  assert.equal(fila.registros[0].tipo, "transcricao");
  assert.match(fila.registros[0].rotulo, /fala da seleção · Cerimônia · fala/);
  assert.ok(fila.atualizacoes.some(function (a) { return a[1].etapa === "transcrevendo (WhisperX)"; }));
  assert.deepEqual(fila.fim, [["concluido", fila.registros[0].id]]);
  assert.deepEqual(JSON.parse(JSON.stringify(amb.aberturasFala)), [{ acervo: "Cerimônia · fala" }]);
  assert.deepEqual(amb.abas, ["takes"]);
});

test("a janela do Diretor IA carrega música, papel da fala e ideia, na ordem", function () {
  var amb = pintar();
  tile(amb, "diretoria").click();
  assert.deepEqual(porClasse(popup(amb), "lvx-card-hospedado").map(function (c) {
    return c.getAttribute("data-etapa");
  }), ["musica", "fala", "ideia"]);
  assert.deepEqual(["musica", "fala", "ideia"].map(function (id) { return amb.donos[id].iniciar; }),
    [1, 1, 1]);
});

test("fechar a janela solta o dono: recolher (quando existe) e parar", function () {
  var amb = pintar();
  tile(amb, "diretoria").click();
  fecharJanela(amb);
  assert.equal(popup(amb), null, "a janela sai da tela");
  assert.deepEqual(["musica", "fala", "ideia"].map(function (id) { return amb.donos[id].parar; }),
    [1, 1, 1], "nenhum relógio/áudio fica preso quando a janela fecha");
  assert.equal(amb.donos.musica.recolher, 1, "recolher vem antes do parar em quem tem o hook");
  assert.equal(amb.donos.resumo.parar, 0, "quem não estava na janela não é tocado");
});

test("reabrir a janela acorda o dono de novo (o ciclo é simétrico)", function () {
  var amb = pintar();
  tile(amb, "resumoacervo").click();
  assert.equal(amb.donos.resumo.iniciar, 1);
  fecharJanela(amb);
  assert.equal(amb.donos.resumo.parar, 1);
  assert.equal(amb.donos.resumo.recolher, 0, "quem não tem recolher não quebra");
  tile(amb, "resumoacervo").click();
  assert.equal(amb.donos.resumo.iniciar, 2);
});

test("trocar de janela solta a anterior — uma por vez, como no dock", function () {
  var amb = pintar();
  tile(amb, "diretoria").click();
  tile(amb, "resumoacervo").click();
  assert.equal(amb.donos.fala.parar, 1, "a janela do Diretor soltou também o papel da fala");
  assert.equal(amb.donos.resumo.iniciar, 1);
  assert.equal(porClasse(popup(amb), "lvx-card-hospedado").length, 1);
});

test("enquanto a janela está aberta o card repinta pela porta genérica",
  function () {
    var amb = pintar();
    tile(amb, "diretoria").click();
    assert.equal(amb.donos.musica.corpos.length, 1);
    assert.equal(typeof amb.publicar, "function",
      "a janela assina VIBE.produzir.assinar — a mesma porta da casca de Produzir");
    amb.publicar({ etapas: {} });
    assert.equal(amb.donos.musica.corpos.length, 2, "o card repinta com o corpo novo");
    fecharJanela(amb);
    assert.equal(amb.largou, true, "a assinatura morre com a janela");
  });

// ------------------------------------------------------------------ C2: a faixa
test("a faixa «sobre: …» fica no topo do card, dentro da janela", async function () {
  var amb = pintar();
  tile(amb, "diretoria").click();
  await respirar();
  var card = cardDe(amb, "musica");
  var fonte = porClasse(card, "lvx-fonte")[0];
  assert.ok(fonte, "todo card da janela tem a faixa da fonte");
  assert.equal(card.children[0], fonte, "a faixa vem ACIMA do corpo do dono");
  assert.equal(texto(fonte), "sobre: ✦ Ouro · 43 takes");
});

test("a janela do Resumo fala de acervo, não de pool", async function () {
  var amb = pintar({ acervo: "Evento (bin)" });
  tile(amb, "resumoacervo").click();
  await respirar();
  assert.equal(texto(porClasse(cardDe(amb, "resumo"), "lvx-fonte")[0]),
    "sobre: acervo Evento (bin)");
});

test("trocar a pool com a janela aberta remonta a faixa", async function () {
  var amb = pintar({ pool: { nome: "Variações", simbolo: "◆", tipo: "pilha", pilha: "variacao" } });
  tile(amb, "diretoria").click();
  await respirar();
  assert.equal(texto(porClasse(cardDe(amb, "musica"), "lvx-fonte")[0]),
    "sobre: ◆ Variações · 81 takes");

  amb.estado.pool = { nome: "Ouro", simbolo: "✦", tipo: "pilha", pilha: "ouro" };
  amb.VIBE.eventos.emitir("decupagemAtualizada");
  await respirar();
  assert.equal(texto(porClasse(cardDe(amb, "musica"), "lvx-fonte")[0]),
    "sobre: ✦ Ouro · 43 takes");
});

// ------------------------------------------------------------------ C2: montando
test("fechar com o Diretor MONTANDO pergunta antes — nunca fecha calado",
  function () {
    var amb = pintar({ montando: true });
    tile(amb, "diretoria").click();
    fecharJanela(amb);
    assert.equal(amb.modais.length, 1, "a pergunta apareceu");
    var pergunta = amb.modais[0];
    assert.equal(pergunta.ok, "cancelar o processamento");
    assert.equal(pergunta.cancelar, "deixar rodando");
    assert.ok(String(pergunta.corpo).indexOf("rodapé") >= 0,
      "a copy diz onde o trabalho continua aparecendo: " + pergunta.corpo);
    assert.deepEqual(["musica", "fala", "ideia"].map(function (id) { return amb.donos[id].parar; }),
      [0, 0, 0], "«deixar rodando» é a saída segura: os cards ficam vivos por trás");
    assert.equal(amb.cancelamentos, 0, "e nada é cancelado sem o editor mandar");
  });

test("«cancelar o processamento» usa a porta de sempre e responde a prévia",
  function () {
    var amb = pintar({ montando: true });
    tile(amb, "diretoria").click();
    // a prévia real do wp5b mora dentro do card: sem resposta, o motor fica
    // pendurado nela pra sempre
    var card = cardDe(amb, "ideia");
    var previa = new Elemento("div"); previa.className = "fx-previa-host";
    var acoes = new Elemento("div"); acoes.className = "fx-previa-acoes";
    var respondida = 0;
    var cancelar = new Elemento("button");
    cancelar.textContent = "cancelar";
    cancelar.addEventListener("click", function () { respondida += 1; });
    acoes.appendChild(cancelar);
    previa.appendChild(acoes);
    card.appendChild(previa);

    fecharJanela(amb);
    amb.modais[0].aoOk();
    assert.equal(respondida, 1, "a prévia é respondida — nada fica pendurado (lição do wp5b)");
    assert.equal(amb.cancelamentos, 1, "e o cancelamento sai pela ponte, como o botão do fluxo");
  });

test("fechar OUTRA janela com o Diretor montando por trás não pergunta nada",
  function () {
    var amb = pintar({ montando: true });
    tile(amb, "resumoacervo").click();
    fecharJanela(amb);
    assert.deepEqual(amb.modais, [],
      "a pergunta é da janela do Diretor — no Resumo seria conversa fiada");
    assert.equal(amb.donos.resumo.parar, 1, "e essa janela solta o dono normalmente");
  });

test("sem o Diretor montando, fechar não pergunta nada", function () {
  var amb = pintar();
  tile(amb, "diretoria").click();
  fecharJanela(amb);
  assert.deepEqual(amb.modais, []);
  assert.equal(amb.donos.ideia.parar, 1);
});

// ------------------------------------------------------------------ C4: a porta
test("VIBE.livre.abrirFerramentaPopup abre a janela e é honesta", function () {
  var amb = pintar();
  assert.equal(amb.VIBE.livre.abrirFerramentaPopup("diretoria"), true);
  assert.ok(cardDe(amb, "ideia"), "a janela abriu com o card dentro");
  assert.equal(amb.VIBE.livre.abrirFerramentaPopup("nao-existe"), false);
  assert.equal(amb.VIBE.livre.abrirFerramentaPopup(""), false);
  assert.equal(amb.VIBE.livre.abrirFerramentaPopup("decuparsel"), false,
    "ferramenta sem janela não finge que abriu uma");
});

test("a porta de janela não sequestra mais o botão Decupar fala",
  function () {
    var amb = ambiente();
    assert.equal(amb.VIBE.livre.abrirFerramentaPopup("decuparfala"), false);
    assert.equal(amb.VIBE.livre.abrirFerramentaPopup("diretoria"), true,
      "o papel da fala continua acessível dentro do Diretor");
    assert.ok(cardDe(amb, "fala"));
  });

test("VIBE.livre.abrirGrupo continua existindo — os grupos não morreram",
  function () {
    var amb = pintar({ gruposLivre: { acabamento: false } });
    assert.equal(amb.VIBE.livre.abrirGrupo("acabamento"), true);
    assert.equal(amb.estado.gruposLivre.acabamento, true, "abrir persiste em gruposLivre");
    assert.equal(amb.VIBE.livre.abrirGrupo("nao-existe"), false);
  });

// ------------------------------------------------------------------ favoritos
test("★ guarda o id CRU das ferramentas novas e o dock as pinta", function () {
  var amb = pintar();
  porClasse(tile(amb, "diretoria"), "lvx-star")[0].click();
  assert.deepEqual(amb.VIBE.dock.favoritos(), ["diretoria"],
    "o favorito guarda «diretoria» — ids de ferramenta nunca mudam");
  assert.equal(amb.VIBE.dock.ehFavorito("diretoria"), true);
  var dock = amb.VIBE.dock.el();
  var chip = porClasse(dock, "dk-fav").filter(function (c) {
    return c.getAttribute("data-acao") === "diretoria";
  })[0];
  assert.ok(chip, "o chip do favorito aparece no dock");
  assert.ok(texto(chip).indexOf("Diretor IA") >= 0 || chip.innerHTML.indexOf("Diretor IA") >= 0);
});

// ------------------------------------------------------------------ ordem dos <script>
test("sem VIBE.produzirEtapas a Livre continua de pé e a janela é honesta",
  function () {
    var amb = pintar({ semDonos: true });
    assert.deepEqual(porClasse(amb.host, "lvx-sec").filter(function (e) {
      return texto(e) !== "Ferramentas";
    }).map(texto), ["Decupar · Diretor IA · Resumo"]);
    tile(amb, "diretoria").click();
    var pop = popup(amb);
    assert.ok(pop, "a janela abre do mesmo jeito");
    assert.equal(porClasse(pop, "lvx-card-hospedado").length, 0,
      "dono ausente não vira card vazio nem erro");
    assert.equal(porClasse(pop, "lvx-pop-vazio").length, 1,
      "o editor fica sabendo, em vez de olhar pra uma janela muda");
    fecharJanela(amb);
  });

// ------------------------------------------------------------------ ajuda leiga
test("o cabeçalho do grupo ganha o « ? » com a frase leiga de nav.js", function () {
  var amb = pintar();
  var linhas = porClasse(amb.host, "lvx-sec-cab");
  assert.equal(linhas.length, 2, "só os grupos COM verbete ganham a linha do « ? »");
  assert.equal(porClasse(linhas[0], "help-btn")[0].ajuda,
    "O trabalho pesado do material: decupar, o Diretor IA e o resumo.");
  assert.equal(texto(linhas[0].children[0]), "Decupar · Diretor IA · Resumo",
    "o « ? » fica FORA do cabeçalho");
});

test("sem AJUDA_GRUPOS_LIVRE o cabeçalho continua igual — sem « ? », sem erro",
  function () {
    var amb = pintar({ semAjuda: true });
    assert.equal(porClasse(amb.host, "lvx-sec-cab").length, 0);
    assert.equal(porClasse(amb.host, "help-btn").length, 0);
    assert.equal(porClasse(amb.host, "lvx-sec-toggle").length, 3);
  });
