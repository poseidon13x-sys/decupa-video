"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var V4 = path.join(__dirname, "..", "js", "v4");
var JSX = path.join(__dirname, "..", "..", "jsx");

function fonte(dir, nome) {
  return fs.readFileSync(path.join(dir, nome), "utf8");
}

function semComentarios(codigo) {
  return codigo.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\r\n]*/g, "");
}

function carregarConfig(isMac) {
  var janela = { VIBE: {}, location: {} };
  janela.window = janela;
  var contexto = {
    window: janela,
    navigator: { platform: isMac ? "MacIntel" : "Win32" },
    console: console,
    JSON: JSON,
    Array: Array,
    String: String,
    decodeURIComponent: decodeURIComponent
  };
  vm.createContext(contexto);
  vm.runInContext(fonte(V4, "config.js"), contexto, { filename: "config.js" });
  return janela.VIBE;
}

test("atalho de desfazer usa Cmd+Z no Mac e Ctrl+Z no Windows", function () {
  assert.equal(carregarConfig(true).env.atalhoDesfazer(), "Cmd+Z");
  assert.equal(carregarConfig(false).env.atalhoDesfazer(), "Ctrl+Z");
});

test("painel usa o helper único nos textos visíveis de desfazer", function () {
  var livre = fonte(V4, "livre.js");
  var takes = fonte(V4, "takes.js");
  assert.doesNotMatch(semComentarios(livre), /"[^"\r\n]*Ctrl\+Z/);
  assert.doesNotMatch(semComentarios(takes), /"[^"\r\n]*Ctrl\+Z/);
  assert.match(livre, /atalhoDesfazer\(\)/);
  assert.match(takes, /atalhoDesfazer\(\)/);
});

test("Burst deixa claro que a duração em frames vale para cada corte", function () {
  var livre = fonte(V4, "livre.js");
  assert.match(livre, /job\.dur_frames \+ " frames cada na "/);
  assert.doesNotMatch(livre, /job\.dur_frames \+ " frames na "/);
});

test("razões de movimento e corte usam o verbo falhou no painel e no host", function () {
  var livre = fonte(V4, "livre.js");
  var host = fonte(JSX, "livre.jsx");
  assert.doesNotMatch(livre, /movimento falhar|corte falhar/);
  assert.doesNotMatch(host, /movimento falhar|corte falhar/);
  assert.match(livre, /o movimento falhou/);
  assert.match(livre, /o corte falhou/);
  assert.match(host, /o movimento falhou/);
  assert.match(host, /o corte falhou/);
});

test("JSX recebe do painel o rótulo de desfazer já adaptado ao sistema", function () {
  var editar = fonte(JSX, "editar.jsx");
  var livre = fonte(JSX, "livre.jsx");
  assert.match(editar, /use " \+ atalhoDesfazer \+ " antes de continuar/);
  assert.match(livre, /use " \+ atalhoDesfazer \+ " antes de continuar/);
});
