# -*- coding: utf-8 -*-
"""Quantização com VÁRIAS músicas — parcial e por-janela (spec 2026-08-06)."""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"

HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const contexto = {window:{VIBE:{}}, console, JSON, Object, Array, Number, String,
  Math, Date, Error, RegExp, Boolean, Promise, isFinite, setTimeout, clearTimeout};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), contexto, {filename:process.argv[2]});
const som = contexto.window.VIBE.som;

// timeline real do caso "evento": 2 músicas, BPMs diferentes, e um trecho
// ambiente sem batida confiável no meio.
const mapa = {musicas: [
  {nome: "DROP.MP3", bpm_sugerido: 140, fase_s: 0.0, confianca_batida: 0.9,
   batida_confiavel: true, janelas: [{inicio: 0, fim: 60, fonte_in: 0, fonte_out: 60}]},
  {nome: "EMBER.WAV", bpm_sugerido: 100, fase_s: 0.2, confianca_batida: 0.12,
   batida_confiavel: false, janelas: [{inicio: 60, fim: 120, fonte_in: 0, fonte_out: 60}]},
  {nome: "FINAL.WAV", bpm_sugerido: 92, fase_s: 0.0, confianca_batida: 0.8,
   batida_confiavel: true, janelas: [{inicio: 120, fim: 180, fonte_in: 0, fonte_out: 60}]}]};
const markers = [
  {guid: "a", t: 10.03, cor: 0},   // DROP.MP3 -> ajusta na grade de 140
  {guid: "b", t: 70.00, cor: 0},   // EMBER    -> sem batida confiável: fica
  {guid: "c", t: 130.04, cor: 0},  // FINAL    -> ajusta na grade de 92
  {guid: "d", t: 200.00, cor: 0}]; // depois de tudo -> fora de qualquer música
const det = som.detalharQuantizacao(markers, mapa);
assert.strictEqual(det.valido, true);
assert.strictEqual(det.plano.length, 2);
assert.deepStrictEqual(det.plano.map(p => p.guid), ["a", "c"]);
// cada um na régua da SUA música
const passo140 = 60/140/4, passo92 = 60/92/4;
assert.ok(Math.abs(det.plano[0].para/passo140 - Math.round(det.plano[0].para/passo140)) < 1e-6);
assert.ok(Math.abs((det.plano[1].para-120-0)/passo92 - Math.round((det.plano[1].para-120)/passo92)) < 1e-6);
// os que ficam são reportados com a música/motivo
assert.strictEqual(det.semBatida.length, 2);
assert.strictEqual(det.semBatida[0].guid, "b");
assert.ok(/EMBER/.test(det.semBatida[0].motivo));
assert.strictEqual(det.semBatida[1].guid, "d");
assert.ok(/fora de qualquer música/.test(det.semBatida[1].motivo));

// NENHUM com batida -> plano vazio, valido falso (compat com o caso "sem confiança")
const soAmbiente = {musicas: [mapa.musicas[1]]};
const det2 = som.detalharQuantizacao([{guid:"x", t: 70, cor: 0}], soAmbiente);
assert.strictEqual(det2.valido, false);
assert.strictEqual(det2.plano.length, 0);
assert.strictEqual(det2.semBatida.length, 1);

// sobreposição de janelas: vence a de maior confiança (comportamento atual preservado)
const sobre = {musicas: [
  {nome:"A", bpm_sugerido: 120, fase_s: 0, confianca_batida: 0.5, batida_confiavel: true,
   janelas: [{inicio: 0, fim: 10, fonte_in: 0, fonte_out: 10}]},
  {nome:"B", bpm_sugerido: 150, fase_s: 0, confianca_batida: 0.9, batida_confiavel: true,
   janelas: [{inicio: 0, fim: 10, fonte_in: 0, fonte_out: 10}]}]};
const det3 = som.detalharQuantizacao([{guid:"s", t: 5.01, cor: 0}], sobre);
const passo150 = 60/150/4;
assert.ok(Math.abs(det3.plano[0].para/passo150 - Math.round(det3.plano[0].para/passo150)) < 1e-6);
console.log("OK");
"""


def test_quantizacao_parcial_multi_musica():
    r = subprocess.run(["node", "-e", HARNESS, str(V4 / "portao.js"), str(V4 / "som.js")],
                       cwd=RAIZ, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout
