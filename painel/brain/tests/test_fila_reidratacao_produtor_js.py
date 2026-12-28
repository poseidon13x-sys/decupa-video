"""CPA-014: reabrir a fila nao inventa executor nem promove retrato velho."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FILA_JS = ROOT / "extension-vibe" / "js" / "v4" / "fila.js"


HARNESS = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const caso=process.argv[1],memoria={fila:{versao:1,pausada:true,trabalhos:[]}};
function job(id,tipo,estado){return {id:id,tipo:tipo,rotulo:"trabalho "+id,origem:"voce",
  estado:estado,progresso:{feito:0,total:3},criadoEm:1,atualizadoEm:2,erro:null};}
if(caso==="sem-produtor"||caso==="produtor-falha"){
  memoria.fila.trabalhos=[job("prep-velha","preparacao","rodando"),
    job("mov-sem-closure","movimento","na_fila"),job("dir-sem-closure","diretor","na_fila")];
}else if(caso==="corrente-retomavel"){
  memoria.fila.trabalhos=[job("corrente-5-movimento","movimento","na_fila")];
}else if(caso==="preparacao-mesmo-id"){
  memoria.fila.trabalhos=[job("prep-viva","preparacao","na_fila"),
    job("mov-sem-closure","movimento","na_fila")];
}else{
  memoria.fila.trabalhos=[job("prep-velha","preparacao","na_fila"),
    job("mov-sem-closure","movimento","na_fila")];
}
let gravacoes=0,sincronizacoes=0;
const ponte={projetoInfo:()=>Promise.resolve({projectId:"P1"}),lerMemoria:()=>memoria,
  salvarMemoria:(patch)=>{gravacoes+=1;memoria.fila=JSON.parse(JSON.stringify(patch.fila));}};
const VIBE={ponte:ponte,env:{isCEP:true}};
VIBE.filaFluxos={sincronizarPreparacao:function(){
  sincronizacoes+=1;
  if(caso==="produtor-falha"){return Promise.reject(new Error("plano ilegivel"));}
  if(caso==="corrente-retomavel"){return {aguardandoIds:["corrente-5-movimento"]};}
  if(caso==="preparacao-viva"||caso==="preparacao-mesmo-id"){
    VIBE.fila.registrar({id:"prep-viva",tipo:"preparacao",origem:"corrente",
      rotulo:"preparando lote atual",progresso:{feito:1,total:3}});
    return {filaId:"prep-viva"};
  }
  return null;
}};
const sandbox={window:{VIBE:VIBE},console:console,Promise:Promise,setTimeout:setTimeout,
  clearTimeout:clearTimeout,Date:Date,JSON:JSON,Array:Array,Number:Number,String:String,
  Error:Error,isFinite:isFinite};
sandbox.window.window=sandbox.window;vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[2],"utf8"),sandbox,{filename:process.argv[2]});
(async function(){
  VIBE.fila.ativarProjeto();await VIBE.fila.pronto();
  const lista=VIBE.fila.listar(),ativos=lista.filter(t=>t.estado==="rodando"||t.estado==="na_fila");
  assert.strictEqual(sincronizacoes,1,"a fonte real precisa ser consultada uma vez antes da pintura");
  if(caso==="corrente-retomavel"){
    assert.deepStrictEqual(ativos.map(t=>t.id),["corrente-5-movimento"]);
    assert.strictEqual(ativos[0].estado,"na_fila","retomada derivavel espera o clique Continuar");
    assert.strictEqual(VIBE.fila.pausada(),true,"nao pode promover sem reconstruir o executor");
  }else if(caso==="preparacao-viva"||caso==="preparacao-mesmo-id"){
    assert.deepStrictEqual(ativos.map(t=>t.id),["prep-viva"],"somente o plano vivo pode sobreviver");
    assert.strictEqual(ativos[0].estado,"rodando");
    if(caso==="preparacao-viva"){
      assert.strictEqual(lista.find(t=>t.id==="prep-velha").estado,"interrompido");
    }
    assert.strictEqual(lista.find(t=>t.id==="mov-sem-closure").estado,"interrompido");
  }else{
    assert.strictEqual(ativos.length,0,"sem produtor real nada pode reaparecer rodando ou esperando");
    lista.forEach(t=>assert.strictEqual(t.estado,"interrompido"));
  }
  if(caso!=="corrente-retomavel"){
    assert.strictEqual(VIBE.fila.pausada(),false,"retrato sem executor nao pode manter a fila presa");
  }
  assert.deepStrictEqual(memoria.fila.trabalhos.map(t=>t.estado),lista.map(t=>t.estado));
  if(caso==="corrente-retomavel"){
    assert.strictEqual(gravacoes,0,"retrato ja verdadeiro nao precisa de escrita nova");
  }else{
    assert.ok(gravacoes>0,"a reconciliacao precisa substituir o retrato persistido");
  }
})().catch(function(e){console.error(e&&e.stack||e);process.exitCode=1;});
'''


HARNESS_TROCA_ATRASADA = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
function job(id){return {id:id,tipo:"movimento",rotulo:"movimento "+id,origem:"corrente",
  estado:"na_fila",progresso:{feito:0,total:1},criadoEm:1,atualizadoEm:2,erro:null};}
let projeto="A",chamadas=0,resolver=[];
const memorias={A:{fila:{versao:1,pausada:false,trabalhos:[]}},
  B:{fila:{versao:1,pausada:true,trabalhos:[job("corrente-b-movimento")]}}};
const ponte={projetoInfo:()=>Promise.resolve({projectId:projeto}),lerMemoria:()=>memorias[projeto],
  salvarMemoria:(patch)=>{memorias[projeto].fila=JSON.parse(JSON.stringify(patch.fila));}};
const VIBE={ponte:ponte,env:{isCEP:true},filaFluxos:{sincronizarPreparacao:function(){
  chamadas+=1;return new Promise(function(ok){resolver.push(ok);});
}}};
const sandbox={window:{VIBE:VIBE},console:console,Promise:Promise,setTimeout:setTimeout,
  clearTimeout:clearTimeout,Date:Date,JSON:JSON,Array:Array,Number:Number,String:String,
  Error:Error,isFinite:isFinite};
sandbox.window.window=sandbox.window;vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox,{filename:process.argv[1]});
function tick(){return new Promise(function(ok){setTimeout(ok,0);});}
(async function(){
  VIBE.fila.ativarProjeto();await tick();
  assert.strictEqual(chamadas,1);
  projeto="B";VIBE.fila.ativarProjeto();await tick();
  assert.strictEqual(chamadas,2);
  resolver[0](null);await tick();
  let b=VIBE.fila.listar().find(function(t){return t.id==="corrente-b-movimento";});
  assert.strictEqual(b.estado,"na_fila",
    "resposta atrasada do projeto A nao pode interromper o trabalho pendente de B");
  resolver[1]({aguardandoIds:["corrente-b-movimento"]});await VIBE.fila.pronto();
  b=VIBE.fila.listar().find(function(t){return t.id==="corrente-b-movimento";});
  assert.strictEqual(b.estado,"na_fila");
  assert.strictEqual(VIBE.fila.pausada(),true);
})().catch(function(e){console.error(e&&e.stack||e);process.exitCode=1;});
'''


HARNESS_IDENTIDADE_ATRASADA = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
function job(id){return {id:id,tipo:"preparacao",rotulo:"preparacao "+id,origem:"corrente",
  estado:"na_fila",progresso:{feito:0,total:1},criadoEm:1,atualizadoEm:2,erro:null};}
let projeto="A",pedidos=[];
const memorias={A:{fila:{versao:1,pausada:false,trabalhos:[job("prep-a")]}},
  B:{fila:{versao:1,pausada:false,trabalhos:[job("prep-b")]}}};
const ponte={projetoInfo:function(){return new Promise(function(ok){
  pedidos.push(function(id){projeto=id;ok({projectId:id});});
});},lerMemoria:()=>memorias[projeto],salvarMemoria:function(patch){
  memorias[projeto].fila=JSON.parse(JSON.stringify(patch.fila));
}};
const VIBE={ponte:ponte,env:{isCEP:true},filaFluxos:{sincronizarPreparacao:()=>null}};
const sandbox={window:{VIBE:VIBE},console:console,Promise:Promise,setTimeout:setTimeout,
  clearTimeout:clearTimeout,Date:Date,JSON:JSON,Array:Array,Number:Number,String:String,
  Error:Error,isFinite:isFinite};
sandbox.window.window=sandbox.window;vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox,{filename:process.argv[1]});
function tick(){return new Promise(function(ok){setTimeout(ok,0);});}
(async function(){
  VIBE.fila.ativarProjeto();VIBE.fila.ativarProjeto();
  pedidos[1]("B");await VIBE.fila.pronto();
  assert.deepStrictEqual(VIBE.fila.listar().map(function(t){return t.id;}),["prep-b"]);
  pedidos[0]("A");await tick();
  assert.deepStrictEqual(VIBE.fila.listar().map(function(t){return t.id;}),["prep-b"],
    "identidade atrasada de A nao pode substituir a fila ja carregada de B");
})().catch(function(e){console.error(e&&e.stack||e);process.exitCode=1;});
'''


def _rodar(caso: str) -> None:
    proc = subprocess.run(
        ["node", "-e", HARNESS, caso, str(FILA_JS)],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, proc.stderr or proc.stdout


def test_reabrir_sem_produtor_vivo_interrompe_todos_os_retratos():
    _rodar("sem-produtor")


def test_somente_preparacao_confirmada_em_disco_pode_ser_promovida():
    _rodar("preparacao-viva")


def test_preparacao_confirmada_com_o_mesmo_id_reassume_o_cartao_salvo():
    _rodar("preparacao-mesmo-id")


def test_corrente_com_retomada_derivavel_fica_pausada_ate_continuar():
    _rodar("corrente-retomavel")


def test_falha_ao_reconciliar_nao_deixa_preparacao_fingindo_que_roda():
    _rodar("produtor-falha")


def test_resposta_atrasada_de_outro_projeto_nao_reconcilia_a_fila_atual():
    proc = subprocess.run(
        ["node", "-e", HARNESS_TROCA_ATRASADA, str(FILA_JS)],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, proc.stderr or proc.stdout


def test_identidade_atrasada_de_outro_projeto_nao_substitui_a_fila_atual():
    proc = subprocess.run(
        ["node", "-e", HARNESS_IDENTIDADE_ATRASADA, str(FILA_JS)],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, proc.stderr or proc.stdout
