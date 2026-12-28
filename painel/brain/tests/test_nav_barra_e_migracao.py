# -*- coding: utf-8 -*-
"""Cutover F6 · fatia B1 — a barra final (PRODUZIR | TAKES | LIVRE + ⚙).

Decisão 28 do dono: «eu quero a versao do plugin dessa branch … sem aba
preparar e sem aba montar … quero que a aba takes, tudo tudo esteja aqui».

O gate de FORMA (o que existe/sumiu no arquivo) mora em
`extension-vibe/tests/nav-barra-final.test.js`. Aqui fica o gate de
COMPORTAMENTO, que só roda com o `nav.js` de verdade dentro de um DOM falso:

  P1  a barra pintada tem 3 abas, nesta ordem, e o ⚙ não é aba
  P2  a rede de migração inteira (aba salva antiga -> módulo que existe)
  P3  a migração é de LEITURA: nenhum projeto salvo é reescrito no boot
  P4  o interruptor de dev desliga a aba Produzir sem deixar rota morta
  P5  o topo verde (projeto/sequência) não regride
  P6  anti-órfão: 10 abas x 6 estações sempre aterrissam em tela pintada
"""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
NAV_JS = ROOT / "extension-vibe" / "js" / "v4" / "nav.js"


# DOM falso mínimo — só o que o nav.js usa de verdade. Note que NÃO existe
# removeChild nem insertBefore aqui de propósito: a barra tem que ser repintada
# por atacado (innerHTML="" + appendChild), como os outros harnesses do repo
# (test_nav_regressao.py, test_view_lifecycle_js.py) já exigem.
SANDBOX = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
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
function bate(no, sel) {
  if (!no || !sel) { return false; }
  const classes = String(no.className || "").split(" ");
  if (sel.charAt(0) === ".") { return classes.indexOf(sel.slice(1)) >= 0; }
  const attr = sel.match(/^\[data-modulo="([^"]+)"\]$/);
  if (attr) { return no["data-modulo"] === attr[1]; }
  return false;
}

function montar(opcoes) {
  const o = opcoes || {};
  const root = el("div", "root"), domEvents = {}, winEvents = {};
  const document = {
    readyState: "loading", hidden: false, body: el("body", "body"),
    getElementById: function () { return root; },
    addEventListener: function (k, fn) { domEvents[k] = fn; },
    querySelector: function () { return null; }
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
  function vista(nome) {
    return function (host) {
      renders[nome]++;
      host.appendChild(el("div", "vista-" + nome, nome));
      return function () {};
    };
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
    views: {takes: vista("takes"), livre: vista("livre")},
    produzirUi: {render: vista("produzir")},
    ajustes: {render: vista("config")},
    produzir: {ligado: function () { return o.produzir !== false; }},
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
  vm.createContext(sandbox);
  let source = fs.readFileSync(process.argv[1], "utf8");
  // mesma costura de test_nav_regressao.py:83-84 — expõe a rede sem exportá-la
  source = source.replace("VIBE.nav = {", "VIBE.__normalizar = normalizarModulo; VIBE.nav = {");
  vm.runInContext(source, sandbox, {filename: process.argv[1]});
  VIBE.nav.boot();
  const conteudo = root.querySelector(".vibe-content");
  return {root: root, state: state, VIBE: VIBE, renders: renders, gravacoes: gravacoes,
    conteudo: conteudo, assinaturas: assinaturas, winEvents: winEvents, document: document};
}
function abas(root) {
  return root.querySelectorAll(".modulo").map(function (b) { return b.getAttribute("data-modulo"); });
}
"""


def _node(corpo: str) -> None:
    proc = subprocess.run(
        ["node", "-e", SANDBOX + corpo, str(NAV_JS)],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert proc.returncode == 0, proc.stderr or proc.stdout


def test_p1_a_barra_tem_tres_abas_e_a_engrenagem_nao_e_aba():
    _node(r"""
const app = montar({nav: {aba: "takes"}});
assert.deepStrictEqual(abas(app.root), ["produzir", "takes", "livre"],
  "a barra final é PRODUZIR | TAKES | LIVRE, nesta ordem");
const gear = app.root.querySelector(".gear");
assert.ok(gear, "a engrenagem continua no topo");
assert.ok(!gear.classList.contains("modulo"), "o ⚙ não é uma quarta aba");
assert.strictEqual(gear.getAttribute("data-modulo"), null);
["preparar", "montar", "config"].forEach(function (morto) {
  assert.strictEqual(app.root.querySelector('[data-modulo="' + morto + '"]'), null,
    "não pode sobrar botão de " + morto);
});
// e o clique da engrenagem continua abrindo os Ajustes
gear.click();
assert.strictEqual(app.renders.config, 1);
""")


def test_p2_a_rede_de_migracao_cobre_toda_aba_salva_antiga():
    _node(r"""
const app = montar({nav: {aba: "takes"}});
const N = app.VIBE.__normalizar;
const tabela = [
  ["config",   "comecar",   "config"],
  ["takes",    "comecar",   "takes"],
  ["livre",    "comecar",   "livre"],
  ["fluxo",    "finalizar", "livre"],
  ["fluxo",    "comecar",   "produzir"],
  ["fluxo",    "decupar",   "produzir"],
  ["fluxo",    "montar",    "produzir"],
  ["fluxo",    "refinar",   "produzir"],
  ["preparar", "comecar",   "produzir"],
  ["montar",   "montar",    "produzir"],
  ["produzir", "comecar",   "produzir"],
  ["lixo",     "lixo",      "produzir"],
  ["",         "",          "produzir"],
  [null,       null,        "produzir"],
  [undefined,  undefined,   "produzir"]
];
tabela.forEach(function (linha) {
  assert.strictEqual(N(linha[0], linha[1]), linha[2],
    "aba=" + linha[0] + " estacao=" + linha[1] + " deveria virar " + linha[2]);
});

// e a mesma tabela pelo BOOT de verdade, conferindo o contador de render
[["preparar", "comecar", "produzir"], ["montar", "som", "produzir"],
 ["fluxo", "finalizar", "livre"], ["fluxo", "montar", "produzir"],
 ["takes", "comecar", "takes"], ["lixo", "lixo", "produzir"]].forEach(function (caso) {
  const a = montar({nav: {aba: caso[0], estacao: caso[1]}});
  assert.strictEqual(a.renders[caso[2]], 1,
    "boot com aba=" + caso[0] + " tinha que pintar " + caso[2] +
    " (pintou " + JSON.stringify(a.renders) + ")");
  assert.ok(a.root.querySelector('[data-modulo="' + caso[2] + '"]').classList.contains("on"),
    "a aba " + caso[2] + " tinha que estar marcada");
});
""")


def test_p3_a_migracao_e_de_leitura_e_nao_reescreve_projeto_salvo():
    _node(r"""
const app = montar({nav: {aba: "montar", montarAba: "fala", estacao: "montar"}});
assert.strictEqual(app.renders.produzir, 1, "o editor aterrissa no Produzir");
assert.strictEqual(app.state.nav.aba, "montar",
  "o boot NÃO pode reescrever a aba salva — migração é de leitura");
assert.strictEqual(app.state.nav.montarAba, "fala",
  "nem apagar o resto do registro salvo");
assert.deepStrictEqual(app.gravacoes, [], "boot não grava nada no disco");
// só um gesto do editor grava
app.VIBE.nav.irAba("takes");
assert.strictEqual(app.state.nav.aba, "takes");
assert.deepStrictEqual(app.gravacoes, [{nav: {aba: "takes"}}]);
""")


def test_p4_o_interruptor_de_dev_desliga_a_aba_sem_deixar_rota_morta():
    _node(r"""
const app = montar({nav: {aba: "takes"}, produzir: false});
assert.deepStrictEqual(abas(app.root), ["takes", "livre"],
  "com devProduzir:false a aba Produzir é AUSENTE, não desabilitada");

[["produzir", "comecar"], ["montar", "som"], ["preparar", "comecar"]].forEach(function (caso) {
  const a = montar({nav: {aba: caso[0], estacao: caso[1]}, produzir: false});
  assert.strictEqual(a.renders.takes, 1,
    "aba=" + caso[0] + " com a flag desligada tem que cair no Takes");
  assert.strictEqual(a.renders.produzir, 0, "e nunca abrir a tela em obra");
  assert.deepStrictEqual(abas(a.root), ["takes", "livre"]);
});

// a flag que liga em runtime (a memória só resolve depois do projeto) repinta
const tarde = montar({nav: {aba: "takes"}, produzir: false});
let ligada = false;
tarde.VIBE.produzir.ligado = function () { return ligada; };
ligada = true;
tarde.VIBE.nav.irAba("takes");
assert.deepStrictEqual(abas(tarde.root), ["produzir", "takes", "livre"],
  "ligar a flag depois do boot tem que fazer a aba aparecer");
assert.ok(tarde.root.querySelector('[data-modulo="takes"]').classList.contains("on"),
  "e a aba atual continua marcada depois da repintura");
""")


def test_p5_o_topo_verde_de_projeto_e_sequencia_nao_regride():
    _node(r"""
const app = montar({nav: {aba: "takes"}, isCEP: true,
  projeto: {ultimoNome: "Casamento Ana", ultimoPath: "C:/p/x.prproj"}});
assert.strictEqual(app.assinaturas.length, 1,
  "o nav assina o barramento de sequência UMA vez");
const avisar = app.assinaturas[0];
const projetoEl = app.root.querySelector(".projeto-contexto");
const seqEl = app.root.querySelector(".sequencia-contexto");
assert.ok(projetoEl && seqEl, "as duas linhas do topo continuam no shell");

avisar({tipo: "contexto", contexto: {nome: "EDIÇÃO B", w: 1920, h: 1080, fps: 30}});
assert.strictEqual(seqEl.textContent, "Sequência: EDIÇÃO B · 1920×1080 · 30 fps");
assert.strictEqual(projetoEl.textContent, "Projeto: Casamento Ana");

avisar({tipo: "projeto-trocando"});
assert.strictEqual(projetoEl.textContent, "Projeto: carregando…");
assert.strictEqual(seqEl.textContent, "Sequência: aguardando o projeto…");
assert.ok(app.conteudo.querySelector(".projeto-lendo"),
  "trocar de projeto volta pra tela de leitura, não pra uma tela mentindo");
""")


def test_p6_anti_orfao_toda_combinacao_aterrissa_em_tela_pintada():
    _node(r"""
const ABAS = ["preparar", "montar", "takes", "livre", "produzir", "config",
  "fluxo", "lixo", "", null];
const ESTACOES = ["comecar", "decupar", "montar", "refinar", "finalizar", "lixo"];
const VALIDOS = ["produzir", "takes", "livre", "config"];
let combinacoes = 0;
ABAS.forEach(function (aba) {
  ESTACOES.forEach(function (estacao) {
    combinacoes++;
    const app = montar({nav: {aba: aba, estacao: estacao}});
    const destino = app.VIBE.__normalizar(aba, estacao);
    assert.ok(VALIDOS.indexOf(destino) >= 0,
      "aba=" + aba + " estacao=" + estacao + " caiu em módulo inexistente: " + destino);
    assert.ok(app.conteudo.children.length > 0,
      "aba=" + aba + " estacao=" + estacao + " aterrissou numa tela em branco");
    assert.strictEqual(app.renders[destino], 1,
      "aba=" + aba + " estacao=" + estacao + " tinha que pintar " + destino);
  });
});
assert.strictEqual(combinacoes, 60, "10 abas x 6 estações");
""")
