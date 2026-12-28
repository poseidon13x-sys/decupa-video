"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var H = require("./_carregar-vibe");

function ler(rel) { return fs.readFileSync(path.join(H.RAIZ, rel), "utf8"); }

test("Configurações oferece a key exclusiva do GEN", function () {
  var ajustes = ler("extension-vibe/js/v4/ajustes.js");
  assert.match(ajustes, /id:\s*"openrouter_gen"/);
  assert.match(ajustes, /env:\s*"OPENROUTER_GEN_API_KEY"/);
  assert.match(ajustes, /lbl:\s*"OpenRouter — geração de vídeo"/);
  assert.match(ajustes, /key separada só pro vídeo — gasto independente do Diretor/);
});

test("exemplo de env documenta a nova key sem valor", function () {
  var env = ler(".env.exemplo");
  assert.match(env, /^OPENROUTER_GEN_API_KEY=$/m);
});

test("GEN usa só a key exclusiva e nunca a do Diretor", function () {
  var gen = ler("extension-vibe/js/v4/gen.js");
  assert.match(gen, /OPENROUTER_GEN_API_KEY/);
  assert.equal(/\bOPENROUTER_API_KEY\b/.test(gen), false);
});

test("key nunca é impressa nem colocada na UI", function () {
  var gen = ler("extension-vibe/js/v4/gen.js");
  assert.doesNotMatch(gen, /console\.(?:log|info|warn|error)\([^\n]*apiKey/);
  assert.doesNotMatch(gen, /textContent\s*=\s*apiKey|innerHTML\s*=\s*apiKey/);
});
