"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var carregarVibe = require("./_carregar-vibe").carregarVibe;
var E = carregarVibe(["gen-estado.js"]).VIBE.gen.estado;

function foraDoVm(valor) {
  return JSON.parse(JSON.stringify(valor));
}

test("2 slots => transicao", function () {
  assert.equal(E.derivarModo({ slotIn: "a.png", slotOut: "b.png", saida: "video" }), "transicao");
});

test("1 slot (qualquer um) + saida video => img2vid", function () {
  assert.equal(E.derivarModo({ slotIn: "a.png", slotOut: null, saida: "video" }), "img2vid");
  assert.equal(E.derivarModo({ slotIn: null, slotOut: "b.png", saida: "video" }), "img2vid");
});

test("0 slots => texto -> saida escolhida", function () {
  assert.equal(E.derivarModo({ slotIn: null, slotOut: null, saida: "video" }), "txt2vid");
  assert.equal(E.derivarModo({ slotIn: null, slotOut: null, saida: "imagem" }), "txt2img");
});

test("2 slots ganham da saida imagem: continua transicao", function () {
  assert.equal(E.derivarModo({ slotIn: "a.png", slotOut: "b.png", saida: "imagem" }), "transicao");
});

test("framesExigidos segue os slots preenchidos", function () {
  assert.deepEqual(foraDoVm(E.framesExigidos({ slotIn: {}, slotOut: {} })), ["first_frame", "last_frame"]);
  assert.deepEqual(foraDoVm(E.framesExigidos({ slotIn: {}, slotOut: null })), ["first_frame"]);
  assert.deepEqual(foraDoVm(E.framesExigidos({ slotIn: null, slotOut: {} })), ["last_frame"]);
  assert.deepEqual(foraDoVm(E.framesExigidos({ slotIn: null, slotOut: null })), []);
});

var TICKS_SEG = 254016000000;

test("transicao insere centrada no corte capturado", function () {
  var r = E.centroInsercao({
    corte: { corteTicks: "1000", trackTopo: 2 },
    slotIn: { ticks: "900" }, slotOut: { ticks: "1100" },
    duracaoSeg: 4, timebaseTicks: 100, ticksSeg: TICKS_SEG
  });
  assert.deepEqual(foraDoVm(r), { corteTicks: "1000", trackTopo: 2 });
});

test("IN sozinho emenda a geracao logo depois do ultimo frame", function () {
  var r = E.centroInsercao({
    corte: null, slotIn: { ticks: "5000", track: 1 }, slotOut: null,
    duracaoSeg: 4, timebaseTicks: 100, ticksSeg: 1000
  });
  // inicio = 5000 + 1 frame (100); centro = inicio + metade dos 4s (2000)
  assert.equal(r.corteTicks, String(5000 + 100 + 2000));
  assert.equal(r.trackTopo, 1);
});

test("OUT sozinho termina exatamente onde o clipe comeca", function () {
  var r = E.centroInsercao({
    corte: null, slotIn: null, slotOut: { ticks: "9000", track: 3 },
    duracaoSeg: 4, timebaseTicks: 100, ticksSeg: 1000
  });
  // fim = 9000; centro = fim - metade dos 4s (2000)
  assert.equal(r.corteTicks, String(9000 - 2000));
  assert.equal(r.trackTopo, 3);
});

test("sem corte e sem slots nao ha onde inserir", function () {
  assert.equal(E.centroInsercao({ corte: null, slotIn: null, slotOut: null, duracaoSeg: 4, timebaseTicks: 100, ticksSeg: 1000 }), null);
  assert.equal(E.centroInsercao({ corte: null, slotIn: {}, slotOut: {}, duracaoSeg: 4, timebaseTicks: 100, ticksSeg: 1000 }), null);
});

test("criarEstado tem defaults sensatos", function () {
  var e = E.criarEstado();
  assert.equal(e.slotIn, null);
  assert.equal(e.slotOut, null);
  assert.equal(e.saida, "video");
  assert.equal(E.derivarModo(e), "txt2vid");
  assert.equal(typeof e.duracao, "number");
  assert.deepEqual(foraDoVm(e.candidatosPrompt), []);
  assert.equal(e.promptMeta, null);
});
