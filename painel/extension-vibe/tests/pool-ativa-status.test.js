"use strict";
// A faixa de status regravava "Ouro" sobre a pool escolhida; sobrava o tipo antigo
// e a Livre caía em "Aleatório", montando com takes de outro acervo.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");
var V4 = path.join(__dirname, "..", "js", "v4");

function rodar(pool) {
  var src = fs.readFileSync(path.join(V4, "fluxo.js"), "utf8");
  var i = src.indexOf("function atualizarStatusReal()");
  var fim = src.indexOf("VIBE.atualizarStatusReal", i);
  var gravado = null;
  vm.runInNewContext(src.slice(i, fim) + "; atualizarStatusReal();", {
    _falaMovManifest: function () { return { manifest: { takes: [{ pilha: "ouro" }, { pilha: "lixo" }] } }; },
    est: { dados: function () { return { pool: pool }; }, patch: function (p) { gravado = p.pool; } }
  });
  return gravado;
}

test("a faixa de status não troca a pool que o editor escolheu", function () {
  assert.equal(rodar({ nome: "ouro", tipo: "usuario", count: 6 }), null);
  assert.equal(rodar({ nome: "Aleatório", tipo: "aleatorio" }), null);
});

test("sem escolha, o padrão nasce completo e a contagem do ouro é atualizada", function () {
  assert.deepEqual(JSON.parse(JSON.stringify(rodar({ nome: "", count: null }))),
    { simbolo: "✦", nome: "Ouro", tipo: "pilha", pilha: "ouro", count: 1 });
  assert.equal(rodar({ nome: "Ouro", tipo: "pilha", pilha: "ouro", count: 9 }).count, 1);
});

test("«usar como pool» grava o tipo junto com o nome", function () {
  assert.match(fs.readFileSync(path.join(V4, "takes.js"), "utf8"),
    /nome: nome, tipo: "usuario", pilha: null, count: refs\.length/);
});
