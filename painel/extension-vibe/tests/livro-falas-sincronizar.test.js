"use strict";
/* FALAS — descoberta (spec 2026-08-26 §4.1 «quem publica»): projeto antigo
   aparece inteiro na primeira abertura; manifesto que sumiu vira `ausente`
   sem derrubar as outras; estadoDaCorrente mistura porArquivo[nome].fala. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var raiz = require("./_carregar-vibe.js");
var fake = require("./_fs-fake.js");
var FIX = path.join(raiz.RAIZ, "brain", "tests", "fixtures", "falas");
var PASTA = "C:/proj/_decupar/p1";

function fixture(nome) { return fs.readFileSync(path.join(FIX, nome), "utf8"); }
function plano(v) { return JSON.parse(JSON.stringify(v)); }

function ambiente(mem, arquivos) {
  var fsf = fake.criarFs(arquivos || {});
  var VIBE = { env: { fs: fsf, join: fake.join, dirname: fake.dirname },
    ponte: { pastaTrabalho: function () { return PASTA; }, lerMemoria: function () { return mem || {}; } } };
  var amb = raiz.carregarVibe(["fala.js", "livro-falas.js"], { VIBE: VIBE });
  amb.fs = fsf; amb.L = amb.VIBE.livroFalas;
  return amb;
}

test("memória com decupagens.fala + acervo com anotacoes.fala → 2 entradas, idempotente", function () {
  var arquivos = {};
  arquivos[PASTA + "/DECUPADO_FALA_manifest.json"] = fixture("manifesto_lote.json");
  arquivos[PASTA + "/ACERVO_noivos_manifest.json"] = fixture("acervo_com_fala.json");
  arquivos[PASTA + "/ACERVO_sem_fala_manifest.json"] = JSON.stringify({ takes: [], lixo: [] });
  var mem = JSON.parse(fixture("vibe_projeto_legado.json"));
  mem.acervos["sem fala"] = "ACERVO_sem_fala_manifest.json";
  mem.acervos["sumiu"] = "K:/nao/existe_manifest.json";
  var amb = ambiente(mem, arquivos);
  var criados = amb.L.sincronizar();
  assert.deepEqual(plano(criados).sort(), ["acervo:noivos", "transcricao:DECUPADO_FALA_manifest.json"]);
  var v = amb.fs._json(PASTA + "/falas/livro.json").versao;
  assert.deepEqual(plano(amb.L.sincronizar()).sort(), plano(criados).sort());
  assert.equal(amb.fs._json(PASTA + "/falas/livro.json").versao, v, "idempotente: nada muda, nada grava");
  assert.equal(amb.L.trechos().length, 8);
  assert.equal(amb.L.entradas().length, 2);
  var acervo = amb.L.entradas().filter(function (e) { return e.id === "acervo:noivos"; })[0];
  assert.equal(acervo.acervo, "noivos"); assert.equal(acervo.manifesto, PASTA + "/ACERVO_noivos_manifest.json");
  assert.equal(amb.L.trechos({ acervo: "noivos" }).length, 2);
});

test("o mesmo arquivo já indexado por um lote da Fila não vira entrada dupla", function () {
  var arquivos = {};
  arquivos[PASTA + "/lotes/L1/DECUPADO_FALA_manifest.json"] = fixture("manifesto_lote.json");
  var amb = ambiente({ decupagens: { fala: "lotes/L1/DECUPADO_FALA_manifest.json" } }, arquivos);
  amb.L.publicar({ tipo: "lote", manifesto: PASTA + "/lotes/L1/DECUPADO_FALA_manifest.json", lote: "L1" });
  assert.deepEqual(plano(amb.L.sincronizar()), []);
  assert.equal(amb.L.entradas().length, 1);
});

test("entrada cujo manifesto sumiu → ausente, sem exceção, sem derrubar as outras", function () {
  var arquivos = {};
  arquivos[PASTA + "/A_manifest.json"] = fixture("manifesto_lote.json");
  arquivos[PASTA + "/B_manifest.json"] = fixture("acervo_com_fala.json");
  var amb = ambiente({ acervos: { B: "B_manifest.json" }, decupagens: { fala: "A_manifest.json" } }, arquivos);
  amb.L.sincronizar();
  delete amb.fs._arquivos[PASTA + "/B_manifest.json"];
  var lista;
  assert.doesNotThrow(function () { lista = amb.L.trechos(); });
  assert.equal(lista.length, 6);
  var estados = {};
  amb.L.entradas().forEach(function (e) { estados[e.id] = e.estado; });
  assert.equal(estados["acervo:B"], "ausente");
  assert.equal(estados["transcricao:A_manifest.json"], "ok");
});

test("sem pasta de trabalho, sincronizar devolve [] e não escreve", function () {
  var fsf = fake.criarFs({});
  var amb = raiz.carregarVibe(["fala.js", "livro-falas.js"], { VIBE: { env: { fs: fsf, join: fake.join },
    ponte: { pastaTrabalho: function () { return ""; }, lerMemoria: function () { return { acervos: { x: "y" } }; } } } });
  assert.deepEqual(plano(amb.VIBE.livroFalas.sincronizar()), []);
  assert.deepEqual(Object.keys(fsf._arquivos), []);
});

test("estadoDaCorrente(plano) mistura porArquivo[nome].fala nas fontes das entradas de lote", function () {
  var amb = ambiente({});
  amb.L.marcar({ lote: "L1", arquivos: ["G:/x/C0001.MP4", "G:/x/C0002.MP4", "G:/x/C0003.MP4"], estado: "na_fila" });
  var ents = amb.L.entradas();
  var planoCorrente = { estado: { porArquivo: { "C0001.MP4": { fala: "ok" }, "C0002.MP4": { fala: "erro" },
    "C0003.MP4": { fala: "na_fila" }, "SEM.MP4": { proxy: "ok" } } } };
  var r = amb.L.estadoDaCorrente(planoCorrente, ents);
  assert.deepEqual(plano(r.porArquivo), { "C0001.MP4": "ok", "C0002.MP4": "erro", "C0003.MP4": "na_fila" });
  assert.deepEqual(plano([r.ok, r.erro, r.naFila]), [["C0001.MP4"], ["C0002.MP4"], ["C0003.MP4"]]);
  var porArquivo = {}, k;
  for (k in ents[0].fontes) { if (ents[0].fontes.hasOwnProperty(k)) { porArquivo[ents[0].fontes[k].arquivo] = ents[0].fontes[k].estado; } }
  assert.deepEqual(porArquivo, { "C0001.MP4": "ok", "C0002.MP4": "erro", "C0003.MP4": "na_fila" });
  assert.deepEqual(plano(amb.L.estadoDaCorrente(null, []).porArquivo), {});
});
