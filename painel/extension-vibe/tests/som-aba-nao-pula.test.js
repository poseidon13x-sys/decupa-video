"use strict";
// BUG de navegação (achado ao vivo pelo dono no aceite do 2B-fix, 18/08):
// depois de "Ler markers da timeline"/quantizar, o painel PUXAVA o editor pra
// aba "Grades da música" sozinho — ele estava em "Meus markers" e teve que
// voltar na mão. Causa: pintar() rederivava a aba ativa de
// lerMemoria().somModo a CADA repintura (e toda ação repinta); se o disco
// ainda tinha um valor velho ("grades" de um clique/sessão anterior, com a
// gravação da troca pra "markers" ainda em trânsito — a ponte tem janela de
// boot e escritas pendentes), a repintura trocava a aba sob os pés do editor.
// Contrato novo: a aba ativa é ESTADO LOCAL da sessão de render — a memória
// dá só o valor inicial e continua guardando a preferência pro próximo open;
// repintura NUNCA rederiva a aba do disco.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");
var carregarVibe = raiz.carregarVibe;

// ---------------------------------------------------------------- DOM fake
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.type = ""; this.id = "";
  this.parentNode = null;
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

function criarDocumento() {
  return {
    head: new Elemento("head"), body: new Elemento("body"),
    createElement: function (t) { return new Elemento(t); },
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
function botaoPorTexto(no, trecho) {
  return tags(no, "button").filter(function (b) { return texto(b).indexOf(trecho) >= 0; })[0] || null;
}
function abaAtiva(no) {
  var abas = tags(no, "button").filter(function (b) { return b.getAttribute("role") === "tab"; });
  var on = abas.filter(function (b) { return b.getAttribute("aria-selected") === "true"; })[0];
  return on ? texto(on).replace(/\s+/g, " ").trim() : "";
}

// ------------------------------------------------------------- carregador
function ambienteSom(somModoNoDisco) {
  var doc = criarDocumento();
  var amb = carregarVibe(["som-ui.js"], { document: doc });
  var st = {
    mapa: { musicas: [], dur_s: 0 }, markers: [], sugestoes: [],
    mensagem: "", ocupado: false, erro: false, contexto: null, avisos: []
  };
  var assinante = null, gravacoes = [];
  amb.VIBE.ponte = {
    // o disco NUNCA muda durante o teste: simula a gravação em trânsito
    lerMemoria: function () { return { somModo: somModoNoDisco }; },
    salvarMemoria: function (patch) { gravacoes.push(patch); }
  };
  amb.VIBE.som = {
    assinar: function (cb) { assinante = cb; cb(st); return function () { assinante = null; }; },
    dados: function () { return st; },
    lerMeusCortes: function () {}, sugerirMais: function () {},
    adicionarSugestoes: function () {}, apagarMeusMarkers: function () {}, apagarGuiasDoPlugin: function () {},
    quantizar: function () {}, promoverDrop: function () {},
    abrirAnaliseAutomatica: function () {},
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
  amb.gravacoes = gravacoes;
  amb.emitir = function (patch) {
    var k;
    for (k in patch) { if (Object.prototype.hasOwnProperty.call(patch, k)) { st[k] = patch[k]; } }
    if (assinante) { assinante(st); }
  };
  return amb;
}

test("repintura por ação NÃO puxa o editor pra outra aba (disco velho dizendo 'grades')", function () {
  var amb = ambienteSom("grades");
  // memória do projeto abre em grades — valor inicial respeitado
  assert.equal(abaAtiva(amb.area), "Grades da música");
  // o editor clica em "Meus markers"…
  botaoPorTexto(amb.area, "Meus markers").click();
  assert.equal(abaAtiva(amb.area), "Meus markers");
  assert.ok(botaoPorTexto(amb.area, "Ler markers da timeline"), "o cartão de ler apareceu");
  // …e uma ação termina (Ler markers/quantizar atualiza o estado → repinta).
  // O disco ainda diz "grades" (gravação em trânsito): a aba NÃO pode pular.
  amb.emitir({ markers: [{ guid: "a", t: 1 }], mensagem: "1 marker lido" });
  assert.equal(abaAtiva(amb.area), "Meus markers",
    "a repintura rederivou a aba do disco e puxou o editor — o bug do dono");
  assert.ok(botaoPorTexto(amb.area, "Quantizar meus markers"),
    "o editor tem que continuar vendo o cartão de quantizar");
});

test("a preferência continua sendo gravada a cada troca de aba (pro próximo open)", function () {
  var amb = ambienteSom("markers");
  botaoPorTexto(amb.area, "Grades da música").click();
  botaoPorTexto(amb.area, "Meus markers").click();
  var somModos = amb.gravacoes.map(function (p) { return p && p.somModo; }).filter(Boolean);
  assert.deepEqual(somModos, ["grades", "markers"]);
});

test("sem preferência salva, abre em Meus markers", function () {
  var amb = ambienteSom(undefined);
  assert.equal(abaAtiva(amb.area), "Meus markers");
});
