# -*- coding: utf-8 -*-
"""O alvo de cada ação é uma fotografia imutável da sequência ativa por ID."""
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
MODULO = RAIZ / "extension-vibe" / "js" / "v4" / "sequence-context.js"


def test_sequence_context_fotografa_id_nome_formato_e_nao_muda_depois():
    assert MODULO.exists(), "a Fatia 1 precisa criar sequence-context.js"
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let ativa = {seq:{sequenceID:"seq-A", nome:"CASAMENTO FINAL v3", w:3840, h:2160, fps:23.976}};
const VIBE = {ponte:{
  evalJsx:function(nome,args){
    assert.strictEqual(nome,"editarDumpTimeline");
    assert.strictEqual(args.length,0);
    return Promise.resolve("OK " + JSON.stringify(ativa));
  },
  jsonDe:function(raw){ return JSON.parse(String(raw).replace(/^OK\s+/,"")); }
}};
const sandbox = {window:{VIBE:VIBE}, Promise:Promise, JSON:JSON, String:String,
  Number:Number, Date:Date, Error:Error, isFinite:isFinite};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"), sandbox, {filename:process.argv[1]});
VIBE.sequenceContext.fotografar("teste").then(function(ctx){
  assert.strictEqual(ctx.sequenceID,"seq-A");
  assert.strictEqual(ctx.nome,"CASAMENTO FINAL v3");
  assert.strictEqual(ctx.w,3840);
  assert.strictEqual(ctx.h,2160);
  assert.strictEqual(ctx.fps,23.976);
  assert.strictEqual(ctx.acao,"teste");
  ativa.seq.sequenceID = "seq-B";
  ativa.seq.nome = "OUTRA";
  assert.strictEqual(ctx.sequenceID,"seq-A", "a fotografia da ação não acompanha a sequência nova");
  assert.strictEqual(ctx.nome,"CASAMENTO FINAL v3");
  const salvo = VIBE.sequenceContext.atual();
  salvo.nome = "MUTADO FORA";
  assert.strictEqual(VIBE.sequenceContext.atual().nome,"CASAMENTO FINAL v3",
    "quem recebe o contexto não pode mutar a fotografia guardada");
}).catch(function(e){ console.error(e); process.exitCode=1; });
'''
    resultado = subprocess.run(
        ["node", "-e", harness, str(MODULO)],
        cwd=RAIZ, check=False, capture_output=True, text=True,
    )
    assert resultado.returncode == 0, resultado.stderr


def test_sequence_context_recusa_acao_sem_sequencia_ativa():
    fonte = MODULO.read_text(encoding="utf-8") if MODULO.exists() else ""
    assert "Abra uma sequência no Premiere e tente de novo." in fonte
    assert "activeSequence" not in fonte


def test_sequence_context_recusa_fotografia_mais_velha_que_termina_por_ultimo():
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const pendentes = [], eventos = [];
const VIBE = {ponte:{
  projetoAtual:function(){ return {id:"projeto-A"}; },
  evalJsx:function(){ return new Promise(function(resolve){ pendentes.push(resolve); }); },
  jsonDe:function(raw){ return JSON.parse(String(raw).replace(/^OK\s+/,"")); }
}};
const sandbox = {window:{VIBE:VIBE}, Promise:Promise, JSON:JSON, String:String,
  Number:Number, Date:Date, Error:Error, isFinite:isFinite};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"), sandbox, {filename:process.argv[1]});
VIBE.sequenceContext.assinar(function(ev){ if (ev.tipo === "contexto") eventos.push(ev.contexto.sequenceID); });
const velha = VIBE.sequenceContext.fotografar("velha");
const nova = VIBE.sequenceContext.fotografar("nova");
pendentes[1]("OK " + JSON.stringify({seq:{sequenceID:"seq-B", nome:"NOVA"}}));
Promise.resolve().then(function(){
  pendentes[0]("OK " + JSON.stringify({seq:{sequenceID:"seq-A", nome:"VELHA"}}));
  return Promise.allSettled([velha, nova]);
}).then(function(resultados){
  assert.strictEqual(resultados[0].status, "rejected");
  assert.match(String(resultados[0].reason && resultados[0].reason.message), /desatualizada/i);
  assert.strictEqual(resultados[1].status, "fulfilled");
  assert.strictEqual(resultados[1].value.sequenceID, "seq-B");
  assert.strictEqual(VIBE.sequenceContext.atual().sequenceID, "seq-B");
  assert.deepStrictEqual(eventos, ["seq-B"], "a leitura velha não pode publicar nem emitir evento");
}).catch(function(e){ console.error(e); process.exitCode=1; });
'''
    resultado = subprocess.run(
        ["node", "-e", harness, str(MODULO)],
        cwd=RAIZ, check=False, capture_output=True, text=True,
    )
    assert resultado.returncode == 0, resultado.stderr


def test_acao_mantem_snapshot_quando_uma_leitura_de_vitrine_passa_na_frente():
    """B7 (Mac, 2026-08-20): «Não consegui ativar a sequência ativa» com a
    timeline aberta na tela.

    O contador de geração é GLOBAL. Vitrine (o bloco verde do topo em nav.js —
    que relê a cada ``focus``/``visibilitychange``, ou seja, toda vez que o
    editor clica na timeline do Premiere e volta pro painel), chip da Produzir e
    Som leem pelo MESMO contador da leitura que a AÇÃO acabou de disparar. No
    Mac o dump do ExtendScript é lento o bastante pra essas leituras se
    sobreporem: a leitura da ação chegava "superada", ``resolverAcao`` rejeitava
    e o rodapé mandava o editor clicar na timeline — o gesto que CAUSA a corrida.

    A arquitetura de identidade separa o token da AÇÃO da geração global da
    vitrine. Uma leitura decorativa não pode expulsar nem fazer a ação reler;
    só identidade, lifecycle ou prontidão realmente nova invalidam o token.
    """
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const pendentes = [];
const VIBE = {ponte:{
  projetoAtual:function(){ return {id:"projeto-A"}; },
  evalJsx:function(){ return new Promise(function(resolve){ pendentes.push(resolve); }); },
  jsonDe:function(raw){ return JSON.parse(String(raw).replace(/^OK\s+/,"")); }
}};
const sandbox = {window:{VIBE:VIBE}, Promise:Promise, JSON:JSON, String:String,
  Number:Number, Date:Date, Error:Error, isFinite:isFinite, Math:Math, setTimeout:setTimeout};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"), sandbox, {filename:process.argv[1]});
function dump(id, nome){ return "OK " + JSON.stringify({seq:{sequenceID:id, nome:nome}}); }
function drenar(){
  return new Promise(function(res){ setTimeout(res, 0); });
}
(async function(){
  const acao = VIBE.sequenceContext.resolverAcao("Montar nesta sequência");
  await drenar();
  assert.strictEqual(pendentes.length, 1, "a acao dispara a leitura dela");

  // a vitrine (topo/chip) le no meio do caminho e chega primeiro
  const vitrine = VIBE.sequenceContext.capturar("mostrar no topo");
  await drenar();
  assert.strictEqual(pendentes.length, 2);
  pendentes[1](dump("seq-A","EDICAO A"));
  await vitrine;

  // a leitura da acao continua dona do token apesar da vitrine mais nova
  pendentes[0](dump("seq-A","EDICAO A"));
  const ctx = await acao;
  assert.strictEqual(pendentes.length, 2,
    "a vitrine nao pode expulsar a fotografia nem criar uma terceira leitura");
  assert.strictEqual(ctx.sequenceID, "seq-A");
  assert.strictEqual(ctx.acao, "Montar nesta sequência");
})().catch(function(e){ console.error(e); process.exitCode=1; });
'''
    resultado = subprocess.run(
        ["node", "-e", harness, str(MODULO)],
        cwd=RAIZ, check=False, capture_output=True, text=True,
    )
    assert resultado.returncode == 0, resultado.stderr


def test_vitrine_patologica_nao_expulsa_acao_nem_cria_releitura_em_loop():
    """Mesmo se uma vitrine nasce dentro da leitura da ação, ela não invalida
    o token editorial. O contrato bounded é uma leitura da ação e uma da
    vitrine, sem retry nem erro para o editor."""
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let leituras = 0, dentro = false;
function dump(){ return "OK " + JSON.stringify({seq:{sequenceID:"seq-A", nome:"EDICAO A"}}); }
const VIBE = {ponte:{
  projetoAtual:function(){ return {id:"projeto-A"}; },
  evalJsx:function(){
    leituras += 1;
    // painel patologico: a primeira leitura dispara uma vitrine junto
    if (!dentro) {
      dentro = true;
      VIBE.sequenceContext.capturar("vitrine").then(function(){}, function(){});
      dentro = false;
    }
    return Promise.resolve(dump());
  },
  jsonDe:function(raw){ return JSON.parse(String(raw).replace(/^OK\s+/,"")); }
}};
const sandbox = {window:{VIBE:VIBE}, Promise:Promise, JSON:JSON, String:String,
  Number:Number, Date:Date, Error:Error, isFinite:isFinite, Math:Math, setTimeout:setTimeout};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"), sandbox, {filename:process.argv[1]});
(async function(){
  const ctx = await VIBE.sequenceContext.resolverAcao("Montar nesta sequência");
  assert.strictEqual(ctx.sequenceID, "seq-A");
  assert.strictEqual(leituras, 2,
    "uma leitura da acao e uma da vitrine, sem retry ou starvation");
})().catch(function(e){ console.error(e); process.exitCode=1; });
'''
    resultado = subprocess.run(
        ["node", "-e", harness, str(MODULO)],
        cwd=RAIZ, check=False, capture_output=True, text=True,
    )
    assert resultado.returncode == 0, resultado.stderr


def test_trabalhar_nesta_recusa_se_sequencia_mudou_com_modal_aberto():
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let ativa = {id:"seq-atual", nome:"ATUAL"}, resolverEscolha, salvamentos = [];
const VIBE = {
  ponte:{
    projetoAtual:function(){ return {id:"projeto-A"}; },
    evalJsx:function(){ return Promise.resolve("OK " + JSON.stringify({seq:{
      sequenceID:ativa.id, nome:ativa.nome, w:1920, h:1080, fps:24
    }})); },
    jsonDe:function(raw){ return JSON.parse(String(raw).replace(/^OK\s+/,"")); }
  },
  projectStore:{
    alvoMontagemAtual:function(){ return {sequenceId:"seq-salva", sequenceName:"SALVA"}; },
    salvarAlvoMontagem:function(alvo){ salvamentos.push(alvo); }
  }
};
const sandbox = {window:{VIBE:VIBE}, Promise:Promise, JSON:JSON, String:String,
  Number:Number, Date:Date, Error:Error, isFinite:isFinite};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"), sandbox, {filename:process.argv[1]});
async function drenar(){ for(let i=0;i<8;i+=1){ await Promise.resolve(); } }
(async function(){
  const acao = VIBE.sequenceContext.resolverAcao("Montar", {
    confirmarDivergencia:function(){ return new Promise(function(resolve){ resolverEscolha=resolve; }); }
  });
  await drenar();
  assert.ok(resolverEscolha, "o modal simulado precisa estar aguardando a escolha");
  ativa = {id:"seq-outra", nome:"OUTRA"};
  resolverEscolha("esta");
  await assert.rejects(acao, /sequ.ncia.*mudou|mudou.*sequ.ncia/i);
  assert.strictEqual(salvamentos.length, 0,
    "a fotografia antiga nao pode virar alvo depois da troca com o modal aberto");

  const acaoEstavel = VIBE.sequenceContext.resolverAcao("Montar", {
    confirmarDivergencia:function(){ return new Promise(function(resolve){ resolverEscolha=resolve; }); }
  });
  await drenar();
  ativa = {id:"seq-outra", nome:"OUTRA RENOMEADA"};
  resolverEscolha("esta");
  const ctxEstavel = await acaoEstavel;
  assert.strictEqual(ctxEstavel.sequenceID, "seq-outra");
  assert.strictEqual(salvamentos.length, 1);
  assert.strictEqual(salvamentos[0].sequenceName, "OUTRA RENOMEADA",
    "a escolha valida precisa salvar a fotografia mais recente da mesma sequencia");
})().catch(function(e){ console.error(e); process.exitCode=1; });
'''
    resultado = subprocess.run(
        ["node", "-e", harness, str(MODULO)],
        cwd=RAIZ, check=False, capture_output=True, text=True,
    )
    assert resultado.returncode == 0, resultado.stderr
