"use strict";
// wp11 (26/08) — take gravado EM PÉ na grade da aba Takes. Antes, o filme do
// card sempre PREENCHIA a faixa 16:9 (política «cover»): um take 9:16 virava
// um zoom do terço do meio. Agora o take em pé aparece INTEIRO («inteira»), o
// card fica em pé (duas linhas da grade, mesma largura de coluna) e o take
// deitado continua exatamente como era (preenche a faixa).
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var H = require("./_carregar-vibe");

var TAKES = path.join(__dirname, "..", "js", "v4", "takes.js");

function api() {
  var h = H.carregarVibe(["takes.js"], { env: {}, config: {}, ui: {}, icons: {}, estado: {} });
  return h.VIBE.takesOrientacaoUI;
}
// os objetos nascem noutro realm (vm): igualar por VALOR, não por protótipo
function puro(x) { return JSON.parse(JSON.stringify(x)); }

var EM_PE = { largura: 1080, altura: 1920 };
var DEITADO = { largura: 1920, altura: 1080 };
var QUADRADO = { largura: 1080, altura: 1080 };

test("take em pé numa faixa 16:9 aparece inteiro, encostado na altura — sem zoom", function () {
  var g = puro(api().geometria(EM_PE, 160, 90));
  assert.deepEqual(g, { largura: 51, altura: 90, vertical: true, ajuste: "inteira" });
});

test("take em pé na faixa alta do card em pé: inteiro, ocupa a altura toda", function () {
  var g = puro(api().geometria(EM_PE, 160, 230));
  assert.deepEqual(g, { largura: 129, altura: 230, vertical: true, ajuste: "inteira" });
});

test("take deitado continua preenchendo a faixa (comportamento de hoje, intacto)", function () {
  var g = puro(api().geometria(DEITADO, 200, 90));
  assert.deepEqual(g, { largura: 200, altura: 113, vertical: false, ajuste: "preencher" });
  assert.deepEqual(puro(api().geometria(DEITADO, 120, 100)),
    { largura: 178, altura: 100, vertical: false, ajuste: "preencher" });
});

test("take quadrado também fica inteiro (preencher cortaria quase metade)", function () {
  var g = puro(api().geometria(QUADRADO, 160, 90));
  assert.deepEqual(g, { largura: 90, altura: 90, vertical: false, ajuste: "inteira" });
});

test("orientação leiga: em pé / deitado / quadrado a partir das dimensões exibidas", function () {
  var o = api().orientacao;
  assert.equal(o(EM_PE), "em pé");
  assert.equal(o(DEITADO), "deitado");
  assert.equal(o(QUADRADO), "quadrado");
  assert.equal(o(null), "");
});

function elementoFalso(classe, w, h) {
  var el = { className: classe, style: {}, atributos: {}, classes: {}, parentNode: null,
    clientWidth: w || 0, clientHeight: h || 0 };
  el.classList = {
    toggle: function (c, ligado) { el.classes[c] = !!ligado; return !!ligado; },
    contains: function (c) { return !!el.classes[c] || String(el.className).split(" ").indexOf(c) >= 0; }
  };
  el.setAttribute = function (k, v) { el.atributos[k] = String(v); };
  return el;
}

test("aplicar geometria marca a faixa E o card como «em pé» (e desmarca o deitado)", function () {
  var a = api();
  var card = elementoFalso("tk-card");
  var faixa = elementoFalso("tk-strip", 160, 90); faixa.parentNode = card;
  var filme = elementoFalso("tk-film"); filme.parentNode = faixa;
  a.aplicar(filme, { larguraMidia: 1080, alturaMidia: 1920 });
  assert.equal(filme.atributos["data-orientacao"], "vertical");
  assert.equal(faixa.classes["tk-vert"], true);
  assert.equal(card.classes["tk-vert"], true);
  assert.equal(filme.style.width, "51px");
  assert.equal(filme.style.height, "90px");
  a.aplicar(filme, { larguraMidia: 1920, alturaMidia: 1080 });
  assert.equal(filme.atributos["data-orientacao"], "horizontal");
  assert.equal(faixa.classes["tk-vert"], false);
  assert.equal(card.classes["tk-vert"], false);
});

test("o sprite carregado manda mais que o manifesto (acervo antigo sem resoluções)", function () {
  var a = api();
  var card = elementoFalso("tk-card");
  var faixa = elementoFalso("tk-strip", 160, 90); faixa.parentNode = card;
  var filme = elementoFalso("tk-film"); filme.parentNode = faixa;
  // mosaico 4×3 de células 236×420 (em pé, escala pelo lado maior)
  a.aplicar(filme, {}, a.dimensoesSprite({ naturalWidth: 944, naturalHeight: 1260 }));
  assert.equal(card.classes["tk-vert"], true);
  assert.equal(filme.style.width, "51px");
});

test("CSS da grade: card em pé ocupa duas linhas na mesma coluna; vídeo e prévia em pé sem corte", function () {
  var src = fs.readFileSync(TAKES, "utf8");
  assert.ok(src.indexOf(".tk-card.tk-vert{grid-row:span 2;") >= 0, "card em pé = 2 linhas da grade");
  assert.ok(src.indexOf(".tk-card.tk-vert .tk-strip{") >= 0, "faixa do card em pé cresce com o card");
  assert.ok(src.indexOf(".tk-strip.tk-vert .tk-video{object-fit:contain;") >= 0, "player em pé sem corte");
  assert.ok(src.indexOf(".tk-preview-strip.tk-vert{") >= 0, "prévia (popup) em pé mais alta");
  // a política antiga (sempre preencher) não pode voltar por outra porta
  assert.ok(src.indexOf("ajuste: proporcao") >= 0 || src.indexOf("\"inteira\"") >= 0, "política inteira/preencher declarada");
});
