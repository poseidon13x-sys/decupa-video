# -*- coding: utf-8 -*-
"""F10a: acervo derivado dos cards, sourceSelection e paridade no reload.

Os testes executam os módulos reais. A seleção de cards continua sendo estado
visual por ``refTakeV2``; a escolha dos acervos/fontes vira entidade durável no
ProjectStore; criar o acervo apenas registra referências, sem visão nem timeline.
"""
import json
import re
import shutil
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
PROJECT_STORE = V4 / "project-store.js"
TAKES = V4 / "takes.js"
LIVRE = V4 / "livre.js"
PONTE = V4 / "ponte.js"


STORE_HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const storePath = process.argv[1];
function copia(v) { return JSON.parse(JSON.stringify(v)); }
function merge(base, patch) {
  Object.keys(patch || {}).forEach(function (k) {
    const v = patch[k];
    if (v && typeof v === "object" && !Array.isArray(v) && base[k] &&
        typeof base[k] === "object" && !Array.isArray(base[k])) { merge(base[k], v); }
    else { base[k] = copia(v); }
  });
  return base;
}
let memoria = {versao:1, decupagens:{movimento:"ATIVO_manifest.json"},
  eventos_marcados:["Legado"]};
const ponte = {
  lerMemoria:function(){return copia(memoria);},
  salvarMemoria:function(patch){memoria=merge(copia(memoria),patch);return copia(memoria);},
  transacionarMemoria:function(fn){return this.salvarMemoria(fn(copia(memoria)));}
};
const window = {VIBE:{ponte:ponte}}; window.window = window;
const ctx = {window:window,console:console,JSON:JSON,Object:Object,Array:Array,
  Number:Number,String:String,Math:Math,Date:Date,Error:Error,isFinite:isFinite};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(storePath,"utf8"),ctx,{filename:storePath});
const store = window.VIBE.projectStore;
const fontes = [
  {id:"f:/evento/a_manifest.json",nome:"Cerimônia",manifesto:"F:/Evento/A_manifest.json"},
  {id:"g:/evento/b_manifest.json",nome:"Festa",manifesto:"G:/Evento/B_manifest.json"}
];
let projeto = store.salvarSelecaoFontes(fontes);
let idAB = projeto.sourceSelections.activeId;
assert.ok(/^sourceSelection_/.test(idAB));
let entidade = projeto.sourceSelections.byId[idAB];
assert.strictEqual(entidade.revision,1);
assert.strictEqual(entidade.provenance,"takes");
assert.deepStrictEqual(JSON.parse(JSON.stringify(entidade.sourceRefs)),[
  {kind:"manifest",sourceId:"f:/evento/a_manifest.json",name:"Cerimônia",path:"F:/Evento/A_manifest.json"},
  {kind:"manifest",sourceId:"g:/evento/b_manifest.json",name:"Festa",path:"G:/Evento/B_manifest.json"}
]);
assert.deepStrictEqual(memoria.eventos_marcados,["Cerimônia","Festa"],
  "o espelho legado precisa sobreviver aos dois ciclos");
assert.strictEqual(memoria.decupagens.movimento,"ATIVO_manifest.json",
  "selecionar fonte não pode ativar outro acervo");

projeto = store.salvarRascunhoDiretor({
  request:"montar trailer", sourceSelectionId:idAB,
  confirmedInterpretation:{kind:"rules",requestHash:"confirmada"}
});
const draftId = projeto.directorDrafts.activeId;
assert.strictEqual(projeto.directorDrafts.byId[draftId].sourceSelectionId,idAB);
assert.ok(projeto.directorDrafts.byId[draftId].confirmedInterpretation);

projeto = store.salvarSelecaoFontes([fontes[0]]);
const idA = projeto.sourceSelections.activeId;
assert.notStrictEqual(idA,idAB);
assert.ok(projeto.sourceSelections.byId[idAB],"um plano antigo ainda pode referenciar a seleção anterior");
assert.strictEqual(projeto.sourceSelections.byId[idA].sourceRefs.length,1);
assert.deepStrictEqual(memoria.eventos_marcados,["Cerimônia"]);
assert.strictEqual(projeto.directorDrafts.byId[draftId].sourceSelectionId,idA,
  "a seleção nova de Takes precisa substituir a referência do rascunho ativo");
assert.strictEqual(projeto.directorDrafts.byId[draftId].confirmedInterpretation,null,
  "a confirmação feita para outro pool precisa ser invalidada");

projeto = store.salvarSelecaoFontes([]);
assert.strictEqual(projeto.sourceSelections.activeId,null);
assert.ok(projeto.sourceSelections.byId[idA]);
assert.deepStrictEqual(memoria.eventos_marcados,[]);
assert.strictEqual(projeto.directorDrafts.byId[draftId].sourceSelectionId,null,
  "limpar Takes não pode ressuscitar a seleção histórica no Diretor");
assert.strictEqual(store.resolverCapacidade("sourceSelection.available",{}).ok,false);
"""


TAKES_HELPER_HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const takesPath = process.argv[1];
const elemento = function () { return {style:{},appendChild:function(){},setAttribute:function(){},
  addEventListener:function(){},querySelectorAll:function(){return[];},
  classList:{add:function(){},remove:function(){},toggle:function(){}}}; };
const document = {getElementById:function(){return null;},createElement:elemento,
  createTextNode:function(){return elemento();},head:{appendChild:function(){}},body:{appendChild:function(){}}};
const VIBE = {views:{},ui:{h:function(){return elemento();}},icons:{},config:{},
  env:{isCEP:false,fs:null},estado:{dados:function(){return{};},patch:function(){},acao:function(){}}};
const window = {VIBE:VIBE,document:document}; window.window=window;
const ctx = {window:window,document:document,console:console,JSON:JSON,Object:Object,Array:Array,
  Number:Number,String:String,Math:Math,Date:Date,Error:Error,Promise:Promise,isFinite:isFinite,
  setTimeout:setTimeout,clearTimeout:clearTimeout};
vm.createContext(ctx); vm.runInContext(fs.readFileSync(takesPath,"utf8"),ctx,{filename:takesPath});
const contrato = VIBE.takesAcervoSelecao;
assert.ok(contrato,"takes.js precisa expor o adaptador puro da seleção");
const takes = [
  {eventoId:"evento-a",eventoManifesto:"C:/P/A_manifest.json",eventoFps:30,
   origAbs:"F:/CARD1/C0001.MOV",src:"C0001",in:1,out:2},
  {eventoId:"evento-b",eventoManifesto:"C:/P/B_manifest.json",eventoFps:60,
   origAbs:"G:/CARD2/C0001.MOV",src:"C0001",in:2,out:3},
  {eventoId:"evento-a",eventoManifesto:"C:/P/A_manifest.json",eventoFps:30,
   origAbs:"F:/CARD1/C0002.MOV",src:"C0002",in:4,out:5}
];
const refs = [VIBE.refTakeV2(takes[0]),VIBE.refTakeV2(takes[1])];
let resolvido = contrato.resolver(refs,takes);
assert.strictEqual(resolvido.takes.length,2);
assert.strictEqual(resolvido.faltantes,0);
let derivadas = contrato.referencias(resolvido.takes);
assert.deepStrictEqual(JSON.parse(JSON.stringify(derivadas)),[
  {eventoIdOrigem:"evento-a",orig:"F:/CARD1/C0001.MOV",inFrame:30,manifestoOrigem:"C:/P/A_manifest.json"},
  {eventoIdOrigem:"evento-b",orig:"G:/CARD2/C0001.MOV",inFrame:120,manifestoOrigem:"C:/P/B_manifest.json"}
]);
resolvido = contrato.resolver(refs.concat([{v:2,eventoId:"sumiu",orig:"X:/sumiu.mov",inFrame:1,src:"sumiu"}]),takes);
assert.strictEqual(resolvido.takes.length,2);
assert.strictEqual(resolvido.faltantes,1,"referência de acervo desmarcado não pode sumir calada");
"""


PONTE_RELOAD_HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const pontePath = process.argv[1], pasta = process.argv[2];
const localStorage = {getItem:function(){return null;},setItem:function(){},removeItem:function(){},
  key:function(){return null;},length:0};
function join(){return Array.prototype.slice.call(arguments).join("/").replace(/\\/g,"/").replace(/([^:])\/{2,}/g,"$1/");}
const VIBE = {env:{fs:fs,path:require("path"),isCEP:true,isMac:false,
  cep:{evalScript:function(s,cb){cb("__lixo__");}},join:join,dirname:require("path").dirname},
  config:{TMP:pasta,JSX:"C:/jsx",BRAIN:"C:/brain",VENV_PY:"python",PY_MAIN:"python",PY_MAIN_ARGS:[]},
  estado:{dados:function(){return{};},patch:function(){},definirProjeto:function(){}}};
const window = {VIBE:VIBE,localStorage:localStorage,cep_node:{require:require},
  addEventListener:function(){},confirm:function(){return true;}}; window.window=window;
globalThis.window=window; globalThis.localStorage=localStorage;
vm.runInThisContext(fs.readFileSync(pontePath,"utf8"),{filename:pontePath});
const mem = JSON.parse(fs.readFileSync(require("path").join(pasta,"vibe_projeto.json"),"utf8"));
function conferir(){
  const r = VIBE.ponte.eventosSelecionados(mem,pasta);
  const d = r.todos.filter(function(x){return x.nome === "Escolhidos";})[0];
  assert.ok(d,"o nome do acervo precisa aparecer no catálogo");
  assert.strictEqual(d.contagem,2);
  assert.strictEqual(d.man.takes.length,1);
  assert.strictEqual(d.man.lixo.length,1);
  assert.deepStrictEqual(d.man.takes.concat(d.man.lixo).map(function(t){return t._eventoIdOrigem;}).sort(),["evento-a","evento-b"]);
}
conferir(); conferir();
"""


def _node(script, *args):
    return subprocess.run(
        ["node", "-e", script, *map(str, args)],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
        timeout=30,
    )


def _manifesto(caminho, original, evento_take, lixo=False):
    item = {"src": "C0001", "in": 1 if not lixo else 2, "out": 2 if not lixo else 3,
            "pilha": "lixo" if lixo else "ouro"}
    dado = {"sequencia": {"fps": 30}, "originais": {"C0001": original},
            "takes": [] if lixo else [item], "lixo": [item] if lixo else []}
    caminho.write_text(json.dumps(dado), encoding="utf-8")
    return {"eventoIdOrigem": evento_take, "orig": original,
            "inFrame": 60 if lixo else 30, "manifestoOrigem": str(caminho)}


def test_project_store_cria_source_selection_referencial_e_mantem_espelho_legado():
    r = _node(STORE_HARNESS, PROJECT_STORE)
    assert r.returncode == 0, r.stdout + r.stderr


def test_takes_resolve_os_cards_por_ref_v2_sem_confundir_basename():
    r = _node(TAKES_HELPER_HARNESS, TAKES)
    assert r.returncode == 0, r.stdout + r.stderr


def test_takes_oferece_cta_e_chama_o_adaptador_sem_redecupar():
    src = TAKES.read_text(encoding="utf-8")
    assert "Criar acervo com a seleção" in src
    assert 'rodarP3("criar-selecao"' in src
    assert "V.selecionadosRefs" in src
    assert "decupar_pipeline.py" not in src[src.index("function criarAcervoDaSelecao"):]


def test_criar_acervo_da_selecao_registra_referencias_sem_ativar_ou_mudar_origens(tmp_path):
    from brain import assunto_imagem_p3_cli as cli

    projeto = tmp_path / "projeto"
    projeto.mkdir()
    origem_a = projeto / "A_manifest.json"
    fora = tmp_path / "biblioteca"
    fora.mkdir()
    origem_b = fora / "B_manifest.json"
    ref_a = _manifesto(origem_a, "F:/CARD1/C0001.MOV", "evento-a")
    ref_b = _manifesto(origem_b, "G:/CARD2/C0001.MOV", "evento-b", lixo=True)
    antes_a = origem_a.read_text(encoding="utf-8")
    antes_b = origem_b.read_text(encoding="utf-8")

    resultado = cli.criar_selecao({"pastaProjeto": str(projeto), "nome": "Escolhidos",
                                   "modo": "refazer", "referencias": [ref_a, ref_b]})

    assert resultado["ativado"] is False
    assert resultado["acervo"]["referencias"] == 2
    derivado_path = Path(resultado["acervo"]["manifesto"])
    derivado = json.loads(derivado_path.read_text(encoding="utf-8"))
    assert derivado["derivado_selecao"] is True
    assert derivado["derivado_assunto"] is True  # leitor legado materializa esse contrato
    assert derivado["takes"] == [] and derivado["lixo"] == []
    assert derivado["referencias"][0]["manifestoOrigem"] == "A_manifest.json"
    assert Path(derivado["referencias"][1]["manifestoOrigem"]) == origem_b
    assert origem_a.read_text(encoding="utf-8") == antes_a
    assert origem_b.read_text(encoding="utf-8") == antes_b
    mem = json.loads((projeto / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert mem["acervos"] == {"Escolhidos": derivado_path.name}
    assert "movimento" not in mem.get("decupagens", {})


def test_somar_selecao_deduplica_e_preserva_bak_do_manifesto_e_da_memoria(tmp_path):
    from brain import assunto_imagem_p3_cli as cli

    origem = tmp_path / "origem.json"
    ref_a = _manifesto(origem, "F:/A.MOV", "evento-a")
    primeiro = cli.criar_selecao({"pastaProjeto": str(tmp_path), "nome": "Melhores",
                                  "modo": "refazer", "referencias": [ref_a]})
    fonte = json.loads(origem.read_text(encoding="utf-8"))
    fonte["originais"]["C0002"] = "F:/B.MOV"
    fonte["takes"].append({"src": "C0002", "in": 3, "out": 4, "pilha": "ouro"})
    origem.write_text(json.dumps(fonte), encoding="utf-8")
    ref_b = dict(ref_a, eventoIdOrigem="evento-b", orig="F:/B.MOV", inFrame=90)
    segundo = cli.criar_selecao({"pastaProjeto": str(tmp_path), "nome": "Melhores",
                                 "modo": "somar", "referencias": [ref_a, ref_b]})

    caminho = Path(segundo["acervo"]["manifesto"])
    atual = json.loads(caminho.read_text(encoding="utf-8"))
    anterior = json.loads(Path(str(caminho) + ".bak").read_text(encoding="utf-8"))
    assert len(atual["referencias"]) == 2
    assert len(anterior["referencias"]) == 1
    assert Path(str(tmp_path / "vibe_projeto.json") + ".bak").exists()
    assert primeiro["acervo"]["manifesto"] == segundo["acervo"]["manifesto"]
    mem = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert "movimento" not in mem.get("decupagens", {})


def test_reload_e_save_as_copiar_mantem_nome_contagem_e_takes_em_takes_e_livre(tmp_path):
    from brain import assunto_imagem_p3_cli as cli

    projeto = tmp_path / "origem"
    projeto.mkdir()
    ref_a = _manifesto(projeto / "A_manifest.json", "F:/A.MOV", "evento-a")
    ref_b = _manifesto(projeto / "B_manifest.json", "G:/B.MOV", "evento-b", lixo=True)
    cli.criar_selecao({"pastaProjeto": str(projeto), "nome": "Escolhidos",
                       "modo": "refazer", "referencias": [ref_a, ref_b]})
    destino = tmp_path / "save-as-copia"
    shutil.copytree(projeto, destino)

    r = _node(PONTE_RELOAD_HARNESS, PONTE, destino)
    assert r.returncode == 0, r.stdout + r.stderr
    takes_src = TAKES.read_text(encoding="utf-8")
    livre_src = LIVRE.read_text(encoding="utf-8")
    for src in (takes_src, livre_src):
        assert "VIBE.ponte.eventosSelecionados(mem, pasta)" in src
    assert "function resolverManifest" not in livre_src


def test_f10a_mantem_es5_estrito_nos_modulos_tocados():
    for caminho in (PROJECT_STORE, TAKES):
        r = subprocess.run(["node", "--check", str(caminho)], cwd=RAIZ,
                           capture_output=True, text=True, encoding="utf-8")
        assert r.returncode == 0, caminho.name + ": " + r.stderr
        sem_comentarios = re.sub(r"/\*.*?\*/|//[^\n]*", "", caminho.read_text(encoding="utf-8"), flags=re.S)
        assert not re.search(r"=>|\b(?:const|let|class)\b|`", sem_comentarios)
