"use strict";
// Etapa 1 «Brutos» da aba «Produzir» (fatia F4.1) — SPEC-PRODUZIR §2.1 (a etapa
// inteira), §3.1 (os estados), §4.2 (o que ela lê e escreve), R2/R3/R13, e o
// protótipo ratificado (docs/ux-produzir/prototipo/js/etapas.js, bloco Brutos).
//
// O que este arquivo trava com força:
//   - a pergunta de origem é uma bifurcação real e cada card cai no `modo` que
//     o plano da corrente já entende («cartao» / «pasta» / «projeto»);
//   - no cartão o backup NÃO é escolha (decisão 11): a trava é do motor
//     (largada.js:172-174 / corrente.py:246-253) e o plano nasce com ela;
//   - os estados feios (espaço insuficiente, backup divergente) falam com o
//     copy REAL do motor — nenhuma frase nova é inventada aqui;
//   - a etapa concluída reabre mostrando a LISTA VIVA (R3), nunca a etapa em
//     branco de novo;
//   - nada nesta etapa troca de modo nem navega pra outra aba (R13/decisão 27).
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
Elemento.prototype.click = function () { if (this.listeners.click) { this.listeners.click(); } };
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
// objetos nascidos no realm do vm: comparar pelo conteúdo
function plain(o) { return JSON.parse(JSON.stringify(o)); }
function botaoPorTexto(no, trecho) {
  return tags(no, "button").filter(function (b) { return texto(b).indexOf(trecho) >= 0; })[0] || null;
}
function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }

// ---------------------------------------------------------------- ambiente
var ARQUIVOS = [
  { nome: "A001.MP4", caminho: "E:\\DCIM\\A001.MP4", bytes: 412000000, mtime: "" },
  { nome: "A002.MP4", caminho: "E:\\DCIM\\A002.MP4", bytes: 1100000000, mtime: "" },
  { nome: "A003.MP4", caminho: "E:\\DCIM\\A003.MP4", bytes: 820000000, mtime: "" }
];

function planoConcluido(extra) {
  var p = {
    versao: 1, idLote: "lote-1", filaId: "preparacao-lote-1", nomeLote: "CARTAO A",
    modo: "cartao", origem: "E:\\DCIM", destino: "D:\\EVENTOS\\formatura",
    caminhoPlano: "D:\\EVENTOS\\formatura\\_decupar\\lotes\\lote-1\\corrente.json",
    nomeBin: "CARTAO A",
    selecao: ARQUIVOS.map(function (a) { return a.caminho; }),
    etapas: { backup: true, proxies: false, movimento: false, fala: false },
    mapa: {}, relatorio: { copiados: 3 },
    estado: { fase: "concluida", erro: null, porArquivo: {} },
    saidas: {
      backup: {
        veredito: "ok", conferidos: 3, total: 3, bytes: 1,
        divergentes: [], faltando: [], conflitos: [], em: ""
      }
    },
    aterrissagem: { estado: "pendente" }
  };
  Object.keys(extra || {}).forEach(function (k) { p[k] = extra[k]; });
  return p;
}

function ambiente(opts) {
  opts = opts || {};
  var projetoId = opts.projetoId || "proj-1";
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(
    ["largada.js", "produzir.js", "produzir-brutos.js", "produzir-ui.js"],
    { document: doc });
  amb.doc = doc;
  amb.chamadas = {
    listar: [], disparar: [], ler: [], reconferir: [], retomar: [],
    cancelar: [], mostrarNaPasta: [], listarBins: [], coletarManifestBin: [], toasts: [], irAba: [], patch: [], memoria: []
  };
  var memoria = opts.memoria || { devProduzir: true };
  amb.VIBE.ponte = {
    lerMemoria: function () { return memoria; },
    salvarMemoria: function (p) {
      amb.chamadas.memoria.push(p);
      memoria.identidade = memoria.identidade || {};
      memoria.identidade.id = projetoId;
      memoria.produzir = memoria.produzir || {};
      if (p && p.produzir) {
        Object.keys(p.produzir).forEach(function (k) { memoria.produzir[k] = p.produzir[k]; });
      }
      if (p && p.setup) { memoria.setup = p.setup; }
      return memoria;
    },
    // WP4b: a bin vira material de verdade — os clipes vêm do coletar.jsx
    coletarManifestBin: function (nodeId) {
      amb.chamadas.coletarManifestBin.push(String(nodeId));
      if (opts.manifestFalha) { return Promise.reject(new Error(opts.manifestFalha)); }
      return Promise.resolve(opts.manifest !== undefined ? opts.manifest : {
        projeto_dir: "C:/proj", clipes: [
          { id: 1, nome: "A.mp4", original: "K:/ev/A.mp4", proxy: "K:/ev/Proxies/A_Proxy.mov", bytes: 100, fps: 25, midia: "video" },
          { id: 2, nome: "B.mp4", original: "K:/ev/B.mp4", proxy: null, bytes: 200, fps: 25, midia: "video" },
          { id: 3, nome: "A.mp4", original: "K:/ev/A.mp4", proxy: "K:/ev/Proxies/A_Proxy.mov", bytes: 100, fps: 25, midia: "video" },
          { id: 4, nome: "trilha.wav", original: "K:/ev/trilha.wav", proxy: null, bytes: 5, fps: 0, midia: "audio" }
        ] });
    },
    // WP4b-2: a lista de acervos deste projeto (a mesma porta de Takes/Livre)
    eventosSelecionados: function () { return opts.eventos || { todos: [], selecionados: [] }; },
    pastaTrabalho: function () { return "C:/proj/_decupar/proj-1"; },
    listarBins: function () {
      amb.chamadas.listarBins.push(true);
      return Promise.resolve(opts.bins === undefined ? { bins: [
        { nodeId: "bin-7", nome: "BRUTOS SÁBADO", caminho: "EVENTO / BRUTOS SÁBADO",
          nVideos: 12, nivel: 1 },
        { nodeId: "bin-vazia", nome: "MÚSICAS", caminho: "MÚSICAS", nVideos: 0, nivel: 0 }
      ], selecionada: opts.binSelecionada || "" } : { bins: opts.bins, selecionada: opts.binSelecionada || "" });
    },
    corrente: {
      listarOrigem: function (pasta) {
        amb.chamadas.listar.push(pasta);
        if (opts.listarFalha) { return Promise.reject(new Error(opts.listarFalha)); }
        return Promise.resolve(opts.itens === undefined ? ARQUIVOS : opts.itens);
      },
      disparar: function (plano) {
        amb.chamadas.disparar.push(plano);
        if (opts.dispararFalha) { return Promise.reject(new Error(opts.dispararFalha)); }
        return Promise.resolve(plano.destino + "\\_decupar\\corrente.json");
      },
      ler: function (ref) { amb.chamadas.ler.push(ref); return opts.plano || null; },
      retomar: function (ref) { amb.chamadas.retomar.push(ref); return Promise.resolve(""); },
      cancelar: function (ref) { amb.chamadas.cancelar.push(ref); return Promise.resolve(true); },
      reconferir: function (ref) {
        amb.chamadas.reconferir.push(ref);
        return Promise.resolve(opts.reconferido || {
          total: 3, conferidos: 3, divergentes: [], faltando: [], veredito: "ok", em: ""
        });
      },
      mostrarNaPasta: function (c) { amb.chamadas.mostrarNaPasta.push(c); return Promise.resolve(true); },
      abrirArquivo: function () { return Promise.resolve(true); }
    }
  };
  amb.VIBE.ui = { toast: function (m) { amb.chamadas.toasts.push(String(m)); } };
  amb.VIBE.estado = {
    projetoAtual: function () { return projetoId; },
    patch: function (p) { amb.chamadas.patch.push(p); }
  };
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
    }
  };
  if (opts.binConfigurada) {
    amb.VIBE.fluxoDecupagem = { temOrigemBin: function () { return true; } };
  }
  // a janela do sistema: o MESMO mecanismo do largada-ui.js:161
  amb.window.cep = {
    fs: {
      showOpenDialogEx: function () {
        return { data: opts.pastaEscolhida === undefined ? ["E:\\DCIM"] : [opts.pastaEscolhida] };
      }
    }
  };
  if (opts.refsConhecidas) {
    amb.window.localStorage.setItem("v4.correntes::" + projetoId,
      JSON.stringify(opts.refsConhecidas));
  }
  return amb;
}

function pintar(opts) {
  var amb = ambiente(opts);
  // WP5a: o Manual saiu de MODOS — este harness monta a LINHA das etapas, e
  // reativá-lo aqui é ambiente de teste (ver _carregar-vibe.js::manualDeTeste).
  raiz.manualDeTeste(amb.VIBE);
  amb.VIBE.produzir.trocarModo("manual");
  amb.VIBE.produzir.abrirEtapa("brutos");
  var host = new Elemento("div");
  amb.desmontar = amb.VIBE.produzirUi.render(host, {
    irAba: function (a) { amb.chamadas.irAba.push(a); }
  });
  amb.host = host;
  return amb;
}

function etapaBrutos(amb) {
  // a etapa 1 nasce aberta (é a primeira não concluída)
  return porClasse(amb.host, "pz-etapa")[0];
}
function corpoBrutos(amb) {
  return porClasse(etapaBrutos(amb), "pz-etapa-corpo")[0] || null;
}
function escolherCard(amb, trecho) {
  botaoPorTexto(corpoBrutos(amb), trecho).click();
}

// ================================================================ a pergunta (R2)
test("a etapa Importar vídeos abre com a pergunta de ação e as 3 origens", function () {
  var amb = pintar({});
  var corpo = corpoBrutos(amb);
  var lido = limpo(corpo);
  assert.ok(lido.indexOf("O que você deseja fazer?") >= 0,
    "a pergunta da §2.1, sozinha, nada competindo");
  assert.ok(lido.indexOf("Copiar de cartão ou pasta") >= 0);
  assert.ok(lido.indexOf("Pasta já no computador") >= 0);
  assert.ok(lido.indexOf("Bin já no Premiere") >= 0);
  assert.ok(lido.indexOf("faço backup no computador, confiro a cópia e importo") >= 0,
    "decisão 11: no cartão o backup não é escolha, e o card já avisa");
  assert.ok(lido.indexOf("esta parte ainda está em construção") < 0,
    "o placeholder da F3 sai de cena quando a etapa tem corpo real");
});

test("cada card cai no modo que o plano da corrente já entende", function () {
  var amb = pintar({});
  var B = amb.VIBE.produzirBrutos;
  escolherCard(amb, "Copiar de cartão ou pasta");
  assert.equal(B.dados().origem, "cartao");
  B.trocarOrigem();
  escolherCard(amb, "Pasta já no computador");
  assert.equal(B.dados().origem, "pasta");
  B.trocarOrigem();
  escolherCard(amb, "Bin já no Premiere");
  assert.equal(B.dados().origem, "projeto");
});

test("depois da escolha a tela mostra só o caminho escolhido, com «trocar»", function () {
  var amb = pintar({});
  escolherCard(amb, "Copiar de cartão ou pasta");
  var lido = limpo(corpoBrutos(amb));
  assert.ok(lido.indexOf("O que você deseja fazer?") < 0,
    "a pergunta sai da tela: sobra o caminho escolhido");
  assert.ok(lido.indexOf("Do cartão") >= 0);
  assert.ok(botaoPorTexto(corpoBrutos(amb), "trocar"), "o chip «trocar» é a saída");

  botaoPorTexto(corpoBrutos(amb), "trocar").click();
  assert.ok(limpo(corpoBrutos(amb)).indexOf("O que você deseja fazer?") >= 0);
});

test("trocar os brutos avisa Proxies e Decupagem mesmo quando estão recolhidos",
  async function () {
    var pasta = "D:\\EVENTOS\\corporativo";
    var amb = ambiente({ pastaEscolhida: pasta, itens: [
      { nome: "B001.MP4", caminho: pasta + "\\B001.MP4", tamanho: 10 },
      { nome: "B002.MP4", caminho: pasta + "\\B002.MP4", tamanho: 20 }
    ] });
    var avisos = { proxies: [], decup: [] };
    amb.VIBE.produzirEtapas.proxies = {
      materialMudou: function (atual) { avisos.proxies.push(atual); }
    };
    amb.VIBE.produzirEtapas.decup = {
      materialMudou: function (atual) { avisos.decup.push(atual); }
    };
    // WP5a: o Manual saiu de MODOS — este harness monta a LINHA das etapas, e
    // reativá-lo aqui é ambiente de teste (ver _carregar-vibe.js::manualDeTeste).
    raiz.manualDeTeste(amb.VIBE);
    amb.VIBE.produzir.trocarModo("manual");
    amb.VIBE.produzir.abrirEtapa("brutos");
    var host = new Elemento("div");
    amb.VIBE.produzirUi.render(host, { irAba: function () {} });
    amb.host = host;
    avisos.proxies = [];
    avisos.decup = [];

    escolherCard(amb, "Pasta já no computador");
    botaoPorTexto(corpoBrutos(amb), "Escolher a pasta").click();
    await tick();

    assert.equal(amb.VIBE.produzirBrutos.materialAtual(), pasta);
    assert.deepEqual(avisos.proxies, [pasta]);
    assert.deepEqual(avisos.decup, [pasta]);
  });

// ================================================================ backup do cartão
test("no cartão o backup não é escolha: a trava do motor está escrita e o plano nasce com ela",
  async function () {
    var amb = pintar({});
    var B = amb.VIBE.produzirBrutos, L = amb.VIBE.largada;
    escolherCard(amb, "Copiar de cartão ou pasta");
    botaoPorTexto(corpoBrutos(amb), "Escolher a pasta do cartão").click();
    await tick();
    botaoPorTexto(corpoBrutos(amb), "Escolher a pasta de destino").click();
    await tick();

    var lido = limpo(corpoBrutos(amb));
    assert.ok(lido.indexOf("Backup verificado — sempre incluso no cartão") >= 0);
    assert.ok(lido.indexOf("os originais vão para (cópia verificada byte a byte):") >= 0);
    assert.ok(tags(corpoBrutos(amb), "input").filter(function (i) { return i.type === "checkbox"; }).length === 0,
      "nenhuma caixa de marcar o backup no cartão — não é escolha");

    var plano = L.montarPlano(B.formDoPlano(B.dados()));
    assert.equal(plano.etapas.backup, true, "a trava do motor, viva no plano");
    // e o motor recusa por escrito quem tentar o contrário (largada.js:172-174)
    var semBackup = B.formDoPlano(B.dados());
    semBackup.etapas = { backup: false, proxies: true, movimento: false, fala: false };
    assert.ok(L.validar(semBackup).indexOf(
      "Marque Backup antes de processar um cartão. Se ele já foi copiado, escolha Pasta já no computador."
    ) >= 0, "copy REAL da recusa — a etapa não inventa frase nova");
  });

// ================================================================ lista viva
test("a lista de conferência é viva: contagem real, ✕ por item e ＋ no Explorer",
  async function () {
    var amb = pintar({});
    escolherCard(amb, "Copiar de cartão ou pasta");
    botaoPorTexto(corpoBrutos(amb), "Escolher a pasta do cartão").click();
    await tick();

    assert.deepEqual(amb.chamadas.listar, ["E:\\DCIM"],
      "quem lê a origem é o brain (listar_origem), pela ponte");
    var lido = limpo(corpoBrutos(amb));
    assert.ok(lido.indexOf("3 vídeos conferidos") >= 0);
    assert.ok(lido.indexOf("A001.MP4") >= 0 && lido.indexOf("A003.MP4") >= 0);
    assert.ok(botaoPorTexto(corpoBrutos(amb), "＋ escolher no Explorer"),
      "somar arquivos é a porta nativa, não uma lista de arrastar");

    var x = porClasse(corpoBrutos(amb), "pzb-x")[0];
    assert.ok(x, "cada linha tem o ✕");
    x.click();
    assert.ok(limpo(corpoBrutos(amb)).indexOf("2 vídeos conferidos") >= 0,
      "tirar do lote muda a contagem na hora");
    assert.equal(amb.VIBE.produzirBrutos.dados().lista.length, 3,
      "o arquivo continua na lista, só fora do lote — dá pra devolver");
    assert.ok(botaoPorTexto(corpoBrutos(amb), "devolver"), "e a volta está à mão (R8)");
  });

test("📂 abre a pasta do arquivo pela porta que já existe", async function () {
  var amb = pintar({});
  escolherCard(amb, "Copiar de cartão ou pasta");
  botaoPorTexto(corpoBrutos(amb), "Escolher a pasta do cartão").click();
  await tick();
  porClasse(corpoBrutos(amb), "pzb-pasta-btn")[0].click();
  assert.equal(amb.chamadas.mostrarNaPasta.length, 1);
});

// ================================================================ CTA real
test("o CTA do cartão monta o plano REAL e dispara pela porta da corrente",
  async function () {
    var amb = pintar({});
    escolherCard(amb, "Copiar de cartão ou pasta");
    botaoPorTexto(corpoBrutos(amb), "Escolher a pasta do cartão").click();
    await tick();
    botaoPorTexto(corpoBrutos(amb), "Escolher a pasta de destino").click();
    await tick();

    var cta = botaoPorTexto(corpoBrutos(amb), "Importar os 3 ›");
    assert.ok(cta, "o CTA diz quantos vão (copy do mockup v7)");
    cta.click();
    await tick();

    assert.equal(amb.chamadas.disparar.length, 1, "o disparo é o mesmo da Preparar");
    var plano = amb.chamadas.disparar[0];
    assert.equal(plano.modo, "cartao");
    assert.equal(plano.origem, "E:\\DCIM");
    assert.equal(plano.destino, "E:\\DCIM");
    assert.equal(plano.etapas.backup, true);
    assert.equal(plano.etapas.proxies, false, "a etapa 1 é dona só do lote e do backup");
    assert.equal(plano.etapas.movimento, false);
    assert.equal(plano.etapas.fala, false);
    assert.equal(plano.selecao.length, 3);
    assert.ok(plano.nomeLote, "todo lote nasce com nome (o motor recusa sem)");
    var salvo = amb.chamadas.memoria.filter(function (p) {
      return p && p.produzir && p.produzir.brutos;
    }).pop();
    assert.ok(salvo, "o cartão também registra a identidade durável dos Brutos");
    assert.equal(salvo.produzir.brutos.origem, "cartao");
    assert.equal(salvo.produzir.brutos.material, plano.destino);
  });

test("na pasta nada é copiado: o lote fica pronto sem inventar motor", async function () {
  var amb = pintar({});
  escolherCard(amb, "Pasta já no computador");
  botaoPorTexto(corpoBrutos(amb), "Escolher a pasta").click();
  await tick();
  botaoPorTexto(corpoBrutos(amb), "Usar esta pasta ›").click();
  await tick();

  assert.equal(amb.chamadas.disparar.length, 0,
    "sem cópia e sem backup não há o que o motor faça — disparar seria teatro");
  assert.equal(amb.VIBE.produzir.dados().etapas.brutos.estado, "verde");
  assert.ok(amb.chamadas.toasts.join(" ").indexOf(
    "nada foi copiado, o material já estava no computador") >= 0);
});

test("na bin do projeto: sem cópia nem backup, e o rodapé não promete o que não existe",
  async function () {
    var amb = pintar({ binConfigurada: true, memoria: {
      devProduzir: true, setup: { origem: { tipo: "bin", binNodeId: "bin-7", binNome: "BRUTOS SÁBADO" } }
    } });
    escolherCard(amb, "Bin já no Premiere");
    await tick(); await tick();                 // WP4b: a bin lembrada é lida (clipes reais)
    var lido = limpo(corpoBrutos(amb));
    assert.ok(lido.indexOf("BRUTOS SÁBADO") >= 0, "o nome da bin é dado real da memória");
    assert.ok(lido.indexOf("sem cópia nem backup — o material já está no lugar") >= 0);
    assert.equal(botaoPorTexto(corpoBrutos(amb), "Conferir o backup de novo"), null,
      "não há backup nenhum pra reconferir aqui");

    botaoPorTexto(corpoBrutos(amb), "Usar esta bin ›").click();
    await tick();
    assert.equal(amb.chamadas.disparar.length, 0);
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.estado, "verde");
  });

test("Bin já no Premiere lista bins reais, exige escolha explícita e persiste a identidade",
  async function () {
    var memoria = { devProduzir: true };
    var amb = pintar({ memoria: memoria });
    escolherCard(amb, "Bin já no Premiere");
    await tick();
    assert.equal(amb.chamadas.listarBins.length, 1, "a lista vem do Premiere pela ponte");
    var lido = limpo(corpoBrutos(amb));
    assert.ok(lido.indexOf("Escolha uma bin com vídeos") >= 0, lido);
    // wp7e/E5 (D10): a pergunta que sempre volta — «meus vídeos estão no
    // projeto, por que não aparecem?». O plugin lê BIN; vídeo solto na raiz
    // não entra, e agora isso está escrito na hora de escolher.
    assert.ok(lido.indexOf("Vídeos soltos na raiz do projeto não entram — " +
      "coloque-os numa bin para o plugin ler.") >= 0, lido);
    assert.ok(botaoPorTexto(corpoBrutos(amb), "BRUTOS SÁBADO"), lido);
    assert.equal(botaoPorTexto(corpoBrutos(amb), "Usar esta bin ›"), null,
      "sem escolha explícita não há confirmação verde");

    botaoPorTexto(corpoBrutos(amb), "BRUTOS SÁBADO").click();
    assert.equal(botaoPorTexto(corpoBrutos(amb), "Usar esta bin ›"), null,
      "WP4b: enquanto os clipes da bin são lidos não há CTA");
    await tick(); await tick();
    assert.ok(botaoPorTexto(corpoBrutos(amb), "Usar esta bin ›"));
    botaoPorTexto(corpoBrutos(amb), "Usar esta bin ›").click();
    await tick();
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.estado, "verde");
    assert.equal(memoria.setup.origem.binNodeId, "bin-7");
    assert.equal(memoria.produzir.brutos.binNodeId, "bin-7");
    assert.equal(memoria.produzir.brutos.binNome, "BRUTOS SÁBADO");
  });

// ================================================================ BUG-R2-05
test("BUG-R2-05: pasta confirmada retoma verde no mesmo material após fechar e reabrir",
  async function () {
    var memoria = { devProduzir: true, identidade: { id: "proj-1" } };
    var pasta = "D:\\EVENTOS\\manual-pasta";
    var antes = pintar({ memoria: memoria, pastaEscolhida: pasta });

    escolherCard(antes, "Pasta já no computador");
    botaoPorTexto(corpoBrutos(antes), "Escolher a pasta").click();
    await tick();
    botaoPorTexto(corpoBrutos(antes), "Usar esta pasta ›").click();
    await tick();

    assert.ok(memoria.produzir && memoria.produzir.brutos,
      "a confirmação precisa chegar ao vibe_projeto.json pela ponte");
    assert.equal(memoria.produzir.brutos.projetoId, "proj-1");
    assert.equal(memoria.produzir.brutos.origem, "pasta");
    assert.equal(memoria.produzir.brutos.pasta, pasta);
    assert.equal(memoria.produzir.brutos.material, pasta);
    assert.equal(memoria.produzir.brutos.verde, true);
    assert.equal(memoria.produzir.brutos.selecao.length, 3);
    antes.desmontar();

    var depois = pintar({ memoria: memoria });
    var foto = depois.VIBE.produzirBrutos.dados();
    assert.equal(depois.VIBE.produzirBrutos.situacao(foto), "verde");
    assert.equal(depois.VIBE.produzirBrutos.materialAtual(foto), pasta);
    assert.equal(limpo(corpoBrutos(depois)).indexOf(
      "O que você deseja fazer?"), -1);
  });

test("BUG-R2-05: bin confirmada retoma verde sem voltar à pergunta após reabrir",
  async function () {
    var memoria = {
      devProduzir: true,
      identidade: { id: "proj-1" },
      setup: { origem: { tipo: "bin", binNodeId: "bin-7",
        binNome: "BRUTOS SÁBADO", binCaminho: "EVENTO/BRUTOS SÁBADO" } }
    };
    var antes = pintar({ binConfigurada: true, memoria: memoria });

    escolherCard(antes, "Bin já no Premiere");
    await tick(); await tick();                 // WP4b: lê os clipes da bin lembrada
    botaoPorTexto(corpoBrutos(antes), "Usar esta bin ›").click();
    await tick();
    antes.desmontar();

    var depois = pintar({ binConfigurada: true, memoria: memoria });
    var foto = depois.VIBE.produzirBrutos.dados();
    assert.equal(foto.origem, "projeto");
    assert.equal(depois.VIBE.produzirBrutos.situacao(foto), "verde");
    assert.equal(limpo(corpoBrutos(depois)).indexOf(
      "O que você deseja fazer?"), -1);
    assert.ok(limpo(corpoBrutos(depois)).indexOf("BRUTOS SÁBADO") >= 0);
  });

test("BUG-R2-05/R2-01: a origem Manual salva vence plano antigo de outra pasta",
  function () {
    var pastaAtual = "D:\\EVENTOS\\manual-b";
    var memoria = {
      devProduzir: true,
      identidade: { id: "proj-1" },
      produzir: { brutos: {
        projetoId: "proj-1", origem: "pasta", pasta: pastaAtual, destino: "",
        material: pastaAtual, nomeLote: "manual-b",
        selecao: [pastaAtual + "\\B001.MP4"], verde: true
      } }
    };
    var amb = pintar({
      memoria: memoria,
      refsConhecidas: [{ destino: "D:\\EVENTOS\\formatura", idLote: "lote-1" }],
      plano: planoConcluido({})
    });
    var foto = amb.VIBE.produzirBrutos.dados();

    assert.equal(foto.plano, null, "o cartão antigo não pode tomar a escolha Manual atual");
    assert.equal(amb.VIBE.produzirBrutos.materialAtual(foto), pastaAtual);
    assert.equal(amb.VIBE.produzirBrutos.situacao(foto), "verde");
  });

test("BUG-R2-05/R2-01: memória explicitamente dona de outro projeto não vaza",
  function () {
    var memoria = {
      devProduzir: true,
      identidade: { id: "proj-1" },
      produzir: { brutos: {
        projetoId: "proj-1", origem: "pasta", pasta: "D:\\EVENTOS\\projeto-a",
        destino: "", material: "D:\\EVENTOS\\projeto-a", nomeLote: "projeto-a",
        selecao: ["D:\\EVENTOS\\projeto-a\\A001.MP4"], verde: true
      } }
    };
    var amb = pintar({ projetoId: "proj-2", memoria: memoria });
    var foto = amb.VIBE.produzirBrutos.dados();

    assert.equal(foto.origem, "");
    assert.equal(amb.VIBE.produzirBrutos.materialAtual(foto), "");
    assert.ok(limpo(corpoBrutos(amb)).indexOf(
      "O que você deseja fazer?") >= 0);
  });

// ================================================================ estados feios
test("espaço insuficiente: o copy REAL do motor, com a saída de trocar o destino",
  function () {
    var erro = "Espaço insuficiente no destino: preciso de ~86.0 GB e há 41.0 GB livres. " +
      "Nada foi copiado.";
    var amb = pintar({
      refsConhecidas: [{ destino: "D:\\EVENTOS\\formatura", idLote: "lote-1" }],
      plano: planoConcluido({ estado: { fase: "erro", erro: erro, porArquivo: {} }, saidas: {} })
    });
    var lido = limpo(corpoBrutos(amb));
    assert.ok(lido.indexOf(erro) >= 0, "a frase é a do corrente.py, palavra por palavra");
    assert.ok(botaoPorTexto(corpoBrutos(amb), "escolher outro destino"), "estado-com-saídas");
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.estado, "falhou");
  });

test("backup divergente: as linhas REAIS do largada.js e o rodapé de reconferir",
  function () {
    var amb = pintar({
      refsConhecidas: [{ destino: "D:\\EVENTOS\\formatura", idLote: "lote-1" }],
      plano: planoConcluido({
        estado: { fase: "erro", erro: "O backup não fechou: 1 de 3 conferidos...", porArquivo: {} },
        saidas: { backup: {
          veredito: "problemas", conferidos: 1, total: 3, bytes: 1,
          divergentes: [{ nome: "A002.MP4", motivo: "conteúdo diferente da origem" }],
          faltando: [{ nome: "A003.MP4" }], conflitos: [], em: ""
        } }
      })
    });
    var lido = limpo(corpoBrutos(amb));
    assert.ok(lido.indexOf(
      "Backup conferido: 1 de 3 arquivos íntegros — MANTENHA o cartão até resolver") >= 0);
    assert.ok(lido.indexOf("Divergente: A002.MP4 — conteúdo diferente da origem") >= 0);
    assert.ok(lido.indexOf("Não chegou ao destino: A003.MP4") >= 0);
    assert.ok(botaoPorTexto(corpoBrutos(amb), "Conferir o backup de novo"),
      "a saída da divergência é reconferir (decisão 26.b)");
  });

test("backup ok: a frase que autoriza esvaziar o cartão, com 📂 abrir a pasta", function () {
  var amb = pintar({
    refsConhecidas: [{ destino: "D:\\EVENTOS\\formatura", idLote: "lote-1" }],
    plano: planoConcluido({})
  });
  var lido = limpo(corpoBrutos(amb));
  assert.ok(lido.indexOf(
    "Backup conferido: 3 de 3 arquivos íntegros — o cartão pode ser esvaziado com segurança") >= 0);
  assert.ok(botaoPorTexto(corpoBrutos(amb), "abrir a pasta"));
});

test("rodando: progresso arquivo a arquivo pelo progressoDoPlano", function () {
  var amb = pintar({
    refsConhecidas: [{ destino: "D:\\EVENTOS\\formatura", idLote: "lote-1" }],
    plano: planoConcluido({
      estado: { fase: "copiar", erro: null, porArquivo: {},
        progresso: { feitos: 2, total: 3, atual: "A002.MP4", detalhe: "copiando e verificando" } }
    })
  });
  var lido = limpo(corpoBrutos(amb));
  assert.ok(lido.indexOf("Copiando e verificando") >= 0, "rótulo REAL da fase (largada.js)");
  assert.ok(lido.indexOf("A002.MP4") >= 0, "o arquivo da vez, não uma barra muda");
  assert.ok(lido.indexOf("2") >= 0 && lido.indexOf("3") >= 0);
  assert.equal(amb.VIBE.produzir.dados().etapas.brutos.estado, "rodando");
});

test("rodando: painel mostra bytes, MB/s, porcentagem e barra da cópia", function () {
  var amb = pintar({
    refsConhecidas: [{ destino: "D:\\EVENTOS\\formatura", idLote: "lote-1" }],
    plano: planoConcluido({
      estado: { fase: "copiar", erro: null, porArquivo: {},
        progresso: { feitos: 2, total: 3, atual: "A002.MP4", detalhe: "copiando",
          bytesFeitos: 524288000, bytesTotal: 1073741824, mbps: 47.3, percentual: 49 } }
    })
  });
  var corpo = corpoBrutos(amb);
  var lido = limpo(corpo);
  var barra = porClasse(corpo, "pzb-barra-fill")[0];
  assert.ok(lido.indexOf("500 MB de 1.0 GB") >= 0, "bytes processados e total");
  assert.ok(lido.indexOf("47,3 MB/s") >= 0, "velocidade real");
  assert.ok(lido.indexOf("49%") >= 0, "percentual explícito");
  assert.ok(barra && barra.style.width === "49%", "barra acompanha o percentual");
});

test("rodando no Manual: cancelar cópia fica no progresso e sinaliza só o lote atual",
  async function () {
    var amb = pintar({
      refsConhecidas: [{ destino: "D:\\EVENTOS\\formatura", idLote: "lote-1" }],
      plano: planoConcluido({
        estado: { fase: "copiar", erro: null, porArquivo: {},
          progresso: { feitos: 2, total: 3, atual: "A002.MP4", detalhe: "copiando" } }
      })
    });
    var corpo = corpoBrutos(amb);
    var progresso = porClasse(corpo, "pzb-progresso")[0];
    var cancelar = botaoPorTexto(corpo, "Cancelar cópia");
    assert.ok(progresso && cancelar && cancelar.parentNode === progresso,
      "o cancelamento pertence ao progresso deste item");
    cancelar.click();
    cancelar.click();
    await tick();
    assert.equal(amb.chamadas.cancelar.length, 1, "duplo clique não duplica o sinal");
    assert.equal(amb.chamadas.cancelar[0].idLote, "lote-1");
    var cancelando = botaoPorTexto(corpoBrutos(amb), "Cancelando…");
    assert.ok(cancelando && cancelando.disabled);
  });

// ================================================================ verde e R3
test("verde: a linha fechada resume o lote — e reabrir mostra a LISTA VIVA (R3)",
  function () {
    var amb = pintar({
      refsConhecidas: [{ destino: "D:\\EVENTOS\\formatura", idLote: "lote-1" }],
      plano: planoConcluido({})
    });
    var brutos = amb.VIBE.produzir.dados().etapas.brutos;
    assert.equal(brutos.estado, "verde");
    assert.equal(brutos.resumo, "3 vídeos do cartão · backup ✓");
    // a etapa 1 nasce aberta: verde + aberta = «verde reaberto»
    assert.equal(amb.VIBE.produzir.situacao("brutos", amb.VIBE.produzir.dados()),
      "verde-reaberto");
    var lido = limpo(corpoBrutos(amb));
    assert.ok(lido.indexOf("A001.MP4") >= 0, "R3: o objeto editável, não a etapa em branco");
    assert.ok(lido.indexOf("3 vídeos conferidos") >= 0);
    // …e o que já foi copiado não finge que ainda dá pra mexer no lote
    assert.equal(botaoPorTexto(corpoBrutos(amb), "＋ escolher no Explorer"), null);
    assert.equal(porClasse(corpoBrutos(amb), "pzb-x").length, 0);
    assert.ok(lido.indexOf("este lote já foi copiado e conferido") >= 0,
      "em vez de botões inertes, a razão escrita");
  });

test("o que a Preparar antiga já fez neste projeto chega verde aqui (fonte única)",
  function () {
    var amb = pintar({
      refsConhecidas: [{ destino: "D:\\EVENTOS\\formatura", idLote: "lote-1" }],
      plano: planoConcluido({})
    });
    assert.ok(amb.chamadas.ler.length >= 1,
      "a etapa lê o MESMO plano em disco que a Preparar registra — nada de segundo estado");
    assert.equal(amb.VIBE.produzirBrutos.dados().origem, "cartao");
  });

// ================================================================ rodapé (26.b)
test("«Conferir o backup de novo» só aparece quando existe backup — e chama o motor",
  async function () {
    var amb = pintar({
      refsConhecidas: [{ destino: "D:\\EVENTOS\\formatura", idLote: "lote-1" }],
      plano: planoConcluido({})
    });
    var botao = botaoPorTexto(corpoBrutos(amb), "Conferir o backup de novo");
    assert.ok(botao, "no cartão sempre há backup — logo, sempre há o que reconferir");
    botao.click();
    await tick();
    assert.equal(amb.chamadas.reconferir.length, 1, "porta nova: reconferir_do_manifesto");
    await tick();
    assert.ok(limpo(corpoBrutos(amb)).indexOf(
      "Backup conferido: 3 de 3 arquivos íntegros — o cartão pode ser esvaziado com segurança") >= 0,
      "o veredito volta com o copy REAL do relatório");
  });

test("durante a cópia o rodapé de reconferir NÃO existe: o registro ainda não foi gravado",
  function () {
    // fixture PRÓPRIA: o planoConcluido() traz saidas.backup e faria este teste
    // passar mentindo. Aqui o plano está no meio da cópia — o backup_manifest
    // .json só nasce quando a conferência do lote termina
    // (corrente.py:_conferir_backup_do_lote → gravar_manifesto).
    var amb = pintar({
      refsConhecidas: [{ destino: "D:\\EVENTOS\\formatura", idLote: "lote-1" }],
      plano: planoConcluido({
        estado: { fase: "copiar", erro: null, porArquivo: {},
          progresso: { feitos: 1, total: 3, atual: "A001.MP4", detalhe: "copiando e verificando" } },
        saidas: {}
      })
    });
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.estado, "rodando");
    assert.equal(botaoPorTexto(corpoBrutos(amb), "Conferir o backup de novo"), null,
      "clicar ali daria «Não achei o registro do backup» — botão que só sabe falhar");
    assert.equal(amb.VIBE.produzirBrutos.podeReconferir(amb.VIBE.produzirBrutos.dados()), false);
  });

test("sem backup no lote não existe rodapé de reconferir", async function () {
  var amb = pintar({});
  escolherCard(amb, "Pasta já no computador");
  botaoPorTexto(corpoBrutos(amb), "Escolher a pasta").click();
  await tick();
  assert.equal(botaoPorTexto(corpoBrutos(amb), "Conferir o backup de novo"), null,
    "prometer reconferência sem backup seria promessa vazia");
});

// ================================================================ R13 e honestidade
test("R13: nenhum clique da etapa 1 troca de modo nem navega pra outra aba",
  async function () {
    var amb = pintar({});
    escolherCard(amb, "Copiar de cartão ou pasta");
    botaoPorTexto(corpoBrutos(amb), "Escolher a pasta do cartão").click();
    await tick();
    tags(corpoBrutos(amb), "button").forEach(function (b) {
      if (texto(b).indexOf("Importar") >= 0) { return; }
      b.click();
    });
    assert.equal(amb.VIBE.produzir.dados().modo, "manual");
    assert.deepEqual(amb.chamadas.irAba, []);
    assert.deepEqual(amb.chamadas.patch, []);
  });

test("a etapa não inventa detecção de câmera nem badge de proxy sem dado real",
  async function () {
    var amb = pintar({});
    escolherCard(amb, "Copiar de cartão ou pasta");
    botaoPorTexto(corpoBrutos(amb), "Escolher a pasta do cartão").click();
    await tick();
    var lido = limpo(corpoBrutos(amb));
    assert.ok(lido.indexOf("Detectado:") < 0,
      "listar_origem só sabe nome/tamanho/data: escrever a câmera seria invenção");
    assert.ok(lido.indexOf("+ proxy") < 0,
      "proxy da câmera é dado da F4.2 — aqui ele não existe ainda");
  });

test("erro ao ler a origem vira frase do sistema na tela, com saída", async function () {
  var amb = pintar({ listarFalha: "não consegui ler a pasta" });
  escolherCard(amb, "Pasta já no computador");
  botaoPorTexto(corpoBrutos(amb), "Escolher a pasta").click();
  await tick();
  await tick();
  var lido = limpo(corpoBrutos(amb));
  assert.ok(lido.indexOf("não consegui ler a pasta") >= 0);
  assert.ok(botaoPorTexto(corpoBrutos(amb), "Escolher a pasta"), "a saída continua na mão");
});

// ======================================= WP4 — a dispensa do lote é do projeto
// Gravação de 25/08 (cenário P): «nova fila com outro material» só valia até
// fechar o painel — reaberto, o mesmo lote voltava a ser «o material».
function loteDoCartao() {
  return { versao: 1, idLote: "lote-77", filaId: "producao-lote-77", nomeLote: "2", modo: "cartao",
    origem: "G:/cartao", destino: "K:/ev", selecao: ["G:/cartao/A.mp4"],
    mapa: { "G:/cartao/A.mp4": "K:/ev/A.mp4" },
    etapas: { backup: true, proxies: false, movimento: false, fala: false, resumo: false, ideia: false },
    estado: { fase: "concluida", erro: null, porArquivo: {} }, aterrissagem: { estado: "concluida" } };
}
function armarioCom(amb, plano) {
  amb.window.localStorage.setItem("v4.correntes::proj-1", JSON.stringify([{
    destino: plano.destino, idLote: plano.idLote,
    caminhoPlano: plano.destino + "/_decupar/lotes/" + plano.idLote + "/corrente.json", nomeLote: plano.nomeLote }]));
}

test("a dispensa do lote fica na memória do projeto e sobrevive ao painel reaberto", function () {
  var plano = loteDoCartao(), memoria = { devProduzir: true };
  var amb = ambiente({ plano: plano, memoria: memoria });
  armarioCom(amb, plano);
  var B = amb.VIBE.produzirBrutos;
  B.iniciar();
  assert.equal(B.dados().origem, "cartao", "o lote conhecido é adotado como material");
  B.dispensarLote("lote-77");
  assert.equal(B.estaDispensado("lote-77"), true);
  var guardado = memoria.produzir && memoria.produzir.brutos && memoria.produzir.brutos.dispensados;
  assert.ok(guardado && guardado["lote-77"] === true, JSON.stringify(memoria.produzir));

  // painel reaberto: outra instância, a MESMA memória e o MESMO armário
  var amb2 = ambiente({ plano: plano, memoria: memoria });
  armarioCom(amb2, plano);
  var B2 = amb2.VIBE.produzirBrutos;
  assert.equal(B2.estaDispensado("lote-77"), true, "a dispensa é lida da memória antes de qualquer adoção");
  B2.iniciar();
  assert.equal(B2.dados().origem, "", "o lote dispensado não volta a ser «o material»");
  assert.equal(B2.materialAtual(), "");
});

test("«trocar» a origem também dispensa o lote no projeto (mesma porta, nada apagado do disco)", function () {
  var plano = loteDoCartao(), memoria = { devProduzir: true };
  var amb = ambiente({ plano: plano, memoria: memoria });
  armarioCom(amb, plano);
  var B = amb.VIBE.produzirBrutos;
  B.iniciar();
  B.trocarOrigem();
  assert.equal(B.dados().origem, "");
  assert.equal(memoria.produzir.brutos.dispensados["lote-77"], true);
  assert.equal(amb.chamadas.cancelar.length, 0, "dispensar não cancela nem apaga o lote");
});

// ================================================================ WP4b — bin como material
// Gravação de 25/08 e pedido do dono (log 20:15): «IMPORTAR VÍDEOS… está em uma
// BIN no projeto». A bin deixa de ser uma casca verde sem lista: os
// ProjectItems viram o lote (original, tamanho, proxy anexado), a casa do
// lote é a pasta do projeto e nada é copiado.
test("Bin já no Premiere vira material de verdade: lê os clipes, deduplica, guarda o proxy anexado e mora na pasta do projeto",
  async function () {
    var memoria = { devProduzir: true };
    var amb = pintar({ memoria: memoria });
    escolherCard(amb, "Bin já no Premiere");
    await tick();
    botaoPorTexto(corpoBrutos(amb), "BRUTOS SÁBADO").click();
    await tick(); await tick();
    var B = amb.VIBE.produzirBrutos, d = B.dados();
    assert.deepEqual(amb.chamadas.coletarManifestBin, ["bin-7"], "a leitura é a do coletar.jsx");
    assert.equal(d.lista.length, 2, "subclipe repetido conta uma vez; áudio solto fica de fora");
    assert.equal(d.lista[0].caminho, "K:/ev/A.mp4");
    assert.equal(d.lista[0].proxy, "K:/ev/Proxies/A_Proxy.mov");
    assert.equal(d.lista[1].proxy, "");
    assert.equal(B.materialAtual(), "C:/proj", "a casa do lote é a pasta do projeto");
    var lido = limpo(corpoBrutos(amb));
    assert.ok(lido.indexOf("2 vídeos conferidos") >= 0, lido);
    assert.ok(lido.indexOf("Nome do acervo") >= 0, lido);
    assert.equal(botaoPorTexto(corpoBrutos(amb), "＋ escolher no Explorer"), null,
      "na bin não se soma arquivo solto");

    var form = B.formDoPlano();
    assert.equal(form.modo, "pasta");
    assert.equal(form.origem, "C:/proj");
    assert.deepEqual(plain(form.selecao), ["K:/ev/A.mp4", "K:/ev/B.mp4"]);
    assert.deepEqual(plain(form.proxyPares), [{ original: "K:/ev/A.mp4", proxy: "K:/ev/Proxies/A_Proxy.mov" }]);
    assert.deepEqual(plain(form.bin), { nodeId: "bin-7", nome: "BRUTOS SÁBADO", caminho: "EVENTO / BRUTOS SÁBADO" });
    var plano = amb.VIBE.largada.montarPlano(form);
    assert.equal(plano.destino, "C:/proj", "o «_decupar» do lote nasce na pasta do projeto");
    assert.deepEqual(plain(plano.bin), plain(form.bin), "a identidade da bin atravessa até o plano");
    assert.equal(plano.proxyPares.length, 1);
    assert.deepEqual(plain(B.itensDoMaterial()), { chave: "bin:bin-7",
      originais: ["K:/ev/A.mp4", "K:/ev/B.mp4"],
      pares: [{ original: "K:/ev/A.mp4", proxy: "K:/ev/Proxies/A_Proxy.mov" }] });

    botaoPorTexto(corpoBrutos(amb), "Usar esta bin ›").click();
    await tick();
    assert.equal(amb.chamadas.disparar.length, 0, "nada é copiado");
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.estado, "verde");
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.resumo, "2 vídeos da bin «BRUTOS SÁBADO» · 1 com proxy");
    assert.deepEqual(plain(memoria.produzir.brutos.selecao), ["K:/ev/A.mp4", "K:/ev/B.mp4"]);
    assert.deepEqual(plain(memoria.produzir.brutos.proxyPares), [{ original: "K:/ev/A.mp4", proxy: "K:/ev/Proxies/A_Proxy.mov" }]);
    assert.equal(memoria.produzir.brutos.pasta, "C:/proj");
  });

test("bin reaberta: a lista e os proxies anexados voltam da memória do projeto (sem reler o Premiere)",
  async function () {
    var memoria = { devProduzir: true };
    var amb = pintar({ memoria: memoria });
    escolherCard(amb, "Bin já no Premiere");
    await tick();
    botaoPorTexto(corpoBrutos(amb), "BRUTOS SÁBADO").click();
    await tick(); await tick();
    botaoPorTexto(corpoBrutos(amb), "Usar esta bin ›").click();
    await tick();

    var amb2 = pintar({ memoria: memoria });
    var B2 = amb2.VIBE.produzirBrutos, d2 = B2.dados();
    assert.equal(d2.origem, "projeto");
    assert.equal(d2.lista.length, 2);
    assert.equal(d2.lista[0].proxy, "K:/ev/Proxies/A_Proxy.mov");
    assert.equal(B2.materialAtual(), "C:/proj");
    assert.equal(amb2.chamadas.coletarManifestBin.length, 0);
    assert.equal(amb2.VIBE.produzir.dados().etapas.brutos.estado, "verde");
    assert.deepEqual(plain(B2.itensDoMaterial().pares), [{ original: "K:/ev/A.mp4", proxy: "K:/ev/Proxies/A_Proxy.mov" }]);
  });

test("bin sem vídeo utilizável ou leitura que falha: a etapa não fecha verde e diz o porquê",
  async function () {
    var amb = pintar({ manifest: { projeto_dir: "C:/proj", clipes: [] } });
    escolherCard(amb, "Bin já no Premiere");
    await tick();
    botaoPorTexto(corpoBrutos(amb), "BRUTOS SÁBADO").click();
    await tick(); await tick();
    assert.ok(limpo(corpoBrutos(amb)).indexOf("não tem vídeo que eu consiga usar") >= 0, limpo(corpoBrutos(amb)));
    botaoPorTexto(corpoBrutos(amb), "Usar esta bin ›").click();
    await tick();
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.estado, "aberto");

    var amb2 = pintar({ manifestFalha: "BIN_SUMIU" });
    escolherCard(amb2, "Bin já no Premiere");
    await tick();
    botaoPorTexto(corpoBrutos(amb2), "BRUTOS SÁBADO").click();
    await tick(); await tick();
    assert.ok(limpo(corpoBrutos(amb2)).indexOf("BIN_SUMIU") >= 0);
    assert.equal(amb2.VIBE.produzir.dados().etapas.brutos.estado, "aberto");
  });

test("o nome do acervo é do editor: sugerido pela bin/pasta, editável, e único entre os lotes conhecidos",
  async function () {
    var outro = { versao: 1, idLote: "lote-x", nomeLote: "BRUTOS SÁBADO", modo: "pasta",
      origem: "D:/outro", destino: "D:/outro", selecao: ["D:/outro/Z.mp4"],
      estado: { fase: "concluida", erro: null, porArquivo: {} }, etapas: {} };
    // o lote conhecido «BRUTOS SÁBADO» já foi dispensado (não é o material desta bin),
    // mas o nome dele continua em uso
    var amb = pintar({ plano: outro,
      memoria: { devProduzir: true, produzir: { brutos: { dispensados: { "lote-x": true } } } },
      refsConhecidas: [{ destino: "D:/outro", idLote: "lote-x", caminhoPlano: "", nomeLote: "BRUTOS SÁBADO" }] });
    escolherCard(amb, "Bin já no Premiere");
    await tick();
    botaoPorTexto(corpoBrutos(amb), "BRUTOS SÁBADO").click();
    await tick(); await tick();
    var B = amb.VIBE.produzirBrutos;
    var input = tags(corpoBrutos(amb), "input").filter(function (i) { return i.className === "pzb-nome-in"; })[0];
    assert.ok(input, "há um campo de nome no card");
    assert.equal(input.value, "BRUTOS SÁBADO", "sugerido pela bin");
    botaoPorTexto(corpoBrutos(amb), "Usar esta bin ›").click();
    await tick();
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.estado, "aberto",
      "nome repetido entre os lotes conhecidos não fecha");
    assert.ok(limpo(corpoBrutos(amb)).indexOf("Já existe um lote com este nome") >= 0,
      limpo(corpoBrutos(amb)));

    B.renomear("");
    assert.equal(B.formDoPlano().nomeLote, "BRUTOS SÁBADO", "campo vazio volta à sugestão da bin");
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.estado, "aberto");

    B.renomear("  Evento do bem ");
    assert.equal(B.formDoPlano().nomeLote, "Evento do bem");
    botaoPorTexto(corpoBrutos(amb), "Usar esta bin ›").click();
    await tick();
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.estado, "verde");
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.resumo, "2 vídeos da bin «BRUTOS SÁBADO» · 1 com proxy");
    var input2 = tags(corpoBrutos(amb), "input").filter(function (i) { return i.className === "pzb-nome-in"; })[0];
    assert.ok(input2 && input2.disabled, "fechado verde, o nome não muda por baixo do lote");
  });

test("a lista de bins traz primeiro a que está selecionada no painel Projeto",
  async function () {
    var amb = pintar({ bins: [
      { nodeId: "b-a", nome: "A", caminho: "A", nVideos: 3, nivel: 0 },
      { nodeId: "b-b", nome: "B", caminho: "B", nVideos: 5, nivel: 0 }
    ], binSelecionada: "b-b" });
    escolherCard(amb, "Bin já no Premiere");
    await tick();
    var cards = tags(corpoBrutos(amb), "button").filter(function (b) { return b.className === "pzb-card"; }).map(limpo);
    assert.equal(cards[0], "B · 5 vídeos · selecionada no Projeto", cards.join(" | "));
    assert.equal(cards[1], "A · 3 vídeos");
  });

// ================================================================ WP4b-2 — acervo já decupado como origem
// Pedido do dono (log 20:43/21:10): resumo/ideia sobre acervos existentes, e o
// acervo é «o material» sem importar nem decupar de novo (cenários 7 e 8).
function eventosACU() {
  return { todos: [{ nome: "ACU", manifesto: "D:/acervos/ACU/DECUPADO_OURO_manifest.json",
    contagem: 3, status: "ok", man: { takes: [{}, {}, {}], originais_dir: "K:/ev",
      originais: { A: "K:/ev/A.mp4", B: "K:/ev/B.mp4", A2: "K:/ev/a.MP4" },
      proxies: { A: "K:/ev/Proxies/A_Proxy.mov" } } },
    { nome: "VELHO", manifesto: "D:/acervos/VELHO/m.json", contagem: 2, status: "ok",
      man: { takes: [{}, {}] } }], selecionados: [] };
}

test("Acervo já decupado vira material: lista do manifesto (originais + proxies), casa = pasta dos originais, sem campo de nome",
  async function () {
    var memoria = { devProduzir: true, acervos: { ACU: "D:/acervos/ACU/DECUPADO_OURO_manifest.json" } };
    var amb = pintar({ memoria: memoria, eventos: eventosACU() });
    escolherCard(amb, "Acervo já decupado");
    await tick();
    var lido = limpo(corpoBrutos(amb));
    assert.ok(lido.indexOf("Qual acervo deste projeto é o material?") >= 0, lido);
    assert.ok(botaoPorTexto(corpoBrutos(amb), "ACU · 3 takes · 3 vídeos"), lido);
    assert.ok(lido.indexOf("Traga-o pela aba Takes") >= 0, "R13: a etapa aponta a biblioteca sem navegar: " + lido);

    botaoPorTexto(corpoBrutos(amb), "ACU · 3 takes").click();
    await tick();
    var B = amb.VIBE.produzirBrutos, d = B.dados();
    assert.equal(d.origem, "acervo");
    assert.equal(d.acervoNome, "ACU");
    assert.equal(d.acervoTakes, 3);
    assert.equal(d.lista.length, 2, "original repetido (case) conta uma vez");
    assert.equal(d.lista[0].proxy, "K:/ev/Proxies/A_Proxy.mov");
    assert.equal(B.materialAtual(), "K:/ev", "a casa do lote é a pasta dos originais do acervo");
    assert.deepEqual(plain(B.acervoDoMaterial()), { nome: "ACU", manifesto: "D:/acervos/ACU/DECUPADO_OURO_manifest.json", takes: 3 });
    assert.deepEqual(plain(B.itensDoMaterial()), { chave: "acervo:ACU", originais: ["K:/ev/A.mp4", "K:/ev/B.mp4"],
      pares: [{ original: "K:/ev/A.mp4", proxy: "K:/ev/Proxies/A_Proxy.mov" }] });
    lido = limpo(corpoBrutos(amb));
    assert.ok(lido.indexOf("🗂 Acervo já decupado") >= 0, lido);
    assert.ok(lido.indexOf("acervo «ACU» · 3 takes decupados") >= 0, lido);
    assert.ok(lido.indexOf("Nome do acervo") < 0, "um acervo já tem nome — não se renomeia aqui: " + lido);
    assert.equal(botaoPorTexto(corpoBrutos(amb), "＋ escolher no Explorer"), null);

    var form = B.formDoPlano();
    assert.equal(form.modo, "pasta");
    assert.equal(form.origem, "K:/ev");
    assert.equal(form.nomeLote, "ACU", "o lote se chama como o acervo: a corrente resume/monta por --acervo nomeLote");
    assert.deepEqual(plain(form.acervo), { nome: "ACU", manifesto: "D:/acervos/ACU/DECUPADO_OURO_manifest.json" });
    var plano = amb.VIBE.largada.montarPlano(form);
    assert.deepEqual(plain(plano.acervo), plain(form.acervo));
    assert.equal(plano.proxyPares.length, 1);

    botaoPorTexto(corpoBrutos(amb), "Usar este acervo ›").click();
    await tick();
    assert.equal(amb.chamadas.disparar.length, 0, "nada é copiado nem decupado");
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.estado, "verde");
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.resumo, "2 vídeos do acervo «ACU» · 3 takes decupados");
    assert.equal(memoria.produzir.brutos.acervoNome, "ACU");

    // reaberto: volta pela memória, sem reler
    var amb2 = pintar({ memoria: memoria, eventos: eventosACU() });
    var B2 = amb2.VIBE.produzirBrutos;
    assert.equal(B2.dados().origem, "acervo");
    assert.equal(B2.dados().lista.length, 2);
    assert.equal(B2.materialAtual(), "K:/ev");
    assert.equal(amb2.VIBE.produzir.dados().etapas.brutos.estado, "verde");
    assert.equal(plain(B2.acervoDoMaterial()).nome, "ACU");
  });

test("acervo sem os caminhos dos originais (manifesto antigo) não serve de material — a falta diz o porquê",
  async function () {
    var amb = pintar({ eventos: eventosACU() });
    escolherCard(amb, "Acervo já decupado");
    await tick();
    botaoPorTexto(corpoBrutos(amb), "VELHO · 2 takes").click();
    await tick();
    var lido = limpo(corpoBrutos(amb));
    assert.ok(lido.indexOf("não guarda os caminhos dos originais") >= 0, lido);
    assert.equal(amb.VIBE.produzirBrutos.dados().lista.length, 0);
    botaoPorTexto(corpoBrutos(amb), "Usar este acervo ›").click();
    await tick();
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.estado, "aberto");
  });

// ================================================================ WP6 — a escolha é intenção
// Gravação de 25/08 (cenário F): trocar de aba/Ajustes desmontava a vista e a
// pasta/bin escolhida (ainda não confirmada) sumia.
test("pasta apontada e ainda não confirmada volta depois de a vista desmontar — aberta, com o CTA no lugar",
  async function () {
    var memoria = { devProduzir: true };
    var amb = pintar({ memoria: memoria });
    escolherCard(amb, "Pasta já no computador");
    await tick();
    await amb.VIBE.produzirBrutos.apontarOrigem();
    await tick();
    assert.equal(amb.VIBE.produzirBrutos.dados().lista.length, 3);
    assert.equal(amb.VIBE.produzir.dados().etapas.brutos.estado, "aberto", "ainda não confirmada");
    assert.equal(memoria.produzir.brutos.pasta, "E:\\DCIM", "a escolha foi lembrada");
    assert.equal(memoria.produzir.brutos.verde, false);

    var amb2 = pintar({ memoria: memoria });
    var B2 = amb2.VIBE.produzirBrutos;
    assert.equal(B2.dados().origem, "pasta");
    assert.equal(B2.dados().lista.length, 3, "a lista volta da memória");
    assert.equal(B2.dados().verde, false);
    assert.equal(amb2.VIBE.produzir.dados().etapas.brutos.estado, "aberto");
    assert.ok(botaoPorTexto(corpoBrutos(amb2), "Usar esta pasta ›"), "o CTA continua no lugar");

    B2.trocarOrigem();
    assert.equal(memoria.produzir.brutos.origem, "", "«trocar» limpa a intenção lembrada");
    var amb3 = pintar({ memoria: memoria });
    assert.equal(amb3.VIBE.produzirBrutos.dados().origem, "", "reaberto depois do «trocar»: volta à pergunta");
  });


// ================================================ WP5g — a 5ª origem
// Decisão do dono (26/08): «nem faz sentido deixar usar a decupagem da seleção
// na fila automatizada, porque não tem botão em IMPORTAR VÍDEOS — só se tivesse
// ali uma opção a mais: USAR SELEÇÃO DA TIMELINE». A seleção deixa de ser fonte
// da ideia e vira MATERIAL: uma foto congelada dos clipes selecionados.
var DUMP_SELECAO = {
  seq: { nome: "DECUPADO_OURO_05", sequenceID: "seq-1", fps: 23.976 },
  video: [
    { track: 0, clipIndex: 0, nome: "P1054686.MOV", path: "K:/wp7b/P1054686.MOV",
      nodeId: "node-1", proxy: "K:/wp7b/SUB/P1054686.MOV",
      start: 0, end: 1.9, inPoint: 0, selecionado: true },
    { track: 0, clipIndex: 1, nome: "P1054686.MOV", path: "K:/wp7b/P1054686.MOV",
      nodeId: "node-1", proxy: "K:/wp7b/SUB/P1054686.MOV",
      start: 1.9, end: 5.5, inPoint: 4.5, selecionado: true },
    { track: 0, clipIndex: 2, nome: "P1054696.MOV", path: "K:/wp7b/P1054696.MOV",
      start: 5.5, end: 9.4, inPoint: 14.0, selecionado: true },
    { track: 0, clipIndex: 3, nome: "P1054703.MOV", path: "K:/wp7b/P1054703.MOV",
      start: 9.5, end: 11.8, inPoint: 0, selecionado: false }
  ]
};
function ambienteComSelecao(amb, dump) {
  amb.chamadas.dump = [];
  amb.chamadas.tmp = [];
  amb.VIBE.ponte.evalJsx = function (nome, args) {
    amb.chamadas.dump.push({ nome: nome, args: args });
    if (dump === null) { return Promise.reject(new Error("sem timeline")); }
    return Promise.resolve(JSON.stringify(dump === undefined ? DUMP_SELECAO : dump));
  };
  amb.VIBE.ponte.jsonDe = function (t) { return JSON.parse(String(t)); };
  amb.VIBE.ponte.gravarTmp = function (nome, conteudo) {
    amb.chamadas.tmp.push({ nome: nome, bytes: String(conteudo).length,
      conteudo: String(conteudo) });
    return "C:/tmp/" + nome;
  };
  // a regra de QUEM está selecionado é a função pura da Livre
  amb.VIBE.resolverAlvosTimeline = function (d) {
    var sel = (d.video || []).filter(function (c) { return c.selecionado; });
    return { alvos: sel.length ? sel : (d.video || []), selecionados: !!sel.length };
  };
  return amb;
}

test("wp5g: a 5ª origem «Usar seleção da timeline» aparece na pergunta", function () {
  var amb = pintar({});
  var lido = limpo(corpoBrutos(amb));
  assert.ok(lido.indexOf("Usar seleção da timeline") >= 0, lido);
  assert.ok(lido.indexOf("congelo os clipes selecionados na sequência aberta") >= 0, lido);
});

test("wp5g: escolher a seleção congela a foto da timeline e vira o material da fila",
  async function () {
    var amb = ambienteComSelecao(pintar({}));
    var B = amb.VIBE.produzirBrutos;
    B.escolherOrigem("selecao");
    await tick(); await tick();
    var d = B.dados();
    assert.equal(d.origem, "selecao");
    assert.equal(amb.chamadas.dump.length, 1, "uma leitura só do host");
    assert.equal(amb.chamadas.dump[0].nome, "editarDumpTimeline");
    assert.equal(d.selecaoTotal, 3, "3 clipes selecionados (o 4º ficou de fora)");
    assert.equal(d.lista.length, 2, "2 arquivos de origem — o mesmo original não entra duas vezes");
    assert.equal(d.selecaoSeqNome, "DECUPADO_OURO_05");
    assert.equal(d.pasta, "K:/wp7b", "a pasta comum dos originais é a identidade do material");
    assert.equal(amb.chamadas.tmp.length, 1, "a seleção é CONGELADA em disco (a foto do --timeline)");
    assert.ok(/^timeline_fila_/.test(amb.chamadas.tmp[0].nome), amb.chamadas.tmp[0].nome);
    var porta = B.selecaoTimeline();
    assert.equal(porta.ativa, true);
    assert.equal(porta.total, 3);
    assert.equal(porta.caminho, "C:/tmp/" + amb.chamadas.tmp[0].nome);
    assert.equal(porta.clipes.length, 3, "os TRECHOS viajam com in/duração");
    assert.equal(porta.clipes[1].inPoint, 4.5);
    assert.ok(Math.abs(porta.clipes[1].dur - 3.6) < 0.01);
    assert.ok(Math.abs(porta.clipes[1].out - 8.1) < 0.01,
      "cada ocorrência guarda o out na mídia, não o fim na timeline");
    assert.equal(porta.clipes[0].nodeId, "node-1");
    assert.equal(porta.clipes[0].proxy, "K:/wp7b/SUB/P1054686.MOV");
    var congelado = JSON.parse(amb.chamadas.tmp[0].conteudo);
    assert.equal(congelado.clipes.length, 2, "o JSON agrupa as ocorrências por arquivo");
    assert.deepEqual(plain(congelado.clipes[0]), {
      original: "K:/wp7b/P1054686.MOV", proxy: "K:/wp7b/SUB/P1054686.MOV",
      fonteId: "node-1", janelas: [{ "in": 0, out: 1.9 }, { "in": 4.5, out: 8.1 }]
    });
  });

test("D35: seleção sugere nome único sem reescrever o nome digitado pelo editor",
  async function () {
    var amb = ambienteComSelecao(pintar({ memoria: { devProduzir: true,
      acervos: { "  decupado_ouro_05 · seleção  ": "C:/antigo/manifest.json" } } }));
    var B = amb.VIBE.produzirBrutos;
    B.escolherOrigem("selecao");
    await tick(); await tick();
    assert.equal(B.dados().nomeLote, "DECUPADO_OURO_05 · seleção 2",
      "a sugestão compara os acervos sem distinguir maiúsculas e espaços");

    B.renomear("");
    assert.equal(B.formDoPlano().nomeLote, "DECUPADO_OURO_05 · seleção 2",
      "apagar o campo volta à sugestão da seleção, não ao nome da pasta");

    B.renomear("Minha escolha");
    await B.capturarSelecao();
    assert.equal(B.dados().nomeLote, "Minha escolha",
      "recapturar a timeline não troca o nome escrito pela pessoa");

    var livre = ambienteComSelecao(pintar({}));
    livre.VIBE.produzirBrutos.escolherOrigem("selecao");
    await tick(); await tick();
    assert.equal(livre.VIBE.produzirBrutos.dados().nomeLote,
      "DECUPADO_OURO_05 · seleção");
  });

test("wp5g: a seleção vazia não vira lote — diz o que fazer e o «recapturar» fica",
  async function () {
    var amb = ambienteComSelecao(pintar({}), { seq: { nome: "X" }, video: [
      { track: 0, path: "K:/a.MOV", start: 0, end: 1, inPoint: 0, selecionado: false }
    ] });
    var B = amb.VIBE.produzirBrutos;
    // sem clipe selecionado a função da Livre devolve o fallback: nada marcado
    amb.VIBE.resolverAlvosTimeline = function () { return { alvos: [], selecionados: false }; };
    B.escolherOrigem("selecao");
    await tick(); await tick();
    assert.equal(B.dados().selecaoTotal, 0);
    assert.equal(B.selecaoTimeline().ativa, false);
    var lido = limpo(corpoBrutos(amb));
    assert.ok(lido.indexOf("Selecione ao menos um clipe de vídeo na timeline") >= 0, lido);
    assert.ok(botaoPorTexto(corpoBrutos(amb), "recapturar"), lido);
  });

test("wp5g: «recapturar» refaz a foto (a seleção é uma foto, não um ponteiro vivo)",
  async function () {
    var amb = ambienteComSelecao(pintar({}));
    var B = amb.VIBE.produzirBrutos;
    B.escolherOrigem("selecao");
    await tick(); await tick();
    assert.equal(B.dados().selecaoTotal, 3);
    var primeira = B.selecaoTimeline().caminho;
    botaoPorTexto(corpoBrutos(amb), "recapturar").click();
    await tick(); await tick();
    assert.equal(amb.chamadas.dump.length, 2, "leu o host de novo");
    assert.equal(amb.chamadas.tmp.length, 2, "congelou outra foto");
    assert.ok(B.selecaoTimeline().caminho !== primeira ||
      amb.chamadas.tmp[1].nome !== amb.chamadas.tmp[0].nome);
  });


// ============================================================ wp9 — a seleção lê o proxy anexado
test("wp9: «Usar seleção da timeline» carrega o proxy anexado de cada clipe e vira material conferível",
  async function () {
    var dump = JSON.parse(JSON.stringify(DUMP_SELECAO));
    dump.video[0].proxy = "K:/wp7b/Proxies/P1054686_Proxy.mov";
    dump.video[1].proxy = "K:/wp7b/Proxies/P1054686_Proxy.mov";
    var amb = ambienteComSelecao(pintar({}), dump);
    var B = amb.VIBE.produzirBrutos;
    B.escolherOrigem("selecao");
    await tick(); await tick();
    var d = B.dados();
    assert.equal(d.lista[0].proxy, "K:/wp7b/Proxies/P1054686_Proxy.mov", "o proxy anexado viaja com o original");
    assert.equal(d.lista[1].proxy, "", "clipe sem proxy no Premiere fica vazio (o card varre o disco)");
    var itens = B.itensDoMaterial();
    assert.ok(itens, "a seleção é material como a bin: quem confere proxies pergunta aqui");
    assert.equal(itens.chave, "selecao:seq-1");
    assert.deepEqual(plain(itens.originais), ["K:/wp7b/P1054686.MOV", "K:/wp7b/P1054696.MOV"]);
    assert.deepEqual(plain(itens.pares), [{ original: "K:/wp7b/P1054686.MOV", proxy: "K:/wp7b/Proxies/P1054686_Proxy.mov" }]);
  });


test("wp9-C (aceite vivo 26/08): com um lote antigo ainda na mão, «Usar seleção da timeline» solta o plano velho — " +
  "o material conferível é a seleção, com o proxy anexado", async function () {
    var velho = planoConcluido({ modo: "pasta", origem: "C:\velho", destino: "C:\velho",
      selecao: ["C:\velho\in e out resultado.mp4"] });
    var amb = pintar({ plano: velho, refsConhecidas: [{ destino: "C:\velho", idLote: "lote-1",
      caminhoPlano: velho.caminhoPlano, nomeLote: "velho" }] });
    var B = amb.VIBE.produzirBrutos;
    assert.ok(B.dados().plano, "o lote antigo foi adotado como material (fazer mais neste acervo)");
    var dump = JSON.parse(JSON.stringify(DUMP_SELECAO));
    dump.video[0].proxy = "K:/wp7b/Proxies/P1054686_Proxy.mov";
    dump.video[1].proxy = "K:/wp7b/Proxies/P1054686_Proxy.mov";
    ambienteComSelecao(amb, dump);
    B.escolherOrigem("selecao");
    await tick(); await tick();
    var d = B.dados();
    assert.equal(d.origem, "selecao");
    assert.equal(d.plano, null, "o plano do lote velho não é mais «o material»");
    assert.equal(B.materialAtual(d), "K:/wp7b", "o material é a pasta comum da seleção, não o destino do lote velho");
    var itens = B.itensDoMaterial();
    assert.equal(JSON.stringify(plain(itens.originais)), JSON.stringify(["K:/wp7b/P1054686.MOV", "K:/wp7b/P1054696.MOV"]),
      "os originais são os da captura — nunca a seleção do plano antigo");
    assert.equal(JSON.stringify(plain(itens.pares)),
      JSON.stringify([{ original: "K:/wp7b/P1054686.MOV", proxy: "K:/wp7b/Proxies/P1054686_Proxy.mov" }]));
    assert.equal(itens.chave, "selecao:seq-1");
  });
