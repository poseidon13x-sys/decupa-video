"use strict";
// 03/09 — «importei esses takes dos acervos e não veio com o proxy vinculado».
// MEDIDO AO VIVO (Premiere 2026 Win, CDP 8088): 203 itens de mídia no projeto,
// 143 nas bins DECUPAGEM/<acervo> (import por-take da aba Takes) — TODOS sem
// proxy. Num item, attachProxy("F:/…/P1053894_Proxy.mov") não lançou erro e
// hasProxy() seguiu 0; attachProxy(File(...).fsName) → hasProxy() = 1.
// Ou seja: o Premiere ignora em silêncio o caminho de barra normal, e o
// _takesAnexarProxy mandava exatamente esse. O mundo abaixo imita o host medido.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");
var H = require("./_carregar-vibe");

var SRC = fs.readFileSync(path.join(H.RAIZ, "jsx", "takes.jsx"), "utf8");

function mundo() {
  var eventos = [];
  function FileFake(p) {
    this.p = String(p);
    this.exists = /_Proxy\.mov$/i.test(this.p) || /\.MOV$/i.test(this.p);
    // Windows: fsName é o caminho NATIVO (barra invertida)
    this.fsName = this.p.replace(/\//g, "\\");
  }
  var item = {
    _proxy: null, name: "P1053894.MOV",
    getMediaPath: function () { return "F:\EV\P1053894.MOV"; },
    hasProxy: function () { return !!this._proxy; },
    canProxy: function () { return true; },
    // como o Premiere medido: só cola quando o caminho é nativo
    attachProxy: function (p) { eventos.push(p); if (p.indexOf("/") < 0) { this._proxy = p; } },
    setInPoint: function () {}, setOutPoint: function () {}
  };
  var sandbox = {
    File: FileFake,
    app: { project: { activeSequence: null, rootItem: { children: { numItems: 0 } } },
      sourceMonitor: { openProjectItem: function () { eventos.push("openProjectItem"); return true; } } },
    midiaAcharOuImportar: function () { return { item: item, existe: true, final: "F:/EV/P1053894.MOV" }; },
    midiaResolver: function () { return { item: item, existe: true }; }
  };
  sandbox.$ = { global: sandbox, os: "Windows" };
  vm.runInNewContext(SRC, sandbox, { filename: "takes.jsx" });
  return { s: sandbox, item: item, eventos: eventos };
}

test("_takesAnexarProxy entrega ao host o caminho NATIVO (fsName), e o proxy cola", function () {
  var m = mundo();
  var ok = m.s._takesAnexarProxy(m.item, "F:/EV/Proxies/P1053894_Proxy.mov");
  assert.equal(ok, true);
  assert.equal(m.item.hasProxy(), true);
  assert.equal(m.eventos[0], ["F:", "EV", "Proxies", "P1053894_Proxy.mov"].join(String.fromCharCode(92)));
});

test("import por-take diz no OK se o proxy anexou — o painel não pode mais ficar no escuro", function () {
  var m = mundo();
  var r = String(m.s.takesImportarEAbrirNoSource("F:/EV/P1053894.MOV", "0", "2", "ACERVO X", "F:/EV/Proxies/P1053894_Proxy.mov"));
  assert.match(r, /^OK/);
  assert.match(r, /proxy=ok/);
  assert.equal(m.item.hasProxy(), true);
});

test("proxy que não está no disco vira proxy=sumido, sem derrubar a abertura", function () {
  var m = mundo();
  var r = String(m.s.takesImportarEAbrirNoSource("F:/EV/P1053894.MOV", "0", "2", "ACERVO X", "F:/EV/Proxies/nao-existe.mp4"));
  assert.match(r, /^OK/);
  assert.match(r, /proxy=sumido/);
  assert.equal(m.item.hasProxy(), false);
});

test("sem proxy no acervo o OK fica como era (nada de sufixo)", function () {
  var m = mundo();
  var r = String(m.s.takesImportarEAbrirNoSource("F:/EV/P1053894.MOV", "0", "2", "ACERVO X", ""));
  assert.match(r, /^OK/);
  assert.doesNotMatch(r, /proxy=/);
});
