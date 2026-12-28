# -*- coding: utf-8 -*-
"""Contrato comportamental dos eventos, executando os módulos reais do painel.

O disco é um dicionário em memória. Nenhum caminho do projeto do editor é lido ou
gravado. As provas de UI são ampliadas neste mesmo arquivo nas tarefas seguintes.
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
function guardar(p, dado) { files[norm(p)] = typeof dado === "string" ? dado : JSON.stringify(dado); }
const fakeFs = {
  mkdirSync:function(){},
  existsSync:function(p){return Object.prototype.hasOwnProperty.call(files,norm(p));},
  readFileSync:function(p){var k=norm(p);if(!Object.prototype.hasOwnProperty.call(files,k)){throw new Error("ENOENT "+p);}return files[k];},
  writeFileSync:function(p,d){files[norm(p)]=String(d);},
  copyFileSync:function(){},renameSync:function(){},unlinkSync:function(){},rmSync:function(){},
  readdirSync:function(){return [];},
  statSync:function(){return {isDirectory:function(){return false;},mtime:new Date(),size:1};}
};
function join(){return Array.prototype.slice.call(arguments).join("/").replace(/\\/g,"/").replace(/([^:])\/{2,}/g,"$1/");}
const lsStore = {};
const localStorage = {getItem:function(k){return lsStore[k]||null;},setItem:function(k,v){lsStore[k]=String(v);},
  removeItem:function(k){delete lsStore[k];},key:function(i){return Object.keys(lsStore)[i]||null;},
  get length(){return Object.keys(lsStore).length;}};
const patches = [];
const VIBE = {
  env:{fs:fakeFs,path:{},isCEP:true,isMac:false,cep:{evalScript:function(s,cb){cb("__lixo__");}},
    join:join,dirname:function(p){return String(p).replace(/\\/g,"/").replace(/\/[^\/]+$/,"");}},
  config:{TMP:"C:/tmp",JSX:"C:/jsx",BRAIN:"C:/brain",VENV_PY:"python",PY_MAIN:"py",PY_MAIN_ARGS:["-3.12"]},
  estado:{dados:function(){return {};},patch:function(){},set:function(){},acao:function(){},definirProjeto:function(){}},
  ui:{toast:function(){}},icons:{},tools:{}
};
const window = {VIBE:VIBE,localStorage:localStorage,
  cep_node:{require:function(){return {execFileSync:function(){return "python\n";},spawn:function(){throw new Error("sem spawn");},exec:function(){},execSync:function(){return "";}};}},
  addEventListener:function(){},confirm:function(){return true;}};
window.window = window;
globalThis.window = window;
globalThis.localStorage = localStorage;
vm.runInThisContext(fsReal.readFileSync(pontePath,"utf8"),{filename:pontePath});
const ponte = VIBE.ponte;
const salvarReal = ponte.salvarMemoria;
ponte.salvarMemoria = function(p){patches.push(JSON.parse(JSON.stringify(p)));return p;};

const pasta = "C:/work";
const malicioso = "<img src=x onerror=SOL_XSS>";
guardar("C:/eventos/outro.json",{acervo_nome:malicioso,sequencia:{fps:59.94},
  originais:{C0001:"F:/outro/C0001.MP4"},takes:[{src:"C0001",in:1.001,out:2,pilha:"ouro"}],lixo:[]});
guardar("C:/eventos/ativo.json",{acervo_nome:"Ativo",sequencia:{fps:59.94},
  originais:{C0001:"G:/ativo/C0001.MP4"},takes:[
    {src:"C0001",in:1.001,out:2,pilha:"ouro"},
    {src:"C0001",in:1.04,out:2.2,pilha:"variacao"}
  ],lixo:[]});
guardar("C:/work/vazio.json",{acervo_nome:"Vazio",sequencia:{fps:30},takes:[],lixo:[]});
guardar("C:/work/selecao.json",{acervo_nome:"Seleção criada",sequencia:{fps:30},takes:[],lixo:[]});
guardar("C:/work/invalido.json","null");
guardar("C:/work/fala.json",{takes:[{src:"FALA",in:0,out:1,pilha:"ouro"}],lixo:[]});
const mem = {decupagens:{movimento:"C:/EVENTOS/ATIVO.json",fala:"fala.json"},acervos:{},eventos_marcados:[]};
mem.acervos[malicioso] = "C:/eventos/outro.json"; // ativo propositalmente não é o primeiro
mem.acervos.Ativo = "C:/eventos/ativo.json";
mem.acervos.Vazio = "vazio.json";
mem.acervos["Seleção criada"] = "selecao.json";
mem.acervos.Ausente = "ausente.json";
mem.acervos.Ilegivel = "invalido.json";
mem.eventos_marcados = [malicioso,"Ativo","Vazio","Ausente","Ilegivel"];

const resolucao = ponte.eventosSelecionados(mem,pasta);
assert.strictEqual(resolucao.selecionados.length,5);
assert.strictEqual(resolucao.ativo.nome,"Ativo");
assert.strictEqual(resolucao.todos.filter(function(d){return d.nome==="Seleção criada";})[0].ativo,false,
  "acervo registrado sem ativar aparece, mas não troca o ativo");
assert.notStrictEqual(resolucao.selecionados[0],resolucao.ativo);
const estados = {};
resolucao.selecionados.forEach(function(d){estados[d.nome]=d.status;});
assert.strictEqual(estados[malicioso],"ok");
assert.strictEqual(estados.Ativo,"ok");
assert.strictEqual(estados.Vazio,"vazio");
assert.strictEqual(estados.Ausente,"ausente");
assert.strictEqual(estados.Ilegivel,"ilegivel");
assert.strictEqual(patches.length,0,"resolver eventos é leitura e não migra estado no disco");

const semMarcados = ponte.eventosSelecionados({
  decupagens:{movimento:"C:/EVENTOS/ATIVO.json"},
  acervos:{Ativo:"C:/eventos/ativo.json","Seleção criada":"selecao.json"},
  eventos_marcados:[]
},pasta);
assert.deepStrictEqual(semMarcados.selecionados.map(function(d){return d.nome;}),["Ativo"],
  "sem evento marcado, o fallback continua no acervo ativo anterior");

vm.runInThisContext(fsReal.readFileSync(livrePath,"utf8"),{filename:livrePath});
const multi = VIBE.expandirRefsPorEvento([
  {evento:malicioso,src:"C0001",in:1.001},
  {evento:"Ativo",src:"C0001",in:1.001}
],mem,pasta);
assert.deepStrictEqual(multi.clips.map(function(c){return c.orig;}),[
  "F:/outro/C0001.MP4","G:/ativo/C0001.MP4"
]);
const orfa = VIBE.expandirRefsPorEvento([{evento:"Sumiu",src:"C0001",in:1.001}],mem,pasta);
assert.deepStrictEqual(orfa.clips,[]);
assert.strictEqual(orfa.sumiram,1);
assert.strictEqual(patches.length,0,"expandir refs antigas também não pode gravar migração ao abrir");
assert.strictEqual(multi.refsMigradas.length,2,"refs v1 devem ser promovidas só em memória");
assert.strictEqual(multi.refsMigradas[0].v,2);
assert.strictEqual(multi.refsMigradas[0].orig,"F:/outro/C0001.MP4");
const ativoDesc = resolucao.ativo;
const porFrame = VIBE.expandirRefsPorEvento([{
  v:2,eventoId:ativoDesc.id,orig:"G:/ativo/C0001.MP4",inFrame:62,src:"C0001"
}],mem,pasta);
assert.strictEqual(porFrame.clips.length,1);
assert.strictEqual(porFrame.clips[0].in,1.04,"identidade em frame elimina colisão de 0,1s");
const orfaV2 = VIBE.expandirRefsPorEvento([{
  v:2,eventoId:"c:/evento-que-sumiu.json",orig:"Z:/C0001.MP4",inFrame:60,src:"C0001"
}],mem,pasta);
assert.deepStrictEqual(orfaV2.clips,[]);
assert.strictEqual(orfaV2.sumiram,1);
assert.strictEqual(orfaV2.refsOrfas.length,1,"ref órfã fica disponível para aviso, não é apagada");
assert.strictEqual(patches.length,0,"migração v1 e órfãs nunca escrevem ao abrir");

vm.runInThisContext(fsReal.readFileSync(takesPath,"utf8"),{filename:takesPath});
assert.strictEqual(typeof VIBE.refTakeV2,"function");
assert.deepStrictEqual(VIBE.refTakeV2({
  eventoId:ativoDesc.id,origAbs:"G:/ativo/C0001.MP4",src:"C0001",in:1.04,eventoFps:59.94
}),{v:2,eventoId:ativoDesc.id,orig:"G:/ativo/C0001.MP4",inFrame:62,src:"C0001"});
assert.strictEqual(typeof VIBE.ordemEventosMarcados,"function");
assert.deepStrictEqual(VIBE.ordemEventosMarcados(["Zeta","Alfa"],"Meio",true),
  ["Zeta","Alfa","Meio"],"evento novo entra no fim, sem ordenacao alfabetica incidental");
assert.deepStrictEqual(VIBE.ordemEventosMarcados(["Zeta","Alfa","Meio"],"Alfa",false),
  ["Zeta","Meio"]);
assert.strictEqual(typeof VIBE.eventosSecoes,"function","takes.js deve expor o mesmo modelo usado pela grade");
const secoes = VIBE.eventosSecoes(resolucao.selecionados,[
  {evento:malicioso,origem:"movimento",src:"C0001"},
  {evento:"Ativo",origem:"movimento",src:"C0001"},
  {evento:null,origem:"fala",src:"FALA"}
]);
assert.strictEqual(secoes.length,6,"cinco eventos selecionados mais a fala do projeto ativo");
assert.deepStrictEqual(secoes.slice(0,5).map(function(s){return s.status;}),
  ["ok","ok","vazio","ausente","ilegivel"]);
assert.strictEqual(secoes[0].nome,malicioso);
assert.strictEqual(secoes[5].nome,"Fala");
const quatroEstados = VIBE.eventosSecoes([
  resolucao.selecionados[0],resolucao.selecionados[2],
  resolucao.selecionados[3],resolucao.selecionados[4]
],[{evento:malicioso,origem:"movimento",src:"C0001"}]);
assert.strictEqual(quatroEstados.length,4);
assert.deepStrictEqual(quatroEstados.map(function(s){return s.status;}),["ok","vazio","ausente","ilegivel"]);
assert.strictEqual(typeof VIBE.takesDoEventoAtivo,"function");
const soAtivo = VIBE.takesDoEventoAtivo([
  {origem:"movimento",eventoManifesto:"C:/eventos/outro.json"},
  {origem:"movimento",eventoManifesto:"C:/eventos/ativo.json"},
  {origem:"fala",eventoManifesto:null}
],"C:/eventos/ativo.json");
assert.strictEqual(soAtivo.length,1,"Reorganizar deve contar somente o evento ativo");

let htmlAtivo = false;
function elemento(tag) {
  const e = {tagName:String(tag).toUpperCase(),children:[],className:"",textContent:"",listeners:{},style:{},
    appendChild:function(f){this.children.push(f);f.parentNode=this;return f;},
    addEventListener:function(n,fn){this.listeners[n]=fn;},
    classList:{add:function(){},remove:function(){},toggle:function(){}},querySelector:function(){return null;}};
  Object.defineProperty(e,"innerHTML",{get:function(){return this._html||"";},set:function(v){
    this._html=String(v);if(/onerror\s*=/.test(this._html)){htmlAtivo=true;}
  }});
  return e;
}
globalThis.document = {createElement:elemento,getElementById:function(){return null;},body:elemento("body")};
VIBE.icons = {el:function(){return elemento("svg");},svg:function(){return "<svg></svg>";}};
vm.runInThisContext(fsReal.readFileSync(uiPath,"utf8"),{filename:uiPath});
const chipSeguro = VIBE.ui.chip(malicioso,2,false,{texto:true});
assert.strictEqual(htmlAtivo,false,"nome de pool não pode entrar em innerHTML");
assert.ok(chipSeguro.children.some(function(c){return c.textContent===malicioso;}));
VIBE.estado = {dados:function(){return {pool:{nome:malicioso,count:2},grade:{bpm:120},ultimaAcao:"pronto"};},
  assinar:function(){},dispensarFalha:function(){}};
htmlAtivo = false;
const barra = VIBE.ui.statusBar().el;
function textos(no){return [no.textContent||""].concat((no.children||[]).map(textos)).join(" ");}
assert.strictEqual(htmlAtivo,false,"statusbar não pode montar nome de pool como HTML");
assert.ok(textos(barra).indexOf(malicioso)>=0);
ponte.salvarMemoria = salvarReal;
"""


def test_runtime_resolve_eventos_e_expande_pool_sem_tocar_disco_real():
    r = subprocess.run(
        ["node", "-e", HARNESS, str(PONTE_JS), str(LIVRE_JS), str(TAKES_JS), str(UI_JS)],
        cwd=RAIZ,
        check=False,
        capture_output=True,
        text=True,
    )
    assert r.returncode == 0, r.stdout + r.stderr


def test_pool_resolvida_vazia_permanece_vazia_no_python():
    from brain.editar import livre

    ativo = {
        "takes": [{"src": "C0001", "in": 1.0, "out": 2.0, "pilha": "ouro"}],
        "originais": {"C0001": "F:/ativo/C0001.MP4"},
    }
    assert livre.pool_de_job({"pool": {"tipo": "refs", "clips": []}}, ativo) == []
