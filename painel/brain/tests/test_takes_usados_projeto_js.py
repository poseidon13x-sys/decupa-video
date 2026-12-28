# -*- coding: utf-8 -*-
"""Usados no projeto todo: nivel 'seq' (ativa) x 'projeto' (outra sequencia)."""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
MOD = RAIZ / "extension-vibe" / "js" / "v4" / "takes-usados.js"

HARNESS = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
const VIBE = {}; const window = { VIBE: VIBE }; window.window = window; globalThis.window = window;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});
const U = VIBE.takesUsados;
const dumpProj = { ativaId: "seq-A", seqs: [
  { seq: { sequenceID: "seq-A", nome: "video 1", fps: 29.97 }, video: [
    { path: "F:/CLIENTE/C0001.MP4", inPoint: { seconds: 10.0 }, start: { seconds: 0 }, end: { seconds: 4 } } ] },
  { seq: { sequenceID: "seq-B", nome: "video 2", fps: 29.97 }, video: [
    { path: "F:/CLIENTE/C0002.MP4", inPoint: { seconds: 5.0 }, start: { seconds: 0 }, end: { seconds: 2 } } ] }
]};
const idx = U.indexarDumpProjeto(dumpProj);
assert.strictEqual(idx.ativaId, "seq-A");
// take na sequencia ATIVA -> nivel "seq"
const n1 = U.usadoNivel({ origAbs: "f:/cliente/C0001.mp4", in: 10.0, out: 14, eventoFps: 29.97 }, idx);
assert.strictEqual(n1.nivel, "seq");
assert.deepStrictEqual(n1.seqs, ["video 1"]);
// take so em OUTRA sequencia -> nivel "projeto"
const n2 = U.usadoNivel({ origAbs: "F:/CLIENTE/C0002.MP4", in: 5.0, out: 7, eventoFps: 29.97 }, idx);
assert.strictEqual(n2.nivel, "projeto");
assert.deepStrictEqual(n2.seqs, ["video 2"]);
// take nao usado -> null
assert.strictEqual(U.usadoNivel({ origAbs: "F:/CLIENTE/C9999.MP4", in: 1, out: 2, eventoFps: 29.97 }, idx), null);
// compat: indexarDump/usado da sequencia ativa continuam existindo e funcionando
const idx1 = U.indexarDump({ seq: { sequenceID: "s", fps: 29.97 }, video: [
  { path: "F:/CLIENTE/C0001.MP4", inPoint: { seconds: 10.0 }, start: { seconds: 0 }, end: { seconds: 4 } } ] });
assert.ok(U.usado({ origAbs: "F:/CLIENTE/C0001.MP4", in: 10.0, out: 14, eventoFps: 29.97 }, idx1));
console.log("OK");
"""

def test_usados_multi_sequencia():
    out = subprocess.run(["node", "-e", HARNESS, str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr
    assert "OK" in out.stdout


def test_ui_dois_selos_e_escopo():
    takes = (RAIZ / "extension-vibe" / "js" / "v4" / "takes.js").read_text(encoding="utf-8")
    assert "Usado nessa sequência" in takes      # selo do nivel seq (ativa)
    assert "Usado em outra sequência" in takes   # selo do nivel projeto
    assert "usadosEscopo" in takes           # persistido no snapshot
    assert "editarDumpProjeto" in takes      # leitura unica multi-sequencia
    assert "usadoNivel" in takes
    assert "Ocultar marcas de uso" in takes
    assert "Mostrar marcas de uso" in takes
    assert "V.usadosVisiveis && t._usado" in takes
