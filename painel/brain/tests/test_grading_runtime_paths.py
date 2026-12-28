import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
GRADING = ROOT / "extension-vibe" / "js" / "v4" / "grading.js"


def test_grading_cai_no_jsx_da_extensao_quando_a_branch_nao_tem_o_motor():
    harness = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
let chamada=null;
const fakeFs={existsSync:(p)=>String(p).replace(/\\/g,"/")==="C:/CEP/com.exemplo.antigo/jsx/grading.jsx"};
const VIBE={config:{PROJECT:"C:/branch",JSX:"C:/branch/jsx"},
 env:{isCEP:true,fs:fakeFs,cep:{getSystemPath:()=>"file:///C:/CEP/com.exemplo.antigo"}},
 ui:{},ponte:{CANCELADO:{},lerMemoria:()=>({}),salvarMemoria:()=>{},
 jsonDe:(s)=>JSON.parse(String(s).replace(/^OK\s*/,"")),
 evalJsx:(fn,args,file)=>{chamada={fn,file};return Promise.resolve('OK {"faixa":3,"aplicados":["look"],"ajustar":false}');}}};
const document={readyState:"loading",addEventListener:()=>{},getElementById:()=>null,
 head:{appendChild:()=>{}},createElement:()=>({style:{},children:[],appendChild(){},addEventListener(){}})};
const box={window:{VIBE,addEventListener:()=>{}},document,console,Promise,JSON,Object,Array,
 Number,String,Error,Math,Date,RegExp,isFinite,isNaN,setTimeout:()=>0,clearTimeout:()=>{}};
vm.createContext(box);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),box);
VIBE.acoes.grading.rodar(VIBE.grading.PADRAO).then(()=>{
 assert.strictEqual(chamada.file,"C:/CEP/com.exemplo.antigo/jsx/grading.jsx");
}).catch(e=>{console.error(e);process.exitCode=1;});
'''
    subprocess.run(["node", "-e", harness, str(GRADING)], cwd=ROOT,
                   check=True, capture_output=True, text=True)


def test_grading_reescala_as_duas_camadas_no_ultimo_comando():
    js = GRADING.read_text(encoding="utf-8")
    jsx = (ROOT / "jsx" / "grading.jsx").read_text(encoding="utf-8")
    assert 'evalJsx("gradingPreencherFinal"' in js
    assert js.index('evalJsx("gradingPreencherFinal"') > js.index('evalJsx("gradingAjustar"')
    assert "function gradingPreencherFinal(" in jsx
    final = jsx.split("function gradingPreencherFinal(", 1)[1]
    assert "_grCamadaExistente(seq, _grNomeNovo(job, nome))" in final
    assert "_grCamadaExistente(seq, _grNomeNovo(job, GR_NOME_HALATION))" in final
    assert "_grPreencherAdjustmentLayer" in final


def test_escala_final_compensa_o_quadrado_virtual_do_premiere():
    jsx = (ROOT / "jsx" / "grading.jsx").read_text(encoding="utf-8")
    assert "function _grEscalaAdjustmentLayerPremiere(" in jsx
    assert "Math.max(seqW, seqH) / Math.min(seqW, seqH) * 100 * 1.02" in jsx
    final = jsx.split("function gradingPreencherFinal(", 1)[1]
    assert "_grPreencherAdjustmentLayer" in final
    assert "_grPreencherQuadro(principal.item" not in final


def test_grading_so_remove_o_acabamento_anterior_depois_de_validar_o_novo():
    js = GRADING.read_text(encoding="utf-8")
    jsx = (ROOT / "jsx" / "grading.jsx").read_text(encoding="utf-8")
    aplicar = jsx.split("function gradingAplicar(", 1)[1].split(
        "function _grAplicarGlow", 1)[0]
    assert "anterior.item.remove" not in aplicar
    assert "anteriorHal.item.remove" not in aplicar
    assert "function gradingConfirmar(" in jsx
    assert "function gradingReverter(" in jsx
    confirmar = jsx.split("function gradingConfirmar(", 1)[1]
    assert ".remove(false, false)" in confirmar
    assert 'evalJsx("gradingConfirmar"' in js
    assert 'evalJsx("gradingReverter"' in js


def test_grading_recusa_componente_encontrado_quando_um_parametro_falha():
    jsx = ROOT / "jsx" / "grading.jsx"
    harness = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const box={console,JSON,Object,Array,Number,String,Boolean,Math,Date,RegExp,
 Error,isFinite,isNaN,$:{sleep:function(){}}};
vm.createContext(box);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),box,{filename:"grading.jsx"});
box._grComponentesGlow=function(){return [{}];};
box._grParam=function(){return {};};
box._grSet=function(){return false;};
const estado={avisos:[],aplicados:[]};
const ok=box._grAjustarGlow({},0,{intensidade:42},estado,"bloom",
 box.GR_BLOOM,[{idx:4,chave:"intensidade",names:[]}]);
assert.strictEqual(ok,false);
assert.ok(estado.avisos.some(function(a){return a.indexOf("intensidade")>=0;}));
'''
    subprocess.run(["node", "-e", harness, str(jsx)], cwd=ROOT,
                   check=True, capture_output=True, text=True)
