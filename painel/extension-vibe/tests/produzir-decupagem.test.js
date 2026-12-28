"use strict";
// Etapa 3 «Decupagem» da aba «Produzir» (fatia F4.3) — SPEC-PRODUZIR §2.3 (a
// etapa inteira: pergunta de fala, braço «Eu aponto quais são», lista de
// confirmação, estados com copy REAL), §3.1, §3.4, §4.2, §8 (as 3 ações),
// R2/R3/R12/R13 e o protótipo ratificado pelo dono no GATE F2
// (docs/ux-produzir/prototipo/js/etapas.js, bloco Decupagem).
//
// O que este arquivo trava com força:
//   - o Manual separa Só fala / Só movimento / Movimento + fala; Só fala não
//     herda o gate de proxy e a escolha fica no contrato da memória;
//   - o braço RECOMENDADO abre o Explorer NATIVO (multiseleção) e a volta dele
//     só CONFIRMA: a lista aparece, dá pra tirar item e marcar mais, e NADA
//     dispara antes do CTA «Confirmar — N takes de fala ✓»;
//   - o disparo é o plano REAL da corrente: etapas.movimento (+ etapas.fala) e
//     fala.modo="selecao" + fala.arquivos — nunca um segundo motor;
//   - os estados feios usam o copy REAL do motor (largada.validar /
//     largada.estadoEtapa): sem proxies, sem componente Narrativa e «pulados —
//     são fala» com a ação «Analisar movimento neles também»;
//   - R3: a etapa verde reabre na MARCAÇÃO (a lista viva de takes de fala),
//     com o toggle honesto do R12 («vale pra próxima rodada»);
//   - P13: os XMLs entram sem roubar o foco e a sequência de decupados fica
//     acessível — 1 sequência abre direto, várias viram lista; B12: o manifesto
//     importado também entra na memória que alimenta o Resumo do evento;
//   - R13: nenhum clique daqui troca de modo nem navega pra outra aba.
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
  this.multiple = false; this.accept = ""; this.files = null;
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

// ---------------------------------------------------------------- ambiente
var DESTINO = "D:\\EVENTOS\\formatura";
var A1 = DESTINO + "\\A001.MP4";
var A2 = DESTINO + "\\A002.MP4";
var A3 = DESTINO + "\\A003.MP4";
var ORIGINAIS = [A1, A2, A3];
var DESTINO_2 = "D:\\EVENTOS\\corporativo";
var ORIGINAIS_2 = [DESTINO_2 + "\\B001.MP4", DESTINO_2 + "\\B002.MP4"];

// o lote da etapa 1 (cartão já copiado e conferido)
test("trocar os brutos solta lote, sequencias e escolha da decupagem anterior",
  async function () {
    var velho = planoDecup({
      saidas: { xmls: [DESTINO + "\\DECUPADO_OURO.xml"],
        resumo_movimento: { ouro: { takes: 3, min: 0.2 } } }
    });
    var amb = await pintar({
      planoDecup: velho,
      memoria: { devProduzir: true, produzir: { decupagem: {
        conteudo: "movimento", temFala: false, modoFala: "", arquivos: [],
        confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup",
          caminhoPlano: velho.caminhoPlano },
        sequencias: ["DECUPADO_OURO_01"]
      } } }
    });
    assert.equal(amb.VIBE.produzirDecupagem.dados().lote.destino, DESTINO);

    amb.VIBE.produzirBrutos.dados = function () {
      return { origem: "pasta", pasta: DESTINO_2, plano: null,
        lista: ORIGINAIS_2.map(function (c) { return { caminho: c }; }),
        sel: { marcados: { 0: true, 1: true }, ancora: 0 } };
    };
    amb.VIBE.produzirDecupagem.corpo("aberto", {});

    var novo = amb.VIBE.produzirDecupagem.dados();
    assert.equal(novo.lote, null);
    assert.equal(novo.plano, null);
    assert.deepEqual(novo.sequencias, []);
    assert.equal(novo.conteudo, "",
      "a escolha de Movimento de S1 vazou para o lote S2");
  });

test("o aviso dos Brutos solta a Decupagem anterior mesmo com a etapa recolhida",
  async function () {
    var velho = planoDecup({
      saidas: { xmls: [DESTINO + "\\DECUPADO_OURO.xml"],
        resumo_movimento: { ouro: { takes: 3, min: 0.2 } } }
    });
    var amb = await pintar({
      planoDecup: velho,
      memoria: { devProduzir: true, produzir: { decupagem: {
        material: DESTINO, conteudo: "movimento", temFala: false,
        confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup",
          caminhoPlano: velho.caminhoPlano },
        sequencias: ["DECUPADO_OURO_01"]
      } } }
    });
    amb.VIBE.produzirBrutos.dados = function () {
      return { origem: "pasta", pasta: DESTINO_2, plano: null,
        lista: ORIGINAIS_2.map(function (c) { return { caminho: c }; }),
        sel: { marcados: { 0: true, 1: true }, ancora: 0 } };
    };

    assert.equal(typeof amb.VIBE.produzirEtapas.decup.materialMudou, "function");
    amb.VIBE.produzirEtapas.decup.materialMudou(DESTINO_2);

    var novo = amb.VIBE.produzirDecupagem.dados();
    assert.equal(novo.material, DESTINO_2);
    assert.equal(novo.lote, null);
    assert.equal(novo.plano, null);
    assert.deepEqual(novo.sequencias, []);
    assert.equal(novo.conteudo, "");
  });

function planoBrutos(extra) {
  var p = {
    versao: 1, idLote: "lote-1", filaId: "preparacao-lote-1", nomeLote: "CARTAO A",
    modo: "cartao", origem: "E:\\DCIM", destino: DESTINO,
    caminhoPlano: DESTINO + "\\_decupar\\lotes\\lote-1\\corrente.json",
    nomeBin: "CARTAO A",
    selecao: ["E:\\DCIM\\A001.MP4", "E:\\DCIM\\A002.MP4", "E:\\DCIM\\A003.MP4"],
    etapas: { backup: true, proxies: false, movimento: false, fala: false },
    mapa: { "E:\\DCIM\\A001.MP4": A1, "E:\\DCIM\\A002.MP4": A2, "E:\\DCIM\\A003.MP4": A3 },
    relatorio: { copiados: 3 },
    estado: { fase: "concluida", erro: null, porArquivo: {} },
    saidas: { backup: { veredito: "ok", conferidos: 3, total: 3, bytes: 1,
      divergentes: [], faltando: [], conflitos: [], em: "" } },
    aterrissagem: { estado: "pendente" }
  };
  Object.keys(extra || {}).forEach(function (k) { p[k] = extra[k]; });
  return p;
}

// o plano DESTA etapa (o lote da decupagem), como ele volta do disco
function planoDecup(extra) {
  var p = {
    versao: 1, idLote: "lote-decup", filaId: "preparacao-lote-decup",
    nomeLote: "CARTAO A · decupagem", modo: "pasta",
    origem: DESTINO, destino: DESTINO, nomeBin: "CARTAO A",
    caminhoPlano: DESTINO + "\\_decupar\\lotes\\lote-decup\\corrente.json",
    selecao: ORIGINAIS.slice(),
    etapas: { backup: false, proxies: false, movimento: true, fala: false },
    fala: { modo: "todos", arquivos: [] },
    mapa: {}, relatorio: {},
    estado: { fase: "concluida", erro: null, porArquivo: {}, itens: [] },
    saidas: {}, aterrissagem: { estado: "pendente" }, pid: 0, heartbeat: ""
  };
  Object.keys(extra || {}).forEach(function (k) { p[k] = extra[k]; });
  return p;
}

function varreduraCheia() {
  return {
    pares: ORIGINAIS.map(function (o) {
      return { original: o, proxy: o.replace(".MP4", "_Proxy.MP4"), via: "camera" };
    }),
    sem_par: [], originais: ORIGINAIS.slice(),
    proxies: ORIGINAIS.map(function (o) { return o.replace(".MP4", "_Proxy.MP4"); }),
    camera: 3
  };
}
function varreduraParcial() {
  return {
    pares: [{ original: A1, proxy: A1.replace(".MP4", "_Proxy.MP4"), via: "camera" }],
    sem_par: [A2, A3], originais: ORIGINAIS.slice(),
    proxies: [A1.replace(".MP4", "_Proxy.MP4")], camera: 1
  };
}

function ambiente(opts) {
  opts = opts || {};
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(
    ["largada.js", "produzir.js", "produzir-brutos.js", "produzir-proxies.js",
      "produzir-decupagem.js", "produzir-ui.js"],
    { document: doc });
  amb.doc = doc;
  amb.chamadas = {
    disparar: [], retomar: [], importarXmls: [], importarXml: [], ativarSeq: [],
    listarSeqs: [], marcarAterrissagem: [], encontrarDecupagem: [],
    movimentoNasFalas: [], mostrarNaPasta: [], toasts: [], irAba: [], memoria: [],
    buscarNarrativa: [], cancelar: []
  };
  var memoria = opts.memoria || { devProduzir: true };
  amb.VIBE.ponte = {
    BRAIN: "C:\\DECUPA\\brain",
    lerMemoria: function () { return memoria; },
    salvarMemoria: function (p) {
      amb.chamadas.memoria.push(p);
      // merge raso o bastante pro contrato desta etapa (mem.produzir.decupagem)
      memoria.produzir = memoria.produzir || {};
      if (p && p.produzir) {
        Object.keys(p.produzir).forEach(function (k) { memoria.produzir[k] = p.produzir[k]; });
      }
      return memoria;
    },
    importarXml: function (xml, ativar) {
      amb.chamadas.importarXml.push({ xml: xml, ativar: ativar });
      return Promise.resolve("SEQ");
    },
    ativarSeq: function (alvo) {
      amb.chamadas.ativarSeq.push(alvo);
      if (opts.ativarSeqImpl) {
        return opts.ativarSeqImpl(alvo, amb.chamadas.ativarSeq.length);
      }
      if (opts.ativarFalha) { return Promise.reject(new Error(opts.ativarFalha)); }
      return Promise.resolve(String(alvo));
    },
    listarSeqs: function () {
      amb.chamadas.listarSeqs.push(true);
      if (opts.listarSeqsFalha) {
        return Promise.reject(new Error(opts.listarSeqsFalha));
      }
      var projeto = typeof opts.sequenciasProjeto === "function"
        ? opts.sequenciasProjeto(amb.chamadas.listarSeqs.length)
        : opts.sequenciasProjeto;
      return Promise.resolve(projeto || { ativa: "", ativaId: "", seqs: [] });
    },
    anexarProxiesDePares: function (pares) {
      return Promise.resolve({ anexados: pares.length, jaTinha: 0, tentativas: pares.length,
        falharam: 0, faltando: [], erro: "" });
    },
    corrente: {
      encontrarDecupagem: function (destino) {
        amb.chamadas.encontrarDecupagem.push(destino);
        return opts.decupagemRecuperavel || null;
      },
      ler: function (ref) {
        var id = ref && typeof ref === "object" ? String(ref.idLote || "") : String(ref || "");
        if (id === "lote-decup") {
          if (opts.lerFalha) { throw new Error(opts.lerFalha); }
          return opts.planoDecup || null;
        }
        return opts.planoBrutos === undefined ? planoBrutos() : opts.planoBrutos;
      },
      disparar: function (plano) {
        amb.chamadas.disparar.push(plano);
        if (opts.dispararFalha) { return Promise.reject(new Error(opts.dispararFalha)); }
        return Promise.resolve(plano.destino + "\\_decupar\\lotes\\x\\corrente.json");
      },
      retomar: function (ref) {
        amb.chamadas.retomar.push(ref);
        if (opts.retomarFalha) { return Promise.reject(new Error(opts.retomarFalha)); }
        return Promise.resolve("");
      },
      cancelar: function (ref) {
        amb.chamadas.cancelar.push(ref);
        return Promise.resolve(true);
      },
      movimentoNasFalas: function (plano) {
        amb.chamadas.movimentoNasFalas.push(plano);
        return Promise.resolve(planoDecup({ idLote: "lote-fala-mov" }));
      },
      importarXmls: function (xmls, bin) {
        amb.chamadas.importarXmls.push({ xmls: xmls, bin: bin });
        if (opts.importarXmlsPendente) {
          return opts.importarXmlsPendente(xmls, bin);
        }
        return Promise.resolve(opts.importado || { importados: (xmls || []).length,
          falharam: 0, nomes: ["DECUPADO_OURO_01"] });
      },
      marcarAterrissagem: function (ref, dados) {
        amb.chamadas.marcarAterrissagem.push({ ref: ref, dados: dados });
        return Promise.resolve(true);
      },
      proxiesCamera: function () {
        return Promise.resolve(opts.varredura || varreduraCheia());
      },
      listarOrigem: function () { return Promise.resolve([]); },
      reconferir: function () { return Promise.resolve({}); },
      mostrarNaPasta: function (c) { amb.chamadas.mostrarNaPasta.push(c); return Promise.resolve(true); }
    }
  };
  amb.VIBE.ui = { toast: function (m) { amb.chamadas.toasts.push(String(m)); } };
  amb.VIBE.componentesRemotos = {
    buscar: function (id) { amb.chamadas.buscarNarrativa.push(String(id)); return Promise.resolve(true); }
  };
  amb.VIBE.estado = { projetoAtual: function () { return "proj-1"; }, patch: function () {} };
  amb.VIBE.projectStore = { alvoMontagemAtual: function () { return null; } };
  amb.VIBE.sequenceContext = {
    fotografar: function () { return Promise.resolve({ sequenceID: "seq-1", nome: "CLIENTE PILULA 03" }); },
    resolverAcao: function () { return Promise.resolve({ sequenceID: "seq-1" }); }
  };
  amb.VIBE.largadaUI = {
    nomeDaPasta: function (caminho) {
      var p = String(caminho || "").replace(/[\\/]+$/, "");
      var ix = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
      return ix >= 0 ? p.slice(ix + 1) : p;
    },
    narrativaDisponivelAgora: function () {
      return opts.narrativa === undefined ? true : opts.narrativa;
    }
  };
  amb.window.cep = { fs: { showOpenDialogEx: function () { return { data: [] }; } } };
  if (!opts.semPlanoBrutos) {
    amb.window.localStorage.setItem("v4.correntes::proj-1",
      JSON.stringify([{ destino: DESTINO, idLote: "lote-1" }]));
  }
  return amb;
}

async function pintar(opts) {
  var amb = ambiente(opts);
  if (opts && opts.antesDePintar) { opts.antesDePintar(amb); }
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
  porClasse(porClasse(host, "pz-etapa")[2], "pz-etapa-cab")[0].click();
  return amb;
}
function corpoDecup(amb) {
  return porClasse(porClasse(amb.host, "pz-etapa")[2], "pz-etapa-corpo")[0] || null;
}
function lido(amb) { return limpo(corpoDecup(amb)); }

test("novo projeto adota decupagem concluida e importa o XML sem reprocessar",
  async function () {
    var recuperavel = planoDecup({
      saidas: { xmls: [DESTINO + "\\_decupar\\lotes\\lote-decup\\DECUPADO_OURO.xml"],
        resumo_movimento: { ouro: { takes: 1, min: 0.04 } } },
      aterrissagem: { estado: "concluida", resultado: {
        xmls: 1, nomesXml: ["DECUPADO_OURO_03"] } }
    });
    var amb = await pintar({ decupagemRecuperavel: recuperavel,
      importado: { importados: 1, falharam: 0, nomes: ["DECUPADO_OURO_03"] },
      sequenciasProjeto: function (consulta) {
        return { ativa: "", ativaId: "", seqs: consulta === 1 ? [] : [
          { nome: "DECUPADO_OURO_03", id: "seq-o3" }
        ] };
      } });
    await assentar();

    var estado = amb.VIBE.produzirDecupagem.dados();
    assert.equal(amb.chamadas.encontrarDecupagem.length, 1);
    assert.equal(estado.plano.idLote, "lote-decup");
    assert.equal(amb.chamadas.disparar.length, 0,
      "uma copia nova nao pode criar outro plano sobre os mesmos artefatos");
    assert.equal(amb.chamadas.importarXmls.length, 1);
    assert.deepEqual(estado.sequencias, ["DECUPADO_OURO_03"]);
  });

test("escolha parcial lembrada nao e sobrescrita por uma decupagem antiga",
  async function () {
    var amb = await pintar({ decupagemRecuperavel: planoDecup(), memoria: {
      devProduzir: true, produzir: { decupagem: {
        material: DESTINO, conteudo: "fala", temFala: true,
        confirmado: false, lote: null, sequencias: [], referencias: []
      } }
    } });

    var estado = amb.VIBE.produzirDecupagem.dados();
    assert.equal(amb.chamadas.encontrarDecupagem.length, 0);
    assert.equal(estado.plano, null);
    assert.equal(estado.conteudo, "fala");
  });

test("copia que ja contem O3 reconcilia pelo nome sem importar duplicata",
  async function () {
    var recuperavel = planoDecup({
      saidas: { xmls: [DESTINO + "\\DECUPADO_OURO.xml"],
        resumo_movimento: { ouro: { takes: 1, min: 0.04 } } },
      aterrissagem: { estado: "concluida", resultado: {
        xmls: 1, nomesXml: ["DECUPADO_OURO_03"] } }
    });
    var amb = await pintar({ decupagemRecuperavel: recuperavel,
      sequenciasProjeto: { ativa: "DECUPADO_OURO_03", ativaId: "seq-o3", seqs: [
        { nome: "DECUPADO_OURO_03", id: "seq-o3" }
      ] } });
    await assentar();

    assert.equal(amb.chamadas.importarXmls.length, 0);
    assert.deepEqual(amb.VIBE.produzirDecupagem.dados().sequencias,
      ["DECUPADO_OURO_03"]);
  });

test("BUG-R2-05: Proxies e Decupagem reencontram a âncora dos Brutos após reabrir",
  async function () {
    var memoria = {
      devProduzir: true,
      identidade: { id: "proj-1" },
      produzir: {
        brutos: {
          projetoId: "proj-1", origem: "pasta", pasta: DESTINO_2, destino: "",
          material: DESTINO_2, nomeLote: "corporativo", selecao: ORIGINAIS_2.slice(),
          verde: true
        },
        proxies: { material: DESTINO_2, codec: "h264", escala: "metade" },
        decupagem: { material: DESTINO_2, conteudo: "movimento", temFala: false,
          modoFala: "", arquivos: [], confirmado: false, lote: null,
          sequencias: [], referencias: [] }
      }
    };
    var amb = await pintar({ memoria: memoria, semPlanoBrutos: true,
      planoBrutos: null, varredura: varreduraParcial() });
    var brutos = amb.VIBE.produzirBrutos.dados();

    assert.equal(amb.VIBE.produzirBrutos.materialAtual(brutos), DESTINO_2,
      "a porta canônica dos Brutos não pode voltar vazia no reload");
    assert.equal(amb.VIBE.produzirProxies.dados().material, DESTINO_2);
    assert.equal(amb.VIBE.produzirDecupagem.dados().material, DESTINO_2);
  });

// a volta do Explorer NATIVO: o <input type=file multiple> que o painel abriu
function voltarDoExplorer(amb, caminhos) {
  var inp = tags(amb.doc.body, "input").filter(function (e) {
    return e.type === "file" && e.multiple && e.listeners.change;
  }).pop();
  assert.ok(inp, "o braço «Eu aponto quais são» abre a janela NATIVA de arquivos");
  inp.files = caminhos.map(function (c) { return { path: c, name: c }; });
  inp.listeners.change();
}

// ============================================================ escolha do conteúdo
test("o Manual oferece Só fala, Só movimento e Movimento + fala", async function () {
  var amb = await pintar({});
  var txt = lido(amb);
  assert.ok(txt.indexOf("O que você quer decupar agora?") >= 0, txt);
  assert.ok(botaoPorTexto(corpoDecup(amb), "Só fala"), txt);
  assert.ok(botaoPorTexto(corpoDecup(amb), "Só movimento"), txt);
  assert.ok(botaoPorTexto(corpoDecup(amb), "Movimento + fala"), txt);
});

test("configOnly da FILA guarda escolhas de Decupagem sem disparar movimento nem fala",
  async function () {
    var ambMov = await pintar({});
    var configMov = ambMov.VIBE.produzirDecupagem.corpo("aberto", {}, { configOnly: true });
    botaoPorTexto(configMov, "Só movimento").click();
    await assentar();
    assert.equal(ambMov.VIBE.produzirDecupagem.dados().conteudo, "movimento");
    assert.equal(ambMov.chamadas.disparar.length, 0,
      "marcar o checkbox configura; só o botão final da fila executa");

    var ambFala = await pintar({});
    var configFala = ambFala.VIBE.produzirDecupagem.corpo("aberto", {}, { configOnly: true });
    botaoPorTexto(configFala, "Movimento + fala").click();
    await assentar();
    configFala = ambFala.VIBE.produzirDecupagem.corpo("aberto", {}, { configOnly: true });
    botaoPorTexto(configFala, "Detectar em tudo (automático)").click();
    await assentar();
    assert.equal(ambFala.VIBE.produzirDecupagem.dados().comoFala, "auto");
    assert.equal(ambFala.chamadas.disparar.length, 0,
      "até a opção automática apenas configura quando veio da FILA");
  });

test("Só fala dispara sem proxy e desliga o elo de movimento", async function () {
  var amb = await pintar({ varredura: varreduraParcial() });
  botaoPorTexto(corpoDecup(amb), "Só fala").click();
  await assentar();
  botaoPorTexto(corpoDecup(amb), "Detectar em tudo").click();
  await assentar();

  assert.equal(amb.chamadas.disparar.length, 1, lido(amb));
  assert.equal(amb.chamadas.disparar[0].etapas.movimento, false);
  assert.equal(amb.chamadas.disparar[0].etapas.fala, true);
  assert.equal(amb.VIBE.produzirDecupagem.dados().conteudo, "fala");
  assert.equal(lido(amb).indexOf("precisa de proxies"), -1);
});

test("Movimento + fala continua exigindo proxy porque inclui imagem", async function () {
  var amb = await pintar({ varredura: varreduraParcial() });
  botaoPorTexto(corpoDecup(amb), "Movimento + fala").click();
  await assentar();
  botaoPorTexto(corpoDecup(amb), "Detectar em tudo").click();
  await assentar();

  assert.equal(amb.chamadas.disparar.length, 0);
  assert.ok(lido(amb).indexOf("A decupagem de movimento precisa de proxies") >= 0, lido(amb));
});

// ============================================================ a pergunta (R2)
test("a etapa 3 abre com UMA pergunta e as três escolhas de conteúdo", async function () {
  var amb = await pintar({});
  var txt = lido(amb);
  assert.ok(txt.indexOf("O que você quer decupar agora?") >= 0, txt);
  assert.ok(txt.indexOf("Só fala") >= 0);
  assert.ok(txt.indexOf("não precisa de proxy") >= 0);
  assert.ok(txt.indexOf("Só movimento") >= 0);
  assert.ok(txt.indexOf("Movimento + fala") >= 0);
});

test("«Só movimento» é herdado pela etapa 6 e gravado no contrato da memória",
  async function () {
    var amb = await pintar({});
    botaoPorTexto(corpoDecup(amb), "Só movimento").click();
    await assentar();
    var mem = amb.VIBE.produzirDecupagem.dados();
    assert.equal(mem.temFala, false);
    assert.equal(mem.conteudo, "movimento");
    var gravado = amb.chamadas.memoria.filter(function (p) {
      return p && p.produzir && p.produzir.decupagem;
    }).pop();
    assert.ok(gravado, "a resposta sobrevive ao reload (mem.produzir.decupagem)");
    assert.equal(gravado.produzir.decupagem.temFala, false);
    assert.equal(gravado.produzir.decupagem.conteudo, "movimento");
    assert.ok(amb.chamadas.toasts.join(" ").indexOf("nasce desligada") >= 0,
      "a etapa 6 nasce desligada — ninguém responde a mesma coisa duas vezes");
  });

test("«Só movimento» dispara só o movimento, pelo plano REAL da corrente",
  async function () {
    var amb = await pintar({});
    botaoPorTexto(corpoDecup(amb), "Só movimento").click();
    await assentar();
    assert.equal(amb.chamadas.disparar.length, 1, "o disparo é o da corrente, não um motor novo");
    var plano = amb.chamadas.disparar[0];
    assert.equal(plano.etapas.movimento, true);
    assert.equal(plano.etapas.fala, false);
    assert.equal(plano.etapas.backup, false, "esta etapa não copia nada");
    assert.equal(plano.etapas.proxies, false, "os proxies são da etapa 2");
    assert.equal(plano.modo, "pasta");
    assert.equal(plano.destino, DESTINO);
    // .join: o plano nasce dentro do vm, e Array de lá não é Array daqui
    assert.equal(plano.selecao.slice().sort().join("|"), ORIGINAIS.slice().sort().join("|"));
  });

test("Decupagem leva ao headless o mapa exato dos proxies externos já vinculados",
  async function () {
    var pastaExterna = "D:\\PROXIES ANTIGOS";
    var externos = ORIGINAIS.map(function (original) {
      return { original: original,
        proxy: pastaExterna + "\\" + original.split("\\").pop().replace(".MP4", "_Proxy.mov"),
        via: "pasta" };
    });
    var amb = await pintar({ varredura: {
      pares: externos, sem_par: [], originais: ORIGINAIS.slice(),
      proxies: externos.map(function (par) { return par.proxy; }), camera: 0
    } });

    botaoPorTexto(corpoDecup(amb), "Só movimento").click();
    await assentar();

    assert.equal(amb.chamadas.disparar.length, 1);
    assert.equal(JSON.stringify(amb.chamadas.disparar[0].proxyPares),
      JSON.stringify(externos.map(function (par) {
        return { original: par.original, proxy: par.proxy };
      })), "o vínculo confirmado na etapa Proxies não pode sumir ao abrir a Decupagem");
  });

// ==================================================== braço «Eu aponto quais são»
test("«Movimento + fala» abre a segunda pergunta com o braço RECOMENDADO e o automático honesto",
  async function () {
    var amb = await pintar({});
    botaoPorTexto(corpoDecup(amb), "Movimento + fala").click();
    await assentar();
    var txt = lido(amb);
    assert.ok(txt.indexOf("Quais takes têm fala?") >= 0, txt);
    assert.ok(txt.indexOf("Eu aponto quais são") >= 0);
    assert.ok(txt.indexOf("RECOMENDADO") >= 0);
    assert.ok(txt.indexOf("Explorer na pasta dos brutos") >= 0);
    assert.ok(txt.indexOf("Detectar em tudo (automático)") >= 0);
    assert.ok(txt.indexOf("demora mais") >= 0);
    assert.ok(txt.indexOf("pode incluir música ou ruído") >= 0);
    assert.equal(amb.chamadas.disparar.length, 0, "perguntar não dispara nada");
  });

test("a volta do Explorer só CONFIRMA: a lista aparece e nada roda sozinho (R3)",
  async function () {
    var amb = await pintar({});
    botaoPorTexto(corpoDecup(amb), "Movimento + fala").click();
    await assentar();
    botaoPorTexto(corpoDecup(amb), "Eu aponto quais são").click();
    await assentar();
    voltarDoExplorer(amb, [A1, A2]);
    await assentar();

    var txt = lido(amb);
    assert.ok(txt.indexOf("2 voltaram do Explorer — confere se é isso mesmo:") >= 0, txt);
    assert.ok(txt.indexOf("A001.MP4") >= 0 && txt.indexOf("A002.MP4") >= 0);
    assert.ok(txt.indexOf("estes 2 saem do movimento e vão pra transcrição; os outros 1 seguem como movimento") >= 0,
      txt);
    assert.ok(botaoPorTexto(corpoDecup(amb), "tirar"), "dá pra tirar item da lista");
    assert.ok(botaoPorTexto(corpoDecup(amb), "＋ marcar mais"), "e marcar mais no Explorer");
    assert.equal(amb.chamadas.disparar.length, 0,
      "a lista CONFIRMA — quem dispara é o CTA, nunca a volta do Explorer");
  });

test("«tirar» tira da lista antes de confirmar, e a contagem acompanha", async function () {
  var amb = await pintar({});
  botaoPorTexto(corpoDecup(amb), "Movimento + fala").click();
  await assentar();
  botaoPorTexto(corpoDecup(amb), "Eu aponto quais são").click();
  await assentar();
  voltarDoExplorer(amb, [A1, A2]);
  await assentar();
  botaoPorTexto(corpoDecup(amb), "tirar").click();
  await assentar();
  var txt = lido(amb);
  assert.ok(txt.indexOf("1 voltaram do Explorer") >= 0 ||
    txt.indexOf("1 voltou do Explorer") >= 0, txt);
  assert.ok(txt.indexOf("A001.MP4") < 0, "o que saiu não aparece mais como fala");
});

test("o CTA confirma e dispara o plano com fala.modo=selecao + fala.arquivos",
  async function () {
    var amb = await pintar({});
    botaoPorTexto(corpoDecup(amb), "Movimento + fala").click();
    await assentar();
    botaoPorTexto(corpoDecup(amb), "Eu aponto quais são").click();
    await assentar();
    voltarDoExplorer(amb, [A1, A2]);
    await assentar();

    var cta = botaoPorTexto(corpoDecup(amb), "Confirmar — 2 takes de fala ✓");
    assert.ok(cta, lido(amb));
    cta.click();
    await assentar();

    assert.equal(amb.chamadas.disparar.length, 1);
    var plano = amb.chamadas.disparar[0];
    assert.equal(plano.etapas.movimento, true);
    assert.equal(plano.etapas.fala, true);
    assert.equal(plano.fala.modo, "selecao");
    assert.equal(plano.fala.arquivos.slice().sort().join("|"), [A1, A2].sort().join("|"));
    assert.equal(plano.selecao.slice().sort().join("|"), ORIGINAIS.slice().sort().join("|"),
      "o lote inteiro entra: quem é fala sai do movimento no motor, não aqui");
  });

test("dois disparos na mesma tick não criam dois lotes sobre o mesmo material",
  async function () {
    var amb = await pintar({});
    var dec = amb.VIBE.produzirDecupagem;
    dec.responder("movimento");
    dec.responder("movimento");
    await assentar();
    assert.equal(amb.chamadas.disparar.length, 1,
      "o 2º lote ficaria órfão: ele não entra no armário de lotes de material");
    assert.equal(amb.chamadas.disparar[0].idLote,
      amb.VIBE.produzirDecupagem.dados().lote.idLote, "um plano só, e é o que a etapa acompanha");
  });

test("plano ilegível no boot não rebaixa a etapa pra pronto-para-disparar",
  async function () {
    var amb = await pintar({
      lerFalha: "arquivo de plano ilegível",
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } }
    });
    var txt = lido(amb);
    assert.equal(botaoPorTexto(corpoDecup(amb), "Decupar o movimento"), null,
      "oferecer o CTA de novo convidaria a um segundo lote sobre o mesmo material");
    assert.equal(botaoPorTexto(corpoDecup(amb), "Confirmar"), null);
    assert.ok(txt.indexOf("não consegui ler o andamento") >= 0, txt);
    assert.ok(botaoPorTexto(corpoDecup(amb), "conferir de novo"), txt);
    assert.equal(amb.chamadas.disparar.length, 0);
  });

// ============================================================ estados com copy REAL
test("sem proxies: o copy REAL do motor, e nada é disparado", async function () {
  var amb = await pintar({ varredura: varreduraParcial() });
  botaoPorTexto(corpoDecup(amb), "Só movimento").click();
  await assentar();
  assert.equal(amb.chamadas.disparar.length, 0, "o motor recusaria — a tela recusa antes");
  assert.ok(lido(amb).indexOf(
    "A decupagem de movimento precisa de proxies: marque PROXY.") >= 0, lido(amb));
  var cta = botaoPorTexto(corpoDecup(amb), "Decupar o movimento");
  assert.ok(cta && cta.disabled === true,
    "o CTA fica apagado COM o motivo escrito, nunca clicável-mas-inerte");
  // e o motivo aparece UMA vez só: a linha já mostra a trava da etapa
  assert.equal(lido(amb).split("precisa de proxies").length - 1, 1, lido(amb));
});

test("sem o componente Narrativa: o copy REAL do motor no braço da fala",
  async function () {
    var amb = await pintar({ narrativa: false });
    botaoPorTexto(corpoDecup(amb), "Movimento + fala").click();
    await assentar();
    botaoPorTexto(corpoDecup(amb), "Eu aponto quais são").click();
    await assentar();
    voltarDoExplorer(amb, [A1]);
    await assentar();
    botaoPorTexto(corpoDecup(amb), "Confirmar").click();
    await assentar();
    assert.equal(amb.chamadas.disparar.length, 0);
    assert.ok(lido(amb).indexOf(
      "A decupagem de fala precisa do componente Narrativa: baixe em Ajustes ▸ Componentes remotos.") >= 0,
    lido(amb));
  });

test("pulados: o copy REAL do motor com a ação de 1 clique que já existe",
  async function () {
    var amb = await pintar({
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: true, modoFala: "selecao", arquivos: [A3], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } },
      planoDecup: planoDecup({
        etapas: { backup: false, proxies: false, movimento: true, fala: true },
        fala: { modo: "selecao", arquivos: [A3] },
        saidas: {
          movimento_fala_pulados: [A3],
          resumo_movimento: { pulado: "1 arquivo pulado — é fala. Analisá-lo encheria o acervo de takes de gente falando." },
          resumo_fala: { ouro: { takes: 8, min: 3.1 }, variacao: { takes: 0, min: 0 },
            duvida: { takes: 0, min: 0 }, lixo: { takes: 0, min: 0 } }
        }
      })
    });
    var txt = lido(amb);
    assert.ok(txt.indexOf("é fala. Analisá-lo encheria o acervo de takes de gente falando.") >= 0, txt);
    var b = botaoPorTexto(corpoDecup(amb), "Analisar movimento neles também");
    assert.ok(b, txt);
    b.click();
    await assentar();
    assert.equal(amb.chamadas.movimentoNasFalas.length, 1,
      "a ação reusa a porta que já existe (corrente.movimentoNasFalas)");
  });

test("movimento concluído deixando os takes de fala de fora: a mesma ação, do motor",
  async function () {
    // é o caso NORMAL do braço recomendado — o motor termina o movimento nos
    // outros arquivos e oferece analisar também os que foram pra transcrição
    var amb = await pintar({
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: true, modoFala: "selecao", arquivos: [A3], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } },
      planoDecup: planoDecup({
        etapas: { backup: false, proxies: false, movimento: true, fala: true },
        fala: { modo: "selecao", arquivos: [A3] },
        saidas: {
          movimento_fala_pulados: [A3],
          resumo_movimento: { ouro: { takes: 12, min: 3 }, variacao: { takes: 4, min: 1 },
            duvida: { takes: 1, min: 0.2 }, lixo: { takes: 2, min: 0.5 } },
          resumo_fala: { ouro: { takes: 8, min: 3.1 }, variacao: { takes: 0, min: 0 },
            duvida: { takes: 0, min: 0 }, lixo: { takes: 0, min: 0 } }
        }
      })
    });
    assert.equal(amb.VIBE.produzir.dados().etapas.decup.estado, "verde");
    var b = botaoPorTexto(corpoDecup(amb), "Analisar movimento neles também");
    assert.ok(b, lido(amb));
    b.click();
    await assentar();
    assert.equal(amb.chamadas.movimentoNasFalas.length, 1);
    assert.equal(amb.chamadas.retomar.length, 0, "aqui não é retomar: é o plano dos pulados");
  });

// ============================================================ rodando e falha
test("rodando: progresso arquivo a arquivo, com os estados REAIS do plano",
  async function () {
    var amb = await pintar({
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } },
      planoDecup: planoDecup({
        estado: { fase: "movimento", erro: null, porArquivo: {},
          progresso: { feitos: 2, total: 3, atual: "A002.MP4", detalhe: "analisando fontes" },
          itens: [
            { id: "A001", nome: "A001.MP4", estado: "movimento_ok" },
            { id: "A002", nome: "A002.MP4", estado: "aguardando" },
            { id: "A003", nome: "A003.MP4", estado: "cache" }
          ] }
      })
    });
    var txt = lido(amb);
    assert.ok(txt.indexOf("Decupando movimento") >= 0, "o rótulo REAL da fase (largada.js)");
    assert.ok(txt.indexOf("A002.MP4") >= 0, "o arquivo da vez, não uma barra muda");
    assert.ok(txt.indexOf("2") >= 0 && txt.indexOf("3") >= 0);
    assert.equal(amb.VIBE.produzir.dados().etapas.decup.estado, "rodando");
  });

test("decupagem no Manual: cancelar fica no progresso e sinaliza só o lote atual",
  async function () {
    var amb = await pintar({
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } },
      planoDecup: planoDecup({
        estado: { fase: "movimento", erro: null, porArquivo: {},
          progresso: { feitos: 1, total: 3, atual: "A002.MP4", detalhe: "analisando" },
          itens: [] }
      })
    });
    var progresso = porClasse(corpoDecup(amb), "pzd-progresso")[0];
    var cancelar = botaoPorTexto(corpoDecup(amb), "Cancelar decupagem");
    assert.ok(progresso && cancelar && cancelar.parentNode === progresso);
    cancelar.click();
    cancelar.click();
    await assentar();
    assert.equal(amb.chamadas.cancelar.length, 1, "duplo clique não duplica o sinal");
    assert.equal(amb.chamadas.cancelar[0].idLote, "lote-decup");
    var cancelando = botaoPorTexto(corpoDecup(amb), "Cancelando…");
    assert.ok(cancelando && cancelando.disabled);
  });

test("falha parcial: os números REAIS do plano e o «tentar de novo» de 1 clique",
  async function () {
    var amb = await pintar({
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } },
      planoDecup: planoDecup({
        estado: { fase: "erro", erro: "a análise parou", porArquivo: {},
          itens: [
            { id: "A001", nome: "A001.MP4", estado: "ritmo_ok" },
            { id: "A002", nome: "A002.MP4", estado: "erro" },
            { id: "A003", nome: "A003.MP4", estado: "erro" }
          ] },
        saidas: { resumo_movimento: { erro: "terminou com código 1" } }
      })
    });
    var txt = lido(amb);
    assert.ok(txt.indexOf("2 arquivos falharam") >= 0, txt);
    assert.ok(txt.indexOf("1 seguiu") >= 0 || txt.indexOf("os outros 1") >= 0, txt);
    var b = botaoPorTexto(corpoDecup(amb), "tentar de novo os 2");
    assert.ok(b, txt);
    b.click();
    await assentar();
    assert.equal(amb.chamadas.retomar.length, 1,
      "retomar o MESMO plano: o que já ficou pronto vem do cache, não é refeito");
  });

test("retomada recusada rele o lote antes de mostrar a resposta", async function () {
  var opcoes = {
    retomarFalha: "A preparacao ja esta em andamento.",
    memoria: { devProduzir: true, produzir: { decupagem: {
      temFala: false, modoFala: "", arquivos: [], confirmado: true,
      lote: { destino: DESTINO, idLote: "lote-decup" } } } },
    planoDecup: planoDecup({
      estado: { fase: "erro", erro: "estado velho", porArquivo: {}, itens: [] },
      saidas: { resumo_movimento: { erro: "estado velho" } }
    })
  };
  var amb = await pintar(opcoes);
  opcoes.planoDecup = planoDecup({
    saidas: {
      resumo_movimento: { ouro: { takes: 4, min: 1 }, variacao: { takes: 0, min: 0 },
        duvida: { takes: 0, min: 0 }, lixo: { takes: 0, min: 0 } }
    }
  });

  botaoPorTexto(corpoDecup(amb), "tentar de novo").click();
  await assentar();

  assert.equal(amb.VIBE.produzirDecupagem.dados().plano.estado.fase, "concluida",
    "a resposta da retomada nao pode congelar a fotografia velha");
  assert.equal(amb.VIBE.produzir.dados().etapas.decup.estado, "verde");
  assert.ok(lido(amb).indexOf("A preparacao ja esta em andamento.") >= 0,
    "a recusa continua visivel, mas junto do estado atual");
});

test("movimento aterrissa e a fala fica pendente quando a Narrativa falha",
  async function () {
    var xmlMovimento = DESTINO + "\\_decupar\\DECUPADO_OURO.xml";
    var amb = await pintar({
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: true, modoFala: "auto", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } },
      planoDecup: planoDecup({
        etapas: { backup: false, proxies: false, movimento: true, fala: true },
        saidas: {
          xmls: [xmlMovimento],
          resumo_movimento: { ouro: { takes: 4, min: 1 }, variacao: { takes: 0, min: 0 },
            duvida: { takes: 0, min: 0 }, lixo: { takes: 1, min: 0.2 } },
          resumo_fala: { indisponivel: "componente de fala nao instalado nesta maquina" }
        }
      })
    });
    await assentar();

    assert.equal(amb.VIBE.produzir.dados().etapas.decup.estado, "verde",
      "a fala nao pode sequestrar o resultado pronto de movimento");
    assert.equal(amb.chamadas.importarXmls.length, 1);
    assert.equal(amb.chamadas.importarXmls[0].xmls.join("|"), xmlMovimento);
    var instalar = botaoPorTexto(corpoDecup(amb), "Instalar Narrativa");
    assert.ok(instalar, lido(amb));
    instalar.click();
    await assentar();
    assert.deepEqual(amb.chamadas.buscarNarrativa, ["narrativa-runtime"]);
    assert.equal(lido(amb).split("componente de fala nao instalado nesta maquina").length - 1, 1,
      "a causa aparece uma vez so, dentro da pendencia acionavel");
    var tentarFala = botaoPorTexto(corpoDecup(amb), "Tentar só a fala");
    assert.ok(tentarFala, lido(amb));
    tentarFala.click();
    await assentar();
    assert.equal(amb.chamadas.retomar.length, 1,
      "a retomada do mesmo lote reaproveita o movimento e mede so o elo falho");
  });

test("fala sozinha continua falha quando nao entrega resultado", async function () {
  var amb = await pintar({
    memoria: { devProduzir: true, produzir: { decupagem: {
      temFala: true, modoFala: "auto", arquivos: [], confirmado: true,
      lote: { destino: DESTINO, idLote: "lote-decup" } } } },
    planoDecup: planoDecup({
      etapas: { backup: false, proxies: false, movimento: false, fala: true },
      saidas: { resumo_fala: { indisponivel: "componente de fala nao instalado" } }
    })
  });
  assert.equal(amb.VIBE.produzir.dados().etapas.decup.estado, "falhou");
  assert.equal(amb.chamadas.importarXmls.length, 0);
});

test("elo pulado nao mascara a falha do unico elo que deveria entregar", async function () {
  var amb = await pintar({
    memoria: { devProduzir: true, produzir: { decupagem: {
      temFala: true, modoFala: "auto", arquivos: [], confirmado: true,
      lote: { destino: DESTINO, idLote: "lote-decup" } } } },
    planoDecup: planoDecup({
      etapas: { backup: false, proxies: false, movimento: true, fala: true },
      saidas: {
        resumo_movimento: { pulado: "nenhum proxy pronto" },
        resumo_fala: { indisponivel: "componente de fala nao instalado" }
      }
    })
  });
  assert.equal(amb.VIBE.produzir.dados().etapas.decup.estado, "falhou");
  assert.equal(amb.chamadas.importarXmls.length, 0);
});

// ============================================================ verde reaberto (R3/R12)
test("verde: reabre na MARCAÇÃO (a lista viva), com o toggle honesto do R12",
  async function () {
    var amb = await pintar({
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: true, modoFala: "selecao", arquivos: [A3], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_01"] } } },
      planoDecup: planoDecup({
        etapas: { backup: false, proxies: false, movimento: true, fala: true },
        fala: { modo: "selecao", arquivos: [A3] },
        saidas: {
          xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO.xml"],
          resumo_movimento: { ouro: { takes: 43, min: 12.4 }, variacao: { takes: 81, min: 21 },
            duvida: { takes: 29, min: 7.7 }, lixo: { takes: 67, min: 18.2 } },
          resumo_fala: { ouro: { takes: 8, min: 3.1 }, variacao: { takes: 0, min: 0 },
            duvida: { takes: 0, min: 0 }, lixo: { takes: 0, min: 0 } }
        }
      })
    });
    assert.equal(amb.VIBE.produzir.dados().etapas.decup.estado, "verde");
    var txt = lido(amb);
    assert.ok(txt.indexOf("A003.MP4") >= 0, "R3: o objeto da etapa é a marcação dos takes");
    assert.ok(txt.indexOf("43") >= 0, "os números REAIS do resumo do motor");
    assert.ok(botaoPorTexto(corpoDecup(amb), "＋ marcar mais"));
    var t = botaoPorTexto(corpoDecup(amb), "mudar take de lado");
    assert.ok(t, txt);
    assert.ok(String(t.title || "").indexOf("vale pra próxima rodada") >= 0,
      "R12: o rótulo não mente sobre o que já foi decupado");
    t.click();
    await assentar();
    assert.deepEqual(amb.VIBE.produzirDecupagem.dados().arquivosFala, [],
      "o arquivo volta pro pool de movimento (contrato do plano)");
    assert.ok(amb.chamadas.toasts.join(" ").indexOf("vale pra próxima rodada") >= 0);
    assert.equal(amb.chamadas.disparar.length, 0, "mudar de lado não refaz nada agora");
  });

// ============================================================ P13
test("zero ouro ainda explica os trechos, a duração e a categoria que entraram",
  async function () {
    var amb = await pintar({
      sequenciasProjeto: { ativa: "", ativaId: "", seqs: [
        { nome: "DECUPADO_OURO_01", id: "seq-lixo-01" }
      ] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } },
      planoDecup: planoDecup({
        saidas: {
          xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO.xml"],
          resumo_movimento: { ouro: { takes: 0, min: 0 },
            variacao: { takes: 0, min: 0 }, duvida: { takes: 0, min: 0 },
            lixo: { takes: 3, min: 0.3 } }
        }
      })
    });
    await assentar();

    var txt = lido(amb);
    assert.ok(txt.indexOf("3 trechos na sequência") >= 0, txt);
    assert.ok(txt.indexOf("0,3 min") >= 0, txt);
    assert.ok(txt.indexOf("3 lixo") >= 0, txt);
    assert.equal(amb.VIBE.produzir.dados().etapas.decup.resumo,
      "3 trechos de movimento");
  });

test("sequência confirmada no projeto conclui a aterrissagem e abre pelo ID",
  async function () {
    var amb = await pintar({
      sequenciasProjeto: { ativa: "", ativaId: "", seqs: [
        { nome: "DECUPADO_OURO_01", id: "seq-ouro-01" }
      ] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } },
      planoDecup: planoDecup({
        saidas: {
          xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO.xml"],
          resumo_movimento: { ouro: { takes: 3, min: 0.5 },
            variacao: { takes: 0, min: 0 }, duvida: { takes: 0, min: 0 },
            lixo: { takes: 0, min: 0 } }
        }
      })
    });
    await assentar();

    var txt = lido(amb);
    assert.equal(txt.indexOf("Ainda não entrou no projeto"), -1, txt);
    assert.ok(txt.indexOf("Sequência de decupagem no projeto") >= 0, txt);
    assert.equal(amb.chamadas.marcarAterrissagem.length, 1);

    botaoPorTexto(corpoDecup(amb), "Abrir a sequência de decupados").click();
    await assentar();
    assert.equal(amb.chamadas.ativarSeq.length, 1);
    assert.equal(amb.chamadas.ativarSeq[0].id, "seq-ouro-01");
    assert.equal(amb.chamadas.ativarSeq[0].nome, "DECUPADO_OURO_01");
  });

test("P13: os XMLs entram sem roubar o foco e 1 sequência abre direto",
  async function () {
    var amb = await pintar({
      sequenciasProjeto: { ativa: "", ativaId: "", seqs: [
        { nome: "DECUPADO_OURO_01", id: "seq-ouro-01" }
      ] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } },
      planoDecup: planoDecup({
        saidas: {
          xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO.xml"],
          resumo_movimento: { ouro: { takes: 43, min: 12.4 }, variacao: { takes: 81, min: 21 },
            duvida: { takes: 29, min: 7.7 }, lixo: { takes: 67, min: 18.2 } }
        }
      })
    });
    await assentar();
    assert.equal(amb.chamadas.importarXmls.length, 1, "a importação usa a porta que não ativa nada");
    assert.equal(amb.chamadas.importarXml.length, 0, "nada de importar ATIVANDO (roubaria o foco)");
    var b = botaoPorTexto(corpoDecup(amb), "Abrir a sequência de decupados");
    assert.ok(b, lido(amb));
    b.click();
    await assentar();
    assert.equal(amb.chamadas.ativarSeq.length, 1);
    assert.equal(amb.chamadas.ativarSeq[0].nome, "DECUPADO_OURO_01");
    assert.equal(amb.chamadas.ativarSeq[0].id, "seq-ouro-01");
  });

test("CTA recupera sequência ausente importando uma vez e abrindo uma vez depois",
  async function () {
    var chamadasProxy = 0;
    var amb = await pintar({
      sequenciasProjeto: function (tentativa) {
        if (tentativa === 2 || tentativa === 3) {
          return { ativa: "DECUPADO_OURO_01", ativaId: "seq-ouro-01", seqs: [
            { nome: "DECUPADO_OURO_01", id: "seq-ouro-01" }
          ] };
        }
        return { ativa: "", ativaId: "", seqs: [
          { nome: "DECUPADO_OURO_03", id: "seq-ouro-03" }
        ] };
      },
      ativarSeqImpl: function () {
        return Promise.resolve("DECUPADO_OURO_03");
      },
      importado: { importados: 1, falharam: 0, nomes: ["DECUPADO_OURO_03"] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_03"],
        referencias: [{ nome: "DECUPADO_OURO_03", id: "seq-ouro-03" }]
      } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO_03.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } }),
      antesDePintar: function (a) {
        a.VIBE.produzirProxies.conferir = function () {
          chamadasProxy++;
          return Promise.resolve(a.VIBE.produzirProxies.dados());
        };
      }
    });
    await assentar();

    botaoPorTexto(corpoDecup(amb), "Abrir a sequência de decupados").click();
    await assentar();

    assert.equal(amb.chamadas.importarXmls.length, 1,
      "o CTA usa uma única importação normal, sem reprocessar");
    assert.equal(amb.chamadas.ativarSeq.length, 1,
      "o preflight ausente importa antes da única abertura");
    assert.equal(chamadasProxy, 1, "o hook pós-import reata proxy uma vez");
    assert.equal(amb.VIBE.produzirDecupagem.dados().erro, "");
  });

test("CTA não importa quando ativar falha por outro motivo",
  async function () {
    var amb = await pintar({
      sequenciasProjeto: { ativa: "", ativaId: "", seqs: [
        { nome: "DECUPADO_OURO_03", id: "seq-ouro-03" }
      ] },
      ativarFalha: "não consegui abrir a sequência id seq-ouro-03",
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_03"] } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO_03.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } })
    });
    await assentar();

    botaoPorTexto(corpoDecup(amb), "Abrir a sequência de decupados").click();
    await assentar();

    assert.equal(amb.chamadas.ativarSeq.length, 1);
    assert.equal(amb.chamadas.importarXmls.length, 0);
    assert.ok(amb.VIBE.produzirDecupagem.dados().erro.indexOf("não consegui abrir") >= 0);
  });

test("CTA fail-closed quando importação não confirma alvo único no host",
  async function () {
    var amb = await pintar({
      sequenciasProjeto: function (tentativa) {
        if (tentativa === 1) {
          return { ativa: "", ativaId: "", seqs: [
            { nome: "DECUPADO_OURO_03", id: "seq-ouro-03" }
          ] };
        }
        if (tentativa === 2 || tentativa === 3) {
          return { ativa: "", ativaId: "", seqs: [] };
        }
        if (tentativa === 4) {
          return { ativa: "", ativaId: "", seqs: [
            { nome: "DECUPADO_OURO_03", id: "seq-ouro-03" }
          ] };
        }
        return { ativa: "", ativaId: "", seqs: [
          { nome: "DECUPADO_OURO_03", id: "node-repetido" },
          { nome: "DECUPADO_OUTRO", id: "node-repetido" }
        ] };
      },
      ativarFalha: "não achei a sequência id seq-ouro-03",
      importado: { importados: 1, falharam: 0, nomes: ["DECUPADO_OURO_03"] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_03"] } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO_03.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } })
    });
    await assentar();

    botaoPorTexto(corpoDecup(amb), "Abrir a sequência de decupados").click();
    await assentar();

    assert.equal(amb.chamadas.importarXmls.length, 1);
    assert.equal(amb.chamadas.ativarSeq.length, 0,
      "sem confirmação host não há segunda ativação nem loop");
    assert.ok(amb.VIBE.produzirDecupagem.dados().erro.indexOf("não apareceu") >= 0);
  });

test("CTA fail-closed em oracle malformado sem importar nem ativar",
  async function () {
    var amb = await pintar({
      sequenciasProjeto: function (tentativa) {
        if (tentativa === 1) {
          return { ativa: "", ativaId: "", seqs: [
            { nome: "DECUPADO_OURO_03", id: "seq-ouro-03" }
          ] };
        }
        return { ativa: "", ativaId: "", seqs: "quebrado" };
      },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_03"] } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO_03.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } })
    });
    await assentar();

    botaoPorTexto(corpoDecup(amb), "Abrir a sequência de decupados").click();
    await assentar();

    assert.equal(amb.chamadas.importarXmls.length, 0);
    assert.equal(amb.chamadas.ativarSeq.length, 0);
    assert.ok(amb.VIBE.produzirDecupagem.dados().erro.indexOf("confirmar") >= 0);
  });

test("CTA fail-closed quando listar host rejeita",
  async function () {
    var amb = await pintar({
      listarSeqsFalha: "oracle indisponível",
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_03"] } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO_03.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } })
    });
    await assentar();

    botaoPorTexto(corpoDecup(amb), "Abrir a sequência de decupados").click();
    await assentar();

    assert.equal(amb.chamadas.importarXmls.length, 0);
    assert.equal(amb.chamadas.ativarSeq.length, 0);
    assert.ok(amb.VIBE.produzirDecupagem.dados().erro.indexOf("confirmar") >= 0);
  });

test("CTA recupera corrida só após oracle confirmar ausência",
  async function () {
    var chamadasProxy = 0;
    var amb = await pintar({
      sequenciasProjeto: function (tentativa) {
        if (tentativa === 3 || tentativa === 4) {
          return { ativa: "", ativaId: "", seqs: [] };
        }
        return { ativa: "", ativaId: "", seqs: [
          { nome: "DECUPADO_OURO_03", id: "seq-ouro-03" }
        ] };
      },
      ativarSeqImpl: function (alvo, tentativa) {
        if (tentativa === 1) { return Promise.reject(new Error("corrida no host")); }
        return Promise.resolve("DECUPADO_OURO_03");
      },
      importado: { importados: 1, falharam: 0, nomes: ["DECUPADO_OURO_03"] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_03"] } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO_03.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } }),
      antesDePintar: function (a) {
        a.VIBE.produzirProxies.conferir = function () {
          chamadasProxy++;
          return Promise.resolve(a.VIBE.produzirProxies.dados());
        };
      }
    });
    await assentar();

    botaoPorTexto(corpoDecup(amb), "Abrir a sequência de decupados").click();
    await assentar();

    assert.equal(amb.chamadas.importarXmls.length, 1);
    assert.equal(amb.chamadas.ativarSeq.length, 2);
    assert.equal(chamadasProxy, 1);
    assert.equal(amb.VIBE.produzirDecupagem.dados().erro, "");
  });

test("CTA aborta sem importar se lote muda no mesmo projeto durante listar host",
  async function () {
    var resolverLista;
    var listaPendente = new Promise(function (resolve) { resolverLista = resolve; });
    var amb = await pintar({
      sequenciasProjeto: function (tentativa) {
        if (tentativa === 2) { return listaPendente; }
        return { ativa: "", ativaId: "", seqs: [
          { nome: "DECUPADO_OURO_03", id: "seq-ouro-03" }
        ] };
      },
      memoria: { devProduzir: true, produzir: { decupagem: {
        material: DESTINO, temFala: false, modoFala: "", arquivos: [],
        confirmado: true, lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_03"] } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO_03.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } })
    });
    await assentar();

    botaoPorTexto(corpoDecup(amb), "Abrir a sequência de decupados").click();
    await assentar();
    amb.VIBE.produzirBrutos.dados = function () {
      return { origem: "pasta", pasta: DESTINO_2, plano: null,
        lista: ORIGINAIS_2.map(function (c) { return { caminho: c }; }),
        sel: { marcados: { 0: true, 1: true }, ancora: 0 } };
    };
    amb.VIBE.produzirEtapas.decup.materialMudou(DESTINO_2);
    var memoriasDepoisDaTroca = amb.chamadas.memoria.length;
    resolverLista({ ativa: "", ativaId: "", seqs: [
      { nome: "DECUPADO_OURO_03", id: "seq-ouro-03" }
    ] });
    await assentar();

    var atual = amb.VIBE.produzirDecupagem.dados();
    assert.equal(amb.chamadas.importarXmls.length, 0);
    assert.equal(amb.chamadas.ativarSeq.length, 0,
      "callback do lote antigo não pode ativar no contexto novo");
    assert.equal(amb.chamadas.memoria.length, memoriasDepoisDaTroca,
      "callback stale não pode persistir mutação");
    assert.equal(atual.material, DESTINO_2);
    assert.equal(atual.lote, null);
    assert.deepEqual(atual.sequencias, []);
    assert.equal(atual.erro, "");
  });

test("CTA aborta após importar se lote muda no mesmo projeto durante importarXmls",
  async function () {
    var resolverImportacao;
    var importacaoPendente = new Promise(function (resolve) {
      resolverImportacao = resolve;
    });
    var chamadasProxy = 0;
    var amb = await pintar({
      sequenciasProjeto: function (tentativa) {
        if (tentativa === 1 || tentativa >= 4) {
          return { ativa: "", ativaId: "", seqs: [
            { nome: "DECUPADO_OURO_03", id: "seq-ouro-03" }
          ] };
        }
        return { ativa: "", ativaId: "", seqs: [] };
      },
      importarXmlsPendente: function () { return importacaoPendente; },
      memoria: { devProduzir: true, produzir: { decupagem: {
        material: DESTINO, temFala: false, modoFala: "", arquivos: [],
        confirmado: true, lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_03"] } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO_03.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } }),
      antesDePintar: function (a) {
        a.VIBE.produzirProxies.conferir = function () {
          chamadasProxy++;
          return Promise.resolve(a.VIBE.produzirProxies.dados());
        };
      }
    });
    await assentar();

    botaoPorTexto(corpoDecup(amb), "Abrir a sequência de decupados").click();
    await assentar();
    assert.equal(amb.chamadas.importarXmls.length, 1,
      "a importação antiga precisa estar em voo antes da troca");
    assert.equal(amb.chamadas.ativarSeq.length, 0);

    amb.VIBE.produzirBrutos.dados = function () {
      return { origem: "pasta", pasta: DESTINO_2, plano: null,
        lista: ORIGINAIS_2.map(function (c) { return { caminho: c }; }),
        sel: { marcados: { 0: true, 1: true }, ancora: 0 } };
    };
    amb.VIBE.produzirEtapas.decup.materialMudou(DESTINO_2);
    var memoriasDepoisDaTroca = amb.chamadas.memoria.length;
    resolverImportacao({ importados: 1, falharam: 0,
      nomes: ["DECUPADO_OURO_03"] });
    await assentar();

    var atual = amb.VIBE.produzirDecupagem.dados();
    assert.equal(amb.chamadas.importarXmls.length, 1, "zero segunda importação");
    assert.equal(amb.chamadas.listarSeqs.length, 3,
      "settlement stale não pode relistar no contexto novo");
    assert.equal(amb.chamadas.ativarSeq.length, 0,
      "settlement stale não pode ativar no contexto novo");
    assert.equal(chamadasProxy, 0);
    assert.equal(amb.chamadas.memoria.length, memoriasDepoisDaTroca,
      "settlement stale não pode persistir mutação");
    assert.equal(atual.material, DESTINO_2);
    assert.equal(atual.lote, null);
    assert.deepEqual(atual.sequencias, []);
    assert.equal(atual.erro, "");
  });

test("retomada limpa sequência stale ausente no host e continua a importação",
  async function () {
    var chamadasProxy = 0;
    var importacoesVistas = [];
    var amb = await pintar({
      sequenciasProjeto: function (tentativa) {
        if (tentativa === 1) {
          return { ativa: "DECUPADO_OURO_01", ativaId: "seq-ouro-01", seqs: [
            { nome: "DECUPADO_OURO_01", id: "seq-ouro-01" }
          ] };
        }
        return { ativa: "DECUPADO_OURO_01", ativaId: "seq-ouro-01", seqs: [
          { nome: "DECUPADO_OURO_01", id: "seq-ouro-01" },
          { nome: "DECUPADO_OURO_03", id: "seq-ouro-03" }
        ] };
      },
      importado: { importados: 1, falharam: 0, nomes: ["DECUPADO_OURO_03"] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_03"] } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO_03.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } }),
      antesDePintar: function (a) {
        a.VIBE.produzirProxies.conferir = function () {
          chamadasProxy++;
          importacoesVistas.push(a.chamadas.importarXmls.length);
          return Promise.resolve(a.VIBE.produzirProxies.dados());
        };
      }
    });
    await assentar();

    assert.equal(amb.chamadas.importarXmls.length, 1,
      "host sem a sequência memorizada precisa importar o XML existente");
    assert.deepEqual(amb.VIBE.produzirDecupagem.dados().sequencias,
      ["DECUPADO_OURO_03"]);
    assert.equal(amb.VIBE.produzirDecupagem.dados().lote.idLote, "lote-decup",
      "a recuperação não pode limpar lote ou plano verde");
    assert.equal(chamadasProxy, 1,
      "o hook 266 roda uma vez depois da importação terminal reconciliada");
    assert.deepEqual(importacoesVistas, [1]);
  });

test("retomada fail-closed preserva memória quando listar sequências falha",
  async function () {
    var chamadasProxy = 0;
    var amb = await pintar({
      listarSeqsFalha: "host indisponível",
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_03"] } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO_03.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } }),
      antesDePintar: function (a) {
        a.VIBE.produzirProxies.conferir = function () {
          chamadasProxy++;
          return Promise.resolve(null);
        };
      }
    });
    await assentar();

    assert.equal(amb.chamadas.importarXmls.length, 0);
    assert.deepEqual(amb.VIBE.produzirDecupagem.dados().sequencias,
      ["DECUPADO_OURO_03"], "falha do oracle não autoriza rebaixar memória");
    assert.equal(chamadasProxy, 0);
  });

test("callback stale após await não importa XML do lote nem projeto anteriores",
  async function () {
    var resolverHost;
    var hostPendente = new Promise(function (resolve) { resolverHost = resolve; });
    var chamadasProxy = 0;
    var amb = await pintar({
      sequenciasProjeto: function () { return hostPendente; },
      memoria: { devProduzir: true, produzir: { decupagem: {
        material: DESTINO, temFala: false, modoFala: "", arquivos: [],
        confirmado: true, lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_03"] } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO_03.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } }),
      antesDePintar: function (a) {
        a.VIBE.produzirProxies.conferir = function () {
          chamadasProxy++;
          return Promise.resolve(null);
        };
      }
    });

    amb.VIBE.estado.projetoAtual = function () { return "proj-2"; };
    amb.VIBE.produzirBrutos.dados = function () {
      return { origem: "pasta", pasta: DESTINO_2, plano: null,
        lista: ORIGINAIS_2.map(function (c) { return { caminho: c }; }),
        sel: { marcados: { 0: true, 1: true }, ancora: 0 } };
    };
    amb.VIBE.produzirEtapas.decup.materialMudou(DESTINO_2);
    resolverHost({ ativa: "", ativaId: "", seqs: [] });
    await assentar();

    assert.equal(amb.chamadas.importarXmls.length, 0,
      "o callback antigo não pode importar XML depois da troca de contexto");
    assert.equal(chamadasProxy, 0);
    assert.equal(amb.VIBE.produzirDecupagem.dados().material, DESTINO_2);
    assert.equal(amb.VIBE.produzirDecupagem.dados().lote, null);
    assert.deepEqual(amb.VIBE.produzirDecupagem.dados().sequencias, []);
  });

test("settlement stale de importarXmls baixa só a flag da tentativa dona",
  async function () {
    var resolverImportacao;
    var importacaoPendente = new Promise(function (resolve) {
      resolverImportacao = resolve;
    });
    var chamadasProxy = 0;
    var amb = await pintar({
      importarXmlsPendente: function () { return importacaoPendente; },
      memoria: { devProduzir: true, produzir: { decupagem: {
        material: DESTINO, temFala: false, modoFala: "", arquivos: [],
        confirmado: true, lote: { destino: DESTINO, idLote: "lote-decup" }
      } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO_03.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } }),
      antesDePintar: function (a) {
        a.VIBE.produzirProxies.conferir = function () {
          chamadasProxy++;
          return Promise.resolve(null);
        };
      }
    });
    assert.equal(amb.VIBE.produzirDecupagem.dados().importando, true);

    amb.VIBE.estado.projetoAtual = function () { return "proj-2"; };
    resolverImportacao({ importados: 1, falharam: 0,
      nomes: ["DECUPADO_OURO_03"] });
    await assentar();

    assert.equal(amb.VIBE.produzirDecupagem.dados().importando, false,
      "a tentativa antiga precisa liberar a própria flag mesmo stale");
    assert.deepEqual(amb.VIBE.produzirDecupagem.dados().sequencias, [],
      "o resultado antigo não pode entrar no estado do projeto novo");
    assert.equal(amb.chamadas.listarSeqs.length, 0,
      "stale não pode seguir para reconcile");
    assert.equal(chamadasProxy, 0, "stale não pode chegar ao hook de proxy");
  });

test("IDs duplicados no oracle são inconclusivos e não concluem aterrissagem",
  async function () {
    var amb = await pintar({
      sequenciasProjeto: { ativa: "", ativaId: "", seqs: [
        { nome: "DECUPADO_OURO_03", id: "node-repetido" },
        { nome: "DECUPADO_FALA_03", id: "node-repetido" }
      ] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: true, modoFala: "selecao", arquivos: [A3], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_03", "DECUPADO_FALA_03"] } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO_03.xml",
          DESTINO + "\\_decupar\\DECUPADO_FALA_03.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } })
    });
    await assentar();

    assert.equal(amb.chamadas.importarXmls.length, 0);
    assert.equal(amb.chamadas.marcarAterrissagem.length, 0,
      "nodeId duplicado não prova duas sequências distintas");
    assert.deepEqual(amb.VIBE.produzirDecupagem.dados().sequencias,
      ["DECUPADO_OURO_03", "DECUPADO_FALA_03"]);
  });

test("proxy pronto antes do ProjectItem é reconferido uma vez depois da importação",
  async function () {
    var chamadas = 0;
    var importacoesVistas = [];
    var amb = await pintar({
      sequenciasProjeto: { ativa: "", ativaId: "", seqs: [
        { nome: "DECUPADO_OURO_01", id: "seq-ouro-01" }
      ] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } }),
      antesDePintar: function (a) {
        a.VIBE.produzirProxies.conferir = function () {
          chamadas++;
          importacoesVistas.push(a.chamadas.importarXmls.length);
          return Promise.resolve(a.VIBE.produzirProxies.dados());
        };
      }
    });
    await assentar();

    assert.equal(amb.chamadas.importarXmls.length, 1);
    assert.equal(chamadas, 1,
      "uma importação efetiva abre no máximo uma tentativa pós-import");
    assert.deepEqual(importacoesVistas, [1],
      "o ProjectItem precisa existir antes da nova tentativa de attach");
  });

test("reconciliação sem sequência confirmada não tenta anexar proxy",
  async function () {
    var chamadas = 0;
    var amb = await pintar({
      sequenciasProjeto: { ativa: "", ativaId: "", seqs: [] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } }),
      antesDePintar: function (a) {
        a.VIBE.produzirProxies.conferir = function () {
          chamadas++;
          return Promise.resolve(a.VIBE.produzirProxies.dados());
        };
      }
    });
    await assentar();

    assert.equal(amb.chamadas.importarXmls.length, 1,
      "a importação concluída não é rebaixada");
    assert.deepEqual(amb.VIBE.produzirDecupagem.dados().sequencias,
      ["DECUPADO_OURO_01"]);
    assert.equal(chamadas, 0,
      "sem ProjectItem confirmado, o attach ainda não tem alvo seguro");
    assert.equal(amb.chamadas.toasts.some(function (m) {
      return m.indexOf("proxy") >= 0;
    }), false, "não deve haver aviso falso de proxy se o attach nem começou");
  });

test("contrato pós-import aguarda o terminal sem reentrar nem alterar estado no no-op",
  function () {
    var fonte = fs.readFileSync(path.join(__dirname,
      "../js/v4/produzir-decupagem.js"), "utf8");
    var inicio = fonte.indexOf("function reatarProxiesDepoisDaImportacao");
    assert.ok(inicio >= 0, "falta a fronteira pós-import que reata os proxies");
    var fim = fonte.indexOf("function importarDecupados", inicio);
    var helper = fonte.slice(inicio, fim);
    var importar = fonte.slice(fim,
      fonte.indexOf("// ------------------------------------------------------------- janelas do sistema"));

    assert.match(helper, /if \(!p \|\| !p\.conferir \|\| !d \|\| !str\(d\.material\)\)/,
      "módulo ou material ausente precisa ser no-op");
    assert.equal(helper.indexOf("estado."), -1,
      "o no-op pós-import não altera estado da Decupagem");
    assert.match(importar,
      /return reconciliarSequencias\(contexto\)\.then\(function \(ok\) \{\s*if \(!contextoDaImportacaoAindaAtual\(contexto\) \|\| !ok\) \{ return null; \}\s*return reatarProxiesDepoisDaImportacao\(contexto\);\s*\}\)\.then/,
      "só o reconcile verdadeiro pode abrir a reconferência terminal");
    assert.equal((importar.match(/reatarProxiesDepoisDaImportacao\(contexto\)/g) || []).length, 1,
      "sem recursão nem segunda tentativa pós-import");
  });

test("material de proxy ausente é no-op sem chamada nem mutação",
  async function () {
    var chamadas = 0;
    var snapshot = null;
    var amb = await pintar({
      sequenciasProjeto: { ativa: "", ativaId: "", seqs: [
        { nome: "DECUPADO_OURO_01", id: "seq-ouro-01" }
      ] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } }),
      antesDePintar: function (a) {
        snapshot = a.VIBE.produzirProxies.dados();
        snapshot.material = "";
        a.VIBE.produzirProxies.dados = function () {
          return JSON.parse(JSON.stringify(snapshot));
        };
        a.VIBE.produzirProxies.conferir = function () {
          chamadas++;
          return Promise.resolve(null);
        };
      }
    });
    await assentar();

    assert.equal(amb.chamadas.importarXmls.length, 1);
    assert.equal(chamadas, 0);
    assert.deepEqual(amb.VIBE.produzirProxies.dados(), snapshot);
  });

test("rejeição pós-import mantém sucesso com aviso honesto",
  async function () {
    var amb = await pintar({
      sequenciasProjeto: { ativa: "", ativaId: "", seqs: [
        { nome: "DECUPADO_OURO_01", id: "seq-ouro-01" }
      ] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } },
      planoDecup: planoDecup({ saidas: {
        xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO.xml"],
        resumo_movimento: { ouro: { takes: 5, min: 1 } }
      } }),
      antesDePintar: function (a) {
        a.VIBE.produzirProxies.conferir = function () {
          return Promise.reject(new Error("attach indisponível"));
        };
      }
    });
    await assentar();

    assert.equal(amb.chamadas.importarXmls.length, 1);
    assert.deepEqual(amb.VIBE.produzirDecupagem.dados().sequencias,
      ["DECUPADO_OURO_01"], "a sequência importada continua concluída");
    assert.equal(amb.VIBE.produzirDecupagem.dados().erro, "",
      "falha de proxy não pode rebaixar a importação concluída");
    assert.ok(amb.chamadas.toasts.some(function (m) {
      return m.indexOf("sequência entrou") >= 0 && m.indexOf("proxy") >= 0;
    }), "a falha isolada precisa de mensagem recuperável e honesta");
  });

test("B12: 6 takes ouro registram o manifesto mesmo com fala pulada e após reload",
  async function () {
    var xml = DESTINO + "\\_decupar\\DECUPADO_OURO.xml";
    var manifesto = "D:/EVENTOS/formatura/_decupar/DECUPADO_OURO_manifest.json";
    var amb = await pintar({
      sequenciasProjeto: { ativa: "DECUPADO_OURO_01", ativaId: "seq-ouro-01", seqs: [
        { nome: "DECUPADO_OURO_01", id: "seq-ouro-01" }
      ] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_01"] } } },
      planoDecup: planoDecup({
        saidas: {
          xmls: [xml],
          resumo_movimento: { ouro: { takes: 6, min: 1.2 }, variacao: { takes: 0, min: 0 },
            duvida: { takes: 0, min: 0 }, lixo: { takes: 0, min: 0 } },
          resumo_fala: { pulado: "nenhuma fala marcada" }
        }
      })
    });
    await assentar();
    var registros = amb.chamadas.memoria.filter(function (p) {
      return p && p.decupagens && p.decupagens.movimento;
    });
    assert.equal(amb.chamadas.importarXmls.length, 0,
      "o reload não pode duplicar a sequência já importada");
    assert.equal(registros.length, 1,
      "a etapa verde precisa ligar seus takes à memória lida pelo resumo");
    assert.equal(registros[0].decupagens.movimento, manifesto);
    assert.equal(registros[0].acervos["CARTAO A"], manifesto,
      "o resumo recebe o nome do evento, não o rótulo técnico da rodada");
  });

test("P13 híbrido: várias sequências viram lista com um botão por item",
  async function () {
    var amb = await pintar({
      sequenciasProjeto: { ativa: "", ativaId: "", seqs: [
        { nome: "DECUPADO_OURO_01", id: "seq-ouro-01" },
        { nome: "DECUPADO_FALA_01", id: "seq-fala-01" }
      ] },
      importado: { importados: 2, falharam: 0, nomes: ["DECUPADO_OURO_01", "DECUPADO_FALA_01"] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: true, modoFala: "selecao", arquivos: [A3], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" } } } },
      planoDecup: planoDecup({
        etapas: { backup: false, proxies: false, movimento: true, fala: true },
        fala: { modo: "selecao", arquivos: [A3] },
        saidas: {
          xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO.xml",
            DESTINO + "\\_decupar\\DECUPADO_FALA.xml"],
          resumo_movimento: { ouro: { takes: 43, min: 12.4 }, variacao: { takes: 81, min: 21 },
            duvida: { takes: 29, min: 7.7 }, lixo: { takes: 67, min: 18.2 } },
          resumo_fala: { ouro: { takes: 8, min: 3.1 }, variacao: { takes: 0, min: 0 },
            duvida: { takes: 0, min: 0 }, lixo: { takes: 0, min: 0 } }
        }
      })
    });
    await assentar();
    var txt = lido(amb);
    assert.ok(txt.indexOf("DECUPADO_OURO_01") >= 0 && txt.indexOf("DECUPADO_FALA_01") >= 0, txt);
    assert.equal(botaoPorTexto(corpoDecup(amb), "Abrir a sequência de decupados"), null,
      "com várias, o botão único mentiria sobre qual abriria");
    var abrir = tags(corpoDecup(amb), "button").filter(function (b) {
      return texto(b).indexOf("abrir") >= 0;
    });
    assert.ok(abrir.length >= 2, txt);
    abrir[1].click();
    await assentar();
    assert.equal(amb.chamadas.ativarSeq.length, 1);
    assert.equal(amb.chamadas.ativarSeq[0].nome, "DECUPADO_FALA_01");
    assert.equal(amb.chamadas.ativarSeq[0].id, "seq-fala-01");
  });

test("as sequências já importadas não são importadas de novo no reload",
  async function () {
    var amb = await pintar({
      sequenciasProjeto: { ativa: "DECUPADO_OURO_01", ativaId: "seq-ouro-01", seqs: [
        { nome: "DECUPADO_OURO_01", id: "seq-ouro-01" }
      ] },
      memoria: { devProduzir: true, produzir: { decupagem: {
        temFala: false, modoFala: "", arquivos: [], confirmado: true,
        lote: { destino: DESTINO, idLote: "lote-decup" },
        sequencias: ["DECUPADO_OURO_01"] } } },
      planoDecup: planoDecup({
        saidas: { xmls: [DESTINO + "\\_decupar\\DECUPADO_OURO.xml"],
          resumo_movimento: { ouro: { takes: 4, min: 1 }, variacao: { takes: 0, min: 0 },
            duvida: { takes: 0, min: 0 }, lixo: { takes: 0, min: 0 } } }
      })
    });
    await assentar();
    assert.equal(amb.chamadas.importarXmls.length, 0,
      "importar de novo criaria sequências duplicadas no projeto do editor");
    assert.ok(botaoPorTexto(corpoDecup(amb), "Abrir a sequência de decupados"));
  });

// ============================================================ regras da casa
test("R13: nenhum clique da etapa 3 troca de modo nem navega pra outra aba",
  async function () {
    var amb = await pintar({});
    botaoPorTexto(corpoDecup(amb), "Movimento + fala").click();
    await assentar();
    botaoPorTexto(corpoDecup(amb), "Detectar em tudo (automático)").click();
    await assentar();
    assert.equal(amb.chamadas.irAba.length, 0);
    assert.equal(amb.VIBE.produzir.dados().modo, "manual");
  });

test("sem lote nenhum a etapa diz a verdade, sem botão que não faz nada",
  async function () {
    var amb = await pintar({ planoBrutos: null });
    var txt = lido(amb);
    assert.ok(txt.indexOf("O que você quer decupar agora?") < 0,
      "perguntar sem material seria pergunta sem resposta possível");
    assert.ok(txt.length > 0, txt);
    assert.equal(amb.chamadas.disparar.length, 0);
  });

// ================================================================ WP4b-2 — decupagem herdada do acervo
test("material vindo de um acervo já decupado: a etapa 3 nasce verde, herdada, sem plano nem corrente",
  function () {
    var amb = ambiente({});
    amb.VIBE.produzirBrutos.acervoDoMaterial = function () {
      return { nome: "ACU", manifesto: "D:/acervos/ACU/DECUPADO_OURO_manifest.json", takes: 209 };
    };
    amb.VIBE.produzirBrutos.dados = function () {
      return { origem: "acervo", pasta: "K:/ev", plano: null, lista: [{ caminho: "K:/ev/A.mp4" }], acervoNome: "ACU" };
    };
    var D = amb.VIBE.produzirDecupagem;
    assert.equal(D.situacao(), "verde");
    assert.equal(D.resumo(), "herdada do acervo «ACU» · 209 takes");
    amb.VIBE.produzirBrutos.acervoDoMaterial = function () { return null; };
    assert.equal(D.situacao(), "aberto", "sem acervo, a etapa volta a esperar a decupagem");
  });


// ============================================================ wp9 — ignorância não é «pronto»
test("wp9: sem varredura de proxies o movimento NÃO é dado como pronto — o card é acordado pra olhar o disco",
  async function () {
    var amb = await pintar({ varredura: varreduraParcial() });
    var pedidos = 0;
    amb.VIBE.produzirProxies = {
      dados: function () { return { scan: null, lendo: false }; },
      situacao: function () { return "aberto"; },
      garantirConferencia: function () { pedidos++; }
    };
    assert.equal(amb.VIBE.produzirDecupagem.temProxiesProntos(), false);
    assert.equal(pedidos, 1, "a conferência é pedida ao dono da etapa 2");
    amb.VIBE.produzirProxies = {
      dados: function () { return { scan: { pares: [{}], sem_par: [] } }; },
      situacao: function () { return "verde"; }
    };
    assert.equal(amb.VIBE.produzirDecupagem.temProxiesProntos(), true, "verde do card = pronto (só fala descontado lá)");
  });
