"use strict";
/* FALAS — fala-ui.js na transição da F1 (plano Task 1.14/1.20): com o livro
   existindo, a tela antiga lê a projeção do livro, o editor é o fala-editor.js
   e cada edição vira decisão no livro (o manifesto legado não é tocado). Sem
   livro, tudo como antes (pinado por test_fala_audio_ui.py). */
var test = require("node:test");
var assert = require("node:assert/strict");
var A = require("./_ambiente-falas.js");
var raiz = require("./_carregar-vibe.js");
var fake = require("./_fs-fake.js");
var dom = A.dom;

function ambienteUI(opts) {
  opts = opts || {};
  var arquivos = {};
  arquivos[A.MAN] = A.fixture("manifesto_lote.json");
  arquivos[A.LOTE + "/analise_fala/transcripts/C0001.vad.json"] = A.fixture("C0001.vad.json");
  var legado = A.PASTA + "/DECUPADO_FALA_manifest.json";
  arquivos[legado] = A.fixture("manifesto_lote.json");   // o DECUPADO_FALA_manifest.json legado
  var fsf = fake.criarFs(arquivos), doc = dom.criarDocumento(), toasts = [];
  var VIBE = {
    env: { fs: fsf, join: fake.join, dirname: fake.dirname },
    ponte: { pastaTrabalho: function () { return A.PASTA; },
      lerMemoria: function () { return { decupagens: { fala: "DECUPADO_FALA_manifest.json" } }; },
      salvarMemoria: function () {} },
    ui: { h: function (tag, cls, html) { var e = doc.createElement(tag); if (cls) { e.className = cls; } if (html != null) { e.innerHTML = String(html); } return e; },
      botao: function (rotulo, o) { o = o || {}; var b = doc.createElement("button"); b.className = "btn " + (o.classe || ""); var s = doc.createElement("span"); s.textContent = rotulo; b.appendChild(s); if (o.onClick) { b.addEventListener("click", o.onClick); } b.querySelector = function () { return s; }; return b; },
      toast: function (m, t) { toasts.push([m, t]); }, modal: function () {} },
    sequenceContext: { capturar: function () { return Promise.reject(new Error("não usado")); } }
  };
  var amb = raiz.carregarVibe(["fala.js", "livro-falas.js", "fala-editor.js", "fala-vazio.js", "fala-ui.js"],
    { document: doc, VIBE: VIBE, Audio: function () {}, setTimeout: function (fn) { fn(); return 1; }, clearTimeout: function () {} });
  amb.fs = fsf; amb.doc = doc; amb.toasts = toasts; amb.L = amb.VIBE.livroFalas; amb.legado = legado;
  amb.host = new dom.Elemento("main");
  return amb;
}
function palavra(host, w) { return dom.classe(host, "fala-palavra").filter(function (b) { return b.textContent === w; })[0]; }

test("com o livro: a lista nasce da projeção do livro e o editor é o fala-editor.js", function () {
  var amb = ambienteUI();
  amb.L.publicar({ tipo: "lote", manifesto: A.MAN, lote: "L1" });
  var t0 = amb.L.trechos()[0];
  amb.L.decidir(t0.id, { palavrasFora: [{ i: 5, word: "éé", start: t0.palavras[5].start }] }); amb.L._flush();
  amb.VIBE.falaUI.render(amb.host);
  assert.equal(dom.classe(amb.host, "fala-bloco").length, 6, "os 6 trechos do lote (não o legado)");
  var ee = palavra(amb.host, "éé");
  assert.ok((" " + ee.className + " ").indexOf(" fora ") >= 0, "a decisão do livro já vem aplicada");
});

test("com o livro: riscar palavra e Escolher viram decisões; o manifesto legado não muda", function () {
  var amb = ambienteUI();
  amb.L.publicar({ tipo: "lote", manifesto: A.MAN, lote: "L1" });
  var t0 = amb.L.trechos()[0], antesLegado = amb.fs._arquivos[amb.legado], antesLote = amb.fs._arquivos[A.MAN];
  amb.VIBE.falaUI.render(amb.host);
  palavra(amb.host, "realização").click();
  amb.L._flush();
  var dec = amb.fs._json(A.PASTA + "/falas/livro.json").decisoes.trechos[t0.id];
  assert.deepEqual(A.plano(dec.palavrasFora.map(function (w) { return w.word; })), ["realização"]);
  assert.ok((" " + palavra(amb.host, "realização").className + " ").indexOf(" fora ") >= 0, "a tela repintou do estado novo");
  assert.equal(amb.fs._arquivos[amb.legado], antesLegado, "o manifesto legado não é reescrito");
  assert.equal(amb.fs._arquivos[A.MAN], antesLote, "o manifesto do lote não é reescrito");
  dom.botaoPorTexto(amb.host, "Escolher").click();
  amb.L._flush();
  dec = amb.fs._json(A.PASTA + "/falas/livro.json").decisoes.trechos[t0.id];
  assert.equal(dec.escolhido, true);
  assert.ok(dom.texto(dom.classe(amb.host, "fala-escolhidos-conta")[0]).indexOf("1 bloco") >= 0);
  // reabrir a tela: a escolha vem do livro
  var host2 = new dom.Elemento("main");
  amb.VIBE.falaUI.render(host2);
  assert.ok(dom.texto(dom.classe(host2, "fala-escolhidos-conta")[0]).indexOf("1 bloco") >= 0, "contagem de escolhidos vem do livro");
});

test("sem livro: o manifesto legado continua sendo a fonte e salvarManifesto o gravador", function () {
  var amb = ambienteUI();
  amb.VIBE.falaUI.render(amb.host);
  assert.equal(dom.classe(amb.host, "fala-bloco").length, 6);
  palavra(amb.host, "realização").click();
  assert.equal(JSON.parse(amb.fs._arquivos[amb.legado]).takes[0].palavras[2].fora, true, "fallback legado grava no manifesto");
  assert.equal(amb.fs.existsSync(A.PASTA + "/falas/livro.json"), false);
});
