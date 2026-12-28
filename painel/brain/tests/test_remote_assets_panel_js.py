"""Tarefa 17 (Lote F, dieta do instalador): estado dos componentes remotos
(Narrativa e transições) no painel CEP.

Fonte de leitura: remote-assets-progress.json, escrito por
installer/commercial.py (_write_remote_assets_progress) num diretório
irmão de product_root/current -- é o arquivo pensado desde a Tarefa 12
(D3 do plano) exatamente para o painel fazer poll (comentário de
remote_assets_progress_file em installer/commercial.py, decisão 1 do
orquestrador). config.json (gravado por _stage()) só carrega
projectRoot/pythonPath/version -- nunca o bloco remote_assets -- então não
serve de fonte para o painel.
"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
ESTADO_JS = ROOT / "extension-vibe" / "js" / "v4" / "componentes-remotos-estado.js"
PORTAS_JS = ROOT / "extension-vibe" / "js" / "v4" / "portas.js"
PONTE_JS = ROOT / "extension-vibe" / "js" / "v4" / "ponte.js"
AJUSTES_JS = ROOT / "extension-vibe" / "js" / "v4" / "ajustes.js"
INDEX4 = ROOT / "extension-vibe" / "index4.html"
ALLOWLIST = ROOT / "release" / "package-allowlist.json"
CATALOGO_TRANSICOES = ROOT / "transicoes" / "catalogo_transicoes.json"


def _harness(
    progresso_json: str | None,
    venv_py: str | None = None,
    biblioteca_transicoes: bool = False,
) -> str:
    conteudo = "null" if progresso_json is None else json.dumps(progresso_json)
    venv = "null" if venv_py is None else json.dumps(venv_py)
    catalogo_real = json.dumps(CATALOGO_TRANSICOES.as_posix())
    biblioteca = "true" if biblioteca_transicoes else "false"
    return (
        r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

function Element(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.className = "";
  this.children = [];
  this.parentNode = null;
  this.attributes = {};
  this.listeners = {};
  this._texto = "";
  this._html = "";
}
Object.defineProperty(Element.prototype, "textContent", {
  get: function(){ return this._texto + this.children.map(function(c){return c.textContent || "";}).join(""); },
  set: function(v){ this._texto = String(v == null ? "" : v); this._html = ""; this.children = []; }
});
Object.defineProperty(Element.prototype, "innerHTML", {
  get: function(){ return this._html; },
  set: function(v){ this._html = String(v == null ? "" : v); this._texto = ""; this.children = []; }
});
Element.prototype.appendChild = function(el){ el.parentNode = this; this.children.push(el); return el; };
Element.prototype.setAttribute = function(k,v){ this.attributes[k] = String(v); };
Element.prototype.getAttribute = function(k){ return Object.prototype.hasOwnProperty.call(this.attributes,k) ? this.attributes[k] : null; };
Element.prototype.addEventListener = function(tipo, fn){ this.listeners[tipo] = fn; };
Element.prototype.click = function(){ if (this.listeners.click) { this.listeners.click({target:this}); } };

const ids = {};
const document = {
  body: new Element("body"), head: new Element("head"),
  createElement: function(tag){ return new Element(tag); },
  getElementById: function(id){ return ids[id] || null; },
  querySelector: function(){ return null; }
};
const oldAppend = document.head.appendChild;
document.head.appendChild = function(el){ if (el.id) { ids[el.id] = el; } return oldAppend.call(this, el); };

const PROJECT = "C:/Users/Test/AppData/Local/DECUPA.VIDEO/current";
const PROGRESS_PATH = "C:/Users/Test/AppData/Local/DECUPA.VIDEO/remote-assets-progress.json";
const PROGRESSO = """
        + conteudo
        + r""";
// Correção Mac 2026-08-20 (B3): interpretador da Narrativa no disco, do jeito
// que config.js::VENV_PY resolve. null = não instalada em lugar nenhum.
const VENV_PY = """
        + venv
        + r""";

// Biblioteca de Transições FINGIDA no disco (26/08). Os .mp4/.wav não moram
// no repositório (.gitignore: "transicoes/lib/" -- mídia audiovisual instalada
// à parte), mas o CATÁLOGO mora. Então o disco de mentira é materializado a
// partir dele: cada file/thumb que o catálogo declara vira um caminho que
// existe, exatamente como numa instalação de verdade. Assim o estado
// "instalada" continua nascendo do validador REAL (portas.js::
// catalogoTransicoesLocal, carregado abaixo neste mesmo contexto) em vez de
// um atalho do teste -- e sem depender dos megabytes que ficam fora do git.
const CATALOGO_REAL = """
        + catalogo_real
        + r""";
const BIBLIOTECA_TRANSICOES = """
        + biblioteca
        + r""";
const CATALOGO_VIRTUAL = PROJECT + "/transicoes/catalogo_transicoes.json";
const NO_DISCO = {};
if (BIBLIOTECA_TRANSICOES) {
  const bruto = fs.readFileSync(CATALOGO_REAL, "utf8").replace(/^\uFEFF/, "");
  const dados = JSON.parse(bruto);
  const dir = CATALOGO_VIRTUAL.replace(/\/[^\/]*$/, "");
  NO_DISCO[CATALOGO_VIRTUAL] = bruto;
  [].concat(dados.overlays || [], dados.sfx || []).forEach(function (item) {
    ["file", "thumb"].forEach(function (campo) {
      if (item && item[campo]) { NO_DISCO[dir + "/" + item[campo]] = ""; }
    });
  });
}

const fsMock = {
  existsSync: function(p) {
    const alvo = String(p).replace(/\\/g,"/");
    if (VENV_PY !== null && alvo === VENV_PY) { return true; }
    if (PROGRESSO !== null && alvo === PROGRESS_PATH) { return true; }
    return Object.prototype.hasOwnProperty.call(NO_DISCO, alvo);
  },
  readFileSync: function(p, enc) {
    const alvo = String(p).replace(/\\/g,"/");
    if (alvo === PROGRESS_PATH && PROGRESSO !== null) { return JSON.stringify(PROGRESSO); }
    if (Object.prototype.hasOwnProperty.call(NO_DISCO, alvo)) { return NO_DISCO[alvo]; }
    throw new Error("ENOENT");
  }
};

const buscas = [];
const toasts = [];
const avisos = [];
function h(tag, cls, texto) { const el = new Element(tag); el.className = cls || ""; if (texto != null) { el.textContent = texto; } return el; }
const VIBE = {
  env: {
    isCEP: true, isMac: false, fs: fsMock,
    join: function(){ return Array.prototype.slice.call(arguments).filter(Boolean).join("/"); },
    dirname: function(p){ return String(p).replace(/\/[^\/]*$/, ""); }
  },
  config: { PROJECT: PROJECT, JSX: PROJECT + "/jsx", VENV_PY: VENV_PY },
  estado: { get: function(){ return null; }, patch: function(){} },
  ui: {
    h: h,
    botao: function(rotulo, opts){ const b = h("button","btn",rotulo); b.addEventListener("click", opts.onClick); return b; },
    toast: function(msg, tipo){ toasts.push([msg, tipo]); }
  },
  icons: { el: function(){ return h("span","icon",""); } },
  recusa: { avisar: function(msg, opcoes){ avisos.push([msg, opcoes]); } },
  ponte: { buscarComponentesRemotos: function(id){ buscas.push(id); return Promise.resolve({ok:true}); } }
};
const contexto = {
  window: { VIBE: VIBE },
  document: document,
  Promise: Promise, JSON: JSON, String: String, Number: Number, Array: Array,
  Object: Object, Math: Math, setTimeout: setTimeout, clearTimeout: clearTimeout,
  setInterval: setInterval, clearInterval: clearInterval, console: console
};
contexto.window.window = contexto.window;
contexto.Date = Date;
contexto.RegExp = RegExp;
contexto.isNaN = isNaN;
vm.createContext(contexto);
// portas.js entra ANTES: é ele que publica VIBE.portas.catalogoTransicoesLocal,
// o validador único de "a biblioteca de transições está no disco?" que
// componentes-remotos-estado.js consulta quando o ledger não confirma. Carregar
// o módulo de verdade (em vez de um dublê que devolve {ok:true}) é o que faz o
// teste vigiar o caminho real do estado.
[process.argv[2], process.argv[1]].forEach(function (arquivo) {
  vm.runInContext(fs.readFileSync(arquivo, "utf8"), contexto, {filename: arquivo});
});

function todos(root, out){ out=out||[]; out.push(root); root.children.forEach(function(c){todos(c,out);}); return out; }
function porTag(root, tag){ return todos(root).filter(function(x){return x.tagName === tag.toUpperCase();}); }

global.__resultado = { VIBE: contexto.window.VIBE, Element: Element, porTag: porTag, buscas: buscas, toasts: toasts, avisos: avisos };
"""
    )


def _rodar(
    script_extra: str,
    progresso_json: dict | None = None,
    venv_py: str | None = None,
    biblioteca_transicoes: bool = False,
) -> dict:
    # process.exit(0) evita que um setInterval pendente (estado "em
    # andamento", ver componentes-remotos-estado.js) prenda o processo node.
    harness = (
        _harness(progresso_json, venv_py, biblioteca_transicoes)
        + script_extra
        + "\nprocess.exit(0);\n"
    )
    resultado = subprocess.run(
        ["node", "-e", harness, str(ESTADO_JS), str(PORTAS_JS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        timeout=20,
    )
    if resultado.returncode != 0:
        raise AssertionError(resultado.stdout + resultado.stderr)
    return resultado


def test_estado_ausente_mostra_cta_de_baixar() -> None:
    _rodar(
        r"""
const host = new (global.__resultado.Element)("div");
global.__resultado.VIBE.componentesRemotos.render(host);
const t = host.textContent;
assert.ok(t.indexOf("Narrativa") >= 0, t);
assert.ok(t.indexOf("Transi") >= 0, t);
const botoes = global.__resultado.porTag(host, "button").map(function(b){return b.textContent;});
assert.ok(botoes.indexOf("Como instalar") >= 0, JSON.stringify(botoes));
console.log("ok");
""",
        progresso_json=None,
    )


def test_estado_baixando_mostra_progresso_sem_cta() -> None:
    # Nenhum dos dois componentes pode oferecer "Como instalar" aqui: a Narrativa
    # está no meio do download (o ledger manda) e as transições já estão no
    # disco (a biblioteca fingida responde ao validador real de portas.js).
    _rodar(
        r"""
const host = new (global.__resultado.Element)("div");
global.__resultado.VIBE.componentesRemotos.render(host);
const t = host.textContent;
assert.ok(/50%/.test(t), t);
const cr = global.__resultado.VIBE.componentesRemotos;
assert.strictEqual(cr.estado(cr.ID_TRANSICOES).instalada, true);
const botoes = global.__resultado.porTag(host, "button").map(function(b){return b.textContent;});
assert.strictEqual(botoes.indexOf("Como instalar"), -1, JSON.stringify(botoes));
console.log("ok");
""",
        progresso_json={
            "schema": "decupa.video/remote-assets-progress/v1",
            "assets": {
                "narrativa-runtime": {"status": "downloading", "bytes_done": 50, "bytes_total": 100},
                "proprietary-transitions": {"status": "placed"},
            },
        },
        biblioteca_transicoes=True,
    )


def test_estado_instalado_nao_mostra_cta() -> None:
    _rodar(
        r"""
const host = new (global.__resultado.Element)("div");
global.__resultado.VIBE.componentesRemotos.render(host);
const botoes = global.__resultado.porTag(host, "button").map(function(b){return b.textContent;});
assert.strictEqual(botoes.length, 0, JSON.stringify(botoes));
assert.strictEqual(global.__resultado.VIBE.componentesRemotos.narrativaDisponivel(), true);
assert.strictEqual(global.__resultado.VIBE.componentesRemotos.transicoesDisponivel(), true);
console.log("ok");
""",
        progresso_json={
            "schema": "decupa.video/remote-assets-progress/v1",
            "assets": {
                "narrativa-runtime": {"status": "placed"},
                "proprietary-transitions": {"status": "already_placed"},
            },
        },
        venv_py="C:/Users/Test/AppData/Local/DECUPA.VIDEO/current/.venv-narrativa/Scripts/python.exe",
        biblioteca_transicoes=True,
    )


def test_ledger_instalado_sem_biblioteca_no_disco_volta_a_oferecer_baixar() -> None:
    """A outra metade do mesmo contrato: o ledger é só histórico. Com o mesmo
    "already_placed" mas SEM a biblioteca no disco, o painel tem de admitir que
    ela não está instalada e devolver o CTA -- é o que impede um "instalada"
    falso quando alguém apaga transicoes/lib depois do download."""
    _rodar(
        r"""
const cr = global.__resultado.VIBE.componentesRemotos;
assert.strictEqual(cr.transicoesDisponivel(), false);
assert.strictEqual(cr.estado(cr.ID_TRANSICOES).status, "ausente");
const host = new (global.__resultado.Element)("div");
cr.render(host);
const botoes = global.__resultado.porTag(host, "button").map(function(b){return b.textContent;});
assert.ok(botoes.indexOf("Como instalar") >= 0, JSON.stringify(botoes));
console.log("ok");
""",
        progresso_json={
            "schema": "decupa.video/remote-assets-progress/v1",
            "assets": {
                "narrativa-runtime": {"status": "placed"},
                "proprietary-transitions": {"status": "already_placed"},
            },
        },
        venv_py="C:/Users/Test/AppData/Local/DECUPA.VIDEO/current/.venv-narrativa/Scripts/python.exe",
        biblioteca_transicoes=False,
    )


def test_estado_falhou_mostra_tentar_novamente() -> None:
    _rodar(
        r"""
const host = new (global.__resultado.Element)("div");
global.__resultado.VIBE.componentesRemotos.render(host);
const botoes = global.__resultado.porTag(host, "button").map(function(b){return b.textContent;});
assert.ok(botoes.indexOf("Tentar novamente") >= 0, JSON.stringify(botoes));
console.log("ok");
""",
        progresso_json={
            "schema": "decupa.video/remote-assets-progress/v1",
            "assets": {
                "narrativa-runtime": {"status": "unavailable"},
                "proprietary-transitions": {"status": "placed"},
            },
        },
    )


def test_exigir_narrativa_indisponivel_aciona_recusa_e_bloqueia() -> None:
    _rodar(
        r"""
const ok = global.__resultado.VIBE.componentesRemotos.exigirNarrativa();
assert.strictEqual(ok, false);
assert.strictEqual(global.__resultado.avisos.length, 1);
assert.strictEqual(global.__resultado.avisos[0][1].destino, "config");
console.log("ok");
""",
        progresso_json=None,
    )


def test_exigir_narrativa_disponivel_nao_bloqueia() -> None:
    _rodar(
        r"""
const ok = global.__resultado.VIBE.componentesRemotos.exigirNarrativa();
assert.strictEqual(ok, true);
assert.strictEqual(global.__resultado.avisos.length, 0);
console.log("ok");
""",
        progresso_json={
            "schema": "decupa.video/remote-assets-progress/v1",
            "assets": {
                "narrativa-runtime": {"status": "placed"},
                "proprietary-transitions": {"status": "unavailable"},
            },
        },
        venv_py="C:/Users/Test/AppData/Local/DECUPA.VIDEO/current/.venv-narrativa/Scripts/python.exe",
    )


def test_ledger_placed_sem_interpretador_nao_libera_narrativa() -> None:
    _rodar(
        r"""
const estado = global.__resultado.VIBE.componentesRemotos.estado("narrativa-runtime");
assert.strictEqual(estado.instalada, false);
assert.strictEqual(estado.status, "ausente");
assert.strictEqual(global.__resultado.VIBE.componentesRemotos.exigirNarrativa(), false);
console.log("ok");
""",
        progresso_json={
            "schema": "decupa.video/remote-assets-progress/v1",
            "assets": {"narrativa-runtime": {"status": "placed"}},
        },
        venv_py=None,
    )


def test_buscar_com_falha_tecnica_mostra_mensagem_leiga_nunca_o_erro_cru() -> None:
    """Rodada 1 de testes (17/ago): num checkout de dev, o motor de retry
    (release-metadata/installer/commercial.py) não existe -- ponte.js rejeita
    com o stderr cru do Python (caminho de arquivo, 'Errno 2', etc.). Antes
    desta correção, buscar() colava esse texto direto no toast do usuário. A
    lei do produto é língua leiga sempre; o detalhe técnico deve ir só para
    o console.

    Sem process.exit(0) à força (variante local de _rodar): o script só usa
    Promises, sem setInterval, então o processo Node termina sozinho quando
    a fila de microtasks esvazia -- esperar isso de verdade é o que prova
    que o toast leigo foi mesmo montado antes do processo morrer.
    """
    harness = (
        _harness(None)
        + r"""
global.__resultado.VIBE.ponte.buscarComponentesRemotos = function () {
  return Promise.reject(new Error(
    "C:/Users/editor/AppData/Local/Programs/Python312/python.exe: can't open file " +
    "'J:\\DECUPA AI RELEASE\\release-metadata\\installer\\commercial.py': [Errno 2] No such file or directory"
  ));
};
global.__resultado.VIBE.componentesRemotos.buscar(global.__resultado.VIBE.componentesRemotos.ID_NARRATIVA)
  .catch(function () {})
  .then(function () {
    const toasts = global.__resultado.toasts;
    assert.strictEqual(toasts.length, 1, JSON.stringify(toasts));
    const msg = toasts[0][0];
    assert.strictEqual(toasts[0][1], "erro");
    assert.ok(!/Errno/.test(msg), msg);
    assert.ok(!/\.py['"]?:/.test(msg), msg);
    assert.ok(!/[A-Za-z]:[\\\/]/.test(msg), msg);
    assert.ok(/tente de novo|tente novamente/i.test(msg), msg);
    console.log("ok");
  });
"""
    )
    resultado = subprocess.run(
        ["node", "-e", harness, str(ESTADO_JS), str(PORTAS_JS)],
        cwd=ROOT, capture_output=True, text=True, timeout=20,
    )
    if resultado.returncode != 0:
        raise AssertionError(resultado.stdout + resultado.stderr)
    assert "ok" in resultado.stdout


# --------------------------------------------------------------------------
# Correção Mac 2026-08-20 (B3 em docs/mac/BUGS-MAC.md). As transições já
# tinham fallback de disco quando o ledger não existe; a Narrativa não tinha
# -- e ficava bloqueada para sempre ("A Narrativa ainda não foi baixada") numa
# instalação por espelhamento, mesmo com o interpretador dela pronto no disco.


def test_narrativa_sem_ledger_mas_com_interpretador_no_disco_nao_bloqueia() -> None:
    _rodar(
        r"""
const cr = global.__resultado.VIBE.componentesRemotos;
assert.strictEqual(cr.narrativaDisponivel(), true);
assert.strictEqual(cr.exigirNarrativa(), true);
assert.strictEqual(global.__resultado.avisos.length, 0);
assert.strictEqual(global.__resultado.toasts.length, 0);
assert.strictEqual(cr.estado(cr.ID_NARRATIVA).status, "already_placed");
console.log("ok");
""",
        progresso_json=None,
        venv_py="C:/Users/Test/AppData/Local/DECUPA.VIDEO/narrativa/current/narrativa/Scripts/python.exe",
    )


def test_narrativa_sem_ledger_e_sem_interpretador_continua_bloqueando() -> None:
    """O fallback não pode virar um "sim" automático: sem interpretador no
    disco a fala segue barrada, com o CTA de Ajustes de sempre."""
    _rodar(
        r"""
const cr = global.__resultado.VIBE.componentesRemotos;
assert.strictEqual(cr.narrativaDisponivel(), false);
assert.strictEqual(cr.exigirNarrativa(), false);
assert.strictEqual(global.__resultado.avisos.length, 1);
console.log("ok");
""",
        progresso_json=None,
        venv_py=None,
    )


def test_tentativa_de_download_que_falhou_nao_barra_quem_ja_tem_no_disco() -> None:
    """Cena real da bancada: o editor clica "Como instalar", o download falha e o
    ledger fica "unavailable" para sempre. Se o ambiente da fala está no
    disco, a fala roda — barrar aí seria falso negativo."""
    _rodar(
        r"""
const cr = global.__resultado.VIBE.componentesRemotos;
assert.strictEqual(cr.estado(cr.ID_NARRATIVA).status, "already_placed");
assert.strictEqual(cr.exigirNarrativa(), true);
console.log("ok");
""",
        progresso_json={
            "schema": "decupa.video/remote-assets-progress/v1",
            "assets": {"narrativa-runtime": {"status": "unavailable"}},
        },
        venv_py="C:/Users/Test/AppData/Local/DECUPA.VIDEO/current/.venv-narrativa/Scripts/python.exe",
    )


def test_ledger_dizendo_baixando_ganha_do_disco_e_nao_engana_o_editor() -> None:
    """Quando o motor está em andamento, o ledger é a verdade mais fresca --
    o fallback de disco só entra quando NÃO há estado nenhum registrado."""
    _rodar(
        r"""
const cr = global.__resultado.VIBE.componentesRemotos;
assert.strictEqual(cr.estado(cr.ID_NARRATIVA).status, "downloading");
console.log("ok");
""",
        progresso_json={
            "schema": "decupa.video/remote-assets-progress/v1",
            "assets": {"narrativa-runtime": {"status": "downloading"}},
        },
        venv_py="C:/Users/Test/AppData/Local/DECUPA.VIDEO/current/.venv-narrativa/Scripts/python.exe",
    )




