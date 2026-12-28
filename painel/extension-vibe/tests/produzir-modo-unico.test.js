"use strict";
// WP5a — «Produzir = só a Fila» (decisão do dono, 25/08/2026).
//
// O «✍ Manual» era o segundo modo da aba: 8 etapas em acordeão, cada uma com o
// corpo real de um módulo. Ele saiu porque o trabalho se mudou — música, ideia,
// resumo e fala viraram CARDS HOSPEDADOS nos grupos da aba Livre, sobre a pool
// do topo. O que este arquivo guarda é a consequência de tirar um modo:
//
//   1) MODOS tem UM item, e trocarModo vira normalizador (nada de estado
//      apontando pra um modo que não tem tela);
//   2) o interruptor não nasce — host vazio, sem «em obra», sem role de
//      tablist (superfície morta é pior que superfície ausente);
//   3) projeto antigo com `produzir.modo: "manual"` gravado na memória é
//      normalizado na LEITURA — e a normalização não ZERA o modo da sessão;
//   4) ETAPAS e ESTADOS continuam declarados, e abrirEtapa continua vivo: a
//      Fila lê situacao/travaDe por etapa e a âncora [data-etapa] continua
//      sendo o alvo dos atalhos.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");

// ---------------------------------------------------------------- DOM fake
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.type = ""; this.id = "";
  this.parentNode = null;
}
Elemento.prototype.appendChild = function (f) { f.parentNode = this; this.children.push(f); return f; };
Elemento.prototype.addEventListener = function (t, fn) { this.listeners[t] = fn; };
Elemento.prototype.setAttribute = function (n, v) { this.attributes[n] = String(v); };
Elemento.prototype.getAttribute = function (n) {
  return Object.prototype.hasOwnProperty.call(this.attributes, n) ? this.attributes[n] : null;
};
Elemento.prototype.click = function () { if (this.listeners.click) { this.listeners.click(); } };
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});

function criarDocumento() {
  var head = new Elemento("head");
  return {
    head: head, body: new Elemento("body"),
    createElement: function (t) { return new Elemento(t); },
    getElementById: function (id) {
      var achado = null;
      (function varrer(no) {
        if (no.id === id) { achado = no; }
        (no.children || []).forEach(varrer);
      })(head);
      return achado;
    },
    querySelector: function () { return null; }
  };
}
function todos(no, achados) {
  achados = achados || [];
  (no.children || []).forEach(function (f) { achados.push(f); todos(f, achados); });
  return achados;
}
function porClasse(no, classe) {
  return todos(no).filter(function (e) {
    return String(e.className || "").split(/\s+/).indexOf(classe) >= 0;
  });
}
function texto(no) {
  return String(no.textContent || "") + (no.children || []).map(texto).join(" ") +
    " " + String(no._html || "");
}
function limpo(no) { return texto(no).replace(/\s+/g, " ").trim(); }

// ---------------------------------------------------------------- ambiente
var CTX = { sequenceID: "seq-1", nome: "CLIENTE PILULA 03", fps: 30 };

function ambiente(opts) {
  opts = opts || {};
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(["produzir.js", "produzir-ui.js"], { document: doc });
  amb.doc = doc;
  amb.VIBE.ponte = {
    lerMemoria: function () { return { devProduzir: true }; },
    salvarMemoria: function () {}
  };
  amb.VIBE.ui = { toast: function () {} };
  // a MESMA leitura de disco que o painel faz: a flag de dev e, agora, a
  // chave `produzir.modo` que um projeto de antes do WP5a pode carregar
  amb.VIBE.projectStore = {
    alvoMontagemAtual: function () { return null; },
    lerProjeto: function () {
      var p = { devProduzir: true, hostBindings: { sequences: {}, editingTarget: null } };
      if (opts.memoriaProduzir) { p.produzir = opts.memoriaProduzir; }
      return p;
    }
  };
  amb.VIBE.sequenceContext = {
    fotografar: function () { return Promise.resolve(CTX); },
    resolverAcao: function () { return Promise.resolve(CTX); },
    assinar: function (fn) { amb.avisar = fn; }
  };
  amb.VIBE.estado = { patch: function () {} };
  return amb;
}
function pintar(opts) {
  var amb = ambiente(opts);
  var host = new Elemento("div");
  amb.desmontar = amb.VIBE.produzirUi.render(host, { irAba: function () {} });
  amb.host = host;
  return amb;
}

// ================================================================ 1) o registro
test("MODOS tem um item só, e ele é a Fila", function () {
  var amb = ambiente();
  var modos = amb.VIBE.produzir.MODOS;
  assert.equal(modos.length, 1, "o «✍ Manual» saiu do registro (WP5a)");
  assert.equal(String(modos[0].id), "fila");
  assert.equal(amb.VIBE.produzir.dados().modo, "fila", "e a linha nasce nele");
});

test("trocarModo normaliza qualquer valor pro único modo que existe", function () {
  var amb = ambiente();
  ["manual", "", "lixo-de-disco", null, undefined].forEach(function (pedido) {
    assert.equal(amb.VIBE.produzir.trocarModo(pedido), "fila",
      "«" + String(pedido) + "» não pode virar um modo sem tela");
    assert.equal(amb.VIBE.produzir.dados().modo, "fila");
  });
});

test("normalizar não é ZERAR: modo que EXISTE em MODOS atravessa", function () {
  var amb = ambiente();
  raiz.manualDeTeste(amb.VIBE);          // ambiente de teste: um 2º modo declarado
  assert.equal(amb.VIBE.produzir.trocarModo("manual"), "manual",
    "trocarModo confere o REGISTRO — não tem uma lista de nomes própria");
  assert.equal(amb.VIBE.produzir.trocarModo("fila"), "fila");
});

// ================================================================ 2) a tela
test("com um modo só o interruptor não nasce: host vazio, sem «em obra»", function () {
  var amb = pintar();
  var interruptor = porClasse(amb.host, "pz-switch")[0];
  assert.ok(interruptor, "o lugar do interruptor continua no topo (decisão 18)");
  assert.equal(interruptor.children.length, 0, "e nasce VAZIO");
  assert.equal(limpo(interruptor), "",
    "nem o rótulo do modo nem o «em obra» ficam pendurados na faixa");
  assert.equal(interruptor.getAttribute("role"), "",
    "sem escolha não há tablist: leitor de tela não anuncia o que não existe");
  assert.equal(interruptor.getAttribute("aria-label"), "");
  assert.ok(limpo(amb.host).indexOf("Manual") < 0,
    "nenhum resto do modo que saiu sobra na tela");
});

test("o CSS some com a faixa vazia (.pz-switch:empty)", function () {
  pintar();
  // a folha é injetada uma vez, num <style id="pz-css"> dentro do <head>
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(["produzir.js", "produzir-ui.js"], { document: doc });
  amb.VIBE.ponte = { lerMemoria: function () { return { devProduzir: true }; } };
  amb.VIBE.estado = { patch: function () {} };
  amb.VIBE.produzirUi.render(new Elemento("div"), {});
  var folha = doc.getElementById("pz-css");
  assert.ok(folha, "a folha da aba é injetada");
  assert.ok(String(folha.textContent).indexOf(".pz-switch:empty{display:none;}") >= 0,
    "host vazio não pode roubar o gap do topo nem deixar faixa em branco");
});

test("com DOIS modos declarados o interruptor volta inteiro (a regra é o registro)",
  function () {
    var amb = ambiente();
    raiz.manualDeTeste(amb.VIBE);
    var host = new Elemento("div");
    amb.VIBE.produzirUi.render(host, {});
    var interruptor = porClasse(host, "pz-switch")[0];
    assert.equal(interruptor.children.length, 2,
      "pintarSwitch itera MODOS — ele não sabe o nome de nenhum modo");
    assert.equal(interruptor.getAttribute("role"), "tablist");
  });

// ================================================================ 3) a memória
test("projeto antigo com produzir.modo «manual» é normalizado NA LEITURA",
  async function () {
    var amb = ambiente({ memoriaProduzir: { modo: "manual" } });
    await amb.VIBE.produzir.lerSequencia("teste");
    assert.equal(amb.VIBE.produzir.dados().modo, "fila",
      "a linha não pode nascer apontando pro modo que não tem tela");
  });

test("a normalização não zera o modo da sessão quando a memória cala",
  async function () {
    var amb = ambiente();                 // nenhuma chave `produzir` no projeto
    raiz.manualDeTeste(amb.VIBE);
    amb.VIBE.produzir.trocarModo("manual");
    await amb.VIBE.produzir.lerSequencia("teste");
    assert.equal(amb.VIBE.produzir.dados().modo, "manual",
      "sem chave salva, a leitura NORMALIZA — não redefine o que a sessão escolheu");
  });

test("o aviso do barramento também normaliza (o caminho sem gesto nenhum)",
  function () {
    var amb = ambiente({ memoriaProduzir: { modo: "manual" } });
    // a porta pública por onde o sequence-context avisa a linha — é o caminho
    // que roda sozinho, sem clique nenhum do editor
    amb.VIBE.produzir.noticiaDeSequencia({ tipo: "contexto", contexto: CTX });
    assert.equal(amb.VIBE.produzir.dados().modo, "fila");
  });

// ================================================================ 4) o que FICA
test("ETAPAS, ESTADOS e abrirEtapa sobrevivem ao fim do Manual", function () {
  var amb = ambiente();
  var linha = amb.VIBE.produzir;
  assert.equal(linha.ETAPAS.length, 8, "a Fila lê situacao/travaDe por etapa");
  assert.equal(linha.ESTADOS.length, 6);
  assert.ok(linha.etapaPorId("decup"), "o registro continua sendo a régua dos ids");
  // abrirEtapa continua sendo o toggle de sempre — é dele que a âncora
  // [data-etapa] e os atalhos de fora dependem
  assert.equal(linha.abrirEtapa("musica"), "musica");
  assert.equal(linha.abrirEtapa("musica"), "", "e continua sendo toggle");
  assert.equal(linha.dados().modo, "fila", "abrir etapa nunca mexe no modo (R13)");
});
