# -*- coding: utf-8 -*-
"""Fatia 9A: projeto e sequencia formam a identidade de todo estado derivado.

Os quatro cenarios rodam os modulos JavaScript reais no Node. Eles protegem o
resultado visto pelo editor: alvo explicito, rodape sem grade fantasma, troca de
projeto atomica e navegacao sem criar/ativar timeline.
"""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
SEQUENCE_CONTEXT = V4 / "sequence-context.js"
FLUXO = V4 / "fluxo.js"
LIVRE = V4 / "livre.js"
# a Livre lê a recusa pelo mecanismo comum desde a Fatia 3A
RECUSA = V4 / "recusa.js"


def _node(script, *arquivos):
    resultado = subprocess.run(
        ["node", "-e", script, *(str(arquivo) for arquivo in arquivos)],
        cwd=RAIZ,
        check=False,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert resultado.returncode == 0, resultado.stderr


def test_c10_divergencia_pede_escolha_e_nunca_ativa_outra_timeline_sozinha():
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let ativa = {seq:{sequenceID:"seq-bateria",nome:"BATERIA SOL",w:1920,h:1080,fps:29.97}};
let ativacoes = [], alvoSalvo = null, pergunta = "", eventos = [];
const VIBE = {
  ponte:{
    projetoAtual:()=>({id:"projeto-a"}),
    evalJsx:(nome,args)=>{
      assert.strictEqual(nome,"editarDumpTimeline");
      assert.deepStrictEqual(Array.from(args),[]);
      return Promise.resolve("OK "+JSON.stringify(ativa));
    },
    jsonDe:raw=>JSON.parse(String(raw).replace(/^OK\s+/,"")),
    ativarSeq:alvo=>{ativacoes.push(alvo); ativa={seq:{sequenceID:"seq-a6",nome:"CLIENTE A6 RAPIDO",
      w:1920,h:1080,fps:29.97}}; return Promise.resolve(true);}
  },
  projectStore:{
    alvoMontagemAtual:()=>({sequenceId:"seq-a6",sequenceName:"CLIENTE A6 RAPIDO"}),
    salvarAlvoMontagem:alvo=>{alvoSalvo=alvo; return alvo;}
  }
};
const sandbox={window:{VIBE},Promise,JSON,Object,Array,Number,String,Math,Date,Error,isFinite,
  setTimeout,clearTimeout,console};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox,{filename:process.argv[1]});
VIBE.sequenceContext.assinar(e=>eventos.push(e));
VIBE.sequenceContext.resolverAcao("Ler markers",{
  confirmarDivergencia:msg=>{pergunta=msg; return Promise.resolve("esta");}
}).then(ctx=>{
  assert.strictEqual(ctx.projectId,"projeto-a");
  assert.strictEqual(ctx.sequenceID,"seq-bateria");
  assert.strictEqual(ativacoes.length,0,"a timeline lembrada nao pode ser ativada sem ordem");
  assert.strictEqual(alvoSalvo.sequenceId,"seq-bateria");
  assert.ok(pergunta.includes("BATERIA SOL") && pergunta.includes("CLIENTE A6 RAPIDO"),pergunta);
  assert.ok(pergunta.includes("Trabalhar nesta ou voltar para aquela?"),pergunta);
  const resolvido=eventos.filter(e=>e.tipo==="contexto").pop();
  assert.strictEqual(resolvido.contexto.sequenceID,ctx.sequenceID,
    "topo, modulo e backend precisam receber a mesma fotografia");
  ativa={seq:{sequenceID:"seq-bateria",nome:"BATERIA SOL",w:1920,h:1080,fps:29.97}};
  return VIBE.sequenceContext.resolverAcao("Ler markers",{
    confirmarDivergencia:()=>Promise.resolve("aquela")});
}).then(ctx=>{
  assert.strictEqual(ativacoes.length,1,"a anterior so pode abrir depois da escolha explicita");
  assert.strictEqual(ctx.sequenceID,"seq-a6");
}).catch(e=>{console.error(e);process.exitCode=1;});
'''
    _node(harness, SEQUENCE_CONTEXT)


def test_c7_rodape_e_ferramenta_ignoram_grade_de_outra_sequencia():
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let ativa={seq:{sequenceID:"seq-c7",nome:"AUD C7 SEM GRADE",w:1920,h:1080,fps:30}};
const memoria={camadas:[
  {id:"fantasma",sequenceId:"seq-a9",bpm:99,primeiraBatida:0.5},
  {id:"markers-c7",sequenceId:"seq-c7",tipoGrade:"markers",bpm:null,cutTimes:[1,2]}
]};
let estadoGrade=null;
const VIBE={ui:{},icons:{},env:{isCEP:false},config:{},
  ponte:{projetoAtual:()=>({id:"projeto-a"}),lerMemoria:()=>memoria,
    evalJsx:()=>Promise.resolve("OK "+JSON.stringify(ativa)),
    jsonDe:raw=>JSON.parse(String(raw).replace(/^OK\s+/,""))},
  estado:{patch:p=>{if(p.grade) estadoGrade=p.grade;}}
};
const document={readyState:"loading",addEventListener:()=>{},getElementById:()=>null};
const sandbox={window:{VIBE,addEventListener:()=>{}},document,Promise,JSON,Object,Array,Number,String,
  Math,Date,RegExp,Error,isFinite,setTimeout,clearTimeout,setInterval,clearInterval,console};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox,{filename:process.argv[1]});
vm.runInContext(fs.readFileSync(process.argv[3],"utf8"),sandbox,{filename:process.argv[3]});
vm.runInContext(fs.readFileSync(process.argv[2],"utf8"),sandbox,{filename:process.argv[2]});
VIBE.sequenceContext.capturar("mostrar no topo").then(ctx=>{
  assert.strictEqual(VIBE.sequenceContext.gradeDaSequencia(memoria,ctx).bpm,null);
  assert.strictEqual(estadoGrade.bpm,null,"o rodape nao pode mostrar 99 BPM em C7");
  assert.strictEqual(estadoGrade.sequenceId,"seq-c7");
  const recusa=VIBE.livreFatia7.resolverRecusa("Essa ferramenta corta na grade da batida; crie a grade.");
  assert.strictEqual(recusa.destino,"produzir-musica");
  assert.strictEqual(recusa.rotulo,"Criar a grade da música");
  assert.strictEqual(recusa.texto,"Esta sequência ainda não tem grade.");
  ativa={seq:{sequenceID:"seq-a9",nome:"AUD A9",w:1920,h:1080,fps:30}};
  return VIBE.sequenceContext.capturar("mostrar no topo");
}).then(ctx=>{
  assert.strictEqual(VIBE.sequenceContext.gradeDaSequencia(memoria,ctx).bpm,99);
  assert.strictEqual(estadoGrade.bpm,99,"a grade continua disponivel na sequencia dona");
}).catch(e=>{console.error(e);process.exitCode=1;});
'''
    _node(harness, SEQUENCE_CONTEXT, LIVRE, RECUSA)


def test_c9_troca_de_projeto_suspende_limpa_e_so_libera_depois_da_nova_memoria():
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let projetoId="projeto-a";
let ativa={seq:{sequenceID:"seq-a",nome:"FILME A",w:1920,h:1080,fps:30}};
let memoria={camadas:[{sequenceId:"seq-a",bpm:128}]};
let grade=null, eventos=[];
const VIBE={
  ponte:{projetoAtual:()=>({id:projetoId}),lerMemoria:()=>memoria,
    evalJsx:()=>Promise.resolve("OK "+JSON.stringify(ativa)),
    jsonDe:raw=>JSON.parse(String(raw).replace(/^OK\s+/,""))},
  estado:{patch:p=>{if(p.grade) grade=p.grade;}}
};
const sandbox={window:{VIBE},Promise,JSON,Object,Array,Number,String,Math,Date,Error,isFinite,
  setTimeout,clearTimeout,console};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox,{filename:process.argv[1]});
VIBE.sequenceContext.assinar(e=>eventos.push(e.tipo));
VIBE.sequenceContext.projetoPronto("projeto-a");
VIBE.sequenceContext.capturar("topo").then(()=>{
  assert.strictEqual(grade.bpm,128);
  projetoId="projeto-b";
  VIBE.sequenceContext.suspenderProjeto("projeto-b");
  assert.strictEqual(VIBE.sequenceContext.pronto(),false);
  assert.strictEqual(VIBE.sequenceContext.atual(),null,"a fotografia de A precisa sumir imediatamente");
  assert.strictEqual(grade.bpm,null,"derivados do projeto anterior precisam sumir durante a troca");
  return VIBE.sequenceContext.resolverAcao("teste").then(
    ()=>{throw new Error("acao foi liberada durante a troca");},
    e=>assert.ok(/carregando o projeto novo/i.test(String(e.message)),e.message)
  );
}).then(()=>{
  memoria={camadas:[]};
  ativa={seq:{sequenceID:"seq-b",nome:"FILME B",w:3840,h:2160,fps:25}};
  VIBE.sequenceContext.projetoPronto("projeto-b");
  return VIBE.sequenceContext.capturar("topo");
}).then(ctx=>{
  assert.strictEqual(ctx.projectId,"projeto-b");
  assert.strictEqual(ctx.sequenceID,"seq-b");
  assert.strictEqual(grade.bpm,null);
  assert.deepStrictEqual(eventos.slice(-3),["projeto-trocando","projeto-pronto","contexto"]);
}).catch(e=>{console.error(e);process.exitCode=1;});
'''
    _node(harness, SEQUENCE_CONTEXT)


def test_r1_abrir_diretor_sem_sequencia_so_ensina_e_nao_cria_nem_ativa():
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let criou=0, ativou=0;
const VIBE={estacoes:{},views:{},config:{PROJECT:process.argv[2]},ui:{},icons:{},estado:{},
  fila:{},proxyVigia:{},briefing:{},env:{},ponte:{CANCELADO:{},
    criarSequencia:()=>{criou++;return Promise.resolve({});},
    ativarSeq:()=>{ativou++;return Promise.resolve({});}},
  sequenceContext:{capturar:()=>Promise.reject(new Error("Abra uma sequencia"))}};
const sandbox={window:{VIBE},document:{},console,Promise,JSON,Object,Array,Number,String,Boolean,
  Math,Date,RegExp,Error,isFinite,parseInt,parseFloat,setTimeout,clearTimeout,
  setInterval,clearInterval};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox,{filename:process.argv[1]});
VIBE.montagemUI.abrirSomenteLeitura("Diretor IA").then(r=>{
  assert.strictEqual(r.ok,false);
  assert.strictEqual(r.vazio,true);
  assert.ok(r.instrucao.includes("Premiere") && r.instrucao.includes("volte aqui"),r.instrucao);
  assert.strictEqual(criou,0,"navegar nao pode criar a EDIÃ‡ÃƒO A");
  assert.strictEqual(ativou,0,"navegar nao pode trocar a timeline visivel");
}).catch(e=>{console.error(e);process.exitCode=1;});
'''
    _node(harness, FLUXO, RAIZ)
