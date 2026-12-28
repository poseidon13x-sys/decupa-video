# -*- coding: utf-8 -*-
"""F11: plantio aditivo de B-roll sem tocar na fala manual."""
from __future__ import annotations

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
CRIAR = ROOT / "jsx" / "criar_sequencia.jsx"


def test_rota_sobre_fala_e_aditiva_e_rollback_nao_replanta_audio():
    jsx = CRIAR.read_text(encoding="utf-8")
    inicio = jsx.index("function criarAplicarClips")
    fim = jsx.index("/* Fail-safe do pos-aplicador", inicio)
    trecho = jsx[inicio:fim]
    assert 'applicationMode || "") === "speechOverlay"' in trecho
    assert "dados.sequenceId" in trecho
    assert "function _aplicarSobreFalaExistente" in trecho
    rota_inicio = trecho.index("function _aplicarSobreFalaExistente")
    rota = trecho[rota_inicio:trecho.index("if (modoSobreFala)", rota_inicio)]
    assert "_poe(clips[i])" in rota
    assert "_todosAudiosIguais(fotoTimeline)" in rota
    assert "_videosProtegidosIguais(fotoTimeline, targetVideoTrack)" in rota
    assert "_limparParaRollback" not in rota
    assert "_plantarSnapshot" not in rota
    assert ".remove(" not in rota


def test_aplicador_sobre_fala_preserva_video_base_audio_e_ganho(tmp_path):
    harness = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const jsx=process.argv[1];
function lista(itens,chave){
  const c={_itens:itens.slice()};
  c.sync=function(){Object.keys(c).filter(k=>/^\d+$/.test(k)).forEach(k=>delete c[k]);
    c._itens.forEach((x,i)=>c[i]=x);c[chave]=c._itens.length;};c.sync();return c;
}
function Time(){this.seconds=0;this.ticks="0";}
const TPF=BigInt("10160640000");
let audioWrites=0,videoRemoves=0,subN=0;
function projetoItem(nome,path,id){return {name:nome,nodeId:id,children:lista([],"numItems"),
  getMediaPath:()=>path,createSubClip(){subN++;return projetoItem(nome+" sub",path,id+"-sub"+subN);},
  moveBin:()=>{},deleteBin:()=>{}};}
const piPessoa=projetoItem("PESSOA","F:/pessoa.mov","pessoa");
const piFala=projetoItem("FALA","F:/fala.mov","fala");
const piBroll=projetoItem("BROLL","F:/broll.mov","broll");
const piAudio=projetoItem("AUDIO","F:/fala.mov","audio");
function item(nome,pi,a,b,si,so){return {name:nome,nodeId:nome,projectItem:pi,
  start:{seconds:a},end:{seconds:b},inPoint:{seconds:si},outPoint:{seconds:so},
  remove(){videoRemoves++;}};}
const pessoa=item("pessoa-base",piPessoa,10,14,0,4);
const falaVideo=item("fala-video",piFala,10,14,8,12);
const ganho={valor:-3.5,setValue(){audioWrites++;}};
const falaAudio=item("fala-audio",piAudio,10,14,8,12);falaAudio.components=[ganho];
function track(itens){const tr={clips:lista(itens,"numItems"),isLocked:()=>false};
  tr.overwriteClip=function(pi,pos){const ticks=typeof pos==="string"?BigInt(pos):BigInt(pos.ticks);
    const start=Number(ticks/TPF)/25;const novo=item("plantado-"+pi.nodeId,pi,start,start+2,0,2);
    tr.clips._itens.push(novo);tr.clips.sync();undos.push(()=>{tr.clips._itens.pop();tr.clips.sync();});};
  return tr;}
const v0=track([pessoa]),v1=track([]),v2=track([falaVideo]),v3=track([]),a0=track([falaAudio]);
const videoTracks=lista([v0,v1,v2,v3],"numTracks"),audioTracks=lista([a0],"numTracks");
const sequences=lista([],"numSequences"),undos=[];
function cloneTracks(orig,chave){const out=[];for(let i=0;i<orig[chave];i++){
  out.push(track(orig[i].clips._itens.map(c=>item(c.name,c.projectItem,c.start.seconds,c.end.seconds,
    c.inPoint.seconds,c.outPoint.seconds))));}return lista(out,chave);}
const seq={sequenceID:"seq-A",name:"EDIT",videoTracks,audioTracks,timebase:String(TPF),
  getSettings:()=>({videoFrameRate:{ticks:String(TPF)}}),projectItem:{name:"EDIT"},clone(){
    const b={sequenceID:"backup",name:"EDIT Copy",videoTracks:cloneTracks(videoTracks,"numTracks"),
      audioTracks:cloneTracks(audioTracks,"numTracks"),projectItem:{name:"EDIT Copy"},close:()=>{}};
    sequences._itens.push(b);sequences.sync();}};
sequences._itens.push(seq);sequences.sync();
const bin={name:"VIBE ▸ MONTAGEM (auto)",type:2,children:lista([],"numItems")};
const root={children:lista([piPessoa,piFala,piBroll,piAudio,bin],"numItems"),createBin:()=>bin};
const project={sequences,rootItem:root,activeSequence:seq,openSequence:()=>{},
  deleteSequence(s){const i=sequences._itens.indexOf(s);if(i>=0)sequences._itens.splice(i,1);sequences.sync();}};
const app={project,enableQE:()=>{}};
const qe={project:{undoStackIndex:()=>undos.length,undo:()=>{const fn=undos.pop();if(fn)fn();}}};
const payload={applicationMode:"speechOverlay",sequenceId:"seq-A",targetVideoTrack:3,
  clips:[{orig:"F:/broll.mov",in:0,out:2,start:10,end:12,_start_f:250,_dur_f:50,
    dur_timeline_s:2,track:3,audio:"nenhum"}]};
function File(){this.exists=true;this.open=()=>true;this.read=()=>JSON.stringify(payload);this.close=()=>{};}
const context={app,qe,Time,File,Folder:function(){},console,Date,Math,JSON,Object,Array,
 Number,String,Boolean,RegExp,Error,isFinite,isNaN,parseInt,parseFloat,$:{global:{}}};
vm.createContext(context);let code=fs.readFileSync(jsx,"utf8").replace(/^#.*$/mg,"");
vm.runInContext(code,context,{filename:jsx});
const raw=context.criarAplicarClips("seq-A","EDIT","clips.json");
if(!/^OK /.test(raw)){throw new Error(raw);}const out=JSON.parse(raw.replace(/^OK\s+/,""));
assert.strictEqual(out.videoOnly,true);assert.strictEqual(out.falaExistente,true);
assert.strictEqual(out.audioIntacto,true);assert.strictEqual(v3.clips.numItems,1);
assert.strictEqual(v0.clips[0],pessoa);assert.strictEqual(v2.clips[0],falaVideo);
assert.strictEqual(pessoa.start.seconds,10);assert.strictEqual(falaVideo.inPoint.seconds,8);
assert.strictEqual(a0.clips[0],falaAudio);assert.strictEqual(ganho.valor,-3.5);
assert.strictEqual(audioWrites,0);assert.strictEqual(videoRemoves,0);
"""
    subprocess.run(
        ["node", "-e", harness, str(CRIAR)], cwd=ROOT, check=True,
        capture_output=True, text=True, timeout=30,
    )
