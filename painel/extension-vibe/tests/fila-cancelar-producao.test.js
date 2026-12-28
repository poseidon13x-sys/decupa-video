"use strict";
// wp7a/A5 — UM SÓ estado de cancelamento para a fila da aba «Produzir».
//
// Gravação de 25/08 (frame 00:38:17): o cartão da fila oferecia «✕ cancelar»
// enquanto o rodapé da fila global, a três centímetros dali, dizia «não dá
// pra parar aqui» — porque `fluxo.js::filaCancelamento` não conhecia o tipo
// `producao` (o job que `produzir-fila.js` registra). Dois estados para o
// MESMO trabalho.
//
// O que este arquivo trava:
//   - `filaCancelamento` de um trabalho `producao` devolve `pode: true` com o
//     texto da fronteira segura — e `pode: false` só quando o dono do modo
//     FILA (VIBE.produzirFila) nem existe no painel;
//   - `filaCancelar` NÃO reimplementa nada: delega a
//     `VIBE.produzirFila.cancelar()`, a mesma porta do botão do cartão;
//   - o rodapé real (fila-ui.js) pinta «✕ cancelar a fila» habilitado e
//     NUNCA «não dá pra parar aqui» para esse tipo.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var raiz = require("./_carregar-vibe.js");

// ---------------------------------------------------------------- DOM fake
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.value = ""; this.title = ""; this.type = "";
  this.parentNode = null;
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
    documentElement: new Elemento("html"),
    createElement: function (t) { return new Elemento(t); },
    createTextNode: function (t) { return { nodeType: 3, textContent: String(t) }; },
    getElementById: function () { return null; },
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    addEventListener: function () {}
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
function botaoPorTexto(no, trecho) {
  var achados = todos(no).filter(function (e) {
    return e.tagName === "BUTTON" && limpo(e).indexOf(trecho) >= 0;
  });
  return achados[0] || null;
}

// --------------------------------------------------------------- ambiente
// fluxo.js + fila-ui.js no MESMO contexto: a fiação testada é a de verdade
// (o rodapé pergunta a `VIBE.filaFluxos`, que é o `fluxo.js`).
function ambiente(opts) {
  opts = opts || {};
  var doc = criarDocumento();
  var chamadas = { cancelarProducao: 0, toasts: [] };
  var trabalhos = opts.trabalhos || [];
  var VIBEPRE = {
    ui: {
      h: function (tag, cls, txt) {
        var e = new Elemento(tag);
        if (cls) { e.className = cls; }
        if (txt != null) { e.textContent = txt; }
        return e;
      },
      botao: function () { return new Elemento("button"); },
      modal: function () {},
      toast: function (m) { chamadas.toasts.push(String(m)); }
    },
    icons: { svg: function () { return new Elemento("span"); } },
    estado: { dados: function () { return {}; }, patch: function () {}, acao: function () {} },
    ponte: {
      CANCELADO: {},
      lerMemoria: function () { return {}; },
      salvarMemoria: function () {},
      ocupado: function () { return false; }
    },
    fila: {
      listar: function () { return trabalhos; },
      pausada: function () { return false; },
      assinar: function () {},
      descartar: function () {},
      cancelar: function () {},
      continuar: function () {}
    },
    proxyVigia: {}, briefing: { ler: function () { return {}; } },
    env: { fs: null, isCEP: false },
    nav: {}
  };
  if (opts.semDonoDaFila !== true) {
    VIBEPRE.produzirFila = {
      cancelar: function () { chamadas.cancelarProducao++; return Promise.resolve({}); }
    };
  }
  var amb = raiz.carregarVibe(["fluxo.js"], {
    document: doc, VIBE: VIBEPRE,
    requestAnimationFrame: function () { return 0; },
    cancelAnimationFrame: function () {},
    setInterval: setInterval, clearInterval: clearInterval, navigator: {}
  });
  var arquivo = path.join(raiz.V4, "fila-ui.js");
  vm.runInContext(fs.readFileSync(arquivo, "utf8"), amb.contexto, { filename: arquivo });
  amb.chamadas = chamadas;
  amb.doc = doc;
  return amb;
}

function trabalhoProducao(extra) {
  var t = {
    id: "producao-lote-1-fila-9", tipo: "producao", origem: "voce",
    rotulo: "FILA — CARTÃO A", estado: "rodando", etapa: "",
    progresso: { feito: 1, total: 3 }, itens: [],
    criadoEm: Date.now() - 60000, iniciadoEm: Date.now() - 60000,
    atualizadoEm: Date.now(), erro: null
  };
  for (var k in (extra || {})) { t[k] = extra[k]; }
  return t;
}

var TEXTO_FRONTEIRA = "a fila para na fronteira segura: o arquivo em curso é " +
  "interrompido e o que já saiu fica salvo";

// ------------------------------------------------------------------ A5
test("A5: um trabalho «producao» EXPÕE parada segura — com o texto da fronteira", function () {
  var amb = ambiente({});
  var info = amb.VIBE.filaFluxos.cancelamento(trabalhoProducao());
  assert.equal(info.pode, true, "o cartão já oferecia cancelar; o rodapé passa a concordar");
  assert.equal(info.texto, TEXTO_FRONTEIRA);
});

test("A5: sem o dono do modo FILA no painel, o rodapé não promete o que não sabe fazer",
  function () {
    var amb = ambiente({ semDonoDaFila: true });
    var info = amb.VIBE.filaFluxos.cancelamento(trabalhoProducao());
    assert.equal(info.pode, false);
  });

test("A5: cancelar um «producao» delega à porta única de produzir-fila.js", function () {
  var amb = ambiente({});
  var r = amb.VIBE.filaFluxos.cancelar(trabalhoProducao());
  assert.equal(r.parou, true, JSON.stringify(r));
  assert.equal(amb.chamadas.cancelarProducao, 1, "uma vez, pela porta do dono");
});

test("A5: o rodapé real mostra «cancelar a fila» habilitado — nunca «não dá pra parar aqui»",
  function () {
    var trab = trabalhoProducao();
    var amb = ambiente({ trabalhos: [trab] });
    var host = amb.VIBE.filaUI.el();
    amb.VIBE.filaUI.abrir();
    var lido = limpo(host);
    assert.equal(lido.indexOf("não dá pra parar aqui"), -1,
      "R: o rodapé dizia o contrário do cartão — " + lido);
    var botao = botaoPorTexto(host, "cancelar a fila");
    assert.ok(botao, "o rótulo do tipo producao é «cancelar a fila»: " + lido);
    assert.equal(botao.disabled, false);
    assert.ok(lido.indexOf(TEXTO_FRONTEIRA) >= 0, "e o apoio explica a fronteira: " + lido);
    botao.click();
    assert.equal(amb.chamadas.cancelarProducao, 1,
      "o clique do rodapé chama a MESMA porta do botão do cartão");
  });
