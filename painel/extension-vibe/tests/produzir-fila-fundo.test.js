"use strict";
// F0 (25/09) — «a fila que congela».
//
// Aceite vivo do dono: o cartão «producao» do rodapé ficou 32 min parado em
// «Decupando fala · montando entrega» com o corrente.py já terminado. Quem
// espelha o corrente.json no cartão é o relógio da aba Produzir
// (produzir-fila.js: sincronizar → espelharNoJob → fila.concluir), e sair da
// aba chamava produzirFila.parar(), que matava o relógio e zerava o estado.
// Abrir a aba de novo destravava.
//
// O que este arquivo trava (fila.js REAL + casca REAL da aba):
//   - sair da aba com um lote rodando NÃO mata o relógio: o cartão segue
//     recebendo o progresso e termina «concluido» sem a aba na tela;
//   - sem a aba, nada pousa no projeto (a aterrissagem espera a volta);
//   - voltar à aba reaproveita o estado e o MESMO relógio — nunca dois;
//   - sair da aba sem lote rodando continua limpando tudo, como antes;
//   - projeto trocado em segundo plano encerra o acompanhamento.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");
var dom = require("./_dom-fake.js");

function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }
async function ticks(n) { for (var i = 0; i < (n || 4); i++) { await tick(); } }

var CTX = { sequenceID: "seq-1", nome: "CLIENTE PILULA 03", fps: 30, w: 1920, h: 1080 };
var ALVO = { sequenceId: "seq-1", sequenceName: "CLIENTE PILULA 03", provenance: "user" };

function planoRodando(extra) {
  var p = {
    versao: 1, idLote: "lote-1-fila-9", filaId: "producao-lote-1-fila-9",
    nomeLote: "CARTÃO A", nomeBin: "CARTÃO A", modo: "pasta",
    origem: "C:/ev", destino: "C:/ev",
    selecao: ["C:/ev/A.mp4", "C:/ev/B.mp4"], mapa: {},
    etapas: { backup: false, proxies: false, movimento: false, fala: true, resumo: false, ideia: false },
    fala: { modo: "todos", arquivos: [] },
    estado: { fase: "fala", erro: null, porArquivo: {},
      progresso: { feitos: 1, total: 2, atual: "A.mp4", detalhe: "montando entrega" } },
    saidas: {}, relatorio: {}, aterrissagem: { estado: "pendente" }, pid: 0,
    heartbeat: new Date().toISOString()
  };
  for (var k in (extra || {})) { p[k] = extra[k]; }
  return p;
}
function refDe(plano) {
  return { destino: plano.destino, idLote: plano.idLote,
    caminhoPlano: plano.caminhoPlano || "", nomeLote: plano.nomeLote };
}
function chaveRef(ref) {
  if (typeof ref === "string") { return ref; }
  return String((ref && (ref.caminhoPlano || (ref.destino + "::" + ref.idLote))) || "");
}

// relógio de mentira: cada setInterval vira um registro que o teste bate à mão
function relogioFake() {
  var r = { lista: [] };
  r.setInterval = function (fn, ms) {
    var h = { fn: fn, ms: ms, vivo: true };
    r.lista.push(h);
    return h;
  };
  r.clearInterval = function (h) { if (h) { h.vivo = false; } };
  return r;
}

function ambiente(opts) {
  opts = opts || {};
  var doc = dom.criarDocumento();
  var relogio = relogioFake();
  var chamadas = { importarPasta: [], importarXmls: [], marcadas: [], toasts: [] };
  var disco = {};
  var projeto = { id: "proj1" };
  var memoria = { devProduzir: true, camadas: [] };
  var VIBE = {};
  VIBE.ui = { toast: function (m) { chamadas.toasts.push(String(m)); } };
  VIBE.estado = { projetoAtual: function () { return projeto.id; } };
  VIBE.projectStore = {
    alvoMontagemAtual: function () { return ALVO; },
    lerProjeto: function () {
      return { hostBindings: { sequences: {}, editingTarget: ALVO },
        directorDrafts: { activeId: "d1",
          byId: { d1: { mode: "batida", rhythm: "padrao", request: "" } } } };
    }
  };
  VIBE.sequenceContext = {
    fotografar: function () { return Promise.resolve(CTX); },
    resolverAcao: function () { return Promise.resolve(CTX); }
  };
  VIBE.ponte = {
    lerMemoria: function () { return memoria; },
    salvarMemoria: function (patch) {
      for (var k in patch) { if (Object.prototype.hasOwnProperty.call(patch, k)) { memoria[k] = patch[k]; } }
    },
    pastaTrabalho: function () { return "C:/ev/_decupar/proj1"; },
    projetoAtual: function () { return { path: "C:/proj/teste.prproj", dir: "C:/proj", id: projeto.id, nome: "teste" }; },
    projetoInfo: function () { return Promise.resolve(VIBE.ponte.projetoAtual()); },
    caminhoMemoria: function () { return "C:/ev/_decupar/proj1/vibe_projeto.json"; },
    gravarTmp: function (nome) { return "C:/tmp/" + nome; },
    proxies: { anexarExistentes: function () { return Promise.resolve({ anexados: 0, jaTinha: 0 }); } },
    corrente: {
      ler: function (ref) { return disco[chaveRef(ref)] || null; },
      viva: function (plano) {
        if (!plano || !plano.heartbeat) { return false; }
        var t = Date.parse(plano.heartbeat);
        return !!t && (Date.now() - t) < 90000;
      },
      disparar: function () { return Promise.resolve(""); },
      cancelar: function () { return Promise.resolve(true); },
      retomar: function () { return Promise.resolve("ok"); },
      marcarAterrissagem: function (ref, dados) {
        chamadas.marcadas.push(dados);
        var p = disco[chaveRef(ref)];
        if (p) { p.aterrissagem = dados; }
        return Promise.resolve(true);
      },
      importarPasta: function (arquivos, bin) {
        chamadas.importarPasta.push({ arquivos: arquivos, bin: bin });
        return Promise.resolve({ importados: arquivos.length, jaEstavam: 0 });
      },
      importarXmls: function (xmls, bin) {
        chamadas.importarXmls.push({ xmls: xmls, bin: bin });
        return Promise.resolve({ importados: xmls.length, nomes: ["DECUPADO_FALA"] });
      }
    }
  };
  VIBE.montagemUI = {
    camadasDoAlvo: function (c) { return c || []; },
    ehCamadaMarkers: function () { return false; },
    ehNomeEdicaoVibe: function () { return true; },
    aterrissarIdeia: function () { return Promise.resolve({ id: "seq-b", nome: "EDIÇÃO B" }); }
  };
  VIBE.fluxoGrade = { lerGridReal: function () { return Promise.resolve({ n: 42 }); } };
  VIBE.produzirEstilo = {
    escolhida: function () { return { ligado: false, receita: "", ousadia: 0.5 }; },
    selecionada: function () { return ""; }
  };
  VIBE.produzirFala = { papel: function () { return "off"; } };
  VIBE.produzirDecupagem = { dados: function () { return { arquivosFala: [], plano: null, lote: null }; } };
  VIBE.falaMontarRoteiro = function (blocos) { return { blocos: blocos }; };
  VIBE.falaContador = function () { return { estouro: false }; };

  var amb = raiz.carregarVibe(
    ["fila.js", "produzir.js", "largada.js", "diretor-args.js", "diretor-snapshot.js",
      "produzir-fila.js", "produzir-ui.js"],
    { document: doc, VIBE: VIBE,
      setInterval: relogio.setInterval, clearInterval: relogio.clearInterval });
  amb.doc = doc;
  amb.relogio = relogio;
  amb.chamadas = chamadas;
  amb.disco = disco;
  amb.projeto = projeto;
  amb.F = amb.VIBE.produzirFila;
  // só os relógios da FILA (o sincronizar do dono do modo), vivos
  amb.relogiosDaFila = function () {
    return relogio.lista.filter(function (h) { return h.vivo && h.fn === amb.F.sincronizar; });
  };
  amb.bater = function () {
    amb.relogiosDaFila().forEach(function (h) { h.fn(); });
  };
  amb.card = function (id) {
    return amb.VIBE.fila.listar().filter(function (t) { return t.id === id; })[0] || null;
  };
  amb.guardarPlano = function (p) {
    disco[chaveRef(refDe(p))] = p;
    amb.contexto.localStorage.setItem("v4.correntes::" + projeto.id, JSON.stringify([refDe(p)]));
  };
  // a aba Produzir na tela: devolve o «sair da aba» da casca de verdade
  amb.abrirAba = function () {
    var host = new dom.Elemento("div", doc);
    amb.host = host;
    return amb.VIBE.produzirUi.render(host, {});
  };
  if (opts.plano) { amb.guardarPlano(opts.plano); }
  return amb;
}

test("F0: trocar de aba com o lote rodando mantém o relógio e o cartão termina «concluido»",
  async function () {
    var plano = planoRodando();
    var amb = ambiente({ plano: plano });
    await amb.VIBE.fila.pronto();   // a reidratação do boot vem ANTES da aba
    var sair = amb.abrirAba();
    await ticks();
    assert.equal(amb.F.dados().fase, "rodando");
    assert.equal(amb.relogiosDaFila().length, 1, "a aba reata o lote vivo com UM relógio");
    var card = amb.card("producao-lote-1-fila-9");
    assert.ok(card, "o cartão «producao» existe no rodapé");
    assert.notEqual(card.estado, "concluido");

    sair();   // o editor foi para outra aba
    assert.equal(amb.relogiosDaFila().length, 1,
      "o relógio que acompanha o lote NÃO morre com a aba");

    // a corrente avança sem a aba na tela: o cartão recebe o progresso
    plano.estado.progresso = { feitos: 2, total: 2, atual: "B.mp4", detalhe: "gravando resultado" };
    plano.heartbeat = new Date().toISOString();
    amb.bater();
    card = amb.card("producao-lote-1-fila-9");
    assert.equal(card.progresso.feito, 2, "o espelho seguiu vivo: " + JSON.stringify(card.progresso));

    // o corrente.py terminou: o cartão fecha como concluído, sem a aba
    plano.estado = { fase: "concluida", erro: null, porArquivo: {} };
    plano.saidas = { xmls: ["C:/ev/_decupar/DECUPADO_FALA.xml"] };
    amb.bater();
    await ticks();
    card = amb.card("producao-lote-1-fila-9");
    assert.equal(card.estado, "concluido", "o cartão não congela: " + card.estado);
    assert.equal(amb.relogiosDaFila().length, 0, "fase terminal: o relógio para sozinho");
    assert.equal(amb.chamadas.importarPasta.length + amb.chamadas.importarXmls.length, 0,
      "sem a aba na tela nada pousa no projeto do Premiere");
    assert.equal(amb.VIBE.produzir.dados().fila.viva, false,
      "a casca deixa de achar que a fila está viva");

    // voltar à aba: reaproveita o estado e só então aterrissa (uma vez)
    var sair2 = amb.abrirAba();
    await ticks(6);
    assert.equal(amb.relogiosDaFila().length, 0, "lote terminado não ganha relógio novo");
    assert.equal(amb.chamadas.importarXmls.length, 1, "a volta à aba pousa o resultado");
    assert.equal(amb.F.dados().lote.idLote, "lote-1-fila-9", "o estado foi reaproveitado");
    sair2();
    assert.equal(amb.F.dados().lote, null, "sem lote rodando, sair limpa como antes");
    amb.abrirAba();
    await ticks(6);
    assert.equal(amb.chamadas.importarXmls.length, 1, "o pouso continua idempotente");
    card = amb.card("producao-lote-1-fila-9");
    assert.equal(card.estado, "concluido");
  });

test("F0: voltar à aba no meio do lote não duplica o relógio", async function () {
  var plano = planoRodando();
  var amb = ambiente({ plano: plano });
  await amb.VIBE.fila.pronto();   // a reidratação do boot vem ANTES da aba
  var sair = amb.abrirAba();
  await ticks();
  var primeiro = amb.relogiosDaFila()[0];
  assert.ok(primeiro);
  sair();
  sair = amb.abrirAba();
  await ticks();
  assert.equal(amb.relogiosDaFila().length, 1, "um relógio só depois de ir e voltar");
  assert.equal(amb.relogiosDaFila()[0], primeiro, "é o MESMO relógio, reaproveitado");
  assert.equal(amb.F.dados().fase, "rodando");
  sair();
  sair = amb.abrirAba();
  sair();
  assert.equal(amb.relogiosDaFila().length, 1, "idas e voltas seguidas: ainda um só");

  plano.estado = { fase: "erro", erro: "o motor da fala caiu", porArquivo: {} };
  amb.bater();
  var card = amb.card("producao-lote-1-fila-9");
  assert.equal(card.estado, "falha", "falha também chega ao cartão sem a aba");
  assert.equal(amb.relogiosDaFila().length, 0);
});

test("F0: sair da aba sem lote rodando continua limpando o estado e o relógio", async function () {
  var amb = ambiente({});
  await amb.VIBE.fila.pronto();   // a reidratação do boot vem ANTES da aba
  var sair = amb.abrirAba();
  await ticks();
  assert.equal(amb.F.dados().fase, "armando");
  sair();
  assert.equal(amb.relogiosDaFila().length, 0);
  assert.equal(amb.F.dados().lote, null);
});

test("F0: projeto trocado com o lote em segundo plano encerra o acompanhamento", async function () {
  var plano = planoRodando();
  var amb = ambiente({ plano: plano });
  await amb.VIBE.fila.pronto();   // a reidratação do boot vem ANTES da aba
  var sair = amb.abrirAba();
  await ticks();
  sair();
  assert.equal(amb.relogiosDaFila().length, 1);
  amb.projeto.id = "proj2";
  amb.bater();
  assert.equal(amb.relogiosDaFila().length, 0, "o relógio do projeto anterior para");
  assert.equal(amb.F.dados().lote, null, "o estado do outro projeto não fica pendurado");
});
