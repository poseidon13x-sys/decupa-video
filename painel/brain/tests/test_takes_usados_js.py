# -*- coding: utf-8 -*-
"""Casamento take x clipe da sequência ativa (filtro 'usados', 24/jul)."""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
MOD = RAIZ / "extension-vibe" / "js" / "v4" / "takes-usados.js"

HARNESS = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
const VIBE = {}; const window = { VIBE: VIBE }; window.window = window; globalThis.window = window;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});
const U = VIBE.takesUsados;
const dump = { seq: { sequenceID: "seq-1", fps: 29.97 }, video: [
  { path: "F:\\CLIENTE\\C0001.MP4", inPoint: { seconds: 10.0 }, start: { seconds: 0 }, end: { seconds: 4 } },
  { path: "F:/CLIENTE/C0002.MP4", inPoint: { seconds: 5.0 }, start: { seconds: 4 }, end: { seconds: 6 }, desabilitado: true },
  { path: "F:/CLIENTE/C0003.MP4", inPoint: { seconds: 21.0 }, start: { seconds: 6 }, end: { seconds: 9 } }
]};
const idx = U.indexarDump(dump);
assert.strictEqual(idx.seqId, "seq-1");
// caso 1: take inteiro colocado pelo Montar (in idêntico, tolerância 1.1/fps)
assert.ok(U.usado({ origAbs: "f:/cliente/C0001.mp4", in: 10.02, out: 14, eventoFps: 29.97 }, idx));
// caso 2: clipe desabilitado NÃO conta
assert.ok(!U.usado({ origAbs: "F:/CLIENTE/C0002.MP4", in: 5.0, out: 9, eventoFps: 29.97 }, idx));
// caso 3: take aparado na mão — clipe [21,24) dentro do take [20,30) = usado (overlap >= 50%)
assert.ok(U.usado({ origAbs: "F:/CLIENTE/C0003.MP4", in: 20.0, out: 30.0, eventoFps: 29.97 }, idx));
// caso 4: arquivo igual, região distinta = NÃO usado
assert.ok(!U.usado({ origAbs: "F:/CLIENTE/C0003.MP4", in: 40.0, out: 50.0, eventoFps: 29.97 }, idx));
// caso 5: arquivo diferente = NÃO usado
assert.ok(!U.usado({ origAbs: "F:/CLIENTE/C9999.MP4", in: 10.0, out: 14.0, eventoFps: 29.97 }, idx));
console.log("OK");
"""


def test_takes_usados():
    out = subprocess.run(["node", "-e", HARNESS, "--", str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    assert "OK" in out.stdout
