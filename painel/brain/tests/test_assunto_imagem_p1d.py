"""P1-D: acervo termina antes do unico commit editorial da timeline."""
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
LIVRE = ROOT / "extension-vibe" / "js" / "v4" / "livre.js"
LIVRE_JSX = ROOT / "jsx" / "livre.jsx"


def _node(script, source):
    return subprocess.run(["node", "-e", script, str(source)], cwd=ROOT,
                          capture_output=True, text=True, check=False)


def test_p1d_painel_acumula_take_e_so_despacha_uma_vez_depois_do_pipeline():
    """TAKE e progresso acumulam; o commit CEP so acontece depois do pipeline."""
    source = LIVRE.read_text(encoding="utf-8")
    action = source[source.index("VIBE.acoes.decuparsel = {"):source.index("// ------------------------------------------------ SPEED RAMP")]
    ao_take = action[action.index("function aoTake"):action.index("var mock")]
    assert "evalJsx" not in ao_take
    assert "livreDecupSelAplicar" not in ao_take
    assert "VIBE.decupSelCEP.commit" in action
    assert "VIBE.decupSelUXP" not in source
    assert "decupsel_commit" not in source
    assert "_rampVerificarHelperUXP" not in action
    assert "Criar acervo" in source
    assert "Criar e decupar no lugar" in source
    assert "ui.perguntarAcervoExistente" in source
    assert "function _dsPlanoAdicionarTake" in source

    harness = r'''
const assert = require("assert").strict, fs = require("fs"), vm = require("vm");
const VIBE = {acoes:{}, ponte:{}, estado:{dados:()=>({setup:{}})}};
const context = {window:{VIBE}, document:{getElementById:()=>null}, console, Promise, JSON,
  Object, Array, Number, String, Error, Math, Date, RegExp, isFinite, setTimeout:()=>0,
  clearTimeout:()=>{}, setInterval:()=>0, clearInterval:()=>{}, require:()=>({})};
vm.createContext(context); vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context);
const plano = [];
VIBE.decupSelPlanoAdicionarTake(plano, {fonteId:"a", in:2, out:4, pilha:"ouro"},
  [{fonteId:"a",orig:"F:/A.mov",srcIn:0,srcOut:8,t0:10,t1:18,track:1}]);
assert.equal(plano.length, 1); assert.equal(plano[0].timelineIn, 12); assert.equal(plano[0].timelineOut, 14);
assert.equal(plano[0].mediaInTicks, "508032000000"); assert.equal(plano[0].timelineOutTicks, "3556224000000");
console.log("PLANO_SEM_JSX");
'''
    completed = _node(harness, LIVRE)
    assert completed.returncode == 0, completed.stdout + completed.stderr


def test_p1d_plano_usa_ticks_exatos_da_captura_sem_number():
    harness = r'''
const assert = require("assert").strict, fs = require("fs"), vm = require("vm");
const VIBE = {acoes:{}, ponte:{}, estado:{dados:()=>({setup:{}})}};
const context = {window:{VIBE}, document:{getElementById:()=>null}, console, Promise, JSON,
  Object, Array, Number, String, Error, Math, Date, RegExp, isFinite, setTimeout:()=>0,
  clearTimeout:()=>{}, setInterval:()=>0, clearInterval:()=>{}, require:()=>({})};
vm.createContext(context); vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context);
const plano = [];
VIBE.decupSelPlanoAdicionarTake(plano, {
  fonteId:"a", in:1001, out:1002, mediaInTicks:"254270016000000999",
  mediaOutTicks:"254524032000001887", pilha:"ouro"
}, [{fonteId:"a",orig:"F:/A.mov",srcIn:1000,srcOut:1005,t0:3601,t1:3606,track:1,
  fingerprint:{timelineInTicks:"914711616000000123",mediaInTicks:"254016000000000111"}}]);
assert.equal(plano.length, 1);
assert.equal(plano[0].mediaInTicks, "254270016000000999");
assert.equal(plano[0].timelineInTicks, "914965632000001011");
assert.equal(plano[0].timelineOutTicks, "915219648000001899");
'''
    completed = _node(harness, LIVRE)
    assert completed.returncode == 0, completed.stdout + completed.stderr


def test_p1d_plano_clipa_take_na_borda_da_selecao_sem_perder_ticks_exatos():
    harness = r'''
const assert = require("assert").strict, fs = require("fs"), vm = require("vm");
const VIBE = {acoes:{}, ponte:{}, estado:{dados:()=>({setup:{}})}};
const context = {window:{VIBE}, document:{getElementById:()=>null}, console, Promise, JSON,
  Object, Array, Number, String, Error, Math, Date, RegExp, isFinite, setTimeout:()=>0,
  clearTimeout:()=>{}, setInterval:()=>0, clearInterval:()=>{}, require:()=>({})};
vm.createContext(context); vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context);
const plano = [];
VIBE.decupSelPlanoAdicionarTake(plano, {
  fonteId:"a", in:9, out:16, mediaInTicks:"2286144000000", mediaOutTicks:"4064256000000", pilha:"ouro"
}, [{fonteId:"a",orig:"F:/A.mov",srcIn:10,srcOut:15,t0:100,t1:105,track:1,
  fingerprint:{timelineInTicks:"25401600000000",timelineOutTicks:"26671680000000",
    mediaInTicks:"2540160000000",mediaOutTicks:"3810240000000"}}]);
assert.equal(plano.length, 1);
assert.equal(plano[0].mediaInTicks, "2540160000000");
assert.equal(plano[0].mediaOutTicks, "3810240000000");
assert.equal(plano[0].timelineInTicks, "25401600000000");
assert.equal(plano[0].timelineOutTicks, "26671680000000");
assert.equal(plano[0].ticksExatos, true);
'''
    completed = _node(harness, LIVRE)
    assert completed.returncode == 0, completed.stdout + completed.stderr


def test_p1d_acao_real_cria_acervo_sem_commit_e_no_lugar_commita_so_depois():
    harness = r'''
const assert=require("assert").strict,fs=require("fs"),vm=require("vm");
let ordem=[],commitCalls=0,helperCalls=0,arquivosCommit=[],fonteId="";
const fakeFs={existsSync:()=>false,mkdirSync:()=>{},unlinkSync:()=>{},readFileSync:()=>"{}",
 writeFileSync:(p)=>{if(/decupsel_commit/i.test(String(p)))arquivosCommit.push(String(p));}};
const prep={schema:1,sequenceGuid:"seq",fps:30,frameTicks:"8467200000",clips:[{
  orig:"F:/A.mov",proxy:"F:/A_proxy.mov",srcIn:0,srcOut:5,t0:10,t1:15,track:0,
  fingerprint:{track:0,timelineInTicks:"2540160000000",timelineOutTicks:"3810240000000",
    mediaInTicks:"0",mediaOutTicks:"1270080000000",orig:"F:/A.mov",id:"orig",itemId:"ti"}
}]};
const VIBE={acoes:{},ui:{},icons:{},config:{BRAIN:"C:/brain"},env:{isCEP:true,fs:fakeFs,
 os:{tmpdir:()=>"C:/tmp"},join:(a,b)=>a+"/"+b},
 estado:{dados:()=>({setup:{w:1920,h:1080}})},ponte:{CANCELADO:{},pastaTrabalho:()=>"C:/work",
  parseOk:(r)=>String(r).replace(/^OK\s+/,""),
 evalJsx:(nome,args)=>{
   if(nome==="livreDecupSelPreparar"){ordem.push("preparar");return Promise.resolve("OK "+JSON.stringify(prep));}
   if(nome==="livreDecupSelAplicarPlano"){
     ordem.push("commit-cep");commitCalls++;
     assert.equal(JSON.parse(args[0]).sequenceGuid,"seq");assert.equal(JSON.parse(args[1]).length,1);
     return Promise.resolve('OK '+JSON.stringify({aplicados:1,pulados:0,avisos:[],alterouTimeline:true}));
   }
   return Promise.reject(new Error("JSX inesperado: "+nome));
 },
 gravarTmp:(nome,conteudo)=>{
   if(/decupsel_commit/i.test(nome))arquivosCommit.push(nome);
   if(nome==="livre_decupsel_manifest.json")fonteId=JSON.parse(conteudo).clipes[0].fonteId;
   return "C:/tmp/entrada.json";
 },
 rodarPython:(_s,_a,_p,opts)=>{ordem.push("pipeline");
   opts.aoLinha.TAKE({fonteId:fonteId,src:fonteId,orig:"F:/A.mov",in:1,out:2,
     mediaInTicks:"254016000000",mediaOutTicks:"508032000000",pilha:"ouro"});
   return Promise.resolve({xml:"C:/work/ACERVO_teste.xml"});}}};
const context={window:{VIBE},document:{getElementById:()=>null,querySelector:()=>null},console,Promise,JSON,
 Object,Array,Number,String,Error,Math,Date,RegExp,isFinite,setTimeout:()=>0,clearTimeout:()=>{},
 setInterval:()=>0,clearInterval:()=>{},require:()=>({})};
vm.createContext(context);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),context);
VIBE.rampHelperSaudavel=()=>{helperCalls++;return Promise.reject(new Error("helper quebrado"));};
(async()=>{
  let txt=await VIBE.acoes.decuparsel.rodar({acervo_nome:"Teste",modo:"acervo",acervo_modo:"refazer"},()=>{});
  assert.match(txt,/timeline não alterada/i);assert.equal(commitCalls,0);assert.equal(helperCalls,0);
  assert.deepEqual(ordem,["preparar","pipeline"]);assert.deepEqual(arquivosCommit,[]);
  ordem=[];
  txt=await VIBE.acoes.decuparsel.rodar({acervo_nome:"Teste 2",modo:"no_lugar",acervo_modo:"refazer"},()=>{});
  assert.match(txt,/decupados no lugar/i);assert.equal(commitCalls,1);assert.equal(helperCalls,0);
  assert.deepEqual(ordem,["preparar","pipeline","commit-cep"]);assert.deepEqual(arquivosCommit,[]);
})().catch(e=>{console.error(e);process.exitCode=1});
'''
    completed = _node(harness, LIVRE)
    assert completed.returncode == 0, completed.stdout + completed.stderr


def test_p1d_harness_commita_no_lugar_sem_exigir_helper_instalado():
    harness = r'''
const assert=require("assert").strict,fs=require("fs"),vm=require("vm");
let commitCalls=0,takeCalls=0;
const VIBE={acoes:{},ui:{},icons:{},config:{BRAIN:"C:/brain"},
 env:{isCEP:false,fs:null,join:(a,b)=>a+"/"+b},
 estado:{dados:()=>({setup:{w:1920,h:1080}})},ponte:{CANCELADO:{},
 pastaTrabalho:()=>"C:/work",lerMemoria:()=>({}),gravarTmp:()=>"C:/tmp/entrada.json",
 rodarPython:(_s,_a,_p,opts)=>{
   takeCalls++;
   opts.aoLinha.TAKE({src:"C0001",in:2,out:7,pilha:"ouro"});
   return Promise.resolve({xml:"C:/work/ACERVO_teste.xml"});
 }}};
const context={window:{VIBE},document:{getElementById:()=>null,querySelector:()=>null},console,Promise,JSON,
 Object,Array,Number,String,Error,Math,Date,RegExp,isFinite,setTimeout:()=>0,clearTimeout:()=>{},
 setInterval:()=>0,clearInterval:()=>{},require:()=>({})};
vm.createContext(context);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),context);
const planoDireto=[];
VIBE.decupSelPlanoAdicionarTake(planoDireto,{src:"C0001",in:2,out:7,pilha:"ouro"},
 [{fonteId:"C0001",orig:"F:/b/C0001.MP4",srcIn:0,srcOut:20,t0:10,t1:30,track:0}]);
assert.equal(planoDireto.length,1,"a normalizacao de src precisa funcionar isoladamente");
VIBE.decupSelCEP.commit=(_prep,plano)=>{
 assert.equal(takeCalls,1,"o pipeline simulado precisa emitir um TAKE");
 assert.equal(plano.length,1,"o TAKE emitido precisa virar uma peça sem cair no mock de fallback");
 commitCalls++;return Promise.resolve({aplicados:plano.length,pulados:0,avisos:[],alterouTimeline:true});
};
(async()=>{
 const txt=await VIBE.acoes.decuparsel.rodar({acervo_nome:"Selecao",modo:"no_lugar",acervo_modo:"refazer"},()=>{});
 assert.equal(commitCalls,1);
 assert.match(txt,/decupados no lugar/i);
})().catch(e=>{console.error(e);process.exitCode=1});
'''
    completed = _node(harness, LIVRE)
    assert completed.returncode == 0, completed.stdout + completed.stderr


def test_p1d_commit_cep_revalida_contexto_antes_de_aplicar_o_plano():
    """Troca de sequencia ou fingerprint divergente para antes do primeiro corte."""
    harness = r'''
const assert=require("assert").strict,fs=require("fs"),vm=require("vm");
function collection(items,countName){const out={numItems:items.length};for(let i=0;i<items.length;i++)out[i]=items[i];if(countName)out[countName]=items.length;return out;}
function tempo(seconds,ticks){return {seconds,ticks:String(ticks)};}
const clip={nodeId:"timeline-17",isSelected:()=>true,start:tempo(10,1000),end:tempo(15,1500),
 inPoint:tempo(2,200),outPoint:tempo(7,700),projectItem:{nodeId:"source-42",getMediaPath:()=>"F:/A.mov",hasProxy:()=>false}};
const capturada={sequenceID:"seq-capturada",videoTracks:collection([{clips:collection([clip])}],"numTracks"),
 getSettings:()=>({videoFrameRate:{ticks:"100"}})};
const outra={sequenceID:"seq-outra",videoTracks:collection([],"numTracks")};
const project={activeSequence:capturada,sequences:collection([capturada,outra],"numSequences")};
const context={app:{project},Math,Number,String,Object,JSON,Error,parseFloat,isNaN};
vm.createContext(context);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),context);
const captura=JSON.parse(context.livreDecupSelPreparar().replace(/^OK\s+/,""));
const plano=[{track:0,timelineIn:11,timelineOut:12,pilha:"ouro"}];
let aplicar=0;
context.livreDecupSelAplicar=()=>{aplicar++;return 'OK '+JSON.stringify({aplicado:true,alterouTimeline:true,avisos:[]});};
project.activeSequence=outra;
let resposta=context.livreDecupSelAplicarPlano(JSON.stringify(captura),JSON.stringify(plano),"30");
assert.match(resposta,/^ERRO .*sequ.ncia.*timeline n.o foi alterada/i);assert.equal(aplicar,0);
project.activeSequence=capturada;clip.outPoint=tempo(8,800);
resposta=context.livreDecupSelAplicarPlano(JSON.stringify(captura),JSON.stringify(plano),"30");
assert.match(resposta,/^ERRO .*sele..o mudou.*timeline n.o foi alterada/i);assert.equal(aplicar,0);
clip.outPoint=tempo(7,700);
resposta=context.livreDecupSelAplicarPlano(JSON.stringify(captura),JSON.stringify(plano),"30");
const resumo=JSON.parse(resposta.replace(/^OK\s+/,""));
assert.equal(resumo.aplicados,1);assert.equal(resumo.pulados,0);assert.equal(aplicar,1);
'''
    completed = _node(harness, LIVRE_JSX)
    assert completed.returncode == 0, completed.stdout + completed.stderr


def test_etapa_isolada_devolve_texto_honesto_em_vez_de_objeto():
    harness = r'''
const assert=require("assert").strict,fs=require("fs"),vm=require("vm");
const fakeFs={readFileSync:()=>JSON.stringify({movimento:{estado:"concluido"},takes:[{}],lixo:[]})};
const VIBE={acoes:{},ui:{},icons:{},config:{BRAIN:"C:/brain"},env:{isCEP:true,fs:fakeFs,
 join:(a,b)=>a+"/"+b},estado:{dados:()=>({setup:{}})},ponte:{CANCELADO:{},
 pastaTrabalho:()=>"C:/projeto",lerMemoria:()=>({acervos:{Teste:"C:/projeto/acervo.json"}}),
 rodarPython:()=>Promise.reject(new Error("ambiente de fala ausente"))}};
const context={window:{VIBE},document:{getElementById:()=>null,querySelector:()=>null},console,Promise,JSON,
 Object,Array,Number,String,Error,Math,Date,RegExp,isFinite,setTimeout:()=>0,clearTimeout:()=>{},
 setInterval:()=>0,clearInterval:()=>{},require:()=>({})};
vm.createContext(context);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),context);
(async()=>{
 const texto=await VIBE.acoes.decuparsel.rodar({acervo_nome:"Teste",modo:"etapa",
   acervo_modo:"refazer",etapa_somente:"fala",fazer_fala:true,fazer_assunto:false},()=>{});
 assert.equal(typeof texto,"string");
 assert.match(texto,/Acervo.*Teste.*atualizado/i);
 assert.match(texto,/Fala n.o terminou.*ambiente de fala ausente/i);
 assert.doesNotMatch(texto,/\[object Object\]/);
})().catch(e=>{console.error(e);process.exitCode=1});
'''
    completed = _node(harness, LIVRE)
    assert completed.returncode == 0, completed.stdout + completed.stderr


def test_p1d_commit_cep_distingue_parcial_conhecido_de_estado_incerto():
    """Falha conhecida pode continuar; excecao depois de corte exige conferencia."""
    harness = r'''
const assert = require("assert").strict, fs = require("fs"), vm = require("vm");
function collection(items,countName){const out={numItems:items.length};for(let i=0;i<items.length;i++)out[i]=items[i];if(countName)out[countName]=items.length;return out;}
function tempo(seconds,ticks){return {seconds,ticks:String(ticks)};}
const clip={nodeId:"timeline-17",isSelected:()=>true,start:tempo(10,1000),end:tempo(15,1500),
 inPoint:tempo(2,200),outPoint:tempo(7,700),projectItem:{nodeId:"source-42",getMediaPath:()=>"F:/A.mov",hasProxy:()=>false}};
const seq={sequenceID:"seq",videoTracks:collection([{clips:collection([clip])}],"numTracks"),
 getSettings:()=>({videoFrameRate:{ticks:"100"}})};
const project={activeSequence:seq,sequences:collection([seq],"numSequences")};
const context={app:{project},Math,Number,String,Object,JSON,Error,parseFloat,isNaN};
vm.createContext(context);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),context);
const captura=JSON.parse(context.livreDecupSelPreparar().replace(/^OK\s+/,""));
const plano=[{track:0,timelineIn:11,timelineOut:12,pilha:"ouro"},
 {track:0,timelineIn:12,timelineOut:13,pilha:"variacao"}];
let chamadas=0;
context.livreDecupSelAplicar=()=>{chamadas++;return 'OK '+JSON.stringify(chamadas===1?
 {aplicado:true,alterouTimeline:true,avisos:[]}:{aplicado:false,alterouTimeline:false,avisos:["faixa bloqueada"]});};
let resumo=JSON.parse(context.livreDecupSelAplicarPlano(JSON.stringify(captura),JSON.stringify(plano),"30").replace(/^OK\s+/,""));
assert.equal(resumo.aplicados,1);assert.equal(resumo.pulados,1);assert.equal(resumo.estadoIncerto,false);
assert.match(resumo.avisos[0],/faixa bloqueada/i);
chamadas=0;
context.livreDecupSelAplicar=()=>{chamadas++;if(chamadas===2)throw new Error("host interrompido");
 return 'OK '+JSON.stringify({aplicado:true,alterouTimeline:true,avisos:[]});};
resumo=JSON.parse(context.livreDecupSelAplicarPlano(JSON.stringify(captura),JSON.stringify(plano),"30").replace(/^OK\s+/,""));
assert.equal(resumo.aplicados,1);assert.equal(resumo.estadoIncerto,true);assert.match(resumo.avisos[0],/host interrompido/i);
'''
    completed = _node(harness, LIVRE_JSX)
    assert completed.returncode == 0, completed.stdout + completed.stderr


def test_p1d_painel_permanece_es5_estrito():
    checked = subprocess.run(["node", "--check", str(LIVRE)], cwd=ROOT,
                             capture_output=True, text=True, check=False)
    assert checked.returncode == 0, checked.stdout + checked.stderr
    source = LIVRE.read_text(encoding="utf-8")
    assert "=>" not in source
    assert "const " not in source
    assert "let " not in source


def test_p1d_painel_nao_declara_timeline_intacta_quando_estado_fica_incerto():
    harness = r'''
const assert=require("assert").strict,fs=require("fs"),vm=require("vm");
const VIBE={acoes:{},ponte:{},estado:{dados:()=>({setup:{}})}};
const context={window:{VIBE},document:{getElementById:()=>null},console,Promise,JSON,Object,Array,
 Number,String,Error,Math,Date,RegExp,isFinite,setTimeout:()=>0,clearTimeout:()=>{},
 setInterval:()=>0,clearInterval:()=>{},require:()=>({})};
vm.createContext(context);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),context);
let erro=null;
try{VIBE.concluirDecupSel({aplicados:1,pulados:0,avisos:[],alterouTimeline:true,estadoIncerto:true});}catch(e){erro=e;}
assert.ok(erro);assert.equal(erro.timelineAlterada,true);assert.equal(erro.estadoIncerto,true);
assert.match(String(erro.message||erro),/confira a timeline antes de repetir/i);
const parcial=VIBE.concluirDecupSel({aplicados:1,pulados:1,avisos:["faixa bloqueada"],alterouTimeline:true});
assert.equal(parcial.parcial,true);assert.equal(parcial.alterouTimeline,true);
assert.match(parcial.mensagem,/resultado parcial/i);
'''
    completed = _node(harness, LIVRE)
    assert completed.returncode == 0, completed.stdout + completed.stderr
