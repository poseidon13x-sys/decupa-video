"use strict";
// Modo ⚡ FILA AUTOMATIZADA da aba «Produzir» (sub-fatias F5a + F5c) —
// SPEC-PRODUZIR §3.2/§3.3/§3.4, decisões 8, 10, 26.d e 27, R6/R13.
//
// O que este arquivo trava com força:
//   - as 6 caixas com HERANÇA derivada da linha (nunca um segundo estado);
//   - Resumo só roda quando marcado; resumo/ideia auto-marcam o
//     movimento com o toast do protótipo;
//   - mini-config INLINE hospedando os corpos REAIS das etapas 4/5/6
//     (host diferente, mesma função — nunca uma segunda implementação);
//   - «nunca gerar às cegas»: faltas leigas antes do disparo; os args da
//     ideia congelados no contrato da F5b;
//   - disparo: plano pela porta única (largada.montarPlano), armário
//     v4.correntes::<projeto>, job fila.js tipo "producao";
//   - R6 anti-colisão: com a fila viva a linha fica em leitura nos DOIS
//     modos — botão desabilitado com motivo no title, nunca inerte-mudo;
//   - ✕ cancelar PERMANECE na FILA (decisão 27), estado-com-saídas;
//   - «rascunho» NUNCA aparece no DOM do modo FILA, em nenhuma fase;
//   - boot/reidratação: plano vivo reata; heartbeat morto é falha honesta;
//   - F5c: grade conferida (lerGridReal) ANTES de aterrissar a ideia;
//     aterrissagem idempotente por plano.aterrissagem; ritmo NUNCA aplicado
//     escondido (botão «aplicar o ritmo agora»).
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");

// ---------------------------------------------------------------- DOM fake
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.type = ""; this.id = ""; this.title = "";
  this.parentNode = null;
  this.isConnected = true;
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
Elemento.prototype.click = function () { if (this.listeners.click && !this.disabled) { this.listeners.click(); } };
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});

function criarDocumento() {
  var head = new Elemento("head");
  return {
    head: head, body: new Elemento("body"),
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
// decisão 30: o card-acordeão de uma caixa da FILA (checkbox + config juntos)
function cardDe(no, rotulo) {
  return porClasse(no, "pzf-cx").filter(function (c) {
    var chk = porClasse(c, "pzf-chk")[0];
    return chk && texto(chk).indexOf(rotulo) >= 0;
  })[0] || null;
}
function dentroDe(no, anc) {
  var p = no;
  while (p) { if (p === anc) { return true; } p = p.parentNode; }
  return false;
}
function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }

// ---------------------------------------------------------------- ambiente
var CTX = { sequenceID: "seq-1", nome: "CLIENTE PILULA 03", fps: 30, w: 1920, h: 1080 };
var ALVO = { sequenceId: "seq-1", sequenceName: "CLIENTE PILULA 03", provenance: "user" };
var CHAVE_ARMARIO = "v4.correntes::proj1";

function loteConcluido(extra) {
  var p = {
    versao: 1, idLote: "lote-1", filaId: "preparacao-lote-1",
    nomeLote: "CARTÃO A", nomeBin: "CARTÃO A", modo: "cartao",
    origem: "E:/DCIM", destino: "C:/ev",
    selecao: ["E:/DCIM/A.mp4", "E:/DCIM/B.mp4"],
    mapa: { "E:/DCIM/A.mp4": "C:/ev/A.mp4", "E:/DCIM/B.mp4": "C:/ev/B.mp4" },
    etapas: { backup: true, proxies: true, movimento: true, fala: false, resumo: false, ideia: false },
    fala: { modo: "todos", arquivos: [] },
    estado: { fase: "concluida", erro: null, porArquivo: {} },
    saidas: { xmls: ["C:/ev/_decupar/DECUPADO_OURO.xml"] },
    relatorio: {}, aterrissagem: { estado: "concluida" }, pid: 0, heartbeat: ""
  };
  for (var k in (extra || {})) { p[k] = extra[k]; }
  return p;
}
function refDe(plano) {
  return { destino: plano.destino, idLote: plano.idLote,
    caminhoPlano: plano.caminhoPlano || "", nomeLote: plano.nomeLote };
}
function chaveRef(ref) {
  if (typeof ref === "string") { return ref; }
  return String((ref && (ref.caminhoPlano || (ref.destino + "::" + ref.idLote))) || "");
}

function ambiente(opts) {
  opts = opts || {};
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(
    ["produzir.js", "largada.js", "diretor-args.js", "diretor-snapshot.js",
      "produzir-fila.js", "produzir-ui.js"]
      .concat(opts.modulos || []),
    { document: doc });
  amb.doc = doc;
  amb.mem = opts.memoria || { devProduzir: true, camadas: opts.camadas || [] };
  amb.disco = {};                       // chaveRef -> plano (o "corrente.json")
  amb.chamadas = { toasts: [], disparos: [], cancelamentos: [], retomadas: [],
    retomadasOpcoes: [],
    aterrissagens: [], marcadas: [], importarPasta: [], importarXmls: [],
    lerGrid: [], ritmo: [], tmp: [], abrirPasta: [],
    fila: { registrar: [], atualizar: [], concluir: [], falhar: [], descartar: [] } };
  (opts.planos || []).forEach(function (p) { amb.disco[chaveRef(refDe(p))] = p; });

  amb.VIBE.ui = { toast: function (m) { amb.chamadas.toasts.push(String(m)); } };
  amb.VIBE.estado = { projetoAtual: function () { return "proj1"; } };
  // uma memória só: o vínculo salvo e os bindings das EDIÇÕES saem do MESMO
  // lerProjeto (como no project-store de verdade) — um dublê que respondesse
  // por duas portas independentes esconderia drift entre elas
  amb.VIBE.projectStore = {
    alvoMontagemAtual: function () {
      var p = amb.VIBE.projectStore.lerProjeto();
      return (p.hostBindings && p.hostBindings.editingTarget) || null;
    },
    lerProjeto: function () {
      var base = opts.projeto || { directorDrafts: { activeId: "d1",
        byId: { d1: { mode: "batida", rhythm: "padrao", request: "" } } } };
      if (base.hostBindings) { return base; }
      var p = { hostBindings: { sequences: {},
        editingTarget: opts.alvo === undefined ? ALVO : opts.alvo } };
      for (var k in base) {
        if (Object.prototype.hasOwnProperty.call(base, k)) { p[k] = base[k]; }
      }
      return p;
    }
  };
  amb.chamadas.fotografar = [];
  amb.VIBE.sequenceContext = {
    fotografar: function (acao) {
      amb.chamadas.fotografar.push(String(acao));
      return Promise.resolve(opts.contexto === undefined ? CTX : opts.contexto);
    },
    resolverAcao: function () { return Promise.resolve(CTX); }
  };
  amb.chamadas.memorias = [];
  amb.VIBE.ponte = {
    lerMemoria: function () { return amb.mem; },
    salvarMemoria: function (patch) { amb.chamadas.memorias.push(patch); },
    pastaTrabalho: function () { return "C:/ev/_decupar/proj1"; },
    projetoAtual: function () { return { path: "C:/proj/teste.prproj", dir: "C:/proj", id: "proj1", nome: "teste" }; },
    projetoInfo: function () { return Promise.resolve({ path: "C:/proj/teste.prproj", dir: "C:/proj", id: "proj1", nome: "teste" }); },
    caminhoMemoria: function () { return "C:/ev/_decupar/proj1/vibe_projeto.json"; },
    gravarTmp: function (nome, conteudo) {
      amb.chamadas.tmp.push({ nome: nome, conteudo: conteudo });
      return "C:/tmp/" + nome;
    },
    capturarSelecaoTimeline: function () {
      return Promise.resolve({ caminho: "C:/tmp/timeline-fila.json", total: 2,
        sequenceId: "seq-1", sequenceName: "CLIENTE PILULA 03" });
    },
    proxies: { anexarExistentes: function () { return Promise.resolve({ anexados: 1, jaTinha: 1 }); } },
    corrente: {
      ler: function (ref) { return amb.disco[chaveRef(ref)] || null; },
      viva: function (plano) {
        if (!plano || !plano.heartbeat) { return false; }
        var t = Date.parse(plano.heartbeat);
        return !!t && (Date.now() - t) < 90000;
      },
      disparar: function (plano) {
        amb.chamadas.disparos.push(plano);
        plano.caminhoPlano = plano.destino + "/_decupar/lotes/" + plano.idLote + "/corrente.json";
        amb.disco[chaveRef(refDe(plano))] = plano;
        return Promise.resolve(plano.caminhoPlano);
      },
      cancelar: function (ref) { amb.chamadas.cancelamentos.push(ref); return Promise.resolve(true); },
      retomar: function (ref, opcoes) {
        amb.chamadas.retomadas.push(ref);
        amb.chamadas.retomadasOpcoes.push(opcoes === undefined ? null : opcoes);
        return Promise.resolve("ok");
      },
      marcarAterrissagem: function (ref, dados) {
        amb.chamadas.marcadas.push(dados);
        var p = amb.disco[chaveRef(ref)];
        if (p) { p.aterrissagem = dados; }
        return Promise.resolve(true);
      },
      importarPasta: function (arquivos, bin) {
        amb.chamadas.importarPasta.push({ arquivos: arquivos, bin: bin });
        return Promise.resolve({ importados: arquivos.length, jaEstavam: 0 });
      },
      importarXmls: function (xmls, bin) {
        amb.chamadas.importarXmls.push({ xmls: xmls, bin: bin });
        return Promise.resolve({ importados: xmls.length, nomes: ["DECUPADO_OURO"] });
      },
      mostrarNaPasta: function (c) { amb.chamadas.abrirPasta.push(String(c)); return Promise.resolve(true); }
    }
  };
  amb.VIBE.fila = {
    registrar: function (d) { amb.chamadas.fila.registrar.push(d); return d; },
    atualizar: function (id, novo, rotulo) { amb.chamadas.fila.atualizar.push({ id: id, novo: novo, rotulo: rotulo }); },
    concluir: function (id) { amb.chamadas.fila.concluir.push(id); },
    falhar: function (id, erro) { amb.chamadas.fila.falhar.push({ id: id, erro: erro }); },
    descartar: function (id) { amb.chamadas.fila.descartar.push(id); }
  };
  amb.VIBE.montagemUI = {
    camadasDoAlvo: function (camadas) { return camadas || []; },
    ehCamadaMarkers: function (cam) { return !!(cam && cam.tipo === "markers"); },
    ehNomeEdicaoVibe: function () { return true; },
    aterrissarIdeia: function (dados) {
      amb.chamadas.aterrissagens.push(dados);
      if (opts.aterrissagemFalha) {
        return Promise.reject(new Error(opts.aterrissagemFalhaMensagem || "o host recusou"));
      }
      return Promise.resolve({ id: "seq-b", nome: "DECUPA.VIDEO ▸ EDIÇÃO B" });
    }
  };
  amb.VIBE.fluxoGrade = {
    lerGridReal: function (camadaId, seqId) {
      amb.chamadas.lerGrid.push({ camadaId: camadaId, seqId: seqId });
      return Promise.resolve(opts.grid === undefined ? { n: 42 } : opts.grid);
    }
  };
  amb.VIBE.diretorCriativoUI = {
    caminhoReceita: function (id) { return "C:/receitas/" + id + ".json"; },
    normalizarOusadia: function (v) { return v == null ? 0.5 : Number(v); },
    aplicarRitmo: function (path, alvo) {
      amb.chamadas.ritmo.push({ path: path, alvo: alvo });
      return Promise.resolve({ existe: true, planejados: 2, aplicados: 2, pulados: 0, falhas: 0 });
    }
  };
  amb.VIBE.produzirEstilo = {
    escolhida: function () {
      return opts.estilo === undefined
        ? { ligado: true, receita: "cliente_pilula", ousadia: 0.5 } : opts.estilo;
    },
    selecionada: function () {
      var e = amb.VIBE.produzirEstilo.escolhida();
      return e && e.ligado ? e.receita : "";
    }
  };
  amb.VIBE.produzirFala = {
    papel: function () { return opts.papelFala === undefined ? "off" : opts.papelFala; }
  };
  if (!amb.VIBE.produzirDecupagem) {
    amb.VIBE.produzirDecupagem =
      { dados: function () { return { arquivosFala: [], plano: null, lote: null }; } };
  }
  amb.VIBE.falaMontarRoteiro = function (blocos) { return { blocos: blocos }; };
  amb.VIBE.falaContador = function () { return { estouro: false }; };
  amb.VIBE.falaArgumentosMontagem = function (args, ligada, caminho) {
    var saida = (args || []).slice(0);
    if (ligada && caminho) { saida.push("--roteiro-fala", caminho); }
    return saida;
  };

  amb.armario = function (refs) {
    amb.contexto.localStorage.setItem(CHAVE_ARMARIO, JSON.stringify(refs));
  };
  return amb;
}

function ambienteComLote(opts) {
  opts = opts || {};
  var plano = opts.plano || loteConcluido();
  var lista = [plano].concat(opts.outros || []);
  var amb = ambiente(Object.assign({ planos: lista,
    camadas: opts.camadas === undefined
      ? [{ id: "cam1", bpm: 120, tipo: "musica" }] : opts.camadas }, opts));
  amb.armario(lista.map(refDe));
  return amb;
}

// a linha com as etapas 1..3 verdes (herança da decisão 10)
function verdes(amb, ids) {
  (ids || []).forEach(function (id) {
    amb.VIBE.produzir.marcarEtapa(id, { estado: "verde" });
  });
}
function F(amb) { return amb.VIBE.produzirFila; }
function pintar(amb) {
  var host = new Elemento("div");
  amb.desmontar = amb.VIBE.produzirUi.render(host, {});
  amb.host = host;
  return host;
}

// ================================================================ casca (produzir.js)
test("projeto novo sem material nasce na FILA em estado são e com saída", function () {
  var amb = ambiente({});
  assert.equal(amb.VIBE.produzir.dados().modo, "fila");
  pintar(amb);
  assert.equal(porClasse(amb.host, "pzfila").length, 1,
    "o corpo real da FILA abre sem depender de material prévio");
  assert.equal(porClasse(amb.host, "pz-etapa").length, 0,
    "a FILA nasce numa superfície única, sem duplicar a linha Manual");
  var cta = botaoPorTexto(amb.host, "Disparar a fila");
  assert.ok(cta && cta.disabled, "sem material a fila espera, em vez de disparar ou quebrar");
  assert.ok(String(cta.title || "").indexOf("IMPORTAR VÍDEOS") >= 0,
    "a saída aponta a escolha de material pelo nome que o editor vê");
  assert.equal(amb.chamadas.disparos.length, 0,
    "nascer na FILA nunca inicia trabalho pesado sozinho");
  assert.equal(limpo(amb.host).indexOf("a FILA não abriu desta vez"), -1,
    "com o módulo real carregado não cai no aviso de falha da casca");
});

test("decisão 32: a FILA não repete abaixo a linha Manual em modo leitura", function () {
  var amb = ambiente({});
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  assert.equal(porClasse(amb.host, "pz-etapa").length, 0,
    "a configuração precisa morar nos cards da FILA, sem oito acordeões inertes abaixo");
  assert.equal(limpo(amb.host).indexOf("Aqui as etapas ficam em leitura"), -1,
    "sumiu também o aviso que mandava usar uma segunda superfície");
});

test("a casca ganha o campo fila: marcarFila no molde de marcarEtapa + filaTrava()", function () {
  var amb = ambiente({});
  var P = amb.VIBE.produzir;
  assert.equal(P.filaTrava(), "", "sem fila viva a linha não trava");
  P.marcarFila({ viva: true, fase: "rodando" });
  assert.equal(P.dados().fila.viva, true);
  assert.equal(P.filaTrava(),
    "A fila está rodando — as etapas ficam em leitura até ela terminar (ou você cancelar).");
  P.marcarFila({ viva: true, fase: "aterrissando" });
  assert.ok(P.filaTrava().indexOf("aterrissando") >= 0,
    "B1: o pouso em curso tem motivo próprio — e trava igual");
  P.marcarFila({ viva: false, fase: "concluida" });
  assert.equal(P.filaTrava(), "", "fila terminada devolve a linha ao editor");
});

// ================================================================ as 6 caixas
test("6 caixas na ordem, com os 4 rótulos verbatim e nenhuma automação implícita",
  function () {
    var amb = ambienteComLote({});
    var cx = F(amb).caixas(amb.VIBE.produzir.dados());
    assert.equal(cx.length, 6);
    assert.equal(Array.prototype.map.call(cx, function (c) { return c.rot; }).join(" | "),
      "IMPORTAR VÍDEOS | PROXY | Decupar movimento | Decupar fala | " +
      "Resumo do evento | Gerar ideia");
    var marcadas = Array.prototype.filter.call(cx, function (c) { return c.marcada; })
      .map(function (c) { return c.k; });
    assert.equal(marcadas.join(" | "), "", "se não selecionar, a fila não faz");
    var resumo = cx[4];
    assert.ok(resumo.nota.indexOf("só será gerado se você marcar esta etapa") >= 0);
  });

test("herança da decisão 10: etapa verde vira «herdou: já feito ✓ · pulará — nada se refaz»",
  function () {
    var amb = ambienteComLote({});
    verdes(amb, ["brutos", "proxies"]);
    var cx = F(amb).caixas(amb.VIBE.produzir.dados());
    assert.equal(cx[0].heranca, "herdou: já feito ✓");
    assert.equal(cx[0].nota, "pulará — nada se refaz");
    assert.equal(cx[1].heranca, "herdou: já feito ✓");
    assert.equal(cx[2].heranca, null, "decupagem ainda não verde não finge herança");
  });

test("marcar a ideia auto-marca o movimento com o toast do protótipo (§3.4)", function () {
  var amb = ambienteComLote({});
  F(amb).marcar("ideia");
  var d = F(amb).dados();
  assert.equal(d.marcadas.ideia, true);
  assert.equal(d.marcadas.movimento, true, "a ideia depende do movimento");
  assert.ok(amb.chamadas.toasts.some(function (t) {
    return t === "Marquei também «Decupar movimento» — a ideia depende dele.";
  }));
});

test("com a decupagem já verde, marcar a ideia NÃO marca movimento (herança basta)", function () {
  var amb = ambienteComLote({});
  verdes(amb, ["decup"]);
  F(amb).marcar("ideia");
  assert.equal(F(amb).dados().marcadas.movimento, false);
  assert.equal(amb.chamadas.toasts.length, 0);
});

// ================================================================ mini-config inline (R13/27)
test("a mini-config só existe com a ideia marcada e hospeda os corpos REAIS de 4/5/6",
  function () {
    var amb = ambienteComLote({});
    var hospedados = [];
    ["musica", "estilo", "fala"].forEach(function (k) {
      amb.VIBE.produzirEtapas = amb.VIBE.produzirEtapas || {};
      amb.VIBE.produzirEtapas[k] = { corpo: function () {
        hospedados.push(k);
        var e = new Elemento("div"); e.className = "corpo-real-" + k; return e;
      } };
    });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    assert.equal(limpo(amb.host).indexOf("sem isso a fila nunca gera às cegas"), -1,
      "sem a ideia marcada a mini-config não aparece");
    F(amb).marcar("ideia");
    assert.ok(limpo(amb.host).indexOf("sem isso a fila nunca gera às cegas: ela para e espera você.") >= 0);
    botaoPorTexto(porClasse(amb.host, "pzfila")[0], "música e batida").click();
    assert.deepEqual(hospedados, ["musica"], "quem desenha é o corpo REAL da etapa 4");
    assert.equal(porClasse(amb.host, "corpo-real-musica").length, 1);
    assert.equal(amb.VIBE.produzir.dados().modo, "fila",
      "R13: a mini-config nunca troca de modo");
  });

// ================================================================ card-acordeão (decisão 30)
// «o checkbox tá separado dos itens que representam ele... ao selecionar ele
// deve abrir pra fazer as coisas dele dentro dele mesmo» — marcar EXPANDE a
// config DENTRO do próprio card; desmarcar recolhe. Nada de scrollar.
test("decisão 30: marcar uma caixa expande a config DENTRO do próprio card; desmarcar recolhe",
  function () {
    var amb = ambienteComLote({});
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    // a folha de estilo da fila é PRÓPRIA — a etapa 6 (produzir-fala.js)
    // também abrevia «pzf-» e é espelhada aqui dentro; as duas coexistem
    assert.ok(amb.doc.getElementById("pzfila-css"), "a fila tem <style> próprio");
    assert.equal(amb.doc.getElementById("pzf-css"), null,
      "a fila não disputa mais o id da folha da etapa 6");
    var card = cardDe(amb.host, "PROXY");
    assert.ok(card, "cada caixa da FILA é um card (.pzf-cx)");
    assert.equal(porClasse(card, "pzf-cx-corpo").length, 0, "desmarcada = recolhida");
    porClasse(card, "pzf-chk")[0].click();
    card = cardDe(amb.host, "PROXY");
    var corpo = porClasse(card, "pzf-cx-corpo")[0];
    assert.ok(corpo, "marcar expande a config dentro do card");
    assert.ok(dentroDe(corpo, card), "o DOM da config é FILHO do card, não um bloco distante");
    assert.ok(limpo(corpo).length > 0, "nada de card vazio");
    porClasse(card, "pzf-chk")[0].click();
    card = cardDe(amb.host, "PROXY");
    assert.equal(porClasse(card, "pzf-cx-corpo").length, 0, "desmarcar recolhe");
  });

test("decisão 34: os cards da FILA hospedam a configuração real, sem nenhum executor local",
  function () {
    var amb = ambiente({});
    var cliquesConfig = 0, cliquesExecucao = 0, contextos = [];
    function corpoReal(classe, classeExecutor) {
      var e = new Elemento("div"); e.className = classe;
      var config = new Elemento("button"); config.textContent = "Configurar " + classe;
      config.addEventListener("click", function () { cliquesConfig++; });
      e.appendChild(config);
      var executar = new Elemento("button");
      executar.className = classeExecutor + " pz-executa";
      executar.textContent = "Executar agora";
      executar.addEventListener("click", function () { cliquesExecucao++; });
      e.appendChild(executar);
      return e;
    }
    function dono(classe, classeExecutor) {
      return { corpo: function (sit, st, contexto) {
        contextos.push({ classe: classe, contexto: contexto });
        return corpoReal(classe, classeExecutor);
      } };
    }
    amb.VIBE.produzirEtapas = {
      brutos: dono("corpo-real-brutos", "pzb-cta"),
      proxies: dono("corpo-real-proxies", "pzp-cta"),
      decup: dono("corpo-real-decup", "pzd-cta"),
      resumo: dono("corpo-real-resumo", "pzr-cta")
    };
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);

    F(amb).marcar("backup");
    var backup = cardDe(amb.host, "IMPORTAR VÍDEOS");
    assert.equal(porClasse(backup, "corpo-real-brutos").length, 1,
      "Importar vídeos abre dentro do checkbox correspondente");
    var configurar = botaoPorTexto(backup, "Configurar corpo-real-brutos");
    assert.ok(configurar && !configurar.disabled, "a configuração continua interativa no card");
    configurar.click();
    assert.equal(cliquesConfig, 1, "o clique de configuração chega ao dono real");
    assert.equal(botaoPorTexto(backup, "Executar agora"), null,
      "Importar/usar nunca executa dentro da fila");

    F(amb).marcar("proxies");
    assert.equal(porClasse(cardDe(amb.host, "PROXY"), "corpo-real-proxies").length, 1);
    F(amb).marcar("movimento");
    assert.equal(porClasse(cardDe(amb.host, "Decupar movimento"), "corpo-real-decup").length, 1);
    assert.equal(porClasse(cardDe(amb.host, "Resumo do evento"), "corpo-real-resumo").length, 0,
      "Resumo não tem configuração: mostra só o que a fila fará, sem CTA manual");

    F(amb).marcar("fala");
    assert.equal(porClasse(cardDe(amb.host, "Decupar fala"), "corpo-real-decup").length, 1,
      "a escolha compartilhada de movimento/fala acompanha o último card marcado");
    assert.equal(porClasse(amb.host, "corpo-real-decup").length, 1,
      "a mesma configuração nunca aparece duplicada em dois cards");
    assert.equal(porClasse(amb.host, "pz-executa").length, 0,
      "nenhum executor de Brutos/Proxies/Decupagem/Resumo vaza para os cards");
    assert.equal(cliquesExecucao, 0);
    assert.ok(contextos.length >= 3 && contextos.every(function (c) {
      return c.contexto && c.contexto.configOnly === true;
    }), "o dono recebe explicitamente o contrato configOnly");
    assert.equal(porClasse(amb.host, "pzfila-cta").length, 1,
      "o disparo da fila continua tendo uma única porta final");
  });

test("caixas sem configuração expandem com o resumo honesto — herança, destino e contagens",
  function () {
    // cartão ainda não copiado: o backup diz o que copia e pra onde
    var plano = loteConcluido({ estado: { fase: "criado", erro: null, porArquivo: {} },
      aterrissagem: { estado: "pendente" }, mapa: {} });
    var amb = ambienteComLote({ plano: plano });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).marcar("backup");
    var corpo = porClasse(cardDe(amb.host, "IMPORTAR VÍDEOS"), "pzf-cx-corpo")[0];
    assert.ok(corpo, "backup marcado expande");
    assert.ok(limpo(corpo).indexOf("copia 2 vídeos") >= 0, limpo(corpo));
    assert.ok(limpo(corpo).indexOf("E:/DCIM") >= 0 && limpo(corpo).indexOf("C:/ev") >= 0,
      "origem → destino reais, sem promessa vaga: " + limpo(corpo));

    // etapa já verde: o card conta a herança («a fila pula»), nunca um vazio
    var amb2 = ambienteComLote({});
    verdes(amb2, ["proxies"]);
    amb2.VIBE.produzir.trocarModo("fila");
    pintar(amb2);
    F(amb2).marcar("proxies");
    var c2 = porClasse(cardDe(amb2.host, "PROXY"), "pzf-cx-corpo")[0];
    assert.ok(c2, "caixa herdada marcada também expande");
    assert.ok(limpo(c2).indexOf("nada se refaz") >= 0, limpo(c2));

    // Resumo só abre depois da escolha explícita e aponta onde o resultado mora.
    F(amb2).marcar("resumo");
    var c3 = porClasse(cardDe(amb2.host, "Resumo do evento"), "pzf-cx-corpo")[0];
    assert.ok(c3, "marcada pelo editor = expandida");
    assert.ok(limpo(c3).indexOf("aba Takes") >= 0, limpo(c3));

    // movimento: o pouso é sozinho — com o painel aberto entra NA HORA
    // (reabrir só cobre o painel fechado; a frase não afirma condição falsa)
    // marcar o resumo já marcou a análise visual da qual ele depende
    var c5 = porClasse(cardDe(amb2.host, "Decupar movimento"), "pzf-cx-corpo")[0];
    assert.ok(limpo(c5).indexOf("entra no projeto sozinho") >= 0, limpo(c5));
    assert.equal(limpo(c5).indexOf("quando o painel reabrir"), -1,
      "com o painel aberto o pouso acontece na hora: " + limpo(c5));

    // sem lote nenhum: o card do backup diz a verdade SEM apontar beco —
    // a etapa 1 fica em leitura, e desde o WP5a o caminho real do material é
    // ESTA caixa (a fila é o único caminho de Produzir)
    var amb3 = ambiente({});
    amb3.VIBE.produzir.trocarModo("fila");
    pintar(amb3);
    F(amb3).marcar("backup");
    var c4 = porClasse(cardDe(amb3.host, "IMPORTAR VÍDEOS"), "pzf-cx-corpo")[0];
    assert.ok(c4, "backup sem lote também expande");
    assert.ok(limpo(c4).indexOf("quem traz o material é esta caixa") >= 0,
      "o caminho verdadeiro pro material, nunca um beco só-leitura: " + limpo(c4));
    assert.equal(limpo(c4).indexOf("interruptor"), -1,
      "WP5a: o interruptor de modos não existe mais — copy não pode apontá-lo");
    assert.equal(limpo(c4).indexOf("traga o material na etapa 1"), -1,
      "não reusa a falta do disparo, que aponta a etapa em leitura: " + limpo(c4));

    // resumo honesto é LEITURA: nenhum botão inerte dentro dele (R6)
    [corpo, c2, c3, c5, c4].forEach(function (c) {
      assert.equal(tags(c, "button").length, 0, "resumo honesto não tem botão: " + limpo(c));
    });
  });

test("decisão de fala tem UM editor só: o card «Decupar fala» ECOA a lista da etapa 3; " +
  "o editor é a dobra «fala on/off» do card «Gerar ideia»", function () {
  var amb = ambienteComLote({});
  var corposFala = 0;
  amb.VIBE.produzirEtapas = { fala: { corpo: function () {
    corposFala++;
    var e = new Elemento("div"); e.className = "corpo-real-fala"; return e;
  } } };
  amb.VIBE.produzirDecupagem = { dados: function () {
    return { arquivosFala: ["C:/ev/A.mp4", "C:/ev/B.mp4", "C:/ev/C.mp4"],
      comoFala: "apontar", plano: null, lote: null };
  } };
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  F(amb).marcar("fala");
  var corpo = porClasse(cardDe(amb.host, "Decupar fala"), "pzf-cx-corpo")[0];
  assert.ok(corpo, "a caixa da fala expande");
  assert.ok(limpo(corpo).indexOf("3 takes marcados") >= 0,
    "o card ecoa a lista REAL da etapa 3 (uma fonte só): " + limpo(corpo));
  assert.equal(corposFala, 0,
    "o card da fala NÃO hospeda o corpo da etapa 6 — sem segundo editor do mesmo estado");
  assert.equal(porClasse(amb.host, "corpo-real-fala").length, 0);
  // o único editor da decisão de fala continua sendo a dobra do card da ideia
  F(amb).marcar("ideia");
  var cardIdeia = cardDe(amb.host, "Gerar ideia");
  botaoPorTexto(cardIdeia, "fala on/off").click();
  cardIdeia = cardDe(amb.host, "Gerar ideia");
  assert.equal(corposFala, 1, "um editor, hospedado no card da ideia");
  var real = porClasse(amb.host, "corpo-real-fala");
  assert.equal(real.length, 1, "NUNCA dois editores do mesmo estado na tela");
  assert.ok(dentroDe(real[0], cardIdeia), "e ele mora DENTRO do card da ideia");
});

test("decisão 30 + 27: a mini-config mora DENTRO do card «Gerar ideia»; desmarcar recolhe " +
  "o card e chama recolher() do dono espelhado", function () {
  var amb = ambienteComLote({});
  var recolhidas = [];
  amb.VIBE.produzirEtapas = { musica: {
    corpo: function () {
      var e = new Elemento("div"); e.className = "corpo-real-musica"; return e;
    },
    recolher: function () { recolhidas.push("musica"); }
  } };
  verdes(amb, ["decup"]);            // sem o toast do auto-movimento no meio
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  F(amb).marcar("ideia");
  var card = cardDe(amb.host, "Gerar ideia");
  assert.equal(porClasse(card, "pzf-sug").length, 1,
    "a faixa da parte humana mora dentro do card, não num bloco lá embaixo");
  botaoPorTexto(card, "música e batida").click();
  card = cardDe(amb.host, "Gerar ideia");
  var real = porClasse(amb.host, "corpo-real-musica")[0];
  assert.ok(real && dentroDe(real, card),
    "o corpo REAL da etapa 4 é filho do card — não um bloco distante");
  // desmarcar recolhe o card INTEIRO e devolve a dobra ao dono (decisão 27)
  porClasse(card, "pzf-chk")[0].click();
  assert.deepEqual(recolhidas, ["musica"], "recolher() do dono espelhado ao fechar o card");
  card = cardDe(amb.host, "Gerar ideia");
  assert.equal(porClasse(card, "pzf-cx-corpo").length, 0, "desmarcada = recolhida");
  assert.equal(F(amb).dados().config, "", "a dobra aberta não sobrevive ao card fechado");
  assert.equal(limpo(amb.host).indexOf("sem isso a fila nunca gera às cegas"), -1);
});

// ================================================================ nunca gerar às cegas
test("faltasParaDisparar: ideia marcada exige grade com BPM + estilo + decisão de fala",
  async function () {
    var semGrade = ambienteComLote({ camadas: [] });
    F(semGrade).marcar("ideia");
    var faltas = F(semGrade).faltasParaDisparar();
    assert.ok(faltas.some(function (f) { return f.indexOf("música e batida") >= 0; }),
      "sem grade com BPM a fila não dispara — e o conserto aponta a dobra da " +
      "mini-config, não outra tela: " + faltas.join(" | "));

    var semEstilo = ambienteComLote({ estilo: { ligado: false, receita: "", ousadia: 0.5 } });
    F(semEstilo).marcar("ideia");
    assert.ok(F(semEstilo).faltasParaDisparar().some(function (f) {
      return f.indexOf("estilo") >= 0;
    }));

    var semFala = ambienteComLote({ papelFala: "" });
    F(semFala).marcar("ideia");
    assert.ok(F(semFala).faltasParaDisparar().some(function (f) {
      return f.toLowerCase().indexOf("fala") >= 0;
    }));

    var ok = ambienteComLote({});
    verdes(ok, ["brutos", "proxies", "decup"]);
    await ok.VIBE.produzir.lerSequencia("armar a fila");
    F(ok).marcar("ideia");
    assert.equal(F(ok).faltasParaDisparar().join(" | "), "",
      "armada por inteiro, nada falta");
  });

test("fila encadeia Decupar fala -> Gerar ideia sem exigir roteiro antes da fala existir",
  async function () {
    var amb = ambienteComLote({
      papelFala: "camada",
      projeto: {
        directorDrafts: { activeId: "d1", byId: { d1: {
          mode: "batida", rhythm: "padrao", request: "", speechLayerId: "s1" } } },
        speechLayers: { byId: { s1: { mode: "generated", role: "camada",
          config: { blocos: [], teto_s: 24, favoritos: [] } } } }
      }
    });
    verdes(amb, ["brutos", "proxies", "decup"]);
    await amb.VIBE.produzir.lerSequencia("armar a fila");
    F(amb).marcar("fala");
    F(amb).marcar("ideia");

    assert.equal(F(amb).faltasParaDisparar().join(" | "), "",
      "o roteiro ainda não existe porque a própria fila vai criá-lo depois da fala");
    await F(amb).disparar();

    assert.equal(amb.chamadas.disparos.length, 1);
    var plano = amb.chamadas.disparos[0];
    assert.equal(plano.ideia.falaDaFila.usar, true);
    assert.equal(plano.ideia.falaDaFila.tetoS, 24);
    assert.equal(plano.ideia.falaDaFila.papel, "camada");
    assert.equal(plano.ideia.falaDaFila.seed, 0);
    assert.equal(plano.ideia.args.indexOf("--roteiro-fala"), -1,
      "o plano congela a intenção, não um arquivo de roteiro que ainda não existe");
  });

test("Resumo marcado bloqueia a fila antes do trabalho quando a chave da IA está vazia",
  function () {
    var amb = ambienteComLote({});
    amb.VIBE.ajustes = { lerChave: function () { return "   "; } };
    F(amb).marcar("resumo");

    var faltas = F(amb).faltasParaDisparar();

    assert.ok(faltas.some(function (f) {
      return f.indexOf("OPENROUTER_API_KEY") >= 0 && f.indexOf("Ajustes") >= 0;
    }), "a fila não deve gastar backup/proxy/decupagem para terminar num HTTP 401 previsível");
  });

test("fala ligada sem roteiro continua bloqueada quando Decupar fala não está na fila",
  async function () {
    var amb = ambienteComLote({
      papelFala: "camada",
      projeto: {
        directorDrafts: { activeId: "d1", byId: { d1: {
          mode: "batida", rhythm: "padrao", request: "", speechLayerId: "s1" } } },
        speechLayers: { byId: { s1: { mode: "generated", role: "camada",
          config: { blocos: [], teto_s: 24, favoritos: [] } } } }
      }
    });
    verdes(amb, ["brutos", "proxies", "decup"]);
    await amb.VIBE.produzir.lerSequencia("armar a fila");
    F(amb).marcar("resumo");
    F(amb).marcar("ideia");

    assert.ok(F(amb).faltasParaDisparar().some(function (f) {
      return f.indexOf("roteiro está vazio") >= 0;
    }), "fora do encadeamento futuro, o gate fail-closed continua valendo");
  });

test("com uma etapa da linha RODANDO a fila não dispara por cima (falta leiga)", function () {
  var amb = ambienteComLote({});
  amb.VIBE.produzir.marcarEtapa("decup", { estado: "rodando" });
  F(amb).marcar("proxies");
  var faltas = F(amb).faltasParaDisparar();
  assert.ok(faltas.length > 0);
  assert.ok(faltas[0].indexOf("já está rodando") >= 0, faltas[0]);
});

// M1 do review: o gate inverso cobre TAMBÉM as etapas 7/8 — a montagem
// manual viva (mont.montando) e a geração do resumo viva (singleton do
// takes-resumo) escrevem os MESMOS arquivos que os elos headless da fila
// (RASCUNHO_A*/resumo-evento.json, ambos --opcoes 1).
test("M1: montagem manual da ideia viva trava o disparo — a fila escreveria por cima",
  function () {
    var amb = ambienteComLote({});
    amb.VIBE.montagemUI.montando = function () { return true; };
    F(amb).marcar("proxies");
    var faltas = F(amb).faltasParaDisparar();
    assert.ok(faltas.length > 0);
    assert.ok(faltas[0].indexOf("montagem") >= 0 &&
      faltas[0].indexOf("escreveria por cima") >= 0, faltas[0]);
  });

test("M1: geração manual do resumo viva trava o disparo — a fila escreveria por cima",
  function () {
    var amb = ambienteComLote({});
    amb.VIBE.takesResumo = {
      geracao: function () { return { rodando: true, progresso: "", k: 1, n: 3 }; }
    };
    F(amb).marcar("proxies");
    var faltas = F(amb).faltasParaDisparar();
    assert.ok(faltas.length > 0);
    assert.ok(faltas[0].indexOf("resumo") >= 0 &&
      faltas[0].indexOf("escreveria por cima") >= 0, faltas[0]);
  });

test("sem lote nenhum a falta é leiga e aponta a etapa 1", function () {
  var amb = ambiente({});
  F(amb).marcar("movimento");
  var faltas = F(amb).faltasParaDisparar();
  assert.ok(faltas.length > 0);
  assert.ok(faltas[0].indexOf("IMPORTAR VÍDEOS") >= 0, faltas[0]);
});

// ================================================================ o disparo
test("fila preserva o mapa dos proxies externos quando não vai gerar outros",
  async function () {
    var amb = ambienteComLote({});
    var externos = [
      { original: "C:/ev/A.mp4", proxy: "D:/proxies antigos/A_Proxy.mov" },
      { original: "C:/ev/B.mp4", proxy: "D:/proxies antigos/B_Proxy.mov" }
    ];
    amb.VIBE.produzirProxies = {
      dados: function () { return { scan: {
        pares: externos, sem_par: [], originais: externos.map(function (p) { return p.original; })
      } }; },
      paresPara: function () { return externos.slice(); }
    };
    verdes(amb, ["brutos", "proxies"]);
    F(amb).marcar("resumo");
    F(amb).marcar("movimento");

    await F(amb).disparar();

    assert.equal(amb.chamadas.disparos.length, 1);
    assert.equal(JSON.stringify(amb.chamadas.disparos[0].proxyPares), JSON.stringify(externos),
      "a fila precisa analisar pelos mesmos arquivos que a etapa Proxies vinculou");
  });

test("disparar: plano pela porta única, args congelados da F5b, armário e job producao",
  async function () {
    var amb = ambienteComLote({});
    verdes(amb, ["brutos", "proxies", "decup"]);
    await amb.VIBE.produzir.lerSequencia("armar a fila");
    F(amb).marcar("resumo");
    F(amb).marcar("ideia");
    await F(amb).disparar();
    assert.equal(amb.chamadas.disparos.length, 1);
    var plano = amb.chamadas.disparos[0];
    assert.equal(plano.modo, "pasta", "material já no computador: a fila não recopia");
    assert.equal(plano.destino, "C:/ev");
    assert.equal(plano.nomeLote, "CARTÃO A", "o lote continua sendo o mesmo, com o mesmo nome");
    assert.ok(plano.idLote !== "lote-1", "a rodada da fila tem identidade própria");
    assert.equal(plano.filaId.indexOf("producao-"), 0);
    // pula o verde: nada se refaz
    assert.equal(plano.etapas.backup, false);
    assert.equal(plano.etapas.proxies, false);
    assert.equal(plano.etapas.movimento, false, "decupagem verde é herdada, não refeita");
    assert.equal(plano.etapas.resumo, true, "o resumo foi escolhido explicitamente");
    assert.equal(plano.etapas.ideia, true);
    assert.equal(plano.resumo.pasta, "C:/ev/_decupar/proj1");
    assert.equal(plano.sequencia.w, 1920,
      "a fila congela a largura da timeline editorial, não a do bruto");
    assert.equal(plano.sequencia.h, 1080,
      "a fila congela a altura da timeline editorial, não a do bruto");
    assert.equal(plano.sequencia.fps, 30,
      "a fila congela também o fps da timeline editorial");
    // os args congelados: o contrato host-free da F5b, byte a byte — agora
    // pelo gerador único (diretor-args.js), o mesmo do Manual
    assert.deepEqual(Array.prototype.slice.call(plano.ideia.args), [
      "C:/ev/_decupar/proj1/vibe_projeto.json", "C:/ev/_decupar/proj1",
      "--modo", "batida", "--fonte", "memoria",
      "--fps-timeline", "30",
      "--multibpm", "musica:cam1",
      "--camadas", "cam1",
      "--opcoes", "1", "--estilo", "padrao",
      "--narrativa", "arco", "--cpm", "0",
      "--generativo", "0",
      "--motor-criativo", "1",
      "--receita-criativa", "C:/receitas/cliente_pilula.json",
      "--ousadia-criativa", "0.5",
      "--efeitos", "0", "--efeitos-permitidos", "",
      // wp5g/G1: a Fila manda «só ouro» (a Livre já mandava) — é a ÚNICA
      // mudança do argv padrão: sem completar, sem repetir e com «a IA decide»
      // o resto continua byte a byte o de sempre.
      "--pilhas", "ouro"
    ], "os args congelados são o contrato host-free da F5b, byte a byte");
    assert.equal(plano.ideia.sequenceId, "seq-1");
    assert.equal(plano.ideia.camadaId, "cam1");
    assert.equal(plano.ideia.nomeNovo, "", "nomeNovo só nasce NA aterrissagem (F5c)");
    // armário: a MESMA chave v4.correntes::<projeto> (nenhuma quarta memória)
    var refs = JSON.parse(amb.contexto.localStorage.getItem(CHAVE_ARMARIO));
    assert.equal(chaveRef(refs[0]), chaveRef(refDe(plano)));
    // job da fila global: tipo "producao", rótulo leigo
    assert.equal(amb.chamadas.fila.registrar.length, 1);
    var job = amb.chamadas.fila.registrar[0];
    assert.equal(job.tipo, "producao");
    assert.equal(job.id, plano.filaId);
    assert.equal(job.rotulo, "FILA — CARTÃO A");
    assert.ok(amb.chamadas.toasts.some(function (t) {
      return t.indexOf("Pode fechar o painel e o Premiere") >= 0;
    }));
    assert.equal(amb.VIBE.produzir.filaTrava() !== "", true, "a linha trava na hora");
  });

test("cartão ainda sem backup: a fila copia (modo cartao) e o backup é passo", async function () {
  var plano = loteConcluido({ estado: { fase: "criado", erro: null, porArquivo: {} },
    aterrissagem: { estado: "pendente" }, mapa: {} });
  var amb = ambienteComLote({ plano: plano });
  F(amb).marcar("backup");
  F(amb).marcar("proxies");
  await F(amb).disparar();
  var novo = amb.chamadas.disparos[0];
  assert.equal(novo.modo, "cartao");
  assert.equal(novo.origem, "E:/DCIM");
  assert.equal(novo.etapas.backup, true);
  assert.equal(F(amb).passosDaVez(novo).join(" | "), "backup | proxies");
});

test("BUG-R2-01: origem B escolhida não herda lote nem verdes da fila concluída de A",
  async function () {
    var loteA = loteConcluido();
    var loteB = loteConcluido({
      idLote: "lote-2", filaId: "preparacao-lote-2",
      nomeLote: "RODADA2 U2 IMPORTADO", nomeBin: "RODADA2 U2 IMPORTADO",
      origem: "G:/RODADA2 U2 IMPORTADO", destino: "C:/evento-b",
      selecao: ["G:/RODADA2 U2 IMPORTADO/B1.mp4", "G:/RODADA2 U2 IMPORTADO/B2.mp4",
        "G:/RODADA2 U2 IMPORTADO/B3.mp4"],
      mapa: {
        "G:/RODADA2 U2 IMPORTADO/B1.mp4": "C:/evento-b/B1.mp4",
        "G:/RODADA2 U2 IMPORTADO/B2.mp4": "C:/evento-b/B2.mp4",
        "G:/RODADA2 U2 IMPORTADO/B3.mp4": "C:/evento-b/B3.mp4"
      },
      etapas: { backup: true, proxies: false, movimento: false, fala: false,
        resumo: false, ideia: false },
      saidas: { backup: { veredito: "ok", copiados: 3, verificados: 3 } },
      aterrissagem: { estado: "pendente" }
    });
    var amb = ambiente({ planos: [loteA, loteB], camadas: [] });
    amb.armario([refDe(loteA), refDe(loteB)]);
    amb.VIBE.produzirBrutos = {
      dados: function () { return { origem: "cartao", pasta: loteB.origem,
        destino: loteB.destino, plano: loteB }; },
      formDoPlano: function () { return loteB; },
      materialAtual: function () { return loteB.destino; },
      ehMaterialAtual: function (caminho) {
        return String(caminho || "").toLowerCase() === loteB.destino.toLowerCase();
      }
    };
    amb.VIBE.produzirProxies = { dados: function () {
      return { material: loteA.destino, scan: { pares: [{}, {}, {}, {}], sem_par: [] } };
    } };
    amb.VIBE.produzirDecupagem = { dados: function () {
      return { material: loteA.destino, arquivosFala: [], plano: loteA, lote: refDe(loteA) };
    } };
    verdes(amb, ["brutos", "proxies", "decup"]);
    F(amb).marcar("resumo");
    F(amb).marcar("proxies");

    var faltas = F(amb).faltasParaDisparar();
    assert.equal(faltas.indexOf("Nada para fazer: tudo que você marcou já está pronto."), -1,
      "os verdes do lote A vazaram para a origem B");
    await F(amb).disparar();
    assert.equal(amb.chamadas.disparos.length, 1);
    assert.equal(amb.chamadas.disparos[0].destino, loteB.destino,
      "a fila precisa nascer do material B que o editor acabou de escolher");
    assert.equal(Array.prototype.join.call(amb.chamadas.disparos[0].selecao, " | "),
      "C:/evento-b/B1.mp4 | C:/evento-b/B2.mp4 | C:/evento-b/B3.mp4");
    assert.equal(amb.chamadas.disparos[0].etapas.proxies, true);
    assert.equal(amb.chamadas.disparos[0].etapas.movimento, true);
  });

// A4 (decisão 29 — a salvaguarda): o chip da linha passou a seguir sozinho a
// sequência que o editor abre no Premiere. O plano JÁ DISPARADO não segue
// ninguém: o sequenceId dele foi fotografado no disparo e mora em disco.
test("A4: fila disparada — o editor abrindo outra timeline NÃO move o alvo do plano em disco",
  async function () {
    var amb = ambienteComLote({});
    var gravacoes = [];
    amb.VIBE.projectStore.salvarAlvoMontagem = function (a) { gravacoes.push(a); return a; };

    verdes(amb, ["brutos", "proxies", "decup"]);
    await amb.VIBE.produzir.lerSequencia("armar a fila");
    F(amb).marcar("ideia");
    await F(amb).disparar();

    var plano = amb.chamadas.disparos[0];
    assert.equal(plano.ideia.sequenceId, "seq-1");

    // a notícia do barramento entra pela porta pública da casca — a MESMA que a
    // assinatura de módulo alimenta no painel (a fiação de verdade é provada em
    // produzir-casca.test.js, com o sequence-context.js carregado)
    amb.VIBE.produzir.noticiaDeSequencia({ tipo: "contexto",
      contexto: { sequenceID: "seq-9", nome: "OUTRA TIMELINE", fps: 30 } });

    assert.equal(amb.VIBE.produzir.dados().contexto.sequenceID, "seq-9",
      "o chip ecoa a timeline aberta — isso continua dinâmico");
    assert.equal(gravacoes.length, 0,
      "mas com a fila viva o vínculo do projeto NÃO é regravado");
    assert.equal(plano.ideia.sequenceId, "seq-1", "e o plano disparado nem sente");
    var emDisco = amb.disco[chaveRef(refDe(plano))];
    assert.equal(emDisco.ideia.sequenceId, "seq-1",
      "o plano em disco continua congelado na sequência do disparo");
    assert.equal(emDisco.ideia.sequenceName, "CLIENTE PILULA 03");
  });

// ================================================================ rodando / cancelar (27)
function planoRodando(fase, extra) {
  return loteConcluido(Object.assign({
    idLote: "lote-1-fila-9", filaId: "producao-lote-1-fila-9",
    modo: "pasta", origem: "C:/ev",
    selecao: ["C:/ev/A.mp4", "C:/ev/B.mp4"], mapa: {},
    etapas: { backup: false, proxies: false, movimento: true, fala: false, resumo: true, ideia: true },
    estado: { fase: fase || "movimento", erro: null, porArquivo: {},
      progresso: { feitos: 1, total: 2, atual: "A.mp4" } },
    saidas: {}, aterrissagem: { estado: "pendente" },
    heartbeat: new Date().toISOString(),
    resumo: { pasta: "C:/ev/_decupar/proj1" },
    ideia: { args: ["x", "C:/ev/_decupar/proj1", "--modo", "batida"], sequenceId: "seq-1",
      sequenceName: "CLIENTE PILULA 03", nomeNovo: "", camadaId: "cam1" }
  }, extra || {}));
}

test("rodando: cabeçalho «etapa k de N» SEM ETA, ✕ cancelar vivo — e cancelar PERMANECE na FILA",
  async function () {
    var amb = ambienteComLote({ plano: planoRodando("movimento") });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    var lido = limpo(amb.host);
    assert.ok(lido.indexOf("⚡ FILA AUTOMATIZADA") >= 0);
    assert.ok(lido.indexOf("rodando · etapa 1 de 3") >= 0, lido);
    assert.equal(lido.indexOf("~"), -1, "SEM ETA inventada — nenhum «~ N min»");
    var cancelar = botaoPorTexto(amb.host, "✕ cancelar");
    assert.ok(cancelar && !cancelar.disabled, "o cancelar é o único gesto vivo da fila rodando");
    var progresso = porClasse(amb.host, "pzf-prog")[0];
    assert.ok(progresso && dentroDe(cancelar, progresso),
      "cancelar fica junto do progresso, não solto no cabeçalho");
    cancelar.click();
    cancelar.click();
    await tick();
    assert.equal(amb.chamadas.cancelamentos.length, 1, "cancela pela porta da corrente");
    var cancelando = botaoPorTexto(amb.host, "Cancelando…");
    assert.ok(cancelando && cancelando.disabled, "o gesto trava enquanto a corrente confirma");
    // o maestro confirma: o plano vira cancelada no disco
    amb.disco[chaveRef(refDe(planoRodando()))].estado.fase = "cancelada";
    amb.disco[chaveRef(refDe(planoRodando()))].heartbeat = "";
    F(amb).sincronizar();
    await tick();
    assert.equal(amb.VIBE.produzir.dados().modo, "fila",
      "decisão 27: cancelar NUNCA devolve pro Manual");
    var depois = limpo(amb.host);
    assert.ok(depois.indexOf("Fila cancelada — o que já saiu ficou salvo.") >= 0, depois);
    assert.ok(botaoPorTexto(amb.host, "rearmar a fila"), "estado-com-saídas, não beco");
  });

test("heartbeat morto + fase não-terminal = falha honesta no job + saída de retomar",
  async function () {
    var morto = planoRodando("proxies", { heartbeat: "2020-01-01T00:00:00" });
    var amb = ambienteComLote({ plano: morto });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    assert.equal(amb.chamadas.fila.falhar.length, 1, "o job producao recebe a falha honesta");
    assert.equal(amb.chamadas.fila.falhar[0].id, "producao-lote-1-fila-9");
    var lido = limpo(amb.host);
    assert.ok(lido.indexOf("A fila parou antes de terminar") >= 0, lido);
    var retomar = botaoPorTexto(amb.host, "retomar a fila");
    assert.ok(retomar, "estado-com-saídas");
    retomar.click();
    await tick();
    assert.equal(amb.chamadas.retomadas.length, 1, "retomar reusa a porta da corrente");
  });

// ================================================================ R6 anti-colisão
test("com a fila viva o Manual fica em leitura e a FILA não duplica seus controles; " +
  "nenhum botão habilitado fica sem handler", async function () {
  var amb = ambienteComLote({ plano: planoRodando("movimento") });
  // um dono de etapa com botão REAL, pra provar que o corpo hospedado é desarmado
  amb.VIBE.produzirEtapas = { brutos: { corpo: function () {
    var e = new Elemento("div");
    var b = new Elemento("button"); b.textContent = "Disparar este lote";
    b.addEventListener("click", function () {});
    e.appendChild(b);
    return e;
  } } };
  // WP5a: o Manual saiu de MODOS — este harness monta a LINHA das etapas, e
  // reativá-lo aqui é ambiente de teste (ver _carregar-vibe.js::manualDeTeste).
  raiz.manualDeTeste(amb.VIBE);
  amb.VIBE.produzir.trocarModo("manual");
  pintar(amb);
  F(amb).iniciar();
  await tick();
  amb.VIBE.produzir.abrirEtapa("brutos");
  // modo Manual: a etapa 1 nasce aberta — o corpo REAL fica visível, desarmado
  var corpo = porClasse(amb.host, "pz-etapa-corpo")[0];
  var botao = botaoPorTexto(corpo, "Disparar este lote");
  assert.ok(botao, "o corpo real continua visível (só-ver)");
  assert.equal(botao.disabled, true, "R6: desabilitado, nunca clicável-mas-inerte");
  assert.ok(String(botao.title).indexOf("A fila está rodando") >= 0, "o motivo mora no title");
  // no modo FILA não existe uma segunda cópia das oito etapas
  amb.VIBE.produzir.trocarModo("fila");
  assert.equal(porClasse(amb.host, "pz-etapa").length, 0);
  tags(amb.host, "button").forEach(function (b) {
    if (!b.disabled) {
      assert.equal(typeof b.listeners.click, "function",
        "botão habilitado sem handler na FILA: «" + limpo(b) + "»");
    } else {
      assert.ok(String(b.title || ""), "desabilitado sem motivo no title: «" + limpo(b) + "»");
    }
  });
});

// B2 do review: hosts PERSISTENTES (a etapa devolve o mesmo elemento a cada
// corpo()) não podem ficar com o disabled/title da leitura depois que a
// trava cai — a leitura solta o que ELA desabilitou, e só isso.
test("B2: quando a trava cai, os controles desabilitados pela leitura voltam a viver",
  async function () {
    var amb = ambienteComLote({ plano: planoRodando("movimento") });
    var botaoVivo = new Elemento("button");
    botaoVivo.textContent = "Disparar este lote";
    botaoVivo.addEventListener("click", function () {});
    var botaoDoDono = new Elemento("button");
    botaoDoDono.textContent = "aguardando a cópia";
    botaoDoDono.disabled = true;                      // desabilitado PELO dono
    botaoDoDono.title = "espere a cópia terminar";
    var hostPersistente = new Elemento("div");
    hostPersistente.appendChild(botaoVivo);
    hostPersistente.appendChild(botaoDoDono);
    amb.VIBE.produzirEtapas = { brutos: { corpo: function () { return hostPersistente; } } };
    // WP5a: o Manual saiu de MODOS — este harness monta a LINHA das etapas, e
    // reativá-lo aqui é ambiente de teste (ver _carregar-vibe.js::manualDeTeste).
    raiz.manualDeTeste(amb.VIBE);
    amb.VIBE.produzir.trocarModo("manual");
    amb.VIBE.produzir.abrirEtapa("brutos");
    pintar(amb);
    await tick();
    assert.equal(botaoVivo.disabled, true, "com a fila viva, a leitura desabilita");
    // a fila termina no disco e a trava cai
    var chave = chaveRef(refDe(planoRodando()));
    amb.disco[chave].estado.fase = "concluida";
    amb.disco[chave].heartbeat = "";
    amb.disco[chave].aterrissagem = { estado: "concluida" };
    F(amb).sincronizar();
    await tick();
    assert.equal(botaoVivo.disabled, false,
      "a leitura solta o que ELA desabilitou no host persistente");
    assert.equal(String(botaoVivo.title || ""), "", "e limpa o motivo obsoleto");
    assert.equal(botaoDoDono.disabled, true,
      "o que o DONO desabilitou continua dele — a leitura não mexe");
    assert.equal(botaoDoDono.title, "espere a cópia terminar");
  });

// ================================================================ «rascunho» nunca (R1)
test("«rascunho» NUNCA aparece no DOM do modo FILA — em nenhuma fase", async function () {
  var fases = [
    null,                                    // armando
    planoRodando("movimento"),               // rodando
    planoRodando("cancelada", { heartbeat: "" }),
    planoRodando("erro", { heartbeat: "" }),
    planoRodando("proxies", { heartbeat: "2020-01-01T00:00:00" }),  // morta
    loteConcluido({ idLote: "lote-1-fila-9", filaId: "producao-lote-1-fila-9",
      etapas: { backup: false, proxies: false, movimento: true, fala: false, resumo: true, ideia: true },
      saidas: { resumo_evento: { ok: true, takes: 3 },
        ideia: { ok: true, pasta: "C:/ev/_decupar/proj1", xml: "C:/x.xml", clipsPath: "C:/x_clips.json" } },
      aterrissagem: { estado: "concluida", ideia: "concluida",
        ideiaSeq: { id: "seq-b", nome: "DECUPA.VIDEO ▸ EDIÇÃO B" } } })
  ];
  for (var i = 0; i < fases.length; i++) {
    var amb = fases[i] ? ambienteComLote({ plano: fases[i] }) : ambienteComLote({});
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick();
    var lido = limpo(amb.host).toLowerCase();
    assert.equal(lido.indexOf("rascunho"), -1,
      "fase " + i + " vazou «rascunho»: " + lido.slice(0, 300));
  }
});

// ================================================================ boot / reidratação
test("boot: plano vivo no armário reata a fila (job garantido + linha travada)", async function () {
  var amb = ambienteComLote({ plano: planoRodando("resumo") });
  F(amb).iniciar();
  await tick();
  var d = F(amb).dados();
  assert.equal(d.fase, "rodando");
  assert.equal(F(amb).etapaRodando(), "resumo");
  assert.ok(amb.VIBE.produzir.filaTrava());
  assert.equal(amb.chamadas.fila.registrar.length, 1, "o job producao é garantido no boot");
  assert.equal(amb.chamadas.fila.registrar[0].id, "producao-lote-1-fila-9");
});

test("BUG-R2-01: mesma origem retoma o próprio plano interrompido mesmo com outro lote no armário",
  async function () {
    var filaA = planoRodando("proxies", { heartbeat: "2020-01-01T00:00:00" });
    var loteB = loteConcluido({ idLote: "lote-2", filaId: "preparacao-lote-2",
      nomeLote: "LOTE B", nomeBin: "LOTE B", origem: "G:/B", destino: "C:/evento-b" });
    var amb = ambiente({ planos: [loteB, filaA] });
    amb.armario([refDe(loteB), refDe(filaA)]);
    amb.VIBE.produzirBrutos = {
      dados: function () { return { origem: "pasta", pasta: "C:/ev", destino: "C:/ev",
        plano: loteConcluido() }; },
      formDoPlano: function () { return loteConcluido(); },
      materialAtual: function () { return "C:/ev"; },
      ehMaterialAtual: function (caminho) {
        return String(caminho || "").toLowerCase() === "c:/ev";
      }
    };

    F(amb).iniciar();
    assert.equal(F(amb).dados().lote.idLote, filaA.idLote,
      "a retomada precisa reconhecer a fila interrompida da mesma origem");
    await F(amb).retomar();
    assert.equal(amb.chamadas.retomadas.length, 1);
    assert.equal(amb.chamadas.retomadas[0].idLote, filaA.idLote);
  });

// ================================================================ F5c — aterrissagem
function planoConcluidoComIdeia(extra) {
  return loteConcluido(Object.assign({
    idLote: "lote-1-fila-9", filaId: "producao-lote-1-fila-9",
    modo: "pasta", origem: "C:/ev",
    mapa: { "C:/ev/A.mp4": "C:/ev/A.mp4" },
    etapas: { backup: false, proxies: false, movimento: true, fala: false, resumo: true, ideia: true },
    saidas: { xmls: ["C:/ev/_decupar/DECUPADO_OURO.xml"],
      resumo_evento: { ok: true, takes: 3 },
      acervo_fresco: { ok: true, nome: "CARTÃO A" },
      ideia: { ok: true, pasta: "C:/ev/_decupar/proj1",
        xml: "C:/ev/_decupar/proj1/RASCUNHO_A.xml",
        clipsPath: "C:/ev/_decupar/proj1/RASCUNHO_A_clips.json" } },
    aterrissagem: { estado: "pendente", ideia: "pendente" },
    heartbeat: "",
    ideia: { args: ["x", "C:/ev/_decupar/proj1", "--modo", "batida"], sequenceId: "seq-1",
      sequenceName: "CLIENTE PILULA 03", nomeNovo: "", camadaId: "cam1" }
  }, extra || {}));
}

test("F5c: painel abre com plano concluído → grade conferida ANTES, material + ideia aterrissam, " +
  "idempotente por plano.aterrissagem", async function () {
  var amb = ambienteComLote({ plano: planoConcluidoComIdeia() });
  F(amb).iniciar();
  await tick(); await tick(); await tick(); await tick();
  // a grade REAL foi conferida antes de qualquer plantio
  assert.equal(amb.chamadas.lerGrid.length, 1);
  assert.deepEqual(amb.chamadas.lerGrid[0], { camadaId: "cam1", seqId: "seq-1" });
  // material pela meia-lua das portas da corrente
  assert.equal(amb.chamadas.importarPasta.length, 1);
  assert.equal(amb.chamadas.importarXmls.length, 1);
  // a ideia pela porta única do fluxo
  assert.equal(amb.chamadas.aterrissagens.length, 1);
  var dados = amb.chamadas.aterrissagens[0];
  assert.equal(dados.sequenceId, "seq-1");
  assert.equal(dados.clipsPath, "C:/ev/_decupar/proj1/RASCUNHO_A_clips.json");
  // o plano registra o pouso (idempotência entre aberturas)
  var final = amb.chamadas.marcadas[amb.chamadas.marcadas.length - 1];
  assert.equal(final.ideia, "concluida");
  assert.equal(final.estado, "concluida");
  // segunda abertura: NADA se repete
  F(amb).parar();
  F(amb).iniciar();
  await tick(); await tick(); await tick();
  assert.equal(amb.chamadas.aterrissagens.length, 1, "aterrissagem idempotente");
  assert.equal(amb.chamadas.importarPasta.length, 1);
});

// B1 do review: a janela do pouso. Entre o início da aterrissagem e o fim
// dela a linha CONTINUA travada — senão um «Gerar ideia» manual concorre com
// o pouso (corrida da letra da irmã: dois «EDIÇÃO B»).
test("B1: durante a aterrissagem a linha permanece em leitura — a trava só cai no fim do pouso",
  async function () {
    var amb = ambienteComLote({ plano: planoConcluidoComIdeia() });
    var soltarPouso = null;
    amb.VIBE.montagemUI.aterrissarIdeia = function (dados) {
      amb.chamadas.aterrissagens.push(dados);
      return new Promise(function (res) {
        soltarPouso = function () { res({ id: "seq-b", nome: "DECUPA.VIDEO ▸ EDIÇÃO B" }); };
      });
    };
    F(amb).iniciar();
    await tick(); await tick();
    assert.equal(F(amb).dados().fase, "aterrissando");
    assert.ok(amb.VIBE.produzir.filaTrava() !== "",
      "pouso em curso = linha em leitura (nada de montagem manual concorrendo)");
    soltarPouso();
    await tick(); await tick(); await tick();
    assert.equal(amb.VIBE.produzir.filaTrava(), "",
      "pouso terminado devolve a linha ao editor");
  });

// S4 (aceite vivo 26/08): o pouso da ideia é gravado no disco por fora e o
// relógio relê o disco antes da escrita pousar — a ideia entrou em DUAS STs
// («[IDEIA A]» e «Reels evento»). Disco atrasado NUNCA repete o pouso.
test("S4: disco ainda «pendente» depois do pouso — a ideia não aterrissa duas vezes",
  async function () {
    var amb = ambienteComLote({ plano: planoConcluidoComIdeia() });
    // a escrita no disco nunca chega (pior caso): o plano relido segue «pendente»
    amb.VIBE.ponte.corrente.marcarAterrissagem = function (ref, dados) {
      amb.chamadas.marcadas.push(dados);
      return Promise.resolve(true);
    };
    F(amb).iniciar();
    await tick(); await tick(); await tick();
    assert.equal(amb.chamadas.aterrissagens.length, 1, "primeiro pouso");
    F(amb).sincronizar();
    await tick(); await tick(); await tick();
    F(amb).sincronizar();
    await tick(); await tick(); await tick();
    assert.equal(amb.chamadas.aterrissagens.length, 1, "uma ideia, um pouso — nunca uma segunda ST");
    assert.equal(F(amb).dados().pouso, "", "sem pouso pendurado");
  });

// B3 do review: o espelho do prepRegistrarDecupagens tem que cobrir TAMBÉM o
// ramo movimento_fala — senão o registro drifta quando esse fluxo entrar.
test("B3: o pouso registra a decupagem de fala-com-movimento (o ramo do espelho)",
  async function () {
    var plano = loteConcluido({
      idLote: "lote-1-fila-9", filaId: "producao-lote-1-fila-9",
      modo: "pasta", origem: "C:/ev",
      etapas: { backup: false, proxies: false, movimento: true, fala: false,
        resumo: false, ideia: false },
      saidas: { xmls: ["C:/ev/_decupar/MOVIMENTO_FALA.xml"] },
      aterrissagem: { estado: "pendente" }, heartbeat: ""
    });
    var amb = ambienteComLote({ plano: plano });
    F(amb).iniciar();
    await tick(); await tick(); await tick();
    var patch = amb.chamadas.memorias.filter(function (p) { return p.decupagens; })[0];
    assert.ok(patch, "o pouso registrou a decupagem na memória do projeto");
    assert.ok(String(patch.decupagens.movimento_fala || "")
      .indexOf("MOVIMENTO_FALA_manifest.json") >= 0, JSON.stringify(patch));
    assert.ok(String((patch.acervos || {})["CARTÃO A"] || "")
      .indexOf("MOVIMENTO_FALA_manifest.json") >= 0,
      "o mapa de acervos ganha o manifesto, como no espelho original");
  });

test("D35: o pouso usa o nome final escolhido pelo Python para o acervo fresco",
  async function () {
    var plano = loteConcluido({
      idLote: "lote-1-fila-d35", filaId: "producao-lote-1-fila-d35",
      nomeLote: "DECUPADO_OURO_05 · seleção",
      modo: "pasta", origem: "C:/ev",
      etapas: { backup: false, proxies: false, movimento: true, fala: false,
        resumo: false, ideia: false },
      saidas: { xmls: ["C:/ev/_decupar/DECUPADO_OURO.xml"],
        acervo_fresco: { ok: true, nome: "DECUPADO_OURO_05 · seleção 2" } },
      aterrissagem: { estado: "pendente" }, heartbeat: ""
    });
    var amb = ambienteComLote({ plano: plano });
    F(amb).iniciar();
    await tick(); await tick(); await tick();
    var patch = amb.chamadas.memorias.filter(function (p) { return p.decupagens; })[0];
    assert.ok((patch.acervos || {})["DECUPADO_OURO_05 · seleção 2"], JSON.stringify(patch));
    assert.equal((patch.acervos || {})["DECUPADO_OURO_05 · seleção"], undefined,
      "o painel não pode recriar o nome anterior depois da proteção do Python");
  });

// B4 do review: o congelamento do disparo não pode divergir do que o gate
// validou — se a armação falhar NA HORA (o roteiro de fala não gravou), a
// fila ABORTA com falta leiga em vez de partir com ideia.args vazio.
test("B4: congelamento que falha no disparo ABORTA — o plano disparado nunca difere do validado",
  async function () {
    var amb = ambienteComLote({
      papelFala: "camada",
      projeto: {
        directorDrafts: { activeId: "d1", byId: { d1: {
          mode: "batida", rhythm: "padrao", request: "", speechLayerId: "s1" } } },
        speechLayers: { byId: { s1: { mode: "generated",
          config: { blocos: [{ take: "a" }], teto_s: 20, favoritos: [] } } } }
      }
    });
    verdes(amb, ["brutos", "proxies", "decup"]);
    await amb.VIBE.produzir.lerSequencia("armar a fila");
    F(amb).marcar("ideia");
    assert.equal(F(amb).faltasParaDisparar().join(" | "), "",
      "a validação passa (o roteiro de fala só grava no disparo)");
    amb.VIBE.ponte.gravarTmp = function () { throw new Error("disco cheio"); };
    await F(amb).disparar();
    assert.equal(amb.chamadas.disparos.length, 0,
      "nada dispara com a armação diferente da validada");
    assert.ok(amb.chamadas.toasts.some(function (t) {
      return t.indexOf("congelar") >= 0;
    }), amb.chamadas.toasts.join(" | "));
  });

test("F5c: grade sumida = estado-com-saídas — NADA é plantado e o relatório diz", async function () {
  var amb = ambienteComLote({ plano: planoConcluidoComIdeia(), grid: { n: 0 } });
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  F(amb).iniciar();
  await tick(); await tick(); await tick(); await tick();
  assert.equal(amb.chamadas.aterrissagens.length, 0, "grade sumida: a ideia NÃO aterrissa");
  var lido = limpo(amb.host);
  assert.ok(lido.indexOf("A grade não está mais na régua") >= 0, lido);
  assert.ok(botaoPorTexto(amb.host, "conferir a grade de novo"), "estado-com-saídas");
});

test("F5c: aterrissagem que falha vira cartão de 1 clique (molde do resultado pendente)",
  async function () {
    var amb = ambienteComLote({ plano: planoConcluidoComIdeia(), aterrissagemFalha: true });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick(); await tick(); await tick();
    assert.equal(amb.chamadas.aterrissagens.length, 1);
    var b = botaoPorTexto(amb.host, "Tentar importar novamente");
    assert.ok(b, "a falha vira 1 clique, nunca beco: " + limpo(amb.host).slice(0, 300));
  });

test("UX: preflight inválido preserva a timeline e aparece sem JSON/path colado ao título",
  async function () {
    var tecnico = "preflight da montagem falhou; timeline preservada " +
      JSON.stringify({ falhas: 1, semMedia: 0, videoOnlyFalhas: 1, total: 19,
        parouNoCorte: 1, clipe: "P1053836.MOV",
        motivo: "recorte invalido (in/out/duracao)" });
    var amb = ambienteComLote({ plano: planoConcluidoComIdeia(),
      aterrissagemFalha: true, aterrissagemFalhaMensagem: tecnico });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick(); await tick(); await tick();

    var lido = limpo(amb.host);
    assert.ok(lido.indexOf("1 clipe não pôde entrar na cópia: P1053836.MOV") >= 0, lido);
    assert.ok(lido.indexOf("A timeline foi preservada") >= 0, lido);
    assert.ok(lido.indexOf("recorte ultrapassa a duração disponível") >= 0, lido);
    assert.equal(lido.indexOf("{\"falhas\""), -1, "JSON técnico não domina a interface: " + lido);
    assert.ok(botaoPorTexto(amb.host, "Tentar importar novamente"));

    var css = String(amb.doc.getElementById("pzfila-css").textContent || "");
    assert.ok(css.indexOf(".pzfila-erro{display:block") >= 0,
      "o erro precisa quebrar linha depois do título");
  });

test("ritmo NUNCA aplicado escondido: o relatório oferece «aplicar o ritmo agora»",
  async function () {
    var amb = ambienteComLote({ plano: planoConcluidoComIdeia() });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick(); await tick(); await tick();
    assert.equal(amb.chamadas.ritmo.length, 0, "nada de speed ramp automática");
    var b = botaoPorTexto(amb.host, "aplicar o ritmo agora");
    assert.ok(b, limpo(amb.host).slice(0, 400));
    b.click();
    await tick();
    assert.equal(amb.chamadas.ritmo.length, 1, "o clique usa o aplicador REAL do fluxo");
    assert.equal(amb.chamadas.ritmo[0].path, "C:/ev/_decupar/proj1/RASCUNHO_A_ritmo.json");
    assert.equal(amb.chamadas.ritmo[0].alvo.id, "seq-b");
  });

test("relatório da fila concluída: linhas do motor + os dois gestos + abrir a pasta",
  async function () {
    var pousado = planoConcluidoComIdeia({
      aterrissagem: { estado: "concluida", ideia: "concluida",
        ideiaSeq: { id: "seq-b", nome: "DECUPA.VIDEO ▸ EDIÇÃO B" } } });
    var amb = ambienteComLote({ plano: pousado });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick();
    var lido = limpo(amb.host);
    assert.ok(lido.indexOf("fila concluída") >= 0, lido);
    assert.ok(lido.indexOf("Resumo do evento: pronto") >= 0, "as linhas vêm do motor (largada.js)");
    assert.ok(lido.indexOf("Ideia: pronta") >= 0);
    var rearmar = botaoPorTexto(amb.host, "fazer mais neste acervo");
    assert.ok(rearmar);
    assert.ok(botaoPorTexto(amb.host, "nova fila com outro material"));
    var abrir = botaoPorTexto(amb.host, "📂 abrir a pasta do lote");
    assert.ok(abrir);
    abrir.click();
    await tick();
    assert.equal(amb.chamadas.abrirPasta.length, 1);
    rearmar.click();
    assert.equal(F(amb).dados().fase, "armando", "rearmar volta às caixas");
    assert.equal(amb.VIBE.produzir.dados().modo, "fila", "sem trocar de modo (R13)");
  });

// ================================================================ hooks anti-briga
test("planoDaFila() e etapaRodando() são a porta única dos hooks das etapas 3/7/8",
  async function () {
    var amb = ambienteComLote({ plano: planoRodando("ideia") });
    F(amb).iniciar();
    await tick();
    assert.equal(F(amb).etapaRodando(), "ideia");
    var plano = F(amb).planoDaFila();
    assert.equal(plano.filaId, "producao-lote-1-fila-9");
    // publicar em cascata converge (anti-laço): a casca não entra em loop
    var publicacoes = 0;
    amb.VIBE.produzir.assinar(function () {
      publicacoes++;
      assert.ok(publicacoes < 50, "laço de publicações: fonte única quebrada");
    });
    amb.VIBE.produzir.marcarEtapa("brutos", { estado: "verde" });
    await tick();
    assert.ok(publicacoes < 50);
  });

test("hooks das etapas 3/7/8: com a fila rodando A SUA etapa, cada linha deriva «rodando» " +
  "do plano da fila — e as publicações convergem (anti-laço)", async function () {
  var amb = ambienteComLote({
    plano: planoRodando("movimento"),
    modulos: ["produzir-decupagem.js", "produzir-resumo.js", "produzir-ideia.js"]
  });
  F(amb).iniciar();
  await tick();
  assert.equal(amb.VIBE.produzirDecupagem.situacao(), "rodando",
    "etapa 3 deriva do plano da fila (fase movimento)");
  assert.equal(amb.VIBE.produzirResumo.situacao(), "aberto",
    "a fase de OUTRA etapa não acende a 7");

  amb.disco[chaveRef(refDe(planoRodando()))].estado.fase = "fala";
  F(amb).sincronizar();
  assert.equal(amb.VIBE.produzirDecupagem.situacao(), "rodando",
    "decupar fala também é da etapa 3");

  amb.disco[chaveRef(refDe(planoRodando()))].estado.fase = "resumo";
  F(amb).sincronizar();
  assert.equal(amb.VIBE.produzirResumo.situacao(), "rodando");
  assert.equal(amb.VIBE.produzirDecupagem.situacao() !== "rodando", true,
    "a etapa 3 apaga quando a fila avança");

  amb.disco[chaveRef(refDe(planoRodando()))].estado.fase = "ideia";
  F(amb).sincronizar();
  assert.equal(amb.VIBE.produzirIdeia.situacao(), "rodando");

  // anti-laço com os TRÊS hooks assinados: publicar converge, nunca ricocheteia
  amb.VIBE.produzirDecupagem.iniciar();
  amb.VIBE.produzirResumo.iniciar();
  amb.VIBE.produzirIdeia.iniciar();
  var publicacoes = 0;
  amb.VIBE.produzir.assinar(function () {
    publicacoes++;
    assert.ok(publicacoes < 60, "laço de publicações entre os hooks e a casca");
  });
  amb.VIBE.produzir.marcarEtapa("proxies", { estado: "verde" });
  await tick();
  assert.ok(publicacoes < 60);
});

// ================================================================ tempos medidos (pedido do dono)
// Os tempos são sempre PASSADOS (carimbos da corrente no plano em disco) —
// nunca estimativa: a regra «SEM ETA» continua valendo. O editor compara
// sozinho com o tempo manual dele; o painel só mostra os números, discretos.
function isoLocal(h, m) { return new Date(2026, 7, 19, h, m, 0).toISOString(); }

test("rodando: «começou às HH:MM» no cabeçalho + etapa concluída ganha «· levou N min» — " +
  "a etapa ainda rodando não ganha tempo", async function () {
  var amb = ambienteComLote({ plano: planoRodando("movimento", {
    etapas: { backup: false, proxies: true, movimento: true, fala: false,
      resumo: true, ideia: true },
    iniciadoEm: isoLocal(9, 0),
    tempos: {
      copiar: { inicio: isoLocal(9, 0), fim: isoLocal(9, 0) },
      manifesto: { inicio: isoLocal(9, 0), fim: isoLocal(9, 1) },
      proxies: { inicio: isoLocal(9, 1), fim: isoLocal(9, 19) },
      movimento: { inicio: isoLocal(9, 19) }
    }
  }) });
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  F(amb).iniciar();
  await tick();
  var discretas = porClasse(amb.host, "pzf-tempo").map(limpo);
  assert.ok(discretas.some(function (l) { return l === "começou às 09:00"; }),
    "o cabeçalho diz quando a fila começou: " + discretas.join(" | "));
  assert.ok(discretas.some(function (l) { return l === "✓ proxies · levou 18 min"; }),
    "a etapa CONCLUÍDA ganha o «levou»: " + discretas.join(" | "));
  var lido = limpo(amb.host);
  assert.equal(lido.indexOf("decupagem · levou"), -1,
    "a etapa em curso NÃO ganha tempo (medição, nunca previsão)");
  assert.equal(lido.indexOf("backup · levou"), -1,
    "etapa não armada não finge tempo");
  assert.equal(lido.indexOf("~"), -1, "SEM ETA inventada, como sempre");
});

test("relatório final: linha «⏱ decupagem … · resumo … · ideia …» + começou/terminou — " +
  "reidratada do plano em disco ao reabrir o painel", async function () {
  var pousado = planoConcluidoComIdeia({
    aterrissagem: { estado: "concluida", ideia: "concluida",
      ideiaSeq: { id: "seq-b", nome: "DECUPA.VIDEO ▸ EDIÇÃO B" } },
    iniciadoEm: isoLocal(9, 0),
    tempos: {
      copiar: { inicio: isoLocal(9, 0), fim: isoLocal(9, 0) },
      manifesto: { inicio: isoLocal(9, 0), fim: isoLocal(9, 0) },
      movimento: { inicio: isoLocal(9, 0), fim: isoLocal(9, 42) },
      fala: { inicio: isoLocal(9, 42), fim: isoLocal(9, 42) },
      resumo: { inicio: isoLocal(9, 42), fim: isoLocal(9, 44) },
      ideia: { inicio: isoLocal(9, 44), fim: isoLocal(9, 48) }
    }
  });
  var amb = ambienteComLote({ plano: pousado });
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  F(amb).iniciar();          // boot: o plano (e os tempos) vêm do disco
  await tick(); await tick();
  var discretas = porClasse(amb.host, "pzf-tempo").map(limpo);
  assert.ok(discretas.some(function (l) {
    return l === "⏱ decupagem 42 min · resumo 2 min · ideia 4 min";
  }), "a linha compacta dos tempos, sem backup (não armado) e sem comparação " +
    "automática: " + discretas.join(" | "));
  assert.ok(discretas.some(function (l) {
    return l === "começou às 09:00, terminou às 09:48";
  }), discretas.join(" | "));
  assert.equal(limpo(amb.host).indexOf("~"), -1, "SEM ETA");
});

test("compat: plano velho SEM carimbos (fila armada antes desta fatia) simplesmente omite os tempos",
  async function () {
    var pousado = planoConcluidoComIdeia({
      aterrissagem: { estado: "concluida", ideia: "concluida",
        ideiaSeq: { id: "seq-b", nome: "DECUPA.VIDEO ▸ EDIÇÃO B" } } });
    var amb = ambienteComLote({ plano: pousado });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick();
    var lido = limpo(amb.host);
    assert.ok(lido.indexOf("fila concluída") >= 0, "o relatório continua inteiro");
    assert.equal(lido.indexOf("⏱"), -1, "sem carimbos, nenhuma linha de tempo");
    assert.equal(lido.indexOf("começou às"), -1, lido);
    assert.equal(lido.indexOf("levou"), -1, lido);
  });

// ============================================ A1 — de-colisão de CSS até o fim
// A etapa 6 (produzir-fala.js) também abrevia «pzf» e o corpo dela é
// ESPELHADO dentro do card da ideia: as duas folhas coexistem no mesmo <head>
// e a da fila, uma vez injetada, NUNCA sai. Se sobrar UM nome de classe em
// comum, voltar pro Manual deixa o corpo da etapa 6 estilizado pela folha
// errada pelo resto da sessão.
// cada REGRA da folha reduzida ao conjunto de classes que ela exige — um
// compound como «.pzf-cx.on» só pega quem tem as duas, e comparar token a
// token daria falso positivo em cima de modificadores compartilhados
function regrasDaFolha(estilo) {
  var regras = [];
  String((estilo && estilo.textContent) || "")
    .replace(/([^{}]+)\{[^}]*\}/g, function (todo, seletores) {
      seletores.split(",").forEach(function (sel) {
        sel.split(/[\s>+~]+/).forEach(function (parte) {
          var classes = parte.replace(/\[[^\]]*\]|::?[a-zA-Z-]+(\([^)]*\))?/g, "")
            .match(/\.[a-zA-Z][\w-]*/g);
          if (classes && classes.length) {
            regras.push(classes.map(function (c) { return c.slice(1); }));
          }
        });
      });
      return todo;
    });
  return regras;
}
function assinaturas(regras) {
  var mapa = {};
  regras.forEach(function (r) { mapa[r.slice().sort().join("|")] = true; });
  return mapa;
}
// os elementos do DOM de um módulo que uma folha ESTRANHA pegaria
function pegosPelaFolha(no, regras, achados) {
  achados = achados || [];
  var minhas = String(no.className || "").split(/\s+/).filter(function (c) { return !!c; });
  regras.forEach(function (r) {
    var pega = r.every(function (c) { return minhas.indexOf(c) >= 0; });
    if (pega) { achados.push(minhas.join(" ") + "  ←  ." + r.join(".")); }
  });
  (no.children || []).forEach(function (f) { pegosPelaFolha(f, regras, achados); });
  return achados;
}
function comuns(a, b) {
  return Object.keys(a).filter(function (c) {
    return Object.prototype.hasOwnProperty.call(b, c);
  }).sort();
}
test("A1: nem uma classe em comum entre a folha da FILA e a da etapa 6 — nem no DOM emitido",
  function () {
    var doc = criarDocumento();
    var amb = raiz.carregarVibe(
      ["produzir.js", "largada.js", "diretor-args.js", "diretor-snapshot.js",
        "produzir-fila.js", "produzir-fala.js"], { document: doc });
    amb.VIBE.ponte = {
      lerMemoria: function () { return { devProduzir: true }; },
      salvarMemoria: function () { return {}; },
      pastaTrabalho: function () { return "C:/ev"; }
    };
    amb.VIBE.estado = { projetoAtual: function () { return "proj1"; } };

    var domDaFila = amb.VIBE.produzirFila.corpo(amb.VIBE.produzir.dados());
    var domDaFala = amb.VIBE.produzirFala.corpo();
    assert.ok(doc.getElementById("pzfila-css") && doc.getElementById("pzf-css"),
      "as duas folhas coexistem no mesmo <head> — é esse o cenário real");
    var folhaFila = regrasDaFolha(doc.getElementById("pzfila-css"));
    var folhaFala = regrasDaFolha(doc.getElementById("pzf-css"));
    assert.ok(folhaFila.length > 10 && folhaFala.length > 10, "as duas folhas têm regras");

    assert.deepEqual(comuns(assinaturas(folhaFila), assinaturas(folhaFala)), [],
      "as duas folhas não podem definir a MESMA regra com valores diferentes");
    assert.deepEqual(pegosPelaFolha(domDaFila, folhaFala), [],
      "nenhum elemento da FILA pode cair numa regra da folha da etapa 6");
    assert.deepEqual(pegosPelaFolha(domDaFala, folhaFila), [],
      "nem um elemento da etapa 6 pode cair numa regra da folha da FILA");
  });

// ============================================ A2 — o disparo recolhe a dobra
// marcar() já fazia o certo; disparar() não. Resultado real: FILA > abrir
// «música e batida» > entrar no ajuste da batida (TOCA a faixa) > Disparar =>
// a tela vira «rodando», o assistente some do DOM e a MÚSICA CONTINUA
// TOCANDO, sem player nenhum na tela pra parar.
test("A2: disparar recolhe a dobra aberta — nada continua tocando sem tela pra parar",
  async function () {
    var amb = ambienteComLote({});
    var recolhidas = [];
    amb.VIBE.produzirEtapas = { musica: {
      corpo: function () {
        var e = new Elemento("div"); e.className = "corpo-real-musica"; return e;
      },
      recolher: function () { recolhidas.push("musica"); }
    } };
    verdes(amb, ["brutos", "proxies", "decup"]);
    await amb.VIBE.produzir.lerSequencia("armar a fila");
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).marcar("ideia");
    botaoPorTexto(cardDe(amb.host, "Gerar ideia"), "música e batida").click();
    assert.equal(F(amb).dados().config, "musica", "a dobra está aberta e tocando");

    await F(amb).disparar();
    assert.equal(amb.chamadas.disparos.length, 1, "a fila partiu");
    assert.deepEqual(recolhidas, ["musica"],
      "o dono espelhado é avisado — o mesmo recolher() que desmarcar a caixa já dava");
    assert.equal(F(amb).dados().config, "", "a dobra não sobrevive ao disparo");
    assert.equal(porClasse(amb.host, "corpo-real-musica").length, 0);
  });

test("A2b: disparo que FALHA mantém a dobra aberta — a tela não mudou, o assistente fica",
  async function () {
    var amb = ambienteComLote({});
    var recolhidas = [];
    amb.VIBE.produzirEtapas = { musica: {
      corpo: function () {
        var e = new Elemento("div"); e.className = "corpo-real-musica"; return e;
      },
      recolher: function () { recolhidas.push("musica"); }
    } };
    amb.VIBE.ponte.corrente.disparar = function () {
      return Promise.reject(new Error("a corrente não subiu"));
    };
    verdes(amb, ["brutos", "proxies", "decup"]);
    await amb.VIBE.produzir.lerSequencia("armar a fila");
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).marcar("ideia");
    botaoPorTexto(cardDe(amb.host, "Gerar ideia"), "música e batida").click();
    await F(amb).disparar();
    assert.deepEqual(recolhidas, [], "nada foi recolhido: a armação continua na tela");
    assert.equal(F(amb).dados().config, "musica");
  });

// ============================================ A3 — uma cópia só do corpo real
// Os donos de etapa reusam um host PERSISTENTE entre pinturas. Pintar o mesmo
// corpo duas vezes no mesmo paint MOVE o nó pra segunda cópia — a de baixo, na
// linha em leitura, DESABILITADA. É exatamente o «ter que scrollar pra
// configurar» que a decisão 30 existe pra matar.
test("A3: virar pro modo FILA fecha a etapa aberta do Manual (e avisa o dono)", function () {
  var amb = ambienteComLote({});
  var chamadas = 0, recolhidas = [];
  var hostPersistente = new Elemento("div");
  hostPersistente.className = "corpo-real-musica";
  amb.VIBE.produzirEtapas = { musica: {
    corpo: function () { chamadas++; return hostPersistente; },
    recolher: function () { recolhidas.push("musica"); }
  } };
  verdes(amb, ["decup"]);
  // WP5a: o Manual saiu de MODOS — este harness monta a LINHA das etapas, e
  // reativá-lo aqui é ambiente de teste (ver _carregar-vibe.js::manualDeTeste).
  raiz.manualDeTeste(amb.VIBE);
  amb.VIBE.produzir.trocarModo("manual");
  pintar(amb);
  amb.VIBE.produzir.abrirEtapa("musica");
  assert.equal(porClasse(amb.host, "corpo-real-musica").length, 1, "aberta no Manual");

  chamadas = 0;
  amb.VIBE.produzir.trocarModo("fila");
  assert.equal(amb.VIBE.produzir.dados().aberta, "",
    "a etapa aberta do Manual não continua aberta na FILA");
  assert.deepEqual(recolhidas, ["musica"],
    "e o dono é avisado — tela profunda e áudio soltam, como em qualquer troca");
  assert.equal(chamadas, 0, "nenhum corpo pintado na linha em leitura");
  assert.equal(porClasse(amb.host, "corpo-real-musica").length, 0);
});

test("A3b: na FILA, o corpo real da etapa 4 tem UMA cópia só — a do card, nunca a de baixo",
  function () {
    var amb = ambienteComLote({});
    var chamadas = 0;
    var hostPersistente = new Elemento("div");
    hostPersistente.className = "corpo-real-musica";
    amb.VIBE.produzirEtapas = { musica: {
      corpo: function () { chamadas++; return hostPersistente; }
    } };
    verdes(amb, ["decup"]);
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).marcar("ideia");
    botaoPorTexto(cardDe(amb.host, "Gerar ideia"), "música e batida").click();
    chamadas = 0;
    amb.VIBE.produzir.abrirEtapa("musica");        // o cabeçalho da linha em leitura

    var copias = porClasse(amb.host, "corpo-real-musica");
    assert.equal(copias.length, 1, "duas cópias = o host persistente migra pra de baixo");
    assert.ok(dentroDe(copias[0], cardDe(amb.host, "Gerar ideia")),
      "e a cópia que fica é a do card — a de baixo nasceria desabilitada");
    assert.equal(chamadas, 1, "um paint, um corpo");
    assert.equal(porClasse(amb.host, "pz-etapa").length, 0,
      "não existe mais uma linha inferior que precise explicar onde fica a configuração");
  });

// ============================================ A4 — o card da fala não se contradiz
test("A4: o cabeçalho de «Decupar fala» segue a MESMA regra do corpo (comoFala)", function () {
  function falaDe(amb) {
    return Array.prototype.filter.call(F(amb).caixas(amb.VIBE.produzir.dados()), function (c) {
      return c.k === "fala";
    })[0];
  }
  var apontando = ambienteComLote({});
  apontando.VIBE.produzirDecupagem = { dados: function () {
    return { arquivosFala: ["a.mp4", "b.mp4", "c.mp4"], comoFala: "apontar" };
  } };
  assert.equal(falaDe(apontando).heranca, "herdou: 3 arquivos já marcados ✓",
    "em «apontar» a lista da etapa 3 vale — e o corpo diz o mesmo");

  // gatilho real: produzir-decupagem::trocar() zera comoFala e NÃO zera a lista
  var lote = ambienteComLote({});
  lote.VIBE.produzirDecupagem = { dados: function () {
    return { arquivosFala: ["a.mp4", "b.mp4", "c.mp4"], comoFala: "" };
  } };
  assert.equal(falaDe(lote).heranca, null,
    "fora de «apontar» a fila transcreve o lote inteiro: «herdou 3 arquivos» seria mentira");
  lote.VIBE.produzir.trocarModo("fila");
  pintar(lote);
  F(lote).marcar("fala");
  var card = cardDe(lote.host, "Decupar fala");
  assert.ok(limpo(card).indexOf("takes marcados") < 0, limpo(card));
  assert.equal(limpo(card).indexOf("3 arquivos já marcados"), -1,
    "cabeçalho e corpo contando histórias diferentes dentro do MESMO card");
});

test("Movimento + fala com arquivos escolhidos liga visualmente e no plano a etapa Decupar fala",
  function () {
    var amb = ambienteComLote({});
    amb.VIBE.produzirDecupagem = { dados: function () {
      return { conteudo: "ambos", arquivosFala: ["a.mp4", "b.mp4"],
        comoFala: "apontar" };
    } };
    var fala = F(amb).caixas(amb.VIBE.produzir.dados()).filter(function (c) {
      return c.k === "fala";
    })[0];
    assert.equal(fala.marcada, true, "herdar os arquivos também marca o checkbox");
    assert.equal(F(amb).dados().marcadas.fala, true, "há uma única verdade para a Fila");
    assert.equal(F(amb).formDaFila(amb.VIBE.produzir.dados(), false).etapas.fala, true,
      "o plano executável recebe a mesma escolha");
  });

test("fonte da montagem é explícita e fica congelada antes do disparo", async function () {
  var amb = ambienteComLote({ memoria: { devProduzir: true, acervos: {
    "Cerimônia": "C:/ev/CERIMONIA_manifest.json",
    "Festa": "C:/ev/FESTA_manifest.json"
  } } });
  verdes(amb, ["decup"]);
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  F(amb).marcar("ideia");
  var card = cardDe(amb.host, "Gerar ideia");
  assert.ok(limpo(card).indexOf("De onde vêm os vídeos da montagem?") >= 0, limpo(card));
  assert.ok(botaoPorTexto(card, "Da decupagem desta fila"));
  assert.ok(botaoPorTexto(card, "De um acervo existente"));
  // wp5g (decisão do dono 26/08 — pino alterado de propósito): «Da seleção da
  // timeline» SAIU daqui. A seleção é uma ORIGEM do material (IMPORTAR VÍDEOS)
  // — não tinha botão lá, e ter a escolha em dois lugares era a divergência.
  assert.equal(botaoPorTexto(card, "Da seleção da timeline"), null);

  botaoPorTexto(card, "De um acervo existente").click();
  card = cardDe(amb.host, "Gerar ideia");
  botaoPorTexto(card, "Cerimônia").click();
  var form = F(amb).formDaFila(amb.VIBE.produzir.dados(), false);
  assert.equal(form.ideia.fonte.tipo, "acervo_existente");
  assert.equal(form.ideia.fonte.acervo, "Cerimônia");
  assert.equal(form.ideia.fonte.timelinePath, "");

  // a fonte «seleção» não entra mais por aqui: pedir é no-op
  F(amb).escolherFonteIdeia("selecao_timeline");
  await tick();
  form = F(amb).formDaFila(amb.VIBE.produzir.dados(), false);
  assert.equal(form.ideia.fonte.tipo, "acervo_existente",
    "a escolha anterior fica: a seleção não é mais uma fonte do card");

  // ela entra pelo MATERIAL: a etapa 1 congelou a seleção, e a fila obedece
  F(amb).escolherFonteIdeia("fila_decupagem");
  amb.VIBE.produzirBrutos = Object.assign({}, amb.VIBE.produzirBrutos || {}, {
    dados: function () { return {}; },
    selecaoTimeline: function () {
      return { ativa: true, total: 3, caminho: "C:/tmp/timeline-fila.json",
        sequenceId: "seq-1", sequenceName: "DECUPADO_OURO_05", clipes: [] };
    }
  });
  form = F(amb).formDaFila(amb.VIBE.produzir.dados(), false);
  assert.equal(form.ideia.fonte.tipo, "selecao_timeline");
  assert.equal(form.ideia.fonte.timelinePath, "C:/tmp/timeline-fila.json");
  assert.equal(form.ideia.fonte.timelineTotal, 3);
  assert.equal(form.ideia.fonte.sequenceName, "DECUPADO_OURO_05");

  // aceite vivo S4 (26/08): uma escolha ANTIGA «De um acervo existente» guardada
  // na memória não pode passar por cima da origem «Usar seleção da timeline»
  await F(amb).escolherFonteIdeia("acervo_existente", "Cerimônia");
  form = F(amb).formDaFila(amb.VIBE.produzir.dados(), false);
  assert.equal(form.ideia.fonte.tipo, "selecao_timeline", "a origem do material manda");
  assert.equal(form.ideia.fonte.timelineTotal, 3);
  assert.equal(form.ideia.fonte.acervo, "");
  // e o card não oferece os dois chips (não há escolha a fazer): só a frase com a contagem
  card = cardDe(amb.host, "Gerar ideia");
  assert.equal(botaoPorTexto(card, "Da decupagem desta fila"), null);
  assert.equal(botaoPorTexto(card, "De um acervo existente"), null);
  assert.match(limpo(card), /3 clipes de «DECUPADO_OURO_05»/);

  // e a seleção é fonte EDITORIAL: só «Gerar ideia» marcado, sem arquivos de
  // lote, a fila roda sem lote — nunca «Selecione ao menos um arquivo»
  var mk = F(amb).dados().marcadas, chave;
  for (chave in mk) { if (mk[chave] && chave !== "ideia") { F(amb).marcar(chave); } }
  if (!F(amb).dados().marcadas.ideia) { F(amb).marcar("ideia"); }
  assert.equal(F(amb).fonteEditorial(), true, "a seleção congelada é fonte editorial");
  assert.equal(F(amb).precisaDeLote(), false, "só ideia + seleção: a fila não precisa de lote");
  var faltas = F(amb).faltasParaDisparar();
  assert.equal(faltas.indexOf("Selecione ao menos um arquivo."), -1, JSON.stringify(faltas));
});

// ============================================ A5 — o resultado não fica órfão
// brain/corrente.py marca aterrissagem «pendente» no INÍCIO do executar():
// uma fila cancelada (ou que caiu) no meio já deixou decupagem no disco. Sem
// o pouso, registrarDecupagens nunca é escrito e a aba Takes não enxerga nada.
function planoParadoComMaterial(fase, extra) {
  return loteConcluido(Object.assign({
    idLote: "lote-1-fila-9", filaId: "producao-lote-1-fila-9",
    modo: "pasta", origem: "C:/ev", mapa: { "C:/ev/A.mp4": "C:/ev/A.mp4" },
    etapas: { backup: false, proxies: false, movimento: true, fala: false,
      resumo: false, ideia: false },
    estado: { fase: fase, erro: fase === "erro" ? "o proxy travou" : null, porArquivo: {} },
    saidas: { xmls: ["C:/ev/_decupar/DECUPADO_OURO.xml"] },
    aterrissagem: { estado: "pendente" }, heartbeat: ""
  }, extra || {}));
}
test("A5: fila CANCELADA com material no disco oferece o pouso em 1 clique", async function () {
  var amb = ambienteComLote({ plano: planoParadoComMaterial("cancelada") });
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  F(amb).iniciar();
  await tick(); await tick();
  assert.equal(amb.chamadas.importarPasta.length, 0,
    "nada pousa sozinho numa fila que o editor mandou parar");
  var lido = limpo(amb.host);
  assert.ok(lido.indexOf("Fila cancelada") >= 0, lido);
  var b = botaoPorTexto(amb.host, "Importar resultado pronto");
  assert.ok(b, "o que já saiu tem que ter porta de entrada: " + lido);

  b.click();
  await tick(); await tick(); await tick();
  assert.equal(amb.chamadas.importarPasta.length, 1, "o pouso usa a MESMA porta da corrente");
  assert.equal(amb.chamadas.importarXmls.length, 1);
  assert.ok(amb.chamadas.memorias.some(function (p) { return !!p.decupagens; }),
    "e registra a decupagem no projeto — sem isso a aba Takes não a enxerga");
  assert.equal(botaoPorTexto(amb.host, "Importar resultado pronto"), null,
    "pousado, o cartão sai da tela (idempotente por plano.aterrissagem)");
});

test("A5b: fila INTERROMPIDA (heartbeat morto) oferece o mesmo pouso, junto com retomar",
  async function () {
    var amb = ambienteComLote({ plano: planoParadoComMaterial("movimento") });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick();
    var lido = limpo(amb.host);
    assert.ok(lido.indexOf("A fila parou antes de terminar") >= 0, lido);
    assert.ok(botaoPorTexto(amb.host, "retomar a fila"), "a saída de retomar continua");
    assert.ok(botaoPorTexto(amb.host, "Importar resultado pronto"),
      "e o que já saiu ganha porta de entrada: " + lido);
  });

test("A5c: sem aterrissagem pendente não nasce cartão nenhum (nada de porta pra lugar nenhum)",
  async function () {
    var amb = ambienteComLote({ plano: planoParadoComMaterial("cancelada",
      { aterrissagem: { estado: "concluida" } }) });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick();
    assert.equal(botaoPorTexto(amb.host, "Importar resultado pronto"), null,
      "já pousado: " + limpo(amb.host));
  });

// ================================ wp7a — A6 recibo «parou em X» / A7 mesmas saídas
// Antes de fechar como «cancelada», a corrente guarda a foto do último
// progresso em `estado.paradaEm`. Sem o recibo, «Fila cancelada» era um beco
// mudo: o editor não sabia se parou no 2º ou no 30º proxy — e, pior, só
// podia REARMAR (refazer a armação), nunca continuar de onde parou.
function planoCancelado(paradaEm, extra) {
  var p = planoParadoComMaterial("cancelada", extra);
  if (paradaEm) { p.estado.paradaEm = paradaEm; }
  return p;
}
test("wp7a/A6+A7: fila cancelada dá o recibo «parou em …» e as MESMAS saídas da interrompida",
  async function () {
    var plano = planoCancelado({ elo: "proxies", atual: "P1053888.MOV", feitos: 12,
      total: 31, detalhe: "gerando proxy", em: "2026-08-26T00:55:45" });
    var amb = ambienteComLote({ plano: plano });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick();
    var lido = limpo(amb.host);
    assert.ok(lido.indexOf("parou em: Gerando proxies · P1053888.MOV (12 de 31)") >= 0, lido);
    assert.ok(botaoPorTexto(amb.host, "rearmar a fila"), "o pin do ✕ cancelar continua: " + lido);
    assert.ok(botaoPorTexto(amb.host, "Importar resultado pronto"),
      "e o pouso pendente (A5) segue no cartão: " + lido);
    var retomar = botaoPorTexto(amb.host, "retomar a fila");
    assert.ok(retomar, "quem mandou parar também pode continuar de onde parou: " + lido);
    retomar.click();
    await tick();
    assert.equal(amb.chamadas.retomadas.length, 1, "retomar reusa a porta da corrente");
    assert.equal(chaveRef(amb.chamadas.retomadas[0]), chaveRef(refDe(plano)));
  });

test("wp7a/A6: sem arquivo e sem total o recibo não inventa pontuação vazia",
  async function () {
    var amb = ambienteComLote({ plano: planoCancelado(
      { elo: "resumo", atual: "", feitos: 0, total: 0, detalhe: "", em: "" }) });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick();
    var lido = limpo(amb.host);
    assert.ok(lido.indexOf("parou em: Resumindo o evento") >= 0, lido);
    assert.equal(lido.indexOf("parou em: Resumindo o evento ·"), -1,
      "sem arquivo não nasce «· » solto: " + lido);
    assert.equal(lido.indexOf("(0 de 0)"), -1, "total 0 não vira parêntese: " + lido);
  });

test("wp7a/A6: plano antigo (sem paradaEm) não ganha linha vazia", async function () {
  var amb = ambienteComLote({ plano: planoCancelado(null) });
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  F(amb).iniciar();
  await tick(); await tick();
  var lido = limpo(amb.host);
  assert.ok(lido.indexOf("Fila cancelada") >= 0, lido);
  assert.equal(lido.indexOf("parou em:"), -1, lido);
});

test("wp7a/A8: a fase «retomando» é o passo 1 e se chama «Retomando» (nunca «Preparando»)",
  async function () {
    var amb = ambienteComLote({ plano: planoRodando("retomando") });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    var lido = limpo(amb.host);
    assert.ok(lido.indexOf("rodando · etapa 1 de 3") >= 0, lido);
    var progresso = porClasse(amb.host, "pzf-prog")[0];
    assert.ok(progresso, "o bloco de progresso existe: " + lido);
    var frase = limpo(progresso);
    assert.ok(frase.indexOf("Retomando") >= 0, frase);
    assert.equal(frase.indexOf("Preparando"), -1, "«Preparando» mentia sobre o que a fila faz");
  });

// ============================================ A6 — leitura de disco por pintura
test("A6: marcar mais caixas NÃO multiplica a leitura do lote no disco", function () {
  var amb = ambienteComLote({});
  var leituras = 0;
  var lerOriginal = amb.VIBE.ponte.corrente.ler;
  amb.VIBE.ponte.corrente.ler = function (ref) { leituras++; return lerOriginal(ref); };
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  var n = 0;
  function porPintura() {
    leituras = 0;
    n++;
    amb.VIBE.produzir.marcarEtapa("brutos", { resumo: "repinta " + n });
    return leituras;
  }
  var comUma = porPintura();
  assert.ok(comUma > 0, "a pintura lê o lote pelo menos uma vez");
  F(amb).marcar("proxies");
  F(amb).marcar("movimento");
  F(amb).marcar("fala");
  assert.ok(porPintura() <= comUma + 1,
    "abrir várias configurações pode exigir uma validação extra, nunca uma leitura por card");
});

// ============================================ A7 — a11y e porta pública
test("A7: aria-expanded amarrado ao corpo (aria-controls) e abrirConfig com guarda de fase",
  async function () {
    var amb = ambienteComLote({});
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).marcar("resumo");
    var card = cardDe(amb.host, "Resumo do evento");
    var chk = porClasse(card, "pzf-chk")[0];
    var corpoCard = porClasse(card, "pzf-cx-corpo")[0];
    assert.equal(chk.getAttribute("aria-expanded"), "true");
    assert.ok(corpoCard.id, "o corpo do card precisa de id pra ser apontado");
    assert.equal(chk.getAttribute("aria-controls"), corpoCard.id,
      "aria-expanded sem aria-controls não diz O QUE expandiu");
    // a folha define as classes que a fila emite (nada de classe fantasma)
    var folha = String(amb.doc.getElementById("pzfila-css").textContent);
    assert.ok(folha.indexOf(".pzf-sug-t{") >= 0, "pzf-sug-t era emitida sem regra nenhuma");

    // a porta pública tem a MESMA guarda de fase que marcar (:483)
    var rodando = ambienteComLote({ plano: planoRodando("movimento") });
    F(rodando).iniciar();
    await tick();
    assert.equal(F(rodando).dados().fase, "rodando");
    F(rodando).abrirConfig("musica");
    assert.equal(F(rodando).dados().config, "",
      "com a fila rodando nenhuma porta pública mexe na armação");
  });

// ============================================ A8 — marcada e desabilitada
test("A8: caixa marcada e desabilitada explica por que a fila vai ignorá-la", function () {
  // caminho real: marcar o backup com o cartão ainda na mão e, depois, o lote
  // chegar ao computador — a caixa segue marcada, mas não há o que copiar
  var amb = ambienteComLote({});
  F(amb).marcar("backup");
  var cx = Array.prototype.filter.call(F(amb).caixas(amb.VIBE.produzir.dados()), function (c) {
    return c.k === "backup";
  })[0];
  assert.equal(cx.marcada, true);
  assert.equal(cx.desabilitada, true, "material já no computador: não há backup a fazer");
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  var card = cardDe(amb.host, "IMPORTAR VÍDEOS");
  assert.ok(limpo(card).indexOf("Neste modo nada é copiado") >= 0,
    "toda caixa marcada explica o que vai acontecer — esta era a única muda: " + limpo(card));
  assert.equal(tags(porClasse(card, "pzf-cx-corpo")[0] || new Elemento("div"), "button").length, 0,
    "o aviso é leitura, sem botão");
});

// ==================================== F4/F6 — a casca pergunta ao dono do modo
test("F4: trabalhoEmVoo() é a definição da casa — inclui a fresta do disparo", async function () {
  var amb = ambienteComLote({});
  assert.equal(F(amb).trabalhoEmVoo(), false, "armando não é voo");

  amb.VIBE.montagemUI.montando = function () { return true; };
  assert.equal(F(amb).trabalhoEmVoo(), true, "a montagem manual conta");
  amb.VIBE.montagemUI.montando = function () { return false; };

  amb.VIBE.takesResumo = { geracao: function () { return { rodando: true }; } };
  assert.equal(F(amb).trabalhoEmVoo(), true, "o resumo manual conta igual (a régua do disparo)");
  amb.VIBE.takesResumo = { geracao: function () { return { rodando: false }; } };

  // a fresta: entre o clique em «Disparar» e o plano existir em disco o chip
  // ainda enxerga «armando» — e é justo aí que o alvo não pode escorregar
  var travar = null;
  amb.VIBE.ponte.corrente.disparar = function (plano) {
    plano.caminhoPlano = plano.destino + "/_decupar/lotes/" + plano.idLote + "/corrente.json";
    amb.disco[chaveRef(refDe(plano))] = plano;
    return new Promise(function (r) { travar = r; });
  };
  verdes(amb, ["brutos", "proxies", "decup"]);
  await amb.VIBE.produzir.lerSequencia("armar a fila");
  F(amb).marcar("resumo");
  var p = F(amb).disparar();
  assert.equal(F(amb).trabalhoEmVoo(), true, "disparando JÁ é trabalho em voo");
  travar("C:/ev/plano.json");
  await p;
  assert.equal(F(amb).trabalhoEmVoo(), true, "e continua, agora com o plano vivo");
});

test("F6: quando a ideia aterrissa, o chip relê a sequência aberta — sem relógio nenhum",
  async function () {
    var amb = ambienteComLote({ plano: planoConcluidoComIdeia() });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    amb.chamadas.fotografar.length = 0;
    F(amb).iniciar();
    await tick(); await tick(); await tick(); await tick();
    assert.equal(amb.chamadas.aterrissagens.length, 1, "a ideia pousou numa cópia");
    assert.ok(amb.chamadas.fotografar.length >= 1,
      "o Premiere ficou com a EDIÇÃO nova na frente: alguém tem que fotografar, " +
      "senão o chip afirma a sequência antiga até o próximo foco");
  });

test("BUG-R2-06: a promise do pouso não anuncia aberta antes de o host confirmar a cópia ativa",
  async function () {
    var amb = ambienteComLote({ plano: planoConcluidoComIdeia() });
    var confirmarHost = null;
    amb.VIBE.sequenceContext.fotografar = function (acao) {
      amb.chamadas.fotografar.push(String(acao));
      return new Promise(function (resolve) {
        confirmarHost = function () {
          resolve({ sequenceID: "seq-b", nome: "DECUPA.VIDEO ▸ EDIÇÃO B",
            fps: 30, w: 1920, h: 1080 });
        };
      });
    };

    F(amb).iniciar();
    await tick(); await tick(); await tick(); await tick();
    assert.equal(typeof confirmarHost, "function", "o pouso pediu uma fotografia nova ao Premiere");
    assert.equal(amb.chamadas.toasts.some(function (m) {
      return m.indexOf("aberta agora") >= 0;
    }), false, "resolver a montagem não prova que a timeline foi aberta");

    confirmarHost();
    await tick(); await tick();
    assert.equal(amb.chamadas.toasts.some(function (m) {
      return m.indexOf("EDIÇÃO B") >= 0 && m.indexOf("aberta agora") >= 0;
    }), true, "só a identidade ativa relida libera o sucesso");
  });

test("BUG-R2-06: host sem a cópia ativa recebe mensagem honesta, nunca 'aberta'",
  async function () {
    var amb = ambienteComLote({ plano: planoConcluidoComIdeia(), contexto: null });
    F(amb).iniciar();
    await tick(); await tick(); await tick(); await tick(); await tick();

    var recados = amb.chamadas.toasts.filter(function (m) {
      return m.indexOf("EDIÇÃO B") >= 0;
    });
    assert.ok(recados.length > 0, "o editor precisa saber onde a ideia foi montada");
    assert.equal(recados.some(function (m) { return m.indexOf("aberta agora") >= 0; }), false,
      "sem activeSequence confirmada o painel não pode dizer aberta");
    assert.ok(recados.some(function (m) { return m.indexOf("não ficou aberta") >= 0; }),
      "a falha de abertura precisa ser explícita");
  });

// ==================================== decisão 31 — a fila não parte no escuro
test("decisão 31: sequência aberta diferente do vínculo trava o disparo com falta leiga",
  async function () {
    var amb = ambienteComLote({
      contexto: { sequenceID: "seq-2", nome: "CASAMENTO V2", fps: 30, w: 1920, h: 1080 } });
    verdes(amb, ["brutos", "proxies", "decup"]);
    await amb.VIBE.produzir.lerSequencia("armar a fila");
    F(amb).marcar("ideia");
    var st = amb.VIBE.produzir.dados();
    assert.equal(amb.VIBE.produzir.chip(st.contexto, st.alvo).estado, "normal",
      "o chip fala calmo (a etapa 8 não pode ler isso como pendência vermelha)");
    var faltas = F(amb).faltasParaDisparar();
    assert.ok(faltas.some(function (f) { return f.indexOf("não é a que este projeto") >= 0; }),
      "mas a FILA não dispara no escuro: " + faltas.join(" | "));
  });

// ======================= item 1 — a falta nomeia a ação que existe no chip
// O beco: o CTA nascia desabilitado mandando «resolva ali em cima» enquanto o
// chip do caso 2 não tinha controle nenhum, e a linha fica em leitura no modo
// FILA. É o fluxo mais comum pós-rodada, sem saída dentro do painel.
test("item 1: a falta do disparo NOMEIA o botão que está no quadro de cima", async function () {
  // caso 2 — a EDIÇÃO que a própria fila criou está na frente
  var copia = ambienteComLote({
    contexto: { sequenceID: "seq-2", nome: "DECUPA.VIDEO ▸ EDIÇÃO B", fps: 30 },
    projeto: { directorDrafts: { activeId: "d1",
        byId: { d1: { mode: "batida", rhythm: "padrao", request: "" } } },
      hostBindings: { editingTarget: ALVO,
        sequences: { p1: { targetSequenceId: "seq-2", state: "realized" } } } } });
  verdes(copia, ["brutos", "proxies", "decup"]);
  await copia.VIBE.produzir.lerSequencia("armar outra fila");
  F(copia).marcar("ideia");
  var st = copia.VIBE.produzir.dados();
  var chip = copia.VIBE.produzir.chip(st.contexto, st.alvo);
  assert.equal(chip.divergencia, "copia");
  assert.equal(chip.saidas.length, 1, "o chip tem que ter saída — senão isto é beco");
  var faltas = F(copia).faltasParaDisparar();
  assert.ok(faltas.length > 0, "a fila continua sem disparar na timeline errada");
  assert.ok(faltas[0].indexOf(chip.saidas[0].rotulo) >= 0,
    "a falta precisa nomear o botão REAL do quadro de cima, não «resolva ali»: " + faltas[0]);
  assert.equal(faltas[0].indexOf("Resolva ali antes"), -1, faltas[0]);

  // caso 3 — outra timeline do editor: a falta nomeia a OUTRA ação
  var gesto = ambienteComLote({
    contexto: { sequenceID: "seq-2", nome: "CASAMENTO V2", fps: 30 } });
  verdes(gesto, ["brutos", "proxies", "decup"]);
  await gesto.VIBE.produzir.lerSequencia("armar a fila");
  F(gesto).marcar("ideia");
  var st2 = gesto.VIBE.produzir.dados();
  var chip2 = gesto.VIBE.produzir.chip(st2.contexto, st2.alvo);
  assert.equal(chip2.divergencia, "gesto");
  var faltas2 = F(gesto).faltasParaDisparar();
  assert.ok(faltas2[0].indexOf(chip2.saidas[0].rotulo) >= 0,
    "cada caso aponta a sua ação: " + faltas2[0]);
});

// ======================= item 3 — o áudio vaza quando a FASE muda por baixo
// Mesmo bug do A2, por outra porta: pousarAgora/retomar trocam a fase, a
// armação inteira sai do DOM com a dobra aberta junto, e ninguém avisa o dono.
function comDobraAberta(amb) {
  var recolhidas = [];
  amb.VIBE.produzirEtapas = { musica: {
    corpo: function () {
      var e = new Elemento("div"); e.className = "corpo-real-musica"; return e;
    },
    recolher: function () { recolhidas.push("musica"); }
  } };
  amb.recolhidas = recolhidas;
  return recolhidas;
}
function abrirDobraDaMusica(amb) {
  F(amb).marcar("ideia");
  botaoPorTexto(cardDe(amb.host, "Gerar ideia"), "música e batida").click();
  assert.equal(F(amb).dados().config, "musica", "a dobra está aberta e tocando");
}
test("item 3: o pouso manual de uma fila parada recolhe a dobra aberta", async function () {
  var amb = ambienteComLote({ plano: planoParadoComMaterial("cancelada") });
  var recolhidas = comDobraAberta(amb);
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  F(amb).iniciar();
  await tick();
  abrirDobraDaMusica(amb);            // a fila cancelada volta às caixas
  recolhidas.length = 0;

  botaoPorTexto(amb.host, "Importar resultado pronto").click();
  await tick(); await tick(); await tick();
  assert.deepEqual(recolhidas, ["musica"],
    "a armação saiu do DOM com o pouso: o assistente tem que ser avisado");
  assert.equal(F(amb).dados().config, "", "e a dobra não sobrevive à troca de fase");
  assert.equal(porClasse(amb.host, "corpo-real-musica").length, 0);
});

test("item 3b: retomar a fila também recolhe a dobra aberta", async function () {
  var amb = ambienteComLote({ plano: planoParadoComMaterial("cancelada") });
  var recolhidas = comDobraAberta(amb);
  amb.VIBE.ponte.corrente.retomar = function (ref) {
    amb.chamadas.retomadas.push(ref);
    var p = amb.disco[chaveRef(ref)];      // o maestro volta a rodar de verdade
    p.estado.fase = "movimento";
    p.heartbeat = new Date().toISOString();
    return Promise.resolve("ok");
  };
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  F(amb).iniciar();
  await tick();
  abrirDobraDaMusica(amb);
  recolhidas.length = 0;

  await F(amb).retomar();
  assert.equal(F(amb).dados().fase, "rodando");
  assert.deepEqual(recolhidas, ["musica"],
    "retomar volta pra tela «rodando»: o assistente sai do DOM e precisa do aviso");
  assert.equal(F(amb).dados().config, "");
});

test("item 3c: sem card na tela, nenhuma linha Manual reaparece no modo FILA",
  async function () {
    var amb = ambienteComLote({ plano: planoParadoComMaterial("cancelada") });
    comDobraAberta(amb);
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    abrirDobraDaMusica(amb);
    amb.VIBE.produzir.abrirEtapa("musica");
    assert.equal(porClasse(amb.host, "pz-etapa").length, 0,
      "o card é a única superfície mesmo antes do pouso");

    botaoPorTexto(amb.host, "Importar resultado pronto").click();
    await tick(); await tick(); await tick();
    assert.equal(F(amb).dados().config, "",
      "a dobra não sobrevive à troca de fase — o card espelhado saiu do DOM");
    assert.equal(porClasse(amb.host, "pz-etapa").length, 0,
      "o modo FILA nunca repõe a linha Manual depois que o card sai");
    assert.equal(porClasse(amb.host, "corpo-real-musica").length, 0,
      "sem card na fase terminal, o corpo não fica órfão no DOM");
  });

// ======================= item 6 — o cartão do pouso diz a verdade de CADA ramo
function cartaoDoPouso(host) {
  var becos = porClasse(host, "pzfila-beco"), i;
  for (i = 0; i < becos.length; i++) {
    if (texto(becos[i]).indexOf("Importar resultado pronto") >= 0) { return becos[i]; }
  }
  return new Elemento("div");
}
test("item 6: o cartão do pouso parado descreve o que REALMENTE vai entrar",
  async function () {
    // ramo A: decupagem no disco (XMLs) — a promessa da aba Takes vale
    var comXml = ambienteComLote({ plano: planoParadoComMaterial("cancelada") });
    comXml.VIBE.produzir.trocarModo("fila");
    pintar(comXml);
    F(comXml).iniciar();
    await tick();
    var cartaoA = limpo(cartaoDoPouso(comXml.host)).toLowerCase();
    assert.ok(cartaoA.indexOf("aba takes") >= 0, cartaoA);
    assert.equal(cartaoA.indexOf("cópia"), -1,
      "sem ideia pronta, o cartão não pode prometer cópia nenhuma: " + cartaoA);

    // ramo B: NADA de decupagem (cancelada no passo 1) — registrarDecupagens
    // sai cedo e a aba Takes não recebe nada. Prometer Takes aqui é mentira.
    var semXml = ambienteComLote({ plano: planoParadoComMaterial("cancelada",
      { saidas: { xmls: [] } }) });
    semXml.VIBE.produzir.trocarModo("fila");
    pintar(semXml);
    F(semXml).iniciar();
    await tick();
    var cartaoB = limpo(cartaoDoPouso(semXml.host)).toLowerCase();
    assert.ok(cartaoB.indexOf("importar resultado pronto") >= 0, "o cartão existe");
    assert.equal(cartaoB.indexOf("aba takes"), -1,
      "sem XML nenhum, nada aparece na Takes — a copy não pode prometer: " + cartaoB);

    // ramo C: a IDEIA chegou a ficar pronta antes do cancelamento — o clique
    // vai DUPLICAR a sequência e colar o corte inteiro. Isso precisa estar dito.
    var comIdeia = ambienteComLote({ plano: planoParadoComMaterial("cancelada", {
      aterrissagem: { estado: "concluida", ideia: "pendente" },
      saidas: { xmls: ["C:/ev/_decupar/DECUPADO_OURO.xml"],
        ideia: { ok: true, pasta: "C:/ev/_decupar/proj1", clipsPath: "C:/x_clips.json" } },
      ideia: { args: [], sequenceId: "seq-1", sequenceName: "CLIENTE PILULA 03", camadaId: "cam1" }
    }) });
    comIdeia.VIBE.produzir.trocarModo("fila");
    pintar(comIdeia);
    F(comIdeia).iniciar();
    await tick();
    var cartaoC = limpo(cartaoDoPouso(comIdeia.host)).toLowerCase();
    assert.ok(cartaoC.indexOf("cópia") >= 0,
      "o clique cria uma sequência nova: o cartão tem que dizer: " + cartaoC);
    assert.ok(cartaoC.indexOf("intacta") >= 0,
      "e garantir que a sequência do editor não é tocada: " + cartaoC);
  });

// ======================= item 7 — o botão do «pouso falhou» tem que pousar
test("item 7: em fila parada, o retry do cartão de falha importa DE VERDADE",
  async function () {
    var amb = ambienteComLote({ plano: planoParadoComMaterial("cancelada") });
    amb.VIBE.ponte.corrente.importarPasta = function (arquivos, bin) {
      amb.chamadas.importarPasta.push({ arquivos: arquivos, bin: bin });
      if (amb.chamadas.importarPasta.length === 1) {
        return Promise.reject(new Error("o projeto certo não estava aberto"));
      }
      return Promise.resolve({ importados: arquivos.length, jaEstavam: 0 });
    };
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    botaoPorTexto(amb.host, "Importar resultado pronto").click();
    await tick(); await tick(); await tick();
    assert.equal(F(amb).dados().pouso, "falhou", "o primeiro pouso falhou de propósito");
    assert.ok(limpo(amb.host).indexOf("Não consegui colocar o resultado no projeto") >= 0,
      limpo(amb.host));

    var b = botaoPorTexto(amb.host, "Tentar importar novamente");
    assert.ok(b, "o cartão de falha oferece o retry");
    b.click();
    await tick(); await tick(); await tick();
    assert.equal(amb.chamadas.importarPasta.length, 2,
      "o retry tem que TENTAR de novo — num plano que não é «concluida» ele era no-op");
    assert.ok(amb.chamadas.memorias.some(function (p) { return !!p.decupagens; }),
      "e agora a decupagem entra no projeto de verdade");
  });

// ============================================ WP1 — a qualidade escolhida chega ao plano
// Gravação de 25/08: «Compacto + 1/4» escolhidos na etapa Proxies, e o
// corrente.json gravado com preset.escala=adaptativa / codec=prores (fixtures
// gravação de referência). formDaFila()
// nunca transportava a escolha; largada.montarPlano caía no padrão.
test("Compacto + 1/4 escolhidos na etapa Proxies chegam ao preset do plano da Fila", function () {
  var amb = ambienteComLote({});
  amb.VIBE.produzirProxies = {
    dados: function () { return { codec: "h264", escala: "quarto", scan: { pares: [], sem_par: [] } }; },
    paresPara: function () { return []; }
  };
  verdes(amb, ["brutos"]);
  F(amb).marcar("proxies");
  var form = F(amb).formDaFila(amb.VIBE.produzir.dados(), false);
  assert.equal(form.codec, "h264");
  assert.equal(form.escala, "quarto");
  var plano = amb.VIBE.largada.montarPlano(form);
  assert.equal(plano.preset.codec, "h264");
  assert.equal(plano.preset.escala, "quarto");
});

test("sem o módulo de proxies carregado, a qualidade vem da memória do projeto", function () {
  var amb = ambienteComLote({ memoria: { devProduzir: true, camadas: [],
    produzir: { proxies: { codec: "h264", escala: "metade" } } } });
  delete amb.VIBE.produzirProxies;
  var form = F(amb).formDaFila(amb.VIBE.produzir.dados(), false);
  assert.equal(form.codec, "h264");
  assert.equal(form.escala, "metade");
});

test("sem escolha nenhuma, o plano fica no padrão honesto (adaptativa/prores) e não inventa", function () {
  var amb = ambienteComLote({});
  delete amb.VIBE.produzirProxies;
  var form = F(amb).formDaFila(amb.VIBE.produzir.dados(), false);
  var plano = amb.VIBE.largada.montarPlano(form);
  assert.equal(plano.preset.codec, "prores");
  assert.equal(plano.preset.escala, "adaptativa");
});

// ============================================ WP1 — a Fila corta nos markers do editor
// Gravação de 25/08: 21 markers na régua, «Nos meus markers» marcado, e a Fila
// mandou `--multibpm musica:c1` (filtrava as camadas de markers por construção).
function stubMontagemUI(amb, origem) {
  amb.VIBE.montagemUI = Object.assign({}, amb.VIBE.montagemUI || {}, {
    camadasDoAlvo: function (cams) { return (cams || []).slice(); },
    ehCamadaMarkers: function (cam) {
      return !!(cam && cam.tipoGrade === "markers" && (cam.cutTimes || []).length >= 2);
    },
    origemInicialDiretor: function () { return origem; }
  });
}
var CAMADAS_MISTAS = [
  { id: "mk1", tipoGrade: "markers", cutTimes: [1, 2, 3, 4], bpm: null },
  { id: "cam1", bpm: 120, tipo: "musica" }
];

test("origem = markers: a Fila manda --multibpm regiao com as camadas de markers e cpm 0", function () {
  var amb = ambienteComLote({ camadas: CAMADAS_MISTAS });
  stubMontagemUI(amb, "markers");
  verdes(amb, ["brutos", "proxies", "decup"]);
  F(amb).marcar("ideia");
  var form = F(amb).formDaFila(amb.VIBE.produzir.dados(), false);
  var args = form.ideia.args;
  assert.equal(args[args.indexOf("--multibpm") + 1], "regiao");
  assert.equal(args[args.indexOf("--camadas") + 1], "mk1");
  assert.equal(args[args.indexOf("--cpm") + 1], "0");
  assert.equal(form.ideia.camadaId, "mk1", "o pouso confere a camada de markers na régua (lerGridReal)");
});

test("origem = batida: a camada de markers fica fora e a grade da música manda", function () {
  var amb = ambienteComLote({ camadas: CAMADAS_MISTAS });
  stubMontagemUI(amb, "musica");
  verdes(amb, ["brutos", "proxies", "decup"]);
  F(amb).marcar("ideia");
  var args = F(amb).formDaFila(amb.VIBE.produzir.dados(), false).ideia.args;
  assert.equal(args[args.indexOf("--multibpm") + 1], "musica:cam1");
  assert.equal(args[args.indexOf("--camadas") + 1], "cam1");
});

// wp5g/G3+G5: a ordem vem do SNAPSHOT único do Diretor (o card de estilo), não
// mais só do booleano legado — e «cronologica» continua saindo com as duas
// flags, porque os planos congelados já entendem --cronologico.
test("cronológico escolhido no Estilo atravessa para a Fila", function () {
  var amb = ambienteComLote({});
  var original = amb.VIBE.produzirEstilo.escolhida;
  amb.VIBE.produzirEstilo.escolhida = function () {
    return Object.assign({}, original(), { cronologico: true, ordem: "cronologica" });
  };
  verdes(amb, ["brutos", "proxies", "decup"]);
  F(amb).marcar("ideia");
  var args = F(amb).formDaFila(amb.VIBE.produzir.dados(), false).ideia.args;
  assert.ok(args.indexOf("--cronologico") >= 0, args.join(" "));
  assert.equal(args[args.indexOf("--ordem") + 1], "cronologica", args.join(" "));
});


// ============================================ WP4 — depois da fila concluída
// Gravação de 25/08 (cenário P): «rearmar» limpava as etapas e IMPORTAR VÍDEOS
// continuava inativo — o lote anterior seguia sendo «o material» e o modo
// ficava fossilizado em «pasta». Agora são dois gestos honestos.
function planoDaFilaConcluido() {
  var p = loteConcluido();
  p.idLote = "lote-1-fila-77"; p.filaId = "producao-lote-1-fila-77";
  p.etapas = { backup: true, proxies: true, movimento: true, fala: false, resumo: false, ideia: false };
  return p;
}

test("«nova fila com outro material» dispensa o lote nos Brutos, zera a armação e reabre IMPORTAR VÍDEOS", async function () {
  var amb = ambienteComLote({ plano: planoDaFilaConcluido() });
  var dispensados = {}, chamadas = [];
  amb.VIBE.produzirBrutos = {
    dados: function () { return { origem: "", pasta: "", destino: "", plano: null, lista: [] }; },
    materialAtual: function () { return ""; },
    ehMaterialAtual: function () { return false; },
    formDoPlano: function () { return null; },
    trocarOrigem: function () { chamadas.push("trocarOrigem"); },
    dispensarLote: function (id) { dispensados[id] = true; chamadas.push("dispensar:" + id); },
    estaDispensado: function (id) { return !!dispensados[id]; }
  };
  amb.VIBE.produzirDecupagem = { dados: function () { return { plano: null, arquivosFala: [] }; } };
  F(amb).iniciar();
  await tick(); await tick();
  F(amb).marcar("resumo");
  F(amb).marcar("ideia");
  F(amb).armarOutraFila();
  var d = F(amb).dados();
  assert.deepEqual(chamadas, ["dispensar:lote-1-fila-77", "trocarOrigem"]);
  assert.deepEqual(d.marcadas, { backup: false, proxies: false, movimento: false, fala: false, resumo: false, ideia: false });
  assert.equal(F(amb).fonteDaIdeia().tipo, "fila_decupagem");
  assert.equal(d.lote, null);
  assert.equal(d.fase, "armando");
  var caixas = F(amb).caixas(amb.VIBE.produzir.dados());
  assert.equal(caixas[0].rot, "IMPORTAR VÍDEOS");
  assert.equal(caixas[0].desabilitada, false, "sem material, importar volta a funcionar");
  assert.equal(caixas[0].heranca, null, "nada herdado: é outro material");
  assert.ok(F(amb).faltasParaDisparar().some(function (f) { return f.indexOf("IMPORTAR VÍDEOS") >= 0; }),
    "a falta manda importar, sem apontar pra uma etapa 1 em leitura");
});

test("«fazer mais neste acervo» zera só a armação: o lote continua sendo o material e o feito é herdado", async function () {
  var amb = ambienteComLote({ plano: planoDaFilaConcluido() });
  // a herança é o retrato que cada etapa publicou na casca (decisão 10)
  verdes(amb, ["brutos", "proxies", "decup"]);
  F(amb).iniciar();
  await tick(); await tick();
  F(amb).marcar("resumo");
  F(amb).maisNesteAcervo();
  var d = F(amb).dados();
  assert.deepEqual(d.marcadas, { backup: false, proxies: false, movimento: false, fala: false, resumo: false, ideia: false });
  assert.equal(d.lote, null);
  assert.equal(d.fase, "armando");
  var caixas = F(amb).caixas(amb.VIBE.produzir.dados());
  var proxies = caixas.filter(function (c) { return c.k === "proxies"; })[0];
  assert.ok(proxies.heranca, "proxies do lote continuam herdados: " + JSON.stringify(proxies));
  // o lote NÃO foi dispensado: continua sendo o material — a fila não pede pra importar
  F(amb).marcar("ideia");
  assert.ok(!F(amb).faltasParaDisparar().some(function (f) { return f.indexOf("IMPORTAR VÍDEOS") >= 0; }),
    "o material continua: " + JSON.stringify(F(amb).faltasParaDisparar()));
});

test("o card da fila concluída oferece os dois gestos e não o «armar outra fila» ambíguo", function () {
  var amb = ambienteComLote({ plano: planoDaFilaConcluido() });
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  var txt = limpo(amb.host);
  assert.ok(txt.indexOf("fazer mais neste acervo") >= 0, txt);
  assert.ok(txt.indexOf("nova fila com outro material") >= 0, txt);
  assert.ok(txt.indexOf("armar outra fila") < 0, txt);
});

// ================================================================ WP4b — pouso do material vindo de uma bin
test("plano nascido de uma bin do Premiere pousa sem reimportar os originais: só proxies e XMLs",
  async function () {
    var amb = ambienteComLote({ plano: planoConcluidoComIdeia({
      bin: { nodeId: "bin-7", nome: "2", caminho: "2" } }) });
    F(amb).iniciar();
    await tick(); await tick(); await tick(); await tick();
    assert.equal(amb.chamadas.importarPasta.length, 0, "os originais já estão no projeto");
    assert.equal(amb.chamadas.importarXmls.length, 1, "a decupagem pousa como sempre");
    assert.equal(amb.chamadas.aterrissagens.length, 1);
  });

// ================================================================ WP4b — material sem cópia continua visível na Fila
test("pasta/bin como material: a caixa IMPORTAR VÍDEOS desabilitada ainda mostra o material e deixa trocar",
  async function () {
    var amb = ambienteComLote({ plano: loteConcluido({ modo: "pasta", origem: "C:/ev", destino: "C:/ev" }) });
    var chamadas = [];
    amb.VIBE.produzirEtapas = amb.VIBE.produzirEtapas || {};
    amb.VIBE.produzirEtapas.brutos = { corpo: function () {
      chamadas.push("corpo");
      var d = new Elemento("div"); d.className = "pzb"; d.textContent = "▸ a pasta C:/ev · trocar"; return d;
    }, iniciar: function () {}, parar: function () {} };
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    var caixas = F(amb).caixas(amb.VIBE.produzir.dados());
    assert.equal(caixas[0].desabilitada, true, "nada é copiado numa pasta");
    var ver = botaoPorTexto(amb.host, "ver / trocar o material");
    assert.ok(ver, "a caixa desabilitada oferece ver/trocar o material");
    ver.click();
    await tick();
    var txt = limpo(amb.host);
    assert.ok(txt.indexOf("Neste modo nada é copiado") >= 0, txt);
    assert.ok(txt.indexOf("a pasta C:/ev") >= 0, "o corpo REAL da etapa 1 aparece dentro da Fila: " + txt);
    assert.ok(chamadas.length >= 1);
    assert.ok(botaoPorTexto(amb.host, "fechar o material"));
  });

test("a fila disparada sobre uma bin do Premiere leva a identidade da bin no plano (o pouso depende dela)",
  async function () {
    var amb = ambienteComLote({ plano: loteConcluido({ modo: "pasta", origem: "C:/ev", destino: "C:/ev",
      bin: { nodeId: "bin-7", nome: "2", caminho: "2" } }) });
    verdes(amb, ["brutos", "proxies"]);
    F(amb).marcar("movimento");
    assert.equal(F(amb).faltasParaDisparar().length, 0, JSON.stringify(F(amb).faltasParaDisparar()));
    await F(amb).disparar();
    assert.equal(amb.chamadas.disparos.length, 1);
    var plano = JSON.parse(JSON.stringify(amb.chamadas.disparos[0]));
    assert.deepEqual(plano.bin, { nodeId: "bin-7", nome: "2", caminho: "2" });
    assert.equal(plano.modo, "pasta");
    assert.equal(plano.destino, "C:/ev");
  });

// ================================================================ WP4b-2 — fila sem lote
// Pedido do dono (log 20:43): «se eu selecionar faz, se eu não selecionar não
// faz… refazer resumos de acervos existentes». Resumo/ideia sobre um acervo
// existente (ou a seleção da timeline) não precisam de cartão, pasta ou bin.
function ambienteSemLote(extra) {
  var amb = ambiente(Object.assign({ memoria: { devProduzir: true,
    acervos: { ACU: "D:/acervos/ACU/DECUPADO_OURO_manifest.json" } } }, extra || {}));
  amb.VIBE.ajustes = amb.VIBE.ajustes || {};
  amb.VIBE.ajustes.lerChave = function () { return "sk-teste"; };
  return amb;
}

test("resumo sobre um acervo existente não precisa de lote: a fonte solta o movimento e o plano nasce na pasta do projeto",
  async function () {
    var amb = ambienteSemLote();
    F(amb).marcar("resumo");
    assert.equal(F(amb).dados().marcadas.movimento, true, "sem fonte, o resumo puxa o movimento como sempre");
    assert.ok(F(amb).faltasParaDisparar().some(function (f) { return f.indexOf("IMPORTAR VÍDEOS") >= 0; }));

    await F(amb).escolherFonteIdeia("acervo_existente", "ACU");
    assert.equal(F(amb).dados().marcadas.movimento, false, "com o acervo escolhido o movimento sai da armação");
    assert.ok(amb.chamadas.toasts.some(function (t) { return t.indexOf("sai da armação") >= 0; }));
    var faltas = F(amb).faltasParaDisparar();
    assert.equal(faltas.length, 0, JSON.stringify(faltas));

    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    var txt = limpo(amb.host);
    assert.ok(txt.indexOf("De onde vêm os vídeos da montagem?") >= 0, "a fonte escolhe-se na própria fila: " + txt);
    assert.ok(txt.indexOf("ACU") >= 0, txt);

    await F(amb).disparar();
    assert.equal(amb.chamadas.disparos.length, 1);
    var plano = JSON.parse(JSON.stringify(amb.chamadas.disparos[0]));
    assert.equal(plano.semLote, true);
    assert.equal(plano.modo, "pasta");
    assert.equal(plano.origem, "C:/proj", "o plano mora na pasta do projeto");
    assert.equal(plano.destino, "C:/proj");
    assert.equal(plano.nomeLote, "ACU", "o resumo é DO acervo escolhido (corrente: --acervo nomeLote)");
    assert.deepEqual(plano.selecao, []);
    assert.deepEqual(plano.etapas, { backup: false, proxies: false, movimento: false, fala: false, resumo: true, ideia: false });
  });

test("fila sem lote: acervo por escolher e seleção da timeline com resumo viram faltas leigas, não «traga material»",
  async function () {
    var amb = ambienteSemLote();
    F(amb).marcar("resumo");
    await F(amb).escolherFonteIdeia("acervo_existente", "");
    var faltas = F(amb).faltasParaDisparar();
    assert.ok(!faltas.some(function (f) { return f.indexOf("IMPORTAR VÍDEOS") >= 0; }), JSON.stringify(faltas));
    assert.ok(faltas.some(function (f) { return f.indexOf("qual acervo existente") >= 0; }), JSON.stringify(faltas));

    // wp5g: «Da seleção da timeline» não é mais fonte do card — pedir é no-op
    // e a fila continua cobrando o acervo que falta escolher.
    await F(amb).escolherFonteIdeia("selecao_timeline");
    faltas = F(amb).faltasParaDisparar();
    assert.ok(faltas.some(function (f) { return f.indexOf("qual acervo existente") >= 0; }), JSON.stringify(faltas));
    assert.equal(F(amb).dados().marcadas.movimento, false);
  });

// wp5g (aceite vivo 26/08 — pino alterado de propósito): o movimento PUXADO
// pela marca da ideia sai quando a fonte vira editorial, com ou sem material —
// era o que o toast «a decupagem de movimento sai da armação» já prometia, e
// era ele que deixava «fazer mais neste acervo» pedindo proxies e arquivos. O
// movimento marcado À MÃO continua intocado.
test("a fonte editorial solta o movimento que a marca da ideia puxou — mesmo com material na fila",
  async function () {
    var amb = ambienteComLote({ plano: loteConcluido({ modo: "pasta", origem: "C:/ev", destino: "C:/ev" }) });
    amb.mem.acervos = { ACU: "D:/acervos/ACU/DECUPADO_OURO_manifest.json" };
    F(amb).marcar("ideia");
    assert.equal(F(amb).dados().marcadas.movimento, true);
    await F(amb).escolherFonteIdeia("acervo_existente", "ACU");
    assert.equal(F(amb).dados().marcadas.movimento, false,
      "o movimento era da decupagem desta fila; a fonte agora é outro acervo");
    F(amb).marcar("movimento");
    await F(amb).escolherFonteIdeia("acervo_existente", "ACU");
    assert.equal(F(amb).dados().marcadas.movimento, true,
      "marcado à mão: só o editor desmarca");
  });

test("fila sem lote concluída pousa sem importar nada nem criar bin vazia",
  async function () {
    var amb = ambienteComLote({ plano: loteConcluido({ modo: "pasta", origem: "C:/proj", destino: "C:/proj",
      semLote: true, selecao: [], mapa: {}, nomeLote: "ACU", nomeBin: "ACU",
      etapas: { backup: false, proxies: false, movimento: false, fala: false, resumo: true, ideia: false },
      saidas: { xmls: [], resumo_evento: { ok: true, takes: 3 } } }) });
    F(amb).iniciar();
    await tick(); await tick(); await tick();
    assert.equal(amb.chamadas.importarPasta.length, 0, "nada a importar");
    assert.equal(amb.chamadas.importarXmls.length, 0);
  });

// ================================================================ WP4b-2 — material = acervo já decupado
test("material vindo de um acervo já decupado: a fonte da ideia é o próprio acervo, o movimento não é puxado e o plano leva o acervo",
  async function () {
    var amb = ambienteComLote({ plano: loteConcluido({ modo: "pasta", origem: "K:/ev", destino: "K:/ev", nomeLote: "ACU", nomeBin: "ACU",
      acervo: { nome: "ACU", manifesto: "D:/acervos/ACU/DECUPADO_OURO_manifest.json" } }) });
    amb.VIBE.produzirBrutos = { acervoDoMaterial: function () { return { nome: "ACU", takes: 3, manifesto: "" }; } };
    amb.VIBE.ajustes = amb.VIBE.ajustes || {};
    amb.VIBE.ajustes.lerChave = function () { return "sk-teste"; };
    verdes(amb, ["brutos", "proxies", "decup"]);
    assert.equal(F(amb).fonteDaIdeia().tipo, "acervo_existente");
    assert.equal(F(amb).fonteDaIdeia().acervo, "ACU");
    F(amb).marcar("resumo");
    assert.equal(F(amb).dados().marcadas.movimento, false, "a decupagem é herdada: nada a refazer");
    var faltas = F(amb).faltasParaDisparar();
    assert.equal(faltas.length, 0, JSON.stringify(faltas));
    // marcar movimento de propósito (redecupar) devolve a fonte «desta fila»; desmarcar volta ao acervo
    F(amb).marcar("movimento");
    assert.equal(F(amb).fonteDaIdeia().tipo, "fila_decupagem");
    F(amb).marcar("movimento");
    assert.equal(F(amb).fonteDaIdeia().tipo, "acervo_existente");
    await F(amb).disparar();
    var plano = JSON.parse(JSON.stringify(amb.chamadas.disparos[0]));
    assert.deepEqual(plano.acervo, { nome: "ACU", manifesto: "D:/acervos/ACU/DECUPADO_OURO_manifest.json" });
    assert.equal(plano.nomeLote, "ACU");
    assert.equal(plano.semLote, false, "há material (os originais do acervo): não é a fila sem lote");
    assert.equal(plano.etapas.movimento, false);
    assert.equal(plano.etapas.resumo, true);
  });

test("plano cujo material é um acervo já decupado pousa sem reimportar os originais (nada de bin vazia)",
  async function () {
    var amb = ambienteComLote({ plano: planoConcluidoComIdeia({
      acervo: { nome: "ACU", manifesto: "D:/acervos/ACU/DECUPADO_OURO_manifest.json" } }) });
    F(amb).iniciar();
    await tick(); await tick(); await tick(); await tick();
    assert.equal(amb.chamadas.importarPasta.length, 0, "os originais do acervo já estão no projeto");
    assert.equal(amb.chamadas.importarXmls.length, 1);
  });

// ================================================================ WP6 — preflight único
// Gravação de 25/08 (cenário G): pasta de destino → proxy → Narrativa →
// roteiro → backup → estilo, um por vez, sem botão que levasse ao campo.
test("preflight único: TODAS as pendências de uma vez, cada uma com o gesto que a resolve",
  async function () {
    var amb = ambienteComLote({ plano: loteConcluido({ modo: "pasta", origem: "C:/ev", destino: "C:/ev" }) });
    amb.VIBE.ajustes = amb.VIBE.ajustes || {};
    amb.VIBE.ajustes.lerChave = function () { return ""; };          // sem chave do resumo
    var abas = [];
    amb.VIBE.nav = { irAba: function (aba) { abas.push(String(aba)); } };
    verdes(amb, ["brutos", "proxies", "decup"]);
    F(amb).marcar("resumo");
    F(amb).marcar("ideia");
    var pend = F(amb).pendencias();
    var textos = pend.map(function (p) { return p.texto; });
    assert.ok(pend.length >= 2, "várias pendências de uma vez: " + JSON.stringify(textos));
    assert.ok(textos.some(function (t) { return t.indexOf("OPENROUTER_API_KEY") >= 0; }), JSON.stringify(textos));
    assert.ok(textos.some(function (t) { return t.indexOf("sequência") >= 0; }), JSON.stringify(textos));
    var tipos = pend.map(function (p) { return p.gesto.tipo; });
    assert.ok(tipos.indexOf("aba") >= 0, JSON.stringify(pend));
    // sem repetição entre a leitura da fila e a régua do motor (largada.validar)
    var vistos = {};
    textos.forEach(function (t) { assert.ok(!vistos[t], "repetida: " + t); vistos[t] = true; });

    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    var txt = limpo(amb.host);
    assert.ok(txt.indexOf("Faltam " + pend.length + " coisas antes de disparar:") >= 0, txt);
    assert.equal(porClasse(amb.host, "pzf-pend").length, pend.length, "uma linha por pendência");
    // o gesto de dobra abre a mini-config certa (a pendência da armação)
    F(amb).resolverPendencia({ texto: "x", gesto: { tipo: "config", k: "estilo", rotulo: "abrir estilo" } });
    assert.equal(F(amb).dados().config, "estilo");
    assert.equal(F(amb).dados().marcadas.ideia, true);
    pintar(amb);
    var abrirAjustes = botaoPorTexto(amb.host, "abrir Ajustes ›");
    assert.ok(abrirAjustes, "a chave do resumo mora em Ajustes");
    abrirAjustes.click();
    assert.deepEqual(abas, ["config"], "quem navega é a casca (produzir-ui.navegar), não a fila");
  });

test("preflight: material faltando vira «abrir IMPORTAR VÍDEOS» que abre a caixa; PROXY exigido vira «marcar PROXY»",
  function () {
    var amb = ambiente({});
    F(amb).marcar("movimento");
    var pend = F(amb).pendencias();
    assert.equal(pend.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(pend[0].gesto)), { tipo: "caixa", k: "backup", rotulo: "abrir IMPORTAR VÍDEOS" });
    F(amb).resolverPendencia(pend[0]);
    assert.equal(F(amb).dados().marcadas.backup, true, "a caixa abre marcada (é o corpo real da etapa 1)");

    var amb2 = ambienteComLote({ plano: loteConcluido({ modo: "pasta", origem: "C:/ev", destino: "C:/ev" }) });
    verdes(amb2, ["brutos"]);
    F(amb2).marcar("movimento");
    var p2 = F(amb2).pendencias();
    var proxy = p2.filter(function (p) { return p.gesto.k === "proxies"; })[0];
    assert.ok(proxy, JSON.stringify(p2));
    F(amb2).resolverPendencia(proxy);
    assert.equal(F(amb2).dados().marcadas.proxies, true);
    assert.equal(F(amb2).pendencias().length, 0, "resolvido: nada mais falta");
  });

// ================================================================ WP6 — armação persistida
// Gravação de 25/08 (cenário F): Ajustes → voltar perdia checkboxes/modos.
test("a armação (caixas, dobra, fonte) é intenção: grava na memória do projeto a cada gesto e volta idêntica no iniciar()",
  async function () {
    var amb = ambienteComLote({ plano: loteConcluido({ modo: "pasta", origem: "C:/ev", destino: "C:/ev" }) });
    amb.mem.acervos = { ACU: "D:/acervos/ACU/DECUPADO_OURO_manifest.json" };
    verdes(amb, ["brutos", "proxies", "decup"]);
    F(amb).marcar("resumo");
    F(amb).marcar("ideia");
    F(amb).abrirConfig("estilo");
    await F(amb).escolherFonteIdeia("acervo_existente", "ACU");
    var ultimo = amb.chamadas.memorias[amb.chamadas.memorias.length - 1];
    var arm = JSON.parse(JSON.stringify(ultimo.produzir.fila.armacao));
    assert.equal(arm.marcadas.resumo, true);
    assert.equal(arm.marcadas.ideia, true);
    assert.equal(arm.config, "estilo");
    assert.equal(arm.fonteIdeia.tipo, "acervo_existente");
    assert.equal(arm.fonteIdeia.acervo, "ACU");

    // a vista desmonta (parar) e volta (iniciar): a mesma memória, a mesma armação
    var amb2 = ambienteComLote({ plano: loteConcluido({ modo: "pasta", origem: "C:/ev", destino: "C:/ev" }),
      memoria: { devProduzir: true, camadas: [{ id: "cam1", bpm: 120, tipo: "musica" }],
        acervos: { ACU: "D:/acervos/ACU/DECUPADO_OURO_manifest.json" },
        produzir: { fila: { armacao: arm } } } });
    verdes(amb2, ["brutos", "proxies", "decup"]);
    F(amb2).iniciar();
    var d = F(amb2).dados();
    assert.equal(d.marcadas.resumo, true);
    assert.equal(d.marcadas.ideia, true);
    assert.equal(d.marcadas.backup, false);
    assert.equal(d.config, "estilo");
    assert.equal(F(amb2).fonteDaIdeia().acervo, "ACU");
  });

test("com a fila já concluída a armação gravada não volta por cima do resultado",
  async function () {
    var arm = { marcadas: { backup: false, proxies: false, movimento: true, fala: false, resumo: true, ideia: false },
      config: "", decupHost: "movimento", fonteIdeia: { tipo: "fila_decupagem" } };
    var amb = ambienteComLote({ plano: planoConcluidoComIdeia(),
      memoria: { devProduzir: true, camadas: [{ id: "cam1", bpm: 120, tipo: "musica" }],
        produzir: { fila: { armacao: arm } } } });
    F(amb).iniciar();
    await tick(); await tick();
    assert.equal(F(amb).dados().fase, "concluida");
    assert.equal(F(amb).dados().marcadas.resumo, false, "concluída: a armação antiga não reaparece");
  });

// ================================================================ WP6 — copy do pouso
test("o pouso conta os proxies que ESTA fila anexou, não os do projeto inteiro",
  async function () {
    var amb = ambienteComLote({ plano: planoConcluidoComIdeia({
      aterrissagem: { estado: "concluida", ideia: "concluida",
        resultado: { importados: 53, jaEstavam: 0, anexados: 2, comProxy: 747, xmls: 1, nomesXml: ["DECUPADO_OURO_02"], bin: "2" } } }) });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick();
    var lido = limpo(amb.host);
    assert.ok(lido.indexOf("53 arquivos na bin “2”") >= 0, lido);
    assert.ok(lido.indexOf("2 proxies anexados agora") >= 0, lido);
    assert.ok(lido.indexOf("com proxy vinculado") < 0, lido);
  });

test("«fazer mais neste acervo» sobrevive à vista desmontar: o rearme fica na memória e a armação nova volta",
  async function () {
    var amb = ambienteComLote({ plano: planoDaFilaConcluido() });
    F(amb).iniciar();
    await tick(); await tick();
    assert.equal(F(amb).dados().fase, "concluida");
    F(amb).maisNesteAcervo();
    F(amb).marcar("resumo");
    var patches = amb.chamadas.memorias.map(function (p) { return JSON.stringify(p); }).join(" | ");
    assert.ok(patches.indexOf('"rearmadoDe":"lote-1-fila-77"') >= 0, patches);
    var arm = amb.chamadas.memorias.filter(function (p) { return p.produzir && p.produzir.fila && p.produzir.fila.armacao; }).pop().produzir.fila.armacao;

    // a vista volta: mesma memória (rearme + armação), mesmo armário com o plano concluído
    var amb2 = ambienteComLote({ plano: planoDaFilaConcluido(),
      memoria: { devProduzir: true, camadas: [{ id: "cam1", bpm: 120, tipo: "musica" }],
        produzir: { fila: { rearmadoDe: "lote-1-fila-77", armacao: JSON.parse(JSON.stringify(arm)) } } } });
    F(amb2).iniciar();
    await tick(); await tick();
    assert.equal(F(amb2).dados().fase, "armando", "a rodada rearmada é histórico, não a fila da vez");
    assert.equal(F(amb2).dados().marcadas.resumo, true, "a armação nova voltou");
    var caixas = F(amb2).caixas(amb2.VIBE.produzir.dados());
    assert.ok(caixas[0].heranca || caixas[1].heranca || F(amb2).faltasParaDisparar().every(function (f) { return f.indexOf("IMPORTAR VÍDEOS") < 0; }),
      "o lote rearmado continua sendo o material");
  });

test("D33: remontagem não adota plano velho com ideia falhada por cima da armação lembrada",
  async function () {
    var velho = planoDaFilaConcluido();
    velho.estado = { fase: "ideia", erro: null, porArquivo: {} };
    velho.ideia = { estado: "falhou", erro: "Plano incompleto", args: ["x"],
      sequenceId: "seq-1", sequenceName: "CLIENTE PILULA 03" };
    velho.saidas.ideia = { erro: "Plano incompleto" };
    velho.heartbeat = "";
    var arm = { marcadas: { backup: false, proxies: false, movimento: false,
      fala: false, resumo: false, ideia: true }, config: "musica", decupHost: "",
      fonteIdeia: { tipo: "selecao_timeline", timelinePath: "C:/tmp/timeline.json",
        timelineTotal: 3, sequenceId: "seq-1", sequenceName: "CLIENTE PILULA 03" },
      movimentoAuto: false, semProxyAvisado: false,
      direcao: { completarCom: {}, repetir: false } };
    var amb = ambienteComLote({ plano: velho,
      memoria: { devProduzir: true, camadas: [{ id: "cam1", bpm: 120, tipo: "musica" }],
        produzir: { fila: { armando: true, armacao: arm } } } });
    materialDaSelecao(amb, 3);
    F(amb).iniciar();
    await tick();
    assert.equal(F(amb).dados().fase, "armando", "a armação do editor vence o plano velho falhado");
    assert.equal(F(amb).dados().marcadas.ideia, true, "Gerar ideia continua marcada");
    assert.equal(F(amb).dados().config, "musica", "a dobra aberta também sobrevive");
    var args = argsDaFila(amb);
    assert.equal(args[args.indexOf("--fonte") + 1], "selecao", args.join(" "));
    assert.equal(args.indexOf("--timeline"), -1,
      "o argv da Fila é host-free (F5b): o --timeline é reinjetado pela corrente");
  });


// ================================================================ wp7b · uma régua só (B2/B3)
// RC11 da gravação de 25/08: o cartão pintava «rotulo (feito/total)» e jogava
// fora o DETALHE — «copiando», «conferindo o backup», «gerando proxy» e
// «analisando fontes» nunca apareciam. O `atual` do pipeline vinha com o nome
// do ELO, e o cartão dizia «Decupando movimento · movimento (14/62)». Os bytes
// que a cópia já publicava (3,1 GB de 24 GB · 180 MB/s) não eram pintados por
// ninguém, e o rodapé ganhava um segundo contador («etapa 4/6») do dicionário
// fixo, que não sabe quantas etapas ESTA fila armou.
function planoComProgresso(fase, progresso, extra) {
  return planoRodando(fase, Object.assign({
    estado: { fase: fase, erro: null, porArquivo: {}, progresso: progresso }
  }, extra || {}));
}

test("wp7b/B2: a sub-linha diz o passe, o detalhe e a unidade — e os bytes do LOTE",
  async function () {
    var amb = ambienteComLote({ plano: planoComProgresso("copiar", {
      feitos: 12, total: 31, atual: "P1053888.MOV", detalhe: "copiando",
      passo: 1, passos: 2, bytesFeitos: 100, bytesTotal: 900, mbps: 180,
      percentual: 33, bytesFeitosLote: 3328599654, bytesTotalLote: 25769803776,
      etaSeg: 240, decorridoSeg: 95
    }, { modo: "cartao",
      etapas: { backup: true, proxies: true, movimento: true, fala: false,
        resumo: false, ideia: false } }) });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    var sub = porClasse(amb.host, "pzf-prog-sub").map(limpo).join(" | ");
    assert.equal(sub, "passe 1/2 · copiando · 12 de 31 arquivos", sub);
    var bytes = porClasse(amb.host, "pzf-prog-bytes").map(limpo).join(" | ");
    assert.equal(bytes, "3.1 GB de 24.0 GB · 180 MB/s", bytes);
    // uma régua só: com a sub-linha pintada, a 1ª linha não repete o número
    assert.equal(limpo(porClasse(amb.host, "pzf-prog-t")[0]),
      "Copiando e verificando · P1053888.MOV",
      "o «(12/31)» era o mesmo número dito duas vezes no mesmo cartão");
    var lido = limpo(amb.host);
    assert.ok(lido.indexOf("Copiando e verificando · P1053888.MOV") >= 0, lido);
    assert.equal(lido.indexOf("(12/31)"), -1, lido);
    assert.equal(lido.indexOf("~"), -1, "a copy do cartão continua SEM ETA");
    assert.equal(lido.indexOf("restantes"), -1, lido);
  });

test("wp7b/B2: no pipeline a sub-linha conta FONTES e o rótulo não repete o elo",
  async function () {
    var amb = ambienteComLote({ plano: planoComProgresso("movimento", {
      feitos: 4, total: 62, atual: "movimento", detalhe: "analisando fontes",
      decorridoSeg: 300
    }) });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    var sub = porClasse(amb.host, "pzf-prog-sub").map(limpo).join(" | ");
    assert.equal(sub, "analisando fontes · 4 de 62 fontes", sub);
    assert.equal(limpo(porClasse(amb.host, "pzf-prog-t")[0]), "Decupando movimento",
      "sem parênteses: a contagem é da sub-linha, com a unidade junto");
    var lido = limpo(amb.host);
    assert.equal(lido.indexOf("(4/62)"), -1, lido);
    assert.equal(lido.indexOf("movimento · movimento"), -1,
      "«Decupando movimento · movimento» era o elo se passando por arquivo: " + lido);
    assert.equal(porClasse(amb.host, "pzf-prog-bytes").length, 0,
      "sem bytes do lote não nasce linha de bytes");
  });

// wp7e/E2 reescreveu o TEXTO desta linha (pedido do dono de 26/08): a duração
// com segundos é o número que ele compara com o tempo de cada etapa.
test("wp7b/B2 + wp7e/E2: a linha do material no cabeçalho — e some sem a medida",
  async function () {
    function comMaterial(material) {
      return planoComProgresso("movimento",
        { feitos: 4, total: 62, atual: "", detalhe: "analisando fontes" },
        { saidas: material ? { material: material } : {} });
    }
    var amb = ambienteComLote({ plano: comMaterial({ arquivos: 31,
      bytes: 25769803776, duracaoSeg: 9600 }) });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    var linha = porClasse(amb.host, "pzf-material").map(limpo).join(" | ");
    assert.equal(linha, "31 vídeos · 2 h 40 min de material · 24.0 GB", linha);

    var velho = ambienteComLote({ plano: comMaterial(null) });
    velho.VIBE.produzir.trocarModo("fila");
    pintar(velho);
    F(velho).iniciar();
    await tick();
    assert.equal(porClasse(velho.host, "pzf-material").length, 0,
      "plano antigo não finge medida que não tem");
  });

test("wp7b/B3: o espelho manda o k/N da fila ARMADA e o relógio medido do brain",
  async function () {
    var amb = ambienteComLote({ plano: planoComProgresso("movimento", {
      feitos: 4, total: 62, atual: "", detalhe: "analisando fontes",
      decorridoSeg: 600
    }) });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    var ultima = amb.chamadas.fila.atualizar.pop();
    assert.equal(ultima.id, "producao-lote-1-fila-9");
    assert.equal(ultima.novo.etapa, "analisando fontes");
    assert.equal(ultima.novo.etapaIndice, 1, "movimento é a 1ª das 3 etapas armadas");
    assert.equal(ultima.novo.etapaTotal, 3);
    assert.equal(ultima.novo.etaSeg, 0, "movimento não tem ETA — e o zero APAGA a anterior");
    assert.equal(ultima.novo.decorridoSeg, 600);

    // a fase avança: o índice acompanha e o ETA medido da vez viaja junto
    amb.disco[chaveRef(refDe(planoRodando()))].estado = { fase: "resumo", erro: null,
      porArquivo: {}, progresso: { feitos: 1, total: 2, atual: "", detalhe: "",
        etaSeg: 90, decorridoSeg: 30 } };
    F(amb).sincronizar();
    await tick();
    var depois = amb.chamadas.fila.atualizar.pop();
    assert.equal(depois.novo.etapaIndice, 2);
    assert.equal(depois.novo.etapaTotal, 3);
    assert.equal(depois.novo.etaSeg, 90);
  });

test("wp7b/B2: sem detalhe não há sub-linha — e aí o «(k/N)» legado permanece",
  async function () {
    var amb = ambienteComLote({ plano: planoRodando("movimento") });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    assert.equal(porClasse(amb.host, "pzf-prog-sub").length, 0,
      "número solto sem substantivo não vira sub-linha");
    assert.equal(limpo(porClasse(amb.host, "pzf-prog-t")[0]),
      "Decupando movimento · A.mp4 (1/2)",
      "sem a sub-linha, a única contagem do cartão continua sendo esta");
  });

// ================================ WP7c — «concluída com pendência» + refazer elo
// Gravação de 25/08 (cenário J): o resumo falhou («resposta inválida») e a fila
// terminou verde — o erro era uma linha vermelha SEM botão, e o editor só
// descobria abrindo a aba Takes. Agora a pendência é camada por cima da fase
// (o maestro continua carimbando «concluida», pin do brain): título de aviso,
// UM só «falhou» na tela e o gesto que refaz SÓ aquele elo (retomada filtrada).
function contar(txt, trecho) {
  var n = 0, i = String(txt).indexOf(trecho);
  while (i >= 0) { n++; i = String(txt).indexOf(trecho, i + trecho.length); }
  return n;
}
function planoConcluidoComPendencia(pendencias, saidasExtra) {
  var saidas = {
    xmls: ["C:/ev/_decupar/DECUPADO_OURO.xml"],
    resumo_movimento: { takes: 12 },
    acervo_fresco: { ok: true, nome: "CARTÃO A" },
    resumo_evento: { ok: true, takes: 3 },
    ideia: { ok: true, pasta: "C:/ev/_decupar/proj1",
      xml: "C:/ev/_decupar/proj1/RASCUNHO_A.xml",
      clipsPath: "C:/ev/_decupar/proj1/RASCUNHO_A_clips.json" }
  };
  for (var k in (saidasExtra || {})) { saidas[k] = saidasExtra[k]; }
  return planoConcluidoComIdeia({
    saidas: saidas,
    estado: { fase: "concluida", erro: null, porArquivo: {}, pendencias: pendencias },
    // pouso já resolvido: o cartão desta prova é o da fila CONCLUÍDA
    aterrissagem: { estado: "concluida", ideia: "concluida",
      ideiaSeq: { id: "seq-b", nome: "DECUPA.VIDEO ▸ EDIÇÃO B" } }
  });
}

test("D34: ideia.estado falhou vira conclusão com pendência, oferece refazer e pode ser marcada de novo",
  async function () {
    var p = planoConcluidoComPendencia([], { ideia: { erro: "Plano incompleto" } });
    p.ideia.estado = "falhou";
    p.ideia.erro = "Plano incompleto";
    var amb = ambienteComLote({ plano: p });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick();
    var lido = limpo(amb.host);
    assert.ok(lido.indexOf("✓ fila concluída — com pendência") >= 0, lido);
    assert.ok(botaoPorTexto(amb.host, "refazer ideia"), "a falha oferece o gesto específico");
    F(amb).maisNesteAcervo();
    F(amb).marcar("ideia");
    assert.equal(F(amb).dados().marcadas.ideia, true, "a ideia que não pousou volta a ser marcável");
    assert.equal(F(amb).faltasParaDisparar().indexOf("Nada para fazer: tudo que você marcou já está pronto."), -1);
  });

test("wp7c: fila concluída COM pendência — título de aviso, um só «falhou» na tela " +
  "e «refazer resumo» que retoma SÓ o resumo (e re-registra o job)", async function () {
  var motivo = "a IA devolveu um texto fora do formato combinado";
  var amb = ambienteComLote({ plano: planoConcluidoComPendencia(
    [{ elo: "resumo", motivo: motivo }], { resumo_evento: { erro: motivo } }) });
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  F(amb).iniciar();
  await tick(); await tick();
  var lido = limpo(amb.host);

  assert.ok(lido.indexOf("✓ fila concluída — com pendência") >= 0, lido);
  assert.equal(porClasse(amb.host, "pzf-t-aviso").length, 1,
    "o título sai do verde cheio: com pendência ele é aviso");
  assert.equal(porClasse(amb.host, "pzfila-ok-caixa").length, 0,
    "e a caixa verde da conclusão limpa também sai");
  assert.equal(contar(lido, "falhou"), 1,
    "UM só «falhou» na tela — a linha do relatório dá lugar à da pendência: " + lido);
  var linhas = porClasse(amb.host, "pzf-pend-elo");
  assert.equal(linhas.length, 1, "uma linha por pendência");
  assert.ok(limpo(linhas[0]).indexOf("Resumo do evento: falhou — " + motivo) >= 0,
    limpo(linhas[0]));
  assert.ok(lido.indexOf("Movimento: concluído") >= 0,
    "o resto do relatório do motor continua inteiro");

  // os gestos de sempre continuam (a fila terminou de verdade)
  assert.ok(botaoPorTexto(amb.host, "fazer mais neste acervo"));
  assert.ok(botaoPorTexto(amb.host, "nova fila com outro material"));
  assert.ok(botaoPorTexto(amb.host, "📂 abrir a pasta do lote"));

  var antes = amb.chamadas.fila.registrar.length;
  var refazer = botaoPorTexto(amb.host, "refazer resumo");
  assert.ok(refazer && dentroDe(refazer, linhas[0]), "o botão mora na linha da pendência");
  refazer.click();
  await tick(); await tick();
  assert.equal(amb.chamadas.retomadas.length, 1, "refazer usa a porta retomar da corrente");
  assert.equal(chaveRef(amb.chamadas.retomadas[0]), chaveRef(refDe(F(amb).planoDaFila())));
  assert.deepEqual(JSON.parse(JSON.stringify(amb.chamadas.retomadasOpcoes[0])),
    { elos: ["resumo"] }, "a retomada é FILTRADA: só o elo pendente roda de novo");
  assert.equal(amb.chamadas.fila.registrar.length, antes + 1,
    "o job producao volta pro painel de filas (garantirJob)");
  assert.equal(amb.VIBE.produzir.dados().modo, "fila", "R13: nada navega");
});

test("wp7c: a pendência da IDEIA tem o gesto dela — e duas pendências dão duas linhas",
  async function () {
    var amb = ambienteComLote({ plano: planoConcluidoComPendencia(
      [{ elo: "resumo", motivo: "a IA não respondeu" },
       { elo: "ideia", motivo: "o diretor não achou takes suficientes" }],
      { resumo_evento: { erro: "a IA não respondeu" },
        ideia: { erro: "o diretor não achou takes suficientes" } }) });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick();
    var lido = limpo(amb.host);
    assert.equal(porClasse(amb.host, "pzf-pend-elo").length, 2, lido);
    assert.equal(contar(lido, "falhou"), 2, "um «falhou» por elo pendente, sem eco: " + lido);
    assert.ok(lido.indexOf("Ideia: falhou — o diretor não achou takes suficientes") >= 0, lido);
    botaoPorTexto(amb.host, "refazer ideia").click();
    await tick(); await tick();
    assert.deepEqual(JSON.parse(JSON.stringify(amb.chamadas.retomadasOpcoes[0])),
      { elos: ["ideia"] });
  });

test("wp7c: fila concluída SEM pendência não muda — verde cheio e nenhum «refazer»",
  async function () {
    var amb = ambienteComLote({ plano: planoConcluidoComPendencia([]) });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick();
    var lido = limpo(amb.host);
    assert.ok(lido.indexOf("✓ fila concluída") >= 0, lido);
    assert.ok(lido.indexOf("com pendência") < 0, lido);
    assert.equal(porClasse(amb.host, "pzf-t-aviso").length, 0);
    assert.equal(porClasse(amb.host, "pzfila-ok-caixa").length, 1);
    assert.equal(porClasse(amb.host, "pzf-pend-elo").length, 0);
    assert.equal(botaoPorTexto(amb.host, "refazer"), null);
    assert.ok(lido.indexOf("Resumo do evento: pronto") >= 0, "o relatório do motor intacto");
  });

test("wp7c: refazerElo só aceita resumo/ideia — qualquer outro elo é no-op",
  async function () {
    var amb = ambienteComLote({ plano: planoConcluidoComPendencia(
      [{ elo: "resumo", motivo: "a IA não respondeu" }],
      { resumo_evento: { erro: "a IA não respondeu" } }) });
    F(amb).iniciar();
    await tick(); await tick();
    var d = await F(amb).refazerElo("proxies");
    assert.equal(amb.chamadas.retomadas.length, 0,
      "backup/proxies/movimento NUNCA voltam por este botão");
    assert.equal(d.fase, "concluida", "e o no-op devolve o estado como está");
    await F(amb).refazerElo("");
    await F(amb).refazerElo("movimento");
    assert.equal(amb.chamadas.retomadas.length, 0);
  });

test("wp7c/C5: nenhuma retomada automática — a pendência espera o gesto do editor",
  async function () {
    var amb = ambienteComLote({ plano: planoConcluidoComPendencia(
      [{ elo: "resumo", motivo: "a IA não respondeu" }],
      { resumo_evento: { erro: "a IA não respondeu" } }) });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick(); await tick(); await tick();
    assert.equal(amb.chamadas.retomadas.length, 0, "resumo custa dinheiro: sem retry sozinho");
    assert.equal(amb.chamadas.disparos.length, 0);
  });

test("wp7c: clicar «refazer resumo» tira o cartão de pendência da tela — a fila volta " +
  "a rodar (fase «retomando», que o motor já sabe nomear)", async function () {
    var motivo = "a IA não respondeu";
    var amb = ambienteComLote({ plano: planoConcluidoComPendencia(
      [{ elo: "resumo", motivo: motivo }], { resumo_evento: { erro: motivo } }) });
    // o maestro de verdade: a ponte carimba «retomando» no plano antes do respawn
    amb.VIBE.ponte.corrente.retomar = function (ref, opcoes) {
      amb.chamadas.retomadas.push(ref);
      amb.chamadas.retomadasOpcoes.push(opcoes === undefined ? null : opcoes);
      var p = amb.disco[chaveRef(ref)];
      p.estado = { fase: "retomando", erro: null, porArquivo: {} };
      p.heartbeat = "";
      return Promise.resolve("ok");
    };
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick();
    botaoPorTexto(amb.host, "refazer resumo").click();
    await tick(); await tick();
    assert.equal(F(amb).dados().fase, "rodando",
      "sem heartbeat ainda, a carência do disparo segura a tela de rodando");
    assert.equal(porClasse(amb.host, "pzf-pend-elo").length, 0,
      "a pendência sai da tela: ela está sendo refeita agora");
    assert.ok(limpo(amb.host).indexOf("Retomando") >= 0, limpo(amb.host));
  });

// ============================================================== wp7e (dono)
// «antes elas mostravam cada arquivo que tava sendo decupado, analisado, etc,
// eu quero que volte a mostrar isso em uma lista na barra de progresso, e vai
// preenchendo»; «nem mostra a duração do material»; «é até legal dar um
// destaque pra essas infos de quanto tempo levou cada processo».
function planoWp7e(fase, progresso, extra) {
  return planoComProgresso(fase, progresso, Object.assign({
    modo: "cartao",
    selecao: ["E:/DCIM/A.MOV", "E:/DCIM/B.MOV", "E:/DCIM/C.MOV"],
    etapas: { backup: true, proxies: true, movimento: true, fala: false,
      resumo: false, ideia: false }
  }, extra || {}));
}
function linhasDeArquivo(host) {
  return porClasse(host, "pzf-arq").map(limpo);
}

test("wp7e/E1: a lista dos arquivos aparece na barra de progresso e vai preenchendo",
  async function () {
    var plano = planoWp7e("copiar", { feitos: 1, total: 3, atual: "B.MOV",
      detalhe: "copiando", passo: 1, passos: 2 });
    plano.estado.porArquivo = { "A.MOV": { copia: "ok" } };
    var amb = ambienteComLote({ plano: plano });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    assert.equal(linhasDeArquivo(amb.host).join(" | "),
      "✓ A.MOV · copiado | B.MOV · copiando… | C.MOV · esperando",
      linhasDeArquivo(amb.host).join(" | "));
    // o da vez fica destacado; o pronto ganha o tom de feito
    var vez = porClasse(amb.host, "pzf-arq-vez").map(limpo);
    assert.equal(vez.join(" | "), "B.MOV · copiando…", vez.join(" | "));
    assert.equal(porClasse(amb.host, "pzf-arq-ok").map(limpo).join(" | "),
      "✓ A.MOV · copiado");
    // e a lista mora DENTRO da área de progresso, nunca atrás de um botão
    assert.equal(porClasse(amb.host, "pzf-arqs").length, 1);
    assert.equal(botaoPorTexto(amb.host, "ver os arquivos"), null,
      "a lista nunca fica escondida atrás de um botão");
  });

test("wp7e/E1: erro e pulado têm tom próprio na lista", async function () {
  var plano = planoWp7e("proxies", { feitos: 3, total: 3, atual: "", detalhe: "" });
  plano.estado.porArquivo = {
    "A.MOV": { copia: "ok", proxy: "ok" },
    "B.MOV": { copia: "ok", proxy: "falha" },
    "C.MOV": { copia: "ok", proxy: "dispensado_fala" }
  };
  var amb = ambienteComLote({ plano: plano });
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  F(amb).iniciar();
  await tick();
  assert.equal(linhasDeArquivo(amb.host).join(" | "),
    "✓ A.MOV · proxy gerado | B.MOV · erro: não consegui gerar o proxy | " +
    "C.MOV · pulado: só fala", linhasDeArquivo(amb.host).join(" | "));
  assert.equal(porClasse(amb.host, "pzf-arq-erro").length, 1);
  assert.equal(porClasse(amb.host, "pzf-arq-pulado").length, 1);
});

test("wp7e/E1: com mais de 12 arquivos a lista rola e o da vez fica visível",
  async function () {
    function comN(n) {
      var sel = [], i;
      for (i = 0; i < n; i++) { sel.push("E:/DCIM/P" + (100 + i) + ".MOV"); }
      return planoWp7e("copiar", { feitos: 2, total: n, atual: "P102.MOV",
        detalhe: "copiando" }, { selecao: sel });
    }
    var doze = ambienteComLote({ plano: comN(12) });
    doze.VIBE.produzir.trocarModo("fila");
    pintar(doze);
    F(doze).iniciar();
    await tick();
    assert.equal(linhasDeArquivo(doze.host).length, 12);
    assert.equal(porClasse(doze.host, "pzf-arqs-rola").length, 0,
      "12 cabem: sem rolagem");

    var muitos = ambienteComLote({ plano: comN(31) });
    muitos.VIBE.produzir.trocarModo("fila");
    pintar(muitos);
    F(muitos).iniciar();
    await tick();
    assert.equal(linhasDeArquivo(muitos.host).length, 31,
      "a lista inteira existe — quem rola é a caixa");
    assert.equal(porClasse(muitos.host, "pzf-arqs-rola").length, 1);
    var vez = porClasse(muitos.host, "pzf-arq-vez");
    assert.equal(vez.length, 1, "um só arquivo em voo");
    assert.ok(limpo(vez[0]).indexOf("P102.MOV") >= 0, "o da vez é o destacado");
  });

test("wp7e/E1: fila terminada não tem lista de arquivos — quem fala é o relatório",
  async function () {
    var amb = ambienteComLote({ plano: loteConcluido({
      estado: { fase: "concluida", erro: null,
        porArquivo: { "A.mp4": { copia: "ok" } } } }) });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick();
    assert.equal(porClasse(amb.host, "pzf-arqs").length, 0);
  });

test("wp7e/E2: a duração do material entra em destaque no cabeçalho",
  async function () {
    var plano = planoWp7e("movimento", { feitos: 4, total: 62, atual: "",
      detalhe: "analisando fontes" });
    plano.saidas = { material: { arquivos: 31, bytes: 25769803776, duracaoSeg: 1011 } };
    var amb = ambienteComLote({ plano: plano });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    assert.equal(porClasse(amb.host, "pzf-material").map(limpo).join(" | "),
      "31 vídeos · 16 min 51 s de material · 24.0 GB");
  });

test("wp7e/E3: a faixa «Tempo por etapa» junta o que levou e compara com o material",
  async function () {
    var plano = planoWp7e("movimento", { feitos: 4, total: 62, atual: "",
      detalhe: "analisando fontes" }, {
      iniciadoEm: isoLocal(9, 0),
      tempos: {
        copiar: { inicio: isoLocal(9, 0), fim: isoLocal(9, 16) },
        manifesto: { inicio: isoLocal(9, 16), fim: isoLocal(9, 16) },
        proxies: { inicio: isoLocal(9, 16), fim: isoLocal(9, 27) },
        movimento: { inicio: isoLocal(9, 27) }
      }
    });
    plano.saidas = { material: { arquivos: 31, bytes: 25769803776, duracaoSeg: 1011 } };
    // a comparação soma só o que o elo tocou: o proxy CONVERTIDO
    plano.estado.porArquivo = { "A.MOV": { duracaoSeg: 1011, proxy: "ok" } };
    var amb = ambienteComLote({ plano: plano });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    var faixa = porClasse(amb.host, "pzf-faixa")[0];
    assert.ok(faixa, "a faixa existe: " + limpo(amb.host));
    assert.ok(limpo(faixa).indexOf("⏱ Tempo por etapa") >= 0, limpo(faixa));
    assert.ok(limpo(faixa).indexOf("✓ backup · levou 16 min") >= 0, limpo(faixa));
    assert.ok(limpo(faixa).indexOf("✓ proxies · levou 11 min") >= 0, limpo(faixa));
    var comp = porClasse(amb.host, "pzf-faixa-c").map(limpo);
    assert.equal(comp.join(" | "),
      "proxies: 16 min 51 s de material convertidos em 11 min " +
      "(1,5× mais rápido que o tempo real)", comp.join(" | "));
    // a etapa em curso segue sem número, e nada de ETA
    assert.equal(limpo(amb.host).indexOf("~"), -1);
  });

test("wp7e/E3: sem a duração por arquivo a faixa existe, mas sem comparação",
  async function () {
    var plano = planoWp7e("movimento", { feitos: 4, total: 62, atual: "",
      detalhe: "analisando fontes" }, {
      iniciadoEm: isoLocal(9, 0),
      tempos: {
        copiar: { inicio: isoLocal(9, 0), fim: isoLocal(9, 16) },
        manifesto: { inicio: isoLocal(9, 16), fim: isoLocal(9, 16) },
        proxies: { inicio: isoLocal(9, 16), fim: isoLocal(9, 27) },
        movimento: { inicio: isoLocal(9, 27) }
      }
    });
    var amb = ambienteComLote({ plano: plano });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    assert.equal(porClasse(amb.host, "pzf-faixa").length, 1);
    assert.equal(porClasse(amb.host, "pzf-faixa-c").length, 0,
      "um número só não vira comparação");
  });

test("wp7e/E3: no relatório final, etapa mais lenta que o material diz quantas vezes",
  async function () {
    var pousado = planoConcluidoComIdeia({
      aterrissagem: { estado: "concluida", ideia: "concluida",
        ideiaSeq: { id: "seq-b", nome: "DECUPA.VIDEO ▸ EDIÇÃO B" } },
      iniciadoEm: isoLocal(9, 0),
      tempos: {
        movimento: { inicio: isoLocal(9, 0), fim: isoLocal(9, 24) },
        fala: { inicio: isoLocal(9, 24), fim: isoLocal(9, 24) }
      }
    });
    pousado.saidas.material = { arquivos: 31, duracaoSeg: 1011 };
    pousado.estado.porArquivo = { "A.mp4": { duracaoSeg: 1011, movimento: "ritmo_ok" } };
    var amb = ambienteComLote({ plano: pousado });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick(); await tick();
    var comp = porClasse(amb.host, "pzf-faixa-c").map(limpo);
    assert.equal(comp.join(" | "),
      "decupagem: 16 min 51 s de material analisados em 24 min " +
      "(1,4× mais lento que o tempo real)", comp.join(" | "));
    assert.ok(limpo(porClasse(amb.host, "pzf-faixa")[0]).indexOf("⏱ Tempo por etapa") >= 0);
  });

test("wp7e/E3: numa retomada, o carimbo do elo que vai REFAZER não vira comparação",
  async function () {
    // o movimento da rodada anterior durou 1 s (foi cancelado); a fila voltou
    // e está nos proxies. Dizer «analisados em 1 s» agora seria mentira.
    var plano = planoWp7e("proxies", { feitos: 1, total: 3, atual: "B.MOV",
      detalhe: "gerando proxy" }, {
      iniciadoEm: isoLocal(9, 0),
      tempos: {
        copiar: { inicio: isoLocal(9, 0), fim: isoLocal(9, 16) },
        manifesto: { inicio: isoLocal(9, 16), fim: isoLocal(9, 16) },
        movimento: { inicio: isoLocal(9, 16), fim: isoLocal(9, 16) }
      }
    });
    plano.saidas = { material: { arquivos: 3, duracaoSeg: 1011 } };
    // com duração por arquivo E carimbo velho: quem segura é o filtro do elo
    plano.estado.porArquivo = { "A.MOV": { duracaoSeg: 1011, movimento: "ritmo_ok" } };
    var amb = ambienteComLote({ plano: plano });
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    F(amb).iniciar();
    await tick();
    var comp = porClasse(amb.host, "pzf-faixa-c").map(limpo);
    assert.equal(comp.length, 0, comp.join(" | "));
    assert.ok(limpo(amb.host).indexOf("✓ backup · levou 16 min") >= 0,
      "o que JÁ fechou nesta rodada continua dito");
  });


// ================================================ WP5g — a Direção da Fila
// «só ouro» com completar opcional (G1), vãos vazios que não ficam verdes (G2),
// «A minha» quando a fonte é a seleção (G3) e repetição só com consentimento
// (G4). A ordem vem do snapshot único do Diretor; o resto é intenção da fila.
function estiloCapturado(amb) {
  var vistos = [];
  amb.VIBE.produzirEtapas = amb.VIBE.produzirEtapas || {};
  amb.VIBE.produzirEtapas.estilo = {
    corpo: function (sit, st, opts) {
      vistos.push(opts || null);
      var e = new Elemento("div");
      e.textContent = "corpo real do estilo";
      return e;
    }
  };
  return vistos;
}
function abrirDirecao(amb) {
  F(amb).marcar("ideia");
  pintar(amb);
  return amb.host;
}
function botaoDaPilha(host, rot) {
  return porClasse(host, "pzf-pilha").filter(function (b) {
    return texto(b).indexOf(rot) >= 0;
  })[0] || null;
}
function argsDaFila(amb) {
  return F(amb).formDaFila(amb.VIBE.produzir.dados(), false).ideia.args;
}

test("wp5g/G1: o bloco Direção nasce com as três reservas apagadas e sem repetição",
  function () {
    var amb = ambienteComLote({});
    verdes(amb, ["brutos", "proxies", "decup"]);
    var host = abrirDirecao(amb);
    var t = limpo(host);
    assert.ok(t.indexOf("Direção — de onde vêm os takes") >= 0, t);
    assert.ok(t.indexOf("só os takes ✦ Ouro entram na montagem.") >= 0, t);
    assert.ok(t.indexOf("Se faltar take de ouro, completar com:") >= 0, t);
    ["Dúvida", "Variação", "Descartados"].forEach(function (rot) {
      var b = botaoDaPilha(host, rot);
      assert.ok(b, "faltou a caixa " + rot);
      assert.equal(b.getAttribute("aria-pressed"), "false",
        rot + " nasce desligada — nada entra por conta própria");
    });
    var rep = botaoPorTexto(host, "pode repetir take quando faltar");
    assert.ok(rep && rep.getAttribute("aria-pressed") === "false", limpo(host));
  });

test("wp5g/G1: o argv da fila leva --pilhas ouro e só ganha --completar-com com o clique",
  function () {
    var amb = ambienteComLote({});
    verdes(amb, ["brutos", "proxies", "decup"]);
    var host = abrirDirecao(amb);
    var args = argsDaFila(amb);
    assert.equal(args[args.indexOf("--pilhas") + 1], "ouro", args.join(" "));
    assert.equal(args.indexOf("--completar-com"), -1, "nada entra sem o editor marcar");
    botaoDaPilha(host, "Dúvida").click();
    botaoDaPilha(host, "Variação").click();
    args = argsDaFila(amb);
    assert.equal(args[args.indexOf("--completar-com") + 1], "duvida,variacao", args.join(" "));
    assert.equal(args[args.indexOf("--pilhas") + 1], "ouro", "«só ouro» continua sendo o elenco");
  });

test("wp5g/G4: repetir take só entra no argv com o consentimento marcado", function () {
  var amb = ambienteComLote({});
  verdes(amb, ["brutos", "proxies", "decup"]);
  var host = abrirDirecao(amb);
  assert.equal(argsDaFila(amb).indexOf("--repetir"), -1);
  botaoPorTexto(host, "pode repetir take quando faltar").click();
  var args = argsDaFila(amb);
  assert.equal(args[args.indexOf("--repetir") + 1], "1", args.join(" "));
});

// wp5g (decisão do dono 26/08): quem acende «A minha» é a ORIGEM DO MATERIAL
// («Usar seleção da timeline» em IMPORTAR VÍDEOS) — só aí existe uma ordem do
// editor para respeitar. A fonte da ideia deixou de ser o gatilho.
function materialDaSelecao(amb, total) {
  amb.VIBE.produzirBrutos = Object.assign({}, amb.VIBE.produzirBrutos || {}, {
    dados: function () { return {}; },
    selecaoTimeline: function () {
      return { ativa: true, total: total || 3, caminho: "C:/tmp/timeline-fila.json",
        sequenceId: "seq-1", sequenceName: "DECUPADO_OURO_05", clipes: [] };
    }
  });
}
test("D35: seleção envia os acervos existentes ao preflight e o repetido abre IMPORTAR VÍDEOS",
  function () {
    var nome = "DECUPADO_OURO_05 · seleção";
    var amb = ambienteComLote({
      plano: loteConcluido({ nomeLote: nome, nomeBin: nome }),
      memoria: { devProduzir: true, acervos: {
        "DECUPADO_OURO_05 · seleção": "C:/antigo/manifest.json",
        "Outro acervo": "C:/outro/manifest.json"
      } }
    });
    materialDaSelecao(amb, 3);
    verdes(amb, ["brutos", "proxies"]);
    F(amb).marcar("movimento");
    var form = F(amb).formDaFila(amb.VIBE.produzir.dados(), false);
    assert.deepEqual(JSON.parse(JSON.stringify(form.nomesEmUso)),
      ["DECUPADO_OURO_05 · seleção", "Outro acervo"]);
    var frase = "Já existe um acervo chamado «" + nome + "». Dê outro nome — ou deixe a sugestão.";
    assert.ok(F(amb).faltasParaDisparar().indexOf(frase) >= 0,
      JSON.stringify(F(amb).faltasParaDisparar()));
    var falta = F(amb).pendencias().filter(function (p) { return p.texto === frase; })[0];
    assert.deepEqual(JSON.parse(JSON.stringify(falta.gesto)),
      { tipo: "caixa", k: "backup", rotulo: "abrir IMPORTAR VÍDEOS" });
  });
test("D27: a seleção conta os clipes da timeline e os cards prometem só esses trechos", function () {
  var amb = ambienteComLote({});
  verdes(amb, ["brutos", "proxies"]);
  amb.VIBE.produzirBrutos = Object.assign({}, amb.VIBE.produzirBrutos || {}, {
    dados: function () { return {}; },
    selecaoTimeline: function () {
      return { ativa: true, total: 3, caminho: "C:/tmp/timeline-fila.json",
        sequenceId: "seq-1", sequenceName: "DECUPADO_OURO_05",
        clipes: [{ dur: 30 }, { dur: 45 }, { dur: 15 }] };
    }
  });
  F(amb).marcar("movimento");
  F(amb).marcar("fala");
  var form = F(amb).formDaFila(amb.VIBE.produzir.dados(), false);
  assert.equal(form.selecionados, 3, "conta ocorrências da timeline, não arquivos únicos");
  assert.equal(form.fonte.tipo, "selecao_timeline");
  assert.equal(form.fonte.timelinePath, "C:/tmp/timeline-fila.json");
  assert.equal(amb.VIBE.largada.validar(form).indexOf("Selecione ao menos um arquivo."), -1);
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  var movimento = cardDe(amb.host, "Decupar movimento");
  var fala = cardDe(amb.host, "Decupar fala");
  assert.ok(limpo(movimento).indexOf("só os trechos selecionados (3 clipes · 1,5 min)") >= 0,
    limpo(movimento));
  assert.ok(limpo(fala).indexOf("só os trechos selecionados (3 clipes · 1,5 min)") >= 0,
    limpo(fala));
});
test("wp5g/G3: com o material «Usar seleção da timeline» o card de estilo liga «A minha» e o argv leva --ordem minha",
  async function () {
    var amb = ambienteComLote({ estilo: { ligado: true, receita: "cliente_pilula",
      ousadia: 0.5, ordem: "minha" } });
    verdes(amb, ["brutos", "proxies", "decup"]);
    var vistos = estiloCapturado(amb);
    materialDaSelecao(amb, 3);
    F(amb).marcar("ideia");
    F(amb).abrirConfig("estilo");
    pintar(amb);
    assert.ok(vistos.length, "o card de estilo continua sendo hospedado pela fila");
    assert.equal(vistos[vistos.length - 1].fonteSelecao, true,
      "o host diz de onde vêm os vídeos — quem desenha os três botões é o card");
    var args = argsDaFila(amb);
    assert.equal(args[args.indexOf("--ordem") + 1], "minha", args.join(" "));
    assert.equal(args[args.indexOf("--pilhas") + 1], "ouro");
    var fonte = F(amb).fonteDaIdeia();
    assert.equal(fonte.tipo, "selecao_timeline", "o Diretor recebe a foto da timeline");
    assert.equal(fonte.timelinePath, "C:/tmp/timeline-fila.json");
  });

test("wp5g/G3: fora da seleção «A minha» fica apagada e o argv não mente", function () {
  var amb = ambienteComLote({ estilo: { ligado: true, receita: "cliente_pilula",
    ousadia: 0.5, ordem: "minha" } });
  verdes(amb, ["brutos", "proxies", "decup"]);
  var vistos = estiloCapturado(amb);
  F(amb).marcar("ideia");
  F(amb).abrirConfig("estilo");
  pintar(amb);
  assert.equal(vistos[vistos.length - 1].fonteSelecao, false);
  assert.equal(argsDaFila(amb).indexOf("--ordem"), -1,
    "a fonte é a decupagem da fila: «a minha» não existe aqui, nem no argv");
});

test("wp5g/G5: a intenção da Direção volta idêntica depois de Ajustes (WP6)", function () {
  var amb = ambienteComLote({});
  verdes(amb, ["brutos", "proxies", "decup"]);
  var host = abrirDirecao(amb);
  botaoDaPilha(host, "Descartados").click();
  botaoPorTexto(host, "pode repetir take quando faltar").click();
  var gravado = amb.chamadas.memorias.filter(function (m) {
    return m && m.produzir && m.produzir.fila && m.produzir.fila.armacao;
  }).pop();
  assert.ok(gravado, "a armação é gravada na memória do projeto");
  assert.deepEqual(JSON.parse(JSON.stringify(gravado.produzir.fila.armacao.direcao)),
    { completarCom: { descartado: true }, repetir: true });
  amb.mem = { devProduzir: true, camadas: [{ id: "cam1", bpm: 120, tipo: "musica" }],
    produzir: { fila: { armacao: gravado.produzir.fila.armacao } } };
  F(amb).parar();
  F(amb).iniciar();
  var args = argsDaFila(amb);
  assert.equal(args[args.indexOf("--completar-com") + 1], "descartado", args.join(" "));
  assert.equal(args[args.indexOf("--repetir") + 1], "1");
});

function planoComBalanco(vazios, sobra) {
  var p = planoRodando("concluida", { heartbeat: "" });
  p.etapas = { backup: true, proxies: true, movimento: true, fala: false,
    resumo: false, ideia: true };
  p.ideia = { args: ["C:/ev/_decupar/proj1/vibe_projeto.json", "C:/ev/_decupar/proj1",
    "--modo", "batida", "--pilhas", "ouro"], sequenceId: "seq-1",
    sequenceName: "CLIENTE PILULA 03", nomeNovo: "", camadaId: "cam1" };
  p.saidas = { xmls: [], ideia: { ok: true, xml: "C:/ev/RASCUNHO_A.xml",
    resumo: { modo: "batida", opcoes: [{ opcao: "A", balanco: {
      ordem: arguments.length > 2 ? arguments[2] : "ia",
      fonte: { tipo: "memoria", pilhas: ["ouro"] },
      elenco: 18, usados: 18 - vazios.length, sobra: sobra || 0,
      vaos_total: 18, vaos_vazios: vazios.slice() } }] } } };
  p.estado = { fase: "concluida", erro: null, porArquivo: {},
    pendencias: vazios.length ? [{ elo: "ideia", tipo: "vaos", vaos: vazios.length,
      motivo: "ideia com " + vazios.length + " vãos vazios" }] : [] };
  p.aterrissagem = { estado: "concluida" };
  return p;
}
async function filaConcluida(plano) {
  var amb = ambienteComLote({ plano: plano });
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  F(amb).iniciar();
  await tick(); await tick();
  return amb;
}

test("wp5g/G2: fila com vãos vazios não fica verde — anuncia e oferece completar",
  async function () {
    var amb = await filaConcluida(planoComBalanco([16, 17, 18]));
    var t = limpo(amb.host);
    assert.ok(t.indexOf("✓ fila concluída — com pendência") >= 0, t);
    assert.ok(t.indexOf("faltaram 3 vãos (nº 16, 17, 18)") >= 0, t);
    assert.ok(t.indexOf("nada foi inventado") >= 0, t);
    var completar = botaoPorTexto(amb.host, "completar e refazer a ideia");
    assert.ok(completar && completar.disabled === true,
      "sem marcar de onde, o botão espera — nunca escolhe por conta própria");
    ["Dúvida", "Variação", "Descartados"].forEach(function (rot) {
      assert.ok(botaoDaPilha(amb.host, rot), "faltou a caixa " + rot + " no cartão");
    });
  });

test("wp5g/G2: «completar e refazer a ideia» refaz SÓ a ideia, com a reserva marcada",
  async function () {
    var amb = await filaConcluida(planoComBalanco([16, 17, 18]));
    botaoDaPilha(amb.host, "Dúvida").click();
    pintar(amb);
    var completar = botaoPorTexto(amb.host, "completar e refazer a ideia");
    assert.equal(completar.disabled, false);
    completar.click();
    await tick(); await tick();
    assert.equal(amb.chamadas.disparos.length, 1, "um disparo só");
    var novo = amb.chamadas.disparos[0];
    assert.deepEqual(JSON.parse(JSON.stringify(novo.retomada)), { elos: ["ideia"] });
    assert.equal(novo.estado.fase, "retomando");
    var args = novo.ideia.args;
    assert.equal(args[args.indexOf("--completar-com") + 1], "duvida", args.join(" "));
    assert.equal(args[args.indexOf("--pilhas") + 1], "ouro");
  });

test("wp5g/G2: sobra sem vão vazio é dita, mas a fila continua verde",
  async function () {
    var amb = await filaConcluida(planoComBalanco([], 28));
    var t = limpo(amb.host);
    assert.ok(t.indexOf("✓ fila concluída") >= 0 && t.indexOf("com pendência") < 0, t);
    assert.ok(t.indexOf("sobraram 28 takes fora dos cortes") >= 0, t);
    assert.equal(botaoPorTexto(amb.host, "completar e refazer a ideia"), null,
      "nenhum vão ficou aberto — completar aqui não conserta nada");
  });

test("wp5g/G2: sobra com «a minha ordem» ganha «resumir para caber nos cortes»",
  async function () {
    var amb = await filaConcluida(planoComBalanco([], 12, "minha"));
    var t = limpo(amb.host);
    assert.ok(t.indexOf("sobraram 12 takes fora dos cortes") >= 0, t);
    var resumir = botaoPorTexto(amb.host, "resumir para caber nos cortes");
    assert.ok(resumir, "o gesto da sobra na minha ordem: o Diretor cabe no que existe");
    assert.ok(t.indexOf("mantendo a sua ordem") >= 0, t);
    resumir.click();
    await tick(); await tick();
    assert.equal(amb.chamadas.disparos.length, 1);
    var novo = amb.chamadas.disparos[0];
    assert.deepEqual(JSON.parse(JSON.stringify(novo.retomada)), { elos: ["ideia"] });
    assert.equal(novo.ideia.args[novo.ideia.args.indexOf("--resumir") + 1], "1",
      novo.ideia.args.join(" "));
  });

test("wp5g/G2: sobra fora da «minha ordem» não oferece resumir (a curadoria já escolheu)",
  async function () {
    var amb = await filaConcluida(planoComBalanco([], 12));
    assert.equal(botaoPorTexto(amb.host, "resumir para caber nos cortes"), null,
      limpo(amb.host));
  });

test("wp5g/G5: o relatório da fila mostra o que o Diretor recebeu",
  async function () {
    var amb = await filaConcluida(planoComBalanco([], 0));
    assert.ok(limpo(amb.host).indexOf(
      "Diretor: só ouro · sem completar · ordem: a IA decide · repetir: não") >= 0,
      limpo(amb.host));
  });


// ---- WP5g (aceite vivo 26/08): a ideia que NÃO saiu porque nenhum vão pôde ser
// preenchido. Não há plano nem balanço — o número vem da pendência que o
// maestro carimbou a partir da linha VAOS do Diretor. O cartão tem de oferecer
// o mesmo gesto, e nunca o texto cru do motor.
function planoIdeiaRecusadaPorVaos(n, ordem) {
  var p = planoRodando("concluida", { heartbeat: "" });
  var args = ["C:/ev/_decupar/proj1/vibe_projeto.json", "C:/ev/_decupar/proj1",
    "--modo", "batida", "--pilhas", "ouro"];
  if (ordem) { args = args.concat(["--ordem", ordem]); }
  var indices = [], i;
  for (i = 1; i <= n; i++) { indices.push(i); }
  p.etapas = { backup: true, proxies: true, movimento: true, fala: false,
    resumo: false, ideia: true };
  p.ideia = { args: args, sequenceId: "seq-1", sequenceName: "CLIENTE PILULA 03",
    nomeNovo: "", camadaId: "cam1" };
  p.saidas = { xmls: [], ideia: { erro: "faltou material para os " + n +
    " vãos (nº 1, 2, 3) dos seus markers: o material escolhido não tinha take para eles.",
    vaosVazios: n, vaosIndices: indices, vaosTotal: n } };
  p.estado = { fase: "concluida", erro: null, porArquivo: {},
    pendencias: [{ elo: "ideia", tipo: "vaos", vaos: n, indices: indices,
      motivo: "ideia com " + n + " vãos vazios" }] };
  p.aterrissagem = { estado: "concluida" };
  return p;
}

test("wp5g/G2: ideia recusada por falta de material vira «faltaram N vãos» com o gesto — nunca texto cru",
  async function () {
    var amb = await filaConcluida(planoIdeiaRecusadaPorVaos(5));
    var t = limpo(amb.host);
    assert.ok(t.indexOf("✓ fila concluída — com pendência") >= 0, t);
    assert.ok(t.indexOf("faltaram 5 vãos (nº 1, 2, 3, 4, 5)") >= 0, t);
    assert.equal(t.indexOf("faltou material para os"), -1,
      "o texto do motor não vai cru para o cartão");
    assert.equal(porClasse(amb.host, "pzf-pend-elo").length, 0,
      "vão vazio não é falha para «refazer a ideia» igual: o gesto é completar");
    ["Dúvida", "Variação", "Descartados"].forEach(function (rot) {
      assert.ok(botaoDaPilha(amb.host, rot), "faltou a caixa " + rot);
    });
    var completar = botaoPorTexto(amb.host, "completar e refazer a ideia");
    assert.ok(completar && completar.disabled === true);
    botaoDaPilha(amb.host, "Variação").click();
    pintar(amb);
    botaoPorTexto(amb.host, "completar e refazer a ideia").click();
    await tick(); await tick();
    assert.equal(amb.chamadas.disparos.length, 1);
    var novo = amb.chamadas.disparos[0];
    assert.deepEqual(JSON.parse(JSON.stringify(novo.retomada)), { elos: ["ideia"] });
    assert.equal(novo.ideia.args[novo.ideia.args.indexOf("--completar-com") + 1], "variacao");
  });

test("wp5g/G2: muitos vãos viram faixa «nº 1…69» em vez de uma parede de números",
  async function () {
    var amb = await filaConcluida(planoIdeiaRecusadaPorVaos(69));
    assert.ok(limpo(amb.host).indexOf("faltaram 69 vãos (nº 1…69)") >= 0, limpo(amb.host));
  });

test("wp5g/G2: com «a minha ordem» no argv congelado, a ideia recusada também oferece resumir",
  async function () {
    var amb = await filaConcluida(planoIdeiaRecusadaPorVaos(5, "minha"));
    // sem balanço, a ordem é lida do argv que o Diretor recebeu
    assert.ok(botaoPorTexto(amb.host, "completar e refazer a ideia"));
    var amb2 = await filaConcluida(planoComBalanco([], 12, "minha"));
    assert.ok(botaoPorTexto(amb2.host, "resumir para caber nos cortes"));
  });


// ---- WP5g (aceite vivo 26/08, «fazer mais neste acervo»): a fila anterior
// terminou sobre um ACERVO (sem material próprio: 0 arquivos). Rearmar para
// fazer outra ideia no mesmo acervo não pode virar cobrança de arquivo — nem
// arrastar «Decupar movimento», que a fonte editorial dispensa.
function planoAcervoConcluido() {
  var p = planoRodando("concluida", { heartbeat: "" });
  p.idLote = "acervo-fila-1787769566077";
  p.filaId = "producao-acervo-fila-1787769566077";
  p.modo = "pasta";
  p.origem = "C:/proj";
  p.destino = "C:/proj";
  p.selecao = [];
  p.mapa = {};
  p.semLote = true;
  p.nomeLote = "wp7a-cancel";
  p.nomeBin = "wp7a-cancel";
  p.etapas = { backup: false, proxies: false, movimento: false, fala: false,
    resumo: false, ideia: true };
  p.estado = { fase: "concluida", erro: null, porArquivo: {}, pendencias: [] };
  p.aterrissagem = { estado: "concluida" };
  return p;
}
async function filaNoAcervo(opts) {
  var amb = ambienteComLote(Object.assign({ plano: planoAcervoConcluido() }, opts || {}));
  amb.VIBE.produzir.trocarModo("fila");
  pintar(amb);
  F(amb).iniciar();
  await tick(); await tick();
  return amb;
}

test("wp5g: «fazer mais neste acervo» com fonte editorial não cobra arquivo do lote herdado",
  async function () {
    var amb = await filaNoAcervo();
    assert.equal(F(amb).dados().fase, "concluida");
    F(amb).maisNesteAcervo();
    await F(amb).escolherFonteIdeia("acervo_existente", "wp7a-cancel");
    F(amb).marcar("ideia");
    var d = F(amb).dados();
    assert.deepEqual(JSON.parse(JSON.stringify(d.marcadas)),
      { backup: false, proxies: false, movimento: false, fala: false,
        resumo: false, ideia: true },
      "fonte editorial não arrasta «Decupar movimento» — o material não é a fonte");
    var form = F(amb).formDaFila(amb.VIBE.produzir.dados(), false);
    assert.equal(form.semLote, true,
      "nenhuma etapa marcada precisa de material e a fonte é editorial: a fila roda sem lote");
    assert.equal(form.nomeLote, "wp7a-cancel");
    assert.deepEqual(JSON.parse(JSON.stringify(F(amb).faltasParaDisparar())), [],
      "um lote herdado com 0 arquivos não vira «Selecione ao menos um arquivo.»");
  });

test("wp5g: com fonte «Da decupagem desta fila» o movimento continua sendo puxado — e sai quando a fonte vira acervo",
  async function () {
    var amb = await filaNoAcervo();
    F(amb).maisNesteAcervo();
    await F(amb).escolherFonteIdeia("fila_decupagem");
    F(amb).marcar("ideia");
    assert.equal(F(amb).dados().marcadas.movimento, true,
      "a ideia sobre a decupagem DESTA fila depende do movimento (§3.4)");
    assert.ok(amb.chamadas.toasts.some(function (t) {
      return t.indexOf("Marquei também") >= 0;
    }), amb.chamadas.toasts.join(" | "));
    await F(amb).escolherFonteIdeia("acervo_existente", "wp7a-cancel");
    assert.equal(F(amb).dados().marcadas.movimento, false,
      "trocar para acervo solta o movimento que a marca da ideia tinha puxado");
    assert.ok(amb.chamadas.toasts.some(function (t) {
      return t.indexOf("a decupagem de movimento sai da armação") >= 0;
    }), amb.chamadas.toasts.join(" | "));
    assert.deepEqual(JSON.parse(JSON.stringify(F(amb).faltasParaDisparar())), []);
  });

test("wp5g: movimento marcado À MÃO não é solto pela troca de fonte",
  async function () {
    var amb = await filaNoAcervo();
    F(amb).maisNesteAcervo();
    F(amb).marcar("movimento");
    assert.equal(F(amb).dados().marcadas.movimento, true);
    await F(amb).escolherFonteIdeia("acervo_existente", "wp7a-cancel");
    assert.equal(F(amb).dados().marcadas.movimento, true,
      "o que o editor marcou por conta própria continua marcado");
    var form = F(amb).formDaFila(amb.VIBE.produzir.dados(), false);
    assert.equal(form.semLote, false,
      "com o movimento marcado a fila precisa do material de verdade");
  });

// ============ aceite S4 (26/08, 2ª rodada): a troca de sequência não desarma
// Medido ao vivo: a música REAPROVEITOU a «[IDEIA C]» e a ativou; a troca de
// sequência remontou a vista, `parar()` fez `estado = estadoInicial()` e o
// `iniciar()` seguinte readotou o plano CONCLUÍDO do disco — o formulário
// armado sumiu e voltou o card «✓ fila concluída · começou às 18:30».
// `rearmadoDe` só protege quando o plano do disco é o MESMO lote; a intenção
// de armar é do editor e tem de valer sozinha.
test("wp5h/S4: remontar a vista não desfaz o formulário armado (a intenção de armar é do editor)",
  async function () {
    var amb = ambienteComLote({ plano: planoDaFilaConcluido() });
    F(amb).iniciar();
    await tick(); await tick();
    assert.equal(F(amb).dados().fase, "concluida");
    F(amb).maisNesteAcervo();
    F(amb).marcar("ideia");
    var patches = amb.chamadas.memorias.map(function (p) { return JSON.stringify(p); }).join(" | ");
    assert.ok(patches.indexOf('"armando":true') >= 0,
      "armar é intenção do editor e mora na memória do projeto: " + patches);
    var arm = amb.chamadas.memorias.filter(function (p) {
      return p.produzir && p.produzir.fila && p.produzir.fila.armacao;
    }).pop().produzir.fila.armacao;

    // a vista volta (troca de sequência). O plano do disco é de OUTRO lote —
    // `rearmadoDe` não o alcança; quem segura é a intenção de armar.
    var amb2 = ambienteComLote({ plano: planoDaFilaConcluido(),
      memoria: { devProduzir: true, camadas: [{ id: "cam1", bpm: 120, tipo: "musica" }],
        produzir: { fila: { armando: true, rearmadoDe: "outro-lote-qualquer",
          armacao: JSON.parse(JSON.stringify(arm)) } } } });
    F(amb2).iniciar();
    await tick(); await tick();
    assert.equal(F(amb2).dados().fase, "armando",
      "o plano concluído do disco só volta se o editor mandar");
    assert.equal(F(amb2).dados().marcadas.ideia, true, "e a armação nova continua de pé");
  });

test("wp5h/S4: fila VIVA reata mesmo com a intenção de armar guardada (trabalho no ar vence)",
  async function () {
    var amb = ambienteComLote({ plano: planoRodando("movimento"),
      memoria: { devProduzir: true, camadas: [{ id: "cam1", bpm: 120, tipo: "musica" }],
        produzir: { fila: { armando: true } } } });
    F(amb).iniciar();
    await tick(); await tick();
    assert.equal(F(amb).dados().fase, "rodando",
      "trabalho real no ar não pode ser escondido por uma armação antiga");
    var patches = amb.chamadas.memorias.map(function (p) { return JSON.stringify(p); }).join(" | ");
    assert.ok(patches.indexOf('"armando":false') >= 0,
      "e adotar a fila apaga a intenção: " + patches);
  });

// ============================================================ wp9 — proxies: ignorância ≠ pronto; decisão explícita
test("wp9: movimento marcado sem PROXY e sem varredura → a fila pede pra conferir os proxies e acorda o card",
  function () {
    var amb = ambienteComLote({ plano: loteConcluido({ modo: "pasta", origem: "C:/ev", destino: "C:/ev" }) });
    verdes(amb, ["brutos"]);
    var pedidos = 0;
    amb.VIBE.produzirProxies = {
      dados: function () { return { scan: null, material: "C:/ev" }; },
      temLeitura: function () { return false; },
      garantirConferencia: function () { pedidos++; },
      situacao: function () { return "aberto"; }
    };
    F(amb).marcar("movimento");
    var pend = F(amb).pendencias();
    var conferir = pend.filter(function (p) { return /ainda não conferi os proxies/i.test(p.texto); })[0];
    assert.ok(conferir, "ignorância não é «pronto»: " + JSON.stringify(pend.map(function (p) { return p.texto; })));
    assert.ok(pedidos >= 1, "o card PROXY é acordado pra olhar o disco");
    assert.equal(conferir.gesto.tipo, "caixa");
    assert.equal(conferir.gesto.k, "proxies");
    assert.ok(conferir.gesto.alternativa && /Seguir sem proxy/.test(conferir.gesto.alternativa.rotulo),
      "a 2ª saída é a decisão explícita: " + JSON.stringify(conferir.gesto));
    assert.ok(!pend.some(function (p) { return /marque PROXY/.test(p.texto); }),
      "não repete «marque PROXY» quando o que falta é OLHAR o disco");
    // a leitura chegou e não achou tudo: volta a régua do motor (marque PROXY)
    amb.VIBE.produzirProxies.temLeitura = function () { return true; };
    var depois = F(amb).pendencias();
    assert.ok(depois.some(function (p) { return /marque PROXY/.test(p.texto); }), JSON.stringify(depois));
    assert.ok(!depois.some(function (p) { return /ainda não conferi/.test(p.texto); }));
  });

test("wp9: «Seguir sem proxy — mais lento e pode pesar» é decisão explícita: libera o disparo, viaja no plano, avisa e pode voltar atrás",
  async function () {
    var amb = ambienteComLote({ plano: loteConcluido({ modo: "pasta", origem: "C:/ev", destino: "C:/ev" }) });
    verdes(amb, ["brutos"]);
    F(amb).marcar("movimento");
    var pend = F(amb).pendencias();
    var proxy = pend.filter(function (p) { return /marque PROXY/.test(p.texto); })[0];
    assert.ok(proxy, JSON.stringify(pend));
    assert.equal(F(amb).dados().semProxyAvisado, false, "nunca padrão");
    amb.VIBE.produzir.trocarModo("fila");
    pintar(amb);
    var alt = botaoPorTexto(amb.host, "Seguir sem proxy");
    assert.ok(alt, "o preflight oferece a 2ª saída como botão: " + limpo(amb.host));
    alt.click();
    assert.equal(F(amb).dados().semProxyAvisado, true);
    assert.equal(F(amb).faltasParaDisparar().join(" | "), "", "a decisão libera o disparo");
    assert.ok(amb.chamadas.toasts.some(function (t) { return /sem proxy/.test(t); }), amb.chamadas.toasts.join(" | "));
    assert.ok(amb.chamadas.memorias.some(function (m) {
      return m && m.produzir && m.produzir.fila && m.produzir.fila.armacao &&
        m.produzir.fila.armacao.semProxyAvisado === true;
    }), "a decisão é intenção: sobrevive ao reload");
    pintar(amb);
    var txt = limpo(amb.host);
    assert.ok(txt.indexOf("sem proxy, por decisão sua") >= 0, "aviso persistente no card da Fila: " + txt);
    assert.ok(botaoPorTexto(amb.host, "voltar a exigir proxy"), txt);
    var form = F(amb).formDaFila(amb.VIBE.produzir.dados(), false);
    assert.equal(form.semProxyAvisado, true);
    assert.equal(form.temProxiesProntos, true);
    await F(amb).disparar();
    assert.equal(amb.chamadas.disparos.length, 1);
    assert.equal(amb.chamadas.disparos[0].semProxyAvisado, true, "o plano leva a decisão pro motor (corrente.py)");
    assert.equal(amb.chamadas.disparos[0].etapas.movimento, true);
    assert.equal(amb.chamadas.disparos[0].etapas.proxies, false);
  });

test("wp9: marcar PROXY desfaz a decisão «sem proxy» (vai gerar, então não precisa avisar)", function () {
  var amb = ambienteComLote({ plano: loteConcluido({ modo: "pasta", origem: "C:/ev", destino: "C:/ev" }) });
  verdes(amb, ["brutos"]);
  F(amb).marcar("movimento");
  F(amb).seguirSemProxy();
  assert.equal(F(amb).dados().semProxyAvisado, true);
  F(amb).marcar("proxies");
  assert.equal(F(amb).dados().semProxyAvisado, false);
  F(amb).marcar("proxies");
  F(amb).seguirSemProxy();
  F(amb).voltarAExigirProxy();
  assert.equal(F(amb).dados().semProxyAvisado, false);
  assert.ok(F(amb).faltasParaDisparar().some(function (f) { return /marque PROXY/.test(f); }));
});

test("wp9: o relatório do lote diz que a decupagem foi sem proxy, por decisão do editor", function () {
  var amb = ambiente({});
  var L = amb.VIBE.largada;
  var plano = L.montarPlano({ modo: "pasta", origem: "C:/ev", destino: "C:/ev", nomeLote: "X",
    selecao: ["C:/ev/A.mp4"], etapas: { movimento: true }, semProxyAvisado: true });
  assert.equal(plano.semProxyAvisado, true);
  plano.saidas = { movimento_no_original: ["A.mp4"], resumo_movimento: { takes: 3 } };
  plano.estado = { fase: "concluida", porArquivo: {} };
  var linhas = L.linhasRelatorio(plano).map(function (l) { return l.texto; });
  assert.ok(linhas.some(function (t) { return /sem proxy, por decisão sua/.test(t) && /1 arquivo analisado no original/.test(t); }),
    JSON.stringify(linhas));
  var semDecisao = L.montarPlano({ modo: "pasta", origem: "C:/ev", destino: "C:/ev", nomeLote: "X",
    selecao: ["C:/ev/A.mp4"], etapas: { movimento: true } });
  assert.equal(semDecisao.semProxyAvisado, false, "nunca padrão");
});
