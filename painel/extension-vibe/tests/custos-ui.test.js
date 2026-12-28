"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("fs");
var path = require("path");
var vm = require("vm");

var RAIZ = path.resolve(__dirname, "..", "..");
var CUSTOS = path.join(RAIZ, "extension-vibe", "js", "v4", "custos.js");
var AJUSTES = path.join(RAIZ, "extension-vibe", "js", "v4", "ajustes.js");

function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
}
Elemento.prototype.appendChild = function (filho) { this.children.push(filho); return filho; };
Elemento.prototype.addEventListener = function (tipo, fn) { this.listeners[tipo] = fn; };
Elemento.prototype.setAttribute = function (nome, valor) { this.attributes[nome] = String(valor); };
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (valor) { this._html = String(valor); this.children = []; }
});

function criarDocumento() {
  return {
    head: new Elemento("head"),
    createElement: function (tag) { return new Elemento(tag); },
    getElementById: function () { return null; }
  };
}

function textoDaArvore(no) {
  return String(no.textContent || "") + (no.children || []).map(textoDaArvore).join(" ");
}

function acharBotao(no, texto) {
  if (no.tagName === "BUTTON" && no.textContent === texto) { return no; }
  for (var i = 0; i < (no.children || []).length; i++) {
    var achado = acharBotao(no.children[i], texto); if (achado) { return achado; }
  }
  return null;
}

function acharClasse(no, classe) {
  if (String(no.className || "").split(/\s+/).indexOf(classe) >= 0) { return no; }
  for (var i = 0; i < (no.children || []).length; i++) {
    var achado = acharClasse(no.children[i], classe); if (achado) { return achado; }
  }
  return null;
}

function carregar() {
  var documento = criarDocumento();
  function h(tag, classe, texto) {
    var el = documento.createElement(tag); el.className = classe || "";
    if (texto != null) { el.textContent = String(texto); }
    return el;
  }
  var VIBE = {
    env: { isCEP: false, fs: null }, config: { PROJECT: "C:/VIBE" },
    ponte: { projetoInfo: function () { return Promise.resolve({ nome: "casamento" }); } },
    ui: { h: h }, icons: { el: function () { return documento.createElement("svg"); } }, estado: {}
  };
  var contexto = {
    window: { VIBE: VIBE }, document: documento, console: console, Promise: Promise, Date: Date,
    JSON: JSON, Math: Math, Number: Number, String: String, Array: Array,
    Object: Object, Error: Error, RegExp: RegExp, isFinite: isFinite,
    parseInt: parseInt, parseFloat: parseFloat, setTimeout: setTimeout,
    clearTimeout: clearTimeout, localStorage: { getItem: function () { return null; } }
  };
  contexto.window.window = contexto.window;
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(CUSTOS, "utf8"), contexto, { filename: CUSTOS });
  vm.runInContext(fs.readFileSync(AJUSTES, "utf8"), contexto, { filename: AJUSTES });
  VIBE.__documentoTeste = documento;
  return contexto.window.VIBE;
}

test("modelo cria barras só de USD com rótulos leigos", function () {
  var VIBE = carregar();
  var entradas = [
    { ts: "2026-08-07T10:00:00", ferramenta: "transicao_ia", modelo: "veo", unidade: "usd", valor: 4 },
    { ts: "2026-08-07T09:00:00", ferramenta: "diretor", modelo: "deepseek", unidade: "usd", valor: 2 },
    { ts: "2026-08-07T08:00:00", ferramenta: "visao", modelo: "gemini", unidade: "usd", valor: 1 },
    { ts: "2026-08-07T07:00:00", ferramenta: "narracao", modelo: "v3", unidade: "chars", valor: 18240 }
  ];
  var m = VIBE.ajustesCustos.modelo(entradas, null);
  assert.equal(m.totalUsd, 7);
  assert.equal(m.chamadasUsd, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(
    m.barras.map(function (b) { return b.rotulo; })
  )), [
    "Vídeo — transição IA", "Diretor IA", "Visão (juiz / triagem)"
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(
    m.barras.map(function (b) { return b.percentual; })
  )), [57, 29, 14]);
  assert.equal(VIBE.ajustesCustos.rotulo("narracao"), "Narração");
  assert.equal(m.narracao.chars, 18240);
  assert.equal(m.narracao.chamadas, 1);
});

test("cota usa consumo mensal e só estima US$ quando há limite e preço", function () {
  var VIBE = carregar();
  var comPreco = VIBE.ajustesCustos.normalizarAssinatura({
    character_count: 31000, character_limit: 100000, monthly_price: 22
  }, 18240);
  assert.equal(comPreco.percentual, 31);
  assert.equal(comPreco.usdEstimado, 4.0128);
  var semPreco = VIBE.ajustesCustos.normalizarAssinatura({
    character_count: 31000, character_limit: 100000
  }, 18240);
  assert.equal(semPreco.percentual, 31);
  assert.equal(semPreco.usdEstimado, null);
  assert.equal(VIBE.ajustesCustos.normalizarAssinatura(null, 18240), null);
});

test("mock de assinatura só aparece quando há key no navegador", async function () {
  var VIBE = carregar();
  assert.equal(await VIBE.ajustesCustos.lerAssinaturaEleven(""), null);
  var assinatura = await VIBE.ajustesCustos.lerAssinaturaEleven("key-de-mock");
  assert.equal(assinatura.character_count, 31000);
  assert.equal(assinatura.character_limit, 100000);
  assert.equal(assinatura.monthly_price, 22);
});

test("extrato limita nas 20 últimas e mantém dólares/chars separados", function () {
  var VIBE = carregar(), entradas = [];
  for (var i = 0; i < 25; i++) {
    entradas.push({ ts: "2026-08-07T10:" + (i < 10 ? "0" : "") + i + ":00",
      ferramenta: i % 2 ? "diretor" : "narracao", modelo: "m" + i,
      unidade: i % 2 ? "usd" : "chars", valor: i + 1 });
  }
  var m = VIBE.ajustesCustos.modelo(entradas, null);
  assert.equal(m.extrato.length, 20);
  assert.ok(m.extrato.some(function (e) { return e.unidade === "usd"; }));
  assert.ok(m.extrato.some(function (e) { return e.unidade === "chars"; }));
});

test("montagem mostra zero, responde aos filtros e abre o detalhado", async function () {
  var VIBE = carregar(), leituras = [];
  VIBE.custos.ler = function (filtro) {
    leituras.push(JSON.parse(JSON.stringify(filtro)));
    return { entradas: [], corrompidas: 0, mock: false };
  };
  var wrap = VIBE.__documentoTeste.createElement("div");
  VIBE.ajustesCustos.montar(wrap);
  await Promise.resolve(); await Promise.resolve();
  var texto = textoDaArvore(wrap);
  assert.match(texto, /US\$ 0,00/);
  assert.match(texto, /0 chamadas/);
  assert.match(texto, /0 caracteres/);

  acharBotao(wrap, "7 dias").listeners.click();
  assert.equal(leituras[leituras.length - 1].periodo, "7d");
  acharBotao(wrap, "este projeto").listeners.click();
  assert.equal(leituras[leituras.length - 1].projeto, "casamento");
  acharBotao(wrap, "ver detalhado ▾").listeners.click();
  assert.match(textoDaArvore(wrap), /Nenhuma chamada neste período/);
});

test("CSS de custos é prefixado e injetado uma vez", function () {
  var fonte = fs.readFileSync(AJUSTES, "utf8");
  assert.match(fonte, /getElementById\("cst-css"\)/);
  assert.match(fonte, /s\.id = "cst-css"/);
  assert.doesNotMatch(fonte, /\.cp\s*\{/);
  [".cst-root", ".cst-filtros", ".cst-hero", ".cst-barra", ".cst-eleven", ".cst-extrato"].forEach(function (classe) {
    assert.ok(fonte.indexOf(classe) >= 0, classe);
  });
});

test("valores de custos ficam visíveis quando o painel encolhe", async function () {
  var fonte = fs.readFileSync(AJUSTES, "utf8");
  var VIBE = carregar();
  VIBE.custos.ler = function () {
    return { entradas: [
      { ts: "2026-08-07T10:00:00", ferramenta: "transicao_ia", modelo: "veo", unidade: "usd", valor: 4 },
      { ts: "2026-08-07T09:00:00", ferramenta: "narracao", modelo: "v3", unidade: "chars", valor: 18240 }
    ], corrompidas: 0, mock: false };
  };
  var wrap = VIBE.__documentoTeste.createElement("div");
  VIBE.ajustesCustos.montar(wrap);
  await Promise.resolve(); await Promise.resolve();

  var garantias = [
    { nome: "CSS do rótulo da barra", ok: /\.cst-barra-rotulo\{[^}]*min-width:0;[^}]*text-overflow:ellipsis[^}]*\}/.test(fonte) },
    { nome: "CSS do valor da barra", ok: /\.cst-barra-valor\{[^}]*white-space:nowrap;[^}]*flex:0 0 auto[^}]*\}/.test(fonte) },
    { nome: "CSS do rótulo da narração", ok: /\.cst-eleven-rotulo\{[^}]*min-width:0;[^}]*text-overflow:ellipsis[^}]*\}/.test(fonte) },
    { nome: "CSS do valor da narração", ok: /\.cst-eleven-valor\{[^}]*white-space:nowrap;[^}]*flex:0 0 auto[^}]*\}/.test(fonte) },
    { nome: "classe do rótulo da barra na árvore", ok: Boolean(acharClasse(wrap, "cst-barra-rotulo")) },
    { nome: "classe do rótulo da narração na árvore", ok: Boolean(acharClasse(wrap, "cst-eleven-rotulo")) }
  ];
  assert.deepEqual(garantias.filter(function (g) { return !g.ok; }).map(function (g) { return g.nome; }), []);
});
