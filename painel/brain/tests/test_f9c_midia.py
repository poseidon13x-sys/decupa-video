# -*- coding: utf-8 -*-
"""Fatia 9C: mídia existente não pode ser recusada por caminhos divergentes."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

from brain import formatos
from brain import acervo_relink
from brain.ingest import listar


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
MIDIA_JSX = RAIZ / "jsx" / "midia.jsx"
EDITAR_JSX = RAIZ / "jsx" / "editar.jsx"
GRADE_JS = V4 / "grade.js"
PORTAO_JS = V4 / "portao.js"
SEQUENCE_CONTEXT = V4 / "sequence-context.js"


def _node(script: str, *arquivos: Path) -> str:
    resultado = subprocess.run(
        ["node", "-e", script, *(str(a) for a in arquivos)],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert resultado.returncode == 0, resultado.stderr
    return resultado.stdout


def test_r3_mp4_proxy_e_extensoes_de_camera_entram_no_lote(tmp_path):
    nomes = [
        "P1053001_Proxy.mp4", "camera.MOV", "camera2.mXf", "camera3.AVI",
        "camera4.m4V", "camera5.MtS", "camera6.BRAW", "camera7.r3D",
    ]
    for nome in nomes:
        (tmp_path / nome).write_bytes(b"video")

    achados = listar.listar_origem(str(tmp_path))
    assert [a["nome"] for a in achados] == sorted(nomes, key=str.lower)

    canonicas = set(formatos.EXTENSOES_VIDEO)
    assert set(listar.EXTENSOES_VIDEO) == canonicas
    assert set(acervo_relink.VIDEO_EXTS) == canonicas


def test_r3_scan_de_pasta_nao_tem_segunda_lista_de_extensoes():
    ponte = (V4 / "ponte.js").read_text(encoding="utf-8")
    bloco = ponte[ponte.index("function scanPasta"):ponte.index("// ----- criar uma sequ")]
    assert "correnteListarOrigem" in bloco
    assert "var EXT" not in bloco
    assert "readdirSync" not in bloco


MIDIA_HARNESS = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
function filhos(lista){const o={numItems:lista.length};lista.forEach((x,i)=>o[i]=x);return o;}
const item={name:"P1051773.MOV",getMediaPath:()=>"I:\\ESPACO DE EVENTOS\\2026\\OUTRO EVENTO\\1\\P1051773.MOV",children:filhos([])};
const stale={name:"P1059999.MOV",getMediaPath:()=>"D:\\ACERVO ANTIGO\\P1059999.MOV",children:filhos([])};
const root={name:"raiz",children:filhos([item,stale]),createBin:()=>null};
const existentes={
  "i:/espaco de eventos/2026/outro evento/1/p1051773.mov":true,
  "c:/users/editor/desktop/bancada-refatoracao/cartao-a/p1054602.mov":true,
  "i:/acervo novo/p1059999.mov":true
};
function Arquivo(p){this.fsName=String(p);this.exists=!!existentes[String(p).replace(/\\/g,"/").toLowerCase()];}
const logs=[];
const contexto={app:{project:{rootItem:root,importFiles:()=>false}},File:Arquivo,
  $:{global:{},writeln:x=>logs.push(String(x))},JSON,Object,Array,Number,String,Math,
  Error,RegExp,Boolean,parseFloat,parseInt,isNaN,decodeURI,encodeURI};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
let r=JSON.parse(contexto.midiaConferirCaminhos(JSON.stringify([
  "I:/ESPACO DE EVENTOS/2026/OUTRO EVENTO/1/P1051773.MOV",
  "C:/Users/editor/Desktop/BANCADA-REFATORACAO/cartao-A/P1054602.MOV",
  "I:/ACERVO NOVO/P1059999.MOV"
])).replace(/^OK\s+/,""));
assert.strictEqual(r.itens.length,3);
assert.strictEqual(r.itens[0].existe,true);
assert.strictEqual(r.itens[0].origem,"projeto");
assert.strictEqual(r.itens[0].final,"I:/ESPACO DE EVENTOS/2026/OUTRO EVENTO/1/P1051773.MOV");
assert.strictEqual(r.itens[1].existe,true);
assert.strictEqual(r.itens[1].origem,"disco");
assert.strictEqual(r.itens[2].existe,true);
assert.strictEqual(r.itens[2].origem,"disco","item offline do projeto não pode vencer o arquivo real pedido");
assert.strictEqual(r.itens[2].final,"I:/ACERVO NOVO/P1059999.MOV");
assert.ok(r.itens.every(x=>x.final.indexOf("\\")<0),JSON.stringify(r));
assert.ok(logs.some(x=>x.includes("caminho final")),logs.join("\n"));
console.log("OK");
'''


def test_caminho_e_conferido_uma_vez_no_lado_que_importa_e_fica_registrado():
    _node(MIDIA_HARNESS, MIDIA_JSX)

    editar = EDITAR_JSX.read_text(encoding="utf-8")
    livre = (RAIZ / "jsx" / "livre.jsx").read_text(encoding="utf-8")
    takes_jsx = (RAIZ / "jsx" / "takes.jsx").read_text(encoding="utf-8")
    takes_ui = (V4 / "takes.js").read_text(encoding="utf-8")
    ponte = (V4 / "ponte.js").read_text(encoding="utf-8")
    assert "midiaAcharOuImportar" in editar
    assert "midiaAcharOuImportar" in livre
    assert "midiaResolver" in takes_jsx
    assert 'evalJsx("midiaConferirCaminhos"' in takes_ui
    assert 'fn.indexOf("midia")' in ponte
    assert 'fn.indexOf("editarInserirClipes") === 0' in ponte
    midia = MIDIA_JSX.read_text(encoding="utf-8")
    assert 'midiaAcharOuImportar(paths[i], "DECUPAGEM/IMPORTADOS", sessao, ja)' in midia


def test_recusa_de_midia_oferece_localizar_arquivo_nas_tres_telas():
    fala = (V4 / "fala-ui.js").read_text(encoding="utf-8")
    livre = (V4 / "livre.js").read_text(encoding="utf-8")
    # o rótulo da Livre mora no mecanismo comum de recusa desde a Fatia 3A
    recusa = (V4 / "recusa.js").read_text(encoding="utf-8")
    takes = (V4 / "takes.js").read_text(encoding="utf-8")
    editar = EDITAR_JSX.read_text(encoding="utf-8")
    livre_jsx = (RAIZ / "jsx" / "livre.jsx").read_text(encoding="utf-8")
    takes_jsx = (RAIZ / "jsx" / "takes.jsx").read_text(encoding="utf-8")
    assert "Localizar arquivo" in fala
    assert "Localizar arquivo" in recusa
    assert "localizarArquivoTroca" in livre
    assert "Localizar arquivo" in takes
    for consumidor in (editar, livre_jsx, takes_jsx):
        assert "existe, mas o Premiere não conseguiu importar" in consumidor


MUSICA_HARNESS = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
function colecao(lista){const o={};Object.defineProperty(o,"numItems",{get:()=>lista.length});
  return new Proxy(o,{get:(t,p)=>/^\d+$/.test(String(p))?lista[Number(p)]:Reflect.get(t,p)});}
const destino={nodeId:"destiny-media",name:"Destiny.wav",children:{numItems:0},
  getMediaPath:()=>"D:\\MUSICAS\\Destiny.wav",getOutPoint:()=>({seconds:180}),clearInPoint:()=>{},clearOutPoint:()=>{}};
const listaA1=[],listaA2=[];
const closer={nodeId:"closer-clip",projectItem:{nodeId:"closer-media",getMediaPath:()=>"D:/MUSICAS/Closer.wav"},
  start:{seconds:12.5},end:{seconds:132.5},inPoint:{seconds:8},outPoint:{seconds:128},
  remove:()=>{listaA1.splice(listaA1.indexOf(closer),1);}};
listaA1.push(closer);
function faixa(lista,indice){return {clips:colecao(lista),isLocked:()=>false,gravacoes:[],overwriteClip:function(item,inicio){
  const s=Number(inicio&&inicio.seconds!==undefined?inicio.seconds:inicio);this.gravacoes.push(s);
  lista.push({nodeId:"novo-"+indice,projectItem:item,start:{seconds:s},end:{seconds:s+180},inPoint:{seconds:0},outPoint:{seconds:180}});
}};}
const a1=faixa(listaA1,0),a2=faixa(listaA2,1);
const seq={sequenceID:"seq-a9",audioTracks:{numTracks:2,0:a1,1:a2}};
const root={children:{numItems:1,0:destino}};
const contexto={app:{project:{activeSequence:seq,rootItem:root,sequences:{numSequences:1,0:seq},importFiles:()=>true}},
  File:function(){this.exists=true;},Time:function(){this.seconds=0;},$:{global:{}},JSON,Object,Array,
  Number,String,Math,Date,Error,RegExp,Boolean,parseFloat,parseInt,isNaN,isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
vm.runInContext(fs.readFileSync(process.argv[2],"utf8"),contexto,{filename:process.argv[2]});
const alvo=JSON.stringify({sourcePath:"D:/MUSICAS/Closer.wav",trackItemId:"closer-clip",sequenceId:"seq-a9"});
const resposta=JSON.parse(contexto.editarInserirMusica("D:/MUSICAS/Destiny.wav","0",alvo).replace(/^OK\s+/,""));
assert.deepStrictEqual(a1.gravacoes,[12.5],"a entrada da música antiga precisa ser preservada");
assert.deepStrictEqual(a2.gravacoes,[],"trocar não pode somar uma música em A2");
assert.strictEqual(listaA1.some(c=>c===closer),false,"Closer precisa sair da faixa");
assert.strictEqual(resposta.track,0);
assert.strictEqual(resposta.startSeq,12.5);
console.log("OK");
'''


def test_r5_troca_musica_na_mesma_faixa_e_no_mesmo_ponto():
    _node(MUSICA_HARNESS, MIDIA_JSX, EDITAR_JSX)


GRADE_TROCA_HARNESS = r'''
const assert=require("assert");global.window={};
require(process.argv[1]);require(process.argv[2]);
const G=window.VIBE.grade;
const st=G._novoEstado({musicaProjeto:{id:"trilha-closer",sourcePath:"D:/MUSICAS/Closer.wav"},
  musicaBinding:{sequenceId:"seq-a9",trackItemId:"closer-clip",trackIndex:0,startSeq:12.5},
  camadaId:"grade-a9"});
const p=G._planoTrocaMusica(st,{path:"D:/MUSICAS/Destiny.wav"});
assert.strictEqual(p.trocar,true);
assert.strictEqual(p.texto,"substituir Closer por Destiny");
assert.strictEqual(p.alvo.trackItemId,"closer-clip");
assert.strictEqual(p.startSeq,12.5);
assert.strictEqual(st.camadaId,"grade-a9");
console.log("OK");
'''


def test_painel_anuncia_substituicao_e_reaproveita_a_grade_da_regiao():
    _node(GRADE_TROCA_HARNESS, PORTAO_JS, GRADE_JS)


GRADE_ORFA_HARNESS = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
let memoria={camadas:[{id:"grade-julho",bpm:128,primeiraBatida:0.5}],
  beatGrids:{byId:{beatGrid_julho:{id:"beatGrid_julho",legacyLayerId:"grade-julho",bpm:128,
    state:"saved"}},activeIds:["beatGrid_julho"]}};
const VIBE={ponte:{lerMemoria:()=>memoria,salvarMemoria:p=>{memoria=Object.assign(memoria,p);return memoria;},
  projetoAtual:()=>({id:"projeto-a"})}};
const contexto={window:{VIBE},Promise,JSON,Object,Array,Number,String,Math,Date,Error,isFinite,console};
vm.createContext(contexto);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
const S=VIBE.sequenceContext,ctx={projectId:"projeto-a",sequenceID:"seq-a9",nome:"CLIENTE A9"};
const orfa=S.gradeOrfaPendente(memoria);
assert.strictEqual(orfa.bpm,128);
assert.strictEqual(S.gradeDaSequencia(memoria,ctx).bpm,null,"sem resposta continua segura");
assert.strictEqual(S.mensagemGradeOrfa(orfa),"Achei uma grade de 128 BPM salva antes desta versão, sem dono. Ela é desta timeline?");
S.decidirGradeOrfa(orfa,ctx,"adotar");
assert.strictEqual(memoria.camadas[0].sequenceId,"seq-a9");
assert.strictEqual(memoria.beatGrids.byId.beatGrid_julho.sequenceId,"seq-a9");
assert.strictEqual(S.gradeDaSequencia(memoria,ctx).bpm,128);

memoria={camadas:[{id:"grade-julho",bpm:128}],gradeOrfaDecisoes:{}};
const outra=S.gradeOrfaPendente(memoria);S.decidirGradeOrfa(outra,ctx,"descartar");
assert.strictEqual(S.gradeOrfaPendente(memoria),null,"descartar encerra o assunto");
assert.strictEqual(S.gradeDaSequencia(memoria,ctx).bpm,null);
console.log("OK");
'''


def test_grade_orfa_pergunta_uma_vez_sem_habilitar_antes_da_resposta():
    _node(GRADE_ORFA_HARNESS, SEQUENCE_CONTEXT)
    nav = (V4 / "nav.js").read_text(encoding="utf-8")
    assert 'ok: "Adotar"' in nav
    assert 'cancelar: "Descartar"' in nav


def test_contagem_distingue_acervo_de_fala_sem_dois_totais_para_o_mesmo_lote():
    takes = (V4 / "takes.js").read_text(encoding="utf-8")
    offline = (V4 / "acervo-offline.js").read_text(encoding="utf-8")
    assert "takes do acervo" in takes
    assert "de fala" in takes
    assert "origem" in offline
