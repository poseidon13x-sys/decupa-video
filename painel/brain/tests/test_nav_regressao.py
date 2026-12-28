"""Regressoes do reconciliador silencioso da navegacao CEP."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
NAV = ROOT / "extension-vibe" / "js" / "v4" / "nav.js"


def test_foco_timeout_callback_com_erro_e_assentamento_tardio_sao_seguros():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let clears = 0, renders = 0, domEvents = {}, winEvents = {}, timers = [];
let readySignals = 0, sequenceReady = false;
function el(tag, cls, text) {
  let value = "", node = {tagName:tag, className:cls || "", textContent:text || "",
    children:[], parentNode:null, style:{}, listeners:{},
    appendChild:function(child){ child.parentNode = node; node.children.push(child); return child; },
    setAttribute:function(k,v){ node[k] = v; },
    getAttribute:function(k){ return node[k]; },
    addEventListener:function(k,fn){ node.listeners[k] = fn; },
    querySelector:function(sel){
      if (sel === ".projeto-lendo") {
        return node.children.find(function(c){ return (c.className || "").split(" ").indexOf("projeto-lendo") >= 0; }) || null;
      }
      if (sel === ".projeto-provisorio") {
        return node.children.find(function(c){ return (c.className || "").split(" ").indexOf("projeto-provisorio") >= 0; }) || null;
      }
      if (sel === ".gear") { return node.children.find(function(c){ return c.className === "gear"; }) || null; }
      return null;
    },
    querySelectorAll:function(sel){
      let achados = [];
      node.children.forEach(function(c){
        if (sel === ".modulo" && (c.className || "").split(" ").indexOf("modulo") >= 0) { achados.push(c); }
        if (c.querySelectorAll) { achados = achados.concat(c.querySelectorAll(sel)); }
      });
      return achados;
    }
  };
  Object.defineProperty(node, "innerHTML", {get:function(){ return value; }, set:function(v){ value = v; node.children = []; clears++; }});
  node.classList = {toggle:function(name,on){ node[name] = !!on; }, contains:function(name){ return (node.className || "").split(" ").indexOf(name) >= 0; }};
  return node;
}
const root = el("div", "root"), document = {
  readyState:"loading", hidden:false,
  getElementById:function(){ return root; },
  addEventListener:function(k,fn){ domEvents[k] = fn; },
  querySelector:function(){ return null; }
};
const state = {nav:{aba:"fluxo", estacao:"montar"}, projeto:{}};
let guards = [];
const est = {carregar:function(){}, zerarAcao:function(){}, dados:function(){ return state; },
  patch:function(p){ if (p.nav) { Object.keys(p.nav).forEach(function(k){ state.nav[k] = p.nav[k]; }); } }};
const ui = {
  h:function(tag,cls,text){ return el(tag,cls,text); },
  emConstrucao:function(){ return el("div","vazio","vazio"); },
  statusBar:function(){ return {el:el("div","status")}; }
};
const VIBE = {
  ui:ui, icons:{svg:function(){return "";}, el:function(){return el("span","icon");}},
  estado:est, env:{isCEP:true}, filaUI:null, dock:null,
  licenciamento:{permite:function(capacidade){ return capacidade === "local"; },
    estado:function(){ return {state:"active", capabilities:{local:true}}; },
    assinar:function(){}, iniciar:function(){ return Promise.resolve(); }},
  sequenceContext:{
    projetoPronto:function(){ readySignals++; sequenceReady = true; },
    pronto:function(){ return sequenceReady; }
  },
  views:{livre:function(c){ renders++; c.appendChild(el("div","view","livre")); },
    takes:function(c){ renders++; c.appendChild(el("div","view","takes")); }},
  projetoGuarda:function(){
    let resolve;
    const promise = new Promise(function(r){ resolve = r; });
    guards.push({resolve:resolve});
    return promise;
  }
};
const sandbox = {window:{VIBE:VIBE, addEventListener:function(k,fn){ winEvents[k] = fn; }},
  document:document, location:{search:""}, localStorage:{getItem:function(){return null;}},
  console:console, Promise:Promise, JSON:JSON, Object:Object, Array:Array, Number:Number,
  String:String, Error:Error, Math:Math, isFinite:isFinite,
  setTimeout:function(fn,ms){ timers.push({fn:fn,ms:ms,active:true}); return timers.length - 1; },
  clearTimeout:function(id){ if (timers[id]) { timers[id].active = false; } }};
vm.createContext(sandbox);
let source = fs.readFileSync(process.argv[1], "utf8");
source = source.replace("VIBE.nav = {",
  "VIBE.__checar = checarProjeto; VIBE.nav = {");
vm.runInContext(source, sandbox, {filename:process.argv[1]});
VIBE.nav.boot();
assert.ok(root.children.some(function(c){ return c.className === "vibe-content"; }));
const content = root.children.find(function(c){ return c.className === "vibe-content"; });
assert.ok(content.querySelector(".projeto-provisorio"), "o painel deve nascer neutro");
assert.strictEqual(guards.length, 1, "boot deve resolver a identidade automaticamente");
VIBE.nav.irAba("takes");
VIBE.nav.irAba("livre");
assert.strictEqual(guards.length, 1, "troca durante a leitura deve compartilhar a mesma identificacao");
assert.ok(content.querySelector(".projeto-lendo"), "a abertura automatica deve mostrar leitura");
guards[0].resolve();
Promise.resolve().then(function(){ return Promise.resolve(); }).then(function(){
  assert.strictEqual(readySignals, 1,
    "o boot sinaliza prontidao uma vez, mesmo sem mudanca na ancora");
  assert.strictEqual(state.nav.aba, "livre");
  assert.strictEqual(content.children[0].textContent, "livre",
    "a leitura iniciada antes da troca não pode devolver o editor para outra tela");
  assert.strictEqual(typeof winEvents.focus, "function", "foco deve reconciliar projeto e sequencia");
  winEvents.focus();
  assert.strictEqual(guards.length, 2, "foco inicia uma nova reconciliacao silenciosa");
  const timer = timers.filter(function(t){ return t.active && t.ms === 10000; }).pop();
  assert.ok(timer, "a reconciliacao precisa de cao de guarda");
  timer.active = false;
  timer.fn();
  const renderesDepoisDoTimeout = renders;
  guards[1].resolve();
  return Promise.resolve().then(function(){ return Promise.resolve(); }).then(function(){
    assert.strictEqual(renders, renderesDepoisDoTimeout, "assentamento tardio nao pode redesenhar");
    let chamadas = 0, segunda = 0;
    VIBE.__checar(function(){ chamadas++; throw new Error("callback de teste"); });
    VIBE.__checar(function(){ segunda++; });
    guards[2].resolve();
    return Promise.resolve().then(function(){ return Promise.resolve(); }).then(function(){
      assert.strictEqual(chamadas, 1);
      assert.strictEqual(segunda, 1);
      assert.strictEqual(renders, renderesDepoisDoTimeout,
        "reconciliacao sem troca de projeto nao pode destruir a tela atual");
      assert.strictEqual(readySignals, 1,
        "focus/topo do mesmo projeto pronto nao pode reinvalidar a fotografia da acao");
    });
  });
}).catch(function(e){ console.error(e); process.exitCode = 1; });
"""
    resultado = subprocess.run(
        ["node", "-e", harness, str(NAV)],
        cwd=ROOT, check=False, capture_output=True, text=True,
    )
    assert resultado.returncode == 0, resultado.stderr


def test_nav_mantem_render_incondicional_e_callbacks_isolados():
    nav = NAV.read_text(encoding="utf-8")
    checagem = nav[nav.index("function checarProjeto"):nav.index("function montarShell")]
    callbacks = nav[nav.index("function avisarDepois"):nav.index("function projetoLendoVisivel")]
    assert "mostrarLendoProjeto();" not in checagem
    assert "try { fn(mudou, ok !== false); } catch" in callbacks
    assert "renderEstadoAtual();" in checagem
    assert "10000" in checagem
    assert "projeto-lendo" in nav
