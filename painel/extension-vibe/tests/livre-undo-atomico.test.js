"use strict";
/* BUG-R2-04 (bancada Mac, 2026-08-21): Burst criou N passos de Undo e N
   ProjectItems no root. Um Cmd+Z tirou so um corte e nenhum ProjectItem.
   Take surpresa deixou o mesmo residuo mesmo quando o unico corte saiu.

   Este contrato roda o JSX real contra um Premiere falso que reproduz as duas
   pilhas independentes: Undo da timeline e arvore de ProjectItems. O gesto
   atomico do painel precisa zerar ambas em uma unica chamada. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var EDITAR_JSX = path.join(__dirname, "..", "..", "jsx", "editar.jsx");
var EFEITOS_JSX = path.join(__dirname, "..", "..", "jsx", "efeitos.jsx");
var LIVRE_JS = path.join(__dirname, "..", "js", "v4", "livre.js");

function colecao(itens, chave) {
  var out = {};
  Object.defineProperty(out, chave || "numItems", {
    configurable: true,
    get: function () { return itens.length; }
  });
  out.sincronizar = function () {
    Object.keys(out).forEach(function (k) { if (/^\d+$/.test(k)) { delete out[k]; } });
    itens.forEach(function (item, i) { out[i] = item; });
  };
  out.sincronizar();
  return out;
}

function ambienteInsercao() {
  var rootItens = [], undo = [], plantados = [], proximo = 0;
  var root = null;

  function removerDeArvore(item, pai) {
    var lista = pai._itens || [], i;
    for (i = 0; i < lista.length; i++) {
      if (lista[i] === item) { lista.splice(i, 1); pai.children.sincronizar(); return true; }
      if (lista[i]._itens && removerDeArvore(item, lista[i])) { return true; }
    }
    return false;
  }
  function itemProjeto(nome, tipo) {
    var filhos = [];
    var item = {
      name: nome,
      type: tipo,
      nodeId: "pi-" + (++proximo),
      _itens: filhos
    };
    item.children = colecao(filhos);
    item.moveBin = function (destino) {
      removerDeArvore(item, root);
      destino._itens.push(item);
      destino.children.sincronizar();
    };
    item.deleteBin = function () {
      if (item.type !== 2) { return; } // comportamento medido: subclipe nao sai direto
      removerDeArvore(item, root);
    };
    item.createBin = function (nomeBin) {
      var bin = itemProjeto(nomeBin, 2);
      filhos.push(bin); item.children.sincronizar(); return bin;
    };
    return item;
  }

  root = itemProjeto("ROOT", 2);
  root._itens = rootItens;
  root.children = colecao(rootItens);
  root.createBin = function (nomeBin) {
    var bin = itemProjeto(nomeBin, 2);
    rootItens.push(bin); root.children.sincronizar(); return bin;
  };

  var master = itemProjeto("C2374.MP4", 1);
  master.getMediaPath = function () { return "/brutos/C2374.MP4"; };
  master.createSubClip = function (nome) {
    var sub = itemProjeto(nome, 1);
    sub.getMediaPath = master.getMediaPath;
    rootItens.push(sub); root.children.sincronizar();
    return sub;
  };
  rootItens.push(master); root.children.sincronizar();

  var base = [{ projectItem: master, start: { seconds: 0 }, end: { seconds: 10 } }];
  var v1 = { clips: colecao(base), isLocked: function () { return false; } };
  var clipsV2 = [];
  var v2 = {
    clips: colecao(clipsV2),
    isLocked: function () { return false; },
    overwriteClip: function (sub, pos) {
      var inicio = Number(pos && pos.seconds !== undefined ? pos.seconds : pos);
      var clipe = { projectItem: sub, start: { seconds: inicio }, end: { seconds: inicio + 0.1 } };
      clipsV2.push(clipe); v2.clips.sincronizar(); plantados.push(clipe);
      undo.push(function () {
        var i = clipsV2.indexOf(clipe);
        if (i >= 0) { clipsV2.splice(i, 1); v2.clips.sincronizar(); }
      });
    }
  };
  var videos = [v1, v2];
  var seq = { sequenceID: "seq-burst", videoTracks: colecao(videos, "numTracks"),
    audioTracks: colecao([], "numTracks") };
  var sequences = colecao([seq], "numSequences");
  var qeProject = {
    undoStackIndex: function () { return undo.length; },
    undo: function () { var passo = undo.pop(); if (passo) { passo(); } }
  };
  var contexto = {
    console: console,
    Time: function () { this.seconds = 0; },
    $: { global: {}, os: "Macintosh", sleep: function () {} },
    app: { project: { activeSequence: seq, sequences: sequences, rootItem: root },
      enableQE: function () {} },
    qe: { project: qeProject },
    midiaCriarSessao: function () { return {}; },
    midiaAcharOuImportar: function () {
      return { item: master, "final": master.getMediaPath(), existe: true };
    }
  };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(EDITAR_JSX, "utf8"), contexto, { filename: EDITAR_JSX });

  function criados() {
    return rootItens.filter(function (item) {
      return String(item.name).indexOf("DECUPA.VIDEO VIDEO") >= 0;
    });
  }
  return { contexto: contexto, clipsV2: clipsV2, qe: qeProject, criados: criados };
}

function plano(n) {
  var out = [], i;
  for (i = 0; i < n; i++) {
    out.push({ t: i / 10, path: "/brutos/C2374.MP4", "in": 2, out: 2.1 });
  }
  return out;
}

function payloadOk(raw) {
  assert.match(String(raw), /^OK\s+\{/, "a operacao precisa devolver o recibo atomico: " + raw);
  return JSON.parse(String(raw).replace(/^OK\s+/, ""));
}

test("reproducao: Cmd+Z nativo tira so um segmento e deixa todos os ProjectItems", function () {
  var h = ambienteInsercao();
  assert.match(h.contexto.editarInserirClipes(JSON.stringify(plano(3)), "seq-burst"), /^OK/);
  assert.equal(h.clipsV2.length, 3);
  assert.equal(h.criados().length, 3);

  h.qe.undo();

  assert.equal(h.clipsV2.length, 2, "o Undo nativo reverte apenas o ultimo overwriteClip");
  assert.equal(h.criados().length, 3, "o Undo da timeline nao apaga subclipes do projeto");
});

test("Burst: um Desfazer tudo volta a timeline e remove todos os ProjectItems", function () {
  var h = ambienteInsercao();
  var feito = payloadOk(h.contexto.editarInserirClipes(JSON.stringify(plano(3)), "seq-burst"));
  assert.equal(feito.inseridos, 3);
  assert.ok(feito.undo, "o host precisa devolver o recibo da operacao");

  var resposta = payloadOk(h.contexto.editarDesfazerOperacao(JSON.stringify(feito.undo)));

  assert.equal(h.clipsV2.length, 0, "uma chamada desfaz todos os segmentos");
  assert.equal(h.criados().length, 0, "nenhum subclipe tecnico fica no root");
  assert.equal(resposta.residuos, 0);
});

test("Take surpresa: o mesmo gesto remove o corte unico e seu ProjectItem", function () {
  var h = ambienteInsercao();
  var feito = payloadOk(h.contexto.editarInserirClipes(JSON.stringify(plano(1)), "seq-burst"));
  assert.equal(h.clipsV2.length, 1);
  assert.equal(h.criados().length, 1);

  payloadOk(h.contexto.editarDesfazerOperacao(JSON.stringify(feito.undo)));

  assert.equal(h.clipsV2.length, 0);
  assert.equal(h.criados().length, 0);
});

function ambienteUndoFlash() {
  var efeitos = ["Desvio cromatico", "Desfoque direcional"];
  var undo = [
    function () { efeitos.splice(0, 1); },
    function () { efeitos.splice(0, 1); }
  ];
  var seq = { sequenceID: "seq-flash" };
  var contexto = {
    console: console,
    $: { global: {}, sleep: function () {} },
    app: { project: { activeSequence: seq }, enableQE: function () {} },
    qe: { project: {
      undoStackIndex: function () { return undo.length; },
      undo: function () { var passo = undo.pop(); if (passo) { passo(); } }
    } }
  };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(EFEITOS_JSX, "utf8"), contexto, { filename: EFEITOS_JSX });
  return { contexto: contexto, efeitos: efeitos };
}

test("Flash: um Desfazer tudo reverte os dois componentes", function () {
  var h = ambienteUndoFlash();
  var recibo = { sequenceID: "seq-flash", antes: 0, depois: 2, limite: 4 };

  var resposta = payloadOk(h.contexto.fxDesfazerAtomico(JSON.stringify(recibo)));

  assert.equal(h.efeitos.length, 0, "a chamada unica consome todos os passos do Flash");
  assert.equal(resposta.passos, 2);
});

test("painel oferece botao Desfazer tudo e nao promete Ctrl+Z", async function () {
  var toasts = [], chamadas = [];
  var VIBE = { ui: { toast: function (texto, tom, opts) {
    toasts.push({ texto: texto, tom: tom, opts: opts });
  } }, icons: {}, estado: {}, env: { isCEP: true,
    atalhoDesfazer: function () { return "Ctrl+Z"; } },
    ponte: { CANCELADO: {}, evalJsx: function (fn, args, file) {
      chamadas.push({ fn: fn, args: args, file: file });
      return Promise.resolve('OK {"passos":3,"removidos":3,"residuos":0}');
    }, parseOk: function (r) { return String(r).replace(/^OK\s+/, ""); } } };
  var contexto = { window: { VIBE: VIBE }, document: {}, console: console,
    Promise: Promise, JSON: JSON, Object: Object, Array: Array, Number: Number,
    String: String, Error: Error, Math: Math, Date: Date, isFinite: isFinite,
    setTimeout: function () { return 0; }, clearTimeout: function () {} };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(LIVRE_JS, "utf8"), contexto, { filename: LIVRE_JS });

  var retorno = VIBE.oferecerDesfazerAtomico("inseri 3 cortes", { antes: 0, depois: 3 },
    "editarDesfazerOperacao", "J:/repo/jsx/editar.jsx");
  assert.doesNotMatch(retorno.texto, /Ctrl\+Z|Cmd\+Z/i);
  assert.match(retorno.texto, /Desfazer tudo/);
  assert.match(toasts[0].texto, /Operação concluída/i,
    "o toast fixo precisa ser curto para caber no painel estreito");
  assert.ok(toasts[0].texto.length < 64, "o texto do botão não pode estourar os 420px do CEP");
  assert.equal(toasts[0].opts.acao.rotulo, "Desfazer tudo");

  toasts[0].opts.acao.aoClicar();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].fn, "editarDesfazerOperacao");
  assert.match(toasts[toasts.length - 1].texto, /zero res[ií]duo/i);
});
