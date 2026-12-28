"use strict";
// Os 7 estados da sub-aba «Resumo do evento» (spec §7.5) + a citação clicável
// (§7.4). Gramática da decisão 20: anúncio e sugestão, NUNCA gate — nenhum
// destes estados bloqueia coisa alguma na aba Takes.
//
// A conta de «desatualizado» é do painel: o `.json` guarda a `assinatura` do
// material (a mesma identidade de take do motor: "<src>@<in com 1 decimal>") e
// o painel compara com os takes que tem em memória. Só conta como novidade o
// take que o resumo NUNCA viu — a aba mostra um recorte (acervos marcados) e o
// CLI lê o projeto inteiro, então take que sumiu do recorte não vira sugestão
// fantasma.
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
  this.isConnected = true;   // igual ao DOM real; vira false quando desmonta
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
  return String(no.textContent || "") + (no.children || []).map(texto).join(" ") +
    " " + String(no._html || "");
}
function botaoPorTexto(no, trecho) {
  return tags(no, "button").filter(function (b) { return texto(b).indexOf(trecho) >= 0; })[0] || null;
}

// ---------------------------------------------------------------- ambiente
function ambiente(extras) {
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(["takes-resumo.js"], { document: doc });
  amb.doc = doc;
  Object.keys(extras || {}).forEach(function (k) { amb.VIBE[k] = extras[k]; });
  return amb;
}

function take(src, entrada, mais) {
  var t = { src: src, out: Number(entrada) + 2, origem: "movimento", pilha: "ouro" };
  t["in"] = Number(entrada);
  Object.keys(mais || {}).forEach(function (k) { t[k] = mais[k]; });
  return t;
}

var RESUMO_PRONTO = {
  estado: "pronto",
  md: "# Resumo do evento\n\n## Visão geral\n\nParece uma formatura.\n\n---\n\n*Resumo gerado por `x` · US$ 0,004*\n",
  assinatura: ["A003.MOV@0.0", "A007.MOV@12.5"],
  takes_lidos: 2, custo_usd: 0.004
};

// ---------------------------------------------------------------- assinatura
test("novosDesde conta só o take que o resumo nunca viu", function () {
  var R = ambiente().VIBE.takesResumo;
  var takes = [take("A003.MOV", 0), take("A007.MOV", 12.5), take("B012.MOV", 4)];
  assert.equal(R.novosDesde(RESUMO_PRONTO.assinatura, takes), 1);
  assert.equal(R.novosDesde(RESUMO_PRONTO.assinatura, takes.slice(0, 2)), 0,
    "material igual = zero novidade");
  assert.equal(R.novosDesde(RESUMO_PRONTO.assinatura, []), 0);
});

test("resumo gravado SEM assinatura não vira sugestão mentirosa", function () {
  var R = ambiente().VIBE.takesResumo;
  var takes = [take("A003.MOV", 0), take("B012.MOV", 4)];
  // .json de schema antigo (ou editado à mão): sem a lista, o painel não tem
  // como saber o que o resumo viu — e chutar «2 takes novos» seria mentira
  assert.equal(R.novosDesde(undefined, takes), 0);
  assert.equal(R.novosDesde([], takes), 0);
  assert.equal(R.estado({ takes: takes, dados: { md: "# Resumo do evento" } }), "pronto");
});

test("fala e descartados não contam como take novo (o motor não os lê)", function () {
  var R = ambiente().VIBE.takesResumo;
  var takes = [
    take("A003.MOV", 0), take("A007.MOV", 12.5),
    take("A003.MOV", 30, { origem: "fala" }),
    take("B099.MOV", 1, { pilha: "lixo" })
  ];
  assert.equal(R.novosDesde(RESUMO_PRONTO.assinatura, takes), 0,
    "senão a sugestão 💡 nasceria acesa para sempre");
});

// ---------------------------------------------------------------- os 7 estados
test("os 7 estados da spec §7.5 saem na ordem certa", function () {
  var R = ambiente().VIBE.takesResumo;
  var dois = [take("A003.MOV", 0), take("A007.MOV", 12.5)];

  assert.equal(R.estado({ takes: [], dados: null }), "sem-decupagem");
  assert.equal(R.estado({ takes: dois, dados: null, temChave: true }), "sem-resumo");
  assert.equal(R.estado({ takes: dois, dados: null, temChave: false }), "sem-chave");
  assert.equal(R.estado({ takes: dois, dados: null, gerando: true }), "gerando");
  assert.equal(R.estado({ takes: dois, dados: RESUMO_PRONTO, temChave: true }), "pronto");
  assert.equal(R.estado({ takes: dois.concat([take("B012.MOV", 4)]),
    dados: RESUMO_PRONTO, temChave: true }), "desatualizado");
  assert.equal(R.estado({ takes: dois, dados: null, erro: "a IA não respondeu" }), "falhou");
  assert.equal(R.estado({ takes: dois, dados: RESUMO_PRONTO, semChave: true }), "sem-chave",
    "a tentativa que volta sem chave manda no estado, mesmo com resumo no disco");
});

test("«ok assim» descarta a sugestão sem apagar nada (decisão 20)", function () {
  var R = ambiente().VIBE.takesResumo;
  var takes = [take("A003.MOV", 0), take("A007.MOV", 12.5), take("B012.MOV", 4)];
  assert.equal(R.estado({ takes: takes, dados: RESUMO_PRONTO }), "desatualizado");
  assert.equal(R.estado({ takes: takes, dados: RESUMO_PRONTO, okAssim: true }), "pronto");
});

test("gerando manda em tudo: nada some da tela enquanto a IA escreve", function () {
  var R = ambiente().VIBE.takesResumo;
  assert.equal(R.estado({ takes: [], dados: null, gerando: true, erro: "erro velho" }), "gerando");
});

// ---------------------------------------------------------------- render
function render(ctx, extras) {
  var amb = ambiente(extras);
  var host = new Elemento("div");
  amb.VIBE.takesResumo.render(host, ctx);
  return { host: host, VIBE: amb.VIBE, texto: texto(host).replace(/\s+/g, " ") };
}

test("sem decupagem: explica e oferece a saída, sem culpar o editor", function () {
  var r = render({ takes: [], dados: null });
  assert.ok(r.texto.indexOf("Ainda não há takes decupados") >= 0);
  assert.ok(r.texto.indexOf("O resumo nasce da decupagem — quando ela rodar, ele aparece aqui.") >= 0);
  assert.ok(botaoPorTexto(r.host, "Ir para Produzir ▸ Decupagem"), "estado vazio com saída");
});

test("sem resumo: o convite diz o que vai fazer, quanto demora e quanto custa", function () {
  var pedidos = [];
  var r = render({ takes: [take("A003.MOV", 0), take("A007.MOV", 12.5)], temChave: true,
    dados: null, aoGerar: function (forcar) { pedidos.push(!!forcar); } });
  assert.ok(r.texto.indexOf("2 takes já decupados") >= 0, "diz quantos takes vai ler");
  assert.ok(r.texto.indexOf("leva ~1 min") >= 0);
  assert.ok(r.texto.indexOf("custa menos de 5 centavos") >= 0);
  var b = botaoPorTexto(r.host, "Gerar resumo deste acervo");
  assert.ok(b, "o botão manual está sempre disponível");
  b.click();
  assert.deepEqual(pedidos, [false], "gerar pela primeira vez não força nada");
});

test("gerando: progresso real do PROGRESS k/n e cancelar", function () {
  var cancelados = 0;
  var r = render({ takes: [take("A003.MOV", 0)], dados: null, gerando: true,
    progresso: "resumindo bloco 2 de 4", progressoK: 2, progressoN: 4,
    aoCancelar: function () { cancelados++; } });
  assert.ok(r.texto.indexOf("resumindo bloco 2 de 4") >= 0, "o texto do motor, não barra falsa");
  var b = botaoPorTexto(r.host, "Cancelar");
  assert.ok(b);
  b.click();
  assert.equal(cancelados, 1);
});

test("pronto: o .md renderizado e o gesto de regerar", function () {
  var pedidos = [];
  var r = render({ takes: [take("A003.MOV", 0), take("A007.MOV", 12.5)], dados: RESUMO_PRONTO,
    temChave: true, aoGerar: function (forcar) { pedidos.push(!!forcar); } });
  assert.ok(r.texto.indexOf("<h3>Resumo do evento</h3>") >= 0, "o documento aparece renderizado");
  assert.ok(r.texto.indexOf("US$ 0,004") >= 0, "o rodapé de proveniência continua visível");
  var b = botaoPorTexto(r.host, "Refazer resumo");
  assert.ok(b);
  b.click();
  assert.deepEqual(pedidos, [true], "regerar FORÇA (o material pode não ter mudado)");
});

test("desatualizado: sugestão 💡 com o número real, e o resumo antigo inteiro", function () {
  var okAssim = 0;
  var takes = [take("A003.MOV", 0), take("A007.MOV", 12.5),
    take("B012.MOV", 4), take("B013.MOV", 9)];
  var r = render({ takes: takes, dados: RESUMO_PRONTO, temChave: true,
    aoOkAssim: function () { okAssim++; } });
  assert.ok(r.texto.indexOf("2 takes novos desde este resumo") >= 0,
    "o número exato é copy melhor que a palavra «desatualizado»");
  assert.ok(r.texto.indexOf("💡") >= 0, "é sugestão, não gate");
  assert.ok(r.texto.indexOf("<h3>Resumo do evento</h3>") >= 0,
    "o resumo antigo NÃO desbota nem some");
  assert.ok(botaoPorTexto(r.host, "Refazer resumo"));
  var b = botaoPorTexto(r.host, "Ok assim");
  assert.ok(b, "a sugestão é descartável");
  b.click();
  assert.equal(okAssim, 1);
});

test("sem chave: manda pras Configurações e avisa que nada mais depende disso", function () {
  var idas = [];
  var r = render({ takes: [take("A003.MOV", 0)], dados: null, temChave: false },
    { recusa: { ir: function (destino, extras) { idas.push([destino, extras && extras.foco]); return true; } } });
  assert.ok(r.texto.indexOf("O resumo usa a mesma IA do Diretor e precisa da chave OPENROUTER_API_KEY") >= 0);
  assert.ok(r.texto.indexOf("Nada mais da aba Takes depende disso") >= 0);
  var b = botaoPorTexto(r.host, "Abrir Configurações");
  assert.ok(b);
  b.click();
  assert.equal(idas.length, 1);
  assert.equal(idas[0][0], "config", "reusa o VIBE.recusa que já existe");
});

test("falhou: motivo em português, gesto de retomar e o resumo antigo intacto", function () {
  var tentativas = 0;
  var r = render({ takes: [take("A003.MOV", 0), take("A007.MOV", 12.5)], dados: RESUMO_PRONTO,
    erro: "a IA não respondeu desta vez", aoGerar: function () { tentativas++; } });
  assert.ok(r.texto.indexOf("a IA não respondeu desta vez") >= 0, "o motivo real, em português");
  assert.ok(r.texto.indexOf("Seus takes estão intactos") >= 0);
  assert.ok(r.texto.indexOf("<h3>Resumo do evento</h3>") >= 0,
    "falha NÃO apaga o resumo que já existia");
  var b = botaoPorTexto(r.host, "Tentar de novo");
  assert.ok(b);
  b.click();
  assert.equal(tentativas, 1);
});

// ---------------------------------------------------------------- citação clicável
test("clicar na citação cai na busca da Takes que já existe (§7.4)", function () {
  var buscas = [];
  var amb = ambiente({ views: { takes: { buscarPorFonte: function (src) { buscas.push(src); return true; } } },
    ui: { toast: function () {} } });
  var host = new Elemento("div");
  var citados = [];
  amb.VIBE.takesResumo.render(host, { takes: [take("A003.MOV", 0)], dados: RESUMO_PRONTO,
    aoCitar: function (src) { citados.push(src); } });
  var doc = tags(host, "div").filter(function (d) {
    return String(d.className || "").indexOf("tkr-doc") >= 0;
  })[0];
  assert.ok(doc, "o documento é o dono do clique (delegação: 1 ouvinte por pintura)");
  var chip = new Elemento("button");
  chip.className = "tkr-cit";
  chip.setAttribute("data-btn", "citacao");
  chip.setAttribute("data-src", "A026");
  chip.parentNode = doc;
  doc.listeners.click({ target: chip });
  assert.deepEqual(citados, ["A026"], "a citação avisa quem montou a sub-aba");
});

// ---------------------------------------------------------------- a sub-aba
function corpoDaTakes() {
  var body = new Elemento("div");
  var srch = new Elemento("div"); srch.className = "tk-srch";
  var filtros = new Elemento("div"); filtros.className = "tk-filtros";
  var grid = new Elemento("div"); grid.className = "tk-grid";
  body.appendChild(srch); body.appendChild(filtros); body.appendChild(grid);
  return { body: body, srch: srch, filtros: filtros, grid: grid };
}
function abaAtiva(no) {
  var abas = tags(no, "button").filter(function (b) { return b.getAttribute("role") === "tab"; });
  var on = abas.filter(function (b) { return b.getAttribute("aria-selected") === "true"; })[0];
  return on ? texto(on).replace(/\s+/g, " ").trim() : "";
}

function montada(temResumoNoDisco, extras) {
  var amb = ambiente(extras);
  amb.VIBE.env = {
    join: function (a, b) { return String(a) + "/" + String(b); },
    fs: {
      existsSync: function () { return !!temResumoNoDisco; },
      readFileSync: function () { return JSON.stringify(RESUMO_PRONTO); }
    }
  };
  var corpo = corpoDaTakes();
  amb.corpo = corpo;
  amb.VIBE.takesResumo.montarSubAba(corpo.body, {
    pasta: "C:/proj/_decupar/x",
    takes: [take("A003.MOV", 0), take("A007.MOV", 12.5)]
  });
  return amb;
}

test("a sub-aba nasce em Takes e não muda nada do que já estava lá", function () {
  var amb = montada(false);
  var body = amb.corpo.body;
  assert.ok(String(body.children[0].className).indexOf("som-modos") >= 0,
    "o controle segmentado é o mesmo do Som (ARIA e acento teal)");
  assert.equal(abaAtiva(body), "Takes · 2");
  assert.equal(amb.corpo.grid.style.display || "", "", "o grid continua na tela");
});

test("trocar para «Resumo do evento» esconde busca, filtros e grid — e volta inteiro", function () {
  var amb = montada(false);
  var body = amb.corpo.body;
  botaoPorTexto(body, "Resumo do evento").click();
  assert.equal(abaAtiva(body), "Resumo do evento");
  assert.equal(amb.corpo.srch.style.display, "none");
  assert.equal(amb.corpo.filtros.style.display, "none");
  assert.equal(amb.corpo.grid.style.display, "none");
  assert.ok(botaoPorTexto(body, "Gerar resumo deste acervo"), "sem resumo no disco, o convite aparece");

  botaoPorTexto(body, "Takes").click();
  assert.equal(abaAtiva(body), "Takes · 2");
  assert.equal(amb.corpo.srch.style.display, "", "a aba Takes volta exatamente como estava");
  assert.equal(amb.corpo.grid.style.display, "");
});

test("citação clicada volta pra Takes com a busca já filtrada (§7.4)", function () {
  var buscas = [];
  var amb = montada(true, {
    views: { takes: { buscarPorFonte: function (src) { buscas.push(src); return true; } } },
    ui: { toast: function () {} }
  });
  var body = amb.corpo.body;
  botaoPorTexto(body, "Resumo do evento").click();
  var doc = tags(body, "div").filter(function (d) {
    return String(d.className || "").indexOf("tkr-doc") >= 0;
  })[0];
  assert.ok(doc, "o resumo do disco foi renderizado");
  var chip = new Elemento("button");
  chip.setAttribute("data-btn", "citacao");
  chip.setAttribute("data-src", "A026");
  chip.parentNode = doc;
  doc.listeners.click({ target: chip });
  assert.deepEqual(buscas, ["A026"], "reusa a busca da aba Takes, sem DOM novo");
  assert.equal(abaAtiva(body), "Takes · 2", "e leva o editor de volta pro grid");
  assert.equal(amb.corpo.grid.style.display, "");
});

test("com outro trabalho rodando, o botão espera — nunca derruba nem enfileira", function () {
  var chamadas = 0;
  var avisos = [];
  var amb = montada(false, {
    ponte: {
      BRAIN: "C:/app/brain",
      ocupado: function () { return true; },
      rodarPython: function () { chamadas++; return Promise.resolve({}); }
    },
    ui: { toast: function (msg) { avisos.push(String(msg)); } }
  });
  amb.VIBE.config = { BRAIN: "C:/app/brain" };
  var body = amb.corpo.body;
  botaoPorTexto(body, "Resumo do evento").click();
  botaoPorTexto(body, "Gerar resumo deste acervo").click();
  assert.equal(chamadas, 0, "não dispara um segundo Python (a ponte só roda um por vez)");
  assert.equal(avisos.length, 1);
  assert.ok(avisos[0].indexOf("outro trabalho") >= 0, "e explica em português por que esperou");
});

// ------------------------------------------------- a geração sobrevive ao remount
// A geração leva de 15s a 2,5min. Nesse tempo o editor sai da aba Takes e volta,
// ou a decupagem repinta a aba sozinha (evento decupagemAtualizada). Se o estado
// «gerando» morresse junto com a montagem, o progresso e o «Cancelar» sumiriam —
// contra o estado 3 do §7.5, que tem que estar sempre visível enquanto roda.
function pontePassoAPasso() {
  var p = { resolver: null, rejeitar: null, aoProgresso: null, cancelados: 0, chamadas: [] };
  p.ponte = {
    BRAIN: "C:/app/brain",
    CANCELADO: { cancelado: true },
    ocupado: function () { return false; },
    cancelar: function () { p.cancelados++; return Promise.resolve({ confirmado: true }); },
    rodarPython: function (script, args, aoProgresso) {
      p.chamadas.push({ script: script, args: args });
      p.aoProgresso = aoProgresso;
      return new Promise(function (res, rej) { p.resolver = res; p.rejeitar = rej; });
    }
  };
  return p;
}
function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }

function ambienteComDisco(temResumoNoDisco, extras) {
  var amb = ambiente(extras);
  amb.VIBE.env = {
    join: function (a, b) { return String(a) + "/" + String(b); },
    fs: {
      existsSync: function () { return !!temResumoNoDisco; },
      readFileSync: function () { return JSON.stringify(RESUMO_PRONTO); }
    }
  };
  return amb;
}
function montarEm(amb, view) {
  var corpo = corpoDaTakes();
  amb.VIBE.takesResumo.montarSubAba(corpo.body, view);
  return corpo;
}
function desmontar(corpo) {
  // o que montarCorpo faz de verdade: o corpo antigo sai do documento
  corpo.body.isConnected = false;
  corpo.body.children.forEach(function (f) { f.isConnected = false; });
}

test("gerando sobrevive ao remount da aba Takes: progresso e Cancelar na tela nova",
  async function () {
    var avisos = [];
    var p = pontePassoAPasso();
    var amb = ambienteComDisco(false, { ponte: p.ponte,
      ui: { toast: function (msg) { avisos.push(String(msg)); } } });
    var view = { pasta: "C:/proj/_decupar/x",
      takes: [take("A003.MOV", 0), take("A007.MOV", 12.5)] };

    var antigo = montarEm(amb, view);
    botaoPorTexto(antigo.body, "Resumo do evento").click();
    botaoPorTexto(antigo.body, "Gerar resumo deste acervo").click();
    assert.equal(p.chamadas.length, 1);
    assert.ok(String(p.chamadas[0].script).indexOf("resumo_evento_cli.py") >= 0);
    assert.ok(texto(antigo.body).indexOf("Lendo seus takes") >= 0);

    p.aoProgresso(2, 4, "resumindo bloco 2 de 4");
    assert.ok(texto(antigo.body).indexOf("resumindo bloco 2 de 4") >= 0);

    // o editor sai da aba e volta: corpo novo, montagem nova, MESMA geração
    desmontar(antigo);
    var novo = montarEm(amb, view);
    botaoPorTexto(novo.body, "Resumo do evento").click();
    assert.ok(texto(novo.body).indexOf("Lendo seus takes") >= 0,
      "a aba nova mostra que a IA continua escrevendo");
    assert.ok(texto(novo.body).indexOf("resumindo bloco 2 de 4") >= 0,
      "com o progresso real de onde a geração está");

    p.aoProgresso(3, 4, "costurando o resumo");
    assert.ok(texto(novo.body).indexOf("costurando o resumo") >= 0,
      "o progresso continua chegando na montagem viva");

    var cancelar = botaoPorTexto(novo.body, "Cancelar");
    assert.ok(cancelar, "o Cancelar da tela nova existe");
    cancelar.click();
    assert.equal(p.cancelados, 1, "e cancela de verdade");

    p.resolver({ resumo: RESUMO_PRONTO });
    await tick();
    assert.ok(texto(novo.body).indexOf("<h3>Resumo do evento</h3>") >= 0,
      "o resumo pronto pinta na montagem viva");
    assert.ok(texto(antigo.body).indexOf("<h3>Resumo do evento</h3>") < 0,
      "e a montagem velha, já fora do documento, não é tocada");
    assert.equal(avisos.filter(function (m) { return m.indexOf("pronto") >= 0; }).length, 1,
      "o anúncio de pronto sai uma vez só");
  });

test("sem montagem viva na tela, a geração termina calada e o próximo open mostra",
  async function () {
    var p = pontePassoAPasso();
    var amb = ambienteComDisco(false, { ponte: p.ponte, ui: { toast: function () {} } });
    var view = { pasta: "C:/proj/_decupar/x", takes: [take("A003.MOV", 0)] };

    var antigo = montarEm(amb, view);
    botaoPorTexto(antigo.body, "Resumo do evento").click();
    botaoPorTexto(antigo.body, "Gerar resumo deste acervo").click();
    desmontar(antigo);                       // o editor fechou a aba Takes

    p.resolver({ resumo: RESUMO_PRONTO });
    await tick();
    assert.ok(texto(antigo.body).indexOf("<h3>Resumo do evento</h3>") < 0,
      "DOM fora do documento não é repintado");

    var novo = montarEm(amb, view);
    botaoPorTexto(novo.body, "Resumo do evento").click();
    assert.ok(texto(novo.body).indexOf("<h3>Resumo do evento</h3>") >= 0,
      "quem abre depois encontra o resumo que a geração deixou pronto");
    assert.ok(!botaoPorTexto(novo.body, "Cancelar"), "e nada de progresso fantasma");
  });

test("falha durante o remount: o motivo aparece na tela nova, sem perder o que existia",
  async function () {
    var p = pontePassoAPasso();
    var amb = ambienteComDisco(true, { ponte: p.ponte, ui: { toast: function () {} } });
    var view = { pasta: "C:/proj/_decupar/x", takes: [take("A003.MOV", 0)] };

    var antigo = montarEm(amb, view);
    botaoPorTexto(antigo.body, "Resumo do evento").click();
    botaoPorTexto(antigo.body, "Refazer resumo").click();
    desmontar(antigo);
    var novo = montarEm(amb, view);
    botaoPorTexto(novo.body, "Resumo do evento").click();

    p.rejeitar(new Error("a rede caiu no meio"));
    await tick();
    var lido = texto(novo.body);
    assert.ok(lido.indexOf("a rede caiu no meio") >= 0, "o motivo real chega na tela nova");
    assert.ok(lido.indexOf("<h3>Resumo do evento</h3>") >= 0,
      "e o resumo que já existia no disco continua inteiro");
    assert.ok(botaoPorTexto(novo.body, "Tentar de novo"));
  });

// ------------------------------------------------- as portas da etapa (F4.7)
// A etapa 7 da aba Produzir é um plugue MAGRO sobre o motor daqui: ela nunca
// chama rodarPython nem lê o disco do resumo por conta própria (o pytest pina
// que o motor tem UM call site). Estas portas são o que ela enxerga:
// gerar/cancelar (os gestos), geracao (a janela pro singleton), assinarGeracao
// (as notícias), takesNoDisco (o material SEM a aba Takes montada) e
// abrirNoResumo (o «ver na aba Takes» que cai na sub-aba certa).

test("assinarGeracao avisa no começo, no progresso, no fim — e a desinscrição cala",
  async function () {
    var p = pontePassoAPasso();
    var amb = ambienteComDisco(false, { ponte: p.ponte, ui: { toast: function () {} } });
    var R = amb.VIBE.takesResumo;
    var noticias = 0;
    var largar = R.assinarGeracao(function () { noticias++; });
    R.gerar("C:/proj/x", false);
    assert.equal(noticias, 1, "começar a gerar é notícia");
    p.aoProgresso(2, 4, "resumindo bloco 2 de 4");
    assert.equal(noticias, 2, "cada PROGRESS é notícia");
    p.resolver({ resumo: RESUMO_PRONTO });
    await tick();
    assert.equal(noticias, 3, "concluir é notícia");
    largar();
    R.gerar("C:/proj/x", true);
    assert.equal(noticias, 3, "quem largou não ouve mais nada");
  });

test("a falha e o recado também são notícia (a etapa repinta sem adivinhar)",
  async function () {
    var p = pontePassoAPasso();
    var amb = ambienteComDisco(false, { ponte: p.ponte, ui: { toast: function () {} } });
    var R = amb.VIBE.takesResumo;
    var noticias = 0;
    R.assinarGeracao(function () { noticias++; });
    R.gerar("", false);                       // sem pasta: o recado avisa
    assert.equal(noticias, 1, "o recado é notícia");
    R.gerar("C:/proj/x", false);
    assert.equal(noticias, 2);
    p.rejeitar(new Error("a rede caiu no meio"));
    await tick();
    assert.equal(noticias, 3, "a falha é notícia");
    assert.equal(R.geracao("C:/proj/x").saida.erro, "a rede caiu no meio");
  });

test("geracao(pasta) é a janela pro singleton — por pasta, sem vazar de projeto",
  async function () {
    var p = pontePassoAPasso();
    var amb = ambienteComDisco(false, { ponte: p.ponte, ui: { toast: function () {} } });
    var R = amb.VIBE.takesResumo;
    assert.deepEqual(plano(R.geracao("C:/proj/x")),
      { rodando: false, progresso: "", k: 0, n: 0, saida: null });
    R.gerar("C:/proj/x", false);
    p.aoProgresso(2, 4, "resumindo bloco 2 de 4");
    var g = R.geracao("C:/proj/x");
    assert.equal(g.rodando, true);
    assert.equal(g.progresso, "resumindo bloco 2 de 4");
    assert.equal(g.k, 2);
    assert.equal(g.n, 4);
    assert.equal(R.geracao("D:/outro/projeto").rodando, false,
      "outro projeto não herda a geração");
    p.resolver({ resumo: RESUMO_PRONTO });
    await tick();
    g = R.geracao("C:/proj/x");
    assert.equal(g.rodando, false);
    assert.equal(g.saida.dados.md, RESUMO_PRONTO.md, "a saída fica na janela");
    assert.equal(R.geracao("D:/outro/projeto").saida, null,
      "e também é por pasta");
  });

// ---------------------------------------------------------------- takesNoDisco
// O leitor espelha coletar() do CLI (mem.acervos -> manifests; legado:
// mem.decupagens.movimento -> DECUPADO_OURO_manifest.json) — e NÃO filtra por
// origem/pilha de propósito: o motor lê os manifests inteiros, e filtrar aqui
// acenderia a sugestão fantasma do risco R4.
// os objetos nascem dentro do vm do harness (outro realm): o round-trip JSON
// os traz pro realm do teste antes do deepEqual, que compara protótipos
function plano(x) { return JSON.parse(JSON.stringify(x)); }
function discoDeManifests(mem, arquivos) {
  var amb = ambiente({ ponte: { lerMemoria: function () { return mem; } } });
  amb.VIBE.env = {
    join: function (a, b) { return String(a) + "/" + String(b); },
    fs: {
      existsSync: function (p) { return Object.prototype.hasOwnProperty.call(arquivos, p); },
      readFileSync: function (p) { return JSON.stringify(arquivos[p]); }
    }
  };
  return amb;
}
function identidade(t) {
  return String(t.src) + "@" + Number(t["in"]).toFixed(1);
}

test("takesNoDisco lê o mapa de acervos e casa com a assinatura do CLI", function () {
  var amb = discoDeManifests(
    { acervos: { "Formatura": "ACERVO_formatura_manifest.json",
      "Palco": "D:/fora/ACERVO_palco_manifest.json" } },
    {
      "C:/proj/x/ACERVO_formatura_manifest.json": {
        acervo_nome: "Formatura Mônica",
        takes: [{ src: "A003.MOV", "in": 0, out: 2 },
          { src: "A007.MOV", "in": 12.5, out: 14 },
          { "in": 3, out: 5 },                          // sem src: fora (como no CLI)
          "não sou um take"]
      },
      "D:/fora/ACERVO_palco_manifest.json": {
        takes: [{ src: "B012.MOV", "in": 4, out: 6, pilha: "lixo" }]
      }
    });
  var R = amb.VIBE.takesResumo;
  var lista = R.takesNoDisco("C:/proj/x");
  // a MESMA identidade do CLI ("%s@%.1f" ≡ src@in.toFixed(1)), por construção
  assert.deepEqual(plano(lista.map(identidade).sort()),
    ["A003.MOV@0.0", "A007.MOV@12.5", "B012.MOV@4.0"]);
  // SEM o filtro ehDoResumo: o take pilha «lixo» do manifest CONTA, porque o
  // motor também o lê — senão a conta de «novos» nunca fecharia (R4)
  assert.equal(R.novosDesde(["A003.MOV@0.0", "A007.MOV@12.5"], lista), 1);
  assert.equal(R.novosDesde(RESUMO_PRONTO.assinatura.concat(["B012.MOV@4.0"]), lista), 0,
    "material igual ao assinado = zero novidade");
  // o nome do evento vem do manifesto (acervo_nome) e, sem ele, do mapa
  var eventos = lista.map(function (t) { return t.evento; }).sort();
  assert.deepEqual(plano(eventos), ["Formatura Mônica", "Formatura Mônica", "Palco"]);
});

test("takesNoDisco cai no legado quando o mapa de acervos não existe", function () {
  var amb = discoDeManifests(
    { decupagens: { movimento: "DECUPADO_2026_manifest.json" } },
    { "C:/proj/x/DECUPADO_2026_manifest.json": {
      takes: [{ src: "A003.MOV", "in": 0, out: 2 }] } });
  var lista = amb.VIBE.takesResumo.takesNoDisco("C:/proj/x");
  assert.deepEqual(plano(lista.map(identidade)), ["A003.MOV@0.0"]);

  var ouro = discoDeManifests({},
    { "C:/proj/x/DECUPADO_OURO_manifest.json": {
      takes: [{ src: "A007.MOV", "in": 12.5, out: 14 }] } });
  assert.deepEqual(plano(ouro.VIBE.takesResumo.takesNoDisco("C:/proj/x").map(identidade)),
    ["A007.MOV@12.5"]);

  var nada = discoDeManifests({}, {});
  assert.deepEqual(plano(nada.VIBE.takesResumo.takesNoDisco("C:/proj/x")), []);
  assert.deepEqual(plano(nada.VIBE.takesResumo.takesNoDisco("")), [],
    "sem pasta não há o que ler");
});

// ---------------------------------------------------------------- abrirNoResumo
test("abrirNoResumo() faz a PRÓXIMA montagem nascer na sub-aba do resumo — uma vez",
  function () {
    var amb = ambienteComDisco(true, {});
    var view = { pasta: "C:/proj/x", takes: [take("A003.MOV", 0)] };
    amb.VIBE.takesResumo.abrirNoResumo();
    var corpo = montarEm(amb, view);
    assert.equal(abaAtiva(corpo.body), "Resumo do evento",
      "o «ver na aba Takes» da etapa cai na sub-aba certa, não no grid");
    assert.equal(corpo.grid.style.display, "none");
    assert.ok(texto(corpo.body).indexOf("<h3>Resumo do evento</h3>") >= 0,
      "com o documento na tela");
    desmontar(corpo);
    var depois = montarEm(amb, view);
    assert.equal(abaAtiva(depois.body), "Takes · 1",
      "a flag é consumida: a montagem seguinte nasce em Takes, como sempre");
  });

// ---------------------------------------------------------------- leitura do disco
test("ler() traz o resumo gravado e nunca explode com disco ruim", function () {
  var lidos = [];
  var amb = ambiente({});
  amb.VIBE.env = {
    join: function (a, b) { return String(a) + "/" + String(b); },
    fs: {
      existsSync: function (p) { lidos.push(p); return p.indexOf("bom") >= 0; },
      readFileSync: function () { return JSON.stringify(RESUMO_PRONTO); }
    }
  };
  var lido = amb.VIBE.takesResumo.ler("C:/proj/bom");
  assert.equal(lido.md, RESUMO_PRONTO.md);
  assert.equal(lidos[0], "C:/proj/bom/analise/resumo-evento.json",
    "o resumo mora em analise/, que já herda backup e migração");
  assert.equal(amb.VIBE.takesResumo.ler("C:/proj/vazio"), null);
  assert.equal(amb.VIBE.takesResumo.ler(""), null);

  amb.VIBE.env.fs.existsSync = function () { return true; };
  amb.VIBE.env.fs.readFileSync = function () { return "{isso não é json"; };
  assert.equal(amb.VIBE.takesResumo.ler("C:/proj/bom"), null, "arquivo corrompido não derruba a aba");
});

// =================================================================== Fala 2.0 (F4)
// O resumo lê a fala do LIVRO de falas (brain/resumo_evento_cli.py
// --fala-livro acervo|escolhidos|nenhuma, contrato do M4). O painel decide a
// fonte, grava o livro antes de pedir, mostra a linha da fonte (mockup v3,
// momento 3), acende a faixa quando as escolhidas mudaram e monta «Quem disse
// o quê» / «Por tema» pelo CÓDIGO, a partir do .json. Tudo sintético aqui.
var P5_PASTA = "C:/p";
var P5_RESUMO_ACERVO = "C:/p/analise/acervos/ACERVO_exemplo_manifest/resumo-evento.json";
var P5_MANIFESTO = "C:/p/ACERVO_exemplo_manifest.json";
var P5_MD = [
  "# Resumo do evento", "", "## Visão geral", "", "Um encontro de exemplo.", "",
  "## O que aconteceu", "", "- abertura [C0001 · 0:10](take:C0001) [Pessoa 1 · 0:12](fala:f1.aa.0)", "",
  "## Falas relevantes", "",
  "Fala: do acervo «Exemplo» — 2 falas de 2 pessoas, com o texto já limpo pelo editor.", "",
  "### Por pessoa", "", "**Pessoa 1** · 1 fala · 0:20 de fala útil",
  "- «Bom dia a todos» [Pessoa 1 · 0:12](fala:f1.aa.0)", "",
  "### Por tema", "", "**Chegada** — frase do tema", "- «Bom dia a todos» [Pessoa 1 · 0:12](fala:f1.aa.0)", "",
  "---", "", "*Resumo gerado por `x` · US$ 0,004*", ""
].join("\n");
function p5Resumo(mais) {
  var r = { estado: "pronto", md: P5_MD, assinatura: ["A.MOV@0.0"], takes_lidos: 1 };
  Object.keys(mais || {}).forEach(function (k) { r[k] = mais[k]; });
  return r;
}
function p5Livro(opts) {
  opts = opts || {};
  var l = { flushes: 0, ordem: opts.ordem || [],
    entradas: function () { return opts.entradas || []; },
    escolhidos: function () { return opts.escolhidos || []; },
    _flush: function () { l.flushes++; l.ordem.push("flush"); return 0; } };
  return l;
}
// ambiente com o fala.js REAL (hashTexto) + disco fake + ponte passo a passo
function p5Ambiente(arquivos, extras) {
  var d = criarDocumento();
  var amb = raiz.carregarVibe(["fala.js", "takes-resumo.js"], { document: d });
  var ordem = [], p = { chamadas: [], resolver: null, ordem: ordem, avisos: [] };
  arquivos = arquivos || {};
  amb.VIBE.env = {
    join: function (a, b) { return String(a) + "/" + String(b); },
    fs: {
      existsSync: function (c) { return Object.prototype.hasOwnProperty.call(arquivos, c); },
      readFileSync: function (c) {
        return typeof arquivos[c] === "string" ? arquivos[c] : JSON.stringify(arquivos[c]);
      }
    }
  };
  amb.VIBE.config = { BRAIN: "C:/app/brain" };
  amb.VIBE.ponte = {
    BRAIN: "C:/app/brain", CANCELADO: { cancelado: true },
    ocupado: function () { return false; },
    pastaTrabalho: function () { return P5_PASTA; },
    lerMemoria: function () { return { acervos: { "Exemplo": "ACERVO_exemplo_manifest.json" } }; },
    rodarPython: function (script, args) {
      p.chamadas.push({ script: String(script), args: args.slice(0) });
      ordem.push("python");
      return new Promise(function (res) { p.resolver = res; });
    }
  };
  amb.VIBE.ui = { toast: function (m) { p.avisos.push(String(m)); } };
  Object.keys(extras || {}).forEach(function (k) { amb.VIBE[k] = extras[k]; });
  amb.p = p;
  amb.arquivos = arquivos;
  return amb;
}
function p5Disco(resumo) {
  var a = {};
  a[P5_MANIFESTO] = { takes: [{ src: "A.MOV", "in": 0, out: 2 }] };
  if (resumo) { a[P5_RESUMO_ACERVO] = resumo; }
  return a;
}
async function p5Rodar(amb, acervo, forcar, opcoes) {
  var n = amb.p.chamadas.length;
  if (opcoes === undefined) { amb.VIBE.takesResumo.gerar(P5_PASTA, acervo, forcar); }
  else { amb.VIBE.takesResumo.gerar(P5_PASTA, acervo, forcar, opcoes); }
  var args = amb.p.chamadas.length > n ? plano(amb.p.chamadas[n].args) : null;
  if (amb.p.resolver) { amb.p.resolver({ resumo: { estado: "sem-takes" } }); amb.p.resolver = null; }
  await tick();
  return args;
}

test("F4: sem livro de falas, gerar pede EXATAMENTE o de sempre (legado byte a byte)", async function () {
  var amb = p5Ambiente(p5Disco(null));
  assert.deepEqual(await p5Rodar(amb, "Exemplo", false), ["--pasta", P5_PASTA, "--acervo", "Exemplo"]);
  assert.deepEqual(await p5Rodar(amb, "Exemplo", true), ["--pasta", P5_PASTA, "--acervo", "Exemplo", "--forcar"]);
  assert.deepEqual(await p5Rodar(amb, true), ["--pasta", P5_PASTA, "--forcar"],
    "a assinatura antiga gerar(pasta, forcar) continua valendo");
  assert.ok(amb.p.chamadas.every(function (c) { return c.script === "C:/app/brain/resumo_evento_cli.py"; }));

  var vazio = p5Ambiente(p5Disco(null), { livroFalas: p5Livro({ entradas: [] }) });
  assert.deepEqual(await p5Rodar(vazio, "Exemplo", false), ["--pasta", P5_PASTA, "--acervo", "Exemplo"],
    "livro sem entradas = legado");
  assert.equal(vazio.VIBE.livroFalas.flushes, 0, "e nem toca no livro");

  var outro = p5Ambiente(p5Disco(null),
    { livroFalas: p5Livro({ entradas: [{ id: "acervo:Outro", acervo: "Outro" }] }) });
  assert.deepEqual(await p5Rodar(outro, "Exemplo", true), ["--pasta", P5_PASTA, "--acervo", "Exemplo", "--forcar"],
    "livro só com entrada de OUTRO acervo = legado (o motor não teria fala deste acervo)");
});

test("F4: livro com entrada do acervo = --fala-livro acervo por padrão, com o livro gravado ANTES", async function () {
  var ordem = [];
  var amb = p5Ambiente(p5Disco(null), { livroFalas: p5Livro({ ordem: null,
    entradas: [{ id: "acervo:Exemplo", acervo: "Exemplo" }] }) });
  amb.VIBE.livroFalas.ordem = amb.p.ordem;
  ordem = amb.p.ordem;
  assert.deepEqual(await p5Rodar(amb, "Exemplo", false),
    ["--pasta", P5_PASTA, "--acervo", "Exemplo", "--fala-livro", "acervo"],
    "o prefixo é o de sempre; a flag vai no fim");
  assert.deepEqual(plano(ordem), ["flush", "python"], "L()._flush() antes do motor ler o livro do disco");

  var todo = p5Ambiente(p5Disco(null), { livroFalas: p5Livro({ entradas: [{ id: "lote:x", lote: "x" }] }) });
  assert.deepEqual(await p5Rodar(todo, "", false), ["--pasta", P5_PASTA, "--fala-livro", "acervo"],
    "sem acervo nomeado, o livro inteiro (acervo sem --acervo)");
});

test("F4: «usar as falas escolhidas» = escolhidos + --forcar; refazer mantém a fonte do resumo na tela", async function () {
  var ents = [{ id: "acervo:Exemplo", acervo: "Exemplo" }];
  var amb = p5Ambiente(p5Disco(null), { livroFalas: p5Livro({ entradas: ents }) });
  assert.deepEqual(await p5Rodar(amb, "Exemplo", true, { falaLivro: "escolhidos" }),
    ["--pasta", P5_PASTA, "--acervo", "Exemplo", "--forcar", "--fala-livro", "escolhidos"]);
  assert.equal(amb.VIBE.livroFalas.flushes, 1);
  assert.deepEqual(await p5Rodar(amb, "Exemplo", true, { falaLivro: "" }),
    ["--pasta", P5_PASTA, "--acervo", "Exemplo", "--forcar"], "falaLivro '' = o pedido de sempre");
  assert.deepEqual(await p5Rodar(amb, "Exemplo", false, { falaLivro: "inventada" }),
    ["--pasta", P5_PASTA, "--acervo", "Exemplo"], "fonte desconhecida nunca vira flag");

  var noDisco = p5Ambiente(p5Disco(p5Resumo({ fala_fonte: "escolhidos" })),
    { livroFalas: p5Livro({ entradas: ents }) });
  assert.deepEqual(await p5Rodar(noDisco, "Exemplo", true),
    ["--pasta", P5_PASTA, "--acervo", "Exemplo", "--forcar", "--fala-livro", "escolhidos"],
    "o resumo das escolhidas, refeito (etapa 7 ou sub-aba), continua das escolhidas");
});

test("F4: livroDoResumo espelha assinatura_fala() do motor (ordem do livro, texto efetivo, sem repetir)", function () {
  var amb = p5Ambiente({}, { livroFalas: p5Livro({
    entradas: [{ id: "acervo:Exemplo", acervo: "Exemplo" }],
    escolhidos: [
      { id: "f1.aa.0", textoEfetivo: "Bom dia a todos,  obrigado por virem.", duracaoAposCortes: 12.25 },
      { id: "f1.vz.0", textoEfetivo: "   ", duracaoAposCortes: 3 },
      { id: "f1.aa.0", textoEfetivo: "Bom dia a todos, obrigado por virem.", duracaoAposCortes: 12.25 },
      { id: "f2.bb.1", textoEfetivo: "A gente trabalha junto  há dez anos", duracaoAposCortes: 8 }
    ] }) });
  var info = plano(amb.VIBE.takesResumo.livroDoResumo(P5_PASTA, "Exemplo"));
  assert.equal(info.temLivro, true);
  assert.equal(info.temAcervo, true);
  assert.equal(info.n, 2, "texto vazio e trecho repetido não contam (como _fala_candidata + vistos)");
  assert.equal(info.util_s, 20.25);
  // vetores calculados com brain/falas/ids.py::hash_texto (Python) — mesma conta do fala.js
  assert.deepEqual(info.assinatura, ["f1.aa.0@e244d830", "f2.bb.1@590725"]);
  assert.equal(amb.VIBE.takesResumo.livroDoResumo(P5_PASTA, "Outro").temAcervo, false);
  var sem = p5Ambiente({});
  assert.deepEqual(plano(sem.VIBE.takesResumo.livroDoResumo(P5_PASTA, "Exemplo")),
    { temLivro: false, temAcervo: false, n: 0, util_s: 0, assinatura: null });
});

// ------------------------------------------------ a tela (render puro)
function p5Render(ctx) {
  var amb = p5Ambiente({});
  var host = new Elemento("div");
  amb.VIBE.takesResumo.render(host, ctx);
  return { host: host, amb: amb, texto: texto(host).replace(/\s+/g, " ") };
}
function porClasse(no, classe, achados) {
  achados = achados || [];
  if ((" " + String(no.className || "") + " ").indexOf(" " + classe + " ") >= 0) { achados.push(no); }
  (no.children || []).forEach(function (f) { porClasse(f, classe, achados); });
  return achados;
}
function htmls(no, out) {
  out = out || [];
  if (no._html) { out.push(no._html); }
  (no.children || []).forEach(function (f) { htmls(f, out); });
  return out;
}
var P5_PESSOAS = [
  { pessoa: "Pessoa 1", pessoaId: "f1::A", sprite: "C:/p/falas/sprites/s1.jpg", util_s: 20.4, n_falas: 2,
    falas: [{ trechoId: "f1.aa.0", texto: "Bom dia a todos", "in": 12, out: 14, src: "A.MOV",
      pessoa: "Pessoa 1", pessoaId: "f1::A", sprite: "C:/p/falas/sprites/s1.jpg", dur_s: 2 }] },
  { pessoa: "Pessoa 2", pessoaId: "f1::B", sprite: "", util_s: 5, n_falas: 1,
    falas: [{ trechoId: "f1.bb.0", texto: "<img src=x onerror=alert(1)> e mais", "in": 3, out: 8, src: "A.MOV",
      pessoa: "Pessoa 2", pessoaId: "f1::B", sprite: "", dur_s: 5 }] }
];
var P5_TEMAS = [
  { tema: "Chegada", texto: "frase do tema", falas: [
    { trechoId: "f1.aa.0", pessoa: "Pessoa 1", pessoaId: "f1::A", sprite: "C:/p/falas/sprites/s1.jpg" },
    { trechoId: "f1.bb.0", pessoa: "Pessoa 2", pessoaId: "f1::B", sprite: "" },
    { trechoId: "f1.cc.0", pessoa: "Pessoa 1", pessoaId: "f1::A", sprite: "" }] }
];

test("F4: linha da fonte (acervo) — «Fala: do acervo «X»» + «usar as falas escolhidas (n · m:ss)»", function () {
  var usar = 0;
  var r = p5Render({ takes: [take("A.MOV", 0)], dados: p5Resumo({ fala_fonte: "acervo",
    fala_escopo: { modo: "acervo", acervo: "Exemplo", n_falas: 9, util_s: 80 } }),
    livro: { temLivro: true, temAcervo: true, n: 6, util_s: 72.2 },
    aoUsarEscolhidas: function () { usar++; } });
  var linha = porClasse(r.host, "tkr-fonte")[0];
  assert.ok(linha, "a linha da fonte da fala aparece (mockup v3, momento 3)");
  assert.ok(texto(linha).indexOf("Fala: do acervo «Exemplo»") >= 0);
  var b = botaoPorTexto(r.host, "usar as falas escolhidas (6 · 1:12)");
  assert.ok(b, "o botão diz quantas e quanto tempo");
  b.click();
  assert.equal(usar, 1);
  var sem = p5Render({ takes: [take("A.MOV", 0)], dados: p5Resumo({ fala_fonte: "acervo", fala_escopo: {} }),
    acervo: "Exemplo", livro: { temLivro: true, n: 0, util_s: 0 } });
  assert.ok(sem.texto.indexOf("Fala: do acervo «Exemplo»") >= 0, "sem acervo no escopo, o da tela");
  assert.ok(!botaoPorTexto(sem.host, "usar as falas escolhidas"), "sem escolhidas, sem botão");
});

test("F4: linha da fonte (escolhidos) — «✓ Falas: as N escolhidas (m:ss)», roteiro aprovado e «voltar»", function () {
  var voltas = 0;
  var dados = p5Resumo({ fala_fonte: "escolhidos", so_escolhidas: true,
    fala_escopo: { modo: "escolhidos", n_falas: 8, util_s: 56.3 } });
  var r = p5Render({ takes: [take("A.MOV", 0)], dados: dados,
    livro: { temLivro: true, n: 8, util_s: 56.3 }, aoVoltarAcervo: function () { voltas++; } });
  assert.ok(r.texto.indexOf("✓") >= 0);
  assert.ok(r.texto.indexOf("Falas: as 8 escolhidas (0:56)") >= 0, r.texto);
  botaoPorTexto(r.host, "voltar ao acervo").click();
  assert.equal(voltas, 1);
  var ap = p5Render({ takes: [take("A.MOV", 0)], dados: dados, roteiroAprovado: true,
    livro: { temLivro: true, n: 8, util_s: 56.3 } });
  assert.ok(ap.texto.indexOf("Falas: as 8 do roteiro aprovado (0:56)") >= 0, "a frase do mockup");
  var sem = p5Render({ takes: [take("A.MOV", 0)], dados: dados, livro: { temLivro: false } });
  assert.ok(!botaoPorTexto(sem.host, "voltar ao acervo"), "sem livro não há para onde voltar");
});

test("F4: resumo antigo sem fonte e sem escolhidas = o documento de sempre, inteiro", function () {
  var r = p5Render({ takes: [take("A.MOV", 0)], dados: RESUMO_PRONTO, livro: { temLivro: false, n: 0 } });
  var doc = porClasse(r.host, "tkr-doc")[0];
  assert.equal(doc._html, r.amb.VIBE.takesResumo.mdParaHtml(RESUMO_PRONTO.md), "nada muda no legado");
  assert.equal(porClasse(r.host, "tkr-fonte").length, 0);
  var com = p5Render({ takes: [take("A.MOV", 0)], dados: RESUMO_PRONTO, livro: { temLivro: true, n: 2, util_s: 9 } });
  assert.ok(com.texto.indexOf("Fala: este resumo é de antes do livro de falas") >= 0);
  assert.ok(botaoPorTexto(com.host, "usar as falas escolhidas (2 · 0:09)"));
});

test("F4: faixa «As falas escolhidas mudaram desde este resumo» só com as duas listas diferentes", function () {
  var usar = 0, ok = 0;
  var dados = p5Resumo({ fala_fonte: "escolhidos", fala_escopo: { n_falas: 2, util_s: 9 },
    fala_assinatura: ["a.1.0@11", "b.2.0@22"] });
  var r = p5Render({ takes: [take("A.MOV", 0)], dados: dados,
    livro: { temLivro: true, n: 2, util_s: 9, assinatura: ["b.2.0@22", "a.1.0@11"] },
    aoUsarEscolhidas: function () { usar++; }, aoOkAssimFala: function () { ok++; } });
  assert.ok(r.texto.indexOf("As falas escolhidas mudaram desde este resumo") >= 0, "reordenar muda a assinatura");
  assert.ok(r.texto.indexOf("<h3>Resumo do evento</h3>") >= 0, "e o resumo antigo continua inteiro");
  botaoPorTexto(r.host, "Refazer com as escolhidas").click();
  botaoPorTexto(porClasse(r.host, "tkr-sug-falas")[0], "Ok assim").click();
  assert.deepEqual([usar, ok], [1, 1]);
  function acende(ctxMais) {
    var ctx = { takes: [take("A.MOV", 0)], dados: dados,
      livro: { temLivro: true, n: 2, util_s: 9, assinatura: ["a.1.0@11", "b.2.0@22"] } };
    Object.keys(ctxMais).forEach(function (k) { ctx[k] = ctxMais[k]; });
    return p5Render(ctx).texto.indexOf("As falas escolhidas mudaram") >= 0;
  }
  assert.equal(acende({}), false, "lista igual = nada");
  assert.equal(acende({ livro: { temLivro: true, assinatura: ["a.1.0@99", "b.2.0@22"] }, okAssimFala: true }), false,
    "«Ok assim» dispensa");
  assert.equal(acende({ livro: { temLivro: true, assinatura: ["a.1.0@99"] },
    dados: p5Resumo({ fala_fonte: "escolhidos" }) }), false, "resumo sem fala_assinatura não vira sugestão");
  assert.equal(acende({ livro: { temLivro: true, assinatura: null } }), false, "sem hash no painel, nada");
  assert.equal(acende({ livro: { temLivro: true, assinatura: ["x@1"] },
    dados: p5Resumo({ fala_fonte: "acervo", fala_assinatura: ["a.1.0@11"] }) }), false,
    "a faixa é das ESCOLHIDAS; o resumo do acervo não acende");
});

test("F4: «Quem disse o quê» e «Por tema» montados pelo código, com miniatura e sem HTML da IA", function () {
  var citadas = [];
  var r = p5Render({ takes: [take("A.MOV", 0)], dados: p5Resumo({ fala_fonte: "acervo",
    fala_escopo: { acervo: "Exemplo" }, falas_por_pessoa: P5_PESSOAS, falas_temas: P5_TEMAS }),
    livro: { temLivro: true, n: 0 }, aoCitarFala: function (id) { citadas.push(id); } });
  var doc = porClasse(r.host, "tkr-doc")[0];
  var ordem = doc.children.map(function (f) { return String(f.className); });
  assert.deepEqual(ordem, ["tkr-md tkr-md-titulo", "tkr-fonte", "tkr-md tkr-md-visao",
    "tkr-sec tkr-sec-quem", "tkr-sec tkr-sec-temas", "tkr-md tkr-md-resto"],
    "título · fonte · Visão geral · Quem disse o quê · Por tema · resto (mockup v3)");
  var todos = htmls(doc).join("\n");
  assert.ok(todos.indexOf("Por pessoa") < 0 && todos.indexOf("Por tema") < 0,
    "as subseções do md saem da tela (o código as mostra no lugar)");
  assert.ok(todos.indexOf("<img") < 0, "texto de fala nunca entra por innerHTML");
  assert.ok(todos.indexOf('data-btn="fala" data-trecho="f1.aa.0"') >= 0,
    "a citação de fala do resto do md vira botão");

  var linhas = porClasse(doc, "tkr-quem");
  assert.equal(linhas.length, 2, "uma linha por pessoa");
  var th1 = porClasse(linhas[0], "tkr-th")[0], th2 = porClasse(linhas[1], "tkr-th")[0];
  assert.ok(String(th1.style.backgroundImage).indexOf("file:///C:/p/falas/sprites/s1.jpg") >= 0,
    "a miniatura é o quadro do sprite (caminho absoluto -> file:///)");
  assert.equal(th1.style.backgroundSize, "400% 300%");
  assert.equal(th2.textContent, "P2", "sem sprite: as iniciais na cor da pessoa");
  assert.ok(/tkr-cor-[0-7]/.test(th2.className));
  assert.ok(texto(linhas[0]).indexOf("abre o trecho na FALAS") >= 0);
  assert.ok(texto(linhas[1]).indexOf("abre o trecho na FALAS") < 0, "a dica só na primeira, como no mockup");
  assert.ok(texto(linhas[1]).indexOf("«<img src=x onerror=alert(1)> e mais»") >= 0, "o texto perigoso é TEXTO");
  linhas[1].click();
  doc.listeners.click({ target: (function () {
    var chip = new Elemento("button");
    chip.setAttribute("data-btn", "fala"); chip.setAttribute("data-trecho", "f1.aa.0"); chip.parentNode = doc;
    return chip;
  })() });
  assert.deepEqual(citadas, ["f1.bb.0", "f1.aa.0"], "linha e chip abrem o trecho certo");

  var temas = porClasse(doc, "tkr-temas")[0];
  assert.ok(texto(temas).indexOf("Chegada") >= 0);
  assert.equal(porClasse(temas, "tkr-av").length, 2, "um rosto por pessoa do tema (sem repetir)");
  assert.ok(texto(temas).indexOf("Pessoa 1, Pessoa 2") >= 0);
  assert.equal(temas.children[0].title, "frase do tema");
});

// ------------------------------------------------ a sub-aba montada (integração)
function p5Montar(amb, registrarFalas) {
  var corpo = corpoDaTakes(), aberturas = [];
  if (registrarFalas) {
    amb.VIBE.takesResumo.registrarSubAba({ id: "falas", rotulo: "FALAS",
      montar: function (host, view, api, abertura) { aberturas.push(abertura); },
      desmontar: function () {} });
  }
  amb.VIBE.takesResumo.montarSubAba(corpo.body, { pasta: P5_PASTA,
    takes: [take("A.MOV", 0, { evento: "Exemplo" })] });
  botaoPorTexto(corpo.body, "Resumo do evento").click();
  corpo.aberturas = aberturas;
  return corpo;
}

test("F4: a citação de fala troca para a sub-aba FALAS já no trecho (abertura {trechoId})", function () {
  var amb = p5Ambiente(p5Disco(p5Resumo({ fala_fonte: "acervo", fala_escopo: { acervo: "Exemplo" },
    falas_por_pessoa: P5_PESSOAS, falas_temas: [] })),
    { livroFalas: p5Livro({ entradas: [{ id: "acervo:Exemplo", acervo: "Exemplo" }] }) });
  var corpo = p5Montar(amb, true);
  var linha = porClasse(corpo.body, "tkr-quem")[0];
  assert.ok(linha, "o «Quem disse o quê» veio do .json do disco");
  linha.click();
  assert.equal(abaAtiva(corpo.body), "FALAS", "a sub-aba FALAS abriu");
  assert.deepEqual(plano(corpo.aberturas), [{ trechoId: "f1.aa.0" }],
    "com a mesma abertura de VIBE.takesFalas.abrirEm (realça e rola até o card)");

  var sem = p5Ambiente(p5Disco(p5Resumo({ fala_fonte: "acervo", falas_por_pessoa: P5_PESSOAS })));
  var corpo2 = p5Montar(sem, false);
  porClasse(corpo2.body, "tkr-quem")[0].click();
  assert.equal(abaAtiva(corpo2.body), "Resumo do evento", "sem a FALAS no painel, fica onde está");
  assert.ok(sem.p.avisos.some(function (m) { return m.indexOf("FALAS não está disponível") >= 0; }),
    "e diz por quê, em vez de fingir");
});

test("F4: na sub-aba, «usar as falas escolhidas» pede escolhidos --forcar ao motor", async function () {
  var amb = p5Ambiente(p5Disco(p5Resumo({ fala_fonte: "acervo", fala_escopo: { acervo: "Exemplo" } })),
    { livroFalas: p5Livro({ entradas: [{ id: "acervo:Exemplo", acervo: "Exemplo" }],
      escolhidos: [{ id: "f1.aa.0", textoEfetivo: "Bom dia a todos", duracaoAposCortes: 40 },
        { id: "f1.bb.0", textoEfetivo: "Obrigado", duracaoAposCortes: 32 }] }) });
  amb.VIBE.livroFalas.ordem = amb.p.ordem;
  var corpo = p5Montar(amb, false);
  var b = botaoPorTexto(corpo.body, "usar as falas escolhidas (2 · 1:12)");
  assert.ok(b, "o número e o tempo vêm do livro de agora");
  b.click();
  assert.equal(amb.p.chamadas.length, 1);
  assert.deepEqual(plano(amb.p.chamadas[0].args),
    ["--pasta", P5_PASTA, "--acervo", "Exemplo", "--forcar", "--fala-livro", "escolhidos"]);
  assert.deepEqual(plano(amb.p.ordem), ["flush", "python"]);
  amb.p.resolver({ resumo: { estado: "sem-takes" } });
  await tick();
});

test("F4: na sub-aba, a faixa acende quando uma escolhida mudou de texto, e «voltar» pede o acervo", async function () {
  var F = p5Ambiente({}).VIBE.falaCompleta;
  var assinatura = ["f1.aa.0@" + F.hashTexto("Bom dia a todos")];
  var amb = p5Ambiente(p5Disco(p5Resumo({ fala_fonte: "escolhidos", fala_assinatura: assinatura,
    fala_escopo: { n_falas: 1, util_s: 12 } })),
    { livroFalas: p5Livro({ entradas: [{ id: "acervo:Exemplo", acervo: "Exemplo" }],
      escolhidos: [{ id: "f1.aa.0", textoEfetivo: "Bom dia", duracaoAposCortes: 7 }] }) });
  var corpo = p5Montar(amb, false);
  assert.ok(texto(corpo.body).indexOf("As falas escolhidas mudaram desde este resumo") >= 0,
    "um risco mudou o texto efetivo: a assinatura não bate");
  botaoPorTexto(porClasse(corpo.body, "tkr-sug-falas")[0], "Ok assim").click();
  assert.ok(texto(corpo.body).indexOf("As falas escolhidas mudaram") < 0, "«Ok assim» apaga só a faixa");
  assert.ok(texto(corpo.body).indexOf("<h3>Resumo do evento</h3>") >= 0);
  botaoPorTexto(corpo.body, "voltar ao acervo").click();
  assert.deepEqual(plano(amb.p.chamadas[0].args),
    ["--pasta", P5_PASTA, "--acervo", "Exemplo", "--forcar", "--fala-livro", "acervo"]);
  amb.p.resolver({ resumo: { estado: "sem-takes" } });
  await tick();

  var igual = p5Ambiente(p5Disco(p5Resumo({ fala_fonte: "escolhidos", fala_assinatura: assinatura,
    fala_escopo: { n_falas: 1, util_s: 12 } })),
    { livroFalas: p5Livro({ entradas: [{ id: "acervo:Exemplo", acervo: "Exemplo" }],
      escolhidos: [{ id: "f1.aa.0", textoEfetivo: "Bom  dia a todos", duracaoAposCortes: 12 }] }) });
  var c2 = p5Montar(igual, false);
  assert.ok(texto(c2.body).indexOf("As falas escolhidas mudaram") < 0, "mesmo texto efetivo = sem faixa");
});

test("F4: «as N do roteiro aprovado» só quando a aprovada.json mais recente é a mesma lista", function () {
  var dados = p5Resumo({ fala_fonte: "escolhidos", fala_assinatura: ["a.1.0@11", "b.2.0@22"],
    fala_escopo: { n_falas: 2, util_s: 56 } });
  function montarCom(blocos) {
    var disco = p5Disco(dados);
    disco["C:/p/falas/narrativas/n2/aprovada.json"] = { blocos: blocos, aprovadaEm: "2026-09-25T11:00:00" };
    var amb = p5Ambiente(disco, {
      livroFalas: p5Livro({ entradas: [{ id: "acervo:Exemplo", acervo: "Exemplo" }] }),
      falasNarrativa: { listar: function () {
        return [{ id: "n1", aprovadaEm: "2026-09-25T10:00:00" }, { id: "n2", aprovadaEm: "2026-09-25T11:00:00" },
          { id: "n3", aprovadaEm: null }];
      } } });
    return texto(p5Montar(amb, false).body).replace(/\s+/g, " ");
  }
  assert.ok(montarCom([{ ordem: 1, trechoId: "b.2.0" }, { ordem: 0, trecho_id: "a.1.0" }])
    .indexOf("Falas: as 2 do roteiro aprovado (0:56)") >= 0, "a mais recente, nas duas grafias, pela ordem");
  assert.ok(montarCom([{ ordem: 0, trechoId: "b.2.0" }, { ordem: 1, trechoId: "a.1.0" }])
    .indexOf("Falas: as 2 escolhidas (0:56)") >= 0, "ordem diferente = só «escolhidas», sem enfeite");
});

// ------------------------------------------------ wp11: miniatura em pé sem esticar
// O .json do resumo não traz resolução: a célula do sprite 4×3 é medida por
// window.Image (célula = largura/4 × altura/3). Em pé/quadrado = .tkr-vert + um
// span.tkr-quadro com o aspect-ratio real (o 6º quadro inteiro); deitado fica
// como sempre. Mesma política de takes-falas.js::montarQuadro.
function p5ImagemFalsa(celulaL, celulaA) {
  function Img() { this.naturalWidth = 0; this.naturalHeight = 0; this.onload = null; this.onerror = null; }
  Object.defineProperty(Img.prototype, "src", {
    get: function () { return this._src || ""; },
    set: function (v) {
      var eu = this;
      eu._src = String(v);
      setTimeout(function () {
        eu.naturalWidth = celulaL * 4; eu.naturalHeight = celulaA * 3;
        if (eu.onload) { eu.onload(); }
      }, 0);
    }
  });
  return Img;
}
function p5RenderComImagem(Img) {
  var d = criarDocumento();
  var amb = raiz.carregarVibe(["fala.js", "takes-resumo.js"], { document: d, Image: Img });
  var host = new Elemento("div");
  amb.VIBE.takesResumo.render(host, { takes: [take("A.MOV", 0)], dados: p5Resumo({ fala_fonte: "acervo",
    fala_escopo: { acervo: "Exemplo" }, falas_por_pessoa: P5_PESSOAS, falas_temas: P5_TEMAS }),
    livro: { temLivro: true, n: 0 } });
  return { host: host, VIBE: amb.VIBE };
}

test("F4 wp11: sprite de take EM PÉ (célula 1080×1920) = caixa escura + quadro inteiro, sem esticar", async function () {
  var r = p5RenderComImagem(p5ImagemFalsa(1080, 1920));
  await tick();
  var th = porClasse(porClasse(r.host, "tkr-quem")[0], "tkr-th")[0];
  assert.ok(/(^|\s)tkr-vert(\s|$)/.test(th.className), "a miniatura ganha a classe vertical");
  assert.equal(th.getAttribute("data-orientacao"), "vertical");
  assert.equal(th.style.backgroundImage, "", "a caixa 16:9 não recebe o quadro esticado");
  var dentro = th.children[0];
  assert.ok(dentro && /(^|\s)tkr-quadro(\s|$)/.test(dentro.className), "o quadro mora num span interno");
  var partes = String(dentro.style.aspectRatio).split("/").map(Number);
  assert.ok(Math.abs(partes[0] / partes[1] - 1080 / 1920) < 1e-9, "com a proporção real da célula");
  assert.ok(String(dentro.style.backgroundImage).indexOf("file:///C:/p/falas/sprites/s1.jpg") >= 0);
  assert.equal(dentro.style.backgroundSize, "400% 300%", "o 6º quadro inteiro, sem zoom");
  var av = porClasse(porClasse(r.host, "tkr-temas")[0], "tkr-av")[0];
  assert.ok(/(^|\s)tkr-vert(\s|$)/.test(av.className), "o rosto de «Por tema» segue a mesma regra");
  var sem = porClasse(porClasse(r.host, "tkr-quem")[1], "tkr-th")[0];
  assert.ok(!/tkr-vert/.test(sem.className) && sem.textContent === "P2", "sem sprite: iniciais, nada a medir");
});

test("F4 wp11: sprite deitado (célula 1920×1080) continua cobrindo a caixa, sem span interno", async function () {
  var r = p5RenderComImagem(p5ImagemFalsa(1920, 1080));
  await tick();
  var th = porClasse(porClasse(r.host, "tkr-quem")[0], "tkr-th")[0];
  assert.ok(!/tkr-vert/.test(th.className));
  assert.equal(th.children.length, 0);
  assert.ok(String(th.style.backgroundImage).indexOf("file:///C:/p/falas/sprites/s1.jpg") >= 0);
  assert.equal(th.style.backgroundSize, "400% 300%");
});
