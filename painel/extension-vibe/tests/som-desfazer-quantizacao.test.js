"use strict";
// Pedido do dono (18/08, na sequência do aceite do 2B-fix): "tem que ter um
// botão de desfazer a quantização também, pq senão eu vou ter que fazer os
// markers tudo na mão novamente se não quiser quantizado".
// Contrato: ao quantizar com sucesso, o som.js guarda as posições ORIGINAIS
// dos markers movidos (por GUID); "Desfazer quantização" devolve cada um pro
// tempo original usando o MESMO motor (editarQuantizarMarkers — duas fases,
// validação de ordem, rollback), e some depois de usado.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var raiz = require("./_carregar-vibe.js");
var carregarVibe = raiz.carregarVibe;

function ambiente() {
  var amb = carregarVibe(["som.js"], {});
  var VIBE = amb.VIBE;
  // timeline fake: a 10.03 dentro da música (janela 0-60, 120 BPM, passo 1/16
  // = 0.125 -> alvo 10.0); b 70.0 fora de qualquer música (fica parado)
  var markers = [{ guid: "a", t: 10.03, cor: 0, ordem: 0 },
                 { guid: "b", t: 70.0, cor: 0, ordem: 1 }];
  var mapa = { path: "mapa.json", sequenceId: "seq-A", dur_s: 120,
    energia: { passo_s: 0.05, v: [0.1, 0.5] },
    musicas: [{ nome: "DROP.MP3", bpm_sugerido: 120, fase_s: 0,
      confianca_batida: 0.9, batida_confiavel: true,
      janelas: [{ inicio: 0, fim: 60, fonte_in: 0, fonte_out: 60 }] }],
    sugestoes: [] };
  var registro = { planos: [], toasts: [] };
  function jsonDe(raw) { return JSON.parse(String(raw).replace(/^OK\s+/, "")); }
  VIBE.portao = { confiancaBatida: function (m) { return { ok: m.batida_confiavel === true }; } };
  VIBE.sequenceContext = {
    resolverAcao: function () { return Promise.resolve({ sequenceID: "seq-A", projectId: "p1" }); },
    capturar: function () { return Promise.resolve({ sequenceID: "seq-A", projectId: "p1" }); },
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
        return Promise.resolve("OK " + JSON.stringify({ sequenceId: "seq-A", markers: markers }));
      }
      if (fn === "editarQuantizarMarkers") {
        var plano = JSON.parse(args[0]);
        registro.planos.push(plano);
        plano.forEach(function (p) {
          var m = markers.filter(function (x) { return x.guid === p.guid; })[0];
          if (m) { m.t = Number(p.para); }
        });
        markers.sort(function (x, y) { return x.t - y.t; });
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

test("quantizar guarda a volta; desfazer devolve cada marker pro tempo original e some", async function () {
  var amb = ambiente();
  await amb.VIBE.som.lerMeusCortes();
  await amb.VIBE.som.quantizar();
  var a = amb.markers().filter(function (m) { return m.guid === "a"; })[0];
  var b = amb.markers().filter(function (m) { return m.guid === "b"; })[0];
  assert.ok(Math.abs(a.t - 10.0) < 1e-9, "a quantizou pro tick: " + a.t);
  assert.equal(b.t, 70.0, "b fora de música não mexeu");
  var st = amb.VIBE.som.dados();
  assert.ok(st.ultimaQuantizacao && (st.ultimaQuantizacao.plano || []).length,
    "quantizar com sucesso guarda o plano de volta");
  assert.equal(typeof amb.VIBE.som.desfazerQuantizacao, "function",
    "som.js expõe desfazerQuantizacao");

  await amb.VIBE.som.desfazerQuantizacao();
  a = amb.markers().filter(function (m) { return m.guid === "a"; })[0];
  assert.ok(Math.abs(a.t - 10.03) < 1e-9, "a voltou pro tempo original: " + a.t);
  assert.equal(amb.markers().filter(function (m) { return m.guid === "b"; })[0].t, 70.0);
  var volta = amb.registro.planos[amb.registro.planos.length - 1];
  assert.deepEqual(volta.map(function (p) { return p.guid; }), ["a"],
    "a volta só mexe em quem a quantização mexeu");
  st = amb.VIBE.som.dados();
  assert.ok(!st.ultimaQuantizacao, "desfeita = não há mais o que desfazer");
  assert.ok(amb.registro.toasts.some(function (t) { return t.tipo === "ok"; }));
});

test("sem quantização pra desfazer, recusa com mensagem leiga e não chama o host", async function () {
  var amb = ambiente();
  await amb.VIBE.som.lerMeusCortes();
  var recusou = false;
  await amb.VIBE.som.desfazerQuantizacao().catch(function (e) {
    recusou = true;
    assert.match(String(e && e.message || e), /quantiza/i);
  });
  assert.ok(recusou, "tem que recusar");
  assert.equal(amb.registro.planos.length, 0, "nenhum plano foi ao host");
});

test("o botão existe no cartão Quantizar e só aparece quando há o que desfazer", function () {
  var ui = fs.readFileSync(path.join(raiz.V4, "som-ui.js"), "utf8");
  assert.ok(ui.indexOf("Desfazer quantização") >= 0, "rótulo leigo no som-ui.js");
  assert.ok(ui.indexOf("desfazerQuantizacao") >= 0, "ligado no VIBE.som.desfazerQuantizacao");
  assert.ok(ui.indexOf("ultimaQuantizacao") >= 0,
    "o botão é condicionado ao plano de volta guardado (não aparece à toa)");
});
