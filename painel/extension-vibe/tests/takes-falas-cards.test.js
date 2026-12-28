"use strict";
/* FALAS — cabeçalho, ordem (por clipe / por pessoa), busca e chips de pessoa,
   cards com o texto limpo + o ajuste fino em ⋯ (editor único por palavra),
   ações que viram decisões no livro, renomear pessoa, órfãs
   (spec 2026-08-26 §4.3/§4.4; lista pelo mockup v3 de 25/09). */
var test = require("node:test");
var assert = require("node:assert/strict");
var A = require("./_ambiente-falas.js");
var dom = A.dom;

/* montado = lista na tela com a dobra aberta (os 6 trechos da fixture visíveis) */
function montado(opts) {
  var amb = A.ambiente(opts);
  amb.publicarLote();
  amb.montar();
  abrirDobra(amb);
  return amb;
}
function abrirDobra(amb) {
  var d = dom.classe(amb.host, "tkf2-dobra")[0];
  if (d && d.getAttribute("aria-expanded") === "false") { d.click(); }
}
function cards(amb) { return dom.tags(amb.host, "article"); }
function cardDe(amb, id) { return cards(amb).filter(function (c) { return c.getAttribute("data-trecho") === id; })[0]; }
/* ⋯ = o ajuste fino (editor por palavra, Escolher, respiros, vícios, favorita, folga, pessoa) */
function fino(amb, id) {
  var mais = dom.classe(cardDe(amb, id), "tkf2-mais")[0];
  if (mais.getAttribute("aria-expanded") === "false") { mais.click(); }
  return cardDe(amb, id);
}

test("cabeçalho «Falas · N trechos»; o detalhe (arquivos · pessoas · escolhidos) fica no title", function () {
  var amb = montado(), t = amb.trechos(), conta = dom.classe(amb.host, "tkf-conta")[0];
  assert.ok(dom.texto(dom.classe(amb.host, "tkf2-lista-cab")[0]).indexOf("Falas") >= 0);
  assert.equal(conta.textContent, "6 trechos");
  assert.equal(conta.title, "6 trechos · 2 arquivos · 3 pessoas · 0 escolhidos");
  amb.L.decidir(t[0].id, { escolhido: true }); amb.L._flush(); amb.rodarTimers();
  conta = dom.classe(amb.host, "tkf-conta")[0];
  assert.ok(conta.title.indexOf("1 escolhido (13,4s)") >= 0, conta.title);
  assert.ok(dom.texto(amb.host).indexOf("Escolhidos (1 · 13,4s)") >= 0, "o rodapé conta igual");
});

test("ordem «por clipe» = faixa por arquivo (VÍDEO/ÁUDIO · nome · contagem); «por pessoa» agrupa por pessoa", function () {
  var amb = A.ambiente(); amb.publicarLote(); amb.montar();
  var sel = dom.tags(amb.host, "select")[0];
  assert.equal(sel.value, "fortes", "a ordem nasce em «mais fortes» (mockup)");
  sel.value = "clipe"; sel.disparar("change");
  var cabs = dom.classe(amb.host, "tkf2-sec-clipe");
  assert.equal(cabs.length, 2, "o trecho em dúvida está atrás da dobra");
  assert.ok(dom.texto(cabs[0]).indexOf("C0001.MP4") >= 0 && dom.texto(cabs[0]).indexOf("4 trechos") >= 0, dom.texto(cabs[0]));
  assert.ok(dom.texto(cabs[0]).indexOf("VÍDEO") >= 0);
  assert.ok(dom.texto(cabs[1]).indexOf("ÁUDIO") >= 0 && dom.texto(cabs[1]).indexOf("1 trecho") >= 0);
  assert.equal(cards(amb).length, 5);
  abrirDobra(amb);
  assert.equal(cards(amb).length, 6);
  assert.equal(dom.classe(amb.host, "tkf2-sec-clipe").length, 3, "o resto aberto tem a própria faixa do arquivo");
  sel = dom.tags(amb.host, "select")[0];
  sel.value = "pessoa"; sel.disparar("change");
  var porPessoa = dom.classe(amb.host, "tkf2-sec-pessoa");
  assert.ok(dom.texto(porPessoa[0]).indexOf("Pessoa 1") >= 0 && dom.texto(porPessoa[0]).indexOf("3 falas") >= 0, dom.texto(porPessoa[0]));
  assert.equal(dom.classe(porPessoa[0], "tkf2-av").length, 1, "a faixa da pessoa tem a miniatura");
  assert.equal(amb.T.estado().ordenar, "pessoa");
});

test("busca normalizada, chip de pessoa e «Limpar os filtros»; filtros internos (abrirEm) continuam valendo", function () {
  var amb = montado(), t = amb.trechos();
  var busca = dom.classe(amb.host, "tkf-busca")[0];
  busca.value = "REALIZAÇÃO"; busca.disparar("change");
  assert.equal(cards(amb).length, 1);
  assert.equal(dom.botaoPorTexto(amb.host, "Limpar os filtros").style.display, "");
  dom.botaoPorTexto(amb.host, "Limpar os filtros").click();
  assert.equal(cards(amb).length, 6);
  dom.botaoPorTexto(dom.classe(amb.host, "tkf2-pessoas")[0], "Pessoa 2").click();
  assert.equal(cards(amb).length, 2);
  assert.equal(amb.T.estado().filtros.pessoa, t[3].pessoaId);
  dom.botaoPorTexto(dom.classe(amb.host, "tkf2-pessoas")[0], "todas").click();
  assert.equal(cards(amb).length, 6);
  // a busca também acha pelo nome da pessoa
  busca = dom.classe(amb.host, "tkf-busca")[0];
  busca.value = "pessoa 2"; busca.disparar("change");
  assert.equal(cards(amb).length, 2);
  dom.botaoPorTexto(amb.host, "Limpar os filtros").click();
  // escopo por arquivo vindo de abrirEm: «Mostrando só» + «ver tudo»
  amb.T.abrirEm({ fonte: "ABERTURA.wav" }); amb.montar();
  assert.equal(cards(amb).length, 1);
  assert.ok(dom.texto(amb.host).indexOf("Mostrando só: ABERTURA.wav") >= 0);
  dom.botaoPorTexto(amb.host, "ver tudo").click();
  assert.equal(amb.T.estado().filtros.fonte, "");
});

test("card = miniatura · pessoa · «clipe · in · duração» + texto limpo; ⋯ abre o editor por palavra + ações", function () {
  var amb = montado(), t = amb.trechos(), c = cardDe(amb, t[0].id);
  var meta = dom.classe(c, "tkf-meta")[0];
  assert.ok(dom.texto(meta).indexOf("Pessoa 1") >= 0 && dom.texto(meta).indexOf("C0001 · 0:12 · 13,4 s") >= 0, dom.texto(meta));
  assert.equal(dom.classe(c, "tkf2-th").length, 1, "miniatura do take");
  assert.equal(dom.classe(c, "tkf2-tx").length, 1, "texto limpo");
  assert.equal(dom.classe(c, "fala-palavra").length, 0, "o editor por palavra fica no ⋯");
  c = fino(amb, t[0].id);
  assert.equal(dom.classe(c, "tkf2-tx").length, 0, "com ⋯ aberto, o editor toma o lugar do texto");
  assert.equal(dom.classe(c, "fala-palavra").length, t[0].palavras.length);
  assert.equal(dom.classe(c, "fala-pausa").length, 1);
  ["Escolher", "tirar respiros", "tirar vícios", "☆ favorita"].forEach(function (r) { assert.ok(dom.botaoPorTexto(dom.classe(c, "tkf2-fino")[0], r), r); });
  assert.ok(dom.botaoPorTexto(dom.classe(c, "tkf2-acs")[0], "ouvir"), "▸ ouvir fica na linha principal");
  assert.equal(dom.classe(c, "tkf-num").length, 2, "in/out digitáveis");
  // palavra clicada → decisão no livro (patch, não manifesto); a aba repinta pela assinatura
  var ee = dom.classe(c, "fala-palavra").filter(function (b) { return b.textContent === "éé"; })[0];
  assert.ok((" " + ee.className + " ").indexOf(" vicio ") >= 0);
  ee.click(); amb.L._flush(); amb.rodarTimers();
  c = cardDe(amb, t[0].id);
  ee = dom.classe(c, "fala-palavra").filter(function (b) { return b.textContent === "éé"; })[0];
  assert.ok((" " + ee.className + " ").indexOf(" fora ") >= 0, "o ⋯ continua aberto depois da repintura");
  assert.ok(dom.classe(c, "tkf2-tc")[0].title.indexOf("inteira 13,4 s") >= 0, "duração efetiva no card, a inteira no title");
  assert.equal(JSON.parse(amb.fs._arquivos[A.MAN]).takes[0].palavras[5].fora, undefined, "o manifesto não muda");
  assert.equal(amb.fs._json(A.PASTA + "/falas/livro.json").decisoes.trechos[t[0].id].palavrasFora.length, 1);
  // pausa
  dom.classe(c, "fala-pausa")[0].click(); amb.L._flush(); amb.rodarTimers();
  assert.equal(amb.fs._json(A.PASTA + "/falas/livro.json").decisoes.trechos[t[0].id].pausasCortadas.length, 1);
});

test("Escolher / tirar respiros / tirar vícios / favorita / folga in-out (no ⋯) chamam decidir com o patch certo", function () {
  var amb = montado(), t = amb.trechos(), id = t[0].id;
  function dec() { amb.L._flush(); amb.rodarTimers(); return amb.fs._json(A.PASTA + "/falas/livro.json").decisoes.trechos[id] || {}; }
  dom.botaoPorTexto(fino(amb, id), "Escolher").click();
  assert.equal(dec().escolhido, true);
  assert.ok(dom.botaoPorTexto(cardDe(amb, id), "Escolhido ✓"));
  assert.ok(dom.texto(dom.classe(cardDe(amb, id), "tkf-meta")[0]).indexOf("escolhida") >= 0, "tag «escolhida» no card");
  dom.botaoPorTexto(cardDe(amb, id), "tirar respiros").click();
  assert.equal(dec().pausasCortadas.length, 1);
  assert.ok(dom.botaoPorTexto(cardDe(amb, id), "tirar respiros ✓"));
  dom.botaoPorTexto(cardDe(amb, id), "tirar respiros ✓").click();
  assert.equal(dec().pausasCortadas.length, 0);
  dom.botaoPorTexto(cardDe(amb, id), "tirar vícios").click();
  assert.deepEqual(A.plano(dec().palavrasFora.map(function (w) { return w.word; })), ["éé"]);
  assert.ok(dom.botaoPorTexto(cardDe(amb, id), "tirar vícios ✓"));
  dom.botaoPorTexto(cardDe(amb, id), "☆ favorita").click();
  assert.equal(dec().favorito, true);
  assert.ok(dom.botaoPorTexto(cardDe(amb, id), "★ favorita"));
  var folgas = dom.classe(cardDe(amb, id), "tkf-num");
  folgas[0].value = "0.5"; folgas[0].disparar("change");
  folgas = dom.classe(cardDe(amb, id), "tkf-num");
  folgas[1].value = "9"; folgas[1].disparar("change");
  var d = dec();
  assert.equal(d.folgaIn, 0.5); assert.equal(d.folgaOut, 2, "clamp ±2,0");
  // trecho sem vício: botão desabilitado com explicação
  var vic = dom.botaoPorTexto(fino(amb, t[1].id), "tirar vícios");
  assert.equal(vic.disabled, true); assert.ok(vic.title);
  // trecho sem palavras: sem editor por palavra, texto simples; sem pausas: respiros desabilitado
  var c4 = fino(amb, t[4].id);
  assert.equal(dom.classe(c4, "fala-palavra").length, 0);
  assert.ok(dom.texto(c4).indexOf("obrigado") >= 0);
  assert.equal(dom.botaoPorTexto(c4, "tirar respiros").disabled, true);
});

test("renomear pessoa (no ⋯): clique no nome → input → renomearPessoa vale na aba inteira", function () {
  var amb = montado(), t = amb.trechos();
  dom.botaoPorTexto(dom.classe(fino(amb, t[0].id), "tkf2-fino")[0], "Pessoa 1").click();
  var inp = dom.classe(cardDe(amb, t[0].id), "tkf-pessoa-input")[0];
  assert.ok(inp && inp.value === "Pessoa 1");
  inp.value = "Noiva"; inp.disparar("change");
  amb.rodarTimers();
  assert.ok(dom.texto(dom.classe(cardDe(amb, t[1].id), "tkf-meta")[0]).indexOf("Noiva") >= 0, "os outros trechos da mesma pessoa ganham o nome");
  assert.ok(dom.texto(dom.classe(cardDe(amb, t[3].id), "tkf-meta")[0]).indexOf("Pessoa 2") >= 0, "outra pessoa não muda");
  assert.deepEqual(amb.fs._json(A.PASTA + "/falas/livro.json").decisoes.pessoas[t[0].pessoaId], { nome: "Noiva" });
  assert.ok(dom.botaoPorTexto(dom.classe(amb.host, "tkf2-pessoas")[0], "Noiva"), "o chip da pessoa usa o nome novo");
});

test("faixa de órfãs com ver/esquecer", function () {
  var amb = montado(), t = amb.trechos();
  amb.L.decidir(t[3].id, { escolhido: true }, { "in": t[3]["in"], out: t[3].out, texto: t[3].texto }); amb.L._flush();
  amb.fs._por(A.MAN, A.fixture("retranscrito.json"));
  amb.T._pintar();
  var txt = dom.texto(amb.host);
  assert.ok(txt.indexOf("1 decisão ficou sem trecho depois da re-transcrição") >= 0, txt);
  assert.equal(amb.T.estado().orfas, 1);
  dom.botaoPorTexto(dom.classe(amb.host, "tkf-orfas")[0], "ver").click();
  assert.ok(dom.texto(amb.host).indexOf("«obrigado»") >= 0 && dom.texto(amb.host).indexOf("era escolhido") >= 0);
  dom.botaoPorTexto(dom.classe(amb.host, "tkf-orfas")[0], "esquecer").click();
  amb.rodarTimers();
  assert.equal(dom.classe(amb.host, "tkf-orfas").length, 0);
  assert.equal(amb.T.estado().orfas, 0);
});

test("nenhum texto de trecho entra por innerHTML (texto limpo e editor do ⋯)", function () {
  var amb = A.ambiente({ manifesto: "manifesto_lote.json" });
  var man = JSON.parse(A.fixture("manifesto_lote.json")), payload = '<img src=x onerror="roubou()">';
  man.takes[0].palavras[0].word = payload; man.takes[0].texto = payload + " resto";
  man.takes[4].texto = payload;
  amb.fs._por(A.MAN, man);
  amb.publicarLote(); amb.montar();
  var todos = dom.todos(amb.host);
  assert.ok(todos.every(function (n) { return !n._html; }), "nenhum nó com innerHTML");
  assert.ok(todos.some(function (n) { return n.textContent === payload; }));
  fino(amb, amb.trechos()[0].id);
  todos = dom.todos(amb.host);
  assert.ok(todos.every(function (n) { return !n._html; }), "nem com o ⋯ aberto");
});
