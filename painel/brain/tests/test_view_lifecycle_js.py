"""CPA-016: trocar de view desmonta assinantes antes de substituir o DOM."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
NAV_JS = ROOT / "extension-vibe" / "js" / "v4" / "nav.js"
SOM_UI_JS = ROOT / "extension-vibe" / "js" / "v4" / "som-ui.js"
V4 = ROOT / "extension-vibe" / "js" / "v4"


def test_nav_desmonta_a_view_anterior_em_vinte_ciclos():
    harness = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
function el(tag,cls,txt){
  let html="";const n={tagName:tag,className:cls||"",textContent:txt||"",children:[],
    parentNode:null,style:{},listeners:{},scrollTop:0,
    appendChild:function(c){c.parentNode=n;n.children.push(c);return c;},
    setAttribute:function(k,v){n[k]=v;},getAttribute:function(k){return n[k];},
    addEventListener:function(k,fn){n.listeners[k]=fn;},
    querySelector:function(sel){let out=null;n.children.some(function(c){
      if(sel===".gear"&&c.className==="gear"){out=c;return true;}
      if(c.querySelector){out=c.querySelector(sel);return !!out;}return false;});return out;},
    querySelectorAll:function(sel){let out=[];n.children.forEach(function(c){
      if(sel===".modulo"&&String(c.className).split(" ").indexOf("modulo")>=0){out.push(c);}
      if(c.querySelectorAll){out=out.concat(c.querySelectorAll(sel));}});return out;}};
  Object.defineProperty(n,"innerHTML",{get:function(){return html;},set:function(v){html=v;n.children=[];}});
  n.classList={toggle:function(){},remove:function(){},contains:function(){return false;}};
  return n;
}
const root=el("div","root"),domEvents={},winEvents={};
const document={readyState:"loading",hidden:false,getElementById:()=>root,
  addEventListener:(k,fn)=>{domEvents[k]=fn;},querySelector:()=>null};
const state={nav:{aba:"takes",montarAba:"som"},projeto:{}};
const est={carregar:function(){},zerarAcao:function(){},dados:()=>state,
  patch:function(p){if(p.nav){Object.keys(p.nav).forEach(k=>{state.nav[k]=p.nav[k];});}}};
const ativos={takes:0,livre:0,produzir:0,config:0,estacao:0},renders={takes:0,livre:0,produzir:0,config:0};
function vista(nome){return function(c){renders[nome]++;ativos[nome]++;c.appendChild(el("div",nome));
  let viva=true;return function(){if(viva){viva=false;ativos[nome]--;}};};}
const ui={h:el,emConstrucao:()=>el("div","vazio"),ajudaBtn:()=>el("button"),
  statusBar:()=>({el:el("div","status")})};
const VIBE={ui:ui,icons:{svg:()=>"",el:()=>el("span","icon")},estado:est,
  env:{isCEP:false},views:{takes:vista("takes"),livre:vista("livre")},
  produzir:{ligado:()=>true},produzirUi:{render:vista("produzir")},
  ajustes:{render:vista("config")},
  estacoes:{comecar:function(){},decupar:function(){},montar:function(){},finalizar:function(){
    ativos.estacao++;let viva=true;return function(){if(viva){viva=false;ativos.estacao--;}};
  }},
  dock:null,filaUI:null};
const sandbox={window:{VIBE:VIBE,addEventListener:(k,fn)=>{winEvents[k]=fn;}},document:document,
  location:{search:""},localStorage:{getItem:()=>null},console:console,Promise:Promise,JSON:JSON,
  Object:Object,Array:Array,Number:Number,String:String,Error:Error,Math:Math,isFinite:isFinite,
  setTimeout:(fn)=>{fn();return 1;},clearTimeout:function(){}};
vm.createContext(sandbox);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox,
  {filename:process.argv[1]});
VIBE.nav.boot();   // aba salva = takes => 1 render de takes antes do ciclo
for(let i=0;i<20;i++){
  VIBE.nav.irAba("takes");VIBE.nav.irAba("livre");
  VIBE.nav.irAba("produzir");VIBE.nav.irAba("config");
}
assert.deepStrictEqual(ativos,{takes:0,livre:0,produzir:0,config:1,estacao:0},
  "somente a ultima view pode conservar assinante");
VIBE.nav.irAba("takes");
assert.deepStrictEqual(ativos,{takes:1,livre:0,produzir:0,config:0,estacao:0},
  "sair da ultima view precisa desmontar o assinante dela (config zerou)");
assert.deepStrictEqual(renders,{takes:22,livre:20,produzir:20,config:20});
'''
    proc = subprocess.run(
        ["node", "-e", harness, str(NAV_JS)],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, proc.stderr or proc.stdout


def test_som_entrega_disposer_e_nao_acumula_assinantes():
    harness = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
function el(tag){let html="";const n={tagName:tag,children:[],parentNode:null,style:{},
  textContent:"",className:"",appendChild:function(c){c.parentNode=n;n.children.push(c);return c;},
  addEventListener:function(){},setAttribute:function(){}};
  Object.defineProperty(n,"innerHTML",{get:function(){return html;},set:function(v){html=v;n.children=[];}});
  return n;}
let ativos=0,motores=0;
const VIBE={som:{assinar:function(){ativos++;let viva=true;return function(){
  if(viva){viva=false;ativos--;}
};}},estacoes:{montar:function(){motores++;let vivo=true;return function(){
  if(vivo){vivo=false;motores--;}
};}}};
const sandbox={window:{VIBE:VIBE},document:{createElement:el},console:console,
  Number:Number,String:String,Math:Math,Array:Array,Object:Object,Error:Error,isFinite:isFinite};
vm.createContext(sandbox);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox,
  {filename:process.argv[1]});
let dispose=null;
for(let i=0;i<20;i++){
  if(dispose){dispose();}
  dispose=VIBE.somUI.render(el("div"));
  assert.strictEqual(typeof dispose,"function");
  assert.strictEqual(ativos,1);assert.strictEqual(motores,1);
}
dispose();assert.strictEqual(ativos,0);assert.strictEqual(motores,0);
'''
    proc = subprocess.run(
        ["node", "-e", harness, str(SOM_UI_JS)],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, proc.stderr or proc.stdout


def test_views_reais_expoem_desmontagem_e_assinaturas_globais_nao_duplicam():
    takes = (V4 / "takes.js").read_text(encoding="utf-8")
    livre = (V4 / "livre.js").read_text(encoding="utf-8")
    ajustes = (V4 / "ajustes.js").read_text(encoding="utf-8")
    fila_ui = (V4 / "fila-ui.js").read_text(encoding="utf-8")
    fluxo = (V4 / "fluxo.js").read_text(encoding="utf-8")

    assert "V._lifecycle === ciclo" in takes
    assert takes.count('VIBE.eventos.assinar("decupagemAtualizada"') == 1
    assert livre.count('VIBE.eventos.assinar("decupagemAtualizada"') == 1
    assert "_livreAtual.lifecycle === ciclo" in livre
    assert "poolHost._desmontarLivre()" in livre
    assert "if (!vivo) { return; }" in livre
    assert "_calViva.host.isConnected" in ajustes
    assert "_calViva = null;" in ajustes
    assert "if (host) { return host; }" in fila_ui
    assert "if (_filaPesadosLigada || !fila || !fila.assinar)" in fluxo
    assert "mont.lifecycle === ciclo" in fluxo
