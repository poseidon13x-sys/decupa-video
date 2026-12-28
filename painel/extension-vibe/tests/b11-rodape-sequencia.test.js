"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");
var H = require("./_carregar-vibe.js");

function carregarGenSemSequencia() {
  var assinantesContexto = [];
  var toasts = [];
  var falhasResolvidas = [];
  var VIBE = {
    gen: {},
    env: { isCEP: false, fs: null },
    config: { TMP: "C:/tmp/decupar_work" },
    ponte: {
      projetoInfo: function () {
        return Promise.resolve({ id: "projeto-1", path: "C:/projeto/teste.prproj" });
      },
      projetoAtual: function () { return { id: "projeto-1" }; },
      pastaTrabalho: function () { return "C:/projeto/_decupar/projeto-1"; },
      lerMemoria: function () { return {}; },
      salvarMemoria: function () { return {}; },
      evalJsx: function (nome) {
        if (nome === "genInfo") {
          return Promise.reject(new Error(
            "Nenhuma sequ\u00eancia ativa. Abre uma sequ\u00eancia no Premiere."
          ));
        }
        return Promise.resolve({});
      },
      jsonDe: function (valor) { return valor; }
    },
    ui: {
      toast: function () { toasts.push(Array.prototype.slice.call(arguments)); }
    },
    estado: {
      sucessoFalha: function (id) { falhasResolvidas.push(id); }
    },
    sequenceContext: {
      assinar: function (fn) { assinantesContexto.push(fn); }
    },
    acoes: {},
    tools: {}
  };
  var janela = { VIBE: VIBE };
  janela.window = janela;
  var contexto = {
    window: janela,
    console: console,
    Promise: Promise,
    JSON: JSON,
    Object: Object,
    Array: Array,
    Number: Number,
    String: String,
    Boolean: Boolean,
    Math: Math,
    Date: Date,
    Error: Error,
    RegExp: RegExp,
    isFinite: isFinite,
    parseInt: parseInt,
    parseFloat: parseFloat,
    encodeURI: encodeURI,
    setTimeout: function () { return 1; },
    clearTimeout: function () {}
  };
  vm.createContext(contexto);
  ["gen-prompt.js", "gen-api.js", "gen-estado.js", "gen.js"].forEach(function (nome) {
    var arquivo = path.join(H.V4, nome);
    vm.runInContext(fs.readFileSync(arquivo, "utf8"), contexto, { filename: arquivo });
  });
  return {
    VIBE: VIBE,
    assinantesContexto: assinantesContexto,
    toasts: toasts,
    falhasResolvidas: falhasResolvidas
  };
}

test("B11: a sequ\u00eancia voltou, ent\u00e3o o rodap\u00e9 encerra s\u00f3 o erro que dizia que ela faltava",
  function () {
    var amb = carregarGenSemSequencia();
    return amb.VIBE.gen.runtime.iniciar().then(function () {
      assert.fail("o GEN n\u00e3o podia iniciar sem sequ\u00eancia");
    }, function () {
      assert.equal(amb.toasts.length, 1);
      assert.equal(amb.toasts[0][0],
        "N\u00e3o deu: Nenhuma sequ\u00eancia ativa. Abre uma sequ\u00eancia no Premiere.");
      assert.equal(amb.toasts[0][1], "erro");
      assert.equal(amb.toasts[0][2].falha.id, "gen-sem-sequencia",
        "o rodap\u00e9 precisa saber qual condi\u00e7\u00e3o deixou o erro aberto");

      assert.equal(amb.assinantesContexto.length, 1,
        "o GEN precisa ouvir a mesma leitura que atualiza o cabe\u00e7alho");
      amb.assinantesContexto[0]({ tipo: "projeto-pronto", projectId: "projeto-1" });
      assert.deepEqual(amb.falhasResolvidas, [],
        "projeto pronto ainda n\u00e3o prova que existe sequ\u00eancia aberta");

      amb.assinantesContexto[0]({
        tipo: "contexto",
        contexto: { projectId: "projeto-1", sequenceID: "seq-ouro", nome: "DECUPADO_OURO_01" }
      });
      assert.deepEqual(amb.falhasResolvidas, ["gen-sem-sequencia"],
        "a fotografia v\u00e1lida deve limpar somente a falha que ela resolveu");
    });
  });
