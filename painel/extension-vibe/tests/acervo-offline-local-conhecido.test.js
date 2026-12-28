"use strict";
// 02/09 — a faixa de mídia offline da aba Takes dizia, no ACERVO LEGADO:
//   "Último local conhecido: INTITUCIONAL SF 2026 v2 salvamento automático 10"
// Isso não é um caminho: é o NOME do clipe. Acontece com take vindo do acervo
// legado que não tem entrada em `originais` — o takes.js cai no `src` cru
// (takes.js: `o.videoRaw = t.proxy || orig[t.src] || prox[t.src] || t.src`) e o
// nome vaza como se fosse local em disco. Os 110 offline do ACERVO LEGADO são
// exatamente 3 nomes assim.
//
// O caminho de verdade existe no manifesto, em `take.legado.path_v6`
// (ex.: C:/Users/editor/Downloads/jorge e mateus 4K.mp4). A faixa passa a mostrar
// ELE — que é a informação com a qual o editor consegue fazer alguma coisa.
//
// O que NÃO muda: quem decide se o take está offline continua sendo o original
// (origAbs/videoRaw). O path_v6 é memória de onde a mídia morava, não prova de
// que ela está lá — usá-lo para "está online" esconderia acervo quebrado.
var test = require("node:test");
var assert = require("node:assert/strict");
var H = require("./_carregar-vibe");

function varrer(takes, existe) {
  var h = H.carregarVibe(["acervo-offline.js"], {});
  var saida = null;
  h.VIBE.acervoOffline.varrer(takes, existe, {
    agendar: function (fn) { fn(); },
    aoFim: function (flags, res) { saida = { flags: flags, res: res }; }
  });
  return saida;
}

var NUNCA = function () { return false; };

test("nome de clipe sem pasta não vira «último local conhecido»", function () {
  var r = varrer([
    { eventoId: "leg", evento: "ACERVO LEGADO", videoRaw: "jorge e mateus 4K",
      legado: { path_v6: "C:/Users/editor/Downloads/jorge e mateus 4K.mp4" } },
    { eventoId: "leg", evento: "ACERVO LEGADO", videoRaw: "SHOW EXEMPLO 4K",
      legado: { path_v6: "C:/Users/editor/Downloads/SHOW EXEMPLO 4K.mp4" } }
  ], NUNCA);
  var reg = r.res.porEvento.leg;
  assert.equal(reg.offline, 2, "os dois seguem offline — o path_v6 não ressuscita mídia");
  assert.equal(reg.prefixo, "C:/Users/editor/Downloads",
    "a faixa tem que apontar a PASTA de onde a mídia veio");
});

test("com originais no lugar, o path_v6 não atrapalha o prefixo", function () {
  var r = varrer([
    { eventoId: "a", evento: "A", origAbs: "F:/EV/2026/x/P1.MOV",
      legado: { path_v6: "C:/lixo/P1.MOV" } },
    { eventoId: "a", evento: "A", origAbs: "F:/EV/2026/x/P2.MOV" }
  ], NUNCA);
  assert.equal(r.res.porEvento.a.prefixo, "F:/EV/2026/x",
    "origAbs manda; path_v6 é só o socorro de quem não tem caminho");
});

test("take offline sem path_v6 nenhum continua como era", function () {
  var r = varrer([
    { eventoId: "b", evento: "B", videoRaw: "F:/sumiu/A.MOV" }
  ], NUNCA);
  assert.equal(r.res.porEvento.b.offline, 1);
  assert.equal(r.res.porEvento.b.exemplo, "F:/sumiu/A.MOV");
});

test("o teste de existência segue no ORIGINAL, não no path_v6", function () {
  var vistos = [];
  varrer([
    { eventoId: "c", evento: "C", videoRaw: "jorge e mateus 4K",
      legado: { path_v6: "C:/Users/editor/Downloads/jorge e mateus 4K.mp4" } }
  ], function (p) { vistos.push(p); return false; });
  assert.deepEqual(JSON.parse(JSON.stringify(vistos)), ["jorge e mateus 4K"],
    "achar o path_v6 em disco não torna o take linkado — o manifesto continua torto");
});
