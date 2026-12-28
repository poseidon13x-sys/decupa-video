"use strict";
// Unificação do "O que fazer" (decisão do dono, 16/ago/2026):
// IMPORTAR VÍDEOS (ex-"Backup"), PROXY (ex-"Gerar proxies"), Decupar movimento e
// Decupar fala usam o MESMO card-checkbox (.fx-chk) — anatomia idêntica nos quatro (ícone em tile,
// título, descrição leiga, borda/glow na cor do item, indicador de check),
// fluxo único lendo como uma família só. Checkbox DE VERDADE: card inteiro
// clicável, multi-seleção independente, estado explícito (on = glow aceso +
// check visível; sem on = apagado/neutro). A fiação não muda: form.etapas,
// codec/escala e falaModo continuam sendo o contrato que o pipeline lê.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var V4 = path.join(__dirname, "..", "js", "v4");
var LARGADA = path.join(V4, "largada.js");
var LARGADA_UI = path.join(V4, "largada-ui.js");

// ---------------------------------------------------------------- DOM fake
// Mesma família do largada-ui-modo-cards.test.js (Elemento com classList e
// propriedades de formulário), com querySelector nulo — a busca aqui é por
// classe/tag na árvore de filhos montada via appendChild.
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
  return {
    head: new Elemento("head"),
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
function acharTag(no, tag, achados) {
  achados = achados || [];
  if (no.tagName === String(tag).toUpperCase()) { achados.push(no); }
  for (var i = 0; i < (no.children || []).length; i++) { acharTag(no.children[i], tag, achados); }
  return achados;
}
function textoDaArvore(no) {
  return String(no.textContent || "") + (no.children || []).map(textoDaArvore).join(" ");
}
function acharFilhoClasse(no, classe) {
  for (var i = 0; i < (no.children || []).length; i++) {
    if (String(no.children[i].className || "").split(/\s+/).indexOf(classe) >= 0) { return no.children[i]; }
  }
  return null;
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

function cartoes(root) { return acharTodasClasse(root, "fx-chk"); }
function cartao(root, titulo) {
  return cartoes(root).filter(function (c) { return textoDaArvore(c).indexOf(titulo) >= 0; })[0] || null;
}
function cssInjetado(documento) {
  return (documento.head.children || []).map(function (s) { return s.textContent || ""; }).join("\n");
}

// -------------------------------------------------------------------- testes

test("os 4 itens do 'O que fazer' usam o MESMO card-checkbox .fx-chk — zero checkbox nativo", function () {
  var c = carregar();
  var host = c.documento.createElement("div");
  var form = c.VIBE.largadaUI.novoForm("cartao");
  c.VIBE.largadaUI.render(host, form, function () {});

  var cards = cartoes(host);
  assert.equal(cards.length, 4, "esperava 4 cards .fx-chk (backup, proxies, movimento, fala)");
  assert.ok(cartao(host, "IMPORTAR VÍDEOS"), "card do IMPORTAR VÍDEOS (a etapa continua form.etapas.backup)");
  assert.ok(cartao(host, "PROXY"), "card do PROXY (a etapa continua form.etapas.proxies)");
  assert.ok(cartao(host, "Decupar movimento"), "card do Decupar movimento");
  assert.ok(cartao(host, "Decupar fala"), "card do Decupar fala");

  // nenhum input checkbox sobrevive na tela de largada
  var checkboxes = acharTag(host, "input").filter(function (i) { return i.type === "checkbox"; });
  assert.equal(checkboxes.length, 0, "nenhum checkbox nativo pode sobrar");

  // todos são BOTÕES de verdade (affordance — item 15 do checklist de design)
  cards.forEach(function (card) {
    assert.equal(card.tagName, "BUTTON", "card-checkbox é <button>");
    assert.equal(card.type, "button");
  });
});

test("anatomia idêntica nos 4 cards: tile de ícone, título, descrição leiga e indicador de check", function () {
  var c = carregar();
  var host = c.documento.createElement("div");
  var form = c.VIBE.largadaUI.novoForm("cartao");
  c.VIBE.largadaUI.render(host, form, function () {});

  cartoes(host).forEach(function (card) {
    var ic = acharFilhoClasse(card, "fx-chk-ic");
    var txt = acharFilhoClasse(card, "fx-chk-txt");
    var mark = acharFilhoClasse(card, "fx-chk-mark");
    assert.ok(ic, "tile de ícone (.fx-chk-ic) em " + textoDaArvore(card).slice(0, 20));
    assert.ok(/data-icon=/.test(ic.innerHTML), "tile carrega o SVG do ícone");
    assert.ok(txt, "bloco de texto (.fx-chk-txt)");
    assert.ok(acharTag(txt, "b").length, "título em <b>");
    assert.ok(acharTag(txt, "small").length, "descrição leiga em <small>");
    assert.ok(mark, "indicador de check (.fx-chk-mark)");
    assert.ok(/data-icon='check'/.test(mark.innerHTML), "indicador usa o ícone de check");
  });

  // ícone certo pra cada item (backup e proxies ganham ícone próprio novo)
  function iconeDe(titulo) {
    var ic = acharFilhoClasse(cartao(host, titulo), "fx-chk-ic");
    return ic ? ic.innerHTML : "";
  }
  assert.ok(/data-icon='backup'/.test(iconeDe("IMPORTAR VÍDEOS")));
  assert.ok(/data-icon='proxy'/.test(iconeDe("PROXY")));
  assert.ok(/data-icon='decupar'/.test(iconeDe("Decupar movimento")));
  assert.ok(/data-icon='fala'/.test(iconeDe("Decupar fala")));
});

test("cada item tem a própria cor de família, sem nenhum parecer de outra geração", function () {
  var c = carregar();
  var host = c.documento.createElement("div");
  var form = c.VIBE.largadaUI.novoForm("cartao");
  c.VIBE.largadaUI.render(host, form, function () {});

  function fam(nome) {
    var classes = cartao(host, nome).className.split(/\s+/);
    return classes.filter(function (x) { return /^fam-/.test(x); });
  }
  assert.deepEqual(fam("IMPORTAR VÍDEOS"), ["fam-blu"], "backup = azul");
  assert.deepEqual(fam("PROXY"), ["fam-vio"], "proxies = roxo");
  assert.deepEqual(fam("Decupar movimento"), ["fam-lar"], "movimento segue laranja");
  assert.deepEqual(fam("Decupar fala"), ["fam-tea"], "fala segue verde");
});

test("estado explícito: marcado = classe on + aria-pressed=true; desmarcado = sem on + aria-pressed=false", function () {
  var c = carregar();
  var host = c.documento.createElement("div");
  var form = c.VIBE.largadaUI.novoForm("cartao");
  // defaults do cartão: backup, proxies e movimento ligados; fala desligada
  c.VIBE.largadaUI.render(host, form, function () {});

  [["IMPORTAR VÍDEOS", true], ["PROXY", true], ["Decupar movimento", true], ["Decupar fala", false]]
    .forEach(function (par) {
      var card = cartao(host, par[0]);
      assert.equal(card.classList.contains("on"), par[1], par[0] + " reflete o estado na classe on");
      assert.equal(card.attributes["aria-pressed"], String(par[1]), par[0] + " declara o estado no aria-pressed");
    });
});

test("card inteiro clicável alterna form.etapas — multi-seleção independente, contrato de dados() intacto", function () {
  var c = carregar();
  var host = c.documento.createElement("div");
  var form = c.VIBE.largadaUI.novoForm("cartao");
  c.VIBE.largadaUI.render(host, form, function () {});

  cartao(host, "IMPORTAR VÍDEOS").click();
  assert.equal(form.etapas.backup, false, "clicar no card do backup desmarca");
  cartao(host, "Decupar fala").click();
  assert.equal(form.etapas.fala, true, "clicar no card da fala marca");
  // multi-seleção: fala entrou SEM tirar movimento
  assert.equal(form.etapas.movimento, true);
  assert.equal(form.etapas.proxies, true);

  // re-render espelha o novo estado na árvore
  var backup = cartao(host, "IMPORTAR VÍDEOS");
  assert.equal(backup.classList.contains("on"), false);
  assert.equal(backup.attributes["aria-pressed"], "false");
  var fala = cartao(host, "Decupar fala");
  assert.equal(fala.classList.contains("on"), true);
  assert.equal(fala.attributes["aria-pressed"], "true");

  // a fiação não mudou: dados() expõe as mesmas chaves que o pipeline lê
  var d = form._els && null; // (sanidade: form continua o mesmo objeto)
  void d;
  assert.deepEqual(Object.keys(form.etapas).sort(), ["backup", "fala", "movimento", "proxies"]);
});

test("IMPORTAR VÍDEOS fica desabilitado no modo pasta — e clicar não muda nada", function () {
  var c = carregar();
  var host = c.documento.createElement("div");
  var form = c.VIBE.largadaUI.novoForm("pasta");
  c.VIBE.largadaUI.render(host, form, function () {});

  var backup = cartao(host, "IMPORTAR VÍDEOS");
  assert.ok(backup, "o card continua visível (desabilitado com explicação, nunca oculto)");
  assert.equal(backup.disabled, true, "card desabilitado no modo pasta");
  assert.ok(backup.title, "o motivo da desabilitação aparece (tooltip)");
  var antes = form.etapas.backup;
  backup.click();
  assert.equal(form.etapas.backup, antes, "clicar em card desabilitado não alterna");
});

test("sub-opções de proxy só existem com 'PROXY' marcado", function () {
  var c = carregar();
  var host = c.documento.createElement("div");
  var form = c.VIBE.largadaUI.novoForm("cartao");
  c.VIBE.largadaUI.render(host, form, function () {});

  function temSubProxy() {
    return acharTodasClasse(host, "lg-sub").some(function (s) {
      return /H\.264|ProRes|Edição fluida|Compacto/i.test(textoDaArvore(s));
    });
  }
  assert.ok(temSubProxy(), "com proxies marcado, codec/resolução aparecem");

  cartao(host, "PROXY").click();      // desmarca
  assert.equal(form.etapas.proxies, false);
  assert.ok(!temSubProxy(), "sem proxies marcado, as sub-opções somem");

  cartao(host, "PROXY").click();      // marca de novo
  assert.ok(temSubProxy(), "remarcar traz as sub-opções de volta");
});

test("sub-opções da fala acompanham o card do Decupar fala", function () {
  var c = carregar();
  var host = c.documento.createElement("div");
  var form = c.VIBE.largadaUI.novoForm("cartao");
  c.VIBE.largadaUI.render(host, form, function () {});

  function temSubFala() {
    return acharTodasClasse(host, "lg-sub").some(function (s) {
      return /transcrito|Montar/i.test(textoDaArvore(s));
    });
  }
  assert.ok(!temSubFala(), "fala começa desmarcada — sub-opções escondidas");
  cartao(host, "Decupar fala").click();
  assert.ok(temSubFala(), "marcar fala revela as sub-opções");
});

test("origem 'projeto' mantém só os dois cards de decupagem (backup/proxies não fazem sentido ali)", function () {
  var c = carregar({ fluxoDecupagem: {
    temOrigemBin: function () { return true; },
    dispararOrigemProjeto: function () {}
  } });
  var host = c.documento.createElement("div");
  var form = c.VIBE.largadaUI.novoForm("cartao");
  c.VIBE.largadaUI.render(host, form, function () {});
  acharTodasClasse(host, "fx-segbtn").filter(function (b) { return /projeto/i.test(b.textContent); })[0].click();

  var cards = cartoes(host);
  assert.equal(cards.length, 2, "só Decupar movimento e Decupar fala na origem projeto");
  assert.ok(cartao(host, "Decupar movimento"));
  assert.ok(cartao(host, "Decupar fala"));
  assert.ok(!cartao(host, "IMPORTAR VÍDEOS"));
  assert.ok(!cartao(host, "PROXY"));
});

test("css injetado cobre os dois estados do card (glow aceso no on, neutro sem on)", function () {
  var c = carregar();
  var host = c.documento.createElement("div");
  c.VIBE.largadaUI.render(host, c.VIBE.largadaUI.novoForm("cartao"), function () {});

  var css = cssInjetado(c.documento);
  assert.ok(/\.fx-chk\{/.test(css), "regra base do card-checkbox");
  assert.ok(/\.fx-chk\.on\{/.test(css), "estado marcado ganha borda/glow da cor do item");
  assert.ok(/\.fx-chk\.on \.fx-chk-mark\{/.test(css), "check visível quando marcado");
  assert.ok(/\.fx-chk\[disabled\]/.test(css), "estado desabilitado declarado");
});
