"use strict";
// BUG (achado ao vivo pelo dono no aceite da 2B, 18/08): "Quantizar meus
// markers" falhava SEMPRE com "a quantidade de markers mudou antes da
// quantização; nada foi mexido" quando qualquer marker ficava fora do plano.
// O painel monta plano PARCIAL por design (spec da quantização 2026-08-06,
// test_som_quant_parcial_js.py: marker sem batida confiável ou fora de
// qualquer música FICA onde está), mas editarQuantizarMarkers (jsx/editar.jsx)
// exigia plano de TODOS os markers (guard de contagem + ordem posicional).
// Contrato novo: cada item do plano casa com o marker da timeline pelo GUID;
// os pré-checks (alvo válido, ordem monotônica) e a validação pós-movimento
// com rollback (ordem global preservada, nenhum empate de tempo) continuam.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var JSX = path.join(__dirname, "..", "..", "jsx", "editar.jsx");

function fakeMarker(guid, t, fim) {
  var m = { guid: guid, name: "", comments: "", type: "Comment",
    _t: t, _fim: fim == null ? t : fim };
  Object.defineProperty(m, "start", {
    get: function () { return { seconds: this._t }; },
    set: function (v) { this._t = Number(v && v.seconds != null ? v.seconds : v); }
  });
  Object.defineProperty(m, "end", {
    get: function () { return { seconds: this._fim }; },
    set: function (v) { this._fim = Number(v && v.seconds != null ? v.seconds : v); }
  });
  return m;
}

var TICKS_POR_S = 254016000000; // mesmo valor do editar.jsx

// cadeia getFirst/getNext/deleteMarker do host real (ordem de inserção)
function fakeSeq(markers, fps) {
  return {
    sequenceID: "seq-teste",
    timebase: fps ? String(TICKS_POR_S / fps) : undefined,
    markers: {
      getFirstMarker: function () { return markers.length ? markers[0] : null; },
      getNextMarker: function (m) {
        var i = markers.indexOf(m);
        return i >= 0 && i + 1 < markers.length ? markers[i + 1] : null;
      },
      deleteMarker: function (m) {
        var i = markers.indexOf(m);
        if (i >= 0) { markers.splice(i, 1); }
      }
    }
  };
}

function carregarEditar(seq) {
  var ctx = {
    console: console,
    $: { global: {}, os: "Windows" },
    app: { project: { activeSequence: seq, sequences: { numSequences: 0 } } }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(JSX, "utf8"), ctx, { filename: JSX });
  return ctx;
}

test("plano PARCIAL move só os markers do plano e deixa os outros exatamente onde estavam", function () {
  var a = fakeMarker("a", 10.03), b = fakeMarker("b", 70.0);
  var c = fakeMarker("c", 130.04), d = fakeMarker("d", 200.0);
  var ctx = carregarEditar(fakeSeq([a, b, c, d]));
  var plano = [{ guid: "a", de: 10.03, para: 10.071 },
               { guid: "c", de: 130.04, para: 130.109 }];
  var r = ctx.editarQuantizarMarkers(JSON.stringify(plano), "");
  assert.match(String(r), /^OK /,
    "plano parcial é o contrato do painel (quantização parcial) — resposta: " + r);
  assert.ok(Math.abs(a._t - 10.071) < 1e-6, "a foi pro alvo: " + a._t);
  assert.ok(Math.abs(c._t - 130.109) < 1e-6, "c foi pro alvo: " + c._t);
  assert.equal(b._t, 70.0, "b (sem batida confiável) não pode mexer");
  assert.equal(d._t, 200.0, "d (fora de música) não pode mexer");
});

test("plano com TODOS os markers continua funcionando (regressão do caminho antigo)", function () {
  var a = fakeMarker("a", 5.02), b = fakeMarker("b", 9.97);
  var ctx = carregarEditar(fakeSeq([a, b]));
  var r = ctx.editarQuantizarMarkers(JSON.stringify(
    [{ guid: "a", de: 5.02, para: 5.0 }, { guid: "b", de: 9.97, para: 10.0 }]), "");
  assert.match(String(r), /^OK /, String(r));
  assert.equal(a._t, 5.0);
  assert.equal(b._t, 10.0);
});

test("GUID que não existe mais na timeline recusa sem mexer em nada", function () {
  var a = fakeMarker("a", 10.0), b = fakeMarker("b", 20.0);
  var ctx = carregarEditar(fakeSeq([a, b]));
  var r = ctx.editarQuantizarMarkers(JSON.stringify(
    [{ guid: "z", de: 10.0, para: 10.5 }]), "");
  assert.match(String(r), /^ERRO /);
  assert.match(String(r), /nada foi mexido/);
  assert.equal(a._t, 10.0);
  assert.equal(b._t, 20.0);
});

test("movimento que cruzaria um marker parado é desfeito (ordem preservada, rollback)", function () {
  var a = fakeMarker("a", 10.0), b = fakeMarker("b", 10.2);
  var ctx = carregarEditar(fakeSeq([a, b]));
  var r = ctx.editarQuantizarMarkers(JSON.stringify(
    [{ guid: "a", de: 10.0, para: 10.5 }]), "");
  assert.match(String(r), /^ERRO /);
  assert.equal(a._t, 10.0, "rollback devolve o marker pro lugar");
  assert.equal(b._t, 10.2, "o parado nunca mexeu");
});

test("alvo que empata com um marker parado é desfeito (nenhum empate de tempo)", function () {
  var a = fakeMarker("a", 10.0), b = fakeMarker("b", 10.2);
  var ctx = carregarEditar(fakeSeq([a, b]));
  var r = ctx.editarQuantizarMarkers(JSON.stringify(
    [{ guid: "a", de: 10.0, para: 10.2 }]), "");
  assert.match(String(r), /^ERRO /);
  assert.equal(a._t, 10.0);
  assert.equal(b._t, 10.2);
});

// Pedido do dono (18/08): o marker vive em frames — o alvo da régua desce pro
// FRAME mais próximo do tick (com fps nunca é exato, mas é o frame certo).
test("alvo da grade desce pro frame mais próximo quando a sequência informa o fps", function () {
  var a = fakeMarker("a", 10.03);
  var ctx = carregarEditar(fakeSeq([a], 25));       // 25 fps: frame = 40ms
  var r = ctx.editarQuantizarMarkers(JSON.stringify(
    [{ guid: "a", de: 10.03, para: 10.071 }]), "");
  assert.match(String(r), /^OK /, String(r));
  // 10.071 * 25 = 251.775 -> frame 252 -> 10.08
  assert.ok(Math.abs(a._t - 10.08) < 1e-9, "foi pro frame, não pro tick cru: " + a._t);
});

test("em 29.97 o frame escolhido é o mais próximo do tick", function () {
  var a = fakeMarker("a", 10.03);
  var ctx = carregarEditar(fakeSeq([a], 29.97));
  var r = ctx.editarQuantizarMarkers(JSON.stringify(
    [{ guid: "a", de: 10.03, para: 10.071 }]), "");
  assert.match(String(r), /^OK /, String(r));
  var esperado = Math.round(10.071 * 29.97) / 29.97; // frame 302
  assert.ok(Math.abs(a._t - esperado) < 1e-9, "esperado " + esperado + ", veio " + a._t);
});

test("sem fps da sequência (host de teste), o alvo cru continua valendo", function () {
  var a = fakeMarker("a", 10.03);
  var ctx = carregarEditar(fakeSeq([a]));
  ctx.editarQuantizarMarkers(JSON.stringify([{ guid: "a", de: 10.03, para: 10.071 }]), "");
  assert.ok(Math.abs(a._t - 10.071) < 1e-9);
});
