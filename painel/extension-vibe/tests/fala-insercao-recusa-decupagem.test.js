"use strict";
/* B2 (revisão 26/08, modelo consolidado §1.1): decupagem é acervo, nunca bancada.
   - JSX: editarInserirFalas recusa DECUPADO_* pela MESMA guarda das outras
     funções de escrita (_edRecusaDecupagem), antes de tocar qualquer trilha;
   - painel (tela antiga fala-ui.js): sem a porta do pacote ST o botão nasce
     desligado com a frase da aba nova; com a porta, decupagem é recusada com
     frase leiga e sequência que não é ST também. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var raiz = require("./_carregar-vibe.js");
var dom = require("./_dom-fake.js");
var EDITAR_JSX = path.join(raiz.RAIZ, "jsx", "editar.jsx");
var FALA_UI = path.join(raiz.V4, "fala-ui.js");

// ---------------------------------------------------------------- JSX (dublê)
function colecao(itens) {
  var out = {}, i;
  for (i = 0; i < itens.length; i++) { out[i] = itens[i]; }
  Object.defineProperty(out, "numItems", { get: function () { return itens.length; } });
  return out;
}
function jsxCom(nomeSeq) {
  var inseridos = 0;
  var trilha = { clips: colecao([]), isLocked: function () { return false; },
    insertClip: function () { inseridos++; }, overwriteClip: function () { inseridos++; } };
  var seq = { sequenceID: "seq-1", name: nomeSeq, videoTracks: { numTracks: 1, 0: trilha },
    audioTracks: { numTracks: 1, 0: trilha } };
  var ctx = { console: console, Time: function () { this.seconds = 0; }, $: { global: {}, os: "Windows" },
    app: { project: { activeSequence: seq, sequences: { numSequences: 1, 0: seq }, rootItem: {} } },
    midiaCriarSessao: function () { return {}; },
    midiaAcharOuImportar: function () { return { item: { name: "C0001.MP4", nodeId: "m", createSubClip: function (n) { return { name: n, nodeId: "s" }; } }, "final": "G:/x/C0001.MP4", existe: true }; } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(EDITAR_JSX, "utf8"), ctx, { filename: EDITAR_JSX });
  return { ctx: ctx, inseridos: function () { return inseridos; } };
}
var PLANO = JSON.stringify([{ id: "x::run0", t: 0, path: "G:/x/C0001.MP4", "in": 1, out: 3, midia: "video" }]);

test("JSX: editarInserirFalas recusa a sequência de decupagem antes de tocar a timeline", function () {
  ["DECUPADO_OURO_05", "DECUPADO_FALA", "decupado_ouro_05 [IDEIA A]"].forEach(function (nome) {
    var amb = jsxCom(nome), raw = String(amb.ctx.editarInserirFalas(PLANO, "seq-1"));
    var esperado = amb.ctx._edEhDecupagem(nome);
    if (esperado) {
      assert.match(raw, /^ERRO esta é uma sequência de decupagem/, nome);
      assert.ok(raw.indexOf("«" + nome + "»") >= 0, nome);
      assert.equal(amb.inseridos(), 0, "nada entra na decupagem: " + nome);
    } else {
      assert.doesNotMatch(raw, /sequência de decupagem/, nome);
    }
  });
  var ok = jsxCom("DECUPADO_OURO_05 [IDEIA A]");
  assert.doesNotMatch(String(ok.ctx.editarInserirFalas(PLANO, "seq-1")), /sequência de decupagem/, "a ST não é recusada");
});

test("JSX: a guarda é a mesma das outras funções de escrita (texto do fonte)", function () {
  var src = fs.readFileSync(EDITAR_JSX, "utf8");
  var corpo = src.split("function editarInserirFalas")[1].split("\nfunction ")[0];
  var antes = corpo.indexOf("_edRecusaDecupagem(seq)"), primeiraEscrita = corpo.indexOf("_edSobrescrever(");
  assert.ok(antes > 0 && antes < primeiraEscrita, "recusa no topo, antes de qualquer overwriteClip");
  assert.ok(corpo.indexOf("insertClip") < 0, "nunca insertClip (ripple) na fala");
  assert.ok(corpo.indexOf("_edRecusaDecupagem") < corpo.indexOf("_parse(jsonStr)"), "antes até de ler o plano");
});

// ---------------------------------------------------------------- painel (fala-ui.js)
function painel(opts) {
  opts = opts || {};
  var doc = dom.criarDocumento();
  var amb = raiz.carregarVibe(["fala.js", "fala-vazio.js"], { document: doc });
  var manifesto = { originais: { C2414: "/x/C2414.MP4" }, takes: [{ src: "C2414", "in": 0.7, out: 19.5, texto: "fala real",
    palavras: [{ word: "fala", start: 0.7, end: 19.5 }] }] };
  amb.toasts = []; amb.jsx = 0;
  amb.VIBE.ui = {
    h: function (tag, classe, html) { var e = doc.createElement(tag); e.className = classe || ""; if (html != null) { e.innerHTML = html; } return e; },
    botao: function (rotulo, o) { o = o || {}; var b = doc.createElement("button"); b.className = o.classe || ""; var s = doc.createElement("span"); s.textContent = rotulo; b.appendChild(s); if (o.onClick) { b.addEventListener("click", o.onClick); } b.querySelector = function () { return s; }; return b; },
    toast: function (m, t) { amb.toasts.push([String(m), String(t || "")]); }, modal: function () {}
  };
  amb.VIBE.env = { join: function () { return Array.prototype.join.call(arguments, "/"); },
    fs: { existsSync: function (p) { return /fala\.json$/.test(String(p)); }, readFileSync: function () { return JSON.stringify(manifesto); } } };
  amb.VIBE.ponte = { lerMemoria: function () { return { decupagens: { fala: "fala.json" } }; }, salvarMemoria: function () {},
    pastaTrabalho: function () { return "D:/w"; }, evalJsx: function () { amb.jsx++; return Promise.resolve("OK {}"); },
    jsonDe: function (raw) { return JSON.parse(String(raw).replace(/^OK\s*/, "")); } };
  amb.VIBE.sequenceContext = { capturar: function () { return Promise.resolve(opts.ctx || { sequenceID: "seq-1", nome: "DECUPADO_OURO_05", playhead_s: 0 }); } };
  if (opts.porta) { amb.VIBE.sequenciaTrabalho = opts.porta; }
  vm.runInContext(fs.readFileSync(FALA_UI, "utf8"), amb.contexto, { filename: FALA_UI });
  amb.host = doc.createElement("main");
  amb.VIBE.falaUI.render(amb.host);
  dom.botaoPorTexto(amb.host, "Escolher").click();
  return amb;
}
function assentar() { return new Promise(function (r) { setTimeout(r, 10); }); }

test("painel sem a porta da ST: «inserir agora» nasce desligado com a frase da aba nova", function () {
  var amb = painel();
  var inserir = dom.botaoPorTexto(amb.host, "inserir agora");
  assert.equal(inserir.disabled, true);
  assert.ok(dom.texto(amb.host).indexOf("crie a sequência de trabalho pela música ou pelo Diretor IA") >= 0);
  inserir.click();
  assert.equal(amb.jsx, 0);
});

test("painel com a porta: decupagem na tela é recusada com frase leiga, nenhum JSX", function () {
  var amb = painel({ porta: { ehST: function () { return false; }, ehDecupagem: function (ctx) { return /^DECUPADO_/.test(ctx.nome); } } });
  var inserir = dom.botaoPorTexto(amb.host, "inserir agora");
  assert.equal(inserir.disabled, false);
  inserir.click();
  return assentar().then(function () {
    assert.equal(amb.jsx, 0, "nada chega ao Premiere");
    var ultimo = amb.toasts[amb.toasts.length - 1];
    assert.ok(ultimo[0].indexOf("sequência de decupagem («DECUPADO_OURO_05»)") >= 0, ultimo[0]);
    assert.equal(ultimo[1], "erro");
    assert.equal(inserir.disabled, false, "o botão volta");
  });
});

test("painel com a porta: sequência que não é ST também é recusada; a ST passa", function () {
  var amb = painel({ ctx: { sequenceID: "seq-9", nome: "EDIT FINAL", playhead_s: 0 },
    porta: { ehST: function (id) { return id === "seq-1"; }, ehDecupagem: function () { return false; } } });
  dom.botaoPorTexto(amb.host, "inserir agora").click();
  return assentar().then(function () {
    assert.equal(amb.jsx, 0);
    assert.ok(amb.toasts[amb.toasts.length - 1][0].indexOf("crie a sequência de trabalho") >= 0);
    var ok = painel({ ctx: { sequenceID: "seq-1", nome: "X [IDEIA A]", playhead_s: 0 },
      porta: { ehST: function (id) { return id === "seq-1"; }, ehDecupagem: function () { return false; } } });
    dom.botaoPorTexto(ok.host, "inserir agora").click();
    return assentar().then(function () { assert.equal(ok.jsx, 1, "na ST o JSX é chamado"); });
  });
});
