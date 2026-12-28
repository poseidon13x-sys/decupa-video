"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var MODULO = path.join(__dirname, "..", "js", "v4", "eleven.js");

function carregar() {
  var contexto = {
    window: {
      VIBE: {
        env: { isCEP: false },
        ajustes: { lerEnv: function () { return {}; } }
      }
    },
    Buffer: Buffer,
    Promise: Promise,
    JSON: JSON,
    Object: Object,
    Array: Array,
    Number: Number,
    String: String,
    Math: Math,
    Date: Date,
    Error: Error,
    RegExp: RegExp,
    Boolean: Boolean,
    encodeURIComponent: encodeURIComponent,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout
  };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(MODULO, "utf8"), contexto, { filename: MODULO });
  return contexto.window.VIBE.eleven;
}

test("pcmParaWav escreve o header RIFF byte a byte e preserva o PCM", function () {
  var E = carregar();
  var pcm = Buffer.from([1, 2, 254, 255]);
  var wav = E.pcmParaWav(pcm, 24000);
  assert.deepEqual(Array.from(wav.subarray(0, 44)), [
    82, 73, 70, 70, 40, 0, 0, 0, 87, 65, 86, 69,
    102, 109, 116, 32, 16, 0, 0, 0, 1, 0, 1, 0,
    192, 93, 0, 0, 128, 187, 0, 0, 2, 0, 16, 0,
    100, 97, 116, 97, 4, 0, 0, 0
  ]);
  assert.deepEqual(Array.from(wav.subarray(44)), [1, 2, 254, 255]);
});

test("v2, turbo e flash usam os três controles contínuos com clamp", function () {
  var E = carregar();
  assert.deepEqual(
    JSON.parse(JSON.stringify(E.mapearVoiceSettings("eleven_multilingual_v2", {
      stability: -1, similarity_boost: 0.8, style: 2
    }))),
    { stability: 0, similarity_boost: 0.8, style: 1 }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(E.mapearVoiceSettings("eleven_turbo_v2_5", {}))),
    { stability: 0.5, similarity_boost: 0.75, style: 0 }
  );
});

test("v3 aceita somente Criativa, Natural ou Robusta e cai em Natural", function () {
  var E = carregar();
  assert.deepEqual(JSON.parse(JSON.stringify(
    E.mapearVoiceSettings("eleven_v3", { stability: 0 })
  )), { stability: 0 });
  assert.deepEqual(JSON.parse(JSON.stringify(
    E.mapearVoiceSettings("eleven_v3", { stability: 0.9 })
  )), { stability: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(
    E.mapearVoiceSettings("eleven_v3", { stability: 0.2 })
  )), { stability: 0 });
  assert.deepEqual(JSON.parse(JSON.stringify(
    E.mapearVoiceSettings("eleven_v3", {})
  )), { stability: 0.5 });
});

test("monta URL, formato, body e language_code só nos IDs contratados", function () {
  var E = carregar();
  var turbo = E.montarPedido({
    voiceId: "voz com espaço",
    modelId: "eleven_turbo_v2_5",
    formato: "pcm_44100",
    texto: "Olá",
    languageCode: "pt",
    ajustes: {}
  }, { model_id: "eleven_turbo_v2_5", can_do_text_to_speech: true });
  assert.equal(turbo.path,
    "/v1/text-to-speech/voz%20com%20espa%C3%A7o?output_format=pcm_44100");
  assert.equal(turbo.body.model_id, "eleven_turbo_v2_5");
  assert.equal(turbo.body.language_code, "pt");
  assert.deepEqual(JSON.parse(JSON.stringify(turbo.body.voice_settings)),
    { stability: 0.5, similarity_boost: 0.75, style: 0 });

  var multi = E.montarPedido({
    voiceId: "abc",
    modelId: "eleven_multilingual_v2",
    formato: "mp3_44100_128",
    texto: "Olá",
    languageCode: "pt",
    ajustes: {}
  }, { model_id: "eleven_multilingual_v2", can_do_text_to_speech: true });
  assert.equal(Object.prototype.hasOwnProperty.call(multi.body, "language_code"), false);
  assert.equal(E.aceitaLanguageCode({ model_id: "eleven_flash_v2_5" }), true);
  assert.equal(E.aceitaLanguageCode({
    model_id: "eleven_multilingual_v2",
    can_use_language_code_enforcement: true
  }), false);
});

test("erros técnicos viram instruções leigas e formato recusado sugere o de baixo", function () {
  var E = carregar();
  assert.match(E.erroLeigo({ code: "SEM_KEY" }), /Configurações.*ElevenLabs/i);
  assert.match(E.erroLeigo({ status: 401 }), /chave.*ElevenLabs.*Configurações/i);
  assert.match(E.erroLeigo({ status: 402 }), /cota.*acabou/i);
  assert.match(E.erroLeigo({ status: 429 }), /cota.*limite/i);
  assert.match(E.erroLeigo({
    status: 422,
    apiMessage: "output_format pcm_44100 requires a higher subscription tier"
  }, "pcm_44100"), /WAV 24 kHz/i);
  assert.match(E.erroLeigo({ code: "ETIMEDOUT" }), /demorou demais/i);
});
