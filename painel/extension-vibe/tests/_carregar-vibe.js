"use strict";
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var RAIZ = path.resolve(__dirname, "..", "..");
var V4 = path.join(RAIZ, "extension-vibe", "js", "v4");

function localStorageFake() {
  var dados = {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(dados, k) ? dados[k] : null; },
    setItem: function (k, v) { dados[k] = String(v); },
    removeItem: function (k) { delete dados[k]; },
    clear: function () { dados = {}; }
  };
}

function carregarVibe(nomes, extras) {
  var janela = { VIBE: {}, localStorage: localStorageFake() };
  janela.window = janela;
  var contexto = {
    window: janela,
    localStorage: janela.localStorage,
    console: console,
    Promise: Promise,
    Buffer: Buffer,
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
    isNaN: isNaN,
    parseInt: parseInt,
    parseFloat: parseFloat,
    encodeURI: encodeURI,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout
  };
  Object.keys(extras || {}).forEach(function (k) {
    contexto[k] = extras[k];
    if (k !== "window") { janela[k] = extras[k]; }
  });
  contexto.global = contexto;
  vm.createContext(contexto);
  nomes.forEach(function (nome) {
    var arquivo = path.join(V4, nome);
    vm.runInContext(fs.readFileSync(arquivo, "utf8"), contexto, { filename: arquivo });
  });
  return { contexto: contexto, window: janela, VIBE: janela.VIBE };
}

// WP5a — a aba Produzir passou a ter UM modo (a Fila): «✍ Manual» saiu de
// `VIBE.produzir.MODOS` e `trocarModo` normaliza qualquer outro valor pra
// "fila". A LINHA das 8 etapas continua no código (`produzir-ui::linhaDaEtapa`)
// e é por ela que estes harnesses montam o corpo REAL de cada etapa fora do
// card da Fila — um host limpo, uma etapa por vez.
//
// Reativar o Manual aqui é declarar isso em voz alta: é ambiente de teste, e
// nada no produto volta a pintar o interruptor (MODOS nasce com um item só a
// cada carga do módulo, e cada `carregarVibe` cria um realm novo).
//
// HARNESS DE CORPO, não modo do produto: ele monta os corpos das etapas fora
// do host real (Fila / popup da aba Livre) — no produto, `pintarCorpo` sai
// cedo no modo «fila» e nenhuma `pz-etapa-cab` chega a ser pintada. Migrar
// estes testes para o host real é ITEM ABERTO.
function manualDeTeste(VIBE) {
  var modos = VIBE && VIBE.produzir && VIBE.produzir.MODOS;
  if (!modos) { return false; }
  for (var i = 0; i < modos.length; i++) {
    if (modos[i] && modos[i].id === "manual") { return true; }
  }
  modos.push({ id: "manual", rotulo: "✍ Manual", apoio: "cada etapa na sua mão" });
  return true;
}

module.exports = { RAIZ: RAIZ, V4: V4, carregarVibe: carregarVibe,
  localStorageFake: localStorageFake, manualDeTeste: manualDeTeste };
