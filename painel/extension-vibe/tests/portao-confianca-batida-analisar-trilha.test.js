"use strict";
// CONTRATO (P04, unificação 2B): brain/editar/analisar_trilha.py agora emite
// SEMPRE `confianca_batida`/`batida_confiavel` (a régua única, a mesma do
// trilha_timeline.py). Com o motor dizendo o "sim" literal, o workaround do
// portão (aceitar análise SEM o campo só por ter um BPM positivo — vivia
// aqui desde a Rodada 3, quando o script ainda não emitia o veredito) saiu:
// análise sem o campo volta a ser recusada, porque hoje isso só acontece em
// shape antigo/quebrado, e confiar às cegas deixava passar qualquer número.
// O contrato rígido do trilha_timeline.py (true/false explícito pro
// quantizador de markers) continua protegido abaixo.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");
var carregarVibe = raiz.carregarVibe;

function carregarPortao() {
  return carregarVibe(["portao.js"], {});
}

// -------- shape real de analisar_trilha.py (grade por BPM, passo 1) --------
test("analisar_trilha.py com batida_confiavel=true e BPM bom passa no portão (shape novo, P04)", function () {
  var amb = carregarPortao();
  var analiseReal = { // shape do `--completa` pós-P04 (veredito explícito)
    bpm_bruto: 151.94, sugestao: 152, oitavas: [76, 152], fase_s: 0.325,
    pico_onset_s: 47.3, dur_s: 169.5, drop_s: 40.937,
    confianca_batida: 0.82, batida_confiavel: true,
    secoes: { pre_drop: [0.0, 40.937], drop: [40.937, 140.41], fade: [140.41, 169.505] },
    fills: [{ compasso: 38, t: 61.463, intensidade: 1.347 }]
  };
  var r = amb.VIBE.portao.confiancaBatida(analiseReal, false);
  assert.equal(r.ok, true,
    "com batida_confiavel=true e sugestao=152, o portão não pode recusar — motivo devolvido: " + r.motivo);
  assert.equal(r.bpm, 152);
});

test("análise SEM batida_confiavel (shape antigo, pré-P04) volta a ser recusada — o workaround saiu junto com o contrato real", function () {
  var amb = carregarPortao();
  var r = amb.VIBE.portao.confiancaBatida(
    { bpm_bruto: 128.73, sugestao: 129, oitavas: [64, 129], fase_s: 0.163, dur_s: 170.79 }, false);
  assert.equal(r.ok, false,
    "sem o veredito explícito do motor, um número de BPM sozinho não é confiança");
});

test("sem NENHUM bpm positivo (falha real de leitura), o portão continua recusando", function () {
  var amb = carregarPortao();
  var r1 = amb.VIBE.portao.confiancaBatida({}, false);
  assert.equal(r1.ok, false, "objeto vazio não pode virar confiante");
  var r2 = amb.VIBE.portao.confiancaBatida({ sugestao: 0, bpm_bruto: 0 }, false);
  assert.equal(r2.ok, false, "bpm 0 não pode virar confiante");
});

// -------- shape real de trilha_timeline.py (markers/quantizar — som.js) ----
// esse script SEMPRE calcula batida_confiavel como True/False explícito
// (linhas 247, 593 do .py) — o contrato antigo, mais rígido, tem que
// continuar valendo pra ele, senão o quantizador de markers perde o freio.
test("trilha_timeline.py com batida_confiavel=false EXPLÍCITO continua recusado (mesmo com bpm>0)", function () {
  var amb = carregarPortao();
  var r = amb.VIBE.portao.confiancaBatida(
    { bpm_sugerido: 120, confianca_batida: 0.2, batida_confiavel: false }, false);
  assert.equal(r.ok, false,
    "false EXPLÍCITO é o veredito real do analisador — não pode virar true só por ter um número de bpm");
});

test("trilha_timeline.py com batida_confiavel=true continua confiado (regressão)", function () {
  var amb = carregarPortao();
  var r = amb.VIBE.portao.confiancaBatida(
    { bpm_sugerido: 120, confianca_batida: 0.9, batida_confiavel: true }, false);
  assert.equal(r.ok, true, "motivo devolvido: " + r.motivo);
});

// -------- TAP / BPM digitado pelo editor (manual=true) — regressão --------
test("BPM escolhido pelo editor (TAP/digitado) continua passando direto, com ou sem batida_confiavel", function () {
  var amb = carregarPortao();
  var r = amb.VIBE.portao.confiancaBatida({ sugestao: 100 }, true);
  assert.equal(r.ok, true, "motivo devolvido: " + r.motivo);
  assert.equal(r.origem, "editor");
});
