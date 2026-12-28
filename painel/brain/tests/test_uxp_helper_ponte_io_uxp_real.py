"""Rounds 1+2 da ponte do helper UXP: pasta temporaria real e fallback nativo.

O helper roda dentro do UXP, onde ``process``/``os`` respondem sem estourar mas
sem conteudo util, e onde o ``localFileSystem`` pode recusar um caminho nativo
arbitrario. A pasta combinada com o painel CEP e ``<TEMP>/decupa_video_bridge_v1``
e precisa ser alcancada pelos dois lados. Estes testes prendem esse comportamento
sem afrouxar a autenticacao de pedidos (P1).
"""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
PONTE = ROOT / "helper-uxp" / "fonte" / "ponte-speedramp.js"


def _node(script: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["node", "-e", script, str(PONTE)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )


def test_ponte_tem_camada_de_io_com_fallback_nativo_e_handshake_tolerante():
    source = PONTE.read_text(encoding="utf-8-sig")

    assert "getTemporaryFolder" in source, (
        "a ponte precisa derivar a pasta compartilhada do temp do proprio plugin"
    )
    assert 'try { return require("fs"); } catch' in source, (
        "a ponte precisa de um fallback para o fs nativo quando o UXP nao entrega o modulo"
    )
    assert "async function resolverPastaPonte()" in source
    assert "async function lerArquivo(" in source
    assert "async function gravarArquivo(" in source
    assert "async function arquivoExiste(" in source
    assert "O CEP cria a pasta ANTES do handshake" in source, (
        "o handshake precisa tolerar a pasta ja criada pelo painel CEP"
    )


def test_a_camada_de_io_nao_pode_remover_a_autenticacao_dos_pedidos():
    source = PONTE.read_text(encoding="utf-8-sig")

    for simbolo in (
        "authNoncesAtivos",
        "authNoncesConsumidos",
        "authRequestIdsConsumidos",
        "function authNonceValido(",
        "function autorizarMutacao(",
        "function liberarMutacao(",
        "autorizarMutacao(despacho, jobLido)",
    ):
        assert simbolo in source, f"a ponte perdeu a autenticacao local: {simbolo}"
    assert source.count("autorizarMutacao(despacho, jobLido)") == 2, (
        "speed ramp e transicao Mac devem atravessar o mesmo gate autenticado"
    )


def test_ponte_acha_a_pasta_do_cep_pelo_temp_do_proprio_plugin():
    harness = r'''
const assert=require("assert").strict,realFs=require("fs"),vm=require("vm");
const TEMP="C:/Users/editor/AppData/Local/Temp";
const PONTE=TEMP+"/decupa_video_bridge_v1";
const urls=[];let heartbeat=null;
const pasta={createFile:async(nome)=>({write:async(texto)=>{
  if(nome==="speed_ramp_helper_heartbeat.json")heartbeat=JSON.parse(texto);}})};
const lfs={
  getTemporaryFolder:async()=>({nativePath:"C:\\Users\\editor\\AppData\\Local\\Temp\\Adobe\\UXP\\PluginsStorage\\PPRO\\26\\Developer\\video.decupa.premiere.helper\\PluginData"}),
  getEntryWithUrl:async(url)=>{urls.push(url);
    if(url==="file:/"+PONTE)return pasta;
    throw new Error("Could not find an entry: "+url);}
};
function req(nome){
  if(nome==="process")return {};
  if(nome==="os")return {};
  if(nome==="fs")return {};
  if(nome==="uxp")return {storage:{localFileSystem:lfs}};
  throw new Error("modulo: "+nome);
}
const ctx={document:{getElementById:()=>null},console,require:req,Promise,JSON,Object,Array,Number,String,
 Error,Math,Date,RegExp,Set,Map,setTimeout:()=>0,setInterval:()=>0};
vm.createContext(ctx);vm.runInContext(realFs.readFileSync(process.argv[1],"utf8"),ctx);
(async()=>{
 await new Promise(r=>setImmediate(r));
 assert.ok(heartbeat,"o helper nao gravou o heartbeat em "+PONTE+"; urls tentadas: "+JSON.stringify(urls));
 assert.equal(heartbeat.schema,1);
 assert.equal(heartbeat.pronto,true);
 assert.ok(urls.every(u=>u.indexOf("/Adobe/UXP")<0),"a ponte nao pode morar dentro do PluginData: "+JSON.stringify(urls));
})().catch(e=>{console.error(e);process.exitCode=1});
'''
    completed = _node(harness)
    assert completed.returncode == 0, completed.stdout + completed.stderr


def test_ponte_usa_fs_nativo_quando_o_localfilesystem_recusa_e_mantem_o_gate():
    harness = r'''
const assert=require("assert").strict,realFs=require("fs"),vm=require("vm");
const PONTE="C:/Temp/decupa_video_bridge_v1";
const nonce="capability_abcdef";
const disco={};
disco[PONTE]="";
disco[PONTE+"/speed_ramp_helper_probe.json"]=JSON.stringify({schema:1,nonce:nonce,ts:Date.now()});
disco[PONTE+"/speed_ramp_clone.trigger"]=JSON.stringify({schema:1,requestId:"fallback123",authNonce:nonce});
disco[PONTE+"/speed_ramp_clone_job_fallback123.json"]=JSON.stringify({schema:1,requestId:"fallback123",
  authNonce:nonce,sequenceID:"seq",track:0,start:0,end:1,expectedEnd:1,plantEnd:1});
disco[PONTE+"/speed_ramp_clone_source_fallback123.xml"]="<xmeml/>";
function norm(p){return String(p).replace(/\\/g,"/");}
/* superficie fs MEDIDA no UXP: sem existsSync, sem mkdirSync. */
const fsUxp={
  lstatSync:(p)=>{p=norm(p);if(!Object.prototype.hasOwnProperty.call(disco,p))throw new Error("ENOENT "+p);return {};},
  readFileSync:(p)=>{p=norm(p);if(!Object.prototype.hasOwnProperty.call(disco,p))throw new Error("ENOENT "+p);return disco[p];},
  writeFileSync:(p,texto)=>{disco[norm(p)]=String(texto);},
  unlinkSync:(p)=>{delete disco[norm(p)];}
};
const lfs={getEntryWithUrl:async(url)=>{throw new Error("Could not find an entry: "+url);}};
const intervals=[];let premiereLoads=0;
function req(nome){
  if(nome==="process")return {env:{TEMP:"C:/Temp"}};
  if(nome==="fs")return fsUxp;
  if(nome==="uxp")return {storage:{localFileSystem:lfs}};
  if(nome==="premierepro"){premiereLoads++;return {Project:{getActiveProject:async()=>null}};}
  throw new Error("modulo: "+nome);
}
const ctx={document:{getElementById:()=>null},console,require:req,Promise,JSON,Object,Array,Number,String,
 Error,Math,Date,RegExp,Set,Map,setTimeout:()=>0,setInterval:(fn)=>{intervals.push(fn);return intervals.length;}};
vm.createContext(ctx);vm.runInContext(realFs.readFileSync(process.argv[1],"utf8"),ctx);
(async()=>{
 await new Promise(r=>setImmediate(r));
 const heartbeat=disco[PONTE+"/speed_ramp_helper_heartbeat.json"];
 assert.ok(heartbeat,"sem localFileSystem o helper precisa gravar o heartbeat pelo fs nativo");
 assert.equal(JSON.parse(heartbeat).nonce,nonce,"o heartbeat precisa devolver a capability lida do disco");
 assert.equal(intervals.length,2);
 await intervals[1]();
 assert.equal(premiereLoads,1,"o pedido autenticado precisa atravessar o gate mesmo pelo fs nativo");
 const bruto=disco[PONTE+"/resultado_speed_ramp_clone_fallback123.json"];
 assert.ok(bruto,"o helper precisa responder ao CEP pelo fs nativo");
 const resposta=JSON.parse(bruto);
 assert.equal(resposta.requestId,"fallback123");
 assert.equal(resposta.authNonce,nonce,"o resultado precisa continuar ligado a capability");
 assert.equal(resposta.ok,false);
 assert.ok(!Object.prototype.hasOwnProperty.call(disco,PONTE+"/speed_ramp_clone.trigger"),
   "o trigger consumido precisa sumir do disco");
 await intervals[1]();
 assert.equal(premiereLoads,1,"replay da capability consumida nao pode chamar o Premiere de novo");
})().catch(e=>{console.error(e);process.exitCode=1});
'''
    completed = _node(harness)
    assert completed.returncode == 0, completed.stdout + completed.stderr
