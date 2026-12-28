"use strict";
// Cutover F6 · fatia B2 — a PORTA da aba Produzir.
//
// Este arquivo é o gate de FORMA: o que precisa existir (e o que não pode
// voltar) dentro do nav.js. O gate de COMPORTAMENTO — o pouso de cada atalho,
// o toggle que não fecha, o modo que não muda — mora em
// brain/tests/test_deeplinks_produzir.py.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var NAV = path.join(__dirname, "..", "js", "v4", "nav.js");
var fonte = fs.readFileSync(NAV, "utf8");

function corpo(nome, proximo) {
  var i = fonte.indexOf("function " + nome);
  var f = fonte.indexOf("function " + proximo);
  assert.ok(i >= 0, "sumiu do nav.js: function " + nome);
  assert.ok(f > i, "não achei o fim de " + nome + " (esperava " + proximo + " depois)");
  return fonte.slice(i, f);
}

test("a porta existe e é pública — é por ela que todo atalho entra", function () {
  assert.ok(fonte.indexOf("function irProduzir(etapaId, foco)") >= 0,
    "a porta única da aba Produzir");
  assert.ok(/VIBE\.nav = \{[\s\S]*irProduzir: irProduzir/.test(fonte),
    "sem exportar, quem está fora (recusa.js, fluxo.js) não alcança a porta");
});

test("a porta abre a ETAPA antes de navegar — uma pintura só", function () {
  var c = corpo("irProduzir", "produzirNaTela");
  assert.ok(c.indexOf("abrirEtapa") >= 0, "a porta abre a etapa da linha");
  assert.ok(c.indexOf("abrirEtapa") < c.indexOf("irAba("),
    "abrir DEPOIS de navegar pintaria a aba duas vezes");
});

test("a porta valida o id pelo registro real (é «decup», não «decupagem»)", function () {
  var c = corpo("irProduzir", "produzirNaTela");
  assert.ok(c.indexOf("etapaPorId") >= 0,
    "quem diz se a etapa existe é o registro do produzir.js");
  assert.ok(/if \(!etapa\) \{ return false; \}/.test(c),
    "id que não existe é recusa explícita, não no-op silencioso");
  assert.ok(fonte.indexOf('"decupagem"') < 0, "«decupagem» não é id de etapa em lugar nenhum");
});

test("a porta tem a guarda do TOGGLE (deep-link repetido não fecha a etapa)", function () {
  var c = corpo("irProduzir", "produzirNaTela");
  assert.ok(/aberta !== etapa\.id/.test(c),
    "abrirEtapa é toggle: sem esta conferência o segundo atalho fecharia a etapa");
});

test("estando na Produzir, a porta não chama irAba (isso remontaria a aba)", function () {
  var c = corpo("irProduzir", "produzirNaTela");
  assert.ok(c.indexOf('normalizarModulo(') >= 0, "a porta pergunta onde o editor está");
  var depoisDoElse = c.slice(c.indexOf("} else {"));
  assert.ok(depoisDoElse.indexOf("irAba(") < 0,
    "já estando na aba, irAba mataria áudio em reprodução e relógios de progresso");
  assert.ok(depoisDoElse.indexOf("marcarModulo(") >= 0, "a barra continua marcada");
});

test("a porta nunca troca de modo (R13 / decisão 27)", function () {
  assert.ok(fonte.indexOf("trocarModo") < 0,
    "nenhuma rota do painel troca o modo da linha — quem faz isso é o interruptor");
});

test("o atalho da fala virou um apontador de uma linha para a porta", function () {
  var c = corpo("irMontarFala", "filtrar");
  assert.ok(c.indexOf('irProduzir("fala"') >= 0, "a fala do projeto mora na etapa 6");
  assert.ok(c.indexOf("montarAba") < 0, "o campo montarAba não tem leitor nenhum desde o cutover");
  assert.ok(c.indexOf('irAba("montar"') < 0, "a aba Montar não existe mais");
});

test("a rolagem até a etapa é protegida (seletor torto não derruba o atalho)", function () {
  var c = corpo("rolarAte", "irMontarFala");
  assert.ok(c.indexOf("querySelector") >= 0 && c.indexOf("scrollIntoView") >= 0);
  assert.equal((c.match(/try \{/g) || []).length, 2,
    "o querySelector e o scrollIntoView andam cada um dentro do seu try");
});

test("a âncora usada é a que a linha pinta: [data-etapa]", function () {
  assert.ok(fonte.indexOf('[data-etapa="') >= 0, "o atalho rola até o bloco da etapa");
  var ui = fs.readFileSync(path.join(__dirname, "..", "js", "v4", "produzir-ui.js"), "utf8");
  assert.ok(ui.indexOf('setAttribute("data-etapa", etapa.id)') >= 0,
    "e quem pinta a âncora é a linha, com o id do registro");
});
