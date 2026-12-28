"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var H = require("./_carregar-vibe");

var fonte = fs.readFileSync(path.join(H.V4, "gen.js"), "utf8");

function regra(seletor) {
  var escapado = seletor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  var m = fonte.match(new RegExp(escapado + "\\s*\\{([^}]*)\\}"));
  return m ? m[1] : "";
}

test("frames IN/OUT mostram o quadro vertical inteiro, sem zoom ou corte", function () {
  assert.match(regra(".gen-slot img"), /object-fit:\s*contain/);
});

test("conteúdo principal não esmaga o textarea para caber na altura do painel", function () {
  assert.match(regra(".gen-root>*"), /flex-shrink:\s*0/);
  assert.match(regra(".gen-textarea"), /min-height:\s*(?:6[4-9]|[7-9]\d|\d{3,})px/);
});

test("prévia vertical fica contida em um player de altura limitada", function () {
  var player = regra(".gen-player");
  assert.match(player, /object-fit:\s*contain/);
  assert.match(player, /max-height:/);
});

test("painel estreito empilha os slots para manter controles utilizáveis", function () {
  assert.match(fonte, /@media\s*\(max-width:\s*520px\)/);
  assert.match(fonte, /@media\s*\(max-width:\s*520px\)[\s\S]*?\.gen-slots\s*\{[^}]*grid-template-columns:\s*1fr/);
});

test("UI oferece alternativas de prompt e feedback da geração", function () {
  assert.match(fonte, /gen-candidatos/);
  assert.match(fonte, /gen-candidato/);
  assert.match(fonte, /Gostei/);
  assert.match(fonte, /Não gostei/);
});
