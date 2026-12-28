# -*- coding: utf-8 -*-
"""Fatia 9D: Diretor, markers, quantização, prévia e dívida de mídia.

Os módulos JavaScript/JSX reais rodam no Node. Os harnesses não abrem Adobe,
não leem projeto do editor e não escrevem fora do repositório.
"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
FLUXO = V4 / "fluxo.js"
PREVIA = V4 / "previa.js"
SOM = V4 / "som.js"
LIVRE = V4 / "livre.js"
EDITAR = RAIZ / "jsx" / "editar.jsx"
MIDIA = RAIZ / "jsx" / "midia.jsx"


def _node(script: str, *arquivos: Path) -> str:
    resultado = subprocess.run(
        ["node", "-e", script, *(str(a) for a in arquivos)],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=30,
        check=False,
    )
    assert resultado.returncode == 0, resultado.stdout + resultado.stderr
    return resultado.stdout.strip()


FLUXO_PURO = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const VIBE={estacoes:{},views:{},config:{PROJECT:"C:/repo"},ui:{},icons:{},estado:{},
  fila:{},proxyVigia:{},briefing:{},env:{},
  previaDiretor:{estimativaCortes:function(d,c){return Math.max(1,Math.round(Number(d)*Number(c)/60));}},
  ponte:{CANCELADO:{}}};
const contexto={window:{VIBE},document:{},console,Promise,JSON,Object,Array,Number,String,
  Boolean,Math,Date,RegExp,Error,isFinite,parseInt,parseFloat,
  setTimeout:()=>0,clearTimeout:()=>{},setInterval:()=>0,clearInterval:()=>{}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
const D=VIBE.montagemUI;
const mem={
  diretorCutOrigin:"musica",
  diretorCutOriginPorSequencia:{"seq-A":"markers","seq-B":"musica"},
  camadas:[
    {id:"mk-A",tipoGrade:"markers",cutTimes:[0,1,2,3,4,5,6],sequenceId:"seq-A",primeiraBatida:0},
    {id:"mus-B",bpm:128,sequenceId:"seq-B",primeiraBatida:0}
  ]
};
assert.strictEqual(D.origemInicialDiretor({cutOrigin:"musica"},mem,"seq-A",false),"markers",
  "o rascunho velho venceu a grade de markers da sequência A");
assert.strictEqual(D.origemInicialDiretor({cutOrigin:"markers"},mem,"seq-B",false),"musica",
  "o rascunho velho venceu a grade musical da sequência B");
assert.strictEqual(D.origemInicialDiretor({cutOrigin:"markers"},{camadas:[
  {id:"mus-C",bpm:120,sequenceId:"seq-C",primeiraBatida:0}
]},"seq-C",false),"musica","uma origem inexistente não pode abrir com conta zero");
console.log("OK");
"""


def test_diretor_escolhe_a_origem_salva_na_sequencia_e_nao_o_rascunho_velho():
    assert _node(FLUXO_PURO, FLUXO) == "OK"


def test_diretor_recarrega_reconcilia_e_so_depois_desenha_a_primeira_conta():
    fonte = FLUXO.read_text(encoding="utf-8")
    trecho = fonte[
        fonte.index("VIBE.estacoes.montar = function") :
        fonte.index("async function aplicarMarkersDaFatiaSom")
    ]
    recarrega = trecho.index("montarAtual.mem = carregarMem()")
    reconcilia = trecho.index("await reconciliarGradesNaTimeline")
    desenha = trecho.index("renderMontar()")
    assert recarrega < reconcilia < desenha


PREVIA_MARKERS = r"""
const assert=require("assert");global.window={};
global.document={createElement:function(){return {style:{},appendChild:function(){}};}};
require(process.argv[1]);
const P=window.VIBE.previaDiretor;
function plano(n){const clips=[];for(let i=0;i<n;i++){
  clips.push({_start_f:i*30,_dur_f:30,track:0});}return {fps:30,clips};}
let r=P.validarPlanoMarkers(plano(6),7);
assert.deepStrictEqual(JSON.parse(JSON.stringify(r)),
  {ok:true,marcadores:7,esperados:6,encontrados:6,mensagem:""});
r=P.validarPlanoMarkers(plano(249),7);
assert.strictEqual(r.ok,false);
assert.strictEqual(r.esperados,6);assert.strictEqual(r.encontrados,249);
assert.strictEqual(r.mensagem,
  "O plano trouxe 249 cortes, mas seus 7 markers abrem 6 espaços. Não ofereci montar. Releia os markers e gere a ideia novamente.");
console.log("OK");
"""


def test_previa_de_markers_recusa_plano_com_contagem_incompativel():
    assert _node(PREVIA_MARKERS, PREVIA) == "OK"

    fluxo = FLUXO.read_text(encoding="utf-8")
    inicio = fluxo.index("var ritmoPrevisto = 0;")
    fim = fluxo.index("var previaCtl = null", inicio)
    portao = fluxo[inicio:fim]
    assert "validarPlanoMarkers" in portao
    assert 'ok: "reler meus markers"' in portao
    assert "Não ofereci montar" in portao
    # WP5b: o convite a montar deixou de ser literal aqui — ele mora em
    # confirmarPreviaDiretor (modal na estação, card na Livre). O que este pino
    # guarda continua sendo a ORDEM: markers conferidos ANTES de oferecer montar.
    assert (fluxo.index("validarPlanoMarkers", inicio)
            < fluxo.index("confirmarPreviaDiretor(hostConfirmacao", inicio))
    assert ('ok: "montar", cancelar: "cancelar"' in fluxo), (
        "a pergunta montar/cancelar continua existindo (fallback do modal)")


AVISOS_SOM = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const VIBE={portao:{confiancaBatida:function(m){return {ok:m.batida_confiavel===true};}}};
const contexto={window:{VIBE},console,Promise,JSON,Object,Array,Number,String,Boolean,Math,
  Date,RegExp,Error,isFinite,setTimeout,clearTimeout};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
const S=VIBE.som;
const host={markers:[{t:0},{t:8},{t:25.984}],markersDeClipes:3};
const mapa={musicas:[{janelas:[{inicio:0,fim:21.313}]}]};
const avisos=S.avisosDaLeitura(host,mapa);
assert.deepStrictEqual(JSON.parse(JSON.stringify(avisos)),[
  "Achei 3 na timeline. Há mais 3 dentro de clipes; eles não entram nesta grade.",
  "O último marker está em 25,984 s, depois da música (21,313 s). O último vão fica fora da música."
]);
assert.deepStrictEqual(JSON.parse(JSON.stringify(S.avisosDaLeitura(
  {markers:[{t:0},{t:10}],markersDeClipes:0},mapa))),[]);
console.log("OK");
"""


def test_som_avisa_markers_de_clipe_e_marker_depois_da_musica_sem_bloquear():
    assert _node(AVISOS_SOM, SOM) == "OK"
    ui = (V4 / "som-ui.js").read_text(encoding="utf-8")
    assert "st.avisos" in ui and "som-aviso" in ui


MARKERS_DE_CLIP = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
function lista(itens,chave){const o={};itens.forEach((x,i)=>o[i]=x);o[chave]=itens.length;return o;}
function colecaoMarkers(tempos){const ms=tempos.map((t,i)=>({guid:"src-"+i,start:{seconds:t},end:{seconds:t},
  name:"fonte",comments:"",type:"Comment",getColorByIndex:()=>0}));return {
  getFirstMarker:()=>ms[0]||null,getNextMarker:m=>ms[ms.indexOf(m)+1]||null};}
const pi={nodeId:"midia-1",name:"entrevista.mov",getMediaPath:()=>"G:/entrevista.mov",
  getMarkers:()=>colecaoMarkers([1,2,3])};
function clipe(a,b){return {name:"entrevista.mov",nodeId:"clip-"+a,projectItem:pi,
  start:{seconds:a},end:{seconds:b},inPoint:{seconds:0},outPoint:{seconds:b-a}};}
function faixa(cs){return {clips:lista(cs,"numItems"),isMuted:()=>false};}
const seqMarkers=[0,5,10].map((t,i)=>({guid:"seq-"+i,start:{seconds:t},end:{seconds:t},
  name:"corte",comments:"",type:"Comment",getColorByIndex:()=>0}));
const seq={sequenceID:"seq-A",name:"EDIÇÃO A",timebase:String(254016000000/25),
  videoTracks:lista([faixa([clipe(0,10)])],"numTracks"),
  audioTracks:lista([faixa([clipe(0,10)])],"numTracks"),markers:{
    getFirstMarker:()=>seqMarkers[0]||null,
    getNextMarker:m=>seqMarkers[seqMarkers.indexOf(m)+1]||null}};
const root={children:lista([pi],"numItems")};
const contexto={app:{project:{activeSequence:seq,rootItem:root,sequences:lista([seq],"numSequences")}},
  Time:function(){this.seconds=0;},console,$:{global:{}}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8").replace(/^#.*$/mg,""),contexto,
  {filename:process.argv[1]});
const r=JSON.parse(contexto.editarLerTrilhaTimeline("seq-A").replace(/^OK\s+/,""));
assert.strictEqual(r.markers.length,3);
assert.strictEqual(r.markersDeClipes,3,
  "o mesmo ProjectItem ligado em vídeo e áudio deve ser contado uma vez");
console.log("OK");
"""


def test_host_conta_markers_dentro_das_midias_sem_duplica_los_pelo_link_av():
    assert _node(MARKERS_DE_CLIP, EDITAR) == "OK"


QUANTIZACAO = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
let markers=[{guid:"g1",t:0.01,cor:0,ordem:0},{guid:"g2",t:0.02,cor:0,ordem:1},
  {guid:"g3",t:0.30,cor:0,ordem:2}];
const mapa={path:"mapa.json",sequenceId:"seq-A",dur_s:10,energia:{passo_s:0.05,v:[.1,.5]},
  musicas:[{bpm_sugerido:120,fase_s:0,confianca_batida:.9,batida_confiavel:true,
    janelas:[{inicio:0,fim:10,fonte_in:0,fonte_out:10}]}],sugestoes:[]};
let quantizacoes=0,escolha="cancelar",modal=null;
function jsonDe(raw){return JSON.parse(String(raw).replace(/^OK\s+/,""));}
const VIBE={
  portao:{confiancaBatida:m=>({ok:m.batida_confiavel===true})},
  sequenceContext:{resolverAcao:()=>Promise.resolve({sequenceID:"seq-A",projectId:"p1"}),
    capturar:()=>Promise.resolve({sequenceID:"seq-A",projectId:"p1"}),encerrarAcao:()=>{}},
  ponte:{jsonDe,parseOk:r=>String(r).replace(/^OK\s+/,""),lerMemoria:()=>({}),salvarMemoria:()=>{},
    gravarTmp:()=>"host.json",pastaTrabalho:()=>"C:/tmp",
    rodarPython:()=>Promise.resolve({ultimaJson:mapa}),
    evalJsx:function(fn,args){
      if(fn==="editarLerTrilhaTimeline")return Promise.resolve("OK "+JSON.stringify({
        sequenceId:"seq-A",fim_s:10,clipes:[{path:"G:/musica.wav"}],markers:markers,markersDeClipes:0}));
      if(fn==="editarLerMarkersDetalhados")return Promise.resolve("OK "+JSON.stringify({markers:markers}));
      if(fn==="editarQuantizarMarkers"){
        quantizacoes++;const plano=JSON.parse(args[0]);
        markers=plano.map((p,i)=>({guid:p.guid,t:p.para,cor:0,ordem:i}));
        return Promise.resolve("OK "+JSON.stringify({depois:markers.length}));
      }
      throw new Error("jsx inesperado: "+fn);
    }},
  fluxoGrade:{aplicarMarkers:()=>Promise.resolve({ok:true})},
  estado:{acao:()=>{},dispensarFalha:()=>{}},
  ui:{toast:()=>{},modal:function(op){modal=op;
    if(escolha==="cancelar")op.aoCancelar();else op.aoOk();return {el:{}};}}
};
const contexto={window:{VIBE},console,Promise,JSON,Object,Array,Number,String,Boolean,Math,Date,
  RegExp,Error,isFinite,setTimeout,clearTimeout};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
(async function(){
  await VIBE.som.lerMeusCortes();
  await VIBE.som.quantizar();
  assert.strictEqual(quantizacoes,0,"Ajustar eu mesmo moveu marker");
  assert.strictEqual(modal.ok,"Empurrar");assert.strictEqual(modal.cancelar,"Ajustar eu mesmo");
  assert.strictEqual(modal.corpoHtml,
    "2 dos seus 3 markers caem no mesmo ponto da grade. Empurro os que colidem para o próximo espaço livre, ou você prefere ajustar na timeline?");
  assert.ok(VIBE.som.dados().mensagem.includes("nenhum marker foi movido"));
  escolha="empurrar";await VIBE.som.quantizar();
  assert.strictEqual(quantizacoes,1);
  assert.ok(markers.every((m,i,a)=>i===0||m.t>a[i-1].t),JSON.stringify(markers));
  console.log("OK");
})().catch(e=>{console.error(e);process.exit(1);});
"""


def test_quantizacao_pergunta_na_colisao_e_cancelar_nao_move_nada():
    assert _node(QUANTIZACAO, SOM) == "OK"


LIVRE_VISUAL = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const VIBE={ui:{},icons:{},estado:{},ponte:{CANCELADO:{}},env:{isCEP:false},config:{}};
const document={readyState:"loading",addEventListener:()=>{},getElementById:()=>null};
const contexto={window:{VIBE,addEventListener:()=>{}},document,console,Promise,JSON,Object,Array,
  Number,String,Boolean,Error,Math,Date,RegExp,isFinite,setTimeout:()=>0,clearTimeout:()=>{},
  setInterval:()=>0,clearInterval:()=>{}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
const r=VIBE.livreFatia7.resumirSelecao({video:[{track:0,nome:"A.mov",path:"G:/A.mov",
  start:10,end:14,inPoint:23.5,selecionado:true}],audio:[{track:1,nome:"voz.wav",
  path:"G:/voz.wav",start:10,end:14,inPoint:8,selecionado:true}]});
assert.strictEqual(r.itens[0].path,"G:/A.mov");assert.strictEqual(r.itens[0].inPoint,23.5);
assert.strictEqual(r.itens[1].path,"G:/voz.wav");assert.strictEqual(r.itens[1].inPoint,8);
console.log("OK");
"""


def test_previa_da_livre_carrega_frame_e_mini_onda_sob_demanda():
    assert _node(LIVRE_VISUAL, LIVRE) == "OK"
    fonte = LIVRE.read_text(encoding="utf-8")
    assert "Carregar prévias" in fonte
    assert 'document.createElement("video")' in fonte
    assert "VIBE.waveform.criar" in fonte and "setPeaksDe" in fonte
    assert "carregarVisuaisSelecao" in fonte


MIDIA_IDEMPOTENTE = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
function filhos(xs){const o={numItems:xs.length};xs.forEach((x,i)=>o[i]=x);return o;}
const presente={name:"presente.mov",getMediaPath:()=>"G:/presente.mov",children:filhos([])};
const importadosBin={name:"IMPORTADOS",children:filhos([])};
const decupagemBin={name:"DECUPAGEM",children:filhos([importadosBin])};
const root={name:"raiz",children:filhos([presente,decupagemBin])};
const existentes={"g:/presente.mov":true,"g:/nao-confirmado.mov":true};
function File(p){this.exists=!!existentes[String(p).replace(/\\/g,"/").toLowerCase()];}
let importacoes=0;
const contexto={app:{project:{rootItem:root,importFiles:()=>{importacoes++;return true;}}},File,
  $:{global:{},writeln:()=>{}},console,JSON,Object,Array,Number,String,Math,Error,RegExp,
  Boolean,parseFloat,parseInt,isNaN,decodeURI,encodeURI};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
const sessao=contexto.midiaCriarSessao();
let r=contexto.midiaAcharOuImportar("G:/presente.mov","DECUPAGEM/IMPORTADOS",sessao);
assert.strictEqual(r.item,presente);assert.strictEqual(importacoes,0,"mídia presente foi reimportada");
r=contexto.midiaAcharOuImportar("G:/ausente.mov","DECUPAGEM/IMPORTADOS",sessao);
assert.strictEqual(r.existe,false);assert.strictEqual(importacoes,0,"arquivo ausente chegou ao importFiles");
r=contexto.midiaAcharOuImportar("G:/nao-confirmado.mov","DECUPAGEM/IMPORTADOS",sessao);
assert.strictEqual(importacoes,1);assert.strictEqual(r.item,null);assert.strictEqual(r.existe,false);
assert.strictEqual(r.origem,"importado, mas não confirmado");
console.log("OK");
"""


def test_importacao_e_idempotente_recusa_ausente_e_confirma_o_item_importado():
    assert _node(MIDIA_IDEMPOTENTE, MIDIA) == "OK"
