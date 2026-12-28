"use strict";
// wp7b/B3+B4+B5 — o RODAPÉ da fila global falando a mesma língua do cartão.
//
// Gravação de 25/08 (RC11): quatro contadores simultâneos para o MESMO
// trabalho — «etapa 2 de 4» no cartão, «(feito/total)» da sub-etapa, «etapa
// 4/6» no rodapé (dicionário fixo de fila.js, que não sabe quantas etapas
// esta fila armou) e «N de M processados» na grade por arquivo. E, no frame
// 00:38:17, «conferindo o backup 3% · ETA 6h»: a estimativa saía de dividir o
// tempo do job INTEIRO pelo progresso da sub-etapa que acabara de começar.
//
// O que este arquivo trava:
//   - B3: índice explícito vence o dicionário; o tipo `producao` NUNCA cai
//     nele (o «k/6» some), e os jobs de movimento da Livre/Manual continuam
//     ganhando o 4/6 de sempre;
//   - B4: `producao` sem etaSeg mostra o DECORRIDO e nunca extrapola; com
//     etaSeg medido pelo brain, mostra «cerca de N min restantes» — uma vez
//     só (o «faltam ~» do textoProgresso sai de cena nesse tipo);
//   - B5: a grade por arquivo só aparece nas sub-etapas que contam ARQUIVOS.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var raiz = require("./_carregar-vibe.js");

function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.type = ""; this.title = ""; this.parentNode = null;
}
Elemento.prototype.appendChild = function (f) { f.parentNode = this; this.children.push(f); return f; };
Elemento.prototype.addEventListener = function (t, fn) { this.listeners[t] = fn; };
Elemento.prototype.removeEventListener = function () {};
Elemento.prototype.setAttribute = function (n, v) { this.attributes[n] = String(v); };
Elemento.prototype.getAttribute = function (n) { return this.attributes[n] || null; };
Elemento.prototype.click = function () {
  if (this.listeners.click && !this.disabled) { this.listeners.click(); }
};
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});
function criarDocumento() {
  return {
    head: new Elemento("head"), body: new Elemento("body"),
    createElement: function (t) { return new Elemento(t); },
    getElementById: function () { return null; },
    querySelector: function () { return null; }
  };
}
function todos(no, achados) {
  achados = achados || [];
  (no.children || []).forEach(function (f) { achados.push(f); todos(f, achados); });
  return achados;
}
function texto(no) {
  var t = String(no.textContent || "");
  (no.children || []).forEach(function (f) { t += " " + texto(f); });
  return t;
}
function limpo(no) { return texto(no).replace(/\s+/g, " ").trim(); }
function porClasse(no, classe) {
  return todos(no).filter(function (e) {
    return String(e.className || "").split(/\s+/).indexOf(classe) >= 0;
  });
}

// fila.js + fila-ui.js no MESMO contexto: a régua testada é a de verdade.
function ambiente() {
  var doc = criarDocumento();
  var memoria = {};
  var VIBEPRE = {
    ponte: {
      lerMemoria: function () { return memoria; },
      salvarMemoria: function (patch) {
        for (var k in patch) { if (patch.hasOwnProperty(k)) { memoria[k] = patch[k]; } }
      }
    },
    env: { isCEP: false }, ui: {}
  };
  var amb = raiz.carregarVibe(["fila.js"], {
    document: doc, VIBE: VIBEPRE, setInterval: setInterval, clearInterval: clearInterval
  });
  var arquivo = path.join(raiz.V4, "fila-ui.js");
  vm.runInContext(fs.readFileSync(arquivo, "utf8"), amb.contexto, { filename: arquivo });
  return amb;
}

function novoJob(fila, tipo, extra) {
  var dados = { id: tipo === "producao" ? "producao-lote-1" : "mov-1", tipo: tipo,
    origem: "voce", rotulo: "FILA — CARTÃO A", progresso: { feito: 0, total: 3 } };
  for (var k in (extra || {})) { dados[k] = extra[k]; }
  return fila.registrar(dados);
}

// ------------------------------------------------------------------ B3
test("B3: índice explícito vence o dicionário fixo — «etapa 2 de 4» nos dois lugares",
  function () {
    var fila = ambiente().VIBE.fila;
    novoJob(fila, "producao");
    var t = fila.atualizar("producao-lote-1", { feito: 12, total: 31,
      etapa: "copiando", etapaIndice: 2, etapaTotal: 4 });
    assert.equal(t.etapaIndice, 2);
    assert.equal(t.etapaTotal, 4);
  });

test("B3: o job «producao» NUNCA cai no dicionário de 6 — o «k/6» do rodapé some",
  function () {
    var amb = ambiente();
    var fila = amb.VIBE.fila, ui = amb.VIBE.filaUI;
    novoJob(fila, "producao");
    // sem índices explícitos e com um rótulo que EXISTE no dicionário fixo
    var t = fila.atualizar("producao-lote-1", { feito: 1455, total: 2000,
      etapa: "analisando takes com IA" });
    assert.equal(Object.prototype.hasOwnProperty.call(t, "etapaIndice"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(t, "etapaTotal"), false);
    assert.equal(ui.textoProgresso(t).indexOf("/6"), -1,
      "a fila armada tem N etapas, não 6: " + ui.textoProgresso(t));
  });

test("B3: o dicionário continua valendo para os jobs de movimento da Livre/Manual",
  function () {
    var fila = ambiente().VIBE.fila;
    novoJob(fila, "movimento");
    var t = fila.atualizar("mov-1", { feito: 1455, total: 2000,
      etapa: "analisando takes com IA" });
    assert.equal(t.etapaIndice, 4, "pin do test_fila_js");
    assert.equal(t.etapaTotal, 6);
  });

test("B3: os índices explícitos sobrevivem ao reload do painel", function () {
  var amb = ambiente();
  var fila = amb.VIBE.fila;
  novoJob(fila, "producao");
  fila.atualizar("producao-lote-1", { feito: 1, total: 3, etapa: "gerando proxy",
    etapaIndice: 2, etapaTotal: 3 });
  var salvo = fila.listar()[0];

  var outroAmb = ambiente();
  outroAmb.VIBE.ponte.salvarMemoria({
    fila: { versao: 1, pausada: false, trabalhos: [salvo] } });
  outroAmb.VIBE.fila.reidratar(true, true);
  var reidratado = outroAmb.VIBE.fila.listar()[0];
  assert.equal(reidratado.etapaIndice, 2, "sem isto o reload devolvia o «k/6»");
  assert.equal(reidratado.etapaTotal, 3);
});

// ------------------------------------------------------------------ B4
test("B4: producao SEM etaSeg mostra o decorrido — nunca a extrapolação que dava «6 h»",
  function () {
    var ui = ambiente().VIBE.filaUI;
    var trab = { id: "producao-lote-1", tipo: "producao", estado: "rodando",
      etapa: "conferindo o backup", progresso: { feito: 1, total: 31 },
      criadoEm: 1, iniciadoEm: 1, decorridoSeg: 2520 };
    var lido = ui.tempoRestante(trab, 2521000);
    assert.equal(lido, "decorrido 42min", lido);
    assert.equal(lido.indexOf("restantes"), -1, "sem previsão inventada");
  });

test("B4: producao COM etaSeg medido pelo brain diz «cerca de N min restantes»",
  function () {
    var ui = ambiente().VIBE.filaUI;
    var trab = { id: "producao-lote-1", tipo: "producao", estado: "rodando",
      etapa: "copiando", progresso: { feito: 12, total: 31 },
      criadoEm: 1, iniciadoEm: 1, decorridoSeg: 300, etaSeg: 240 };
    assert.equal(ui.tempoRestante(trab, 301000), "cerca de 4 min restantes");
    // e o tempo aparece UMA vez só: o «faltam ~» sai de cena neste tipo
    var linha = ui.textoProgresso(trab);
    assert.equal(linha.indexOf("~"), -1, linha);
    assert.ok(linha.indexOf("copiando") >= 0, linha);
  });

test("B4: sem etaSeg e sem decorridoSeg, o decorrido sai do relógio do job — medido",
  function () {
    var ui = ambiente().VIBE.filaUI;
    var trab = { id: "producao-lote-1", tipo: "producao", estado: "rodando",
      etapa: "analisando fontes", progresso: { feito: 4, total: 62 },
      criadoEm: 1000, iniciadoEm: 1000 };
    assert.equal(ui.tempoRestante(trab, 181000), "decorrido 3min");
  });

test("B4: os OUTROS tipos mantêm a régua local (pins da Livre)", function () {
  var ui = ambiente().VIBE.filaUI;
  var trab = { id: "t", tipo: "transcricao", estado: "rodando",
    progresso: { feito: 2, total: 10 }, criadoEm: 1, iniciadoEm: 1 };
  assert.equal(ui.tempoRestante(trab, 60001), "cerca de 4 min restantes");
  trab.progresso = { feito: 0, total: 10 };
  assert.equal(ui.tempoRestante(trab, 60001), "calculando tempo…");
  // e o «faltam ~» do textoProgresso continua vivo fora do tipo producao
  var comEta = { id: "t", tipo: "transcricao", estado: "rodando",
    etapa: "analisando fontes", progresso: { feito: 2, total: 10 }, etaSeg: 90 };
  assert.ok(ui.textoProgresso(comEta).indexOf("faltam ~") >= 0);
});

test("B4: o rodapé real de um producao rodando não mostra nenhum «/6» nem ETA inventada",
  function () {
    var amb = ambiente();
    var fila = amb.VIBE.fila, ui = amb.VIBE.filaUI;
    novoJob(fila, "producao");
    fila.atualizar("producao-lote-1", { feito: 4, total: 62,
      etapa: "analisando fontes", decorridoSeg: 600, etaSeg: 0 });
    var host = ui.el();
    var lido = limpo(host);
    assert.ok(lido.indexOf("analisando fontes") >= 0, lido);
    assert.ok(lido.indexOf("decorrido 10min") >= 0, lido);
    assert.equal(lido.indexOf("/6"), -1, lido);
    assert.equal(lido.indexOf("~"), -1, lido);
    assert.equal(lido.indexOf("restantes"), -1, lido);
  });

// ------------------------------------------------------------------ B5
test("B5: a grade por arquivo só existe nas sub-etapas que contam ARQUIVOS",
  function () {
    var ui = ambiente().VIBE.filaUI;
    var itens = [
      { id: "a", nome: "A.MOV", estado: "ritmo_ok" },
      { id: "b", nome: "B.MOV", estado: "aguardando" }
    ];
    function mostra(etapa) {
      return ui.mostraArquivos({ tipo: "producao", estado: "rodando",
        etapa: etapa, itens: itens, progresso: { feito: 1, total: 2 } });
    }
    ["copiando", "verificando", "conferindo o backup", "gerando proxy",
      "lendo metadados", "analisando fontes"].forEach(function (etapa) {
      assert.equal(mostra(etapa), true, "por arquivo: " + etapa);
    });
    ["pontuando candidatos", "classificando takes", "analisando takes com IA",
      "gerando miniaturas", "montando entrega", "gravando resultado"].forEach(function (etapa) {
      assert.equal(mostra(etapa), false, "não é por arquivo: " + etapa);
    });
    // sem etapa nenhuma (job de arquivo puro) a grade continua valendo
    assert.equal(ui.mostraArquivos({ tipo: "movimento", itens: itens, etapa: "" }), true);
  });

test("B5: «N de M processados» some da tela quando a sub-etapa não conta arquivos",
  function () {
    var amb = ambiente();
    var fila = amb.VIBE.fila, ui = amb.VIBE.filaUI;
    var itens = [{ id: "a", nome: "A.MOV", estado: "ritmo_ok" },
      { id: "b", nome: "B.MOV", estado: "aguardando" }];
    novoJob(fila, "producao", { itens: itens, etapa: "analisando fontes",
      progresso: { feito: 4, total: 62 } });
    var host = ui.el();
    ui.abrir();
    assert.ok(limpo(host).indexOf("1 de 2 processados") >= 0, limpo(host));
    assert.equal(porClasse(host, "fq-arquivo").length, 2);
    fila.atualizar("producao-lote-1", { feito: 1455, total: 2000,
      etapa: "analisando takes com IA" });
    ui.render();
    var depois = limpo(host);
    assert.equal(depois.indexOf("processados"), -1,
      "a grade por arquivo mentia ao lado de «1455 de 2000»: " + depois);
    assert.equal(porClasse(host, "fq-arquivo").length, 0);
  });
