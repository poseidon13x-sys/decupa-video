"use strict";
// 02/09 — duas coisas que o editor pediu na aba Takes com 5 acervos marcados
// (5.255 takes na tela): (1) cada acervo MINIMIZÁVEL, pra ele fechar o que não
// interessa agora; (2) um botão que mostra TODOS OS ACERVOS MISTURADOS, como se
// fossem um acervo só — sem a separação por grupo.
//
// Este arquivo cobre o módulo PURO (sem DOM): a mistura das seções e o estado
// de "quais seções estão fechadas", que é o que persiste no snapshot da aba.
var test = require("node:test");
var assert = require("node:assert/strict");
var H = require("./_carregar-vibe");

// os objetos nascem noutro realm (vm): igualar por VALOR, não por protótipo
function puro(x) { return JSON.parse(JSON.stringify(x)); }
function ids(itens) { return puro(itens).map(function (t) { return t._id; }); }
function tipos(linhas) { return puro(linhas).map(function (l) { return l.tipo; }); }

function api() {
  var h = H.carregarVibe(["takes-vista-acervos.js"], {});
  return h.VIBE.takesVistaAcervos;
}

// seções no formato que o eventosSecoes() da aba entrega
function secao(id, nome, itens, extra) {
  var s = { id: id, nome: nome, status: "ok", contagem: itens.length, seqNome: "",
    itens: itens, ativo: false,
    procedencia: { tipo: "externo", rotulo: "externo · biblioteca", detalhe: "" } };
  Object.keys(extra || {}).forEach(function (k) { s[k] = extra[k]; });
  return s;
}
function take(id, origem) { return { _id: id, origem: origem || "movimento" }; }

// ---------------------------------------------------------------- misturar
test("misturar junta os acervos num só, na ordem GLOBAL da lista", function () {
  var A = api();
  var a1 = take("a1"), a2 = take("a2"), b1 = take("b1"), b2 = take("b2");
  // a lista já vem ordenada pelo critério do editor (nota, duração…) e
  // INTERCALA acervos; as seções é que separam por acervo.
  var lista = [b1, a1, b2, a2];
  var secoes = [secao("A", "APADRINHAMENTO MEDICINA", [a1, a2]),
                secao("B", "ACERVO LEGADO", [b1, b2])];
  var out = A.misturar(secoes, lista);
  assert.equal(out.length, 1, "vira UMA seção só");
  assert.equal(out[0].id, A.ID_TODOS);
  assert.deepEqual(ids(out[0].itens), ["b1", "a1", "b2", "a2"],
    "a ordem é a da lista global, não a dos acervos emendados");
  assert.equal(out[0].contagem, 4);
});

test("misturar NÃO engole a seção de Fala (fala é classe própria)", function () {
  var A = api();
  var a1 = take("a1"), b1 = take("b1"), f1 = take("f1", "fala");
  var secoes = [secao("A", "ACERVO A", [a1]), secao("B", "ACERVO B", [b1]),
                secao("fala", "Fala", [f1])];
  var out = A.misturar(secoes, [a1, b1, f1]);
  assert.equal(out.length, 2);
  assert.equal(out[0].id, A.ID_TODOS);
  assert.deepEqual(ids(out[0].itens), ["a1", "b1"]);
  assert.equal(out[1].id, "fala", "a seção de Fala continua separada e por último");
  assert.deepEqual(ids(out[1].itens), ["f1"]);
});

test("misturar com menos de 2 acervos devolve as seções intactas", function () {
  var A = api();
  var a1 = take("a1");
  var secoes = [secao("A", "ACERVO A", [a1])];
  assert.equal(A.misturar(secoes, [a1]), secoes, "sem 2 acervos não há o que misturar");
});

test("o cabeçalho do misturado diz de quantos e de quais acervos veio", function () {
  var A = api();
  var a1 = take("a1"), b1 = take("b1"), c1 = take("c1");
  var out = A.misturar([secao("A", "ACERVO A", [a1]), secao("B", "ACERVO B", [b1]),
                        secao("C", "ACERVO C", [c1])], [a1, b1, c1]);
  assert.match(out[0].nome, /Todos os acervos/);
  assert.match(out[0].procedencia.rotulo, /3 acervos/);
  assert.match(out[0].procedencia.detalhe, /ACERVO A/);
  assert.match(out[0].procedencia.detalhe, /ACERVO C/);
});

test("misturar mantém o take fora de evento (nada some da tela)", function () {
  var A = api();
  var a1 = take("a1"), x1 = take("x1");
  var out = A.misturar([secao("A", "ACERVO A", [a1]), secao("__fora__", "Fora de evento", [x1])],
    [a1, x1]);
  assert.equal(out.length, 1);
  assert.deepEqual(ids(out[0].itens), ["a1", "x1"]);
});

// ---------------------------------------------------------------- minimizar
test("normalizarFechadas aceita só ids de texto, sem repetir", function () {
  var A = api();
  assert.deepEqual(puro(A.normalizarFechadas(["A", "A", "B", "", null, 7])), ["A", "B", "7"]);
  assert.deepEqual(puro(A.normalizarFechadas(null)), []);
  assert.deepEqual(puro(A.normalizarFechadas("A")), []);
});

test("alternarFechada fecha e reabre uma seção sem mexer nas outras", function () {
  var A = api();
  var f0 = [];
  var f1 = A.alternarFechada(f0, "A");
  assert.deepEqual(puro(f1), ["A"]);
  assert.deepEqual(puro(f0), [], "não muda a lista de entrada");
  var f2 = A.alternarFechada(f1, "B");
  assert.deepEqual(puro(f2), ["A", "B"]);
  var f3 = A.alternarFechada(f2, "A");
  assert.deepEqual(puro(f3), ["B"]);
});

test("estaFechada responde pelo id", function () {
  var A = api();
  assert.equal(A.estaFechada(["A"], "A"), true);
  assert.equal(A.estaFechada(["A"], "B"), false);
  assert.equal(A.estaFechada(null, "A"), false);
});

test("todasFechadas / idsDeSecoes servem o botão de recolher tudo", function () {
  var A = api();
  var secoes = [secao("A", "A", []), secao("B", "B", [])];
  assert.deepEqual(puro(A.idsDeSecoes(secoes)), ["A", "B"]);
  assert.equal(A.todasFechadas(secoes, ["A", "B"]), true);
  assert.equal(A.todasFechadas(secoes, ["A"]), false);
  assert.equal(A.todasFechadas([], []), false, "sem seção não existe 'tudo fechado'");
});

// ------------------------------------------------- linhas do grid (contrato)
test("seção fechada não solta linha de take nenhuma", function () {
  var A = api();
  var a1 = take("a1"), a2 = take("a2"), b1 = take("b1");
  var secoes = [secao("A", "ACERVO A", [a1, a2]), secao("B", "ACERVO B", [b1])];
  var linhas = A.linhas(secoes, { fechadas: ["A"] });
  var rotulos = puro(linhas).map(function (l) {
    return l.tipo + ":" + (l.secao ? l.secao.id : l.take._id);
  });
  assert.deepEqual(rotulos, ["cabecalho:A", "cabecalho:B", "take:b1"]);
  assert.equal(linhas[0].fechada, true);
  assert.equal(linhas[1].fechada, false);
});

test("seção fechada e VAZIA também não solta o aviso", function () {
  var A = api();
  var secoes = [secao("A", "ACERVO A", [], { status: "vazio" })];
  assert.deepEqual(tipos(A.linhas(secoes, { fechadas: ["A"] })), ["cabecalho"]);
  assert.deepEqual(tipos(A.linhas(secoes, { fechadas: [] })), ["cabecalho", "aviso"]);
});

test("linhas aceita um montador de famílias por seção aberta", function () {
  var A = api();
  var a1 = take("a1");
  var secoes = [secao("A", "ACERVO A", [a1])];
  var linhas = A.linhas(secoes, {
    fechadas: [],
    familias: function (itens) { return [{ tipo: "familia", familia: { itens: itens } }]; }
  });
  assert.deepEqual(tipos(linhas), ["cabecalho", "familia"]);
});
