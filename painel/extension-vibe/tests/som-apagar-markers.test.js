"use strict";
// Dois gestos de apagar, nunca «apagar tudo» (WP2, gravação de 25/08: «Apagar
// todos os markers» levou junto as guias da batida do plugin e a grade da
// música colapsou para 2 pontos).
//
//   VIBE.som.apagarMeusMarkers()   — só os markers DO EDITOR (por GUID, via
//     editarApagarMarkersPorGuid); guias grid_* e sugestões «trilha» ficam.
//     Confirma num modal leigo; apaga em lotes até restar zero.
//   VIBE.som.apagarGuiasDoPlugin() — só as guias da batida (grid_*), via
//     editarLimparGridLote(""); os markers do editor ficam; avisa o motor da
//     grade (fluxoGrade.marcarGuiasForaDaRegua) que as guias saíram da régua.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var raiz = require("./_carregar-vibe.js");
var carregarVibe = raiz.carregarVibe;

function reguaMisturada() {
  return [
    { guid: "g1", t: 0.0, nome: "grid_c1", cor: 0 },
    { guid: "u1", t: 0.7, nome: "", cor: 0 },
    { guid: "g2", t: 0.49, nome: "grid_c1", cor: 0 },
    { guid: "s1", t: 1.5, nome: "trilha", cor: 3 },
    { guid: "u2", t: 2.0, nome: "entrada da noiva", cor: 1 },
    { guid: "u3", t: 3.0, nome: "", cor: 0 }
  ];
}

function ambienteSom(opts) {
  opts = opts || {};
  var amb = carregarVibe(["markers-proveniencia.js", "som.js"], {});
  var VIBE = amb.VIBE;
  var registro = { modais: [], evalJsx: [], toasts: [], foraDaRegua: [] };
  var regua = opts.markers != null ? opts.markers.slice() : reguaMisturada();
  var maxPorLote = opts.maxPorLote || 400;
  VIBE.sequenceContext = {
    capturar: function () { return Promise.resolve({ sequenceID: "seq-A", projectId: "p1" }); },
    resolverAcao: function () { return Promise.resolve({ sequenceID: "seq-A", projectId: "p1" }); },
    encerrarAcao: function () {}
  };
  VIBE.ui = {
    modal: function (cfg) {
      registro.modais.push(cfg);
      if (opts.cancelar) { if (cfg.aoCancelar) { cfg.aoCancelar(); } }
      else if (cfg.aoOk) { cfg.aoOk(); }
    },
    toast: function (msg, tipo) { registro.toasts.push({ msg: msg, tipo: tipo }); }
  };
  VIBE.fluxoGrade = {
    marcarGuiasForaDaRegua: function (seq) { registro.foraDaRegua.push(String(seq)); return true; },
    aplicarMarkers: function (tempos) { registro.aplicados = Array.prototype.slice.call(tempos); return Promise.resolve({ ok: true }); }
  };
  VIBE.ponte = {
    jsonDe: function (raw) { return JSON.parse(String(raw).replace(/^OK\s+/, "")); },
    parseOk: function (raw) { return String(raw).replace(/^OK\s+/, ""); },
    evalJsx: function (fn, args) {
      registro.evalJsx.push({ fn: fn, args: args });
      if (fn === "editarLerMarkersDetalhados") {
        return Promise.resolve("OK " + JSON.stringify({ sequenceId: "seq-A", markers: regua.slice() }));
      }
      if (fn === "editarApagarMarkersPorGuid") {
        var quer = String(args[0]).split(","), max = Number(args[1]) || 400, apagados = 0, restam = 0;
        regua = regua.filter(function (m) {
          if (quer.indexOf(m.guid) < 0) { return true; }
          if (apagados < max) { apagados++; return false; }
          restam++; return true;
        });
        return Promise.resolve("OK " + JSON.stringify({ apagados: apagados, restam: restam }));
      }
      if (fn === "editarLimparGridLote") {
        var nome = String(args[0] || ""), n = 0, sobra = 0;
        regua = regua.filter(function (m) {
          var bate = nome ? m.nome === nome : String(m.nome || "").indexOf("grid") === 0;
          if (!bate) { return true; }
          if (n < maxPorLote) { n++; return false; }
          sobra++; return true;
        });
        return Promise.resolve("OK " + JSON.stringify({ apagados: n, restam: sobra }));
      }
      if (fn === "editarApagarMarkersLote") {
        throw new Error("apagar tudo sem filtro não existe mais");
      }
      return Promise.resolve("OK {}");
    }
  };
  return { amb: amb, VIBE: VIBE, registro: registro, regua: function () { return regua; } };
}

test("apagarMeusMarkers confirma, apaga SÓ os do editor por GUID e deixa guias e sugestões", async function () {
  var env = ambienteSom({});
  await env.VIBE.som.apagarMeusMarkers();
  assert.equal(env.registro.modais.length, 1, "apagar sem confirmar é proibido");
  assert.match(String(env.registro.modais[0].corpoHtml || ""), /3 markers seus/);
  assert.match(String(env.registro.modais[0].corpoHtml || ""), /guias/i, "o modal diz que as guias ficam");
  var porGuid = env.registro.evalJsx.filter(function (c) { return c.fn === "editarApagarMarkersPorGuid"; });
  assert.equal(porGuid.length, 1);
  assert.deepEqual(String(porGuid[0].args[0]).split(",").sort(), ["u1", "u2", "u3"]);
  assert.equal(String(porGuid[0].args[2]), "seq-A");
  assert.deepEqual(env.regua().map(function (m) { return m.guid; }), ["g1", "g2", "s1"],
    "as guias da batida e a sugestão sobreviveram");
  assert.ok(env.registro.toasts.some(function (t) { return t.tipo === "ok"; }));
});

test("apagarMeusMarkers em lotes até restar zero", async function () {
  var muitos = [];
  for (var i = 0; i < 900; i++) { muitos.push({ guid: "u" + i, t: i, nome: "" }); }
  muitos.push({ guid: "g1", t: 0.1, nome: "grid_c1" });
  var env = ambienteSom({ markers: muitos });
  await env.VIBE.som.apagarMeusMarkers();
  var lotes = env.registro.evalJsx.filter(function (c) { return c.fn === "editarApagarMarkersPorGuid"; });
  assert.equal(lotes.length, 3, "900 = 400 + 400 + 100");
  assert.deepEqual(env.regua().map(function (m) { return m.guid; }), ["g1"]);
});

test("cancelar no modal não apaga nada", async function () {
  var env = ambienteSom({ cancelar: true });
  await env.VIBE.som.apagarMeusMarkers();
  assert.equal(env.registro.evalJsx.filter(function (c) { return c.fn === "editarApagarMarkersPorGuid"; }).length, 0);
  assert.equal(env.regua().length, 6);
});

test("sem marker do editor avisa e nem abre o modal (mesmo com guias na régua)", async function () {
  var env = ambienteSom({ markers: [{ guid: "g1", t: 0, nome: "grid_c1" }, { guid: "s1", t: 1, nome: "trilha" }] });
  await env.VIBE.som.apagarMeusMarkers();
  assert.equal(env.registro.modais.length, 0);
  assert.ok(env.registro.toasts.length, "aviso leigo de que não há marker seu");
});

test("apagarGuiasDoPlugin tira só as guias grid_* e avisa o motor da grade; os do editor ficam", async function () {
  var env = ambienteSom({});
  await env.VIBE.som.apagarGuiasDoPlugin();
  assert.equal(env.registro.modais.length, 0, "tirar as guias do plugin não é destrutivo pro editor: sem modal");
  var lotes = env.registro.evalJsx.filter(function (c) { return c.fn === "editarLimparGridLote"; });
  assert.ok(lotes.length >= 1);
  assert.equal(String(lotes[0].args[0]), "", "nome vazio = todas as guias grid_*");
  assert.deepEqual(env.regua().map(function (m) { return m.guid; }), ["u1", "s1", "u2", "u3"]);
  assert.deepEqual(env.registro.foraDaRegua, ["seq-A"], "a grade guardada fica marcada como «guias fora da régua»");
  assert.ok(env.registro.toasts.some(function (t) { return /markers seus ficaram|seus ficaram/i.test(t.msg); }));
});

test("ler markers entrega ao motor só o que não é guia (os do editor + sugestões aceitas)", async function () {
  var env = ambienteSom({});
  env.VIBE.ponte.evalJsx = (function (orig) {
    return function (fn, args) {
      if (fn === "editarLerTrilhaTimeline") {
        return Promise.resolve("OK " + JSON.stringify({ sequenceId: "seq-A", fim_s: 10, clipes: [], markers: reguaMisturada() }));
      }
      return orig(fn, args);
    };
  })(env.VIBE.ponte.evalJsx);
  env.VIBE.ponte.rodarPython = function () { return Promise.resolve({ ultimaJson: null }); };
  env.VIBE.ponte.gravarTmp = function () { return "C:/tmp/x.json"; };
  env.VIBE.ponte.pastaTrabalho = function () { return "C:/tmp"; };
  env.VIBE.ponte.lerMemoria = function () { return {}; };
  env.VIBE.ponte.salvarMemoria = function () {};
  env.VIBE.ponte.BRAIN = "C:/brain";
  await env.VIBE.som.lerMeusCortes();
  assert.deepEqual(env.registro.aplicados, [0.7, 1.5, 2.0, 3.0],
    "as guias grid_c1 (0 e 0,49) ficaram fora da lista de cortes do editor");
  assert.equal(env.VIBE.som.dados().markers.length, 6, "a leitura completa continua disponível pro card");
});

test("os botões e o JSX por GUID existem; «apagar tudo» sumiu do painel", function () {
  var ui = fs.readFileSync(path.join(raiz.V4, "som-ui.js"), "utf8");
  assert.ok(ui.indexOf("Apagar meus markers") >= 0);
  assert.ok(ui.indexOf("Apagar guias do DECUPA") >= 0);
  assert.ok(ui.indexOf("Apagar todos os markers") < 0, "o gesto que levava as guias junto não existe mais");
  var som = fs.readFileSync(path.join(raiz.V4, "som.js"), "utf8");
  assert.ok(som.indexOf("editarApagarMarkersLote") < 0, "o painel não apaga mais sem filtro");
  var jsx = fs.readFileSync(path.join(raiz.RAIZ, "jsx", "editar.jsx"), "utf8");
  assert.ok(jsx.indexOf("function editarApagarMarkersPorGuid") >= 0);
  assert.ok(jsx.indexOf("$.global.editarApagarMarkersPorGuid") >= 0);
});
