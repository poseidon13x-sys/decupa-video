"use strict";
// Etapa 2 «Proxies» da aba «Produzir» (fatia F4.2) — SPEC-PRODUZIR §2.2 (a
// etapa inteira: pergunta × anúncio, estados e portas), §3.1, §4.2, §8 (as 4
// ações), R2/R3/R12/R13, e o protótipo ratificado pelo dono no GATE F2
// (docs/ux-produzir/prototipo/js/etapas.js bloco Proxies + profundas.js
// telaPares).
//
// O que este arquivo trava com força:
//   - R2: se o casamento por nome cobre TUDO, não há pergunta — vira Anúncio ✓
//     com «detalhes»/«trocar»; senão a pergunta aparece com as 3 respostas;
//   - os 3 degraus do fallback, nesta ordem: nome automático → pasta apontada
//     (com CONFERÊNCIA DE PARES que NÃO vincula nada antes do CTA) → gerar só
//     os que faltam;
//   - o copy dos estados feios vem do MOTOR (largada.linhasRelatorio):
//     «aguardando o Media Encoder» e o metadado cosmético não são reescritos;
//   - R12: trocar qualidade avisa «vale para os próximos»;
//   - R3: a etapa verde reabre na lista de cobertura (o objeto dela), não em
//     branco;
//   - R13: nenhum clique daqui troca de modo nem navega pra outra aba.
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
function botaoPorTexto(no, trecho) {
  return tags(no, "button").filter(function (b) { return texto(b).indexOf(trecho) >= 0; })[0] || null;
}
function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }
async function assentar() { await tick(); await tick(); await tick(); }

// ---------------------------------------------------------------- ambiente
var DESTINO = "D:\\EVENTOS\\formatura";
var ORIGINAIS = [DESTINO + "\\A001.MP4", DESTINO + "\\A002.MP4", DESTINO + "\\A003.MP4"];
var DESTINO_2 = "D:\\EVENTOS\\corporativo";
var ORIGINAIS_2 = [DESTINO_2 + "\\B001.MP4", DESTINO_2 + "\\B002.MP4"];

test("trocar a pasta dos brutos zera imediatamente os proxies do lote anterior",
  async function () {
    var amb = await pintar({
      varreduraPorPasta: function (pasta) {
        if (pasta === DESTINO_2) {
          return { pares: [], sem_par: ORIGINAIS_2.slice(),
            originais: ORIGINAIS_2.slice(), proxies: [], camera: 0 };
        }
        return varreduraCheia();
      }
    });
    assert.equal(amb.VIBE.produzirProxies.dados().scan.pares.length, 3);

    amb.VIBE.produzirBrutos.dados = function () {
      return { origem: "pasta", pasta: DESTINO_2, plano: null,
        lista: ORIGINAIS_2.map(function (c) { return { caminho: c }; }) };
    };
    amb.VIBE.produzirProxies.corpo();

    var trocado = amb.VIBE.produzirProxies.dados();
    assert.equal(trocado.material, DESTINO_2);
    assert.equal(trocado.scan, null,
      "os 3 pares de S1 ainda aparecem enquanto S2 esta sendo conferido");
    assert.equal(trocado.vinculo, null);
    await assentar();
    assert.deepEqual(amb.VIBE.produzirProxies.dados().scan.originais, ORIGINAIS_2);
  });

test("o aviso dos Brutos zera a fotografia verde mesmo com Proxies recolhido",
  async function () {
    var amb = await pintar({
      varreduraPorPasta: function (pasta) {
        if (pasta === DESTINO_2) {
          return { pares: [], sem_par: ORIGINAIS_2.slice(),
            originais: ORIGINAIS_2.slice(), proxies: [], camera: 0 };
        }
        return varreduraCheia();
      }
    });
    assert.equal(amb.VIBE.produzirProxies.dados().scan.pares.length, 3);
    amb.VIBE.produzirBrutos.dados = function () {
      return { origem: "pasta", pasta: DESTINO_2, plano: null,
        lista: ORIGINAIS_2.map(function (c) { return { caminho: c }; }) };
    };

    assert.equal(typeof amb.VIBE.produzirEtapas.proxies.materialMudou, "function");
    amb.VIBE.produzirEtapas.proxies.materialMudou(DESTINO_2);

    var trocado = amb.VIBE.produzirProxies.dados();
    assert.equal(trocado.material, DESTINO_2);
    assert.equal(trocado.scan, null,
      "a fotografia verde de S1 vazou enquanto S2 ainda era conferido");
    assert.equal(trocado.vinculo, null);
    await assentar();
    assert.deepEqual(amb.VIBE.produzirProxies.dados().scan.originais, ORIGINAIS_2);
  });

function planoConcluido(extra) {
  var p = {
    versao: 1, idLote: "lote-1", filaId: "preparacao-lote-1", nomeLote: "CARTAO A",
    modo: "cartao", origem: "E:\\DCIM", destino: DESTINO,
    caminhoPlano: DESTINO + "\\_decupar\\lotes\\lote-1\\corrente.json",
    nomeBin: "CARTAO A",
    selecao: ["E:\\DCIM\\A001.MP4", "E:\\DCIM\\A002.MP4", "E:\\DCIM\\A003.MP4"],
    etapas: { backup: true, proxies: false, movimento: false, fala: false },
    mapa: {}, relatorio: { copiados: 3 },
    estado: { fase: "concluida", erro: null, porArquivo: {} },
    saidas: { backup: { veredito: "ok", conferidos: 3, total: 3, bytes: 1,
      divergentes: [], faltando: [], conflitos: [], em: "" } },
    aterrissagem: { estado: "pendente" }
  };
  Object.keys(extra || {}).forEach(function (k) { p[k] = extra[k]; });
  return p;
}

// o que o motor novo (brain/ingest/proxies_camera.py) devolve pro painel
function varreduraCheia() {
  return {
    pares: ORIGINAIS.map(function (o) {
      return { original: o, proxy: o.replace(".MP4", "_Proxy.MP4"), via: "camera" };
    }),
    sem_par: [], originais: ORIGINAIS,
    proxies: ORIGINAIS.map(function (o) { return o.replace(".MP4", "_Proxy.MP4"); }),
    camera: 3
  };
}
function varreduraParcial() {
  return {
    pares: [{ original: ORIGINAIS[0], proxy: ORIGINAIS[0].replace(".MP4", "_Proxy.MP4"),
      via: "camera" }],
    sem_par: [ORIGINAIS[1], ORIGINAIS[2]],
    originais: ORIGINAIS, proxies: [ORIGINAIS[0].replace(".MP4", "_Proxy.MP4")],
    camera: 1
  };
}
function varreduraVazia() {
  return { pares: [], sem_par: ORIGINAIS.slice(), originais: ORIGINAIS, proxies: [], camera: 0 };
}

function ambiente(opts) {
  opts = opts || {};
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(
    ["largada.js", "produzir.js", "produzir-brutos.js", "produzir-proxies.js", "produzir-ui.js"],
    { document: doc });
  amb.doc = doc;
  amb.chamadas = {
    varrer: [], anexar: [], python: [], listasGravadas: [], presets: [], ame: [],
    cancelar: 0, mostrarNaPasta: [], toasts: [], irAba: [], patch: [], memoria: []
  };
  var memoria = opts.memoria || { devProduzir: true };
  var varreduras = opts.varreduras || [];
  var padrao = opts.varredura || varreduraCheia();
  var rejeitarPython = null;
  var CANCELADO = { cancelado: true };
  amb.VIBE.ponte = {
    BRAIN: "C:\\DECUPA\\brain",
    CANCELADO: CANCELADO,
    lerMemoria: function () { return memoria; },
    salvarMemoria: function (p) { amb.chamadas.memoria.push(p); return memoria; },
    gravarTmp: function (nome, conteudo) {
      amb.chamadas.listasGravadas.push({ nome: nome, conteudo: conteudo });
      return "C:\\TMP\\" + nome;
    },
    rodarPython: function (script, args, aoProgresso) {
      amb.chamadas.python.push({ script: script, args: args });
      if (aoProgresso) { aoProgresso(1, 2, "A002.MP4"); }
      if (opts.pythonFalha) { return Promise.reject(new Error(opts.pythonFalha)); }
      if (opts.pythonPendente) {
        return new Promise(function (resolve, reject) { rejeitarPython = reject; });
      }
      return Promise.resolve({ resumo: opts.resumoGerar || {
        total: 2, ok: 2, ja_existia: 0, contingencia: 0, falhas: [], avisos: [], vias: {}
      } });
    },
    cancelar: function () {
      amb.chamadas.cancelar++;
      if (rejeitarPython) { rejeitarPython(CANCELADO); rejeitarPython = null; }
      return Promise.resolve({ cancelado: true });
    },
    anexarProxiesDePares: function (pares) {
      amb.chamadas.anexar.push(pares);
      return Promise.resolve(opts.attach || {
        anexados: pares.length, jaTinha: 0, tentativas: pares.length, falharam: 0,
        faltando: [], erro: ""
      });
    },
    corrente: {
      proxiesCamera: function (pasta, pastaProxies, lista) {
        var chamada = { pasta: pasta, proxies: pastaProxies || "" };
        if (lista) { chamada.lista = JSON.parse(JSON.stringify(lista)); }
        amb.chamadas.varrer.push(chamada);
        if (opts.varrerFalha) { return Promise.reject(new Error(opts.varrerFalha)); }
        if (opts.varreduraPorPasta) {
          return Promise.resolve(opts.varreduraPorPasta(pasta, pastaProxies || ""));
        }
        var r = varreduras.length ? varreduras.shift() : padrao;
        return Promise.resolve(r);
      },
      presetsIngest: function () {
        amb.chamadas.presets.push(1);
        return Promise.resolve({ total: 1, presets: [{ nome: "H.264 MP4", path: "C:\\p\\h264.epr" }] });
      },
      gerarLista: function (paths, preset, destino) {
        amb.chamadas.ame.push({ paths: paths, preset: preset, destino: destino });
        if (opts.ameFalha) { return Promise.reject(new Error(opts.ameFalha)); }
        return Promise.resolve({ enfileirados: (paths || []).length, pulados: 0, jaTem: 0 });
      },
      ler: function () { return opts.plano === undefined ? planoConcluido() : opts.plano; },
      listarOrigem: function () { return Promise.resolve(opts.listagem || []); },
      disparar: function () { return Promise.resolve(""); },
      retomar: function () { return Promise.resolve(""); },
      reconferir: function () { return Promise.resolve({}); },
      mostrarNaPasta: function (c) { amb.chamadas.mostrarNaPasta.push(c); return Promise.resolve(true); }
    }
  };
  amb.VIBE.ui = { toast: function (m) { amb.chamadas.toasts.push(String(m)); } };
  amb.VIBE.estado = {
    projetoAtual: function () { return "proj-1"; },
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
  amb.window.cep = {
    fs: {
      showOpenDialogEx: function () {
        return { data: opts.pastaEscolhida === undefined
          ? ["F:\\PROXIES_EXTRA"] : [opts.pastaEscolhida] };
      }
    }
  };
  amb.window.localStorage.setItem("v4.correntes::proj-1",
    JSON.stringify([{ destino: DESTINO, idLote: "lote-1" }]));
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
  // a etapa 2 não nasce aberta: quem abre é o clique no cabeçalho dela
  var cab = porClasse(porClasse(host, "pz-etapa")[1], "pz-etapa-cab")[0];
  cab.click();
  return amb;
}
function corpoProxies(amb) {
  return porClasse(porClasse(amb.host, "pz-etapa")[1], "pz-etapa-corpo")[0] || null;
}
function lidoProxies(amb) { return limpo(corpoProxies(amb)); }

// ============================================================ anúncio × pergunta
test("casou tudo pelo nome: não há pergunta — é Anúncio ✓ com «detalhes» e «trocar» (R2)",
  async function () {
    var amb = await pintar({});
    var lido = lidoProxies(amb);
    assert.ok(lido.indexOf("De onde vêm os proxies?") < 0,
      "R2: pergunta só quando existe bifurcação real");
    assert.ok(lido.indexOf("3 proxies casados e vinculados ✓") >= 0, lido);
    assert.ok(lido.indexOf("edição roda nos originais · proxy só na reprodução") >= 0);
    assert.ok(botaoPorTexto(corpoProxies(amb), "detalhes"));
    assert.ok(botaoPorTexto(corpoProxies(amb), "trocar"));
    assert.equal(amb.VIBE.produzir.dados().etapas.proxies.estado, "verde");
  });

test("o anúncio só diz «vinculados» depois do attach REAL, com os números do motor",
  async function () {
    var amb = await pintar({});
    assert.equal(amb.chamadas.anexar.length, 1, "o casamento por nome vincula (degrau 1)");
    assert.equal(amb.chamadas.anexar[0].length, 3);
    assert.equal(amb.chamadas.anexar[0][0].original, ORIGINAIS[0]);
    assert.ok(amb.chamadas.anexar[0][0].proxy);
  });

test("o material no projeto ainda não existe: o anúncio não mente que vinculou",
  async function () {
    var amb = await pintar({ attach: { anexados: 0, jaTinha: 0, tentativas: 0, falharam: 0,
      faltando: [], erro: "" } });
    var lido = lidoProxies(amb);
    assert.ok(lido.indexOf("casados e vinculados") < 0,
      "sem item nenhum no projeto pra anexar, «vinculados» seria mentira");
    assert.ok(lido.indexOf("3 proxies casados ✓") >= 0, lido);
  });

test("nada casou: sem a pergunta — o card diz o que conferiu e oferece as duas saídas (regra do dono 26/08)",
  async function () {
    var amb = await pintar({ varredura: varreduraVazia() });
    var lido = lidoProxies(amb);
    assert.ok(lido.indexOf("De onde vêm os proxies?") < 0, "a pergunta não vem antes da conferência: " + lido);
    assert.ok(lido.indexOf("Conferi no Premiere e na pasta ao lado: 0 prontos · faltam 3") >= 0, lido);
    assert.ok(botaoPorTexto(corpoProxies(amb), "Sei onde estão · Apontar a pasta dos proxies"), lido);
    assert.ok(botaoPorTexto(corpoProxies(amb), "Gerar só esses 3 pelo DECUPA"), lido);
    assert.equal(amb.chamadas.anexar.length, 0, "sem par nenhum não há o que vincular");
    assert.notEqual(amb.VIBE.produzir.dados().etapas.proxies.estado, "verde");
  });

test("regra do dono (26/08): o card abre conferindo sozinho — 1 Premiere → 2 pasta ao lado — e com tudo casado é verde direto, sem pergunta",
  async function () {
    var amb = await pintar({});
    var lido = lidoProxies(amb);
    assert.ok(lido.indexOf("De onde vêm os proxies?") < 0, lido);
    assert.ok(lido.indexOf("Gerar pelo DECUPA") < 0 && lido.indexOf("Já tenho numa pasta") < 0, "nenhuma resposta da pergunta antiga: " + lido);
    assert.ok(lido.indexOf("Conferi no Premiere e na pasta ao lado: 3 prontos · não falta nenhum") >= 0, lido);
    assert.equal(amb.VIBE.produzir.dados().etapas.proxies.estado, "verde");
    assert.equal(amb.chamadas.varrer.length, 1, "uma conferência automática, sem clique");
  });

test("regra do dono (26/08): faltando, a pergunta vira as duas saídas + o que foi conferido no texto",
  async function () {
    var amb = await pintar({ varredura: varreduraParcial() });
    var lido = lidoProxies(amb);
    assert.ok(lido.indexOf("Conferi no Premiere e na pasta ao lado: 1 pronto · faltam 2") >= 0, lido);
    assert.ok(lido.indexOf("De onde vêm os proxies?") < 0, lido);
    assert.ok(botaoPorTexto(corpoProxies(amb), "Sei onde estão · Apontar a pasta dos proxies"), lido);
    assert.ok(botaoPorTexto(corpoProxies(amb), "Gerar só esses 2 pelo DECUPA"), lido);
    assert.ok(botaoPorTexto(corpoProxies(amb), "▾ qualidade dos proxies"), "a qualidade continua ao alcance: " + lido);
  });

test("passo 1 da regra do dono: com origem «pasta» o card pergunta ao Premiere pelos proxies anexados e eles viajam como pares (vencem a pasta)",
  async function () {
    var amb = await pintar({ varredura: varreduraVazia() });
    var jsx = [];
    amb.VIBE.env = { isCEP: true };
    amb.VIBE.ponte.JSX = "C:/DECUPA/jsx";
    amb.VIBE.ponte.evalJsx = function (nome, args, arquivo) {
      jsx.push({ nome: nome, args: args, arquivo: arquivo });
      return Promise.resolve('OK [{"original":"' + ORIGINAIS[0].replace(/\\/g, "\\\\") + '","proxy":"D:/anexados/A001_px.mov"}]');
    };
    amb.VIBE.produzirBrutos.dados = function () {
      return { origem: "pasta", pasta: DESTINO, plano: null,
        lista: ORIGINAIS.map(function (c) { return { caminho: c }; }) };
    };
    await amb.VIBE.produzirProxies.conferir();
    await assentar();
    assert.equal(jsx.length, 1, "uma pergunta ao Premiere");
    assert.equal(jsx[0].nome, "proxProxiesAnexados");
    assert.ok(/proxies\.jsx$/.test(String(jsx[0].arquivo)), jsx[0].arquivo);
    var ultima = amb.chamadas.varrer[amb.chamadas.varrer.length - 1];
    assert.ok(ultima.lista, "os anexados viram a lista explícita do motor (--proxies-lista)");
    assert.equal(ultima.lista.pares.length, 1);
    assert.equal(ultima.lista.pares[0].proxy, "D:/anexados/A001_px.mov");
    assert.equal(ultima.lista.originais.length, 3, "os originais da pasta seguem na lista (o motor ainda olha a pasta ao lado)");
  });

test("parcial: casados × sem par pelo nome, com os dois degraus de saída",
  async function () {
    var amb = await pintar({ varredura: varreduraParcial() });
    var lido = lidoProxies(amb);
    assert.ok(lido.indexOf("1 casados ✓") >= 0 || lido.indexOf("1 casado ✓") >= 0, lido);
    assert.ok(lido.indexOf("2 sem par pelo nome") >= 0, lido);
    assert.ok(lido.indexOf("A002.MP4") >= 0, "os sem par aparecem pelo nome");
    assert.ok(botaoPorTexto(corpoProxies(amb), "Apontar a pasta dos proxies"),
      "degrau 2 do fallback");
    assert.ok(botaoPorTexto(corpoProxies(amb), "Gerar só esses 2 pelo DECUPA"),
      "degrau 3 do fallback");
  });

test("respondeu «da câmera» e não havia nenhum: beco com saída, não a pergunta de novo",
  async function () {
    var amb = await pintar({ varredura: varreduraVazia() });
    // a resposta «da câmera» só existe depois do «trocar» (a pergunta não é
    // mais o primeiro passo): aqui a porta é chamada direto
    await amb.VIBE.produzirProxies.responder("camera");
    await assentar();
    var lido = lidoProxies(amb);
    assert.ok(lido.indexOf("Não achei proxy de câmera neste material") >= 0, lido);
    assert.ok(lido.indexOf("De onde vêm os proxies?") < 0,
      "a pergunta reaparecendo sozinha faria o clique parecer perdido");
    assert.ok(botaoPorTexto(corpoProxies(amb), "Apontar a pasta dos proxies"));
    assert.ok(botaoPorTexto(corpoProxies(amb), "Gerar os 3 pelo DECUPA"));
  });

// ============================================================ degrau 2: conferência
test("a conferência de pares NÃO vincula nada antes do CTA (a promessa da tela)",
  async function () {
    var amb = await pintar({
      varreduras: [varreduraParcial(), {
        pares: [{ original: ORIGINAIS[1], proxy: "F:\\PROXIES_EXTRA\\A002.mov", via: "pasta" }],
        sem_par: [ORIGINAIS[2]], originais: ORIGINAIS,
        proxies: ["F:\\PROXIES_EXTRA\\A002.mov"], camera: 0
      }]
    });
    botaoPorTexto(corpoProxies(amb), "Apontar a pasta dos proxies").click();
    await assentar();

    var lido = lidoProxies(amb);
    assert.deepEqual(amb.chamadas.varrer[1], { pasta: DESTINO, proxies: "F:\\PROXIES_EXTRA" },
      "a pasta apontada entra na MESMA varredura, como pasta de proxies");
    assert.ok(lido.indexOf("A002.MP4 ← A002.mov") >= 0, lido);
    assert.ok(lido.indexOf("A003.MP4") >= 0 && lido.indexOf("sem candidato") >= 0);
    assert.ok(botaoPorTexto(corpoProxies(amb), "escolher…"), "cada sem-candidato tem saída");
    assert.ok(lido.indexOf("nada é vinculado sem você ver a lista de pares primeiro") >= 0);
    assert.equal(amb.chamadas.anexar.length, 0, "NADA foi anexado só por abrir a conferência");

    var cta = botaoPorTexto(corpoProxies(amb), "Vincular o 1 par ›") ||
      botaoPorTexto(corpoProxies(amb), "Vincular os 1 pares ›");
    assert.ok(cta, "o CTA conta os pares: " + lido);
    cta.click();
    await assentar();
    assert.equal(amb.chamadas.anexar.length, 1, "só o CTA vincula");
    // objetos nascidos dentro do vm: comparação por valor, não por protótipo
    assert.equal(JSON.stringify(amb.chamadas.anexar[0]),
      JSON.stringify([{ original: ORIGINAIS[1], proxy: "F:\\PROXIES_EXTRA\\A002.mov" }]));
  });

test("proxies de pasta apontada continuam prontos depois de o Premiere anexar 3/3",
  async function () {
    var cheiaDaPasta = {
      pares: ORIGINAIS.map(function (o) {
        return { original: o, proxy: "F:\\PROXIES_EXTRA\\" +
          o.slice(o.lastIndexOf("\\") + 1).replace(".MP4", "_Proxy.mov"), via: "pasta" };
      }),
      sem_par: [], originais: ORIGINAIS,
      proxies: ORIGINAIS.map(function (o) {
        return "F:\\PROXIES_EXTRA\\" +
          o.slice(o.lastIndexOf("\\") + 1).replace(".MP4", "_Proxy.mov");
      }),
      camera: 0
    };
    var amb = await pintar({
      varreduraPorPasta: function (pasta, pastaProxies) {
        return pastaProxies === "F:\\PROXIES_EXTRA" ? cheiaDaPasta : varreduraVazia();
      }
    });

    botaoPorTexto(corpoProxies(amb), "Apontar a pasta dos proxies").click();
    await assentar();
    botaoPorTexto(corpoProxies(amb), "Vincular os 3 pares ›").click();
    await assentar();

    assert.equal(amb.chamadas.anexar.length, 1);
    assert.equal(amb.chamadas.anexar[0].length, 3);
    assert.deepEqual(amb.chamadas.varrer[amb.chamadas.varrer.length - 1],
      { pasta: DESTINO, proxies: "F:\\PROXIES_EXTRA" },
      "a releitura posterior conserva a pasta que provou os pares");
    assert.equal(amb.VIBE.produzirProxies.dados().scan.pares.length, 3,
      "o gate de movimento continua vendo os três proxies prontos");
    assert.equal(amb.VIBE.produzir.dados().etapas.proxies.estado, "verde");
  });

test("«‹ voltar» sai da conferência sem vincular nada", async function () {
  var amb = await pintar({
    varreduras: [varreduraParcial(), {
      pares: [{ original: ORIGINAIS[1], proxy: "F:\\PROXIES_EXTRA\\A002.mov", via: "pasta" }],
      sem_par: [ORIGINAIS[2]], originais: ORIGINAIS, proxies: [], camera: 0
    }]
  });
  botaoPorTexto(corpoProxies(amb), "Apontar a pasta dos proxies").click();
  await assentar();
  botaoPorTexto(corpoProxies(amb), "‹ voltar").click();
  assert.equal(amb.chamadas.anexar.length, 0);
  assert.ok(lidoProxies(amb).indexOf("sem par pelo nome") >= 0, "volta pro estado parcial");
});

// ============================================================ degrau 3: gerar
test("«Gerar só esses N» manda pro motor SÓ os que faltam, com a qualidade escolhida",
  async function () {
    var amb = await pintar({ varredura: varreduraParcial() });
    botaoPorTexto(corpoProxies(amb), "Gerar só esses 2 pelo DECUPA").click();
    await assentar();

    assert.equal(amb.chamadas.python.length, 1);
    var chamada = amb.chamadas.python[0];
    assert.ok(chamada.script.indexOf("proxies/gerar.py") >= 0, chamada.script);
    assert.equal(chamada.args[0], "--lista");
    var lista = amb.chamadas.listasGravadas[0].conteudo.split("\n");
    assert.deepEqual(lista, [ORIGINAIS[1], ORIGINAIS[2]],
      "o lote inteiro não é regerado: só os sem par");
    assert.ok(chamada.args.indexOf("--codec") >= 0 && chamada.args.indexOf("--escala") >= 0);
  });

test("durante os proxies, a tela diz que a decupagem começa na etapa seguinte",
  async function () {
    var amb = await pintar({ varredura: varreduraParcial(), pythonPendente: true });
    botaoPorTexto(corpoProxies(amb), "Gerar só esses 2 pelo DECUPA").click();
    await assentar();

    var lido = lidoProxies(amb);
    assert.ok(lido.indexOf("a decupagem começa na etapa seguinte") >= 0, lido);
    assert.ok(lido.indexOf("já está seguindo os prontos") < 0,
      "sem a fusão proxy + análise, esta frase anuncia algo que ainda não existe");
  });

test("proxies no Manual: cancelar fica no progresso, chama a porta exata uma vez e não vira erro",
  async function () {
    var amb = await pintar({ varredura: varreduraParcial(), pythonPendente: true });
    botaoPorTexto(corpoProxies(amb), "Gerar só esses 2 pelo DECUPA").click();
    await assentar();

    var progresso = porClasse(corpoProxies(amb), "pzp-progresso")[0];
    var cancelar = botaoPorTexto(corpoProxies(amb), "Cancelar proxies");
    assert.ok(progresso && cancelar && cancelar.parentNode === progresso);
    cancelar.click();
    cancelar.click();
    await assentar();
    assert.equal(amb.chamadas.cancelar, 1, "duplo clique não cancela duas vezes");
    assert.equal(amb.VIBE.produzirProxies.dados().gerando, false);
    assert.equal(amb.VIBE.produzirProxies.dados().erro, "",
      "cancelamento confirmado não pode ser pintado como falha");
  });

test("depois de gerar, o painel revarre e vincula o que nasceu", async function () {
  var amb = await pintar({
    varreduras: [varreduraParcial(), varreduraCheia()]
  });
  botaoPorTexto(corpoProxies(amb), "Gerar só esses 2 pelo DECUPA").click();
  await assentar();
  assert.equal(amb.chamadas.varrer.length, 2, "revarre o disco em vez de acreditar em si mesmo");
  assert.equal(amb.chamadas.anexar.length, 1);
  assert.equal(amb.VIBE.produzir.dados().etapas.proxies.estado, "verde");
});

// ============================================================ contingência AME
test("contingência: copy REAL do relatório + o botão que já existe", async function () {
  var amb = await pintar({
    varreduras: [varreduraParcial(), varreduraParcial()],
    resumoGerar: { total: 2, ok: 1, ja_existia: 0, contingencia: 1,
      falhas: [], avisos: [], vias: {} }
  });
  botaoPorTexto(corpoProxies(amb), "Gerar só esses 2 pelo DECUPA").click();
  await assentar();

  var lido = lidoProxies(amb);
  assert.ok(lido.indexOf("aguardando o Media Encoder") >= 0, lido);
  var b = botaoPorTexto(corpoProxies(amb), "Enviar pendentes ao Media Encoder");
  assert.ok(b, "a porta real do AME (fluxo.js:1853)");
  b.click();
  await assentar();
  assert.equal(amb.chamadas.presets.length, 1, "os presets nativos do Premiere");
  assert.equal(amb.chamadas.ame.length, 1);
  assert.ok(amb.chamadas.ame[0].paths.length > 0);
});

test("Media Encoder que recusa não deixa o botão morto em «enviando…»",
  async function () {
    var amb = await pintar({
      varreduras: [varreduraParcial(), varreduraParcial()],
      resumoGerar: { total: 2, ok: 1, ja_existia: 0, contingencia: 1,
        falhas: [], avisos: [], vias: {} },
      ameFalha: "o Media Encoder não respondeu"
    });
    botaoPorTexto(corpoProxies(amb), "Gerar só esses 2 pelo DECUPA").click();
    await assentar();
    botaoPorTexto(corpoProxies(amb), "Enviar pendentes ao Media Encoder").click();
    await assentar();

    assert.equal(amb.VIBE.produzirProxies.dados().enviandoAme, false,
      "a flag presa em true deixa o botão inerte até recarregar o painel");
    assert.ok(lidoProxies(amb).indexOf("o Media Encoder não respondeu") >= 0,
      lidoProxies(amb));
    var b = botaoPorTexto(corpoProxies(amb), "Enviar pendentes ao Media Encoder");
    assert.ok(b, "o botão continua na tela: os pendentes não foram enviados");
    assert.equal(b.disabled, false, "e dá pra tentar de novo");
  });

test("metadado cosmético: a frase REAL do relatório, sem reescrita", async function () {
  var amb = await pintar({
    varreduras: [varreduraParcial(), varreduraCheia()],
    resumoGerar: { total: 2, ok: 2, ja_existia: 0, contingencia: 0, falhas: [],
      avisos: [{ arquivo: "A002.MP4", avisos: ["cor diferente"] },
        { arquivo: "A003.MP4", avisos: ["proporção diferente"] }], vias: {} }
  });
  botaoPorTexto(corpoProxies(amb), "Gerar só esses 2 pelo DECUPA").click();
  await assentar();
  assert.ok(lidoProxies(amb).indexOf(
    "proxies têm metadado diferente do original (cor ou proporção) — servem para editar " +
    "assim mesmo; a cor da prévia pode variar um pouco.") >= 0, lidoProxies(amb));
});

// ============================================================ qualidade (R12)
test("qualidade: segmentos reais do largada.js + o aviso obrigatório do R12",
  async function () {
    var amb = await pintar({ varredura: varreduraVazia() });
    botaoPorTexto(corpoProxies(amb), "▾ qualidade dos proxies").click();
    await assentar();
    var lido = lidoProxies(amb);
    assert.ok(lido.indexOf("Edição fluida") >= 0 && lido.indexOf("Compacto") >= 0,
      "os rótulos são os do motor (largada.CODECS): " + lido);
    assert.ok(lido.indexOf("Um quarto (recomendado)") >= 0, lido);
    assert.ok(lido.indexOf("vale para os próximos — não regera os proxies já feitos") >= 0,
      "R12: o rótulo honesto");

    botaoPorTexto(corpoProxies(amb), "Compacto").click();
    await assentar();
    assert.equal(amb.VIBE.produzirProxies.dados().codec, "h264");
    assert.ok(lidoProxies(amb).indexOf("Compacto (H.264): gera mais rápido") >= 0,
      "o texto real da etapa 2");
    assert.ok(amb.chamadas.toasts.join(" ").indexOf("não regera os proxies já feitos") >= 0,
      "trocar a qualidade avisa na hora, não só no rodapé");
  });

// ============================================================ R3 — verde reaberto
test("verde reaberto: a lista de cobertura com estado por arquivo e «gerar destes» (R3)",
  async function () {
    var amb = await pintar({ varredura: {
      pares: [
        { original: ORIGINAIS[0], proxy: ORIGINAIS[0].replace(".MP4", "_Proxy.MP4"), via: "camera" },
        { original: ORIGINAIS[1], proxy: DESTINO + "\\Proxies\\A002_Proxy.mov", via: "decupa" },
        { original: ORIGINAIS[2], proxy: DESTINO + "\\Proxies\\A003_Proxy.mov", via: "decupa" }
      ],
      sem_par: [], originais: ORIGINAIS, proxies: [], camera: 1
    } });
    var lido = lidoProxies(amb);
    assert.ok(lido.indexOf("A001.MP4") >= 0 && lido.indexOf("A002.MP4") >= 0,
      "o objeto editável da etapa são os pares: " + lido);
    assert.ok(lido.indexOf("proxy da câmera") >= 0);
    assert.ok(lido.indexOf("gerado pelo DECUPA") >= 0);

    var marcar = porClasse(corpoProxies(amb), "pzp-marca")[0];
    assert.ok(marcar, "dá pra marcar arquivo pra refazer");
    marcar.click();
    await assentar();
    botaoPorTexto(corpoProxies(amb), "gerar destes").click();
    await assentar();
    var lista = amb.chamadas.listasGravadas[0].conteudo.split("\n");
    assert.deepEqual(lista, [ORIGINAIS[0]], "gera só o que foi marcado");
  });

test("«trocar» no anúncio devolve a pergunta inteira", async function () {
  var amb = await pintar({});
  botaoPorTexto(corpoProxies(amb), "trocar").click();
  await assentar();
  assert.ok(lidoProxies(amb).indexOf("De onde vêm os proxies?") >= 0);
});

// ============================================================ memória (contrato §4.2)
test("a etapa lembra do MÍNIMO em mem.produzir.proxies e não escreve fora dele",
  async function () {
    var amb = await pintar({ varredura: varreduraVazia() });
    botaoPorTexto(corpoProxies(amb), "▾ qualidade dos proxies").click();
    await assentar();
    botaoPorTexto(corpoProxies(amb), "Edição fluida").click();
    await assentar();
    assert.ok(amb.chamadas.memoria.length >= 1, "a escolha de qualidade sobrevive ao reload");
    var patch = amb.chamadas.memoria[amb.chamadas.memoria.length - 1];
    assert.deepEqual(Object.keys(patch), ["produzir"]);
    assert.deepEqual(Object.keys(patch.produzir), ["proxies"],
      "a etapa 2 grava só a chave dela — a etapa 1 é dona da dela");
    var guardado = patch.produzir.proxies;
    // `material` é o CAMINHO da pasta que a etapa leu — o que permite reconferir
    // depois de reabrir o painel sem a etapa 1 na tela (B1). A COBERTURA
    // continua fora da memória: ela é sempre relida do disco.
    assert.deepEqual(Object.keys(guardado).sort(),
      ["codec", "escala", "material", "origem", "pasta"]);
    assert.equal(guardado.codec, "prores", "a qualidade escolhida é o que se lembra");
    assert.equal(guardado.material, DESTINO, "a pasta lida, nunca os pares");
  });

// ============================================================ R13 e honestidade
test("R13: nenhum clique da etapa 2 troca de modo nem navega pra outra aba",
  async function () {
    var amb = await pintar({ varredura: varreduraParcial() });
    tags(corpoProxies(amb), "button").forEach(function (b) { b.click(); });
    await assentar();
    assert.equal(amb.VIBE.produzir.dados().modo, "manual");
    assert.deepEqual(amb.chamadas.irAba, []);
    assert.deepEqual(amb.chamadas.patch, []);
  });

test("sem material no lote a etapa diz a verdade em vez de varrer o nada",
  async function () {
    var amb = await pintar({ plano: null, varredura: varreduraVazia() });
    assert.equal(amb.chamadas.varrer.length, 0, "sem pasta não há o que varrer");
    assert.ok(lidoProxies(amb).indexOf("Assim que os brutos entrarem") >= 0, lidoProxies(amb));
  });

test("varredura que falha vira frase na tela, com saída", async function () {
  var amb = await pintar({ varrerFalha: "não consegui ler a pasta dos proxies" });
  var lido = lidoProxies(amb);
  assert.ok(lido.indexOf("não consegui ler a pasta dos proxies") >= 0, lido);
  assert.ok(botaoPorTexto(corpoProxies(amb), "conferir de novo"), "estado-com-saídas");
});

// ==================================================== B1 (bancada Mac, BUGS-MAC)
// O relato: «aba Proxies diz "Gerar os 0 pelo DECUPA" e "todo o material já tem
// proxy", mas os proxies não existem — e não há como regerar».
// A armadilha: produzir-ui.js:418 acorda TODAS as etapas de uma vez, muito
// antes de o editor escolher o material na etapa 1. Sem plano no armário
// (modo «Pasta já no computador» / «Já está importado no projeto» — o caminho
// que o editor do Mac usa), a etapa 2 acordava sem pasta, não varria NADA e
// nunca mais tentava: `_iniciado` já estava queimado. Aí a varredura vazia
// (0 pares E 0 sem-par) era lida como cobertura completa.
test("B1: a pasta do material só chega DEPOIS do acordar — a etapa 2 reconfere",
  async function () {
    var amb = await pintar({
      plano: null, pastaEscolhida: DESTINO, varredura: varreduraVazia(),
      listagem: ORIGINAIS.map(function (c) {
        return { nome: c.slice(c.lastIndexOf("\\") + 1), caminho: c, bytes: 1, mtime: "" };
      })
    });
    assert.equal(amb.chamadas.varrer.length, 0, "sem pasta no acordar não há o que varrer");

    // o editor faz a etapa 1: «Pasta já no computador» → aponta a pasta
    amb.VIBE.produzirBrutos.escolherOrigem("pasta");
    await amb.VIBE.produzirBrutos.apontarOrigem();
    await assentar();

    assert.ok(amb.chamadas.varrer.length >= 1,
      "com a pasta na mão a etapa 2 tem de varrer o disco");
    var lido = lidoProxies(amb);
    assert.ok(lido.indexOf("todo o material já tem proxy") < 0,
      "varredura vazia NÃO é cobertura completa: " + lido);
    assert.ok(lido.indexOf("De onde vêm os proxies?") < 0, "a conferência vem antes da pergunta: " + lido);
    // e a saída «gerar» tem de contar os 3 sem par, não 0
    assert.ok(lido.indexOf("faltam 3") >= 0, lido);
    assert.ok(botaoPorTexto(corpoProxies(amb), "Gerar só esses 3 pelo DECUPA"), lido);
  });

// A rede de segurança do relato: mesmo num estado em que a etapa 2 ainda não
// conseguiu ler o disco, ela nunca pode ANUNCIAR cobertura — nem deixar o
// editor sem botão de saída (era o «não há como regerar»).
test("B1: sem varredura nenhuma, o braço «gerar» não anuncia cobertura e dá saída",
  async function () {
    var amb = await pintar({ varrerFalha: "disco fora do ar" });
    var lido = lidoProxies(amb);
    assert.ok(lido.indexOf("todo o material já tem proxy") < 0,
      "sem conferência não existe «já tem proxy»: " + lido);
    assert.ok(botaoPorTexto(corpoProxies(amb), "conferir de novo"),
      "estado-com-saídas: sempre há como mandar conferir de novo");
  });


// ============================================ WP3 — card PROXY (gravação de 25/08)
// 4 grupos (casado · a gerar · só fala · inválido), ações vivas dentro da Fila
// (intenção em vez de botão apagado), «escolher…» recusa o próprio original,
// qualidade padrão honesta (Compacto · 1/4).
test("WP3: take marcado como fala sai da conta de proxy e «Gerar só esses N» conta só os que precisam",
  async function () {
    var amb = await pintar({ varredura: varreduraParcial() });
    amb.VIBE.produzirDecupagem = { dados: function () {
      return { comoFala: "apontar", arquivosFala: [ORIGINAIS[1]] };
    } };
    var corpo = amb.VIBE.produzirProxies.corpo();
    var lido = limpo(corpo);
    assert.ok(lido.indexOf("2 sem par pelo nome") >= 0, lido);
    assert.ok(lido.indexOf("1 só fala (dispensa)") >= 0, lido);
    assert.ok(lido.indexOf("só fala — não precisa") >= 0, lido);
    assert.ok(botaoPorTexto(corpo, "Gerar só esse 1 pelo DECUPA"), lido);
    botaoPorTexto(corpo, "Gerar só esse 1 pelo DECUPA").click();
    await assentar();
    assert.deepEqual(amb.chamadas.listasGravadas[0].conteudo.split("\n"), [ORIGINAIS[2]],
      "o take de fala não vai pro motor");
  });

test("WP3: sem nada a gerar (só fala sem par), o card diz que está completo em vez de virar gate",
  async function () {
    var amb = await pintar({ varredura: {
      pares: [{ original: ORIGINAIS[0], proxy: ORIGINAIS[0].replace(".MP4", "_Proxy.MP4"), via: "camera" }],
      sem_par: [ORIGINAIS[1]], originais: ORIGINAIS.slice(0, 2),
      proxies: [ORIGINAIS[0].replace(".MP4", "_Proxy.MP4")], camera: 1
    } });
    amb.VIBE.produzirDecupagem = { dados: function () {
      return { comoFala: "apontar", arquivosFala: [ORIGINAIS[1]] };
    } };
    var corpo = amb.VIBE.produzirProxies.corpo();
    var lido = limpo(corpo);
    assert.ok(lido.indexOf("tudo que precisa de proxy já tem ✓") >= 0, lido);
    assert.ok(!botaoPorTexto(corpo, "Gerar só esses"), lido);
  });

test("WP3: dentro da Fila o card mostra a intenção («serão gerados ao disparar») em vez de um botão apagado",
  async function () {
    var amb = await pintar({ varredura: varreduraParcial() });
    var corpo = amb.VIBE.produzirProxies.corpo(null, null, { configOnly: true });
    var lido = limpo(corpo);
    assert.ok(lido.indexOf("os 2 sem proxy serão gerados ao disparar a fila") >= 0, lido);
    assert.ok(lido.indexOf("Compacto · 1/4") >= 0, "a intenção diz a qualidade: " + lido);
    assert.ok(!botaoPorTexto(corpo, "Gerar só esses"), "nenhum botão de execução pra Fila apagar");
    assert.ok(botaoPorTexto(corpo, "Apontar a pasta dos proxies"), "as ações leves continuam");
  });

test("WP3: «escolher…» recusa o próprio original como proxy dele", async function () {
  var amb = await pintar({
    varreduras: [varreduraParcial(), {
      pares: [{ original: ORIGINAIS[1], proxy: "F:\\PROXIES_EXTRA\\A002.mov", via: "pasta" }],
      sem_par: [ORIGINAIS[2]], originais: ORIGINAIS,
      proxies: ["F:\\PROXIES_EXTRA\\A002.mov"], camera: 0
    }],
    pastaEscolhida: ORIGINAIS[2]     // o diálogo devolve o PRÓPRIO original
  });
  botaoPorTexto(corpoProxies(amb), "Apontar a pasta dos proxies").click();
  await assentar();
  botaoPorTexto(corpoProxies(amb), "escolher…").click();
  await assentar();
  assert.equal(amb.VIBE.produzirProxies.dados().conferencia.pares.length, 1,
    "o par A003.MP4 ← A003.MP4 não entrou");
  assert.ok(amb.chamadas.toasts.some(function (t) { return t.indexOf("próprio original") >= 0; }),
    amb.chamadas.toasts.join(" | "));
});

test("WP3: par escolhido à mão é rotulado como tal, e o CTA de vincular sobrevive à Fila", async function () {
  var amb = await pintar({
    varreduras: [varreduraParcial(), {
      pares: [], sem_par: [ORIGINAIS[1], ORIGINAIS[2]], originais: ORIGINAIS, proxies: [], camera: 0
    }],
    pastaEscolhida: "F:\\PROXIES_EXTRA\\A002_meu.mov"
  });
  botaoPorTexto(corpoProxies(amb), "Apontar a pasta dos proxies").click();
  await assentar();
  botaoPorTexto(corpoProxies(amb), "escolher…").click();
  await assentar();
  var conf = amb.VIBE.produzirProxies.dados().conferencia;
  assert.equal(conf.pares.length, 1);
  assert.equal(conf.pares[0].via, "escolhido");
  var cta = botaoPorTexto(corpoProxies(amb), "Vincular o 1 par ›");
  assert.ok(cta);
  assert.equal(cta.getAttribute("data-fila"), "mantem");
});

test("WP3: a qualidade nasce honesta — Compacto (usa a placa) e 1/4 (a análise roda a 480 px)", async function () {
  var amb = await pintar({ varredura: varreduraVazia() });
  var d = amb.VIBE.produzirProxies.dados();
  assert.equal(d.codec, "h264");
  assert.equal(d.escala, "quarto");
  botaoPorTexto(corpoProxies(amb), "▾ qualidade dos proxies").click();
  await assentar();
  var lido = lidoProxies(amb);
  assert.ok(lido.indexOf("usa a placa de vídeo quando ela existe") >= 0, lido);
  assert.ok(lido.indexOf("roda a 480 px sobre o proxy") >= 0, lido);
});

// ================================================================ WP4b — material vindo de uma bin
test("com o material numa bin do Premiere, a conferência manda a LISTA (originais + proxies anexados) em vez de varrer a pasta do projeto",
  async function () {
    var amb = await pintar({
      varreduraPorPasta: function (pasta) {
        if (pasta === "C:/proj") {
          return { pares: [{ original: "K:/ev/A.mp4", proxy: "K:/ev/Proxies/A_Proxy.mov", via: "premiere" }],
            sem_par: ["K:/ev/B.mp4"], originais: ["K:/ev/A.mp4", "K:/ev/B.mp4"],
            proxies: ["K:/ev/Proxies/A_Proxy.mov"], camera: 0, ausentes: [] };
        }
        return varreduraCheia();
      }
    });
    var lista = { chave: "bin:bin-7", originais: ["K:/ev/A.mp4", "K:/ev/B.mp4"],
      pares: [{ original: "K:/ev/A.mp4", proxy: "K:/ev/Proxies/A_Proxy.mov" }] };
    amb.VIBE.produzirBrutos.dados = function () {
      return { origem: "projeto", pasta: "C:/proj", plano: null,
        lista: lista.originais.map(function (c) { return { caminho: c }; }) };
    };
    amb.VIBE.produzirBrutos.itensDoMaterial = function () { return lista; };
    amb.VIBE.produzirEtapas.proxies.materialMudou("C:/proj");
    await assentar();
    var ultima = amb.chamadas.varrer[amb.chamadas.varrer.length - 1];
    assert.equal(ultima.pasta, "C:/proj");
    assert.deepEqual(ultima.lista, lista, "a lista vai junto — a pasta do projeto não tem vídeo");
    var d = amb.VIBE.produzirProxies.dados();
    assert.equal(d.scan.pares.length, 1);
    assert.deepEqual(d.scan.sem_par, ["K:/ev/B.mp4"]);
  });


// ============================================================ wp9 — proxies por todos os caminhos
test("wp9: take só de fala sem par NÃO trava o card — a etapa fica verde e diz quem dispensa",
  async function () {
    var amb = await pintar({ varredura: {
      pares: [{ original: ORIGINAIS[0], proxy: ORIGINAIS[0].replace(".MP4", "_Proxy.MP4"), via: "camera" }],
      sem_par: [ORIGINAIS[1]], originais: ORIGINAIS.slice(0, 2),
      proxies: [ORIGINAIS[0].replace(".MP4", "_Proxy.MP4")], camera: 1
    } });
    amb.VIBE.produzirDecupagem = { dados: function () {
      return { comoFala: "apontar", arquivosFala: [ORIGINAIS[1]] };
    } };
    var P = amb.VIBE.produzirProxies;
    assert.equal(P.situacao(P.dados()), "verde",
      "o motor dispensa o take de fala (dispensado_fala); o card não pode ficar «aberto» pra sempre");
    var lido = limpo(P.corpo());
    assert.ok(lido.indexOf("tudo que precisa de proxy já tem ✓") >= 0, lido);
    assert.ok(lido.indexOf("1 só de fala não usa proxy") >= 0 || lido.indexOf("só de fala não usam proxy") >= 0, lido);
    assert.ok(P.resumo(P.dados()).indexOf("só de fala") >= 0, P.resumo(P.dados()));
    assert.equal(P.temLeitura(), true);
  });

test("wp9: original fora do lugar (ausente no disco) aparece no card com a saída, e não vira «a gerar»",
  async function () {
    var amb = await pintar({ varredura: {
      pares: [{ original: ORIGINAIS[0], proxy: ORIGINAIS[0].replace(".MP4", "_Proxy.MP4"), via: "camera" }],
      sem_par: [ORIGINAIS[1]], originais: ORIGINAIS.slice(0, 2),
      proxies: [ORIGINAIS[0].replace(".MP4", "_Proxy.MP4")], camera: 1,
      ausentes: [ORIGINAIS[2]]
    } });
    var lido = lidoProxies(amb);
    assert.ok(lido.indexOf("1 original fora do lugar") >= 0, lido);
    assert.ok(lido.indexOf("A003.MP4") >= 0, lido);
    assert.ok(lido.indexOf("Localizar arquivo") >= 0, "o gesto de religar é o mesmo da aba Takes: " + lido);
    assert.ok(botaoPorTexto(corpoProxies(amb), "Gerar só esse 1 pelo DECUPA"), "o ausente não entra na conta a gerar: " + lido);
  });

test("wp9: «escolher…» recusa o arquivo que o motor apontou como inválido (maior que o original)",
  async function () {
    var pastaScan = { pares: [], sem_par: [ORIGINAIS[1], ORIGINAIS[2]], originais: ORIGINAIS, proxies: [], camera: 0 };
    var vez = 0;
    var amb = await pintar({
      // 1ª leitura: a conferência da pasta; 2ª: a pasta apontada; 3ª: a
      // validação do par escolhido (--proxies-lista com o par)
      varreduraPorPasta: function () {
        vez++;
        if (vez === 1) { return varreduraParcial(); }
        if (vez === 2) { return pastaScan; }
        return { pares: [], sem_par: [ORIGINAIS[1]], originais: [ORIGINAIS[1]], proxies: [], camera: 0,
          invalidos: [{ original: ORIGINAIS[1], proxy: "F:\\PROXIES_EXTRA\\A002_4k.mov",
            motivo: "esse arquivo é maior que o original (1920x1080 → 3840x2160) — não é o proxy dele" }] };
      },
      pastaEscolhida: "F:\\PROXIES_EXTRA\\A002_4k.mov"
    });
    botaoPorTexto(corpoProxies(amb), "Apontar a pasta dos proxies").click();
    await assentar();
    botaoPorTexto(corpoProxies(amb), "escolher…").click();
    await assentar();
    var conf = amb.VIBE.produzirProxies.dados().conferencia;
    assert.equal(conf.pares.length, 0, "o par inválido não entrou");
    assert.ok(amb.chamadas.toasts.some(function (t) { return t.indexOf("maior que o original") >= 0; }),
      amb.chamadas.toasts.join(" | "));
    var validou = amb.chamadas.varrer.filter(function (c) { return c.lista && c.lista.pares && c.lista.pares.length; });
    assert.equal(validou.length, 1, "a validação passa pelo motor (--proxies-lista com o par)");
    assert.equal(validou[0].lista.pares[0].proxy, "F:\\PROXIES_EXTRA\\A002_4k.mov");
  });


test("wp9-C: com a origem «selecao» o card PROXY varre a LISTA da seleção (casa pelo proxy anexado), não a pasta do lote velho",
  async function () {
    var amb = await pintar({
      varreduraPorPasta: function (pasta, proxies) {
        var ultima = amb && amb.chamadas ? amb.chamadas.varrer[amb.chamadas.varrer.length - 1] : null;
        var lista = ultima && ultima.lista;
        if (lista && lista.chave === "selecao:seq-1") {
          return { pares: [{ original: lista.originais[0], proxy: lista.pares[0].proxy, via: "premiere" }],
            sem_par: [], originais: lista.originais.slice(), proxies: [lista.pares[0].proxy], camera: 0 };
        }
        return varreduraCheia();
      }
    });
    // os Brutos passam a dizer: origem = seleção da timeline (lote velho solto)
    amb.VIBE.produzirBrutos.dados = function () {
      return { origem: "selecao", pasta: "K:/wp7b", plano: null, selecaoSeqId: "seq-1",
        lista: [{ caminho: "K:/wp7b/P1054686.MOV", proxy: "K:/wp7b/Proxies/P1054686_Proxy.mov" }] };
    };
    amb.VIBE.produzirBrutos.materialAtual = function (st) { return (st && st.pasta) || ""; };
    amb.VIBE.produzirBrutos.itensDoMaterial = function () {
      return { chave: "selecao:seq-1", originais: ["K:/wp7b/P1054686.MOV"],
        pares: [{ original: "K:/wp7b/P1054686.MOV", proxy: "K:/wp7b/Proxies/P1054686_Proxy.mov" }] };
    };
    amb.VIBE.produzirProxies.corpo();
    await assentar();
    var ultima = amb.chamadas.varrer[amb.chamadas.varrer.length - 1];
    assert.equal(ultima.pasta, "K:/wp7b", "a pasta é a comum da seleção");
    assert.equal(ultima.lista.chave, "selecao:seq-1", "a varredura leva a lista da seleção (--proxies-lista)");
    var P = amb.VIBE.produzirProxies;
    assert.equal(P.situacao(P.dados()), "verde");
    assert.equal(P.resumo(P.dados()), "1 proxy pronto");
    assert.equal(P.grupos().precisam.length, 0);
  });
