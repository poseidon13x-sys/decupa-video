"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var H = require("./_carregar-vibe");

function ler(rel) { return fs.readFileSync(path.join(H.RAIZ, rel), "utf8"); }

test("scripts GEN carregam em ordem antes de nav", function () {
  var html = ler("extension-vibe/index4.html");
  var p = html.indexOf("gen-prompt.js");
  var a = html.indexOf("gen-api.js");
  var e = html.indexOf("gen-estado.js");
  var g = html.indexOf("gen.js");
  var n = html.indexOf("nav.js");
  assert.ok(p >= 0 && p < a && a < e && e < g && g < n);
});

test("tile fica no Acabamento e abre porta", function () {
  var nav = ler("extension-vibe/js/v4/nav.js");
  var livre = ler("extension-vibe/js/v4/livre.js");
  var dock = ler("extension-vibe/js/v4/dock.js");
  assert.match(nav, /id:\s*"gen"[\s\S]*?nome:\s*"Transição IA · Beta"[\s\S]*?familia:\s*"ia"/);
  assert.match(livre, /id:\s*"acabamento"[\s\S]*?"gen"/);
  assert.match(livre, /defA\.porta[\s\S]*?abrirFerramenta/);
  assert.match(dock, /def\.porta[\s\S]*?abrirFerramenta/);
});

test("porta tem quatro seções minimizáveis e overlay completo", function () {
  var gen = ler("extension-vibe/js/v4/gen.js");
  ["Origem", "Prompt", "Geração", "Últimas gerações"].forEach(function (nome) {
    assert.match(gen, new RegExp(nome));
  });
  ["Inserir", "Regenerar", "Reabrir", "Descartar", "Gostei", "Não gostei"].forEach(function (nome) {
    assert.match(gen, new RegExp(nome));
  });
  assert.match(gen, /secoes/);
  assert.match(gen, /salvarAjustes/);
});

test("CSS é prefixado e injetado uma vez", function () {
  var gen = ler("extension-vibe/js/v4/gen.js");
  assert.match(gen, /getElementById\("gen-css"\)/);
  assert.match(gen, /\.gen-/);
  assert.doesNotMatch(gen, /v4\.css/);
});

test("ícone GEN é feather e não há emoji novo no módulo", function () {
  var icons = ler("extension-vibe/js/v4/icons.js");
  var gen = ler("extension-vibe/js/v4/gen.js");
  assert.match(icons, /gen:\s*'<.*path/);
  assert.doesNotMatch(gen, /⚡|✨|🎬|🖼|⤵|↻|✎/);
});
