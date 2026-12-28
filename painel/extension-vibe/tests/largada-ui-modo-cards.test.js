"use strict";
// Fase 1 da Direção 1 (porta única de decupagem, 2026-08-16):
//  - "Decupar movimento"/"Decupar fala" viraram cards multi-selecionáveis
//    (o dono ama o padrão visual do .fx-big).
//  - terceira origem "Já está no projeto" no segmento "Começar por", habilitada
//    só quando VIBE.fluxoDecupagem.temOrigemBin() diz que a bin já está configurada.
//  - disparo com origem "projeto" delega para VIBE.fluxoDecupagem.dispararOrigemProjeto(tipo)
//    em vez de montar plano de cópia; só um modo por vez nessa origem (documentado).
// Unificação 16/ago/2026 (decisão do dono): os 4 itens do "O que fazer"
// (Backup, Gerar proxies, Decupar movimento, Decupar fala) usam o MESMO
// card-checkbox .fx-chk — os assertions de card/checkbox deste arquivo
// acompanham esse contrato (detalhes em largada-cards-checkbox.test.js).
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var V4 = path.join(__dirname, "..", "js", "v4");
var LARGADA = path.join(V4, "largada.js");
var LARGADA_UI = path.join(V4, "largada-ui.js");

// ---------------------------------------------------------------- DOM fake
// Mesma família do Elemento de custos-ui.test.js, com classList e as
// propriedades de formulário que largada-ui.js usa (checked/disabled/value/title).
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.checked = false; this.disabled = false; this.value = ""; this.title = "";
  this.type = ""; this.parentNode = null;
  var el = this;
  this.classList = {
    add: function (c) {
      var arr = el.className.split(/\s+/).filter(Boolean);
      if (arr.indexOf(c) < 0) { arr.push(c); el.className = arr.join(" "); }
    },
    remove: function (c) {
      el.className = el.className.split(/\s+/).filter(function (x) { return x && x !== c; }).join(" ");
    },
    contains: function (c) { return el.className.split(/\s+/).indexOf(c) >= 0; },
    toggle: function (c, force) {
      var ligar = force === undefined ? !this.contains(c) : !!force;
      if (ligar) { this.add(c); } else { this.remove(c); }
      return ligar;
    }
  };
}
Elemento.prototype.appendChild = function (filho) {
  filho.parentNode = this; this.children.push(filho); return filho;
};
Elemento.prototype.addEventListener = function (tipo, fn) { this.listeners[tipo] = fn; };
Elemento.prototype.setAttribute = function (nome, valor) { this.attributes[nome] = String(valor); };
Elemento.prototype.click = function () { if (this.listeners.click) { this.listeners.click(); } };
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (valor) { this._html = String(valor); this.children = []; }
});

function criarDocumento() {
  var head = new Elemento("head");
  return {
    head: head,
    createElement: function (tag) { return new Elemento(tag); },
    getElementById: function () { return null; }
  };
}

function acharTodasClasse(no, classe, achados) {
  achados = achados || [];
  if (String(no.className || "").split(/\s+/).indexOf(classe) >= 0) { achados.push(no); }
  for (var i = 0; i < (no.children || []).length; i++) { acharTodasClasse(no.children[i], classe, achados); }
  return achados;
}
function acharClasse(no, classe) { return acharTodasClasse(no, classe)[0] || null; }
function acharTag(no, tag, achados) {
  achados = achados || [];
  if (no.tagName === String(tag).toUpperCase()) { achados.push(no); }
  for (var i = 0; i < (no.children || []).length; i++) { acharTag(no.children[i], tag, achados); }
  return achados;
}
function textoDaArvore(no) {
  return String(no.textContent || "") + (no.children || []).map(textoDaArvore).join(" ");
}

function carregar(extrasVibe) {
  var documento = criarDocumento();
  function h(tag, cls, texto) {
    var e = documento.createElement(tag);
    if (cls) { e.className = cls; }
    if (texto != null) { e.textContent = String(texto).replace(/<[^>]*>/g, ""); }
    return e;
  }
  var chamadas = { toasts: [], dispararOrigemProjeto: [] };
  var VIBE = {
    env: { isMac: false },
    icons: { svg: function (nome) { return "<svg data-icon='" + nome + "'></svg>"; } },
    ui: {
      h: h,
      famClass: function (f) { return "fam-" + (f || "lar"); },
      toast: function (msg, tipo) { chamadas.toasts.push([msg, tipo]); },
      botao: function (label, opts) {
        opts = opts || {};
        var b = documento.createElement("button");
        b.className = "btn " + (opts.classe || "") + (opts.familia ? " fam-" + opts.familia : "") +
          (opts.cta ? " cta" : "");
        b.type = "button";
        var span = documento.createElement("span"); span.textContent = label;
        b.appendChild(span);
        if (opts.onClick) { b.addEventListener("click", opts.onClick); }
        b.querySelector = function (sel) {
          if (sel === "span") { return acharTag(b, "span")[0] || null; }
          return null;
        };
        return b;
      }
    },
    ponte: {
      corrente: {
        listarOrigem: function () { return Promise.resolve([]); },
        disparar: function () { return Promise.resolve(); },
        mostrarNaPasta: function () {},
        abrirArquivo: function () {}
      }
    },
    fluxoDecupagem: {
      temOrigemBin: function () { return false; },
      dispararOrigemProjeto: function (tipo) { chamadas.dispararOrigemProjeto.push(tipo); }
    }
  };
  Object.keys(extrasVibe || {}).forEach(function (k) { VIBE[k] = extrasVibe[k]; });
  var storage = {};
  var contexto = {
    window: { VIBE: VIBE }, document: documento, console: console,
    localStorage: {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
      setItem: function (k, v) { storage[k] = String(v); },
      removeItem: function (k) { delete storage[k]; }
    },
    Promise: Promise, JSON: JSON, Object: Object, Array: Array, Number: Number,
    String: String, Boolean: Boolean, Math: Math, Date: Date, Error: Error,
    RegExp: RegExp, isNaN: isNaN, parseInt: parseInt, parseFloat: parseFloat,
    setTimeout: setTimeout, clearTimeout: clearTimeout
  };
  contexto.window.window = contexto.window;
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(LARGADA, "utf8"), contexto, { filename: LARGADA });
  vm.runInContext(fs.readFileSync(LARGADA_UI, "utf8"), contexto, { filename: LARGADA_UI });
  return { VIBE: VIBE, documento: documento, chamadas: chamadas };
}

function contarCheckboxes(root) {
  return acharTag(root, "input").filter(function (i) { return i.type === "checkbox"; }).length;
}

// -------------------------------------------------------------------- testes

test("movimento e fala sao cards .fx-chk multi-selecionaveis — e nenhum item fica de fora do padrao", function () {
  var c = carregar();
  var host = c.documento.createElement("div");
  var form = c.VIBE.largadaUI.novoForm("pasta");
  c.VIBE.largadaUI.render(host, form, function () {});

  var cards = acharTodasClasse(host, "fx-chk");
  assert.equal(cards.length, 4, "os 4 itens do 'O que fazer' usam o mesmo card-checkbox");
  var texto = cards.map(textoDaArvore).join("|");
  assert.match(texto, /Decupar movimento/);
  assert.match(texto, /Decupar fala/);

  // Backup e Gerar proxies também viraram card — nenhum checkbox nativo sobra
  // (no modo pasta o Backup segue presente, só que desabilitado).
  assert.equal(contarCheckboxes(host), 0, "nenhum checkbox nativo no 'O que fazer'");
});

test("clicar no card alterna form.etapas.movimento/fala mantendo o contrato de dados()", function () {
  var c = carregar();
  var host = c.documento.createElement("div");
  var form = c.VIBE.largadaUI.novoForm("pasta");
  assert.equal(form.etapas.movimento, true);
  assert.equal(form.etapas.fala, false);
  c.VIBE.largadaUI.render(host, form, function () {});

  var cards = acharTodasClasse(host, "fx-chk");
  var cardMovimento = cards.filter(function (b) { return /Decupar movimento/.test(textoDaArvore(b)); })[0];
  var cardFala = cards.filter(function (b) { return /Decupar fala/.test(textoDaArvore(b)); })[0];
  assert.ok(cardMovimento && cardFala);
  assert.ok(cardMovimento.classList.contains("on"), "movimento começa marcado");
  assert.ok(!cardFala.classList.contains("on"), "fala começa desmarcada");

  cardMovimento.click();
  assert.equal(form.etapas.movimento, false, "clicar desmarca movimento");

  cardFala.click();
  assert.equal(form.etapas.fala, true, "clicar marca fala");
  // ambos continuam multi-selecionáveis de forma independente (não é rádio)
  assert.equal(form.etapas.movimento, false);
});

test("origem \"Já está no projeto\" some desabilitada com explicação quando não há bin configurada", function () {
  var c = carregar({ fluxoDecupagem: {
    temOrigemBin: function () { return false; },
    dispararOrigemProjeto: function () {}
  } });
  var host = c.documento.createElement("div");
  var form = c.VIBE.largadaUI.novoForm("cartao");
  c.VIBE.largadaUI.render(host, form, function () {});

  var botoesSeg = acharTodasClasse(host, "fx-segbtn");
  var projeto = botoesSeg.filter(function (b) { return /projeto/i.test(b.textContent); })[0];
  assert.ok(projeto, "opção \"Já está no projeto\" precisa aparecer no segmento, mesmo desabilitada");
  assert.equal(projeto.disabled, true, "sem bin configurada, a opção fica desabilitada, não some");

  var texto = textoDaArvore(host);
  assert.match(texto, /material/i, "precisa mostrar a orientação (etapa Material) — não pode sumir em silêncio");
});

test("origem \"projeto\" some habilitada quando a bin já está configurada e dispara via VIBE.fluxoDecupagem", function () {
  var c = carregar({ fluxoDecupagem: {
    temOrigemBin: function () { return true; },
    dispararOrigemProjeto: function (tipo) { c.chamadas.dispararOrigemProjeto.push(tipo); }
  } });
  var host = c.documento.createElement("div");
  var form = c.VIBE.largadaUI.novoForm("cartao");
  c.VIBE.largadaUI.render(host, form, function () {});

  var botoesSeg = acharTodasClasse(host, "fx-segbtn");
  var projeto = botoesSeg.filter(function (b) { return /projeto/i.test(b.textContent); })[0];
  assert.equal(projeto.disabled, false);
  projeto.click();

  // troca de modo => host é reconstruído; refaz as buscas
  var cards = acharTodasClasse(host, "fx-chk");
  var cardMovimento = cards.filter(function (b) { return /Decupar movimento/.test(textoDaArvore(b)); })[0];
  assert.ok(cardMovimento, "os cards de modo continuam existindo na origem projeto");

  // origem/destino/lista somem — não fazem sentido quando o material já está no projeto
  assert.doesNotMatch(textoDaArvore(host), /Escolher no /);
  assert.doesNotMatch(textoDaArvore(host), /Escolher destino/);

  var botaoDisparo = acharTag(host, "button").filter(function (b) {
    return acharTag(b, "span").some(function (s) { return /Come[cç]ar a decupar|Disparar/i.test(s.textContent); });
  })[0];
  assert.ok(botaoDisparo, "precisa existir um botão de disparo no modo projeto");
  botaoDisparo.click();
  assert.deepEqual(c.chamadas.dispararOrigemProjeto, ["movimento"],
    "disparo com origem projeto e só \"movimento\" marcado deve delegar para VIBE.fluxoDecupagem.dispararOrigemProjeto");
});

test("origem \"projeto\" exige exatamente um modo — os dois juntos bloqueiam com aviso claro em vez de gambiarra", function () {
  var c = carregar({ fluxoDecupagem: {
    temOrigemBin: function () { return true; },
    dispararOrigemProjeto: function (tipo) { c.chamadas.dispararOrigemProjeto.push(tipo); }
  } });
  var host = c.documento.createElement("div");
  var form = c.VIBE.largadaUI.novoForm("cartao");
  c.VIBE.largadaUI.render(host, form, function () {});
  acharTodasClasse(host, "fx-segbtn").filter(function (b) { return /projeto/i.test(b.textContent); })[0].click();

  var cards = acharTodasClasse(host, "fx-chk");
  var cardFala = cards.filter(function (b) { return /Decupar fala/.test(textoDaArvore(b)); })[0];
  cardFala.click();   // agora movimento (default) E fala estão marcados

  var botaoDisparo = acharTag(host, "button").filter(function (b) {
    return acharTag(b, "span").some(function (s) { return /Come[cç]ar a decupar|Disparar/i.test(s.textContent); });
  })[0];
  botaoDisparo.click();
  assert.deepEqual(c.chamadas.dispararOrigemProjeto, [],
    "com os dois modos marcados na origem projeto, não deve disparar nada — a UI tem que travar com aviso");
  assert.match(textoDaArvore(host), /s[oó] um modo/i);
});
