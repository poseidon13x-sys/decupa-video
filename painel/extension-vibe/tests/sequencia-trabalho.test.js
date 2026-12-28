"use strict";
/* Sequência de trabalho (ST) — módulo sequencia-trabalho.js (26/08).
   Spec: docs/superpowers/specs/2026-08-26-sequencia-de-trabalho-design.md.
   Cobre: nomes (base sem sufixo, próxima letra livre), decupagem × ST, formato
   (presets, digitação, limites, lembrar última escolha), store (família
   origem↔ST), alvoParaIdeia (reutiliza ST vazia; senão modelo), garantirParaMusica
   (cria com popup / sem pergunta / cancelar não cria) e o popup com DOM dublê. */

var test = require("node:test");
var assert = require("node:assert/strict");
var carregarVibe = require("./_carregar-vibe").carregarVibe;
// objetos nascidos no realm do vm têm outro Object.prototype: compara por valor
function j(x) { return JSON.parse(JSON.stringify(x)); }

// ---- dublês ----
function mesclar(alvo, patch) {
  Object.keys(patch || {}).forEach(function (k) {
    var v = patch[k];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      if (!alvo[k] || typeof alvo[k] !== "object" || Array.isArray(alvo[k])) { alvo[k] = {}; }
      mesclar(alvo[k], v);
    } else { alvo[k] = v; }
  });
  return alvo;
}
function storeFake(inicial) {
  var mem = JSON.parse(JSON.stringify(inicial || {}));
  return {
    mem: function () { return mem; },
    lerProjeto: function () { return JSON.parse(JSON.stringify(mem)); },
    transacionar: function (mutador) {
      var patch = mutador(JSON.parse(JSON.stringify(mem)));
      mesclar(mem, patch);
      return JSON.parse(JSON.stringify(mem));
    }
  };
}
function domFake() {
  function novo(tag) {
    var e = { tagName: tag, className: "", textContent: "", children: [], attrs: {}, ouvintes: {}, value: "", style: {} };
    e.appendChild = function (c) { e.children.push(c); return c; };
    e.setAttribute = function (k, v) { e.attrs[k] = String(v); };
    e.getAttribute = function (k) { return e.attrs[k]; };
    e.addEventListener = function (t, fn) { (e.ouvintes[t] = e.ouvintes[t] || []).push(fn); };
    e.disparar = function (t) { (e.ouvintes[t] || []).forEach(function (fn) { fn({}); }); };
    return e;
  }
  var doc = { createElement: novo, body: novo("body"), head: novo("head"), getElementById: function () { return null; } };
  return doc;
}
// acha recursivamente no DOM dublê
function achar(el, pred, out) {
  out = out || [];
  if (pred(el)) { out.push(el); }
  (el.children || []).forEach(function (c) { achar(c, pred, out); });
  return out;
}
function ponteFake(opts) {
  opts = opts || {};
  var seqs = (opts.seqs || []).slice();
  var clips = Object.assign({}, opts.clips || {});
  var chamadas = { duplicar: [], ativar: [], capturar: [] };
  var prox = 100;
  return {
    chamadas: chamadas, seqs: seqs,
    listarSeqs: function () { return Promise.resolve({ ativa: "", seqs: seqs.map(function (s) { return { id: s.id, nome: s.nome }; }) }); },
    inspecionarSeq: function (id) {
      var s = seqs.filter(function (x) { return x.id === id; })[0];
      if (!s) { return Promise.reject(new Error("não achei " + id)); }
      return Promise.resolve({ id: s.id, nome: s.nome, w: s.w || 1920, h: s.h || 1080, fps: s.fps || 29.97,
        clipsVideo: clips[id] || 0, clipsAudio: 1, markers: 0 });
    },
    duplicarSeq: function (origemId, nome, formato) {
      chamadas.duplicar.push({ origemId: origemId, nome: nome, formato: formato });
      if (opts.duplicarFalha) { return Promise.reject(new Error(opts.duplicarFalha)); }
      var o = seqs.filter(function (x) { return x.id === origemId; })[0] || {};
      var nova = { id: "st" + (prox++), nome: nome, w: (formato && formato.w) || o.w, h: (formato && formato.h) || o.h, fps: (formato && formato.fps) || o.fps };
      seqs.push(nova); clips[nova.id] = 0;
      return Promise.resolve({ id: nova.id, nome: nome, origemId: origemId, origemNome: o.nome || "", videoRemovidos: clips[origemId] || 0,
        formato: { antes: { w: o.w, h: o.h, fps: o.fps }, depois: { w: nova.w, h: nova.h, fps: nova.fps }, mudou: false, aviso: "" },
        aberta: true, ativaId: nova.id, ativaNome: nome });
    },
    ativarSeq: function (alvo) { chamadas.ativar.push(alvo); return Promise.resolve(alvo.nome); },
    capturarSelecaoTimeline: function (id) {
      chamadas.capturar.push(id);
      if (opts.semSelecao) { return Promise.reject(new Error("Selecione ao menos um clipe de vídeo na timeline.")); }
      return Promise.resolve({ caminho: "C:/tmp/timeline_fila_1.json", total: 3, sequenceId: id, sequenceName: "x" });
    }
  };
}
function carregar(opts) {
  opts = opts || {};
  var extras = {};
  if (opts.dom) { extras.document = opts.dom; }
  var amb = carregarVibe(["sequencia-trabalho.js"], extras);
  var V = amb.VIBE;
  V.projectStore = opts.store || storeFake({});
  V.ponte = opts.ponte || ponteFake();
  V.ui = { toasts: [], toast: function (m, t) { V.ui.toasts.push({ m: m, t: t }); } };
  if (opts.modal) { V.ui.modal = opts.modal; }
  V.sequenceContext = { encerrados: 0, fotos: 0,
    encerrarAcao: function () { V.sequenceContext.encerrados++; },
    fotografar: function () { V.sequenceContext.fotos++; return Promise.resolve({ sequenceID: "x" }); } };
  return { V: V, ST: V.sequenciaTrabalho, store: V.projectStore, ponte: V.ponte, ui: V.ui };
}

// ================= nomes =================
test("nomeBase tira TODOS os sufixos [IDEIA X] (o nome não encadeia)", function () {
  var ST = carregar().ST;
  assert.equal(ST.nomeBase("Sequência 01 [IDEIA C] [IDEIA B] [IDEIA D]"), "Sequência 01");
  assert.equal(ST.nomeBase("DECUPADO_OURO_05 [IDEIA B]"), "DECUPADO_OURO_05");
  assert.equal(ST.nomeBase("  Filme  "), "Filme");
  assert.equal(ST.nomeST("Sequência 01 [IDEIA C]", "D"), "Sequência 01 [IDEIA D]");
});

test("proximaLetraLivre começa em A e pula as que existem (sem diferenciar caixa)", function () {
  var ST = carregar().ST;
  assert.equal(ST.proximaLetraLivre("X", []), "A");
  assert.equal(ST.proximaLetraLivre("X", ["X [IDEIA A]", "x [ideia b]"]), "C");
  assert.equal(ST.letra(27), "AA");
});

test("ehNomeDecupagem: DECUPADO_* é decupagem; a cópia [IDEIA n] não", function () {
  var ST = carregar().ST;
  assert.equal(ST.ehNomeDecupagem("DECUPADO_OURO_05"), true);
  assert.equal(ST.ehNomeDecupagem("DECUPADO_FALA_01"), true);
  assert.equal(ST.ehNomeDecupagem("DECUPA.VIDEO ▸ DECUPADO OURO_01"), true);
  assert.equal(ST.ehNomeDecupagem("DECUPADO_OURO_05 [IDEIA A]"), false);
  assert.equal(ST.ehNomeDecupagem("Sequência 01"), false);
  assert.equal(ST.ehNomeDecupagem("DECUPA.VIDEO ▸ EDIÇÃO A"), false);
});

test("ehDecupagem também vale pelo registro da etapa Produzir › Decupagem", function () {
  var amb = carregar({ store: storeFake({ produzir: { decupagem: {
    sequencias: ["Minha decupagem"], referencias: [{ nome: "Minha decupagem", id: "seq-dec" }] } } }) });
  assert.equal(amb.ST.ehDecupagem({ id: "seq-dec", nome: "renomeada" }), true);
  assert.equal(amb.ST.ehDecupagem({ id: "outra", nome: "Minha decupagem" }), true);
  assert.equal(amb.ST.ehDecupagem({ id: "outra", nome: "Sequência 01" }), false);
  // ST registrada nunca é decupagem, mesmo com nome parecido
  amb.ST.registrar({ idST: "st1", nome: "Minha decupagem [IDEIA A]", idOrigem: "seq-dec", nomeOrigem: "Minha decupagem" });
  assert.equal(amb.ST.ehDecupagem({ id: "st1", nome: "Minha decupagem [IDEIA A]" }), false);
});

// ================= formato =================
test("validarFormato: par, dentro dos limites do Premiere, fps sensato", function () {
  var ST = carregar().ST;
  assert.equal(ST.validarFormato({ w: 1920, h: 1080, fps: 29.97 }).ok, true);
  assert.equal(ST.validarFormato({ w: 1921, h: 1080, fps: 29.97 }).ok, false);
  assert.match(ST.validarFormato({ w: 1921, h: 1080, fps: 29.97 }).erros[0], /par/);
  assert.equal(ST.validarFormato({ w: 8, h: 1080, fps: 29.97 }).ok, false);
  assert.equal(ST.validarFormato({ w: 16386, h: 1080, fps: 29.97 }).ok, false);
  assert.equal(ST.validarFormato({ w: 1920, h: 1080, fps: 0 }).ok, false);
  assert.equal(ST.validarFormato({ w: 1920, h: 1080, fps: 300 }).ok, false);
});

test("formatoInicial: padrão «igual à original»; a última escolha só volta se a origem tem o mesmo formato", function () {
  var ST = carregar().ST;
  var origem = { w: 3840, h: 2160, fps: 25 };
  var ini = ST.formatoInicial(origem, null);
  assert.deepEqual(j(ini), { preset: "original", w: 3840, h: 2160, fps: 25, fpsPreset: "original" });
  var lembrado = { origemFormato: { w: 3840, h: 2160, fps: 25 }, escolha: { preset: "v1080", w: 1080, h: 1920, fps: 30, fpsPreset: "chip" } };
  assert.deepEqual(j(ST.formatoInicial(origem, lembrado)), { preset: "v1080", w: 1080, h: 1920, fps: 30, fpsPreset: "chip" });
  // origem mudou de formato -> volta ao padrão
  assert.equal(ST.formatoInicial({ w: 1920, h: 1080, fps: 25 }, lembrado).preset, "original");
});

test("formularioFormato: presets, digitação, fps por chip e digitado, nome, validação e resumo leigo", function () {
  var ST = carregar().ST;
  var f = ST.formularioFormato({ w: 1920, h: 1080, fps: 29.97 }, null, "DECUPADO_OURO_05 [IDEIA A]");
  assert.equal(f.estado().preset, "original");
  assert.equal(f.escolherPreset("v1080"), true);
  assert.deepEqual(j([f.estado().w, f.estado().h, f.estado().preset]), [1080, 1920, "v1080"]);
  f.digitarLado("w", "1000");
  assert.equal(f.estado().preset, "custom");
  f.digitarLado("w", "1920"); f.digitarLado("h", "1080");
  assert.equal(f.estado().preset, "original");
  f.escolherFps(24);
  assert.deepEqual(j([f.estado().fps, f.estado().fpsPreset]), [24, "chip"]);
  f.digitarFps("29,97");
  assert.deepEqual(j([f.estado().fps, f.estado().fpsPreset]), [29.97, "original"]);
  f.digitarFps("31.5");
  assert.equal(f.estado().fpsPreset, "custom");
  f.escolherFps("original");
  assert.equal(f.validar().ok, true);
  f.digitarLado("h", "1081");
  assert.equal(f.validar().ok, false);
  f.digitarLado("h", "1080");
  f.digitarNome("");
  assert.match(f.validar().erros[0], /nome/);
  f.digitarNome("DECUPADO_OURO_06");
  assert.match(f.validar().erros[0], /decupagem/);
  f.digitarNome("DECUPADO_OURO_05 [IDEIA A]");
  assert.equal(f.validar().ok, true);
  assert.deepEqual(j(f.resultado()), { nome: "DECUPADO_OURO_05 [IDEIA A]", w: 1920, h: 1080, fps: 29.97, preset: "original", fpsPreset: "original" });
  assert.match(f.resumo(), /Vai nascer: «DECUPADO_OURO_05 \[IDEIA A\]» · 1920×1080 \(igual à original\) · 29,97 fps/);
  assert.equal(f.escolherPreset("inexistente"), false);
});

// ================= store / família =================
test("registrar grava workSequences no projeto; família origem↔ST; stCorrente; marcarIdeia", function () {
  var amb = carregar();
  var ST = amb.ST;
  assert.equal(ST.registro("st1"), null);
  var r = ST.registrar({ idST: "st1", nome: "X [IDEIA A]", idOrigem: "seq-x", nomeOrigem: "X", formato: { w: 1920, h: 1080, fps: 29.97 },
    criadaEm: "2026-08-26T10:00:00.000Z", selecaoRef: { caminho: "C:/t.json", total: 3 } });
  assert.equal(r.snapshotId, "origem_seq-x");
  var mem = amb.store.mem();
  assert.equal(mem.workSequences.byId.st1.idOrigem, "seq-x");
  assert.deepEqual(j(mem.workSequences.porOrigem["seq-x"]), ["st1"]);
  assert.equal(ST.ehST("st1"), true);
  assert.equal(ST.ehST("seq-x"), false);
  assert.equal(ST.origemDe("st1"), "seq-x");
  assert.equal(ST.origemDe("seq-x"), "seq-x");
  assert.equal(ST.mesmaFamilia("st1", "seq-x"), true);
  assert.equal(ST.mesmaFamilia("st1", "outra"), false);
  assert.deepEqual(j(ST.familiaDe("seq-x").ids), ["seq-x", "st1"]);
  assert.deepEqual(j(ST.familiaDe("st1").ids), ["seq-x", "st1"]);
  ST.registrar({ idST: "st2", nome: "X [IDEIA B]", idOrigem: "seq-x", nomeOrigem: "X", criadaEm: "2026-08-26T20:00:00.000Z" });
  assert.equal(ST.registroDaOrigem("seq-x").idST, "st2");
  assert.equal(ST.stCorrente("seq-x").id, "st2");
  assert.equal(ST.stCorrente("st1").id, "st1");
  assert.equal(ST.stCorrente("nada"), null);
  assert.match(ST.fraseTrabalho("st1"), /Trabalhando em «X \[IDEIA A\]» \(a partir de «X»\)/);
  assert.match(ST.fraseTrabalho("seq-x"), /moram em «X \[IDEIA B\]»/);
  assert.equal(ST.fraseTrabalho("nada"), "");
  assert.equal(ST.marcarIdeia("st1", "plan-1"), true);
  assert.equal(ST.registro("st1").ideiaEditPlanId, "plan-1");
  assert.equal(ST.marcarIdeia("nao-existe", "p"), false);
  assert.equal(ST.ehDoPlugin({ id: "st1", nome: "X [IDEIA A]" }), true);
  assert.equal(ST.ehDoPlugin({ id: "q", nome: "DECUPA.VIDEO ▸ EDIÇÃO A" }), true);
  assert.equal(ST.ehDoPlugin({ id: "q", nome: "DECUPADO_OURO_05" }), false);
});

// ================= alvoParaIdeia =================
test("alvoParaIdeia: origem sem ST → modelo é a origem, nada a reutilizar, base sem sufixo", function () {
  var ponte = ponteFake({ seqs: [{ id: "dec", nome: "DECUPADO_OURO_05", w: 3840, h: 2160, fps: 25 }], clips: { dec: 19 } });
  var amb = carregar({ ponte: ponte });
  return amb.ST.alvoParaIdeia({ id: "dec", nome: "DECUPADO_OURO_05" }).then(function (p) {
    assert.equal(p.reutilizar, null);
    assert.deepEqual(j(p.origem), { id: "dec", nome: "DECUPADO_OURO_05" });
    assert.equal(p.modelo.id, "dec");
    assert.equal(p.modelo.ehST, false);
    assert.deepEqual(j(p.modelo.formato), { w: 3840, h: 2160, fps: 25 });
    assert.equal(p.base, "DECUPADO_OURO_05");
    assert.equal(p.ativaEhST, false);
  });
});

test("alvoParaIdeia: reutiliza a ST da origem quando ela está viva, sem ideia e vazia de vídeo", function () {
  var ponte = ponteFake({ seqs: [{ id: "dec", nome: "DECUPADO_OURO_05" }, { id: "st1", nome: "DECUPADO_OURO_05 [IDEIA A]" }], clips: { dec: 19, st1: 0 } });
  var amb = carregar({ ponte: ponte });
  amb.ST.registrar({ idST: "st1", nome: "DECUPADO_OURO_05 [IDEIA A]", idOrigem: "dec", nomeOrigem: "DECUPADO_OURO_05" });
  return amb.ST.alvoParaIdeia({ id: "dec", nome: "DECUPADO_OURO_05" }).then(function (p) {
    assert.equal(p.reutilizar.id, "st1");
    assert.equal(p.modelo.id, "st1");
    assert.equal(p.modelo.ehST, true);
    // com ideia marcada, não reutiliza — mas continua sendo o modelo
    amb.ST.marcarIdeia("st1", "plan-1");
    return amb.ST.alvoParaIdeia({ id: "dec", nome: "DECUPADO_OURO_05" });
  }).then(function (p2) {
    assert.equal(p2.reutilizar, null);
    assert.equal(p2.modelo.id, "st1");
  });
});

test("alvoParaIdeia: ST com vídeo não é reutilizada; ST apagada do projeto é ignorada; ativa=ST resolve a origem", function () {
  var ponte = ponteFake({ seqs: [{ id: "dec", nome: "DECUPADO_OURO_05" }, { id: "st1", nome: "DECUPADO_OURO_05 [IDEIA A]" }], clips: { dec: 19, st1: 22 } });
  var amb = carregar({ ponte: ponte });
  amb.ST.registrar({ idST: "st1", nome: "DECUPADO_OURO_05 [IDEIA A]", idOrigem: "dec", nomeOrigem: "DECUPADO_OURO_05", criadaEm: "2026-08-26T10:00:00.000Z" });
  amb.ST.registrar({ idST: "st-apagada", nome: "DECUPADO_OURO_05 [IDEIA B]", idOrigem: "dec", nomeOrigem: "DECUPADO_OURO_05", criadaEm: "2026-08-26T11:00:00.000Z" });
  return amb.ST.alvoParaIdeia({ id: "st1", nome: "DECUPADO_OURO_05 [IDEIA A]" }).then(function (p) {
    assert.equal(p.reutilizar, null, "ST com 22 clipes de vídeo não recebe outra ideia por cima");
    assert.equal(p.modelo.id, "st1", "a ativa (ST viva) é o modelo");
    assert.deepEqual(j(p.origem), { id: "dec", nome: "DECUPADO_OURO_05" });
    assert.equal(p.base, "DECUPADO_OURO_05");
    assert.equal(p.ativaEhST, true);
  });
});

// ================= garantirParaMusica =================
test("garantirParaMusica: ativa já é ST do plugin → usa ela, nada é criado", function () {
  var ponte = ponteFake({ seqs: [{ id: "st1", nome: "X [IDEIA A]" }] });
  var amb = carregar({ ponte: ponte });
  amb.ST.registrar({ idST: "st1", nome: "X [IDEIA A]", idOrigem: "x", nomeOrigem: "X" });
  return amb.ST.garantirParaMusica({ sequenceID: "st1", nome: "X [IDEIA A]" }).then(function (r) {
    assert.equal(r.trocou, false);
    assert.deepEqual(j(r.st), { id: "st1", nome: "X [IDEIA A]" });
    assert.deepEqual(j(r.origem), { id: "x", nome: "X" });
    assert.equal(ponte.chamadas.duplicar.length, 0);
  });
});

test("garantirParaMusica numa DECUPADO_ cria a ST (sem pergunta): clone da origem, nome [IDEIA A], seleção capturada como referência, registro e aviso leigo", function () {
  var ponte = ponteFake({ seqs: [{ id: "dec", nome: "DECUPADO_OURO_05", w: 1920, h: 1080, fps: 29.97 }], clips: { dec: 19 } });
  var amb = carregar({ ponte: ponte });
  return amb.ST.garantirParaMusica({ sequenceID: "dec", nome: "DECUPADO_OURO_05", w: 1920, h: 1080, fps: 29.97 }, { perguntar: false })
    .then(function (r) {
      assert.equal(r.trocou, true);
      assert.equal(r.criada, true);
      assert.equal(r.st.nome, "DECUPADO_OURO_05 [IDEIA A]");
      assert.deepEqual(j(r.origem), { id: "dec", nome: "DECUPADO_OURO_05" });
      assert.equal(ponte.chamadas.duplicar.length, 1);
      assert.equal(ponte.chamadas.duplicar[0].origemId, "dec");
      assert.deepEqual(j(ponte.chamadas.duplicar[0].formato), { w: 1920, h: 1080, fps: 29.97, rota: "" }, "mesmo fps: rota clone");
      assert.deepEqual(j(ponte.chamadas.capturar), ["dec"], "a seleção é capturada NA ORIGEM antes da troca");
      var reg = amb.ST.registro(r.st.id);
      assert.equal(reg.idOrigem, "dec");
      assert.equal(reg.selecaoRef.total, 3);
      assert.equal(amb.V.sequenceContext.encerrados, 1, "a ação presa na origem é encerrada");
      assert.equal(amb.V.sequenceContext.fotos, 1, "o contexto é refotografado na ST");
      var ok = amb.ui.toasts.filter(function (t) { return t.t === "ok"; });
      assert.equal(ok[0].m, "Criei «DECUPADO_OURO_05 [IDEIA A]» a partir de «DECUPADO_OURO_05» — a original fica intacta.");
      // segunda música na mesma origem: reutiliza a ST vazia, não cria outra
      return amb.ST.garantirParaMusica({ sequenceID: "dec", nome: "DECUPADO_OURO_05" }, { perguntar: false });
    }).then(function (r2) {
      assert.equal(r2.criada, false);
      assert.equal(r2.trocou, true);
      assert.equal(r2.st.nome, "DECUPADO_OURO_05 [IDEIA A]");
      assert.equal(ponte.chamadas.duplicar.length, 1);
      assert.equal(ponte.chamadas.ativar.length, 1, "a ST é ativada pra música cair nela");
    });
});

test("garantirParaMusica sem seleção na origem não é erro (referência vazia)", function () {
  var ponte = ponteFake({ seqs: [{ id: "s", nome: "Sequência 01" }], semSelecao: true });
  var amb = carregar({ ponte: ponte });
  return amb.ST.garantirParaMusica({ sequenceID: "s", nome: "Sequência 01" }, { perguntar: false }).then(function (r) {
    assert.equal(r.criada, true);
    assert.equal(amb.ST.registro(r.st.id).selecaoRef, null);
  });
});

test("garantirParaMusica com popup: cancelar não cria nada e o gesto não segue", function () {
  var dom = domFake();
  var modais = [];
  var ponte = ponteFake({ seqs: [{ id: "dec", nome: "DECUPADO_OURO_05" }] });
  var amb = carregar({ ponte: ponte, dom: dom, modal: function (opts) { modais.push(opts); opts.aoCancelar(); return { fechar: function () {} }; } });
  return amb.ST.garantirParaMusica({ sequenceID: "dec", nome: "DECUPADO_OURO_05", w: 1920, h: 1080, fps: 29.97 }).then(function (r) {
    assert.equal(r.cancelado, true);
    assert.equal(r.trocou, false);
    assert.equal(ponte.chamadas.duplicar.length, 0);
    assert.equal(modais.length, 1);
    assert.equal(modais[0].titulo, "Nova sequência de trabalho a partir de «DECUPADO_OURO_05»");
    assert.equal(modais[0].ok, "Criar sequência");
    assert.equal(modais[0].unico, "sequencia-trabalho-formato");
  });
});

test("popup: chips de preset/fps, nome editável, validação segura o OK, escolha vira formato da ST e é lembrada", function () {
  var dom = domFake();
  var modal = null;
  var ponte = ponteFake({ seqs: [{ id: "dec", nome: "DECUPADO_OURO_05", w: 1920, h: 1080, fps: 29.97 }] });
  var caixa = { className: "modal fam-vio" };
  var amb = carregar({ ponte: ponte, dom: dom, modal: function (opts) { modal = opts; return { fechar: function () {}, el: { firstChild: caixa } }; } });
  var p = amb.ST.garantirParaMusica({ sequenceID: "dec", nome: "DECUPADO_OURO_05", w: 1920, h: 1080, fps: 29.97 });
  return new Promise(function (res) { setTimeout(res, 0); }).then(function () {
    assert.ok(modal, "o modal abriu");
    assert.equal(caixa.className, "modal fam-vio st-modal", "a caixa ganha a marca do módulo (largura/botões à direita)");
    assert.ok(dom.head.children.some(function (e) { return e.tagName === "style" && e.textContent.indexOf(".st-chip.on{background:#2b4a7a") >= 0; }),
      "CSS próprio injetado uma vez (chip «on» azul como no Grading)");
    var raiz = modal.corpoEl;
    assert.equal(raiz.className, "st-popup");
    // contexto em UMA linha cinza
    assert.equal(raiz.children[0].className, "st-contexto");
    assert.equal(raiz.children[0].textContent, "A partir de «DECUPADO_OURO_05» · 1920×1080 · 29,97 fps — a original fica intacta");
    // rótulos de bloco em caixa-alta pequena (classe st-rotulo)
    var rotulos = achar(raiz, function (e) { return e.className === "st-rotulo"; }).map(function (e) { return e.textContent; });
    assert.deepEqual(rotulos, ["Orientação e resolução", "Personalizado", "Quadros por segundo", "Nome da sequência"]);
    // grid de 2 colunas com 6 chips iguais: ícone + nome + resolução
    var grid = achar(raiz, function (e) { return e.className === "st-grid"; })[0];
    assert.equal(grid.children.length, 6);
    var chips = grid.children;
    assert.deepEqual(chips.map(function (c) { return c.getAttribute("data-preset"); }), ["original", "h1080", "v1080", "q1080", "h4k", "v4k"]);
    assert.deepEqual(chips.map(function (c) { return c.children[0].textContent; }), ["\u25AD", "\u25AD", "\u25AF", "\u25A2", "\u25AD", "\u25AF"]);
    assert.equal(chips[0].children[1].children[0].textContent, "Igual à original");
    assert.equal(chips[0].children[1].children[1].textContent, "1920×1080");
    assert.equal(chips[2].children[1].children[0].textContent, "Vertical");
    assert.equal(chips[2].children[1].children[1].textContent, "1080×1920");
    var ligados = chips.filter(function (c) { return c.getAttribute("aria-pressed") === "true"; });
    assert.deepEqual(ligados.map(function (c) { return c.getAttribute("data-preset"); }), ["original"]);
    // personalizado: dois campos com rótulo em cima, inputs escuros (st-num), × no meio
    var custom = achar(raiz, function (e) { return e.className === "st-custom"; })[0];
    assert.equal(custom.children.length, 3);
    assert.equal(custom.children[0].children[0].textContent, "Largura");
    assert.equal(custom.children[2].children[0].textContent, "Altura");
    assert.equal(custom.children[1].textContent, "×");
    var inputs = achar(raiz, function (e) { return e.tagName === "input"; });
    assert.equal(inputs.length, 4);
    assert.ok(inputs.every(function (i) { return /\bst-num\b/.test(i.className); }), "nenhum input branco do sistema");
    // «outro» nasce vazio quando um chip de fps está aceso (aqui: «igual (29,97)»)
    assert.deepEqual([inputs[0].value, inputs[1].value, inputs[2].value], ["1920", "1080", ""]);
    // fps: grid de 5 colunas + campo «outro» à direita
    var gridFps = achar(raiz, function (e) { return e.className === "st-grid-fps"; })[0];
    assert.equal(gridFps.children.length, 9);
    assert.deepEqual(gridFps.children.map(function (c) { return c.getAttribute("data-fps"); }),
      ["original", "23.976", "24", "25", "29.97", "30", "50", "59.94", "60"]);
    assert.equal(gridFps.children[0].textContent, "igual (29,97)");
    assert.equal(gridFps.children[0].getAttribute("aria-pressed"), "true");
    var outro = achar(raiz, function (e) { return /\bst-outro\b/.test(e.className); })[0];
    assert.equal(outro.children[0].textContent, "outro");
    assert.equal(outro.children[1], inputs[2]);
    // nome JÁ preenchido, placeholder só de reserva, erro escondido ao abrir
    assert.equal(inputs[3].value, "DECUPADO_OURO_05 [IDEIA A]", "nome sugerido = <base> [IDEIA n]");
    assert.equal(inputs[3].getAttribute("placeholder"), "nome da sequência de trabalho");
    var erro = achar(raiz, function (e) { return e.className === "st-erro"; })[0];
    assert.equal(erro.style.display, "none");
    assert.equal(erro.textContent, "");
    var avisoFps = achar(raiz, function (e) { return e.className === "st-aviso-fps"; })[0];
    assert.equal(avisoFps.style.display, "none", "sem capacidade medida, nenhum aviso de fps");
    // rodapé: resumo em destaque
    var resumo = achar(raiz, function (e) { return e.className === "st-resumo"; })[0];
    assert.match(resumo.textContent, /^Vai nascer: «DECUPADO_OURO_05 \[IDEIA A\]» · 1920×1080 \(igual à original\) · 29,97 fps \(igual à original\)$/);
    // vertical + 25 fps + nome próprio
    chips[2].disparar("click");
    assert.deepEqual([inputs[0].value, inputs[1].value], ["1080", "1920"]);
    assert.equal(chips[2].getAttribute("aria-pressed"), "true");
    assert.equal(chips[0].getAttribute("aria-pressed"), "false");
    gridFps.children[3].disparar("click");
    assert.equal(inputs[2].value, "", "chip 25 aceso → «outro» fica vazio");
    assert.equal(gridFps.children[3].getAttribute("aria-pressed"), "true");
    // digitar tira TODOS os chips de resolução; largura ímpar segura o OK e mostra o erro
    inputs[0].value = "1081"; inputs[0].disparar("input");
    assert.ok(chips.every(function (c) { return c.getAttribute("aria-pressed") === "false"; }), "ao digitar nenhum chip fica marcado");
    assert.equal(modal.validarOk(), false);
    assert.match(amb.ui.toasts[amb.ui.toasts.length - 1].m, /par/);
    assert.equal(erro.style.display, "");
    assert.match(erro.textContent, /par/);
    inputs[0].value = "1080"; inputs[0].disparar("input");
    assert.equal(erro.style.display, "none");
    // apagar o nome mostra «precisa de um nome» só agora (nunca ao abrir)
    inputs[3].value = ""; inputs[3].disparar("input");
    assert.match(erro.textContent, /nome/);
    inputs[3].value = "Reels da evento"; inputs[3].disparar("input");
    assert.match(resumo.textContent, /^Vai nascer: «Reels da evento» · 1080×1920 · 25 fps$/);
    assert.equal(modal.validarOk(), true);
    modal.aoOk();
    return p;
  }).then(function (r) {
    assert.equal(r.criada, true);
    assert.equal(r.st.nome, "Reels da evento");
    assert.deepEqual(j(ponte.chamadas.duplicar[0].formato), { w: 1080, h: 1920, fps: 25, rota: "auto" },
      "fps diferente e capacidade nunca medida: clone e, se o fps não pegar, vazia");
    var lembrado = amb.store.mem().workSequences.ultimoFormato;
    assert.deepEqual(j(lembrado.origemFormato), { w: 1920, h: 1080, fps: 29.97 });
    assert.equal(lembrado.escolha.preset, "v1080");
    // próxima ST da MESMA origem/formato nasce com a escolha lembrada pré-marcada
    var f2 = amb.ST.formularioFormato({ w: 1920, h: 1080, fps: 29.97 }, lembrado, "x");
    assert.deepEqual(j([f2.estado().preset, f2.estado().w, f2.estado().h, f2.estado().fps]), ["v1080", 1080, 1920, 25]);
  });
});

test("criar recusa nome vazio ou de decupagem e propaga falha do host sem registrar", function () {
  var ponte = ponteFake({ seqs: [{ id: "dec", nome: "DECUPADO_OURO_05" }], duplicarFalha: "clone falhou" });
  var amb = carregar({ ponte: ponte });
  return amb.ST.criar({ origem: { id: "dec", nome: "DECUPADO_OURO_05" }, nome: "DECUPADO_OURO_06", formato: {} }).then(function () {
    assert.fail("devia recusar");
  }, function (e) {
    assert.match(e.message, /decupagem/);
    return amb.ST.criar({ origem: { id: "dec", nome: "DECUPADO_OURO_05" }, nome: "DECUPADO_OURO_05 [IDEIA A]", formato: {} });
  }).then(function () { assert.fail("devia falhar"); }, function (e) {
    assert.match(e.message, /clone falhou/);
    assert.deepEqual(j(Object.keys((amb.store.mem().workSequences || {}).byId || {})), []);
  });
});

test("capacidade do fps (probe): registrar → estado; rotaPara decide clone/vazia/auto; popup avisa ANTES quando não dá", function () {
  var dom = domFake();
  var modal = null;
  var ponte = ponteFake({ seqs: [{ id: "dec", nome: "DECUPADO_OURO_06", w: 1920, h: 1080, fps: 23.976 },
    { id: "dec7", nome: "DECUPADO_OURO_07", w: 1920, h: 1080, fps: 23.976 }] });
  var amb = carregar({ ponte: ponte, dom: dom, modal: function (opts) { modal = opts; return { fechar: function () {}, el: { firstChild: { className: "modal" } } }; } });
  var ST = amb.ST;
  assert.equal(ST.capacidadeFps(), null);
  assert.equal(ST.rotaPara({ w: 1920, h: 1080, fps: 25 }, { fps: 23.976 }), "auto", "nunca medido: clone e, se não pegar, vazia");
  assert.equal(ST.rotaPara({ w: 1920, h: 1080, fps: 23.976 }, { fps: 23.976 }), "", "mesmo fps: nada a rotear");
  var cap = ST.registrarCapacidadeFps({ recomendacao: "vazia:time-ticks", fpsPedido: 25, origem: { fps: 23.976 } });
  assert.deepEqual(j(cap).estado, "vazia");
  assert.equal(ST.capacidadeFps().via, "time-ticks");
  assert.equal(ST.rotaPara({ fps: 25 }, { fps: 23.976 }), "vazia");
  ST.registrarCapacidadeFps({ recomendacao: "clone:ticks-no-objeto" });
  assert.equal(ST.rotaPara({ fps: 25 }, { fps: 23.976 }), "");
  // a rota viaja no formato pedido ao host
  ST.registrarCapacidadeFps({ recomendacao: "vazia:time-ticks" });
  return ST.criar({ origem: { id: "dec", nome: "DECUPADO_OURO_06" }, nome: "DECUPADO_OURO_06 [IDEIA A]",
    formato: { w: 1920, h: 1080, fps: 25 }, formatoOrigem: { w: 1920, h: 1080, fps: 23.976 } }).then(function (st) {
    assert.equal(ponte.chamadas.duplicar[0].formato.rota, "vazia");
    assert.equal(st.rota, "clone", "o dublê da ponte não devolve rota; o painel mostra o que o host disse");
    // «nao»: o popup avisa antes e trava o fps
    ST.registrarCapacidadeFps({ recomendacao: "nao", origem: { fps: 23.976 } });
    assert.equal(ST.rotaPara({ fps: 25 }, { fps: 23.976 }), "");
    var f = ST.formularioFormato({ w: 1920, h: 1080, fps: 23.976 }, null, "x", { fpsTravado: true });
    assert.equal(f.escolherFps(25), false);
    assert.equal(f.digitarFps("25"), false);
    assert.equal(f.estado().fps, 23.976);
    var pr = ST.garantirParaMusica({ sequenceID: "dec7", nome: "DECUPADO_OURO_07", w: 1920, h: 1080, fps: 23.976 });
    return new Promise(function (res) { setTimeout(res, 0); }).then(function () {
      var aviso = achar(modal.corpoEl, function (e) { return e.className === "st-aviso-fps"; })[0];
      assert.equal(aviso.style.display, undefined);
      assert.equal(aviso.textContent, "O Premiere não deixa mudar o fps de uma cópia — a sequência nasce em 23,976 fps (igual à original).");
      var gridFps = achar(modal.corpoEl, function (e) { return e.className === "st-grid-fps"; })[0];
      assert.ok(gridFps.children.every(function (c) { return c.getAttribute("disabled") === "disabled"; }), "chips de fps desligados");
      gridFps.children[3].disparar("click");
      var inputs = achar(modal.corpoEl, function (e) { return e.tagName === "input"; });
      assert.equal(inputs[2].value, "", "clicar num fps não muda nada («outro» segue vazio: chip «igual» aceso)");
      assert.equal(inputs[2].getAttribute("disabled"), "disabled");
      modal.aoOk();
      return pr;
    }).then(function (r) {
      assert.equal(r.criada, true);
      assert.equal(ponte.chamadas.duplicar[1].formato.fps, 23.976, "a ST nasce no fps da original, como avisado");
      assert.equal(ponte.chamadas.duplicar[1].formato.rota, "");
    });
  });
});

// ================= a ST ATIVA manda na frase (aceite S4, 26/08) =================
// Medido ao vivo: a origem tinha 4 STs; o editor estava DENTRO da [IDEIA C]
// recém-criada e o card dizia «A grade e a música desta origem moram em
// «[IDEIA B]»». «Mais recente por criadaEm» continua sendo o padrão, mas
// quando a ativa é ST desta origem a resposta certa é ela — é nela que a
// música e a grade estão entrando.
test("stCorrente/fraseTrabalho apontam a ST ATIVA da origem, não a mais recente", function () {
  var amb = carregar();
  var ST = amb.ST;
  ST.registrar({ idST: "st-b", nome: "DECUPADO_OURO_06 [IDEIA B]", idOrigem: "orig",
    nomeOrigem: "DECUPADO_OURO_06", criadaEm: "2026-08-26T21:47:00.000Z" });
  ST.registrar({ idST: "st-c", nome: "DECUPADO_OURO_06 [IDEIA C]", idOrigem: "orig",
    nomeOrigem: "DECUPADO_OURO_06", criadaEm: "2026-08-26T22:46:00.000Z" });
  // sem ativa conhecida: o padrão de sempre (a mais recente)
  assert.equal(ST.stCorrente("orig").id, "st-c");
  // com a B aberta no Premiere, a frase tem de falar da B
  amb.V.sequenceContext.atual = function () { return { sequenceID: "st-b" }; };
  assert.equal(ST.stCorrente("orig").id, "st-b",
    "a ST ativa da origem manda — é nela que a música está entrando");
  assert.ok(ST.fraseTrabalho("orig").indexOf("[IDEIA B]") >= 0, ST.fraseTrabalho("orig"));
  // ativa de OUTRA família não sequestra a resposta
  amb.V.sequenceContext.atual = function () { return { sequenceID: "outra-coisa" }; };
  assert.equal(ST.stCorrente("orig").id, "st-c");
});
