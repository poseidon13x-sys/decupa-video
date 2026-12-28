"""F13b: ProjectStore, ponte automática e linguagem da UI do calibrador."""
import re
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
STORE = V4 / "project-store.js"
CALIBRADOR = V4 / "calibrador-decupagem.js"
TAKES = V4 / "takes.js"
AJUSTES = V4 / "ajustes.js"
INDEX = RAIZ / "extension-vibe" / "index4.html"


STORE_HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const storePath = process.argv[1];
function copy(v){return JSON.parse(JSON.stringify(v));}
function merge(a,p){Object.keys(p||{}).forEach(function(k){
  if(p[k]&&typeof p[k]==="object"&&!Array.isArray(p[k])&&a[k]&&typeof a[k]==="object"&&!Array.isArray(a[k])) merge(a[k],p[k]);
  else a[k]=copy(p[k]);
});return a;}
let memoria={identidade:{id:"PROJETO-A"}}, gravacoes=0;
const ponte={lerMemoria:function(){return copy(memoria);},salvarMemoria:function(p){gravacoes++;memoria=merge(copy(memoria),p);return copy(memoria);},
  transacionarMemoria:function(fn){return this.salvarMemoria(fn(copy(memoria)));}};
const window={VIBE:{ponte:ponte}};window.window=window;
const ctx={window:window,console:console,JSON:JSON,Object:Object,Array:Array,Number:Number,String:String,Math:Math,Date:Date,Error:Error,isFinite:isFinite};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(storePath,"utf8"),ctx,{filename:storePath});
const store=window.VIBE.projectStore;
let projeto=store.lerProjeto();
assert.strictEqual(gravacoes,0,"leitura não pode gravar");
assert.deepStrictEqual(JSON.parse(JSON.stringify(projeto.decupagemProfiles)),{byId:{},activeId:null});
const perfil={schema:1,id:"perfil-projeto-a",projeto_id:"PROJETO-A",revisao:1,preset_base:"bruto",deltas:{pause_min:.65},avaliacao:{antes:{},depois:{},comparacao:{}}};
projeto=store.salvarPerfilDecupagem(perfil);
assert.strictEqual(projeto.decupagemProfiles.activeId,perfil.id);
assert.strictEqual(store.perfilDecupagemAtivo().revisao,1);
assert.strictEqual(store.proximaRevisaoPerfilDecupagem(perfil.id),2);
projeto=store.voltarPerfilDecupagemAoPadrao();
assert.strictEqual(projeto.decupagemProfiles.activeId,null);
assert.strictEqual(projeto.decupagemProfiles.byId[perfil.id].revisao,1,"voltar preserva histórico");
assert.strictEqual(store.proximaRevisaoPerfilDecupagem(perfil.id),2);
assert.throws(function(){store.salvarPerfilDecupagem(Object.assign({},perfil,{projeto_id:"OUTRO"}));},/outro projeto/i);
"""


CALIBRADOR_HARNESS = r"""
const assert=require("assert"),realFs=require("fs"),vm=require("vm");
const moduloPath=process.argv[1];
const perfil={schema:1,id:"perfil-projeto-a",projeto_id:"PROJETO-A",revisao:2,preset_base:"bruto",deltas:{pause_min:.65}};
const arquivos={"C:/tmp/manifest.json":JSON.stringify({projeto_id:"PROJETO-A"})};
let chamada=null,apagado=null,gravado=null;
const fakeFs={readFileSync:function(p){if(!arquivos[p])throw new Error("ausente");return arquivos[p];},unlinkSync:function(p){apagado=p;}};
const original=function(script,args){chamada={script:script,args:args.slice()};return Promise.resolve({resumo:{ok:true}});};
const VIBE={env:{isCEP:true,fs:fakeFs},config:{BRAIN:"C:/brain"},ui:{},estado:{},
  projectStore:{perfilDecupagemAtivo:function(){return perfil;}},
  ponte:{gravarTmp:function(nome,conteudo){gravado={nome:nome,conteudo:conteudo};return "C:/tmp/perfil.json";},rodarPython:original}};
const window={VIBE:VIBE};window.window=window;
const ctx={window:window,console:console,JSON:JSON,Object:Object,Array:Array,Number:Number,String:String,Math:Math,Date:Date,Error:Error,Promise:Promise,isFinite:isFinite,setTimeout:setTimeout,clearTimeout:clearTimeout};
vm.createContext(ctx);vm.runInContext(realFs.readFileSync(moduloPath,"utf8"),ctx,{filename:moduloPath});
const api=window.VIBE.calibradorDecupagem;
const takes=[
 {eventoId:"E1",src:"C001",eventoManifesto:"C:/evento/a.json",in:0,out:2,origAbs:"F:/A.mov",eventoFps:24},
 {eventoId:"E1",src:"C001",eventoManifesto:"C:/evento/a.json",in:3,out:5,origAbs:"F:/A.mov",eventoFps:24},
 {eventoId:"E2",src:"C001",eventoManifesto:"C:/evento/b.json",in:1,out:2,origAbs:"G:/A.mov",eventoFps:30}
];
const amostras=api.montarAmostras(takes,[{in:0.1,out:1.9},{in:3.2,out:4.8},{in:1,out:2}]);
assert.strictEqual(amostras.length,2,"mesmo id em manifestos diferentes não pode colidir");
assert.strictEqual(amostras[0].takes_editor.length,2);
assert.strictEqual(amostras[0].cache_id,"C001");
assert.notStrictEqual(amostras[0].fonte_id,amostras[1].fonte_id);
const linhas=api.metricasLeigas({takes_editor:3,casados:2,iou_medio:.82,merges:1,extras:0,perdidos:1,delta_in_medio_s:.1,delta_out_medio_s:-.2});
const rotulos=linhas.map(function(x){return x.rotulo;}).join("|");
assert.ok(rotulos.indexOf("cortes iguais aos seus")>=0);
assert.ok(rotulos.indexOf("encaixe médio dos in/out")>=0);
assert.ok(rotulos.indexOf("juntou takes que você separou")>=0);
assert.ok(rotulos.indexOf("criou takes que você não marcou")>=0);
assert.ok(rotulos.indexOf("perdeu takes que você marcou")>=0);
const resumo=api.resumoManifestos([{man:{perfil_decupagem:{aplicacoes:[
 {perfil_id:"perfil-projeto-a",revisao:2,fontes:["C001"]},{baseline:true,fontes:["C002"]}
]}}}]);
assert.ok(resumo.indexOf("perfil-projeto-a")>=0);
assert.ok(resumo.indexOf("revisão 2")>=0);
assert.ok(resumo.indexOf("padrão")>=0);

window.VIBE.ponte.rodarPython("C:/brain/decupar_pipeline.py",["C:/tmp/manifest.json","C:/trabalho"],function(){},{}).then(function(){
  assert.strictEqual(chamada.args.indexOf("--perfil-decupagem"),-1,
    "perfil antigo deve ser ignorado: a decupagem usa sempre o padrão");
  assert.strictEqual(gravado,null,"não deve criar arquivo temporário de perfil");
  assert.strictEqual(apagado,null,"sem perfil temporário não há o que apagar");
}).catch(function(e){console.error(e);process.exitCode=1;});
"""


def _node(script, *paths):
    subprocess.run(
        ["node", "-e", script, *map(str, paths)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
        timeout=30,
    )


def test_project_store_versiona_ativa_e_desativa_perfil_por_projeto():
    _node(STORE_HARNESS, STORE)


def test_modulo_agrupa_metricas_mas_ignora_perfil_na_proxima_decupagem():
    _node(CALIBRADOR_HARNESS, CALIBRADOR)


def test_takes_mantem_selecao_para_curadoria_sem_expor_calibrador():
    fonte = TAKES.read_text(encoding="utf-8")
    assert "resolverTakesSelecionados" in fonte
    assert "publicarSelecao" in fonte
    ajustes = AJUSTES.read_text(encoding="utf-8")
    assert "Calibragem padrão ativa" in ajustes
    assert "wrap.appendChild(calSecao())" not in ajustes


def test_modulo_carrega_antes_do_fluxo_e_continua_es5_estrito():
    html = INDEX.read_text(encoding="utf-8")
    assert html.index("project-store.js") < html.index("calibrador-decupagem.js")
    assert html.index("calibrador-decupagem.js") < html.index("fluxo.js")
    assert html.index("calibrador-decupagem.js") < html.index("takes.js")
    fonte = CALIBRADOR.read_text(encoding="utf-8")
    sem_comentarios = re.sub(r"/\*[\s\S]*?\*/|//[^\n]*", "", fonte)
    assert not re.search(r"=>|\b(?:const|let)\b|`", sem_comentarios)
    subprocess.run(["node", "--check", str(CALIBRADOR)], check=True,
                   capture_output=True, text=True, timeout=30)
