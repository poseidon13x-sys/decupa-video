"use strict";
/* B1 (revisão 26/08): a aba repinta por assinatura do livro, e um campo de
   texto aberto (busca, nome da pessoa, folga) não pode sumir debaixo do editor.
   Busca digitada = repintura parcial (o <input> é o mesmo nó); decisão gravada
   com campo de texto focado = repintura adiada até o blur; campos numéricos
   recuperam foco, valor e cursor. */
var test = require("node:test");
var assert = require("node:assert/strict");
var A = require("./_ambiente-falas.js");
var dom = A.dom;

function montado() {
  var amb = A.ambiente();
  amb.publicarLote();
  amb.montar();
  amb.rodarTimers();   // descarrega a descoberta agendada pelo montar
  var d = dom.classe(amb.host, "tkf2-dobra")[0];
  if (d) { d.click(); }  // a dobra aberta: os 6 trechos da fixture na tela
  return amb;
}
/* o ajuste fino (nome da pessoa, folga, editor por palavra) mora no ⋯ do card */
function fino(amb, i) {
  var c = dom.tags(amb.host, "article")[i || 0], mais = dom.classe(c, "tkf2-mais")[0];
  if (mais.getAttribute("aria-expanded") === "false") { mais.click(); }
  return dom.tags(amb.host, "article")[i || 0];
}
function cards(amb) { return dom.tags(amb.host, "article"); }
function busca(amb) { return dom.classe(amb.host, "tkf-busca")[0]; }

test("digitar duas letras seguidas na busca: o input é o mesmo nó, com o valor completo e o foco", function () {
  var amb = montado(), inp = busca(amb);
  assert.equal(cards(amb).length, 6);
  inp.digitar("r");
  assert.equal(busca(amb), inp, "a 1ª letra não recriou o campo");
  assert.equal(amb.doc.activeElement, inp, "o foco continua no campo");
  inp.digitar("re");
  assert.equal(busca(amb), inp, "a 2ª letra tampouco");
  assert.equal(inp.value, "re");
  assert.equal(amb.doc.activeElement, inp);
  assert.equal(inp.selectionStart, 2);
  inp.digitar("realiza");
  assert.equal(cards(amb).length, 1, "os grupos foram repintados com o filtro");
  assert.equal(busca(amb), inp);
  assert.equal(amb.T.estado().filtros.busca, "realiza");
  assert.ok(dom.texto(amb.host).indexOf("Escolhidos (1 ") < 0);
  inp.digitar("xyz");
  assert.equal(amb.T.estado().vazio, "filtros", "o vazio dos filtros também é repintura parcial");
  assert.equal(busca(amb), inp);
  inp.digitar("");
  assert.equal(cards(amb).length, 6);
  assert.equal(busca(amb), inp);
});

test("decisão gravada enquanto o nome da pessoa está aberto não derruba o campo; o blur repinta", function () {
  var amb = montado(), t = amb.trechos();
  dom.botaoPorTexto(dom.classe(fino(amb, 0), "tkf2-fino")[0], "Pessoa 1").click();
  var inp = dom.classe(amb.host, "tkf-pessoa-input")[0];
  inp.focus(); inp.value = "Noi"; inp.selectionStart = inp.selectionEnd = 3;
  // outra decisão chega pelo livro (ex.: o flush de um clique anterior)
  amb.L.decidir(t[2].id, { escolhido: true }); amb.L._flush();
  assert.equal(amb.rodarTimers(), 0, "nada agendado por cima do campo aberto");
  assert.equal(dom.classe(amb.host, "tkf-pessoa-input")[0], inp, "o campo é o mesmo nó");
  assert.equal(inp.value, "Noi");
  assert.equal(amb.doc.activeElement, inp);
  assert.ok(dom.texto(amb.host).indexOf("Escolhidos (1 ") < 0, "a repintura ficou adiada");
  inp.blur();
  assert.ok(dom.texto(amb.host).indexOf("Escolhidos (1 ") >= 0, "o blur descarregou a repintura adiada");
});

test("campo de folga (numérico) recupera foco, valor e cursor depois da repintura", function () {
  var amb = montado(), t = amb.trechos();
  var card = fino(amb, 0), folgas = dom.classe(card, "tkf-num");
  var inp = folgas[0], chave = inp.getAttribute("data-foco");
  assert.equal(chave, "folga:" + t[0].id + ":folgaIn");
  inp.focus(); inp.value = "0.5"; inp.selectionStart = inp.selectionEnd = 3;
  inp.disparar("change");
  amb.L._flush();
  amb.rodarTimers();
  var novo = dom.todos(amb.host).filter(function (n) { return n.getAttribute("data-foco") === chave; })[0];
  assert.ok(novo && novo !== inp, "a repintura recriou o campo…");
  assert.equal(amb.doc.activeElement, novo, "…e devolveu o foco a ele");
  assert.equal(novo.value, "0.5");
  assert.deepEqual([novo.selectionStart, novo.selectionEnd], [3, 3]);
  assert.equal(amb.fs._json(A.PASTA + "/falas/livro.json").decisoes.trechos[t[0].id].folgaIn, 0.5);
});

test("busca com change sem mudança de valor não repinta; a lista (mockup v3) não tem mais campos de duração", function () {
  var amb = montado(), inp = busca(amb), corpoAntes = dom.classe(amb.host, "tkf-grupos")[0];
  inp.digitar("obrigado");
  var corpoDepois = dom.classe(amb.host, "tkf-grupos")[0];
  assert.notEqual(corpoAntes, corpoDepois);
  inp.disparar("change");
  assert.equal(dom.classe(amb.host, "tkf-grupos")[0], corpoDepois, "change sem mudança não repinta");
  var durs = dom.todos(amb.host).filter(function (n) { return /^dur:/.test(n.getAttribute("data-foco") || ""); });
  assert.equal(durs.length, 0, "duração mínima/máxima saíram da tela (o estado filtros.durMin/durMax continua)");
});
