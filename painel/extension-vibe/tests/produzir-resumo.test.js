"use strict";
// Etapa 7 «Resumo do evento» da aba «Produzir» (fatia F4.7).
// SPEC-PRODUZIR §2.7 (a tabela dos 7 estados), §3.1, §3.4 e §5 item 33;
// FEATURE-RESUMO-EVENTO §9 (EMENDA) e §7.5; DECISOES decisão 26.d (e 27).
//
// O que este arquivo trava com força:
//   - a etapa é um plugue MAGRO sobre o motor de takes-resumo.js: gerar passa
//     por VIBE.takesResumo.gerar (o ÚNICO call site de rodarPython, pinado
//     pelo pytest), e o material vem de takesNoDisco — a etapa nunca abre um
//     segundo caminho pro CLI nem pro disco;
//   - decisão 26.d: NADA dispara sozinho. iniciar() lê e publica; quem gera é
//     o clique. A checkbox da FILA é da F5 — fora desta fatia;
//   - decisão 20: takes novos viram SUGESTÃO 💡 numa etapa que continua VERDE
//     (sugestão nunca rebaixa), descartável com «ok assim» — só na sessão;
//   - o resultado mora na aba Takes: «ver na aba Takes» arma abrirNoResumo()
//     e navega com VIBE.nav.irAba("takes") — a única navegação da etapa;
//   - o estado vazio abre a etapa 3 da MESMA linha (abrirEtapa), sem navegar.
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
  this.isConnected = true;
}
Elemento.prototype.appendChild = function (f) { f.parentNode = this; this.children.push(f); return f; };
Elemento.prototype.insertBefore = function (f, ref) {
  var i = this.children.indexOf(ref);
  f.parentNode = this;
  if (i < 0) { this.children.push(f); } else { this.children.splice(i, 0, f); }
  return f;
};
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
Elemento.prototype.click = function () { if (this.listeners.click) { this.listeners.click(); } };
Object.defineProperty(Elemento.prototype, "firstChild", {
  get: function () { return this.children[0] || null; }
});
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});

function criarDocumento() {
  var head = new Elemento("head");
  var body = new Elemento("body");
  return {
    head: head, body: body,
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

function tags(no, tag, achados) {
  achados = achados || [];
  if (no.tagName === String(tag).toUpperCase()) { achados.push(no); }
  (no.children || []).forEach(function (f) { tags(f, tag, achados); });
  return achados;
}
function porClasse(no, classe, achados) {
  achados = achados || [];
  if (String(no.className || "").split(/\s+/).indexOf(classe) >= 0) { achados.push(no); }
  (no.children || []).forEach(function (f) { porClasse(f, classe, achados); });
  return achados;
}
function texto(no) {
  return String(no.textContent || "") + (no.children || []).map(texto).join(" ") +
    " " + String(no._html || "");
}
function limpo(no) { return texto(no).replace(/\s+/g, " ").trim(); }
function botaoPorTexto(no, trecho) {
  return tags(no, "button").filter(function (b) { return texto(b).indexOf(trecho) >= 0; })[0] || null;
}
function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }
// os objetos nascem dentro do vm do harness (outro realm): o round-trip JSON
// os traz pro realm do teste antes do deepEqual, que compara protótipos
function plano(x) { return JSON.parse(JSON.stringify(x)); }

// ---------------------------------------------------------------- fixtures
var PASTA = "C:/proj/x";
var RESUMO_PRONTO = {
  estado: "pronto",
  md: "# Resumo do evento\n\nParece uma formatura.\n",
  assinatura: ["A003.MOV@0.0", "A007.MOV@12.5"],
  takes_lidos: 2, custo_usd: 0.004
};
function manifestoCom(n) {
  var takes = [], i;
  var fontes = [["A003.MOV", 0], ["A007.MOV", 12.5], ["B012.MOV", 4]];
  for (i = 0; i < n; i++) {
    takes.push({ src: fontes[i][0], "in": fontes[i][1], out: fontes[i][1] + 2 });
  }
  return { acervo_nome: "Formatura", takes: takes };
}

// O ambiente: takes-resumo.js (o motor) + produzir.js (a casca) + a etapa.
// A ponte/env/ajustes/nav/recusa são fakes que só gravam o que foi pedido.
function ambiente(opts) {
  opts = opts || {};
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(
    ["takes-resumo.js", "produzir.js", "produzir-resumo.js"], { document: doc });
  amb.doc = doc;
  amb.chamadas = { python: [], toasts: [], irAba: [], recusa: [], cancelados: 0 };
  amb.mem = opts.memoria || { devProduzir: true };
  if (opts.takes !== undefined) {
    amb.mem.acervos = { "Formatura": "ACERVO_formatura_manifest.json" };
  }
  amb.arquivos = {};
  if (opts.takes !== undefined) {
    amb.arquivos[PASTA + "/ACERVO_formatura_manifest.json"] = manifestoCom(opts.takes);
  }
  if (opts.resumo) {
    amb.arquivos[PASTA + "/analise/resumo-evento.json"] = opts.resumo;
  }
  amb.VIBE.ponte = {
    BRAIN: "C:/app/brain",
    CANCELADO: { cancelado: true },
    pastaTrabalho: function () { return opts.semPasta ? "" : PASTA; },
    lerMemoria: function () { return amb.mem; },
    ocupado: function () { return !!opts.ocupado; },
    cancelar: function () { amb.chamadas.cancelados++; return Promise.resolve({}); },
    rodarPython: function (script, args, aoProgresso) {
      amb.chamadas.python.push({ script: String(script), args: args });
      amb.aoProgresso = aoProgresso;
      return new Promise(function (res, rej) { amb.resolver = res; amb.rejeitar = rej; });
    }
  };
  amb.VIBE.config = { BRAIN: "C:/app/brain" };
  amb.VIBE.env = {
    join: function (a, b) { return String(a) + "/" + String(b); },
    fs: {
      existsSync: function (p) { return Object.prototype.hasOwnProperty.call(amb.arquivos, p); },
      readFileSync: function (p) { return JSON.stringify(amb.arquivos[p]); }
    }
  };
  amb.VIBE.ajustes = {
    lerChave: function () { return opts.semChave ? "" : "sk-teste"; }
  };
  amb.VIBE.ui = { toast: function (m) { amb.chamadas.toasts.push(String(m)); } };
  amb.VIBE.nav = { irAba: function (a) { amb.chamadas.irAba.push(String(a)); } };
  amb.VIBE.recusa = {
    ir: function (destino, extras) {
      amb.chamadas.recusa.push([String(destino), extras && extras.foco]);
      return true;
    }
  };
  return amb;
}

function montar(opts) {
  var amb = ambiente(opts);
  amb.VIBE.produzirEtapas.resumo.iniciar();
  return amb;
}
function corpo(amb) { return amb.VIBE.produzirResumo.corpo(); }
function linha(amb) { return plano(amb.VIBE.produzir.dados().etapas.resumo); }

// ==================================================== 26.d: nada sozinho
test("iniciar() com takes e sem resumo NÃO dispara nada (decisão 26.d)", function () {
  var amb = montar({ takes: 2 });
  assert.equal(amb.chamadas.python.length, 0,
    "quem gera é o clique do editor, e mais nada");
  assert.equal(linha(amb).estado, "aberto");
});

// ==================================================== estado 1 · sem takes
test("sem takes: estado vazio com saída pra Decupagem — mesma linha, sem navegar",
  function () {
    var amb = montar({});
    assert.equal(linha(amb).estado, "aberto");
    var c = corpo(amb), txt = limpo(c);
    assert.ok(txt.indexOf("Ainda não há takes decupados.") >= 0, txt);
    assert.ok(txt.indexOf("O resumo nasce da decupagem — quando ela rodar, ele aparece aqui.") >= 0, txt);
    var b = botaoPorTexto(c, "ir para a Decupagem");
    assert.ok(b, "estado vazio com saída");
    b.click();
    assert.equal(amb.VIBE.produzir.dados().aberta, "decup",
      "abre a etapa 3 da MESMA linha");
    assert.equal(amb.VIBE.produzir.dados().modo, "fila",
      "abrir outra etapa não tira a aba do modo principal");
    assert.equal(amb.chamadas.irAba.length, 0, "sem trocar de aba");
  });

// ==================================================== estado 2 · sem resumo
test("sem resumo: o convite diz o que faz, com o N real — e gerar passa pelo motor",
  function () {
    var amb = montar({ takes: 2 });
    var c = corpo(amb), txt = limpo(c);
    assert.ok(txt.indexOf("lê os 2 takes já decupados e escreve uma interpretação " +
      "do que aconteceu · leva ~1 min · custa menos de 5 centavos.") >= 0, txt);
    var b = botaoPorTexto(c, "Gerar resumo deste acervo");
    assert.ok(b);
    b.click();
    assert.equal(amb.chamadas.python.length, 1);
    assert.ok(amb.chamadas.python[0].script.indexOf("resumo_evento_cli.py") >= 0,
      "o motor é o de sempre — chamado pelo takes-resumo, não por aqui");
    assert.deepEqual(plano(amb.chamadas.python[0].args),
      ["--pasta", PASTA, "--acervo", "Formatura"],
      "gerar pela primeira vez não força nada");
    assert.equal(linha(amb).estado, "rodando");
  });

// ==================================================== estado 3 · gerando
test("gerando: progresso REAL do PROGRESS k/n, cancelar de verdade — e parar() " +
  "não derruba a geração", function () {
    var amb = montar({ takes: 2 });
    botaoPorTexto(corpo(amb), "Gerar resumo deste acervo").click();
    amb.aoProgresso(2, 4, "resumindo bloco 2 de 4");
    var c = corpo(amb), txt = limpo(c);
    assert.ok(txt.indexOf("resumindo bloco 2 de 4") >= 0,
      "o texto do motor, não barra falsa: " + txt);
    assert.equal(linha(amb).estado, "rodando");
    // sair da aba NÃO cancela: a geração é do singleton e sobrevive
    amb.VIBE.produzirResumo.parar();
    assert.equal(amb.chamadas.cancelados, 0, "parar() nunca cancela geração");
    assert.equal(amb.VIBE.takesResumo.geracao(PASTA).rodando, true);
    amb.VIBE.produzirEtapas.resumo.iniciar();
    assert.equal(linha(amb).estado, "rodando", "reabrir encontra a geração viva");
    var atual = corpo(amb);
    var b = botaoPorTexto(atual, "cancelar");
    assert.ok(b, "o cancelar está na tela");
    var progresso = porClasse(atual, "pzr-progresso")[0];
    assert.ok(progresso && b.parentNode && b.parentNode.parentNode === progresso,
      "cancelar pertence ao progresso deste item manual");
    b.click();
    assert.equal(amb.chamadas.cancelados, 1, "cancelar chama a ponte");
  });

test("com outro trabalho rodando o botão espera: toast e nada roda", function () {
  var amb = montar({ takes: 2, ocupado: true });
  botaoPorTexto(corpo(amb), "Gerar resumo deste acervo").click();
  assert.equal(amb.chamadas.python.length, 0,
    "não dispara um segundo Python (a ponte só roda um por vez)");
  assert.equal(amb.chamadas.toasts.length, 1);
  assert.ok(amb.chamadas.toasts[0].indexOf("outro trabalho") >= 0);
  assert.equal(linha(amb).estado, "aberto", "a linha não mente «rodando»");
});

// ==================================================== estado 4 · pronto
test("pronto: verde com o ponteiro — o texto mora na aba Takes", async function () {
  var amb = montar({ takes: 2, resumo: RESUMO_PRONTO });
  assert.equal(linha(amb).estado, "verde");
  assert.equal(linha(amb).resumo, "pronto · o texto mora na aba Takes");
  var c = corpo(amb), txt = limpo(c);
  assert.ok(txt.indexOf("Resumo do evento pronto") >= 0, txt);
  var ver = botaoPorTexto(c, "ver na aba Takes");
  assert.ok(ver);
  ver.click();
  assert.deepEqual(plano(amb.chamadas.irAba), ["takes"],
    "a única navegação da etapa");
  // e a sub-aba certa: a PRÓXIMA montagem da aba Takes nasce no resumo
  var body = new Elemento("div");
  var grid = new Elemento("div"); grid.className = "tk-grid";
  body.appendChild(grid);
  amb.VIBE.takesResumo.montarSubAba(body, { pasta: PASTA, takes: [] });
  var abas = tags(body, "button").filter(function (b) {
    return b.getAttribute("aria-selected") === "true";
  });
  assert.ok(limpo(abas[0]).indexOf("Resumo do evento") >= 0,
    "abrirNoResumo() armou a sub-aba certa, não o grid");
});

test("regerar FORÇA (o material pode não ter mudado)", function () {
  var amb = montar({ takes: 2, resumo: RESUMO_PRONTO });
  botaoPorTexto(corpo(amb), "refazer resumo").click();
  assert.equal(amb.chamadas.python.length, 1);
  assert.deepEqual(plano(amb.chamadas.python[0].args),
    ["--pasta", PASTA, "--acervo", "Formatura", "--forcar"]);
});

test("a conclusão pinta a linha verde sem clique nenhum", async function () {
  var amb = montar({ takes: 2 });
  botaoPorTexto(corpo(amb), "Gerar resumo deste acervo").click();
  amb.resolver({ resumo: RESUMO_PRONTO });
  await tick();
  assert.equal(linha(amb).estado, "verde");
  assert.equal(linha(amb).resumo, "pronto · o texto mora na aba Takes");
});

// ==================================================== estado 5 · desatualizado
test("desatualizado: sugestão 💡 numa etapa que segue VERDE (nunca rebaixa) — " +
  "e «ok assim» apaga só na sessão", function () {
    var amb = montar({ takes: 3, resumo: RESUMO_PRONTO });
    assert.equal(linha(amb).estado, "verde", "sugestão nunca rebaixa (decisão 20)");
    assert.equal(linha(amb).resumo, "💡 1 take novo desde o resumo");
    var c = corpo(amb), txt = limpo(c);
    assert.ok(txt.indexOf("💡 1 take novo desde este resumo.") >= 0, txt);
    assert.ok(botaoPorTexto(c, "refazer resumo"), txt);
    assert.ok(botaoPorTexto(c, "ver na aba Takes"), "o ponteiro pra Takes continua");
    botaoPorTexto(c, "ok assim").click();
    assert.equal(linha(amb).resumo, "pronto · o texto mora na aba Takes",
      "descartada, a sugestão sai da linha");
    // «ok assim» é da SESSÃO: sair da aba e voltar traz a sugestão de novo
    amb.VIBE.produzirResumo.parar();
    amb.VIBE.produzirEtapas.resumo.iniciar();
    assert.equal(linha(amb).resumo, "💡 1 take novo desde o resumo");
  });

test("material novo chegando por fora acende a sugestão sem clique nenhum",
  function () {
    var amb = montar({ takes: 2, resumo: RESUMO_PRONTO });
    assert.equal(linha(amb).resumo, "pronto · o texto mora na aba Takes");
    // a decupagem rodou de novo: mais um take no manifest do disco
    amb.arquivos[PASTA + "/ACERVO_formatura_manifest.json"] = manifestoCom(3);
    amb.VIBE.produzir.marcarEtapa("decup", { estado: "verde", resumo: "decupado" });
    assert.equal(linha(amb).resumo, "💡 1 take novo desde o resumo",
      "a etapa reagiu à publicação da linha, sem laço");
    // e a mesma publicação de novo não muda nada (anti-laço do sincronizar)
    amb.VIBE.produzir.marcarEtapa("decup", { estado: "verde", resumo: "decupado" });
    assert.equal(linha(amb).resumo, "💡 1 take novo desde o resumo");
  });

// ==================================================== estado 6 · sem chave
test("sem chave: explica e manda pros Ajustes — sem bloquear nada", function () {
  var amb = montar({ takes: 2, semChave: true });
  assert.equal(linha(amb).estado, "aberto");
  var c = corpo(amb), txt = limpo(c);
  assert.ok(txt.indexOf("O resumo usa a mesma IA do Diretor e precisa da chave " +
    "OPENROUTER_API_KEY.") >= 0, txt);
  var b = botaoPorTexto(c, "abrir Ajustes");
  assert.ok(b);
  b.click();
  assert.deepEqual(plano(amb.chamadas.recusa), [["config", ".ajt-key"]],
    "reusa o VIBE.recusa que já existe, com o foco na chave");
});

test("com resumo no disco a falta de chave não esconde o que já existe", function () {
  var amb = montar({ takes: 2, resumo: RESUMO_PRONTO, semChave: true });
  assert.equal(linha(amb).estado, "verde",
    "o resumo pronto continua anunciado — a chave só falta pra REGERAR");
});

// ==================================================== estado 7 · falhou
test("falhou: o motivo em português e o gesto de tentar de novo", async function () {
  var amb = montar({ takes: 2 });
  botaoPorTexto(corpo(amb), "Gerar resumo deste acervo").click();
  amb.rejeitar(new Error("a rede caiu no meio"));
  await tick();
  assert.equal(linha(amb).estado, "falhou");
  var c = corpo(amb), txt = limpo(c);
  assert.ok(txt.indexOf("a rede caiu no meio") >= 0, "o motivo real: " + txt);
  var b = botaoPorTexto(c, "tentar de novo");
  assert.ok(b);
  b.click();
  assert.equal(amb.chamadas.python.length, 2, "tentar de novo roda o motor de novo");
});

test("falha com resumo anterior: diz que ele continua na aba Takes", async function () {
  var amb = montar({ takes: 2, resumo: RESUMO_PRONTO });
  botaoPorTexto(corpo(amb), "refazer resumo").click();
  amb.rejeitar(new Error("a IA não respondeu"));
  await tick();
  assert.equal(linha(amb).estado, "falhou");
  var txt = limpo(corpo(amb));
  assert.ok(txt.indexOf("O resumo anterior continua inteiro na aba Takes") >= 0,
    "falha não apaga nada: " + txt);
});

// ==================================================== honestidade
test("a etapa publica só a própria linha e não toca as vizinhas", function () {
  var amb = montar({ takes: 2 });
  botaoPorTexto(corpo(amb), "Gerar resumo deste acervo").click();
  assert.deepEqual(plano(Object.keys(amb.VIBE.produzir.dados().etapas)), ["resumo"]);
});

test("a etapa não grava memória nenhuma: a verdade é o disco do resumo", function () {
  var amb = montar({ takes: 3, resumo: RESUMO_PRONTO });
  botaoPorTexto(corpo(amb), "ok assim").click();
  botaoPorTexto(corpo(amb), "ver na aba Takes").click();
  assert.equal(amb.VIBE.ponte.salvarMemoria, undefined,
    "o fake nem oferece salvarMemoria — e ninguém sentiu falta");
});
