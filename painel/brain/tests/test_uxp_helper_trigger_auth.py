"""P1: autenticacao da ponte local CEP -> helper UXP.

Os arquivos em ``%TEMP%`` nao podem, sozinhos, autorizar uma mutacao no
Premiere. O nonce efemero provado no handshake e a capability de uma unica
operacao; trigger, job e resultado precisam permanecer ligados a ela.
"""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
HELPER = ROOT / "helper-uxp" / "fonte" / "ponte-speedramp.js"


def _node(script: str, source: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["node", "-e", script, str(source)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )


def test_helper_rejeita_trigger_speed_ramp_sem_nonce_antes_do_premiere():
    harness = r'''
const assert=require("assert").strict,fs=require("fs"),vm=require("vm");
const intervals=[];let premiereLoads=0,trigger={requestId:"forged123"};
const job={requestId:"forged123",sequenceID:"seq",track:0,start:0,end:1,expectedEnd:1,plantEnd:1};
const pasta={createFile:async()=>({write:async()=>{}})};
const lfs={getEntryWithUrl:async(url)=>{
  if(url.endsWith("/decupa_video_bridge_v1"))return pasta;
  if(url.endsWith("/speed_ramp_helper_probe.json"))throw new Error("sem prova");
  if(url.endsWith("/speed_ramp_clone.trigger"))return {read:async()=>JSON.stringify(trigger),delete:async()=>{}};
  if(url.endsWith("/speed_ramp_clone_job_forged123.json"))return {read:async()=>JSON.stringify(job)};
  if(url.endsWith("/speed_ramp_clone_source_forged123.xml"))return {};
  throw new Error("ausente: "+url);
}};
function req(nome){
  if(nome==="process")return {env:{TEMP:"C:/Temp"}};
  if(nome==="fs")return {existsSync:()=>false};
  if(nome==="uxp")return {storage:{localFileSystem:lfs}};
  if(nome==="premierepro"){premiereLoads++;return {Project:{getActiveProject:async()=>null}};}
  throw new Error("modulo: "+nome);
}
const ctx={document:{getElementById:()=>null},console,require:req,Promise,JSON,Object,Array,Number,String,
 Error,Math,Date,RegExp,Set,Map,setTimeout:()=>0,setInterval:(fn)=>{intervals.push(fn);return intervals.length;}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),ctx);
(async()=>{await new Promise(r=>setImmediate(r));assert.equal(intervals.length,2);await intervals[1]();
 assert.equal(premiereLoads,0,"trigger+job forjados chegaram a API do Premiere sem passar pelo handshake");
})().catch(e=>{console.error(e);process.exitCode=1});
'''
    completed = _node(harness, HELPER)
    assert completed.returncode == 0, completed.stdout + completed.stderr

def test_helper_exige_mesmo_nonce_no_trigger_e_job_e_consumo_impede_replay():
    harness = r'''
const assert=require("assert").strict,fs=require("fs"),vm=require("vm");
const intervals=[];let premiereLoads=0,nonce="capability_123456",trigger=null,job=null,lastResult=null;
const pasta={createFile:async(nome)=>({write:async(texto)=>{if(nome.startsWith("resultado_speed_ramp_clone_"))lastResult=JSON.parse(texto);}})};
const lfs={getEntryWithUrl:async(url)=>{
  if(url.endsWith("/decupa_video_bridge_v1"))return pasta;
  if(url.endsWith("/speed_ramp_helper_probe.json"))return {read:async()=>JSON.stringify({schema:1,nonce,ts:Date.now()})};
  if(url.endsWith("/speed_ramp_clone.trigger")){if(!trigger)throw new Error("sem trigger");return {read:async()=>JSON.stringify(trigger),delete:async()=>{trigger=null;}};}
  if(url.includes("/speed_ramp_clone_job_"))return {read:async()=>JSON.stringify(job)};
  if(url.includes("/speed_ramp_clone_source_"))return {};
  throw new Error("ausente: "+url);
}};
function req(nome){
  if(nome==="process")return {env:{TEMP:"C:/Temp"}};
  if(nome==="fs")return {existsSync:()=>false};
  if(nome==="uxp")return {storage:{localFileSystem:lfs}};
  if(nome==="premierepro"){premiereLoads++;return {Project:{getActiveProject:async()=>null}};}
  throw new Error("modulo: "+nome);
}
const ctx={document:{getElementById:()=>null},console,require:req,Promise,JSON,Object,Array,Number,String,
 Error,Math,Date,RegExp,Set,Map,setTimeout:()=>0,setInterval:(fn)=>{intervals.push(fn);return intervals.length;}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),ctx);
(async()=>{
 await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
 trigger={schema:1,requestId:"mismatch1",authNonce:nonce};
 job={schema:1,requestId:"mismatch1",authNonce:"outro_nonce_123",sequenceID:"seq",track:0,start:0,end:1,expectedEnd:1,plantEnd:1};
 await intervals[1]();
 assert.equal(premiereLoads,0,"nonce divergente entre trigger e job nao pode chegar ao Premiere");

 trigger={schema:1,requestId:"valid123",authNonce:nonce};
 job={schema:1,requestId:"valid123",authNonce:nonce,sequenceID:"seq",track:0,start:0,end:1,expectedEnd:1,plantEnd:1};
 await intervals[1]();
 assert.equal(premiereLoads,1,"o pedido autenticado deve atravessar o gate uma vez");
 assert.equal(lastResult.authNonce,nonce,"o resultado precisa ficar ligado a capability esperada pelo CEP");

 trigger={schema:1,requestId:"valid123",authNonce:nonce};
 await intervals[1]();
 assert.equal(premiereLoads,1,"replay da capability consumida nao pode chamar o Premiere de novo");
})().catch(e=>{console.error(e);process.exitCode=1});
'''
    completed = _node(harness, HELPER)
    assert completed.returncode == 0, completed.stdout + completed.stderr
