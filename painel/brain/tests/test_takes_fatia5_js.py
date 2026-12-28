# -*- coding: utf-8 -*-
"""Fatia 5: uma porta de acervo e Takes multi-lote com procedência."""
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
V4 = ROOT / "extension-vibe" / "js" / "v4"
TAKES = V4 / "takes.js"
AJUSTES = V4 / "ajustes.js"
LIVRE = V4 / "livre.js"


PORTA_HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const takes = fs.readFileSync(process.argv[1], "utf8");
const ajustes = fs.readFileSync(process.argv[2], "utf8");
const livre = fs.readFileSync(process.argv[3], "utf8");

const portas = (takes.match(/ui\.botao\("Trazer acervo…"/g) || []).length +
  (ajustes.match(/ui\.botao\("Trazer acervo…"/g) || []).length +
  (livre.match(/ui\.botao\("Trazer acervo…"/g) || []).length;
assert.strictEqual(portas, 1, "só Takes pode desenhar a porta Trazer acervo");
assert.ok(takes.indexOf("VIBE.ponte.importarAcervo") >= 0,
  "a implementação sobrevivente precisa morar em Takes");
assert.ok(takes.indexOf("adotarDecupagem") >= 0,
  "a recuperação da pasta _decupar precisa migrar para a porta de Takes");
assert.ok(ajustes.indexOf("importarAcervo") < 0,
  "Ajustes não pode conservar a implementação gêmea de trazer acervo");
assert.ok(ajustes.indexOf('VIBE.nav.irAba("takes")') >= 0,
  "o atalho antigo precisa levar ao lugar único");
assert.ok(ajustes.indexOf("Trazer acervo fica em Takes") >= 0,
  "o encaminhamento precisa dizer onde a ação passou a morar");
assert.ok(livre.indexOf("Criar acervo da seleção") >= 0,
  "criar acervo da seleção é outra capacidade e deve continuar intacta");
assert.ok(livre.indexOf("importarAcervo") < 0,
  "Livre não pode virar uma segunda lista ou importador de acervo");
"""


FAKE_DOM = r"""
function FakeElement(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.parentNode = null; this.className = "";
  this.textContent = ""; this.innerHTML = ""; this.style = {};
  this.attrs = {}; this.events = {}; this.clientWidth = 240; this.clientHeight = 135;
}
FakeElement.prototype.appendChild = function (el) { this.children.push(el); el.parentNode = this; return el; };
FakeElement.prototype.setAttribute = function (k, v) { this.attrs[k] = String(v); };
FakeElement.prototype.getAttribute = function (k) { return this.attrs[k] || null; };
FakeElement.prototype.addEventListener = function (k, fn) { (this.events[k] = this.events[k] || []).push(fn); };
FakeElement.prototype.removeEventListener = function () {};
FakeElement.prototype.matches = function (sel) {
  if (sel.charAt(0) === ".") { return (" " + this.className + " ").indexOf(" " + sel.slice(1) + " ") >= 0; }
  return this.tagName.toLowerCase() === sel.toLowerCase();
};
FakeElement.prototype.querySelectorAll = function (sel) {
  var out = [];
  this.children.forEach(function (c) {
    if (c.matches && c.matches(sel)) { out.push(c); }
    if (c.querySelectorAll) { out = out.concat(c.querySelectorAll(sel)); }
  });
  return out;
};
FakeElement.prototype.querySelector = function (sel) { return this.querySelectorAll(sel)[0] || null; };
FakeElement.prototype.getBoundingClientRect = function () { return {left:0, top:0, width:200, height:100}; };
const document = {
  head:new FakeElement("head"), body:new FakeElement("body"),
  createElement:function (tag) { return new FakeElement(tag); },
  createTextNode:function (txt) { var n = new FakeElement("#text"); n.textContent = String(txt); return n; },
  getElementById:function () { return null; }
};
function h(tag, cls, valor) {
  var el = document.createElement(tag); if (cls) { el.className = cls; }
  if (valor != null) { el.textContent = String(valor); } return el;
}
"""


MULTILOTE_HARNESS = FAKE_DOM + r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const takesPath = process.argv[1];
function join() { return Array.prototype.join.call(arguments, "/").replace(/\\/g, "/"); }
function dentro(caminho, raiz) {
  var c = String(caminho || "").replace(/\\/g, "/").toLowerCase();
  var r = String(raiz || "").replace(/\\/g, "/").toLowerCase().replace(/\/+$/, "");
  return !!c && !!r && (c === r || c.indexOf(r + "/") === 0);
}
const VIBE = {
  views:{}, ui:{h:h}, icons:{}, config:{},
  env:{isCEP:false, fs:null, join:join},
  estado:{dados:function () { return {}; }, patch:function () {}, acao:function () {}},
  ponte:{
    caminhoDentroDe:dentro,
    acervoNaBiblioteca:function (manifesto) { return dentro(manifesto, "C:/Biblioteca"); }
  }
};
const window = {VIBE:VIBE}; window.window = window;
const ctx = {window:window, document:document, console:console, JSON:JSON, Object:Object,
  Array:Array, Number:Number, String:String, Math:Math, Date:Date, RegExp:RegExp,
  Error:Error, Promise:Promise, encodeURI:encodeURI, isFinite:isFinite,
  setTimeout:setTimeout, clearTimeout:clearTimeout, setInterval:setInterval, clearInterval:clearInterval};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(takesPath, "utf8"), ctx, {filename:takesPath});

const debug = VIBE.takesDebug;
assert.ok(debug && debug.procedencia && debug.card,
  "o módulo real precisa expor os contratos usados pela interface de Takes");
const pasta = "C:/Projeto/_decupar/abc";
const local = {evento:"CARTÃO A", eventoId:"A", manifesto:pasta + "/A_manifest.json",
  memPath:pasta + "/vibe_projeto.json", dir:pasta,
  man:{originais:{A1:"F:/Cartao A/A1.MOV"}, proxies:{A1:"C:/Proxy/A1.mp4"},
    takes:[{src:"A1", in:0, out:2, pilha:"ouro", sprite:"sprites/a.jpg"}], lixo:[]}};
const externo = {evento:"DRONE", eventoId:"B", manifesto:"C:/Biblioteca/DRONE/B_manifest.json",
  memPath:pasta + "/vibe_projeto.json", dir:"C:/Biblioteca/DRONE",
  man:{originais:{B1:"G:/Drone/B1.MOV"}, proxies:{B1:"C:/Proxy/B1.mp4"},
    takes:[{src:"B1", in:1, out:3, pilha:"ouro", sprite:"sprites/b.jpg"}], lixo:[]}};
local.procedencia = debug.procedencia(local, pasta);
externo.procedencia = debug.procedencia(externo, pasta);
const lista = debug.unificar([local, externo], null, null);
assert.strictEqual(lista.length, 2, "local e externo convivem na mesma lista");
assert.strictEqual(lista[0].evento, "CARTÃO A");
assert.strictEqual(lista[0].procedencia.rotulo, "deste projeto");
assert.strictEqual(lista[1].evento, "DRONE");
assert.strictEqual(lista[1].procedencia.rotulo, "externo · biblioteca");
assert.ok(lista[0].videoUrl && lista[1].videoUrl, "os dois chegam prontos para prévia");
assert.ok(lista[0].spriteAbs && lista[1].spriteAbs, "os dois preservam miniatura e scrub");

const secoes = VIBE.eventosSecoes([
  {id:"A", nome:"CARTÃO A", procedencia:local.procedencia},
  {id:"B", nome:"DRONE", procedencia:externo.procedencia}
], lista);
assert.strictEqual(secoes.length, 2, "os lotes não podem ser fundidos");
assert.strictEqual(secoes[0].procedencia.rotulo, "deste projeto");
assert.strictEqual(secoes[1].procedencia.rotulo, "externo · biblioteca");

const fonteCard = String(debug.card);
["abrirPlayer(strip, t)", "verNaTimeline(t)", "armarTroca(t)", "reclassificar(t"].forEach(function (gesto) {
  assert.ok(fonteCard.indexOf(gesto) >= 0, "todo take usa o mesmo cartão e gesto: " + gesto);
});
assert.ok(fonteCard.indexOf('txt("span", "tk-evento-badge"') >= 0,
  "cada take precisa mostrar seu lote com textContent");
assert.ok(fonteCard.indexOf('tk-procedencia') >= 0,
  "cada take precisa mostrar a procedência");

const previaLocal = VIBE.takesPreviaUI.criar(lista[0]);
const previaExterna = VIBE.takesPreviaUI.criar(lista[1]);
assert.ok(previaLocal.el.querySelector(".tk-preview-play"));
assert.ok(previaExterna.el.querySelector(".tk-preview-play"),
  "take externo precisa da mesma prévia do local");
previaLocal.destruir(); previaExterna.destruir();
"""


def _node(script: str, *paths: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["node", "-e", script, *map(str, paths)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=30,
        check=False,
    )


def test_existe_uma_porta_e_as_outras_encaminham_para_takes():
    resultado = _node(PORTA_HARNESS, TAKES, AJUSTES, LIVRE)
    assert resultado.returncode == 0, resultado.stdout + resultado.stderr


def test_multi_lote_procedencia_r4_gestos_e_previa_no_modulo_real():
    resultado = _node(MULTILOTE_HARNESS, TAKES)
    assert resultado.returncode == 0, resultado.stdout + resultado.stderr
