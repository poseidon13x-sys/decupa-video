"use strict";
/* Registro plugável de sub-abas na aba Takes (spec FALAS 2026-08-26 §4.3):
   «Takes» · «Resumo do evento» · registradas; abrirEm(id, opts) generaliza
   abrirNoResumo; módulo registrado que lança não derruba a aba. */
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");

function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {}; this.disabled = false; this.type = ""; this.id = "";
  this.parentNode = null; this.isConnected = true;
}
Elemento.prototype.appendChild = function (f) { f.parentNode = this; this.children.push(f); return f; };
Elemento.prototype.insertBefore = function (f, ref) {
  var i = this.children.indexOf(ref); f.parentNode = this;
  if (i < 0) { this.children.push(f); } else { this.children.splice(i, 0, f); }
  return f;
};
Elemento.prototype.removeChild = function (f) { this.children = this.children.filter(function (x) { return x !== f; }); return f; };
Elemento.prototype.addEventListener = function (t, fn) { this.listeners[t] = fn; };
Elemento.prototype.setAttribute = function (n, v) { this.attributes[n] = String(v); };
Elemento.prototype.getAttribute = function (n) { return Object.prototype.hasOwnProperty.call(this.attributes, n) ? this.attributes[n] : null; };
Elemento.prototype.click = function () { if (this.listeners.click) { this.listeners.click(); } };
Object.defineProperty(Elemento.prototype, "firstChild", { get: function () { return this.children[0] || null; } });
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; }, set: function (v) { this._html = String(v); this.children = []; }
});
function doc() {
  return { head: new Elemento("head"), body: new Elemento("body"),
    createElement: function (t) { return new Elemento(t); },
    getElementById: function () { return null; }, querySelector: function () { return null; } };
}
function tags(no, tag, out) {
  out = out || [];
  if (no.tagName === String(tag).toUpperCase()) { out.push(no); }
  (no.children || []).forEach(function (f) { tags(f, tag, out); });
  return out;
}
function texto(no) { return String(no.textContent || "") + (no.children || []).map(texto).join(" "); }
function abas(body) {
  return tags(body, "button").filter(function (b) { return b.getAttribute("role") === "tab"; });
}
function rotulos(body) { return abas(body).map(function (b) { return texto(b).replace(/\s+/g, " ").trim(); }); }
function ativa(body) {
  var on = abas(body).filter(function (b) { return b.getAttribute("aria-selected") === "true"; })[0];
  return on ? texto(on).replace(/\s+/g, " ").trim() : "";
}
function corpo() {
  var body = new Elemento("div"), busca = new Elemento("input"), grid = new Elemento("div");
  body.appendChild(busca); body.appendChild(grid);
  return { body: body, busca: busca, grid: grid };
}
function ambiente() {
  var d = doc(), amb = raiz.carregarVibe(["takes-resumo.js"], { document: d });
  amb.VIBE.env = { join: function (a, b) { return a + "/" + b; }, fs: { existsSync: function () { return false; }, readFileSync: function () { return "{}"; } } };
  amb.VIBE.ponte = { pastaTrabalho: function () { return "C:/p"; }, lerMemoria: function () { return {}; } };
  return amb;
}
var VIEW = { pasta: "C:/proj/_decupar/x", takes: [{ src: "A.MOV" }, { src: "B.MOV" }] };

test("registrar antes de montar → a barra tem 3 botões na ordem Takes · Resumo · X, com « · N»", function () {
  var amb = ambiente(), chamadas = [];
  amb.VIBE.takesResumo.registrarSubAba({ id: "x", rotulo: "X", contar: function (v) { return v.takes.length * 10; },
    montar: function (host, view, api, abertura) { chamadas.push(["montar", host.className, view === VIEW, typeof api.trocar, abertura]); },
    desmontar: function () { chamadas.push(["desmontar"]); } });
  var c = corpo();
  amb.VIBE.takesResumo.montarSubAba(c.body, VIEW);
  assert.deepEqual(rotulos(c.body), ["Takes · 2", "Resumo do evento", "X · 20"]);
  assert.equal(ativa(c.body), "Takes · 2");
  assert.deepEqual(chamadas, [], "só monta quando aberta");
});

test("trocar(x) esconde irmãos, monta uma vez, desmonta ao sair; contar 0 não mostra sufixo", function () {
  var amb = ambiente(), chamadas = [];
  amb.VIBE.takesResumo.registrarSubAba({ id: "x", rotulo: "X", contar: function () { return 0; },
    montar: function (host) { chamadas.push("montar"); host.appendChild(new Elemento("p")); },
    desmontar: function () { chamadas.push("desmontar"); } });
  var c = corpo();
  amb.VIBE.takesResumo.montarSubAba(c.body, VIEW);
  assert.deepEqual(rotulos(c.body)[2], "X");
  abas(c.body)[2].click();
  assert.equal(ativa(c.body), "X");
  assert.equal(c.grid.style.display, "none", "o grid da Takes some");
  assert.equal(c.busca.style.display, "none");
  assert.deepEqual(chamadas, ["montar"]);
  abas(c.body)[2].click();
  assert.deepEqual(chamadas, ["montar"], "reabrir a mesma não remonta");
  var hostX = c.body.children.filter(function (n) { return String(n.className).indexOf("tkr-host-x") >= 0; })[0];
  assert.ok(hostX && hostX.style.display === "" && hostX.children.length === 1);
  abas(c.body)[0].click();
  assert.deepEqual(chamadas, ["montar", "desmontar"]);
  assert.equal(c.grid.style.display, "", "o grid volta inteiro");
  assert.equal(hostX.style.display, "none");
  abas(c.body)[1].click();
  assert.equal(ativa(c.body), "Resumo do evento");
  assert.equal(hostX.style.display, "none");
  abas(c.body)[2].click();
  assert.deepEqual(chamadas, ["montar", "desmontar", "montar"], "voltar remonta fresco");
});

test("abrirEm(x, opts) arma a flag consumida na próxima montagem; abrirNoResumo continua como alias", function () {
  var amb = ambiente(), aberturas = [];
  amb.VIBE.takesResumo.registrarSubAba({ id: "x", rotulo: "X",
    montar: function (host, view, api, abertura) { aberturas.push(abertura); }, desmontar: function () {} });
  amb.VIBE.takesResumo.abrirEm("x", { acervo: "noivos" });
  var c = corpo();
  amb.VIBE.takesResumo.montarSubAba(c.body, VIEW);
  assert.equal(ativa(c.body), "X");
  assert.deepEqual(aberturas, [{ acervo: "noivos" }]);
  var c2 = corpo();
  amb.VIBE.takesResumo.montarSubAba(c2.body, VIEW);
  assert.equal(ativa(c2.body), "Takes · 2", "consumida uma vez");
  amb.VIBE.takesResumo.abrirNoResumo("acervo A");
  var c3 = corpo();
  amb.VIBE.takesResumo.montarSubAba(c3.body, VIEW);
  assert.equal(ativa(c3.body), "Resumo do evento");
  amb.VIBE.takesResumo.abrirEm("nao-existe");
  var c4 = corpo();
  amb.VIBE.takesResumo.montarSubAba(c4.body, VIEW);
  assert.equal(ativa(c4.body), "Takes · 2", "id desconhecido cai em Takes");
});

test("id duplicado substitui sem duplicar botão; takes/resumo não podem ser registrados", function () {
  var amb = ambiente();
  assert.equal(amb.VIBE.takesResumo.registrarSubAba({ id: "x", rotulo: "X1", montar: function () {} }), true);
  assert.equal(amb.VIBE.takesResumo.registrarSubAba({ id: "x", rotulo: "X2", montar: function () {} }), true);
  assert.equal(amb.VIBE.takesResumo.registrarSubAba({ id: "takes", rotulo: "T" }), false);
  assert.equal(amb.VIBE.takesResumo.registrarSubAba({ id: "resumo", rotulo: "R" }), false);
  assert.equal(amb.VIBE.takesResumo.registrarSubAba(null), false);
  var c = corpo();
  amb.VIBE.takesResumo.montarSubAba(c.body, VIEW);
  assert.deepEqual(rotulos(c.body), ["Takes · 2", "Resumo do evento", "X2"]);
  assert.equal(amb.VIBE.takesResumo.subAbasRegistradas().length, 1);
});

test("módulo registrado que lança (contar, montar, desmontar) não derruba a aba", function () {
  var amb = ambiente();
  amb.VIBE.takesResumo.registrarSubAba({ id: "quebrado", rotulo: "Q",
    contar: function () { throw new Error("contar"); },
    montar: function () { throw new Error("montar"); },
    desmontar: function () { throw new Error("desmontar"); } });
  var c = corpo();
  assert.doesNotThrow(function () { amb.VIBE.takesResumo.montarSubAba(c.body, VIEW); });
  assert.deepEqual(rotulos(c.body), ["Takes · 2", "Resumo do evento", "Q"]);
  assert.doesNotThrow(function () { abas(c.body)[2].click(); abas(c.body)[0].click(); });
  assert.equal(ativa(c.body), "Takes · 2");
  assert.equal(c.grid.style.display, "");
});

test("wp10: sub-aba registrada aberta marca o corpo com tkr-so-subaba — o que a Takes pendura DEPOIS de montarSubAba (busca, grid, rodapé fixo) também some; voltar pra Takes tira a marca", function () {
  var d = doc(), amb = raiz.carregarVibe(["takes-resumo.js"], { document: d });
  amb.VIBE.env = { join: function (a, b) { return a + "/" + b; }, fs: { existsSync: function () { return false; }, readFileSync: function () { return "{}"; } } };
  amb.VIBE.ponte = { pastaTrabalho: function () { return "C:/p"; }, lerMemoria: function () { return {}; } };
  amb.VIBE.takesResumo.registrarSubAba({ id: "x", rotulo: "X", montar: function () {}, desmontar: function () {} });
  // abrirEm é consumido no FIM de montarSubAba: nesse momento o corpo da Takes
  // só tem a barra e os hosts — a busca, os filtros, o grid e o .tk-foot ainda
  // vão ser pendurados por takes.js. mostrarIrmaos não os alcança; a classe sim.
  amb.VIBE.takesResumo.abrirEm("x");
  var body = new Elemento("div"); body.className = "tk-body";
  amb.VIBE.takesResumo.montarSubAba(body, VIEW);
  assert.equal(ativa(body), "X");
  assert.equal(body.className, "tk-body tkr-so-subaba");
  var busca = new Elemento("div"); busca.className = "tk-srch"; body.appendChild(busca);
  var foot = new Elemento("div"); foot.className = "tk-foot"; body.appendChild(foot);
  var css = d.head.children.map(function (n) { return String(n.textContent || ""); }).join("");
  assert.ok(css.indexOf(".tkr-so-subaba>*:not(.tkr-subabas):not(.tkr-host){display:none!important;}") >= 0, "a regra injetada esconde qualquer irmão que não seja a barra nem um host");
  abas(body)[0].click();
  assert.equal(body.className, "tk-body", "de volta na Takes a marca sai");
  assert.equal(busca.style.display, undefined, "quem chegou depois nunca ganhou display:none inline — só a classe mandava");
  abas(body)[2].click();
  assert.equal(body.className, "tk-body tkr-so-subaba");
  assert.equal(busca.style.display, "none", "no clique, quem já existe também some inline (como antes)");
  abas(body)[1].click();
  assert.equal(body.className, "tk-body tkr-so-subaba", "Resumo do evento também esconde a Takes");
  abas(body)[0].click();
  assert.equal(body.className, "tk-body");
  assert.equal(busca.style.display, "");
});
