"use strict";
// Fase 1 da Direção 1 (porta única de decupagem, 2026-08-16): a largada (origem
// "projeto") precisa de uma porta pra dentro do caminho já existente
// decuparFluxo/decuparFluxoSegue, que é privado dentro do IIFE de fluxo.js.
// Em vez de duplicar a lógica em largada-ui.js, fluxo.js expõe
// VIBE.fluxoDecupagem { temOrigemBin, dispararOrigemProjeto } — o mesmo padrão
// já usado por VIBE.fluxoBriefing/VIBE.fluxoFala/etc. Testes estruturais
// (regex sobre a fonte real) porque fluxo.js é grande demais e cheio de
// dependências (ponte, fila, briefing, portao, licenciamento...) pra
// instanciar inteiro em node — mesmo padrão de gen-ui-fluxo.test.js.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var FLUXO = path.join(__dirname, "..", "js", "v4", "fluxo.js");
var fonte = fs.readFileSync(FLUXO, "utf8");

function corpoAtribuicao(nome) {
  var escapado = nome.replace(/[.[\]]/g, "\\$&");
  var re = new RegExp(escapado + "\\s*=\\s*function[^{]*\\{([\\s\\S]*?)\\n  \\};", "m");
  var m = fonte.match(re);
  assert.ok(m, "atribuição " + nome + " não encontrada em fluxo.js");
  return m[1];
}

test("VIBE.fluxoDecupagem expõe temOrigemBin e dispararOrigemProjeto pro resto do painel", function () {
  assert.match(fonte, /VIBE\.fluxoDecupagem\s*=\s*\{/);
  var bloco = fonte.slice(fonte.indexOf("VIBE.fluxoDecupagem"));
  bloco = bloco.slice(0, bloco.indexOf("\n\n") > 0 ? bloco.indexOf("\n\n") : 400);
  assert.match(bloco, /temOrigemBin\s*:/);
  assert.match(bloco, /dispararOrigemProjeto\s*:/);
});

test("dispararOrigemProjeto navega até a estação decupar (mesmo mecanismo de irEstacao)", function () {
  var idx = fonte.indexOf("dispararOrigemProjeto");
  assert.ok(idx >= 0);
  var trecho = fonte.slice(idx, idx + 400);
  assert.match(trecho, /irEstacao\(\s*["']decupar["']\s*\)/,
    "precisa reusar irEstacao(\"decupar\") — o mesmo caminho de navegação já usado por fluxoBriefing.marcarFalas");
});

test("estacoes.decupar consome o disparo automático da largada e chama decuparFluxo em vez de renderDecupar", function () {
  var corpo = corpoAtribuicao("VIBE.estacoes.decupar");
  assert.match(corpo, /decuparFluxo\(\s*host\s*,/,
    "quando a largada dispara direto (origem projeto), a estação decupar tem que pular renderDecupar e ir direto pro decuparFluxo");
});

test("temOrigemBin reflete a mesma verdade de setupAtual().origem.binNodeId (sem duplicar a checagem)", function () {
  var idx = fonte.indexOf("temOrigemBin");
  var trecho = fonte.slice(idx, idx + 300);
  assert.match(trecho, /setupAtual\(\)/, "temOrigemBin precisa reusar setupAtual(), não reimplementar a leitura da memória");
  assert.match(trecho, /binNodeId/);
});
