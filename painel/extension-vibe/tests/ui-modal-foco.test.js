"use strict";
// Bug R6-04 ("Criar acervo com a seleção trava, e a tela vai escurecendo"):
// o modal abre, mas o BOTÃO QUE O ABRIU continua focado ATRÁS do overlay. O
// editor aperta Enter achando que confirma e, em vez disso, reaciona o botão de
// trás: nasce OUTRO modal por cima, o de baixo fica órfão e, como .modalbg é
// rgba(0,0,0,.66), cada camada escurece mais a tela. Provado ao vivo no Premiere
// (.work/correcoes-bateria/fix-acervo/05..07-red-*.png: 1 → 2 → 3 overlays com
// Input.dispatchKeyEvent de Enter, nenhum clique sintético).
//
// A regra que estes testes protegem: enquanto um modal está aberto, o foco mora
// DENTRO dele; ao fechar, volta para quem abriu; e um fluxo que já tem modal na
// tela não abre um segundo.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var UI = path.join(__dirname, "..", "js", "v4", "ui.js");

// ---------------------------------------------------------------- DOM fake
function criarDom() {
  var doc = {};

  function Elemento(tag) {
    this.tagName = String(tag || "div").toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.className = "";
    this.textContent = "";
    this.innerHTML = "";
    this.value = "";
    this.type = "";
    this.disabled = false;
    this.style = {};
    this.atributos = {};
    this.ouvintes = {};
    var self = this;
    this.classList = {
      add: function (c) { if (!self.temClasse(c)) { self.className = (self.className + " " + c).replace(/^\s+/, ""); } },
      remove: function (c) {
        self.className = self.className.split(/\s+/).filter(function (x) { return x && x !== c; }).join(" ");
      },
      contains: function (c) { return self.temClasse(c); },
      toggle: function (c, on) { if (on) { this.add(c); } else { this.remove(c); } }
    };
  }
  Elemento.prototype.temClasse = function (c) {
    return this.className.split(/\s+/).indexOf(c) >= 0;
  };
  Elemento.prototype.appendChild = function (filho) {
    if (filho.parentNode) { filho.parentNode.removeChild(filho); }
    filho.parentNode = this;
    this.children.push(filho);
    return filho;
  };
  Elemento.prototype.removeChild = function (filho) {
    var i = this.children.indexOf(filho);
    if (i >= 0) { this.children.splice(i, 1); filho.parentNode = null; }
    return filho;
  };
  Elemento.prototype.setAttribute = function (k, v) { this.atributos[k] = String(v); };
  Elemento.prototype.getAttribute = function (k) { return this.atributos[k]; };
  Elemento.prototype.addEventListener = function (tipo, fn) {
    (this.ouvintes[tipo] = this.ouvintes[tipo] || []).push(fn);
  };
  Elemento.prototype.removeEventListener = function (tipo, fn) {
    var l = this.ouvintes[tipo] || [], i = l.indexOf(fn);
    if (i >= 0) { l.splice(i, 1); }
  };
  Elemento.prototype.disparar = function (tipo, ev) {
    var l = (this.ouvintes[tipo] || []).slice(), i;
    ev = ev || {};
    if (!ev.target) { ev.target = this; }
    if (!ev.preventDefault) { ev.preventDefault = function () { ev.__default = false; }; }
    if (!ev.stopPropagation) { ev.stopPropagation = function () {}; }
    for (i = 0; i < l.length; i++) { l[i](ev); }
    return ev;
  };
  Elemento.prototype.contains = function (el) {
    if (el === this) { return true; }
    for (var i = 0; i < this.children.length; i++) {
      if (this.children[i].contains(el)) { return true; }
    }
    return false;
  };
  Elemento.prototype.querySelectorAll = function (seletor) {
    var tags = String(seletor).split(",").map(function (s) { return s.trim().toUpperCase(); });
    var achados = [];
    (function varrer(no) {
      no.children.forEach(function (f) {
        if (tags.indexOf(f.tagName) >= 0) { achados.push(f); }
        varrer(f);
      });
    })(this);
    return achados;
  };
  Elemento.prototype.querySelector = function (seletor) {
    return this.querySelectorAll(seletor)[0] || null;
  };
  Elemento.prototype.focus = function () { doc.activeElement = this; };
  Elemento.prototype.blur = function () { if (doc.activeElement === this) { doc.activeElement = doc.body; } };

  doc.criar = function (tag) { return new Elemento(tag); };
  doc.createElement = doc.criar;
  doc.body = new Elemento("body");
  doc.activeElement = doc.body;
  doc.getElementById = function () { return null; };   // host de toast: nasce na hora
  doc.ouvintes = {};
  doc.addEventListener = function (tipo, fn) { (doc.ouvintes[tipo] = doc.ouvintes[tipo] || []).push(fn); };
  doc.removeEventListener = function (tipo, fn) {
    var l = doc.ouvintes[tipo] || [], i = l.indexOf(fn);
    if (i >= 0) { l.splice(i, 1); }
  };
  doc.teclar = function (ev) {
    var l = (doc.ouvintes.keydown || []).slice(), i;
    ev.preventDefault = function () { ev.__default = false; };
    ev.stopPropagation = function () {};
    for (i = 0; i < l.length; i++) { l[i](ev); }
    return ev;
  };
  doc.overlays = function () {
    return doc.body.children.filter(function (c) { return c.temClasse("modalbg"); });
  };
  return doc;
}

function carregarUi() {
  var doc = criarDom();
  var janela = { VIBE: { icons: { svg: function () { return "<svg></svg>"; },
    el: function () { return doc.createElement("span"); } } } };
  janela.window = janela;
  janela.document = doc;
  var contexto = {
    window: janela, document: doc, console: console, Promise: Promise, JSON: JSON,
    Object: Object, Array: Array, Number: Number, String: String, Boolean: Boolean,
    Math: Math, Date: Date, Error: Error, RegExp: RegExp, setTimeout: setTimeout,
    clearTimeout: clearTimeout
  };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(UI, "utf8"), contexto, { filename: UI });
  return { doc: doc, ui: janela.VIBE.ui };
}

function abridorFocado(doc) {
  var b = doc.createElement("button");
  b.className = "tk-fbtn";
  b.textContent = "Criar acervo com a seleção · 2";
  doc.body.appendChild(b);
  b.focus();
  return b;
}

function campoNome(doc) {
  var i = doc.createElement("input");
  i.type = "text";
  i.className = "tk-bib-inp";
  return i;
}

// ---------------------------------------------------------------- testes
test("modal: o botão que abriu não fica focado atrás do overlay (Enter empilharia outro modal)", function () {
  var h = carregarUi(), doc = h.doc;
  var botao = abridorFocado(doc);

  h.ui.modal({ titulo: "Criar acervo com a seleção", corpoEl: campoNome(doc), ok: "Criar acervo" });

  assert.notEqual(doc.activeElement, botao,
    "o botão de trás continuou focado: um Enter do editor reaciona ele e empilha outro overlay");
  assert.equal(doc.overlays().length, 1);
  assert.ok(doc.overlays()[0].contains(doc.activeElement),
    "o foco precisa morar dentro do modal enquanto ele está aberto");
});

test("modal: com campo de texto o foco vai pro campo (o editor digita o nome sem clicar)", function () {
  var h = carregarUi(), doc = h.doc;
  var campo = campoNome(doc);
  abridorFocado(doc);

  h.ui.modal({ titulo: "Criar acervo com a seleção", corpoEl: campo, ok: "Criar acervo" });

  assert.equal(doc.activeElement, campo, "o campo do nome precisa nascer focado");
});

test("modal: Tab não devolve o foco pros botões de trás", function () {
  var h = carregarUi(), doc = h.doc;
  var botao = abridorFocado(doc);
  h.ui.modal({ titulo: "Criar acervo com a seleção", corpoEl: campoNome(doc), ok: "Criar acervo" });

  var passos = 0;
  while (passos < 12) {
    doc.teclar({ key: "Tab", keyCode: 9 });
    assert.notEqual(doc.activeElement, botao,
      "o Tab escapou do modal e voltou pro botão de trás depois de " + passos + " passo(s)");
    passos++;
  }
});

test("modal: ao fechar, o foco volta pro elemento que abriu", function () {
  var h = carregarUi(), doc = h.doc;
  var botao = abridorFocado(doc);
  var m = h.ui.modal({ titulo: "Criar acervo com a seleção", corpoEl: campoNome(doc), ok: "Criar acervo" });

  m.fechar();

  assert.equal(doc.overlays().length, 0, "o overlay tem que sair do DOM");
  assert.equal(doc.activeElement, botao, "o foco tem que voltar pra onde estava antes do modal");
});

test("modal: o mesmo fluxo (opts.unico) não abre um segundo overlay por cima do primeiro", function () {
  var h = carregarUi(), doc = h.doc;
  abridorFocado(doc);

  var primeiro = h.ui.modal({ titulo: "Criar acervo com a seleção", unico: "acervo-selecao",
    corpoEl: campoNome(doc), ok: "Criar acervo" });
  var campo2 = campoNome(doc);
  var segundo = h.ui.modal({ titulo: "Criar acervo com a seleção", unico: "acervo-selecao",
    corpoEl: campo2, ok: "Criar acervo" });

  assert.equal(doc.overlays().length, 1,
    "abriu " + doc.overlays().length + " overlays do mesmo fluxo — é assim que a tela escurece");
  assert.equal(segundo.el, primeiro.el, "a segunda chamada tem que devolver o modal que já está na tela");
  assert.ok(primeiro.el.contains(doc.activeElement), "o modal que já estava aberto volta a receber o foco");
});

test("modal: fechando o de cima, o foco vai pro modal que sobrou (não pro fundo da página)", function () {
  var h = carregarUi(), doc = h.doc;
  var botao = abridorFocado(doc);
  var debaixo = h.ui.modal({ titulo: "Primeiro", corpoEl: campoNome(doc), ok: "ok" });
  var emCima = h.ui.modal({ titulo: "Segundo", corpoEl: campoNome(doc), ok: "ok" });

  emCima.fechar();

  assert.equal(doc.overlays().length, 1);
  assert.notEqual(doc.activeElement, botao, "com modal ainda aberto, o foco não pode cair no botão de trás");
  assert.ok(debaixo.el.contains(doc.activeElement), "o foco tem que voltar pro modal que ficou");
});

test("modal: validarOk que explode não deixa o editor preso sem saída", function () {
  var h = carregarUi(), doc = h.doc;
  abridorFocado(doc);
  var confirmou = false;
  var m = h.ui.modal({
    titulo: "Criar acervo com a seleção", corpoEl: campoNome(doc), ok: "Criar acervo",
    validarOk: function () { throw new Error("bug interno"); },
    aoOk: function () { confirmou = true; }
  });
  var botaoOk = m.el.querySelectorAll("button").filter(function (b) {
    return b.temClasse("cta");
  })[0];

  assert.doesNotThrow(function () { botaoOk.disparar("click"); },
    "a explosão do validarOk não pode vazar pro clique");
  assert.equal(confirmou, false, "validação quebrada não confirma nada");
  assert.equal(doc.overlays().length, 1, "o modal continua na tela pro editor cancelar");
  assert.equal(m.fechar(), true, "e o cancelar continua funcionando");
});
