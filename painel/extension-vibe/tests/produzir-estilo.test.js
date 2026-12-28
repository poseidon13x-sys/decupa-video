"use strict";
// Etapa 5 «Estilo» da aba «Produzir» (fatia F4.5).
// SPEC-PRODUZIR §2.5, §3.1, §4.2 e R2/R3/R13, com copy e interação do protótipo
// ratificado pelo dono no GATE F2 (docs/ux-produzir/prototipo/js/etapas.js,
// bloco «5 ESTILO»).
//
// O que este arquivo trava com força:
//   - R2: a etapa NÃO pergunta — ela mostra 4 cards com prova, e os 4 são
//     EXATAMENTE a whitelist do motor (cerebroReceitaValida). Um 5º id (o
//     «institucional», que virou o papel Espinha da Fala) não pode voltar como
//     card por acidente;
//   - a prova é a música DELE: cada card pulsa no BPM medido da grade ativa
//     (60/bpm segundos por batida). Sem batida lida, card estático e a verdade
//     escrita — nunca um pulso inventado;
//   - a escolha grava NAS MESMAS memórias que o Diretor lê (a entidade
//     `recipe` do projeto e o `mem.diretorCriativo` legado), com o mesmo shape
//     de `fluxo.js::persistirCriativoDe`. Nenhuma chave nova;
//   - a ousadia usa o rótulo REAL do motor (VIBE.diretorCriativoUI.rotuloOusadia)
//     e grava no mesmo lugar;
//   - R3: verde reaberto são os cards de novo, com o escolhido destacado;
//   - R13: nada aqui navega nem troca de modo.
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
var MUSICA = "D:\\EVENTOS\\formatura\\aftermovie_mix.wav";

// a grade REAL, no shape que grade.js::_paraCamada grava em mem.camadas
function camada(bpm) {
  return {
    id: "cam-1", bpm: bpm, fonteAudio: MUSICA, primeiraBatida: 0.12,
    musica: { dur_s: 214.9, drops: [72.4], drop_s: 72.4, sourceIn: 0,
      sourceOut: 214.9, offset_timeline: 0, fim_timeline: 214.9 }
  };
}

// Cópia FIEL de fluxo.js:7404-7411 (normalizarOusadia + rotuloOusadia). O gate
// do pytest (test_produzir_estilo_js.py) prova que o original continua assim —
// se ele mudar, o teste de lá cai antes deste aqui passar mentindo.
function diretorCriativoUiReal() {
  function normalizarOusadia(v) {
    var n = Number(v);
    return isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.5;
  }
  return {
    normalizarOusadia: normalizarOusadia,
    rotuloOusadia: function (v) {
      v = normalizarOusadia(v);
      return v <= 0.25 ? "segura" : (v < 0.7 ? "equilibrada" : "mais ousada");
    }
  };
}
// Cópia FIEL de fluxo.js:5738-5741 (a whitelist do motor) e de :5806-5828
// (origemInicialDiretor + os dois filtros que ela usa) — é essa função que
// decide, no motor, se os cortes saem dos markers ou da música. O gate do
// pytest prova que os originais continuam assim.
function montagemUiReal() {
  function sequenceIdDaCamada(cam) {
    return String((cam && cam.sequenceId) ||
      (cam && cam.realizacao && cam.realizacao.sequenceId) ||
      (cam && cam.clipeMusicaSequenceId) ||
      (cam && cam.musica && cam.musica.sequenceId) || "");
  }
  function camadasDoAlvo(camadas, sequenceId, personalizado) {
    var alvo = String(sequenceId || "");
    return (camadas || []).filter(function (cam) {
      var vinculo = sequenceIdDaCamada(cam);
      if (vinculo) { return !!alvo && vinculo === alvo; }
      return personalizado !== true;
    });
  }
  // fluxo.js:5322 + :5311 (cortesDaCamada). Nos fixtures os tempos são limpos,
  // então a contagem basta.
  function ehCamadaMarkers(cam) {
    var brutos = (cam && cam.cutTimes) instanceof Array ? cam.cutTimes : [];
    return !!(cam && cam.tipoGrade === "markers" && brutos.length >= 2);
  }
  return {
    cerebroReceitaValida: function (id) {
      var validas = ["festa_eletronica", "formatura", "emocional", "nicho"];
      return validas.indexOf(id) >= 0 ? id : "nicho";
    },
    ehNomeEdicaoVibe: function (nome) {
      return String(nome || "").indexOf("DECUPA.VIDEO ▸ EDIÇÃO") === 0;
    },
    origemInicialDiretor: function (draft, mem, sequenceId, personalizado) {
      mem = mem || {}; sequenceId = String(sequenceId || "");
      var cams = camadasDoAlvo(mem.camadas || [], sequenceId, personalizado === true);
      var temMarkers = false, temMusica = false, i;
      for (i = 0; i < cams.length; i++) {
        if (ehCamadaMarkers(cams[i])) { temMarkers = true; } else { temMusica = true; }
      }
      function existe(origem) {
        return origem === "markers" ? temMarkers : (origem === "musica" ? temMusica : false);
      }
      var porSequencia = mem.diretorCutOriginPorSequencia || {};
      var salva = sequenceId ? porSequencia[sequenceId] : "";
      if (existe(salva)) { return salva; }
      if (temMarkers && !temMusica) { return "markers"; }
      if (temMusica && !temMarkers) { return "musica"; }
      salva = draft && draft.cutOrigin;
      if (existe(salva)) { return salva; }
      salva = mem.diretorCutOrigin;
      if (existe(salva)) { return salva; }
      return temMarkers ? "markers" : "musica";
    }
  };
}
// as duas grades da mesma timeline: a dos markers do editor e a da música
function gradeDeMarkers() {
  return { id: "cam-mk", tipoGrade: "markers", sequenceId: "seq-1",
    cutTimes: [1.0, 2.0, 3.0] };
}
function gradeDeMusica() {
  return { id: "cam-1", sequenceId: "seq-1", bpm: 128, fonteAudio: MUSICA };
}

function ambiente(opts) {
  opts = opts || {};
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(
    ["diretor-args.js", "diretor-snapshot.js", "produzir.js",
      "produzir-estilo.js", "produzir-ui.js"], { document: doc });
  amb.doc = doc;
  amb.chamadas = { memoria: [], toasts: [], rascunhos: [], irAba: [], patch: [] };
  var memoria = opts.memoria || { devProduzir: true };
  if (opts.camadas) { memoria.camadas = opts.camadas; }
  if (opts.porSequencia) { memoria.diretorCutOriginPorSequencia = opts.porSequencia; }
  amb.VIBE.ponte = {
    projetoAtual: function () { return { id: "proj-1" }; },
    lerMemoria: function () { return memoria; },
    // o salvarMemoria real funde FUNDO (ponte.js::mergeDeep): gravar
    // produzir.estilo não pode apagar o produzir.musica da etapa vizinha
    salvarMemoria: function (p) {
      amb.chamadas.memoria.push(JSON.parse(JSON.stringify(p)));
      Object.keys(p || {}).forEach(function (k) {
        if (k === "produzir") {
          memoria.produzir = memoria.produzir || {};
          Object.keys(p.produzir).forEach(function (sub) {
            memoria.produzir[sub] = p.produzir[sub];
          });
          return;
        }
        memoria[k] = p[k];
      });
      return memoria;
    }
  };
  amb.VIBE.ui = { toast: function (m) { amb.chamadas.toasts.push(String(m)); } };
  // o projeto novo (project-store): entidade `recipe` + rascunho do Diretor
  amb.projeto = {
    recipes: opts.recipes || { activeId: null, byId: {} },
    directorDrafts: opts.drafts || { activeId: null, byId: {} }
  };
  amb.VIBE.projectStore = {
    alvoMontagemAtual: function () { return null; },
    lerProjeto: function () { return amb.projeto; },
    salvarRascunhoDiretor: function (dados) {
      amb.chamadas.rascunhos.push(JSON.parse(JSON.stringify(dados)));
      if (opts.storeQuebrado) { throw new Error("Não consegui acessar a memória deste projeto."); }
      var draft = amb.projeto.directorDrafts.byId["d1"] || { id: "d1" };
      if (Object.prototype.hasOwnProperty.call(dados, "recipe")) {
        amb.projeto.recipes.byId["r1"] = JSON.parse(JSON.stringify(dados.recipe));
        amb.projeto.recipes.activeId = "r1";
        draft.recipeId = "r1";
      }
      ["narrative", "cpm", "cutPosition", "rhythm"].forEach(function (campo) {
        if (Object.prototype.hasOwnProperty.call(dados, campo)) { draft[campo] = dados[campo]; }
      });
      amb.projeto.directorDrafts.byId["d1"] = draft;
      amb.projeto.directorDrafts.activeId = "d1";
      return amb.projeto;
    }
  };
  amb.VIBE.diretorCriativoUI = diretorCriativoUiReal();
  amb.VIBE.montagemUI = montagemUiReal();
  amb.chamadas.esquecer = 0;
  amb.VIBE.montagemUI.esquecerConfigDiretor = function () { amb.chamadas.esquecer++; };
  // a grade da música ativa é a da etapa 4 — uma fonte só (produzir-musica.js)
  amb.VIBE.produzirMusica = {
    gradePrincipal: function () { return opts.bpm ? camada(opts.bpm) : null; }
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
  porClasse(porClasse(host, "pz-etapa")[4], "pz-etapa-cab")[0].click();
  return amb;
}
function corpoEstilo(amb) {
  return porClasse(porClasse(amb.host, "pz-etapa")[4], "pz-etapa-corpo")[0] || null;
}
function cabEstilo(amb) {
  return porClasse(porClasse(amb.host, "pz-etapa")[4], "pz-etapa-cab")[0] || null;
}
function lido(amb) { return limpo(corpoEstilo(amb)); }
function cards(amb) { return porClasse(corpoEstilo(amb), "pze-card"); }
function ultimoCriativoNaMemoria(amb) {
  var achado = null;
  amb.chamadas.memoria.forEach(function (p) {
    if (p && p.diretorCriativo) { achado = p.diretorCriativo; }
  });
  return achado;
}
function ultimaReceitaNoProjeto(amb) {
  var achado = null;
  amb.chamadas.rascunhos.forEach(function (r) {
    if (r && r.recipe) { achado = r.recipe; }
  });
  return achado;
}

// ==================================================== (R2) os 4 cards da whitelist
test("os 4 cards são EXATAMENTE a whitelist do motor — nunca um 5º", async function () {
  var amb = await pintar({ bpm: 128 });
  var ids = amb.VIBE.produzirEstilo.RECEITAS.map(function (r) { return r.id; });
  assert.equal(ids.join(","), "festa_eletronica,formatura,emocional,nicho");
  assert.equal(cards(amb).length, 4, "quatro cards na tela, nem um a mais");
  var txt = lido(amb);
  assert.ok(txt.indexOf("Festa eletrônica") >= 0, txt);
  assert.ok(txt.indexOf("frenético · rajadas no fill") >= 0, txt);
  assert.ok(txt.indexOf("Formatura") >= 0, txt);
  assert.ok(txt.indexOf("solene · deixa durar") >= 0, txt);
  assert.ok(txt.indexOf("Emocional") >= 0, txt);
  assert.ok(txt.indexOf("respira entre momentos") >= 0, txt);
  assert.ok(txt.indexOf("Padrão do mercado") >= 0, txt);
  assert.ok(txt.indexOf("afters e festas · genérico") >= 0, txt);
  // a etapa não pergunta nada (R2 / decisão 3): sem pergunta-gate de evento
  assert.ok(txt.indexOf("?") < 0, "a etapa 5 não é pergunta: " + txt);
});

test("«institucional» não é card: ele virou o papel Espinha da Fala", async function () {
  var amb = await pintar({ bpm: 128 });
  assert.ok(lido(amb).toLowerCase().indexOf("institucional") < 0);
  // e a defesa é a whitelist REAL, não uma lista paralela: um id que o motor
  // recusa não pode virar card nem por engano
  var validos = amb.VIBE.produzirEstilo.RECEITAS.filter(function (r) {
    return amb.VIBE.montagemUI.cerebroReceitaValida(r.id) === r.id;
  });
  assert.equal(validos.length, 4);
});

// ==================================================== a prova: o pulso na música dele
test("cada card pulsa no BPM real medido da música ativa (60/bpm)", async function () {
  var amb = await pintar({ bpm: 128 });
  assert.ok(lido(amb).indexOf("128 BPM") >= 0, lido(amb));
  var barras = porClasse(corpoEstilo(amb), "pze-pulso");
  assert.ok(barras.length >= 4, "cada card tem a sua prova pulsando");
  barras.forEach(function (b) {
    assert.equal(b.style.animationDuration, "0.469s",
      "60/128 = 0,469s por batida — o pulso é a música dele");
  });
  assert.equal(amb.VIBE.produzirEstilo.duracaoPulso(), "0.469s");
});

test("sem batida lida os cards ficam estáticos e a etapa conta a verdade",
  async function () {
    var amb = await pintar({});
    assert.equal(amb.VIBE.produzirEstilo.bpm(), 0);
    assert.equal(amb.VIBE.produzirEstilo.duracaoPulso(), "");
    porClasse(corpoEstilo(amb), "pze-pulso").forEach(function (b) {
      assert.ok(!b.style.animationDuration, "sem BPM ninguém inventa pulso");
    });
    assert.ok(lido(amb).indexOf("a prova pulsa quando a música tiver batida lida") >= 0,
      lido(amb));
    // e os cards continuam clicáveis: escolher o estilo não depende da batida
    assert.equal(cards(amb).length, 4);
  });

// ==================================================== a gravação (§4.2)
test("clicar num card grava a receita nas MESMAS memórias que o Diretor lê",
  async function () {
    var amb = await pintar({ bpm: 128 });
    botaoPorTexto(corpoEstilo(amb), "Festa eletrônica").click();
    await assentar();
    // 1) a entidade `recipe` do projeto — o que diretorConfigAtual lê PRIMEIRO
    var recipe = ultimaReceitaNoProjeto(amb);
    assert.deepEqual(recipe, {
      recipeKey: "festa_eletronica", creativeEnabled: true,
      boldness: 0.5, chronological: false, order: "ia"
    });
    // 2) o mem.diretorCriativo legado — o mesmo shape de persistirCriativoDe
    // (WP5f: a ordem viaja junto; o booleano continua, derivado)
    assert.deepEqual(ultimoCriativoNaMemoria(amb), {
      ligado: true, receita: "festa_eletronica", ousadia: 0.5, cronologico: false, ordem: "ia"
    });
    // e nenhuma chave nova foi inventada pra guardar estilo
    amb.chamadas.memoria.forEach(function (p) {
      Object.keys(p).forEach(function (k) {
        assert.ok(["diretorCriativo", "produzir"].indexOf(k) >= 0,
          "chave nova na memória do painel: " + k);
      });
    });
  });

test("a ousadia usa o rótulo REAL do motor e grava no mesmo lugar",
  async function () {
    var amb = await pintar({ bpm: 128 });
    botaoPorTexto(corpoEstilo(amb), "Formatura").click();
    await assentar();
    var slider = tags(corpoEstilo(amb), "input")[0];
    assert.ok(slider, "o slider de ousadia está na tela");
    assert.equal(slider.type, "range");
    assert.equal(slider.min, "0");
    assert.equal(slider.max, "1");
    assert.ok(lido(amb).indexOf("equilibrada") >= 0, lido(amb));
    // arrastar dá feedback vivo ANTES de soltar (o rótulo muda no input)
    slider.value = "0.85";
    slider.listeners.input();
    assert.ok(lido(amb).indexOf("mais ousada") >= 0, lido(amb));
    // e soltar grava — nos dois lugares, sem perder a receita já escolhida
    slider.listeners.change();
    await assentar();
    assert.deepEqual(ultimoCriativoNaMemoria(amb), {
      ligado: true, receita: "formatura", ousadia: 0.85, cronologico: false, ordem: "ia"
    });
    assert.equal(ultimaReceitaNoProjeto(amb).boldness, 0.85);
    assert.equal(amb.VIBE.produzirEstilo.rotuloOusadia(), "mais ousada");
    // os três rótulos do motor, sem inventar um quarto
    assert.equal(amb.VIBE.produzirEstilo.rotuloOusadia(0.1), "segura");
    assert.equal(amb.VIBE.produzirEstilo.rotuloOusadia(0.5), "equilibrada");
    assert.equal(amb.VIBE.produzirEstilo.rotuloOusadia(0.9), "mais ousada");
    // a frase ratificada do mockup fica na tela
    assert.ok(lido(amb).indexOf(
      "Ousadia — segura fica na grade; ousada arrisca síncope e câmera lenta") >= 0, lido(amb));
  });

test("ordem cronológica é uma decisão separada e não anula receita nem markers",
  async function () {
    var amb = await pintar({
      bpm: 128,
      camadas: [gradeDeMarkers(), gradeDeMusica()],
      porSequencia: { "seq-1": "markers" }
    });
    botaoPorTexto(corpoEstilo(amb), "Emocional").click();
    await assentar();
    var txt = lido(amb);
    assert.ok(txt.indexOf("Seus markers mandam na posição e na quantidade dos cortes") >= 0, txt);
    assert.ok(txt.indexOf("A ordem cronológica não anula a receita") >= 0, txt);
    botaoPorTexto(corpoEstilo(amb), "Cronológica — pela hora de gravação").click();
    await assentar();
    assert.deepEqual(ultimoCriativoNaMemoria(amb), {
      ligado: true, receita: "emocional", ousadia: 0.5, cronologico: true, ordem: "cronologica"
    });
    assert.equal(ultimaReceitaNoProjeto(amb).order, "cronologica");
    assert.equal(amb.VIBE.produzirEstilo.escolhida().receita, "emocional");
    assert.equal(amb.VIBE.produzirEstilo.escolhida().cronologico, true);
  });

test("a etapa lê a escolha com a MESMA precedência do Diretor (recipe antes do legado)",
  async function () {
    var amb = await pintar({
      bpm: 128,
      memoria: { devProduzir: true,
        diretorCriativo: { ligado: true, receita: "nicho", ousadia: 0.1, cronologico: false } },
      recipes: { activeId: "r1", byId: { r1: { id: "r1", recipeKey: "emocional",
        creativeEnabled: true, boldness: 0.8, chronological: true } } },
      drafts: { activeId: "d1", byId: { d1: { id: "d1", recipeId: "r1" } } }
    });
    var atual = amb.VIBE.produzirEstilo.escolhida();
    assert.equal(atual.receita, "emocional", "a entidade do projeto manda");
    assert.equal(atual.ousadia, 0.8);
    assert.equal(atual.cronologico, true, "o que não é desta etapa é preservado");
    // e o cronológico do Diretor não é apagado ao trocar de estilo aqui
    botaoPorTexto(corpoEstilo(amb), "Padrão do mercado").click();
    await assentar();
    assert.deepEqual(ultimoCriativoNaMemoria(amb), {
      ligado: true, receita: "nicho", ousadia: 0.8, cronologico: true, ordem: "cronologica"
    });
  });

test("sem entidade no projeto, a etapa cai no mem.diretorCriativo legado",
  async function () {
    var amb = await pintar({
      bpm: 128,
      memoria: { devProduzir: true,
        diretorCriativo: { ligado: true, receita: "formatura", ousadia: 0.2, cronologico: false } }
    });
    var atual = amb.VIBE.produzirEstilo.escolhida();
    assert.equal(atual.receita, "formatura");
    assert.equal(atual.ousadia, 0.2);
    assert.ok(lido(amb).indexOf("segura") >= 0, lido(amb));
  });

// ==================================================== §3.1 + R3
test("receita escolhida = verde com resumo; reaberta = os cards com o escolhido destacado",
  async function () {
    var amb = await pintar({ bpm: 128 });
    assert.equal(amb.VIBE.produzir.dados().etapas.estilo.estado, "aberto");
    botaoPorTexto(corpoEstilo(amb), "Festa eletrônica").click();
    await assentar();
    var linha = amb.VIBE.produzir.dados().etapas.estilo;
    assert.equal(linha.estado, "verde");
    assert.equal(linha.resumo, "Festa eletrônica · ousadia equilibrada");
    assert.ok(limpo(cabEstilo(amb)).indexOf("Festa eletrônica · ousadia equilibrada") >= 0,
      limpo(cabEstilo(amb)));
    // R3: reaberta ela não volta em branco — são os cards, com o escolhido on
    assert.equal(amb.VIBE.produzir.situacao("estilo", amb.VIBE.produzir.dados()),
      "verde-reaberto");
    var ligados = cards(amb).filter(function (c) {
      return String(c.className).indexOf("on") >= 0;
    });
    assert.equal(ligados.length, 1);
    assert.ok(texto(ligados[0]).indexOf("Festa eletrônica") >= 0);
    assert.equal(ligados[0].getAttribute("aria-pressed"), "true");
  });

// ==================================================== o modo régua (§2.5 / PRD 5)
test("«Eu ajusto tudo» abre a régua real e grava pela porta do rascunho do Diretor",
  async function () {
    var amb = await pintar({ bpm: 128 });
    var dobra = botaoPorTexto(corpoEstilo(amb), "⚙ Eu ajusto tudo (modo régua)");
    assert.ok(dobra, lido(amb));
    assert.ok(lido(amb).indexOf("narrativa · cortes por minuto · onde cortar no take · ritmo") < 0,
      "a dobra nasce fechada — ela não ocupa espaço antes do clique");
    dobra.click();
    await assentar();
    var txt = lido(amb);
    assert.ok(txt.indexOf("narrativa · cortes por minuto · onde cortar no take · ritmo") >= 0, txt);
    var selects = tags(corpoEstilo(amb), "select");
    assert.equal(selects.length, 4, "narrativa · cortes por minuto · onde cortar · ritmo");
    selects[1].value = "70";
    selects[1].listeners.change();
    await assentar();
    var ultimo = amb.chamadas.rascunhos[amb.chamadas.rascunhos.length - 1];
    assert.equal(ultimo.cpm, 70, "cpm vai pro rascunho do Diretor, como número");
    assert.equal(amb.VIBE.produzirEstilo.regua().cpm, 70);
  });

test("a régua é o motor clássico: mexer nela tira o estilo, e o card volta a valer",
  async function () {
    var amb = await pintar({ bpm: 128 });
    botaoPorTexto(corpoEstilo(amb), "Emocional").click();
    await assentar();
    botaoPorTexto(corpoEstilo(amb), "⚙ Eu ajusto tudo (modo régua)").click();
    await assentar();
    // com estilo escolhido a dobra conta a verdade do motor e oferece a saída
    var txt = lido(amb);
    assert.ok(txt.indexOf("Com um estilo escolhido, a receita manda na narrativa, " +
      "nos cortes por minuto e em onde cortar.") >= 0, txt);
    assert.equal(tags(corpoEstilo(amb), "select").length, 0,
      "régua inerte embaixo de uma receita seria mentira");
    botaoPorTexto(corpoEstilo(amb), "tirar o estilo e ajustar na mão").click();
    await assentar();
    assert.equal(ultimoCriativoNaMemoria(amb).ligado, false);
    assert.equal(ultimaReceitaNoProjeto(amb).creativeEnabled, false);
    assert.equal(tags(corpoEstilo(amb), "select").length, 4, "agora a régua é de verdade");
    assert.equal(amb.VIBE.produzir.dados().etapas.estilo.estado, "aberto");
    // e clicar num card de novo devolve o estilo
    botaoPorTexto(corpoEstilo(amb), "Emocional").click();
    await assentar();
    assert.equal(ultimoCriativoNaMemoria(amb).ligado, true);
    assert.equal(ultimoCriativoNaMemoria(amb).receita, "emocional");
  });

// ==================================================== honestidade + R13
test("a prévia do topo não é vendida como viva enquanto não receber o estilo",
  async function () {
    var amb = await pintar({ bpm: 128 });
    assert.ok(lido(amb).indexOf(
      "A prévia aqui de cima ainda não reage ao estilo nem à ousadia") >= 0, lido(amb));
  });

test("R13: escolher estilo não navega nem troca de modo", async function () {
  var amb = await pintar({ bpm: 128 });
  botaoPorTexto(corpoEstilo(amb), "Festa eletrônica").click();
  await assentar();
  assert.equal(amb.chamadas.irAba.length, 0);
  assert.equal(amb.chamadas.patch.length, 0);
  assert.equal(amb.VIBE.produzir.dados().modo, "manual");
});

test("memória do projeto quebrada não engole a escolha em silêncio",
  async function () {
    var amb = await pintar({ bpm: 128, storeQuebrado: true });
    botaoPorTexto(corpoEstilo(amb), "Formatura").click();
    await assentar();
    // o legado foi gravado do mesmo jeito e a etapa conta o que houve
    assert.equal(ultimoCriativoNaMemoria(amb).receita, "formatura");
    assert.ok(lido(amb).indexOf("Não consegui guardar o estilo no projeto") >= 0, lido(amb));
  });

// ============ o conserto do clobber (a foto velha do Diretor em RAM)
test("cada escrita da etapa faz o Diretor esquecer a foto velha da configuração",
  async function () {
    // A estação Montar (que a etapa 4 acorda invisível) materializa
    // mont.diretor UMA vez. Sem este aviso, aplicar uma grade depois de
    // escolher o estilo regravaria o pedido a partir da RAM velha e desfaria a
    // escolha em silêncio.
    var amb = await pintar({ bpm: 128 });
    assert.equal(amb.chamadas.esquecer, 0, "abrir a etapa não mexe em nada");
    botaoPorTexto(corpoEstilo(amb), "Festa eletrônica").click();
    await assentar();
    assert.equal(amb.chamadas.esquecer, 1, "escolher o card avisa");
    var slider = tags(corpoEstilo(amb), "input")[0];
    slider.value = "0.85";
    slider.listeners.change();
    await assentar();
    assert.equal(amb.chamadas.esquecer, 2, "mexer na ousadia avisa");
    botaoPorTexto(corpoEstilo(amb), "⚙ Eu ajusto tudo (modo régua)").click();
    await assentar();
    assert.equal(amb.chamadas.esquecer, 2, "abrir a dobra não é escrita");
    botaoPorTexto(corpoEstilo(amb), "tirar o estilo e ajustar na mão").click();
    await assentar();
    assert.equal(amb.chamadas.esquecer, 3, "tirar o estilo avisa");
    var selects = tags(corpoEstilo(amb), "select");
    selects[0].value = "cronologia";
    selects[0].listeners.change();
    await assentar();
    assert.equal(amb.chamadas.esquecer, 4, "mexer na régua avisa");
  });

// ============ §3.1: a régua também é resposta desta etapa (decisão 21)
test("ajustar a régua fecha a etapa em verde, com resumo honesto",
  async function () {
    var amb = await pintar({ bpm: 128 });
    botaoPorTexto(corpoEstilo(amb), "⚙ Eu ajusto tudo (modo régua)").click();
    await assentar();
    var selects = tags(corpoEstilo(amb), "select");
    selects[1].value = "70";
    selects[1].listeners.change();
    await assentar();
    var linha = amb.VIBE.produzir.dados().etapas.estilo;
    assert.equal(linha.estado, "verde");
    assert.equal(linha.resumo, "ajuste na mão · 70 cortes/min");
    assert.ok(limpo(cabEstilo(amb)).indexOf("ajuste na mão · 70 cortes/min") >= 0,
      limpo(cabEstilo(amb)));
    // e escolher um card depois disso volta a mandar: a receita substitui a régua
    botaoPorTexto(corpoEstilo(amb), "Emocional").click();
    await assentar();
    assert.equal(amb.VIBE.produzir.dados().etapas.estilo.resumo,
      "Emocional · ousadia equilibrada");
  });

test("com os cortes nos markers o resumo não promete cortes por minuto",
  async function () {
    var amb = await pintar({
      bpm: 128,
      camadas: [gradeDeMarkers(), gradeDeMusica()],
      porSequencia: { "seq-1": "markers" },
      drafts: { activeId: "d1", byId: { d1: { id: "d1", cutOrigin: "markers", cpm: 41 } } }
    });
    botaoPorTexto(corpoEstilo(amb), "⚙ Eu ajusto tudo (modo régua)").click();
    await assentar();
    var selects = tags(corpoEstilo(amb), "select");
    selects[3].value = "intenso";
    selects[3].listeners.change();
    await assentar();
    assert.equal(amb.VIBE.produzir.dados().etapas.estilo.resumo,
      "ajuste na mão · cortes nos seus markers",
      "com a régua nos markers o motor ignora o cpm — prometer o número seria mentira");
  });

test("a origem do corte é a do MOTOR, não o campo obsoleto do pedido",
  async function () {
    // Repro cross-etapa: (1) etapa 4 aplica uma grade de MARKERS →
    // guardarOrigemDiretor grava a memória E o pedido (a estação tinha a foto
    // viva); (2) a etapa 5 grava e manda esquecer a foto; (3) etapa 4 aplica
    // uma grade de MÚSICA → guardarOrigemDiretor atualiza a memória mas PULA o
    // pedido (guarda `if (mont.diretor)`), então draft.cutOrigin fica preso em
    // "markers". Ler o campo cru aqui faria a etapa 5 prometer «cortes nos
    // seus markers» com o motor cortando pela música.
    var amb = await pintar({
      bpm: 128,
      camadas: [gradeDeMarkers(), gradeDeMusica()],
      porSequencia: { "seq-1": "musica" },
      drafts: { activeId: "d1", byId: { d1: { id: "d1", cutOrigin: "markers", cpm: 41 } } }
    });
    assert.equal(amb.VIBE.produzirEstilo.regua().markers, false,
      "a memória por sequência é quem manda — o pedido está obsoleto");
    botaoPorTexto(corpoEstilo(amb), "⚙ Eu ajusto tudo (modo régua)").click();
    await assentar();
    var selects = tags(corpoEstilo(amb), "select");
    selects[3].value = "intenso";
    selects[3].listeners.change();
    await assentar();
    assert.equal(amb.VIBE.produzir.dados().etapas.estilo.resumo,
      "ajuste na mão · 41 cortes/min");
  });

test("sem grade de markers nenhuma, a origem salva não vira promessa",
  async function () {
    // a mesma guarda `existe()` do motor: origem salva que não tem grade
    // correspondente nesta timeline não decide nada
    var amb = await pintar({
      bpm: 128,
      camadas: [gradeDeMusica()],
      porSequencia: { "seq-1": "markers" },
      drafts: { activeId: "d1", byId: { d1: { id: "d1", cutOrigin: "markers" } } }
    });
    assert.equal(amb.VIBE.produzirEstilo.regua().markers, false);
  });

test("verde reaberto pela régua traz a dobra ABERTA, com os valores (R3)",
  async function () {
    var amb = await pintar({ bpm: 128 });
    botaoPorTexto(corpoEstilo(amb), "⚙ Eu ajusto tudo (modo régua)").click();
    await assentar();
    var selects = tags(corpoEstilo(amb), "select");
    selects[1].value = "55";
    selects[1].listeners.change();
    await assentar();
    // sair da aba e voltar (a memória de sessão morre; a resposta, não)
    amb.VIBE.produzirEstilo.parar();
    amb.VIBE.produzirEstilo.iniciar();
    await assentar();
    assert.equal(amb.VIBE.produzir.dados().etapas.estilo.estado, "verde");
    assert.equal(amb.VIBE.produzir.situacao("estilo", amb.VIBE.produzir.dados()),
      "verde-reaberto");
    var deVolta = tags(corpoEstilo(amb), "select");
    assert.equal(deVolta.length, 4, "a etapa reabre no objeto dela: a régua");
    assert.equal(deVolta[1].value, "55", "e com os valores que ele deixou");
    // e fechar a dobra continua sendo gesto dele
    botaoPorTexto(corpoEstilo(amb), "⚙ Eu ajusto tudo (modo régua)").click();
    await assentar();
    assert.equal(tags(corpoEstilo(amb), "select").length, 0);
  });

test("a etapa 5 não edita o estado das vizinhas", async function () {
  var amb = await pintar({ bpm: 128 });
  botaoPorTexto(corpoEstilo(amb), "Festa eletrônica").click();
  await assentar();
  var etapas = amb.VIBE.produzir.dados().etapas;
  assert.deepEqual(Object.keys(etapas), ["estilo"]);
});

// ==================================================== WP5f — as três ordens (F8/F9)
test("WP5f: três botões de ordem; «A minha» nasce desligada e diz o porquê",
  async function () {
    var amb = await pintar({ bpm: 128 });
    var corpo = corpoEstilo(amb);
    var ia = botaoPorTexto(corpo, "A IA decide");
    var cro = botaoPorTexto(corpo, "Cronológica — pela hora de gravação");
    var minha = botaoPorTexto(corpo, "A minha — a ordem da timeline");
    assert.ok(ia && cro && minha, lido(amb));
    assert.equal(ia.getAttribute("aria-pressed"), "true", "ia é o padrão");
    assert.equal(minha.disabled, true, "sem seleção como fonte, «A minha» não existe");
    assert.equal(minha.getAttribute("aria-disabled"), "true");
    assert.ok(lido(amb).indexOf("só existe quando a fonte é a sua seleção na timeline") >= 0, lido(amb));
    assert.ok(lido(amb).indexOf("A ordem cronológica não anula a receita") >= 0);
    assert.ok(lido(amb).indexOf("Ordem livre / narrativa da receita") < 0, "o botão antigo morreu");
  });

test("WP5f: o host diz que a fonte é a seleção -> «A minha» liga e grava ordem minha",
  async function () {
    var amb = await pintar({ bpm: 128 });
    var corpo = amb.VIBE.produzirEtapas.estilo.corpo("aberto", {}, { fonteSelecao: true });
    var minha = botaoPorTexto(corpo, "A minha — a ordem da timeline");
    assert.ok(minha);
    assert.equal(minha.disabled, false);
    assert.ok(limpo(corpo).indexOf("só existe quando a fonte") < 0, "sem nota quando ela liga");
    minha.click();
    await assentar();
    assert.equal(amb.VIBE.produzirEstilo.escolhida().ordem, "minha");
    assert.equal(amb.VIBE.produzirEstilo.escolhida().cronologico, false, "minha NUNCA é cronológico");
    assert.equal(ultimaReceitaNoProjeto(amb).order, "minha");
    assert.equal(ultimoCriativoNaMemoria(amb).ordem, "minha");
  });

test("WP5f migração: recipe.chronological true sem order vira ordem cronologica; " +
  "order explícito vence; o legado migra igual", async function () {
    var amb = await pintar({
      bpm: 128,
      recipes: { activeId: "r1", byId: { r1: { id: "r1", recipeKey: "emocional",
        creativeEnabled: true, boldness: 0.8, chronological: true } } },
      drafts: { activeId: "d1", byId: { d1: { id: "d1", recipeId: "r1" } } }
    });
    assert.equal(amb.VIBE.produzirEstilo.escolhida().ordem, "cronologica");
    assert.equal(amb.VIBE.produzirEstilo.escolhida().cronologico, true);
    var amb2 = await pintar({
      bpm: 128,
      recipes: { activeId: "r1", byId: { r1: { id: "r1", recipeKey: "emocional",
        creativeEnabled: true, boldness: 0.8, chronological: true, order: "minha" } } },
      drafts: { activeId: "d1", byId: { d1: { id: "d1", recipeId: "r1" } } }
    });
    assert.equal(amb2.VIBE.produzirEstilo.escolhida().ordem, "minha", "a ordem explícita manda");
    var amb3 = await pintar({
      bpm: 128,
      memoria: { devProduzir: true,
        diretorCriativo: { ligado: true, receita: "nicho", ousadia: 0.1, cronologico: true } }
    });
    assert.equal(amb3.VIBE.produzirEstilo.escolhida().ordem, "cronologica", "o legado migra na leitura");
    assert.equal(amb3.VIBE.produzirEstilo.resumo(), "Padrão do mercado · ousadia segura · ordem cronológica");
    amb3.VIBE.produzirEstilo.ajustarOrdem("minha");
    await assentar();
    assert.equal(amb3.VIBE.produzirEstilo.resumo(), "Padrão do mercado · ousadia segura · na minha ordem");
    amb3.VIBE.produzirEstilo.ajustarCronologia(false);
    await assentar();
    assert.equal(amb3.VIBE.produzirEstilo.escolhida().ordem, "ia", "o chamador antigo continua funcionando");
  });
