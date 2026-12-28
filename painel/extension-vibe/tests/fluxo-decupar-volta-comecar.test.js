"use strict";
// Achado da Rodada 5 de testes de usuario (Livre, cenario 0): uma vez que
// nav.estacao vira "decupar" (irEstacao("decupar"), disparado por qualquer
// decupagem concluida -- fluxo.js/livre.js/takes.js), a aba Preparar fica
// PRESA nessa tela pra sempre -- nem reload do painel restaura nav.estacao
// (é persistido). "Resolver no Preparar" (VIBE.estacoes.decupar, ramo
// avisoSetup) so aparece quando o setup esta INCOMPLETO; com setup completo
// (o caso normal, logo apos qualquer decupagem bem-sucedida) nao existe
// NENHUM botao que leve de volta pro "comecar" -- o wizard "Comecar por uma
// pasta"/"Nova preparacao" (unica porta pra decupar um ARQUIVO NOVO num
// projeto ja configurado) fica inalcancavel pela UI.
//
// Reproduzido ao vivo no Premiere real (CDP 8099, testes codex.prproj):
// nav.estacao ficou "decupar" mesmo apos location.reload() do painel.
//
// Teste estrutural (regex sobre a fonte real), mesmo padrao de
// fluxo-decupagem-origem-projeto.test.js: fluxo.js e grande demais e cheio
// de dependencias (ponte, fila, briefing, portao, licenciamento...) pra
// instanciar inteiro em node.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var FLUXO = path.join(__dirname, "..", "js", "v4", "fluxo.js");
var fonte = fs.readFileSync(FLUXO, "utf8");

function corpoDaFuncao(nome) {
  var m = fonte.match(new RegExp("function " + nome + "\\([^)]*\\) \\{([\\s\\S]*?)\\n  \\}"));
  assert.ok(m, "função " + nome + " não encontrada em fluxo.js");
  return m[1];
}

test("a tela de decupar (setup completo) sempre oferece uma saida real de volta pro comecar", function () {
  var corpo = corpoDaFuncao("renderDecupar");
  assert.match(corpo, /irEstacao\(\s*["']comecar["']\s*\)/,
    "renderDecupar precisa de um link/botao real pra irEstacao(\"comecar\") -- " +
    "sem isso, uma vez que a estacao vira \"decupar\" (setup completo), o " +
    "usuario NUNCA mais alcanca \"Começar por uma pasta\"/\"Nova preparação\" " +
    "pela aba Preparar, nem apos reload (nav.estacao persiste em disco)");
});
