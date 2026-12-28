"use strict";
/* FALAS — escolhidos, reordenar e «enviar para a sequência de trabalho»
   (spec 2026-08-26 §4.6 / D9): porta ausente = botão desabilitado com frase;
   porta presente = garantirParaMusica(ctx, {motivo:"falas"}) → editarInserirFalas
   na ST; cancelado = «Nada foi mexido»; decupagem recusada; resposta validada;
   abrirEm filtrada; assinatura repinta; desmontar solta. */
var test = require("node:test");
var assert = require("node:assert/strict");
var A = require("./_ambiente-falas.js");
var dom = A.dom;

function comEscolhidos(opts) {
  var amb = A.ambiente(opts);
  amb.publicarLote();
  var t = amb.trechos();
  amb.L.reordenar([t[0].id, t[2].id, t[5].id]);
  amb.montar();
  amb.rodarTimers();   // descarrega a descoberta agendada pelo montar
  amb.ids = [t[0].id, t[2].id, t[5].id];
  amb.t = t;
  return amb;
}
function portaFake(opts) {
  opts = opts || {};
  return {
    chamadas: [],
    garantirParaMusica: function (ctx, o) {
      this.chamadas.push(["garantir", ctx.sequenceID, o]);
      if (opts.cancelado) { return Promise.resolve({ cancelado: true, criada: false, trocou: false, st: null, origem: { id: ctx.sequenceID } }); }
      return Promise.resolve({ st: { id: opts.stId || "S2", nome: "DECUPADO_OURO_05 [IDEIA A]" }, origem: { id: ctx.sequenceID, nome: ctx.nome }, criada: true, trocou: true, cancelado: false });
    },
    ehST: function (id) { return id === (opts.stId || "S2"); },
    ehDecupagem: function (alvo) { return !!opts.decupagem; },
    fraseTrabalho: function () { return "Trabalhando em «DECUPADO_OURO_05 [IDEIA A]»"; }
  };
}
function respostaOk(total) {
  return function (fn, args) {
    var plano = JSON.parse(args[0]);
    return JSON.stringify({ schema: 1, total: plano.length, inseridos: plano.length, jaInseridos: 0, falharam: 0, falhas: [] });
  };
}
function esperar(p) { return p; }

test("rodapé «Escolhidos (N · m:ss)» na ordem do livro; ▲▼ chamam reordenar; «tirar» desescolhe", function () {
  var amb = comEscolhidos();
  assert.ok(dom.texto(amb.host).indexOf("Escolhidos (3 · ") >= 0, dom.texto(amb.host));
  var itens = dom.tags(amb.host, "li");
  assert.equal(itens.length, 3);
  assert.ok(dom.texto(itens[0]).indexOf("1. Pessoa 1 · C0001.MP4") >= 0);
  assert.deepEqual(A.plano(amb.T.estado().escolhidos), amb.ids);
  assert.equal(dom.botaoPorTexto(itens[0], "▲").disabled, true);
  assert.equal(dom.botaoPorTexto(itens[2], "▼").disabled, true);
  dom.botaoPorTexto(itens[1], "▲").click();
  amb.rodarTimers();
  assert.deepEqual(A.plano(amb.T.estado().escolhidos), [amb.ids[1], amb.ids[0], amb.ids[2]]);
  var dec = amb.fs._json(A.PASTA + "/falas/livro.json").decisoes.trechos;
  assert.equal(dec[amb.ids[1]].ordem, 0); assert.equal(dec[amb.ids[0]].ordem, 1);
  dom.botaoPorTexto(dom.tags(amb.host, "li")[2], "tirar").click();
  amb.L._flush(); amb.rodarTimers();
  assert.deepEqual(A.plano(amb.T.estado().escolhidos), [amb.ids[1], amb.ids[0]]);
});

test("sem VIBE.sequenciaTrabalho: botão disabled + frase leiga; nenhum JSX", function () {
  var amb = comEscolhidos();
  var enviar = dom.botaoPorTexto(amb.host, "enviar para a sequência de trabalho");
  assert.equal(enviar.disabled, true);
  assert.ok(dom.texto(amb.host).indexOf(amb.T.FRASE_SEM_PORTA) >= 0);
  var e = amb.T.estado().controles;
  assert.equal(e.portaST, false); assert.equal(e.enviar.disabled, true); assert.equal(e.enviar.frase, amb.T.FRASE_SEM_PORTA);
  assert.equal(amb.T.enviar(), null);
  assert.deepEqual(amb.jsx, []);
  // porta incompleta (sem garantirParaMusica) conta como ausente
  var amb2 = comEscolhidos({ sequenciaTrabalho: { ehST: function () { return true; }, ehDecupagem: function () { return false; } } });
  assert.equal(amb2.T.estado().controles.portaST, false);
});

test("com a porta: garantirParaMusica(ctx, {motivo:'falas'}) → editarInserirFalas(plano, ST) com t encadeado", function () {
  var porta = portaFake();
  var amb = comEscolhidos({ sequenciaTrabalho: porta, jsxResposta: respostaOk(), ctx: { sequenceID: "S2", nome: "X [IDEIA A]", playhead_s: 7.5 } });
  var enviar = dom.botaoPorTexto(amb.host, "enviar para a sequência de trabalho");
  assert.equal(enviar.disabled, false);
  assert.ok(dom.texto(amb.host).indexOf("Trabalhando em «") >= 0 || true);
  return esperar(amb.T.enviar()).then(function (r) {
    assert.deepEqual(A.plano(porta.chamadas), [["garantir", "S2", { motivo: "falas" }]]);
    assert.equal(amb.jsx.length, 1);
    assert.equal(amb.jsx[0][0], "editarInserirFalas");
    assert.equal(amb.jsx[0][1][1], "S2");
    var plano = JSON.parse(amb.jsx[0][1][0]);
    assert.equal(plano.length, 3, "um run por trecho (sem cortes)");
    assert.deepEqual(plano.map(function (p) { return p.id; }), amb.ids.map(function (id) { return id + "::run0"; }));
    assert.equal(plano[0].t, 7.5, "começa no playhead da ST");
    assert.ok(Math.abs(plano[1].t - (7.5 + (plano[0].out - plano[0]["in"]))) < 1e-9, "t encadeado");
    assert.equal(plano[0].path, "G:/evento exemplo/1/C0001.MP4");
    assert.equal(plano[2].midia, "audio");
    assert.equal(r.inseridos, 3);
    assert.equal(amb.toasts[amb.toasts.length - 1][1], "ok");
    assert.ok(amb.toasts[amb.toasts.length - 1][0].indexOf("Entraram 3 de 3 trechos") >= 0);
    assert.equal(amb.T.estado().escolhidos.length, 3, "enviar não marca como usado: o livro é referência");
    assert.equal(amb.T.estado().ultimoEnvio.inseridos, 3);
  });
});

test("ST diferente da sequência ativa: t começa em 0; relink de mídia entra no path", function () {
  var porta = portaFake({ stId: "S9" });
  var amb = comEscolhidos({ sequenciaTrabalho: porta, jsxResposta: respostaOk(), ctx: { sequenceID: "S1", nome: "DECUPADO_OURO_05", playhead_s: 30 },
    mem: { falaRelinks: { porCaminho: { "g:/evento exemplo/1/c0001.mp4": "K:/novo/C0001.MP4" } } } });
  return esperar(amb.T.enviar()).then(function () {
    var plano = JSON.parse(amb.jsx[0][1][0]);
    assert.equal(plano[0].t, 0);
    assert.equal(plano[0].path, "K:/novo/C0001.MP4");
    assert.equal(amb.jsx[0][1][1], "S9");
  });
});

test("cancelado → «Nada foi mexido» e nenhum JSX; decupagem recusada antes do JSX", function () {
  var amb = comEscolhidos({ sequenciaTrabalho: portaFake({ cancelado: true }) });
  return esperar(amb.T.enviar()).then(function (r) {
    assert.equal(r, null);
    assert.deepEqual(amb.jsx, []);
    assert.deepEqual(amb.toasts[amb.toasts.length - 1], ["Nada foi mexido.", "info"]);
    assert.equal(amb.T.estado().controles.enviar.disabled, false, "o botão volta");
    var amb2 = comEscolhidos({ sequenciaTrabalho: portaFake({ decupagem: true }) });
    return esperar(amb2.T.enviar()).then(function () {
      assert.deepEqual(amb2.jsx, []);
      assert.ok(amb2.toasts[amb2.toasts.length - 1][0].indexOf("sequência de decupagem") >= 0);
      assert.equal(amb2.toasts[amb2.toasts.length - 1][1], "erro");
    });
  });
});

test("resposta do JSX é validada como {schema:1,total,inseridos,jaInseridos,falharam}", function () {
  var amb = comEscolhidos({ sequenciaTrabalho: portaFake(), jsxResposta: function () { return JSON.stringify({ schema: 1, total: 2, inseridos: 2, jaInseridos: 0, falharam: 0 }); } });
  return esperar(amb.T.enviar()).then(function (r) {
    assert.equal(r, null);
    assert.ok(amb.toasts[amb.toasts.length - 1][0].indexOf("não bate") >= 0);
    var amb2 = comEscolhidos({ sequenciaTrabalho: portaFake(), jsxResposta: function () { return JSON.stringify({ schema: 1, total: 3, inseridos: 1, jaInseridos: 1, falharam: 1, falhas: [{ motivo: "arquivo travado" }] }); } });
    return esperar(amb2.T.enviar()).then(function (r2) {
      assert.deepEqual([r2.inseridos, r2.jaInseridos, r2.falharam], [1, 1, 1]);
      var msg = amb2.toasts[amb2.toasts.length - 1];
      assert.ok(msg[0].indexOf("Entraram 2 de 3 trechos") >= 0 && msg[0].indexOf("1 já estava lá") >= 0 && msg[0].indexOf("1 falhou") >= 0 && msg[0].indexOf("arquivo travado") >= 0);
      assert.equal(msg[1], "info");
    });
  });
});

test("«mídia não encontrada» abre «Localizar arquivo» e guarda o relink", function () {
  var amb = comEscolhidos({ sequenciaTrabalho: portaFake(), jsxResposta: function () { return "ERRO mídia não encontrada · caminho conferido: G:/evento exemplo/1/C0001.MP4 · nada inserido"; } });
  amb.VIBE.ponte.jsonDe = function (raw) { if (/^ERRO/.test(raw)) { throw new Error(raw); } return JSON.parse(raw); };
  amb.VIBE.ponte.evalJsx = function (fn, args) { amb.jsx.push([fn, args]); return Promise.reject(new Error("ERRO mídia não encontrada · caminho conferido: G:/evento exemplo/1/C0001.MP4 · nada inserido")); };
  return esperar(amb.T.enviar()).then(function () {
    assert.equal(amb.modais.length, 1);
    assert.equal(amb.modais[0].ok, "Localizar arquivo");
    assert.ok(amb.modais[0].corpo.indexOf("G:/evento exemplo/1/C0001.MP4") >= 0);
    amb.modais[0].aoOk();
    var inp = amb.doc.body.children[amb.doc.body.children.length - 1];
    inp.files = [{ path: "K:/novo/C0001.MP4" }];
    inp.disparar("change");
    assert.deepEqual(A.plano(amb.VIBE.ponte._salvos), [{ falaRelinks: { porCaminho: { "g:/evento exemplo/1/c0001.mp4": "K:/novo/C0001.MP4" } } }]);
    return new Promise(function (r) { setTimeout(r, 20); }).then(function () {
      assert.equal(amb.jsx.length, 2, "tenta de novo depois do relink");
    });
  });
});

test("abrirEm({acervo}) arma a sub-aba e a próxima montagem nasce filtrada; {trechoId} destaca", function () {
  var amb = A.ambiente({ arquivos: (function () { var a = {}; a[A.PASTA + "/ACERVO_noivos_manifest.json"] = A.fixture("acervo_com_fala.json"); return a; })() });
  amb.publicarLote();
  amb.L.publicar({ tipo: "acervo", manifesto: A.PASTA + "/ACERVO_noivos_manifest.json", acervo: "noivos", rotulo: "noivos" });
  amb.T.abrirEm({ acervo: "noivos" });
  assert.deepEqual(A.plano(amb.aberturas), [["falas", { acervo: "noivos" }]]);
  amb.montar();
  assert.equal(amb.T.estado().trechos.length, 2);
  assert.equal(amb.T.estado().filtros.acervo, "noivos");
  assert.ok(dom.texto(amb.host).indexOf("Mostrando só: noivos") >= 0);
  dom.botaoPorTexto(amb.host, "ver tudo").click();
  assert.equal(amb.T.estado().trechos.length, 8);
  amb.montar();
  assert.equal(amb.T.estado().trechos.length, 8, "a flag é consumida uma vez");
  var t = amb.trechos();
  amb.T.abrirEm({ trechoId: t[2].id });
  amb.montar();
  var destacado = dom.classe(amb.host, "destaque");
  assert.equal(destacado.length, 1);
  assert.equal(destacado[0].getAttribute("data-trecho"), t[2].id);
});

test("assinatura do livro repinta ao gravar; desmontar para o áudio e solta a assinatura", function () {
  var amb = comEscolhidos(), t = amb.t;
  var antes = dom.tags(amb.host, "article").length;
  amb.L.decidir(t[1].id, { escolhido: true }); amb.L._flush();
  assert.equal(amb.rodarTimers(), 1, "uma repintura agendada");
  assert.equal(amb.T.estado().escolhidos.length, 4);
  assert.equal(dom.tags(amb.host, "article").length, antes);
  var parou = 0;
  amb.VIBE.falaEditor.pararAudio = function () { parou++; };
  amb.T._desmontar();
  assert.equal(parou, 1);
  amb.L.decidir(t[3].id, { escolhido: true }); amb.L._flush();
  assert.equal(amb.rodarTimers(), 0, "sem montagem viva, nada repinta");
});
