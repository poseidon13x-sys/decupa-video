"""F4: Início/Meio/Fim troca a fonte e preserva o tratamento do TrackItem."""

import json
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
LIVRE_JS = ROOT / "extension-vibe" / "js" / "v4" / "livre.js"
LIVRE_JSX = ROOT / "jsx" / "livre.jsx"
MIDIA_JSX = ROOT / "jsx" / "midia.jsx"


def _run_node(harness: str, *paths: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["node", "-e", harness, *(str(path) for path in paths)],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )


def test_inicio_meio_fim_calcula_tres_janelas_reais_e_clampa_nudges():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {ui:{}, icons:{}, estado:{}, ponte:{CANCELADO:{}}, env:{isCEP:false}};
const contexto = {window:{VIBE}, document:{}, console, Promise, JSON, Object, Array,
  Number, String, Error, Math, Date, RegExp, isFinite, setTimeout:()=>0, clearTimeout:()=>{}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});

const take = {in:2, out:9};
const alvo = {start:10, end:12, inPoint:4};
assert.strictEqual(VIBE.calcularJanelaTake(take, alvo, "inicio"), 2);
assert.strictEqual(VIBE.calcularJanelaTake(take, alvo, "meio"), 4.5);
assert.strictEqual(VIBE.calcularJanelaTake(take, alvo, "fim"), 7);
assert.strictEqual(VIBE.calcularJanelaTake(take, alvo, "antes"), 3.5);
assert.strictEqual(VIBE.calcularJanelaTake(take, alvo, "depois"), 4.5);
assert.strictEqual(VIBE.calcularJanelaTake(take, {...alvo, inPoint:2.1}, "antes"), 2);
assert.strictEqual(VIBE.calcularJanelaTake(take, {...alvo, inPoint:6.8}, "depois"), 7);
"""
    _run_node(harness, LIVRE_JS)

    codigo = LIVRE_JS.read_text(encoding="utf-8")
    assert "janelaAplicar(info, calcularJanelaTake(info.take, info.alvo, sub))" in codigo
    assert "detalhe.source_in" in codigo and "detalhe.source_out" in codigo


HARNESS_TROCA = r"""
const fs = require("fs"), vm = require("vm");
function Time(){ this.seconds = 0; this.ticks = "0"; }
function collection(items){
  const c = {numItems:items.length};
  items.forEach((item, i) => { c[i] = item; });
  return c;
}
function valor(v){ return JSON.parse(JSON.stringify(v)); }
function param(nome, inicial, opts){
  opts = opts || {};
  let atual = valor(inicial);
  const p = {
    displayName:nome,
    getValue:() => valor(atual),
    isTimeVarying:() => !!opts.keyframes
  };
  if (!opts.semEscrita) {
    p.setValue = (v) => {
      if (opts.recusaEscrita) throw new Error("parametro bloqueado");
      atual = valor(v); return 0;
    };
  }
  p.valor = () => valor(atual);
  return p;
}
function comp(matchName, displayName, params){
  return {matchName, displayName, properties:collection(params)};
}
function intrinsecos(ajustes){
  ajustes = ajustes || {};
  return [
    comp("AE.ADBE Motion", "Movimento", [
      param("Posição", ajustes.posicao || [960,540]),
      param("Escala", ajustes.escala === undefined ? 100 : ajustes.escala,
        {keyframes:!!ajustes.keyframesEscala,recusaEscrita:!!ajustes.recusaEscala}),
      param("Largura da escala", ajustes.largura === undefined ? 100 : ajustes.largura),
      param("Escala uniforme", ajustes.uniforme === undefined ? true : ajustes.uniforme),
      param("Rotação", ajustes.rotacao || 0),
      param("Ponto de ancoragem", ajustes.ancora || [960,540]),
      param("Filtro anti-tremulação", ajustes.anti || 0)
    ]),
    comp("AE.ADBE Opacity", "Opacidade", [
      param("Opacidade", ajustes.opacidade === undefined ? 100 : ajustes.opacidade),
      param("Modo de mesclagem", ajustes.mesclagem === undefined ? 18 : ajustes.mesclagem)
    ])
  ];
}
function componenteEfeito(valores, semEscrita){
  return comp("AE.ADBE Lumetri", "Lumetri Color", [
    param("Exposição", valores[0], {semEscrita:!!semEscrita}),
    param("Saturação", valores[1])
  ]);
}
function ler(compAlvo, nome){
  for (let i=0; i<compAlvo.properties.numItems; i++) {
    if (compAlvo.properties[i].displayName === nome) return compAlvo.properties[i].valor();
  }
  return null;
}

function executar(modo){
  modo = modo || {};
  let criacoes = 0, sobrescritas = 0, undos = 0, audioWrites = 0;
  let subArgs = null, atual = null, original = null;
  const efeitoOriginal = componenteEfeito([1.25, 112], !!modo.semEscrita);
  const compsOriginais = intrinsecos({posicao:[840,460],escala:127,rotacao:8,
    ancora:[800,450],opacidade:73,mesclagem:18,keyframesEscala:!!modo.keyframes});
  compsOriginais.push(efeitoOriginal);
  const masterAntigo = {nodeId:"master-antigo",name:"take-antigo"};
  original = {
    nodeId:"trackitem-antigo", projectItem:masterAntigo, name:"corte antigo",
    start:{seconds:10}, end:{seconds:14}, inPoint:{seconds:4}, outPoint:{seconds:8},
    components:collection(compsOriginais)
  };
  atual = original;

  const sub = {nodeId:"sub-novo", name:"sub novo", _in:2, _out:6,
    moveBin:()=>{}, deleteBin:()=>{}};
  const masterNovo = {
    nodeId:"master-novo", name:"take.mov", duration:{seconds:20},
    getMediaPath:()=>"F:/take.mov", getInPoint:()=>({seconds:0}),
    getOutPoint:()=>({seconds:20}),
    createSubClip:function(){
      criacoes++; subArgs = Array.prototype.slice.call(arguments);
      sub._in = subArgs[1].seconds; sub._out = subArgs[2].seconds;
      return sub;
    }
  };
  const root = {getMediaPath:()=>"",children:collection([masterNovo])};
  const clips = {numItems:1,0:original};
  function trocarColecao(cl){ clips[0]=cl; clips.numItems=1; atual=cl; }
  const track = {clips, overwriteClip:function(item, at){
    sobrescritas++;
    if (modo.semMutacao) return;
    const pos = typeof at === "number" ? at : at.seconds;
    const delta = modo.faixaErrada ? 1 : 0;
    const novos = intrinsecos({});
    const cl = {nodeId:"trackitem-novo",projectItem:modo.semConfirmacao?{nodeId:"outro-sub"}:item,
      name:item.name,
      start:{seconds:pos},end:{seconds:pos+(item._out-item._in)},
      inPoint:{seconds:item._in+delta},outPoint:{seconds:item._out+delta},
      components:collection(modo.falhaDestino?intrinsecos({recusaEscala:true}):novos)};
    trocarColecao(cl);
  }};
  const seq = {sequenceID:"seq1",timebase:String(254016000000/30),
    videoTracks:{numTracks:1,0:track}};

  const qclip = {
    get start(){ return atual.start; },
    get numComponents(){ return atual.components.numItems; },
    getComponentAt:(i)=>({id:"qe-"+i,name:atual.components[i].displayName,
      matchName:atual.components[i].matchName}),
    addVideoEffect:function(fx){
      const novo = componenteEfeito([0,100], false);
      atual.components[atual.components.numItems] = novo;
      atual.components.numItems += 1;
    }
  };
  const qtrack = {numItems:1,getItemAt:()=>qclip};
  const qseq = {getVideoTrackAt:()=>qtrack};
  const qeProject = {
    getActiveSequence:()=>qseq,
    getVideoEffectByName:(nome)=>nome === "Lumetri Color" ? {name:nome} : null,
    undo:function(){ undos++; trocarColecao(original); }
  };
  const sandbox = {
    $:{global:{},sleep:()=>{}}, app:{enableQE:()=>{},project:{activeSequence:seq,
      rootItem:root,importFiles:()=>{}}}, qe:{project:qeProject}, File:function(){this.exists=true;},
    Time, JSON, Math, Number, String, Date, parseFloat, parseInt, isNaN, isFinite, Error
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox,{filename:process.argv[1]});
  vm.runInContext(fs.readFileSync(process.argv[2],"utf8"),sandbox,{filename:process.argv[2]});
  const resposta = sandbox.livreTrocarClipe("0","10","F:/take.mov","2","6","take ▸ 0:02.0");
  const payload = /^OK\s+/.test(resposta) ? JSON.parse(resposta.replace(/^OK\s+/,"")) : null;
  const movimento = atual.components[0], opacidade = atual.components[1];
  let lumetri = null;
  for(let i=0;i<atual.components.numItems;i++){
    if(atual.components[i].matchName === "AE.ADBE Lumetri") lumetri=atual.components[i];
  }
  return {resposta,payload,criacoes,sobrescritas,undos,audioWrites,
    flags:subArgs&&subArgs.slice(3),mesmoOriginal:atual===original,
    posicao:ler(movimento,"Posição"),escala:ler(movimento,"Escala"),
    rotacao:ler(movimento,"Rotação"),opacity:ler(opacidade,"Opacidade"),
    lumetri:lumetri?[ler(lumetri,"Exposição"),ler(lumetri,"Saturação")]:null};
}

process.stdout.write(JSON.stringify({
  sucesso:executar({}),
  keyframe:executar({keyframes:true}),
  semEscrita:executar({semEscrita:true}),
  faixaErrada:executar({faixaErrada:true}),
  semConfirmacao:executar({semConfirmacao:true}),
  semMutacao:executar({semMutacao:true}),
  falhaDestino:executar({falhaDestino:true})
}));
"""


def _resultado_troca() -> dict:
    proc = _run_node(HARNESS_TROCA, MIDIA_JSX, LIVRE_JSX)
    return json.loads(proc.stdout)


def test_troca_video_only_preserva_motion_opacity_e_efeito_estatico():
    resultado = _resultado_troca()["sucesso"]

    assert resultado["resposta"].startswith("OK ")
    # createSubClip(nome, t0, t1, hasHardBoundaries, takeVideo, takeAudio):
    # a borda dura passou de 0 para 1 de propósito (jsx/livre.jsx,
    # _lvCriarSubclipVideo — «limite duro impede o overwrite de estender para
    # fora do take escolhido»; entrou com o conserto de quantização do host
    # em d37f529d/37b28c37). Vídeo sim, áudio não, continua igual.
    assert resultado["flags"] == [1, 1, 0]
    assert resultado["sobrescritas"] == 1
    assert resultado["audioWrites"] == 0
    assert resultado["posicao"] == [840, 460]
    assert resultado["escala"] == 127
    assert resultado["rotacao"] == 8
    assert resultado["opacity"] == 73
    assert resultado["lumetri"] == [1.25, 112]
    assert resultado["payload"]["source_in"] == 2
    assert resultado["payload"]["source_out"] == 6
    assert resultado["payload"]["video_only"] is True
    assert resultado["payload"]["tratamento_reaplicado"] is True
    assert resultado["payload"]["efeitos_reaplicados"] == 1


def test_keyframe_em_intrinseco_aborta_antes_de_mutar():
    # Motion/Opacity são obrigatórios pro contrato de reaplicação — um
    # parâmetro intrínseco incopiável (keyframe na Escala) continua abortando
    # o lote inteiro antes de qualquer mutação (a972042 preservou isso).
    caso = _resultado_troca()["keyframe"]

    assert caso["resposta"].startswith("ERRO ")
    assert "keyframe" in caso["resposta"].lower()
    assert "nada foi alterado" in caso["resposta"].lower()
    assert caso["criacoes"] == 0
    assert caso["sobrescritas"] == 0


def test_efeito_sem_escrita_e_pulado_com_aviso_sem_abortar_a_troca():
    # Contrato novo do R8-02 (f576203 + a972042): efeito ADICIONADO com
    # parâmetro incopiável (Lumetri sem setValue) é PULADO com aviso leigo;
    # a troca segue, o tratamento intrínseco é reaplicado e o efeito
    # incompatível NÃO entra pela metade no clipe novo.
    caso = _resultado_troca()["semEscrita"]

    assert caso["resposta"].startswith("OK ")
    assert caso["sobrescritas"] == 1
    assert caso["payload"]["tratamento_reaplicado"] is True
    assert caso["payload"]["efeitos_reaplicados"] == 0
    avisos = caso["payload"].get("avisos") or []
    assert any("não consigo copiar" in aviso.lower() for aviso in avisos)
    assert caso["lumetri"] is None
    assert caso["posicao"] == [840, 460]
    assert caso["escala"] == 127
    assert caso["opacity"] == 73


def test_faixa_de_fonte_divergente_e_detectada_e_desfeita():
    resultado = _resultado_troca()["faixaErrada"]

    assert resultado["resposta"].startswith("ERRO ")
    assert "trecho" in resultado["resposta"].lower()
    assert "desfiz" in resultado["resposta"].lower()
    assert resultado["sobrescritas"] == 1
    assert resultado["undos"] == 1
    assert resultado["mesmoOriginal"] is True


def test_falha_de_confirmacao_ou_reaplicacao_desfaz_a_troca():
    resultado = _resultado_troca()

    for caso in (resultado["semConfirmacao"], resultado["falhaDestino"]):
        assert caso["resposta"].startswith("ERRO ")
        assert "desfiz" in caso["resposta"].lower()
        assert caso["sobrescritas"] == 1
        assert caso["undos"] >= 1
        assert caso["mesmoOriginal"] is True


def test_falha_de_confirmacao_nao_desfaz_trabalho_anterior_se_alvo_esta_intacto():
    caso = _resultado_troca()["semMutacao"]

    assert caso["resposta"].startswith("ERRO ")
    assert "nada foi alterado" in caso["resposta"].lower()
    assert caso["sobrescritas"] == 1
    assert caso["undos"] == 0
    assert caso["mesmoOriginal"] is True
