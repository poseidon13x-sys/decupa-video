"use strict";
// fluxo.js — a grade da música não é truncada pelos markers do editor e a
// assinatura da trilha tem UM formato (WP2, gravação de 25/08).
//
// Carrega o fluxo.js real num vm com os stubs mínimos (padrão de
// brain/tests/test_f9d_diretor_markers.py) e prova as duas funções puras que
// o WP2 introduziu: fimBaseDaRegiao (fronteira = próxima grade de MÚSICA) e
// marcaHostNormalizada (JSON cru do Som ≡ assinatura «a|b;c» do fluxo).
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var V4 = path.join(__dirname, "..", "js", "v4");

function carregarFluxo() {
  var VIBE = { estacoes: {}, views: {}, config: { PROJECT: "C:/repo" }, ui: {}, icons: {},
    estado: {}, fila: {}, proxyVigia: {}, briefing: {}, env: {},
    previaDiretor: { estimativaCortes: function (d, c) { return Math.max(1, Math.round(Number(d) * Number(c) / 60)); } },
    ponte: { CANCELADO: {} } };
  var janela = { VIBE: VIBE };
  janela.window = janela;
  var contexto = { window: janela, VIBE: VIBE, document: {}, console: console, Promise: Promise,
    JSON: JSON, Object: Object, Array: Array, Number: Number, String: String, Boolean: Boolean,
    Math: Math, Date: Date, RegExp: RegExp, Error: Error, isFinite: isFinite, isNaN: isNaN,
    parseInt: parseInt, parseFloat: parseFloat,
    setTimeout: function () { return 0; }, clearTimeout: function () {},
    setInterval: function () { return 0; }, clearInterval: function () {} };
  vm.createContext(contexto);
  var arquivo = path.join(V4, "fluxo.js");
  vm.runInContext(fs.readFileSync(arquivo, "utf8"), contexto, { filename: arquivo });
  return VIBE;
}

test("fronteira da grade de música = próxima grade de MÚSICA; grade de markers nunca é fronteira", function () {
  var VIBE = carregarFluxo();
  var f = VIBE.fluxoGrade.fimBaseDaRegiao;
  var musica = { id: "c1", bpm: 122, primeiraBatida: 0 };
  var markers = { id: "c2", tipoGrade: "markers", cutTimes: [0.709, 1.5, 3, 4], bpm: null, primeiraBatida: 0.709 };
  var musica2 = { id: "c4", bpm: 100, primeiraBatida: 30 };
  // o caso da gravação: música + markers do editor na mesma sequência
  assert.equal(f([musica, markers], 0, 300), 300, "sem outra música, a fronteira é o horizonte (0 + 300)");
  // com outra música depois dos markers, a fronteira é ela
  assert.equal(f([musica, markers, musica2], 0, 300), 30);
  // a última grade vai até o horizonte
  assert.equal(f([musica, markers, musica2], 2, 300), 330);
  // duas músicas sem markers: comportamento de sempre
  assert.equal(f([musica, musica2], 0, 300), 30);
});

test("marcaHostNormalizada iguala o JSON cru (Som pré-WP2) à assinatura do fluxo", function () {
  var VIBE = carregarFluxo();
  var clipes = [
    { track: 1, path: "C:/Users/editor/Downloads/The Weeknd.mp3", startSeq: 0, endSeq: 19.18, sourceIn: 24.33, sourceOut: 43.51 },
    { track: 0, path: "C:/x/ambiente.wav", startSeq: 5, endSeq: 9, sourceIn: 0, sourceOut: 4, desabilitado: true }
  ];
  var assinatura = VIBE.fluxoTrilha.marcaDaTrilhaHost({ clipes: clipes });
  assert.ok(assinatura.indexOf(";") > 0 && assinatura.indexOf("|") > 0, assinatura);
  assert.equal(VIBE.fluxoTrilha.marcaHostNormalizada(JSON.stringify(clipes)), assinatura,
    "o formato antigo do Som vira a mesma assinatura — o aviso «a trilha mudou» só liga quando mudou");
  assert.equal(VIBE.fluxoTrilha.marcaHostNormalizada(assinatura), assinatura, "o formato novo passa intacto");
  assert.equal(VIBE.fluxoTrilha.marcaHostNormalizada("[lixo"), "[lixo", "JSON quebrado não explode");
});

test("os gestos novos existem no motor da grade", function () {
  var VIBE = carregarFluxo();
  assert.equal(typeof VIBE.fluxoGrade.recolocarGrade, "function");
  assert.equal(typeof VIBE.fluxoGrade.marcarGuiasForaDaRegua, "function");
  assert.equal(VIBE.fluxoGrade.marcarGuiasForaDaRegua("seq"), false, "sem estação montada não inventa nada");
});

// ================================================================ wp5e
// Decisão do dono (26/08): o modal «Grade na batida» NUNCA planta — nem
// quando as guias JÁ estão na régua. Isso SOBRESCREVE a decisão do WP2
// («modo manter replanta quem já tem guias pra ficar em sincronia»): a
// sincronia depois de re-analisar passa a ser um gesto explícito
// («recolocar as guias»), e pra o card saber que ela está pendente o
// plantio carimba a ASSINATURA da grade que virou guia na régua.
test("wp5e: assinaturaGrade é o que define as guias — BPM, 1ª batida, passo e até onde", function () {
  var VIBE = carregarFluxo();
  var f = VIBE.fluxoGrade.assinaturaGrade;
  assert.equal(typeof f, "function", "fluxo.js precisa expor assinaturaGrade (uma verdade só)");
  var base = { id: "c1", bpm: 122, primeiraBatida: 24.332, passo: 1,
    duracaoModo: "musica", duracaoValor: 0, musica: { drops: [] } };
  function com(patch) {
    var c = JSON.parse(JSON.stringify(base)), k;
    for (k in patch) { if (patch.hasOwnProperty(k)) { c[k] = patch[k]; } }
    return c;
  }
  assert.equal(f(base), f(com({})), "mesma grade, mesma assinatura");
  assert.notEqual(f(base), f(com({ bpm: 128 })), "trocar o BPM muda as guias");
  assert.notEqual(f(base), f(com({ primeiraBatida: 30 })), "mover a 1ª batida muda as guias");
  assert.notEqual(f(base), f(com({ passo: 2 })), "mudar o passo muda as guias");
  assert.notEqual(f(base), f(com({ duracaoModo: "digitada", duracaoValor: 40 })),
    "mudar o «até onde» muda as guias");
  // o drop NÃO é guia: marcar um drop não pode acender «as guias mudaram»
  assert.equal(f(base), f(com({ musica: { drops: [72.4] } })),
    "drop não entra na assinatura — marcar drop não invalida a régua");
});
