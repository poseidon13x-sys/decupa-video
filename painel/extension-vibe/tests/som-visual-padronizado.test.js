"use strict";
// Padronização VISUAL da tela Montar ▸ Som (ordem do dono, 17/ago/2026).
//
// O dono olhou a tela e disse: "deixa os visuais mais padronizados, boxes,
// botões, textos, tá tudo muito simples e despadronizado, deixa bonitinho...
// arrumar só o frontend, deixar bonito e intuitivo".
//
// A referência de qualidade é o card-checkbox (.fx-chk) recém-aprovado da
// Preparar: tile de ícone, título forte, descrição leiga, borda/glow na cor da
// família, estado explícito. Este teste é o CONTRATO VISUAL dessa linguagem
// aplicada ao Som + ao assistente "Grade na batida":
//
//   1. stepper de verdade  — 3 passos com número em bolinha, rótulo e três
//      estados distinguíveis (feito / atual / pendente), com aria-current;
//   2. boxes padronizados  — todo cartão tem cabeçalho com tile de ícone,
//      título e apoio (a mesma anatomia do .fx-chk);
//   3. família única de botões — primário / secundário / terciário explícitos
//      em vez de cada botão inventar a própria pele;
//   4. textos com ritmo    — rótulo + nome separados no box da música, grupo
//      "outras origens" rotulado, status com ícone e texto.
//
// FRONTEND ONLY: nenhum handler, fiação, ordem de passo ou contrato da ponte
// muda — os testes abaixo só olham marcação, classes e CSS.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var raiz = require("./_carregar-vibe.js");
var carregarVibe = raiz.carregarVibe;
var CSS = fs.readFileSync(path.join(__dirname, "..", "css", "v4.css"), "utf8");

// ---------------------------------------------------------------- DOM fake
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.value = ""; this.title = ""; this.type = "";
  this.parentNode = null; this.files = null;
  var el = this;
  this.classList = {
    add: function (c) {
      var arr = el.className.split(/\s+/).filter(Boolean);
      if (arr.indexOf(c) < 0) { arr.push(c); el.className = arr.join(" "); }
    },
    remove: function (c) {
      el.className = el.className.split(/\s+/).filter(function (x) { return x && x !== c; }).join(" ");
    },
    contains: function (c) { return el.className.split(/\s+/).indexOf(c) >= 0; }
  };
}
Elemento.prototype.appendChild = function (f) { f.parentNode = this; this.children.push(f); return f; };
Elemento.prototype.removeChild = function (f) {
  this.children = this.children.filter(function (x) { return x !== f; });
  f.parentNode = null; return f;
};
Elemento.prototype.addEventListener = function (t, fn) { this.listeners[t] = fn; };
Elemento.prototype.removeEventListener = function () {};
Elemento.prototype.setAttribute = function (n, v) { this.attributes[n] = String(v); };
Elemento.prototype.getAttribute = function (n) {
  return Object.prototype.hasOwnProperty.call(this.attributes, n) ? this.attributes[n] : null;
};
Elemento.prototype.removeAttribute = function (n) { delete this.attributes[n]; };
Elemento.prototype.click = function () { if (this.listeners.click) { this.listeners.click(); } };
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});
Object.defineProperty(Elemento.prototype, "firstChild", {
  get: function () { return this.children[0] || null; }
});

function criarDocumento() {
  var corpo = new Elemento("body");
  return {
    head: new Elemento("head"),
    body: corpo,
    createElement: function (t) { return new Elemento(t); },
    getElementById: function () { return null; },
    querySelector: function () { return null; }
  };
}

// -------------------------------------------------------------- travessia
function classes(no) { return String(no.className || "").split(/\s+/).filter(Boolean); }
function temClasse(no, c) { return classes(no).indexOf(c) >= 0; }
function todos(no, classe, achados) {
  achados = achados || [];
  if (temClasse(no, classe)) { achados.push(no); }
  (no.children || []).forEach(function (f) { todos(f, classe, achados); });
  return achados;
}
function um(no, classe) { return todos(no, classe)[0] || null; }
function tags(no, tag, achados) {
  achados = achados || [];
  if (no.tagName === String(tag).toUpperCase()) { achados.push(no); }
  (no.children || []).forEach(function (f) { tags(f, tag, achados); });
  return achados;
}
function texto(no) {
  return String(no.textContent || "") + (no.children || []).map(texto).join(" ");
}
function botoes(no) { return tags(no, "button"); }
function botaoPorTexto(no, trecho) {
  return botoes(no).filter(function (b) { return texto(b).indexOf(trecho) >= 0; })[0] || null;
}

// ------------------------------------------------------------ carregadores
function carregarGrade() {
  var doc = criarDocumento();
  var amb = carregarVibe(["grade.js"], {
    document: doc,
    requestAnimationFrame: function () { return 0; },
    cancelAnimationFrame: function () {},
    Audio: function () { return { play: function () { return null; }, pause: function () {} }; },
    setInterval: setInterval, clearInterval: clearInterval
  });
  amb.VIBE.ponte = {
    lerMemoria: function () { return {}; },
    salvarMemoria: function () {},
    projetoAtual: function () { return { id: "proj-teste" }; },
    disponivel: function () { return false; },
    evalJsx: function () { return Promise.resolve("{}"); },
    jsonDe: function () { return null; }
  };
  amb.VIBE.ui = { toast: function () {} };
  amb.doc = doc;
  return amb;
}

function carregarSom(modo, estado) {
  var doc = criarDocumento();
  var amb = carregarVibe(["som-ui.js"], { document: doc });
  var st = estado || {
    mapa: { musicas: [], dur_s: 0 }, markers: [], sugestoes: [],
    mensagem: "Leia seus markers ou monte uma grade para começar.",
    ocupado: false, erro: false, contexto: null, avisos: []
  };
  amb.VIBE.ponte = {
    lerMemoria: function () { return { somModo: modo }; },
    salvarMemoria: function () {}
  };
  amb.VIBE.som = {
    assinar: function (cb) { cb(st); return function () {}; },
    dados: function () { return st; },
    lerMeusCortes: function () {}, sugerirMais: function () {},
    adicionarSugestoes: function () {}, quantizar: function () {},
    promoverDrop: function () {}, abrirAnaliseAutomatica: function () {},
    temBatidaEm: function () { return true; },
    _musicaSob: function () { return null; }
  };
  amb.VIBE.fluxoGrade = {
    renderListaGrades: function () {},
    camadasDaSequencia: function () { return []; },
    regiaoDaCamada: function () { return null; }
  };
  var area = new Elemento("div");
  amb.VIBE.somUI.render(area);
  amb.area = area;
  return amb;
}

// ================================================================
//  1. STEPPER — 3 passos, número em bolinha, três estados
// ================================================================
test("stepper da Grade na batida tem 3 passos, cada um com bolinha de número e rótulo", function () {
  var amb = carregarGrade();
  assert.equal(typeof amb.VIBE.grade._stepperEl, "function",
    "grade.js precisa expor _stepperEl (mesma família dos _internos já exportados) pro contrato visual ser testável");
  var wrap = amb.VIBE.grade._stepperEl(1);
  assert.ok(temClasse(wrap, "gd-stepper"), "o wrapper continua sendo .gd-stepper");
  var passos = todos(wrap, "gd-step");
  assert.equal(passos.length, 3, "são exatamente 3 passos");
  passos.forEach(function (p, i) {
    assert.ok(um(p, "gd-step-num"), "passo " + (i + 1) + " tem a bolinha .gd-step-num");
    assert.ok(um(p, "gd-step-lbl"), "passo " + (i + 1) + " tem o rótulo .gd-step-lbl");
  });
  // wp5e (26/08): o 3º passo virou «Guardar» — o modal grava a grade no projeto
  // e NÃO planta marker; quem põe guia na régua é «Onde os cortes vão cair?».
  assert.deepEqual(passos.map(function (p) { return um(p, "gd-step-lbl").textContent; }),
    ["Música", "Conferir", "Guardar"],
    "o rótulo é só a palavra — o número mora na bolinha, não colado no texto");
  assert.deepEqual(passos.map(function (p) { return um(p, "gd-step-num").textContent; }),
    ["1", "2", "3"], "as bolinhas numeram 1·2·3");
});

test("stepper distingue feito, atual e pendente (e marca o atual pra leitor de tela)", function () {
  var amb = carregarGrade();
  var passos = todos(amb.VIBE.grade._stepperEl(2), "gd-step");
  assert.ok(temClasse(passos[0], "done") && !temClasse(passos[0], "on"), "passo 1 = concluído");
  assert.ok(temClasse(passos[1], "on") && !temClasse(passos[1], "done"), "passo 2 = atual");
  assert.ok(!temClasse(passos[2], "on") && !temClasse(passos[2], "done"), "passo 3 = pendente");
  assert.equal(passos[1].getAttribute("aria-current"), "step",
    "o passo atual se anuncia com aria-current=step");
  assert.equal(passos[0].getAttribute("aria-current"), null);
  assert.equal(um(passos[0], "gd-step-num").textContent, "✓",
    "passo concluído troca o número pelo tique dentro da MESMA bolinha");
});

test("stepper é uma lista semântica (não três textos soltos)", function () {
  var amb = carregarGrade();
  var wrap = amb.VIBE.grade._stepperEl(1);
  assert.equal(wrap.getAttribute("role"), "list");
  todos(wrap, "gd-step").forEach(function (p) {
    assert.equal(p.getAttribute("role"), "listitem");
  });
});

// ================================================================
//  2. PASSO 1 — cabeçalho, box da música e família de botões
// ================================================================
test("cabeçalho da Grade na batida ganha tile de ícone e o fechar vira botão da casa", function () {
  var amb = carregarGrade();
  var host = new Elemento("div");
  amb.VIBE.grade.abrir(host, { musicaProjeto: { path: "F:/musicas/destiny.mp3" } });
  var cab = um(host, "gd-cab");
  assert.ok(cab, "o cabeçalho existe");
  assert.ok(um(cab, "gd-cab-ic"), "cabeçalho tem tile de ícone .gd-cab-ic (linguagem do .fx-chk)");
  assert.ok(um(cab, "gd-titulo"), "cabeçalho mantém o título");
  var fechar = um(cab, "gd-fechar");
  assert.ok(fechar && temClasse(fechar, "btn-mini"), "o fechar usa o botão-mini padrão da casa");
});

test("box da música vira caixa padronizada: tile, rótulo e nome separados", function () {
  var amb = carregarGrade();
  var host = new Elemento("div");
  amb.VIBE.grade.abrir(host, { musicaProjeto: { path: "F:/musicas/destiny.mp3" } });
  var caixa = um(host, "gd-caixa");
  assert.ok(caixa, "o box da música usa a caixa padronizada .gd-caixa");
  assert.ok(temClasse(caixa, "gd-fonte"), "a classe antiga fica como apelido, sem quebrar quem já estilizava");
  assert.ok(um(caixa, "gd-caixa-ic"), "tem tile de ícone .gd-caixa-ic");
  var rot = um(caixa, "gd-caixa-rot");
  var nome = um(caixa, "gd-caixa-nome");
  assert.ok(rot && nome, "rótulo e nome são elementos próprios (ritmo tipográfico), não texto corrido");
  assert.equal(rot.textContent, "do projeto");
  assert.equal(nome.textContent, "destiny.mp3");
});

test("passo 1 usa a família única de botões: primário grande, origens em chips rotulados", function () {
  var amb = carregarGrade();
  var host = new Elemento("div");
  amb.VIBE.grade.abrir(host, { musicaProjeto: { path: "F:/musicas/destiny.mp3" } });
  var pri = botaoPorTexto(host, "Usar esta música");
  assert.ok(pri, "o botão principal continua lá");
  assert.ok(temClasse(pri, "btn") && temClasse(pri, "cta"),
    "o primário é o .btn.cta da casa");
  assert.ok(temClasse(pri, "gd-btn-pri"), "e se declara primário (.gd-btn-pri)");
  assert.ok(classes(pri).some(function (c) { return c.indexOf("fam-") === 0; }),
    "o CTA pega a cor de família da casa em vez do verde chapado sem token");

  var origens = um(host, "gd-origens");
  assert.ok(origens, "as outras origens ficam num grupo próprio .gd-origens");
  var rot = um(origens, "gd-origens-rot");
  assert.ok(rot, "o grupo tem rótulo .gd-origens-rot (hierarquia, não prefixo solto)");
  assert.equal(rot.textContent, "Outras origens");
  var chips = botoes(origens);
  assert.equal(chips.length, 2, "as duas origens alternativas são chips do grupo");
  chips.forEach(function (c) {
    assert.ok(temClasse(c, "gd-chip"), "cada origem é um .gd-chip da mesma família");
  });
});

// ================================================================
//  3. SOM — cartões com cabeçalho padrão e botões em família
// ================================================================
test("todo cartão do Som tem cabeçalho padronizado (tile + título + apoio)", function () {
  ["markers", "grades"].forEach(function (modo) {
    var amb = carregarSom(modo);
    var cartoes = todos(amb.area, "som-cartao");
    assert.ok(cartoes.length >= 2, "modo " + modo + " tem cartões");
    cartoes.forEach(function (c) {
      var cab = um(c, "som-cartao-cab");
      assert.ok(cab, "cartão sem .som-cartao-cab no modo " + modo + ": " + texto(c).slice(0, 40));
      assert.ok(um(cab, "som-cartao-ic"), "o cabeçalho tem tile de ícone (linguagem do .fx-chk)");
      assert.ok(tags(cab, "h3").length === 1, "o título mora dentro do cabeçalho");
    });
  });
});

test("botões do Som falam a mesma família: primário, secundário e terciário explícitos", function () {
  var amb = carregarSom("grades");
  var nova = botaoPorTexto(amb.area, "Nova grade");
  assert.ok(nova, "o botão de nova grade continua lá");
  assert.ok(temClasse(nova, "som-btn") && temClasse(nova, "som-btn-pri"),
    "nova grade é a ação principal do cartão (.som-btn-pri)");

  var mk = carregarSom("markers");
  var ler = botaoPorTexto(mk.area, "Ler markers da timeline");
  var sugerir = botaoPorTexto(mk.area, "Sugerir cortes pela música");
  var quantizar = botaoPorTexto(mk.area, "Quantizar meus markers");
  assert.ok(ler && temClasse(ler, "som-btn-pri"), "ler markers é o primário do cartão");
  assert.ok(sugerir && temClasse(sugerir, "som-btn-sec"), "sugerir é secundário");
  assert.ok(quantizar && temClasse(quantizar, "som-btn-ter"), "quantizar é terciário");

  // nenhum botão da tela pode ficar sem nível declarado
  botoes(mk.area).concat(botoes(amb.area)).forEach(function (b) {
    if (!temClasse(b, "som-btn")) { return; }
    var niveis = classes(b).filter(function (c) {
      return c === "som-btn-pri" || c === "som-btn-sec" || c === "som-btn-ter";
    });
    assert.equal(niveis.length, 1,
      "botão “" + texto(b).slice(0, 40) + "” precisa de exatamente 1 nível de família");
  });
});

test("barra de status ganha ícone e texto próprios em vez de frase crua", function () {
  var amb = carregarSom("grades");
  var st = um(amb.area, "som-status");
  assert.ok(st, "a barra de status existe");
  assert.ok(um(st, "som-status-ic"), "status tem ícone .som-status-ic");
  var txt = um(st, "som-status-txt");
  assert.ok(txt, "status tem texto em elemento próprio .som-status-txt");
  assert.equal(txt.textContent, "Leia seus markers ou monte uma grade para começar.",
    "a mensagem é a MESMA — só a apresentação mudou");
});

test("o disclosure do Acabamento segue a família e diz o que abre", function () {
  var amb = carregarSom("grades");
  var ac = botaoPorTexto(amb.area, "Acabamento");
  assert.ok(ac, "o botão de acabamento continua lá");
  assert.ok(temClasse(ac, "som-btn") && temClasse(ac, "som-btn-ter"),
    "acabamento é terciário (ação de abrir gaveta)");
  assert.equal(ac.getAttribute("aria-expanded"), "false");
  assert.ok(um(ac, "som-acabamento-ic"), "tem tile de ícone como os cartões");
  assert.ok(um(ac, "som-acabamento-lbl"), "o rótulo mora em elemento próprio");
});

// ================================================================
//  4. CSS — as classes novas existem de verdade, com os estados
// ================================================================
test("v4.css define o stepper novo com os três estados e a bolinha", function () {
  [".gd-step-num", ".gd-step-lbl", ".gd-step.on", ".gd-step.done"].forEach(function (sel) {
    assert.ok(CSS.indexOf(sel) >= 0, "v4.css precisa estilizar " + sel);
  });
});

test("v4.css define a família de botões do Som com hover e desabilitado", function () {
  [".som-btn-pri", ".som-btn-sec", ".som-btn-ter",
    ".som-btn-pri:hover", ".som-btn-sec:hover", ".som-btn-ter:hover",
    ".som-btn:disabled"].forEach(function (sel) {
    assert.ok(CSS.indexOf(sel) >= 0, "v4.css precisa estilizar " + sel);
  });
});

test("v4.css define os boxes padronizados do Som e da Grade", function () {
  [".som-cartao-cab", ".som-cartao-ic", ".gd-caixa", ".gd-caixa-ic",
    ".gd-caixa-rot", ".gd-caixa-nome", ".som-status-ic", ".som-status-txt",
    ".gd-origens", ".gd-origens-rot", ".gd-cab-ic"].forEach(function (sel) {
    assert.ok(CSS.indexOf(sel) >= 0, "v4.css precisa estilizar " + sel);
  });
});

test("o painel estreito (~400px) não pode quebrar: os grupos novos envolvem linha", function () {
  var bloco = CSS.slice(CSS.indexOf(".som-cartao-cab"));
  assert.ok(/\.gd-origens\s*\{[^}]*flex-wrap:\s*wrap/.test(CSS) ||
    /\.gd-origens\b[^{]*\{[^}]*flex-wrap:\s*wrap/.test(CSS),
    ".gd-origens precisa de flex-wrap:wrap pro painel estreito");
  assert.ok(/\.gd-stepper\s*\{[^}]*flex-wrap:\s*wrap/.test(CSS),
    ".gd-stepper precisa de flex-wrap:wrap pro painel estreito");
  assert.ok(bloco.length > 0);
});
