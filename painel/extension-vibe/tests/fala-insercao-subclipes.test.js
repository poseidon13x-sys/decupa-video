"use strict";
/* A4 ao vivo (26/08, «[IDEIA C]»): o bloco 1 morria em «não consegui preparar o
   bloco 1 (subclipe)» sem dizer por quê. Causa: os subclipes eram criados na
   fase 2, DEPOIS de resolver/importar a mídia dos outros blocos — a referência
   do item (recém-importado de K:, porque o nome P1054686.MOV deixou de ser único
   no projeto depois dos subclipes da rodada anterior) ficava velha/ainda não
   pronta e createSubClip devolvia vazio. Agora: subclipes preparados LOGO
   depois de resolver cada bloco, retentativa no mesmo item, dois nomes
   distintos por bloco e o motivo real na falha. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var raiz = require("./_carregar-vibe.js");
var EDITAR_JSX = path.join(raiz.RAIZ, "jsx", "editar.jsx");

function colecao(itens) {
  var out = {};
  Object.defineProperty(out, "numItems", { get: function () { return itens.length; } });
  Object.defineProperty(out, "_itens", { get: function () { return itens; } });
  out.sincronizar = function () {
    var k;
    for (k in out) { if (Object.prototype.hasOwnProperty.call(out, k) && /^\d+$/.test(k)) { delete out[k]; } }
    for (k = 0; k < itens.length; k++) { out[k] = itens[k]; }
  };
  out.sincronizar();
  return out;
}
function trilha(nome) {
  var itens = [], clips = colecao(itens), tr;
  tr = { nome: nome, clips: clips, isLocked: function () { return false; },
    overwriteClip: function (sub, pos) {
      var t = Number(pos && pos.seconds != null ? pos.seconds : pos) || 0;
      var it = { projectItem: sub, start: { seconds: t }, end: { seconds: t + (Number(sub._dur) || 0) } };
      it.setSelected = function () {}; it.remove = function () { itens.splice(itens.indexOf(it), 1); clips.sincronizar(); };
      itens.push(it); clips.sincronizar();
    } };
  return tr;
}
function tracks(lista) {
  var out = {};
  Object.defineProperty(out, "numTracks", { get: function () { return lista.length; } });
  lista.forEach(function (t, i) { out[i] = t; });
  return out;
}
/* host com registro de nomes (nome repetido → createSubClip devolve null),
   referências que ficam VELHAS quando outra mídia é importada, e item recém-
   importado que só fica pronto depois de `prontoApos` chamadas. */
function host(cfg) {
  cfg = cfg || {};
  var nomes = {}, wrappers = [], chamadas = [], resolucoes = [], subs = 0;
  var seq = { sequenceID: "st-1", name: "X [IDEIA C]", videoTracks: tracks([trilha("V1")]), audioTracks: tracks([trilha("A1")]),
    timebase: String(254016000000 / 25), linkSelection: function () {} };
  var estado = {};   // por caminho: {tentativasAteProntо}
  function wrapper(p) {
    var w = { name: p.split("/").pop(), nodeId: "m-" + p, _stale: false, _chamadas: 0,
      getMediaPath: function () { return p; },
      hasProxy: function () { return !!(cfg.proxy && cfg.proxy[p]); },
      createSubClip: function (nome, t0, t1, hb, tv, ta) {
        chamadas.push({ path: p, nome: nome, tv: tv, ta: ta, stale: w._stale });
        if (w._stale) { throw new Error("referência do item ficou velha (import posterior)"); }
        if (nomes[nome]) { return null; }
        var pend = cfg.pendente && cfg.pendente[p];
        if (pend && (estado[p] = (estado[p] || 0) + 1) <= pend) { return null; }
        if (cfg.explodir && cfg.explodir[p]) { throw new Error(cfg.explodir[p]); }
        nomes[nome] = 1; subs++;
        return { name: nome, nodeId: "sub-" + subs, _dur: t1.seconds - t0.seconds };
      } };
    wrappers.push(w);
    return w;
  }
  var ctx = {
    console: console, Time: function () { this.seconds = 0; }, $: { global: {}, os: "Windows" },
    app: { enableQE: function () {}, project: { activeSequence: seq, sequences: { numSequences: 1, 0: seq }, rootItem: {}, openSequence: function () {} } },
    qe: { project: { getActiveSequence: function () { return { addTracks: function () {} }; } } },
    midiaCriarSessao: function () { return {}; },
    midiaAcharOuImportar: function (p) {
      resolucoes.push(p);
      if (cfg.importa && cfg.importa[p]) { wrappers.forEach(function (w) { w._stale = true; }); }   // import invalida as referências anteriores
      return { item: wrapper(p), "final": p, existe: true };
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(EDITAR_JSX, "utf8"), ctx, { filename: EDITAR_JSX });
  return { ctx: ctx, seq: seq, chamadas: chamadas, resolucoes: resolucoes, nomes: nomes };
}
function bloco(id, t, ini, fim, p) { return { id: id, t: t, path: p, "in": ini, out: fim, midia: "video", texto: id }; }
function ok(raw) { assert.match(String(raw), /^OK\s+\{/, "resposta estruturada: " + raw); return JSON.parse(String(raw).replace(/^OK\s+/, "")); }
var P1 = "K:/wp7e-dest/P1054686.MOV", P2 = "F:/x/P1053885.MOV";

test("cada bloco cria DOIS subclipes com nomes distintos (V/A + sufixo único), mesmo no mesmo milissegundo", function () {
  var h = host();
  var r = ok(h.ctx.editarInserirFalas(JSON.stringify([bloco("P1::run0", 10.5, 15.8, 16.5, P1)]), "st-1"));
  assert.equal(r.inseridos, 1);
  var nomes = h.chamadas.map(function (c) { return c.nome; });
  assert.equal(nomes.length, 2);
  assert.notEqual(nomes[0], nomes[1]);
  assert.match(nomes[0], / V \d+-\d+$/); assert.match(nomes[1], / A \d+-\d+$/);
  assert.deepEqual(h.chamadas.map(function (c) { return [c.tv, c.ta]; }), [[1, 0], [0, 1]]);
});

test("subclipes preparados LOGO depois de resolver cada bloco: o import do bloco 2 não invalida o bloco 1", function () {
  var importa = {}; importa[P2] = true;
  var h = host({ importa: importa });
  var r = ok(h.ctx.editarInserirFalas(JSON.stringify([bloco("P1::run0", 10.5, 15.8, 16.5, P1), bloco("P2::run0", 11.2, 100, 121.6, P2)]), "st-1"));
  assert.deepEqual({ inseridos: r.inseridos, falharam: r.falharam }, { inseridos: 2, falharam: 0 }, JSON.stringify(r.falhas));
  // as duas criações do bloco 1 vieram ANTES da resolução do bloco 2
  assert.equal(h.chamadas.filter(function (c) { return c.path === P1; }).length, 2);
  assert.ok(h.chamadas.every(function (c) { return !c.stale; }), "nenhuma chamada sobre referência velha");
  assert.deepEqual(h.resolucoes, [P1, P2]);
});

test("item recém-importado ainda não pronto: retentativa no mesmo item salva o bloco", function () {
  var pendente = {}; pendente[P1] = 2;   // as 2 primeiras criações devolvem vazio
  var h = host({ pendente: pendente });
  var r = ok(h.ctx.editarInserirFalas(JSON.stringify([bloco("P1::run0", 10.5, 15.8, 16.5, P1)]), "st-1"));
  assert.deepEqual({ inseridos: r.inseridos, falharam: r.falharam }, { inseridos: 1, falharam: 0 }, JSON.stringify(r.falhas));
  assert.equal(h.resolucoes.filter(function (p) { return p === P1; }).length, 1,
    "não troca o master entre vídeo e áudio nem durante as tentativas");
});

test("falha definitiva diz o motivo real: lado, in→out, modo, item (com proxy) e a exceção do host; os outros blocos entram", function () {
  var explodir = {}; explodir[P1] = "Cannot create subclip: media pending";
  var proxy = {}; proxy[P1] = true;
  var h = host({ explodir: explodir, proxy: proxy });
  var r = ok(h.ctx.editarInserirFalas(JSON.stringify([bloco("P1::run0", 10.5105, 15.8, 16.5, P1), bloco("P2::run0", 11.2, 100, 121.6, P2)]), "st-1"));
  assert.deepEqual({ inseridos: r.inseridos, falharam: r.falharam }, { inseridos: 1, falharam: 1 });
  var m = r.falhas[0].motivo;
  assert.equal(r.falhas[0].id, "P1::run0");
  assert.match(m, /subclipe de vídeo/);
  assert.match(m, /in 15,8 → out 16,5/);
  assert.match(m, /modo 0,1,0/);
  assert.match(m, /item «P1054686\.MOV» com proxy/);
  assert.match(m, /lançou: Cannot create subclip: media pending/);
  assert.match(m, /bloco 1 — 6 tentativas em 6,25 s/, "5 esperas progressivas (250/500/1000/2000/2500 ms)");
  assert.equal(h.seq.videoTracks[0].clips.numItems, 1, "só o bloco 2 entrou; nada pela metade");
});

test("createSubClip que devolve vazio (nome repetido) também é explicado, e o subclipe irmão é descartado", function () {
  var h = host();
  // força colisão: o registro já tem o nome que o jsx vai gerar? impossível prever o sufixo;
  // então simula o host devolvendo vazio para o lado A sempre
  var pendente = {}; pendente[P1] = 99;
  var h2 = host({ pendente: pendente });
  var r = ok(h2.ctx.editarInserirFalas(JSON.stringify([bloco("P1::run0", 10.5, 15.8, 16.5, P1)]), "st-1"));
  assert.equal(r.falharam, 1);
  assert.match(r.falhas[0].motivo, /devolveu vazio/);
  assert.equal(h2.seq.videoTracks[0].clips.numItems, 0);
  assert.equal(h.seq.audioTracks[0].clips.numItems, 0);
});

test("subclipe de fala sai da raiz e vai para DECUPAGEM/FALAS (auto) antes do plantio", function () {
  var itens = [], bin = { children: colecao(itens) }, destino = "";
  var sub = { name: "FALA V", nodeId: "sub-1", moveBin: function (b) { itens.push(sub); b.children.sincronizar(); } };
  var master = { name: "P1054686.MOV", nodeId: "master", getMediaPath: function () { return P1; },
    createSubClip: function () { return sub; } };
  var ctx = { console: console, Time: function () { this.seconds = 0; }, $: { global: {}, os: "Windows", sleep: function () {} },
    _midiaBin: function (p) { destino = p; return bin; } };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(EDITAR_JSX, "utf8"), ctx, { filename: EDITAR_JSX });
  var diag = {}, criado = ctx._edSubclipeFala(master, { path: P1, "in": 15.69, out: 16.4 }, 0, "V", diag);
  assert.equal(criado, sub); assert.equal(diag.motivo, "");
  assert.equal(destino, "DECUPAGEM/FALAS (auto)"); assert.equal(bin.children[0], sub);
});

test("se a bin de arrumação falhar, o bloco de fala continua valendo (fica na raiz)", function () {
  var sub = { name: "FALA V", nodeId: "sub-2", moveBin: function () { throw new Error("sem bin"); } };
  var master = { name: "P1054686.MOV", nodeId: "master", getMediaPath: function () { return P1; },
    createSubClip: function () { return sub; } };
  var ctx = { console: console, Time: function () { this.seconds = 0; }, $: { global: {}, os: "Windows", sleep: function () {} },
    _midiaBin: function () { return null; } };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(EDITAR_JSX, "utf8"), ctx, { filename: EDITAR_JSX });
  var diag = {}, criado = ctx._edSubclipeFala(master, { path: P1, "in": 15.69, out: 16.4 }, 0, "V", diag);
  assert.equal(criado, sub); assert.equal(diag.motivo, "");
});
