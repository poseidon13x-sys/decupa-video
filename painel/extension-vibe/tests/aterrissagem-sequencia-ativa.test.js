"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var JSX = path.join(__dirname, "..", "..", "jsx", "criar_sequencia.jsx");

function fonteJsx() {
  return fs.readFileSync(JSX, "utf8")
    .replace(/^[ \t]*#(target|include|includepath|script|strict|engine)\b[^\n]*/gm, "");
}

function sequenciasFake() {
  var seqs = [];
  var copia = null;
  var original = {
    name: "CLIENTE PILULA 03",
    sequenceID: "seq-a",
    projectItem: { nodeId: "node-a", name: "CLIENTE PILULA 03" },
    clone: function () {
      copia = {
        name: "CLIENTE PILULA 03 Copy",
        sequenceID: "seq-b",
        projectItem: { nodeId: "node-b", name: "CLIENTE PILULA 03 Copy" }
      };
      seqs.push(copia);
      seqs.numSequences = seqs.length;
    }
  };
  seqs.push(original);
  seqs.numSequences = seqs.length;
  return { lista: seqs, copia: function () { return copia; } };
}

function carregar() {
  var fake = sequenciasFake();
  var aberturas = [];
  var projeto = {
    sequences: fake.lista,
    activeSequence: null,
    openSequence: function (id) {
      aberturas.push(String(id));
      for (var i = 0; i < fake.lista.length; i++) {
        if (String(fake.lista[i].sequenceID) === String(id)) {
          projeto.activeSequence = fake.lista[i];
          break;
        }
      }
    }
  };
  var ctx = {
    $: { global: {} }, app: { project: projeto },
    Object: Object, Array: Array, Number: Number, String: String, Math: Math,
    Date: Date, Error: Error, RegExp: RegExp, Boolean: Boolean,
    parseFloat: parseFloat, parseInt: parseInt, isNaN: isNaN, isFinite: isFinite
  };
  vm.createContext(ctx);
  vm.runInContext(fonteJsx(), ctx, { filename: JSX });
  return { ctx: ctx, projeto: projeto, fake: fake, aberturas: aberturas };
}

test("BUG-R2-06: duplicar abre a cópia pela API nativa e devolve a identidade ativa relida",
  function () {
    var amb = carregar();
    var cru = String(amb.ctx.criarDuplicarSequencia("seq-a", "DECUPA.VIDEO ▸ EDIÇÃO B"));
    assert.match(cru, /^OK\s/);
    var recibo = JSON.parse(cru.replace(/^OK\s/, ""));

    assert.deepEqual(amb.aberturas, ["seq-b"], "openSequence recebe a identidade da cópia");
    assert.equal(amb.projeto.activeSequence, amb.fake.copia(),
      "a cópia virou activeSequence no host");
    assert.equal(recibo.id, "seq-b");
    assert.equal(recibo.aberta, true);
    assert.equal(recibo.ativaId, "seq-b");
    assert.equal(recibo.ativaNome, "DECUPA.VIDEO ▸ EDIÇÃO B");
  });
