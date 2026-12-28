"use strict";
// Cutover F6 · fatia B1 — a barra final do painel.
// Decisão 28 do dono: «sem aba preparar e sem aba montar … quero que a aba
// takes, tudo tudo esteja aqui». A casca passa a ter três módulos planos
// (PRODUZIR | TAKES | LIVRE) mais o ⚙ do topo.
//
// Este arquivo é o gate de FORMA (o que existe e o que deixou de existir no
// nav.js). O gate de COMPORTAMENTO (barra pintada, rede de migração, topo
// verde) mora em brain/tests/test_nav_barra_e_migracao.py.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var NAV = path.join(__dirname, "..", "js", "v4", "nav.js");
var fonte = fs.readFileSync(NAV, "utf8");

function registro(nome) {
  var m = fonte.match(new RegExp("var\\s+" + nome + "\\s*=\\s*\\[([\\s\\S]*?)\\n\\s*\\];"));
  assert.ok(m, "registro " + nome + " não encontrado em nav.js");
  return m[1];
}

function itens(nome) {
  var corpo = registro(nome);
  var achados = [];
  var re = /\{\s*id:\s*"([^"]+)",\s*nome:\s*"([^"]+)"/g;
  var m = re.exec(corpo);
  while (m) { achados.push([m[1], m[2]]); m = re.exec(corpo); }
  return achados;
}

test("MODULOS é exatamente [produzir, takes, livre], nesta ordem", function () {
  assert.deepEqual(itens("MODULOS"), [
    ["produzir", "Produzir"],
    ["takes", "Takes"],
    ["livre", "Livre"]
  ]);
});

test("«config» é o ⚙ do topo, não um módulo da barra", function () {
  var modulos = registro("MODULOS");
  assert.ok(modulos.indexOf("config") < 0, "o ⚙ não entra no registro dos módulos");
  var shell = fonte.slice(fonte.indexOf("function montarShell"),
    fonte.indexOf("function marcarModulo"));
  assert.ok(shell.indexOf('ui.h("button", "gear"') >= 0, "a engrenagem nasce no topbar");
  assert.ok(shell.indexOf('irAba("config")') >= 0, "e o clique dela é a rota config");
  assert.ok(shell.indexOf("top.appendChild(gear)") >= 0, "a engrenagem mora na topbar");
});

test("o roteador só conhece produzir | takes | livre | config", function () {
  var roteador = fonte.slice(fonte.indexOf("function renderAbaResolvida"),
    fonte.indexOf("// ---------- módulos planos"));
  assert.ok(roteador.indexOf('aba === "preparar"') < 0, "a rota preparar morreu");
  assert.ok(roteador.indexOf('aba === "montar"') < 0, "a rota montar morreu");
  ["produzir", "takes", "livre", "config"].forEach(function (id) {
    assert.ok(roteador.indexOf('aba === "' + id + '"') >= 0, "falta a rota " + id);
  });
});

test("as superfícies mortas saíram do nav.js de vez", function () {
  [
    "function renderPreparar",
    "function renderMontar",
    "function escolherCategoriaLegada",
    "SUBABAS_MONTAR",
    "montar-subabas",
    "function sincronizarAbaProduzir"
  ].forEach(function (morto) {
    assert.ok(fonte.indexOf(morto) < 0, "ainda vivo no nav.js: " + morto);
  });
});

test("o que continua vivo continua vivo (nada de órfão silencioso)", function () {
  [
    // o motor legado das estações segue de pé: montar/refinar rodam como
    // SERVIÇO INVISÍVEL (produzir-musica.js hospeda VIBE.estacoes.montar num
    // host display:none) e finalizar segue com superfície na Livre.
    "var ESTACOES = [",
    "var ESTACAO_TXT = {",
    "function renderEstacaoLegada",
    "function renderTakes",
    "function renderLivre",
    "function renderConfig",
    "function renderProduzir",
    // 4 dos 9 call-sites de fluxo.js são `if (VIBE.nav.irMontarFala) {…}` SEM
    // else: apagar aqui viraria botão morto silencioso. B2 reaponta.
    "function irMontarFala",
    "function ligarAtualizacaoDeContexto",
    "function normalizarModulo"
  ].forEach(function (vivo) {
    assert.ok(fonte.indexOf(vivo) >= 0, "sumiu do nav.js: " + vivo);
  });
  assert.ok(fonte.indexOf("// ---------- módulos planos ----------") >= 0,
    "o comentário-âncora dos módulos planos é fatiado por outros testes");
});

test("as 5 estações continuam declaradas (o registro do motor não é podado)", function () {
  var ids = itens("ESTACOES").map(function (par) { return par[0]; });
  assert.deepEqual(ids, ["comecar", "decupar", "montar", "refinar", "finalizar"]);
});

test("a barra é repintada por atacado, sem cirurgia de DOM", function () {
  assert.ok(fonte.indexOf("function pintarModulos") >= 0, "a barra tem um pintor único");
  var pintor = fonte.slice(fonte.indexOf("function pintarModulos"));
  pintor = pintor.slice(0, pintor.indexOf("\n  function "));
  assert.ok(pintor.indexOf('_tabs.innerHTML = ""') >= 0, "repinta limpando o host");
  assert.ok(pintor.indexOf("appendChild") >= 0, "e reanexando os botões");
  // os fake-DOMs dos harnesses (test_nav_regressao.py, test_view_lifecycle_js.py,
  // test_nav_barra_e_migracao.py) não implementam removeChild/insertBefore:
  // cirurgia de DOM na barra quebraria os três de uma vez.
  assert.ok(pintor.indexOf("removeChild") < 0, "nada de removeChild na barra");
  assert.ok(pintor.indexOf("insertBefore") < 0, "nada de insertBefore na barra");
});

test("o painel segue ES5 estrito", function () {
  ["=>", "const ", "let ", "async ", "await ", "class ", "`",
    "Object.assign", "Array.from"].forEach(function (proibido) {
    assert.ok(fonte.indexOf(proibido) < 0, "ES5 estrito: nav.js achou " + JSON.stringify(proibido));
  });
});
