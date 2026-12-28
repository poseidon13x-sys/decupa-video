# -*- coding: utf-8 -*-
"""Diretor por região — contrato painel→motor→aplicador (spec 2026-08-06)."""
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
FLUXO = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
APLICADOR = RAIZ / "jsx" / "criar_sequencia.jsx"


def _fluxo():
    return FLUXO.read_text(encoding="utf-8")


def test_rodar_diretor_le_regiao_armada():
    fluxo = _fluxo()
    assert "regiaoArmada" in fluxo
    # o argv nasce em diretor-args.js (gerador único); o painel produz pedido.regiao
    assert "pedido.regiao = { camadaId: regiao.camadaId, inicio: regiao.inicio, fim: regiao.fim };" in fluxo
    gerador = (FLUXO.parent / "diretor-args.js").read_text(encoding="utf-8")
    assert "--regiao" in gerador
    assert "--excluir-usados" in gerador


def test_regiao_armada_tem_desarme_visivel():
    fluxo = _fluxo()
    assert "montando só" in fluxo or "montando so" in fluxo
    assert 'icone: "fechar"' in fluxo
    assert "salvarMemoria({ regiaoArmada: null })" in fluxo


def test_painel_entrega_usados_fora_da_regiao_e_carimba_o_plano():
    fluxo = _fluxo()
    trecho = fluxo[fluxo.index("async function rodarDiretor"):fluxo.index(
        "function renderRefinar", fluxo.index("async function rodarDiretor")
    )]
    assert 'evalJsx("editarDumpTimeline"' in trecho
    assert 'gravarTmp("usados_regiao.json"' in trecho
    assert "pedido.regiao = { camadaId: regiao.camadaId, inicio: regiao.inicio, fim: regiao.fim };" in trecho
    assert "pedido.regiao.excluirUsadosPath = " in trecho
    gerador = (FLUXO.parent / "diretor-args.js").read_text(encoding="utf-8")
    assert 'args.push("--multibpm", "musica:" + str(regiao.camadaId));' in gerador
    assert 'args.push("--regiao", str(regiao.inicio) + ":" + str(regiao.fim));' in gerador
    assert "dadosClips.regiao" in trecho


def test_aplicador_tem_clamp_e_limpeza_exclusivos_da_janela():
    jsx = APLICADOR.read_text(encoding="utf-8")
    trecho = jsx[jsx.index("function criarAplicarClips"):jsx.index(
        "function criarRitmoRestaurar"
    )]
    assert "dados && dados.regiao" in trecho
    assert "_inteiroNaRegiao" in trecho
    assert "_cruzaFronteiraDaRegiao" in trecho
    assert "há um clipe atravessando a fronteira da região" in trecho
    assert "o plano tentou plantar um clipe fora da região" in trecho
    limpeza = trecho[trecho.index("// 0) LIMPA"):trecho.index(
        "var limpezaCompleta", trecho.index("// 0) LIMPA")
    )]
    assert "_inteiroNaRegiao" in limpeza


def test_clipe_cruzando_fronteira_recusa_antes_de_tocar_timeline():
    harness = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const jsx=process.argv[1];
function lista(itens,chave){
  const c={};itens.forEach((x,i)=>c[i]=x);c[chave]=itens.length;return c;
}
function Time(){this.seconds=0;this.ticks="0";}
let subclips=0,removidos=0;
const master={name:"A.mov",nodeId:"master",children:lista([],"numItems"),
 getMediaPath:()=>"F:/A.mov",createSubClip:()=>{subclips++;return {name:"sub",nodeId:"sub",
 getMediaPath:()=>"F:/A.mov",moveBin:()=>{},deleteBin:()=>{}};}};
const existente={name:"ATRAVESSA",projectItem:master,start:{seconds:9},end:{seconds:11},
 inPoint:{seconds:0},outPoint:{seconds:2},remove:()=>{removidos++;}};
const track={clips:lista([existente],"numItems"),isLocked:()=>false,overwriteClip:()=>{}};
const videoTracks=lista([track],"numTracks"),audioTracks=lista([],"numTracks");
const seq={sequenceID:"seq",name:"EDIT",videoTracks,audioTracks,timebase:"8467200000",
 getSettings:()=>({videoFrameRate:{ticks:String(254016000000/30)}}),clone:()=>true};
const sequences=lista([seq],"numSequences");
const root={children:lista([master],"numItems")};
const app={project:{sequences,rootItem:root,activeSequence:seq}};
const payload={fps:30,regiao:{inicio:10,fim:20},clips:[{orig:"F:/A.mov",in:0,out:1,
 start:10,end:11,dur_timeline_s:1,_start_f:300,_dur_f:30,track:0,audio:"nenhum"}]};
function File(){this.exists=true;this.open=()=>true;this.read=()=>JSON.stringify(payload);this.close=()=>{};}
const context={app,Time,File,Folder:function(){},console,Date,Math,JSON,Object,Array,
 Number,String,Boolean,RegExp,Error,isFinite,isNaN,parseInt,parseFloat,$:{global:{}}};
vm.createContext(context);let code=fs.readFileSync(jsx,"utf8").replace(/^#.*$/mg,"");
vm.runInContext(code,context,{filename:jsx});
const raw=context.criarAplicarClips("seq","EDIT","clips.json");
assert.match(raw,/^ERRO há um clipe atravessando a fronteira da região/);
assert.strictEqual(subclips,0);assert.strictEqual(removidos,0);
'''
    subprocess.run(
        ["node", "-e", harness, str(APLICADOR)], cwd=RAIZ, check=True,
        capture_output=True, text=True,
    )


def test_javascript_do_fluxo_continua_sintaticamente_valido():
    subprocess.run(
        ["node", "--check", str(FLUXO)], cwd=RAIZ, check=True,
        capture_output=True, text=True,
    )


def test_regiao_carimbada_usa_o_menor_entre_1a_batida_e_offset_da_musica():
    """2ª ocorrência da classe âncora-vs-1ª-batida (achado ao vivo, R4B).

    regioes() (painel) usa a 1ª BATIDA como início da região armada — é a
    referência certa pro gate de staleness (1d9d04d). Mas quem POSICIONA
    cada clipe do plano é o motor Python via _anchor_tl (offset_timeline da
    música, prioritário sobre a 1ª batida). Quando a música tem
    offset_timeline=0 e 1ª batida=0,163s (caso real medido: RASCUNHO_A_clips
    .json com clipes começando em 0.0), carimbar a região só com a 1ª batida
    faz _inteiroNaRegiao/_cruzaFronteiraDaRegiao (criar_sequencia.jsx)
    reprovarem TODO plano e todo clipe pré-existente que comece antes dela —
    mesmo com o gate Python (1d9d04d) já correto. dadosClips.regiao precisa
    do MENOR dos dois: nunca mais apertado que o offset real da música.
    """
    fluxo = _fluxo()
    assert "function inicioContencaoDaRegiao" in fluxo
    trecho = fluxo[fluxo.index("async function rodarDiretor"):fluxo.index(
        "function renderRefinar", fluxo.index("async function rodarDiretor")
    )]
    assert "inicioContencaoDaRegiao(regiao, mont.mem.camadas)" in trecho

    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const fluxoPath = process.argv[1];
const src = fs.readFileSync(fluxoPath, "utf8");
const iInicio = src.indexOf("function offsetTimelineDaMusica");
const iFim = src.indexOf("function passoSeg");
assert.ok(iInicio > 0 && iFim > iInicio, "não achei o par de helpers no fluxo.js");
const trecho = src.slice(iInicio, iFim);
const context = {};
vm.createContext(context);
vm.runInContext(trecho, context, { filename: fluxoPath });

// caso real medido ao vivo (R4B): offset_timeline=0, 1ª batida=0.163s
const camadas = [{ id: "c1", musica: { offset_timeline: 0 } }];
const regiao = { camadaId: "c1", inicio: 0.163, fim: 170.79 };
assert.strictEqual(context.inicioContencaoDaRegiao(regiao, camadas), 0,
  "tem que usar o offset_timeline real (0), não a 1ª batida (0.163)");

// offset_timeline DEPOIS da 1ª batida armada (grade editada/movida): a
// região nunca deve alargar além do que foi armado -- só apertar nunca é o
// caso aqui, mas o min() já cobre: se o offset for MAIOR, o início
// carimbado continua o valor armado (mínimo dos dois).
const camadasOffsetMaior = [{ id: "c1", musica: { offset_timeline: 9 } }];
assert.strictEqual(
  context.inicioContencaoDaRegiao(regiao, camadasOffsetMaior), 0.163);

// sem música/offset (camada só com markers, por ex.): cai pra 1ª batida --
// fallback seguro, comportamento de hoje preservado.
const camadasSemMusica = [{ id: "c1" }];
assert.strictEqual(
  context.inicioContencaoDaRegiao(regiao, camadasSemMusica), 0.163);

// camada não encontrada (id não bate): mantém o valor armado tal qual.
assert.strictEqual(
  context.inicioContencaoDaRegiao({ camadaId: "outra", inicio: 5, fim: 10 }, camadas),
  5);
'''
    subprocess.run(
        ["node", "-e", harness, str(FLUXO)], cwd=RAIZ, check=True,
        capture_output=True, text=True,
    )
