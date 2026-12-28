"use strict";
/* B7 (bancada Mac, 2026-08-20): "Não consegui ativar a «sequência ativa» — a
   grade não foi mexida" com a timeline aberta e clicada.

   Um dos caminhos que produz EXATAMENTE esse rodapé não é o Premiere dizendo
   "não tem sequência": é o dump voltando com JSON INVÁLIDO. `_json` de
   editar.jsx serializava número com String(), e String(NaN) === "NaN" — texto
   que JSON.parse recusa. Um único campo podre (fps quando getSettings() vem
   sem videoFrameRate.ticks: a DIVISÃO não lança, devolve NaN em silêncio)
   derrubava o parse do dump INTEIRO no painel; sequence-context.js lia isso
   como "não consegui ler a sequência" e o fluxo traduzia pro rodapé acima.

   Contrato: o dump é SEMPRE JSON parseável, aconteça o que acontecer com
   getSettings()/getPlayerPosition() do host. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var JSX = path.join(__dirname, "..", "..", "jsx", "editar.jsx");

function tempo(s) { return { seconds: s }; }

// trilha vazia: o dump só precisa das sequences pra montar seq{}
function trilhasVazias() { return { numTracks: 0 }; }

// `settings` entra cru de propósito — é o ponto onde o host varia entre
// versões/plataformas e onde o NaN nascia.
function fakeSeq(settings, playerPosition) {
  return {
    name: "DECUPA.VIDEO ▸ EDIÇÃO A",
    sequenceID: "seq-teste",
    getSettings: function () { return settings; },
    getInPointAsTime: function () { return tempo(0); },
    getOutPointAsTime: function () { return tempo(0); },
    getPlayerPosition: function () { return tempo(playerPosition); },
    videoTracks: trilhasVazias(),
    audioTracks: trilhasVazias()
  };
}

function carregarEditar(seq) {
  var ctx = {
    console: console,
    $: { global: {}, os: "Macintosh" },
    app: { project: { activeSequence: seq, sequences: { numSequences: 0 } } }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(JSX, "utf8"), ctx, { filename: JSX });
  return ctx;
}

function jsonDoDump(ctx) {
  var cru = String(ctx.editarDumpTimeline(""));
  assert.match(cru, /^OK /, "o dump precisa responder OK: " + cru.slice(0, 120));
  return JSON.parse(cru.replace(/^OK\s/, ""));
}

test("getSettings sem videoFrameRate.ticks não pode virar \"fps\":NaN (JSON quebrado)", function () {
  // o host respondeu, mas o Time do frame rate veio incompleto
  var ctx = carregarEditar(fakeSeq({ videoFrameRate: {}, videoFrameWidth: 1920,
    videoFrameHeight: 1080 }, 0));
  var dump = jsonDoDump(ctx);   // JSON.parse aqui é o teste
  assert.ok(dump.seq.fps > 0, "fps caiu pro padrão em vez de NaN: " + dump.seq.fps);
  assert.equal(dump.seq.sequenceID, "seq-teste");
});

test("getSettings ausente por inteiro ainda devolve dump parseável com w/h/fps sãos", function () {
  var ctx = carregarEditar(fakeSeq(null, 0));
  var dump = jsonDoDump(ctx);
  assert.ok(dump.seq.fps > 0, String(dump.seq.fps));
  assert.ok(dump.seq.w > 0 && dump.seq.h > 0, dump.seq.w + "x" + dump.seq.h);
});

test("playhead não-numérico não envenena o dump", function () {
  var ctx = carregarEditar(fakeSeq({ videoFrameRate: { ticks: "10160640000" },
    videoFrameWidth: 3840, videoFrameHeight: 2160 }, NaN));
  var dump = jsonDoDump(ctx);
  assert.equal(dump.seq.playhead_s, 0);
  assert.equal(dump.seq.w, 3840);
  assert.ok(Math.abs(dump.seq.fps - 25) < 1e-6, String(dump.seq.fps));
});

test("_json nunca emite NaN/Infinity — número não-finito vira null", function () {
  var ctx = carregarEditar(fakeSeq(null, 0));
  var cru = ctx.$.global._json ? ctx.$.global._json : null;
  // _json é global do arquivo (não pendurado em $.global): chega pelo contexto
  var serializar = ctx._json || cru;
  assert.equal(typeof serializar, "function", "o serializador do editar.jsx sumiu");
  assert.equal(serializar({ a: NaN, b: Infinity, c: -Infinity, d: 1.5 }),
    '{"a":null,"b":null,"c":null,"d":1.5}');
  JSON.parse(serializar({ a: NaN }));   // o que importa: continua sendo JSON
});
