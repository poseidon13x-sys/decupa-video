# -*- coding: utf-8 -*-
"""F11: fala manual da timeline vira uma speechLayer referencial.

O contrato nasce vermelho antes da implementacao: captura somente a selecao de
audio, reencontra o video correspondente sem exigir que ele esteja selecionado
e guarda o mapa fonte <-> timeline. O ProjectStore so declara a camada pronta
depois da transcricao/adocao.
"""
from __future__ import annotations

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
STORE_JS = ROOT / "extension-vibe" / "js" / "v4" / "project-store.js"
EDITAR_JSX = ROOT / "jsx" / "editar.jsx"


def _node(script: str, *paths: Path) -> None:
    resultado = subprocess.run(
        ["node", "-e", script, *(str(path) for path in paths)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert resultado.returncode == 0, resultado.stderr
    assert "OK" in resultado.stdout


def test_store_guarda_fala_existente_por_referencia_e_so_libera_quando_pronta():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
function copia(v) { return JSON.parse(JSON.stringify(v)); }
function merge(base, patch) {
  Object.keys(patch || {}).forEach(function (k) {
    var v = patch[k];
    if (v && typeof v === "object" && !(v instanceof Array) && base[k] &&
        typeof base[k] === "object" && !(base[k] instanceof Array)) merge(base[k], v);
    else base[k] = copia(v);
  });
  return base;
}
var memoria = {};
var ponte = {
  lerMemoria: function () { return copia(memoria); },
  salvarMemoria: function (patch) { memoria = merge(copia(memoria), patch); return copia(memoria); },
  transacionarMemoria: function (fn) { return this.salvarMemoria(fn(copia(memoria))); }
};
var window = {VIBE: {ponte: ponte}}; window.window = window;
var contexto = {window: window, console: console, JSON: JSON, Object: Object, Array: Array,
  Number: Number, String: String, Math: Math, Date: Date, Error: Error, RegExp: RegExp,
  Boolean: Boolean, isFinite: isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename: process.argv[1]});
var store = window.VIBE.projectStore;
var capturada = {
  mode: "existingTimeline", status: "captured", sequenceId: "seq-A", fps: 24,
  cuts: [{id: "fala-1", sourcePath: "F:/fala.mov", sourceIn: 8, sourceOut: 10,
    timelineStart: 20, timelineEnd: 22, audioTrack: 0, videoTrack: 0}],
  seams: []
};
var projeto = store.salvarRascunhoDiretor({request: "ilustrar depoimento", speech: capturada});
var draft = projeto.directorDrafts.byId[projeto.directorDrafts.activeId];
var layer = projeto.speechLayers.byId[draft.speechLayerId];
assert.strictEqual(layer.mode, "existingTimeline");
assert.strictEqual(layer.sequenceId, "seq-A");
assert.strictEqual(layer.cuts[0].sourceIn, 8);
assert.strictEqual(Object.prototype.hasOwnProperty.call(draft, "speechLayer"), false,
  "o draft guarda o ID, nunca uma copia da camada");
assert.strictEqual(store.resolverCapacidade("speechLayer.ready", {}).ok, false,
  "capturar ainda nao significa transcrever/adotar");

var pronta = copia(capturada);
pronta.status = "ready";
pronta.transcript = {text: "fala ja montada", segments: [{cutId: "fala-1",
  sourceStart: 8.2, sourceEnd: 9.8, timelineStart: 20.2, timelineEnd: 21.8}]};
projeto = store.salvarRascunhoDiretor({speech: pronta});
draft = projeto.directorDrafts.byId[projeto.directorDrafts.activeId];
layer = projeto.speechLayers.byId[draft.speechLayerId];
assert.strictEqual(layer.status, "ready");
assert.strictEqual(layer.transcript.segments[0].sourceStart, 8.2);
assert.strictEqual(layer.transcript.segments[0].timelineStart, 20.2);
assert.strictEqual(store.resolverCapacidade("speechLayer.ready", {}).ok, true);
console.log("OK");
"""
    _node(harness, STORE_JS)


def test_jsx_captura_audio_selecionado_video_correspondente_e_emendas_sem_mutar():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
function clips(itens) {
  var out = {numItems: itens.length}, i;
  for (i = 0; i < itens.length; i++) out[i] = itens[i];
  return out;
}
function item(id, path, start, end, sourceIn, sourceOut, selected) {
  return {
    nodeId: id, name: id, start: {seconds: start}, end: {seconds: end},
    inPoint: {seconds: sourceIn}, outPoint: {seconds: sourceOut}, disabled: false,
    isSelected: function () { return selected; },
    projectItem: {nodeId: "media-" + id, getMediaPath: function () { return path; }}
  };
}
var v1 = item("v1", "F:\\Evento\\ENTREVISTA.MOV", 20, 22, 8, 10, false);
var v2 = item("v2", "F:\\Evento\\ENTREVISTA.MOV", 22, 24.5, 13, 15.5, false);
var a1 = item("a1", "F:\\Evento\\ENTREVISTA.MOV", 20, 22, 8, 10, true);
var a2 = item("a2", "F:\\Evento\\ENTREVISTA.MOV", 22, 24.5, 13, 15.5, true);
var musica = item("musica", "F:\\Evento\\MUSICA.WAV", 0, 60, 0, 60, false);
var seq = {
  sequenceID: "seq-A", name: "VIBE ▸ EDIÇÃO A",
  getSettings: function () { return {videoFrameRate: {ticks: 10584000000},
    videoFrameWidth: 1080, videoFrameHeight: 1920}; },
  videoTracks: {numTracks: 1, 0: {isLocked: function () { return false; }, clips: clips([v1, v2])}},
  audioTracks: {numTracks: 2,
    0: {isLocked: function () { return false; }, clips: clips([a1, a2])},
    1: {isLocked: function () { return false; }, clips: clips([musica])}}
};
var contexto = {$: {global: {}}, app: {project: {activeSequence: seq,
  sequences: {numSequences: 1, 0: seq}}}, JSON: JSON, Object: Object, Array: Array,
  Number: Number, String: String, Math: Math, Date: Date, Error: Error, RegExp: RegExp,
  Boolean: Boolean, parseFloat: parseFloat, parseInt: parseInt, isNaN: isNaN,
  isFinite: isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename: process.argv[1]});
var bruto = contexto.editarCapturarFalaSelecionada();
assert.match(bruto, /^OK /);
var camada = JSON.parse(bruto.replace(/^OK\s+/, ""));
assert.strictEqual(camada.mode, "existingTimeline");
assert.strictEqual(camada.status, "captured");
assert.strictEqual(camada.sequenceId, "seq-A");
assert.strictEqual(camada.fps, 24);
assert.strictEqual(camada.cuts.length, 2);
assert.deepStrictEqual(JSON.parse(JSON.stringify(camada.cuts.map(function (c) {
  return [c.sourcePath, c.sourceIn, c.sourceOut, c.timelineStart, c.timelineEnd,
    c.audioTrack, c.videoTrack, c.audioNodeId, c.videoNodeId];
}))), [
  ["F:/Evento/ENTREVISTA.MOV", 8, 10, 20, 22, 0, 0, "a1", "v1"],
  ["F:/Evento/ENTREVISTA.MOV", 13, 15.5, 22, 24.5, 0, 0, "a2", "v2"]
]);
assert.strictEqual(camada.seams.length, 1);
assert.strictEqual(camada.seams[0].at, 22);
assert.strictEqual(camada.seams[0].required, true);
assert.strictEqual(a1.start.seconds, 20);
assert.strictEqual(a1.inPoint.seconds, 8);
assert.strictEqual(v1.start.seconds, 20);
console.log("OK");
"""
    _node(harness, EDITAR_JSX)


def test_jsx_recusa_audio_sem_video_correspondente_e_nao_adivinha():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
var audio = {nodeId: "a1", name: "fala", start: {seconds: 10}, end: {seconds: 12},
  inPoint: {seconds: 3}, outPoint: {seconds: 5}, isSelected: function () { return true; },
  projectItem: {nodeId: "m1", getMediaPath: function () { return "F:/fala.wav"; }}};
var seq = {sequenceID: "seq-A", name: "A",
  getSettings: function () { return {videoFrameRate: {ticks: 10584000000}}; },
  videoTracks: {numTracks: 0}, audioTracks: {numTracks: 1, 0: {clips: {numItems: 1, 0: audio}}}};
var contexto = {$: {global: {}}, app: {project: {activeSequence: seq,
  sequences: {numSequences: 1, 0: seq}}}, JSON: JSON, Object: Object, Array: Array,
  Number: Number, String: String, Math: Math, Date: Date, Error: Error, RegExp: RegExp,
  Boolean: Boolean, parseFloat: parseFloat, parseInt: parseInt, isNaN: isNaN,
  isFinite: isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
assert.match(contexto.editarCapturarFalaSelecionada(),
  /^ERRO .*vídeo correspondente.*nada foi alterado/i);
console.log("OK");
"""
    _node(harness, EDITAR_JSX)
