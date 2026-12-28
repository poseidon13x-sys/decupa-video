"use strict";
// Bug R6-04, segunda metade: confirmar "Criar acervo com a seleção" recusava com
// "O projeto mudou enquanto o nome estava aberto. Nada foi criado." e o modal
// NUNCA fechava — com o MESMO projeto aberto o tempo todo. O gate comparava a
// IDENTIDADE DA VIEW (`V !== contexto.view`), e a aba Takes se re-renderiza por
// motivos rotineiros — inclusive pelo próprio sucesso deste fluxo, que chama
// VIBE.views.takes() no fim. Resultado ao vivo no Premiere: o segundo modal da
// pilha virava beco sem saída (.work/correcoes-bateria/fix-acervo/09-red-5-modal-preso.png).
//
// Regra que estes testes protegem:
//   - a aba ter se re-renderizado NÃO bloqueia a criação do acervo derivado;
//   - só o PROJETO mudar bloqueia;
//   - em qualquer um dos casos o modal FECHA (overlay nunca fica órfão) e o
//     editor recebe a resposta por toast.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var TAKES = path.join(__dirname, "..", "js", "v4", "takes.js");

var REFS = [
  { eventoIdOrigem: "evt-a", orig: "F:/CARD1/C0001.MOV", inFrame: 30,
    manifestoOrigem: "F:/P/_decupar/x/A_manifest.json" },
  { eventoIdOrigem: "evt-a", orig: "F:/CARD1/C0002.MOV", inFrame: 120,
    manifestoOrigem: "F:/P/_decupar/x/A_manifest.json" }
];

function elementoFake(tag) {
  return { tagName: String(tag || "div").toUpperCase(), value: "", type: "", className: "",
    placeholder: "", textContent: "", children: [],
    appendChild: function (f) { this.children.push(f); return f; },
    addEventListener: function () {}, setAttribute: function () {},
    querySelector: function () { return null; }, querySelectorAll: function () { return []; },
    classList: { add: function () {}, remove: function () {}, toggle: function () {} },
    style: {} };
}

function montar(opcoes) {
  opcoes = opcoes || {};
  var registro = { modais: [], toasts: [], python: [], rerender: [], escritos: [] };
  var projetoAberto = opcoes.projetoAberto || { id: "proj-1", path: "F:/P/testes.prproj" };

  var ui = {
    h: function (tag, cls, txt) { var e = elementoFake(tag); e.className = cls || ""; e.textContent = txt || ""; return e; },
    modal: function (opts) { registro.modais.push(opts); return { el: {}, fechar: function () { return true; }, escolher: function () { return true; } }; },
    toast: function (msg, tipo) { registro.toasts.push({ msg: String(msg), tipo: tipo || "ok" }); },
    botao: function () { return elementoFake("button"); },
    ajudaBtn: function () { return elementoFake("button"); },
    perguntarAcervoExistente: function () { return Promise.resolve(null); }
  };
  var ponte = {
    disponivel: function () { return true; },
    projetoAtual: function () { return projetoAberto; },
    lerMemoria: function () { return { acervos: {} }; },
    rodarPython: function (script, args) {
      registro.python.push({ script: script, args: args });
      return Promise.resolve({ resumo: { acervo: { nome: "novo", referencias: REFS.length } } });
    }
  };
  var janela = { VIBE: {
    views: { takes: function (container, ctx) { registro.rerender.push({ container: container, ctx: ctx }); } },
    ui: ui, icons: { svg: function () { return ""; }, el: function () { return elementoFake("span"); } },
    estado: { dados: function () { return {}; }, patch: function () {}, acao: function () {},
      projetoAtual: function () { return projetoAberto.id; }, assinarProjeto: function () {} },
    env: { isCEP: true, join: function (a, b) { return a + "/" + b; },
      fs: { writeFileSync: function (caminho, dados) { registro.escritos.push(caminho); registro.pedidoEscrito = dados; },
        unlinkSync: function () {}, readFileSync: function () { return "{}"; } } },
    config: { BRAIN: "J:/BRAIN" },
    ponte: ponte,
    eventos: { assinar: function () {}, emitir: function () {} }
  } };
  janela.window = janela;
  var documento = { getElementById: function () { return null; }, createElement: elementoFake,
    createTextNode: function () { return elementoFake("span"); },
    head: { appendChild: function () {} }, body: { appendChild: function () {} },
    addEventListener: function () {}, removeEventListener: function () {},
    querySelector: function () { return null; }, querySelectorAll: function () { return []; } };
  janela.document = documento;
  var contexto = {
    window: janela, document: documento, console: console, Promise: Promise, JSON: JSON,
    Object: Object, Array: Array, Number: Number, String: String, Boolean: Boolean,
    Math: Math, Date: Date, Error: Error, RegExp: RegExp, isFinite: isFinite, isNaN: isNaN,
    parseInt: parseInt, parseFloat: parseFloat, encodeURI: encodeURI,
    setTimeout: setTimeout, clearTimeout: clearTimeout,
    localStorage: { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} }
  };
  contexto.global = contexto;
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(TAKES, "utf8"), contexto, { filename: TAKES });
  registro.VIBE = janela.VIBE;
  registro.trocarProjetoAberto = function (novo) { projetoAberto = novo; };
  return registro;
}

// contexto que o botão da aba guarda quando abre o modal: a aba que o editor
// estava vendo. Depois disso ela pode ser re-renderizada à vontade.
function contextoDaAba(opts) {
  opts = opts || {};
  return {
    pasta: opts.pasta || "F:/P/_decupar/x",
    view: { _projetoIdLido: opts.projetoId || "proj-1", _container: { conteiner: true }, _ctx: { ctx: true } },
    geracao: 7
  };
}

function fluxo(h) {
  var api = h.VIBE.takesDebug && h.VIBE.takesDebug.acervoSelecao;
  assert.ok(api && api.pedirNome, "takes.js precisa expor o fluxo do acervo da seleção pro contrato de teste");
  return api;
}

test("acervo da seleção: a aba re-renderizada (mesmo projeto) NÃO bloqueia a criação", function () {
  var h = montar();
  var ctx = contextoDaAba();

  fluxo(h).pedirNome(REFS, "", ctx);
  var opts = h.modais[h.modais.length - 1];
  assert.ok(opts, "o modal de nome tem que abrir");
  opts.corpoEl.value = "SELECAO DA TIMELINE";

  // é exatamente o que acontece na vida real: a aba Takes se re-renderizou
  // (outro acervo criado, decupagem atualizada, o próprio fim deste fluxo).
  // O projeto continua o mesmo — logo, confirmar tem que funcionar.
  assert.equal(opts.validarOk(), true,
    "o modal recusou e ficou preso na tela só porque a aba se re-renderizou");
});

test("acervo da seleção: confirmar manda as referências marcadas pro brain (acervo derivado)", function () {
  var h = montar();
  var ctx = contextoDaAba();
  fluxo(h).pedirNome(REFS, "", ctx);
  var opts = h.modais[h.modais.length - 1];
  opts.corpoEl.value = "SELECAO DA TIMELINE";
  opts.validarOk();

  opts.aoOk();

  assert.equal(h.python.length, 1, "nada foi enviado pro brain — o acervo não seria criado");
  var chamada = h.python[0];
  assert.match(String(chamada.script), /assunto_imagem_p3_cli\.py$/);
  assert.equal(chamada.args[0], "criar-selecao");
  var pedido = JSON.parse(h.pedidoEscrito || "{}");
  assert.equal(pedido.nome, "SELECAO DA TIMELINE");
  assert.equal(pedido.modo, "refazer");
  assert.deepEqual(pedido.referencias, REFS,
    "as referências dos takes marcados (com o manifesto de origem, que carrega as tags) têm que ir inteiras");
});

test("acervo da seleção: o nome vazio continua barrando (recusa legítima, o editor conserta ali)", function () {
  var h = montar();
  fluxo(h).pedirNome(REFS, "", contextoDaAba());
  var opts = h.modais[h.modais.length - 1];
  opts.corpoEl.value = "   ";

  assert.equal(opts.validarOk(), false, "nome em branco tem que barrar");
  assert.equal(h.toasts[h.toasts.length - 1].tipo, "erro");
});

test("acervo da seleção: com OUTRO projeto aberto o modal FECHA e avisa, em vez de travar", function () {
  var h = montar();
  var ctx = contextoDaAba({ projetoId: "proj-1" });
  fluxo(h).pedirNome(REFS, "", ctx);
  var opts = h.modais[h.modais.length - 1];
  opts.corpoEl.value = "SELECAO DA TIMELINE";

  h.trocarProjetoAberto({ id: "proj-2", path: "F:/OUTRO/outro.prproj" });

  assert.equal(opts.validarOk(), true,
    "o modal precisa FECHAR: preso na tela ele vira overlay órfão e a tela escurece a cada tentativa");
  opts.aoOk();
  assert.equal(h.python.length, 0, "nada pode ser criado no projeto errado");
  var ultimo = h.toasts[h.toasts.length - 1];
  assert.equal(ultimo.tipo, "erro");
  assert.match(ultimo.msg, /projeto mudou/i, "o editor tem que ler o motivo");
});

test("acervo da seleção: o aviso de sucesso conta os takes e não inventa 'projeto anterior'", function () {
  var h = montar();
  var ctx = contextoDaAba();
  var api = fluxo(h);

  return api.executar("SELECAO DA TIMELINE", "refazer", REFS, ctx).then(function () {
    var ok = h.toasts.filter(function (t) { return t.tipo === "ok"; });
    assert.equal(ok.length, 1);
    assert.match(ok[0].msg, /criado com 2 takes/,
      "o aviso tem que dizer quantos takes entraram: " + ok[0].msg);
    assert.doesNotMatch(ok[0].msg, /projeto anterior/,
      "o projeto é o mesmo (só a view mudou) — não pode dizer que o acervo caiu no projeto anterior");
    // a aba não está montada neste harness: o refresh mira em quem está NA TELA,
    // então aqui não pode ressuscitar a view velha que abriu o modal. Que a lista
    // realmente se atualiza está provado ao vivo no Premiere
    // (.work/correcoes-bateria/fix-acervo/1x-verde-*.png).
    assert.equal(h.rerender.length, 0, "não pode remontar uma aba que não está na tela");
  });
});

test("acervo da seleção: o pedido vai pra pasta do projeto que abriu o modal, não da view atual", function () {
  var h = montar();
  var ctx = contextoDaAba({ pasta: "F:/P/_decupar/pasta-do-contexto" });

  return fluxo(h).executar("SELECAO", "refazer", REFS, ctx).then(function () {
    assert.equal(h.escritos.length, 1);
    assert.match(String(h.escritos[0]), /^F:\/P\/_decupar\/pasta-do-contexto\//,
      "o arquivo de pedido saiu em " + h.escritos[0]);
    assert.equal(JSON.parse(h.pedidoEscrito).pastaProjeto, "F:/P/_decupar/pasta-do-contexto");
  });
});
