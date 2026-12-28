"use strict";
// Etapa 8 «Gerar ideia» da aba «Produzir» (sub-fatia F4.8a — núcleo).
// SPEC-PRODUZIR §2.8, §3.1, §4.3 (R7), §4.4, §5 e R3/R13; decisão 20
// (gramática) e P12 (consentimento de repetição no painel).
//
// O que este arquivo trava com força:
//   - o plugue registra VIBE.produzirEtapas.ideia e publica SÓ o próprio
//     estado (marcarEtapa("ideia", …)) — nenhuma vizinha é tocada;
//   - itensPreVoo(fontes) é PURA: recebe leituras já feitas e devolve os
//     itens ✓/⚠ com a copy do checklist — os ~20 gates continuam DENTRO de
//     rodarDiretor (o pytest pina as linhas deles verbatim; aqui só se prova
//     que o checklist LÊ e conta a verdade);
//   - ciclo R7: a região armada NUNCA se autolimpa — recolher/parar/iniciar
//     não a tocam, o CTA dispara com ela intacta, e desarmar SÓ acontece
//     pelo ✕ (a porta real: salvarMemoria({regiaoArmada:null}) + o toast
//     real do fluxo);
//   - o CTA chama a porta VIBE.montagemUI.gerarIdeia UMA vez e marca a
//     etapa «rodando» com texto próprio (o fxProgresso não repinta ao
//     reanexar — o timer se auto-limpa fora do DOM);
//   - P12: menos takes bons que espaços na grade = consentimento no PRÓPRIO
//     item (nunca modal); sem consentir, o CTA não dispara;
//   - pós-criação (R3): editPlan realized ⇒ verde com «"EDIÇÃO B" aberta
//     agora · a sua ficou intacta» + 🎲 + regerar + refinar ▾ apontando pra
//     próxima parte — NUNCA o checklist em branco;
//   - falha lida de VIBE.estado.dados().falha (onde mostrarFalhaEstacao
//     persiste) ⇒ «Tentar de novo» pela MESMA porta.
//
// F4.8b (dobras e atalhos) — o que se soma aqui:
//   - Acabamento ▾: grava `effects {enabled, selected, colorCorrection,
//     grading}` pela porta do project-store e manda a estação Montar esquecer
//     a foto velha (esquecerConfigDiretor) — com o teste ANTI-CLOBBER na ordem
//     exata que a F4.5/F4.6 caçaram (gravar aqui → a estação mexe → nada
//     regrava por cima); as famílias vêm DO MOTOR (familiasDeEfeito), nunca
//     de uma cópia;
//   - Observações ▾: chat rebaixado, fechado por padrão, NUNCA bloqueia; a
//     textarea persiste `request` (e trocar o texto DESCONFIRMA a receita
//     velha); «Entender o pedido» roda a CLI real (diretor_texto_cli.py) e a
//     resposta usa a copy do motor nos 3 grupos; «Confirmar receita» passa
//     pela porta nova confirmarReceitaDoPedido;
//   - chips de assuntos («Quem aparece mais?»): contagem dos aprovados;
//     clique preenche o pedido nas Observações — o MESMO entender/confirmar,
//     nunca um atalho por fora;
//   - «Outros modos ▾» e o refinar ▾ do pós-criação: atalhos NOMEADOS pra
//     aba Livre (a ÚNICA navegação do módulo — exceção do R13) com toast
//     honesto; atalho, nunca segunda implementação.
var test = require("node:test");
var assert = require("node:assert/strict");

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
Elemento.prototype.dispatch = function (t) { if (this.listeners[t]) { this.listeners[t](); } };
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
function takesFake(n) {
  var lista = [], i;
  for (i = 0; i < n; i++) { lista.push({ src: "T" + i + ".MOV" }); }
  return lista;
}

function ambiente(opts) {
  opts = opts || {};
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(
    ["diretor-args.js", "diretor-snapshot.js", "produzir.js",
      "produzir-ideia.js", "produzir-ui.js"], { document: doc });
  amb.doc = doc;
  amb.chamadas = { memoria: [], toasts: [], gerar: [], irAba: [], lerGrid: [],
    gravaDiretor: [], python: [], tmp: [], nav: [], confirmar: [], esquecer: 0 };
  var memoria = opts.memoria || { devProduzir: true };
  if (opts.regiao !== undefined) { memoria.regiaoArmada = opts.regiao; }
  memoria.camadas = opts.camadas ||
    [{ id: "cam1", sequenceId: "seq-1", tipoGrade: "musica" }];
  var selecionadosFixos = opts.selecionados !== undefined ? opts.selecionados :
    [{ nome: "pista", status: "ok", contagem: 31, man: { takes: takesFake(31) } },
     { nome: "palco", status: "ok", contagem: 18, man: { takes: takesFake(18) } }];
  if (opts.assuntos && selecionadosFixos.length) {
    selecionadosFixos[0].man.anotacoes = { assuntos_nomeados: opts.assuntos };
  }
  amb.VIBE.ponte = {
    projetoAtual: function () { return { id: "proj-1" }; },
    lerMemoria: function () { return memoria; },
    salvarMemoria: function (p) {
      amb.chamadas.memoria.push(JSON.parse(JSON.stringify(p)));
      for (var k in p) {
        if (Object.prototype.hasOwnProperty.call(p, k)) { memoria[k] = p[k]; }
      }
      return memoria;
    },
    pastaTrabalho: function () { return opts.semProjeto ? null : "D:/trab"; },
    eventosSelecionados: function () {
      return { selecionados: selecionadosFixos, todos: [], ativo: null };
    },
    // a borda do processo Python (a CLI diretor_texto_cli é o motor do
    // pedido escrito): ocupado() é a trava de 1-processo-por-vez do painel
    ocupado: function () { return opts.ocupado === true; },
    BRAIN: "X:/brain",
    gravarTmp: function (nome, conteudo) {
      if (opts.tmpQuebrado) { throw new Error("disco cheio"); }
      amb.chamadas.tmp.push({ nome: String(nome), payload: JSON.parse(conteudo) });
      return "X:/tmp/" + String(nome);
    },
    rodarPython: function (script, args, aoProgresso, o) {
      amb.chamadas.python.push({ script: String(script), args: (args || []).slice(),
        temMock: !!(o && o.mock) });
      return new Promise(function (res, rej) { amb._python = { res: res, rej: rej }; });
    }
  };
  amb.responderPython = function (ultimaJson) {
    var p = amb._python; amb._python = null;
    if (p) { p.res({ ultimaJson: ultimaJson }); }
  };
  amb.falharPython = function (msg) {
    var p = amb._python; amb._python = null;
    if (p) { p.rej(new Error(msg)); }
  };
  amb.VIBE.ui = { toast: function (m) { amb.chamadas.toasts.push(String(m)); } };
  amb.balanco = opts.balanco || null;
  // o espelho do painel: a etapa LÊ a falha persistida (e a fala legada) e
  // ASSINA as notícias (estado.js::salvar notifica _subs — o canal real por
  // onde o fim da montagem chega sem gesto nenhum do editor)
  var ouvintesEstado = [];
  amb.VIBE.estado = {
    dados: function () {
      return { falha: opts.falha || { estacao: "", vista: true },
        diretorFala: opts.diretorFala || null,
        diretorFalaPapel: opts.diretorFalaPapel || "" };
    },
    assinar: function (fn) { ouvintesEstado.push(fn); return fn; }
  };
  amb.emitirEstado = function () {
    ouvintesEstado.forEach(function (fn) { try { fn({}); } catch (e) {} });
  };
  amb.projeto = {
    directorDrafts: opts.drafts || { activeId: null, byId: {} },
    speechLayers: opts.speechLayers || { activeId: null, byId: {} },
    editPlans: opts.editPlans || { activeId: null, byId: {} },
    hostBindings: opts.hostBindings || { sequences: {} }
  };
  amb.VIBE.projectStore = {
    alvoMontagemAtual: function () { return null; },
    lerProjeto: function () { return amb.projeto; },
    // o merge REAL do store (project-store.js::salvarRascunhoDiretor):
    // valorOuAnterior — só a chave presente no patch muda; o resto fica.
    salvarRascunhoDiretor: function (dados) {
      if (opts.storeQuebrado) { throw new Error("store fora do ar"); }
      amb.chamadas.gravaDiretor.push(JSON.parse(JSON.stringify(dados)));
      var drafts = amb.projeto.directorDrafts;
      if (!drafts.activeId) { drafts.activeId = "d1"; }
      var ant = drafts.byId[drafts.activeId] || { id: drafts.activeId };
      var novo = JSON.parse(JSON.stringify(ant));
      ["request", "confirmedInterpretation", "effects", "narrative"]
        .forEach(function (k) {
          if (Object.prototype.hasOwnProperty.call(dados, k)) {
            novo[k] = dados[k] == null ? null : JSON.parse(JSON.stringify(dados[k]));
          }
        });
      drafts.byId[drafts.activeId] = novo;
      return amb.projeto;
    }
  };
  // O contrato REAL do motor, espelhado com fidelidade:
  //   - mont.montando liga SÍNCRONO na entrada (fluxo.js:9591-9593);
  //   - o promise devolvido resolve na ENTREGA do job (registrarPesado:
  //     sem fila `iniciar(null)` :4194, com fila `setTimeout(iniciar,0)`
  //     :4198) — NÃO no fim da montagem;
  //   - o fim de verdade é o finally (:10347) zerando mont.montando, e as
  //     notícias do est (est.acao :10292 / est.falhar :10339) saem ANTES.
  var entregas = [];
  amb.motorMontando = false;
  amb.VIBE.montagemUI = {
    gerarIdeia: function (o) {
      amb.chamadas.gerar.push(o);
      amb.motorMontando = true;              // :9593, síncrono
      return new Promise(function (res) { entregas.push(res); });
    },
    montando: function () { return amb.motorMontando === true; },
    // WP5f (F7): o balanço da última rodada (RAM do fluxo), copiado
    ultimoBalanco: function () {
      return amb.balanco ? JSON.parse(JSON.stringify(amb.balanco)) : null;
    },
    ehCamadaMarkers: function (c) { return !!c && c.tipoGrade === "markers"; },
    origemInicialDiretor: function () { return opts.origem || "musica"; },
    camadasDoAlvo: function (camadas, seqId, personalizado) {
      return (camadas || []).filter(function (c) {
        if (c.sequenceId) { return String(c.sequenceId) === String(seqId); }
        return personalizado !== true;
      });
    },
    ehNomeEdicaoVibe: function (nome) { return /DECUPA\.VIDEO/.test(String(nome || "")); },
    // a whitelist do gate :9606-9608 (DIR_FX_FAMILIAS + DIR_FX_NOMES) —
    // exportada; a etapa NUNCA carrega uma cópia da lista
    familiasDeEfeito: function () {
      return [{ id: "flash", nome: "Clarão" }, { id: "bounce", nome: "Impacto" },
        { id: "glitch", nome: "Glitch" }, { id: "flicker", nome: "Flicker" }];
    },
    // a estação Montar esquece a foto velha (mont.diretor = null) — o
    // conserto do clobber da F4.5, espelhado aqui com fidelidade
    esquecerConfigDiretor: function () {
      amb.chamadas.esquecer++;
      amb.fotoDiretor = null;
    },
    // a porta nova da F4.8b: confirma a receita e grava o durável
    confirmarReceitaDoPedido: function (receita) {
      amb.chamadas.confirmar.push(JSON.parse(JSON.stringify(receita)));
      var drafts = amb.projeto.directorDrafts;
      if (!drafts.activeId) { drafts.activeId = "d1"; }
      var ant = drafts.byId[drafts.activeId] || { id: drafts.activeId };
      ant.confirmedInterpretation = JSON.parse(JSON.stringify(receita));
      drafts.byId[drafts.activeId] = ant;
      return amb.projeto;
    }
  };
  // A FOTO da estação Montar (mont.diretor), com a semântica REAL que criou o
  // clobber da F4.5: diretorConfigAtual fotografa o draft UMA vez e as
  // gravações seguintes da estação regravam o pedido INTEIRO a partir dela.
  amb.fotoDiretor = null;
  amb.estacaoMontarLe = function () {
    if (!amb.fotoDiretor) {
      var drafts = amb.projeto.directorDrafts;
      var dr = (drafts.activeId && drafts.byId[drafts.activeId]) || {};
      amb.fotoDiretor = { effects: JSON.parse(JSON.stringify(
        dr.effects || { enabled: false, selected: [] })) };
    }
    return amb.fotoDiretor;
  };
  amb.estacaoMontarMexe = function () {
    // o editor mexeu em OUTRA coisa (narrativa) e a estação persiste o estado
    // inteiro (persistirRascunhoDiretor ← estadoDiretorDuravel(foto))
    var foto = amb.estacaoMontarLe();
    amb.VIBE.projectStore.salvarRascunhoDiretor({
      narrative: "arco", effects: JSON.parse(JSON.stringify(foto.effects)) });
  };
  amb.VIBE.nav = { irAba: function (aba) { amb.chamadas.nav.push(String(aba)); } };
  amb.VIBE.acoes = {
    burst: { id: "burst", nome: "Burst" },
    tapaburaco: { id: "tapaburaco", nome: "Tapa-buraco" },
    colabatida: { id: "colabatida", nome: "Colar cortes na batida" },
    tratamentoaudio: { id: "tratamentoaudio", nome: "Tratar fala + música" }
  };
  // o resumo REAL da receita (fluxo.js::resumoReceitaDiretorTexto, exportado
  // em VIBE.diretorTextoUI) — a etapa usa a porta, nunca remonta as linhas
  amb.VIBE.diretorTextoUI = {
    resumoReceita: function (receita) {
      return ["Corte: " + (receita.corte === "regras" ? "por regras" : String(receita.corte)),
        "Fala: " + String(receita.fala)];
    }
  };
  // a entrega do job (o promise resolve; a montagem SEGUE rodando)
  amb.entregarJob = function () {
    entregas.forEach(function (res) { res(); });
    entregas = [];
  };
  // recusa de pré-voo: o finally zera montando ANTES de o promise resolver
  amb.recusarJob = function () {
    amb.motorMontando = false;
    amb.entregarJob();
  };
  // o fim REAL: notícias primeiro (montando ainda true), finally depois
  amb.terminarMontagem = function () {
    amb.emitirEstado();
    amb.motorMontando = false;
  };
  amb.montagemFoiRealizada = function () {
    amb.projeto.editPlans = { activeId: "plan1", byId: { plan1: { id: "plan1" } } };
    amb.projeto.hostBindings = { sequences: { plan1: {
      state: "realized", targetSequenceId: "seq-9",
      targetSequenceName: "DECUPA.VIDEO ▸ EDIÇÃO B" } } };
  };
  var grades = opts.grades || { cam1: { n: 41 } };
  amb.VIBE.fluxoGrade = {
    lerGridReal: function (camadaId, seqId) {
      amb.chamadas.lerGrid.push({ camadaId: String(camadaId), seqId: String(seqId) });
      var g = grades[String(camadaId)];
      return Promise.resolve(g === undefined ? null : g);
    }
  };
  amb.VIBE.fluxoFala = {
    lerManifesto: function () { return opts.manifesto || null; }
  };
  amb.VIBE.falaMontarRoteiro = function (blocos, teto, favoritos) {
    return { blocos: blocos, teto_s: teto, favoritos: favoritos };
  };
  amb.VIBE.falaContador = function () {
    return { estouro: !!opts.estouroFala, usado_s: 0, teto_s: 30 };
  };
  amb.VIBE.portao = { residuoVencido: function () { return false; } };
  amb.VIBE.sequenceContext = {
    fotografar: function () {
      return Promise.resolve(opts.contexto !== undefined ? opts.contexto :
        { sequenceID: "seq-1", nome: "CLIENTE PILULA 03" });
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
  porClasse(porClasse(host, "pz-etapa")[7], "pz-etapa-cab")[0].click();
  await assentar();
  return amb;
}
function corpoIdeia(amb) {
  return porClasse(porClasse(amb.host, "pz-etapa")[7], "pz-etapa-corpo")[0] || null;
}
function cabIdeia(amb) {
  return porClasse(porClasse(amb.host, "pz-etapa")[7], "pz-etapa-cab")[0] || null;
}
function lido(amb) { return limpo(corpoIdeia(amb)); }
function porId(itens, id) {
  return itens.filter(function (x) { return x.id === id; })[0] || null;
}
function caixaPorRotulo(no, trecho) {
  var rotuladas = tags(no, "label").filter(function (l) {
    return texto(l).indexOf(trecho) >= 0;
  });
  return rotuladas.length ? tags(rotuladas[0], "input")[0] || null : null;
}
function draftAtivo(amb) {
  var drafts = amb.projeto.directorDrafts;
  return drafts.activeId ? drafts.byId[drafts.activeId] || null : null;
}
function ocorrencias(aprovadas, recusadas) {
  var lista = [], i;
  for (i = 0; i < aprovadas; i++) { lista.push({ decisao: "aprovado", orig: "A" + i }); }
  for (i = 0; i < (recusadas || 0); i++) { lista.push({ decisao: "recusado", orig: "R" + i }); }
  return lista;
}

var CTA = "▶ Gerar ideia — nasce numa cópia (\"EDIÇÃO B\", \"C\"…) — a sua fica intacta";

// ==================================================== (a) o plugue e a posse
test("o plugue registra a etapa e publica SÓ o próprio estado", async function () {
  var amb = await pintar({});
  assert.ok(amb.VIBE.produzirEtapas.ideia, "o plugue existe");
  assert.equal(typeof amb.VIBE.produzirEtapas.ideia.recolher, "function");
  assert.deepEqual(Object.keys(amb.VIBE.produzir.dados().etapas), ["ideia"],
    "nenhuma vizinha é tocada");
  assert.equal(amb.VIBE.produzir.dados().etapas.ideia.estado, "aberto");
});

// ==================================================== (b) itensPreVoo pura
test("tudo pronto: o checklist conta a verdade sem inventar ⚠", function () {
  var amb = ambiente({});
  var itens = amb.VIBE.produzirIdeia.itensPreVoo({
    pasta: "D:/trab",
    chip: { estado: "normal", titulo: "🎬 \"CLIENTE PILULA 03\" · aberta agora" },
    camadas: [{ id: "cam1" }],
    grades: { cam1: { n: 41 } },
    selecionados: [{ nome: "pista", takes: 31 }, { nome: "palco", takes: 18 }],
    regiao: null, regiaoProblema: "",
    fala: { papel: "off" },
    efeitos: { ligado: false, familias: 0 },
    pedido: { texto: "", confirmado: false },
    espacos: 40, consentiuRepetir: false
  });
  var problemas = itens.filter(function (x) {
    return x.tipo === "falta" || x.tipo === "toggle";
  });
  assert.equal(problemas.length, 0, JSON.stringify(itens));
  assert.equal(porId(itens, "grade").texto, "grade plantada (41 marcas)");
  assert.equal(porId(itens, "acervos").texto,
    "2 acervos com takes bons (pista ×31 · palco ×18)");
  assert.equal(porId(itens, "fala").texto, "fala desligada — só a música conduz");
  assert.equal(porId(itens, "resto").texto,
    "o resto é conferido na hora — nada é montado antes da prévia.");
});

test("sem grade: ⚠ com conserto de 1 clique pra etapa 4", function () {
  var amb = ambiente({});
  var itens = amb.VIBE.produzirIdeia.itensPreVoo({
    pasta: "D:/trab", chip: { estado: "normal", titulo: "ok" },
    camadas: [], grades: {},
    selecionados: [{ nome: "pista", takes: 31 }],
    fala: { papel: "off" }, efeitos: {}, pedido: {}, espacos: 0
  });
  var grade = porId(itens, "grade");
  assert.equal(grade.tipo, "falta");
  assert.ok(grade.texto.indexOf("Falta a grade na batida") >= 0, grade.texto);
  assert.equal(grade.conserto.acao, "musica");
});

test("sem decupagem: ⚠ com conserto pra etapa 3 e sem acervos fantasma", function () {
  var amb = ambiente({});
  var itens = amb.VIBE.produzirIdeia.itensPreVoo({
    pasta: "D:/trab", chip: { estado: "normal", titulo: "ok" },
    camadas: [{ id: "cam1" }], grades: { cam1: { n: 41 } },
    selecionados: [],
    fala: { papel: "off" }, efeitos: {}, pedido: {}, espacos: 40
  });
  var takes = porId(itens, "takes");
  assert.equal(takes.tipo, "falta");
  assert.ok(takes.texto.indexOf("Sem decupagem de movimento") >= 0, takes.texto);
  assert.equal(takes.conserto.acao, "decup");
  assert.equal(porId(itens, "acervos"), null);
});

test("efeitos ligados sem família: ⚠ com o conserto REAL — abrir a dobra " +
  "Acabamento (F4.8b)", function () {
    var amb = ambiente({});
    var itens = amb.VIBE.produzirIdeia.itensPreVoo({
      pasta: "D:/trab", chip: { estado: "normal", titulo: "ok" },
      camadas: [{ id: "cam1" }], grades: { cam1: { n: 41 } },
      selecionados: [{ nome: "pista", takes: 31 }, { nome: "palco", takes: 18 }],
      fala: { papel: "off" }, efeitos: { ligado: true, familias: 0 },
      pedido: {}, espacos: 40
    });
    var fx = porId(itens, "efeitos");
    assert.equal(fx.tipo, "falta");
    assert.ok(fx.texto.indexOf("sem família escolhida") >= 0, fx.texto);
    assert.ok(fx.texto.indexOf("próxima parte") < 0,
      "a promessa da F4.8a virou conserto de verdade: " + fx.texto);
    assert.equal(fx.conserto.acao, "acabamento");
  });

test("pedido escrito sem confirmar: ⚠ com o conserto REAL — abrir as " +
  "Observações (F4.8b)", function () {
    var amb = ambiente({});
    var itens = amb.VIBE.produzirIdeia.itensPreVoo({
      pasta: "D:/trab", chip: { estado: "normal", titulo: "ok" },
      camadas: [{ id: "cam1" }], grades: { cam1: { n: 41 } },
      selecionados: [{ nome: "pista", takes: 31 }, { nome: "palco", takes: 18 }],
      fala: { papel: "off" }, efeitos: {},
      pedido: { texto: "só o carlos na pista", confirmado: false }, espacos: 40
    });
    var pedido = porId(itens, "pedido");
    assert.equal(pedido.tipo, "falta");
    assert.ok(pedido.texto.indexOf("não entra na montagem") >= 0,
      "a copy conta a mecânica real (a montagem parte sem o pedido): " + pedido.texto);
    assert.ok(pedido.texto.indexOf("próxima parte") < 0,
      "a promessa da F4.8a virou conserto de verdade: " + pedido.texto);
    assert.equal(pedido.conserto.acao, "observacoes");
  });

test("P12: menos takes bons que espaços = consentimento no PRÓPRIO item", function () {
  var amb = ambiente({});
  var fontes = {
    pasta: "D:/trab", chip: { estado: "normal", titulo: "ok" },
    camadas: [{ id: "cam1" }], grades: { cam1: { n: 85 } },
    selecionados: [{ nome: "pista", takes: 31 }, { nome: "palco", takes: 18 }],
    fala: { papel: "off" }, efeitos: {}, pedido: {},
    espacos: 84, consentiuRepetir: false
  };
  var itens = amb.VIBE.produzirIdeia.itensPreVoo(fontes);
  var p12 = porId(itens, "repetir");
  assert.equal(p12.tipo, "toggle");
  assert.ok(p12.texto.indexOf("49 takes para até 84 espaços") >= 0, p12.texto);
  assert.ok(p12.texto.indexOf("pode repetir take") >= 0,
    "a conta do painel é estimativa conservadora — «pode», nunca «vai»: " + p12.texto);
  assert.equal(p12.conserto.acao, "consentir");
  fontes.consentiuRepetir = true;
  var depois = porId(amb.VIBE.produzirIdeia.itensPreVoo(fontes), "repetir");
  assert.equal(depois.tipo, "ok");
  assert.ok(depois.texto.indexOf("você topou") >= 0, depois.texto);
});

test("M2: cortar nos markers sem grade de markers = ⚠ (o ✓ só quando o motor " +
  "aceitaria)", function () {
    var amb = ambiente({});
    var itens = amb.VIBE.produzirIdeia.itensPreVoo({
      pasta: "D:/trab", chip: { estado: "normal", titulo: "ok" },
      camadas: [], grades: {}, origem: "markers", gradeForaDaOrigem: true,
      selecionados: [{ nome: "pista", takes: 31 }],
      fala: { papel: "off" }, efeitos: {}, pedido: {}, espacos: 0
    });
    var grade = porId(itens, "grade");
    assert.equal(grade.tipo, "falta");
    assert.ok(grade.texto.indexOf("markers") >= 0, grade.texto);
    assert.equal(grade.conserto.acao, "musica");
    // e o espelho: só há grade de markers, mas a origem é a música
    var itens2 = amb.VIBE.produzirIdeia.itensPreVoo({
      pasta: "D:/trab", chip: { estado: "normal", titulo: "ok" },
      camadas: [], grades: {}, origem: "musica", gradeForaDaOrigem: true,
      selecionados: [{ nome: "pista", takes: 31 }],
      fala: { papel: "off" }, efeitos: {}, pedido: {}, espacos: 0
    });
    var grade2 = porId(itens2, "grade");
    assert.equal(grade2.tipo, "falta");
    assert.ok(grade2.texto.indexOf("grade da música") >= 0, grade2.texto);
  });

test("região com problema: ⚠ com a copy real do motor e o conserto Desarmar", function () {
  var amb = ambiente({});
  var itens = amb.VIBE.produzirIdeia.itensPreVoo({
    pasta: "D:/trab", chip: { estado: "normal", titulo: "ok" },
    camadas: [{ id: "cam1" }], grades: { cam1: { n: 41 } },
    selecionados: [{ nome: "pista", takes: 31 }],
    regiao: { camadaId: "camX", inicio: 10, fim: 90 }, regiaoProblema: "sumiu",
    fala: { papel: "off" }, efeitos: {}, pedido: {}, espacos: 40
  });
  var regiao = porId(itens, "regiao");
  assert.equal(regiao.tipo, "falta");
  assert.equal(regiao.texto,
    "A grade da região armada não existe mais. Desarme a região e escolha outra.");
  assert.equal(regiao.conserto.acao, "desarmar");
});

test("fala ligada sem roteiro: ⚠ com conserto pra etapa 6", function () {
  var amb = ambiente({});
  var itens = amb.VIBE.produzirIdeia.itensPreVoo({
    pasta: "D:/trab", chip: { estado: "normal", titulo: "ok" },
    camadas: [{ id: "cam1" }], grades: { cam1: { n: 41 } },
    selecionados: [{ nome: "pista", takes: 31 }],
    fala: { papel: "camada", ligada: true, ouro: 4, blocos: 0, estouro: false },
    efeitos: {}, pedido: {}, espacos: 40
  });
  var fala = porId(itens, "fala");
  assert.equal(fala.tipo, "falta");
  assert.ok(fala.texto.indexOf("roteiro está vazio") >= 0, fala.texto);
  assert.equal(fala.conserto.acao, "fala");
});

// ==================================================== (c) o ciclo R7
test("R7: a região armada sobrevive a recolher/parar/iniciar, o CTA dispara " +
  "com ela intacta e SÓ o ✕ desarma", async function () {
    var amb = await pintar({
      regiao: { camadaId: "cam1", inicio: 10, fim: 95, nome: "PISTA" }
    });
    var eco = "✂ montando só: PISTA · 0:10→1:35";
    assert.ok(lido(amb).indexOf(eco) >= 0, lido(amb));
    // a casca recolhe, a aba desmonta, a aba volta — a região NUNCA se autolimpa
    amb.VIBE.produzirEtapas.ideia.recolher();
    amb.VIBE.produzirEtapas.ideia.parar();
    amb.VIBE.produzirEtapas.ideia.iniciar();
    await assentar();
    assert.ok(!amb.chamadas.memoria.some(function (p) {
      return Object.prototype.hasOwnProperty.call(p, "regiaoArmada");
    }), "ninguém escreveu na região sem o editor pedir");
    assert.ok(lido(amb).indexOf(eco) >= 0, "o eco continua: " + lido(amb));
    // o CTA dispara com a região intacta (rodarDiretor é quem a lê e respeita)
    botaoPorTexto(corpoIdeia(amb), "Gerar ideia").click();
    await assentar();
    assert.equal(amb.chamadas.gerar.length, 1);
    assert.equal(amb.memoria.regiaoArmada.camadaId, "cam1", "região intacta");
    amb.terminarMontagem();
    await assentar();
    // desarmar SÓ pelo ✕ — a porta e o toast REAIS do fluxo
    botaoPorTexto(corpoIdeia(amb), "✕ Desarmar região").click();
    await assentar();
    assert.deepEqual(amb.chamadas.memoria[amb.chamadas.memoria.length - 1],
      { regiaoArmada: null });
    assert.ok(amb.chamadas.toasts.indexOf(
      "Região desarmada. O Diretor voltou a montar a seleção completa.") >= 0,
      amb.chamadas.toasts.join(" | "));
    assert.ok(lido(amb).indexOf("montando só:") < 0, "o eco some: " + lido(amb));
  });

// ==================================================== (d) o CTA e o rodando
test("o «rodando» segue o MOTOR: a entrega do job não encerra nada e o fim " +
  "REAL publica o verde sem gesto nenhum", async function () {
    var amb = await pintar({});
    assert.ok(lido(amb).indexOf(CTA) >= 0, lido(amb));
    botaoPorTexto(corpoIdeia(amb), "Gerar ideia").click();
    await assentar();
    assert.equal(amb.chamadas.gerar.length, 1, "uma chamada só");
    var opts = amb.chamadas.gerar[0];
    assert.equal(opts.camadaId, "cam1", "com uma grade só, ela passa direto");
    assert.ok(opts.host, "a porta recebe o host da etapa pro progresso real");
    assert.equal(amb.VIBE.produzir.dados().etapas.ideia.estado, "rodando");
    assert.equal(amb.VIBE.produzir.dados().etapas.ideia.resumo, "montando a ideia…");
    var txt = lido(amb);
    assert.ok(txt.indexOf("montando a ideia…") >= 0, txt);
    assert.ok(porClasse(corpoIdeia(amb), "pzi-mont-host").indexOf(opts.host) >= 0,
      "o host do progresso mora DENTRO do corpo da etapa");
    assert.ok(txt.indexOf("Gerar ideia —") < 0, "sem segundo CTA no meio da montagem");
    // clicar de novo no meio não dispara outra montagem
    amb.VIBE.produzirIdeia.gerar();
    assert.equal(amb.chamadas.gerar.length, 1);
    // a ENTREGA do job resolve o promise da porta — a montagem SEGUE rodando
    // (registrarPesado entrega e volta; o diretor.py ainda nem começou)
    amb.entregarJob();
    await assentar();
    assert.equal(amb.VIBE.produzir.dados().etapas.ideia.estado, "rodando",
      "a entrega do job NÃO é o fim: o motor ainda está montando");
    assert.ok(lido(amb).indexOf("montando a ideia…") >= 0, lido(amb));
    // o fim REAL (finally zera mont.montando; as notícias saem antes) publica
    // o verde na linha SEM nenhum clique ou repintura por outro gesto
    amb.montagemFoiRealizada();
    amb.terminarMontagem();
    await assentar();
    assert.equal(amb.VIBE.produzir.dados().etapas.ideia.estado, "verde",
      "o fim real publica na linha, sem gesto");
    assert.equal(amb.VIBE.produzir.dados().etapas.ideia.resumo,
      "montada na \"DECUPA.VIDEO ▸ EDIÇÃO B\"");
  });

test("recusa de pré-voo do motor devolve o checklist na hora (o finally zera " +
  "antes de o promise resolver)", async function () {
    var amb = await pintar({});
    botaoPorTexto(corpoIdeia(amb), "Gerar ideia").click();
    await assentar();
    assert.equal(amb.VIBE.produzir.dados().etapas.ideia.estado, "rodando");
    amb.recusarJob();
    await assentar();
    assert.equal(amb.VIBE.produzir.dados().etapas.ideia.estado, "aberto",
      "gate recusou: volta pro pré-voo honesto");
    assert.ok(botaoPorTexto(corpoIdeia(amb), "Gerar ideia"), lido(amb));
  });

test("reabrir a aba no MEIO da montagem repinta «rodando» e o fim real " +
  "publica o verde", async function () {
    var amb = await pintar({});
    botaoPorTexto(corpoIdeia(amb), "Gerar ideia").click();
    await assentar();
    amb.entregarJob();
    await assentar();
    // a aba fecha e reabre — a montagem é do fluxo e não morre com ela
    amb.VIBE.produzirEtapas.ideia.parar();
    amb.VIBE.produzirEtapas.ideia.iniciar();
    await assentar();
    assert.equal(amb.VIBE.produzir.dados().etapas.ideia.estado, "rodando",
      "reabrir no meio repinta a fase rodando (fonte: o motor)");
    assert.ok(lido(amb).indexOf("montando a ideia…") >= 0, lido(amb));
    amb.montagemFoiRealizada();
    amb.terminarMontagem();
    await assentar();
    assert.equal(amb.VIBE.produzir.dados().etapas.ideia.estado, "verde",
      "o fim real publica mesmo depois do ciclo parar/iniciar");
  });

test("com 2+ grades aparece um select simples e a escolhida viaja no opts",
  async function () {
    var amb = await pintar({
      camadas: [{ id: "cam1", sequenceId: "seq-1" }, { id: "cam2", sequenceId: "seq-1" }],
      grades: { cam1: { n: 21 }, cam2: { n: 16 } }   // 35 espaços < 49 takes: sem P12
    });
    var sel = tags(corpoIdeia(amb), "select")[0];
    assert.ok(sel, "o select das grades existe");
    assert.equal(tags(sel, "option").length, 2);
    sel.value = "cam2";
    sel.dispatch("change");
    await assentar();
    botaoPorTexto(corpoIdeia(amb), "Gerar ideia").click();
    await assentar();
    assert.equal(amb.chamadas.gerar[0].camadaId, "cam2");
  });

test("P12 pendente trava o CTA até o consentimento no item", async function () {
  var amb = await pintar({ grades: { cam1: { n: 85 } } });
  var cta = botaoPorTexto(corpoIdeia(amb), "Gerar ideia");
  assert.equal(cta.disabled, true, "o CTA espera a decisão do editor");
  cta.click();
  await assentar();
  assert.equal(amb.chamadas.gerar.length, 0, "sem consentir, nada roda");
  botaoPorTexto(corpoIdeia(amb), "montar repetindo").click();
  await assentar();
  assert.ok(lido(amb).indexOf("você topou") >= 0, lido(amb));
  cta = botaoPorTexto(corpoIdeia(amb), "Gerar ideia");
  assert.equal(cta.disabled, false);
  cta.click();
  await assentar();
  assert.equal(amb.chamadas.gerar.length, 1);
});

// ==================================================== (e) pós-criação (R3)
test("editPlan realized = verde com a cópia anunciada — nunca o checklist " +
  "em branco", async function () {
    var amb = await pintar({
      editPlans: { activeId: "plan1", byId: { plan1: { id: "plan1" } } },
      hostBindings: { sequences: { plan1: {
        state: "realized", targetSequenceId: "seq-9",
        targetSequenceName: "DECUPA.VIDEO ▸ EDIÇÃO B" } } }
    });
    var linha = amb.VIBE.produzir.dados().etapas.ideia;
    assert.equal(linha.estado, "verde");
    assert.equal(linha.resumo, "montada na \"DECUPA.VIDEO ▸ EDIÇÃO B\"");
    assert.equal(amb.VIBE.produzir.situacao("ideia", amb.VIBE.produzir.dados()),
      "verde-reaberto");
    var txt = lido(amb);
    assert.ok(txt.indexOf(
      "\"DECUPA.VIDEO ▸ EDIÇÃO B\" aberta agora · a sua ficou intacta") >= 0, txt);
    assert.ok(txt.indexOf("grade plantada") < 0,
      "reaberto NÃO é o checklist em branco (R3): " + txt);
    assert.ok(botaoPorTexto(corpoIdeia(amb), "🎲 criar outra ideia"), txt);
    assert.ok(botaoPorTexto(corpoIdeia(amb), "regerar"), txt);
    var refinar = botaoPorTexto(corpoIdeia(amb), "refinar ▾");
    assert.ok(refinar, txt);
    assert.equal(refinar.disabled, false,
      "F4.8b: o refinar deixou de apontar pro futuro — ele abre os atalhos");
    assert.ok(txt.indexOf("próxima parte desta obra") < 0, txt);
    // 🎲 cria OUTRA ideia pela mesma porta
    botaoPorTexto(corpoIdeia(amb), "🎲 criar outra ideia").click();
    await assentar();
    assert.equal(amb.chamadas.gerar.length, 1);
  });

// ==================================================== (f) a falha honesta
test("falha persistida na estação montar = «falhou» com a mesma porta de " +
  "Tentar de novo", async function () {
    var amb = await pintar({
      falha: { estacao: "montar", motivo: "a timeline sumiu no meio",
        vista: false, quando: 1 }
    });
    assert.equal(amb.VIBE.produzir.dados().etapas.ideia.estado, "falhou");
    var txt = lido(amb);
    assert.ok(txt.indexOf("Não consegui montar a ideia") >= 0, txt);
    assert.ok(txt.indexOf("a timeline sumiu no meio") >= 0, txt);
    botaoPorTexto(corpoIdeia(amb), "Tentar de novo").click();
    await assentar();
    assert.equal(amb.chamadas.gerar.length, 1, "a MESMA porta da montagem");
  });

test("falha já vista não assombra a etapa", async function () {
  var amb = await pintar({
    falha: { estacao: "montar", motivo: "coisa velha", vista: true, quando: 1 }
  });
  assert.equal(amb.VIBE.produzir.dados().etapas.ideia.estado, "aberto");
});

// ==================================================== (g) copy e honestidade
test("a copy do CTA promete a cópia e nada aqui fala «rascunho»", async function () {
  var amb = await pintar({});
  var txt = lido(amb) + " " + limpo(cabIdeia(amb));
  assert.ok(txt.indexOf(CTA) >= 0, txt);
  assert.ok(txt.toLowerCase().indexOf("rascunho") < 0, txt);
});

test("sem projeto configurado o checklist aponta os Brutos e o atalho abre a " +
  "etapa 1 da MESMA linha (R13)", async function () {
    var amb = await pintar({ semProjeto: true });
    var txt = lido(amb);
    assert.ok(txt.indexOf("Configure o projeto primeiro") >= 0, txt);
    botaoPorTexto(corpoIdeia(amb), "ir para os Brutos").click();
    await assentar();
    assert.equal(amb.VIBE.produzir.dados().aberta, "brutos");
    assert.equal(amb.VIBE.produzir.dados().modo, "manual");
    assert.equal(amb.chamadas.irAba.length, 0, "nada navega (R13)");
  });

test("a grade real é lida pela porta do fluxo, com a sequência do chip",
  async function () {
    var amb = await pintar({});
    assert.ok(amb.chamadas.lerGrid.length >= 1);
    assert.deepEqual(amb.chamadas.lerGrid[0], { camadaId: "cam1", seqId: "seq-1" });
    assert.ok(lido(amb).indexOf("grade plantada (41 marcas)") >= 0, lido(amb));
  });

test("M2 vivo: origem markers com só grade de música = ⚠ e nenhuma leitura " +
  "de grade fora da origem", async function () {
    var amb = await pintar({ origem: "markers" });   // camadas default: música
    var txt = lido(amb);
    assert.ok(txt.indexOf("grade plantada") < 0,
      "✓ só quando o motor aceitaria (o gate :9637-9645 recusaria): " + txt);
    assert.ok(txt.indexOf("markers") >= 0, txt);
    assert.ok(botaoPorTexto(corpoIdeia(amb), "ir para Música e batida"), txt);
    assert.equal(amb.chamadas.lerGrid.length, 0,
      "o pré-voo do motor só lê as grades da ORIGEM (fluxo.js:9634-9636)");
  });

test("M1: a conta do P12 é a do motor — música conta o compasso esticado " +
  "(fix B5), markers contam os vãos", async function () {
    // música: n=50 marcas ⇒ até 50 espaços (o motor estica +1 compasso,
    // fluxo.js:9782) — no limiar exato 49 takes < 50 espaços TEM aviso;
    // contar n−1 aqui deixaria repetir take sem consentimento.
    var amb = await pintar({ grades: { cam1: { n: 50 } } });
    var txt = lido(amb);
    assert.ok(txt.indexOf("49 takes para até 50 espaços") >= 0, txt);
    assert.ok(botaoPorTexto(corpoIdeia(amb), "montar repetindo"), txt);
    // markers: o fim é o último marker — n=50 marcas ⇒ 49 vãos = 49 takes,
    // sem aviso (nada de alarme falso)
    var amb2 = await pintar({
      origem: "markers",
      camadas: [{ id: "m1", sequenceId: "seq-1", tipoGrade: "markers" }],
      grades: { m1: { n: 50 } }
    });
    var txt2 = lido(amb2);
    assert.ok(txt2.indexOf("montar repetindo") < 0, txt2);
    assert.ok(txt2.indexOf("grade plantada (50 marcas)") >= 0, txt2);
  });

// ==================================================== F4.8b · Acabamento ▾
test("Acabamento ▾: fechado por padrão, famílias DO MOTOR com nome leigo, e " +
  "cada escrita vai pra chave durável + esquecer a foto", async function () {
    var amb = await pintar({});
    var txt = lido(amb);
    assert.ok(botaoPorTexto(corpoIdeia(amb), "Acabamento ▾"), txt);
    assert.ok(txt.indexOf("efeitos no corte · correção de cor · grading") >= 0, txt);
    assert.equal(tags(corpoIdeia(amb), "input").length, 0,
      "dobra fechada por padrão: nenhum campo à mostra");
    botaoPorTexto(corpoIdeia(amb), "Acabamento ▾").click();
    await assentar();
    var chk = caixaPorRotulo(corpoIdeia(amb), "efeitos no corte");
    assert.ok(chk, lido(amb));
    chk.checked = true;
    chk.dispatch("change");
    await assentar();
    assert.equal(amb.chamadas.gravaDiretor.length, 1);
    var grava = amb.chamadas.gravaDiretor[0];
    assert.deepEqual(Object.keys(grava), ["effects"],
      "só a chave dos efeitos viaja — o resto do pedido não é tocado");
    assert.equal(grava.effects.enabled, true);
    assert.deepEqual(grava.effects.selected,
      ["flash", "bounce", "glitch", "flicker"],
      "sem escolha salva vale o padrão do MOTOR: todas as famílias");
    assert.equal(grava.effects.colorCorrection, false);
    assert.equal(grava.effects.grading, false);
    assert.equal(amb.chamadas.esquecer, 1,
      "a escrita manda a estação Montar esquecer a foto velha");
    // ligado, as 4 famílias aparecem com o nome leigo do motor
    txt = lido(amb);
    ["Clarão", "Impacto", "Glitch", "Flicker"].forEach(function (nome) {
      assert.ok(caixaPorRotulo(corpoIdeia(amb), nome), "família sumiu: " + nome + " · " + txt);
    });
    // desmarcar uma família grava a lista real
    var glitch = caixaPorRotulo(corpoIdeia(amb), "Glitch");
    glitch.checked = false;
    glitch.dispatch("change");
    await assentar();
    assert.deepEqual(draftAtivo(amb).effects.selected, ["flash", "bounce", "flicker"]);
    // correção de cor e grading gravam as flags reais da chave durável
    var cor = caixaPorRotulo(corpoIdeia(amb), "correção de cor");
    cor.checked = true;
    cor.dispatch("change");
    await assentar();
    assert.equal(draftAtivo(amb).effects.colorCorrection, true);
    var grading = caixaPorRotulo(corpoIdeia(amb), "grading");
    grading.checked = true;
    grading.dispatch("change");
    await assentar();
    assert.equal(draftAtivo(amb).effects.grading, true);
    assert.equal(draftAtivo(amb).effects.enabled, true, "nada regravou o resto");
    assert.equal(amb.chamadas.esquecer, 4, "TODA escrita avisa a estação");
  });

test("anti-clobber (o bug real da F4.5): gravar aqui → a estação Montar mexe " +
  "→ nada regrava por cima", async function () {
    var amb = await pintar({ drafts: { activeId: "d1", byId: { d1: { id: "d1",
      effects: { enabled: false, selected: [] } } } } });
    // 1. a estação Montar fotografou a config ANTES (mont.diretor vivo)
    amb.estacaoMontarLe();
    // 2. a etapa grava o acabamento na dobra
    botaoPorTexto(corpoIdeia(amb), "Acabamento ▾").click();
    await assentar();
    var chk = caixaPorRotulo(corpoIdeia(amb), "efeitos no corte");
    chk.checked = true;
    chk.dispatch("change");
    await assentar();
    assert.equal(draftAtivo(amb).effects.enabled, true);
    assert.ok(amb.chamadas.esquecer >= 1, "a etapa mandou esquecer a foto");
    // 3. a estação mexe em OUTRA coisa e regrava o pedido inteiro
    amb.estacaoMontarMexe();
    assert.equal(draftAtivo(amb).effects.enabled, true,
      "a foto foi esquecida: a estação releu o projeto — nada regravou por cima");
    // contraprova de que a ameaça é real: uma foto velha NÃO esquecida clobberaria
    amb.fotoDiretor = { effects: { enabled: false, selected: [] } };
    amb.estacaoMontarMexe();
    assert.equal(draftAtivo(amb).effects.enabled, false,
      "o fake reproduz o clobber quando a foto não é esquecida (o bug da F4.5)");
  });

test("efeitos sem família: o ⚠ do checklist abre a dobra Acabamento (conserto " +
  "real, não texto)", async function () {
    var amb = await pintar({ drafts: { activeId: "d1", byId: { d1: { id: "d1",
      effects: { enabled: true, selected: [] } } } } });
    var txt = lido(amb);
    assert.ok(txt.indexOf("sem família escolhida") >= 0, txt);
    botaoPorTexto(corpoIdeia(amb), "abrir o acabamento").click();
    await assentar();
    assert.ok(caixaPorRotulo(corpoIdeia(amb), "efeitos no corte"),
      "a dobra abriu com os campos reais: " + lido(amb));
    // e dentro dela o aviso do MOTOR (o mesmo toast do gate :9606-9608)
    assert.ok(lido(amb).indexOf(
      "Marque pelo menos uma família de efeito ou desligue os efeitos.") >= 0, lido(amb));
  });

// ==================================================== F4.8b · Observações ▾
test("Observações ▾: fechada por padrão, a textarea persiste o pedido e " +
  "trocar o texto DESCONFIRMA a receita velha", async function () {
    var amb = await pintar({ drafts: { activeId: "d1", byId: { d1: { id: "d1",
      request: "só a Bia", confirmedInterpretation: { corte: "regras" } } } } });
    assert.equal(tags(corpoIdeia(amb), "textarea").length, 0, "dobra fechada");
    botaoPorTexto(corpoIdeia(amb), "Observações ▾").click();
    await assentar();
    var campo = tags(corpoIdeia(amb), "textarea")[0];
    assert.ok(campo, lido(amb));
    assert.equal(campo.value, "só a Bia", "a textarea nasce com o pedido durável");
    campo.value = "só o Carlos na pista";
    campo.dispatch("change");
    await assentar();
    var draft = draftAtivo(amb);
    assert.equal(draft.request, "só o Carlos na pista");
    assert.equal(draft.confirmedInterpretation, null,
      "texto novo NUNCA herda a confirmação do texto velho (senão o gate " +
      ":9601-9603 leria um empate falso via pedidoInicialSeguro)");
    assert.ok(amb.chamadas.esquecer >= 1, "a estação esquece a foto velha");
  });

test("Observações nunca bloqueia: pedido escrito sem confirmar deixa o CTA " +
  "vivo — e a montagem parte SEM o pedido, sem toast (a mecânica real: " +
  "pedidoInicialSeguro zera o pedido não confirmado na re-hidratação; o " +
  "gate :9601-9603 é inalcançável por este caminho)", async function () {
    var amb = await pintar({ drafts: { activeId: "d1", byId: { d1: { id: "d1",
      request: "só o Carlos" } } } });
    // a etapa conta a verdade ANTES: o item diz que o pedido não entra
    assert.ok(lido(amb).indexOf("não entra na montagem") >= 0, lido(amb));
    var cta = botaoPorTexto(corpoIdeia(amb), "Gerar ideia");
    assert.equal(cta.disabled, false, "nada nas Observações trava o CTA");
    cta.click();
    await assentar();
    assert.equal(amb.chamadas.gerar.length, 1,
      "a montagem dispara normalmente — ignorando o pedido pendente");
    assert.deepEqual(amb.chamadas.toasts, [],
      "nenhum toast: o motor NÃO recusa por este caminho (não prometa recusa)");
  });

test("«Entender o pedido» roda a CLI real e «Confirmar receita» passa pela " +
  "porta nova — o item do checklist fecha ✓", async function () {
    var amb = await pintar({ drafts: { activeId: "d1", byId: { d1: { id: "d1",
      request: "só o Carlos" } } } });
    assert.ok(lido(amb).indexOf("não entra na montagem") >= 0,
      "o ⚠ do pedido está de pé antes do entender: " + lido(amb));
    botaoPorTexto(corpoIdeia(amb), "Observações ▾").click();
    await assentar();
    botaoPorTexto(corpoIdeia(amb), "Entender o pedido").click();
    await assentar();
    assert.equal(amb.chamadas.python.length, 1, "a CLI é o motor — uma chamada");
    assert.equal(amb.chamadas.python[0].script, "X:/brain/diretor_texto_cli.py");
    assert.equal(amb.chamadas.python[0].args.length, 1, "argv = [entrada]");
    assert.equal(amb.chamadas.python[0].temMock, true, "o modo dev tem mock");
    var payload = amb.chamadas.tmp[0].payload;
    assert.equal(payload.pedido, "só o Carlos");
    assert.equal(payload.selecionados.length, 2,
      "os acervos marcados viajam pro dicionário de assuntos");
    assert.ok(lido(amb).indexOf("entendendo o pedido…") >= 0, lido(amb));
    var receita = { corte: "regras", fala: "off", efeitos: [],
      ousadia: "equilibrada", cronologico: false, assuntos: [] };
    amb.responderPython({ grupo: "entendi", receita: receita });
    await assentar();
    var txt = lido(amb);
    assert.ok(txt.indexOf("Entendi assim") >= 0, txt);
    assert.ok(txt.indexOf("Corte: por regras") >= 0,
      "o resumo REAL da receita (VIBE.diretorTextoUI.resumoReceita): " + txt);
    botaoPorTexto(corpoIdeia(amb), "Confirmar receita").click();
    await assentar();
    assert.equal(amb.chamadas.confirmar.length, 1, "a porta nova, uma vez");
    assert.deepEqual(amb.chamadas.confirmar[0], receita);
    txt = lido(amb);
    assert.ok(txt.indexOf("✓ Receita confirmada — a próxima confirmação será " +
      "a prévia dos cortes.") >= 0, txt);
    assert.ok(txt.indexOf("pedido entendido") >= 0, "o item do checklist fecha ✓: " + txt);
    assert.ok(!botaoPorTexto(corpoIdeia(amb), "Confirmar receita"),
      "confirmado não pede confirmação de novo");
  });

test("as outras duas respostas usam a copy REAL do motor", async function () {
  var amb = await pintar({ drafts: { activeId: "d1", byId: { d1: { id: "d1",
    request: "o carlos e o outro carlos" } } } });
  botaoPorTexto(corpoIdeia(amb), "Observações ▾").click();
  await assentar();
  botaoPorTexto(corpoIdeia(amb), "Entender o pedido").click();
  await assentar();
  amb.responderPython({ grupo: "preciso_confirmar",
    assuntos: [{ nome: "Carlos", evento: "pista" }, { nome: "Carlos", evento: "palco" }] });
  await assentar();
  var txt = lido(amb);
  assert.ok(txt.indexOf(
    "Preciso que você diferencie no texto: Carlos em pista; Carlos em palco.") >= 0, txt);
  botaoPorTexto(corpoIdeia(amb), "Entender o pedido").click();
  await assentar();
  amb.responderPython({ grupo: "nao_consigo_ainda", codigo: "resposta_invalida" });
  await assentar();
  txt = lido(amb);
  assert.ok(txt.indexOf("Não consegui transformar esse pedido numa receita " +
    "segura. Reescreva com outras palavras.") >= 0, txt);
  botaoPorTexto(corpoIdeia(amb), "Entender o pedido").click();
  await assentar();
  amb.responderPython({ grupo: "nao_consigo_ainda", codigo: "efeito_nao_disponivel" });
  await assentar();
  txt = lido(amb);
  assert.ok(txt.indexOf("Ainda não consigo aplicar Glow pelo Diretor. Retire " +
    "o Glow ou escolha Flash, Impacto, Glitch ou Flicker.") >= 0, txt);
  assert.equal(amb.chamadas.confirmar.length, 0, "nada foi confirmado no caminho");
});

test("CLI ocupada = o toast padrão do painel, sem fila nova", async function () {
  var amb = await pintar({ ocupado: true, drafts: { activeId: "d1",
    byId: { d1: { id: "d1", request: "só o Carlos" } } } });
  botaoPorTexto(corpoIdeia(amb), "Observações ▾").click();
  await assentar();
  botaoPorTexto(corpoIdeia(amb), "Entender o pedido").click();
  await assentar();
  assert.equal(amb.chamadas.python.length, 0, "nada roda nem enfileira");
  assert.ok(amb.chamadas.toasts.indexOf("Tem outro trabalho rodando agora. " +
    "Quando ele terminar, clique de novo — nada foi cancelado nem enfileirado.") >= 0,
    amb.chamadas.toasts.join(" | "));
});

test("pedido vazio: o entender avisa e não roda nada", async function () {
  var amb = await pintar({});
  botaoPorTexto(corpoIdeia(amb), "Observações ▾").click();
  await assentar();
  botaoPorTexto(corpoIdeia(amb), "Entender o pedido").click();
  await assentar();
  assert.equal(amb.chamadas.python.length, 0);
  assert.ok(amb.chamadas.toasts.indexOf(
    "Descreva o vídeo antes de pedir a interpretação.") >= 0,
    amb.chamadas.toasts.join(" | "));
});

test("a falha da CLI vira toast honesto e o botão volta", async function () {
  var amb = await pintar({ drafts: { activeId: "d1", byId: { d1: { id: "d1",
    request: "só o Carlos" } } } });
  botaoPorTexto(corpoIdeia(amb), "Observações ▾").click();
  await assentar();
  botaoPorTexto(corpoIdeia(amb), "Entender o pedido").click();
  await assentar();
  amb.falharPython("python sumiu");
  await assentar();
  assert.ok(amb.chamadas.toasts.some(function (t) {
    return t.indexOf("Não consegui entender o pedido") >= 0 &&
      t.indexOf("python sumiu") >= 0;
  }), amb.chamadas.toasts.join(" | "));
  assert.ok(botaoPorTexto(corpoIdeia(amb), "Entender o pedido"),
    "o botão volta pra tentar de novo: " + lido(amb));
});

// ==================================================== F4.8b · chips de assuntos
test("chips de assuntos: contagem dos APROVADOS, clique preenche o pedido nas " +
  "Observações — nunca um atalho por fora do entender/confirmar", async function () {
    var amb = await pintar({ assuntos: {
      u1: { nome: "Carlos", ocorrencias: ocorrencias(12, 3) },
      u2: { nome: "Bia", ocorrencias: ocorrencias(7) }
    } });
    var txt = lido(amb);
    assert.ok(txt.indexOf("Quem aparece mais?") >= 0, txt);
    assert.ok(txt.indexOf("Carlos ×12") >= 0, "recusado não conta ponto: " + txt);
    assert.ok(txt.indexOf("Bia ×7") >= 0, txt);
    assert.ok(botaoPorTexto(corpoIdeia(amb), "geral"), txt);
    botaoPorTexto(corpoIdeia(amb), "Carlos ×12").click();
    await assentar();
    assert.equal(draftAtivo(amb).request, "só Carlos",
      "o chip preenche o pedido durável");
    var campo = tags(corpoIdeia(amb), "textarea")[0];
    assert.ok(campo, "a dobra Observações abriu: " + lido(amb));
    assert.equal(campo.value, "só Carlos");
    // o chip NÃO é um atalho por fora: nada rodou, nada confirmou, nada montou
    assert.equal(amb.chamadas.python.length, 0);
    assert.equal(amb.chamadas.confirmar.length, 0);
    assert.equal(amb.chamadas.gerar.length, 0);
    assert.ok(lido(amb).indexOf("não entra na montagem") >= 0,
      "o pedido do chip passa pelo MESMO entender/confirmar: " + lido(amb));
  });

test("sem assunto aprovado: só o chip «geral», sem estado quebrado", async function () {
  var amb = await pintar({ assuntos: {
    u1: { nome: "Carlos", ocorrencias: ocorrencias(0, 2) }
  } });
  var txt = lido(amb);
  assert.ok(txt.indexOf("Quem aparece mais?") >= 0, txt);
  assert.ok(txt.indexOf("Carlos ×") < 0, "sem aprovado não há chip: " + txt);
  botaoPorTexto(corpoIdeia(amb), "geral").click();
  await assentar();
  var draft = draftAtivo(amb);
  assert.ok(!draft || String(draft.request || "") === "",
    "«geral» = sem assunto: a receita escolhida manda");
  assert.ok(tags(corpoIdeia(amb), "textarea")[0], "a dobra abre normal");
});

// ==================================================== F4.8b · Outros modos ▾
test("«Outros modos ▾»: o atalho NOMEADO abre a aba Livre com toast honesto — " +
  "a única navegação do módulo (exceção do R13)", async function () {
    var amb = await pintar({});
    botaoPorTexto(corpoIdeia(amb), "Outros modos ▾").click();
    await assentar();
    var atalho = botaoPorTexto(corpoIdeia(amb),
      "juntar takes em sequência, sem batida");
    assert.ok(atalho, lido(amb));
    atalho.click();
    await assentar();
    assert.deepEqual(amb.chamadas.nav, ["livre"]);
    assert.ok(amb.chamadas.toasts.some(function (t) {
      return t.indexOf("é o mesmo motor, não uma segunda versão") >= 0 &&
        t.indexOf("Burst") >= 0;
    }), amb.chamadas.toasts.join(" | "));
    // atalho, nunca segunda implementação: nada roda por aqui
    assert.equal(amb.chamadas.gerar.length, 0);
    assert.equal(amb.chamadas.python.length, 0);
  });

test("refinar ▾ ATIVO no pós-criação: os 3 atalhos apontam as ferramentas " +
  "reais da Livre", async function () {
    var amb = await pintar({
      editPlans: { activeId: "plan1", byId: { plan1: { id: "plan1" } } },
      hostBindings: { sequences: { plan1: {
        state: "realized", targetSequenceId: "seq-9",
        targetSequenceName: "DECUPA.VIDEO ▸ EDIÇÃO B" } } }
    });
    var refinar = botaoPorTexto(corpoIdeia(amb), "refinar ▾");
    assert.equal(refinar.disabled, false);
    refinar.click();
    await assentar();
    var txt = lido(amb);
    ["preencher buracos", "colar na batida", "tratar fala + música"]
      .forEach(function (rotulo) {
        assert.ok(botaoPorTexto(corpoIdeia(amb), rotulo), rotulo + " · " + txt);
      });
    botaoPorTexto(corpoIdeia(amb), "preencher buracos").click();
    await assentar();
    assert.deepEqual(amb.chamadas.nav, ["livre"]);
    assert.ok(amb.chamadas.toasts.some(function (t) {
      return t.indexOf("Tapa-buraco") >= 0 &&
        t.indexOf("é o mesmo motor, não uma segunda versão") >= 0;
    }), "o toast nomeia a ferramenta real (VIBE.acoes): " +
      amb.chamadas.toasts.join(" | "));
  });

// ==================================================== F4.8b · o recolher
test("recolher() fecha as dobras abertas (o hook da casca)", async function () {
  var amb = await pintar({});
  botaoPorTexto(corpoIdeia(amb), "Acabamento ▾").click();
  await assentar();
  assert.ok(caixaPorRotulo(corpoIdeia(amb), "efeitos no corte"), "dobra aberta");
  amb.VIBE.produzirEtapas.ideia.recolher();
  // reabrir a etapa repinta com as dobras fechadas
  cabIdeia(amb).click();
  await assentar();
  cabIdeia(amb).click();
  await assentar();
  assert.equal(tags(corpoIdeia(amb), "input").length, 0,
    "dobras fechadas depois do recolher: " + lido(amb));
});

// ==================================================== WP5b · o hook opcional
// A aba Livre hospeda este card e lá a fonte do Diretor é a POOL do topo.
// Este módulo não pode conhecer a Livre (R13), então o anfitrião passa uma
// porta em corpo(sit, st, {gerar}). Sem ela, tudo continua exatamente igual.
test("sem opts.gerar o card é o de hoje: o CTA vai direto pro motor",
  async function () {
    var amb = await pintar({});
    var raizCard = amb.VIBE.produzirEtapas.ideia.corpo("aberto",
      amb.VIBE.produzir.dados());
    botaoPorTexto(raizCard, "Gerar ideia").click();
    await assentar();
    assert.equal(amb.chamadas.gerar.length, 1,
      "o hook é INERTE quando não vem: a porta única continua sendo chamada");
    assert.ok(amb.chamadas.gerar[0].host, "com o host da própria etapa");
  });

test("com opts.gerar o CTA passa pela porta do anfitrião — com o MESMO opts " +
  "que iria pro motor", async function () {
    var amb = await pintar({});
    var recebidos = [];
    var raizCard = amb.VIBE.produzirEtapas.ideia.corpo("aberto",
      amb.VIBE.produzir.dados(),
      { gerar: function (opts) { recebidos.push(opts); return Promise.resolve({}); } });
    botaoPorTexto(raizCard, "Gerar ideia").click();
    await assentar();
    assert.equal(amb.chamadas.gerar.length, 0,
      "quem chama o motor agora é o anfitrião — nunca os dois");
    assert.equal(recebidos.length, 1);
    assert.ok(recebidos[0].host, "o host do progresso continua sendo o DA ETAPA");
    assert.equal(recebidos[0].camadaId, "cam1", "e a grade escolhida viaja junto");
    assert.equal(porClasse(raizCard, "pzi-mont-host").indexOf(recebidos[0].host) >= 0 ||
      recebidos[0].host.className === "pzi-mont-host", true,
      "o host é o pzi-mont-host desta etapa");
    // «rodando» continua DERIVANDO do motor (montagemUI.montando), nunca do
    // hook: neste ambiente o hook não repassou pro motor, e a etapa não
    // inventou um «rodando» que não existe.
    assert.equal(amb.VIBE.produzir.dados().etapas.ideia.estado, "aberto");
  });

test("VIBE.produzirIdeia.gerar() continua sendo a porta direta pro motor",
  async function () {
    var amb = await pintar({});
    amb.VIBE.produzirIdeia.gerar();
    await assentar();
    assert.equal(amb.chamadas.gerar.length, 1,
      "a porta pública não muda de comportamento por causa do hook");
  });

// ==================================================== WP5f — o balanço em leigo (F6/F7)
function balancoVazios(extra) {
  var b = { fonte: { tipo: "memoria", pilhas: ["duvida"], fechada: true }, ordem: "ia",
    elenco: 2, usados: 2, sobra: 0, vaos_total: 4, vaos_vazios: [3, 4], fora: [],
    completar_com: [], repetidos: 0, pilhas_usadas: { duvida: 2 } };
  Object.keys(extra || {}).forEach(function (k) { b[k] = extra[k]; });
  return b;
}

test("WP5f: vãos vazios são anunciados no card com os botões das OUTRAS pilhas; " +
  "«completar» só com algo marcado e leva a escolha pra porta", async function () {
    var amb = await pintar({ balanco: balancoVazios() });
    var txt = lido(amb);
    assert.ok(txt.indexOf("faltaram 2 vãos (nº 3, 4)") >= 0, txt);
    assert.ok(txt.indexOf("nada foi inventado") >= 0, txt);
    assert.ok(botaoPorTexto(corpoIdeia(amb), "Variação"), "pilha que não está na pool vira botão");
    assert.ok(botaoPorTexto(corpoIdeia(amb), "Descartados"));
    assert.equal(botaoPorTexto(corpoIdeia(amb), "Dúvida"), null,
      "a pilha que JÁ é a pool não é oferecida de novo");
    var completar = botaoPorTexto(corpoIdeia(amb), "completar com o que marquei");
    assert.ok(completar);
    assert.equal(completar.disabled, true, "sem marcar nada, não há o que completar");
    botaoPorTexto(corpoIdeia(amb), "Variação").click();
    await assentar();
    assert.equal(botaoPorTexto(corpoIdeia(amb), "Variação").getAttribute("aria-pressed"), "true");
    completar = botaoPorTexto(corpoIdeia(amb), "completar com o que marquei");
    assert.equal(completar.disabled, false);
    completar.click();
    await assentar();
    assert.equal(amb.chamadas.gerar.length, 1, "a MESMA porta única do motor");
    assert.deepEqual(JSON.parse(JSON.stringify(amb.chamadas.gerar[0].completarCom)), ["variacao"]);
    assert.equal(amb.chamadas.gerar[0].resumir, undefined);
  });

test("WP5f: sobra fora dos cortes — «resumir» só na ordem «a minha»; «ficaram de fora» em leigo",
  async function () {
    var minha = await pintar({ balanco: balancoVazios({ vaos_vazios: [], elenco: 5, usados: 3,
      sobra: 2, ordem: "minha", fora: ["ESTRANHO.MP4"] }) });
    var txt = lido(minha);
    assert.ok(txt.indexOf("sobraram 2 takes fora dos cortes") >= 0, txt);
    assert.ok(txt.indexOf("ficaram de fora (não estão na decupagem): ESTRANHO.MP4") >= 0, txt);
    assert.ok(txt.indexOf("faltaram") < 0 && txt.indexOf("faltou") < 0, "sem vão vazio, sem pilhas");
    var resumir = botaoPorTexto(corpoIdeia(minha), "resumir para caber nos cortes");
    assert.ok(resumir, txt);
    resumir.click();
    await assentar();
    assert.equal(minha.chamadas.gerar[0].resumir, true);
    var ia = await pintar({ balanco: balancoVazios({ vaos_vazios: [], sobra: 1, ordem: "ia" }) });
    assert.ok(lido(ia).indexOf("sobrou 1 take fora dos cortes") >= 0, lido(ia));
    assert.equal(botaoPorTexto(corpoIdeia(ia), "resumir para caber nos cortes"), null,
      "com «a IA decide» a curadoria já escolheu — não há o que resumir");
  });

test("WP5f: sem balanço (ou sem nada a dizer) o card não inventa bloco nenhum",
  async function () {
    var amb = await pintar({});
    assert.ok(lido(amb).indexOf("fora dos cortes") < 0);
    var nada = await pintar({ balanco: balancoVazios({ vaos_vazios: [], sobra: 0 }) });
    assert.ok(lido(nada).indexOf("fora dos cortes") < 0 && lido(nada).indexOf("faltaram") < 0);
  });

test("WP5f (F5): o consentimento P12 do checklist chega ao motor como repetir",
  async function () {
    var amb = await pintar({ grades: { cam1: { n: 80 } } });   // 80 espaços > 49 takes bons
    assert.ok(botaoPorTexto(corpoIdeia(amb), "montar repetindo"), lido(amb));
    botaoPorTexto(corpoIdeia(amb), "montar repetindo").click();
    await assentar();
    botaoPorTexto(corpoIdeia(amb), CTA).click();
    await assentar();
    assert.equal(amb.chamadas.gerar.length, 1);
    assert.equal(amb.chamadas.gerar[0].repetir, true);
    var sem = await pintar({});
    botaoPorTexto(corpoIdeia(sem), CTA).click();
    await assentar();
    assert.equal(sem.chamadas.gerar[0].repetir, undefined, "sem consentimento, nada de repetir");
  });
