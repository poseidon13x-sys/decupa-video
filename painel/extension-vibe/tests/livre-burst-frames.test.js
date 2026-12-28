"use strict";
// Burst (02/09): o motor devolve o plano em frames (t_f/dur_f). A ponte
// `inserir` precisa repassar isso ao host — em segundos arredondados a
// milissegundo, 4 frames a 23,976 fps viravam ora 4, ora 5.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var H = require("./_carregar-vibe");

var livre = fs.readFileSync(path.join(H.V4, "livre.js"), "utf8");

test("inserir repassa t_f e dur_f do plano ao host", function () {
  var m = livre.match(/function inserir\(insercoes, dumpEsperado\) \{([\s\S]*?)\n  \}/);
  assert.ok(m, "inserir nao encontrada");
  assert.match(m[1], /t_f/);
  assert.match(m[1], /dur_f/);
});
