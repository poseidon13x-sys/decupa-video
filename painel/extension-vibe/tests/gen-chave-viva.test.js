"use strict";
// Bug vivo de 02/09 (Premiere aberto 22:49, chave salva 02:03): quem abre o
// painel ANTES de preencher a chave de geração de vídeo fica preso. O cliente
// OpenRouter é montado uma única vez, dentro de `ativarProjeto`, e essa função
// sai cedo quando o projeto já está ativo. Salvar a chave em Ajustes grava o
// .env e não avisa ninguém: o catálogo continua vazio e toda ação responde
// "Falta configurar a chave de geração de vídeo em Configurações" — enquanto a
// própria tela, que lê o .env ao vivo, mostra a chave como conectada.
//
// Contrato: a chave que vale é a que está no .env AGORA, sem reabrir o painel.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");
var H = require("./_carregar-vibe");

var MODELOS_VIDEO = [{ id: "google/veo-3.1", supported_aspect_ratios: ["16:9"] }];
var MODELOS_VISAO = [{
  id: "google/gemini-2.5-flash", name: "Gemini",
  architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] },
  pricing: { prompt: "0.1", completion: "0.2" }
}];

function fsFake() {
  var arquivos = {};
  return {
    arquivos: arquivos,
    existsSync: function (p) { return Object.prototype.hasOwnProperty.call(arquivos, p); },
    readFileSync: function (p) {
      if (!Object.prototype.hasOwnProperty.call(arquivos, p)) { throw new Error("ENOENT " + p); }
      return arquivos[p];
    },
    writeFileSync: function (p, dados) { arquivos[p] = String(dados); },
    mkdirSync: function () { return true; }
  };
}

// https do Node, só o suficiente pro transportNode: request(url, opts, cb).
function httpsFake(estado) {
  return {
    request: function (url, opcoes, aoResponder) {
      var ouvintes = {};
      estado.pedidos.push({ url: url, headers: opcoes.headers, method: opcoes.method });
      var corpo = /\/videos\/models$/.test(url) ? { data: MODELOS_VIDEO } : { data: MODELOS_VISAO };
      setTimeout(function () {
        var res = {
          statusCode: 200,
          headers: {},
          resume: function () {},
          on: function (evento, fn) {
            if (evento === "data") { fn(Buffer.from(JSON.stringify(corpo), "utf8")); }
            if (evento === "end") { fn(); }
            return res;
          }
        };
        aoResponder(res);
      }, 0);
      return {
        on: function (evento, fn) { ouvintes[evento] = fn; },
        setTimeout: function () {},
        write: function () {},
        end: function () {},
        destroy: function () {}
      };
    }
  };
}

function montarPainel(chaveInicial) {
  var caixa = { chave: chaveInicial, pedidos: [], memoria: {} };
  var disco = fsFake();
  var mundo = H.carregarVibe(["gen-prompt.js", "gen-api.js", "gen-estado.js"], {
    cep_node: { require: function () { return httpsFake(caixa); } },
    Buffer: Buffer
  });
  var VIBE = mundo.VIBE;

  VIBE.env = { isCEP: true, fs: disco, modo: "premiere" };
  VIBE.config = { PROJECT: "/proj", TMP: "/tmp/decupar_work" };
  VIBE.ajustes = {
    lerChave: function (nome) {
      return nome === "OPENROUTER_GEN_API_KEY" ? caixa.chave : "";
    }
  };
  VIBE.ponte = {
    projetoInfo: function () { return Promise.resolve({ id: "proj-1", nome: "teste" }); },
    projetoAtual: function () { return { id: "proj-1" }; },
    pastaTrabalho: function () { return "/proj/_decupar"; },
    lerMemoria: function () { return caixa.memoria; },
    salvarMemoria: function (patch) {
      Object.keys(patch).forEach(function (k) { caixa.memoria[k] = patch[k]; });
    },
    evalJsx: function () { return Promise.resolve("{}"); },
    jsonDe: function () { return { largura: 1920, altura: 1080, fps: 30 }; }
  };

  vm.runInContext(fs.readFileSync(path.join(H.V4, "gen.js"), "utf8"), mundo.contexto,
    { filename: path.join(H.V4, "gen.js") });

  return { caixa: caixa, disco: disco, runtime: VIBE.gen.runtime };
}

function motivo(promessa) {
  return promessa.then(function () { return "SEM ERRO"; },
    function (e) { return String((e && e.message) || e); });
}

test("chave salva depois de abrir o painel passa a valer — sem reabrir o Premiere", async function () {
  var painel = montarPainel("");            // abriu sem chave, como no caso vivo
  await motivo(painel.runtime.iniciar());

  assert.equal(painel.runtime.catalogo().video.length, 0, "sem chave o catálogo nasce vazio");

  painel.caixa.chave = "sk-or-v1-chave-nova";  // o editor salvou a chave em Ajustes

  var erro = await motivo(painel.runtime.promptAutomatico({}));
  assert.doesNotMatch(erro, /Falta configurar a chave/,
    "com a chave no .env a ação não pode mais alegar chave faltando");
  assert.match(erro, /IN e OUT/, "deve seguir para a próxima validação real (frames)");
});

test("o catálogo de modelos carrega assim que a chave aparece", async function () {
  var painel = montarPainel("");
  await motivo(painel.runtime.iniciar());
  painel.caixa.chave = "sk-or-v1-chave-nova";

  await motivo(painel.runtime.promptAutomatico({}));
  await new Promise(function (ok) { setTimeout(ok, 20); });

  assert.ok(painel.runtime.catalogo().video.length > 0,
    "a seleção de modelos tem que sair do vazio sem reabrir o painel");
  assert.ok(painel.caixa.pedidos.length > 0, "o catálogo foi de fato buscado na OpenRouter");
});

test("trocar a chave troca o cliente — a antiga não continua autenticando", async function () {
  var painel = montarPainel("sk-or-v1-chave-antiga");
  await motivo(painel.runtime.iniciar());
  painel.caixa.pedidos.length = 0;

  painel.caixa.chave = "sk-or-v1-chave-nova";
  await motivo(painel.runtime.promptAutomatico({}));
  await new Promise(function (ok) { setTimeout(ok, 20); });

  assert.ok(painel.caixa.pedidos.length > 0, "houve requisição depois da troca");
  painel.caixa.pedidos.forEach(function (p) {
    assert.equal(p.headers.Authorization, "Bearer sk-or-v1-chave-nova");
  });
});

test("sem chave nenhuma, a mensagem honesta continua sendo a de configurar", async function () {
  var painel = montarPainel("");
  await motivo(painel.runtime.iniciar());
  var erro = await motivo(painel.runtime.promptAutomatico({}));
  assert.match(erro, /Falta configurar a chave/);
});
