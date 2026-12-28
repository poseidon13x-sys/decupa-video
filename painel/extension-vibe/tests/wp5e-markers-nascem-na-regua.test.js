"use strict";
// WP5e — DECISÃO DO DONO (26/08, spec
// docs/superpowers/specs/2026-08-26-wp5-livre-ferramentas-design.md §«Decisão
// do dono — wp5e, onde os markers nascem», E1-E4):
//
//   «Eu não queria que fizesse markers automaticamente da batida quando eu
//   avançasse no modal de grade; só colocasse os markers se eu clicasse no
//   automático ou nos meus markers.»
//
// Contrato: o modal «Grade na batida» NUNCA planta marker — o passo 3 vira
// «Guardar» e só grava a grade no projeto. Quem planta (ou retira) guias é
// «Onde os cortes vão cair?» no card «música e batida». Este arquivo pina a
// METADE DO MODAL (grade.js); a metade do card (produzir-musica.js) mora em
// tests/produzir-musica-regua-e-drop.test.js §wp5e.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");
var carregarVibe = raiz.carregarVibe;

// -------------------------------------------------------------- DOM fake
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.value = ""; this.title = ""; this.type = "";
  this.parentNode = null; this.files = null;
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
Elemento.prototype.removeAttribute = function (n) { delete this.attributes[n]; };
Elemento.prototype.click = function () { if (this.listeners.click) { this.listeners.click(); } };
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});
function criarDocumento() {
  return {
    head: new Elemento("head"), body: new Elemento("body"),
    createElement: function (t) { return new Elemento(t); },
    createTextNode: function (t) { return { nodeType: 3, tagName: "#text", textContent: String(t) }; },
    getElementById: function () { return null; },
    querySelector: function () { return null; }
  };
}
function tags(no, tag, achados) {
  achados = achados || [];
  if (no.tagName === String(tag).toUpperCase()) { achados.push(no); }
  (no.children || []).forEach(function (f) { tags(f, tag, achados); });
  return achados;
}
function texto(no) {
  return String(no.textContent || "") + (no.children || []).map(texto).join(" ");
}
function limpo(no) { return texto(no).replace(/\s+/g, " ").trim(); }
function botoes(no) { return tags(no, "button"); }
function botoesPorTexto(no, trecho) {
  return botoes(no).filter(function (b) { return texto(b).indexOf(trecho) >= 0; });
}
function esperar(ms) { return new Promise(function (r) { setTimeout(r, ms || 0); }); }

// ------------------------------------------------------------ carregador
function carregarGrade() {
  var doc = criarDocumento();
  var amb = carregarVibe(["portao.js", "grade.js"], {
    document: doc,
    requestAnimationFrame: function () { return 0; },
    cancelAnimationFrame: function () {},
    Audio: function () { return { play: function () { return null; }, pause: function () {} }; },
    setInterval: setInterval, clearInterval: clearInterval
  });
  amb.jsx = [];
  amb.VIBE.ponte = {
    BRAIN: "F:/brain",
    lerMemoria: function () { return {}; },
    salvarMemoria: function () {},
    projetoAtual: function () { return { id: "proj-teste" }; },
    // OFFLINE de propósito: sem Premiere, o caminho do «Guardar» não mexe em
    // clipe nenhum e o que sobra pra observar é EXATAMENTE o que ele grava.
    disponivel: function () { return false; },
    evalJsx: function (fn, args) { amb.jsx.push({ fn: fn, args: args }); return Promise.resolve("OK {}"); },
    jsonDe: function () { return null; }
  };
  amb.toasts = [];
  amb.VIBE.ui = { toast: function (m, t) { amb.toasts.push({ msg: m, tipo: t }); } };
  amb.VIBE.env = { atalhoDesfazer: function () { return "Ctrl+Z"; } };
  amb.VIBE.waveform = {
    criar: function () {
      return { luzEl: null, setJanela: function () {}, setGrade: function () {},
        setPrimeira: function () {}, setDrops: function () {}, setPlayhead: function () {},
        setPeaksDe: function () {}, destruir: function () {},
        aoMexerJanela: function () {}, aoArrastarPrimeira: function () {},
        aoMexerDrop: function () {}, aoClicar: function () {} };
    }
  };
  amb.aplicarCamada = [];
  amb.VIBE.fluxoGrade = {
    passoPadrao: function () { return 1; },
    analisarTrilha: function () { return Promise.resolve({ sugestao: 122 }); },
    aplicarCamada: function (extra, idExistente, ancora, projeto, pularAviso, opcoes) {
      amb.aplicarCamada.push({ extra: extra, id: idExistente, ancora: ancora,
        pularAviso: pularAviso, opcoes: opcoes });
      return Promise.resolve({ ok: true, id: idExistente || "cam-nova" });
    }
  };
  amb.doc = doc;
  return amb;
}
function camadaPronta() {
  return {
    id: "cam-1", fonteAudio: "F:/musicas/ouro.mp3", origemMusica: "projeto",
    bpm: 122, primeiraBatida: 24.332,
    musica: { sourceIn: 24, sourceOut: 52, dur_s: 180, offset_timeline: 0,
      analise: { sugestao: 122 }, drops: [] }
  };
}
function abrirNoPasso3(amb) {
  var host = new Elemento("div");
  amb.fechou = 0;
  amb.VIBE.grade.abrir(host, { camada: camadaPronta(),
    aoFechar: function () { amb.fechou++; } });
  var continuar = botoesPorTexto(host, "Continuar")[0];
  assert.ok(continuar, "o passo 2 precisa do botão que leva ao passo 3: " + limpo(host));
  continuar.click();
  return host;
}

// =============================================== E1 — o modal só GUARDA
test("wp5e E1: o terceiro passo se chama «Guardar», não «Aplicar»", function () {
  var amb = carregarGrade();
  var marcacao = amb.VIBE.grade._stepperEl(3);
  var t = limpo(marcacao);
  assert.match(t, /Guardar/, "o stepper precisa dizer «Guardar»: " + t);
  assert.ok(t.indexOf("Aplicar") < 0,
    "«Aplicar» prometia plantar na régua — o modal não planta mais: " + t);
});

test("wp5e E1: o botão do passo 3 é «Guardar a grade» e a copy manda pra «Onde os cortes vão cair?»", function () {
  var amb = carregarGrade();
  var host = abrirNoPasso3(amb);
  var t = limpo(host);

  var bt = botoesPorTexto(host, "Guardar a grade");
  assert.equal(bt.length, 1, "um botão «Guardar a grade» no passo 3: " + t);
  assert.equal(botoesPorTexto(host, "Atualizar a grade na sequência").length, 0,
    "«Atualizar a grade na sequência» prometia mexer na régua — saiu");
  assert.match(t, /Automático, na batida/,
    "a copy tem que dizer ONDE as guias entram na régua: " + t);
  assert.match(t, /Onde os cortes vão cair\?/,
    "…e nomear o lugar em que ele escolhe isso: " + t);
  assert.ok(t.indexOf("Usar markers da batida") < 0,
    "o botão solto «Usar markers da batida» morreu (E3) — a copy não pode mandar pra ele: " + t);
});

test("wp5e E1: «Guardar a grade» guarda em modo «manter» e NÃO planta guia nenhuma", async function () {
  var amb = carregarGrade();
  var host = abrirNoPasso3(amb);

  botoesPorTexto(host, "Guardar a grade")[0].click();
  await esperar(30);

  assert.equal(amb.aplicarCamada.length, 1, "guardou exatamente 1x");
  // (deepEqual não serve: o objeto nasce no vm, com outro Object.prototype)
  assert.equal((amb.aplicarCamada[0].opcoes || {}).modo, "manter",
    "o modal grava em modo «manter»: camada sem guias na régua fica GUARDADA, sem plantar");
  var plantios = amb.jsx.filter(function (c) { return /GerarGrid/i.test(String(c.fn)); });
  assert.equal(plantios.length, 0,
    "nenhum caminho do modal pode chamar editarGerarGrid: " +
    JSON.stringify(amb.jsx.map(function (c) { return c.fn; })));
});

test("wp5e E1: guardar fecha o assistente (não sobra tela prometendo régua)", async function () {
  var amb = carregarGrade();
  var host = abrirNoPasso3(amb);
  botoesPorTexto(host, "Guardar a grade")[0].click();
  await esperar(30);
  assert.equal(amb.VIBE.grade.ativa(), false, "o assistente fecha depois de guardar");
  // aceite vivo 26/08 (defeito 3): ficar parado no passo 3 era o defeito. Quem
  // hospeda (o card «música e batida») só sabe voltar pro «Onde os cortes vão
  // cair?» se o aoFechar disparar — é o mesmo caminho do botão «fechar».
  assert.equal(amb.fechou, 1, "guardar avisa quem hospeda que a tela profunda acabou");
});
