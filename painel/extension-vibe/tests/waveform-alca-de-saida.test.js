"use strict";
// B5 (BUGS-MAC.md) — «marca a entrada mas não a saída do recorte». A alça do
// FIM tem que ser tão pegável quanto a do começo, e o arrasto tem que ser
// LIVRE: quem consome o aoMexerJanela trata o valor (o assistente aplica snap
// na batida) e devolve pelo setJanela — aceitar essa devolução no meio do
// arrasto puxa a alça de volta a cada quadro, que é a sensação de "travado".
//
// O contrato do release (":fim") já é travado por brain/tests/test_som_recorte_js.py
// (portado do legado). O que ESTE arquivo cobre é o resto do B5, que nenhum
// teste enxergava:
//   1. a régua interna fala em pixel do CANVAS (over.width, fotografado na
//      criação) e o mouse fala em pixel de TELA. O v4.css estica o canvas pra
//      100% do host (.gd-wv canvas{width:100%}); quando as duas larguras
//      divergem — painel redimensionado, onda criada num host ainda sem
//      largura — o erro é ZERO na borda esquerda e MÁXIMO na direita: a alça
//      de ENTRADA continua pegável e a de SAÍDA fica fora de alcance;
//   2. a alça de saída mora no fim da faixa quando o recorte é a música
//      inteira (o padrão) — é o caso do relato «0:02 → 2:30 fixo»;
//   3. o setJanela não pode mexer na janela enquanto a alça está na mão.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var WAVEFORM = path.resolve(__dirname, "..", "js", "v4", "waveform.js");

// A onda nasce com `css` pixels de largura (é dali que o canvas tira o próprio
// buffer, criar():`over.width = largura`). `cssDepois` simula o painel sendo
// REDIMENSIONADO depois: o CSS repinta o canvas na largura nova (.gd-wv
// canvas{width:100%}) mas o buffer continua o do nascimento.
function montar(opts) {
  opts = opts || {};
  var css = opts.css || 400;
  var criados = [];
  function el(tag) {
    var o = {
      tag: tag, style: {}, classList: { add: function () {}, remove: function () {} },
      handlers: {},
      addEventListener: function (n, f) { o.handlers[n] = f; },
      removeEventListener: function () {},
      appendChild: function () {},
      getContext: function () { return null; },
      getBoundingClientRect: function () { return { left: 0, width: css }; },
      width: css, height: 96, parentNode: null
    };
    criados.push(o);
    return o;
  }
  var docH = {};
  var contexto = {
    window: {}, console: console, Math: Math, Number: Number, String: String,
    Object: Object, Array: Array, Float32Array: Float32Array, JSON: JSON,
    Date: Date, Error: Error, RegExp: RegExp, isFinite: isFinite,
    setTimeout: setTimeout, clearTimeout: clearTimeout, encodeURI: encodeURI,
    document: {
      createElement: function (t) { return el(t); },
      addEventListener: function (n, f) { docH[n] = f; },
      removeEventListener: function (n) { delete docH[n]; }
    }
  };
  contexto.window.window = contexto.window;
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(WAVEFORM, "utf8"), contexto, { filename: WAVEFORM });
  var dur = opts.durS || 150;
  var wv = contexto.window.VIBE.waveform.criar(el("div"), { durS: dur });
  var over = criados.filter(function (c) { return c.tag === "canvas"; })[1];
  if (opts.cssDepois) { css = opts.cssDepois; }   // o painel foi redimensionado
  return {
    wv: wv, over: over, doc: docH, dur: dur,
    // pixel de TELA (o que o mouse entrega) para um instante da música
    xTela: function (t) { return t / dur * css; }
  };
}

test("a alça de SAÍDA na borda direita é pegável (recorte = música inteira)",
  function () {
    var m = montar({ durS: 150 });
    var mexidas = [];
    m.wv.aoMexerJanela(function (a, b, tipo) { mexidas.push({ a: a, b: b, tipo: tipo }); });
    m.wv.setJanela(2, 150);                       // o «0:02 → 2:30» do relato
    // o editor mira a borda direita — nunca EXATAMENTE no último pixel. Com a
    // tolerância apertada em 6px que a reforma deixou, essa mira já erra.
    m.over.handlers.mousedown({ clientX: m.xTela(150) - 8, preventDefault: function () {} });
    m.doc.mousemove({ clientX: m.xTela(120) });
    assert.ok(mexidas.length, "a borda direita não respondeu ao arrasto");
    assert.equal(mexidas[0].tipo, "janelaOut");
    assert.ok(Math.abs(mexidas[0].b - 120) < 0.5, "o fim não seguiu o mouse: " + mexidas[0].b);
    m.doc.mouseup({});
  });

test("painel redimensionado: a saída continua pegável e o tempo sai certo",
  function () {
    // nasceu com 400px de buffer e passou a ser pintada em 320px: sem
    // converter tela→canvas, o erro na borda direita é de 80px e a alça some.
    var m = montar({ durS: 150, css: 400, cssDepois: 320 });
    var mexidas = [];
    m.wv.aoMexerJanela(function (a, b, tipo) { mexidas.push({ a: a, b: b, tipo: tipo }); });
    m.wv.setJanela(2, 150);
    m.over.handlers.mousedown({ clientX: m.xTela(150) - 3, preventDefault: function () {} });
    m.doc.mousemove({ clientX: m.xTela(100) });
    assert.ok(mexidas.length, "com o canvas esticado a alça de saída ficou inalcançável");
    assert.equal(mexidas[0].tipo, "janelaOut");
    assert.ok(Math.abs(mexidas[0].b - 100) < 0.6,
      "o tempo veio pela régua errada: " + mexidas[0].b);
    m.doc.mouseup({});
  });

test("a alça de ENTRADA continua sendo a de sempre (nada foi trocado de lado)",
  function () {
    var m = montar({ durS: 150 });
    var mexidas = [];
    m.wv.aoMexerJanela(function (a, b, tipo) { mexidas.push({ a: a, b: b, tipo: tipo }); });
    m.wv.setJanela(2, 150);
    m.over.handlers.mousedown({ clientX: m.xTela(2), preventDefault: function () {} });
    m.doc.mousemove({ clientX: m.xTela(9) });
    assert.equal(mexidas[0].tipo, "janelaIn");
    assert.ok(Math.abs(mexidas[0].a - 9) < 0.5, mexidas[0].a);
    m.doc.mouseup({});
  });

test("enquanto a alça está na mão, quem manda é o mouse — não o setJanela de volta",
  function () {
    var m = montar({ durS: 150 });
    var mexidas = [];
    // imita o assistente: a cada mexida ele trata o valor (snap) e devolve
    m.wv.aoMexerJanela(function (a, b, tipo) {
      mexidas.push({ a: a, b: b, tipo: tipo });
      m.wv.setJanela(2, 150);                     // a devolução «travada»
    });
    m.wv.setJanela(2, 150);
    m.over.handlers.mousedown({ clientX: m.xTela(150) - 4, preventDefault: function () {} });
    m.doc.mousemove({ clientX: m.xTela(120) });
    m.doc.mousemove({ clientX: m.xTela(90) });
    assert.ok(Math.abs(mexidas[mexidas.length - 1].b - 90) < 0.5,
      "a devolução do dono puxou a alça de volta: " + mexidas[mexidas.length - 1].b);
    // no release a guarda cai: o valor final do dono volta a pousar
    m.doc.mouseup({});
    assert.equal(mexidas[mexidas.length - 1].tipo, "janelaOut:fim");
    m.wv.setJanela(2, 44);
    var depois = [];
    m.wv.aoMexerJanela(function (a, b, tipo) { depois.push({ a: a, b: b, tipo: tipo }); });
    m.over.handlers.mousedown({ clientX: m.xTela(44), preventDefault: function () {} });
    m.doc.mousemove({ clientX: m.xTela(40) });
    assert.equal(depois[0].tipo, "janelaOut", "o setJanela de depois do release valeu");
    m.doc.mouseup({});
  });
