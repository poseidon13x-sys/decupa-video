"use strict";
/* FALAS 2.0 (25/09) — vícios no card (mockup v3 .tx + .v): o texto LIMPO da
   projeção com o que sai do corte riscado discreto (.tkf2-v + .vicio-<tipo>,
   title com o nome leigo do tipo), o marcador mantido pelo perfil só
   destacado (nunca riscado), o perfil da tela (falasIA.perfil) no texto, no
   editor do ⋯ e no «tirar vícios»; e os estilos que o CSS promete. Fixture
   sintética: brain/tests/fixtures/falas/manifesto_lote_v2.json. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var raiz = require("./_carregar-vibe.js");
var A = require("./_ambiente-falas.js");
var dom = A.dom;

var CSS = fs.readFileSync(path.join(raiz.RAIZ, "extension-vibe", "css", "v4.css"), "utf8");
function decls(seletor) {
  var re = new RegExp(seletor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\{([^}]*)\\}"), m = re.exec(CSS);
  return m ? m[1] : "";
}
function temClasse(no, nome) { return (" " + String(no.className) + " ").indexOf(" " + nome + " ") >= 0; }
function cardDe(amb, id) { return dom.tags(amb.host, "article").filter(function (c) { return c.getAttribute("data-trecho") === id; })[0] || null; }
function v2(perfil) {
  var arquivos = {};
  arquivos[A.MAN] = A.fixture("manifesto_lote_v2.json");
  var amb = A.ambiente({ comLote: false, arquivos: arquivos });
  if (perfil) { amb.VIBE.falasIA = { rodarCli: function () { return Promise.resolve({ ok: true }); }, perfil: function () { return perfil; } }; }
  amb.publicarLote();
  amb.t = amb.trechos();
  amb.montar();
  return amb;
}
function porSrcIn(amb, src, ini) { return amb.t.filter(function (t) { return t.src === src && Math.abs(t["in"] - ini) < 1e-6; })[0]; }
/* palavras do .tkf2-tx: [texto, classe, title] na ordem (texto solto = sem classe) */
function pedacos(card) {
  var tx = dom.classe(card, "tkf2-tx")[0];
  return tx.children.filter(function (n) { return String(n.textContent).replace(/\s+/g, "") !== ""; })
    .map(function (n) { return [n.textContent, n.tagName === "#TEXT" ? "" : n.className, n.title || ""]; });
}

test("texto limpo: o vício do motor aparece riscado (.tkf2-v .vicio-hesitacao, title leigo); o marcador fica, só destacado (.tkf2-marc)", function () {
  var amb = v2(), t0 = porSrcIn(amb, "C0101", 3.7), p = pedacos(cardDe(amb, t0.id));
  assert.deepEqual(p[0], ["Éé", "tkf2-v vicio-hesitacao", "hesitação · sai ao tirar os vícios (⋯)"]);
  var ne = p.filter(function (x) { return x[0] === "né?"; })[0];
  assert.deepEqual(ne, ["né?", "tkf2-marc", "marcador · fica no texto"], "marcador não nasce riscado");
  // o que não está riscado é exatamente o texto limpo da projeção
  var vivo = p.filter(function (x) { return x[1].indexOf("tkf2-v") < 0; }).map(function (x) { return x[0]; }).join(" ");
  assert.equal(vivo, t0.textoLimpo);
  assert.equal(dom.classe(cardDe(amb, t0.id), "fala-palavra").length, 0, "no card, texto — o editor por palavra é do ⋯");
});

test("a palavra riscada no editor (⋯) aparece riscada no texto limpo: «fica fora do corte»", function () {
  var amb = v2(), t3 = porSrcIn(amb, "C0102", 2.7);
  var i = t3.palavras.map(function (w) { return w.word; }).indexOf("sempre");
  assert.ok(i > 0);
  amb.L.decidir(t3.id, { palavrasFora: [{ i: i, word: "sempre", start: t3.palavras[i].start }] }); amb.L._flush(); amb.rodarTimers();
  var p = pedacos(cardDe(amb, t3.id)), s = p.filter(function (x) { return x[0] === "sempre"; })[0];
  assert.deepEqual(s, ["sempre", "tkf2-v cortada", "riscada · fica fora do corte"]);
  var tipo = p.filter(function (x) { return x[0] === "Tipo"; })[0];
  assert.equal(tipo[1], "tkf2-v vicio-hesitacao");
  assert.equal(p.filter(function (x) { return x[0] === "assim,"; })[0][1], "tkf2-marc");
});

test("perfil da tela (falasIA.perfil): o que o perfil corta aparece riscado; o ⋯ passa o perfil ao editor e ao «tirar vícios»", function () {
  var amb = v2("limpo"), F = amb.F, t5 = porSrcIn(amb, "LAPELA", 0.5);
  var p = pedacos(cardDe(amb, t5.id)), entao = p.filter(function (x) { return x[0] === "Então"; })[0];
  var corta = F.vicioNoPerfil(t5.palavras[0], "limpo", t5.perfilLimpeza);
  assert.equal(entao[1].indexOf("tkf2-v") >= 0, corta, "o texto segue o vicioNoPerfil do fala.js (sem regra própria)");
  assert.equal(p.filter(function (x) { return x[0] === "hum"; })[0][1], "tkf2-v vicio-hesitacao");
  // editor do ⋯: classes .vicio-<tipo> e .marcador do fala-editor com o mesmo perfil
  dom.classe(cardDe(amb, t5.id), "tkf2-mais")[0].click();
  var c = cardDe(amb, t5.id), ws = dom.classe(c, "fala-palavra");
  var hum = ws.filter(function (b) { return b.textContent === "hum"; })[0], entaoB = ws.filter(function (b) { return b.textContent === "Então"; })[0];
  assert.ok(temClasse(hum, "vicio") && temClasse(hum, "vicio-hesitacao"));
  assert.ok(temClasse(entaoB, "vicio-marcador") && temClasse(entaoB, "marcador"));
  assert.equal(temClasse(entaoB, "vicio"), corta, "o editor recebeu o perfil da tela");
  assert.ok(!temClasse(entaoB, "fora"), "marcador nunca nasce riscado no editor");
  // «tirar vícios» risca o que o perfil corta (hum sempre; Então se o perfil cortar)
  dom.botaoPorTexto(c, "tirar vícios").click(); amb.L._flush(); amb.rodarTimers();
  var fora = amb.fs._json(A.PASTA + "/falas/livro.json").decisoes.trechos[t5.id].palavrasFora.map(function (w) { return w.word; });
  assert.ok(fora.indexOf("hum") >= 0);
  assert.equal(fora.indexOf("Então") >= 0, corta);
  // sem perfil na tela (perfil do motor = natural), o marcador só é destacado
  var amb2 = v2(), p2 = pedacos(cardDe(amb2, porSrcIn(amb2, "LAPELA", 0.5).id));
  assert.equal(p2.filter(function (x) { return x[0] === "Então"; })[0][1], "tkf2-marc");
});

test("vícios de retake (repetição, palavra cortada) na versão escondida: a versão inline mostra o texto limpo, sem o vício", function () {
  var amb = v2(), v1 = porSrcIn(amb, "C0101", 13.7), v2m = porSrcIn(amb, "C0101", 21.7);
  dom.botaoPorTexto(cardDe(amb, v2m.id), "ver a outra").click();
  var linha = dom.classe(amb.host, "tkf2-var")[0];
  assert.equal(dom.classe(linha, "tkf2-var-fala")[0].textContent, v1.textoLimpo);
  assert.ok(v1.textoLimpo.indexOf("paci-") < 0, "a palavra cortada não vai pro texto limpo");
});

test("CSS: .tkf2-v riscado discreto; .fala-palavra.marcador só destaca (sem line-through); .vicio-<tipo> discreto; voz de fora em itálico", function () {
  assert.ok(/text-decoration:line-through/.test(decls(".tkf2 .tkf2-v")));
  assert.ok(/text-decoration-color:rgba\(var\(--k-rgb-ros\),\.55\)/.test(decls(".tkf2 .tkf2-v")));
  assert.ok(/border-bottom:1px dotted/.test(decls(".tkf2 .tkf2-marc")) && !/line-through/.test(decls(".tkf2 .tkf2-marc")));
  var marc = decls(".fala-palavra.marcador");
  assert.ok(/border-bottom:1px dotted/.test(marc) && !/line-through/.test(marc), marc);
  assert.ok(/font-style:italic/.test(decls(".fala-palavra.vicio-outra_voz")));
  assert.ok(CSS.indexOf(".fala-palavra.vicio.vicio-hesitacao") >= 0 && CSS.indexOf(".fala-palavra.fora.vicio-hesitacao") >= 0);
  assert.ok(/line-through/.test(decls(".fala-palavra.fora")), "o riscado do editor continua o de sempre");
});
