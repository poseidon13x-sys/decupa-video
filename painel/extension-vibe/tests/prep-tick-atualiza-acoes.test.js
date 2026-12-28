"use strict";
// Bug achado na Rodada 1 de testes de usuário (17/ago): disparei um backup real
// (cartão simulado, 3 arquivos) e o painel ficou preso mostrando "A preparação
// não está em execução no momento." + botão "Retomar" enquanto a cópia estava
// ATIVA de verdade (pid vivo, heartbeat fresco a cada tick, .part crescendo em
// disco — confirmado por fora via PowerShell). Causa: prepAcompanhar() lê o
// plano fresco do disco a cada 3s (tick), mas só repinta o TEXTO de progresso
// (pintarPrepProgresso); a seção Cancelar/Retomar (que depende de
// ponte.corrente.viva(plano)) só é montada UMA VEZ, no render inicial de
// renderPreparacao — se a primeira leitura pegou o plano antes do processo
// escrever o primeiro heartbeat (corrida normal logo após "Disparar"), o
// botão "Retomar" fica preso pra sempre, mesmo com heartbeat fresco nas
// leituras seguintes. Mesmo padrão de teste estrutural (regex sobre a fonte
// real) de fluxo-decupagem-origem-projeto.test.js — fluxo.js é grande demais
// e cheio de dependências pra instanciar inteiro em node.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var FLUXO = path.join(__dirname, "..", "js", "v4", "fluxo.js");
var fonte = fs.readFileSync(FLUXO, "utf8");

function corpoFuncao(nomeFuncao, aPartirDe) {
  var origem = typeof aPartirDe === "number" ? aPartirDe : 0;
  var idx = fonte.indexOf(nomeFuncao, origem);
  assert.ok(idx >= 0, "função " + nomeFuncao + " não encontrada em fluxo.js (a partir de " + origem + ")");
  var abre = fonte.indexOf("{", idx);
  var prof = 1, i = abre + 1;
  while (prof > 0 && i < fonte.length) {
    if (fonte[i] === "{") { prof++; }
    else if (fonte[i] === "}") { prof--; }
    i++;
  }
  return { corpo: fonte.slice(abre, i), fimIdx: i };
}

test("prepAcompanhar expõe pintarPrepAcoes (repintura do bloco Cancelar/Retomar)", function () {
  assert.match(fonte, /function pintarPrepAcoes\s*\(/,
    "precisa existir uma função dedicada pra (re)montar Cancelar/Retomar a partir de um plano fresco — " +
    "sem isso o bloco só é montado uma vez, no render inicial.");
});

test("tick() de prepAcompanhar repinta Cancelar/Retomar a cada leitura fresca, não só o texto de progresso", function () {
  var prep = corpoFuncao("function prepAcompanhar");
  var tick = corpoFuncao("function tick", fonte.indexOf("function prepAcompanhar"));
  // a corrida real: tick() já chama pintarPrepProgresso(hostAtual, atual) no
  // ramo "não terminou" — o bug é esse ramo NUNCA reavaliar viva()/Retomar.
  assert.match(tick.corpo, /pintarPrepProgresso\(/, "sanity: tick ainda deve repintar o progresso");
  assert.match(tick.corpo, /pintarPrepAcoes\(/,
    "tick() precisa repintar também as ações (Cancelar/Retomar) com o plano fresco lido do disco — " +
    "senão 'Retomar' fica preso no snapshot da primeira leitura mesmo com heartbeat vivo depois.");
});

test("o bloco 'em andamento' de renderPreparacao usa pintarPrepAcoes (não duplica a lógica de viva inline)", function () {
  var idx = fonte.indexOf("Preparação em andamento");
  assert.ok(idx >= 0, "marcador do card 'Preparação em andamento' não encontrado");
  var trecho = fonte.slice(idx, idx + 1200);
  assert.match(trecho, /pintarPrepAcoes\(/,
    "o render inicial precisa chamar a mesma função que o tick chama, senão as duas cópias da lógica " +
    "de Cancelar/Retomar divergem com o tempo.");
});
