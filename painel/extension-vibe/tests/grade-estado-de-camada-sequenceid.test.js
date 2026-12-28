"use strict";
// BUG (achado ao vivo na Rodada 3, Cenário 2 — editar uma grade já plantada):
// reabrir uma grade existente ("conferir / editar") e clicar "Atualizar a
// grade na sequência" SEMPRE falha com "Não encontrei o clipe da música na
// timeline. Selecione-o de novo na etapa Música." — mesmo a música estando
// exatamente onde sempre esteve.
//
// Causa: _paraCamada (grade.js) grava a identidade do clipe na camada com 5
// campos — clipeMusicaNodeId, clipeMusicaTrackItemId, clipeMusicaSequenceId,
// clipeMusicaTrack, clipeMusicaStartSeq — mas estadoDeCamada (a leitura
// inversa, que reconstrói o estado do assistente a partir da camada salva)
// só devolve 2 desses 5 pro `info`: nodeId e trackItemId. `sequenceId` (e
// `track`) nunca voltam. aplicarJanelaNoHost exige `info.sequenceId &&
// info.trackItemId` pra sequer tentar aplicar — sem sequenceId, RECUSA
// SEMPRE, pra QUALQUER grade editada, não só a desta sessão.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");
var carregarVibe = raiz.carregarVibe;

function carregarGrade() {
  var amb = carregarVibe(["grade.js"], {
    document: { createElement: function () { return {}; }, body: {} },
    requestAnimationFrame: function () { return 0; },
    cancelAnimationFrame: function () {},
    Audio: function () { return { play: function () { return null; }, pause: function () {} }; },
    setInterval: setInterval, clearInterval: clearInterval
  });
  amb.VIBE.ponte = {
    lerMemoria: function () { return {}; }, salvarMemoria: function () {},
    projetoAtual: function () { return { id: "proj-teste" }; },
    disponivel: function () { return false; }, evalJsx: function () { return Promise.resolve("{}"); },
    jsonDe: function () { return null; }
  };
  amb.VIBE.ui = { toast: function () {} };
  return amb;
}

var CAMADA_REAL = {
  id: "cam-1", bpm: 100, primeiraBatida: 2.097, duracaoModo: "musica", duracaoValor: 0,
  fonteAudio: "C:/Users/editor/Downloads/ES_Deepwaters - dreem.mp3", origemMusica: "timeline",
  soundtrackId: "soundtrack_7362536c",
  // os MESMOS 5 campos que _paraCamada grava de verdade (ver grade.js):
  clipeMusicaNodeId: "no-real-1", clipeMusicaTrackItemId: "ti-real-1",
  clipeMusicaSequenceId: "seq-real-1", clipeMusicaTrack: 1, clipeMusicaStartSeq: 0,
  musica: { dur_s: 169.5, drops: [], secoes: {}, fills: [], sourceIn: 0, sourceOut: 169.5, analise: null,
    offset_timeline: -2.097, fim_timeline: 169.5 }
};

test("reabrir uma grade plantada (conferir/editar) reconstrói TODA a identidade do clipe — sequenceId incluso", function () {
  var amb = carregarGrade();
  var st = amb.VIBE.grade._estadoDeCamada(CAMADA_REAL);
  assert.equal(st.info.trackItemId, "ti-real-1", "trackItemId já vinha certo");
  assert.equal(st.info.nodeId, "no-real-1", "nodeId já vinha certo");
  assert.equal(st.info.sequenceId, "seq-real-1",
    "sequenceId precisa voltar de cam.clipeMusicaSequenceId — sem ele, aplicarJanelaNoHost recusa " +
    "SEMPRE com 'Não encontrei o clipe da música na timeline', mesmo a música estando lá");
  assert.equal(st.info.track, 1,
    "track também precisa voltar de cam.clipeMusicaTrack — senão toda atualização mira a track 0");
});
