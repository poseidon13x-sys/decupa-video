"use strict";
/* FALAS — fala-editor.js: o editor único por palavra (spec 2026-08-26 D3/§4.4).
   DOM mínimo fake; clique fala em PATCH de decisão, nunca em manifesto; texto
   entra por textContent. */
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");

function El(tag) {
  this.tagName = String(tag).toUpperCase(); this.className = ""; this.children = [];
  this.listeners = {}; this.textContent = ""; this.title = ""; this.type = ""; this.isConnected = true;
}
El.prototype.appendChild = function (f) { f.parentNode = this; this.children.push(f); return f; };
El.prototype.addEventListener = function (t, fn) { this.listeners[t] = fn; };
El.prototype.click = function () { if (this.listeners.click) { this.listeners.click(); } };
function documento() {
  return { createElement: function (t) { return new El(t); },
    createTextNode: function (s) { var e = new El("#text"); e.textContent = String(s); return e; } };
}
function plano(v) { return JSON.parse(JSON.stringify(v)); }
function botoes(no) { return no.children.filter(function (x) { return x.tagName === "BUTTON"; }); }

function ambiente(extras) {
  var ex = { document: documento() }, k;
  for (k in (extras || {})) { if (extras.hasOwnProperty(k)) { ex[k] = extras[k]; } }
  var amb = raiz.carregarVibe(["fala.js", "fala-editor.js"], ex);
  amb.E = amb.VIBE.falaEditor;
  return amb;
}
var PAYLOAD = '<img src=x onerror="roubou()">';
var DICA = " · arraste para selecionar várias (Delete risca todas)";
function trecho() {
  return { id: "f.h.0", "in": 10, out: 13, palavras: [
    { word: "primeira", start: 10.0, end: 10.4 },
    { word: "éé", start: 10.6, end: 11.0, vicio: true, fora: true },
    { word: PAYLOAD, start: 11.8, end: 12.2 }
  ], pausas: [{ start: 11.0, end: 11.8, dur: 0.8, classe: "respiro", cortada: false }],
    decisao: { palavrasFora: [{ i: 1, word: "éé", start: 10.6 }], escolhido: true } };
}

test("um botão por palavra (fora/vicio) e uma fichinha por pausa, na ordem dos eventos", function () {
  var amb = ambiente(), el = amb.E.palavras(trecho(), function () {});
  assert.equal(el.className, "fala-texto");
  var bs = botoes(el);
  assert.deepEqual(bs.map(function (b) { return b.className; }),
    ["fala-palavra", "fala-palavra fora vicio", "fala-pausa", "fala-palavra"]);
  assert.deepEqual(bs.map(function (b) { return b.textContent; }), ["primeira", "éé", "∿ 0,8s", PAYLOAD]);
  assert.ok(bs.every(function (b) { return b.type === "button" && b.innerHTML === undefined; }), "textContent, nunca innerHTML");
  assert.ok(bs[2].title.indexOf("corta") >= 0);
});

test("clique numa palavra → patch {palavrasFora}; numa pausa → {pausasCortadas}; nunca manifesto", function () {
  var amb = ambiente(), patches = [];
  var el = amb.E.palavras(trecho(), function (p) { patches.push(plano(p)); });
  var bs = botoes(el);
  bs[0].click();
  assert.deepEqual(patches[0], { palavrasFora: [{ i: 1, word: "éé", start: 10.6 }, { i: 0, word: "primeira", start: 10 }] });
  bs[1].click();
  assert.deepEqual(patches[1], { palavrasFora: [] }, "desliga a que estava fora");
  bs[2].click();
  assert.deepEqual(patches[2], { pausasCortadas: [{ start: 11, end: 11.8 }] });
  bs[3].click();
  assert.equal(patches[3].palavrasFora[1].i, 2, "último handler captura o índice 2");
  patches.forEach(function (p) { assert.ok(!p.takes && !p.escolhido, "só o patch, nada de manifesto nem de outras chaves"); });
});

test("textoSimples com destaque da busca", function () {
  var amb = ambiente(), el = amb.E.textoSimples("A noiva chegou", "noiva");
  assert.deepEqual(el.children.map(function (x) { return [x.tagName, x.textContent]; }),
    [["SPAN", "A "], ["MARK", "noiva"], ["SPAN", " chegou"]]);
});

test("ouvir toca a prévia do WAV da análise entre previewIn/previewOut e pararAudio devolve o rótulo", function () {
  var audios = [], existentes = { "C:/w/analise_fala/audio/C0001.wav": true };
  function Audio(url) {
    this.url = url; this.currentTime = 0; this.listeners = {}; this.pausado = false; audios.push(this);
  }
  Audio.prototype.addEventListener = function (t, fn) { this.listeners[t] = fn; };
  Audio.prototype.play = function () { return { "catch": function () {} }; };
  Audio.prototype.pause = function () { this.pausado = true; };
  var amb = ambiente({ Audio: Audio,
    VIBE: { env: { fs: { existsSync: function (p) { return !!existentes[p]; } }, join: function () { return Array.prototype.join.call(arguments, "/"); } },
      ponte: { pastaTrabalho: function () { return "C:/w"; } } } });
  var t = { audioId: "C0001", original: "G:/x/C0001.MP4", previewIn: 11.5, previewOut: 26, pastaAnalise: "C:/w/analise_fala" };
  var botao = new El("button"); botao.textContent = "Ouvir";
  amb.E.ouvir(t, botao);
  assert.equal(audios.length, 1);
  assert.equal(audios[0].url, "file:///C:/w/analise_fala/audio/C0001.wav");
  assert.equal(audios[0].currentTime, 11.5);
  assert.equal(botao.textContent, "Parar");
  assert.equal(amb.E._tocando(), true);
  audios[0].currentTime = 25.99; audios[0].listeners.timeupdate();
  assert.equal(botao.textContent, "Ouvir", "chegou ao fim da prévia: para");
  assert.equal(audios[0].pausado, true);
  assert.equal(amb.E._tocando(), false);
  // sem WAV da análise: cai na mídia original; botão que saiu do DOM para o áudio
  var t2 = { audioId: "SEM", original: "G:/x/SEM.MOV", previewIn: 0, previewOut: 5 };
  var b2 = new El("button");
  amb.E.ouvir(t2, b2);
  assert.equal(audios[1].url, "file:///G:/x/SEM.MOV");
  b2.isConnected = false; audios[1].listeners.timeupdate();
  assert.equal(audios[1].pausado, true);
  // segundo clique no mesmo botão = parar
  var b3 = new El("button");
  amb.E.ouvir(t, b3); amb.E.ouvir(t, b3);
  assert.equal(b3.textContent, "Ouvir");
  assert.equal(amb.E.urlArquivo("G:/a b/c#1?.mov"), "file:///G:/a%20b/c%231%3F.mov");
});

/* ---------------- vícios por tipo (fala 2.0) */
function trechoV2() {
  return { id: "f.h.1", "in": 0, out: 4, perfilLimpeza: "natural", palavras: [
    { word: "éé", start: 0.0, end: 0.4, vicio: true, vicio_tipo: "hesitacao", vicio_conf: 0.95, vicio_regra: "hes.lexico" },
    { word: "tipo", start: 0.5, end: 0.9, marcador: true, vicio_tipo: "marcador", vicio_conf: 0.8, vicio_regra: "mrc.abertura" },
    { word: "ele", start: 1.0, end: 1.3, marcador: true, vicio_tipo: "outra_voz", vicio_conf: 0.95, vicio_regra: "ov.x" },
    { word: "paci-", start: 1.4, end: 1.7, vicio: true, fora: true, vicio_tipo: "fragmento", vicio_conf: 0.8, vicio_regra: "frag.prefixo" },
    { word: "bem", start: 1.8, end: 2.1 },
    { word: "x", start: 2.2, end: 2.4, vicio: true, vicio_tipo: "<b>Mal</b> formado" }
  ], pausas: [], decisao: { palavrasFora: [{ i: 3, word: "paci-", start: 1.4 }] } };
}

test("vícios por tipo: .vicio-<tipo> + .marcador (sem riscar); title leigo diz o tipo e o que o clique faz", function () {
  var amb = ambiente(), bs = botoes(amb.E.palavras(trechoV2(), function () {}));
  assert.deepEqual(bs.map(function (b) { return b.className; }), [
    "fala-palavra vicio vicio-hesitacao",
    "fala-palavra vicio-marcador marcador",
    "fala-palavra vicio-outra_voz marcador",
    "fala-palavra fora vicio vicio-fragmento",
    "fala-palavra",
    "fala-palavra vicio vicio-bmalbformado"
  ], "o tipo vira classe só com [a-z0-9_]");
  assert.ok(bs.every(function (b) { return b.className.indexOf("fora") < 0 || b.textContent === "paci-"; }),
    "marcador nunca nasce riscado");
  assert.equal(bs[0].title, "hesitação · sai ao tirar os vícios · clique risca esta palavra" + DICA);
  assert.equal(bs[1].title, "marcador · fica no texto · clique risca esta palavra" + DICA);
  assert.equal(bs[2].title, "voz de fora · fica no texto · clique risca esta palavra" + DICA);
  assert.equal(bs[3].title, "palavra cortada · sai ao tirar os vícios · clique traz a palavra de volta" + DICA);
  assert.equal(bs[4].title, "clique risca esta palavra" + DICA, "palavra comum: o title de sempre + a dica do arrasto");
  assert.equal(bs[5].title.indexOf("vício de fala"), 0, "tipo desconhecido: rótulo genérico");
});

test("opcoes.perfil: o que o perfil da tela tira ganha .vicio (fala.js::vicioNoPerfil); sem perfil = só o vicio:true", function () {
  var amb = ambiente(), bs = botoes(amb.E.palavras(trechoV2(), function () {}, { perfil: "limpo" }));
  assert.equal(bs[1].className, "fala-palavra vicio vicio-marcador marcador");
  assert.equal(bs[1].title, "marcador · sai ao tirar os vícios · clique risca esta palavra" + DICA);
  assert.equal(bs[2].className, "fala-palavra vicio vicio-outra_voz marcador");
  bs = botoes(amb.E.palavras(trechoV2(), function () {}, { perfil: "verbatim" }));
  assert.equal(bs[1].className, "fala-palavra vicio-marcador marcador");
  assert.equal(bs[0].className, "fala-palavra vicio vicio-hesitacao", "vicio:true do motor continua");
  // o clique segue falando em patch de decisão
  var patches = [];
  bs = botoes(amb.E.palavras(trechoV2(), function (p) { patches.push(plano(p)); }, { perfil: "limpo" }));
  bs[1].click();
  assert.deepEqual(patches[0], { palavrasFora: [{ i: 3, word: "paci-", start: 1.4 }, { i: 1, word: "tipo", start: 0.5 }] });
});

/* ---------------- seleção por arrasto (pedido do dono, 26/09) ----------------
   DOM fake completo (_dom-fake.js: removeChild, disparar) e um __adobe_cep__ de
   mentira para ver as teclas reservadas. */
var domFake = require("./_dom-fake.js");
function ambienteArrasto() {
  var reservas = [], doc = domFake.criarDocumento();
  var amb = raiz.carregarVibe(["fala.js", "fala-editor.js"], { document: doc,
    __adobe_cep__: { registerKeyEventsInterest: function (s) { reservas.push(String(s)); } },
    navigator: { platform: "Win32" } });
  amb.E = amb.VIBE.falaEditor; amb.doc = doc; amb.reservas = reservas;
  return amb;
}
function trechoLongo() {
  var ws = ["Tô", "me", "distraindo", "peraí", "Mas", "é", "nessa", "pegada"], palavras = [], i;
  for (i = 0; i < ws.length; i++) { palavras.push({ word: ws[i], start: i * 0.5, end: i * 0.5 + 0.4 }); }
  palavras[1].fora = true;
  return { id: "f.h.9", "in": 0, out: 5, palavras: palavras,
    pausas: [{ start: 1.9, end: 2.5, dur: 0.6, classe: "respiro", cortada: false }],
    decisao: { palavrasFora: [{ i: 1, word: "me", start: 0.5 }] } };
}
function palavrasDe(no) { return domFake.classe(no, "fala-palavra"); }
function selecionadas(no) { return domFake.classe(no, "selecionada").map(function (b) { return b.textContent; }); }
function arrastar(bs, de, ate) {
  var i, passo = de < ate ? 1 : -1;
  bs[de].disparar("mousedown", { button: 0 });
  for (i = de + passo; i !== ate + passo; i += passo) { bs[i].disparar("mouseenter"); }
}
var RESERVA_WIN = JSON.stringify([{ keyCode: 46 }, { keyCode: 8 }, { keyCode: 27 }]);

test("arrastar sobre 4 palavras marca a região, mostra UMA barra e Delete risca todas numa decisão só", function () {
  var amb = ambienteArrasto(), patches = [], el = amb.E.palavras(trechoLongo(), function (p) { patches.push(plano(p)); });
  var bs = palavrasDe(el);
  assert.equal(bs.length, 8);
  arrastar(bs, 2, 5);
  assert.equal(el.className, "fala-texto arrastando", "enquanto arrasta, sem seleção nativa de texto");
  assert.deepEqual(selecionadas(el), ["distraindo", "peraí", "Mas", "é"], "a região pinta já durante o arrasto");
  assert.equal(domFake.classe(el, "fala-selecao").length, 0, "a barra só aparece ao soltar");
  el.disparar("mouseup");
  assert.equal(el.className, "fala-texto");
  var barra = domFake.classe(el, "fala-selecao");
  assert.equal(barra.length, 1, "UMA barra");
  assert.equal(domFake.classe(barra[0], "fala-selecao-conta")[0].textContent, "4 palavras selecionadas");
  var acao = domFake.classe(barra[0], "principal")[0];
  assert.equal(acao.textContent, "Riscar (Delete)");
  assert.equal(domFake.tags(barra[0], "button").length, 2, "um botão principal + Cancelar, nada mais");
  assert.deepEqual(amb.reservas, [RESERVA_WIN], "Delete/Backspace/Esc reservados ao painel (códigos do Windows)");
  el.disparar("keydown", { key: "Delete" });
  assert.equal(patches.length, 1, "uma decisão só");
  assert.deepEqual(patches[0], { palavrasFora: [
    { i: 1, word: "me", start: 0.5 }, { i: 2, word: "distraindo", start: 1 }, { i: 3, word: "peraí", start: 1.5 },
    { i: 4, word: "Mas", start: 2 }, { i: 5, word: "é", start: 2.5 }
  ] }, "as 4 entram; a que já estava fora fica");
  assert.equal(domFake.classe(el, "fala-selecao").length, 0, "barra some");
  assert.deepEqual(selecionadas(el), []);
  assert.equal(amb.reservas[amb.reservas.length - 1], "", "teclas devolvidas ao Premiere");
  bs[6].click();
  assert.equal(patches.length, 2, "depois de aplicar, o clique simples volta a valer");
});

test("arrasto de trás pra frente e Backspace; região toda já riscada → «Trazer de volta»", function () {
  var amb = ambienteArrasto(), patches = [];
  var t = trechoLongo(); t.palavras[3].fora = true; t.palavras[4].fora = true;
  t.decisao = { palavrasFora: [{ i: 1, word: "me", start: 0.5 }, { i: 3, word: "peraí", start: 1.5 }, { i: 4, word: "Mas", start: 2 }] };
  var el = amb.E.palavras(t, function (p) { patches.push(plano(p)); }), bs = palavrasDe(el);
  arrastar(bs, 4, 3);
  el.disparar("mouseup");
  assert.deepEqual(selecionadas(el), ["peraí", "Mas"]);
  var acao = domFake.classe(el, "principal")[0];
  assert.equal(acao.textContent, "Trazer de volta (Delete)");
  el.disparar("keydown", { keyCode: 8 });
  assert.deepEqual(patches[0], { palavrasFora: [{ i: 1, word: "me", start: 0.5 }] }, "só as duas saem da lista de fora");
});

test("Esc e Cancelar soltam sem decidir; clique com seleção ativa só solta; Shift+clique estende da última clicada", function () {
  var amb = ambienteArrasto(), patches = [], el = amb.E.palavras(trechoLongo(), function (p) { patches.push(plano(p)); });
  var bs = palavrasDe(el);
  arrastar(bs, 0, 2); el.disparar("mouseup");
  assert.equal(selecionadas(el).length, 3);
  el.disparar("keydown", { key: "Escape" });
  assert.equal(selecionadas(el).length, 0); assert.equal(domFake.classe(el, "fala-selecao").length, 0);
  assert.equal(patches.length, 0, "Esc não decide nada");
  arrastar(bs, 0, 2); el.disparar("mouseup");
  domFake.botaoPorTexto(el, "Cancelar").click();
  assert.equal(selecionadas(el).length, 0); assert.equal(patches.length, 0);
  // clique com seleção ativa: só solta, não risca a palavra clicada
  arrastar(bs, 5, 7); el.disparar("mouseup");
  bs[0].disparar("mousedown", { button: 0 }); el.disparar("mouseup"); bs[0].click();
  assert.equal(selecionadas(el).length, 0, "soltou");
  assert.equal(patches.length, 0, "não riscou «Tô»");
  bs[0].click();
  assert.equal(patches.length, 1, "o clique seguinte volta a alternar");
  // Shift+clique: da âncora (0) até a 4 → 5 palavras, barra na hora
  bs[4].disparar("mousedown", { button: 0, shiftKey: true });
  assert.deepEqual(selecionadas(el), ["Tô", "me", "distraindo", "peraí", "Mas"]);
  assert.equal(domFake.classe(el, "fala-selecao-conta")[0].textContent, "5 palavras selecionadas");
  bs[4].click();
  assert.equal(patches.length, 1, "o clique que acompanha o Shift+mousedown não alterna a palavra");
  domFake.classe(el, "principal")[0].click();
  assert.equal(patches.length, 2);
  assert.deepEqual(patches[1].palavrasFora.map(function (m) { return m.i; }), [1, 0, 2, 3, 4]);
});

test("mousedown + mouseup na mesma palavra (sem mover) continua sendo um clique normal; tecla com foco num input é ignorada; editor fora do DOM devolve as teclas", function () {
  var amb = ambienteArrasto(), patches = [], el = amb.E.palavras(trechoLongo(), function (p) { patches.push(plano(p)); });
  var bs = palavrasDe(el);
  bs[2].disparar("mousedown", { button: 0 }); el.disparar("mouseup"); bs[2].click();
  assert.equal(patches.length, 1, "clique simples alterna");
  assert.equal(selecionadas(el).length, 0);
  assert.equal(amb.reservas.length, 0, "sem seleção, nenhuma tecla reservada");
  arrastar(bs, 3, 6); el.disparar("mouseup");
  var inp = amb.doc.createElement("input"); amb.doc.body.appendChild(inp); inp.focus();
  el.disparar("keydown", { key: "Delete" });
  assert.equal(patches.length, 1, "Delete dentro de um campo de texto não risca nada");
  assert.equal(selecionadas(el).length, 4, "a seleção continua");
  inp.blur();
  el.isConnected = false;
  el.disparar("keydown", { key: "Delete" });
  assert.equal(patches.length, 1, "editor que saiu do DOM não decide");
  assert.equal(amb.reservas[amb.reservas.length - 1], "", "e devolve as teclas");
});
