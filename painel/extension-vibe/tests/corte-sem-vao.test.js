"use strict";
// Medido no Premiere real: mover um clipe encostado sobrepunha o vizinho e abria
// buraco; e fonte com fps diferente do da sequência deixava 1 quadro sobrando.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");
var JSX = path.join(__dirname, "..", "..", "jsx", "livre.jsx");
var Q = 1001 / 24000;

function s(v) { return { seconds: v }; }
function clipe(ini, fim, entrada, midia) {
  return { start: s(ini), end: s(fim), inPoint: s(entrada), outPoint: s(entrada + fim - ini),
    getSpeed: function () { return 1; }, projectItem: { duration: s(midia || 60) } };
}
function faixa(clips) {
  var clipsVivos = {}, lista = clips.slice();
  function sincronizar() {
    for (var i = 0; i <= clips.length; i++) { clipsVivos[i] = lista[i]; }
    clipsVivos.numItems = lista.length;
  }
  clips.forEach(function (c) {
    c.remove = function () { lista = lista.filter(function (x) { return x !== c; }); sincronizar(); };
  });
  sincronizar();
  return { clips: clipsVivos };
}
function carregar() {
  var ctx = { Time: function () { this.seconds = 0; }, $: { global: {}, sleep: function () {} }, app: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(JSX, "utf8"), ctx, { filename: JSX });
  return ctx;
}
function perto(a, b) { assert.ok(Math.abs(a - b) < 1e-6, a + " != " + b); }

test("colar na batida rola o corte: vizinho acompanha e a mídia não escorrega", function () {
  [12 * Q, 8 * Q].forEach(function (alvo) {
    var a = clipe(0, 10 * Q, 1), b = clipe(10 * Q, 30 * Q, 5), delta = alvo - 10 * Q;
    var r = carregar()._lvRolarCorte({ videoTracks: [faixa([a, b])] }, 0, b, alvo, Q);
    assert.equal(r, "");
    perto(a.end.seconds, alvo); perto(b.start.seconds, alvo); perto(b.end.seconds, 30 * Q);
    perto(b.inPoint.seconds, 5 + delta); perto(a.outPoint.seconds, 1 + 10 * Q + delta);
  });
});

test("colar na batida recusa sem tocar em nada quando falta mídia ou espaço", function () {
  var a = clipe(0, 10 * Q, 1, 1 + 10 * Q), b = clipe(10 * Q, 30 * Q, 5);
  var ctx = carregar(), seq = { videoTracks: [faixa([a, b])] };
  assert.equal(ctx._lvRolarCorte(seq, 0, b, 12 * Q, Q), "faltar mídia sobrando");
  assert.equal(ctx._lvRolarCorte(seq, 0, b, 30 * Q, Q), "o clipe ser curto demais");
  perto(a.end.seconds, 10 * Q); perto(b.start.seconds, 10 * Q);
});

test("clipe solto continua sendo movido do jeito simples", function () {
  var b = clipe(10 * Q, 30 * Q, 5);
  assert.equal(carregar()._lvRolarCorte({ videoTracks: [faixa([b])] }, 0, b, 12 * Q, Q), null);
});

test("o quadro que faltou é completado sem encostar no vizinho", function () {
  var novo = clipe(0, 49 * Q, 2), resto = clipe(49 * Q, 50 * Q, 9), viz = clipe(50 * Q, 80 * Q, 3);
  var tr = faixa([novo, resto, viz]);
  assert.equal(carregar()._lvFecharUltimoQuadro(tr, novo, 50 * Q, Q), true);
  perto(novo.end.seconds, 50 * Q); perto(viz.start.seconds, 50 * Q);
  assert.equal(tr.clips.numItems, 2);
  assert.equal(carregar()._lvFecharUltimoQuadro(tr, novo, 50 * Q, Q), false);
});
