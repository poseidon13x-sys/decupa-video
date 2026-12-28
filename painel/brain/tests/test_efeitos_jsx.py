import json
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
EFEITOS_JSX = RAIZ / "jsx" / "efeitos.jsx"


HARNESS_COMPORTAMENTO = r"""
const fs = require("fs");
const vm = require("vm");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, {filename: process.argv[1]});

function clip(start, projectNode) {
  return {
    start: {seconds: start}, end: {seconds: start + 4}, inPoint: {seconds: 0},
    nodeId: "timeline-" + start, projectItem: {nodeId: projectNode}
  };
}
const clips = {numItems: 2, 0: clip(1, "take-repetido"), 1: clip(10, "take-repetido")};
const seq = {videoTracks: {numTracks: 1, 0: {clips}}};
const porTempo = ctx._fxDomClip(seq, {track: 0, start: 10, nodeId: "take-repetido"}, 30);
const nodeDiferente = ctx._fxDomClip(seq, {track: 0, start: 10, nodeId: "outro-take"}, 30);
const semOcorrencia = ctx._fxDomClip(seq, {track: 0, nodeId: "take-repetido"}, 30);
const porIndice = ctx._fxDomClip(seq, {track: 0, clip_index: 1, nodeId: "take-repetido"}, 30);

const win = ctx._fxWindow(
  {ancora: "saida"}, {}, clips[1], {ancora: "saida"}, 30, 8
);
const keys = ctx._fxTriplet(win, 0, 100, 0);
const bounce = ctx._fxRepeatedPulse(win, 0, 100, 1);
process.stdout.write(JSON.stringify({
  porTempo: porTempo && porTempo.index,
  nodeDiferente: nodeDiferente,
  semOcorrencia: semOcorrencia,
  porIndice: porIndice && porIndice.index,
  win: win,
  keys: keys,
  bounce: bounce
}));
"""


HARNESS_COMPONENTE_NOVO = r"""
const fs = require("fs");
const vm = require("vm");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, {filename: process.argv[1]});

function comp(id, matchName, displayName) {
  return {id, matchName, displayName};
}
function clip(items) {
  const components = {numItems: items.length};
  items.forEach((item, i) => { components[i] = item; });
  return {components};
}
function qeClip(items) {
  return {
    numComponents: items.length,
    getComponentAt(i) { return items[i]; }
  };
}
const spec = {matches: ["AE.ADBE Lumetri"], names: ["Cor de Lumetri", "Lumetri Color"]};

const manualA = comp("manual-a", "AE.ADBE Geometry", "Transformar");
const manualB = comp("manual-b", "AE.Mettle SkyBox Digital Glitch", "Anomalia digital para VR");
const novoMeio = comp("novo-meio", "AE.ADBE Lumetri", "Cor de Lumetri");
const antesMeio = ctx._fxComponentSnapshot(clip([manualA, manualB]));
const achouMeio = ctx._fxFindAddedComponent(antesMeio, clip([manualA, novoMeio, manualB]), spec);

const novoFim = comp("novo-fim", "AE.ADBE Lumetri", "Cor de Lumetri");
const antesFim = ctx._fxComponentSnapshot(clip([manualA, manualB]));
const achouFim = ctx._fxFindAddedComponent(antesFim, clip([manualA, manualB, novoFim]), spec);

const lumetriManual = comp("lumetri-manual", "AE.ADBE Lumetri", "Cor de Lumetri");
const novoDuplicado = comp("novo-duplicado", "AE.ADBE Lumetri", "Cor de Lumetri");
const antesDuplicado = ctx._fxComponentSnapshot(clip([lumetriManual, manualB]));
const achouDuplicado = ctx._fxFindAddedComponent(
  antesDuplicado, clip([novoDuplicado, lumetriManual, manualB]), spec
);

// O DOM real pode recriar todos os wrappers depois do add. O id da instancia
// QE continua estavel e desambigua a copia nova mesmo quando a assinatura repete.
const lumetriManual2 = comp("lumetri-manual-2", "AE.ADBE Lumetri", "Cor de Lumetri");
const manualB2 = comp("manual-b-2", "AE.Mettle SkyBox Digital Glitch", "Anomalia digital para VR");
const antesQe = ctx._fxQeComponentSnapshot(qeClip([
  {id: 10, matchName: "AE.ADBE Lumetri", name: "Cor de Lumetri"},
  {id: 20, matchName: manualB.matchName, name: manualB.displayName}
]));
const novoDuplicado2 = comp("novo-duplicado-qe", "AE.ADBE Lumetri", "Cor de Lumetri");
const achouDuplicadoQe = ctx._fxFindAddedComponent(
  ctx._fxComponentSnapshot(clip([lumetriManual, manualB])),
  clip([novoDuplicado2, lumetriManual2, manualB2]),
  spec,
  antesQe,
  qeClip([
    {id: 30, matchName: "AE.ADBE Lumetri", name: "Cor de Lumetri"},
    {id: 10, matchName: "AE.ADBE Lumetri", name: "Cor de Lumetri"},
    {id: 20, matchName: manualB.matchName, name: manualB.displayName}
  ])
);

process.stdout.write(JSON.stringify({
  meio: achouMeio && achouMeio.id,
  fim: achouFim && achouFim.id,
  duplicado: achouDuplicado && achouDuplicado.id,
  duplicadoQe: achouDuplicadoQe && achouDuplicadoQe.id
}));
"""


HARNESS_BUSCA_EFEITO = r"""
const fs = require("fs");
const vm = require("vm");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, {filename: process.argv[1]});

const chamadas = [];
ctx.qe = {project: {
  getVideoEffectByName(nome) {
    chamadas.push(nome);
    if (nome === "Lumetri Color") return {name: "Lumetri Color"};
    return {name: ""};
  },
  getVideoEffectList() { return []; }
}};
const efeito = ctx._fxGetVideoEffect({names: ["Nome ausente", "Lumetri Color"]});
process.stdout.write(JSON.stringify({nome: efeito && efeito.name, chamadas}));
"""


HARNESS_KEYFRAMES_CONFIRMADOS = r"""
const fs = require("fs"), vm = require("vm");
const ctx = {Time:function(){this.seconds=0;}};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, {filename: process.argv[1]});
const cl={start:{seconds:0},inPoint:{seconds:0}};
const keys=[{t:0,v:0},{t:1,v:2.5},{t:2,v:0}];
const noop={setTimeVarying(){},addKey(){},setValueAtKey(){},getKeys(){return 0;},
  getValueAtTime(){return 0;}};
const gravados={};
const real={setTimeVarying(){},addKey(){},setValueAtKey(t,v){gravados[Number(t.seconds)]=v;},
  getKeys(){return Object.keys(gravados).map(s=>({seconds:Number(s)}));},
  getValueAtTime(t){return gravados[Number(t.seconds)];}};
process.stdout.write(JSON.stringify({
  noop:ctx._fxApplyKeysVerified(noop,cl,keys),
  real:ctx._fxApplyKeysVerified(real,cl,keys)
}));
"""


HARNESS_GATE_VELOCIDADE = r"""
const fs = require("fs");
const vm = require("vm");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, {filename: process.argv[1]});

function dom(nome, speed, reversed, components) {
  if (components === undefined) components = [{matchName:"AE.ADBE Motion",displayName:"Motion"}];
  const comps = {numItems: components.length};
  components.forEach((c, i) => { comps[i] = c; });
  return {name:nome, getSpeed:()=>speed, isSpeedReversed:()=>reversed, components:comps};
}
const qeNormal = {speed:1, reversed:false};
const remap = {matchName:"AE.ADBE Time Remapping", displayName:"Time Remapping"};
const speed={displayName:"Speed",getValue:()=>100,isTimeVarying:()=>false};
const defaultRemap={matchName:"AE.ADBE Time Remapping",displayName:"Time Remapping",
  properties:{numItems:1,0:speed}};
const qeComRemap={speed:1,reversed:false,numComponents:1,
  getComponentAt:()=>({matchName:"AE.ADBE Time Remapping",name:"Time Remapping"})};
process.stdout.write(JSON.stringify({
  normal: ctx._fxSpeedGate(dom("Take.mov", 1, false), qeNormal),
  rampNome: ctx._fxSpeedGate(dom("Take [RAMP]", 1, false), qeNormal),
  reverso: ctx._fxSpeedGate(dom("Take.mov", 1, true), qeNormal),
  lento: ctx._fxSpeedGate(dom("Take.mov", 0.5, false), qeNormal),
  remap: ctx._fxSpeedGate(dom("Take.mov", 1, false, [remap]), qeNormal),
  remapDefault: ctx._fxSpeedGate(dom("Take.mov", 1, false, [defaultRemap]), qeComRemap),
  semComponentes: ctx._fxSpeedGate(dom("Take.mov", 1, false, []), qeNormal),
  qeSemProva: ctx._fxSpeedGate(dom("Take.mov", 1, false), {}),
  qeReverseDesconhecido: ctx._fxSpeedGate(dom("Take.mov", 1, false), {speed:1,reversed:"?"}),
  qeVariavelNumerico: ctx._fxSpeedGate(dom("Take.mov", 1, false), {speed:1,reversed:false,variableSpeed:1})
}));
"""


HARNESS_GATE_TRANSACIONAL = r"""
const fs = require("fs");
const vm = require("vm");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, {filename: process.argv[1]});

let bins=0, subs=0, tracks=0;
const pi={nodeId:"master",createSubClip(){subs++;return null;},isOffline:()=>false};
const clip={name:"Take [RAMP]",start:{seconds:10},end:{seconds:14},inPoint:{seconds:2},
  nodeId:"timeline",projectItem:pi,getSpeed:()=>1,isSpeedReversed:()=>false,
  components:{numItems:0}};
const clips={numItems:1,0:clip};
const seq={videoTracks:{numTracks:1,0:{clips}},getSettings:()=>({videoFrameRate:{ticks:8467200000}})};
const qclip={start:{seconds:10},speed:1,reversed:false};
const qtrack={numItems:1,getItemAt:()=>qclip};
const qseq={getVideoTrackAt:()=>qtrack,addTracks(){tracks++;}};
ctx.app={enableQE:()=>{},project:{activeSequence:seq,rootItem:{children:{numItems:0},
  createBin(){bins++;return null;}}}};
ctx.qe={project:{getActiveSequence:()=>qseq}};
const result=ctx.fxExposicaoDupla(JSON.stringify({fps:30,
  alvos:[{track:0,clipIndex:0,start:10,nodeId:"master"}]}));
process.stdout.write(JSON.stringify({result,bins,subs,tracks}));
"""


HARNESS_EXPOSICAO_SUCESSO = r"""
const fs = require("fs");
const vm = require("vm");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, {filename: process.argv[1]});
ctx.Time=function(){this.seconds=0;};

let subArgs=null, blend=null, opacity=null, audioWrites=0;
function collection(items){const c={numItems:items.length};items.forEach((x,i)=>c[i]=x);return c;}
function removeFrom(c,item){
  const kept=[];for(let i=0;i<c.numItems;i++){if(c[i]!==item) kept.push(c[i]);}
  Object.keys(c).forEach((k)=>{if(/^\d+$/.test(k)) delete c[k];});
  kept.forEach((x,i)=>{c[i]=x;});c.numItems=kept.length;
}
function appendTo(c,item){const n=c.numItems;c[n]=item;c.numItems=n+1;}
function param(name,value){return {displayName:name,getValue:()=>value,isTimeVarying:()=>false};}
function neutralComponents(){return collection([
  {matchName:"AE.ADBE Motion",displayName:"Motion",properties:collection([
    param("Position",[0.5,0.5]),param("Scale",100),param("Scale Width",100),
    param("Uniform Scale",true),param("Rotation",0),param("Anchor Point",[0.5,0.5]),
    param("Anti Flicker Filter",0)])},
  {matchName:"AE.ADBE Opacity",displayName:"Opacity",properties:collection([
    param("Opacity",100),param("Blend Mode",0)])}
]);}
const bin={name:"VIBE ▸ FX (auto)",type:"BIN",children:collection([])};
function addBinChild(item){const n=bin.children.numItems;bin.children[n]=item;bin.children.numItems=n+1;}
const sub={nodeId:"sub-1",name:"sub",moveBin(b){addBinChild(this);},deleteBin(){}};
const pi={nodeId:"master",name:"Take.mov",isOffline:()=>false,
  getMediaPath:()=>"F:/Take.mov"};
const donor={nodeId:"donor",name:"Outro.mov",isOffline:()=>false,
  getMediaPath:()=>"F:/Outro.mov",
  createSubClip(...args){subArgs=args;sub.name=args[0];return sub;}};
const base={name:"Take.mov",start:{seconds:10},end:{seconds:14},inPoint:{seconds:2},
  nodeId:"timeline",projectItem:pi,getSpeed:()=>1,isSpeedReversed:()=>false,
  components:neutralComponents()};
const v1={clips:collection([base]),isLocked:()=>false};
const v2={clips:collection([]),isLocked:()=>false,
  overwriteClip(item,start){
    const op={displayName:"Opacidade",setValue(v){opacity=v;}};
    const bm={displayName:"Modo de mesclagem",setValue(v){blend=v;}};
    const comp={matchName:"AE.ADBE Opacity",displayName:"Opacidade",
      properties:collection([op,bm])};
    const placed={name:item.name,start:{seconds:Number(start)},end:{seconds:Number(start)+4},
      inPoint:{seconds:2},projectItem:item,components:collection([comp]),remove(){}};
    this.clips=collection([placed]);
  }};
const videoTracks={numTracks:2,0:v1,1:v2};
const seq={videoTracks,getSettings:()=>({videoFrameRate:{ticks:8467200000}})};
const root={children:collection([pi,donor]),createBin(name){bin.name=name;appendTo(this.children,bin);return bin;}};
ctx.app={enableQE:()=>{},project:{activeSequence:seq,rootItem:root,
  sequences:{numSequences:1,0:seq}}};
const qclip={start:{seconds:10},speed:1,reversed:false,numComponents:0};
ctx.qe={project:{getActiveSequence:()=>({getVideoTrackAt:()=>({numItems:1,getItemAt:()=>qclip})})}};

const result=ctx.fxExposicaoDupla(JSON.stringify({fps:30,preset:"intensa",opacidade:75,
  alvos:[{track:0,clipIndex:0,start:10,nodeId:"master"}],
  doadores:[{orig:"F:/Outro.mov",nodeId:"donor",in:20,out:24,nome:"Outro"}]}));
process.stdout.write(JSON.stringify({result,blend,opacity,audioWrites,
  flags:subArgs&&subArgs.slice(3),sourceIn:subArgs&&subArgs[1].seconds,
  sourceOut:subArgs&&subArgs[2].seconds,placedStart:v2.clips[0]&&v2.clips[0].start.seconds,
  placedEnd:v2.clips[0]&&v2.clips[0].end.seconds,binArrow:bin.name.charCodeAt(13)}));
"""


HARNESS_GATE_TRATAMENTO = r"""
const fs = require("fs");
const vm = require("vm");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, {filename: process.argv[1]});

function collection(items){const c={numItems:items.length};items.forEach((x,i)=>c[i]=x);return c;}
function param(name,value,vary){return {displayName:name,getValue:()=>value,isTimeVarying:()=>!!vary};}
function comp(matchName,displayName,params){return {matchName,displayName,properties:collection(params||[])};}
function clip(comps,projectItem){return {name:"Take.mov",projectItem,
  getSpeed:()=>1,isSpeedReversed:()=>false,components:collection(comps)};}
const motion=comp("AE.ADBE Motion","Motion",[
  param("Position",[0.5,0.5]),param("Scale",100),param("Scale Width",100),
  param("Uniform Scale",true),param("Rotation",0),param("Anchor Point",[0.5,0.5]),
  param("Anti Flicker Filter",0)
]);
const opacity=comp("AE.ADBE Opacity","Opacity",[
  param("Opacity",100),param("Blend Mode",0)
]);
const opacity262=comp("AE.ADBE Opacity","Opacity",[
  param("Opacity",100),param("Blend Mode",18),param("Blend Mode",0)
]);
const opacityTexto=comp("AE.ADBE Opacity","Opacity",[
  param("Opacity",100),param("Blend Mode","Normal")
]);
const opacityScreen=comp("AE.ADBE Opacity","Opacity",[
  param("Opacity",100),param("Blend Mode",22)
]);
const opacityBlendNull=comp("AE.ADBE Opacity","Opacity",[
  param("Opacity",100),param("Blend Mode",null)
]);
const opacityBlendEmpty=comp("AE.ADBE Opacity","Opacity",[
  param("Opacity",100),param("Blend Mode","  ")
]);
const motion262=comp("AE.ADBE Motion","Movimento",[
  param("Posição",[0.5,0.5]),param("Escala",100),param("Dimensionar largura",100),
  param("Dimensionar uniformemente",true),param("Rotação",0),
  param("Ponto de ancoragem",[0.5,0.5]),param("Filtro anti-cintilação",0),
  param("Corte à esquerda",0),param("Corte superior",0),
  param("Corte à direita",0),param("Corte inferior",0)
]);
const motion262Crop=comp("AE.ADBE Motion","Movimento",[
  param("Posição",[0.5,0.5]),param("Escala",100),param("Dimensionar largura",100),
  param("Dimensionar uniformemente",true),param("Rotação",0),
  param("Ponto de ancoragem",[0.5,0.5]),param("Filtro anti-cintilação",0),
  param("Corte à esquerda",12),param("Corte superior",0),
  param("Corte à direita",0),param("Corte inferior",0)
]);
const motionRotationNull=comp("AE.ADBE Motion","Motion",[
  param("Position",[0.5,0.5]),param("Scale",100),param("Scale Width",100),
  param("Uniform Scale",true),param("Rotation",null),param("Anchor Point",[0.5,0.5]),
  param("Anti Flicker Filter",0)
]);
const motionCropNull=comp("AE.ADBE Motion","Movimento",[
  param("Posição",[0.5,0.5]),param("Escala",100),param("Dimensionar largura",100),
  param("Dimensionar uniformemente",true),param("Rotação",0),
  param("Ponto de ancoragem",[0.5,0.5]),param("Filtro anti-cintilação",0),
  param("Corte à esquerda",null),param("Corte superior",0),
  param("Corte à direita",0),param("Corte inferior",0)
]);
const safe=clip([motion,opacity]);
const safe262=clip([motion,opacity262]);
const safeTexto=clip([motion,opacityTexto]);
const screen=clip([motion,opacityScreen]);
const safe262Pt=clip([opacity262,motion262]);
const cropped262Pt=clip([opacity262,motion262Crop]);
const blendNull=clip([motion,opacityBlendNull]);
const blendEmpty=clip([motion,opacityBlendEmpty]);
const rotationNull=clip([motionRotationNull,opacity]);
const cropNull=clip([opacity262,motionCropNull]);
const fx=clip([motion,opacity,comp("AE.ADBE Lumetri","Lumetri Color",[])]);
const moved=clip([comp("AE.ADBE Motion","Motion",[param("Scale",80)]),opacity]);
const keyed=clip([motion,comp("AE.ADBE Opacity","Opacity",[param("Opacity",100,true)])]);
const vazio=clip([]);
const incompleto=clip([comp("AE.ADBE Motion","Motion",[param("Scale",100)]),opacity]);
const pixelMotion=comp("AE.ADBE Motion","Motion",[
  param("Position",[960,540]),param("Scale",100),param("Scale Width",100),
  param("Uniform Scale",true),param("Rotation",0),param("Anchor Point",[1920,1080]),
  param("Anti Flicker Filter",0)
]);
const source3840={getProjectColumnsMetadata:()=>JSON.stringify([
  {ColumnName:"Video Info",ColumnValue:"3840 x 2160 (1.0)"}
])};
const pixelSafe=clip([pixelMotion,opacity],source3840);
const pixelSemFonte=clip([pixelMotion,opacity],{});
const semEstadoKey=clip([comp("AE.ADBE Motion","Motion",[
  {displayName:"Position",getValue:()=>[0.5,0.5]},param("Scale",100),param("Scale Width",100),
  param("Uniform Scale",true),param("Rotation",0),param("Anchor Point",[0.5,0.5]),
  param("Anti Flicker Filter",0)
]),opacity]);
const pontoInvalido=clip([comp("AE.ADBE Motion","Motion",[
  param("Position",["?",0.5]),param("Scale",100),param("Scale Width",100),
  param("Uniform Scale",true),param("Rotation",0),param("Anchor Point",[0.5,0.5]),
  param("Anti Flicker Filter",0)
]),opacity]);
ctx.app={project:{activeSequence:{getSettings:()=>({videoFrameWidth:1920,videoFrameHeight:1080})}}};

let overlayCalls=0, coreClip=null;
ctx._fxCreateVideoOnlyOverlay=()=>{overlayCalls++;throw new Error("nao deveria criar overlay");};
ctx._fxRecipeFlashCore=(c)=>{coreClip=c.cl;return true;};
const estado={adicionados:[],avisos:[]};
const flash=ctx._fxRecipeFlash({cl:fx,qcl:{speed:1,reversed:false},estado});
const rampState={adicionados:[],avisos:[]};
const flashRamp=ctx._fxRecipeFlash({cl:{name:"Take [RAMP]",components:collection([])},
  qcl:{speed:1,reversed:false},estado:rampState});
process.stdout.write(JSON.stringify({
  safe:ctx._fxTratamentoGate(safe),
  safe262:ctx._fxTratamentoGate(safe262),
  safeTexto:ctx._fxTratamentoGate(safeTexto),
  screen:ctx._fxTratamentoGate(screen),
  safe262Pt:ctx._fxTratamentoGate(safe262Pt),
  cropped262Pt:ctx._fxTratamentoGate(cropped262Pt),
  blendNull:ctx._fxTratamentoGate(blendNull),
  blendEmpty:ctx._fxTratamentoGate(blendEmpty),
  rotationNull:ctx._fxTratamentoGate(rotationNull),
  cropNull:ctx._fxTratamentoGate(cropNull),
  fx:ctx._fxTratamentoGate(fx),
  moved:ctx._fxTratamentoGate(moved),
  keyed:ctx._fxTratamentoGate(keyed),
  vazio:ctx._fxTratamentoGate(vazio),
  incompleto:ctx._fxTratamentoGate(incompleto),
  pixelSafe:ctx._fxTratamentoGate(pixelSafe),
  pixelSemFonte:ctx._fxTratamentoGate(pixelSemFonte),
  semEstadoKey:ctx._fxTratamentoGate(semEstadoKey),
  pontoInvalido:ctx._fxTratamentoGate(pontoInvalido),
  flash,flashRamp,rampAviso:rampState.avisos[0],overlayCalls,
  mesmoClip:coreClip===fx,modo:estado.modo
}));
"""


HARNESS_LIMPEZA_OVERLAY = r"""
const fs = require("fs");
const vm = require("vm");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, {filename: process.argv[1]});
ctx.Time=function(){this.seconds=0;};

function collection(items){const c={numItems:items.length};items.forEach((x,i)=>c[i]=x);return c;}
function removeFrom(c,item){
  const kept=[];for(let i=0;i<c.numItems;i++){if(c[i]!==item) kept.push(c[i]);}
  Object.keys(c).forEach((k)=>{if(/^\d+$/.test(k)) delete c[k];});
  kept.forEach((x,i)=>{c[i]=x;});c.numItems=kept.length;
}
function appendTo(c,item){const n=c.numItems;c[n]=item;c.numItems=n+1;}
function param(name,value){return {displayName:name,getValue:()=>value,isTimeVarying:()=>false};}
function neutralComponents(){return collection([
  {matchName:"AE.ADBE Motion",displayName:"Motion",properties:collection([
    param("Position",[0.5,0.5]),param("Scale",100),param("Scale Width",100),
    param("Uniform Scale",true),param("Rotation",0),param("Anchor Point",[0.5,0.5]),
    param("Anti Flicker Filter",0)])},
  {matchName:"AE.ADBE Opacity",displayName:"Opacity",properties:collection([
    param("Opacity",100),param("Blend Mode",0)])}
]);}
function run(removeMode){
  let deleted=0, removed=0;
  const bin={name:"VIBE ▸ FX (auto)",type:"BIN",children:collection([]),deleteBin(){}};
  const sub={nodeId:"sub-cleanup",name:"sub",moveBin(b){
    removeFrom(bin.children,this);appendTo(b.children,this);
  },deleteBin(){}};
  const pi={nodeId:"master",name:"Take.mov",isOffline:()=>false,
    getMediaPath:()=>"F:/Take.mov"};
  const donor={nodeId:"donor",name:"Outro.mov",isOffline:()=>false,
    getMediaPath:()=>"F:/Outro.mov",createSubClip(name){sub.name=name;return sub;}};
  const base={name:"Take.mov",start:{seconds:10},end:{seconds:14},inPoint:{seconds:2},
    nodeId:"timeline",projectItem:pi,getSpeed:()=>1,isSpeedReversed:()=>false,
    components:neutralComponents()};
  const v1={clips:collection([base]),isLocked:()=>false};
  const v2={clips:collection([]),isLocked:()=>false,overwriteClip(item,start){
    const op={displayName:"Opacity",setValue(){}};
    const blend={displayName:"Blend Mode",setValue(){throw new Error("blend bloqueado");}};
    const opacity={matchName:"AE.ADBE Opacity",displayName:"Opacity",
      properties:collection([op,blend])};
    const placed={start:{seconds:Number(start)},end:{seconds:Number(start)+4},
      inPoint:{seconds:2},projectItem:item,components:collection([opacity]),remove(){
        if(removeMode==="throw") throw new Error("remove bloqueado");
        if(removeMode==="noop") return 1;
        removed++;v2.clips=collection([]);return 0;
      }};
    v2.clips=collection([placed]);
  }};
  const seq={videoTracks:{numTracks:2,0:v1,1:v2},
    getSettings:()=>({videoFrameRate:{ticks:8467200000}})};
  const root={children:collection([pi,donor]),createBin(name){
    if(name===ctx.FX_AUTO_BIN){appendTo(this.children,bin);return bin;}
    const trash={nodeId:"trash-"+deleted,name,type:"BIN",children:collection([]),deleteBin(){
      deleted++;removeFrom(root.children,this);
    }};
    appendTo(this.children,trash);return trash;
  }};
  ctx.app={enableQE:()=>{},project:{activeSequence:seq,rootItem:root,
    sequences:{numSequences:1,0:seq}}};
  const qclip={start:{seconds:10},speed:1,reversed:false,numComponents:0};
  ctx.qe={project:{getActiveSequence:()=>({getVideoTrackAt:()=>({numItems:1,getItemAt:()=>qclip})})}};
  const result=ctx.fxExposicaoDupla(JSON.stringify({fps:30,
    alvos:[{track:0,clipIndex:0,start:10,nodeId:"master"}],
    doadores:[{orig:"F:/Outro.mov",nodeId:"donor",in:20,out:24,nome:"Outro"}]}));
  return {result,deleted,removed,clips:v2.clips.numItems};
}
process.stdout.write(JSON.stringify({clean:run("ok"),partial:run("throw"),noop:run("noop")}));
"""


HARNESS_LIMPEZA_PROVENIENCIA = r"""
const fs = require("fs");
const vm = require("vm");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, {filename: process.argv[1]});
function collection(items){const c={numItems:items.length};items.forEach((x,i)=>c[i]=x);return c;}
function removeFrom(c,item){
  const kept=[];
  for(let i=0;i<c.numItems;i++){if(c[i]!==item) kept.push(c[i]);}
  Object.keys(c).forEach((k)=>{if(/^\d+$/.test(k)) delete c[k];});
  kept.forEach((x,i)=>{c[i]=x;});c.numItems=kept.length;
}
function appendTo(c,item){const n=c.numItems;c[n]=item;c.numItems=n+1;}
let foreignDeleted=0, foreignMoved=0, ownedDeleted=0, ownedMoved=0,
  orphanDeleted=0, orphanMoved=0, binDeleted=0;
const foreign={nodeId:"foreign",name:"MASTER_DO_EDITOR.mov",moveBin(){foreignMoved++;},deleteBin(){foreignDeleted++;}};
const owned={nodeId:"owned",name:ctx.FX_AUTO_PREFIX+"overlay",moveBin(b){ownedMoved++;removeFrom(bin.children,this);appendTo(b.children,this);},deleteBin(){ownedDeleted++;}};
const orphan={nodeId:"orphan",name:ctx.FX_AUTO_PREFIX+"fora-da-pasta",moveBin(b){orphanMoved++;removeFrom(root.children,this);appendTo(b.children,this);},deleteBin(){orphanDeleted++;}};
const nested={nodeId:"nested",name:ctx.FX_AUTO_PREFIX+"pasta",type:"BIN",children:collection([]),deleteBin(){binDeleted++;}};
const bin={nodeId:"auto-bin",name:ctx.FX_AUTO_BIN,type:"BIN",children:collection([foreign,owned,nested]),deleteBin(){binDeleted++;}};
const root={children:collection([bin,orphan]),createBin(name){
  const trash={nodeId:"trash-"+binDeleted,name,type:"BIN",children:collection([]),deleteBin(){
    binDeleted++;removeFrom(root.children,this);
  }};
  appendTo(root.children,trash);return trash;
}};
ctx.app={enableQE:()=>{},project:{rootItem:root,sequences:{numSequences:0},
  activeSequence:{getSettings:()=>({videoFrameRate:{ticks:8467200000}})}}};
ctx.qe={project:{getActiveSequence:()=>({})}};
ctx._fxCleanAutoBin(false);
let flashCleanupCalls=0;
ctx._fxCleanAutoBin=()=>{flashCleanupCalls++;};
ctx.fxAplicar(JSON.stringify({familia:"flash",fps:30,intensidade:0,
  alvos:[{track:0,start:1}]}));
process.stdout.write(JSON.stringify({foreignDeleted,foreignMoved,ownedDeleted,ownedMoved,
  orphanDeleted,orphanMoved,binDeleted,flashCleanupCalls}));
"""


def test_efeitos_jsx_tem_sintaxe_javascript_valida():
    script = "new Function(require('fs').readFileSync(process.argv[1], 'utf8'));"
    subprocess.run(
        ["node", "-e", script, str(EFEITOS_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )


def test_flash_so_confirma_keyframes_que_o_premiere_realmente_gravou():
    proc = subprocess.run(
        ["node", "-e", HARNESS_KEYFRAMES_CONFIRMADOS, str(EFEITOS_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    resultado = json.loads(proc.stdout)

    assert resultado["noop"]["ok"] is False
    assert resultado["real"]["ok"] is True
    assert resultado["real"]["gravados"] == 3


def test_efeitos_jsx_preserva_efeitos_manuais_e_liga_parametros_da_ui():
    codigo = EFEITOS_JSX.read_text(encoding="utf-8")

    assert "function fxAplicar(jobJson)" in codigo
    assert "_fxFindAddedComponent(before, domClip, spec, beforeQe, qeClip)" in codigo
    assert "if (_fxValidVideoEffect(fx))" in codigo
    assert "_fxFindComponent(ctx.cl, FX_OPACITY)" in codigo
    assert "ctx.params.repeticoes" in codigo
    assert "ctx.params.textura" in codigo
    assert "ctx.params.passo_frames" in codigo
    assert "params.cromatismo" in codigo
    assert 'matches: ["AE.ADBE Basic 3D"]' in codigo
    assert "_fxSteppedKeys(ctx.win, ctx.fps, stepFrames, [0, 180])" in codigo
    assert 'aplicados: 0, applied: 0, pulados: 0, skipped: 0' in codigo
    assert 'matches: ["AE.Impact_Wonder_Glow_FX", "AE.Mettle SkyBox Glow"]' in codigo
    assert 'matches: ["AE.ADBE Motion Blur"]' in codigo
    assert "function fxExposicaoDupla(jobJson)" in codigo
    assert "createSubClip(artifactName, t0, t1, 0, 1, 0)" in codigo
    assert "_fxSetStatic(blend, 22)" in codigo
    assert 'var FX_AUTO_BIN = "DECUPA.VIDEO \\u25b8 FX (auto)"' in codigo
    assert 'var FX_AUTO_PREFIX = "[DECUPA.VIDEO-FX-AUTO:v1] "' in codigo


def test_efeitos_identifica_instancia_nova_no_meio_no_fim_e_entre_duplicados():
    proc = subprocess.run(
        ["node", "-e", HARNESS_COMPONENTE_NOVO, str(EFEITOS_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    resultado = json.loads(proc.stdout)

    assert resultado == {
        "meio": "novo-meio",
        "fim": "novo-fim",
        "duplicado": "novo-duplicado",
        "duplicadoQe": "novo-duplicado-qe",
    }


def test_efeitos_ignora_wrapper_qe_vazio_e_tenta_o_proximo_alias():
    proc = subprocess.run(
        ["node", "-e", HARNESS_BUSCA_EFEITO, str(EFEITOS_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    resultado = json.loads(proc.stdout)

    assert resultado == {
        "nome": "Lumetri Color",
        "chamadas": ["Nome ausente", "Lumetri Color"],
    }


def test_efeitos_resolve_ocorrencia_por_faixa_e_tempo_e_preserva_pico_no_out():
    proc = subprocess.run(
        ["node", "-e", HARNESS_COMPORTAMENTO, str(EFEITOS_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    resultado = json.loads(proc.stdout)

    assert resultado["porTempo"] == 1
    assert resultado["nodeDiferente"] is None
    assert resultado["semOcorrencia"] is None
    assert resultado["porIndice"] == 1

    win = resultado["win"]
    keys = resultado["keys"]
    assert win["peak"] == win["end"]
    assert win["start"] <= win["keyPeak"] < win["end"]
    assert keys[1]["v"] == 100
    assert keys[1]["t"] < keys[2]["t"]
    assert keys[2]["v"] == 0
    assert any(key["v"] == 100 and key["t"] < win["end"] for key in resultado["bounce"])
    assert resultado["bounce"][-1] == {"t": win["end"], "v": 0}


def test_gate_da_dupla_exposicao_distingue_ramp_reverse_e_velocidade_constante():
    proc = subprocess.run(
        ["node", "-e", HARNESS_GATE_VELOCIDADE, str(EFEITOS_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    resultado = json.loads(proc.stdout)

    assert resultado["normal"] == ""
    assert resultado["rampNome"] == "tem speed ramp"
    assert resultado["reverso"] == "esta ao contrario"
    assert resultado["lento"] == "esta com velocidade alterada"
    assert resultado["remap"] == "tem speed ramp"
    assert resultado["remapDefault"] == ""
    assert resultado["semComponentes"]
    assert resultado["qeSemProva"]
    assert resultado["qeReverseDesconhecido"]
    assert resultado["qeVariavelNumerico"] == "tem speed ramp"


def test_flash_usa_o_trackitem_e_dupla_exposicao_falha_fechado_em_tratamento():
    proc = subprocess.run(
        ["node", "-e", HARNESS_GATE_TRATAMENTO, str(EFEITOS_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    resultado = json.loads(proc.stdout)

    assert resultado["safe"] == ""
    assert resultado["safe262"] == ""
    assert resultado["safeTexto"] == ""
    assert resultado["screen"] == "Opacity foi ajustado"
    assert resultado["safe262Pt"] == ""
    assert resultado["cropped262Pt"] == "Movimento foi ajustado"
    assert resultado["blendNull"] == "Opacity foi ajustado"
    assert resultado["blendEmpty"] == "Opacity foi ajustado"
    assert resultado["rotationNull"] == "Motion foi ajustado"
    assert resultado["cropNull"] == "Movimento foi ajustado"
    assert "efeito/tratamento Lumetri Color" in resultado["fx"]
    assert resultado["moved"] == "Motion foi ajustado"
    assert resultado["keyed"] == "Opacity tem keyframes"
    assert resultado["vazio"]
    assert resultado["incompleto"]
    assert resultado["pixelSafe"] == ""
    assert resultado["pixelSemFonte"] == "Motion foi ajustado"
    assert resultado["semEstadoKey"] == "Motion tem keyframes"
    assert resultado["pontoInvalido"] == "Motion foi ajustado"
    assert resultado["flash"] is True
    assert resultado["flashRamp"] is False
    assert "flash recusado" in resultado["rampAviso"]
    assert resultado["overlayCalls"] == 0
    assert resultado["mesmoClip"] is True
    assert resultado["modo"] == "direto_no_trackitem"


def test_flash_prioriza_levels_e_deixa_lumetri_so_como_fallback():
    fonte = EFEITOS_JSX.read_text(encoding="utf-8")
    inicio = fonte.index("function _fxRecipeFlashCore(ctx)")
    fim = fonte.index("function _fxRecipeFlash(ctx)", inicio)
    receita = fonte[inicio:fim]

    assert receita.index("var levels = _fxTentativaBaseFlash") < receita.index(
        "var lumetri = _fxTentativaBaseFlash"
    ), "Levels precisa ser a primeira assinatura visual do Flash"
    assert "if (!base) {\n    var lumetri" in receita, (
        "Lumetri deve entrar somente quando Levels nao confirmar keyframes"
    )


def test_gate_da_dupla_exposicao_recusa_o_lote_antes_de_qualquer_mutacao():
    proc = subprocess.run(
        ["node", "-e", HARNESS_GATE_TRANSACIONAL, str(EFEITOS_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    resultado = json.loads(proc.stdout)

    assert "nada foi alterado" in resultado["result"]
    assert resultado["bins"] == 0
    assert resultado["subs"] == 0
    assert resultado["tracks"] == 0


def test_dupla_exposicao_cria_overlay_screen_video_only_com_duracao_identica():
    proc = subprocess.run(
        ["node", "-e", HARNESS_EXPOSICAO_SUCESSO, str(EFEITOS_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    resultado = json.loads(proc.stdout)

    assert resultado["result"].startswith("OK ")
    assert resultado["flags"] == [0, 1, 0]
    assert resultado["sourceIn"] == 20
    assert resultado["sourceOut"] == 24
    assert resultado["placedStart"] == 10
    assert resultado["placedEnd"] == 14
    assert resultado["blend"] == 22
    assert resultado["opacity"] == 75
    assert resultado["audioWrites"] == 0
    assert resultado["binArrow"] == 9656

    payload = json.loads(resultado["result"].removeprefix("OK "))
    assert payload["origemOverlay"] == "outro_take"
    assert payload["clonouTrackItem"] is False
    assert "outro take" in payload["avisos"][0]


def test_falha_intermediaria_limpa_overlay_e_retorna_residuo_como_parcial():
    proc = subprocess.run(
        ["node", "-e", HARNESS_LIMPEZA_OVERLAY, str(EFEITOS_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    resultado = json.loads(proc.stdout)

    clean = resultado["clean"]
    assert clean["result"].startswith("ERRO ")
    assert "reverti os overlays deste lote" in clean["result"]
    assert clean["removed"] == 1
    assert clean["deleted"] >= 1
    assert clean["clips"] == 0

    partial = resultado["partial"]
    assert partial["result"].startswith("OK ")
    payload = json.loads(partial["result"].removeprefix("OK "))
    assert payload["parcial"] is True
    assert payload["aplicados"] == 1
    assert payload["incompletos"] == 1
    assert payload["residuosTimeline"] == 1
    assert "ainda aparecem na timeline" in payload["avisos"][0]
    assert partial["removed"] == 0
    assert partial["clips"] == 1

    noop = resultado["noop"]
    assert noop["result"].startswith("OK ")
    noop_payload = json.loads(noop["result"].removeprefix("OK "))
    assert noop_payload["parcial"] is True
    assert noop_payload["residuosTimeline"] == 1
    assert noop["clips"] == 1


def test_limpeza_so_remove_artefato_vibe_e_flash_direto_nao_varre_a_pasta():
    proc = subprocess.run(
        ["node", "-e", HARNESS_LIMPEZA_PROVENIENCIA, str(EFEITOS_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    resultado = json.loads(proc.stdout)

    assert resultado["foreignDeleted"] == 0
    assert resultado["foreignMoved"] == 0
    assert resultado["ownedDeleted"] == 0
    assert resultado["ownedMoved"] == 1
    assert resultado["orphanDeleted"] == 0
    assert resultado["orphanMoved"] == 1
    assert resultado["binDeleted"] == 2
    assert resultado["flashCleanupCalls"] == 0


# Os 3 achados da auditoria do gpt-5.6-sol (2026-07-14). Cada um destes testes falha no codigo
# de antes: a ancora "meio" nao existia, o parametro de grupo era resolvido por "contem" (podia
# pegar o filho) e a receita do glitch comemorava sucesso quando o Premiere recusava ligar o
# grupo — o efeito entrava na pilha do clipe e nao mudava um pixel.
HARNESS_ANCORA_MEIO = r"""
const fs = require("fs");
const vm = require("vm");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, {filename: process.argv[1]});

const clipe = {start: {seconds: 10}, end: {seconds: 14}, inPoint: {seconds: 0}};
function pico(ancora) {
  return ctx._fxWindow({ancora: ancora}, {}, clipe, {}, 30, 8).peak;
}
process.stdout.write(JSON.stringify({
  entrada: pico("entrada"),
  meio: pico("meio"),
  centro: pico("centro"),
  fim: pico("fim"),
  omisso: pico(""),
  playhead: ctx._fxWindow({ancora: "playhead", playhead: 11}, {}, clipe, {}, 30, 8).peak,
  conhecidas: {
    meio: ctx._fxAncoraConhecida("meio"),
    Meio: ctx._fxAncoraConhecida("Meio"),
    vazia: ctx._fxAncoraConhecida(""),
    lixo: ctx._fxAncoraConhecida("banana")
  }
}));
"""


HARNESS_PARAM_NOME_EXATO = r"""
const fs = require("fs");
const vm = require("vm");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, {filename: process.argv[1]});

// A ordem REAL medida no PP 26.2 em portugues (docs/uxp/evidencias/sonda-remocao-keyframes-26.2.json),
// com o grupo antes dos filhos — e a ordem invertida, que o host tem todo o direito de usar.
const DISTORCAO = "Distorção";
const DISTORCAO_COR = "Distorção de cor";
const RUIDO = "Ruído";
const RUIDO_COR = "Ruído de Cor";
const RUIDO_INT = "Intensidade do ruído";

function propriedades(nomes) {
  const props = {numItems: nomes.length};
  nomes.forEach((displayName, i) => { props[i] = {displayName: displayName, id: i}; });
  return {properties: props};
}
const naOrdemDoHost = propriedades(
  ["Amplitude mestre", DISTORCAO, DISTORCAO_COR, RUIDO, RUIDO_INT, RUIDO_COR]
);
const invertido = propriedades(
  ["Amplitude mestre", DISTORCAO_COR, DISTORCAO, RUIDO_COR, RUIDO_INT, RUIDO]
);
function achar(comp, i, nomes) {
  const p = ctx._fxParam(comp, i, nomes);
  return p ? p.displayName : null;
}
process.stdout.write(JSON.stringify({
  hostDistorcao: achar(naOrdemDoHost, 1, ["Distortion", DISTORCAO, "Distorsion"]),
  hostRuido: achar(naOrdemDoHost, 3, ["Noise", RUIDO, "Ruido"]),
  invDistorcao: achar(invertido, 2, ["Distortion", DISTORCAO, "Distorsion"]),
  invRuido: achar(invertido, 5, ["Noise", RUIDO, "Ruido"]),
  porIndiceQuandoNomeNaoBate: achar(naOrdemDoHost, 4, ["Noise Strength", "Intensidade de ruido"])
}));
"""


HARNESS_GLITCH_TOGGLES = r"""
const fs = require("fs");
const vm = require("vm");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, {filename: process.argv[1]});

// O ExtendScript tem a classe Time; o Node nao. Sem isto, _fxSetKey estoura.
ctx.Time = function Time() { this.seconds = 0; };

// Os nomes REAIS dos parametros do VR Digital Glitch, medidos ao vivo no PP 26.2 (pt-BR).
const DISTORCAO = "Distorção";
const RUIDO = "Ruído";
const NOMES = [
  "Propriedades de VR automáticas", "Layout de quadro", "Campo de visão horizontal",
  "Campo de visão vertical", "Ponto de interesse", "Escala de POI", "Aspecto de POI",
  "Amplitude mestre", DISTORCAO, "Distorção de cor",
  "Distorção geométrica em X", "Distorção geométrica em Y",
  "Distorção geométrica em Z", "Complexidade da distorção",
  "Taxa de distorção", "Evolução da distorção",
  "Evolução de cor", "Transformar", "Escala X", "Escala Y", "Escala Z",
  "Traduzir X", "Traduzir Y", "Traduzir Z", "", "Subconfigurações",
  "Subinfluência", "Subdimensionamento", "", "", RUIDO,
  "Intensidade do ruído", "Quantidade de ruído", "Escala de ruído",
  "Evolução de ruído", "Ruído de Cor", "",
  "Distribuição aleatória"
];

function componente(recusa) {
  const escritos = {};
  const props = {numItems: NOMES.length};
  NOMES.forEach((displayName, i) => {
    props[i] = {
      displayName: displayName,
      setValue: function (v) {
        if (recusa.indexOf(displayName) >= 0) { throw new Error("Invalid parameter."); }
        escritos[displayName] = v;
      },
      setTimeVarying: function () {},
      addKey: function () {},
      setValueAtKey: function (t, v) { escritos[displayName + "@kf"] = v; }
    };
  });
  return {comp: {properties: props, matchName: "AE.Mettle SkyBox Digital Glitch"}, escritos: escritos};
}

function rodar(recusa) {
  const alvo = componente(recusa);
  const estado = {adicionados: [], reutilizados: [], avisos: []};
  const usouReserva = [];
  // So o VR Digital Glitch existe neste host de teste. Qualquer outro pedido = reserva.
  ctx._fxEnsureComponent = function (cl, qcl, spec) {
    if (!spec || spec.matches.indexOf("AE.Mettle SkyBox Digital Glitch") < 0) {
      usouReserva.push(spec ? spec.id : "?");
      return null;
    }
    return alvo.comp;
  };
  const cl = {start: {seconds: 0}, end: {seconds: 4}, inPoint: {seconds: 0}};
  const win = ctx._fxWindow({ancora: "entrada"}, {}, cl, {}, 30, 8);
  const ok = ctx._fxRecipeGlitch({
    job: {}, alvo: {}, cl: cl, qcl: null, params: {}, preset: "pulso",
    strength: 1, fps: 30, win: win, estado: estado
  });
  return {ok: ok, escritos: alvo.escritos, avisos: estado.avisos, usouReserva: usouReserva};
}

process.stdout.write(JSON.stringify({
  feliz: rodar([]),
  semDistorcao: rodar([DISTORCAO]),
  semRuido: rodar([RUIDO])
}));
"""

DISTORCAO = "Distorção"
RUIDO = "Ruído"


def test_ancora_meio_e_escolha_e_valor_desconhecido_nao_passa_calado():
    proc = subprocess.run(
        ["node", "-e", HARNESS_ANCORA_MEIO, str(EFEITOS_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True, encoding="utf-8",
    )
    r = json.loads(proc.stdout)

    # Clipe de 10 s a 14 s, janela de 8 quadros a 30 fps.
    assert r["entrada"] == 10
    assert r["meio"] == 12
    assert r["centro"] == 12
    assert r["fim"] == 14
    assert r["omisso"] == 12  # o meio sempre foi o default historico — isso nao mudou
    assert r["playhead"] == 11

    assert r["conhecidas"] == {"meio": True, "Meio": True, "vazia": True, "lixo": False}


def test_param_de_grupo_resolve_pelo_nome_exato_antes_de_aceitar_o_filho():
    proc = subprocess.run(
        ["node", "-e", HARNESS_PARAM_NOME_EXATO, str(EFEITOS_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True, encoding="utf-8",
    )
    r = json.loads(proc.stdout)

    assert r["hostDistorcao"] == DISTORCAO
    assert r["hostRuido"] == RUIDO
    # Aqui morava a bomba: com o filho vindo primeiro, o "contem" pegava "Distorcao de cor" e
    # "Ruido de Cor" — os grupos nunca ligavam e o glitch nao mudava um pixel.
    assert r["invDistorcao"] == DISTORCAO
    assert r["invRuido"] == RUIDO
    # Nome que nao bate com nada continua caindo no indice.
    assert r["porIndiceQuandoNomeNaoBate"] == "Intensidade do ruído"


def test_glitch_liga_os_grupos_e_nao_comemora_quando_o_premiere_recusa():
    proc = subprocess.run(
        ["node", "-e", HARNESS_GLITCH_TOGGLES, str(EFEITOS_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True, encoding="utf-8",
    )
    r = json.loads(proc.stdout)

    feliz = r["feliz"]
    assert feliz["ok"] is True
    assert feliz["escritos"][DISTORCAO] is True   # o grupo que faz o efeito existir
    assert feliz["escritos"][RUIDO] is True       # o preset "pulso" tambem usa o granulado
    assert "Amplitude mestre@kf" in feliz["escritos"]
    assert feliz["avisos"] == []
    assert feliz["usouReserva"] == []

    # Grupo recusado = nao ha glitch. Nao pode devolver sucesso: cai na reserva e avisa.
    sem = r["semDistorcao"]
    assert sem["usouReserva"], "deveria ter caido no Mosaic + Noise"
    assert any("Distorcao" in a for a in sem["avisos"])

    # Ruido recusado e so um aviso: a distorcao (que e o glitch de verdade) continua de pe.
    ruido = r["semRuido"]
    assert ruido["ok"] is True
    assert ruido["escritos"][DISTORCAO] is True
    assert any("Ruido" in a for a in ruido["avisos"])
