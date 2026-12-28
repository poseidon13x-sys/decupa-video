"use strict";
// 03/09 — chip de filtro com 3 estados: sem seleção → mostrar só → OCULTAR.
// O que persiste é `excluir` (por eixo), ao lado de `filtros`. Sem DOM no
// harness, o contrato coberto aqui é o do snapshot (normalizar ⇄ serializar):
// quem fecha a aba com «⊘ borrado» reabre com «⊘ borrado».
var test = require("node:test");
var assert = require("node:assert/strict");
var H = require("./_carregar-vibe");

function puro(x) { return JSON.parse(JSON.stringify(x)); }
function api() {
  var h = H.carregarVibe(["takes-vista-acervos.js", "takes.js"],
    { env: {}, config: {}, ui: {}, icons: {}, estado: {} });
  return h.VIBE.takesEstadoUI;
}

test("snapshot guarda e devolve o que está OCULTO por eixo", function () {
  var E = api();
  var salvo = E.normalizar({ filtros: { tecnica: ["take-estrela"] }, excluir: { tecnica: ["borrado"], gente: ["grupo"] } });
  assert.deepEqual(puro(salvo.excluir), { tecnica: ["borrado"], gente: ["grupo"] });
  assert.deepEqual(puro(salvo.filtros), { tecnica: ["take-estrela"] }, "mostrar só continua separado do ocultar");
  var view = { filtros: salvo.filtros, excluir: salvo.excluir, selecionadosRefs: [] };
  assert.deepEqual(puro(E.serializar(view).excluir), { tecnica: ["borrado"], gente: ["grupo"] });
});

test("excluir inválido ou vazio não vaza pro snapshot", function () {
  var E = api();
  assert.deepEqual(puro(E.normalizar({ excluir: { tecnica: [], eixoQueNaoExiste: ["x"], gente: "grupo" } }).excluir), {});
  assert.deepEqual(puro(E.normalizar({}).excluir), {});
  assert.deepEqual(puro(E.serializar({ filtros: {}, excluir: { tecnica: [] }, selecionadosRefs: [] }).excluir), {});
});
