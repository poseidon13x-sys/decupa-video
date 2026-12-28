"use strict";
// Achado da Rodada 1 de testes (17/ago), continuação de largada-fala-exige-
// narrativa.test.js: o gate novo (form.narrativaDisponivel) só olhava
// VIBE.componentesRemotos (o componente REMOTO de um produto empacotado
// pelo instalador transacional). Mas quem REALMENTE roda a fala na porta
// única é brain/corrente.py:_etapa_fala, que checa só
// <repo>/.venv-narrativa/Scripts/python.exe (o instalador leve/dev,
// instalar-narrativa-windows.ps1) — um caminho totalmente diferente. Num
// checkout de dev com .venv-narrativa instalado de verdade, o gate batia
// falso negativo: bloqueava um disparo que ia funcionar. Fix:
// narrativaDisponivelAgora() em largada-ui.js olha os dois — remoto OU
// local — qualquer um bastando.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var V4 = path.join(__dirname, "..", "js", "v4");
var LARGADA = path.join(V4, "largada.js");
var LARGADA_UI = path.join(V4, "largada-ui.js");

function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.checked = false; this.disabled = false; this.value = ""; this.title = "";
  this.type = ""; this.parentNode = null;
  var el = this;
  this.classList = {
    add: function () {}, remove: function () {}, contains: function () { return false; },
    toggle: function () { return false; }
  };
}
Elemento.prototype.appendChild = function (filho) { this.children.push(filho); return filho; };
Elemento.prototype.addEventListener = function (tipo, fn) { this.listeners[tipo] = fn; };
Elemento.prototype.setAttribute = function () {};
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (valor) { this._html = String(valor); this.children = []; }
});

function carregar(extrasVibe) {
  var documento = {
    head: new Elemento("head"),
    createElement: function (tag) { return new Elemento(tag); },
    getElementById: function () { return null; }
  };
  function h(tag, cls, texto) {
    var e = documento.createElement(tag);
    if (cls) { e.className = cls; }
    if (texto != null) { e.textContent = String(texto); }
    return e;
  }
  var VIBE = {
    env: { isMac: false, isCEP: false },
    icons: { svg: function () { return ""; } },
    ui: {
      h: h, famClass: function (f) { return "fam-" + (f || "lar"); }, toast: function () {},
      botao: function (label) {
        var b = documento.createElement("button");
        var span = documento.createElement("span"); span.textContent = label;
        b.appendChild(span);
        b.querySelector = function () { return span; };
        return b;
      }
    },
    ponte: { corrente: { listarOrigem: function () { return Promise.resolve([]); }, disparar: function () { return Promise.resolve(); } } },
    fluxoDecupagem: { temOrigemBin: function () { return false; } }
  };
  Object.keys(extrasVibe || {}).forEach(function (k) { VIBE[k] = extrasVibe[k]; });
  var contexto = {
    window: { VIBE: VIBE }, document: documento, console: console,
    localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} },
    Promise: Promise, JSON: JSON, Object: Object, Array: Array, Number: Number,
    String: String, Boolean: Boolean, Math: Math, Date: Date, Error: Error,
    RegExp: RegExp, isNaN: isNaN, parseInt: parseInt, parseFloat: parseFloat,
    setTimeout: setTimeout, clearTimeout: clearTimeout
  };
  contexto.window.window = contexto.window;
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(LARGADA, "utf8"), contexto, { filename: LARGADA });
  vm.runInContext(fs.readFileSync(LARGADA_UI, "utf8"), contexto, { filename: LARGADA_UI });
  return contexto.window.VIBE;
}

function fakeFsCom(caminhosExistentes) {
  return {
    existsSync: function (p) {
      var norm = String(p).replace(/\\/g, "/");
      return caminhosExistentes.some(function (c) { return norm.indexOf(c) >= 0; });
    }
  };
}
function joinSimples() { return Array.prototype.slice.call(arguments).join("/"); }

test("sem VIBE.componentesRemotos e sem CEP (harness/dev puro): narrativaDisponivelAgora() não afirma nada (undefined) — não bloqueia sozinho", function () {
  var VIBE = carregar({});
  assert.equal(VIBE.largadaUI.narrativaDisponivelAgora(), undefined);
});

test("componente REMOTO instalado: narrativaDisponivelAgora() é true mesmo sem .venv-narrativa local", function () {
  var VIBE = carregar({
    componentesRemotos: { narrativaDisponivel: function () { return true; } }
  });
  assert.equal(VIBE.largadaUI.narrativaDisponivelAgora(), true);
});

test("REMOTO indisponível mas .venv-narrativa LOCAL presente no repo: narrativaDisponivelAgora() é true (não é falso negativo)", function () {
  var VIBE = carregar({
    componentesRemotos: { narrativaDisponivel: function () { return false; } },
    env: {
      isMac: false, isCEP: true,
      fs: fakeFsCom(["/repo/.venv-narrativa/Scripts/python.exe"]),
      join: joinSimples
    },
    config: { PROJECT: "/repo", VENV_PY: "/repo/.venv-narrativa/Scripts/python.exe" }
  });
  assert.equal(VIBE.largadaUI.narrativaDisponivelAgora(), true,
    "brain/corrente.py roda a fala a partir do .venv-narrativa local — o gate não pode bloquear quando ele existe de verdade");
});

test("REMOTO indisponível e .venv-narrativa local também ausente: narrativaDisponivelAgora() é false (bloqueia de verdade)", function () {
  var VIBE = carregar({
    componentesRemotos: { narrativaDisponivel: function () { return false; } },
    env: { isMac: false, isCEP: true, fs: fakeFsCom([]), join: joinSimples },
    config: { PROJECT: "/repo", VENV_PY: "/repo/.venv-narrativa/Scripts/python.exe" }
  });
  assert.equal(VIBE.largadaUI.narrativaDisponivelAgora(), false);
});
