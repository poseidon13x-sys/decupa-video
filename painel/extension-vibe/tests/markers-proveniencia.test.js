"use strict";
// markers-proveniencia.js — a ÚNICA regra de «marker do plugin × do editor»
// (WP2, gravação de 25/08: 40 guias da batida chamadas de «markers seus»).
var test = require("node:test");
var assert = require("node:assert/strict");
var raiz = require("./_carregar-vibe.js");

function carregar() { return raiz.carregarVibe(["markers-proveniencia.js"]).VIBE.markersProveniencia; }

var REGUA = [
  { guid: "u1", t: 0.7, nome: "", cor: 0 },                  // do editor (sem nome)
  { guid: "g1", t: 0.0, nome: "grid_c1", cor: 0 },           // guia da batida
  { guid: "g2", t: 0.49, nome: "grid_c1", cor: 0 },
  { guid: "s1", t: 1.5, nome: "trilha", cor: 3 },            // sugestão aceita
  { guid: "u2", t: 2.0, nome: "entrada da noiva", cor: 1 },  // do editor (com nome)
  { guid: "u3", t: 3.0, name: "grid antiga?", cor: 0 }       // nome via `name` (host cru)
];

test("guia = nome começa com grid; sugestão = trilha; o resto é do editor", function () {
  var P = carregar();
  assert.equal(P.ehGuia({ nome: "grid_c1" }), true);
  assert.equal(P.ehGuia({ nome: "grid" }), true);
  assert.equal(P.ehGuia({ nome: "" }), false);
  assert.equal(P.ehSugestao({ nome: "trilha" }), true);
  assert.equal(P.ehDoPlugin({ nome: "trilha" }), true);
  assert.equal(P.ehDoPlugin({ nome: "entrada da noiva" }), false);
  assert.equal(P.ehDoPlugin("grid_c9"), true, "aceita o nome cru");
  assert.equal(P.ehGuia({ name: "grid antiga?" }), true, "aceita `name` do host cru");
});

test("doEditor / semGuias / guias / sugestoes separam a régua misturada", function () {
  var P = carregar();
  var ids = function (l) { return Array.prototype.slice.call(l).map(function (m) { return m.guid; }); };
  assert.deepEqual(ids(P.doEditor(REGUA)), ["u1", "u2"]);
  assert.deepEqual(ids(P.semGuias(REGUA)), ["u1", "s1", "u2"], "sugestão aceita conta como corte");
  assert.deepEqual(ids(P.guias(REGUA)), ["g1", "g2", "u3"]);
  assert.deepEqual(ids(P.sugestoes(REGUA)), ["s1"]);
  assert.deepEqual(ids(P.doPlugin(REGUA)), ["g1", "g2", "s1", "u3"]);
  assert.deepEqual(Array.prototype.slice.call(P.guids(P.doEditor(REGUA))), ["u1", "u2"]);
});

test("entrada vazia ou inválida nunca explode", function () {
  var P = carregar();
  assert.deepEqual(Array.prototype.slice.call(P.doEditor(null)), []);
  assert.deepEqual(Array.prototype.slice.call(P.guias(undefined)), []);
  assert.equal(P.ehDoPlugin(null), false);
});
