"use strict";
// PEDIDO DO DONO (26/08, print Lightshot print_20260826_090145_346.png): no
// card «Grade na batida» (passo «2 · Conferir»), as três ações que ele mais
// usa — «re-analisar este recorte», «1ª batida · marcar aqui» e «drop ·
// marcar aqui» — viviam ESCONDIDAS lá embaixo: uma na linha do recorte (e só
// quando a análise estava inválida) e as outras duas dentro do accordion
// «ajustes finos», que nasce FECHADO. Ele quer as três como botões em
// destaque na linha logo abaixo da onda, ao lado do «▶ tocar».
//
// Regra do pedido: NADA de segunda implementação. Os botões novos chamam
// exatamente os mesmos handlers de sempre (reanalisarDoZero,
// marcarPrimeiraAgora, marcarDropAgora) e os antigos saem da tela — um só
// «marcar aqui» por ação.
//
// Vale nos dois lugares em que o card aparece (dobra «música e batida» da
// Fila e popup «Diretor IA» da Livre) porque os dois hospedam o MESMO
// assistente (produzir-musica.js::pintarProfunda -> VIBE.grade.abrir).
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");
var carregarVibe = raiz.carregarVibe;

// -------------------------------------------------------------- DOM fake
// (mesmo subconjunto mínimo de tests/grade-trocar-musica.test.js)
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.value = ""; this.title = ""; this.type = "";
  this.parentNode = null; this.files = null;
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

function criarDocumento() {
  var corpo = new Elemento("body");
  return {
    head: new Elemento("head"),
    body: corpo,
    createElement: function (t) { return new Elemento(t); },
    createTextNode: function (t) { return { nodeType: 3, tagName: "#text", textContent: String(t) }; },
    getElementById: function () { return null; },
    querySelector: function () { return null; }
  };
}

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
function botoesPorTexto(no, trecho) {
  return botoes(no).filter(function (b) { return texto(b).indexOf(trecho) >= 0; });
}
function porClasse(no, cls, achados) {
  achados = achados || [];
  if (String(no.className || "").split(" ").indexOf(cls) >= 0) { achados.push(no); }
  (no.children || []).forEach(function (f) { porClasse(f, cls, achados); });
  return achados;
}
function umPorClasse(no, cls) { return porClasse(no, cls)[0] || null; }
function indiceDaClasse(pai, cls) {
  for (var i = 0; i < pai.children.length; i++) {
    if (String(pai.children[i].className || "").split(" ").indexOf(cls) >= 0) { return i; }
  }
  return -1;
}
function esperar(ms) { return new Promise(function (r) { setTimeout(r, ms || 0); }); }

// ------------------------------------------------------------ carregador
// waveform fake que GUARDA os callbacks: é por eles que o teste move o
// playhead (wv.aoClicar -> buscarEscuta), que é o insumo real dos dois
// «marcar aqui».
function waveformFake(caixa) {
  return {
    criar: function () {
      var api = {
        luzEl: null,
        setJanela: function () {}, setGrade: function () {}, setPrimeira: function () {},
        setDrops: function () {}, setPlayhead: function (t) { caixa.playhead = t; },
        setPeaksDe: function () {}, destruir: function () {},
        aoMexerJanela: function (fn) { caixa.aoMexerJanela = fn; },
        aoArrastarPrimeira: function (fn) { caixa.aoArrastarPrimeira = fn; },
        aoMexerDrop: function (fn) { caixa.aoMexerDrop = fn; },
        aoClicar: function (fn) { caixa.aoClicar = fn; }
      };
      caixa.wv = api;
      return api;
    }
  };
}

function carregarGrade() {
  var doc = criarDocumento();
  var caixa = {};
  var amb = carregarVibe(["portao.js", "grade.js"], {
    document: doc,
    requestAnimationFrame: function () { return 0; },
    cancelAnimationFrame: function () {},
    Audio: function () { return { play: function () { return null; }, pause: function () {} }; },
    setInterval: setInterval, clearInterval: clearInterval
  });
  amb.VIBE.ponte = {
    BRAIN: "F:/brain",
    lerMemoria: function () { return {}; },
    salvarMemoria: function () {},
    projetoAtual: function () { return { id: "proj-teste" }; },
    disponivel: function () { return false; },
    evalJsx: function () { return Promise.resolve("{}"); },
    jsonDe: function () { return null; }
  };
  amb.toasts = [];
  amb.VIBE.ui = { toast: function (m, t) { amb.toasts.push({ msg: m, tipo: t }); } };
  amb.VIBE.env = { atalhoDesfazer: function () { return "Ctrl+Z"; } };
  amb.VIBE.waveform = waveformFake(caixa);
  amb.caixa = caixa;
  amb.doc = doc;
  return amb;
}

// camada JÁ analisada: abrir com {camada} cai direto no passo 2 (editar)
function camadaPronta(extras) {
  extras = extras || {};
  var mus = {
    sourceIn: extras.sourceIn != null ? extras.sourceIn : 24,
    sourceOut: extras.sourceOut != null ? extras.sourceOut : 52,
    dur_s: 180, offset_timeline: 0,
    analise: { sugestao: 122 },
    drops: extras.drops || []
  };
  return {
    id: "cam-1", fonteAudio: "F:/musicas/ouro.mp3", origemMusica: "projeto",
    bpm: 122,
    primeiraBatida: extras.primeiraBatida != null ? extras.primeiraBatida : 24.332,
    musica: mus
  };
}

function abrirNoPasso2(amb, extras) {
  var host = new Elemento("div");
  amb.VIBE.grade.abrir(host, { camada: camadaPronta(extras) });
  return host;
}

// ================================================================
test("a linha de ações em destaque nasce logo abaixo da onda (ao lado do «▶ tocar»), com as 3 ações", function () {
  var amb = carregarGrade();
  var host = abrirNoPasso2(amb);

  var linha = umPorClasse(host, "gd-acoes-destaque");
  assert.ok(linha, "o passo 2 precisa de uma linha .gd-acoes-destaque");

  var iTransporte = indiceDaClasse(host, "gd-transporte");
  var iDestaque = indiceDaClasse(host, "gd-acoes-destaque");
  assert.ok(iTransporte >= 0, "o transporte (▶ tocar) continua no passo 2");
  assert.equal(iDestaque, iTransporte + 1,
    "a linha de destaque tem que vir logo depois do transporte (a onda + ▶ tocar), " +
    "não lá embaixo nos ajustes finos");

  var bs = botoes(linha);
  assert.equal(bs.length, 3, "três ações em destaque, nem mais nem menos: " +
    JSON.stringify(bs.map(texto)));
  assert.ok(botoesPorTexto(linha, "re-analisar este recorte").length === 1,
    "«re-analisar este recorte» em destaque");
  assert.ok(botoesPorTexto(linha, "1ª batida").length === 1, "«1ª batida … marcar aqui» em destaque");
  assert.ok(botoesPorTexto(linha, "drop").length === 1, "«drop … marcar aqui» em destaque");
  // destaque de verdade: a família visual do primário, não o chip apagado
  bs.forEach(function (b) {
    assert.ok(String(b.className).indexOf("gd-acao-pri") >= 0,
      "botão sem a classe de destaque: " + texto(b) + " (" + b.className + ")");
  });
});

test("os botões em destaque mostram o VALOR de agora (1ª batida em segundos, drop «nenhum» ou o tempo)", function () {
  var amb = carregarGrade();
  var host = abrirNoPasso2(amb);
  var linha = umPorClasse(host, "gd-acoes-destaque");

  var b1 = botoesPorTexto(linha, "1ª batida")[0];
  assert.match(texto(b1), /24,332s/, "o botão da 1ª batida mostra o valor atual: " + texto(b1));
  assert.match(texto(b1), /marcar aqui/, "e continua sendo o «marcar aqui»: " + texto(b1));

  var b2 = botoesPorTexto(linha, "drop")[0];
  assert.match(texto(b2), /nenhum/, "sem drop marcado o botão diz «nenhum»: " + texto(b2));
  assert.match(texto(b2), /marcar aqui/, "e continua sendo o «marcar aqui»: " + texto(b2));

  var amb2 = carregarGrade();
  var host2 = abrirNoPasso2(amb2, { drops: [40] });
  var b2b = botoesPorTexto(umPorClasse(host2, "gd-acoes-destaque"), "drop")[0];
  assert.match(texto(b2b), /0:40/, "com drop marcado o botão mostra o tempo: " + texto(b2b));
  assert.ok(texto(b2b).indexOf("nenhum") < 0, "…e não diz mais «nenhum»");
});

test("clicar «1ª batida · marcar aqui» em destaque dispara o MESMO handler de sempre (marcarPrimeiraAgora)", function () {
  var amb = carregarGrade();
  // recorte começando em 0 = playhead em 0: é o estado em que o handler antigo
  // respondia com a dica leiga em vez de marcar às cegas
  var host = abrirNoPasso2(amb, { sourceIn: 0, sourceOut: 60, primeiraBatida: 0 });
  var linha = umPorClasse(host, "gd-acoes-destaque");

  botoesPorTexto(linha, "1ª batida")[0].click();
  assert.ok(amb.toasts.some(function (t) { return /até a 1ª batida/.test(t.msg); }),
    "sem tocar nada, o botão precisa ensinar o gesto: " + JSON.stringify(amb.toasts));

  // clicar na onda move o playhead — é o insumo real do «marcar aqui»
  amb.caixa.aoClicar(30);
  botoesPorTexto(umPorClasse(host, "gd-acoes-destaque"), "1ª batida")[0].click();

  var b1 = botoesPorTexto(umPorClasse(host, "gd-acoes-destaque"), "1ª batida")[0];
  assert.match(texto(b1), /30,000s/, "a 1ª batida virou o ponto do playhead: " + texto(b1));
});

test("clicar «drop · marcar aqui» em destaque dispara o MESMO handler de sempre (marcarDropAgora)", function () {
  var amb = carregarGrade();
  var host = abrirNoPasso2(amb, { sourceIn: 0, sourceOut: 60, primeiraBatida: 0 });

  botoesPorTexto(umPorClasse(host, "gd-acoes-destaque"), "drop")[0].click();
  assert.ok(amb.toasts.some(function (t) { return /até o ponto do drop/.test(t.msg); }),
    "sem tocar nada, o botão precisa ensinar o gesto: " + JSON.stringify(amb.toasts));

  amb.caixa.aoClicar(41);
  botoesPorTexto(umPorClasse(host, "gd-acoes-destaque"), "drop")[0].click();

  var b2 = botoesPorTexto(umPorClasse(host, "gd-acoes-destaque"), "drop")[0];
  assert.match(texto(b2), /0:41/, "o drop foi marcado no playhead: " + texto(b2));
  // e ele entrou na MESMA lista de sempre (a dos chips ✕ dos ajustes finos)
  var resumo = texto(host);
  assert.match(resumo, /1 drop/, "o resumo de sempre conta o drop novo");
});

test("clicar «re-analisar este recorte» em destaque cai no MESMO reanalisarDoZero (analisar_trilha, sem re-confirmar a música)", async function () {
  var amb = carregarGrade();
  var chamadas = [];
  amb.VIBE.fluxoGrade = {
    analisarTrilha: function (args) { chamadas.push(args); return Promise.resolve({ sugestao: 122, bpm: 122 }); },
    passoPadrao: function () { return 1; }
  };
  var host = abrirNoPasso2(amb);

  botoesPorTexto(umPorClasse(host, "gd-acoes-destaque"), "re-analisar este recorte")[0].click();
  await esperar(20);

  assert.equal(chamadas.length, 1, "o botão precisa chamar analisarTrilha exatamente 1x");
  assert.ok(chamadas[0].join(" ").indexOf("analisar_trilha.py") >= 0,
    "a porta é a de sempre (analisar_trilha.py): " + JSON.stringify(chamadas[0]));
  assert.ok(chamadas[0].indexOf("--bpm-travado") >= 0,
    "e mantém o BPM travado do editor, como o botão antigo fazia");
});

test("um só «marcar aqui» por ação na tela — os botões velhos saíram dos ajustes finos", function () {
  var amb = carregarGrade();
  var host = abrirNoPasso2(amb);

  assert.equal(botoesPorTexto(host, "marcar aqui").length, 2,
    "só dois «marcar aqui» na tela inteira (1ª batida e drop): " +
    JSON.stringify(botoesPorTexto(host, "marcar aqui").map(texto)));
  assert.equal(botoesPorTexto(host, "re-analisar este recorte").length, 1,
    "só um «re-analisar este recorte» na tela inteira");
  // o link discreto «re-analisar» do rodapé era um SEGUNDO atalho pro mesmo
  // reanalisarDoZero — exatamente o escondido/duplicado que o dono mandou tirar
  assert.equal(botoesPorTexto(host, "re-analisar").length, 1,
    "um só caminho pro re-analisar na tela inteira: " +
    JSON.stringify(botoesPorTexto(host, "re-analisar").map(texto)));
  assert.ok(botoesPorTexto(host, "‹ trocar música").length === 1,
    "…mas o «‹ trocar música» dos links continua vivo");

  // abrir os ajustes finos não pode ressuscitar os duplicados
  var abrir = botoesPorTexto(host, "ajustes finos")[0];
  assert.ok(abrir, "o accordion «ajustes finos» continua existindo");
  abrir.click();

  assert.equal(botoesPorTexto(host, "marcar aqui").length, 2,
    "com os ajustes finos ABERTOS continua sendo um «marcar aqui» por ação: " +
    JSON.stringify(botoesPorTexto(host, "marcar aqui").map(texto)));
  assert.equal(botoesPorTexto(host, "re-analisar este recorte").length, 1,
    "com os ajustes finos ABERTOS continua sendo um «re-analisar este recorte»");
});

test("os ajustes finos guardam a informação e a dica do arrasto (só perderam os botões)", function () {
  var amb = carregarGrade();
  var host = abrirNoPasso2(amb);
  botoesPorTexto(host, "ajustes finos")[0].click();

  var finos = umPorClasse(host, "gd-finos");
  assert.ok(finos, "o bloco .gd-finos continua no ar");
  var txt = texto(finos);
  assert.match(txt, /1ª batida/, "a linha da 1ª batida continua lá");
  assert.match(txt, /24,332s/, "com o valor");
  assert.match(txt, /ou arraste a linha azul/, "e com a dica do arrasto");
  assert.match(txt, /drops/, "a linha dos drops continua lá");
  assert.match(txt, /ou arraste o traço vermelho/, "e com a dica do arrasto");
  assert.match(txt, /até onde/, "a linha «até onde» não foi mexida");
  assert.equal(botoesPorTexto(finos, "marcar aqui").length, 0,
    "…mas sem nenhum «marcar aqui» duplicado aqui dentro");
});

test("a linha do recorte perdeu o «re-analisar este recorte» escondido, mas guardou recorte e snap", function () {
  var amb = carregarGrade();
  // análise inválida é o estado em que o botão escondido aparecia (print do dono)
  var host = new Elemento("div");
  amb.VIBE.grade.abrir(host, { camada: camadaPronta() });
  amb.caixa.aoMexerJanela(10, 60, "ini:fim");   // mexer no recorte invalida a análise

  var txt = texto(host);
  assert.match(txt, /recorte/, "a linha do recorte continua");
  assert.match(txt, /snap na batida/, "com o botão de snap");
  assert.equal(botoesPorTexto(host, "re-analisar este recorte").length, 1,
    "mesmo com a análise inválida, o «re-analisar este recorte» é UM só (o em destaque): " +
    JSON.stringify(botoesPorTexto(host, "re-analisar este recorte").map(texto)));
  var linha = umPorClasse(host, "gd-acoes-destaque");
  assert.equal(botoesPorTexto(linha, "re-analisar este recorte").length, 1,
    "e ele mora na linha de destaque");
});

test("antes de ler a música (passo 1) a linha de destaque não aparece", function () {
  var amb = carregarGrade();
  var host = new Elemento("div");
  amb.VIBE.grade.abrir(host, { musicaProjeto: { path: "F:/musicas/ouro.mp3" } });

  assert.equal(umPorClasse(host, "gd-acoes-destaque"), null,
    "no passo «1 · Música» essas ações não fazem sentido — a linha não pode existir");
  assert.equal(botoesPorTexto(host, "marcar aqui").length, 0, "nem «marcar aqui» solto");
});
