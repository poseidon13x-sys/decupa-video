"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var H = require("./_carregar-vibe");

function fonte() {
  return fs.readFileSync(path.join(H.V4, "gen.js"), "utf8");
}

test("runtime publica todas as operações da porta", function () {
  var s = fonte();
  ["iniciar", "pegarCorte", "pegarUm", "promptAutomatico", "gerar",
   "inserir", "regenerar", "reabrir", "feedback", "descartar",
   "listarJobs", "assinar"].forEach(function (nome) {
    assert.match(s, new RegExp(nome + "\\s*:"), nome);
  });
});

test("persistências usam memória e caminhos contratados", function () {
  var s = fonte();
  assert.match(s, /livre_ajustes/);
  assert.match(s, /framesPorLado/);
  assert.match(s, /rascunho/);
  assert.match(s, /secoes/);
  assert.match(s, /VIBE\.ponte\.pastaTrabalho/);
  assert.match(s, /gen-cache-modelos\.json/);
  assert.match(s, /3600000/);
});

test("frame enviado é JPEG 0.92 com lado máximo 1920", function () {
  var s = fonte();
  assert.match(s, /LADO_MAX_FRAME_API\s*=\s*1920/);
  assert.match(s, /toDataURL\("image\/jpeg",\s*0\.92\)/);
});

test("custos têm guarda e ferramentas corretas", function () {
  var s = fonte();
  assert.match(s, /VIBE\.custos\s*&&\s*VIBE\.custos\.registrar/);
  assert.match(s, /ferramenta:\s*"transicao_ia"/);
  assert.match(s, /ferramenta:\s*"prompt_automatico"/);
  assert.match(s, /usage[\s\S]*?cost/);
  assert.match(s, /estimado/);
});

test("não há fallback para a key do Diretor", function () {
  var s = fonte();
  assert.equal(/\bOPENROUTER_API_KEY\b/.test(s), false);
});

test("erros 401 402 e 429 ganham tradução leiga", function () {
  var s = fonte();
  assert.match(s, /status\s*===\s*401/);
  assert.match(s, /status\s*===\s*402/);
  assert.match(s, /status\s*===\s*429/);
  assert.match(s, /Configurações/);
  assert.match(s, /crédito|cota/);
});

test("mock cobre catálogo geração e inserção", function () {
  var s = fonte();
  assert.match(s, /catalogoMock/);
  assert.match(s, /criarClienteMock/);
  assert.match(s, /simulad/);
});
