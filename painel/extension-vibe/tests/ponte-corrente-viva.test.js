"use strict";
// Regressao 21/ago: heartbeat recente e so um sinal de atividade. Um lote
// terminal ou cujo PID morreu precisa liberar a retomada imediatamente.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var PONTE = path.resolve(__dirname, "..", "js", "v4", "ponte.js");
var CODIGO = fs.readFileSync(PONTE, "utf8");

function carregar(pidVivo, fsInjetado) {
  var fakeFs = fsInjetado || {
    mkdirSync: function () {}, readdirSync: function () { return []; },
    existsSync: function () { return false; }, statSync: function () { throw new Error("ENOENT"); }
  };
  var cp = { spawn: function () { throw new Error("nao deveria disparar"); } };
  var VIBE = {
    env: {
      fs: fakeFs, path: {}, isCEP: true, isMac: false,
      cep: { evalScript: function () {} },
      join: function () { return Array.prototype.slice.call(arguments).join("/"); },
      dirname: function (p) { return String(p).replace(/\/[^/]*$/, ""); }
    },
    config: {
      PROJECT: "C:/DECUPA", TMP: "C:/tmp", JSX: "C:/jsx", BRAIN: "C:/brain",
      VENV_PY: "python", PY_MAIN: "python", PY_MAIN_ARGS: []
    },
    estado: { dados: function () { return {}; }, patch: function () {} },
    ui: { toast: function () {} }
  };
  var janela = {
    VIBE: VIBE,
    cep_node: { require: function () { return cp; } },
    addEventListener: function () {}
  };
  janela.window = janela;
  var contexto = {
    window: janela,
    localStorage: {
      length: 0, getItem: function () { return null; }, setItem: function () {},
      key: function () { return null; }
    },
    process: {
      env: {},
      kill: function () {
        if (pidVivo) { return; }
        var erro = new Error("ESRCH"); erro.code = "ESRCH"; throw erro;
      }
    },
    Promise: Promise, Date: Date, JSON: JSON, Object: Object, Array: Array,
    Number: Number, String: String, Error: Error, RegExp: RegExp, Math: Math,
    isFinite: isFinite, parseInt: parseInt, setTimeout: setTimeout,
    clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
    console: console
  };
  vm.createContext(contexto);
  vm.runInContext(CODIGO, contexto, { filename: PONTE });
  return VIBE.ponte.corrente;
}

test("lote terminal nunca esta vivo mesmo com heartbeat recente", function () {
  var corrente = carregar(true);
  ["concluida", "erro", "cancelada"].forEach(function (fase) {
    assert.equal(corrente.viva({
      pid: 321, heartbeat: new Date().toISOString(), estado: { fase: fase }
    }), false, fase);
  });
});

test("heartbeat recente com PID morto libera a retomada", function () {
  var corrente = carregar(false);
  assert.equal(corrente.viva({
    pid: 321, heartbeat: new Date().toISOString(), estado: { fase: "movimento" }
  }), false);
});

test("processo vivo, fase ativa e heartbeat recente continuam protegidos", function () {
  var corrente = carregar(true);
  assert.equal(corrente.viva({
    pid: 321, heartbeat: new Date().toISOString(), estado: { fase: "movimento" }
  }), true);
});

test("reencontra a decupagem concluida mais nova com XML real no material", function () {
  var raiz = "D:/EVENTO/_decupar/lotes";
  var planos = {};
  planos[raiz + "/lote-brutos/corrente.json"] = {
    idLote: "lote-brutos", destino: "D:/EVENTO",
    etapas: { backup: true, proxies: false, movimento: false, fala: false },
    estado: { fase: "concluida" }, saidas: { xmls: [] }
  };
  planos[raiz + "/lote-antigo/corrente.json"] = {
    idLote: "lote-antigo", destino: "D:/EVENTO",
    etapas: { backup: false, proxies: false, movimento: true, fala: false },
    estado: { fase: "concluida" }, saidas: { xmls: ["D:/EVENTO/antigo.xml"] }
  };
  planos[raiz + "/lote-novo/corrente.json"] = {
    idLote: "lote-novo", destino: "D:/EVENTO",
    etapas: { backup: false, proxies: false, movimento: true, fala: false },
    estado: { fase: "concluida" }, saidas: { xmls: ["D:/EVENTO/novo.xml"] }
  };
  var fakeFs = {
    mkdirSync: function () {},
    readdirSync: function (p) {
      return p === raiz ? ["lote-brutos", "lote-antigo", "lote-novo"] : [];
    },
    existsSync: function (p) {
      return p === raiz || !!planos[p] || p === "D:/EVENTO/novo.xml";
    },
    readFileSync: function (p) { return JSON.stringify(planos[p]); },
    statSync: function (p) {
      return { mtimeMs: p.indexOf("lote-novo") >= 0 ? 300 :
        (p.indexOf("lote-antigo") >= 0 ? 200 : 100) };
    }
  };
  var corrente = carregar(false, fakeFs);

  var achado = corrente.encontrarDecupagem("D:/EVENTO");

  assert.equal(achado.idLote, "lote-novo");
  assert.equal(achado.caminhoPlano, raiz + "/lote-novo/corrente.json");
});
