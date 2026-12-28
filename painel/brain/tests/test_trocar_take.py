"""Regressoes do Trocar do motor CEP e do helper ExtendScript."""

import subprocess
from pathlib import Path

from brain.editar import livre


ROOT = Path(__file__).resolve().parents[2]
LIVRE_JS = ROOT / "extension-vibe" / "js" / "v4" / "livre.js"
LIVRE_JSX = ROOT / "jsx" / "livre.jsx"
MIDIA_JSX = ROOT / "jsx" / "midia.jsx"


def _clip():
    return {"path": "F:/atual.mov", "start": 10.0, "end": 14.0, "track": 1}


def _take(src, score, inicio=0.0, fim=1.0):
    return {"src": src, "orig": "F:/" + src + ".mov", "in": inicio,
            "out": fim, "score": score}


def test_take_curto_continua_candidato_e_score_continua_mandando():
    pool = [_take("curto", 0.8), _take("longo", 0.9), _take("atual", 1.0), _take("excluido", 2.0)]
    assert [t["src"] for t in livre.candidatos_troca(_clip(), pool, ["excluido"])] == ["longo", "curto"]


def test_troca_planeja_take_curto_sem_recusar_por_duracao():
    clip = _clip()
    curto = _take("curto", 1.0, 2.0, 2.5)
    cands = livre.candidatos_troca(clip, [curto])
    assert cands == [curto]
    inicio, fim, _, _ = livre.corte_centrado(curto, 4.0, 30)
    assert round(fim - inicio, 3) == 0.5


def test_jsx_respeita_take_e_faz_troca_parcial_video_only():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
function Time(){ this.seconds = 0; }
function collection(items){const c={numItems:items.length};items.forEach((x,i)=>c[i]=x);return c;}
function param(nome,valor){return {displayName:nome,getValue:()=>valor,isTimeVarying:()=>false,
  setValue:(v)=>{valor=v;}};}
function componentes(){return collection([
  {matchName:"AE.ADBE Motion",displayName:"Movimento",properties:collection([
    param("Posição",[960,540]),param("Escala",100),param("Largura da escala",100),
    param("Escala uniforme",true),param("Rotação",0),param("Ponto de ancoragem",[960,540]),
    param("Filtro anti-tremulação",0)])},
  {matchName:"AE.ADBE Opacity",displayName:"Opacidade",properties:collection([
    param("Opacidade",100),param("Modo de mesclagem",18)])}
]);}
function run(total, originalIn, originalOut, falharSubclip, fonteRelativa, marcasAtuais){
  let subArgs = null, masterSetCalls = 0;
  const mediaStart=100*254016000000;
  let sub = {nodeId:"sub",name:"take [DECUPA.VIDEO VIDEO]",_dur:0,_in:0,_out:0,
    getProjectColumnsMetadata:function(){return JSON.stringify([
      {ColumnID:"Column.Intrinsic.MediaStart",ColumnValue:String(mediaStart)},
      {ColumnID:"Column.Intrinsic.SubclipStart",ColumnValue:String(mediaStart+this._in*254016000000)},
      {ColumnID:"Column.Intrinsic.SubclipEnd",ColumnValue:String(mediaStart+this._out*254016000000)}]);}};
  let pit = {mediaIn:0, mediaOut:total, setInPoint:function(v){this.mediaIn=v;},
    setOutPoint:function(v){this.mediaOut=v;}, getMediaPath:function(){return "F:/take.mov";},
    getInPoint:function(){return {seconds:marcasAtuais ? marcasAtuais[0] : 0};},
    getOutPoint:function(){return {seconds:marcasAtuais ? marcasAtuais[1] : total};},
    getProjectColumnsMetadata:function(){return JSON.stringify([
      {ColumnID:"Column.Intrinsic.VideoDuration",ColumnValue:String(total*254016000000)}]);},
    createSubClip:function(...args){subArgs=args;sub._in=args[1].seconds;sub._out=args[2].seconds;
      sub._dur=sub._out-sub._in;
      return falharSubclip ? null : sub;},
    children:{numItems:0}};
  pit.setInPoint=function(v){masterSetCalls++;this.mediaIn=v;};
  pit.setOutPoint=function(v){masterSetCalls++;this.mediaOut=v;};
  let target = {nodeId:"alvo",projectItem:{nodeId:"velho"},start:{seconds:10}, end:{seconds:14},
    inPoint:{seconds:4},outPoint:{seconds:8},components:componentes()};
  let calls = [];
  let track = {clips:{numItems:1,0:target}, overwriteClip:function(item, at){
    const pos=typeof at === "number" ? at : at.seconds;
    calls.push({item:item, at:pos});
    this.clips[0]={projectItem:item,start:{seconds:pos},end:{seconds:pos+item._dur},
      inPoint:{seconds:fonteRelativa ? 0 : item._in},
      outPoint:{seconds:fonteRelativa ? item._dur : item._out},components:componentes()};
  }};
  let root = {getMediaPath:function(){return "";}, children:{numItems:1,0:pit}};
  const sandbox = {app:{project:{activeSequence:{timebase:String(254016000000/30),
      videoTracks:{numTracks:1,0:track}},rootItem:root}},
    File:function(){this.exists=true;}, Time:Time, JSON:JSON, Math:Math, Number:Number,
    String:String, parseFloat:parseFloat, parseInt:parseInt, isNaN:isNaN, Error:Error};
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), sandbox);
  vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), sandbox);
  const resposta = sandbox.livreTrocarClipe("0", "10", "F:/take.mov",
    String(originalIn), String(originalOut), "");
  const offsetErrado=sandbox._lvFonteConfereJanelaSubclip(
    {entrada:0,saida:4},{ini:2.5,fim:6.5,dur:4},0.02,{ini:3.5,fim:7.5});
  return {resposta:resposta,dados:/^OK\s+/.test(resposta)?JSON.parse(resposta.replace(/^OK\s+/, "")):null,
    pit:pit,calls:calls,sub:sub,subArgs:subArgs,masterSetCalls:masterSetCalls,
    offsetErrado:offsetErrado};
}
let cheio = run(10, 4, 5);
assert.strictEqual(cheio.dados.parcial, true);
assert.strictEqual(cheio.masterSetCalls, 0);
assert.deepStrictEqual(cheio.subArgs.slice(1).map((x,i)=>i<2?x.seconds:x), [4,5,1,1,0]);
assert.strictEqual(cheio.calls.length, 1);
assert.strictEqual(cheio.calls[0].item, cheio.sub);
let relativo = run(10, 4, 5, false, true);
assert.match(relativo.resposta, /^OK /,
  "o Premiere reporta in/out do TrackItem relativos ao subclipe plantado");
assert.strictEqual(relativo.dados.source_in, 4);
assert.strictEqual(relativo.dados.source_out, 5);
assert.strictEqual(relativo.offsetErrado,false,
  "mesma duração com outro offset absoluto precisa falhar fechado");
let marcado = run(10, 4, 5, false, false, [4, 5]);
assert.deepStrictEqual(marcado.subArgs.slice(1, 3).map(x=>x.seconds), [4, 5],
  "IN/OUT marcados no Source Monitor não são os limites físicos da mídia");
assert.strictEqual(marcado.dados.parcial, true);
let curto = run(1.5, 0, 1);
assert.strictEqual(curto.dados.parcial, true);
assert.strictEqual(curto.dados.trocado_s, 1);
assert.strictEqual(curto.dados.duracao_corte, 4);
assert.strictEqual(curto.dados.rabo_preservado, true);
let falha = run(10, 4, 5, true);
assert.match(falha.resposta, /^ERRO .*só de vídeo.*timeline preservada/i);
assert.strictEqual(falha.calls.length, 0);
"""
    subprocess.run(
        ["node", "-e", harness, str(MIDIA_JSX), str(LIVRE_JSX)],
        cwd=ROOT, check=True, capture_output=True, text=True,
    )


def test_descarte_de_subclip_usa_bin_temporaria_e_prova_ausencia_por_node_id():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
function collection(items){const c={numItems:0};c.sync=function(){
  Object.keys(c).forEach(k=>{if(/^\d+$/.test(k))delete c[k];});
  items.forEach((x,i)=>c[i]=x);c.numItems=items.length;};c.sync();return c;}
const rootItems=[];let root;
function remove(items,item){const i=items.indexOf(item);if(i>=0)items.splice(i,1);}
const sub={name:"take [DECUPA.VIDEO VIDEO]",nodeId:"sub-1",children:collection([]),
  moveBin:function(bin){remove(rootItems,this);root.children.sync();bin._items.push(this);bin.children.sync();},
  deleteBin:function(){}};
rootItems.push(sub);
root={name:"ROOT",nodeId:"root",_items:rootItems,children:collection(rootItems),
  createBin:function(nome){const items=[];const bin={name:nome,nodeId:"trash-1",_items:items,
    children:collection(items),type:2,deleteBin:function(){
      items.splice(0);this.children.sync();remove(rootItems,this);root.children.sync();}};
    rootItems.push(bin);root.children.sync();return bin;}};
const sandbox={app:{project:{rootItem:root}},$:{sleep:function(){}},Date:Date,String:String,
  Number:Number,Math:Math,isFinite:isFinite,parseFloat:parseFloat,parseInt:parseInt};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox);
assert.strictEqual(sandbox._lvDescartarSubclipVideo(sub,null),true);
assert.strictEqual(rootItems.length,0,"subclipe ou lixeira ficaram no projeto");
"""
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JSX)],
        cwd=ROOT, check=True, capture_output=True, text=True,
    )


def test_trocar_prefere_master_e_ignora_subclip_com_o_mesmo_media_path():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const path="F:/take.mov";
const master={name:"take.mov",nodeId:"master",getMediaPath:()=>path};
const sub={name:"take [DECUPA.VIDEO VIDEO]",nodeId:"sub",getMediaPath:()=>path};
const root={findItemsMatchingMediaPath:function(p,ignore){
  assert.strictEqual(ignore,1);return [master];}};
const sandbox={app:{project:{rootItem:root}},midiaAcharOuImportar:function(){
  return {pedido:path,final:path,existe:true,origem:"projeto",item:sub};
},String:String,Number:Number,Math:Math,isFinite:isFinite,parseFloat:parseFloat,
  parseInt:parseInt,isNaN:isNaN,Date:Date,Object:Object};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox);
assert.strictEqual(sandbox._lvAcharOuImportar(path),master);
"""
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JSX)],
        cwd=ROOT, check=True, capture_output=True, text=True,
    )


def test_desfazer_trocar_exige_recibo_exato_restaura_alvo_e_remove_subclip():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let indice=12, originalAtivo=false, subExiste=true, descartes=0;
const original={nodeId:"track-antigo",projectItem:{nodeId:"master-antigo"},
  inPoint:{seconds:4},outPoint:{seconds:8}};
const sub={nodeId:"sub-novo",name:"take [DECUPA.VIDEO VIDEO]"};
const seq={sequenceID:"seq-1"};
const sandbox={app:{project:{activeSequence:seq}},String:String,Number:Number,Math:Math,
  isFinite:isFinite,parseFloat:parseFloat,parseInt:parseInt,isNaN:isNaN,Date:Date,
  Object:Object,Array:Array,JSON:JSON};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox);
sandbox._lvUndoIndice=()=>indice;
sandbox._lvDesfazerAteIndice=(antes)=>{indice=antes;originalAtivo=true;return true;};
sandbox._lvClipeEm=()=>originalAtivo?original:null;
sandbox._lvProjectItemPorNodeId=(id)=>subExiste&&id==="sub-novo"?sub:null;
sandbox._lvDescartarSubclipVideo=(item)=>{
  assert.strictEqual(item,sub);subExiste=false;descartes++;return true;};
const recibo={schema:1,tipo:"trocar",sequenceID:"seq-1",antes:10,depois:12,limite:4,
  track:0,start:10,original:{nodeId:"track-antigo",projectNodeId:"master-antigo",
    sourceIn:4,sourceOut:8},criados:[{nodeId:"sub-novo",nome:"take [DECUPA.VIDEO VIDEO]"}]};
const resposta=sandbox.livreDesfazerOperacao(JSON.stringify(recibo));
assert.match(resposta,/^OK /);
const dados=JSON.parse(resposta.replace(/^OK\s+/,""));
assert.strictEqual(dados.passos,2);
assert.strictEqual(dados.removidos,1);
assert.strictEqual(dados.residuos,0);
assert.strictEqual(indice,10);
assert.strictEqual(originalAtivo,true);
assert.strictEqual(subExiste,false);
assert.strictEqual(descartes,1);
"""
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JSX)],
        cwd=ROOT, check=True, capture_output=True, text=True,
    )


def test_trocar_entrega_recibo_ao_desfazer_atomico_do_painel():
    painel = LIVRE_JS.read_text(encoding="utf-8")
    trecho = painel[painel.index("VIBE.acoes.trocar = {"):painel.index("// ------------------------------------------------ INÍCIO · MEIO · FIM")]
    assert "detalhe.undo" in trecho
    assert "oferecerDesfazerAtomico" in trecho
    assert '"livreDesfazerOperacao"' in trecho


def test_preparo_transfere_ownership_exato_do_master_e_bins_ao_jsx():
    painel = LIVRE_JS.read_text(encoding="utf-8")
    midia = MIDIA_JSX.read_text(encoding="utf-8")
    jsx = LIVRE_JSX.read_text(encoding="utf-8")
    trecho = painel[painel.index("VIBE.acoes.trocar = {"):painel.index("// ------------------------------------------------ INÍCIO · MEIO · FIM")]

    assert "function (preparo)" in trecho
    assert "Number(preparo.importados) > 0" in trecho
    assert "preparo.binImportadosCriado" in trecho
    assert "preparo.binDecupagemCriado" in trecho
    assert 'var tinhaDecupagem = !!_midiaBinExistente("DECUPAGEM")' in midia
    assert 'var tinhaImportados = !!_midiaBinExistente("DECUPAGEM/IMPORTADOS")' in midia
    assert "binImportadosCriado: importados > 0 && !tinhaImportados" in midia
    assert "binDecupagemCriado: importados > 0 && !tinhaDecupagem" in midia
    assert "_lvAdotarMidiaPreparo(pit, importadoPreparoStr" in jsx


def test_mensagem_velha_de_duracao_morre_nos_dois_lados():
    painel = LIVRE_JS.read_text(encoding="utf-8")
    jsx = LIVRE_JSX.read_text(encoding="utf-8")
    assert "nenhum take da pool dura" not in painel
    assert "ficou mais curto que o corte" not in jsx
    assert "o take não tem mais material" in painel
    assert "getOutPoint" in jsx


def test_dupla_exposicao_escolhe_outros_takes_e_nao_repete_enquanto_ha_opcao():
    alvos = [
        {"path": "F:/atual-a.mov", "start": 10.0, "end": 14.0, "track": 0},
        {"path": "F:/atual-b.mov", "start": 20.0, "end": 23.0, "track": 1},
    ]
    pool = [
        _take("atual-a", 1.0, 0.0, 10.0),
        _take("atual-b", 1.0, 0.0, 10.0),
        _take("doador-1", 0.9, 2.0, 12.0),
        _take("doador-2", 0.8, 4.0, 14.0),
    ]

    doadores = livre.planejar_dupla_exposicao(alvos, pool, ciclo=0)

    assert [d["orig"] for d in doadores] == ["F:/doador-1.mov", "F:/doador-2.mov"]
    assert all(d["orig"].lower() != alvos[i]["path"].lower() for i, d in enumerate(doadores))
    assert round(doadores[0]["out"] - doadores[0]["in"], 3) == 4.0
    assert round(doadores[1]["out"] - doadores[1]["in"], 3) == 3.0


def test_dupla_exposicao_sem_outro_take_falha_sem_inventar_doador():
    alvos = [{"path": "F:/atual.mov", "start": 10.0, "end": 14.0, "track": 0}]
    assert livre.planejar_dupla_exposicao(alvos, [_take("atual", 1.0, 0.0, 10.0)]) == []


# ------------------------------------------------ trocar por take escolhido

def test_take_escolhido_manda_e_ignora_pool_e_ciclo():
    """Take escolhido na aba Takes entra exatamente; nao cicla, nao usa a pool."""
    clip = _clip()
    pool = [_take("longo", 0.9), _take("curto", 0.8)]
    escolhido = {"src": "escolhido", "orig": "F:/escolhido.mov",
                 "in": 1.0, "out": 5.0, "score": 0.1}
    tk, n, ciclo = livre.escolher_take_troca(clip, pool, ciclo=3,
                                             take_escolhido=escolhido)
    assert tk["orig"] == "F:/escolhido.mov"
    assert tk["src"] == "escolhido"
    assert (round(tk["in"], 3), round(tk["out"], 3)) == (1.0, 5.0)
    assert (n, ciclo) == (1, 0)


def test_take_escolhido_pode_ser_a_mesma_fonte_do_corte():
    """O editor escolheu de proposito: assertivo, sem filtro de fonte-diferente."""
    clip = _clip()  # F:/atual.mov
    escolhido = {"src": "atual", "orig": "F:/atual.mov", "in": 0.0, "out": 8.0}
    tk, n, ciclo = livre.escolher_take_troca(clip, [], take_escolhido=escolhido)
    assert tk["orig"] == "F:/atual.mov"
    assert (n, ciclo) == (1, 0)


def test_take_escolhido_coage_numeros_de_string():
    clip = _clip()
    escolhido = {"src": "e", "orig": "F:/e.mov", "in": "2.0", "out": "6.5"}
    tk, _, _ = livre.escolher_take_troca(clip, [], take_escolhido=escolhido)
    assert (round(tk["in"], 3), round(tk["out"], 3)) == (2.0, 6.5)


def test_sem_escolhido_cai_no_ciclo_por_nota():
    """Regressao: sem escolhido, comportamento atual (candidatos por nota + ciclo)."""
    clip = _clip()
    pool = [_take("longo", 0.9), _take("curto", 0.8)]
    tk0, n0, c0 = livre.escolher_take_troca(clip, pool, ciclo=0)
    tk1, n1, c1 = livre.escolher_take_troca(clip, pool, ciclo=1)
    assert (tk0["src"], n0, c0) == ("longo", 2, 0)
    assert (tk1["src"], n1, c1) == ("curto", 2, 1)


def test_escolhido_invalido_sem_orig_cai_no_automatico():
    clip = _clip()
    pool = [_take("longo", 0.9)]
    tk, _, _ = livre.escolher_take_troca(clip, pool,
                                         take_escolhido={"src": "x", "in": 0, "out": 1})
    assert tk["src"] == "longo"


def test_sem_candidato_e_sem_escolhido_retorna_none():
    clip = _clip()  # F:/atual.mov -> pool so com a propria fonte = vazia
    tk, n, c = livre.escolher_take_troca(clip, [_take("atual", 1.0)])
    assert tk is None and n == 0


TAKES_JS = ROOT / "extension-vibe" / "js" / "v4" / "takes.js"


def test_trocar_por_take_escolhido_tem_afordancias_nos_dois_lados():
    """A troca assertiva liga a aba Takes (armar) na aba Livre (aplicar/desarmar)."""
    painel = LIVRE_JS.read_text(encoding="utf-8")
    takes = TAKES_JS.read_text(encoding="utf-8")
    # livre: contrato com o Python + prevoo com armado, clear e caminho de ida
    assert "take_escolhido" in painel
    assert "trocarAlvo" in painel
    assert "vai trocar por" in painel
    assert "automático" in painel
    assert "escolher take específico" in painel
    # takes: botao que arma este take e pula pra Livre
    assert "armarTroca" in takes
    assert "trocarAlvo" in takes
    assert "tk-troca" in takes
    assert 'irAba("livre")' in takes
