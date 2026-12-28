"use strict";

// BUG real Windows 2070, 2026-08-23: o catálogo JSON existia e tinha metadados
// válidos, mas os arquivos de overlay/SFX não estavam no disco. Mesmo assim o
// fallback declarava a biblioteca instalada e liberava o CTA.
var test = require("node:test");
var assert = require("node:assert/strict");
var H = require("./_carregar-vibe");

function elemento(tag, classe, conteudo) {
  return {
    tagName: String(tag || "").toUpperCase(), className: String(classe || ""),
    innerHTML: conteudo == null ? "" : String(conteudo), children: [], parentNode: null,
    classList: { add: function () {}, contains: function () { return false; } },
    appendChild: function (filho) { filho.parentNode = this; this.children.push(filho); return filho; },
    setAttribute: function () {}, addEventListener: function () {}
  };
}

function carregar(existe, projectOverride) {
  var project = projectOverride || "C:/Users/bnt/Desktop/DECUPA-OFFICIAL-WINDOWS";
  var catalogo = project + "/transicoes/catalogo_transicoes.json";
  var dados = {
    overlays: [{ id: "ap_grain_sd_x5", file: "lib/overlays/ap_grain_sd_x5.mp4",
      thumb: "lib/thumbs/ap_grain_sd_x5.jpg", tags: ["film"], dur: 1.083,
      w: 1920, h: 1080, licenca: "propria" }],
    sfx: [{ id: "click_el_01", file: "lib/sfx/click_el_01.wav", dur: 0.48,
      categoria: "click", grupo: "transicao", desc: "click el 01", licenca: "propria" }]
  };
  var VIBE = {
    ui: { h: elemento, toast: function () {} },
    icons: { svg: function () { return ""; } }, estado: {}, ponte: {},
    tools: {}, acoes: {}, config: { PROJECT: project, JSX: project + "/jsx" },
    env: {
      isCEP: true,
      fs: {
        existsSync: function (p) { return existe(String(p), catalogo); },
        readFileSync: function (p) {
          if (String(p).replace(/\\/g, "/") === catalogo) { return JSON.stringify(dados); }
          throw new Error("arquivo inesperado: " + p);
        }
      },
      join: function () { return Array.prototype.join.call(arguments, "/").replace(/\\/g, "/").replace(/\/+/g, "/"); }
    }
  };
  var document = {
    getElementById: function () { return null; },
    createElement: function (tag) { return elemento(tag); },
    head: { appendChild: function () {} }
  };
  return H.carregarVibe(["portas.js"], { VIBE: VIBE, document: document }).VIBE;
}

test("catálogo sem MP4/WAV reais não pode declarar Transições instalada", function () {
  var VIBE = carregar(function (p, catalogo) {
    return p.replace(/\\/g, "/") === catalogo;
  });

  var resultado = VIBE.portas.catalogoTransicoesLocal();

  assert.equal(resultado.ok, false);
  assert.match(String(resultado.erro || ""), /arquivo|m[ií]dia|biblioteca/i);
});

test("catálogo e todos os arquivos reais continuam válidos", function () {
  var VIBE = carregar(function () { return true; });

  var resultado = VIBE.portas.catalogoTransicoesLocal();

  assert.equal(resultado.ok, true);
  assert.equal(resultado.data.overlays.length, 1);
  assert.equal(resultado.data.sfx.length, 1);
});

test("caminho malformado do catálogo não injeta HTML no estado vazio", function () {
  var project = "C:/<img src=x onerror=globalThis.injetou=true>";
  var VIBE = carregar(function (p, catalogo) {
    return p.replace(/\\/g, "/") === catalogo;
  }, project);
  var container = elemento("div");

  VIBE.tools.transicoes(container, null);

  var vazio = container.children[0].children[0];
  assert.doesNotMatch(vazio.innerHTML, /<img\b/i);
  assert.match(vazio.innerHTML, /&lt;img\b/i);
});
