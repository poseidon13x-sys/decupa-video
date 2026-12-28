# -*- coding: utf-8 -*-
"""Z2: prévia 12-frames e mini-timeline visual no calibrador F13b."""
import os
import subprocess


RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
V4 = os.path.join(RAIZ, "extension-vibe", "js", "v4")
TAKES_JS = os.path.join(V4, "takes.js")
CALIBRADOR_JS = os.path.join(V4, "calibrador-decupagem.js")


FAKE_DOM = r"""
function FakeElement(tag){
  this.tagName=String(tag||"div").toUpperCase();this.children=[];this.parentNode=null;
  this.className="";this.textContent="";this.innerHTML="";this.value="";this.min="";
  this.max="";this.step="";this.type="";this.style={};this.attrs={};this.events={};
  this.clientWidth=240;this.clientHeight=135;this.isConnected=true;
}
FakeElement.prototype.appendChild=function(el){this.children.push(el);el.parentNode=this;return el;};
FakeElement.prototype.setAttribute=function(k,v){this.attrs[k]=String(v);};
FakeElement.prototype.getAttribute=function(k){return this.attrs[k]||null;};
FakeElement.prototype.addEventListener=function(k,fn){(this.events[k]||(this.events[k]=[])).push(fn);};
FakeElement.prototype.removeEventListener=function(k,fn){this.events[k]=(this.events[k]||[]).filter(function(x){return x!==fn;});};
FakeElement.prototype.dispatch=function(k,extra){
  const ev=Object.assign({target:this,currentTarget:this,clientX:0,pointerId:1,
    preventDefault:function(){},stopPropagation:function(){}},extra||{});
  (this.events[k]||[]).slice().forEach(function(fn){fn(ev);});
};
FakeElement.prototype.getBoundingClientRect=function(){return {left:0,top:0,width:200,height:36};};
FakeElement.prototype.setPointerCapture=function(){};
FakeElement.prototype.releasePointerCapture=function(){};
FakeElement.prototype.matches=function(sel){
  if(sel.charAt(0)===".")return (" "+this.className+" ").indexOf(" "+sel.slice(1)+" ")>=0;
  return this.tagName.toLowerCase()===sel.toLowerCase();
};
FakeElement.prototype.querySelectorAll=function(sel){
  let out=[];this.children.forEach(function(c){if(c.matches&&c.matches(sel))out.push(c);if(c.querySelectorAll)out=out.concat(c.querySelectorAll(sel));});return out;
};
FakeElement.prototype.querySelector=function(sel){return this.querySelectorAll(sel)[0]||null;};
const document={
  head:new FakeElement("head"),body:new FakeElement("body"),documentElement:new FakeElement("html"),
  createElement:function(tag){return new FakeElement(tag);},
  getElementById:function(){return null;},
  addEventListener:function(){},removeEventListener:function(){}
};
function h(tag,classe,valor){const el=document.createElement(tag);if(classe)el.className=classe;if(valor!=null)el.textContent=String(valor);return el;}
"""


PREVIA_HARNESS = FAKE_DOM + r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const takesPath=process.argv[1];
let tick=null,limpou=0;
function intervalo(fn){tick=fn;return 7;}
function limpa(id){if(id===7)limpou++;}
const VIBE={views:{},ui:{h:h},icons:{},config:{},env:{isCEP:false,fs:null},
  estado:{dados:function(){return {};},patch:function(){},acao:function(){}}};
const window={VIBE:VIBE};window.window=window;
const ctx={window:window,document:document,console:console,JSON:JSON,Object:Object,Array:Array,
  Number:Number,String:String,Math:Math,Date:Date,Promise:Promise,isFinite:isFinite,
  setTimeout:setTimeout,clearTimeout:clearTimeout,setInterval:intervalo,clearInterval:limpa};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(takesPath,"utf8"),ctx,{filename:takesPath});
const api=VIBE.takesPreviaUI;
assert.ok(api,"takes.js precisa compartilhar a prévia usada pelos cards");
const take={src:"C001",in:10,out:14,spriteAbs:"file:///C:/sprites/take.jpg",larguraMidia:1920,alturaMidia:1080};
const previa=api.criar(take);
assert.ok(previa.el.querySelector(".tk-preview-play"),"a prévia precisa de botão de reprodução");
assert.strictEqual(typeof previa.recalcular,"function","prévia precisa recalcular depois de entrar no modal");
assert.strictEqual(previa.film.style.backgroundSize,"400% 300%");
let fracoes=[];previa.quandoMudar(function(f){fracoes.push(f);});
previa.mostrarFracao(.5);
assert.strictEqual(fracoes[fracoes.length-1],.5);
assert.strictEqual(previa.film.style.backgroundPosition,"66.66666666666667% 50%");
previa.tocar();assert.ok(tick,"reprodução precisa avançar o sprite");tick();
assert.ok(fracoes[fracoes.length-1]>.5,"playback precisa avançar os quadros");
previa.destruir();assert.strictEqual(limpou,1,"timer precisa morrer ao fechar a prévia");
"""


CALIBRADOR_HARNESS = FAKE_DOM + r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const moduloPath=process.argv[1];
let takeRecebido=null,mostradas=[],aoFrame=null,destruidas=0,recalculadas=0,modal=null;
const previaApi={criar:function(take){
  takeRecebido=take;
  return {el:new FakeElement("div"),mostrarFracao:function(f){mostradas.push(f);if(aoFrame)aoFrame(f);},
    quandoMudar:function(fn){aoFrame=fn;},tocar:function(){},parar:function(){},
    recalcular:function(){recalculadas++;},destruir:function(){destruidas++;}};
}};
const VIBE={env:{isCEP:false,fs:null},config:{},estado:{acao:function(){}},ponte:{},
  takesPreviaUI:previaApi,ui:{toast:function(){},modal:function(opts){modal=opts;return {el:new FakeElement("div")};}}};
const window={VIBE:VIBE};window.window=window;
const ctx={window:window,document:document,console:console,JSON:JSON,Object:Object,Array:Array,
  Number:Number,String:String,Math:Math,Date:Date,Error:Error,Promise:Promise,isFinite:isFinite,
  setTimeout:setTimeout,clearTimeout:clearTimeout};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(moduloPath,"utf8"),ctx,{filename:moduloPath});
const api=VIBE.calibradorDecupagem;
assert.strictEqual(typeof api.criarEditor,"function","calibrador precisa expor seu editor visual testável");
const take={src:"C001",origAbs:"F:/C001.MOV",in:10,out:14,eventoFps:25,eventoManifesto:"C:/evento.json",eventoId:"E1"};
const editor=api.criarEditor(take,0,{in:10,out:14});
assert.strictEqual(takeRecebido,take,"calibrador precisa reusar a prévia da Takes");
assert.ok(editor.el.querySelector(".tk-cal-mini"),"cada take precisa de mini-timeline");
assert.strictEqual(editor.el.querySelector(".tk-cal-handle-in").tagName,"BUTTON");
assert.strictEqual(editor.el.querySelector(".tk-cal-handle-out").tagName,"BUTTON");
editor.timeline.scrub(.5);assert.strictEqual(mostradas[mostradas.length-1],.5);
editor.timeline.arrastar("in",.25);editor.timeline.arrastar("out",.75);
assert.deepStrictEqual(JSON.parse(JSON.stringify(editor.ler())),{in:11,out:13});
editor.inicio.campo.value="12";editor.inicio.campo.dispatch("input");
assert.strictEqual(editor.timeline.handleIn.style.left,"50%");
assert.strictEqual(mostradas[mostradas.length-1],.5,"digitar IN também precisa mostrar o quadro");
aoFrame(.8);assert.strictEqual(editor.timeline.cursor.style.left,"80%");
editor.destruir();assert.strictEqual(destruidas,1);

destruidas=0;api.abrir([take],{projetoId:"PROJETO-A",estaAtual:function(){return true;}});
assert.ok(modal&&modal.corpoEl,"modal precisa receber os editores visuais");
assert.strictEqual(recalculadas,1,"prévia precisa medir de novo já dentro do modal");
modal.aoCancelar();assert.strictEqual(destruidas,1,"fechar o modal precisa matar a prévia");
"""


def _node(script, *paths):
    return subprocess.run(
        ["node", "-e", script, *paths], cwd=RAIZ,
        capture_output=True, text=True, timeout=30,
    )


def test_previa_compartilhada_reproduz_os_12_quadros_e_mata_o_timer():
    r = _node(PREVIA_HARNESS, TAKES_JS)
    assert r.returncode == 0, r.stdout + r.stderr


def test_calibrador_reusa_previa_e_liga_scrub_alcas_e_campos_digitaveis():
    r = _node(CALIBRADOR_HARNESS, CALIBRADOR_JS)
    assert r.returncode == 0, r.stdout + r.stderr
