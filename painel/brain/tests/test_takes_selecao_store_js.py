# -*- coding: utf-8 -*-
"""Store compartilhado da selecao de takes (calibrador em Ajustes, 24/jul)."""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
MOD = RAIZ / "extension-vibe" / "js" / "v4" / "takes-selecao.js"

HARNESS = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
const VIBE = {}; const window = { VIBE: VIBE }; window.window = window; globalThis.window = window;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});
const S = VIBE.takesSelecao;
// vazio no boot
assert.deepStrictEqual(S.ler().takes, []);
assert.strictEqual(S.ler().pronto, false);
// a aba Takes publica os takes resolvidos + o projeto dono
S.publicar([{ src: "C0001", origem: "movimento", spriteAbs: "file:///s.png" }], "proj-A");
const a = S.ler();
assert.strictEqual(a.takes.length, 1);
assert.strictEqual(a.pronto, true);
assert.strictEqual(a.projetoId, "proj-A");
// leitura de OUTRO projeto nao enxerga a publicacao (guarda de dono)
assert.deepStrictEqual(S.lerDoProjeto("proj-B").takes, []);
assert.strictEqual(S.lerDoProjeto("proj-A").takes.length, 1);
// limpar zera
S.limpar();
assert.deepStrictEqual(S.ler().takes, []);
assert.strictEqual(S.ler().pronto, false);
// assinantes sao avisados a cada publicacao
let avisos = 0; S.assinar(function () { avisos++; });
S.publicar([{ src: "C0002" }], "proj-A"); S.limpar();
assert.strictEqual(avisos, 2);
console.log("OK");
"""


def test_store_selecao():
    out = subprocess.run(["node", "-e", HARNESS, str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr
    assert "OK" in out.stdout


def test_takes_publica_selecao():
    takes = (RAIZ / "extension-vibe" / "js" / "v4" / "takes.js").read_text(encoding="utf-8")
    assert "takesSelecao" in takes
    assert "publicar" in takes.split("takesSelecao")[1][:400]
