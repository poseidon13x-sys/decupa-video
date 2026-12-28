"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var carregarVibe = require("./_carregar-vibe").carregarVibe;
var E = carregarVibe(["gen-estado.js"]).VIBE.gen.estado;

// --- formatos REAIS do catalogo -------------------------------------------
test("duration_seconds base (hailuo-3): USD/s", function () {
  assert.equal(E.estimarVideoUsd({ duration_seconds: "0.13" }, { duracao: 5, resolucao: "1080p" }), 0.65);
});

test("duration_seconds_<res> (happyhorse): USD/s por resolucao", function () {
  var skus = { duration_seconds_720p: "0.0988", duration_seconds_1080p: "0.1278" };
  assert.equal(E.estimarVideoUsd(skus, { duracao: 10, resolucao: "1080p" }), 1.278);
  assert.equal(E.estimarVideoUsd(skus, { duracao: 10, resolucao: "720p" }), 0.988);
});

test("cents_per_second_output + piso (aleph-2)", function () {
  var skus = { cents_per_second_output: "28", minimum_cents_per_generation: "56" };
  assert.equal(E.estimarVideoUsd(skus, { duracao: 4, resolucao: null }), 1.12);
  assert.equal(E.estimarVideoUsd(skus, { duracao: 1, resolucao: null }), 0.56); // piso ganha
});

test("cents_per_video_output_second_<res> + imagem de input (grok)", function () {
  var skus = { cents_per_image_input: "1", cents_per_video_output_second_480p: "8", cents_per_video_output_second_1080p: "25" };
  assert.equal(E.estimarVideoUsd(skus, { duracao: 2, resolucao: "480p", imagensInput: 2 }), 0.18);
  assert.equal(E.estimarVideoUsd(skus, { duracao: 2, resolucao: "1080p" }), 0.5);
});

test("sem base: menor variante por resolucao aproxima", function () {
  assert.equal(E.precoSegundoUsd({ duration_seconds_720p: "0.10", duration_seconds_1080p: "0.20" }, null), 0.10);
});

// --- formato da documentacao continua coberto (fallback) -------------------
test("per-video-second[-res] e per-video flat", function () {
  var skus = { "per-video-second": "0.50", "per-video-second-1080p": "0.75" };
  assert.equal(E.estimarVideoUsd(skus, { duracao: 4, resolucao: "1080p" }), 3.0);
  assert.equal(E.estimarVideoUsd(skus, { duracao: 4, resolucao: "720p" }), 2.0);
  assert.equal(E.estimarVideoUsd({ "per-video": "0.30" }, { duracao: 8, resolucao: "480p" }), 0.3);
});

test("sem SKUs conhecidos => null", function () {
  assert.equal(E.estimarVideoUsd({}, { duracao: 4, resolucao: "1080p" }), null);
  assert.equal(E.estimarVideoUsd(null, { duracao: 4 }), null);
});

test("custo de chat por tokens", function () {
  var usd = E.estimarChatUsd({ prompt: "0.0000003", completion: "0.0000025" }, { tokensIn: 1500, tokensOut: 200 });
  assert.ok(Math.abs(usd - 0.00095) < 1e-9);
});

test("formatarUsd", function () {
  assert.equal(E.formatarUsd(3), "US$ 3.00");
  assert.equal(E.formatarUsd(0.0009), "US$ 0.0009");
  assert.equal(E.formatarUsd(null), "—");
});

test("suportaTransicao exige first E last frame", function () {
  assert.equal(E.suportaTransicao({ supported_frame_images: ["first_frame", "last_frame"] }), true);
  assert.equal(E.suportaTransicao({ supported_frame_images: ["first_frame"] }), false);
  assert.equal(E.suportaTransicao({ supported_frame_images: null }), false);
  assert.equal(E.suportaTransicao(null), false);
});

// --- capacidade por papel de frame ----------------------------------------
test("suportaFrames casa o modelo com os papeis exigidos pelo modo", function () {
  var soFirst = { supported_frame_images: ["first_frame"] };
  var ambos = { supported_frame_images: ["first_frame", "last_frame"] };
  var nenhum = { supported_frame_images: [] };
  assert.equal(E.suportaFrames(ambos, ["first_frame", "last_frame"]), true);
  assert.equal(E.suportaFrames(soFirst, ["first_frame", "last_frame"]), false);
  assert.equal(E.suportaFrames(soFirst, ["first_frame"]), true);
  assert.equal(E.suportaFrames(nenhum, ["first_frame"]), false);
  // sem exigencia (txt2vid), qualquer modelo serve
  assert.equal(E.suportaFrames(nenhum, []), true);
  assert.equal(E.suportaFrames({}, []), true);
});
