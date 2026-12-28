# -*- coding: utf-8 -*-
"""Regressão 17/08 (portado do legado na Fase 8 do PLANO-DE-CORRECAO): a alça do
FIM do recorte parecia travada. O arrasto tem que ser livre (sem snap no meio do
caminho), o snap na batida entra só no release (sufixo ":fim"), e alças
coincidentes decidem pelo lado do cursor.

Este é o teste que faltava para pegar o B5 ("marca a entrada mas não a saída do
recorte") calado. Original: legado-mac-funcional/brain/tests/test_som_recorte_js.py.

Adaptações da reforma:
  - `extension-video/` → `extension-vibe/`;
  - namespace JS `window.VIDEO` → `window.VIBE`.
Nada mais: as asserções SÃO a especificação da correção de 17/08.
"""

import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
WAVEFORM = RAIZ / "extension-vibe" / "js" / "v4" / "waveform.js"
GRADE = RAIZ / "extension-vibe" / "js" / "v4" / "grade.js"

HARNESS = r"""
const assert = require("assert");
const criados = [];
function el(tag) {
  const o = { tag, style: {}, classList: { add() {}, remove() {} }, handlers: {},
    addEventListener: function (n, f) { o.handlers[n] = f; },
    removeEventListener: function () {}, appendChild: function () {},
    getContext: function () { return null; },
    getBoundingClientRect: function () { return { left: 0, width: 400 }; },
    width: 400, height: 96, parentNode: null };
  criados.push(o); return o;
}
const docH = {};
global.document = { createElement: t => el(t),
  addEventListener: (n, f) => { docH[n] = f; },
  removeEventListener: n => { delete docH[n]; } };
global.window = {};
require(process.argv[1]);
const W = window.VIBE.waveform;
const wv = W.criar(el("div"), { durS: 206.47 });
const over = criados.filter(c => c.tag === "canvas")[1];
const X = t => t / 206.47 * 400;
const chamadas = [];
wv.aoMexerJanela((a, b, tipo) => chamadas.push({ a, b, tipo }));
wv.setJanela(0.26, 20.047);

// 1) arrasto do FIM segue o mouse pixel a pixel (sem travar)
over.handlers.mousedown({ clientX: X(20.047), preventDefault() {} });
docH.mousemove({ clientX: X(20.6) });
docH.mousemove({ clientX: X(31) });
assert.ok(chamadas.some(c => c.tipo === "janelaOut" && Math.abs(c.b - 20.6) < 1e-9),
  "o fim não seguiu o mouse no meio do arrasto");
assert.ok(chamadas.some(c => c.tipo === "janelaOut" && Math.abs(c.b - 31) < 1e-9));

// 2) soltar a alça emite o evento ":fim" (quem quer aplica snap no release)
docH.mouseup({});
const fim = chamadas[chamadas.length - 1];
assert.strictEqual(fim.tipo, "janelaOut:fim", "release sem sufixo :fim");

// 3) alças coincidentes: lado direito pega o FIM, esquerdo o INÍCIO
wv.setJanela(10, 10.001);
chamadas.length = 0;
over.handlers.mousedown({ clientX: X(10.001) + 3, preventDefault() {} });
docH.mousemove({ clientX: X(14) });
assert.strictEqual(chamadas[0].tipo, "janelaOut", "lado direito deve pegar o fim");
docH.mouseup({});
wv.setJanela(10, 10.001);
chamadas.length = 0;
over.handlers.mousedown({ clientX: X(10) - 3, preventDefault() {} });
docH.mousemove({ clientX: X(6) });
assert.strictEqual(chamadas[0].tipo, "janelaIn", "lado esquerdo deve pegar o início");
docH.mouseup({});
console.log("OK");
"""


def test_arrasto_do_fim_livre_com_snap_so_no_release():
    r = subprocess.run(["node", "-e", HARNESS, str(WAVEFORM)],
                       cwd=RAIZ, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout
    g = GRADE.read_text(encoding="utf-8")
    assert '":fim"' in g, "grade.js deve aplicar snap só no release"
    assert "soltou ? sessao.st.snapRecorte : false" in g
