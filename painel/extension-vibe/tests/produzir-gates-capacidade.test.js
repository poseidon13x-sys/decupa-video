"use strict";
// produzir.js — gates por CAPACIDADE do material, com o gesto que resolve
// (WP4, gravação de 25/08: acervo trazido em Takes deixava «7 Resumo» e
// «8 Gerar ideia» trancadas «esperando a decupagem de movimento»).
var test = require("node:test");
var assert = require("node:assert/strict");
var raiz = require("./_carregar-vibe.js");
// objetos nascem no realm do vm: comparar pelo conteúdo, não pelo protótipo
function plain(o) { return JSON.parse(JSON.stringify(o)); }

function ambiente(opts) {
  opts = opts || {};
  var amb = raiz.carregarVibe(["produzir.js"], {});
  var mem = opts.memoria || { devProduzir: true };
  amb.VIBE.ponte = {
    lerMemoria: function () { return mem; },
    pastaTrabalho: function () { return "C:/proj/_decupar/p1"; },
    eventosSelecionados: function () { return opts.eventos || { todos: [], selecionados: [] }; }
  };
  if (opts.brutos) { amb.VIBE.produzirBrutos = opts.brutos; }
  return amb;
}
var SEM_DECUP = { etapas: { brutos: { estado: "aberto" }, proxies: { estado: "aberto" }, decup: { estado: "aberto" } } };

test("acervo decupado no projeto (trazido em Takes) libera Resumo e Gerar ideia sem percorrer 1→2→3", function () {
  var amb = ambiente({
    memoria: { acervos: { ACU: "D:/acervos/ACU/DECUPADO_OURO_manifest.json" } },
    eventos: { todos: [{ nome: "ACU", man: { takes: new Array(566) } }], selecionados: [] }
  });
  var P = amb.VIBE.produzir;
  assert.equal(P.temAcervoDecupado(), true);
  assert.equal(P.travaDe("resumo", SEM_DECUP), "");
  assert.equal(P.travaDe("ideia", SEM_DECUP), "");
  assert.equal(P.situacao("resumo", SEM_DECUP), "aberto");
  assert.equal(P.acaoDaTrava("ideia", SEM_DECUP), null);
});

test("sem takes decupados mas com material: trava honesta + gesto «Decupar movimento»", function () {
  var amb = ambiente({ memoria: { acervos: {} },
    brutos: { materialAtual: function () { return "D:/evento"; } } });
  var P = amb.VIBE.produzir;
  var motivo = P.travaDe("resumo", SEM_DECUP);
  assert.ok(motivo.indexOf("ainda não há takes decupados") >= 0, motivo);
  assert.deepEqual(plain(P.acaoDaTrava("resumo", SEM_DECUP)), { rotulo: "Decupar movimento", etapa: "decup" });
  assert.deepEqual(plain(P.acaoDaTrava("ideia", SEM_DECUP)), { rotulo: "Decupar movimento", etapa: "decup" });
});

test("sem material nenhum: a trava manda trazer um acervo (Takes) em vez de mandar decupar o nada", function () {
  var amb = ambiente({ memoria: { acervos: {} } });
  var P = amb.VIBE.produzir;
  assert.equal(P.temMaterial(SEM_DECUP), false);
  assert.deepEqual(plain(P.acaoDaTrava("ideia", SEM_DECUP)), { rotulo: "Trazer acervo (Takes)", aba: "takes" });
  var proxies = P.travaDe("proxies", SEM_DECUP);
  assert.ok(proxies.indexOf("ainda não há material") >= 0, proxies);
  assert.deepEqual(plain(P.acaoDaTrava("proxies", SEM_DECUP)), { rotulo: "Importar vídeos", etapa: "brutos" });
});

test("material apontado (pasta/bin) ou acervo registrado libera PROXY mesmo com Brutos «aberto»", function () {
  var comPasta = ambiente({ brutos: { materialAtual: function () { return "D:/evento"; } } });
  assert.equal(comPasta.VIBE.produzir.travaDe("proxies", SEM_DECUP), "");
  var comAcervo = ambiente({ memoria: { acervos: { "2": "K:/evento exemplo/_decupar/x/manifest.json" } } });
  assert.equal(comAcervo.VIBE.produzir.travaDe("proxies", SEM_DECUP), "");
});

test("o caminho continua valendo quando não há capacidade: decup verde libera 7 e 8 como sempre", function () {
  var amb = ambiente({});
  var P = amb.VIBE.produzir;
  var verde = { etapas: { decup: { estado: "verde" } } };
  assert.equal(P.travaDe("resumo", verde), "");
  assert.equal(P.travaDe("ideia", verde), "");
  // sem registro nenhum da etapa anterior, não chuta trava
  assert.equal(P.travaDe("resumo", { etapas: {} }), "");
});
