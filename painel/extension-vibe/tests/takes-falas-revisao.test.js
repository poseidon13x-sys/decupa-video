"use strict";
/* Ajustes da revisão de 26/08: contar barato (sem projeção/transação),
   sincronizar depois do primeiro paint, flush no desmontar, scrollIntoView em
   abrirEm({trechoId}), aria-controls das sub-abas resolvendo, ES5 sem
   `undefined` solto. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var A = require("./_ambiente-falas.js");
var raiz = require("./_carregar-vibe.js");
var dom = A.dom;

test("contar() não projeta nem grava: soma os takes pelas entradas (cache por mtime)", function () {
  var amb = A.ambiente();
  amb.publicarLote();
  // uma re-transcrição pendente: trechos() reconciliaria e GRAVARIA; contar() não pode
  amb.fs._por(A.MAN, A.fixture("retranscrito.json"));
  var v = amb.fs._json(A.PASTA + "/falas/livro.json").versao, eventos = amb.fs._eventos.length;
  assert.equal(amb.T.contar(), 6);
  assert.equal(amb.fs._json(A.PASTA + "/falas/livro.json").versao, v, "contar não passa por transação");
  assert.ok(!amb.fs._eventos.slice(eventos).some(function (e) { return e[0] === "write"; }));
  assert.equal(amb.L.contar(), 6);
  amb.L.trechos();
  assert.equal(amb.fs._json(A.PASTA + "/falas/livro.json").versao, v + 1, "quem reconcilia é a projeção");
});

test("montar pinta primeiro; a descoberta (sincronizar) corre depois e só repinta se o livro mudou", function () {
  var arquivos = {};
  arquivos[A.PASTA + "/ACERVO_noivos_manifest.json"] = A.fixture("acervo_com_fala.json");
  var amb = A.ambiente({ arquivos: arquivos, mem: { acervos: { noivos: "ACERVO_noivos_manifest.json" } } });
  amb.montar();
  assert.equal(amb.T.estado().vazio, "sem-livro", "o primeiro paint não esperou a descoberta");
  assert.equal(amb.fs.existsSync(A.PASTA + "/falas/livro.json"), false);
  assert.ok(amb.rodarTimers() >= 1);
  assert.equal(amb.T.estado().vazio, "");
  assert.equal(amb.T.estado().trechos.length, 2, "a descoberta entrou e repintou");
  var host = amb.host;
  amb.montar();
  var raizAntes = amb.host.children[0];
  amb.rodarTimers();
  assert.equal(amb.host.children[0], raizAntes, "livro igual: sem repintura extra");
  assert.equal(host, amb.host);
});

test("desmontar descarrega os pendentes: o último clique de palavra não se perde", function () {
  var amb = A.ambiente();
  amb.publicarLote();
  amb.montar();
  var t = amb.trechos()[0];
  dom.classe(dom.tags(amb.host, "article")[0], "tkf2-mais")[0].click();   // o editor por palavra mora no ⋯
  dom.classe(amb.host, "fala-palavra")[0].click();
  assert.deepEqual(Object.keys(amb.L._pendentes()), [t.id], "ainda no debounce");
  amb.T._desmontar();
  assert.deepEqual(A.plano(amb.L._pendentes()), {});
  assert.equal(amb.fs._json(A.PASTA + "/falas/livro.json").decisoes.trechos[t.id].palavrasFora.length, 1);
});

test("abrirEm({trechoId}) destaca E rola até o card", function () {
  var amb = A.ambiente();
  amb.publicarLote();
  var t = amb.trechos();
  amb.T.abrirEm({ trechoId: t[3].id });
  amb.montar();
  var alvo = dom.classe(amb.host, "destaque")[0];
  assert.equal(alvo.getAttribute("data-trecho"), t[3].id);
  assert.equal(alvo._rolou, true, "scrollIntoView no card destacado");
  amb.T._pintar();
  assert.equal(dom.classe(amb.host, "destaque")[0]._rolou, false, "rola uma vez só");
});

test("aria-controls das sub-abas registradas aponta para um id que existe no host", function () {
  var d = dom.criarDocumento(), amb = raiz.carregarVibe(["takes-resumo.js"], { document: d });
  amb.VIBE.env = { join: function (a, b) { return a + "/" + b; }, fs: { existsSync: function () { return false; }, readFileSync: function () { return "{}"; } } };
  amb.VIBE.ponte = { pastaTrabalho: function () { return "C:/p"; }, lerMemoria: function () { return {}; } };
  amb.VIBE.takesResumo.registrarSubAba({ id: "falas", rotulo: "FALAS", montar: function () {}, desmontar: function () {} });
  var body = new dom.Elemento("div", d);
  amb.VIBE.takesResumo.montarSubAba(body, { pasta: "C:/p", takes: [] });
  var aba = dom.tags(body, "button").filter(function (b) { return b.getAttribute("role") === "tab"; })[2];
  var alvo = aba.getAttribute("aria-controls");
  assert.equal(alvo, "tkr-painel-falas");
  assert.ok(body.children.some(function (n) { return n.id === alvo; }), "o host tem o id anunciado");
});

test("ES5 da casa: nenhum `undefined` solto nos módulos novos", function () {
  ["takes-falas.js", "livro-falas.js", "fala-editor.js"].forEach(function (nome) {
    var src = fs.readFileSync(path.join(raiz.V4, nome), "utf8");
    assert.ok(!/[^\w"'.]undefined\b(?!["'])/.test(src.replace(/typeof [\w.()]+ (!==|===) "undefined"/g, "")), nome + " usa undefined solto");
  });
});
