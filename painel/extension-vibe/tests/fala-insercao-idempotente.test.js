"use strict";
/* BUG-R2-02 (bancada Mac, 2026-08-21): a fala entrou na timeline, mas o
   painel mostrou zero e deixou a mesma escolha pronta para um retry. O retry
   inseriu o mesmo C2414 outra vez.

   Estes testes cobrem as duas fronteiras que discordavam:
   - painel: consome a contagem estruturada, sem procurar palavras no texto;
   - JSX: confirma o item plantado e reconhece o mesmo plano num segundo envio. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var raiz = require("./_carregar-vibe.js");
var FALA_UI = path.join(raiz.V4, "fala-ui.js");
var EDITAR_JSX = path.join(raiz.RAIZ, "jsx", "editar.jsx");

function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.parentNode = null; this.textContent = "";
  this.className = ""; this._html = ""; this.listeners = {}; this.style = {};
  this.disabled = false; this.isConnected = true; this.value = "";
  var self = this;
  this.classList = {
    add: function (nome) {
      if (!this.contains(nome)) { self.className += (self.className ? " " : "") + nome; }
    },
    remove: function (nome) {
      self.className = self.className.split(/\s+/).filter(function (x) { return x && x !== nome; }).join(" ");
    },
    contains: function (nome) { return self.className.split(/\s+/).indexOf(nome) >= 0; },
    toggle: function (nome, ligado) {
      if (ligado === undefined) { ligado = !this.contains(nome); }
      if (ligado) { this.add(nome); } else { this.remove(nome); }
    }
  };
}
Elemento.prototype.appendChild = function (filho) {
  filho.parentNode = this; this.children.push(filho); return filho;
};
Elemento.prototype.removeChild = function (filho) {
  this.children = this.children.filter(function (x) { return x !== filho; });
  filho.parentNode = null; return filho;
};
Elemento.prototype.addEventListener = function (tipo, fn) { this.listeners[tipo] = fn; };
Elemento.prototype.click = function () {
  if (!this.disabled && this.listeners.click) { this.listeners.click(); }
};
Elemento.prototype.querySelector = function (seletor) {
  var tag = String(seletor || "").toUpperCase(), achado = null;
  (function varrer(no) {
    var i;
    for (i = 0; !achado && i < (no.children || []).length; i++) {
      if (no.children[i].tagName === tag) { achado = no.children[i]; }
      else { varrer(no.children[i]); }
    }
  })(this);
  return achado;
};
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html; },
  set: function (valor) { this._html = String(valor || ""); this.children = []; }
});

function documentoFake() {
  return {
    body: new Elemento("body"),
    createElement: function (tag) { return new Elemento(tag); },
    createTextNode: function (valor) {
      var no = new Elemento("#text"); no.textContent = String(valor || ""); return no;
    }
  };
}
function elementos(no, tag, out) {
  out = out || [];
  if (no.tagName === String(tag).toUpperCase()) { out.push(no); }
  (no.children || []).forEach(function (filho) { elementos(filho, tag, out); });
  return out;
}
function texto(no) {
  return String(no.textContent || "") + " " + String(no._html || "") + " " +
    (no.children || []).map(texto).join(" ");
}
function botao(no, trecho) {
  return elementos(no, "button").filter(function (item) {
    return texto(item).indexOf(trecho) >= 0;
  })[0] || null;
}
function esperar() {
  return new Promise(function (resolve) { setTimeout(resolve, 0); });
}
async function assentar() { await esperar(); await esperar(); await esperar(); await esperar(); }

function ambientePainel(retornoJsx) {
  var doc = documentoFake();
  var amb = raiz.carregarVibe(["fala.js", "fala-vazio.js"], { document: doc });
  var manifesto = {
    originais: { C2414: "/Users/editor/C2414.MP4" },
    takes: [{ src: "C2414", "in": 0.767, out: 19.519, texto: "fala real",
      palavras: [{ word: "fala", start: 0.767, end: 19.519 }] }]
  };
  amb.chamadas = { jsx: 0, toasts: [] };
  amb.VIBE.ui = {
    h: function (tag, classe, html) {
      var el = new Elemento(tag); el.className = classe || "";
      if (html != null) { el.innerHTML = html; }
      return el;
    },
    botao: function (rotulo, opts) {
      var el = new Elemento("button"), span = new Elemento("span");
      opts = opts || {}; el.className = opts.classe || ""; span.textContent = rotulo;
      el.appendChild(span);
      if (opts.onClick) { el.addEventListener("click", opts.onClick); }
      return el;
    },
    toast: function (mensagem, tipo) {
      amb.chamadas.toasts.push({ mensagem: String(mensagem), tipo: String(tipo || "") });
    },
    modal: function () {}
  };
  amb.VIBE.env = {
    join: function () { return Array.prototype.join.call(arguments, "/").replace(/\/+/g, "/"); },
    fs: {
      existsSync: function (p) { return /fala\.json$/.test(String(p)); },
      readFileSync: function () { return JSON.stringify(manifesto); }
    }
  };
  amb.VIBE.ponte = {
    lerMemoria: function () { return { decupagens: { fala: "fala.json" } }; },
    salvarMemoria: function () {},
    pastaTrabalho: function () { return "D:/trabalho"; },
    evalJsx: function () { amb.chamadas.jsx++; return Promise.resolve(retornoJsx); },
    parseOk: function (raw) {
      var s = String(raw || "");
      if (s.indexOf("OK") !== 0) { throw new Error(s); }
      return s.replace(/^OK:?\s?/, "");
    },
    jsonDe: function (raw) { return JSON.parse(this.parseOk(raw)); }
  };
  amb.VIBE.sequenceContext = {
    capturar: function () { return Promise.resolve({ sequenceID: "seq-1", playhead_s: 0 }); }
  };
  // B2 (26/08): a tela antiga só insere na sequência de trabalho — a porta do
  // pacote ST é exigida; aqui seq-1 É a ST (pino mudado de propósito)
  amb.VIBE.sequenciaTrabalho = { ehST: function (id) { return id === "seq-1"; }, ehDecupagem: function () { return false; } };
  vm.runInContext(fs.readFileSync(FALA_UI, "utf8"), amb.contexto, { filename: FALA_UI });
  amb.host = new Elemento("div");
  amb.VIBE.falaUI.render(amb.host);
  return amb;
}

test("painel lê a contagem estruturada: sucesso real limpa a escolha", async function () {
  var retorno = "OK " + JSON.stringify({ schema: 1, total: 1, inseridos: 1,
    jaInseridos: 0, falharam: 0, falhas: [] });
  var amb = ambientePainel(retorno);
  botao(amb.host, "Escolher").click();
  assert.match(texto(amb.host), /1 bloco\s*·\s*18,8s/, "a escolha real ficou armada");

  botao(amb.host, "inserir agora").click();
  await assentar();

  assert.equal(amb.chamadas.jsx, 1);
  assert.match(amb.chamadas.toasts[0].mensagem, /Entrou 1 de 1 bloco/);
  assert.equal(amb.chamadas.toasts[0].tipo, "ok");
  assert.match(texto(amb.host), /0 blocos\s*·\s*0,0s/,
    "timeline confirmada limpa a escolha e não convida ao retry");
  assert.doesNotMatch(texto(amb.host), /Escolhido ✓/);
});

function colecao(itens, numItems) {
  var out = {}, i;
  for (i = 0; i < itens.length; i++) { out[i] = itens[i]; }
  Object.defineProperty(out, "numItems", { configurable: true,
    get: numItems || function () { return itens.length; } });
  out.sincronizar = function () {
    var k;
    for (k in out) {
      if (Object.prototype.hasOwnProperty.call(out, k) && /^\d+$/.test(k)) { delete out[k]; }
    }
    for (k = 0; k < itens.length; k++) { out[k] = itens[k]; }
  };
  return out;
}
/* Contrato de 26/08 (regra do dono): a fala entra SEM ripple em trilhas
   LIVRES. A1 tem a música (0–120 s) → o áudio do bloco vai para uma A2 criada
   pelo QE; vídeo em V1 (vazia). A leitura atrasada da coleção (R2-02) agora é
   a de A2, logo depois do overwriteClip. */
function carregarJsxComAtrasoDeA1() {
  var videoItens = [], audioItens = [{ projectItem: { name: "musica.mp3", nodeId: "musica" },
    start: { seconds: 0 }, end: { seconds: 120 } }], a2Itens = [];
  var leiturasAtrasadas = 0, chamadasInsert = 0, proximoSub = 0;
  var videoClips = colecao(videoItens), audioClips = colecao(audioItens);
  var a2Clips = colecao(a2Itens, function () {
    if (leiturasAtrasadas > 0) { leiturasAtrasadas--; return a2Itens.length - 1; }
    return a2Itens.length;
  });
  function item(sub, t) {
    var it = { projectItem: sub, start: { seconds: t }, end: { seconds: t + 18.752 } };
    it.setSelected = function () {}; it.remove = function () {};
    return it;
  }
  var a1 = { clips: audioClips, isLocked: function () { return false; },
    overwriteClip: function () { throw new Error("A1 está ocupada pela música: o jsx não pode escrever aqui"); } };
  var a2 = { clips: a2Clips, isLocked: function () { return false; },
    overwriteClip: function (sub, pos) {
      var t = Number(pos && pos.seconds != null ? pos.seconds : pos) || 0;
      a2Itens.push(item(sub, t)); a2Clips.sincronizar();
      /* O dump posterior já enxerga o clipe, mas a primeira leitura imediata de
         numItems ainda traz a coleção anterior — comportamento da bancada. */
      leiturasAtrasadas = 1;
    } };
  var v1 = {
    clips: videoClips,
    isLocked: function () { return false; },
    overwriteClip: function (sub, pos) {
      var t = Number(pos && pos.seconds != null ? pos.seconds : pos) || 0;
      chamadasInsert++;
      videoItens.push(item(sub, t)); videoClips.sincronizar();
    }
  };
  var audioTracks = { numTracks: 1, 0: a1 };
  var seq = { sequenceID: "seq-1", name: "EDIT [IDEIA A]", videoTracks: { numTracks: 1, 0: v1 },
    audioTracks: audioTracks, timebase: String(254016000000 / 25), linkSelection: function () {} };
  var master = {
    name: "C2414.MP4", nodeId: "master-C2414",
    createSubClip: function (nome) {
      proximoSub++;
      return { name: nome, nodeId: "sub-" + proximoSub };
    }
  };
  var ctx = {
    console: console,
    Time: function () { this.seconds = 0; },
    $: { global: {}, os: "Macintosh" },
    app: { enableQE: function () {}, project: { activeSequence: seq, openSequence: function () {},
      sequences: { numSequences: 1, 0: seq }, rootItem: {} } },
    qe: { project: { getActiveSequence: function () { return { addTracks: function (nv, vi, na) {
      if (na > 0) { audioTracks[1] = a2; audioTracks.numTracks = 2; }
    } }; } } },
    midiaCriarSessao: function () { return {}; },
    midiaAcharOuImportar: function () {
      return { item: master, "final": "/Users/editor/C2414.MP4", existe: true };
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(EDITAR_JSX, "utf8"), ctx, { filename: EDITAR_JSX });
  return { ctx: ctx, v1: v1, a1: a1, a2: a2,
    chamadasInsert: function () { return chamadasInsert; } };
}
function planoC2414() {
  return [{ id: "C2414::0::0.767::19.519::run0", t: 0,
    path: "/Users/editor/C2414.MP4", "in": 0.767, out: 19.519, midia: "video" }];
}
function payloadOk(raw) {
  assert.match(String(raw), /^OK\s+\{/, "o resultado da mutação precisa ser estruturado: " + raw);
  return JSON.parse(String(raw).replace(/^OK\s+/, ""));
}

test("JSX conta o bloco que a timeline confirmou mesmo com a coleção de áudio momentaneamente atrasada", function () {
  var amb = carregarJsxComAtrasoDeA1();
  var raw = amb.ctx.editarInserirFalas(JSON.stringify(planoC2414()), "seq-1");
  var resposta = payloadOk(raw);

  assert.equal(amb.v1.clips.numItems, 1, "C2414 entrou de verdade em V1");
  assert.equal(amb.a1.clips.numItems, 1, "A1 (música) não foi tocada");
  assert.equal(amb.a2.clips.numItems, 1, "o áudio entrou na A2 criada, e o dump posterior enxerga");
  assert.deepEqual({ total: resposta.total, inseridos: resposta.inseridos,
    jaInseridos: resposta.jaInseridos, falharam: resposta.falharam },
  { total: 1, inseridos: 1, jaInseridos: 0, falharam: 0 });
});

test("reenviar o mesmo plano não insere um segundo C2414", function () {
  var amb = carregarJsxComAtrasoDeA1();
  var plano = JSON.stringify(planoC2414());
  payloadOk(amb.ctx.editarInserirFalas(plano, "seq-1"));
  var segunda = payloadOk(amb.ctx.editarInserirFalas(plano, "seq-1"));

  assert.equal(amb.chamadasInsert(), 1, "o host recebe só um insertClip");
  assert.equal(amb.v1.clips.numItems, 1, "retry não duplica a fala na timeline");
  assert.deepEqual({ total: segunda.total, inseridos: segunda.inseridos,
    jaInseridos: segunda.jaInseridos, falharam: segunda.falharam },
  { total: 1, inseridos: 0, jaInseridos: 1, falharam: 0 });
});
