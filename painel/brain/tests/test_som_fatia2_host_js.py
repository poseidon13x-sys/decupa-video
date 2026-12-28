# -*- coding: utf-8 -*-
"""Fatia 2 — invariantes dos markers dentro do host Premiere."""
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
EDITAR = RAIZ / "jsx" / "editar.jsx"


HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
function marcador(guid, t, cor, nome) {
  return {
    guid: guid, name: nome || "", comments: "", type: "Comment",
    start: {seconds: t}, end: {seconds: t + 0.04}, _cor: cor,
    getColorByIndex: function () { return this._cor; },
    setColorByIndex: function (i) { this._cor = i; }
  };
}
const markers = [
  marcador("g1", 0.101, 0, "um"),
  marcador("g2", 0.139, 1, "grid_antigo"),
  marcador("g3", 0.177, 4, "trilha"),
  marcador("g4", 0.215, 0, "quatro")
];
const colecao = {
  getFirstMarker: () => markers[0] || null,
  getNextMarker: (m) => markers[markers.indexOf(m) + 1] || null,
  createMarker: function (t) {
    const m = marcador("novo" + markers.length, t, 0, ""); markers.push(m); return m;
  },
  deleteMarker: function (m) { markers.splice(markers.indexOf(m), 1); }
};
const seq = {
  sequenceID: "seq-A", name: "CLIENTE FINAL", timebase: String(254016000000 / 25),
  markers: colecao, audioTracks: {numTracks: 0},
  getPlayerPosition: () => ({seconds: seq.playhead}), playhead: 0.139
};
const contexto = {app:{project:{activeSequence:seq,sequences:{numSequences:1,0:seq},
  rootItem:{children:{numItems:0}}}}, Time:function(){this.seconds=0;},
  $:{global:{}}, console, JSON, Object, Array, Number, String, Math, Date, Error,
  RegExp, Boolean, parseFloat, parseInt, isNaN, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});

// Todos contam: inclusive nomes grid/trilha e tempos muito próximos.
let r = contexto.editarLerMarkersDetalhados("seq-A");
assert.ok(/^OK /.test(r), r);
let d = JSON.parse(r.replace(/^OK\s+/, ""));
assert.strictEqual(d.markers.length, 4);
assert.deepStrictEqual(d.markers.map(m => m.guid), ["g1","g2","g3","g4"]);
assert.deepStrictEqual(d.markers.map(m => m.cor), [0,1,4,0]);

// Drop promove o marcador SOB O PLAYHEAD: não cria outro, mantém GUID e aceita N.
r = contexto.editarPromoverMarkerDrop("seq-A");
d = JSON.parse(r.replace(/^OK\s+/, ""));
assert.strictEqual(d.guid, "g2"); assert.strictEqual(d.cor, 2);
assert.strictEqual(markers.length, 4); assert.strictEqual(markers[1].guid, "g2");
seq.playhead = 0.215;
r = contexto.editarPromoverMarkerDrop("seq-A");
d = JSON.parse(r.replace(/^OK\s+/, ""));
assert.strictEqual(d.totalDrops, 2);
assert.deepStrictEqual(markers.filter(m => m._cor === 2).map(m => m.guid), ["g2","g4"]);

// A6: alvos de uma régua 1/16 a 184,57 BPM. A aplicação move os MESMOS
// objetos; quantidade e ordem dos GUIDs ficam idênticas e nenhum tempo cola.
const antes = markers.map(m => m.guid);
const plano = markers.map((m, i) => ({guid:m.guid, de:m.start.seconds,
  para:[0.081269,0.162538,0.243807,0.325076][i]}));
r = contexto.editarQuantizarMarkers(JSON.stringify(plano), "seq-A");
assert.ok(/^OK /.test(r), r);
d = JSON.parse(r.replace(/^OK\s+/, ""));
assert.strictEqual(d.antes, 4); assert.strictEqual(d.depois, 4);
assert.deepStrictEqual(d.ordemAntes, antes); assert.deepStrictEqual(d.ordemDepois, antes);
assert.ok(d.temposDepois.every((t, i, a) => i === 0 || t > a[i - 1]));
assert.deepStrictEqual(markers.map(m => m.guid), antes);
console.log("OK");
"""


def test_host_promove_e_quantiza_sem_perder_marker_nem_ordem():
    r = subprocess.run(["node", "-e", HARNESS, str(EDITAR)], cwd=RAIZ,
                       capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout
