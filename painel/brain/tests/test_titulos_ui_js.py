# -*- coding: utf-8 -*-
"""Logica pura da grade Titulo 2.0 + DESATIVACAO dos titulos por .mogrt.

PORTADO NA FASE 8 (PLANO-DE-CORRECAO) E DESLIGADO DE PROPOSITO.
Original: legado-mac-funcional/brain/tests/test_titulos_ui_js.py.

Por que esta desligado: a reforma REMOVEU a feature inteira —
`extension-vibe/js/v4/titulos.js`, `brain/editar/titulo_mogrt.py` e
`brain/editar/titulos_scan.py` nao existem mais, e `brain/tests/
test_remocao_titulos.py` (decisao de produto do dono, 16/ago/2026) EXIGE a
ausencia dessas superficies. Rodar este arquivo hoje quebraria por arquivo
inexistente e contradiria o teste que guarda a remocao.

Ele fica aqui, inteiro e adaptado (extension-video -> extension-vibe, namespace
VIDEO -> VIBE), como a spec executavel que volta a valer NO DIA em que a Fase 9
do PLANO-DE-CORRECAO decidir religar os titulos: basta apagar o `pytestmark` e
repor `titulos.js`. Ver docs/mac/BUGS-MAC.md e docs/mac/PLANO-DE-CORRECAO.md
(FASE 9 — Titulos, decisao de produto).

A feature de titulos por .mogrt e futura e sai DESLIGADA no pacote offline.
A chave unica de desligamento e VIBE.config.MOGRT_HABILITADO
(extension-vibe/js/v4/config.js). Desativar NAO e arrancar: o codigo fica no
lugar, a UI nao cria os campos de .mogrt e toda chamada a editarImportarMGT e
recusada cedo com recado leigo. Estes testes provam os dois lados:

  - chave DESLIGADA: grade nao abre, campo nao entra no DOM, chamada vira
    marcador ou e recusada com a mensagem certa;
  - chave RELIGADA: os contratos antigos do carimbo seguem intactos.
"""

import subprocess
from pathlib import Path

import pytest


pytestmark = pytest.mark.skip(
    reason="recurso removido na reforma — decisão pendente, ver docs/mac/BUGS-MAC.md"
)


ROOT = Path(__file__).resolve().parents[2]
TITULOS_JS = ROOT / "extension-vibe" / "js" / "v4" / "titulos.js"
LIVRE_JS = ROOT / "extension-vibe" / "js" / "v4" / "livre.js"
PONTE_JS = ROOT / "extension-vibe" / "js" / "v4" / "ponte.js"
FLUXO_JS = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"
INDEX_HTML = ROOT / "extension-vibe" / "index.html"
INDEX4_HTML = ROOT / "extension-vibe" / "index4.html"
MAIN_JS = ROOT / "extension-vibe" / "js" / "main.js"

RECUSA = "Títulos por .mogrt está em desenvolvimento e desativado nesta versão."


def _node(harness: str, alvo: Path) -> None:
    subprocess.run(
        ["node", "-e", harness, str(alvo)],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )


HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

let memory = {};
let lastPatch = null;
function merge(base, patch) {
  Object.keys(patch || {}).forEach((key) => {
    const value = patch[key];
    if (value && typeof value === "object" && !Array.isArray(value) &&
        base[key] && typeof base[key] === "object" && !Array.isArray(base[key])) {
      merge(base[key], value);
    } else { base[key] = value; }
  });
  return base;
}
const VIBE = {
  env: {
    os: {homedir: () => "C:/Users/editor"},
    join: (...parts) => parts.filter(Boolean).join("/").replace(/\\/g, "/")
  },
  config: {PROJECT: "C:/repo", BRAIN: "C:/repo/brain"},
  ponte: {
    lerMemoria: () => memory,
    salvarMemoria: (patch) => { lastPatch = patch; memory = merge(memory, patch); }
  }
};
const context = {
  window: {VIBE}, console, Promise, JSON, Array, Object, String, Number, Boolean,
  Math, Date, RegExp, Error, encodeURI, decodeURI, isFinite
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context, {filename: process.argv[1]});
const titles = context.window.VIBE.titulos;

const scan = {titulos: [
  {id:"multi.mogrt", arquivo:"C:/Titles/multi.mogrt", nome:"Formatura São Paulo",
   thumb:"C:/Titles/.thumbs/multi.png",
   camposTexto:["Text 1", "Subtitle", "Copyright", "copy 01", "(don't edit)",
     "copy 02 (only for the font/style/size changes)"]},
  {id:"manual.mogrt", arquivo:"C:/Titles/manual.mogrt", nome:"Glitch", camposTexto:[]}
], pulados:["broken.mogrt"]};

let model = titles.modelo(scan, "sao paulo");
assert.strictEqual(model.total, 2);
assert.strictEqual(model.itens.length, 1);
assert.deepStrictEqual(Array.from(model.itens[0].camposTexto), ["Text 1", "Subtitle", "Copyright"]);
assert.strictEqual(model.pulados.length, 1);

model = titles.modelo(scan, "nao existe");
assert.strictEqual(model.semResultados, true);
assert.strictEqual(model.vaziaBiblioteca, false);
assert.strictEqual(titles.modelo({titulos:[]}, "").vaziaBiblioteca, true);

const multi = titles.normalizarTitulo(scan.titulos[0]);
const stampPayload = titles.payload(multi, {"Text 1":"MONICA", "Subtitle":"FORMATURA 2026", "Copyright":"DECUPA", "copy 01":"WRONG"});
assert.strictEqual(JSON.stringify(stampPayload.campos),
  JSON.stringify({"Text 1":"MONICA", "Subtitle":"FORMATURA 2026", "Copyright":"DECUPA"}));
assert.strictEqual(stampPayload.campo, "Text 1");
assert.strictEqual(stampPayload.texto, "MONICA");

const manual = titles.normalizarTitulo(scan.titulos[1]);
assert.strictEqual(manual.textoManual, true);
assert.strictEqual(JSON.stringify(titles.payload(manual, {}).campos), "{}");

const director = titles.mapaDiretor(scan);
assert.strictEqual(director.schema_version, 1);
assert.deepStrictEqual(Array.from(director.templates[0].campos), ["Text 1", "Subtitle", "Copyright"]);
assert.strictEqual(director.templates[1].textoManual, true);
const roundTrip = titles.normalizarTitulo(director.templates[0]);
assert.strictEqual(roundTrip.id, "multi.mogrt");
assert.deepStrictEqual(Array.from(roundTrip.camposTexto), ["Text 1", "Subtitle", "Copyright"]);
assert.strictEqual(roundTrip.textoManual, false);

titles.salvarTextos(multi, {"Text 1":"ONE", "Subtitle":"TWO", "Copyright":"THREE", "copy 01":"WRONG"});
assert.strictEqual(lastPatch.livre_ajustes.titulo.biblioteca.ultimo_template, "multi.mogrt");
assert.strictEqual(JSON.stringify(titles.textosSalvos(multi)),
  JSON.stringify({"Text 1":"ONE","Subtitle":"TWO","Copyright":"THREE"}));

assert.strictEqual(titles.pastaBiblioteca(), "C:/Users/editor/Documents/VIDEO Titulos");
assert.strictEqual(titles.caminhosPadrao().pack, "C:/Users/editor/Desktop/MOGRT PACK VIDEO");
assert.strictEqual(titles.arquivoUrl("C:\\Titles\\Title 01.png"), "file:///C:/Titles/Title%2001.png");
"""


def test_title_grid_filters_copy_fields_builds_exact_payload_and_persists_per_template():
    """Logica pura da biblioteca segue viva: desativar nao e arrancar."""
    _node(HARNESS, TITULOS_JS)


def test_title_script_loads_before_free_tools():
    html = INDEX4_HTML.read_text(encoding="utf-8")
    # The assertion turns green when the production integration is wired.
    assert html.index('src="js/v4/titulos.js"') < html.index('src="js/v4/livre.js"')


def test_biblioteca_de_titulos_nao_abre_com_a_chave_desligada():
    """Com MOGRT_HABILITADO desligado, abrirGrade recusa com recado leigo."""
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const RECUSA = "Títulos por .mogrt está em desenvolvimento e desativado nesta versão.";
const VIBE = {
  env: {os:{homedir:() => "C:/Users/editor"},
    join:(...parts) => parts.filter(Boolean).join("/").replace(/\\/g, "/")},
  config: {PROJECT: "C:/repo", BRAIN: "C:/repo/brain"}   // sem a chave = desligada
};
const context = {window:{VIBE}, console, Promise, JSON, Array, Object, String,
  Number, Boolean, Math, Date, RegExp, Error, encodeURI, decodeURI, isFinite};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context, {filename: process.argv[1]});
const titles = context.window.VIBE.titulos;

(async function () {
  let erro = null;
  await titles.abrirGrade().then(() => {}, (e) => { erro = e; });
  assert.ok(erro, "abrirGrade tinha que recusar com a chave desligada");
  assert.strictEqual(erro.message, RECUSA);
  assert.strictEqual(VIBE.config.MOGRT_HABILITADO, undefined,
    "o teste depende da chave ausente/desligada — config.js manda false");
})().catch((error) => { console.error(error); process.exitCode = 1; });
"""
    _node(harness, TITULOS_JS)


def test_ponte_recusa_editarImportarMGT_cedo_e_preserva_marcadores():
    """A recusa mora na ponte (chave unica): nada chega ao Premiere, e o caminho
    de marcadores segue livre. Religou a chave -> o carimbo volta."""
    harness = r"""
const assert = require("assert"), fsReal = require("fs"), vm = require("vm");
const RECUSA = "ERRO Títulos por .mogrt está em desenvolvimento e desativado nesta versão.";
const pontePath = process.argv[1];

const fakeFs = {
  mkdirSync: function () {}, existsSync: function () { return false; },
  writeFileSync: function () {}, readFileSync: function () { throw new Error("ENOENT"); },
  copyFileSync: function () {}, renameSync: function () {}, unlinkSync: function () {},
  rmSync: function () {}, readdirSync: function () { return []; },
  statSync: function () { throw new Error("ENOENT"); }
};
let evalScripts = [];
const fakeCep = {
  evalScript: function (s, cb) {
    evalScripts.push(s);
    setTimeout(function () { cb("OK simulado"); }, 1);
  }
};
const lsStore = {};
const localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
  setItem: function (k, v) { lsStore[k] = String(v); },
  removeItem: function (k) { delete lsStore[k]; },
  key: function (i) { return Object.keys(lsStore)[i] || null; },
  get length() { return Object.keys(lsStore).length; }
};
function join() { return Array.prototype.slice.call(arguments).join("/").replace(/\/+/g, "/"); }

function carregar(isCEP) {
  evalScripts = [];
  const VIBE = {
    env: {fs: fakeFs, path: {}, isCEP: isCEP, isMac: false, cep: fakeCep, join: join,
      os: {homedir: function () { return "C:/Users/dev"; }, tmpdir: function () { return "/tmp"; }},
      dirname: function (p) { return String(p).replace(/\\/g, "/").replace(/\/[^\/]+$/, ""); }},
    config: {TMP: "/tmp", JSX: "/jsx", BRAIN: "/brain", VENV_PY: "python",
      PY_MAIN: "py", PY_MAIN_ARGS: ["-3.12"]},          // sem MOGRT_HABILITADO = desligado
    estado: {dados: function () { return {}; }, patch: function () {}, definirProjeto: function () {}}
  };
  const window = {
    VIBE: VIBE, localStorage: localStorage,
    cep_node: {require: function () { return {execFileSync: function () { return "python\n"; },
      spawn: function () { throw new Error("sem spawn no teste"); }, exec: function () {},
      execSync: function () { return ""; }}; }},
    addEventListener: function () {}, confirm: function () { return true; }
  };
  window.window = window;
  globalThis.window = window;
  globalThis.localStorage = localStorage;
  vm.runInThisContext(fsReal.readFileSync(pontePath, "utf8"), {filename: pontePath});
  return VIBE;
}

(async function () {
  // --- CEP, chave desligada: recusa cedo, nada chega ao Premiere ---
  let VIBE = carregar(true);
  let r = await VIBE.ponte.evalJsx("editarImportarMGT", ["C:/t.mogrt", "1", "", "{}"]);
  assert.strictEqual(r, RECUSA);
  assert.strictEqual(evalScripts.length, 0,
    "editarImportarMGT chegou no Premiere mesmo com a chave desligada");

  // --- o caminho de MARCADORES segue vivo ---
  await VIBE.ponte.evalJsx("editarMarcadores", ["[]"]);
  assert.strictEqual(evalScripts.length, 1, "editarMarcadores tem que continuar chegando");
  assert.ok(evalScripts[0].indexOf("editarMarcadores") >= 0);

  // --- religou a CHAVE UNICA: o carimbo volta ---
  VIBE.config.MOGRT_HABILITADO = true;
  r = await VIBE.ponte.evalJsx("editarImportarMGT", ["C:/t.mogrt", "1", "", "{}"]);
  assert.strictEqual(evalScripts.length, 2);
  assert.ok(evalScripts[1].indexOf("editarImportarMGT") >= 0);
  assert.strictEqual(r, "OK simulado");

  // --- modo dev (sem CEP): a recusa vale ate contra o mock ---
  VIBE = carregar(false);
  r = await VIBE.ponte.evalJsx("editarImportarMGT", ["C:/t.mogrt", "1", "", "{}"]);
  assert.strictEqual(r, RECUSA);
  VIBE.config.MOGRT_HABILITADO = true;
  r = await VIBE.ponte.evalJsx("editarImportarMGT", ["C:/t.mogrt", "1", "", "{}"]);
  assert.strictEqual(r, "OK MOGRT importado (texto setado)");
})().catch((error) => { console.error(error); process.exitCode = 1; });
"""
    _node(harness, PONTE_JS)


HARNESS_LIVRE_BASE = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const calls = [];
const salvosMemoria = [];
const textosSalvosCalls = [];
const gradeAberta = [];

function Nodo(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = [];
  this.parentNode = null;
  this.className = "";
  this.style = {cssText: ""};
  this.attributes = {};
  this.listeners = {};
  this.type = ""; this.value = ""; this.placeholder = "";
  this.textContent = ""; this.hidden = false;
}
Nodo.prototype.appendChild = function (c) { this.children.push(c); c.parentNode = this; return c; };
Nodo.prototype.removeChild = function (c) {
  const i = this.children.indexOf(c); if (i >= 0) { this.children.splice(i, 1); }
  c.parentNode = null; return c;
};
Nodo.prototype.setAttribute = function (n, v) { this.attributes[n] = String(v); };
Nodo.prototype.addEventListener = function (n, fn) { (this.listeners[n] = this.listeners[n] || []).push(fn); };
Nodo.prototype.disparar = function (n) {
  (this.listeners[n] || []).slice().forEach((fn) => fn({preventDefault() {}, stopPropagation() {}}));
};
function todos(n) {
  let saida = [];
  n.children.forEach((c) => { saida.push(c); saida = saida.concat(todos(c)); });
  return saida;
}
const documentStub = {
  createElement: (tag) => new Nodo(tag),
  getElementById: () => null,
  addEventListener: () => {},
  removeEventListener: () => {}
};
const hReal = (tag, cls, html) => {
  const e = documentStub.createElement(tag);
  if (cls) { e.className = cls; }
  if (html != null) { e.textContent = String(html); }
  return e;
};

const VIBE = {
  ui: {h: hReal}, icons: {}, estado: {}, env: {isCEP: false},
  config: CONFIG_PLACEHOLDER,
  titulos: {
    normalizarTitulo: (item) => item,
    salvarTextos: (item, fields) => { textosSalvosCalls.push([item, fields]); return fields; },
    payload: (item, fields) => ({campos: fields, campo: item.camposTexto[0], texto: fields[item.camposTexto[0]]}),
    abrirGrade: () => { gradeAberta.push(true); return Promise.resolve(null); }
  },
  ponte: {
    CANCELADO: {},
    lerMemoria: () => ({config: {mogrt: "C:/memoria/velha.mogrt"}}),   // config antiga com .mogrt
    salvarMemoria: (patch) => { salvosMemoria.push(patch); },
    evalJsx: (fn, args) => {
      calls.push([fn, args]);
      if (fn === "editarDumpTimeline") {
        return Promise.resolve('OK {"seq":{"playhead_s":12.5},"video":[]}');
      }
      if (fn === "editarImportarMGT") { return Promise.resolve("OK MOGRT importado (2/2 campos preenchidos)"); }
      return Promise.resolve("OK 1 marcador de texto");
    },
    jsonDe: (value) => JSON.parse(String(value).replace(/^OK\s*/, "")),
    parseOk: (value) => {
      if (String(value).indexOf("OK") !== 0) { throw new Error(value); }
      return String(value).replace(/^OK\s*/, "");
    }
  }
};
const context = {window: {VIBE}, document: documentStub, console, Promise, JSON, Object, Array,
  Number, String, Error, Math, Date, RegExp, isFinite, setTimeout: () => 0, clearTimeout: () => {}};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context, {filename: process.argv[1]});
"""


def test_mogrt_desativado_ui_sem_campo_chamada_vira_marcador():
    """Chave desligada: o campo .mogrt nao entra no DOM, a grade nao abre, o
    .mogrt da memoria antiga e ignorado (vira marcador) e o carimbo da
    biblioteca e recusado com o recado leigo."""
    harness = HARNESS_LIVRE_BASE.replace("CONFIG_PLACEHOLDER", "{}") + r"""
const RECUSA = "Títulos por .mogrt está em desenvolvimento e desativado nesta versão.";

function achar(nos, teste) { return nos.filter(teste); }

(async function () {
  // 1) UI: o popup do lapis so tem o titulo simples — nada de .mogrt no DOM
  const host = new Nodo("div");
  const salvos = [], rodados = [];
  VIBE.acoes.titulo.popup(host, {
    ajustes: {texto: "", mogrt: "C:/ajuste/velho.mogrt"},
    salvar: (patch) => { salvos.push(patch); },
    rodar: (aj) => { rodados.push(aj); return Promise.resolve(); },
    fechar: () => {}
  });
  let nos = todos(host);
  assert.ok(nos.some((n) => n.textContent === "Texto do título"), "campo de texto sumiu");
  assert.ok(nos.some((n) => n.textContent === "Salvar e carimbar título simples"));
  assert.ok(!nos.some((n) => String(n.textContent).indexOf(".mogrt") >= 0),
    "algum nó de .mogrt entrou no DOM com a chave desligada");
  assert.ok(!nos.some((n) => String(n.textContent).toLowerCase().indexOf("biblioteca") >= 0),
    "a biblioteca de títulos apareceu no DOM com a chave desligada");
  assert.ok(VIBE.acoes.titulo.campos.every((c) => c.k !== "mogrt"),
    "a ação ainda declara o campo mogrt");

  // clicar em salvar leva mogrt vazio (o .mogrt do ajuste antigo nao vaza)
  const inputTexto = achar(nos, (n) => n.tagName === "INPUT" && n.placeholder === "o que vai escrito…")[0];
  inputTexto.value = "MEU TITULO";
  achar(nos, (n) => n.tagName === "BUTTON" && n.textContent === "Salvar e carimbar título simples")[0].disparar("click");
  // JSON.stringify: objetos nascidos dentro do vm têm protótipo de outro reino
  assert.strictEqual(JSON.stringify(salvos[0]), JSON.stringify({texto: "MEU TITULO", mogrt: ""}));
  assert.strictEqual(rodados[0]._tituloLegado, true);
  assert.strictEqual(rodados[0].mogrt, "");

  // 2) chamada com .mogrt (ajuste ou memoria antiga) cai nos MARCADORES
  calls.length = 0;
  const resumo = await VIBE.acoes.titulo.rodar({texto: "OLD TITLE", mogrt: "C:/old.mogrt", _tituloLegado: true});
  assert.ok(!calls.some((c) => c[0] === "editarImportarMGT"),
    "editarImportarMGT foi chamado com a chave desligada");
  const marcador = calls.find((c) => c[0] === "editarMarcadores");
  assert.ok(marcador, "o titulo simples tinha que cair em editarMarcadores");
  assert.deepStrictEqual(JSON.parse(marcador[1][0]),
    [{t: 12.5, dur: 4, texto: "OLD TITLE", tipo: "titulo"}]);
  assert.ok(resumo.indexOf("marcador") >= 0);
  assert.ok(!salvosMemoria.some((p) => p && p.config && p.config.mogrt),
    "o .mogrt desativado nao pode ser regravado na memoria");

  // 3) clique no cartao NAO abre a grade — vai direto pro titulo simples
  calls.length = 0;
  await VIBE.acoes.titulo.rodar({texto: "DIRETO"});
  assert.strictEqual(gradeAberta.length, 0, "a grade de títulos abriu com a chave desligada");
  assert.ok(calls.some((c) => c[0] === "editarMarcadores"));

  // 4) carimbo da biblioteca (hook do Diretor) e recusado cedo, sem tocar
  //    na memoria nem no Premiere
  calls.length = 0; textosSalvosCalls.length = 0;
  let erro = null;
  await VIBE.titulos.carimbarNoPlayhead(
    {id: "mapped.mogrt", arquivo: "C:/Titles/mapped.mogrt", nome: "Mapped", camposTexto: ["Text 1"]},
    {"Text 1": "NAME"}
  ).then(() => {}, (e) => { erro = e; });
  assert.ok(erro, "carimbarNoPlayhead tinha que recusar com a chave desligada");
  // passa pelo filtro leigo das ações ("Não deu: …"), mas o recado chega inteiro
  assert.strictEqual(erro.message, "Não deu: " + RECUSA);
  assert.strictEqual(calls.length, 0);
  assert.strictEqual(textosSalvosCalls.length, 0);
})().catch((error) => { console.error(error); process.exitCode = 1; });
"""
    _node(harness, LIVRE_JS)


def test_mogrt_religado_preserva_o_contrato_do_carimbo():
    """Trocou a chave unica pra true -> o contrato antigo volta inteiro
    (biblioteca carimba via editarImportarMGT, legado com .mogrt tambem)."""
    harness = HARNESS_LIVRE_BASE.replace("CONFIG_PLACEHOLDER", "{MOGRT_HABILITADO: true}") + r"""
(async function () {
  const item = {id: "mapped.mogrt", arquivo: "C:/Titles/mapped.mogrt", nome: "Mapped",
    camposTexto: ["Text 1", "Subtitle"], textoManual: false};
  const result = await VIBE.titulos.carimbarNoPlayhead(item, {"Text 1": "NAME", "Subtitle": "DATE"});
  assert.strictEqual(result.indexOf("2/2 campos") >= 0, true);
  let stamp = calls.find((call) => call[0] === "editarImportarMGT");
  let sent = JSON.parse(stamp[1][3]);
  assert.deepStrictEqual(sent.campos, {"Text 1": "NAME", "Subtitle": "DATE"});
  assert.strictEqual(stamp[1][1], "12.5");

  calls.length = 0;
  await VIBE.acoes.titulo.rodar({texto: "OLD TITLE", mogrt: "C:/old.mogrt", _tituloLegado: true});
  stamp = calls.find((call) => call[0] === "editarImportarMGT");
  sent = JSON.parse(stamp[1][3]);
  assert.deepStrictEqual(sent, {texto: "OLD TITLE"});
})().catch((error) => { console.error(error); process.exitCode = 1; });
"""
    _node(harness, LIVRE_JS)


def test_fluxo_seletor_mogrt_fora_do_dom_e_marcadores_intactos():
    """Na estacao de textos do Fluxo, o seletor de .mogrt so nasce dentro da
    guarda da chave; aplicar como marcadores segue intacto."""
    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    corpo = fluxo[fluxo.index("function renderTexto"):fluxo.index("function estadoRamosDecupar")]
    assert "if ((VIBE.config || {}).MOGRT_HABILITADO)" in corpo, \
        "o seletor de .mogrt do Fluxo ficou fora da guarda da chave unica"
    assert corpo.index("MOGRT_HABILITADO") < corpo.index("Escolher modelo de título (.mogrt)"), \
        "o botão de .mogrt tem que nascer DEPOIS (dentro) da guarda"
    assert corpo.index("MOGRT_HABILITADO") < corpo.index("nenhum .mogrt escolhido"), \
        "o rótulo de .mogrt tem que nascer dentro da guarda"
    # o caminho que nao depende de .mogrt continua valendo
    assert "Aplicar como marcadores" in corpo
    assert fluxo.count("editarMarcadores") >= 1


def test_painel_legado_v3_tira_o_mogrt_do_dom_quando_desativado():
    """index.html (v3, fallback manual) le a MESMA chave unica do config.js e
    o main.js tira os campos de .mogrt do DOM + recusa chamada remanescente."""
    html = INDEX_HTML.read_text(encoding="utf-8")
    assert html.index('src="js/v4/config.js"') < html.index('src="js/main.js"'), \
        "config.js (a chave unica) tem que carregar antes do main.js"
    main = MAIN_JS.read_text(encoding="utf-8")
    assert "window.VIBE.config.MOGRT_HABILITADO" in main, \
        "main.js tem que ler a chave unica do config.js"
    assert main.index("if (MOGRT_ON) {") < main.index('$("txtMogrtEscolher").onclick'), \
        "os handlers de .mogrt do v3 tem que ficar dentro do ramo da chave ligada"
    assert "Títulos por .mogrt está em desenvolvimento e desativado nesta versão." in main, \
        "chamada remanescente no v3 tem que cair na recusa leiga"
    assert "removeChild(_mogrtCampo.parentNode)" in main, \
        "com a chave desligada o campo de .mogrt sai do DOM"
