"use strict";
/* Ambiente compartilhado dos testes da sub-aba FALAS: fs fake com as fixtures
   de brain/tests/fixtures/falas, DOM fake, stubs de ui/nav/ponte/takesResumo
   e os quatro módulos reais (fala.js, livro-falas.js, fala-editor.js,
   takes-falas.js). Cada chamada cria um realm novo. */
var fs = require("node:fs");
var path = require("node:path");
var raiz = require("./_carregar-vibe.js");
var fake = require("./_fs-fake.js");
var dom = require("./_dom-fake.js");

var FIX = path.join(raiz.RAIZ, "brain", "tests", "fixtures", "falas");
var PASTA = "C:/proj/_decupar/p1";
var LOTE = PASTA + "/lotes/L1";
var MAN = LOTE + "/DECUPADO_FALA_manifest.json";

function fixture(nome) { return fs.readFileSync(path.join(FIX, nome), "utf8"); }
function plano(v) { return JSON.parse(JSON.stringify(v)); }

function ambiente(opts) {
  opts = opts || {};
  var arquivos = {};
  if (opts.comLote !== false) {
    arquivos[MAN] = fixture(opts.manifesto || "manifesto_lote.json");
    arquivos[LOTE + "/analise_fala/transcripts/C0001.vad.json"] = fixture("C0001.vad.json");
  }
  var k;
  for (k in (opts.arquivos || {})) { if (opts.arquivos.hasOwnProperty(k)) { arquivos[k] = opts.arquivos[k]; } }
  var fsf = fake.criarFs(arquivos), doc = dom.criarDocumento();
  var registros = [], aberturas = [], toasts = [], navs = [], modais = [], jsx = [], timers = [];
  var VIBE = {
    env: { fs: fsf, join: fake.join, dirname: fake.dirname },
    ponte: {
      pastaTrabalho: function () { return PASTA; },
      lerMemoria: function () { return opts.mem || {}; },
      salvarMemoria: function (p) { (VIBE.ponte._salvos = VIBE.ponte._salvos || []).push(p); },
      evalJsx: function (fn, args) { jsx.push([fn, args]); return Promise.resolve(opts.jsxResposta ? opts.jsxResposta(fn, args) : "{}"); },
      jsonDe: function (r) { try { return JSON.parse(r); } catch (e) { return null; } }
    },
    ui: { toast: function (m, t) { toasts.push([m, t]); }, modal: function (o) { modais.push(o); } },
    nav: { irProduzir: function (e, f) { navs.push(["irProduzir", e, f]); return true; }, irAba: function (a) { navs.push(["irAba", a]); } },
    takesResumo: { registrarSubAba: function (d) { registros.push(d); return true; }, abrirEm: function (id, o) { aberturas.push([id, o]); } },
    sequenceContext: { capturar: function () { return Promise.resolve(opts.ctx || { sequenceID: "S1", nome: "DECUPADO_OURO_05", playhead_s: 12 }); } }
  };
  if (opts.sequenciaTrabalho) { VIBE.sequenciaTrabalho = opts.sequenciaTrabalho; }
  var extras = { document: doc, VIBE: VIBE,
    setTimeout: function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; },
    clearTimeout: function (id) { if (timers[id - 1]) { timers[id - 1].cancelado = true; } } };
  var amb = raiz.carregarVibe(["fala.js", "livro-falas.js", "fala-editor.js", "takes-falas.js"], extras);
  amb.fs = fsf; amb.doc = doc; amb.L = amb.VIBE.livroFalas; amb.T = amb.VIBE.takesFalas; amb.F = amb.VIBE.falaCompleta;
  amb.registros = registros; amb.aberturas = aberturas; amb.toasts = toasts; amb.navs = navs; amb.modais = modais; amb.jsx = jsx;
  amb.timers = timers;
  amb.rodarTimers = function () {
    var n = 0, i;
    for (i = 0; i < timers.length; i++) {
      if (!timers[i].cancelado && !timers[i].rodou) { timers[i].rodou = true; timers[i].fn(); n++; }
    }
    return n;
  };
  amb.host = new dom.Elemento("div");
  amb.view = { pasta: PASTA, takes: [] };
  amb.publicarLote = function () { amb.L.publicar({ tipo: "lote", manifesto: MAN, lote: "L1", rotulo: "fila 26/08 14:02" }); };
  amb.montar = function (abertura) { amb.T._montar(amb.host, amb.view, { trocar: function () {} }, abertura || null); return amb.host; };
  amb.trechos = function () { return amb.L.trechos(); };
  return amb;
}

module.exports = { ambiente: ambiente, fixture: fixture, plano: plano, PASTA: PASTA, LOTE: LOTE, MAN: MAN, dom: dom };
