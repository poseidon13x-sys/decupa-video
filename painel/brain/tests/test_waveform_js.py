# -*- coding: utf-8 -*-
"""waveform.js: piramide min/max e mapeamento tempo<->pixel (nucleo puro)."""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
WAVEFORM_JS = RAIZ / "extension-vibe" / "js" / "v4" / "waveform.js"

HARNESS = r"""
const assert = require("assert");
global.window = {};
global.document = { createElement: function () { return { getContext: function () { return null; }, style: {} }; }, addEventListener: function () {} };
require(process.argv[1]);
const W = window.VIBE.waveform;

// piramide: 8 amostras conhecidas, bucket 2 -> 4 pares min/max
const dados = new Float32Array([0.1, -0.2, 0.5, 0.4, -0.9, 0.0, 0.3, -0.1]);
const pir = W._piramide(dados, 2);   // niveis: bucket 2, 4, 8...
const n0 = pir.niveis[0];
assert.strictEqual(n0.bucket, 2);
assert.strictEqual(n0.min.length, 4);
assert(Math.abs(n0.min[0] - (-0.2)) < 1e-6 && Math.abs(n0.max[0] - 0.1) < 1e-6);
assert(Math.abs(n0.min[2] - (-0.9)) < 1e-6 && Math.abs(n0.max[2] - 0.0) < 1e-6);
const n1 = pir.niveis[1];
assert.strictEqual(n1.bucket, 4);
// bucket 1 do nivel 4 = amostras [-0.9, 0.0, 0.3, -0.1] -> min -0.9, max 0.3
assert(Math.abs(n1.min[1] - (-0.9)) < 1e-6 && Math.abs(n1.max[1] - 0.3) < 1e-6);

// rms por bucket no nivel 0: sqrt(media dos quadrados)
assert(Math.abs(n0.rms[0] - Math.sqrt((0.01 + 0.04) / 2)) < 1e-6);

// mapeamento tempo<->pixel: janela [10s,20s) em 100px
const vp = { t0: 10, t1: 20, px: 100 };
assert.strictEqual(W._tempoParaPx(15, vp), 50);
assert.strictEqual(W._pxParaTempo(50, vp), 15);
// zoom ancorado no cursor: fator 2 em px=50 mantem o tempo sob o cursor
const vp2 = W._zoom(vp, 2, 50, 30);   // 30 = dur total da musica
assert(Math.abs(W._pxParaTempo(50, vp2) - 15) < 1e-9);
assert(Math.abs((vp2.t1 - vp2.t0) - 5) < 1e-9);
// clamp: nunca sai de [0, dur]
const vp3 = W._zoom(vp, 0.01, 0, 30);
assert(vp3.t0 >= 0 && vp3.t1 <= 30);

// API pública do componente
assert.strictEqual(typeof W.criar, "function");
var host = { appendChild: function () {}, style: {}, addEventListener: function () {}, getBoundingClientRect: function () { return { width: 400, height: 90, left: 0 }; } };
var wv = W.criar(host, { durS: 30 });
["setPeaksDe","setEnvelopeTimeline","setSugestoes","setGrade","setDrops","setPrimeira","setPlayhead","aoArrastarPrimeira",
 "aoMexerDrop","aoClicar","zoomPara","destruir"].forEach(function (m) {
  assert.strictEqual(typeof wv[m], "function", "falta " + m);
});
// fail-soft: sem AudioContext no ambiente, setPeaksDe cai no modo plano SEM lançar
var chamouCb = false;
wv.setPeaksDe("C:/inexistente.mp3", function (ok) { chamouCb = true; assert.strictEqual(ok, false); });
assert.strictEqual(chamouCb, true, "cb do fail-soft precisa rodar");
assert.strictEqual(wv.setEnvelopeTimeline({passo_s:0.05,v:[0,0.4,1,0.2]}, 0.2), true);
wv.setSugestoes([{t:1.25,motivo:"acento"}]);
// setters/callbacks não lançam no ambiente sem canvas
wv.setGrade(120, 0.5); wv.setDrops([2.0]); wv.setPrimeira(0.5); wv.setPlayhead(1.0);
wv.aoArrastarPrimeira(function () {}); wv.aoMexerDrop(function () {}); wv.aoClicar(function () {});
wv.zoomPara(0, 10); wv.destruir();
// projeção de batidas é pura e exposta: bpm 120, fase 0.5, dur 4 → período 0.5s
var ticks = W._ticks(120, 0.5, 4.0);
assert(Math.abs(ticks[0] - 0.5) < 1e-9 && Math.abs(ticks[1] - 1.0) < 1e-9);
assert(ticks[ticks.length - 1] <= 4.0 + 1e-9);
// luzinha: batida mais próxima de t
assert(Math.abs(W._batidaMaisProxima(1.02, 120, 0.5) - 1.0) < 1e-9);
console.log("OK");
"""


HARNESS_CONFERENCIA = r"""
const assert = require("assert");
global.window = {};
var docH = {};
var els = [];
global.document = {
  createElement: function (tag) {
    var h = {};
    var e = { tag: tag, style: {}, handlers: h,
      getContext: function () { return null; },
      addEventListener: function (n, f) { h[n] = f; },
      getBoundingClientRect: function () { return { left: 0, width: 400 }; },
      appendChild: function () {} };
    els.push(e);
    return e;
  },
  addEventListener: function (n, f) { docH[n] = f; },
  removeEventListener: function (n) { delete docH[n]; }
};
require(process.argv[1]);
const W = window.VIBE.waveform;
var host = { appendChild: function () {}, style: {}, addEventListener: function () {},
             getBoundingClientRect: function () { return { width: 400, height: 90, left: 0 }; } };

// modo conferência: luzinha pisca por CORTE previsto, não por batida
var wv = W.criar(host, { durS: 10, somenteLeitura: true, luzinha: "cortes" });
wv.setCortes([{ t: 1, tipo: "corte" }, { t: 2, tipo: "rajada" }, { t: 3, tipo: "efeito" }]);
assert.strictEqual(wv._testeCortes().length, 3);
var piscadas = [];
wv._testePiscar = function (forte) { piscadas.push(forte); };
wv.setPlayhead(0.5); wv.setPlayhead(1.1); wv.setPlayhead(2.2);
assert.strictEqual(piscadas.length, 2, "cruzou o corte de 1s e a rajada de 2s");
assert.strictEqual(piscadas[0], false);   // corte comum = pisca normal
assert.strictEqual(piscadas[1], true);    // rajada = pisca forte
wv.setPlayhead(0.2);                      // seek pra trás só reposiciona
assert.strictEqual(piscadas.length, 2);
wv.setPlayhead(3.5);                      // seguiu de novo: pisca no último cruzado
assert.strictEqual(piscadas.length, 3);
assert.strictEqual(piscadas[2], true);    // efeito também é forte

// somenteLeitura: arrastar a linha da 1ª batida NÃO edita (vira pan)
var mexeu = false;
wv.setPrimeira(5);                        // x=200 na janela 0..10s de 400px
wv.aoArrastarPrimeira(function () { mexeu = true; });
var over = els.filter(function (e) { return e.handlers.mousedown; }).pop();
over.handlers.mousedown({ clientX: 200, preventDefault: function () {} });
docH.mousemove({ clientX: 220 });
docH.mouseup({ clientX: 220 });
assert.strictEqual(mexeu, false, "somenteLeitura não deixa arrastar a 1ª batida");
// ...mas o clique (sem arrastar) continua sendo seek
var clicou = null;
wv.aoClicar(function (t) { clicou = t; });
over.handlers.mousedown({ clientX: 100, preventDefault: function () {} });
docH.mouseup({ clientX: 100 });
assert(clicou != null && Math.abs(clicou - 2.5) < 1e-6, "clique = seek: " + clicou);

// contraprova: sem somenteLeitura o mesmo arrasto move a 1ª batida (assistente intocado)
var wv2 = W.criar(host, { durS: 10 });
wv2.setPrimeira(5);
var mexeu2 = false;
wv2.aoArrastarPrimeira(function () { mexeu2 = true; });
var over2 = els.filter(function (e) { return e.handlers.mousedown; }).pop();
over2.handlers.mousedown({ clientX: 200, preventDefault: function () {} });
docH.mousemove({ clientX: 220 });
docH.mouseup({ clientX: 220 });
assert.strictEqual(mexeu2, true, "sem somenteLeitura o arrasto continua editando");
console.log("OK");
"""


def _rodar(harness=HARNESS):
    r = subprocess.run(["node", "-e", harness, str(WAVEFORM_JS)],
                       capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout


def test_piramide_minmax_rms_e_mapeamento_zoom():
    _rodar()


def test_modo_conferencia_somente_leitura_e_luzinha_por_corte():
    _rodar(HARNESS_CONFERENCIA)


def test_cores_da_onda_azul_acinzentada_sobre_grafite():
    # mockup-contrato v2 (17/jul). Dono, verbatim: "antes eram tons de laranja
    # tanto pro fundo quanto pra waveform... esse era o principal problema" —
    # onda azul-acinzentada sobre grafite; laranja fica SÓ na batida/luzinha.
    src = WAVEFORM_JS.read_text(encoding="utf-8")
    assert 'pico: "#93a4b8"' in src
    assert 'rms: "#5a6a7d"' in src
    assert 'fundo: "#16161c"' in src        # grafite mantém
    assert 'batida: "#ffb163"' in src       # laranja só aqui (e na luzinha)
    assert 'primeira: "#4dd2ff"' in src     # 1ª batida azul vivo fica
    assert 'drop: "#ff4d4d"' in src         # drop vermelho fica
    assert "#e8730c" not in src             # laranja antigo do pico morreu
    assert "#a04f08" not in src             # laranja antigo do rms morreu
    # ticks de batida DISCRETOS (mockup: opacity .16) — senão 194 marcadores
    # viram parede laranja e a queixa do dono volta
    assert "globalAlpha = 0.16" in src
    assert "globalAlpha = 1" in src
