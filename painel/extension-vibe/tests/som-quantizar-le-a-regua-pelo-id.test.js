"use strict";
// D36 (27/08, aceite vivo do cenário 13): «Quantizar meus markers» devolvia
// «ERRO sem sequência ativa». Causa: quantizar() encadeava
// conferirMesmaTimeline(ctx).then(relerMarkersSemOuvir) — o CONTEXTO inteiro
// chegava como sequenceID e o host recebia "[object Object]". O mock antigo
// ignorava os argumentos e escondia isso; este imita o host: só string vale.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");
var carregarVibe = raiz.carregarVibe;

function ambiente() {
  var amb = carregarVibe(["som.js"], {});
  var VIBE = amb.VIBE;
  var markers = [{ guid: "a", t: 10.03, cor: 0, ordem: 0 },
                 { guid: "b", t: 20.06, cor: 0, ordem: 1 }];
  var mapa = { path: "mapa.json", sequenceId: "seq-A", dur_s: 120,
    energia: { passo_s: 0.05, v: [0.1, 0.5] },
    musicas: [{ nome: "DROP.MP3", bpm_sugerido: 120, fase_s: 0,
      confianca_batida: 0.9, batida_confiavel: true,
      janelas: [{ inicio: 0, fim: 60, fonte_in: 0, fonte_out: 60 }] }],
    sugestoes: [] };
  var registro = { idsLidos: [], planos: [], toasts: [] };
  var ctx = { sequenceID: "seq-A", projectId: "p1", nome: "Seq A" };
  function jsonDe(raw) { return JSON.parse(String(raw).replace(/^OK\s+/, "")); }
  VIBE.portao = { confiancaBatida: function (m) { return { ok: m.batida_confiavel === true }; } };
  VIBE.sequenceContext = {
    resolverAcao: function () { return Promise.resolve(ctx); },
    capturar: function () { return Promise.resolve(ctx); },
    encerrarAcao: function () {}
  };
  VIBE.ponte = {
    jsonDe: jsonDe, parseOk: function (r) { return String(r).replace(/^OK\s+/, ""); },
    lerMemoria: function () { return {}; }, salvarMemoria: function () {},
    gravarTmp: function () { return "host.json"; }, pastaTrabalho: function () { return "C:/tmp"; },
    rodarPython: function () { return Promise.resolve({ ultimaJson: mapa }); },
    evalJsx: function (fn, args) {
      if (fn === "editarLerTrilhaTimeline") {
        return Promise.resolve("OK " + JSON.stringify({ sequenceId: "seq-A", fim_s: 120,
          clipes: [{ path: "G:/musica.wav" }], markers: markers, markersDeClipes: 0 }));
      }
      if (fn === "editarLerMarkersDetalhados") {
        // o host (jsx/editar.jsx) resolve a sequência por _editarSeqPorId(String(id)):
        // qualquer coisa que não seja o id em string devolve «sem sequência ativa»
        registro.idsLidos.push(args[0]);
        if (typeof args[0] !== "string" || args[0] !== "seq-A") {
          return Promise.resolve("ERRO sem sequência ativa");
        }
        return Promise.resolve("OK " + JSON.stringify({ sequenceId: "seq-A", markers: markers }));
      }
      if (fn === "editarQuantizarMarkers") {
        assert.equal(typeof args[1], "string", "o id da sequência vai como string ao host");
        var plano = JSON.parse(args[0]);
        registro.planos.push(plano);
        plano.forEach(function (p) {
          var m = markers.filter(function (x) { return x.guid === p.guid; })[0];
          if (m) { m.t = Number(p.para); }
        });
        return Promise.resolve("OK " + JSON.stringify({ depois: markers.length }));
      }
      throw new Error("jsx inesperado: " + fn);
    }
  };
  VIBE.fluxoGrade = { aplicarMarkers: function () { return Promise.resolve({ ok: true }); } };
  VIBE.estado = { acao: function () {}, dispensarFalha: function () {} };
  VIBE.ui = {
    toast: function (msg, tipo) { registro.toasts.push({ msg: msg, tipo: tipo }); },
    modal: function (op) { if (op.aoOk) { op.aoOk(); } return { el: {} }; }
  };
  amb.markers = function () { return markers; };
  amb.registro = registro;
  return amb;
}

test("D36: quantizar relê a régua pelo ID da sequência (string), nunca pelo objeto do contexto", async function () {
  var amb = ambiente();
  await amb.VIBE.som.lerMeusCortes();
  await amb.VIBE.som.quantizar();
  var d = amb.VIBE.som.dados();
  assert.equal(d.erro, "", "quantizar não pode falhar com «sem sequência ativa»: " + d.erro);
  amb.registro.idsLidos.forEach(function (id) {
    assert.equal(typeof id, "string", "toda releitura da régua manda o id em string, recebeu " + typeof id);
    assert.equal(id, "seq-A");
  });
  assert.equal(amb.registro.planos.length, 1, "o plano de quantização chegou ao host");
  var a = amb.markers().filter(function (m) { return m.guid === "a"; })[0];
  assert.ok(Math.abs(a.t - 10.0) < 1e-6, "marker a foi para a batida 10.0, ficou em " + a.t);
});
