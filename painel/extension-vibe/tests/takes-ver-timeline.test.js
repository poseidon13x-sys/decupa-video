"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var JSX = path.join(__dirname, "..", "..", "jsx", "takes.jsx");
var TICKS_POR_S = 254016000000;

function fonteJsx() {
  return fs.readFileSync(JSX, "utf8")
    .replace(/^[ \t]*#(target|include|includepath|script|strict|engine)\b[^\n]*/gm, "");
}

function lista(itens, nomeContagem) {
  var arr = itens.slice();
  arr[nomeContagem] = arr.length;
  return arr;
}

function clipe(item, inS, outS, inicioS) {
  return {
    nodeId: "track-take-1",
    projectItem: item,
    inPoint: { seconds: inS },
    outPoint: { seconds: outS },
    start: { seconds: inicioS },
    selecionado: false,
    setSelected: function (valor) { this.selecionado = !!valor; }
  };
}

function sequencia(nome, id, clipes) {
  var track = { clips: lista(clipes || [], "numItems") };
  return {
    name: nome,
    sequenceID: id,
    videoTracks: lista([track], "numTracks"),
    posicoes: [],
    setPlayerPosition: function (ticks) { this.posicoes.push(String(ticks)); }
  };
}

function carregar(cenario) {
  var seqs = lista(cenario.sequencias, "numSequences");
  var projeto = {
    sequences: seqs,
    activeSequence: cenario.ativa,
    rootItem: {
      findItemsMatchingMediaPath: function (p) {
        return cenario.itensPorCaminho[String(p).toLowerCase()] || [];
      }
    },
    openSequence: function (id) {
      for (var i = 0; i < seqs.length; i++) {
        if (String(seqs[i].sequenceID) === String(id)) {
          projeto.activeSequence = seqs[i];
          return;
        }
      }
    }
  };
  var ctx = {
    $: { global: {} }, app: { project: projeto },
    File: function () { this.exists = false; },
    Object: Object, Array: Array, Number: Number, String: String, Math: Math,
    Date: Date, Error: Error, RegExp: RegExp, Boolean: Boolean,
    parseFloat: parseFloat, parseInt: parseInt, isNaN: isNaN, isFinite: isFinite
  };
  vm.createContext(ctx);
  vm.runInContext(fonteJsx(), ctx, { filename: JSX });
  return { fn: ctx.$.global.takesVerNaTimeline, projeto: projeto };
}

test("BUG-R2-07: acha original/proxy na copia ativa mesmo com o take aparado mais de 0,35 s", function () {
  var original = "F:/CARD/A001.MOV";
  var proxy = "F:/PROXIES/A001_Proxy.mov";
  var itemOriginal = { nodeId: "item-original" };
  var itemDaTimeline = {
    nodeId: "item-da-timeline",
    hasProxy: function () { return true; },
    getMediaPath: function () { return proxy; },
    getProxyPath: function () { return proxy; }
  };
  var takeNaCopia = clipe(itemDaTimeline, 11.2, 13.5, 42);
  var derivadaDoNome = sequencia("DECUPADO_OURO", "seq-decupado", []);
  var copiaAtiva = sequencia("CORTE DO EDITOR", "seq-edicao", [takeNaCopia]);
  var h = carregar({
    sequencias: [derivadaDoNome, copiaAtiva],
    ativa: copiaAtiva,
    itensPorCaminho: { "f:/card/a001.mov": [itemOriginal] }
  });

  var recibo = String(h.fn("DECUPADO_OURO", original, "10", proxy, "14"));

  assert.match(recibo, /^OK_ACHADO\|/, "a busca caiu como nao achado: " + recibo);
  var identidade = JSON.parse(recibo.replace(/^OK_ACHADO\|/, ""));
  assert.equal(identidade.origemOriginal, original, "o recibo perdeu a identidade canonica do original");
  assert.equal(identidade.sequenciaId, "seq-edicao");
  assert.equal(identidade.mediaNodeId, "item-da-timeline");
  assert.equal(identidade.trackItemId, "track-take-1");
  assert.equal(h.projeto.activeSequence, copiaAtiva, "nao revelou o take na copia que o editor esta usando");
  assert.equal(takeNaCopia.selecionado, true, "o clipe correto nao foi selecionado");
  assert.deepEqual(copiaAtiva.posicoes, [String(42 * TICKS_POR_S)], "o cursor nao foi ao inicio do clipe");
  assert.deepEqual(derivadaDoNome.posicoes, [], "mexeu na sequencia derivada do nome sem achar o take nela");
});

test("BUG-R2-07: quando o take nao existe, informa a falta sem mover cursor algum", function () {
  var seq = sequencia("DECUPADO_OURO", "seq-decupado", []);
  var h = carregar({ sequencias: [seq], ativa: seq, itensPorCaminho: {} });

  var recibo = String(h.fn("DECUPADO_OURO", "F:/CARD/AUSENTE.MOV", "7", "", "9"));

  assert.match(recibo, /^OK_NAO_ACHADO/);
  assert.deepEqual(seq.posicoes, [], "fingiu localizar movendo o cursor para o in bruto");
});
