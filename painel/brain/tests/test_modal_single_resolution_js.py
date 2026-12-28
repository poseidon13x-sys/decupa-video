"""CPA-013: cada modal toma uma unica decisao, inclusive por Escape e extras."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
UI_JS = ROOT / "extension-vibe" / "js" / "v4" / "ui.js"
LIVRE_JS = ROOT / "extension-vibe" / "js" / "v4" / "livre.js"


def test_modal_arbitra_ok_cancelar_x_fundo_escape_e_botoes_extras_uma_vez():
    harness = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
function classes(no){return String(no.className||"").split(/\s+/).filter(Boolean);}
function No(tag){this.tagName=String(tag||"div").toUpperCase();this.className="";this.children=[];
  this.parentNode=null;this.listeners={};this.attributes={};this.style={};this.textContent="";this.innerHTML="";
  const self=this;this.classList={add:function(n){if(classes(self).indexOf(n)<0)self.className+=" "+n;},
    remove:function(n){self.className=classes(self).filter(x=>x!==n).join(" ");},toggle:function(){}};}
No.prototype.appendChild=function(c){this.children.push(c);c.parentNode=this;return c;};
No.prototype.removeChild=function(c){const i=this.children.indexOf(c);if(i>=0)this.children.splice(i,1);c.parentNode=null;return c;};
No.prototype.addEventListener=function(n,fn){(this.listeners[n]=this.listeners[n]||[]).push(fn);};
No.prototype.removeEventListener=function(n,fn){this.listeners[n]=(this.listeners[n]||[]).filter(x=>x!==fn);};
No.prototype.disparar=function(n,ev){ev=ev||{};if(!ev.target)ev.target=this;
  if(!ev.preventDefault)ev.preventDefault=function(){};if(!ev.stopPropagation)ev.stopPropagation=function(){};
  (this.listeners[n]||[]).slice().forEach(fn=>fn(ev));};
No.prototype.setAttribute=function(n,v){this.attributes[n]=String(v);};
function achar(raiz,classe){let out=null;(function andar(no){if(out)return;if(classes(no).indexOf(classe)>=0){out=no;return;}
  no.children.forEach(andar);})(raiz);return out;}
function botoes(raiz){const out=[];(function andar(no){if(no.tagName==="BUTTON")out.push(no);no.children.forEach(andar);})(raiz);return out;}
const body=new No("body"),head=new No("head"),docListeners={};
const document={body:body,head:head,createElement:t=>new No(t),getElementById:()=>null,
  addEventListener:function(n,fn){(docListeners[n]=docListeners[n]||[]).push(fn);},
  removeEventListener:function(n,fn){docListeners[n]=(docListeners[n]||[]).filter(x=>x!==fn);},
  disparar:function(n,ev){(docListeners[n]||[]).slice().forEach(fn=>fn(ev));}};
const VIBE={icons:{svg:()=>"<svg></svg>"},estado:{dados:()=>({}),falhar:()=>{},assinar:()=>{}},env:{}};
const sandbox={window:{VIBE:VIBE,document:document},document:document,console:console,Promise:Promise,
  JSON:JSON,Object:Object,Array:Array,Number:Number,String:String,Error:Error,Math:Math,Date:Date,
  RegExp:RegExp,isFinite:isFinite,setTimeout:()=>0,clearTimeout:()=>{}};
sandbox.window.window=sandbox.window;vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox,{filename:process.argv[1]});
const ui=VIBE.ui;

function novo(log){return ui.modal({titulo:"Confirmar",ok:"OK",cancelar:"Cancelar",
  aoOk:()=>log.push("ok"),aoCancelar:()=>log.push("cancelar"),aoFecharSemEscolha:()=>log.push("sem")});}
let log=[],m=novo(log),x=achar(m.el,"modal-x"),bs=botoes(m.el),ok=bs[bs.length-1];
ok.disparar("click");ok.disparar("click");x.disparar("click");m.el.disparar("click",{target:m.el});
assert.deepStrictEqual(log,["ok"],"OK e eventos atrasados precisam produzir uma decisao");
assert.strictEqual(m.el.parentNode,null);

log=[];m=novo(log);bs=botoes(m.el);const cancelar=bs[bs.length-2];
cancelar.disparar("click");cancelar.disparar("click");
assert.deepStrictEqual(log,["cancelar"],"Cancelar nao pode repetir callback");

log=[];m=novo(log);x=achar(m.el,"modal-x");x.disparar("click");x.disparar("click");
assert.deepStrictEqual(log,["sem"],"X representa sem escolha uma vez");

log=[];m=novo(log);m.el.disparar("click",{target:m.el});m.el.disparar("click",{target:m.el});
assert.deepStrictEqual(log,["sem"],"fundo representa sem escolha uma vez");

log=[];m=novo(log);document.disparar("keydown",{key:"Escape",preventDefault:()=>{},stopPropagation:()=>{}});
document.disparar("keydown",{key:"Escape",preventDefault:()=>{},stopPropagation:()=>{}});
assert.deepStrictEqual(log,["sem"],"Escape precisa obedecer ao mesmo contrato de X/fundo");

log=[];m=novo(log);let extras=0;
assert.strictEqual(typeof m.escolher,"function","botao extra precisa usar o arbitro do modal");
assert.strictEqual(m.escolher(function(){extras+=1;}),true);
assert.strictEqual(m.escolher(function(){extras+=1;}),false);
assert.strictEqual(extras,1,"botao extra nao pode decidir duas vezes");
assert.deepStrictEqual(log,[]);

log=[];m=novo(log);assert.strictEqual(m.fechar(),true);assert.strictEqual(m.fechar(),false);
assert.deepStrictEqual(log,[],"fechamento programatico nao inventa escolha");

const logBase=[],logTopo=[],base=novo(logBase),topo=novo(logTopo);
document.disparar("keydown",{key:"Escape",preventDefault:()=>{},stopPropagation:()=>{}});
assert.deepStrictEqual(logTopo,["sem"],"Escape fecha o modal que esta por cima");
assert.deepStrictEqual(logBase,[],"Escape nao pode atravessar e fechar dois modais");
assert.ok(base.el.parentNode,"o modal de baixo continua aberto");
document.disparar("keydown",{key:"Escape",preventDefault:()=>{},stopPropagation:()=>{}});
assert.deepStrictEqual(logBase,["sem"]);

let valido=false,decisoes=0;
m=ui.modal({titulo:"Nome",ok:"Salvar",cancelar:"Cancelar",
  validarOk:()=>valido,aoOk:()=>{decisoes+=1;}});
bs=botoes(m.el);ok=bs[bs.length-1];
ok.disparar("click");
assert.strictEqual(decisoes,0,"entrada invalida nao pode executar a acao");
assert.ok(m.el.parentNode,"entrada invalida precisa manter o mesmo modal aberto");
valido=true;ok.disparar("click");ok.disparar("click");
assert.strictEqual(decisoes,1,"a mesma janela decide uma vez quando a entrada fica valida");
assert.strictEqual(m.el.parentNode,null);
'''
    proc = subprocess.run(
        ["node", "-e", harness, str(UI_JS)],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, proc.stderr or proc.stdout


def test_pool_le_campos_pelo_modal_mesmo_depois_de_removido_do_documento():
    fonte = LIVRE_JS.read_text(encoding="utf-8")
    assert 'm.el.querySelector("#lv-nome-pool")' in fonte
    assert 'm.el.querySelector("#lv-ren-pool")' in fonte
    assert 'document.getElementById("lv-nome-pool")' not in fonte
    assert 'document.getElementById("lv-ren-pool")' not in fonte
