"use strict";
// BUG (achado na Rodada 4 de testes de usuário, ao vivo no Premiere, cenário
// "Diretor IA"): abrir Montar ▸ Diretor IA numa sequência que já tem uma
// grade e clicar direto em «Criar ideia irmã» (usando só o dropdown "Como
// cortar?", sem digitar nada em "Descreva o vídeo") trava com o toast
// "Entenda e confirme a receita do pedido antes de montar." — mesmo pro
// preset "Por regras", que nem passa pelo motor de texto livre.
//
// Causa: diretorConfigAtual() (fluxo.js) reidrata SEMPRE o `request` de um
// rascunho persistido (VIBE.projectStore.directorDrafts) pro campo
// `d.textoPedido`, mesmo quando esse rascunho NUNCA foi confirmado
// (`draft.confirmedInterpretation` ausente) — só `textoPedidoConfirmado` e
// `textoReceita` já respeitavam essa condição. Resultado: `textoPedido`
// (não vazio, herdado) e `textoPedidoConfirmado` (vazio, nunca herdado)
// ficam permanentemente diferentes, e o gate de rodarDiretor() (linha
// ~9535: "String(d.textoPedido).trim() && (!d.textoReceita ||
// textoPedidoConfirmado !== textoPedido)") bloqueia QUALQUER montagem —
// mesmo pelo dropdown, que nem usa texto livre — pra sempre, sem o editor
// nunca ter digitado nada NESTA sessão.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");
var carregarVibe = raiz.carregarVibe;

function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.value = ""; this.title = ""; this.type = "";
  this.parentNode = null;
}
Elemento.prototype.appendChild = function (f) { f.parentNode = this; this.children.push(f); return f; };
Elemento.prototype.addEventListener = function (t, fn) { this.listeners[t] = fn; };
Elemento.prototype.removeEventListener = function () {};
Elemento.prototype.setAttribute = function (n, v) { this.attributes[n] = String(v); };
Elemento.prototype.getAttribute = function (n) { return this.attributes[n] || null; };
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});
function doc() {
  var body = new Elemento("body");
  return {
    head: new Elemento("head"), body: body, documentElement: new Elemento("html"),
    createElement: function (t) { return new Elemento(t); },
    createTextNode: function (t) { return { nodeType: 3, textContent: String(t) }; },
    getElementById: function () { return null; }, querySelector: function () { return null; },
    querySelectorAll: function () { return []; }, addEventListener: function () {}
  };
}

function carregarFluxo() {
  var VIBEPRE = {
    ui: {
      h: function (tag, cls, txt) {
        var e = new Elemento(tag); if (cls) { e.className = cls; } if (txt != null) { e.textContent = txt; }
        return e;
      },
      botao: function () { return new Elemento("button"); }, modal: function () {}, toast: function () {}
    },
    icons: { svg: function () { return new Elemento("span"); } },
    estado: { dados: function () { return {}; }, patch: function () {}, acao: function () {} },
    ponte: { CANCELADO: {} },
    fila: {}, proxyVigia: {}, briefing: { ler: function () { return {}; } }, env: { fs: null }
  };
  return carregarVibe(["fluxo.js"], {
    document: doc(), VIBE: VIBEPRE,
    requestAnimationFrame: function () { return 0; }, cancelAnimationFrame: function () {},
    setInterval: setInterval, clearInterval: clearInterval, navigator: {}
  });
}

test("pedidoInicialSeguro: rascunho NUNCA confirmado não reidrata textoPedido (sem isso o gate trava pra sempre)", function () {
  var amb = carregarFluxo();
  var f = amb.VIBE.diretorTextoUI.pedidoInicialSeguro;
  assert.equal(typeof f, "function", "VIBE.diretorTextoUI.pedidoInicialSeguro precisa existir");

  var draftNuncaConfirmado = { request: "Criar edição com música: X.mp3; duração: 170 s.", confirmedInterpretation: null };
  assert.equal(f(draftNuncaConfirmado, draftNuncaConfirmado.request), "",
    "rascunho sem confirmedInterpretation não pode virar textoPedido ativo — senão o gate bloqueia o dropdown pra sempre");
});

test("pedidoInicialSeguro: rascunho CONFIRMADO continua reidratando (não regride a funcionalidade original)", function () {
  var amb = carregarFluxo();
  var f = amb.VIBE.diretorTextoUI.pedidoInicialSeguro;

  var draftConfirmado = { request: "uma formatura emocional", confirmedInterpretation: { corte: "emocional" } };
  assert.equal(f(draftConfirmado, draftConfirmado.request), "uma formatura emocional",
    "um pedido que o editor realmente confirmou numa sessão anterior continua voltando pro campo");
});

test("pedidoInicialSeguro: sem rascunho nenhum, textoPedido nasce vazio", function () {
  var amb = carregarFluxo();
  var f = amb.VIBE.diretorTextoUI.pedidoInicialSeguro;
  assert.equal(f(null, ""), "");
  assert.equal(f(undefined, ""), "");
});
