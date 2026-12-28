"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var LIVRE_JS = path.join(__dirname, "..", "js", "v4", "livre.js");
var LIVRE_JSX = path.join(__dirname, "..", "..", "jsx", "livre.jsx");

function carregarPainel() {
  var VIBE = { ui: {}, icons: {}, estado: {}, ponte: { CANCELADO: {} },
    env: { isCEP: true, atalhoDesfazer: function () { return "Ctrl+Z"; } } };
  var contexto = { window: { VIBE: VIBE }, document: {}, console: console,
    Promise: Promise, JSON: JSON, Object: Object, Array: Array, Number: Number,
    String: String, Error: Error, Math: Math, Date: Date, isFinite: isFinite,
    setTimeout: function () { return 0; }, clearTimeout: function () {} };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(LIVRE_JS, "utf8"), contexto, { filename: LIVRE_JS });
  return VIBE;
}

function clip(track, nodeId, start, end, inPoint, selecionado) {
  return { track: track, nodeId: nodeId, nome: "C2414.MP4", path: "/brutos/C2414.MP4",
    start: start, end: end, inPoint: inPoint, selecionado: !!selecionado,
    desabilitado: false, bloqueada: false, composto: false };
}

function casoVivo(audioCortado) {
  var video = clip(0, "midia-av-1", 0, 18.7520666666667, 0.76743333333333, true);
  var audio = clip(0, "midia-av-1", 0, 18.7520666666667, 0.76743333333333, true);
  var antes = { seq: { fps: 29.97002997003 }, video: [video], audio: [audio] };
  var depois = { seq: { fps: 29.97002997003 }, video: [
    clip(0, "midia-av-1", 0, 0.3003, 0.76743333333333, true),
    clip(0, "midia-av-1", 0.3003, 18.7520666666667, 1.06773333333333, false)
  ], audio: audioCortado ? [
    clip(0, "midia-av-1", 0, 0.3003, 0.76743333333333, true),
    clip(0, "midia-av-1", 0.3003, 18.7520666666667, 1.06773333333333, false)
  ] : [audio] };
  var item = { clip: video, t: 1 / 3, cam: { bpm: 123 }, motivo: "o corte falhar" };
  var plano = [{ track: 0, t: 1 / 3, fps: 29.97002997003,
    audio: [{ track: 0, nodeId: "midia-av-1", start: 0,
      end: 18.7520666666667, inPoint: 0.76743333333333 }] }];
  return { antes: antes, depois: depois, itens: [item], plano: plano };
}

test("relato não nega a lâmina real quando o frame cai abaixo do tempo teórico", function () {
  var VIBE = carregarPainel();
  var c = casoVivo(false);
  var r = VIBE.resultadoCortesBatida(c.antes, c.depois, c.itens, c.plano, true);

  assert.match(r.retorno.texto, /cortei/i,
    "V1 ganhou uma borda real: a tela não pode repetir o falso negativo vivo");
  assert.doesNotMatch(r.retorno.texto, /não cortei/i);
  assert.equal(r.retorno.tom, "aviso", "V1 cortado com A1 inteiro é resultado parcial");
  assert.match(r.retorno.texto, /áudio linkado/i,
    "a tela precisa nomear a metade que não acompanhou");
});

test("relato só fica verde quando a mesma borda existe em V e no áudio linkado", function () {
  var VIBE = carregarPainel();
  var c = casoVivo(true);
  var r = VIBE.resultadoCortesBatida(c.antes, c.depois, c.itens, c.plano, true);

  assert.equal(r.aplicados, 1);
  assert.equal(r.falhas, 0);
  assert.equal(r.retorno.tom, "ok");
  assert.match(r.retorno.texto, /cortei 1 clipe selecionado/i);
});

test("plano reconhece só o áudio A/V selecionado e não confunde a música", function () {
  var VIBE = carregarPainel();
  var video = clip(0, "midia-av-1", 0, 10, 0.75, true);
  var dump = { video: [video], audio: [
    clip(0, "midia-av-1", 0, 10, 0.75, true),
    clip(1, "musica-1", 0, 120, 0, false)
  ] };

  assert.equal(typeof VIBE.audiosLigadosCorteBatida, "function");
  assert.deepEqual(JSON.parse(JSON.stringify(VIBE.audiosLigadosCorteBatida(dump, video, 30))), [
    { track: 0, nodeId: "midia-av-1", start: 0, end: 10, inPoint: 0.75 }
  ]);

  dump.audio[0].selecionado = false;
  assert.deepEqual(JSON.parse(JSON.stringify(VIBE.audiosLigadosCorteBatida(dump, video, 30))), [],
    "vídeo selecionado sozinho depois de deslinkar continua só-vídeo");
});

function colecao(itens) {
  var out = { numTracks: itens.length };
  itens.forEach(function (item, i) { out[i] = item; });
  return out;
}

function trackDom(clipes, bloqueada) {
  var track = { _clipes: clipes.slice(), _bloqueada: !!bloqueada, clips: {} };
  track.isLocked = function () { return track._bloqueada; };
  track.sincronizar = function () {
    Object.keys(track.clips).forEach(function (key) { delete track.clips[key]; });
    track._clipes.forEach(function (c, i) { track.clips[i] = c; });
    track.clips.numItems = track._clipes.length;
  };
  track.cortar = function (t) {
    for (var i = 0; i < track._clipes.length; i++) {
      var atual = track._clipes[i];
      if (atual.start.seconds < t && t < atual.end.seconds) {
        var esquerda = itemDom(atual.projectItem.nodeId, atual.start.seconds, t,
          atual.inPoint.seconds);
        var direita = itemDom(atual.projectItem.nodeId, t, atual.end.seconds,
          atual.inPoint.seconds + (t - atual.start.seconds));
        track._clipes.splice(i, 1, esquerda, direita);
        track.sincronizar();
        return;
      }
    }
    throw new Error("sem clipe no corte");
  };
  track.temBorda = function (t) {
    return track._clipes.some(function (c) {
      return Math.abs(c.start.seconds - t) < 1e-9 || Math.abs(c.end.seconds - t) < 1e-9;
    });
  };
  track.sincronizar();
  return track;
}

function itemDom(nodeId, start, end, inPoint) {
  return { projectItem: { nodeId: nodeId }, start: { seconds: start }, end: { seconds: end },
    inPoint: { seconds: inPoint }, outPoint: { seconds: inPoint + (end - start) } };
}

function carregarJsx(opcoes) {
  opcoes = opcoes || {};
  var video = trackDom([itemDom("midia-av-1", 0, 10, 0.75)], false);
  var audio = trackDom([itemDom("midia-av-1", 0, 10, 0.75)], !!opcoes.audioBloqueado);
  var musica = trackDom([itemDom("musica-1", 0, 120, 0)], false);
  var seq = { sequenceID: "seq-av", videoTracks: colecao([video]),
    audioTracks: colecao([audio, musica]), videoDisplayFormat: 100,
    getSettings: function () { return { videoFrameRate: { ticks: "8475667200" },
      videoDisplayFormat: 100 }; } };
  var chamadas = [];
  var undo = [];
  function qtrack(media, track, indice) {
    return { razor: function (tc) {
      var t = Number(tc);
      chamadas.push({ media: media, track: indice, t: t });
      if (opcoes.falharAudio && media === "audio") {
        throw new Error("falha de áudio injetada");
      }
      var foto = track._clipes.map(function (c) {
        return itemDom(c.projectItem.nodeId, c.start.seconds, c.end.seconds, c.inPoint.seconds);
      });
      track.cortar(t);
      undo.push(function () { track._clipes = foto; track.sincronizar(); });
    } };
  }
  var qseq = {
    getVideoTrackAt: function (i) { return i === 0 ? qtrack("video", video, i) : null; },
    getAudioTrackAt: function (i) {
      if (i === 0) { return qtrack("audio", audio, i); }
      if (i === 1) { return qtrack("audio", musica, i); }
      return null;
    }
  };
  function Time() { this.seconds = 0; this.ticks = "0"; }
  Time.prototype.getFormatted = function () { return String(this.seconds); };
  var contexto = { console: console, Time: Time,
    app: { project: { activeSequence: seq }, enableQE: function () {} },
    qe: { project: {
      getActiveSequence: function () { return qseq; },
      undoStackIndex: function () { return undo.length; },
      undo: function () { var desfazer = undo.pop(); if (desfazer) { desfazer(); } }
    } } };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(LIVRE_JSX, "utf8"), contexto, { filename: LIVRE_JSX });
  return { contexto: contexto, video: video, audio: audio, musica: musica, chamadas: chamadas };
}

function planoAv() {
  return [{ t: 5, track: 0, fps: 30,
    video: { nodeId: "midia-av-1", start: 0, end: 10, inPoint: 0.75 },
    audio: [{ track: 0, nodeId: "midia-av-1", start: 0, end: 10, inPoint: 0.75 }] }];
}

test("host corta V1 e A1 no mesmo instante sem tocar na música", function () {
  var h = carregarJsx();
  var resposta = h.contexto.livreCortarClipesBatida(JSON.stringify(planoAv()));
  var resultado = JSON.parse(String(resposta).replace(/^OK\s+/, ""));

  assert.equal(resultado[0].ok, true, String(resposta));
  assert.equal(h.video.temBorda(5), true, "V1 precisa ter a borda");
  assert.equal(h.audio.temBorda(5), true, "A1 linkado precisa ter a mesma borda");
  assert.equal(h.musica.temBorda(5), false, "a música em A2 não faz parte do par A/V");
  assert.deepEqual(h.chamadas, [
    { media: "video", track: 0, t: 5 },
    { media: "audio", track: 0, t: 5 }
  ]);
});

test("Corte na batida V+A oferece um unico Desfazer para as duas laminas", function () {
  var parcial = carregarJsx();
  var feitoParcial = JSON.parse(String(
    parcial.contexto.livreCortarClipesBatida(JSON.stringify(planoAv()))
  ).replace(/^OK\s+/, ""));
  assert.ok(feitoParcial[0].undo, "o lote precisa devolver o recibo atomico");

  parcial.contexto.qe.project.undo();
  assert.equal(parcial.video.temBorda(5), true,
    "o Undo nativo deixa a lamina de video quando so reverte a de audio");
  assert.equal(parcial.audio.temBorda(5), false);

  var atomico = carregarJsx();
  var feito = JSON.parse(String(
    atomico.contexto.livreCortarClipesBatida(JSON.stringify(planoAv()))
  ).replace(/^OK\s+/, ""));
  var resposta = String(atomico.contexto.livreDesfazerOperacao(
    JSON.stringify(feito[0].undo)));

  assert.match(resposta, /^OK\s+\{/);
  assert.equal(atomico.video.temBorda(5), false);
  assert.equal(atomico.audio.temBorda(5), false);
});

test("pré-voo de áudio travado recusa antes de deixar só V1 cortado", function () {
  var h = carregarJsx({ audioBloqueado: true });
  var resposta = h.contexto.livreCortarClipesBatida(JSON.stringify(planoAv()));
  var resultado = JSON.parse(String(resposta).replace(/^OK\s+/, ""));

  assert.equal(resultado[0].ok, false);
  assert.match(resultado[0].motivo, /áudio|faixa travada/i);
  assert.equal(h.video.temBorda(5), false, "a recusa não pode deixar metade V");
  assert.equal(h.audio.temBorda(5), false, "a recusa preserva A");
  assert.equal(h.chamadas.length, 0, "todo o par é conferido antes do primeiro razor");
});

test("falha inesperada no razor de A1 desfaz a metade já feita em V1", function () {
  var h = carregarJsx({ falharAudio: true });
  var resposta = h.contexto.livreCortarClipesBatida(JSON.stringify(planoAv()));
  var resultado = JSON.parse(String(resposta).replace(/^OK\s+/, ""));

  assert.equal(resultado[0].ok, false);
  assert.equal(h.video.temBorda(5), false, "rollback precisa retirar a metade V");
  assert.equal(h.audio.temBorda(5), false);
  assert.match(resultado[0].motivo, /desfiz|áudio|corte falhar/i);
});

test("clipe sem áudio pareado continua cortando somente vídeo", function () {
  var h = carregarJsx();
  var plano = planoAv();
  plano[0].audio = [];
  var resposta = h.contexto.livreCortarClipesBatida(JSON.stringify(plano));
  var resultado = JSON.parse(String(resposta).replace(/^OK\s+/, ""));

  assert.equal(resultado[0].ok, true, String(resposta));
  assert.equal(h.video.temBorda(5), true);
  assert.equal(h.audio.temBorda(5), false);
});
