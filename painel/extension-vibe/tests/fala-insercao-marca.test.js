"use strict";
/* Reenvio (A4, 26/08): blocos plantados por versões anteriores (nome sem sufixo
   V/A, marca «[DECUPA-FALA:<id>_run0_t_<t>:hash]») e blocos do mesmo trecho em
   outro playhead têm de contar como «já está lá» — a detecção olha a MARCA do
   trecho (id) em qualquer trilha, não o nome inteiro nem a posição.
   + retentativa progressiva (250/500/1000/2000/2500 ms) na preparação. */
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
function trilha(nome, iniciais) {
  var itens = [], clips = colecao(itens), tr;
  function item(pi, ini, fim) {
    var it = { projectItem: pi, start: { seconds: ini }, end: { seconds: fim } };
    it.setSelected = function () {}; it.remove = function () { itens.splice(itens.indexOf(it), 1); clips.sincronizar(); };
    return it;
  }
  (iniciais || []).forEach(function (c) { itens.push(item({ name: c.name, nodeId: c.name }, c.ini, c.fim)); });
  clips.sincronizar();
  tr = { nome: nome, clips: clips, isLocked: function () { return false; },
    overwriteClip: function (sub, pos) {
      var t = Number(pos && pos.seconds != null ? pos.seconds : pos) || 0;
      itens.push(item(sub, t, t + (Number(sub._dur) || 0))); clips.sincronizar();
    } };
  return tr;
}
function tracks(lista) {
  var out = {};
  Object.defineProperty(out, "numTracks", { get: function () { return lista.length; } });
  out._lista = lista; out.sincronizar = function () { lista.forEach(function (t, i) { out[i] = t; }); };
  out.sincronizar();
  return out;
}
function host(cfg) {
  cfg = cfg || {};
  var subs = 0, sleeps = [], resolucoes = 0;
  var v = tracks(cfg.video || [trilha("V1"), trilha("V2")]), a = tracks(cfg.audio || [trilha("A1"), trilha("A2")]);
  var seq = { sequenceID: "st-1", name: "X [IDEIA B]", videoTracks: v, audioTracks: a, timebase: String(254016000000 / 25), linkSelection: function () {} };
  var master = { name: "P1053885.MOV", nodeId: "m1", createSubClip: function (nome, t0, t1) {
    subs++;
    if (cfg.pendente && subs <= cfg.pendente) { return null; }
    return { name: nome, nodeId: "sub-" + subs, _dur: t1.seconds - t0.seconds };
  } };
  var ctx = { console: console, Time: function () { this.seconds = 0; }, $: { global: {}, os: "Windows", sleep: function (ms) { sleeps.push(ms); } },
    app: { enableQE: function () {}, project: { activeSequence: seq, sequences: { numSequences: 1, 0: seq }, rootItem: {}, openSequence: function () {} } },
    qe: { project: { getActiveSequence: function () { return { addTracks: function (nv, vi, na) {
      if (nv > 0) { v._lista.push(trilha("V" + (v._lista.length + 1))); v.sincronizar(); }
      if (na > 0) { a._lista.push(trilha("A" + (a._lista.length + 1))); a.sincronizar(); }
    } }; } } },
    midiaCriarSessao: function () { return {}; },
    midiaAcharOuImportar: function (p) { resolucoes++; return { item: master, "final": p, existe: true }; } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(EDITAR_JSX, "utf8"), ctx, { filename: EDITAR_JSX });
  return { ctx: ctx, seq: seq, v: v, a: a, sleeps: sleeps, resolucoes: function () { return resolucoes; }, subs: function () { return subs; } };
}
function ok(raw) { assert.match(String(raw), /^OK\s+\{/, "resposta estruturada: " + raw); return JSON.parse(String(raw).replace(/^OK\s+/, "")); }
var ID = "870b9305.c8028ee1.0::run0";
function bloco(t) { return { id: ID, t: t, path: "F:/x/P1053885.MOV", "in": 100, out: 121.6, midia: "video", texto: "x" }; }
// a marca inteira que a versão anterior gravava no nome (com o t do envio)
function marcaAntiga(ctx, t) { return ctx._editarFalaMarca(bloco(t)); }

test("bloco da versão anterior (nome sem V/A, marca com o t antigo) em V1/A1 → «já está lá», sem duplicar", function () {
  var h = host();
  var nomeAntigo = "P1053885 ▸ FALA 2 " + marcaAntiga(h.ctx, 10.8505) + " 1787782276641";
  h.v[0].overwriteClip({ name: nomeAntigo, nodeId: "old", _dur: 21.16 }, 10.84);
  h.a[0].overwriteClip({ name: nomeAntigo, nodeId: "old", _dur: 21.16 }, 10.84);
  var r = ok(h.ctx.editarInserirFalas(JSON.stringify([bloco(11.24)]), "st-1"));   // hoje o playhead é outro
  assert.deepEqual({ inseridos: r.inseridos, jaInseridos: r.jaInseridos, falharam: r.falharam }, { inseridos: 0, jaInseridos: 1, falharam: 0 });
  assert.equal(h.v[1].clips.numItems, 0); assert.equal(h.a[1].clips.numItems, 0, "nada foi plantado em V2/A2");
  assert.equal(h.subs(), 0, "nem subclipe foi criado");
});

test("o mesmo trecho plantado hoje (nome V/A novo) em outro playhead também é «já está lá»", function () {
  var h = host();
  var r1 = ok(h.ctx.editarInserirFalas(JSON.stringify([bloco(10.5)]), "st-1"));
  assert.equal(r1.inseridos, 1);
  var r2 = ok(h.ctx.editarInserirFalas(JSON.stringify([bloco(40.0)]), "st-1"));
  assert.deepEqual({ inseridos: r2.inseridos, jaInseridos: r2.jaInseridos }, { inseridos: 0, jaInseridos: 1 });
  assert.equal(h.v[0].clips.numItems + h.v[1].clips.numItems, 1);
});

test("marca antiga só com o vídeo (metade) → completa o áudio, não duplica o vídeo", function () {
  var h = host();
  var nomeAntigo = "P1053885 ▸ FALA 2 " + marcaAntiga(h.ctx, 10.8505) + " 1787782276641";
  h.v[0].overwriteClip({ name: nomeAntigo, nodeId: "old", _dur: 21.16 }, 10.84);
  var r = ok(h.ctx.editarInserirFalas(JSON.stringify([bloco(11.24)]), "st-1"));
  assert.deepEqual({ inseridos: r.inseridos, consertados: r.consertados, falharam: r.falharam }, { inseridos: 1, consertados: 1, falharam: 0 });
  assert.equal(h.v[0].clips.numItems + h.v[1].clips.numItems, 1, "vídeo não duplicado");
  assert.equal(h.a[0].clips._itens[0].start.seconds, 10.84, "o áudio entrou no início do vídeo antigo");
});

test("prefixo da marca identifica o trecho: mesmo id com t diferente bate; id diferente não bate", function () {
  var h = host(), c = h.ctx;
  var p = c._editarFalaMarcaPrefixo(bloco(10.5));
  assert.equal(p, "[DECUPA-FALA:" + (ID + "|t=").replace(/[^A-Za-z0-9_.-]+/g, "_"));
  assert.ok(c._editarFalaMarca(bloco(10.5)).indexOf(p) === 0);
  assert.ok(c._editarFalaMarca(bloco(99)).indexOf(p) === 0);
  assert.ok(c._editarFalaMarca({ id: ID.replace("run0", "run1"), t: 10.5 }).indexOf(p) !== 0);
  assert.ok(c._editarFalaMarca({ id: "870b9305.c8028ee1.0::run10", t: 10.5 }).indexOf(p) !== 0, "run0 não é prefixo de run10");
});

test("retentativa progressiva: 250/500/1000/2000/2500 ms no mesmo item; pronto na 5.ª tentativa entra", function () {
  var h = host({ pendente: 4 });
  var r = ok(h.ctx.editarInserirFalas(JSON.stringify([bloco(10.5)]), "st-1"));
  assert.deepEqual({ inseridos: r.inseridos, falharam: r.falharam }, { inseridos: 1, falharam: 0 }, JSON.stringify(r.falhas));
  assert.deepEqual(h.sleeps, [250, 500, 1000, 2000]);
  assert.equal(h.resolucoes(), 1, "vídeo e áudio guardam o item resolvido, inclusive nos retries");
  var h2 = host({ pendente: 99 });
  var r2 = ok(h2.ctx.editarInserirFalas(JSON.stringify([bloco(10.5)]), "st-1"));
  assert.equal(r2.falharam, 1);
  assert.deepEqual(h2.sleeps, [250, 500, 1000, 2000, 2500], "esgota as 5 esperas (~6 s) antes de desistir");
  assert.match(r2.falhas[0].motivo, /6 tentativas em 6,25 s/);
});
