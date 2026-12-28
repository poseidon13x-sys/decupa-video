"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("fs");
var path = require("path");
var vm = require("vm");

var RAIZ = path.resolve(__dirname, "..", "..");
var MODULO = path.join(RAIZ, "extension-vibe", "js", "v4", "custos.js");
var INDEX = path.join(RAIZ, "extension-vibe", "index4.html");
var PONTE = path.join(RAIZ, "extension-vibe", "js", "v4", "ponte.js");

function carregar(opcoes) {
  opcoes = opcoes || {};
  var anexos = [], avisos = [];
  var fakeFs = {
    existsSync: function () { return opcoes.existe !== false; },
    readFileSync: function () {
      if (opcoes.erroLeitura) { throw new Error("arquivo travado"); }
      return String(opcoes.conteudo || "");
    },
    appendFileSync: function (arquivo, texto, encoding) {
      if (opcoes.erroAppend) { throw new Error("arquivo travado"); }
      anexos.push({ arquivo: arquivo, texto: String(texto), encoding: encoding });
    }
  };
  var contexto = {
    window: { VIBE: {
      env: { isCEP: opcoes.cep !== false, fs: fakeFs },
      config: { PROJECT: "C:/VIBE" },
      ponte: { projetoInfo: function () {
        if (opcoes.erroProjeto) { return Promise.reject(new Error("host mudo")); }
        return Promise.resolve({ nome: opcoes.projeto || "evento" });
      } }
    } },
    console: { warn: function (msg) { avisos.push(String(msg)); } },
    Promise: Promise, Date: Date, JSON: JSON, Math: Math, Number: Number,
    String: String, Array: Array, Object: Object, Error: Error, RegExp: RegExp,
    isFinite: isFinite, parseInt: parseInt, parseFloat: parseFloat
  };
  contexto.window.window = contexto.window;
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(MODULO, "utf8"), contexto, { filename: MODULO });
  return { api: contexto.window.VIBE.custos, anexos: anexos, avisos: avisos };
}

test("registrar completa hora/projeto e faz um append JSONL", async function () {
  var h = carregar({ projeto: "evento" });
  var ok = await h.api.registrar({ ferramenta: "diretor", modelo: "m",
    unidade: "usd", valor: 0.12, detalhe: "plano", estimado: false });
  assert.equal(ok, true);
  assert.equal(h.anexos.length, 1);
  assert.equal(h.anexos[0].arquivo.replace(/\\/g, "/"), "C:/VIBE/custos.jsonl");
  assert.equal(h.anexos[0].encoding, "utf8");
  assert.match(h.anexos[0].texto, /\n$/);
  var linha = JSON.parse(h.anexos[0].texto);
  assert.equal(linha.projeto, "evento");
  assert.match(linha.ts, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  assert.equal(linha.valor, 0.12);
  assert.equal(linha.estimado, false);
});

test("registrar nunca propaga host mudo ou arquivo travado", async function () {
  var hostMudo = carregar({ erroProjeto: true });
  assert.equal(await hostMudo.api.registrar({ ferramenta: "visao", modelo: "m",
    unidade: "usd", valor: 0 }), true);
  assert.equal(JSON.parse(hostMudo.anexos[0].texto).projeto, "?");

  var travado = carregar({ erroAppend: true });
  assert.equal(await travado.api.registrar({ ferramenta: "visao", modelo: "m",
    unidade: "usd", valor: 1 }), false);
  assert.equal(travado.avisos.length, 1);
});

test("ler ignora e conta linha corrompida, filtra período e projeto", function () {
  var conteudo = [
    JSON.stringify({ ts: "2026-08-07T10:00:00", projeto: "A", ferramenta: "diretor", unidade: "usd", valor: 1 }),
    "{quebrado",
    JSON.stringify({ ts: "2026-08-03T10:00:00", projeto: "B", ferramenta: "visao", unidade: "usd", valor: 2 }),
    JSON.stringify({ ts: "2026-07-01T10:00:00", projeto: "A", ferramenta: "narracao", unidade: "chars", valor: 900 })
  ].join("\n");
  var api = carregar({ conteudo: conteudo }).api;
  var seteA = api.ler({ periodo: "7d", projeto: "A", agora: "2026-08-07T12:00:00" });
  assert.equal(seteA.corrompidas, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(
    seteA.entradas.map(function (e) { return e.ferramenta; })
  )), ["diretor"]);
  var tudo = api.ler({ periodo: "tudo", agora: "2026-08-07T12:00:00" });
  assert.equal(tudo.entradas.length, 3);
  assert.equal(tudo.entradas[0].ferramenta, "diretor");
});

test("agregar nunca mistura dólares com caracteres", function () {
  var api = carregar().api;
  var a = api.agregar([
    { ferramenta: "diretor", unidade: "usd", valor: 1.25 },
    { ferramenta: "diretor", unidade: "chars", valor: 300 },
    { ferramenta: "narracao", unidade: "chars", valor: 1200 },
    { ferramenta: "visao", unidade: "usd", valor: 0.25 }
  ]);
  assert.equal(a.totalUsd, 1.5);
  assert.equal(a.totalChars, 1500);
  assert.equal(a.chamadasUsd, 2);
  assert.equal(a.chamadasChars, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(a.porFerramenta.diretor)),
    { usd: 1.25, chars: 300, chamadas: 2 });
});

test("formatos usam vírgula em US$ e ponto nos milhares de caracteres", function () {
  var api = carregar().api;
  assert.equal(api.formatarUsd(7.42, false), "US$ 7,42");
  assert.equal(api.formatarUsd(0.0005, true), "US$ 0,0005");
  assert.equal(api.formatarInteiro(18240), "18.240");
});

test("sem CEP registrar é no-op e ler entrega fixture filtrável", async function () {
  var h = carregar({ cep: false });
  assert.equal(await h.api.registrar({ ferramenta: "narracao", unidade: "chars", valor: 10 }), false);
  assert.equal(h.anexos.length, 0);
  assert.ok(h.avisos.length >= 1);
  assert.ok(h.api.ler({ periodo: "30d" }).entradas.length >= 2);
  assert.ok(h.api.ler({ periodo: "30d", projeto: "casamento" }).entradas.length >= 2);
});

test("ponte entrega o nome do projeto aos escritores Python", function () {
  var fonte = fs.readFileSync(PONTE, "utf8");
  assert.match(fonte,
    /baseEnv\.VIBE_PROJETO_NOME\s*=\s*String\(projeto\.nome\s*\|\|\s*"\?"\)/);
});

test("custos carrega depois da ponte e antes dos produtores e do nav", function () {
  var html = fs.readFileSync(INDEX, "utf8");
  var custos = html.indexOf('src="js/v4/custos.js"');
  var ponte = html.indexOf('src="js/v4/ponte.js"');
  var nav = html.indexOf('src="js/v4/nav.js"');
  assert.ok(custos > ponte, "custos precisa da ponte já carregada");
  assert.ok(custos < nav, "custos precisa existir antes do boot do nav");
  ["gen-api.js", "gen.js", "eleven.js", "narracao.js"].forEach(function (nome) {
    var produtor = html.indexOf('src="js/v4/' + nome + '"');
    if (produtor >= 0) { assert.ok(custos < produtor, "custos deve vir antes de " + nome); }
  });
});
