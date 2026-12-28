"use strict";
// Os testes de gen-api.test.js injetam um `request` fake e por isso nunca
// exercitam o transporte REAL do Node. Foi por essa fresta que passou o bug
// vivo de 02/09: o cabeçalho X-Title trazia um travessão "—" (U+2014) e o
// `https.request` do Node recusa a requisição ANTES de ir à rede
// (ERR_INVALID_CHAR: "Invalid character in header content"). Resultado no
// Premiere: catálogo vazio, prompt automático mudo e geração travada — com a
// chave OpenRouter correta no .env o tempo inteiro.
//
// Aqui o contrato é o transporte de verdade: os cabeçalhos que o produto monta
// têm que atravessar o `request` do Node que o produto usa.
var test = require("node:test");
var assert = require("node:assert/strict");
var http = require("node:http");
var H = require("./_carregar-vibe");

var mundo = H.carregarVibe(["gen-prompt.js", "gen-api.js"]);
var A = mundo.VIBE.gen.api;

// Node só aceita bytes latin1 em valor de cabeçalho; qualquer ponto de código
// acima de U+00FF derruba a requisição inteira.
function forasteiros(texto) {
  var fora = [], i, codigo;
  for (i = 0; i < String(texto).length; i += 1) {
    codigo = String(texto).charCodeAt(i);
    if (codigo > 0xff) {
      fora.push(String(texto).charAt(i) + " (U+" + codigo.toString(16).toUpperCase() + ")");
    }
  }
  return fora;
}

function capturar() {
  var chamadas = [];
  var request = function (opts) {
    chamadas.push(opts);
    return Promise.resolve({ status: 200, json: { data: [], choices: [{ message: { content: "{}" } }] }, buffer: Buffer.alloc(0) });
  };
  return { chamadas: chamadas, request: request };
}

test("todo cabeçalho enviado à OpenRouter cabe no que o Node aceita (latin1)", async function () {
  var f = capturar();
  var c = A.criarCliente({ apiKey: "sk-or-teste", request: f.request });
  await c.listarModelosVideo();
  await c.criarVideo({ modelo: "google/veo-3.1", prompt: "p" });
  await c.consultarVideo("id-1");
  assert.ok(f.chamadas.length >= 3);
  f.chamadas.forEach(function (chamada) {
    Object.keys(chamada.headers).forEach(function (nome) {
      assert.deepEqual(forasteiros(nome), [], "nome de cabeçalho fora do latin1: " + nome);
      assert.deepEqual(forasteiros(chamada.headers[nome]), [],
        "valor do cabeçalho " + nome + " fora do latin1: " + chamada.headers[nome]);
    });
  });
});

test("os cabeçalhos do produto atravessam o transporte real do Node", async function () {
  var f = capturar();
  var c = A.criarCliente({ apiKey: "sk-or-teste", request: f.request });
  await c.listarModelosVideo();
  var cabecalhosDoProduto = f.chamadas[0].headers;

  var recebidos = null;
  var servidor = http.createServer(function (req, res) {
    recebidos = req.headers;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ data: [{ id: "google/veo-3.1" }] }));
  });
  await new Promise(function (ok) { servidor.listen(0, "127.0.0.1", ok); });
  var porta = servidor.address().port;

  try {
    // transportNode recebe o módulo de fora; `http` tem a mesma assinatura de
    // `https.request(url, opts, cb)` e mantém a validação de cabeçalho do Node.
    var requisitar = A.transportNode(http);
    var r = await requisitar({
      method: "GET",
      url: "http://127.0.0.1:" + porta + "/api/v1/videos/models",
      headers: cabecalhosDoProduto
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.data[0].id, "google/veo-3.1");
    assert.equal(recebidos["x-title"], cabecalhosDoProduto["X-Title"]);
    assert.equal(recebidos.authorization, "Bearer sk-or-teste");
  } finally {
    await new Promise(function (ok) { servidor.close(ok); });
  }
});

test("um cabeçalho fora do latin1 é rejeitado antes da rede — a regressão que queremos barrar", async function () {
  var servidor = http.createServer(function (req, res) { res.end("{}"); });
  await new Promise(function (ok) { servidor.listen(0, "127.0.0.1", ok); });
  var porta = servidor.address().port;
  try {
    var requisitar = A.transportNode(http);
    await assert.rejects(function () {
      return requisitar({
        method: "GET",
        url: "http://127.0.0.1:" + porta + "/",
        headers: { "X-Title": "trave—ssão" }
      });
    }, /Invalid character in header content/);
  } finally {
    await new Promise(function (ok) { servidor.close(ok); });
  }
});
