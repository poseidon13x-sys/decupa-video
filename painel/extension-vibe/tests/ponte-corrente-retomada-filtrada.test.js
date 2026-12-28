"use strict";
// wp7c/C3 — «refazer etapa» é retomada FILTRADA: a ponte grava
// plano.retomada = {elos:[...]} no corrente.json ANTES do respawn, e o maestro
// (corrente.py::executar) roda só esses elos, preservando as saídas dos outros.
// Sem filtro, a retomada continua sendo a de sempre — e o campo é apagado, pra
// um plano velho com filtro parado no disco nunca contaminar a rodada nova.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var PONTE = path.resolve(__dirname, "..", "js", "v4", "ponte.js");
var CODIGO = fs.readFileSync(PONTE, "utf8");
var CAMINHO = "D:/EVENTO/_decupar/lotes/lote-1/corrente.json";

// disco em memória: escrever de verdade (writeFileSync + renameSync, como o
// escreverArquivoAtomico faz) e ler de volta o JSON é o que prova o contrato.
function discoFalso(planoInicial) {
  var arquivos = {};
  arquivos[CAMINHO] = JSON.stringify(planoInicial);
  return {
    arquivos: arquivos,
    mkdirSync: function () {},
    readdirSync: function () { return []; },
    existsSync: function (p) { return Object.prototype.hasOwnProperty.call(arquivos, p); },
    readFileSync: function (p) { return arquivos[p]; },
    writeFileSync: function (p, txt) { arquivos[p] = String(txt); },
    copyFileSync: function (de, para) { arquivos[para] = arquivos[de]; },
    renameSync: function (de, para) { arquivos[para] = arquivos[de]; delete arquivos[de]; },
    unlinkSync: function (p) { delete arquivos[p]; },
    statSync: function () { throw new Error("ENOENT"); }
  };
}

function carregar(disco) {
  var spawns = [];
  var cp = {
    spawn: function (exe, args) {
      spawns.push({ exe: exe, args: args });
      return { pid: 4242, unref: function () {} };
    }
  };
  var VIBE = {
    env: {
      fs: disco, path: {}, isCEP: true, isMac: false,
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
    process: { env: {}, kill: function () { var e = new Error("ESRCH"); e.code = "ESRCH"; throw e; } },
    Promise: Promise, Date: Date, JSON: JSON, Object: Object, Array: Array,
    Number: Number, String: String, Error: Error, RegExp: RegExp, Math: Math,
    isFinite: isFinite, parseInt: parseInt, setTimeout: setTimeout,
    clearTimeout: clearTimeout, setInterval: setInterval, clearInterval: clearInterval,
    console: console
  };
  vm.createContext(contexto);
  vm.runInContext(CODIGO, contexto, { filename: PONTE });
  return { corrente: VIBE.ponte.corrente, spawns: spawns };
}

function planoConcluido(extra) {
  var p = {
    versao: 1, idLote: "lote-1", filaId: "producao-lote-1",
    destino: "D:/EVENTO", caminhoPlano: CAMINHO,
    etapas: { backup: true, proxies: true, movimento: true, fala: false,
      resumo: true, ideia: true },
    estado: { fase: "concluida", erro: null, porArquivo: {},
      pendencias: [{ elo: "resumo", motivo: "a IA respondeu fora do formato" }] },
    saidas: { resumo_evento: { erro: "a IA respondeu fora do formato" } },
    pid: 0, heartbeat: ""
  };
  for (var k in (extra || {})) { p[k] = extra[k]; }
  return p;
}
function ref() {
  return { destino: "D:/EVENTO", idLote: "lote-1", caminhoPlano: CAMINHO };
}
function lido(disco) { return JSON.parse(disco.arquivos[CAMINHO]); }

test("retomar com elos grava plano.retomada no corrente.json antes do respawn", async function () {
  var disco = discoFalso(planoConcluido());
  var amb = carregar(disco);

  await amb.corrente.retomar(ref(), { elos: ["resumo"] });

  var plano = lido(disco);
  assert.deepEqual(plano.retomada, { elos: ["resumo"] },
    "o maestro lê o filtro do próprio plano");
  assert.equal(plano.estado.fase, "retomando", "a fase da partida continua honesta");
  assert.equal(plano.pid, 0);
  assert.equal(plano.heartbeat, "");
  assert.ok(/^preparacao-lote-1-retomada-\d+$/.test(plano.filaId), plano.filaId);
  assert.equal(amb.spawns.length, 1, "e só então o maestro é repartido");
  assert.ok(amb.spawns[0].args.join(" ").indexOf("corrente.py") >= 0);
  assert.deepEqual(plano.saidas.resumo_evento, { erro: "a IA respondeu fora do formato" },
    "a ponte não mexe nas saídas: quem recarimba é o brain");
});

test("retomar SEM elos é a retomada de sempre — e apaga um filtro velho do disco",
  async function () {
    var disco = discoFalso(planoConcluido({ retomada: { elos: ["ideia"] } }));
    var amb = carregar(disco);

    await amb.corrente.retomar(ref());

    var plano = lido(disco);
    assert.equal(plano.retomada, null,
      "sem filtro a fila inteira retoma: um resto de plano velho contaminaria a rodada");
    assert.equal(plano.estado.fase, "retomando");
    assert.equal(amb.spawns.length, 1);
  });

test("o filtro só aceita resumo/ideia — elo de fora não vira retomada torta", async function () {
  var disco = discoFalso(planoConcluido());
  var amb = carregar(disco);

  await amb.corrente.retomar(ref(), { elos: ["proxies", "resumo", "backup", "resumo"] });

  assert.deepEqual(lido(disco).retomada, { elos: ["resumo"] },
    "elos que dependem do manifesto ficam fora, e nada se repete");
});

test("lista vazia (ou sem elos) = retomada completa, nunca uma retomada que não roda nada",
  async function () {
    var disco = discoFalso(planoConcluido());
    var amb = carregar(disco);
    await amb.corrente.retomar(ref(), { elos: [] });
    assert.equal(lido(disco).retomada, null);

    var disco2 = discoFalso(planoConcluido());
    var amb2 = carregar(disco2);
    await amb2.corrente.retomar(ref(), { elos: ["proxies"] });
    assert.equal(lido(disco2).retomada, null, "só elos inválidos = sem filtro");
    assert.equal(amb2.spawns.length, 1);
  });
