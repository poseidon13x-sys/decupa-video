"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var H = require("./_carregar-vibe");

// A UI agora mora no mesmo IIFE do runtime. Estes contratos preservam os 18
// comportamentos da fonte congelada sem duplicar a lógica em um módulo de teste.
var mainJs = fs.readFileSync(path.join(H.V4, "gen.js"), "utf8");

function corpoDaFuncao(nome) {
  var m = mainJs.match(new RegExp("function " + nome + "\\([^)]*\\) \\{([\\s\\S]*?)\\n  \\}"));
  assert.ok(m, "função " + nome + " não encontrada em gen.js");
  return m[1];
}

test("trocar modelo ou duração não apaga o prompt digitado", function () {
  assert.doesNotMatch(corpoDaFuncao("aoMudarModeloVideo"), /limparSlot|rascunho:\s*""/);
  assert.doesNotMatch(corpoDaFuncao("aoMudarDuracao"), /limparSlot|rascunho:\s*""/);
});

test("capturar frames novos preserva o texto e revincula o prompt aos takes atuais", function () {
  var corte = corpoDaFuncao("pegarCorte");
  var um = corpoDaFuncao("pegarUm");
  assert.doesNotMatch(corte, /invalidarPrompt/);
  assert.doesNotMatch(um, /invalidarPrompt/);
  assert.match(corte, /revincularPrompt/);
  assert.match(um, /revincularPrompt/);
});

test("gerar aceita prompt herdado — a caixa de texto é a fonte da verdade", function () {
  var gerar = corpoDaFuncao("gerar");
  assert.doesNotMatch(gerar, /contextKey !== chaveContextoAtual/);
  assert.doesNotMatch(gerar, /pertence a outros frames|outra configura[cç][aã]o/);
});

test("gerações anteriores reabrem no editor sem disparar geração nova", function () {
  assert.match(mainJs, /Reabrir no editor/);
  var historico = corpoDaFuncao("renderHistorico");
  assert.match(historico, /reabrirNoEditor/);
  assert.match(historico, /stopPropagation/);
  var reabrir = corpoDaFuncao("reabrirNoEditor");
  assert.match(reabrir, /runtime\.reabrir/);
  assert.doesNotMatch(reabrir, /runtime\.gerar/);
});

test("inserir funciona mais de uma vez — botão nunca morre desabilitado", function () {
  var previa = corpoDaFuncao("abrirPrevia");
  assert.doesNotMatch(previa, /disabled\s*=\s*job\.status\s*===\s*["']inserted["']/);
  assert.match(mainJs, /Inserir de novo/);
  assert.match(previa, /inserirJob/);
  assert.match(corpoDaFuncao("inserirJob"), /runtime\.inserir/);
});

test("job guarda as legendas dos takes pra reabertura fiel", function () {
  assert.match(corpoDaFuncao("gerar"), /legendaIn/);
  assert.match(corpoDaFuncao("carregarJobNoEditor"), /legendaIn/);
});

test("rascunho do prompt sobrevive ao fechar e reabrir o painel", function () {
  assert.match(corpoDaFuncao("salvarAjustes"), /rascunho|patch/);
  assert.match(corpoDaFuncao("hidratarAjustes"), /rascunho/);
});

test("capturas em andamento travam os três botões de captura", function () {
  var travar = corpoDaFuncao("travarCaptura");
  assert.match(travar, /btnIn/);
  assert.match(travar, /btnOut/);
  assert.match(travar, /btnCorte/);
  assert.match(travar, /disabled/);
});

test("GERAR comunica que está enviando o pedido", function () {
  assert.match(corpoDaFuncao("travarGeracao"), /enviando/i);
});

test("cards do histórico mostram modelo, duração e idade; descartadas esmaecem", function () {
  var historico = corpoDaFuncao("renderHistorico");
  assert.match(historico, /idadeCurta/);
  assert.match(historico, /descartada/);
  assert.match(mainJs, /\.gen-job\.descartada/);
});

test("polling não fica em loop eterno sem cliente configurado", function () {
  assert.match(corpoDaFuncao("pollJob"), /if \(!ctx\.cliente/);
});

test("textarea do prompt cresce com o conteúdo", function () {
  assert.match(mainJs, /ajustarAlturaPrompt/);
  assert.match(corpoDaFuncao("definirTextoPrompt"), /ajustarAlturaPrompt/);
});

test("gerar aceita img2vid além de transição", function () {
  var gerar = corpoDaFuncao("gerar");
  assert.match(gerar, /img2vid/);
  assert.doesNotMatch(gerar, /derivarModo\(estado\) !== ["']transicao["']\) return/);
});

test("gerar só envia os frames dos slots preenchidos", function () {
  var gerar = corpoDaFuncao("gerar");
  assert.match(gerar, /estado\.slotIn \?/);
  assert.match(gerar, /estado\.slotOut \?/);
});

test("GERAR habilita no modo img2vid e o ponto de inserção vem de centroInsercao", function () {
  assert.match(corpoDaFuncao("render"), /img2vid/);
  assert.match(corpoDaFuncao("gerar"), /centroInsercao/);
});

test("dropdown de modelos refiltra quando o modo muda (first_frame só, etc.)", function () {
  assert.match(mainJs, /function preencherModelosVideo/);
  assert.match(corpoDaFuncao("preencherModelosVideo"), /framesExigidos|suportaFrames/);
  assert.match(corpoDaFuncao("render"), /preencherModelosVideo/);
});

test("reabrir job de um frame só não inventa o slot vazio", function () {
  var carregar = corpoDaFuncao("carregarJobNoEditor");
  assert.match(carregar, /job\.pngIn \?/);
  assert.match(carregar, /job\.pngOut \?/);
});

test("card do histórico usa o frame que existir como thumb", function () {
  assert.match(corpoDaFuncao("renderHistorico"), /pngIn[\s\S]*?pngOut|pngOut[\s\S]*?pngIn/);
});
