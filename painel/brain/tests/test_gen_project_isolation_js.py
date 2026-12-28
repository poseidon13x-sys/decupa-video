# -*- coding: utf-8 -*-
"""Transicao IA nao pode atravessar a fronteira entre projetos/sequencias."""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
GEN_PROMPT = V4 / "gen-prompt.js"
GEN_ESTADO = V4 / "gen-estado.js"
GEN = V4 / "gen.js"
GEN_JSX = RAIZ / "jsx" / "gen.jsx"


def _node(harness, *arquivos):
    resultado = subprocess.run(
        ["node", "-e", harness, *(str(a) for a in arquivos)],
        cwd=RAIZ,
        check=False,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert resultado.returncode == 0, resultado.stderr or resultado.stdout


def test_troca_de_projeto_invalida_resposta_atrasada_e_retoma_pendente_correta():
    harness = r'''
const assert = require("assert"), fsNode = require("fs"), vm = require("vm");

let agora = 1000, proximoTimer = 1, timers = {}, projeto = {
  id:"projeto-A", pasta:"C:/PROJETOS/A", seq:"seq-A", nome:"A"
};
const arquivos = {}, memorias = {}, eventos = [], custos = [], tentativasCusto = [], downloads = [];
let falharCusto020UmaVez = true;
const ouvintesContexto = [], capturas = [], chamadasJsx = [];
const consultas = {"projeto-A":0, "projeto-B":0};
const consultaPendenteA = {}, consultaPendenteB = {};
const downloadPendenteB = {};
let segurarProximoDownloadB = false;
consultaPendenteA.promise = new Promise((resolve, reject) => {
  consultaPendenteA.resolve = resolve; consultaPendenteA.reject = reject;
});
consultaPendenteB.promise = new Promise((resolve, reject) => {
  consultaPendenteB.resolve = resolve; consultaPendenteB.reject = reject;
});
downloadPendenteB.promise = new Promise((resolve, reject) => {
  downloadPendenteB.resolve = resolve; downloadPendenteB.reject = reject;
});

function setTimeoutFalso(fn, ms) {
  const id = proximoTimer++;
  timers[id] = {fn:fn, ms:Number(ms)||0, projeto:projeto.id};
  return id;
}
function clearTimeoutFalso(id) { delete timers[id]; }
function rodarTimers(ms, dono) {
  const ids = Object.keys(timers).map(Number).filter(id =>
    timers[id] && timers[id].ms === ms && (!dono || timers[id].projeto === dono));
  ids.forEach(id => { const t = timers[id]; delete timers[id]; t.fn(); });
}
function rodarUmTimer(ms, dono) {
  const id = Object.keys(timers).map(Number).filter(id =>
    timers[id] && timers[id].ms === ms && (!dono || timers[id].projeto === dono))[0];
  if (id) { const t = timers[id]; delete timers[id]; t.fn(); }
}
async function respirar() {
  for (let i=0; i<8; i+=1) await Promise.resolve();
}
function trocar(novo) {
  ouvintesContexto.slice().forEach(fn => fn({tipo:"projeto-trocando", projectId:novo.id}));
  projeto = novo;
  ouvintesContexto.slice().forEach(fn => fn({tipo:"projeto-pronto", projectId:novo.id}));
}

const fsFalso = {
  readFileSync:function(path) {
    if (!Object.prototype.hasOwnProperty.call(arquivos,path)) {
      const e = new Error("nao existe"); e.code = "ENOENT"; throw e;
    }
    return arquivos[path];
  },
  writeFileSync:function(path,conteudo) { arquivos[path] = String(conteudo); },
  mkdirSync:function(){}, existsSync:function(path){return Object.prototype.hasOwnProperty.call(arquivos,path);}
};

function clienteDoProjeto(id) {
  return {
    listarModelosVideo:function(){ return Promise.resolve([{
      id:"video/teste", name:"Video teste",
      supported_frame_images:["first_frame","last_frame"],
      supported_resolutions:["720p"], supported_durations:[4],
      supported_aspect_ratios:["16:9"], pricing_skus:{duration_seconds:"0.01"}
    }]); },
    listarModelosVisao:function(){ return Promise.resolve([]); },
    criarVideo:function(){ return Promise.resolve({id:"or-"+id, status:"pending"}); },
    consultarVideo:function(){
      consultas[id] += 1;
      if (id === "projeto-A" && consultas[id] === 1) return consultaPendenteA.promise;
      if (id === "projeto-B" && consultas[id] === 1) return consultaPendenteB.promise;
      return Promise.resolve({id:"or-"+id,status:"completed",unsigned_urls:["mock://"+id],usage:{cost:0.25}});
    },
    baixarVideo:function(url,destino){
      downloads.push({id:id,url:url,destino:destino});
      if (id === "projeto-B" && segurarProximoDownloadB) {
        segurarProximoDownloadB = false; return downloadPendenteB.promise;
      }
      return Promise.resolve(destino);
    }
  };
}

const VIBE = {
  config:{TMP:"C:/TMP"}, env:{isCEP:true,fs:fsFalso},
  gen:{api:{criarCliente:function(){return clienteDoProjeto(projeto.id);},transportNode:function(){return function(){};}}},
  ajustes:{lerChave:function(){return "chave-teste";}},
  custos:{registrar:function(item){
    tentativasCusto.push({projeto:projeto.id,item:item});
    if (item.valor === 0.20 && falharCusto020UmaVez) {
      falharCusto020UmaVez = false; return Promise.resolve(false);
    }
    custos.push({projeto:projeto.id,item:item}); return Promise.resolve(true);
  }},
  ui:{toast:function(msg,tipo){eventos.push({tipo:"toast",msg:msg,projeto:projeto.id});}},
  ponte:{
    projetoInfo:function(){return Promise.resolve({id:projeto.id,path:projeto.pasta+"/edicao.prproj"});},
    pastaTrabalho:function(){return projeto.pasta;},
    projetoAtual:function(){return {id:projeto.id};},
    lerMemoria:function(){return memorias[projeto.id] || {};},
    salvarMemoria:function(patch){
      memorias[projeto.id] = Object.assign({},memorias[projeto.id]||{},patch); return memorias[projeto.id];
    },
    evalJsx:function(nome,args){
      chamadasJsx.push({nome:nome,args:args,projeto:projeto.id});
      if (nome === "genInfo") return Promise.resolve("OK "+JSON.stringify({
        projeto:projeto.id,sequencia:projeto.nome,sequenceID:projeto.seq,
        fps:30,largura:1920,altura:1080,timebase:"8467200000"
      }));
      if (nome === "editarDumpTimeline") return Promise.resolve("OK "+JSON.stringify({seq:{
        sequenceID:projeto.seq,nome:projeto.nome,w:1920,h:1080,fps:30
      }}));
      if (nome === "genInserir") return Promise.resolve("OK {\"track\":2,\"inicioSeg\":1}");
      throw new Error("JSX inesperado: "+nome);
    },
    jsonDe:function(raw){return JSON.parse(String(raw).replace(/^OK\s+/,""));}
  },
  sequenceContext:{
    assinar:function(fn){ouvintesContexto.push(fn);return function(){};},
    capturar:function(acao){
      capturas.push({acao:acao,projeto:projeto.id,seq:projeto.seq});
      return Promise.resolve({projectId:projeto.id,sequenceID:projeto.seq,nome:projeto.nome});
    }
  }
};

function Imagem(){this.width=1920;this.height=1080;}
Object.defineProperty(Imagem.prototype,"src",{set:function(){this.onload();}});
const document = {getElementById:function(){return null;},createElement:function(tag){
  if(tag === "canvas") return {width:0,height:0,getContext:function(){return {drawImage:function(){}};},
    toDataURL:function(){return "data:image/jpeg;base64,QUJD";}};
  return {setAttribute:function(){},appendChild:function(){},addEventListener:function(){},style:{}};
}};
const sandbox = {window:{VIBE:VIBE,cep_node:{require:function(){return {}; }},Image:Imagem,document:document},
  document:document,console:console,Promise:Promise,JSON:JSON,Object:Object,Array:Array,Number:Number,
  String:String,Error:Error,Math:Math,Date:{now:function(){agora+=1;return agora;}},RegExp:RegExp,
  isFinite:isFinite,parseFloat:parseFloat,parseInt:parseInt,encodeURI:encodeURI,
  setTimeout:setTimeoutFalso,clearTimeout:clearTimeoutFalso};
vm.createContext(sandbox);
vm.runInContext(fsNode.readFileSync(process.argv[1],"utf8"),sandbox,{filename:process.argv[1]});
vm.runInContext(fsNode.readFileSync(process.argv[2],"utf8"),sandbox,{filename:process.argv[2]});
vm.runInContext(fsNode.readFileSync(process.argv[3],"utf8"),sandbox,{filename:process.argv[3]});

(async function(){
  rodarTimers(0);
  await respirar();
  await VIBE.gen.runtime.iniciar();
  VIBE.gen.runtime.assinar(function(evento){eventos.push({tipo:evento.tipo,
    jobProject:evento.dados&&evento.dados.projectId||"",projeto:projeto.id});});
  let estado = VIBE.gen.runtime.estado();
  estado.slotIn={png:"C:/PROJETOS/A/in.png",ticks:"100",track:0};
  estado.slotOut={png:"C:/PROJETOS/A/out.png",ticks:"200",track:0};
  estado.corte={corteTicks:"150",trackTopo:0};
  estado.prompt="ponte A"; estado.modeloVideo="video/teste"; estado.resolucao="720p"; estado.duracao=4;
  const jobA = await VIBE.gen.runtime.gerar();
  estado.prompt="ponte A reserva";
  const jobATimer = await VIBE.gen.runtime.gerar();
  rodarUmTimer(15000,"projeto-A");
  await respirar();
  assert.strictEqual(consultas["projeto-A"],1,"o polling de A precisa estar realmente em voo");
  assert.strictEqual(Object.keys(timers).filter(id=>timers[id].projeto==="projeto-A").length,1,
    "o segundo polling de A precisa continuar agendado antes da troca");

  trocar({id:"projeto-B",pasta:"C:/PROJETOS/B",seq:"seq-B",nome:"B"});
  assert.strictEqual(Object.keys(timers).filter(id=>timers[id].projeto==="projeto-A").length,0,
    "trocar de projeto precisa cancelar os timers ainda agendados por A");
  await respirar();
  await VIBE.gen.runtime.iniciar();
  assert.strictEqual(JSON.stringify(VIBE.gen.runtime.listarJobs()),"[]","B nao pode enxergar o jobs.json de A");
  estado = VIBE.gen.runtime.estado();
  assert.strictEqual(estado.slotIn,null,"a tela de B nao pode herdar o frame IN de A");
  estado.slotIn={png:"C:/PROJETOS/B/in.png",ticks:"300",track:1};
  estado.slotOut={png:"C:/PROJETOS/B/out.png",ticks:"400",track:1};
  estado.corte={corteTicks:"350",trackTopo:1};
  estado.prompt="ponte B descartada"; estado.modeloVideo="video/teste"; estado.resolucao="720p"; estado.duracao=4;
  const jobDescartado = await VIBE.gen.runtime.gerar();
  rodarTimers(15000,"projeto-B");
  await respirar();
  assert.strictEqual(consultas["projeto-B"],1,"o descarte precisa acontecer com polling realmente em voo");
  await VIBE.gen.runtime.descartar(jobDescartado);
  consultaPendenteB.resolve({id:"or-projeto-B",status:"completed",unsigned_urls:["mock://B-descartada"],usage:{cost:0.20}});
  await respirar();
  assert.strictEqual(VIBE.gen.runtime.listarJobs().filter(j=>j.id===jobDescartado.id)[0].status,"discarded",
    "resposta em voo não pode ressuscitar geração descartada");
  assert.strictEqual(downloads.filter(d=>d.id==="projeto-B").length,0,
    "geração descartada antes da conclusão não deve baixar prévia");
  assert.strictEqual(custos.filter(c=>c.item.referencia===jobDescartado.id).length,0,
    "falha do livro-razão não pode ser marcada como custo gravado");
  assert.strictEqual(VIBE.gen.runtime.listarJobs().filter(j=>j.id===jobDescartado.id)[0].custoRegistrado,false);

  estado.prompt="ponte B descartada no download";
  segurarProximoDownloadB = true;
  const jobDownloadDescartado = await VIBE.gen.runtime.gerar();
  rodarTimers(15000,"projeto-B");
  await respirar();
  assert.strictEqual(downloads.filter(d=>d.id==="projeto-B").length,1,
    "o segundo descarte precisa acontecer com download realmente em voo");
  await VIBE.gen.runtime.descartar(jobDownloadDescartado);
  downloadPendenteB.resolve("C:/PROJETOS/B/gen/geracoes/descartada.mp4");
  await respirar();
  assert.strictEqual(VIBE.gen.runtime.listarJobs().filter(j=>j.id===jobDownloadDescartado.id)[0].status,"discarded",
    "download que termina depois do descarte não pode marcar completed");
  assert.strictEqual(VIBE.gen.runtime.listarJobs().filter(j=>j.id===jobDownloadDescartado.id)[0].custoRegistrado,true);
  assert.strictEqual(custos.filter(c=>c.item.referencia===jobDownloadDescartado.id&&c.item.valor===0.25).length,1,
    "descartar durante o download mantém o custo real sem ressuscitar a prévia");

  estado.prompt="ponte B pronta e descartada";
  const jobProntoDescartado = await VIBE.gen.runtime.gerar();
  rodarTimers(15000,"projeto-B");
  await respirar();
  assert.strictEqual(VIBE.gen.runtime.listarJobs().filter(j=>j.id===jobProntoDescartado.id)[0].status,"completed");
  await VIBE.gen.runtime.descartar(jobProntoDescartado);
  const insercoesAntesDoBloqueio = chamadasJsx.filter(c=>c.nome==="genInserir").length;
  await assert.rejects(VIBE.gen.runtime.inserir(jobProntoDescartado),/descartad/i,
    "uma geração pronta que foi descartada não pode ser inserida");
  assert.throws(()=>VIBE.gen.runtime.reabrir(jobProntoDescartado),/descartad/i,
    "uma geração descartada não pode voltar ao editor");
  assert.strictEqual(chamadasJsx.filter(c=>c.nome==="genInserir").length,insercoesAntesDoBloqueio,
    "o bloqueio de descartada precisa acontecer antes de chamar o Premiere");

  estado.prompt="ponte B";
  const jobB = await VIBE.gen.runtime.gerar();
  rodarTimers(15000,"projeto-B");
  await respirar();
  const jobBConcluido = VIBE.gen.runtime.listarJobs().filter(j=>j.id===jobB.id)[0];
  assert.strictEqual(jobBConcluido.status,"completed");
  assert.strictEqual(jobBConcluido.custoRegistrado,true);
  assert.ok(jobBConcluido.mp4.indexOf("C:/PROJETOS/B/gen/geracoes/")===0);
  assert.strictEqual(custos.filter(c=>c.item.referencia===jobB.id).length,1,
    "cada job concluído registra o custo uma vez");

  const sucessosAntes = eventos.filter(e=>e.tipo==="toast" && /inserida/.test(e.msg)).length;
  consultaPendenteA.resolve({id:"or-projeto-A",status:"completed",unsigned_urls:["mock://A"],usage:{cost:9.99}});
  await respirar();
  assert.strictEqual(VIBE.gen.runtime.listarJobs().length,4,"a resposta atrasada de A nao entra no historico de B");
  assert.ok(VIBE.gen.runtime.listarJobs().some(j=>j.id===jobB.id));
  assert.strictEqual(downloads.filter(d=>d.id==="projeto-A").length,0,"A nao baixa arquivo depois da troca");
  assert.strictEqual(custos.filter(c=>c.item.valor===9.99).length,0,"o custo atrasado de A nao cai em B");
  assert.strictEqual(eventos.filter(e=>e.tipo==="concluido"&&e.jobProject==="projeto-A").length,0,
    "a resposta atrasada de A nao pode anunciar sucesso enquanto B esta ativo");
  assert.strictEqual(eventos.filter(e=>e.tipo==="toast" && /inserida/.test(e.msg)).length,sucessosAntes);

  await VIBE.gen.runtime.inserir(jobB);
  const inserir = chamadasJsx.filter(c=>c.nome==="genInserir").pop();
  assert.strictEqual(capturas[capturas.length-1].acao,"Inserir Transicao IA");
  assert.strictEqual(inserir.args[4],"seq-B","o JSX recebe a sequencia fotografada na hora da insercao");
  const jobsBPath = "C:/PROJETOS/B/gen/jobs.json";
  const jobsBDisco = JSON.parse(arquivos[jobsBPath]);
  jobsBDisco.filter(j=>j.id===jobB.id)[0].custoRegistrado = false;
  arquivos[jobsBPath] = JSON.stringify(jobsBDisco,null,2);
  for (let i=custos.length-1;i>=0;i-=1) {
    if (custos[i].item.referencia===jobB.id) custos.splice(i,1);
  }

  trocar({id:"projeto-A",pasta:"C:/PROJETOS/A",seq:"seq-A",nome:"A"});
  await respirar();
  await VIBE.gen.runtime.iniciar();
  const listaA = VIBE.gen.runtime.listarJobs();
  assert.strictEqual(listaA.length,2);
  assert.ok(listaA.some(j=>j.id===jobA.id));
  assert.ok(listaA.some(j=>j.id===jobATimer.id));
  assert.ok(listaA.every(j=>j.status==="pending" || j.status==="in_progress"));
  rodarTimers(15000,"projeto-A");
  await respirar();
  assert.ok(VIBE.gen.runtime.listarJobs().every(j=>j.status==="completed"),
    "ao voltar para A, as pendencias persistidas devem retomar no store de A");
  assert.ok(VIBE.gen.runtime.listarJobs().every(j=>j.mp4.indexOf("C:/PROJETOS/A/gen/geracoes/")===0));

  trocar({id:"projeto-B",pasta:"C:/PROJETOS/B",seq:"seq-B",nome:"B"});
  await respirar();
  await VIBE.gen.runtime.iniciar();
  const custoRetomado = VIBE.gen.runtime.listarJobs().filter(j=>j.id===jobDescartado.id)[0];
  assert.strictEqual(custoRetomado.status,"discarded");
  assert.strictEqual(custoRetomado.custoRegistrado,true,
    "reabrir o projeto precisa retomar o custo que falhou sem ressuscitar a prévia");
  assert.strictEqual(custos.filter(c=>c.item.referencia===jobDescartado.id).length,1);
  assert.strictEqual(tentativasCusto.filter(c=>c.item.referencia===jobDescartado.id).length,2,
    "o custo falho é tentado novamente com a mesma chave idempotente");
  const inseridoRetomado = VIBE.gen.runtime.listarJobs().filter(j=>j.id===jobB.id)[0];
  assert.strictEqual(inseridoRetomado.status,"inserted");
  assert.strictEqual(inseridoRetomado.custoRegistrado,true,
    "job já inserido também precisa retomar o custo pendente");
  assert.strictEqual(custos.filter(c=>c.item.referencia===jobB.id).length,1);

  const paths = Object.keys(arquivos);
  assert.ok(paths.includes("C:/PROJETOS/A/gen/jobs.json"));
  assert.ok(paths.includes("C:/PROJETOS/B/gen/jobs.json"));
  assert.notStrictEqual(arquivos["C:/PROJETOS/A/gen/jobs.json"],arquivos["C:/PROJETOS/B/gen/jobs.json"]);
})().catch(function(e){console.error(e);process.exitCode=1;});
'''
    _node(harness, GEN_PROMPT, GEN_ESTADO, GEN)


def test_jsx_recusa_insercao_se_a_sequencia_ativa_nao_for_a_fotografada():
    harness = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
let mutacoes=0;
const seq={sequenceID:"seq-B",name:"B",videoTracks:{numTracks:1,0:{clips:{numItems:0}}}};
const root={children:{numItems:0},createBin:function(){mutacoes+=1;return {children:{numItems:0}};}};
const sandbox={app:{project:{activeSequence:seq,rootItem:root,importFiles:function(){mutacoes+=1;return true;}}},
  qe:{project:{getActiveSequence:function(){return {addTracks:function(){mutacoes+=1;}};}}},String:String,
  Number:Number,Math:Math,parseFloat:parseFloat,parseInt:parseInt,isNaN:isNaN,File:function(){}};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox,{filename:process.argv[1]});
const resposta=sandbox.genInserir("C:/A/video.mp4","100",4,0,"seq-A");
assert.ok(/^ERRO /.test(resposta),resposta);
assert.ok(/sequencia mudou|sequência mudou/i.test(resposta),resposta);
assert.strictEqual(mutacoes,0,"a recusa precisa acontecer antes de criar bin, importar ou alterar tracks");
'''
    _node(harness, GEN_JSX)
