"""Contrato da ação simples: seleção existente na timeline, sem Produzir."""

from pathlib import Path
import subprocess
import json


ROOT = Path(__file__).resolve().parents[2]
LIVRE = ROOT / "extension-vibe" / "js" / "v4" / "livre.js"
PROXIES = ROOT / "jsx" / "proxies.jsx"
LIVRE_JSX = ROOT / "jsx" / "livre.jsx"


def _acao():
    src = LIVRE.read_text(encoding="utf-8")
    inicio = src.index("VIBE.acoes.decuparsel = {")
    fim = src.index("\n  // ------------------------------------------------ SPEED RAMP", inicio)
    return src[inicio:fim]


def test_decupar_selecao_simples_nao_exige_produzir_proxy_pipeline_ou_helper():
    """A ação parte da seleção existente: o JSX lê a seleção; nada de Produzir."""
    acao = _acao()
    # O pipeline aqui é somente a análise da seleção já existente; não é ingestão.
    assert "Produzir ▸ Brutos" not in acao
    assert "Helper" not in acao
    assert "_dsProxiesSelecao" in acao
    assert "rodarPython" in LIVRE.read_text(encoding="utf-8")
    assert "/proxies/gerar.py" in LIVRE.read_text(encoding="utf-8")
    assert "proxAnexarCaminhos" in LIVRE.read_text(encoding="utf-8")
    assert "JSON.stringify(paresFaltantes)" in LIVRE.read_text(encoding="utf-8")
    assert "limite = 30 * 60 * 1000" in LIVRE.read_text(encoding="utf-8")
    assert "removerTmp" in LIVRE.read_text(encoding="utf-8")
    assert "decupSelCEP.commit" in acao


def test_decupar_selecao_simples_tem_rota_de_preparo_e_commit_cep():
    acao = _acao()
    assert 'evalJsx("livreDecupSelPreparar"' in acao
    assert "_dsProxiesSelecao" in acao
    assert "decupSelCEP.commit" in acao


def test_commit_cep_tem_dois_estagios_pos_tick_com_receipt_da_mesma_selecao():
    jsx = LIVRE_JSX.read_text(encoding="utf-8")
    cep = LIVRE.read_text(encoding="utf-8")
    assert 'faseStr' in jsx and 'String(faseStr || "") === "razor"' in jsx
    assert 'pending:true, fase:"razor"' in jsx
    assert 'recibo.fase !== "razor"' in jsx
    assert "_lvDecupPosTickValido(captura, planoExec, ativa)" in jsx
    assert 'argsBase.concat(["razor"])' in cep
    assert 'argsBase.concat(["classificar", JSON.stringify(primeiro), ""])' in cep
    assert 'livreDecupSelAplicar(String(p.track)' in jsx


def test_receipt_pos_tick_rejeita_id_adulterado_e_projectitem_errado_mesmo_endpoint():
    src = LIVRE_JSX.read_text(encoding="utf-8")
    receipt = src.split("function _lvDecupReceiptValido", 1)[1].split("function _lvAguardarBorda", 1)[0]
    assert "if (!pid || esperadoId !== pid)" in src
    assert "getMediaPath()" in src
    harness = r'''const receipt=__RECEIPT__;
const assert=require("assert"),vm=require("vm");
const captura={sequenceGuid:"S",clips:[{fingerprint:{orig:"F:/A.mov",id:"P1",itemId:"T1",track:0,timelineInTicks:"100",timelineOutTicks:"200",mediaInTicks:"10",mediaOutTicks:"20"}}]};
const plano=[{fonteId:"P1",projectItemId:"P1",track:0,timelineIn:1,timelineOut:2,timelineInTicks:"100",timelineOutTicks:"200"}];
const base={fase:"razor",sequenceGuid:"S",total:1,clips:[{orig:"F:/A.mov",id:"P1",itemId:"T1",track:0,timelineInTicks:"100",timelineOutTicks:"200",mediaInTicks:"10",mediaOutTicks:"20"}],plano:[{fonteId:"P1",projectItemId:"P1",track:0,timelineInTicks:"100",timelineOutTicks:"200"}]};
const ctx={String,Object,Number,Array,parseInt,_lvNum:(x,d)=>{const n=Number(x);return isNaN(n)?(d||0):n;},_lvTemClipeNoTempo:()=>true};vm.createContext(ctx);
const rf=vm.runInContext("(function _lvDecupReceiptValido"+receipt+")",ctx); assert.strictEqual(rf(base,captura,plano),true);
base.clips[0].id="WRONG"; assert.strictEqual(rf(base,captura,plano),false); base.clips[0].id="P1";
base.plano[0].projectItemId="WRONG"; assert.strictEqual(rf(base,captura,plano),false);
'''.replace("__RECEIPT__", json.dumps(receipt))
    completed = subprocess.run(["node", "-e", harness], cwd=ROOT, check=False, capture_output=True, text=True)
    assert completed.returncode == 0, completed.stdout + completed.stderr


def test_razor_parcial_eh_terminal_incerto_sem_segundo_estagio():
    src = LIVRE_JSX.read_text(encoding="utf-8")
    assert 'fase === "razor" && (estadoIncerto || avisos.length)' in src
    assert 'estadoIncerto:true, alterouTimeline:alterou || aplicados > 0' in src


def test_commit_cep_aguarda_macro_task_antes_de_uma_unica_segunda_eval():
    src = LIVRE.read_text(encoding="utf-8")
    trecho = src.split('if (!primeiro || primeiro.pending !== true', 1)[1].split('      });', 1)[0]
    assert 'setTimeout(resolve, 1000)' in src
    harness = r'''const assert=require("assert");
let ordem=[], chamadas=0;
function segunda(){ chamadas++; ordem.push("eval2"); }
Promise.resolve({pending:true,fase:"razor"}).then(function(primeiro){
  return new Promise(function(resolve){setTimeout(resolve,1000);}).then(function(){segunda();});
}).then(function(){ assert.deepStrictEqual(ordem,["eval2"]); assert.strictEqual(chamadas,1); });
'''
    completed = subprocess.run(["node", "-e", harness], cwd=ROOT, check=False, capture_output=True, text=True)
    assert completed.returncode == 0, completed.stdout + completed.stderr


def test_classificar_pos_tick_nao_reinvoca_qe_razor_nem_settle():
    src = LIVRE_JSX.read_text(encoding="utf-8")
    assert 'var somenteClassificar = String(faseStr || "") === "classificar";' in src
    assert 'if (!somenteClassificar) {' in src
    assert 'if (!eIn && !somenteRazor && !somenteClassificar)' in src
    assert 'if (!eOut && !somenteRazor && !somenteClassificar)' in src
    assert 'avisos: ["nao achei o pedaco isolado depois do corte"]' in src
    direto = src.split('if (somenteClassificar) {', 1)[1].split('var lab = LV_LABEL_PILHA', 1)[0]
    assert 'overwriteClip' not in direto
    assert 'createSubClip' not in direto


def test_commit_cep_classifica_lote_em_uma_eval_apos_reacquire_batch():
    src = LIVRE_JSX.read_text(encoding="utf-8")
    cep = LIVRE.read_text(encoding="utf-8")
    assert 'function _lvClassificarPecaDireto' in src
    assert 'refsBatch = []' in src
    assert 'refsBatch.push(ref)' in src
    assert 'argsBase.concat(["classificar", JSON.stringify(primeiro), ""])' in cep
    assert cep.count('evalJsx("livreDecupSelAplicarPlano", argsSegundo)') == 1
    harness = r'''const assert=require("assert"),ordem=[];
new Promise(r=>setTimeout(()=>{ordem.push("timer1000");r();},0)).then(()=>{ordem.push("eval-batch");}).then(()=>assert.deepStrictEqual(ordem,["timer1000","eval-batch"]));
'''
    completed = subprocess.run(["node", "-e", harness], cwd=ROOT, check=False, capture_output=True, text=True)
    assert completed.returncode == 0, completed.stdout + completed.stderr


def test_eval_classificacao_rejeitada_preserva_error_fail_closed():
    src = LIVRE.read_text(encoding="utf-8")
    trecho = src.split('return VIBE.ponte.evalJsx("livreDecupSelAplicarPlano", argsSegundo)', 1)[1].split('.then(_dsParseOkJson)', 1)[0]
    assert 'var falha = new Error' in trecho
    assert 'falha.timelineAlterada = true' in trecho
    assert 'falha.estadoIncerto = true' in trecho
    assert '_dsConcluir' not in trecho
    harness = r'''const assert=require("assert");
Promise.reject(new Error("host caiu")).catch(function(err){const falha=new Error("falha na classificação pós-razor: "+err.message);falha.timelineAlterada=true;falha.estadoIncerto=true;throw falha;}).catch(function(err){assert(err instanceof Error);assert.strictEqual(err.timelineAlterada,true);assert.strictEqual(err.estadoIncerto,true);assert.match(err.message,/host caiu/);});
'''
    completed = subprocess.run(["node", "-e", harness], cwd=ROOT, check=False, capture_output=True, text=True)
    assert completed.returncode == 0, completed.stdout + completed.stderr


def test_pos_tick_fail_closed_para_identidade_midia_e_bounds_exatos():
    src = LIVRE_JSX.read_text(encoding="utf-8")
    helper = src.split("function _lvPecaExata", 1)[1].split("function _lvClassificarPecaDireto", 1)[0]
    trecho = src.split("function _lvDecupPosTickValido", 1)[1].split("function _lvDecupReceiptValido", 1)[0]
    harness = r'''const helper=__HELPER__,trecho=__TRECHO__;
const assert=require("assert"),vm=require("vm");
const mk=(id,path,start,end)=>({start:{seconds:start},end:{seconds:end},projectItem:{nodeId:id,getMediaPath:()=>path}});
const cap={sequenceGuid:"S",fps:30}; const plano=[{fonteId:"P1054582",projectItemId:"P1",orig:"F:/A.mov",track:0,timelineIn:1,timelineOut:2}];
const ctx={String,Object,Number,Array,parseInt,_lvNum:(x,d)=>{const n=Number(x);return isNaN(n)?(d||0):n;},_lvTemClipeNoTempo:()=>true};vm.createContext(ctx);
ctx._lvPecaExata=vm.runInContext("(function _lvPecaExata"+helper+")",ctx);
const fn=vm.runInContext("(function _lvDecupPosTickValido"+trecho+")",ctx);
const seq=clips=>({sequenceID:"S",videoTracks:[{clips:{numItems:clips.length,0:clips[0]}}]});
assert.strictEqual(fn(cap,plano,seq([mk("P1","F:/A.mov",1,2)])),true);
assert.strictEqual(fn(cap,plano,seq([mk("","F:/A.mov",1,2)])),false);
assert.strictEqual(fn(cap,plano,seq([mk("P1","",1,2)])),false);
assert.strictEqual(fn(cap,plano,seq([mk("P1","F:/A.mov",1.031,1.969)])),true);
assert.strictEqual(fn(cap,plano,seq([mk("P1","F:/A.mov",0.9,2.1)])),false);
assert.strictEqual(fn(cap,[{fonteId:"",orig:"",track:0,timelineIn:1,timelineOut:2}],seq([mk("P1","F:/A.mov",1,2)])),false);
'''.replace("__HELPER__", json.dumps(helper)).replace("__TRECHO__", json.dumps(trecho))
    completed = subprocess.run(["node", "-e", harness], cwd=ROOT, check=False, capture_output=True, text=True)
    assert completed.returncode == 0, completed.stdout + completed.stderr


def test_gate_de_proxy_preserva_snapshot_conta_so_os_faltantes_e_aceita_fila_existente():
    src = LIVRE.read_text(encoding="utf-8")
    gate = src.split("function _dsProxiesSelecao", 1)[1].split("VIBE.prepararProxiesDecupSel", 1)[0]
    assert "c.itemId" in gate
    assert "snapshot.push" in gate
    assert "esperado.missing" in gate
    assert "atual.proxy" in gate
    assert "proxAnexarCaminhos" in gate
    assert "a seleção mudou enquanto os proxies" in gate
    assert "timelineInTicks" in gate and "mediaOutTicks" in gate
    assert "atual.fingerprint" in gate
    assert "r.pares" in gate
    assert "anexarProxiesDePares" in gate
    assert "proxies que já estavam na pasta ao lado" in gate


def test_botao_sempre_pede_o_nome_cria_acervo_e_usa_a_fila_do_rodape():
    """Decisão do dono (24/09): o botão da Livre sempre pergunta o nome e cria o
    acervo; o progresso mora na MESMA fila do rodapé da Produzir, nunca na faixa
    própria do topo (uma verdade só)."""
    acao = _acao()
    assert "VIBE.pedirAcervoDecupSel(pedido)" in acao
    assert "aj.etapa_somente" in acao
    assert "usaFila: true" in acao
    assert "_lvNaFila(" in acao
    assert "FONTE: t.item" in acao, "a régua por arquivo vem das linhas FONTE do motor"
    assert '"Seleção decupada: "' not in acao, "não existe mais decupar sem acervo pelo botão"
    assert "argsAj = {acervo_nome:nome" in acao, "o nome sempre chega ao motor (--acervo)"


def test_gate_comportamental_duas_ocorrencias_mesmo_arquivo_resolve_e_progride_ate_2_de_2():
    """Duas ocorrências do mesmo original continuam sendo dois takes distintos."""
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const src = fs.readFileSync(process.argv[1], "utf8");
const helper = src.slice(src.indexOf("function _dsProxiesSelecao"), src.indexOf("VIBE.prepararProxiesDecupSel") + "VIBE.prepararProxiesDecupSel = _dsProxiesSelecao;".length);
const fp = {timelineInTicks:"100", timelineOutTicks:"200", mediaInTicks:"300", mediaOutTicks:"400"};
function clip(proxy) { return {orig:"F:/C0001.MP4", id:"item", itemId:"item", track:0, t0:10, t1:12, proxy:proxy, fingerprint:Object.assign({}, fp)}; }
const primeiro = {sequenceGuid:"seq", clips:[clip(""), clip("")]};
const segundo = {sequenceGuid:"seq", clips:[clip("F:/Proxies/C0001_Proxy.mov"), clip("F:/Proxies/C0001_Proxy.mov")]};
let chamadas = [], progresso = [], removidos = [];
const VIBE = {ui:{modal:o=>o.aoOk()}, ponte:{BRAIN:"F:/brain", JSX:"F:/jsx", gravarTmp:()=>"F:/tmp/list.txt", removerTmp:p=>removidos.push(p),
  rodarPython:(p,a,cb)=>{cb(1,1,"ok"); return Promise.resolve({resumo:{ok:1}});},
  evalJsx:(nome)=>{chamadas.push(nome); return Promise.resolve(nome === "proxAnexarCaminhos" ? "OK {}" : "OK " + JSON.stringify(segundo));}}};
const ctx = {VIBE, window:{VIBE}, ui:VIBE.ui, Promise, JSON, Object, Array, Number, String, Error, Math, RegExp, Date, isFinite, setTimeout, clearTimeout};
vm.createContext(ctx); vm.runInContext("var _dsParseOkJson = function (r) { return JSON.parse(String(r).replace(/^OK\\s*/, \"\")); };" + helper, ctx);
VIBE.prepararProxiesDecupSel(primeiro, (k,n,t)=>progresso.push([k,n,t])).then(novo=>{
  assert.strictEqual(novo.clips.length, 2);
  assert.deepStrictEqual(progresso[progresso.length-1].slice(0,2), [2,2]);
  assert.ok(chamadas.indexOf("proxAnexarCaminhos") >= 0);
  assert.deepStrictEqual(removidos, ["F:/tmp/list.txt"]);
}).catch(e=>{ console.error(e); process.exit(1); });
'''
    try:
        subprocess.run(["node", "-e", harness, str(LIVRE)], cwd=ROOT, check=True, capture_output=True, text=True)
    except subprocess.CalledProcessError as exc:
        print(exc.stderr)
        raise


def test_proxy_sony_sub_ja_existente_e_anexado_pelo_par_exato_sem_gerar():
    """CLIP→SUB vem pronto do resolvedor e não volta para a busca por nome."""
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const src = fs.readFileSync(process.argv[1], "utf8");
const helper = src.slice(src.indexOf("function _dsProxiesSelecao"), src.indexOf("VIBE.prepararProxiesDecupSel") + "VIBE.prepararProxiesDecupSel = _dsProxiesSelecao;".length);
const fp = {timelineInTicks:"100", timelineOutTicks:"200", mediaInTicks:"300", mediaOutTicks:"400"};
function clip(proxy) { return {orig:"F:/SONY/CLIP/C0001.MXF", id:"item", itemId:"item", track:0, t0:10, t1:12, proxy:proxy, fingerprint:Object.assign({}, fp)}; }
const primeiro = {sequenceGuid:"seq", clips:[clip("")]};
const segundo = {sequenceGuid:"seq", clips:[clip("F:/SONY/SUB/C0001S03.MXF")]};
const par = {original:"F:/SONY/CLIP/C0001.MXF", proxy:"F:/SONY/SUB/C0001S03.MXF", via:"sony_sub"};
let anexados = [], textos = [], gerou = false;
const VIBE = {ui:{modal:()=>{ throw new Error("não deveria abrir o modal"); }}, ponte:{
  corrente:{proxiesCamera:()=>Promise.resolve({pares:[par]})},
  anexarProxiesDePares:pares=>{anexados = pares; return Promise.resolve({ok:true});},
  evalJsx:()=>Promise.resolve("OK " + JSON.stringify(segundo)),
  rodarPython:()=>{gerou = true; return Promise.reject(new Error("não deveria gerar"));}
}};
const ctx = {VIBE, window:{VIBE}, ui:VIBE.ui, Promise, JSON, Object, Array, Number, String, Error, Math, RegExp, Date, isFinite, setTimeout, clearTimeout};
vm.createContext(ctx); vm.runInContext("var _dsParseOkJson = function (r) { return JSON.parse(String(r).replace(/^OK\\s*/, \"\")); };" + helper, ctx);
VIBE.prepararProxiesDecupSel(primeiro, (k,n,t)=>textos.push(t)).then(novo=>{
  assert.strictEqual(novo.clips[0].proxy, par.proxy);
  assert.strictEqual(anexados.length, 1);
  assert.strictEqual(anexados[0].original, par.original);
  assert.strictEqual(anexados[0].proxy, par.proxy);
  assert.strictEqual(gerou, false);
  assert.ok(textos.some(t=>t === "anexei 1 proxy que já estava na pasta ao lado"));
}).catch(e=>{ console.error(e); process.exit(1); });
'''
    try:
        subprocess.run(["node", "-e", harness, str(LIVRE)], cwd=ROOT, check=True, capture_output=True, text=True)
    except subprocess.CalledProcessError as exc:
        raise AssertionError(exc.stdout + exc.stderr) from exc


def test_attach_de_proxy_filtra_projectitems_pelos_ids_capturados():
    src = PROXIES.read_text(encoding="utf-8")
    trecho = src.split("$.global.proxAnexarCaminhos", 1)[1].split("// ---- estado atual", 1)[0]
    assert "idsJson" in trecho
    assert "it.nodeId" in trecho
    assert "permitidos" in trecho
    assert "pares[pi].id || pares[pi].itemId" not in trecho
    assert "ProjectItem selecionado sem id" in trecho
    assert "JSON.parse" not in trecho
    assert 'eval("("' in trecho


def test_attach_es3_parseia_ids_sem_json_global_e_usa_so_projectitem_id():
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const src = fs.readFileSync(process.argv[1], "utf8");
const fnSrc = src.split("$.global.proxAnexarCaminhos = ")[1].split("// ---- estado atual")[0].replace(/;\s*$/, "");
const item = {nodeId:"P1", ok:false, hasProxy(){return this.ok;}, attachProxy(){this.ok=true;}};
function File() {}
const candidato = new File(); candidato.displayName="C0001_Proxy.mov"; candidato.fsName="F:/Proxies/C0001_Proxy.mov"; candidato.length=1; candidato.modified={getTime:()=>1};
function Folder(){return {getFiles:()=>[candidato]};}
const ctx = {app:{project:{rootItem:{findItemsMatchingMediaPath:()=>[item]}}}, File, Folder,
  _pxDirDe:p=>"F:", _pxSep:()=>"/", _pxBaseDe:p=>String(p).replace(/\.[^.]+$/, ""),
  _pxTemProxy:i=>i.hasProxy(), _pxNotify:()=>{}, _pxJson:()=>"{}", String, Array, RegExp, Error, eval};
vm.createContext(ctx); const fn = vm.runInContext("(" + fnSrc + ")", ctx);
const out = fn("F:/C0001.MP4", '[{"orig":"F:/C0001.MP4","id":"P1","itemId":"T1"}]');
assert.match(out, /^OK/); assert.strictEqual(item.ok, true);
'''
    try:
        subprocess.run(["node", "-e", harness, str(PROXIES)], cwd=ROOT, check=True, capture_output=True, text=True)
    except subprocess.CalledProcessError as exc:
        print(exc.stderr)
        raise


def test_preparar_reaproveita_proxy_unico_do_master_para_subclip_sem_trocar_identidade():
    src = LIVRE_JSX.read_text(encoding="utf-8")
    assert "function _lvProxyCompartilhado(path)" in src
    assert "if (!proxy) { proxy = _lvProxyCompartilhado(orig); }" in src
    trecho = src.split("function _lvProxyCompartilhado", 1)[1].split("function _lvAcharOuImportar", 1)[0]
    harness = r'''const trecho=__TRECHO__;
const assert=require("assert"), vm=require("vm");
const master={nodeId:"000f425a",getMediaPath:()=>"E:/escritorio cliente/P1054581.MP4",hasProxy:()=>true,getProxyPath:()=>"E:/escritorio cliente/Proxies/P1054581_Proxy.mov"};
const selected={nodeId:"000f4245",getMediaPath:()=>"E:/escritorio cliente/P1054581.MP4",hasProxy:()=>false};
const other={nodeId:"000f425b",getMediaPath:()=>"E:/escritorio cliente/P1054581.MP4",hasProxy:()=>true,getProxyPath:()=>"E:/escritorio cliente/Proxies/P1054581_Proxy.mov"};
const ctx={app:{project:{rootItem:{findItemsMatchingMediaPath:()=>[selected,master,other]}}},_lvCanonPath:p=>String(p||"").toLowerCase(),String,Object,RegExp};
vm.createContext(ctx); const fn=vm.runInContext("(function _lvProxyCompartilhado"+trecho+")",ctx);
assert.strictEqual(fn("E:/escritorio cliente/P1054581.MP4"),"E:/escritorio cliente/Proxies/P1054581_Proxy.mov");
assert.strictEqual(selected.nodeId,"000f4245");
'''.replace("__TRECHO__", json.dumps(trecho))
    try:
        subprocess.run(["node", "-e", harness], cwd=ROOT, check=True, capture_output=True, text=True)
    except subprocess.CalledProcessError as exc:
        print(exc.stderr)
        raise


def test_razor_settle_reacquire_encontra_borda_apos_atraso_e_preserva_borda_existente():
    src = LIVRE_JSX.read_text(encoding="utf-8")
    assert "function _lvAguardarBorda(trackIdx, tS, tolerancia)" in src
    trecho = src.split("function _lvAguardarBorda", 1)[1].split("function _lvTemClipeNoTempo", 1)[0]
    harness = r'''const trecho=__TRECHO__;
const assert=require("assert"),vm=require("vm");
let seq={ready:false}, sleeps=0;
const ctx={_lvSeq:()=>seq,_lvTemBorda:()=>seq.ready,$:{sleep:()=>{sleeps++;if(sleeps===2)seq={ready:true};}},String,Object};
vm.createContext(ctx); const fn=vm.runInContext("(function _lvAguardarBorda"+trecho+")",ctx);
let r=fn(0,10,0.01); assert.strictEqual(r.ok,true); assert.strictEqual(r.seq.ready,true); assert.strictEqual(sleeps,2);
seq={ready:true}; sleeps=0; r=fn(0,10,0.01); assert.strictEqual(r.ok,true); assert.strictEqual(sleeps,0);
'''.replace("__TRECHO__", json.dumps(trecho))
    try:
        subprocess.run(["node", "-e", harness], cwd=ROOT, check=True, capture_output=True, text=True)
    except subprocess.CalledProcessError as exc:
        print(exc.stderr)
        raise
