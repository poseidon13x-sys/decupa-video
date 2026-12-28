"use strict";
// WP5b — o Diretor IA dirige sobre a POOL escolhida no topo da Livre.
//
// Decisão do dono (25/08) + spec 2026-08-26-wp5-livre-ferramentas-design.md
// («Decisões de desenho — wp5b», B1/B2/B4): o card «Gerar ideia» hospedado no
// grupo «Diretor IA» deixa de obedecer ao que ficou salvo numa sessão antiga e
// passa a obedecer à pool do topo.
//
// O que este arquivo tranca:
//  · pool «seleção na timeline» → fonte = "selecao", e os PROXIES da seleção
//    são garantidos ANTES de dirigir (o mesmo gesto do «Decupar só a seleção»);
//  · proxy que o editor cancelou (ou que não ficou pronto) NÃO dirige — a
//    recusa aparece dentro do próprio card;
//  · qualquer outra pool → fonte = "memoria", sem tocar em proxy de seleção,
//    e a faixa «sobre: …» diz a pool, o acervo e o limite honesto (diretor.py
//    não tem flag de restrição por pilha: só --fonte memoria|selecao);
//  · acervo com proxy faltando → recusa com o número e o botão que leva à
//    Fila (PROXY); o Diretor NÃO roda e nenhum proxy é gerado aqui;
//  · a porta recebe o HOST do card (o progresso real nasce dentro dele);
//  · sem VIBE.montagemUI (ordem dos <script>) nada quebra.
//
// WP5c (26/08): o card «Gerar ideia» não mora mais aberto na aba — ele nasce
// dentro da JANELA da ferramenta «Diretor IA» (o pop-up do dock, carregado
// aqui de verdade). Tudo o que este arquivo tranca continua valendo palavra
// por palavra; só o anfitrião mudou de endereço.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");

// ------------------------------------------------------------------ DOM fake
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.type = ""; this.id = "";
  this.parentNode = null;
  this.isConnected = true;
  this.offsetParent = null;
  this.scrollTop = 0;
  var self = this;
  this.classList = {
    add: function (c) {
      if (String(self.className).split(/\s+/).indexOf(c) < 0) {
        self.className = (self.className ? self.className + " " : "") + c;
      }
    },
    remove: function (c) {
      self.className = String(self.className).split(/\s+/).filter(function (x) {
        return x && x !== c;
      }).join(" ");
    },
    contains: function (c) { return String(self.className).split(/\s+/).indexOf(c) >= 0; },
    toggle: function (c, liga) { if (liga) { self.classList.add(c); } else { self.classList.remove(c); } }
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
Elemento.prototype.click = function () { if (this.listeners.click) { this.listeners.click({
  preventDefault: function () {}, stopPropagation: function () {}
}); } };
Elemento.prototype.querySelector = function (seletor) {
  return buscar(this, seletor);
};
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});

// seletor mínimo do painel: ".classe" e '.classe[attr="valor"]'
function casa(no, seletor) {
  var m = /^\.([\w-]+)(?:\[([\w-]+)="([^"]*)"\])?$/.exec(String(seletor || ""));
  if (!m) { return false; }
  if (String(no.className || "").split(/\s+/).indexOf(m[1]) < 0) { return false; }
  if (m[2] && no.getAttribute(m[2]) !== m[3]) { return false; }
  return true;
}
function buscar(no, seletor) {
  var filhos = no.children || [], i, achado;
  for (i = 0; i < filhos.length; i++) {
    if (casa(filhos[i], seletor)) { return filhos[i]; }
    achado = buscar(filhos[i], seletor);
    if (achado) { return achado; }
  }
  return null;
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
  if (no.textContent) { return String(no.textContent); }
  return String(no.innerHTML || "");
}
function cardIdeia(amb) {
  return porClasse(amb.raiz, "lvx-card-hospedado").filter(function (c) {
    return c.getAttribute("data-etapa") === "ideia";
  })[0] || null;
}
function respirar() {
  return new Promise(function (ok) { setTimeout(ok, 0); });
}

var FERRAMENTAS_FAKE = [
  { id: "decuparsel", nome: "Decupar só a seleção", icone: "decupar", familia: "lar", desc: "d" },
  { id: "grading", nome: "Grading", icone: "grading", familia: "gld", desc: "d" }
];

// manifesto de acervo como o Python escreve: originais {id: caminho} e
// proxies {id: caminho} (brain/decupar_pipeline.py:1263)
function manifesto(nome, originais, proxies) {
  var man = { acervo_nome: nome, takes: [], originais: {}, proxies: {} };
  var i;
  for (i = 0; i < originais; i++) { man.originais["f" + i] = "F:/brutos/C" + i + ".MP4"; }
  for (i = 0; i < proxies; i++) { man.proxies["f" + i] = "F:/brutos/Proxies/C" + i + "_Proxy.mov"; }
  return man;
}

function ambiente(opcoes) {
  opcoes = opcoes || {};
  var doc = null;
  var registro = {
    ordem: [], gerar: [], proxies: [], navegacoes: [],
    donos: {}, favoritos: {},
    estado: {
      nav: {}, gruposLivre: { diretoria: true }, grade: { bpm: 124 },
      pool: opcoes.pool || { nome: "Ouro", simbolo: "✦", tipo: "pilha", pilha: "ouro" },
      pools: []
    },
    patches: []
  };
  var selecionados = opcoes.selecionados === undefined ? 2 : opcoes.selecionados;
  var dump = { seq: { sequenceID: "S1", fps: 30 }, audio: [], video: [] };
  for (var iSel = 0; iSel < selecionados; iSel++) {
    dump.video.push({ track: 0, nodeId: "V" + iSel, nome: "c" + iSel + ".mov",
      path: "F:/brutos/C" + iSel + ".MP4", start: iSel, end: iSel + 2, selecionado: true });
  }
  var ativo = opcoes.semAcervo === true ? null : {
    id: "ev1", nome: opcoes.acervo || "Evento (bin)", ativo: true, marcado: true,
    man: manifesto(opcoes.acervo || "Evento (bin)",
      opcoes.originais === undefined ? 6 : opcoes.originais,
      opcoes.proxies === undefined ? 6 : opcoes.proxies)
  };

  // a raiz do painel: a aba Livre mora dentro dela e o dock pendura o pop-up
  // aqui do lado (é o #vibe-root do produto)
  registro.raiz = new Elemento("div");
  registro.raiz.id = "vibe-root";
  doc = {
    head: new Elemento("head"), body: new Elemento("body"),
    createElement: function (t) { return new Elemento(t); },
    getElementById: function (id) { return id === "vibe-root" ? registro.raiz : null; },
    querySelector: function (seletor) { return buscar(registro.raiz, seletor); },
    querySelectorAll: function () { return []; }
  };

  var VIBE = {
    env: { isCEP: false },
    config: {},
    ui: {
      h: function (tag, cls, html) {
        var e = doc.createElement(tag);
        if (cls) { e.className = cls; }
        if (html != null) { e.innerHTML = html; }
        return e;
      },
      famClass: function (f) { return "fam-" + (f || "lar"); },
      chip: function (rot, n, on, op) {
        var e = doc.createElement("button");
        e.className = "chip" + (on ? " on" : "");
        e.textContent = typeof rot === "string" ? rot : "";
        if (op && op.onClick) { e.addEventListener("click", op.onClick); }
        return e;
      },
      botao: function (rot) {
        var e = doc.createElement("button");
        e.className = "btn"; e.textContent = String(rot || "");
        return e;
      },
      ajudaBtn: function (txt) {
        var e = doc.createElement("button");
        e.className = "help-btn"; e.ajuda = String(txt);
        return e;
      },
      toast: function () {}
    },
    icons: { el: function () { return doc.createElement("i"); }, svg: function () { return "<svg></svg>"; } },
    estado: {
      dados: function () { return registro.estado; },
      patch: function (p) { registro.patches.push(p); },
      set: function () {}, salvar: function () {}, acao: function () {}
    },
    ponte: {
      CANCELADO: {},
      lerMemoria: function () { return opcoes.memoria || {}; },
      salvarMemoria: function () {},
      projetoInfo: function () { return Promise.resolve({}); },
      pastaTrabalho: function () { return null; },
      eventosSelecionados: function () {
        return { todos: ativo ? [ativo] : [], selecionados: ativo ? [ativo] : [], ativo: ativo };
      },
      evalJsx: function () { return Promise.resolve("{}"); },
      jsonDe: function () { return JSON.parse(JSON.stringify(dump)); },
      rodarPython: function () { return Promise.resolve({}); }
    },
    nav: {
      FERRAMENTAS: FERRAMENTAS_FAKE,
      AJUDA_GRUPOS_LIVRE: null,
      irProduzir: function (etapa, foco) {
        registro.navegacoes.push({ etapa: etapa, foco: foco });
        return true;
      },
      irAba: function (aba) { registro.navegacoes.push({ aba: aba }); return true; }
    },
    acoes: {},
    eventos: {
      assinar: function (nome, fn) {
        registro.eventos = registro.eventos || {};
        (registro.eventos[nome] = registro.eventos[nome] || []).push(fn);
        return function () {};
      },
      emitir: function (nome) {
        var lista = ((registro.eventos || {})[nome] || []).slice();
        for (var i = 0; i < lista.length; i++) { lista[i](); }
      }
    },
    produzir: {
      dados: function () { return { modo: "fila", etapas: {} }; },
      assinar: function (fn) { registro.publicar = fn; return function () {}; }
    }
  };
  FERRAMENTAS_FAKE.forEach(function (f) { VIBE.acoes[f.id] = { rodar: function () {} }; });

  // o card «Gerar ideia» REAL tem o contrato {iniciar, corpo(sit, st, opts),
  // recolher, parar} e — wp5b — chama opts.gerar com o MESMO opts que iria
  // pro motor ({host, camadaId}). O dono fake reproduz isso e nada mais.
  VIBE.produzirEtapas = {};
  ["musica", "estilo", "ideia"].forEach(function (id) {
    var reg = { id: id, opts: [], hostEtapa: null };
    if (id === "ideia") { reg.hostEtapa = new Elemento("div"); reg.hostEtapa.className = "pzi-mont-host"; }
    registro.donos[id] = reg;
    VIBE.produzirEtapas[id] = {
      iniciar: function () {},
      corpo: function (sit, st, opts) {
        reg.opts.push(opts || null);
        var e = new Elemento("div");
        e.className = "fake-" + id;
        if (id === "ideia") {
          var host = reg.hostEtapa;          // host PERSISTENTE (contrato real)
          var cta = new Elemento("button");
          cta.className = "pzi-cta";
          cta.textContent = "▶ Gerar ideia";
          cta.addEventListener("click", function () {
            var pedido = { host: host, camadaId: "cam1" };
            return (opts && typeof opts.gerar === "function") ?
              opts.gerar(pedido) : null;
          });
          e.appendChild(cta); e.appendChild(host);
        }
        return e;
      },
      recolher: function () {},
      parar: function () {}
    };
  });

  var janela = { VIBE: VIBE, addEventListener: function () {} };
  janela.window = janela;
  raiz.carregarVibe(["dock.js", "livre.js"], {
    document: doc, window: janela,
    setInterval: function () { return 0; }, clearInterval: function () {},
    setTimeout: function () { return 0; }, clearTimeout: function () {}
  });

  // as duas portas que o wp5b atravessa, com registro de ORDEM
  if (opcoes.semMontagemUI !== true) {
    VIBE.montagemUI = { gerarIdeia: function (opts) {
      registro.ordem.push("gerarIdeia");
      registro.gerar.push(opts);
      return Promise.resolve({ ok: true });
    } };
  }
  VIBE.prepararProxiesDecupSel = function (prep, prog) {
    registro.ordem.push("proxies");
    registro.proxies.push({ prep: prep, prog: prog });
    if (opcoes.proxySelecaoFalha) {
      return Promise.reject(new Error("ação cancelada; nenhum clipe foi alterado"));
    }
    return Promise.resolve(prep);
  };

  registro.VIBE = VIBE;
  registro.doc = doc;
  return registro;
}

function pintar(opcoes) {
  var amb = ambiente(opcoes);
  amb.host = new Elemento("div");
  amb.raiz.appendChild(amb.host);
  amb.desmontar = amb.VIBE.views.livre(amb.host, {});
  // WP5c: o card do Diretor só existe com a JANELA dele aberta — é o clique no
  // tile «Diretor IA» (dock.rodar -> popupDireto -> abrirAjustes)
  amb.abriu = amb.VIBE.livre.abrirFerramentaPopup("diretoria");
  return amb;
}

// ==================================================== B1: a pool vira a fonte
test("pool «seleção na timeline»: proxies da seleção ANTES de dirigir, e a " +
  "fonte do Diretor vira «selecao»", async function () {
    var amb = pintar({ pool: { nome: "Seleção na timeline", tipo: "selecao" } });
    await amb.VIBE.livre.dirigirSobreAPool();
    assert.deepEqual(amb.ordem, ["proxies", "gerarIdeia"],
      "o proxy da seleção é resolvido ANTES do Diretor — nunca depois");
    assert.equal(amb.gerar.length, 1);
    assert.equal(amb.gerar[0].fonte, "selecao",
      "a fonte é gravada pela porta única (fluxo.js grava d.fonte + persiste)");
    assert.deepEqual(JSON.parse(JSON.stringify(amb.proxies[0].prep)), { fps: 30, clips: [] },
      "o prep é o do livreDecupSelPreparar — o mesmo do «Decupar só a seleção»");
  });

test("pool de acervo: fonte «memoria», e nenhum proxy de seleção é tocado",
  async function () {
    var amb = pintar({ pool: { nome: "Ouro", simbolo: "✦", tipo: "pilha", pilha: "ouro" } });
    await amb.VIBE.livre.dirigirSobreAPool();
    assert.deepEqual(amb.ordem, ["gerarIdeia"],
      "pool de acervo não mexe na seleção da timeline");
    assert.equal(amb.gerar[0].fonte, "memoria");
    assert.equal(amb.proxies.length, 0);
  });

test("os acervos NÃO são inventados aqui: o pedido sai só com a fonte e o host",
  async function () {
    var amb = pintar({});
    await amb.VIBE.livre.dirigirSobreAPool();
    var chaves = Object.keys(amb.gerar[0]).sort();
    assert.deepEqual(chaves, ["fonte", "host", "pilhas"],
      "pedido.acervos continua nascendo em rodarDiretor (acervosDaMontagem) — " +
      "a Livre não mantém uma segunda lista de acervos; a pilha (WP5f) é a lista fechada");
  });

test("a porta recebe o HOST do card hospedado (o progresso nasce dentro dele)",
  async function () {
    var amb = pintar({});
    await amb.VIBE.livre.dirigirSobreAPool();
    var card = cardIdeia(amb);
    assert.equal(amb.abriu, true, "a janela «Diretor IA» abriu pelo pop-up do dock");
    assert.ok(card, "o card «ideia» está hospedado dentro da janela");
    assert.equal(amb.gerar[0].host, card,
      "sem host explícito, a Livre entrega o próprio card");
  });

test("o botão «▶ Gerar ideia» do card passa pelo caminho da Livre e entrega o " +
  "host DA ETAPA", async function () {
    var amb = pintar({});
    var card = cardIdeia(amb);
    var cta = porClasse(card, "pzi-cta")[0];
    assert.ok(cta, "o card da janela mostra o CTA real do dono");
    assert.ok(amb.donos.ideia.opts[0] && typeof amb.donos.ideia.opts[0].gerar === "function",
      "a Livre passa o hook opcional {gerar} ao montar o card da janela «diretoria»");
    assert.equal(amb.donos.musica.opts[0], null,
      "só o card que dirige recebe hook — Música & Cortes segue como no wp5a");
    cta.click();
    await respirar();
    await respirar();
    assert.equal(amb.gerar.length, 1);
    assert.equal(amb.gerar[0].host, amb.donos.ideia.hostEtapa,
      "o host é o da própria etapa (pzi-mont-host), não um host inventado");
    assert.equal(amb.gerar[0].camadaId, "cam1", "a grade escolhida segue viajando");
    assert.equal(amb.gerar[0].fonte, "memoria");
  });

// ==================================================== B2: proxies antes de dirigir
test("seleção sem proxy pronto (cancelou): NÃO dirige e a recusa fica no card",
  async function () {
    var amb = pintar({ pool: { nome: "Seleção na timeline", tipo: "selecao" },
      proxySelecaoFalha: true });
    await amb.VIBE.livre.dirigirSobreAPool();
    assert.deepEqual(amb.ordem, ["proxies"], "o Diretor não roda sem proxy");
    assert.equal(amb.gerar.length, 0);
    var recusa = porClasse(cardIdeia(amb), "lvx-recusa")[0];
    assert.ok(recusa, "a recusa aparece DENTRO do card, não num toast que some");
    assert.ok(texto(porClasse(recusa, "lvx-recusa-txt")[0]).length > 0);
  });

test("acervo com proxy faltando: recusa com o número e DUAS saídas (gerar agora · seguir sem proxy avisado); " +
  "o Diretor não roda sozinho", async function () {
    var amb = pintar({ originais: 9, proxies: 5 });
    await amb.VIBE.livre.dirigirSobreAPool();
    assert.equal(amb.gerar.length, 0, "não se dirige sobre material que não dá pra analisar");
    assert.equal(amb.proxies.length, 0, "o gerador da SELEÇÃO não é chamado pro acervo");
    var recusa = porClasse(cardIdeia(amb), "lvx-recusa")[0];
    assert.ok(recusa);
    assert.ok(/^faltam 4 proxies deste acervo/.test(texto(porClasse(recusa, "lvx-recusa-txt")[0])),
      texto(porClasse(recusa, "lvx-recusa-txt")[0]));
    var botoes = porClasse(recusa, "lvx-recusa-btn");
    assert.equal(texto(botoes[0]), "Gerar os 4 que faltam agora", "wp9: gerar aqui, como a seleção faz");
    assert.equal(texto(botoes[1]), "Seguir sem proxy — avisado", "wp9: a decisão explícita é a 2ª opção");
    // 2ª opção: dirige, com a decisão no pedido e o aviso na cara do editor
    botoes[1].click();
    await new Promise(function (r) { setImmediate(r); });
    await new Promise(function (r) { setImmediate(r); });
    assert.equal(amb.gerar.length, 1, "seguir sem proxy dirige");
    assert.equal(amb.gerar[0].semProxyAvisado, true, "a decisão viaja no pedido");
    var nota = porClasse(cardIdeia(amb), "lvx-semproxy")[0];
    assert.ok(nota && /sem proxy/.test(texto(nota)) && /decisão sua/.test(texto(nota)),
      "aviso persistente no card: " + (nota ? texto(nota) : "(nenhum)"));
  });

test("wp9: «Gerar os N que faltam agora» gera só os faltantes pelo motor local, anexa no projeto e então dirige",
  async function () {
    var amb = pintar({ originais: 6, proxies: 4 });
    var listas = [], pythons = [], anexos = [], varridos = [];
    amb.VIBE.ponte.BRAIN = "C:/DECUPA/brain";
    amb.VIBE.ponte.gravarTmp = function (nome, conteudo) { listas.push({ nome: nome, conteudo: conteudo }); return "C:/tmp/" + nome; };
    amb.VIBE.ponte.removerTmp = function () {};
    amb.VIBE.ponte.rodarPython = function (script, args) {
      pythons.push({ script: script, args: args });
      return Promise.resolve({ resumo: { total: 2, ok: 2, falhas: [] } });
    };
    amb.VIBE.ponte.corrente = { proxiesCamera: function (pasta, proxies, lista) {
      varridos.push({ pasta: pasta, lista: lista });
      return Promise.resolve({ pares: (lista.originais || []).map(function (o) {
        return { original: o, proxy: o.replace(/\/([^\/]+)\.MP4$/, "/Proxies/$1_Proxy.mov"), via: "decupa" };
      }), sem_par: [], originais: lista.originais, proxies: [], camera: 0 });
    } };
    amb.VIBE.ponte.anexarProxiesDePares = function (pares) { anexos.push(pares); return Promise.resolve({ anexados: pares.length }); };
    await amb.VIBE.livre.dirigirSobreAPool();
    var recusa = porClasse(cardIdeia(amb), "lvx-recusa")[0];
    porClasse(recusa, "lvx-recusa-btn")[0].click();
    for (var i = 0; i < 8; i++) { await new Promise(function (r) { setImmediate(r); }); }
    assert.equal(pythons.length, 1, "uma rodada do gerador local");
    assert.ok(/proxies\/gerar\.py$/.test(pythons[0].script), pythons[0].script);
    assert.equal(String(pythons[0].args[0]), "--lista");
    assert.equal(JSON.stringify(listas[0].conteudo.split("\n")), JSON.stringify(["F:/brutos/C4.MP4", "F:/brutos/C5.MP4"]),
      "só os que faltam — o que já tem proxy não é refeito");
    assert.equal(varridos.length, 1, "os pares saem do resolvedor do motor (--proxies-lista)");
    assert.equal(anexos.length, 1);
    assert.equal(anexos[0].length, 2, "os 2 proxies novos são anexados no projeto");
    assert.equal(amb.gerar.length, 1, "com os proxies no lugar, o Diretor roda");
    assert.ok(!amb.gerar[0].semProxyAvisado, "gerou de verdade: não é o caminho «sem proxy»");
  });

test("wp9: coberturaProxiesAcervo confere o DISCO pela porta da ponte — proxy do manifesto que sumiu conta como faltando",
  function () {
    var amb = ambiente({});
    var F = amb.VIBE.livreFatia7;
    var man = manifesto("X", 6, 6);
    amb.VIBE.ponte._paresDeProxy = function (m) {
      var pares = [], faltando = [], id;
      for (id in m.originais) {
        if (id === "f1" || id === "f3") { faltando.push(id); continue; }
        pares.push({ original: m.originais[id], proxy: m.proxies[id] });
      }
      return { pares: pares, faltando: faltando };
    };
    var c = F.coberturaProxiesAcervo(man);
    assert.equal(c.total, 6);
    assert.equal(c.faltam, 2, "o manifesto diz que tem, o disco diz que não");
    assert.equal(c.foraDoLugar, 2);
    assert.equal(JSON.stringify(c.faltantes), JSON.stringify(["F:/brutos/C1.MP4", "F:/brutos/C3.MP4"]));
  });

test("acervo com cobertura completa não incomoda ninguém", async function () {
  var amb = pintar({ originais: 9, proxies: 9 });
  await amb.VIBE.livre.dirigirSobreAPool();
  assert.equal(amb.gerar.length, 1);
  assert.equal(porClasse(cardIdeia(amb), "lvx-recusa").length, 0);
});

test("coberturaProxiesAcervo lê o manifesto (originais × proxies) e não chuta",
  function () {
    var amb = ambiente({});
    var F = amb.VIBE.livreFatia7;
    var c = F.coberturaProxiesAcervo(manifesto("X", 6, 2));
    assert.equal(c.total, 6);
    assert.equal(c.faltam, 4);
    assert.equal(c.faltantes.length, 4, "quem falta vem listado — é a lista do gerador");
    var vazio = F.coberturaProxiesAcervo(null);
    assert.equal(vazio.total, 0);
    assert.equal(vazio.faltam, 0, "sem manifesto ninguém é barrado — a última defesa é o motor");
  });

// ==================================================== B4/B5: a faixa «sobre: …»
test("a faixa do card «ideia» mostra a pool, o acervo e o limite honesto",
  async function () {
    var amb = pintar({ acervo: "Evento (bin)" });
    await respirar();
    var fonte = porClasse(cardIdeia(amb), "lvx-fonte")[0];
    assert.equal(texto(fonte),
      "sobre: ✦ Ouro · 43 takes · acervo Evento (bin) — só estes",
      "WP5f: o nome do pool é uma promessa — nada de «decupagem inteira»");
  });

test("na seleção a faixa conta CLIPES, não takes", async function () {
  var amb = pintar({ pool: { nome: "Seleção na timeline", tipo: "selecao" }, selecionados: 3 });
  await respirar();
  assert.equal(texto(porClasse(cardIdeia(amb), "lvx-fonte")[0]),
    "sobre: seleção na timeline · 3 clipes — só estes");
});

test("a faixa curta do wp5a sobrevive nos outros cards da janela", async function () {
  var amb = pintar({});
  await respirar();
  var card = porClasse(amb.raiz, "lvx-card-hospedado").filter(function (c) {
    return c.getAttribute("data-etapa") === "musica";
  })[0];
  assert.equal(texto(porClasse(card, "lvx-fonte")[0]), "sobre: ✦ Ouro · 43 takes",
    "só quem dirige ganha a faixa longa");
});

// ==================================================== ordem dos <script>
test("sem VIBE.montagemUI (livre.js carrega antes) nada quebra: recusa honesta",
  async function () {
    var amb = pintar({ semMontagemUI: true });
    var saida = await amb.VIBE.livre.dirigirSobreAPool();
    assert.equal(saida, null, "sem motor não há montagem — e nenhum erro estoura");
    var recusa = porClasse(cardIdeia(amb), "lvx-recusa")[0];
    assert.ok(recusa, "o editor fica sabendo, em vez de clicar num botão morto");
  });

// ==================================================== WP5b · a prévia real
// Aceite vivo de 26/08: o Diretor RODOU (forense com plano válido), mas o card
// hospedado ficou preso em «montando a ideia…» e o job seguiu «rodando 0/1»
// para sempre. Causa: depois do plano, rodarDiretor ficava pendurado no
// promise da confirmação da prévia — e essa confirmação era um MODAL da
// estação Montar. Fora dela ninguém responde àquele modal, e nada estoura:
// não há erro, não há timeout, o job nunca sai de «rodando».
// Conserto: quem entrega um host a gerarIdeia recebe a MESMA pergunta dentro
// desse host (fluxo.js::confirmarPreviaDiretor).
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

function carregarFluxo(doc) {
  var VIBE = { estacoes: {}, views: {}, config: { PROJECT: "C:/repo" },
    icons: { svg: function () { return "<svg></svg>"; },
      el: function () { return doc.createElement("i"); } },
    estado: {}, fila: {}, proxyVigia: {}, briefing: {}, env: {},
    previaDiretor: { estimativaCortes: function () { return 1; } },
    ponte: { CANCELADO: {} } };
  VIBE.ui = {
    h: function (tag, cls, html) {
      var e = doc.createElement(tag);
      if (cls) { e.className = cls; }
      if (html != null) { e.innerHTML = html; }
      return e;
    },
    famClass: function (f) { return "fam-" + (f || "lar"); },
    modal: function (opts) { VIBE.ui._ultimoModal = opts; },
    toast: function () {}
  };
  var janela = { VIBE: VIBE };
  janela.window = janela;
  var ctx = { window: janela, VIBE: VIBE, document: doc, console: console,
    Promise: Promise, JSON: JSON, Object: Object, Array: Array, Number: Number,
    String: String, Boolean: Boolean, Math: Math, Date: Date, RegExp: RegExp,
    Error: Error, isFinite: isFinite, isNaN: isNaN, parseInt: parseInt,
    parseFloat: parseFloat,
    setTimeout: function () { return 0; }, clearTimeout: function () {},
    setInterval: function () { return 0; }, clearInterval: function () {} };
  vm.createContext(ctx);
  var arq = path.join(__dirname, "..", "js", "v4", "fluxo.js");
  vm.runInContext(fs.readFileSync(arq, "utf8"), ctx, { filename: arq });
  return VIBE;
}
function docSimples() {
  return { head: new Elemento("head"), body: new Elemento("body"),
    createElement: function (t) { return new Elemento(t); },
    getElementById: function () { return null; },
    querySelector: function () { return null; } };
}

test("com host, a confirmação da prévia nasce DENTRO dele — e «montar» resolve",
  async function () {
    var doc = docSimples();
    var VIBE = carregarFluxo(doc);
    var host = new Elemento("div");
    var previa = new Elemento("div"); previa.className = "pv-host";
    var p = VIBE.montagemUI.confirmarPrevia(host, {
      titulo: "Criar ideia irmã", corpoHtml: "Duplico a «EDIÇÃO A»…", corpoEl: previa });
    var caixa = porClasse(host, "fx-previa-host")[0];
    assert.ok(caixa, "a pergunta mora no host que o chamador entregou");
    assert.ok(porClasse(caixa, "pv-host").length === 1, "com a prévia REAL dentro");
    assert.equal(VIBE.ui._ultimoModal, undefined, "e nenhum modal invisível é aberto");
    var botoes = todos(caixa).filter(function (e) { return e.tagName === "BUTTON"; });
    assert.deepEqual(botoes.map(texto), ["cancelar", "montar"]);
    botoes[1].click();
    assert.equal(await p, true, "«montar» destrava a corrente — o job segue e termina");
    assert.equal(porClasse(host, "fx-previa-host").length, 0, "a pergunta some ao ser respondida");
  });

test("com host, «cancelar» resolve false (nada fica pendurado)", async function () {
  var doc = docSimples();
  var VIBE = carregarFluxo(doc);
  var host = new Elemento("div");
  var p = VIBE.montagemUI.confirmarPrevia(host, { titulo: "Criar ideia irmã", corpoHtml: "x" });
  todos(porClasse(host, "fx-previa-host")[0]).filter(function (e) {
    return e.tagName === "BUTTON" && texto(e) === "cancelar";
  })[0].click();
  assert.equal(await p, false);
});

test("sem host (estação Montar / Fila) o caminho continua sendo o modal de sempre",
  async function () {
    var doc = docSimples();
    var VIBE = carregarFluxo(doc);
    var p = VIBE.montagemUI.confirmarPrevia(null, { titulo: "Criar ideia irmã", corpoHtml: "x" });
    var opts = VIBE.ui._ultimoModal;
    assert.ok(opts, "sem host, o modal da estação abre igualzinho");
    assert.equal(opts.ok, "montar");
    assert.equal(opts.cancelar, "cancelar");
    opts.aoOk();
    assert.equal(await p, true);
  });

test("host que já saiu do DOM cai no modal — nunca num limbo", async function () {
  var doc = docSimples();
  var VIBE = carregarFluxo(doc);
  var morto = new Elemento("div");
  morto.isConnected = false;
  VIBE.montagemUI.confirmarPrevia(morto, { titulo: "Criar ideia irmã", corpoHtml: "x" });
  assert.ok(VIBE.ui._ultimoModal, "sem host vivo, a pergunta ainda tem onde aparecer");
  assert.equal(porClasse(morto, "fx-previa-host").length, 0);
});

test("na janela da Livre: a prévia cai no card, sobrevive ao repaint e o job " +
  "sai de «rodando»", async function () {
    // dublê do motor: faz o que rodarDiretor faz depois do plano — pendura o
    // progresso no host e pede a confirmação NO MESMO host. O job só termina
    // quando a pergunta é respondida.
    var amb = pintar({});
    var job = { estado: "rodando", feito: 0, total: 1 };
    amb.VIBE.montagemUI.gerarIdeia = function (opts) {
      amb.gerar.push(opts);
      var prog = new Elemento("div"); prog.className = "fx-prog";
      opts.host.appendChild(prog);
      return new Promise(function (res) {
        var caixa = new Elemento("div"); caixa.className = "fx-previa-host";
        var montar = new Elemento("button"); montar.textContent = "montar";
        montar.addEventListener("click", function () {
          if (caixa.parentNode) { caixa.parentNode.removeChild(caixa); }
          job.estado = "concluido"; job.feito = 1;
          res({ ok: true });
        });
        caixa.appendChild(montar);
        opts.host.appendChild(caixa);
      });
    };
    var card = cardIdeia(amb);
    porClasse(card, "pzi-cta")[0].click();
    await respirar();
    var caixa = porClasse(card, "fx-previa-host")[0];
    assert.ok(caixa, "a prévia real aparece DENTRO do card da janela");
    assert.equal(job.estado, "rodando", "antes da resposta o job segue rodando");
    // o card repinta o tempo todo (a linha publica); a pergunta não pode sumir
    assert.equal(typeof amb.publicar, "function", "a Livre assina a linha da Produzir");
    amb.publicar({ etapas: {} });
    amb.VIBE.eventos.emitir("decupagemAtualizada");
    await respirar();
    assert.ok(amb.donos.ideia.opts.length >= 2, "o card foi repintado de verdade");
    assert.ok(porClasse(cardIdeia(amb), "fx-previa-host")[0],
      "a pergunta sobrevive ao repaint do card — senão o editor nunca responde");
    porClasse(cardIdeia(amb), "fx-previa-host")[0].children[0].click();
    await respirar();
    assert.equal(job.estado, "concluido", "respondida, a corrente anda e o job termina");
    assert.equal(porClasse(cardIdeia(amb), "fx-previa-host").length, 0);
  });

// ==================================================== WP5b · acabamento sem estação
// Aceite vivo de 26/08 (2ª rodada): a irmã «[IDEIA B]» foi criada, mas a
// montagem morreu com «fxCfg is not defined». Causa: WP1b (0e77d370) levou a
// montagem do argv pro diretor-args.js e apagou de rodarDiretor a linha
// `var fxCfg = d.efeitos || {...}` — deixando DOIS usos órfãos no passo da
// partitura de efeitos. Como esse passo só é alcançado quando a montagem
// chega ao fim, o ReferenceError ficou dormindo até o primeiro aceite que
// montou de verdade. A configuração volta a sair do SNAPSHOT do Diretor.
test("a partitura de efeitos sai do snapshot do Diretor — sem estação, sem DOM",
  function () {
    var VIBE = carregarFluxo(docSimples());
    var F = VIBE.montagemUI.efeitosDoSnapshot;
    assert.deepEqual(JSON.parse(JSON.stringify(
      F({ efeitos: { ligado: true, permitidos: ["flash", "glitch"] } }))),
      { ligado: true, permitidos: ["flash", "glitch"] });
    assert.deepEqual(JSON.parse(JSON.stringify(F({}))), { ligado: false, permitidos: [] },
      "pedido sem efeitos não estoura — era exatamente o ReferenceError");
    assert.deepEqual(JSON.parse(JSON.stringify(F(null))), { ligado: false, permitidos: [] });
    var fonte = fs.readFileSync(path.join(__dirname, "..", "js", "v4", "fluxo.js"), "utf8");
    var corpo = fonte.slice(fonte.indexOf("async function rodarDiretor"));
    assert.ok(corpo.indexOf("var fxCfg = efeitosDoSnapshotDiretor(d);") > 0,
      "fxCfg é declarado DENTRO de rodarDiretor");
    assert.ok(corpo.indexOf("var fxCfg =") < corpo.indexOf("if (fxCfg.ligado"),
      "e antes de todo uso — nunca mais um identificador solto de closure velha");
  });

test("Fila/estação continuam iguais: um snapshot só alimenta o argv do Diretor",
  function () {
    var VIBE = carregarFluxo(docSimples());
    var arq = path.join(__dirname, "..", "js", "v4", "diretor-args.js");
    var ctx = { window: { VIBE: VIBE }, VIBE: VIBE, console: console, JSON: JSON,
      Object: Object, Array: Array, Number: Number, String: String, Math: Math,
      Boolean: Boolean, Date: Date, RegExp: RegExp, Error: Error, isFinite: isFinite };
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(arq, "utf8"), ctx, { filename: arq });
    var d = { efeitos: { ligado: true, permitidos: ["flash", "glitch"] } };
    var args = VIBE.diretorArgs.montar({ memoria: "m.json", pasta: "P",
      efeitos: VIBE.montagemUI.efeitosDoSnapshot(d) });
    assert.ok(args.indexOf("--efeitos") >= 0);
    assert.equal(args[args.indexOf("--efeitos") + 1], "1");
    assert.equal(args[args.indexOf("--efeitos-permitidos") + 1], "flash,glitch",
      "o que a montagem aplica e o que o Python recebe saem do MESMO snapshot");
  });

// ==================================================== WP5b · cópia irmã vazia
test("falha antes do vínculo apaga a cópia intocada; falha ao apagar vira aviso",
  async function () {
    var VIBE = carregarFluxo(docSimples());
    var removidas = [], avisos = [];
    VIBE.ui.toast = function (t) { avisos.push(String(t)); };
    VIBE.ponte.removerSeq = function (id) { removidas.push(String(id)); return Promise.resolve(true); };
    assert.equal(await VIBE.montagemUI.desfazerIrmaVazia({ id: "seq-9", nome: "IDEIA B" }), true);
    assert.deepEqual(removidas, ["seq-9"], "cópia sem um único corte não fica no projeto");
    assert.deepEqual(avisos, []);
    VIBE.ponte.removerSeq = function () { return Promise.reject(new Error("o Premiere recusou")); };
    assert.equal(await VIBE.montagemUI.desfazerIrmaVazia({ id: "seq-9", nome: "IDEIA B" }), false);
    assert.equal(avisos.length, 1);
    assert.ok(avisos[0].indexOf("IDEIA B") >= 0 && avisos[0].indexOf("pode apagá-la") >= 0, avisos[0]);
    assert.equal(await VIBE.montagemUI.desfazerIrmaVazia(null), false, "sem cópia, nada acontece");
  });

test("a janela de desfazer fecha no vínculo — cópia com trabalho NUNCA é apagada",
  function () {
    var fonte = fs.readFileSync(path.join(__dirname, "..", "js", "v4", "fluxo.js"), "utf8");
    var i = fonte.indexOf("async function rodarDiretor");
    var nasce = fonte.indexOf("irmaVazia = alvoMont;", i);
    var fecha = fonte.indexOf("irmaVazia = null;   // vinculada", i);
    var planta = fonte.indexOf("await aplicarClipsResolvendoMidias", i);
    assert.ok(nasce > 0 && fecha > nasce, "a janela abre na duplicação e fecha no vínculo");
    assert.ok(fecha < planta,
      "e fecha ANTES de qualquer corte ser plantado — apagar depois destruiria trabalho");
  });

// ==================================================== WP5f — a pool como lista fechada
test("WP5f: pool «✦ Ouro» manda pilhas: [ouro] — SÓ ouro, nem cauda de variação/dúvida",
  async function () {
    var amb = pintar({ pool: { nome: "Ouro", simbolo: "✦", tipo: "pilha", pilha: "ouro" } });
    await amb.VIBE.livre.dirigirSobreAPool();
    assert.deepEqual(JSON.parse(JSON.stringify(amb.gerar[0].pilhas)), ["ouro"]);
    assert.equal(amb.gerar[0].refs, undefined);
    var duvida = pintar({ pool: { nome: "Dúvida", simbolo: "?", tipo: "pilha", pilha: "duvida" } });
    await duvida.VIBE.livre.dirigirSobreAPool();
    assert.deepEqual(JSON.parse(JSON.stringify(duvida.gerar[0].pilhas)), ["duvida"]);
  });

test("D13: chip Descartados entrega a pilha canônica ao Diretor", async function () {
  var amb = pintar({ pool: { nome: "Descartados", simbolo: "✕",
    tipo: "pilha", pilha: "descartado" } });
  await amb.VIBE.livre.dirigirSobreAPool();
  assert.deepEqual(JSON.parse(JSON.stringify(amb.gerar[0].pilhas)), ["descartado"]);
});

test("D13: a Livre reaproveita a oferta de vaos_vazios do card real da ideia", function () {
  var fs = require("node:fs"), path = require("node:path");
  var livre = fs.readFileSync(path.join(__dirname, "..", "js", "v4", "livre.js"), "utf8");
  var ideia = fs.readFileSync(path.join(__dirname, "..", "js", "v4", "produzir-ideia.js"), "utf8");
  assert.ok(livre.indexOf('donoHospedado(etapa)') >= 0 &&
    livre.indexOf('etapas: ["musica", "estilo", "fala", "ideia"]') >= 0,
    "a janela usa os donos reais dos cards, inclusive o papel da fala, sem copiar a oferta");
  assert.ok(ideia.indexOf("vaos_vazios") >= 0 && ideia.indexOf("pintarBalanco") >= 0 &&
    ideia.indexOf("completarCom") >= 0 && ideia.indexOf("Descartados") >= 0,
    "o card hospedado transforma vaos_vazios na oferta de completar");
});

test("WP5f: pool do usuário e Aleatório viajam como FOTO (refs) — o motor não sorteia",
  function () {
    var amb = ambiente({});
    var F = amb.VIBE.livreFatia7;
    var D = { movPath: null, mem: {}, pasta: null, contagens: { ouro: 1, variacao: 1, duvida: 1 },
      poolsUsuario: [{ nome: "minha pool", n: 2, takes: [{ src: "C1", "in": 2.5 }, { src: "C2", "in": 0 }] }] };
    assert.deepEqual(JSON.parse(JSON.stringify(F.fotoDaPool(D, { tipo: "pilha", pilha: "ouro" }))),
      { pilhas: ["ouro"] });
    assert.deepEqual(JSON.parse(JSON.stringify(F.fotoDaPool(D, { tipo: "usuario", nome: "minha pool" }))),
      { refs: [{ src: "C1", "in": 2.5 }, { src: "C2", "in": 0 }] });
    assert.deepEqual(JSON.parse(JSON.stringify(F.fotoDaPool(D, { tipo: "aleatorio" }))),
      { pilhas: ["ouro", "variacao", "duvida"] },
      "sem manifesto à mão (dev) o Aleatório é as três pilhas pelo nome");
    assert.deepEqual(JSON.parse(JSON.stringify(F.fotoDaPool(D, { tipo: "selecao" }))), {});
  });

test("WP5f: os gestos do card (completar · resumir · repetir) atravessam até a porta única",
  async function () {
    var amb = pintar({});
    await amb.VIBE.livre.dirigirSobreAPool({ completarCom: ["duvida", "variacao"], resumir: true, repetir: true });
    var p = amb.gerar[0];
    assert.deepEqual(JSON.parse(JSON.stringify(p.completarCom)), ["duvida", "variacao"]);
    assert.equal(p.resumir, true);
    assert.equal(p.repetir, true);
    var sem = pintar({});
    await sem.VIBE.livre.dirigirSobreAPool({});
    assert.equal(sem.gerar[0].completarCom, undefined);
    assert.equal(sem.gerar[0].resumir, undefined);
  });

test("WP5f: a janela «Diretor IA» hospeda o card de estilo e diz a ele se a fonte é a seleção",
  async function () {
    var amb = pintar({ pool: { nome: "Seleção na timeline", tipo: "selecao" }, selecionados: 2 });
    await respirar(); await respirar();
    var cards = porClasse(amb.raiz, "lvx-card-hospedado").map(function (c) { return c.getAttribute("data-etapa"); });
    assert.deepEqual(cards, ["musica", "estilo", "ideia"], "estilo entre música e ideia");
    var opts = amb.donos.estilo.opts;
    assert.ok(opts.length >= 1);
    assert.deepEqual(JSON.parse(JSON.stringify(opts[opts.length - 1])), { fonteSelecao: true });
    var ouro = pintar({});
    await respirar(); await respirar();
    var optsOuro = ouro.donos.estilo.opts;
    assert.deepEqual(JSON.parse(JSON.stringify(optsOuro[optsOuro.length - 1])), { fonteSelecao: false });
  });


test("regra do dono (26/08) — acervo: antes de dizer «faltam N», a Livre pergunta ao Premiere pelos proxies anexados; anexado conta como pronto",
  async function () {
    var amb = pintar({ originais: 6, proxies: 4 });
    amb.VIBE.env.isCEP = true;
    amb.VIBE.ponte.JSX = "C:/DECUPA/jsx";
    var jsx = [];
    amb.VIBE.ponte.evalJsx = function (nome, args) {
      jsx.push({ nome: nome, args: args });
      if (nome === "proxProxiesAnexados") {
        var pedidos = JSON.parse(args[0]);
        return Promise.resolve("OK " + JSON.stringify(pedidos.map(function (o) {
          return { original: o, proxy: o.replace(/\/([^\/]+)\.MP4$/, "/anexado/$1_Proxy.mov") };
        })));
      }
      return Promise.resolve("{}");
    };
    await amb.VIBE.livre.dirigirSobreAPool();
    for (var i = 0; i < 6; i++) { await new Promise(function (r) { setImmediate(r); }); }
    assert.equal(jsx.filter(function (j) { return j.nome === "proxProxiesAnexados"; }).length, 1, "uma pergunta ao Premiere, só pelos faltantes");
    assert.equal(JSON.parse(jsx[0].args[0]).length, 2, "só os 2 sem proxy no manifesto");
    assert.equal(porClasse(cardIdeia(amb), "lvx-recusa").length, 0, "anexado no Premiere = pronto: nenhuma recusa");
    assert.equal(amb.gerar.length, 1, "o Diretor roda");
    assert.ok(!amb.gerar[0].semProxyAvisado);
  });
