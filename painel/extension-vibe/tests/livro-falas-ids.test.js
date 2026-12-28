"use strict";
/* FALAS — identidade estável do trecho (spec 2026-08-26 §4.2 / D2).
   Lê o MESMO brain/tests/casos_id_trecho_fala.json que o pytest de paridade:
   quem mudar a regra de um lado quebra o outro. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var raiz = require("./_carregar-vibe.js");
var CASOS = path.join(raiz.RAIZ, "brain", "tests", "casos_id_trecho_fala.json");

function F() { return raiz.carregarVibe(["fala.js"]).VIBE.falaCompleta; }

test("fnv1a32 e normalizarTexto batem com os casos compartilhados", function () {
  var f = F(), d = JSON.parse(fs.readFileSync(CASOS, "utf8"));
  assert.ok(d.fnv1a32.length >= 20);
  d.fnv1a32.forEach(function (c) { assert.equal(f._fnv1a32(c.s), c.esperado, JSON.stringify(c.s)); });
  d.casos.forEach(function (c) {
    assert.equal(f.normalizarTexto(c.texto), c.texto_normalizado, c.nome);
    assert.equal(f.fonteId(c.original), c.esperado_fonte, c.nome);
    assert.equal(f.hashTexto(c.texto), c.esperado_hash, c.nome);
    assert.equal(f.idDoTrecho(c.esperado_fonte, c.texto, c.ordinal), c.esperado_id, c.nome);
    assert.equal(f.fonteDoId(c.esperado_id), c.esperado_fonte, c.nome);
  });
});

test("idsDosTakes numera repetições pela ordem de in, por fonte", function () {
  var f = F(), h = f.hashTexto("obrigado");
  var ids = f.idsDosTakes([
    { src: "C0001", "in": 30, texto: "Obrigado." },
    { src: "C0001", "in": 10, texto: "obrigado" },
    { src: "C0002", "in": 5, texto: "obrigado" },
    { src: "C0001", "in": 20, texto: "outra frase" }
  ], { C0001: "aaaa", C0002: "bbbb" });
  assert.equal(ids[1], "aaaa." + h + ".0");
  assert.equal(ids[0], "aaaa." + h + ".1");
  assert.equal(ids[2], "bbbb." + h + ".0");
  assert.ok(/^aaaa\..*\.0$/.test(ids[3]));
});

test("_hash continua sendo o fnv do caminho normalizado (identidade dos arquivos)", function () {
  var f = F();
  assert.equal(f._hash("G:\\x\\A.MOV"), f._fnv1a32("g:/x/a.mov"));
});
