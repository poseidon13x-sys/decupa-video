"""Contrato do pós-aplicador temporal do Diretor no CEP."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FLUXO = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"
LIVRE_JS = ROOT / "extension-vibe" / "js" / "v4" / "livre.js"
LIVRE_JSX = ROOT / "jsx" / "livre.jsx"
CRIAR_JSX = ROOT / "jsx" / "criar_sequencia.jsx"


def test_javascript_do_fluxo_continua_sintaticamente_valido():
    subprocess.run(["node", "--check", str(FLUXO)], cwd=ROOT, check=True,
                   capture_output=True, text=True)


def test_lista_de_sequencias_identifica_a_ativa_mesmo_com_nomes_duplicados():
    jsx = CRIAR_JSX.read_text(encoding="utf-8")
    trecho = jsx[jsx.index("function listarSequenciasVibe"):jsx.index("function ativarSequencia(")]
    assert "activeSequence.sequenceID" in trecho
    assert "ativaId: ativaId" in trecho


def test_abrir_sequencia_nao_confirma_sucesso_se_o_host_continuou_em_outra():
    jsx = CRIAR_JSX.read_text(encoding="utf-8")
    helper = jsx[jsx.index("function _abrirNoTimeline"):jsx.index("function _seqPorId")]
    por_id = jsx[jsx.index("function ativarSequenciaPorId"):jsx.index("function removerSequenciaPorId")]
    assert "app.project.activeSequence" in helper
    assert "return abriu" in helper
    assert "if (!_abrirNoTimeline(sq))" in por_id
    assert "ERRO não consegui abrir a sequência" in por_id


def test_abrir_sequencia_pede_a_aba_timeline_antes_do_fallback_de_active_sequence():
    """Trocar activeSequence antes faz openSequence no-op e deixa a aba antiga visível."""
    jsx = CRIAR_JSX.read_text(encoding="utf-8")
    helper = jsx[jsx.index("function _abrirNoTimeline"):jsx.index("function _seqPorId")]
    abrir_timeline = helper.index("app.project.openSequence(sid)")
    fallback_host = helper.index("app.project.activeSequence = seq", abrir_timeline)
    assert abrir_timeline < fallback_host
    assert "if (!abriuAba) { return false; }" in helper


def test_aplicador_revalida_em_cada_item_e_roda_antes_dos_efeitos():
    js = FLUXO.read_text(encoding="utf-8")
    inicio = js.index("async function aplicarRitmoDiretor")
    fim = js.index("function renderDiretor", inicio)
    trecho = js[inicio:fim]
    assert "var ordem = _ritmoOrdenar(eventos)" in trecho
    assert "for (var oi = 0; oi < ordem.length; oi++)" in trecho
    assert "criarRitmoPreparar" in trecho
    assert "VIBE.rampCloneUXP.clonar" in trecho
    assert trecho.index("criarRitmoPreparar") < trecho.index("await VIBE.rampCloneUXP.clonar")
    # montar passa pelo resolvedor de mídia (02/08/2026): mesma ordem de sempre,
    # só que oferecendo importar o que falta antes de desistir
    pos_clips = js.index("await aplicarClipsResolvendoMidias")
    pos_parcial = js.index('throw new Error("montagem parcial:', pos_clips)
    pos_ritmo = js.index("await aplicarRitmoDiretor", pos_clips)
    pos_fx = js.index("aplicarEfeitosDiretor", pos_ritmo)
    assert pos_clips < pos_parcial < pos_ritmo < pos_fx
    assert "if (motorFinal.novo)" in js
    assert "seqFxAtiva && motorFinal.novo" not in js
    assert "allow_optical_flow: false" in trecho
    assert 'ev.resultado = { status: "aplicando"' in trecho
    assert "skip && skip.already_applied" in trecho
    assert "reconciliado: true" in trecho
    assert "env.fs.renameSync(tmp, path)" in js
    assert "catch (eW) {}" not in js[js.index("function _ritmoSalvar"):js.index("function _ritmoLimparTmp")]


def test_painel_entrega_fps_real_da_timeline_ao_diretor():
    """O setup pode estar velho; o fps enviado ao Python vem da EDIÇÃO ativa."""
    js = FLUXO.read_text(encoding="utf-8")
    trecho = js[js.index("async function rodarDiretor"):js.index("function renderRefinar")]
    assert 'fps: fpsTimelineReal > 0 ? fpsTimelineReal : 0,' in trecho
    assert 'args.push("--fps-timeline", String(fps))' in \
        (FLUXO.parent / "diretor-args.js").read_text(encoding="utf-8")
    assert 'fpsTimelineReal = Number((dumpEdicaoAlvo.seq || {}).fps)' in trecho

    py = (ROOT / "brain" / "editar" / "diretor.py").read_text(encoding="utf-8")
    assert 'ap.add_argument("--fps-timeline", type=float' in py


def test_plantio_honra_duracao_final_e_endereco_completo():
    jsx = CRIAR_JSX.read_text(encoding="utf-8")
    assert "var pos = geo.pos, durTimeline = geo.dur" in jsx
    assert "coPlantio = Math.min(co, ci + durTimeline * velocidadeSlow)" in jsx
    assert "coPlantio = Math.min(co, ci + durTimeline)" in jsx
    assert "t1.seconds = coPlantio" in jsx
    assert "pi.setOutPoint(coPlantio, 4)" not in jsx[
        jsx.index("function criarAplicarClips"):jsx.index("function criarRitmoRestaurar")
    ]
    assert "pi.createSubClip(nomeSC, t0, t1, 0, 1, ehFala ? 1 : 0)" in jsx
    assert "if (!alvo || alvo === pi)" in jsx
    assert "duracaoDivergente: duracaoDivergente" in jsx
    assert "videoOnlyFalhas: videoOnlyFalhas" in jsx
    # (02/08: cada saída do plantio passou a registrar o motivo pro editor)
    assert "o subclip do take sumiu antes do plantio" in jsx
    assert "videoOnlyFalhas++; return false;" in jsx
    trecho_poe = jsx[jsx.index("function _poe(c)"):jsx.index("// 0) LIMPA", jsx.index("function _poe(c)"))]
    assert "catch (eSC) { alvo = pi; }" not in trecho_poe
    assert "function criarRitmoRestaurar" in jsx
    fallback = jsx[jsx.index("function criarRitmoRestaurar"):jsx.index("function criarRitmoPreparar")]
    assert 'pi.createSubClip(nome, t0, t1, 0, 1, 0)' in fallback
    assert "fallbackIn = fallbackOut - dur" in fallback
    assert "Math.abs(fimReal - end) > tol" in fallback
    assert 'velocidade: 1' in fallback and 'videoOnly: true' in fallback
    assert "function criarRitmoPreparar" in jsx
    trecho = jsx[jsx.index("function criarRitmoPreparar"):]
    for campo in ("track", "start", "end", "orig", "take_id"):
        assert campo in trecho
    for campo in ("source_in", "source_out", "plant_end", "expected_path", "expected_nodeId"):
        assert campo in trecho
    assert 'nodeId = String(cl.projectItem.nodeId || "")' in trecho
    assert "trackItemNodeId" in trecho
    assert "exportAsFinalCutProXML(xmlFile.fsName)" in jsx


def test_criar_aplicar_clips_planta_start_frame_por_ticks_nativos():
    jsx = CRIAR_JSX.read_text(encoding="utf-8")
    inicio = jsx.index("function criarAplicarClips")
    fim = jsx.index("function criarRitmoRestaurar", inicio)
    trecho = jsx[inicio:fim]
    assert "seq.timebase" in trecho
    assert "function _ticksDeFrame" in trecho
    assert "Number perde unidades acima de 2^53" in trecho
    assert "base.charAt(i)" in trecho
    assert "parseInt(frame, 10) * parseFloat(ticksPorFrame)" not in trecho
    assert "var startPlano = parseInt(c._start_f" in trecho
    assert "Math.round(startPlano * fpsMontagem / fpsPlano)" in trecho
    assert "Math.round(fimPlano * fpsMontagem / fpsPlano)" in trecho
    assert "var startF = geo.startF, durF = geo.durF" in trecho
    assert "var posTicks = _ticksDeFrame(startF)" in trecho
    assert "tr.overwriteClip(alvo, posTicks)" in trecho
    assert "tt.ticks = posTicks" in trecho
    assert "tr.overwriteClip(alvo, pos)" not in trecho
    assert "fimPlantio.ticks = _ticksDeFrame(startF + durF)" in trecho


def test_bin_tecnico_nao_apaga_subclips_sem_prova_global_de_desuso():
    jsx = CRIAR_JSX.read_text(encoding="utf-8")
    trecho = jsx[jsx.index("function _binMontagem"):jsx.index("function _descartarSubclip")]
    assert "velho.deleteBin" not in trecho
    assert "velho.moveBin" not in trecho


def test_rollback_nao_replanta_geometria_como_se_fosse_tratamento_completo():
    jsx = CRIAR_JSX.read_text(encoding="utf-8")
    trecho = jsx[jsx.index("function _restaurarFoto"):jsx.index("function _criarBackupSequencia")]
    assert "_plantarSnapshot" not in trecho
    assert "_limparParaRollback" not in trecho
    assert 'typeof qe.project.undo === "function"' in jsx
    assert "o Undo do Premiere nao ficou verificavel; timeline preservada" in jsx


def test_preflight_de_subclip_falho_nao_remove_nem_sobrescreve_timeline(tmp_path):
    harness = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const jsx=process.argv[1];
function colecao(itens){const c={numItems:itens.length};itens.forEach((x,i)=>c[i]=x);return c;}
function Time(){this.seconds=0;}
let removidos=0,overwrites=0;
const master={name:"A.mov",nodeId:"master",children:colecao([]),
 getMediaPath:()=>"F:/A.mov",createSubClip:()=>null};
const original={name:"ORIGINAL",start:{seconds:0},end:{seconds:5},
 remove:()=>{removidos++;return true;}};
const track={clips:colecao([original]),isLocked:()=>false,
 overwriteClip:()=>{overwrites++;}};
const videoTracks=colecao([track]);videoTracks.numTracks=1;
const seq={sequenceID:"seq",name:"EDIT",videoTracks};
const sequences=colecao([seq]);sequences.numSequences=1;
const root={children:colecao([master]),createBin:()=>{throw new Error("nao chamar");}};
const app={project:{sequences,rootItem:root}};
const payload={clips:[{orig:"F:/A.mov",in:0,out:1,start:0,end:1,
 dur_timeline_s:1,track:0,audio:"nenhum",take_id:"A",ritmo:null}]};
function File(){this.exists=true;this.open=()=>true;this.read=()=>JSON.stringify(payload);this.close=()=>{};}
const context={app,Time,File,Folder:function(){},console,Date,Math,JSON,Object,Array,
 Number,String,Boolean,RegExp,Error,isFinite,isNaN,parseInt,parseFloat,$:{global:{}}};
vm.createContext(context);let code=fs.readFileSync(jsx,"utf8").replace(/^#.*$/mg,"");
vm.runInContext(code,context,{filename:jsx});
const raw=context.criarAplicarClips("seq","EDIT","clips.json");
assert.match(raw,/^ERRO preflight .*timeline preservada/);
assert.strictEqual(removidos,0);assert.strictEqual(overwrites,0);
assert.strictEqual(track.clips.numItems,1);assert.strictEqual(track.clips[0],original);
"""
    subprocess.run(["node", "-e", harness, str(CRIAR_JSX)], cwd=ROOT,
                   check=True, capture_output=True, text=True)


def test_overwrite_recusado_desfaz_limpeza_e_ativa_backup_integral():
    harness = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const jsx=process.argv[1];
function lista(itens,chave){
  const c={_itens:itens.slice()};
  c.sync=()=>{Object.keys(c).filter(k=>/^\d+$/.test(k)).forEach(k=>delete c[k]);
    c._itens.forEach((x,i)=>c[i]=x);c[chave]=c._itens.length;};c.sync();return c;
}
    function Time(){this.seconds=0;}
    let undo=[],overwrites=0,subDescartado=false,posicoes=[];
const subclip={name:"A sub",nodeId:"sub",getMediaPath:()=>"F:/A.mov",
  moveBin:()=>{},deleteBin:()=>{subDescartado=true;}};
const master={name:"A.mov",nodeId:"master",children:lista([],"numItems"),
  getMediaPath:()=>"F:/A.mov",createSubClip:()=>subclip,
  setInPoint(v){this._in=Number(v);},setOutPoint(v){this._out=Number(v);}};
const tratamento={matchName:"ADBE Lumetri",keyframes:[1,2,3]};
let track;
const original={name:"ORIGINAL",projectItem:master,components:[tratamento],disabled:false,
  start:{seconds:0},end:{seconds:5},inPoint:{seconds:0},outPoint:{seconds:5},
  remove(){const idx=track.clips._itens.indexOf(this);track.clips._itens.splice(idx,1);track.clips.sync();
    undo.push(()=>{track.clips._itens.splice(idx,0,this);track.clips.sync();});return true;}};
    track={clips:lista([original],"numItems"),isLocked:()=>false,
      overwriteClip(pi,pos){overwrites++;posicoes.push(pos);if(pi===subclip)throw new Error("host recusou overwrite");
        throw new Error("rollback manual nao deve ser necessario");}};
const audioTracks=lista([],"numTracks"),videoTracks=lista([track],"numTracks");
const sequences=lista([],"numSequences");
    const seq={sequenceID:"seq",name:"EDIT",videoTracks,audioTracks,projectItem:{name:"EDIT"},
      timebase:"10594584000",
  clone(){
    const backupClip={name:original.name,projectItem:master,components:original.components,
      disabled:original.disabled,start:{seconds:0},end:{seconds:5},
      inPoint:{seconds:0},outPoint:{seconds:5}};
    const bt={clips:lista([backupClip],"numItems"),isLocked:()=>false};
    const b={sequenceID:"backup",name:"EDIT Copy",videoTracks:lista([bt],"numTracks"),
      audioTracks:lista([],"numTracks"),projectItem:{name:"EDIT Copy"},close:()=>{}};
    sequences._itens.push(b);sequences.sync();return true;
  }};
sequences._itens.push(seq);sequences.sync();
const root={children:lista([master],"numItems"),createBin:()=>{throw new Error("nao chamar no erro");}};
const project={sequences,rootItem:root,activeSequence:seq,openSequence:()=>{}};
const app={project,enableQE:()=>{}};
const qe={project:{undoStackIndex:()=>undo.length,undo:()=>{const fn=undo.pop();if(fn)fn();}}};
    const payload={clips:[{orig:"F:/A.mov",in:0,out:1,start:0,end:1,
      _start_f:1234567,_dur_f:30,
      dur_timeline_s:1,track:0,audio:"nenhum",take_id:"A",ritmo:null}]};
function File(){this.exists=true;this.open=()=>true;this.read=()=>JSON.stringify(payload);this.close=()=>{};}
const context={app,qe,Time,File,Folder:function(){},console,Date,Math,JSON,Object,Array,
  Number,String,Boolean,RegExp,Error,isFinite,isNaN,parseInt,parseFloat,$:{global:{}}};
vm.createContext(context);let code=fs.readFileSync(jsx,"utf8").replace(/^#.*$/mg,"");
vm.runInContext(code,context,{filename:jsx});
const raw=context.criarAplicarClips("seq","EDIT","clips.json");
assert.match(raw,/^ERRO montagem abortada: overwrite de B-roll recusado/);
    assert.match(raw,/backup integral ativado/);assert.strictEqual(overwrites,2);
    const ticksEsperados=(10594584000n*1234567n).toString();
    assert.strictEqual(posicoes[0],ticksEsperados);
    assert.strictEqual(posicoes[1].ticks,ticksEsperados);
assert.strictEqual(track.clips.numItems,1);assert.strictEqual(track.clips[0],original);
assert.strictEqual(track.clips[0].components[0],tratamento);assert.strictEqual(undo.length,0);
assert.strictEqual(project.activeSequence.sequenceID,"backup");
assert.strictEqual(project.activeSequence.videoTracks[0].clips[0].components[0],tratamento);
assert.strictEqual(subDescartado,true);
"""
    subprocess.run(["node", "-e", harness, str(CRIAR_JSX)], cwd=ROOT,
                   check=True, capture_output=True, text=True)


def test_clone_compartilhado_preserva_manual_e_nomeia_slowmo():
    js = LIVRE_JS.read_text(encoding="utf-8")
    jsx = LIVRE_JSX.read_text(encoding="utf-8")
    assert "VIBE.rampCloneUXP.clonar = function" in js
    assert "var _rampFilaUXP = Promise.resolve()" in js
    assert "resultado_speed_ramp_clone_" in js
    assert 'String((opcoes && opcoes.nameSuffix) || item.name_suffix || " [RAMP]")' in js
    assert "function livreRampUXPFinalizar(originalSeqId, trackStr, startStr, endStr, token, nameSuffix)" in jsx
    assert 'var suffix = String(nameSuffix || " [RAMP]")' in jsx


def test_extend_scripts_sao_javascript_parseavel():
    harness = ("const fs=require('fs'); let s=fs.readFileSync(process.argv[1], 'utf8'); "
               "s=s.replace(/^#.*$/mg, ''); new Function(s);")
    for arquivo in (CRIAR_JSX, LIVRE_JSX):
        subprocess.run(["node", "-e", harness, str(arquivo)], cwd=ROOT, check=True,
                       capture_output=True, text=True)


def test_lote_sintetico_aplica_da_direita_e_retomada_nao_duplica(tmp_path):
    harness = r"""
const assert=require("assert"), fs=require("fs"), path=require("path"), vm=require("vm");
const fluxo=process.argv[1], dir=process.argv[2], sidecar=path.join(dir,"RASCUNHO_A_ritmo.json");
const eventos=[
 {id:"esq",tipo:"slowmo_constante",alvo:{track:0,start:1,end:2,orig:"F:/A.mov",take_id:"A"},
  params:{velocidade:0.5,reverso:false,boomerang:false}},
 {id:"dir",tipo:"speed_ramp_linear",alvo:{track:0,start:5,end:6,orig:"F:/B.mov",take_id:"B"},
  params:{ponta:"out",interpolacao:"linear",velocidade_extremo:4,reverso:false,boomerang:false}}
];
fs.writeFileSync(sidecar,JSON.stringify({aplicado:false,eventos,meta:{video_only:true}}));
const preparos=[], clones=[];
const ponte={
 CANCELADO:{}, BRAIN:"C:/brain", JSX:"C:/jsx", disponivel:()=>true,
 gravarTmp:(nome,conteudo)=>{const p=path.join(dir,nome);fs.writeFileSync(p,conteudo||"");return p;},
 parseOk:(s)=>String(s).replace(/^OK:?\s?/,""),
 evalJsx:(_fn,args)=>{const ev=JSON.parse(args[3]);preparos.push(ev.alvo.start);fs.writeFileSync(args[2],"xml");
   return Promise.resolve("OK "+JSON.stringify({sequenceID:"seq",fps:30,target:{
     track:ev.alvo.track,start:ev.alvo.start,end:ev.alvo.end,path:ev.alvo.orig,
     name:ev.id,take_id:ev.alvo.take_id,temp_name:ev.alvo.temp_name}}));},
 rodarPython:(_script,args)=>{const job=JSON.parse(fs.readFileSync(args[0],"utf8"));
   const out=path.join(dir,"vibe_ritmo_clip_mock_"+preparos.length+".xml");fs.writeFileSync(out,"xml");
   return Promise.resolve({resumo:{generated:[{xml:out,track:job.targets[0].track,
     start:job.targets[0].start,end:job.targets[0].end,token:"{T}",name_suffix:
     job.rhythm_event.tipo==="slowmo_constante"?" [SLOW]":" [RAMP]",capped:false,
     actual_speed_pct:50,actual_peak_pct:400}],skipped:[]}});}
};
const VIBE={estacoes:{},views:{},config:{PROJECT:"C:/repo"},ui:{},icons:{},estado:{},fila:{},
 proxyVigia:{},briefing:{},env:{fs,path,join:path.join,dirname:path.dirname},ponte,
 rampCloneUXP:{clonar:(item)=>{clones.push(item.start);return Promise.resolve(true);}}};
const context={window:{VIBE},document:{},console,Promise,JSON,Object,Array,Number,String,Boolean,
 Math,Date,RegExp,Error,isFinite,parseInt,parseFloat,setTimeout:()=>0,clearTimeout:()=>{},
 setInterval:()=>0,clearInterval:()=>{}};
vm.createContext(context);vm.runInContext(fs.readFileSync(fluxo,"utf8"),context,{filename:fluxo});
(async()=>{
 const dc=context.window.VIBE.diretorCriativoUI;
 let r=await dc.aplicarRitmo(sidecar,{id:"seq",nome:"EDIT"});
 assert.deepStrictEqual(preparos,[5,1]);assert.deepStrictEqual(clones,[5,1]);
 assert.strictEqual(r.aplicados,2);let salvo=JSON.parse(fs.readFileSync(sidecar,"utf8"));
 assert.strictEqual(salvo.aplicado,true);assert.strictEqual(salvo.execucao.status,"completa");
 assert.deepStrictEqual(salvo.eventos.map(e=>e.resultado.status),["aplicado","aplicado"]);
 r=await dc.aplicarRitmo(sidecar,{id:"seq",nome:"EDIT"});
 assert.strictEqual(r.aplicados,2);assert.deepStrictEqual(preparos,[5,1]);assert.deepStrictEqual(clones,[5,1]);
})().catch(e=>{console.error(e);process.exit(1);});
"""
    subprocess.run(["node", "-e", harness, str(FLUXO), str(tmp_path)], cwd=ROOT,
                   check=True, capture_output=True, text=True)


def test_falha_ao_persistir_depois_do_clone_e_reconciliada_sem_duplicar(tmp_path):
    harness = r"""
const assert=require("assert"), realFs=require("fs"), path=require("path"), vm=require("vm");
const fluxo=process.argv[1], dir=process.argv[2], sidecar=path.join(dir,"RASCUNHO_A_ritmo.json");
realFs.writeFileSync(sidecar,JSON.stringify({aplicado:false,eventos:[{
 id:"ritmo_unico",tipo:"speed_ramp_linear",
 alvo:{track:0,start:2,end:3,orig:"F:/A.mov",take_id:"A"},
 params:{ponta:"in",interpolacao:"linear",velocidade_extremo:4,reverso:false,boomerang:false}
}],meta:{video_only:true}}));
let renames=0, failSecond=true, clones=0, tagged=false;
const fs=Object.assign({},realFs,{renameSync:(a,b)=>{
 renames++;if(failSecond&&renames===2){failSecond=false;throw new Error("disco cheio");}
 return realFs.renameSync(a,b);
}});
const ponte={CANCELADO:{},BRAIN:"C:/brain",JSX:"C:/jsx",disponivel:()=>true,
 gravarTmp:(nome,conteudo)=>{const p=path.join(dir,nome);realFs.writeFileSync(p,conteudo||"");return p;},
 parseOk:(s)=>String(s).replace(/^OK:?\s?/,""),
 evalJsx:(_fn,args)=>{const ev=JSON.parse(args[3]);realFs.writeFileSync(args[2],"xml");
  return Promise.resolve("OK "+JSON.stringify({sequenceID:"seq",fps:30,target:{track:0,start:2,end:3,
   plant_end:3,path:ev.alvo.orig,nodeId:"node",name:"A",take_id:"A",temp_name:ev.alvo.temp_name}}));},
 rodarPython:()=>{
  if(tagged)return Promise.resolve({resumo:{generated:[],skipped:[{already_applied:true,reason:"ja aplicado"}]}});
  const out=path.join(dir,"ritmo.xml");realFs.writeFileSync(out,"xml");
  return Promise.resolve({resumo:{generated:[{xml:out,track:0,start:2,end:3,expected_end:3,
   plant_end:3,token:"{T}",name_suffix:" [RAMP]",capped:false,actual_peak_pct:400}],skipped:[]}});
 }};
const VIBE={estacoes:{},views:{},config:{PROJECT:"C:/repo"},ui:{},icons:{},estado:{},fila:{},
 proxyVigia:{},briefing:{},env:{fs,path,join:path.join,dirname:path.dirname},ponte,
 rampCloneUXP:{clonar:()=>{clones++;tagged=true;return Promise.resolve(true);}}};
const context={window:{VIBE},document:{},console,Promise,JSON,Object,Array,Number,String,Boolean,
 Math,Date,RegExp,Error,isFinite,parseInt,parseFloat,setTimeout:()=>0,clearTimeout:()=>{},
 setInterval:()=>0,clearInterval:()=>{}};
vm.createContext(context);vm.runInContext(realFs.readFileSync(fluxo,"utf8"),context,{filename:fluxo});
(async()=>{
 const dc=context.window.VIBE.diretorCriativoUI;
 let failed=false;try{await dc.aplicarRitmo(sidecar,{id:"seq",nome:"EDIT"});}catch(e){failed=/persistir/.test(String(e));}
 assert.strictEqual(failed,true);assert.strictEqual(clones,1);
 let midway=JSON.parse(realFs.readFileSync(sidecar,"utf8"));
 assert.strictEqual(midway.eventos[0].resultado.status,"aplicando");
 const result=await dc.aplicarRitmo(sidecar,{id:"seq",nome:"EDIT"});
 assert.strictEqual(clones,1);assert.strictEqual(result.aplicados,1);
 const saved=JSON.parse(realFs.readFileSync(sidecar,"utf8"));
 assert.strictEqual(saved.eventos[0].resultado.status,"aplicado");
 assert.strictEqual(saved.eventos[0].resultado.reconciliado,true);
})().catch(e=>{console.error(e);process.exit(1);});
"""
    subprocess.run(["node", "-e", harness, str(FLUXO), str(tmp_path)], cwd=ROOT,
                   check=True, capture_output=True, text=True)


def test_helper_ausente_restaura_slot_e_persiste_fallback_explicito(tmp_path):
    harness = r"""
const assert=require("assert"), fs=require("fs"), path=require("path"), vm=require("vm");
const fluxo=process.argv[1], dir=process.argv[2], sidecar=path.join(dir,"RASCUNHO_A_ritmo.json");
fs.writeFileSync(sidecar,JSON.stringify({aplicado:false,eventos:[{
 id:"ritmo_slow",tipo:"slowmo_constante",
 alvo:{track:0,start:10,end:12.5,orig:"F:/A.mov",take_id:"A",in:11.25,out:12.5},
 params:{velocidade:0.5,reverso:false,boomerang:false}
}],meta:{video_only:true}}));
const restaurados=[];
const ponte={CANCELADO:{},BRAIN:"C:/brain",JSX:"C:/jsx",disponivel:()=>true,
 parseOk:(s)=>String(s).replace(/^OK:?\s?/,""),
 evalJsx:(fn,args)=>{
  assert.strictEqual(fn,"criarRitmoRestaurar");restaurados.push(JSON.parse(args[2]).id);
  return Promise.resolve('OK {"restaurado":true,"source_in":10,"source_out":12.5}');
 }};
const VIBE={estacoes:{},views:{},config:{PROJECT:"C:/repo"},ui:{},icons:{},estado:{},fila:{},
 proxyVigia:{},briefing:{},env:{fs,path,join:path.join,dirname:path.dirname},ponte,rampCloneUXP:{}};
const context={window:{VIBE},document:{},console,Promise,JSON,Object,Array,Number,String,Boolean,
 Math,Date,RegExp,Error,isFinite,parseInt,parseFloat,setTimeout:()=>0,clearTimeout:()=>{},
 setInterval:()=>0,clearInterval:()=>{}};
vm.createContext(context);vm.runInContext(fs.readFileSync(fluxo,"utf8"),context,{filename:fluxo});
(async()=>{
 const r=await context.window.VIBE.diretorCriativoUI.aplicarRitmo(sidecar,{id:"seq",nome:"EDIT"});
 assert.deepStrictEqual(restaurados,["ritmo_slow"]);assert.strictEqual(r.falhas,1);
 assert.strictEqual(r.restaurados,1);
 const salvo=JSON.parse(fs.readFileSync(sidecar,"utf8")), resultado=salvo.eventos[0].resultado;
 assert.strictEqual(resultado.status,"falha");assert.strictEqual(resultado.fallback_restaurado,true);
 assert.strictEqual(resultado.duracao_invariavel,true);assert.strictEqual(resultado.buraco_possivel,undefined);
 assert.match(resultado.motivo,/mantive o corte a 100%/);
})().catch(e=>{console.error(e);process.exit(1);});
"""
    subprocess.run(["node", "-e", harness, str(FLUXO), str(tmp_path)], cwd=ROOT,
                   check=True, capture_output=True, text=True)


def test_falha_do_gerador_xml_tambem_restaura_antes_de_encerrar(tmp_path):
    harness = r"""
const assert=require("assert"), fs=require("fs"), path=require("path"), vm=require("vm");
const fluxo=process.argv[1], dir=process.argv[2], sidecar=path.join(dir,"RASCUNHO_A_ritmo.json");
fs.writeFileSync(sidecar,JSON.stringify({aplicado:false,eventos:[{
 id:"ritmo_ramp",tipo:"speed_ramp_linear",
 alvo:{track:0,start:2,end:3,orig:"F:/A.mov",take_id:"A",in:4,out:5.15},
 params:{ponta:"in",interpolacao:"linear",velocidade_base:1,velocidade_extremo:1.15,
  reverso:false,boomerang:false}
}],meta:{video_only:true}}));
let fallback=0, clones=0;
const ponte={CANCELADO:{},BRAIN:"C:/brain",JSX:"C:/jsx",disponivel:()=>true,
 gravarTmp:(nome,conteudo)=>{const p=path.join(dir,nome);fs.writeFileSync(p,conteudo||"");return p;},
 parseOk:(s)=>String(s).replace(/^OK:?\s?/,""),
 evalJsx:(fn,args)=>{
  if(fn==="criarRitmoRestaurar"){fallback++;return Promise.resolve('OK {"restaurado":true,"source_in":4,"source_out":5}');}
  const ev=JSON.parse(args[3]);return Promise.resolve("OK "+JSON.stringify({sequenceID:"seq",fps:30,
   target:{track:0,start:2,end:3,plant_end:3,path:ev.alvo.orig,name:"A",take_id:"A",
    temp_name:ev.alvo.temp_name}}));
 },
 rodarPython:()=>Promise.reject(new Error("XML temporario invalido"))};
const VIBE={estacoes:{},views:{},config:{PROJECT:"C:/repo"},ui:{},icons:{},estado:{},fila:{},
 proxyVigia:{},briefing:{},env:{fs,path,join:path.join,dirname:path.dirname},ponte,
 rampCloneUXP:{clonar:()=>{clones++;return Promise.resolve(true);}}};
const context={window:{VIBE},document:{},console,Promise,JSON,Object,Array,Number,String,Boolean,
 Math,Date,RegExp,Error,isFinite,parseInt,parseFloat,setTimeout:()=>0,clearTimeout:()=>{},
 setInterval:()=>0,clearInterval:()=>{}};
vm.createContext(context);vm.runInContext(fs.readFileSync(fluxo,"utf8"),context,{filename:fluxo});
(async()=>{
 const r=await context.window.VIBE.diretorCriativoUI.aplicarRitmo(sidecar,{id:"seq",nome:"EDIT"});
 assert.strictEqual(clones,0);assert.strictEqual(fallback,1);assert.strictEqual(r.falhas,1);
 assert.strictEqual(r.restaurados,1);
 const resultado=JSON.parse(fs.readFileSync(sidecar,"utf8")).eventos[0].resultado;
 assert.strictEqual(resultado.fallback_restaurado,true);assert.match(resultado.motivo,/XML temporario invalido/);
})().catch(e=>{console.error(e);process.exit(1);});
"""
    subprocess.run(["node", "-e", harness, str(FLUXO), str(tmp_path)], cwd=ROOT,
                   check=True, capture_output=True, text=True)


def test_fallback_jsx_desloca_slow_do_fim_e_cobre_slot_com_video_only(tmp_path):
    harness = r"""
const assert=require("assert"), fs=require("fs"), vm=require("vm");
const jsx=process.argv[1];
function colecao(itens){const c={numItems:itens.length};itens.forEach((x,i)=>c[i]=x);return c;}
function Time(){this.seconds=0;}
let janela=null, forcarCurto=false, falharSemMutar=false, overwrites=0;
const master={name:"A.mov",nodeId:"master",children:colecao([]),
 _in:11.25,_out:11.875,getMediaPath:()=>"F:/A.mov",getOutPoint:()=>({seconds:12.5}),
 createSubClip:(nome,t0,t1,hard,takeVideo,takeAudio)=>{
  janela=[t0.seconds,t1.seconds,hard,takeVideo,takeAudio];
  return {name:nome,getMediaPath:()=>"F:/A.mov",_in:t0.seconds,_out:t1.seconds,
   moveBin:()=>{},deleteBin:()=>{}};
 }};
const inicial={name:"A",start:{seconds:10},end:{seconds:10.625},
 inPoint:{seconds:11.25},outPoint:{seconds:12.5},projectItem:master};
const clips=colecao([inicial]);
const track={clips,isLocked:()=>false,overwriteClip:(sub,pos)=>{
 overwrites++;if(falharSemMutar&&sub!==master)throw new Error("host recusou");
 const p=typeof pos==="number"?pos:pos.seconds;
 let endSec=p+((forcarCurto&&sub!==master) ? .5 : sub._out-sub._in);
 const item={name:sub.name,start:{seconds:p},inPoint:{seconds:sub._in},
  outPoint:{seconds:sub._out},projectItem:sub,remove:()=>{clips.numItems=0;delete clips[0];return true;}};
 Object.defineProperty(item,"end",{get:()=>({seconds:endSec}),set:t=>{if(!(forcarCurto&&sub!==master))endSec=t.seconds;}});
 clips[0]=item;clips.numItems=1;
 }};
const videoTracks=colecao([track]);videoTracks.numTracks=1;
const seq={sequenceID:"seq",name:"EDIT",videoTracks,
 getSettings:()=>({videoFrameRate:{ticks:String(254016000000/24)}})};
const sequences=colecao([seq]);sequences.numSequences=1;
const root={children:colecao([master])};
const app={project:{sequences,rootItem:root}};
const context={app,Time,console,Date,Math,JSON,Object,Array,Number,String,Boolean,RegExp,Error,
 isFinite,parseInt,parseFloat,$:{global:{}},File:function(){},Folder:function(){}};
vm.createContext(context);let code=fs.readFileSync(jsx,"utf8").replace(/^#.*$/mg,"");
vm.runInContext(code,context,{filename:jsx});
const evento={id:"slow",tipo:"slowmo_constante",alvo:{track:0,start:10,end:12.5,
 orig:"F:/A.mov",take_id:"A",in:11.25,out:12.5},params:{velocidade:.25}};
const estrangeiro={name:"B",start:{seconds:11},end:{seconds:11.5},
 inPoint:{seconds:0},outPoint:{seconds:.5},projectItem:{getMediaPath:()=>"F:/B.mov"}};
clips[1]=estrangeiro;clips.numItems=2;janela=null;overwrites=0;
const ocupado=context.criarRitmoRestaurar("seq","EDIT",JSON.stringify(evento));
assert.match(ocupado,/^ERRO outro clipe ocupa o intervalo editorial/);
assert.strictEqual(janela,null);assert.strictEqual(overwrites,0);
const cloneOcupado=context.criarRitmoPreparar("seq","EDIT","x.xml",JSON.stringify(evento));
assert.match(cloneOcupado,/^ERRO outro clipe ocupa a cauda do intervalo/);
assert.strictEqual(overwrites,0);
delete clips[1];clips.numItems=1;
const nest={getMediaPath:()=>""};inicial.projectItem=nest;
const bloqueado=context.criarRitmoRestaurar("seq","EDIT",JSON.stringify(evento));
assert.match(bloqueado,/^ERRO .*nest ou grafico/);assert.strictEqual(janela,null);
inicial.projectItem=master;
const raw=context.criarRitmoRestaurar("seq","EDIT",JSON.stringify(evento));
assert.match(raw,/^OK /);const out=JSON.parse(raw.slice(3));
assert.deepStrictEqual(janela,[10,12.5,0,1,0]);assert.strictEqual(out.restaurado,true);
assert.strictEqual(out.videoOnly,true);assert.strictEqual(out.velocidade,1);
assert.strictEqual(track.clips[0].start.seconds,10);assert.strictEqual(track.clips[0].end.seconds,12.5);

clips[0]=inicial;clips.numItems=1;forcarCurto=true;overwrites=0;
const falho=context.criarRitmoRestaurar("seq","EDIT",JSON.stringify(evento));
assert.match(falho,/^ERRO .*plantio original restaurado/);assert.strictEqual(overwrites,2);
assert.strictEqual(track.clips[0].start.seconds,10);assert.strictEqual(track.clips[0].end.seconds,10.625);

clips[0]=inicial;clips.numItems=1;forcarCurto=false;falharSemMutar=true;overwrites=0;
const recusado=context.criarRitmoRestaurar("seq","EDIT",JSON.stringify(evento));
assert.match(recusado,/^ERRO .*plantio original permaneceu intacto/);assert.strictEqual(overwrites,2);
assert.strictEqual(track.clips[0],inicial);assert.strictEqual(track.clips[0].end.seconds,10.625);
"""
    subprocess.run(["node", "-e", harness, str(CRIAR_JSX)], cwd=ROOT,
                   check=True, capture_output=True, text=True)
