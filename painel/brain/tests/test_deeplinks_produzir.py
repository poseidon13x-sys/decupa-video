# -*- coding: utf-8 -*-
"""Cutover F6 · fatia B2 — a PRECISÃO dos deep-links.

A B1 entregou a barra final (PRODUZIR | TAKES | LIVRE) e uma rede de migração
que faz tudo aterrissar em alguma tela que existe. Isso tirou o painel do beco,
mas ainda era um pouso genérico: o editor clicava «Criar proxies» e caía na aba
Produzir com a linha do jeito que estava, tendo que caçar a etapa na tela.

Aqui fica o gate de COMPORTAMENTO da precisão: cada atalho abre a ETAPA certa,
já expandida, com a tela rolando até ela — e nenhum deles troca de modo nem
escreve numa aba que não existe mais.

  D1  anti-órfão: gesto -> (aba, etapa aberta, tela pintada)
  D2  deep-link repetido NÃO fecha a etapa (abrirEtapa é toggle)
  D3  já estando na Produzir, o deep-link não remonta a aba
  D4  nenhum deep-link troca de modo (R13 / decisão 27)
  D5  com devProduzir:false a porta recusa e o editor aterrissa no Takes
  D6  nenhum deep-link escreve `montarAba` nem `nav.aba: "montar"`
  D7  varredura de fonte: nada de irAba("montar"/"preparar"/"fluxo") vivo

O gate de FORMA (o que existe no arquivo) mora em
`extension-vibe/tests/nav-porta-produzir.test.js`.
"""

import re
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
V4 = ROOT / "extension-vibe" / "js" / "v4"
NAV_JS = V4 / "nav.js"
PRODUZIR_JS = V4 / "produzir.js"
RECUSA_JS = V4 / "recusa.js"
FLUXO_JS = V4 / "fluxo.js"


# DOM falso mínimo, no molde de test_nav_barra_e_migracao.py:31-168 — sem
# removeChild e sem insertBefore de propósito. As diferenças são três, e todas
# existem por causa desta fatia:
#   1) o `produzir.js` é carregado DE VERDADE, antes do nav.js: a porta nova
#      valida a etapa pelo registro real (é lá que «decup» mora, e não
#      «decupagem»), e abrirEtapa é o toggle de verdade;
#   2) o `document.querySelector` enxerga as âncoras `[data-etapa=…]` que a
#      linha pinta — sem isso a rolagem seria um no-op invisível no teste;
#   3) o dublê da aba Produzir imita o ciclo de vida real: o desmontar dela
#      chama `parar()` em cada dono de etapa, que é onde os relógios de
#      progresso e o áudio das etapas morrem (produzir-ui.js:434).
SANDBOX = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const rolagens = [];
function el(tag, cls, txt) {
  let html = "";
  const n = {
    tagName: tag, className: cls || "", textContent: txt || "", type: "",
    children: [], parentNode: null, style: {}, listeners: {}, scrollTop: 0,
    appendChild: function (c) { c.parentNode = n; n.children.push(c); return c; },
    setAttribute: function (k, v) { n[k] = v; },
    getAttribute: function (k) { return n[k] === undefined ? null : n[k]; },
    addEventListener: function (k, fn) { n.listeners[k] = fn; },
    click: function () { if (n.listeners.click) { n.listeners.click(); } },
    scrollIntoView: function () { rolagens.push(n); },
    querySelector: function (sel) {
      if (bate(n, sel)) { return n; }
      let out = null;
      n.children.some(function (c) {
        if (c.querySelector) { out = c.querySelector(sel); return !!out; }
        return false;
      });
      return out;
    },
    querySelectorAll: function (sel) {
      let out = [];
      n.children.forEach(function (c) {
        if (bate(c, sel)) { out.push(c); }
        if (c.querySelectorAll) { out = out.concat(c.querySelectorAll(sel)); }
      });
      return out;
    }
  };
  Object.defineProperty(n, "innerHTML", {
    get: function () { return html; },
    set: function (v) { html = v; n.children = []; }
  });
  n.classList = {
    toggle: function (nome, on) {
      const partes = String(n.className).split(" ").filter(function (p) { return p && p !== nome; });
      if (on) { partes.push(nome); }
      n.className = partes.join(" ");
    },
    remove: function (nome) { n.classList.toggle(nome, false); },
    contains: function (nome) { return String(n.className).split(" ").indexOf(nome) >= 0; }
  };
  return n;
}
// recorta uma função inteira da fonte a partir do `function`: conta chaves e
// pula o que estiver dentro de aspas. Serve pra função de uma linha e pra de
// vinte, sem depender da indentação de hoje.
function corpoDaFuncao(fonte, inicio) {
  let nivel = 0, aspas = "", vi = false, i = inicio;
  for (; i < fonte.length; i++) {
    const c = fonte.charAt(i);
    if (aspas) {
      if (vi) { vi = false; continue; }
      if (c === "\\") { vi = true; continue; }
      if (c === aspas) { aspas = ""; }
      continue;
    }
    if (c === '"' || c === "'") { aspas = c; continue; }
    if (c === "{") { nivel++; continue; }
    if (c === "}") { nivel--; if (nivel === 0) { return i - inicio + 1; } }
  }
  throw new Error("função sem fim na fonte");
}
function bate(no, sel) {
  if (!no || !sel) { return false; }
  const classes = String(no.className || "").split(" ");
  if (sel.charAt(0) === ".") { return classes.indexOf(sel.slice(1)) >= 0; }
  const attr = sel.match(/^\[([a-z-]+)="([^"]+)"\]$/);
  if (attr) { return no[attr[1]] === attr[2]; }
  return false;
}

// WP5c — o pouso tem DOIS destinos, e esta é a expectativa do TESTE (a do
// produto mora em nav.js). Etapas 4/5/6/7/8 viraram FERRAMENTAS da aba Livre e
// o trabalho delas acontece dentro da JANELA (pop-up) de cada uma; 1/2/3
// continuam sendo caixas da Fila, na Produzir.
const CAIXA_DA_ETAPA = {brutos: "backup", proxies: "proxies", decup: "movimento"};
const CARD_DA_ETAPA = {
  musica: {ferramenta: "diretoria", card: "musica"},
  estilo: {ferramenta: "diretoria", card: "ideia"},   // o estilo mora na mini-config da ideia
  ideia: {ferramenta: "diretoria", card: "ideia"},
  resumo: {ferramenta: "resumoacervo", card: "resumo"},
  fala: {ferramenta: "decuparfala", card: "fala"}
};

function montar(opcoes) {
  const o = opcoes || {};
  rolagens.length = 0;
  const root = el("div", "root"), domEvents = {}, winEvents = {};
  const document = {
    readyState: "loading", hidden: false, body: el("body", "body"),
    getElementById: function () { return root; },
    addEventListener: function (k, fn) { domEvents[k] = fn; },
    querySelector: function (sel) { return root.querySelector(sel); }
  };
  const state = {nav: o.nav || {}, projeto: o.projeto || {}};
  const gravacoes = [];
  const est = {
    carregar: function () {}, zerarAcao: function () {},
    dados: function () { return state; },
    patch: function (p) {
      gravacoes.push(JSON.parse(JSON.stringify(p)));
      if (p.nav) { Object.keys(p.nav).forEach(function (k) { state.nav[k] = p.nav[k]; }); }
    }
  };
  const renders = {takes: 0, livre: 0, produzir: 0, config: 0, finalizar: 0};
  const desmontagens = [];
  const parados = [];
  const popupsAbertos = [];
  function vista(nome) {
    return function (host) {
      renders[nome]++;
      host.appendChild(el("div", "vista-" + nome, nome));
      return function () { desmontagens.push(nome); };
    };
  }
  // o dublê da aba Produzir pinta as ÂNCORAS de verdade e, ao desmontar, faz o
  // que o produzir-ui.js faz: acordarDonos("parar") — é ali que morrem áudio e
  // relógios das etapas. WP5a: com o Manual fora, a aba pinta a FILA, e a âncora
  // que o editor vê é a da CAIXA (produzir-fila.js::pintarCaixa, [data-caixa]).
  const produzirUi = {
    render: function (host) {
      renders.produzir++;
      const raiz = el("div", "pz-raiz");
      Object.keys(CAIXA_DA_ETAPA).forEach(function (id) {
        const cx = el("div", "pzf-cx");
        cx.setAttribute("data-caixa", CAIXA_DA_ETAPA[id]);
        raiz.appendChild(cx);
      });
      host.appendChild(raiz);
      return function () {
        desmontagens.push("produzir");
        const donos = VIBE.produzirEtapas || {};
        Object.keys(donos).forEach(function (id) {
          if (donos[id] && typeof donos[id].parar === "function") {
            parados.push(id); donos[id].parar();
          }
        });
      };
    }
  };
  // o dublê da aba Livre pinta o MOSAICO DE TILES (wp5c) — é ele que responde
  // «já estou na Livre?». Card não nasce mais aqui: ele só existe dentro da
  // janela da ferramenta, que o dublê de VIBE.livre abre logo abaixo.
  function vistaLivre() {
    return function (host) {
      renders.livre++;
      const raiz = el("div", "vista-livre", "livre");
      const grade = el("div", "tiles");
      Object.keys(CARD_DA_ETAPA).forEach(function (id) {
        const t = el("div", "tile lvx-tile");
        t.setAttribute("data-acao", CARD_DA_ETAPA[id].ferramenta);
        grade.appendChild(t);
      });
      raiz.appendChild(grade);
      host.appendChild(raiz);
      return function () { desmontagens.push("livre"); };
    };
  }
  // a janela da ferramenta: o dublê faz o que corpoPopupFerramenta faz — pendura
  // o card [data-etapa] no painel, por cima da aba (no produto quem segura a
  // janela é o dock, não a vista da Livre).
  let janelaAberta = null;
  function abrirFerramentaPopupFake(id) {
    popupsAbertos.push(String(id));
    if (janelaAberta && janelaAberta.parentNode) {
      janelaAberta.parentNode.removeChild(janelaAberta);
    }
    janelaAberta = el("div", "dk-pop");
    Object.keys(CARD_DA_ETAPA).forEach(function (etapa) {
      if (CARD_DA_ETAPA[etapa].ferramenta !== String(id)) { return; }
      const card = el("div", "lvx-card-hospedado");
      card.setAttribute("data-etapa", CARD_DA_ETAPA[etapa].card);
      janelaAberta.appendChild(card);
    });
    root.appendChild(janelaAberta);
    return true;
  }
  const ui = {
    h: el, emConstrucao: function () { return el("div", "vazio", "vazio"); },
    ajudaBtn: function () { return el("button", "help-btn"); },
    botao: function (txt) { return el("button", "btn", txt); },
    chip: function (txt) { return el("span", "chip", txt); },
    famClass: function (f) { return "fam-" + f; },
    toast: function () {}, modal: function () {},
    statusBar: function () { return {el: el("div", "status")}; }
  };
  const assinaturas = [];
  const VIBE = {
    ui: ui, icons: {svg: function () { return ""; }, el: function () { return el("span", "icon"); }},
    estado: est, env: {isCEP: !!o.isCEP},
    config: {PROJECT: "teste"},
    views: {takes: vista("takes"), livre: vistaLivre()},
    // a Livre é do OUTRO dono: a porta dela é opcional de propósito
    livre: o.semPopup ? {} : { abrirFerramentaPopup: abrirFerramentaPopupFake },
    produzirUi: produzirUi,
    ajustes: {render: vista("config")},
    // a flag de dev sai da memória do projeto, como no produto
    ponte: {lerMemoria: function () { return o.memoria || {}; }, salvarMemoria: function () {}},
    produzirEtapas: o.donos || {},
    estacoes: {
      comecar: function () {}, decupar: function () {},
      montar: function () {}, refinar: function () {},
      finalizar: function (host) { renders.finalizar++; host.appendChild(el("div", "estacao-finalizar")); }
    },
    licenciamento: {
      permite: function (cap) { return cap === "local"; },
      estado: function () { return {state: "active"}; },
      assinar: function (fn) { VIBE.__licenca = fn; },
      iniciar: function () {}
    },
    sequenceContext: {
      assinar: function (fn) { assinaturas.push(fn); },
      capturar: function () { return Promise.resolve(null); }
    },
    dock: null, filaUI: null, tools: {}
  };
  const sandbox = {
    window: {VIBE: VIBE, addEventListener: function (k, fn) { winEvents[k] = fn; }},
    document: document, location: {search: ""},
    localStorage: {getItem: function () { return null; }},
    console: console, Promise: Promise, JSON: JSON, Object: Object, Array: Array,
    Number: Number, String: String, Error: Error, Math: Math, isFinite: isFinite,
    setTimeout: function (fn) { fn(); return 1; }, clearTimeout: function () {}
  };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  function correr(indice, costura) {
    let source = fs.readFileSync(process.argv[indice], "utf8");
    if (costura) { source = costura(source); }
    vm.runInContext(source, sandbox, {filename: process.argv[indice]});
  }
  correr(2);                                   // produzir.js — o registro real
  // mesma costura de test_nav_regressao.py:83-84 — expõe a rede sem exportá-la
  correr(1, function (s) {
    return s.replace("VIBE.nav = {", "VIBE.__normalizar = normalizarModulo; VIBE.nav = {");
  });
  correr(3);                                   // recusa.js — o roteador
  // Sem projetoGuarda o nav se dá por sincronizado na hora (nav.js:181-186) —
  // é o caminho do harness de browser. Para exercitar a JANELA de leitura do
  // projeto (a do CEP, onde mora a guarda do irAba) o teste injeta uma guarda
  // que nunca resolve: o painel fica em «lendo o projeto…», que é exatamente
  // o estado em que nenhuma aba pode ser pintada.
  if (o.projetoGuarda) { VIBE.projetoGuarda = o.projetoGuarda; }
  VIBE.nav.boot();
  const conteudo = root.querySelector(".vibe-content");
  // o irEstacao do fluxo.js é privado (nunca foi exportado). Em vez de um
  // fac-símile — que provaria o teste, não o produto — a fonte real dele é
  // recortada e executada com o `est` e o `VIBE` deste harness.
  const fluxo = fs.readFileSync(process.argv[4], "utf8");
  const marca = "function irEstacao(id) {";
  const inicio = fluxo.indexOf(marca);
  assert.ok(inicio >= 0, "não achei a função irEstacao no fluxo.js");
  const fonteIrEstacao = fluxo.slice(inicio, inicio + corpoDaFuncao(fluxo, inicio));
  const irEstacao = vm.runInContext(
    "(function (est, VIBE) { " + fonteIrEstacao + " return irEstacao; })",
    sandbox, {filename: "fluxo.js#irEstacao"})(est, VIBE);

  return {root: root, state: state, VIBE: VIBE, renders: renders, gravacoes: gravacoes,
    conteudo: conteudo, assinaturas: assinaturas, winEvents: winEvents, document: document,
    desmontagens: desmontagens, parados: parados, rolagens: rolagens,
    popupsAbertos: popupsAbertos, irEstacao: irEstacao};
}
function abas(root) {
  return root.querySelectorAll(".modulo").map(function (b) { return b.getAttribute("data-modulo"); });
}
// (gesto -> aba pintada, e o bloco certo em cena). Um pouso só é «preciso»
// quando a aba certa foi pintada UMA vez e a tela rolou até o bloco daquele
// trabalho. WP5a, dois caminhos:
//   - Produzir: a caixa da Fila ([data-caixa]) entra em cena, e a linha fica
//     com a etapa aberta no estado (é dela que a Fila deriva herança e trava);
//   - Livre: a JANELA da ferramenta abre e a tela rola até o card que nasceu
//     dentro dela ([data-etapa] em .lvx-card-hospedado). A linha da Produzir
//     não é tocada — nem a etapa aberta, nem o modo.
function aterrissa(app, gesto, aba, etapa) {
  gesto(app);
  assert.strictEqual(app.renders[aba], 1,
    "o gesto tinha que pintar " + aba + " (pintou " + JSON.stringify(app.renders) + ")");
  assert.ok(app.conteudo.children.length > 0, "aterrissou numa tela em branco");
  const naLivre = aba === "livre" && CARD_DA_ETAPA[etapa];
  if (naLivre) {
    assert.ok(app.popupsAbertos.indexOf(naLivre.ferramenta) >= 0,
      "a janela «" + naLivre.ferramenta + "» tinha que abrir (abriu " +
      JSON.stringify(app.popupsAbertos) + ")");
    const rolouCard = app.rolagens.filter(function (n) {
      return n["data-etapa"] === naLivre.card;
    });
    assert.ok(rolouCard.length >= 1,
      "a tela tinha que rolar até o card «" + naLivre.card + "»");
    return;
  }
  assert.strictEqual(app.VIBE.produzir.dados().aberta, etapa,
    "a etapa aberta tinha que ser «" + etapa + "»");
  if (aba === "produzir") {
    const caixa = CAIXA_DA_ETAPA[etapa];
    const rolou = app.rolagens.filter(function (n) { return n["data-caixa"] === caixa; });
    assert.ok(rolou.length >= 1, "a tela tinha que rolar até a caixa «" + caixa + "»");
  }
}
"""


def _node(corpo: str) -> None:
    proc = subprocess.run(
        ["node", "-e", SANDBOX + corpo, str(NAV_JS), str(PRODUZIR_JS),
         str(RECUSA_JS), str(FLUXO_JS)],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
        timeout=90,
    )
    assert proc.returncode == 0, proc.stderr or proc.stdout


# ------------------------------------------------------------------ D1
def test_d1_o_atalho_da_fala_aterrissa_no_card_da_livre():
    """`irMontarFala` era a porta de Montar ▸ Fala. A aba morreu; o gesto não.

    WP5a: a fala do projeto virou card hospedado no grupo «Decupar» da Livre —
    o nome do atalho fica, o destino muda num lugar só (nav.js)."""
    _node(r"""
const app = montar({nav: {aba: "takes"}});
aterrissa(app, function (a) { a.VIBE.nav.irMontarFala(); }, "livre", "fala");
assert.ok(app.root.querySelector('[data-modulo="livre"]').classList.contains("on"),
  "e a aba Livre fica marcada na barra");
assert.strictEqual(app.VIBE.produzir.dados().aberta, "brutos",
  "a linha da Produzir não é tocada por um atalho que aterrissa na Livre");

// a Livre é do outro dono: sem a porta abrirFerramentaPopup o atalho ainda pousa
const semPorta = montar({nav: {aba: "takes"}, semPopup: true});
assert.strictEqual(semPorta.VIBE.nav.irMontarFala(), true);
assert.strictEqual(semPorta.renders.livre, 1,
  "sem a porta da janela, o pouso na aba Livre continua acontecendo");
""")


def test_d1_as_recusas_aterrissam_na_etapa_que_resolve():
    """A recusa com ação promete o gesto que DESTRAVA. Aterrissar na aba certa
    e deixar o editor caçando o bloco na tela não é destravar."""
    _node(r"""
[
  ["produzir-brutos", null, "produzir", "brutos"],
  ["produzir-proxies", null, "produzir", "proxies"],
  ["produzir-decupagem", null, "produzir", "decup"],
  // WP5a: estas quatro se mudaram pros grupos da Livre
  ["produzir-musica", null, "livre", "musica"],
  ["produzir-fala", null, "livre", "fala"],
  ["produzir-resumo", null, "livre", "resumo"],
  ["produzir-ideia", null, "livre", "ideia"],
  // os dois nomes de ontem: o `foco` legado é quem sabe a sub-etapa
  ["preparar", ".modulo-decupar", "produzir", "decup"],
  ["preparar", ".modulo-comecar", "produzir", "brutos"]
].forEach(function (caso) {
  const app = montar({nav: {aba: "takes"}});
  aterrissa(app, function (a) {
    assert.strictEqual(a.VIBE.recusa.ir(caso[0], caso[1] ? {foco: caso[1]} : {}), true,
      "a recusa «" + caso[0] + "» tinha que navegar");
  }, caso[2], caso[3]);
});
""")


def test_d1_as_cinco_estacoes_legadas_aterrissam_na_etapa_certa():
    """Oito botões do fluxo.js ainda pedem a estação pelo nome de ontem (e
    vários deles estão pinados por teste, letra por letra). Cada um tem que
    aterrissar na etapa que faz aquele trabalho hoje."""
    _node(r"""
[
  ["comecar", "produzir", "brutos"],
  ["decupar", "produzir", "decup"],
  // WP5a: a música virou card do grupo «Diretor IA» da Livre
  ["montar",  "livre", "musica"],
  ["refinar", "livre", "musica"],
  ["finalizar", "livre", "brutos"]     // textos e roteiro moram na Livre
].forEach(function (caso) {
  const app = montar({nav: {aba: "takes"}});
  aterrissa(app, function (a) { a.irEstacao(caso[0]); }, caso[1], caso[2]);
});

// nenhum deles reabre a estação morta: a aba salva é sempre uma que existe
const app = montar({nav: {aba: "takes"}});
app.irEstacao("comecar");
assert.strictEqual(app.state.nav.aba, "produzir");
app.irEstacao("montar");
assert.strictEqual(app.state.nav.aba, "livre");
app.irEstacao("finalizar");
assert.strictEqual(app.state.nav.aba, "livre");
""")


# ------------------------------------------------------------------ D2
def test_d2_deep_link_repetido_nao_fecha_a_etapa():
    """`abrirEtapa` é TOGGLE: sem guarda, o segundo clique no mesmo atalho
    FECHARIA a etapa que o editor acabou de pedir."""
    _node(r"""
const app = montar({nav: {aba: "takes"}});
app.VIBE.nav.irProduzir("decup", '[data-caixa="movimento"]');
assert.strictEqual(app.VIBE.produzir.dados().aberta, "decup");
app.VIBE.nav.irProduzir("decup", '[data-caixa="movimento"]');
assert.strictEqual(app.VIBE.produzir.dados().aberta, "decup",
  "o mesmo deep-link duas vezes não pode fechar a etapa");

// e o toggle continua sendo toggle no gesto do editor (o clique na linha)
app.VIBE.produzir.abrirEtapa("decup");
assert.strictEqual(app.VIBE.produzir.dados().aberta, "",
  "quem fecha a etapa é o editor no cabeçalho, não um atalho de outra tela");

// WP5c: o atalho repetido pra Livre também não desfaz nada — ele reabre a
// janela da ferramenta e rola de novo, sem remontar a aba
const naLivre = montar({nav: {aba: "takes"}});
naLivre.VIBE.nav.irMontarFala();
naLivre.VIBE.nav.irMontarFala();
assert.strictEqual(naLivre.renders.livre, 1,
  "estando na Livre, o atalho repetido não remonta a aba");
assert.deepStrictEqual(naLivre.desmontagens, ["takes"],
  "e não desmonta o que já estava na tela");
assert.deepStrictEqual(naLivre.popupsAbertos, ["decuparfala", "decuparfala"]);
""")


# ------------------------------------------------------------------ D3
def test_d3_estando_na_produzir_o_deep_link_nao_remonta_a_aba():
    """Remontar a aba mata áudio em reprodução e os relógios de progresso das
    etapas (produzir-ui.js:434 — acordarDonos("parar"))."""
    _node(r"""
let paradas = 0;
const app = montar({nav: {aba: "produzir"},
  donos: {fala: {parar: function () { paradas++; }}}});
assert.strictEqual(app.renders.produzir, 1, "o boot já aterrissou na Produzir");
assert.strictEqual(paradas, 0);

app.VIBE.nav.irProduzir("decup", '[data-caixa="movimento"]');
assert.strictEqual(app.VIBE.produzir.dados().aberta, "decup", "a etapa certa abriu");
assert.strictEqual(paradas, 0,
  "estando na Produzir, o deep-link não pode desmontar a aba (mata áudio e relógios)");
assert.strictEqual(app.renders.produzir, 1, "e não pinta a aba de novo");
assert.deepStrictEqual(app.desmontagens, []);

// chegar DE FORA continua montando a aba uma vez (isso é o pouso, não um bug)
const vindoDeFora = montar({nav: {aba: "takes"},
  donos: {fala: {parar: function () {}}}});
vindoDeFora.VIBE.nav.irProduzir("brutos", '[data-etapa="brutos"]');
assert.strictEqual(vindoDeFora.renders.produzir, 1);
""")


# ------------------------------------------------------------------ D4
def test_d4_nenhum_deep_link_troca_de_modo():
    """R13 / decisão 27: quem troca de modo é o interruptor, e mais nada."""
    _node(r"""
const app = montar({nav: {aba: "takes"}});
app.VIBE.produzir.trocarModo("fila");
assert.strictEqual(app.VIBE.produzir.dados().modo, "fila");

app.VIBE.nav.irProduzir("brutos", '[data-caixa="backup"]');
app.VIBE.nav.irMontarFala();
app.VIBE.nav.irProduzir("decup", '[data-caixa="movimento"]');
app.VIBE.nav.irProduzir("ideia");
assert.strictEqual(app.VIBE.produzir.dados().modo, "fila",
  "nenhum deep-link devolve o editor pro Manual pelas costas");

// WP5a: o Manual saiu de MODOS. trocarModo continua existindo — e continua
// sendo o ÚNICO ponto que mexe em modo —, só que agora NORMALIZA: pedir um
// modo que não existe devolve o único que existe, em vez de deixar a linha
// apontando pra um modo sem tela.
assert.strictEqual(app.VIBE.produzir.trocarModo("manual"), "fila");
assert.strictEqual(app.VIBE.produzir.dados().modo, "fila");
app.VIBE.nav.irProduzir("ideia");
assert.strictEqual(app.VIBE.produzir.dados().modo, "fila");
""")


# ------------------------------------------------------------------ D5
def test_d5_com_o_interruptor_desligado_a_porta_recusa_e_o_editor_cai_no_takes():
    """O interruptor de emergência (devProduzir:false) esconde a aba inteira.
    A porta tem que dizer NÃO — e quem chama precisa de um pouso que existe."""
    _node(r"""
const app = montar({nav: {aba: "takes"}, memoria: {devProduzir: false}});
assert.deepStrictEqual(abas(app.root), ["takes", "livre"], "a aba Produzir é AUSENTE");
assert.strictEqual(app.VIBE.nav.irProduzir("fala", '[data-etapa="fala"]'), false,
  "a porta recusa em vez de abrir uma aba que não existe");
assert.strictEqual(app.VIBE.nav.irMontarFala(), false);
assert.strictEqual(app.renders.produzir, 0, "e nunca pinta a tela ausente");

// e o pouso honesto continua sendo o Takes (a rede de migração da B1)
app.VIBE.nav.irAba("produzir");
assert.strictEqual(app.renders.takes, 2, "aba ausente aterrissa no Takes");
assert.strictEqual(app.renders.produzir, 0);

// id de etapa inválido também recusa — «decupagem» não existe, «decup» sim
const ligada = montar({nav: {aba: "takes"}});
assert.strictEqual(ligada.VIBE.nav.irProduzir("decupagem"), false,
  "id errado é recusa explícita, não no-op silencioso");
assert.strictEqual(ligada.VIBE.produzir.dados().aberta, "brutos",
  "e não mexe na etapa que estava aberta");
assert.strictEqual(ligada.VIBE.nav.irProduzir("decup"), true);
assert.strictEqual(ligada.VIBE.produzir.dados().aberta, "decup");

// WP5a: as etapas que se mudaram pra Livre também passam pela mesma porta —
// com a aba Produzir AUSENTE, o atalho recusa antes de escolher destino
assert.strictEqual(app.VIBE.nav.irProduzir("musica"), false);
assert.strictEqual(app.renders.livre, 0);
""")


# ------------------------------------------------------------------ D6
def test_d6_nenhum_deep_link_escreve_numa_aba_que_nao_existe():
    """`nav.montarAba` é um campo SEM leitor desde o cutover, e `nav.aba:
    "montar"` é o registro de uma aba que não existe mais. Escrever qualquer
    um dos dois é sujar o disco do editor com a navegação de ontem."""
    _node(r"""
const gestos = [
  ["irMontarFala", function (a) { a.VIBE.nav.irMontarFala(); }],
  ["irProduzir(musica)", function (a) { a.VIBE.nav.irProduzir("musica"); }],
  ["recusa preparar", function (a) { a.VIBE.recusa.ir("preparar"); }],
  ["recusa preparar+decupar", function (a) { a.VIBE.recusa.ir("preparar", {foco: ".modulo-decupar"}); }],
  ["recusa montar-som", function (a) { a.VIBE.recusa.ir("montar-som"); }],
  ["recusa montar-fala", function (a) { a.VIBE.recusa.ir("montar-fala"); }],
  ["recusa montar-diretor", function (a) { a.VIBE.recusa.ir("montar-diretor"); }],
  ["avisar com destino", function (a) {
    a.VIBE.ui.toast = function (m, t, o) { if (o && o.acao) { o.acao.aoClicar(); } return {}; };
    a.VIBE.recusa.avisar("Traga o material do projeto em Produzir ▸ Brutos primeiro.",
      {tipo: "info", destino: "preparar", foco: ".modulo-comecar"});
  }]
];
gestos.forEach(function (par) {
  const app = montar({nav: {aba: "takes"}});
  par[1](app);
  const escrito = JSON.stringify(app.gravacoes);
  assert.strictEqual(escrito.indexOf("montarAba"), -1,
    par[0] + " escreveu montarAba: " + escrito);
  assert.strictEqual(escrito.indexOf('"aba":"montar"'), -1,
    par[0] + " escreveu a aba morta: " + escrito);
  assert.strictEqual(escrito.indexOf('"aba":"preparar"'), -1,
    par[0] + " escreveu a aba morta: " + escrito);
  assert.strictEqual(escrito.indexOf('"aba":"fluxo"'), -1,
    par[0] + " escreveu a aba morta: " + escrito);
  assert.strictEqual(app.state.nav.montarAba, undefined,
    par[0] + " deixou montarAba no registro de navegação");
});
""")


# ------------------------------------------------------------------ D7
# A varredura de fonte é a rede embaixo do comportamento: um deep-link novo
# escrito amanhã, num arquivo que nenhum harness carrega, não pode reabrir a
# rota morta em silêncio. Cada sobra é NOMEADA aqui — o que é, por que ficou e
# de quem é. Lista que encolhe, nunca cresce sem alguém escrever o motivo.
ROTA_MORTA_PERMITIDA = {
    # O pop-up «Takes exatos nos drops» perdeu o host no cutover
    # (diretorAncorasUI.ativo() nunca é true). É código morto DECLARADO: quem
    # decide o destino dele é a B3, com o dono vendo a lista de perdas.
    "fluxo.js": 1,
    # som-ui.js inteiro ficou órfão no cutover — nenhum host o monta. Mexer na
    # copy de código morto só produz diff sem produto (B3 decide).
    "som-ui.js": 1,
}
MONTARABA_PERMITIDO = {
    "estado.js": 3,                  # o DONO do registro salvo (padrão + leitura)
    # sanitiza o disco de ontem, campo por campo
    "som-ui.js": 1,                  # órfão declarado (mesmo motivo acima)
}
ROTAS_MORTAS = re.compile(r'irAba\("(montar|preparar|fluxo)"')


def test_d7_nenhuma_rota_viva_aponta_para_uma_aba_que_morreu():
    achados = {}
    for arquivo in sorted(V4.glob("*.js")):
        n = len(ROTAS_MORTAS.findall(arquivo.read_text(encoding="utf-8")))
        if n:
            achados[arquivo.name] = n
    assert achados == ROTA_MORTA_PERMITIDA, (
        "as abas «montar», «preparar» e «fluxo» não existem desde o cutover F6. "
        f"Sobras declaradas: {ROTA_MORTA_PERMITIDA}; achado: {achados}")


def test_d7_montar_aba_so_existe_onde_ele_mora_ou_e_limpo():
    achados = {}
    for arquivo in sorted(V4.glob("*.js")):
        n = arquivo.read_text(encoding="utf-8").count("montarAba")
        if n:
            achados[arquivo.name] = n
    assert achados == MONTARABA_PERMITIDO, (
        "«montarAba» é um campo SEM leitor desde o cutover: só o dono do "
        f"registro e a migração podem tocá-lo. Esperado: {MONTARABA_PERMITIDO}; "
        f"achado: {achados}")


def test_d7_de_fora_da_aba_a_porta_e_a_unica_rota_para_uma_etapa():
    """DE DENTRO da aba Produzir, uma etapa pular pra irmã é assunto da linha
    (não há navegação nenhuma — R13). DE FORA, `abrirEtapa` sozinho seria meio
    caminho: abriria a etapa sem levar o editor até a aba e sem rolar a tela —
    e, pior, FECHARIA a etapa quando ela já estivesse aberta (é toggle)."""
    for arquivo in sorted(V4.glob("*.js")):
        if arquivo.name.startswith("produzir") or arquivo.name == "nav.js":
            continue                      # a própria aba e a porta dela
        fonte = arquivo.read_text(encoding="utf-8")
        assert "abrirEtapa" not in fonte, (
            f"{arquivo.name}: abrirEtapa é do dono da linha — de fora dela, "
            "a rota é VIBE.nav.irProduzir (que guarda o toggle e rola a tela)")


# ------------------------------------------------------------------ D8
def test_d8_atalho_nao_pinta_a_aba_com_o_projeto_ainda_sendo_lido():
    """A porta tinha reimplementado meio irAba e deixado de fora a guarda de
    projeto: no CEP, enquanto migrarLegado/faxinaAbertura/projetoPronto não
    rodaram, NENHUMA aba pinta. Sem a guarda, o atalho montava a Produzir
    contra um projeto não reconciliado — e o conserto do checarProjeto não
    vinha, porque ele só repinta se a tela provisória ainda estiver lá, e o
    próprio atalho já a tinha substituído. Com projeto igual ao da sessão
    anterior, as etapas verdes do projeto ERRADO ficavam na tela."""
    _node(r"""
// guarda que nunca resolve = painel parado em «lendo o projeto…».
// A aba SALVA já é a Produzir: é esse o caso que escapava, porque aí o atalho
// não passava pelo irAba (que segura a pintura) e ia direto pintar. O gesto
// real é a faixa da fila, que mora fora do conteúdo e responde a clique mesmo
// durante a leitura do projeto.
const app = montar({nav: {aba: "produzir"}, isCEP: true,
  projetoGuarda: function () { return new Promise(function () {}); }});
const antes = app.renders.produzir;
app.VIBE.nav.irProduzir("decup", '[data-caixa="movimento"]');
assert.strictEqual(app.renders.produzir, antes,
  "com o projeto ainda sendo lido, o atalho NÃO pode pintar a aba");
assert.strictEqual(app.VIBE.produzir.dados().aberta, "decup",
  "mas a etapa fica aberta no estado: quando o projeto terminar de ser lido, " +
  "a aba nasce já com a linha certa aberta");
assert.strictEqual(app.rolagens.length, 0,
  "e a rolagem não queima num DOM que ainda não tem a âncora");

// WP5a: o caminho da Livre tem a MESMA guarda — ela é do irAba, e o atalho
// delega a ele em vez de reimplementar meia navegação
const paraLivre = montar({nav: {aba: "livre"}, isCEP: true,
  projetoGuarda: function () { return new Promise(function () {}); }});
paraLivre.VIBE.nav.irMontarFala();
assert.strictEqual(paraLivre.renders.livre, 0,
  "com o projeto ainda sendo lido, nem a Livre pinta");
assert.strictEqual(paraLivre.rolagens.length, 0);
""")
