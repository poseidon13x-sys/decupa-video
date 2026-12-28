# -*- coding: utf-8 -*-
"""Fatia 2 — contrato do módulo Som e da waveform única."""
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
SOM = V4 / "som.js"
PORTAO = V4 / "portao.js"
SOM_UI = V4 / "som-ui.js"
WAVEFORM = V4 / "waveform.js"
PREVIA = V4 / "previa.js"
NAV = V4 / "nav.js"
HTML = RAIZ / "extension-vibe" / "index4.html"


HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const contexto = {window:{VIBE:{}}, console, JSON, Object, Array, Number, String,
  Math, Date, Error, RegExp, Boolean, Promise, isFinite, setTimeout, clearTimeout};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), contexto, {filename:process.argv[2]});
const som = contexto.window.VIBE.som;

// 184,57 BPM: 1/16 = 60 / BPM / 4. Tempos apertados não podem cair no mesmo
// ponto; o plano mantém os GUIDs na mesma ordem.
const mapa = {musicas:[{bpm_sugerido:184.57,fase_s:0,confianca_batida:0.9,
  batida_confiavel:true,trechos:[{inicio:0,fim:2,fonte_in:0,fonte_out:2}]}]};
const markers = [0.101,0.139,0.177,0.215].map((t,i)=>({guid:"g"+i,t:t,cor:0}));
const plano = som.planejarQuantizacao(markers, mapa);
assert.strictEqual(plano.length, markers.length);
assert.strictEqual(JSON.stringify(plano.map(p=>p.guid)), JSON.stringify(markers.map(m=>m.guid)));
assert.ok(plano.every((p,i,a)=>i===0 || p.para > a[i-1].para));
assert.ok(plano.every(p=>Math.abs((p.para / (60/184.57/4)) -
  Math.round(p.para / (60/184.57/4))) < 1e-6));

// Sem confiança não fabrica grade.
const sem = {musicas:[{bpm_sugerido:112.35,fase_s:0,confianca_batida:0.1,
  batida_confiavel:false,trechos:[{inicio:0,fim:2,fonte_in:0,fonte_out:2}]}]};
assert.strictEqual(som.planejarQuantizacao(markers, sem).length, 0);
console.log("OK");
"""


HARNESS_REALISTA = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const contexto = {window:{VIBE:{}}, console, JSON, Object, Array, Number, String,
  Math, Date, Error, RegExp, Boolean, Promise, isFinite, setTimeout, clearTimeout};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), contexto, {filename:process.argv[2]});
const som = contexto.window.VIBE.som;

// A6b: markers como um editor os coloca — espalhados pelo loop, perto da
// batida, mas com 10–27 ms de erro humano. Nenhum par disputa o mesmo 1/16.
const bpm = 184.57, passo = 60 / bpm / 4, base = 0.024;
const ticks = [8, 25, 43, 62, 81, 100, 121];
const desviosMs = [18, -23, 11, -27, 20, -14, 25];
const markers = ticks.map((tick, i) => ({
  guid: "real-" + (i + 1), t: base + tick * passo + desviosMs[i] / 1000,
  cor: 0, ordem: i
}));
const mapa = {musicas:[{bpm_sugerido:bpm,fase_s:base,confianca_batida:0.9,
  batida_confiavel:true,janelas:[{inicio:0,fim:10.67,fonte_in:0,fonte_out:10.67}]}]};
const plano = som.planejarQuantizacao(markers, mapa);

assert.strictEqual(plano.length, 7);
assert.strictEqual(JSON.stringify(plano.map(p => p.guid)),
  JSON.stringify(markers.map(m => m.guid)));
assert.ok(markers.every((m, i, a) => i === 0 || m.t - a[i - 1].t > passo));
let porMaisProximo = 0, porDesempate = 0;
plano.forEach((p, i) => {
  const k = Math.round((markers[i].t - base) / passo);
  const teorica = base + k * passo;
  if (Math.abs(p.para - teorica) < 1e-9) { porMaisProximo++; }
  else { porDesempate++; }
  assert.ok(Math.abs(Math.abs((p.para - markers[i].t) * 1000) -
    Math.abs(desviosMs[i])) < 1e-6);
  assert.ok(Math.abs(p.para - teorica) < 1e-9);
});
assert.strictEqual(porMaisProximo, 7);
assert.strictEqual(porDesempate, 0);
console.log("OK A6b");
"""


def test_planejamento_1_16_preserva_quantidade_e_ordem_em_bpm_alto():
    r = subprocess.run(["node", "-e", HARNESS, str(PORTAO), str(SOM)], cwd=RAIZ,
                       capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout


def test_planejamento_1_16_realista_usa_tick_mais_proximo_sem_desempate():
    r = subprocess.run(["node", "-e", HARNESS_REALISTA, str(PORTAO), str(SOM)], cwd=RAIZ,
                       capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr
    assert "OK A6b" in r.stdout


def test_ui_tem_duas_portas_drop_por_playhead_e_confirmacao_unica():
    src = SOM_UI.read_text(encoding="utf-8")
    motor = SOM.read_text(encoding="utf-8")
    assert "Meus markers" in src
    assert "Grades da música" in src
    assert "Ler markers da timeline" in src
    assert "Sugerir cortes pela música" in src
    assert src.count("VIBE.som.adicionarSugestoes") == 1
    assert "Adicionar " in src and " sugestões" in src
    assert "Quantizar meus markers" in src
    assert "Régua fixa 1/16" in src
    assert "Playhead sobre o marker" in src
    assert "Marcar drop no playhead" in src
    assert "VIBE.som._musicaSob" in src
    assert "_musicaSob: _musicaSob" in motor
    assert "Drop promovido no playhead" in motor
    assert "marker(s)" not in src + motor
    assert "música(s)" not in src + motor
    assert 'plural(lista.length, "sugestão adicionada", "sugestões adicionadas")' in motor


def test_waveform_unica_aceita_envelope_e_sugestoes_da_timeline():
    src = WAVEFORM.read_text(encoding="utf-8")
    assert "setEnvelopeTimeline" in src
    assert "setSugestoes" in src
    assert "sugestao:" in src
    previa = PREVIA.read_text(encoding="utf-8")
    assert "setEnvelopeTimeline" in previa
    assert previa.count("VIBE.waveform.criar") >= 2


def test_som_novo_carrega_e_suas_portas_seguem_servidas_apos_o_cutover():
    """Cutover F6: o host de `som-ui.js` era a sub-aba Montar ▸ Som, que morreu.

    A tela em si fica ÓRFÃ (carregada, sem porta) — perda anunciada da fatia
    B1. O que NÃO pode regredir é o motor: as portas `VIBE.som.*` continuam
    servindo a etapa «4 · Música e batida» do Produzir, que é a substituta.
    """
    html = HTML.read_text(encoding="utf-8")
    assert "js/v4/som.js" in html and "js/v4/som-ui.js" in html
    assert html.index("js/v4/fluxo.js") < html.index("js/v4/som.js") < html.index("js/v4/nav.js")
    nav = NAV.read_text(encoding="utf-8")
    assert "VIBE.somUI" not in nav, "sem aba Montar não há host da tela Som no nav.js"
    musica = (RAIZ / "extension-vibe" / "js" / "v4" / "produzir-musica.js").read_text(encoding="utf-8")
    for porta in ("VIBE.som.assinar", "VIBE.som.dados", "VIBE.som.lerMeusCortes",
                  "VIBE.som.promoverDrop", "VIBE.som.sugerirMais",
                  "VIBE.som.abrirAnaliseAutomatica"):
        assert porta in musica, f"a etapa 4 perdeu a porta {porta}"
