"use strict";
// 03/09 — pedido do dono na aba Takes: "falta um botao tb pra deselecionar
// todos acervos selecionados", "selecionar e deselecionar tudo, as duas
// opções" e "nao existe a opção de retirar um acervo que esteja ali".
//
// `montarSeletorEventos` mexe em DOM (document.createElement), então este
// harness (sem DOM) não a executa. O que dá pra cobrir sem DOM:
//   - VIBE.ordemMarcarTodos: função pura por trás do botão "Marcar todos"
//     (o "Desmarcar todos" é só definirEventosMarcados(view, []), trivial).
//   - o contrato de código-fonte do botão «×» de retirar: grava
//     mem.acervos[nome] = "" (nunca apaga a chave — salvarMemoria é
//     mergeDeep aditivo) e trava preventDefault/stopPropagation (senão o
//     clique também alterna o checkbox do <label> que o envolve).
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var H = require("./_carregar-vibe");

function puro(x) { return JSON.parse(JSON.stringify(x)); }
function api() {
  var h = H.carregarVibe(["takes.js"], { env: {}, config: {}, ui: {}, icons: {}, estado: {} });
  return h.VIBE;
}

test("ordemMarcarTodos preserva a ordem dos já marcados e acrescenta o resto na ordem das chaves", function () {
  var V = api();
  var chaves = ["A", "B", "C", "D"];
  assert.deepEqual(puro(V.ordemMarcarTodos(["C", "A"], chaves)), ["C", "A", "B", "D"]);
});

test("ordemMarcarTodos com lista vazia (ou nula) devolve as chaves na ordem original", function () {
  var V = api();
  var chaves = ["X", "Y", "Z"];
  assert.deepEqual(puro(V.ordemMarcarTodos([], chaves)), ["X", "Y", "Z"]);
  assert.deepEqual(puro(V.ordemMarcarTodos(null, chaves)), ["X", "Y", "Z"]);
});

test("ordemMarcarTodos não repete nome mesmo com duplicata em atuais", function () {
  var V = api();
  assert.deepEqual(puro(V.ordemMarcarTodos(["A", "A"], ["A", "B"])), ["A", "B"]);
});

test("retirar acervo grava mem.acervos[nome] = \"\" (mergeDeep é aditivo) e trava a propagação do clique", function () {
  var caminho = path.join(H.V4, "takes.js");
  var src = fs.readFileSync(caminho, "utf8");
  assert.match(src, /function botaoRetirarEvento/, "botão do «×» existe");
  assert.match(src, /function retirarAcervoDaLista/, "handler de retirar existe");
  assert.match(src, /patch\.acervos\[nome\]\s*=\s*"";/,
    "retira gravando string vazia — nunca `delete mem.acervos[nome]`, que o mergeDeep aditivo não apagaria mesmo");
  assert.match(src, /ev\.preventDefault\(\);[\s\S]{0,20}ev\.stopPropagation\(\);/,
    "sem os dois, o clique no «×» também alterna o checkbox do <label> que o envolve");
  assert.match(src, /aria-label",\s*"Retirar este acervo"/, "rótulo acessível do botão");
  assert.match(src, /!d\.ativo && view\.acervosMapa && view\.acervosMapa\[nome\]/,
    "o acervo ATIVO do projeto nunca ganha o botão de retirar");
});

test("acervo recém-trazido entra marcado, somado aos que já estavam", function () {
  var V = api();
  var alvo = { todos: [{ nome: "A" }, { nome: "B" }, { nome: "C" }] };
  var marcados = V.takesEstadoUI.eventosExplicitos(alvo, V.ordemMarcarTodos(["A"], ["C"]), false);
  assert.deepEqual(puro(marcados.map(function (d) { return d.nome; })), ["A", "C"]);
  var src = fs.readFileSync(path.join(H.V4, "takes.js"), "utf8");
  assert.match(src, /aoTrazer\(nomesTrazidos\)/, "a biblioteca avisa quais acervos trouxe");
  assert.match(src, /aoTrazer\(\[imp\.nome\]\)/, "trazer de outra pasta também avisa");
  assert.match(src, /view\._ctx\._acervosTrazidos = null;/, "a marcação vale uma vez só");
});
