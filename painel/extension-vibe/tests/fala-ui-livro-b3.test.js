"use strict";
/* B3 (revisão 26/08): o manifesto que a tela antiga monta a partir do livro é
   SINTÉTICO (achatado entre entradas). Se o livro sumir entre ler e gravar,
   a edição NUNCA cai em salvarManifesto — o DECUPADO_FALA_manifest.json real
   fica byte-igual e o editor ouve um aviso leigo. Também: dois arquivos com o
   mesmo src em entradas diferentes não colidem na projeção. */
var test = require("node:test");
var assert = require("node:assert/strict");
var A = require("./_ambiente-falas.js");
var raiz = require("./_carregar-vibe.js");
var fake = require("./_fs-fake.js");
var dom = A.dom;

function ambienteUI() {
  var arquivos = {}, legado = A.PASTA + "/DECUPADO_FALA_manifest.json";
  arquivos[A.MAN] = A.fixture("manifesto_lote.json");
  arquivos[A.LOTE + "/analise_fala/transcripts/C0001.vad.json"] = A.fixture("C0001.vad.json");
  arquivos[legado] = A.fixture("manifesto_lote.json");
  var fsf = fake.criarFs(arquivos), doc = dom.criarDocumento(), toasts = [];
  var VIBE = {
    env: { fs: fsf, join: fake.join, dirname: fake.dirname },
    ponte: { pastaTrabalho: function () { return A.PASTA; },
      lerMemoria: function () { return { decupagens: { fala: "DECUPADO_FALA_manifest.json" } }; }, salvarMemoria: function () {} },
    ui: { h: function (tag, cls, html) { var e = doc.createElement(tag); if (cls) { e.className = cls; } if (html != null) { e.innerHTML = String(html); } return e; },
      botao: function (rotulo, o) { o = o || {}; var b = doc.createElement("button"); b.className = "btn " + (o.classe || ""); var s = doc.createElement("span"); s.textContent = rotulo; b.appendChild(s); if (o.onClick) { b.addEventListener("click", o.onClick); } b.querySelector = function () { return s; }; return b; },
      toast: function (m, t) { toasts.push([m, t]); }, modal: function () {} },
    sequenceContext: { capturar: function () { return Promise.reject(new Error("não usado")); } }
  };
  var amb = raiz.carregarVibe(["fala.js", "livro-falas.js", "fala-editor.js", "fala-vazio.js", "fala-ui.js"],
    { document: doc, VIBE: VIBE, Audio: function () {}, setTimeout: function (fn) { fn(); return 1; }, clearTimeout: function () {} });
  amb.fs = fsf; amb.toasts = toasts; amb.L = amb.VIBE.livroFalas; amb.legado = legado;
  amb.host = doc.createElement("main");
  return amb;
}
function palavra(host, w) { return dom.classe(host, "fala-palavra").filter(function (b) { return b.textContent === w; })[0]; }

test("livro some entre ler e gravar: nada cai em salvarManifesto; o manifesto real fica byte-igual", function () {
  var amb = ambienteUI();
  amb.L.publicar({ tipo: "lote", manifesto: A.MAN, lote: "L1" });
  amb.VIBE.falaUI.render(amb.host);
  var antesLegado = amb.fs._arquivos[amb.legado], antesLote = amb.fs._arquivos[A.MAN];
  // o livro desaparece (HD, outro processo, corrupção) DEPOIS da tela montada
  delete amb.fs._arquivos[A.PASTA + "/falas/livro.json"];
  delete amb.fs._arquivos[A.PASTA + "/falas/livro.json.bak"];
  var eventos = amb.fs._eventos.length;
  palavra(amb.host, "realização").click();
  assert.equal(amb.fs._arquivos[amb.legado], antesLegado, "o DECUPADO_FALA_manifest.json real não foi tocado");
  assert.equal(amb.fs._arquivos[A.MAN], antesLote, "o manifesto do lote também não");
  assert.ok(!amb.fs._eventos.slice(eventos).some(function (e) { return e[0] === "write" || e[0] === "rename"; }), "nenhuma escrita em disco");
  assert.equal(amb.toasts.length, 1);
  assert.equal(amb.toasts[0][1], "erro");
  assert.ok(amb.toasts[0][0].indexOf("livro de falas") >= 0 && amb.toasts[0][0].indexOf("não foi tocada") >= 0, amb.toasts[0][0]);
  assert.ok(!(" " + palavra(amb.host, "realização").className + " ").match(/ fora /), "a tela não finge que gravou");
});

test("dois arquivos com o mesmo src em entradas diferentes não colidem na projeção do livro", function () {
  var amb = ambienteUI(), outro = A.PASTA + "/lotes/L2/DECUPADO_FALA_manifest.json";
  var man2 = JSON.parse(A.fixture("manifesto_lote.json"));
  man2.originais.C0001 = "G:/outro cartao/C0001.MP4";     // mesmo src, arquivo diferente
  man2.takes = [man2.takes[1]]; man2.takes[0].texto = "segundo cartão";
  man2.takes[0].palavras = [{ word: "segundo", start: 30, end: 30.4 }, { word: "cartão", start: 30.5, end: 30.9 }];
  amb.fs._por(outro, man2);
  amb.L.publicar({ tipo: "lote", manifesto: A.MAN, lote: "L1" });
  amb.L.publicar({ tipo: "lote", manifesto: outro, lote: "L2" });
  amb.VIBE.falaUI.render(amb.host);
  var man = amb.VIBE.falaUI._lerManifesto();
  assert.equal(man.takes.length, 7);
  assert.equal(Object.keys(man.originais).length, 3, "C0001 de cada lote é uma chave própria");
  var srcs = man.takes.map(function (t) { return t.src; });
  assert.ok(srcs.indexOf("C0001@lote:L1") >= 0 && srcs.indexOf("C0001@lote:L2") >= 0);
  assert.equal(man.originais["C0001@lote:L2"], "G:/outro cartao/C0001.MP4");
  assert.ok(man.takes.every(function (t) { return t.audio_id === "C0001" || t.audio_id === "ABERTURA"; }), "o audio_id (WAV da análise) continua o do manifesto");
});
