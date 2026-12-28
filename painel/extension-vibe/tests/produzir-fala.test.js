"use strict";
// Etapa 6 «Fala» da aba «Produzir» (fatia F4.6).
// SPEC-PRODUZIR §2.6, §3.1, §8 (ações 17–18) e R2/R3/R10/R13, com copy e
// interação do protótipo ratificado pelo dono no GATE F2
// (docs/ux-produzir/prototipo/js/etapas.js, bloco «6 FALA», e profundas.js,
// bloco «trechos de fala»).
//
// O que este arquivo trava com força:
//   - R2: UM mestre só. A etapa é UMA pergunta («Como a fala entra no vídeo?»)
//     com 3 respostas — os dois toggles contraditórios de hoje não entram aqui;
//   - cada resposta grava pela PORTA REAL do motor
//     (VIBE.montagemUI.aplicarFalaPapel), que traduz off/camada/espinha para
//     `d.fala.ligado` + `d.modo` («batida»/«institucional»). Zero motor novo,
//     zero memória nova: o papel mora onde o Diretor lê;
//   - a herança da etapa 3: quem respondeu «não tem gente falando» lá não
//     responde de novo aqui — a etapa nasce desligada, verde, e reabre no
//     «trocar»;
//   - o estado vazio não é beco: ele leva à lista da Decupagem (a operação de
//     transcrever mora num lugar só) — e isso NÃO é navegar (R13): é abrir
//     outra etapa da MESMA linha;
//   - a tela profunda de trechos é a aba Fala de sempre hospedada DENTRO da
//     etapa (entra e volta sem navegar), com o áudio calado na saída;
//   - R10: o rótulo «Inserir no playhead» virou «inserir agora ⚠ abre espaço»
//     — o aviso do ripple mora no rótulo.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var raiz = require("./_carregar-vibe.js");

// ---------------------------------------------------------------- DOM fake
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.type = ""; this.id = ""; this.title = "";
  this.value = ""; this.min = ""; this.max = ""; this.step = "";
  this.parentNode = null;
  this.isConnected = true;
}
Elemento.prototype.appendChild = function (f) {
  if (f.parentNode && f.parentNode !== this) { f.parentNode.removeChild(f); }
  f.parentNode = this; this.children.push(f); return f;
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
function botaoPorTexto(no, trecho) {
  return tags(no, "button").filter(function (b) { return texto(b).indexOf(trecho) >= 0; })[0] || null;
}
function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }
async function assentar() { await tick(); await tick(); await tick(); }

// ---------------------------------------------------------------- fixtures
// Cópia FIEL de fluxo.js:5750-5756 (aplicarFalaPapel) — a porta que traduz o
// papel escolhido pra linguagem do motor. O gate do pytest
// (test_produzir_fala_js.py) prova que o original continua assim; se ele mudar,
// aquele teste cai antes deste aqui passar mentindo.
function montagemUiReal() {
  return {
    aplicarFalaPapel: function (d, papel) {
      d.falaPapel = (papel === "camada" || papel === "espinha") ? papel : "off";
      // diretorFalaAtual() no original; aqui o mesmo default normalizado
      if (!d.fala) {
        d.fala = { ligado: false, teto_s: 30, blocos: [], favoritos: [],
          modo: "manual", seed: 0, blocoAtivo: -1 };
      }
      if (d.falaPapel === "off") { d.fala.ligado = false; d.modo = "batida"; }
      else if (d.falaPapel === "espinha") { d.fala.ligado = true; d.modo = "institucional"; }
      else { d.fala.ligado = true; d.modo = "batida"; }
    }
  };
}

function manifestoDeFala(n) {
  var takes = [], i;
  for (i = 0; i < n; i++) {
    takes.push({ src: "DEP_0" + i + ".MOV", "in": i * 10, out: i * 10 + 7,
      texto: "trecho " + i, pilha: i % 2 ? "ouro" : "duvida" });
  }
  return { manifest: { takes: takes, originais: {} }, pasta: "D:/trab", path: "D:/trab/f.json" };
}

function ambiente(opts) {
  opts = opts || {};
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(
    ["produzir.js", "produzir-fala.js", "produzir-ui.js"], { document: doc });
  amb.doc = doc;
  amb.chamadas = { memoria: [], toasts: [], rascunhos: [], irAba: [], patch: [],
    falaRender: [], pararAudio: 0, esquecer: 0 };
  var memoria = opts.memoria || { devProduzir: true };
  if (opts.temFala !== undefined) {
    memoria.produzir = memoria.produzir || {};
    memoria.produzir.decupagem = { temFala: opts.temFala };
  }
  amb.VIBE.ponte = {
    projetoAtual: function () { return { id: "proj-1" }; },
    lerMemoria: function () { return memoria; },
    salvarMemoria: function (p) {
      amb.chamadas.memoria.push(JSON.parse(JSON.stringify(p)));
      return memoria;
    }
  };
  amb.VIBE.ui = { toast: function (m) { amb.chamadas.toasts.push(String(m)); } };
  // o espelho legado do painel (localStorage) — a etapa LÊ, nunca escreve
  amb.VIBE.estado = {
    dados: function () {
      return { diretorFala: opts.diretorFala || null,
        diretorFalaPapel: opts.diretorFalaPapel || "" };
    },
    patch: function (o) { amb.chamadas.patch.push(o); }
  };
  // o projeto novo (project-store): entidade `speechLayer` + rascunho do Diretor
  amb.projeto = {
    speechLayers: opts.speechLayers || { activeId: null, byId: {} },
    directorDrafts: opts.drafts || { activeId: null, byId: {} }
  };
  amb.VIBE.projectStore = {
    alvoMontagemAtual: function () { return null; },
    lerProjeto: function () { return amb.projeto; },
    salvarRascunhoDiretor: function (dados) {
      amb.chamadas.rascunhos.push(JSON.parse(JSON.stringify(dados)));
      if (opts.storeQuebrado) { throw new Error("Não consegui acessar a memória deste projeto."); }
      var draft = amb.projeto.directorDrafts.byId.d1 || { id: "d1" };
      if (Object.prototype.hasOwnProperty.call(dados, "speech")) {
        amb.projeto.speechLayers.byId.s1 = JSON.parse(JSON.stringify(dados.speech));
        amb.projeto.speechLayers.activeId = "s1";
        draft.speechLayerId = "s1";
      }
      if (Object.prototype.hasOwnProperty.call(dados, "mode")) { draft.mode = dados.mode; }
      amb.projeto.directorDrafts.byId.d1 = draft;
      amb.projeto.directorDrafts.activeId = "d1";
      return amb.projeto;
    }
  };
  amb.VIBE.montagemUI = montagemUiReal();
  amb.VIBE.montagemUI.esquecerConfigDiretor = function () { amb.chamadas.esquecer++; };
  // o manifesto de fala: a MESMA porta pública que o Diretor usa
  amb.VIBE.fluxoFala = {
    lerManifesto: function () {
      return opts.trechos ? manifestoDeFala(opts.trechos) : null;
    }
  };
  // a aba Fala de sempre — hospedada, não navegada
  amb.VIBE.falaUI = {
    render: function (host) { amb.chamadas.falaRender.push(host); },
    pararAudio: function () { amb.chamadas.pararAudio++; }
  };
  amb.VIBE.sequenceContext = {
    fotografar: function () {
      return Promise.resolve({ sequenceID: "seq-1", nome: "CLIENTE PILULA 03" });
    },
    resolverAcao: function () { return Promise.resolve({ sequenceID: "seq-1" }); },
    assinar: function () { return function () {}; }
  };
  amb.memoria = memoria;
  return amb;
}

async function pintar(opts) {
  var amb = ambiente(opts);
  // WP5a: o Manual saiu de MODOS — este harness monta a LINHA das etapas, e
  // reativá-lo aqui é ambiente de teste (ver _carregar-vibe.js::manualDeTeste).
  raiz.manualDeTeste(amb.VIBE);
  amb.VIBE.produzir.trocarModo("manual");
  var host = new Elemento("div");
  amb.desmontar = amb.VIBE.produzirUi.render(host, {
    irAba: function (a) { amb.chamadas.irAba.push(a); }
  });
  amb.host = host;
  await assentar();
  porClasse(porClasse(host, "pz-etapa")[5], "pz-etapa-cab")[0].click();
  return amb;
}
function corpoFala(amb) {
  return porClasse(porClasse(amb.host, "pz-etapa")[5], "pz-etapa-corpo")[0] || null;
}
function cabFala(amb) {
  return porClasse(porClasse(amb.host, "pz-etapa")[5], "pz-etapa-cab")[0] || null;
}
function lido(amb) { return limpo(corpoFala(amb)); }
function ultimaFalaNoProjeto(amb) {
  var achado = null;
  amb.chamadas.rascunhos.forEach(function (r) { if (r && r.speech) { achado = r.speech; } });
  return achado;
}
function ultimoModoNoProjeto(amb) {
  var achado = null;
  amb.chamadas.rascunhos.forEach(function (r) {
    if (r && Object.prototype.hasOwnProperty.call(r, "mode")) { achado = r.mode; }
  });
  return achado;
}

// ==================================================== (R2) a pergunta única
test("a etapa é UMA pergunta com as 3 respostas do protótipo", async function () {
  var amb = await pintar({ trechos: 8 });
  var txt = lido(amb);
  assert.ok(txt.indexOf("Como a fala entra no vídeo?") >= 0, txt);
  assert.ok(txt.indexOf("Não entra — só a música conduz") >= 0, txt);
  assert.ok(txt.indexOf("Por cima da música") >= 0, txt);
  assert.ok(txt.indexOf("Ela conduz o vídeo") >= 0, txt);
  // a prova do meio é o número REAL de trechos transcritos
  assert.ok(txt.indexOf("8 trechos prontos · a música abaixa sozinha") >= 0, txt);
  assert.ok(txt.indexOf("as imagens ilustram a fala da timeline") >= 0, txt);
  // um mestre só: nem sinal dos dois toggles contraditórios de hoje
  assert.ok(txt.indexOf("Papel da fala") < 0, txt);
  assert.ok(txt.toLowerCase().indexOf("desligada") < 0, txt);
  assert.equal(amb.VIBE.produzir.dados().etapas.fala.estado, "aberto");
});

test("sem trecho nenhum a resposta do meio não inventa número", async function () {
  var amb = await pintar({});
  var txt = lido(amb);
  assert.ok(txt.indexOf("Por cima da música") >= 0, txt);
  assert.ok(txt.indexOf("a música abaixa sozinha") >= 0, txt);
  assert.ok(txt.indexOf("trechos prontos") < 0, txt);
});

// ==================================================== a gravação (porta real)
test("«Por cima da música» grava camada pela porta do motor", async function () {
  var amb = await pintar({ trechos: 8 });
  botaoPorTexto(corpoFala(amb), "Por cima da música").click();
  await assentar();
  assert.deepEqual(ultimaFalaNoProjeto(amb), { enabled: true, role: "camada" });
  assert.equal(ultimoModoNoProjeto(amb), "batida");
  assert.equal(amb.chamadas.esquecer, 1, "o Diretor esquece a foto velha da config");
});

test("«Ela conduz o vídeo» grava espinha e o modo institucional", async function () {
  var amb = await pintar({ trechos: 8 });
  botaoPorTexto(corpoFala(amb), "Ela conduz o vídeo").click();
  await assentar();
  assert.deepEqual(ultimaFalaNoProjeto(amb), { enabled: true, role: "espinha" });
  assert.equal(ultimoModoNoProjeto(amb), "institucional");
});

test("«Não entra» desliga a fala e volta o modo pra batida", async function () {
  var amb = await pintar({ trechos: 8 });
  botaoPorTexto(corpoFala(amb), "Não entra — só a música conduz").click();
  await assentar();
  assert.deepEqual(ultimaFalaNoProjeto(amb), { enabled: false, role: "off" });
  assert.equal(ultimoModoNoProjeto(amb), "batida");
  assert.equal(amb.VIBE.produzir.dados().etapas.fala.resumo, "desligada");
});

test("o roteiro de fala já montado sobrevive à troca de papel", async function () {
  // a entidade do projeto já tem a config do Diretor (teto, blocos, favoritos):
  // trocar o papel não pode zerar o roteiro que o editor montou
  var amb = await pintar({
    trechos: 8,
    speechLayers: { activeId: "s0", byId: { s0: { id: "s0", enabled: true, role: "camada",
      config: { ligado: true, teto_s: 45, blocos: [{ id: "b1" }], favoritos: ["f1"],
        modo: "manual", seed: 7 } } } },
    drafts: { activeId: "d1", byId: { d1: { id: "d1", speechLayerId: "s0", mode: "batida" } } }
  });
  botaoPorTexto(corpoFala(amb), "trocar").click();
  await assentar();
  botaoPorTexto(corpoFala(amb), "Ela conduz o vídeo").click();
  await assentar();
  var guardado = ultimaFalaNoProjeto(amb);
  assert.equal(guardado.role, "espinha");
  assert.equal(guardado.enabled, true);
  assert.equal(guardado.config.teto_s, 45);
  assert.equal(guardado.config.blocos.length, 1);
  assert.deepEqual(guardado.config.favoritos, ["f1"]);
});

test("trocar o papel preserva a entidade adotada da timeline INTEIRA " +
  "(cortes, sequência, status)", async function () {
    // a fala adotada («Transcrever/adotar» da aba Fala) carrega o trabalho de
    // motor: os cortes achados na timeline, a sequência de origem e o status.
    // Trocar o papel só pode mexer em enabled/role — o mesmo ramo de
    // estadoDiretorDuravel (fluxo.js:5885-5888).
    var adotada = { id: "s0", mode: "existingTimeline", enabled: true,
      role: "espinha", status: "transcrita", sequenceId: "seq-9",
      cuts: [{ t: 1.5, dur: 3.2 }, { t: 9.75, dur: 2.05 }],
      config: { ligado: true, teto_s: 30, blocos: [], favoritos: [],
        modo: "manual", seed: 3 } };
    var amb = await pintar({
      speechLayers: { activeId: "s0",
        byId: { s0: JSON.parse(JSON.stringify(adotada)) } },
      drafts: { activeId: "d1", byId: { d1: { id: "d1", speechLayerId: "s0",
        mode: "existingTimeline" } } }
    });
    // com fala adotada o motor força «espinha» — a etapa mostra o que vai valer
    assert.equal(amb.VIBE.produzir.dados().etapas.fala.resumo, "ela conduz o vídeo");
    botaoPorTexto(corpoFala(amb), "trocar").click();
    await assentar();
    botaoPorTexto(corpoFala(amb), "Por cima da música").click();
    await assentar();
    var guardado = ultimaFalaNoProjeto(amb);
    assert.equal(guardado.role, "camada");
    assert.equal(guardado.enabled, false,
      "na adotada, enabled só liga com espinha (estadoDiretorDuravel:5886)");
    assert.equal(guardado.mode, "existingTimeline",
      "a adoção não é apagada pela troca de papel");
    assert.deepEqual(guardado.cuts, adotada.cuts, "os cortes da timeline sobrevivem");
    assert.equal(guardado.sequenceId, "seq-9");
    assert.equal(guardado.status, "transcrita");
    assert.deepEqual(guardado.config, adotada.config, "e a config guardada também");
    assert.equal(ultimoModoNoProjeto(amb), "batida",
      "o mode do pedido segue a tradução do motor (camada ⇒ batida)");
  });

test("sem entidade no projeto a etapa NÃO inventa uma config de fala",
  async function () {
    // omitir `config` é o certo: assim diretorConfigAtual continua caindo no
    // diretorFalaAtual() de sempre em vez de herdar um default inventado aqui
    var amb = await pintar({ trechos: 8 });
    botaoPorTexto(corpoFala(amb), "Por cima da música").click();
    await assentar();
    assert.ok(!Object.prototype.hasOwnProperty.call(ultimaFalaNoProjeto(amb), "config"));
  });

test("a etapa não cria memória nova nenhuma pro papel da fala", async function () {
  var amb = await pintar({ trechos: 8 });
  botaoPorTexto(corpoFala(amb), "Por cima da música").click();
  await assentar();
  assert.equal(amb.chamadas.memoria.length, 0,
    "o papel mora onde o motor lê — nada de segunda verdade em mem.produzir");
  assert.equal(amb.chamadas.patch.length, 0,
    "o espelho legado do painel não ganha writer novo");
});

// ==================================================== §3.1 + R3
test("respondida = verde com resumo; reaberta = a escolha viva com «trocar»",
  async function () {
    var amb = await pintar({ trechos: 8 });
    botaoPorTexto(corpoFala(amb), "Por cima da música").click();
    await assentar();
    var linha = amb.VIBE.produzir.dados().etapas.fala;
    assert.equal(linha.estado, "verde");
    assert.equal(linha.resumo, "por cima da música · 8 trechos");
    assert.ok(limpo(cabFala(amb)).indexOf("por cima da música · 8 trechos") >= 0,
      limpo(cabFala(amb)));
    assert.equal(amb.VIBE.produzir.situacao("fala", amb.VIBE.produzir.dados()),
      "verde-reaberto");
    var txt = lido(amb);
    assert.ok(txt.indexOf("a música abaixa sozinha") >= 0, txt);
    assert.ok(botaoPorTexto(corpoFala(amb), "trocar"), txt);
    assert.ok(botaoPorTexto(corpoFala(amb), "escolher trechos ›"), txt);
    // «trocar» devolve a pergunta COM a escolha destacada (R3)
    botaoPorTexto(corpoFala(amb), "trocar").click();
    await assentar();
    assert.ok(lido(amb).indexOf("Como a fala entra no vídeo?") >= 0, lido(amb));
    var acesos = porClasse(corpoFala(amb), "pzf-card").filter(function (c) {
      return String(c.className).indexOf("on") >= 0;
    });
    assert.equal(acesos.length, 1);
    assert.ok(texto(acesos[0]).indexOf("Por cima da música") >= 0);
    assert.equal(acesos[0].getAttribute("aria-pressed"), "true");
  });

test("o resumo de cada papel é o do protótipo", async function () {
  var amb = await pintar({ trechos: 8 });
  botaoPorTexto(corpoFala(amb), "Ela conduz o vídeo").click();
  await assentar();
  assert.equal(amb.VIBE.produzir.dados().etapas.fala.resumo, "ela conduz o vídeo");
});

// ==================================================== a herança da etapa 3 (R2)
test("quem respondeu «não tem fala» na etapa 3 não responde de novo aqui",
  async function () {
    var amb = await pintar({ temFala: false });
    var linha = amb.VIBE.produzir.dados().etapas.fala;
    assert.equal(linha.estado, "verde");
    assert.equal(linha.resumo, "desligada");
    var txt = lido(amb);
    assert.ok(txt.indexOf("Como a fala entra no vídeo?") < 0,
      "a pergunta não volta: " + txt);
    assert.ok(txt.indexOf("você respondeu em «Decupagem» que não tem gente falando") >= 0, txt);
    // e nada foi gravado por conta própria: herdar não é decidir pelo editor
    assert.equal(amb.chamadas.rascunhos.length, 0);
    // mas continua reabrível
    botaoPorTexto(corpoFala(amb), "trocar").click();
    await assentar();
    assert.ok(lido(amb).indexOf("Como a fala entra no vídeo?") >= 0, lido(amb));
  });

test("a herança acende a etapa 6 na hora, sem clique nenhum nela", async function () {
  var amb = await pintar({ trechos: 8 });
  assert.equal(amb.VIBE.produzir.dados().etapas.fala.estado, "aberto");
  // a etapa 3 responde «não» AGORA (é ela quem grava mem.produzir.decupagem)
  amb.memoria.produzir = { decupagem: { temFala: false } };
  amb.VIBE.produzir.marcarEtapa("decup", { estado: "verde", resumo: "sem fala" });
  await assentar();
  assert.equal(amb.VIBE.produzir.dados().etapas.fala.estado, "verde");
  assert.equal(amb.VIBE.produzir.dados().etapas.fala.resumo, "desligada");
});

test("a resposta REAL do motor manda mais que a herança da etapa 3",
  async function () {
    var amb = await pintar({
      temFala: false, trechos: 8,
      speechLayers: { activeId: "s0", byId: { s0: { id: "s0", enabled: true, role: "camada" } } },
      drafts: { activeId: "d1", byId: { d1: { id: "d1", speechLayerId: "s0" } } }
    });
    assert.equal(amb.VIBE.produzir.dados().etapas.fala.resumo,
      "por cima da música · 8 trechos");
  });

// ==================================================== o estado vazio (ação 17)
test("sem trecho transcrito a etapa manda pra lista da Decupagem", async function () {
  var amb = await pintar({});
  botaoPorTexto(corpoFala(amb), "Por cima da música").click();
  await assentar();
  var txt = lido(amb);
  assert.ok(txt.indexOf("Nenhum trecho de fala transcrito ainda.") >= 0, txt);
  assert.ok(txt.indexOf("transcrever mais arquivos mora num lugar só") >= 0, txt);
  assert.ok(!botaoPorTexto(corpoFala(amb), "escolher trechos ›"),
    "sem trecho não existe tela profunda pra abrir");
  botaoPorTexto(corpoFala(amb), "ir para a lista da Decupagem").click();
  await assentar();
  // é a MESMA linha: abrir a etapa 3 não é trocar de aba nem de modo (R13)
  assert.equal(amb.VIBE.produzir.dados().aberta, "decup");
  assert.equal(amb.VIBE.produzir.dados().modo, "manual");
  assert.equal(amb.chamadas.irAba.length, 0);
});

// ==================================================== a tela profunda (R13)
test("a tela de trechos é a aba Fala hospedada: entra e volta sem navegar",
  async function () {
    var amb = await pintar({ trechos: 8 });
    botaoPorTexto(corpoFala(amb), "Por cima da música").click();
    await assentar();
    botaoPorTexto(corpoFala(amb), "escolher trechos ›").click();
    await assentar();
    assert.equal(amb.chamadas.falaRender.length, 1, "quem desenha é a aba Fala de sempre");
    var host = amb.chamadas.falaRender[0];
    assert.ok(porClasse(corpoFala(amb), "pzf-profunda-host").indexOf(host) >= 0,
      "o host da tela profunda está DENTRO do corpo da etapa");
    assert.ok(lido(amb).indexOf("Trechos de fala") >= 0, lido(amb));
    // a linha não mudou de etapa e o modo continua o mesmo
    assert.equal(amb.VIBE.produzir.dados().aberta, "fala");
    assert.equal(amb.VIBE.produzir.dados().modo, "manual");
    assert.equal(amb.chamadas.irAba.length, 0);
    // ‹ voltar cala o áudio e devolve a etapa
    botaoPorTexto(corpoFala(amb), "‹ voltar").click();
    await assentar();
    assert.equal(amb.chamadas.pararAudio, 1, "sair da tela profunda para a escuta");
    assert.ok(lido(amb).indexOf("Trechos de fala") < 0, lido(amb));
    assert.ok(botaoPorTexto(corpoFala(amb), "escolher trechos ›"), lido(amb));
  });

test("sair da aba com a tela de trechos aberta também cala o áudio",
  async function () {
    var amb = await pintar({ trechos: 8 });
    botaoPorTexto(corpoFala(amb), "Por cima da música").click();
    await assentar();
    botaoPorTexto(corpoFala(amb), "escolher trechos ›").click();
    await assentar();
    amb.desmontar();
    assert.equal(amb.chamadas.pararAudio, 1);
  });

test("abrir OUTRA etapa com a tela de trechos aberta recolhe: cala o áudio e " +
  "reabrir mostra o cartão, não a tela velha", async function () {
    var amb = await pintar({ trechos: 8 });
    botaoPorTexto(corpoFala(amb), "Por cima da música").click();
    await assentar();
    botaoPorTexto(corpoFala(amb), "escolher trechos ›").click();
    await assentar();
    // a etapa 5 entra no lugar da 6 — a casca avisa quem saiu (o hook recolher)
    porClasse(porClasse(amb.host, "pz-etapa")[4], "pz-etapa-cab")[0].click();
    await assentar();
    assert.equal(amb.chamadas.pararAudio, 1,
      "o áudio cala DE PROPÓSITO na saída da etapa, não por acidente do DOM");
    assert.equal(amb.VIBE.produzir.dados().aberta, "estilo");
    // reabrir a 6: o cartão da resposta (R3), nunca a tela de trechos presa
    porClasse(porClasse(amb.host, "pz-etapa")[5], "pz-etapa-cab")[0].click();
    await assentar();
    var txt = lido(amb);
    assert.ok(txt.indexOf("Trechos de fala") < 0,
      "a tela profunda não fica presa entre as trocas: " + txt);
    assert.ok(txt.indexOf("por cima da música") >= 0, txt);
    assert.ok(botaoPorTexto(corpoFala(amb), "escolher trechos ›"), txt);
  });

test("colapsar a própria etapa 6 com a tela de trechos aberta também recolhe",
  async function () {
    var amb = await pintar({ trechos: 8 });
    botaoPorTexto(corpoFala(amb), "Por cima da música").click();
    await assentar();
    botaoPorTexto(corpoFala(amb), "escolher trechos ›").click();
    await assentar();
    cabFala(amb).click();                       // fecha a própria etapa
    await assentar();
    assert.equal(amb.chamadas.pararAudio, 1, "colapsar também cala a fala");
    assert.equal(amb.VIBE.produzir.dados().aberta, "");
    cabFala(amb).click();                       // reabre
    await assentar();
    assert.ok(lido(amb).indexOf("Trechos de fala") < 0, lido(amb));
    assert.ok(botaoPorTexto(corpoFala(amb), "escolher trechos ›"), lido(amb));
  });

// ==================================================== R10 (o rename)
test("R10: «Inserir no playhead» virou «inserir agora ⚠ abre espaço»",
  function () {
    var fonte = fs.readFileSync(
      path.join(raiz.V4, "fala-ui.js"), "utf8");
    assert.ok(fonte.indexOf("inserir agora ⚠ abre espaço") >= 0,
      "o rótulo novo, com o aviso do ripple no próprio rótulo");
    assert.ok(fonte.indexOf("Inserir no playhead") < 0,
      "o rótulo antigo não sobrevive em lugar nenhum do arquivo");
    // e a mecânica continua a mesma: insertClip com ripple
    assert.ok(fonte.indexOf('evalJsx("editarInserirFalas"') >= 0);
  });

// ==================================================== honestidade
test("memória do projeto quebrada não engole a escolha em silêncio",
  async function () {
    var amb = await pintar({ trechos: 8, storeQuebrado: true });
    botaoPorTexto(corpoFala(amb), "Por cima da música").click();
    await assentar();
    assert.ok(lido(amb).indexOf("Não consegui guardar a fala no projeto") >= 0, lido(amb));
    assert.equal(amb.VIBE.produzir.dados().etapas.fala.estado, "aberto",
      "sem gravação não há verde");
  });

test("a etapa 6 não edita o estado das vizinhas", async function () {
  var amb = await pintar({ trechos: 8 });
  botaoPorTexto(corpoFala(amb), "Por cima da música").click();
  await assentar();
  assert.deepEqual(Object.keys(amb.VIBE.produzir.dados().etapas), ["fala"]);
});
