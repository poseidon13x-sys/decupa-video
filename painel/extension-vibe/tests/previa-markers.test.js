"use strict";
// previa.js — prévia sobre a grade de MARKERS do editor (WP1, gravação de 25/08).
// A camada de markers pode ter herdado musica.offset_timeline da grade da
// música; a prévia convertia os cortes pro relógio do ARQUIVO de música e
// descartava todos ("0 cortes · 0 rajadas" com 20 clipes no plano). Na grade
// de markers a régua é a da timeline.
var test = require("node:test");
var assert = require("node:assert/strict");
var raiz = require("./_carregar-vibe.js");

function carregar() { return raiz.carregarVibe(["previa.js"]).VIBE.previaDiretor; }

var FPS = 23.976023976024;
var CORTES = [0, 0.492, 0.709, 1.793, 2.3, 3.1, 4.0, 5.2, 6.0, 7.5, 8.1, 9.0, 10.2, 11.0,
  12.4, 13.0, 14.1, 15.39, 17.1, 18.4767916666627];   // 21 markers reais (IDEIA C)
CORTES.push(18.4767916666627 + 0.6);

function planoNosMarkers() {
  var clips = [], i;
  for (i = 0; i + 1 < CORTES.length; i++) {
    var s = Math.round(CORTES[i] * FPS), e = Math.round(CORTES[i + 1] * FPS);
    clips.push({ _start_f: s, _dur_f: Math.max(1, e - s), track: 0, start: s / FPS, end: e / FPS });
  }
  return { fps: FPS, clips: clips };
}

function camadaMarkersComMusicaHerdada() {
  return {
    id: "c3", tipoGrade: "markers", bpm: 122, cutTimes: CORTES.slice(),
    primeiraBatida: 0, passo: 1,
    trilhaTimeline: { sequenceId: "seq", dur_s: 19.2, energia: { passo_s: 0.05, v: [] } },
    // o que a camada c3 real carregava: relógio do arquivo de música, offset -24,33 s
    musica: { dur_s: 19.18, offset_timeline: -24.332360655737705, sourceIn: 24.332360655737705,
      drops: [31.858], analise: { bpm: 122 } }
  };
}

test("grade de markers: os cortes do plano contam na régua da timeline, não no relógio da música", function () {
  var P = carregar();
  var itens = P.agruparRajadas(P.cortesDoPlano(planoNosMarkers(), null));
  var b = P.blocoDaCamada(itens, FPS, camadaMarkersComMusicaHerdada());
  assert.equal(b.markers, true);
  assert.equal(b.nVaos, 20);
  assert.equal(b.stats.cortes, 20, JSON.stringify(b.stats));
  assert.equal(b.durS, 19.2, "a janela é a da timeline (trilhaTimeline.dur_s)");
  assert.equal(b.primeira, 0);
  assert.ok(Math.abs(b.cortes[3].t - CORTES[3]) < 1 / FPS, "o corte fica onde o marker está");
  // o drop herdado vai do relógio do arquivo pro da timeline (31,858 − 24,332 = 7,526)
  assert.ok(Math.abs(b.drops[0] - 7.5256) < 0.01, String(b.drops[0]));
  assert.equal(P.resumoLeigo(b.stats), "20 cortes · 0 rajadas · 0 com efeito");
});

test("grade da música continua no relógio do arquivo (nada muda para quem corta na batida)", function () {
  var P = carregar();
  var plano = { fps: 30, clips: [
    { _start_f: 900, _dur_f: 30, track: 0 }, { _start_f: 930, _dur_f: 30, track: 0 },
    { _start_f: 960, _dur_f: 45, track: 0 }
  ] };
  var itens = P.agruparRajadas(P.cortesDoPlano(plano, null));
  var b = P.blocoDaCamada(itens, 30, { id: "c1", bpm: 120, primeiraBatida: 30,
    musica: { dur_s: 60, offset_timeline: 30, drops: [10] } });
  assert.equal(b.markers, false);
  assert.equal(b.stats.cortes, 3);
  assert.equal(b.cortes[0].t, 0, "30 s de timeline − offset 30 = 0 no arquivo");
  assert.deepEqual(Array.prototype.slice.call(b.drops), [10]);
});
