"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var EDITAR = path.join(__dirname, "..", "..", "jsx", "editar.jsx");
var PONTE = path.join(__dirname, "..", "js", "v4", "ponte.js");

function clipe(caminho, inicio, fim) {
  return {
    projectItem: {
      nodeId: "midia-" + inicio,
      getMediaPath: function () { return caminho; }
    },
    nodeId: "clip-" + inicio,
    start: { seconds: inicio },
    end: { seconds: fim },
    inPoint: { seconds: 0 },
    outPoint: { seconds: fim - inicio }
  };
}

function faixa(clipes, aoInserir) {
  clipes.numItems = clipes.length;
  return {
    clips: clipes,
    isLocked: function () { return false; },
    overwriteClip: function (item, inicio) {
      var s = typeof inicio === "number" ? inicio : inicio.seconds;
      if (aoInserir) { aoInserir(item, s, clipes); }
      clipes.numItems = clipes.length;
    }
  };
}

function carregar(seq, midiaFn) {
  var contexto = {
    $: { global: {} },
    app: { project: { activeSequence: seq } },
    midiaAcharOuImportar: midiaFn,
    Time: function () { this.seconds = 0; },
    Object: Object,
    Array: Array,
    Number: Number,
    String: String,
    Math: Math,
    Date: Date,
    Error: Error,
    RegExp: RegExp,
    Boolean: Boolean,
    parseFloat: parseFloat,
    parseInt: parseInt,
    isNaN: isNaN
  };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(EDITAR, "utf8"), contexto, { filename: EDITAR });
  return contexto.$.global.editarInserirNarracao;
}

test("mesmo arquivo já na timeline retorna o clipe real sem importar nem duplicar", function () {
  var chamadas = 0;
  var existente = clipe("C:/trabalho/narracao/narr_001.wav", 4.25, 6.25);
  var tracks = [faixa([existente])];
  tracks.numTracks = tracks.length;
  var seq = {
    sequenceID: "seq-1",
    audioTracks: tracks,
    getPlayerPosition: function () { return { seconds: 12.5 }; }
  };
  var fn = carregar(seq, function () { chamadas++; return null; });
  var bruto = fn("C:/TRABALHO/narracao/narr_001.wav");
  assert.match(bruto, /^OK /);
  assert.equal(chamadas, 0);
  assert.deepEqual(JSON.parse(bruto.slice(3)), { track: 0, inicio: 4.25 });
});

test("insere no CTI na primeira faixa livre e usa o bin DECUPA.VIDEO ▸ NARRAÇÃO", function () {
  var binRecebido = "";
  var caminho = "C:/trabalho/narracao/narr_002.wav";
  var pit = {
    nodeId: "narr-2",
    getMediaPath: function () { return caminho; },
    getOutPoint: function () { return { seconds: 2 }; },
    clearInPoint: function () {},
    clearOutPoint: function () {}
  };
  var ocupada = faixa([clipe("C:/fala.wav", 12, 20)]);
  var livres = [];
  var livre = faixa(livres, function (item, inicio, lista) {
    lista.push(clipe(item.getMediaPath(), inicio, inicio + 2));
  });
  var tracks = [ocupada, livre];
  tracks.numTracks = tracks.length;
  var seq = {
    sequenceID: "seq-2",
    audioTracks: tracks,
    getPlayerPosition: function () { return { seconds: 12.5 }; }
  };
  var fn = carregar(seq, function (pedido, bin) {
    binRecebido = bin;
    return { item: pit, existe: true, "final": pedido };
  });
  var bruto = fn(caminho);
  assert.match(bruto, /^OK /);
  assert.equal(binRecebido, "DECUPA.VIDEO ▸ NARRAÇÃO");
  assert.deepEqual(JSON.parse(bruto.slice(3)), { track: 1, inicio: 12.5 });
  assert.equal(livres.length, 1);
});

test("a ponte carrega midia.jsx e tem inserção simulada no navegador", function () {
  var fonte = fs.readFileSync(PONTE, "utf8");
  assert.match(fonte, /fn === "editarInserirNarracao"/);
  assert.match(fonte, /case "editarInserirNarracao"/);
});
