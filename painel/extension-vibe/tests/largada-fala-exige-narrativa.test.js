"use strict";
// Bug achado na Rodada 1 de testes de usuário (17/ago): disparei "Decupar
// fala" pela porta única (Preparar > Começar, cartão/pasta) numa máquina sem
// o componente remoto Narrativa instalado. O painel deixou marcar e disparar
// numa boa, rodou o lote inteiro (cópia, import, sequência) e só no FIM do
// relatório contou "Fala: falhou — componente de fala não instalado nesta
// máquina" — sem avisar antes, sem oferecer instalar. A estação manual de
// decupar (fluxo.js:rodarDecupagem) já tem essa checagem
// (VIBE.componentesRemotos.exigirNarrativa(), fluxo.js:5040) e mostra o CTA
// de Ajustes em vez de deixar rodar — a porta única (largada.js/corrente.py)
// nunca ganhou o mesmo gate. Fix: L.validar() bloqueia o disparo ANTES de
// gastar tempo com backup/proxies quando fala está marcada e o form diz que
// a Narrativa não está disponível (largada-ui.js:dados() lê
// VIBE.componentesRemotos.narrativaDisponivel() pra preencher o campo — o
// mesmo padrão já usado por temProxiesProntos/e.movimento).
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var LARGADA = path.join(__dirname, "..", "js", "v4", "largada.js");

function carregarLargada() {
  var contexto = {
    window: {}, console: console,
    Promise: Promise, JSON: JSON, Object: Object, Array: Array, Number: Number,
    String: String, Boolean: Boolean, Math: Math, Date: Date, Error: Error,
    RegExp: RegExp, isNaN: isNaN, parseInt: parseInt, parseFloat: parseFloat
  };
  contexto.window.window = contexto.window;
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(LARGADA, "utf8"), contexto, { filename: LARGADA });
  return contexto.window.VIBE.largada;
}

function formBase(extra) {
  var base = {
    modo: "pasta", origem: "F:/corpus", destino: "",
    selecionados: 1, nomeLote: "FALA-TESTE", nomesEmUso: [],
    etapas: { backup: false, proxies: false, movimento: false, fala: true },
    falaModo: "todos", falaSelecionados: 0
  };
  for (var k in (extra || {})) { base[k] = extra[k]; }
  return base;
}

test("disparar com fala marcada e Narrativa indisponível é bloqueado com mensagem clara (não silenciosa)", function () {
  var L = carregarLargada();
  var faltas = L.validar(formBase({ narrativaDisponivel: false }));
  assert.ok(faltas.length > 0, "validar() deveria recusar o disparo");
  var achou = faltas.some(function (f) { return /[Nn]arrativa/.test(f); });
  assert.ok(achou, "a mensagem de recusa precisa citar a Narrativa (componente de fala), não um erro genérico. Faltas: " + JSON.stringify(faltas));
});

test("disparar com fala marcada e Narrativa disponível passa (sem falso positivo)", function () {
  var L = carregarLargada();
  var faltas = L.validar(formBase({ narrativaDisponivel: true }));
  assert.equal(faltas.length, 0, "não deveria haver pendências: " + JSON.stringify(faltas));
});

test("quando o form não informa narrativaDisponivel (caller antigo), o gate não bloqueia sozinho (compatibilidade)", function () {
  var L = carregarLargada();
  var faltas = L.validar(formBase({}));
  var achou = faltas.some(function (f) { return /[Nn]arrativa/.test(f); });
  assert.equal(achou, false, "sem o campo, o validar não deve inventar um bloqueio sobre um estado que não foi informado");
});

test("fala desmarcada nunca é bloqueada pela Narrativa, mesmo indisponível", function () {
  var L = carregarLargada();
  var form = formBase({ narrativaDisponivel: false });
  form.etapas.fala = false;
  form.etapas.movimento = true; form.etapas.proxies = true; // outra etapa válida pra não cair no "marque ao menos uma etapa"
  var faltas = L.validar(form);
  var achou = faltas.some(function (f) { return /[Nn]arrativa/.test(f); });
  assert.equal(achou, false);
});
