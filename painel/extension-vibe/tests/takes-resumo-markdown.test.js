"use strict";
// Renderizador markdown -> HTML da sub-aba «Resumo do evento» (spec
// docs/ux-produzir/FEATURE-RESUMO-EVENTO.md §7.3).
//
// O texto vem de uma IA escrevendo em cima de transcrição de gente falando —
// entrada NÃO confiável — e o painel é um Chromium com Node ligado. Por isso a
// ORDEM é parte do contrato de segurança: escapar & < > " ANTES de qualquer
// transformação (risco R4/R8 da spec). O subconjunto é pequeno de propósito:
// o que o renderizador não conhece (tabela, imagem, HTML, link http) NÃO vira
// tag — cai pra parágrafo ou pra texto puro.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");

function modulo() {
  // o módulo só toca o DOM dentro das funções de tela; mdParaHtml é pura
  return raiz.carregarVibe(["takes-resumo.js"], {}).VIBE.takesResumo;
}

test("resposta suja da IA nunca vira HTML cru (escape antes de tudo)", function () {
  var R = modulo();
  var html = R.mdParaHtml([
    "# Resumo do evento",
    "",
    "<script>alert(1)</script>",
    "",
    "Ela disse <img src=x onerror=alert(2)> e \"tudo bem\" & saiu.",
    ""
  ].join("\n"));
  assert.ok(html.indexOf("<script") < 0, "tag <script> não pode existir na saída");
  assert.ok(html.indexOf("<img") < 0, "tag <img> não pode existir na saída");
  assert.ok(html.indexOf("&lt;img src=x onerror=alert(2)&gt;") >= 0,
    "o que parecia tag vira TEXTO inteiro — o onerror nunca chega a ser atributo");
  assert.ok(html.indexOf("&lt;script&gt;") >= 0, "o texto perigoso aparece como TEXTO");
  assert.ok(html.indexOf("&amp;") >= 0, "o & vira entidade");
  assert.ok(html.indexOf("&quot;") >= 0, "a aspa vira entidade");
});

test("os títulos são rebaixados (# ## ### -> h3 h4 h5)", function () {
  var R = modulo();
  var html = R.mdParaHtml("# Resumo do evento\n\n## Visão geral\n\n### A cerimônia · 19:15–20:05\n");
  assert.ok(html.indexOf("<h3>Resumo do evento</h3>") >= 0);
  assert.ok(html.indexOf("<h4>Visão geral</h4>") >= 0);
  assert.ok(html.indexOf("<h5>A cerimônia · 19:15–20:05</h5>") >= 0);
  assert.ok(html.indexOf("<h1") < 0, "h1 num painel de 380px é ruído");
});

test("citação [rótulo](take:REF) vira BOTÃO com a fonte no data-src", function () {
  var R = modulo();
  var html = R.mdParaHtml("- Convidados chegando [A003 · 18:42](take:A003)\n");
  assert.ok(html.indexOf('<button type="button" class="tkr-cit" data-btn="citacao" data-src="A003">') >= 0,
    "citação é botão (não âncora: não há para onde navegar), com o crachá data-btn " +
    "que o painel já usa para clique delegado");
  assert.ok(html.indexOf("A003 · 18:42</button>") >= 0, "o rótulo do chip é o texto da citação");
  assert.ok(html.indexOf("<ul><li>") >= 0, "a linha continua sendo item de lista");
});

test("nome de arquivo com sublinhado não é remexido dentro do data-src", function () {
  var R = modulo();
  var html = R.mdParaHtml("- Corte do bolo [C_01_A · 21:04](take:C_01_A)\n");
  assert.ok(html.indexOf('data-src="C_01_A"') >= 0, "o ref chega inteiro no data-src");
  assert.ok(html.indexOf("<em>") < 0, "sublinhado de nome de arquivo não vira itálico");
});

test("link http vira texto puro — link externo clicável no CEP é footgun", function () {
  var R = modulo();
  var html = R.mdParaHtml("Veja [o site](https://exemplo.com) agora.\n");
  assert.ok(html.indexOf("<a") < 0, "nenhuma âncora");
  assert.ok(html.indexOf("https://exemplo.com") < 0, "o endereço nem aparece");
  assert.ok(html.indexOf("o site") >= 0, "sobra o texto legível");
});

test("tabela e HTML embutido caem para parágrafo, sem inventar estrutura", function () {
  var R = modulo();
  var html = R.mdParaHtml("| take | hora |\n| --- | --- |\n| A003 | 18:42 |\n");
  assert.ok(html.indexOf("<table") < 0 && html.indexOf("<td") < 0, "sem tabela (não cabe em 380px)");
  assert.ok(html.indexOf("<p>") >= 0, "o que não conhecemos vira parágrafo");
  assert.ok(html.indexOf("A003") >= 0, "e nada do conteúdo se perde");
});

test("o subconjunto que a spec promete funciona inteiro", function () {
  var R = modulo();
  var html = R.mdParaHtml([
    "> Interpretação automática a partir de 312 takes decupados.",
    "> Pode conter erros — confira nas citações.",
    "",
    "- **Bia** — pessoa · aparece em 12 takes",
    "- *bolo* — objeto",
    "",
    "1. primeiro",
    "2. segundo",
    "",
    "Modelo `deepseek/deepseek-v4-flash` respondeu.",
    "",
    "---",
    "",
    "*Resumo gerado em 18/08/2026 · US$ 0,004*",
    ""
  ].join("\n"));
  assert.ok(html.indexOf("<blockquote>Interpretação automática a partir de 312 takes decupados. " +
    "Pode conter erros — confira nas citações.</blockquote>") >= 0, "citação de bloco junta as linhas");
  assert.ok(html.indexOf("<strong>Bia</strong>") >= 0);
  assert.ok(html.indexOf("<em>bolo</em>") >= 0);
  assert.ok(html.indexOf("<ol><li>primeiro</li><li>segundo</li></ol>") >= 0);
  assert.ok(html.indexOf("<code>deepseek/deepseek-v4-flash</code>") >= 0);
  assert.ok(html.indexOf("<hr>") >= 0);
  assert.ok(html.indexOf("<em>Resumo gerado em 18/08/2026 · US$ 0,004</em>") >= 0,
    "o rodapé de proveniência sobrevive à renderização");
});

test("entrada vazia ou inválida não explode nem inventa conteúdo", function () {
  var R = modulo();
  assert.equal(R.mdParaHtml(""), "");
  assert.equal(R.mdParaHtml(null), "");
  assert.equal(R.mdParaHtml(undefined), "");
});

// ---------------------------------------------------------------- Fala 2.0 (F4)
// O motor (brain/resumo_evento_cli.py --fala-livro) cita as falas do livro como
// [Pessoa · 0:12](fala:<trechoId>). O painel transforma a citação em BOTÃO
// (como a take:) que abre o trecho na FALAS — e o id passa por uma régua: o que
// não é id de trecho vira texto puro, nunca atributo.

test("citação [rótulo](fala:<trechoId>) vira BOTÃO com o trechoId no data-trecho", function () {
  var R = modulo();
  var html = R.mdParaHtml("- «Bom dia a todos» [Pessoa 1 · 0:12](fala:a81f3c2e.e244d830.0)\n");
  assert.ok(html.indexOf('<button type="button" class="tkr-cit tkr-cit-fala" data-btn="fala" ' +
    'data-trecho="a81f3c2e.e244d830.0">Pessoa 1 · 0:12</button>') >= 0,
    "a fala é botão com crachá próprio (data-btn=fala) e o id inteiro do livro");
  assert.ok(html.indexOf("data-src") < 0, "fala não vira busca por arquivo da aba Takes");
  assert.ok(html.indexOf("<ul><li>") >= 0, "a linha continua sendo item de lista");
});

test("take: e fala: convivem na mesma linha, cada uma com o seu crachá", function () {
  var R = modulo();
  var html = R.mdParaHtml("- Abertura [C0001 · 18:42](take:C0001) [Pessoa 2 · 1:05](fala:b1.c2.3)\n");
  assert.ok(html.indexOf('data-btn="citacao" data-src="C0001"') >= 0);
  assert.ok(html.indexOf('data-btn="fala" data-trecho="b1.c2.3"') >= 0);
});

test("XSS: fala: com destino forjado vira texto — nada chega como atributo", function () {
  var R = modulo();
  var casos = [
    '[x](fala:a1" onclick="alert(1))',
    "[x](fala:javascript:alert(1))",
    "[x](fala:<img src=x onerror=alert(2)>)",
    "[x](fala:)",
    "[x](fala:a1 b2)"
  ];
  casos.forEach(function (md) {
    var html = R.mdParaHtml(md + "\n");
    assert.ok(html.indexOf("<button") < 0, "destino que não é id de trecho não vira botão: " + md);
    assert.ok(html.indexOf("onclick") < 0 && html.indexOf("onerror") < 0 && html.indexOf("<img") < 0,
      "e o destino nem aparece na saída: " + md);
  });
  var rotulo = R.mdParaHtml("[<img src=x onerror=alert(3)>](fala:a1.b2.0)\n");
  assert.ok(rotulo.indexOf("<img") < 0, "rótulo da citação continua escapado");
  assert.ok(rotulo.indexOf("&lt;img src=x onerror=alert(3)&gt;</button>") >= 0,
    "o rótulo perigoso aparece como TEXTO dentro do botão");
});

test("dividirMd: título · Visão geral · resto, e os «### Por pessoa/Por tema» só saem quando pedido", function () {
  var R = modulo();
  var md = [
    "# Resumo do evento",
    "",
    "## Visão geral",
    "",
    "Um encontro de exemplo.",
    "",
    "## O que aconteceu",
    "",
    "- abertura [C0001 · 0:10](take:C0001)",
    "",
    "## Falas relevantes",
    "",
    "Fala: do acervo «Exemplo» — 3 falas de 2 pessoas, com o texto já limpo pelo editor.",
    "",
    "### Por pessoa",
    "",
    "**Pessoa 1** · 2 falas · 0:20 de fala útil",
    "- «Bom dia» [Pessoa 1 · 0:12](fala:a1.b2.0)",
    "",
    "### Por tema",
    "",
    "**Chegada** — frase",
    "- «Bom dia» [Pessoa 1 · 0:12](fala:a1.b2.0)",
    "",
    "---",
    "",
    "*Resumo gerado por `x`*"
  ].join("\n");
  var p = R.dividirMd(md, { pessoa: true, tema: true });
  assert.ok(p.titulo.indexOf("# Resumo do evento") >= 0 && p.titulo.indexOf("Visão geral") < 0);
  assert.ok(p.visao.indexOf("## Visão geral") === 0 && p.visao.indexOf("O que aconteceu") < 0);
  assert.ok(p.resto.indexOf("## O que aconteceu") >= 0 && p.resto.indexOf("## Falas relevantes") >= 0);
  assert.ok(p.resto.indexOf("Fala: do acervo") >= 0, "a linha de origem do motor continua");
  assert.ok(p.resto.indexOf("Por pessoa") < 0 && p.resto.indexOf("Por tema") < 0 &&
    p.resto.indexOf("**Pessoa 1**") < 0 && p.resto.indexOf("fala:a1.b2.0") < 0,
    "as duas subseções saem quando o código monta os blocos no lugar delas");
  assert.ok(p.resto.indexOf("*Resumo gerado por") >= 0, "o rodapé depois do --- volta");

  var so = R.dividirMd(md, { pessoa: true });
  assert.ok(so.resto.indexOf("### Por tema") >= 0 && so.resto.indexOf("### Por pessoa") < 0,
    "sem bloco de temas, o «Por tema» do md fica (é ele que diz o que houve)");
  var nada = R.dividirMd(md, {});
  assert.equal([nada.titulo, nada.visao, nada.resto].join("\n"), md, "sem pedido, nada some");
});
