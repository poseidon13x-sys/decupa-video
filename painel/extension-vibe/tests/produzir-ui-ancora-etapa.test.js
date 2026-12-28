"use strict";
// Cutover F6 · fatia B2 — a ÂNCORA de cada etapa na linha da Produzir.
//
// Um deep-link só é preciso se, além de abrir a etapa certa, ele conseguir
// ROLAR a tela até ela. Hoje a linha não tem nenhum seletor por etapa: quem
// chega de fora abre a etapa e deixa o editor procurando o bloco na tela.
//
// A âncora é aditiva (um atributo no <section> que já existe) e é o que
// `VIBE.nav.irProduzir(id, '[data-etapa="…"]')` usa pra levar a tela junto.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");

function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.type = ""; this.id = "";
  this.parentNode = null;
  this.isConnected = true;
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
Elemento.prototype.click = function () { if (this.listeners.click) { this.listeners.click(); } };
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});

function criarDocumento() {
  var head = new Elemento("head");
  return {
    head: head, body: new Elemento("body"),
    createElement: function (t) { return new Elemento(t); },
    getElementById: function () { return null; },
    querySelector: function () { return null; }
  };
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

function pintar() {
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(["produzir.js", "produzir-ui.js"], { document: doc });
  amb.VIBE.ponte = { lerMemoria: function () { return {}; }, salvarMemoria: function () {} };
  amb.VIBE.ui = { toast: function () {} };
  amb.VIBE.estado = { patch: function () {} };
  // WP5a: o Manual saiu de MODOS — este harness monta a LINHA das etapas, e
  // reativá-lo aqui é ambiente de teste (ver _carregar-vibe.js::manualDeTeste).
  raiz.manualDeTeste(amb.VIBE);
  amb.VIBE.produzir.trocarModo("manual");
  var host = new Elemento("div");
  amb.desmontar = amb.VIBE.produzirUi.render(host, {});
  amb.host = host;
  return amb;
}

test("cada etapa da linha carrega a própria âncora [data-etapa]", function () {
  var amb = pintar();
  var secoes = porClasse(amb.host, "pz-etapa");
  assert.equal(secoes.length, 8, "as 8 etapas continuam na linha");
  var ids = Array.prototype.map.call(amb.VIBE.produzir.ETAPAS, function (e) {
    return String(e.id);
  });
  secoes.forEach(function (sec, i) {
    assert.equal(sec.getAttribute("data-etapa"), ids[i],
      "a etapa " + (i + 1) + " precisa da âncora data-etapa=" + ids[i]);
  });
});

test("a âncora usa o ID do registro — «decup», não «decupagem»", function () {
  var amb = pintar();
  var ancoras = porClasse(amb.host, "pz-etapa").map(function (s) {
    return s.getAttribute("data-etapa");
  });
  assert.deepEqual(ancoras, ["brutos", "proxies", "decup", "musica", "estilo",
    "fala", "resumo", "ideia"]);
  assert.equal(ancoras.indexOf("decupagem"), -1,
    "«decupagem» não é id de etapa: um deep-link com ele viraria no-op silencioso");
});

test("a âncora sobrevive à etapa aberta (o deep-link rola até a etapa expandida)",
  function () {
    var amb = pintar();
    amb.VIBE.produzir.abrirEtapa("fala");
    var abertas = porClasse(amb.host, "pz-etapa").filter(function (s) {
      return String(s.className).split(/\s+/).indexOf("on") >= 0;
    });
    assert.equal(abertas.length, 1, "uma etapa aberta por vez");
    assert.equal(abertas[0].getAttribute("data-etapa"), "fala",
      "aberta ou fechada, a âncora é a mesma");
  });
