# -*- coding: utf-8 -*-
"""Guarda de dono na escrita do snapshot da aba Takes (regra de ouro 24/jul).

Um render de OUTRO projeto (aba re-montada / leitura atrasada) não pode gravar o
snapshot por cima do estado do render atual. Executa os módulos reais no node.
"""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
PONTE_JS = V4 / "ponte.js"
LIVRE_JS = V4 / "livre.js"
TAKES_JS = V4 / "takes.js"
UI_JS = V4 / "ui.js"

HARNESS = r"""
const assert = require("assert");
const fsReal = require("fs");
const vm = require("vm");
const pontePath = process.argv[1];
const livrePath = process.argv[2];
const takesPath = process.argv[3];
const uiPath = process.argv[4];

function norm(p) { return String(p).replace(/\\/g,"/").replace(/\/+$/,"").toLowerCase(); }
const files = {};
const fakeFs = {
  mkdirSync:function(){}, existsSync:function(){return false;},
  readFileSync:function(p){throw new Error("ENOENT "+p);},
  writeFileSync:function(){}, copyFileSync:function(){}, renameSync:function(){},
  unlinkSync:function(){}, rmSync:function(){}, readdirSync:function(){return [];},
  statSync:function(){return {isDirectory:function(){return false;},mtime:new Date(),size:1};}
};
function join(){return Array.prototype.slice.call(arguments).join("/").replace(/\\/g,"/").replace(/([^:])\/{2,}/g,"$1/");}
const lsStore = {};
const localStorage = {getItem:function(k){return lsStore[k]||null;},setItem:function(k,v){lsStore[k]=String(v);},
  removeItem:function(k){delete lsStore[k];},key:function(i){return Object.keys(lsStore)[i]||null;},
  get length(){return Object.keys(lsStore).length;}};
let projAtual = "proj-A";
const patches = [];
const VIBE = {
  env:{fs:fakeFs,path:{},isCEP:true,isMac:false,cep:{evalScript:function(s,cb){cb("__lixo__");}},
    join:join,dirname:function(p){return String(p).replace(/\\/g,"/").replace(/\/[^\/]+$/,"");}},
  config:{TMP:"C:/tmp",JSX:"C:/jsx",BRAIN:"C:/brain",VENV_PY:"python",PY_MAIN:"py",PY_MAIN_ARGS:["-3.12"]},
  estado:{dados:function(){return {};},patch:function(p){patches.push(JSON.parse(JSON.stringify(p)));return p;},
    set:function(){},acao:function(){},definirProjeto:function(){},
    projetoAtual:function(){return projAtual;}},
  ui:{toast:function(){}},icons:{},tools:{}
};
const window = {VIBE:VIBE,localStorage:localStorage,
  cep_node:{require:function(){return {execFileSync:function(){return "python\n";},spawn:function(){throw new Error("sem spawn");},exec:function(){},execSync:function(){return "";}};}},
  addEventListener:function(){},confirm:function(){return true;}};
window.window = window;
globalThis.window = window;
globalThis.localStorage = localStorage;

function elemento(tag) {
  const e = {tagName:String(tag).toUpperCase(),children:[],className:"",textContent:"",listeners:{},style:{},
    appendChild:function(f){this.children.push(f);f.parentNode=this;return f;},
    addEventListener:function(n,fn){this.listeners[n]=fn;},
    setAttribute:function(){},removeAttribute:function(){},
    classList:{add:function(){},remove:function(){},toggle:function(){}},querySelector:function(){return null;}};
  Object.defineProperty(e,"innerHTML",{get:function(){return this._html||"";},set:function(v){this._html=String(v);}});
  return e;
}
globalThis.document = {createElement:elemento,getElementById:function(){return null;},
  head:elemento("head"),body:elemento("body")};

vm.runInThisContext(fsReal.readFileSync(pontePath,"utf8"),{filename:pontePath});
vm.runInThisContext(fsReal.readFileSync(livrePath,"utf8"),{filename:livrePath});
vm.runInThisContext(fsReal.readFileSync(takesPath,"utf8"),{filename:takesPath});
VIBE.icons = {el:function(){return elemento("svg");},svg:function(){return "<svg></svg>";}};
vm.runInThisContext(fsReal.readFileSync(uiPath,"utf8"),{filename:uiPath});

const salvar = VIBE.takesEstadoUI.salvarSnapshot;
assert.strictEqual(typeof salvar, "function", "salvarSnapshot precisa ser exposto p/ contrato");
patches.length = 0;
salvar({ filtros: { pilha: ["ouro"] }, _estProjetoId: "proj-B" });
assert.strictEqual(patches.length, 0, "render de outro projeto gravou snapshot");
salvar({ filtros: { pilha: ["ouro"] }, _estProjetoId: "proj-A" });
assert.strictEqual(patches.length, 1, "dono legítimo deixou de gravar");

// Substituição atômica (fóssil 24/jul): com substituirNavTakes disponível o
// snapshot NUNCA vai por patch/merge — eixo desativado (chave ausente) tem
// que apagar o valor antigo, e o mesclar preservava.
const subs = [];
VIBE.estado.substituirNavTakes = function (s) { subs.push(JSON.parse(JSON.stringify(s))); };
patches.length = 0;
salvar({ filtros: { pilha: ["ouro"] }, _estProjetoId: "proj-B" });
assert.strictEqual(subs.length + patches.length, 0, "render de outro projeto gravou (substituição)");
salvar({ filtros: { pilha: ["ouro"] }, _estProjetoId: "proj-A" });
assert.strictEqual(subs.length, 1, "dono legítimo não usou a substituição atômica");
assert.strictEqual(patches.length, 0, "snapshot foi por patch/merge mesmo com substituirNavTakes disponível");
console.log("OK");
"""


def test_snapshot_guarda_dono():
    r = subprocess.run(
        ["node", "-e", HARNESS, str(PONTE_JS), str(LIVRE_JS), str(TAKES_JS), str(UI_JS)],
        cwd=RAIZ, check=False, capture_output=True, text=True,
    )
    assert r.returncode == 0, r.stdout + r.stderr
    assert "OK" in r.stdout
