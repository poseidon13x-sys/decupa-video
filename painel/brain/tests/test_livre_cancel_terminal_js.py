"""CPA-003: Correção de Cor só termina na fila depois da parada confirmada."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FILA_JS = ROOT / "extension-vibe" / "js" / "v4" / "fila.js"
LIVRE_JS = ROOT / "extension-vibe" / "js" / "v4" / "livre.js"


HARNESS = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
let ocupado=true, resolverCancelamento=null, rejeitarPython=null, memoria={}, pedidos=0;
const CANCELADO="__cancelado__";
const ponte={
  CANCELADO:CANCELADO,
  ocupado:function(){return ocupado;},
  lerMemoria:function(){return memoria;},
  salvarMemoria:function(p){memoria.fila=JSON.parse(JSON.stringify(p.fila));},
  evalJsx:function(nome){
    if(nome==="livreCorColetarSelecionados"){
      return Promise.resolve('OK '+JSON.stringify({sequenciaID:"seq-a",clips:[{
        id:"v0c0",media:"C:/A.mov",inSeconds:0,outSeconds:1
      }]}));
    }
    return Promise.reject(new Error("JSX inesperado: "+nome));
  },
  jsonDe:function(raw){return JSON.parse(String(raw).replace(/^OK:?\s*/,""));},
  gravarTmp:function(nome){return "C:/tmp/"+nome;},
  rodarPython:function(){return new Promise(function(_resolve,reject){rejeitarPython=reject;});},
  cancelar:function(){
    pedidos+=1;
    return new Promise(function(resolve){resolverCancelamento=function(){
      ocupado=false; resolve({confirmado:true,possivelmenteVivo:false}); rejeitarPython(CANCELADO);
    };});
  }
};
const VIBE={ponte:ponte,env:{isCEP:true},config:{BRAIN:"C:/brain",JSX:"C:/jsx"},
  ui:{toast:function(){}},icons:{},estado:{dados:function(){return {};},patch:function(){},acao:function(){}},
  filaUI:{abrir:function(){}}};
const contexto={window:{VIBE:VIBE},document:{},console:console,Promise:Promise,JSON:JSON,
  Object:Object,Array:Array,Number:Number,String:String,Error:Error,Math:Math,Date:Date,
  RegExp:RegExp,isFinite:isFinite,setTimeout:setTimeout,clearTimeout:clearTimeout};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
vm.runInContext(fs.readFileSync(process.argv[2],"utf8"),contexto,{filename:process.argv[2]});
function drenar(){return new Promise(function(resolve){setTimeout(resolve,10);});}
(async function(){
  const execucao=VIBE.acoes.correcao.rodar({calibragem:"adaptativo"},function(){},{});
  const terminalPromessa=execucao.then(function(){return "sucesso";},function(e){return e;});
  await drenar();
  let trab=VIBE.fila.listar()[0];
  assert.strictEqual(trab.estado,"rodando");
  const resposta=VIBE.filaAcoes.cancelar(trab);
  assert.strictEqual(resposta.parou,true);
  assert.strictEqual(pedidos,1);
  await drenar();
  trab=VIBE.fila.listar()[0];
  assert.strictEqual(trab.estado,"rodando","pedido ainda nao e terminal");
  assert.strictEqual(trab.cancelamentoPendente,undefined,
    "a fila nao deve criar pendencia sem caminho de confirmacao");
  resolverCancelamento();
  const terminal=await terminalPromessa;
  await drenar();
  assert.strictEqual(terminal,CANCELADO);
  trab=VIBE.fila.listar()[0];
  assert.strictEqual(trab.estado,"cancelado","confirmacao real precisa fechar a fila");
})().catch(function(e){console.error(e.stack||e);process.exitCode=1;});
"""


def test_correcao_espera_confirmacao_da_ponte_antes_de_terminalizar_fila():
    proc = subprocess.run(
        ["node", "-e", HARNESS, str(FILA_JS), str(LIVRE_JS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
        timeout=20,
    )
    assert proc.returncode == 0, proc.stderr
