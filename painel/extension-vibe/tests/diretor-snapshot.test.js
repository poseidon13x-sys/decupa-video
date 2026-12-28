"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var raiz = require("./_carregar-vibe.js");

function copia(v) { return JSON.parse(JSON.stringify(v)); }

function ambiente(memoria) {
  var mem = copia(memoria || {});
  var carregado = raiz.carregarVibe(["diretor-args.js", "diretor-snapshot.js"]);
  var VIBE = carregado.VIBE;
  VIBE.ponte = {
    lerMemoria: function () { return copia(mem); },
    salvarMemoria: function (patch) {
      Object.keys(patch || {}).forEach(function (k) { mem[k] = copia(patch[k]); });
      return copia(mem);
    }
  };
  VIBE.projectStore = {
    lerProjeto: function () { return copia(mem); },
    salvarOrigemCortes: function (sequenceId, origem) {
      mem.diretorCutOrigin = origem;
      mem.diretorCutOriginPorSequencia = mem.diretorCutOriginPorSequencia || {};
      mem.diretorCutOriginPorSequencia[sequenceId] = origem;
      var drafts = mem.directorDrafts || { byId: {}, activeId: null };
      if (drafts.activeId && drafts.byId[drafts.activeId]) {
        drafts.byId[drafts.activeId].cutOrigin = origem;
      }
      mem.directorDrafts = drafts;
      return copia(mem);
    },
    salvarRascunhoDiretor: function (patch) {
      var drafts = mem.directorDrafts || { byId: {}, activeId: "d1" };
      var id = drafts.activeId || "d1";
      drafts.activeId = id;
      drafts.byId[id] = drafts.byId[id] || {};
      Object.keys(patch || {}).forEach(function (k) { drafts.byId[id][k] = copia(patch[k]); });
      mem.directorDrafts = drafts;
      return copia(mem);
    }
  };
  VIBE.montagemUI = {
    origemInicialDiretor: function (draft, atual, sequenceId) {
      var por = (atual && atual.diretorCutOriginPorSequencia) || {};
      return por[sequenceId] || (draft && draft.cutOrigin) || atual.diretorCutOrigin || "musica";
    },
    diretorConfigAtual: function () {
      return copia(mem._diretorConfig || {});
    }
  };
  return { VIBE: VIBE, ler: function () { return copia(mem); } };
}

function memoriaBase() {
  return {
    _diretorConfig: {
      modo: "batida", fonte: "memoria", multi: "regiao", estilo: "padrao",
      narrativa: "arco", cpm: 41, corte: "", textoPedido: "Faça um teaser",
      criativo: { ligado: true, receita: "festa", ousadia: 0.2, cronologico: true },
      efeitos: { ligado: true, permitidos: ["flash", "glitch"] },
      fala: { ligado: true, fonte: "timeline" }, falaPapel: "espinha",
      acabamento: "final", qualidade: "alta", destino: "timeline"
    },
    diretorCutOrigin: "musica",
    diretorCutOriginPorSequencia: { s1: "markers", s2: "musica" },
    directorDrafts: { activeId: "d1", byId: { d1: { cutOrigin: "musica" } } },
    soundtracks: { activeId: "st1", byId: { st1: {
      id: "st1", sourcePath: "C:/audio/trilha.wav", sourceIn: 3, sourceOut: 33,
      analise: { bpm: 120 }
    } } },
    beatGrids: { activeIds: ["g1", "g2"], byId: {
      g1: { id: "g1", soundtrackId: "st1", sequenceId: "s1", bpm: 120,
        firstBeat: 0.5, dropTimes: [8], cutTimes: [0, 1, 2] },
      g2: { id: "g2", soundtrackId: "st1", sequenceId: "s2", bpm: 120,
        firstBeat: 0.75, dropTimes: [9], cutTimes: [0, 2, 4] }
    } },
    camadas: [
      { id: "m1", tipoGrade: "markers", sequenceId: "s1", cutTimes: [0, 1, 2] },
      { id: "m2", tipoGrade: "markers", sequenceId: "s2", cutTimes: [0, 2, 4, 6] }
    ]
  };
}

test("resolver devolve uma foto completa e diferente para cada sequência", function () {
  var a = ambiente(memoriaBase()), S = a.VIBE.diretorSnapshot;
  var s1 = S.resolver({ sequenceId: "s1" });
  var s2 = S.resolver("s2");
  assert.deepEqual(Array.prototype.slice.call(S.CAMPOS), [
    "sequenceId", "fonte", "origem", "musica", "markers", "ordem", "receita",
    "ousadia", "efeitos", "fala", "pedido", "acabamento", "qualidade", "destino"
  ]);
  assert.equal(s1.origem, "markers");
  assert.equal(s2.origem, "musica");
  assert.equal(s1.musica.grade.id, "g1");
  assert.equal(s2.musica.grade.id, "g2");
  assert.equal(s1.markers.quantidade, 3);
  assert.equal(s2.markers.quantidade, 4);
  S.CAMPOS.forEach(function (campo) {
    assert.notEqual(s1[campo], undefined, campo + " não pode ser undefined");
    assert.notEqual(s2[campo], undefined, campo + " não pode ser undefined");
  });
  assert.notDeepEqual(copia(s1), copia(s2));
});

test("gravar é a porta única e reflete origem nos três espelhos e no resolver", function () {
  var a = ambiente(memoriaBase()), S = a.VIBE.diretorSnapshot;
  S.gravar("s2", { origem: "markers", pedido: "Corte pelos gestos" });
  var mem = a.ler();
  assert.equal(mem.diretorCutOrigin, "markers");
  assert.equal(mem.diretorCutOriginPorSequencia.s2, "markers");
  assert.equal(mem.directorDrafts.byId.d1.cutOrigin, "markers");
  assert.equal(mem.directorDrafts.byId.d1.request, "Corte pelos gestos");
  assert.equal(S.resolver("s2").origem, "markers");
});

test("Fila e Manual recebem o mesmo argv quando partem do mesmo snapshot", function () {
  var a = ambiente(memoriaBase()), S = a.VIBE.diretorSnapshot;
  var snap = S.resolver("s1");
  var extras = {
    memoria: "C:/p/vibe_projeto.json", pasta: "C:/p", fps: 23.976,
    camadaMusicaId: "m1", camadas: ["m1"], opcoes: "1"
  };
  var fila = Array.prototype.slice.call(S.args(snap, copia(extras)));
  var manual = Array.prototype.slice.call(S.args(snap, copia(extras)));
  assert.deepEqual(fila, manual);
  var fonteFila = fs.readFileSync(path.join(raiz.V4, "produzir-fila.js"), "utf8");
  var fonteManual = fs.readFileSync(path.join(raiz.V4, "fluxo.js"), "utf8");
  assert.ok(fonteFila.indexOf("VIBE.diretorSnapshot.args(snapshot,") >= 0);
  assert.ok(fonteManual.indexOf("VIBE.diretorSnapshot.args(snapshotDiretor, pedido)") >= 0);
});

test("defaults são explícitos quando o projeto ainda não tem dados", function () {
  var a = ambiente({}), s = a.VIBE.diretorSnapshot.resolver("vazia");
  assert.equal(s.sequenceId, "vazia");
  assert.equal(s.fonte, "memoria");
  assert.equal(s.origem, "musica");
  assert.deepEqual(copia(s.musica), { faixa: null, trecho: { inicio: null, fim: null },
    analise: null, grade: null });
  assert.deepEqual(copia(s.markers), { quantidade: 0, proveniencia: "nenhuma",
    cutTimes: [], camadas: [] });
  assert.equal(s.ordem, "ia");
  assert.equal(s.receita, null);
  assert.equal(s.ousadia, 0.5);
  assert.deepEqual(copia(s.efeitos), { ligado: false, permitidos: [] });
  assert.deepEqual(copia(s.fala), { fonte: "nenhuma", papel: "off" });
  assert.equal(s.pedido, "");
  assert.equal(s.acabamento, "padrao");
  assert.equal(s.qualidade, "padrao");
  assert.equal(s.destino, "timeline");
});
