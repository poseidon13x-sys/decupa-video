"""Contrato do alvo explícito da montagem (fluxo.js).

``setup.seqEdicao`` continua sendo a edição canônica criada pelo fluxo, mas o editor
pode escolher qualquer sequência aberta como alvo. A escolha é persistida por ID e
vale, de ponta a ponta, para markers, trilha, grade e Diretor.
"""
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FLUXO = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"


def _node(harness):
    subprocess.run(
        ["node", "-e", harness, str(FLUXO), str(ROOT)],
        cwd=ROOT, check=True, capture_output=True, text=True, timeout=20,
    )


def test_classificador_de_edicao_aceita_apenas_a_marca_atual():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {
  estacoes: {}, views: {}, config: {PROJECT: process.argv[2].replace(/\\/g,"/")},
  ui: {}, icons: {}, estado: {}, fila: {}, proxyVigia: {}, briefing: {},
  env: {}, ponte: {CANCELADO: {}}
};
const context = {
  window: {VIBE}, document: {}, console, Promise, JSON, Object, Array, Number,
  String, Boolean, Math, Date, RegExp, Error, isFinite, parseInt, parseFloat,
  setTimeout: function(){return 0;}, clearTimeout: function(){},
  setInterval: function(){return 0;}, clearInterval: function(){}
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context, {filename: process.argv[1]});
const eh = context.window.VIBE.montagemUI.ehNomeEdicaoVibe;
assert.strictEqual(eh("VIBE ▸ EDIÇÃO A"), false);
assert.strictEqual(eh("DECUPA.VIDEO ▸ EDIÇÃO A"), true);
assert.strictEqual(eh("DECUPA.VIDEO ▸ EDIÇÃO B"), true);
assert.strictEqual(eh("Filme final do cliente"), false);
assert.strictEqual(fs.readFileSync(process.argv[1], "utf8").includes("VIBE ▸ EDIÇÃO"), false);
"""
    _node(harness)


def test_resolve_alvo_personalizado_por_id_e_sobrevive_a_rename():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {estacoes:{},views:{},config:{PROJECT:process.argv[2]},ui:{},icons:{},
  estado:{},fila:{},proxyVigia:{},briefing:{},env:{},ponte:{CANCELADO:{}}};
const context={window:{VIBE},document:{},console,Promise,JSON,Object,Array,Number,
  String,Boolean,Math,Date,RegExp,Error,isFinite,parseInt,parseFloat,
  setTimeout:function(){return 0;},clearTimeout:function(){},
  setInterval:function(){return 0;},clearInterval:function(){}};
vm.createContext(context);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),context);
const resolver=context.window.VIBE.montagemUI.resolverAlvoEscolhido;
assert.strictEqual(typeof resolver,"function");
const seqs=[{id:"seq-A",nome:"VIBE ▸ EDIÇÃO A"},
  {id:"seq-cliente",nome:"Filme final RENOMEADO"}];
const alvo=resolver(seqs,{sequenceId:"seq-cliente",sequenceName:"Filme final"});
assert.strictEqual(alvo.id,"seq-cliente");
assert.strictEqual(alvo.nome,"Filme final RENOMEADO");
assert.strictEqual(alvo.personalizado,true);
assert.strictEqual(alvo.renomeado,true);
assert.strictEqual(resolver(seqs,{sequenceId:"seq-apagada"}),null);
"""
    _node(harness)


def test_montar_abre_por_fotografia_sem_listar_ou_ativar_timeline():
    js = FLUXO.read_text(encoding="utf-8")
    assert "Trabalhar nesta sequência" in js
    assert "salvarAlvoMontagem" in js
    assert "alvoMontagemAtual" in js
    entrada = js[js.index("VIBE.estacoes.montar = function"):
                 js.index("VIBE.fluxoGrade =")]
    assert entrada.index('abrirSomenteLeitura("Abrir Diretor IA")') < entrada.index("renderMontar()")
    assert "ponte.listarSeqs()" not in entrada
    assert "ponte.ativarSeq" not in entrada


def test_grade_e_trilha_ficam_isoladas_no_alvo_escolhido():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {estacoes:{},views:{},config:{PROJECT:process.argv[2]},ui:{},icons:{},
  estado:{},fila:{},proxyVigia:{},briefing:{},env:{},ponte:{CANCELADO:{}}};
const context={window:{VIBE},document:{},console,Promise,JSON,Object,Array,Number,
  String,Boolean,Math,Date,RegExp,Error,isFinite,parseInt,parseFloat,
  setTimeout:function(){return 0;},clearTimeout:function(){},
  setInterval:function(){return 0;},clearInterval:function(){}};
vm.createContext(context);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),context);
const ui=context.window.VIBE.montagemUI;
const cams=[
  {id:"A",realizacao:{sequenceId:"seq-A"}},
  {id:"B",realizacao:{sequenceId:"seq-B"}},
  {id:"legada"}
];
assert.deepStrictEqual(Array.from(ui.camadasDoAlvo(cams,"seq-B",true),x=>x.id),["B"]);
assert.strictEqual(ui.trilhaValeParaAlvo({sequenceId:"seq-A"},"seq-B"),false);
assert.strictEqual(ui.trilhaValeParaAlvo({sequenceId:"seq-B"},"seq-B"),true);
"""
    _node(harness)


def test_montagem_nao_renomeia_sequencia_escolhida():
    js = FLUXO.read_text(encoding="utf-8")
    assert "else if (rotuloMontagem && rotuloMontagem !== alvoMont.nome)" not in js
    assert "var renomeada = await ponte.renomearSeq(alvoMont.id, rotuloMontagem);" not in js
    assert "if (d.nomeDesejado && d.nomeDesejado !== alvo.nome)" not in js
    assert "salvarNomeEdicao(final.nome)" not in js


def test_nome_da_outra_versao_e_seguro_para_alvo_vibe_ou_livre():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {estacoes:{},views:{},config:{PROJECT:process.argv[2]},ui:{},icons:{},
  estado:{},fila:{},proxyVigia:{},briefing:{},env:{},ponte:{CANCELADO:{}}};
const context={window:{VIBE},document:{},console,Promise,JSON,Object,Array,Number,
  String,Boolean,Math,Date,RegExp,Error,isFinite,parseInt,parseFloat,
  setTimeout:function(){return 0;},clearTimeout:function(){},
  setInterval:function(){return 0;},clearInterval:function(){}};
vm.createContext(context);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),context);
const nome=context.window.VIBE.montagemUI.nomeOutraVersao;
assert.strictEqual(nome("DECUPA.VIDEO ▸ EDIÇÃO C","D"),"DECUPA.VIDEO ▸ EDIÇÃO D");
assert.strictEqual(nome("Filme do cliente","B"),"Filme do cliente [IDEIA B]");
"""
    _node(harness)


def test_gesto_mutador_nao_tem_fallback_que_renomeia_cria_ou_ativa_sozinho():
    js = FLUXO.read_text(encoding="utf-8")
    trecho = js[js.index("async function garantirEdicaoAtiva"):
                js.index("// barra do topo do Montar")]
    assert "sequenceContext.resolverAcao" in trecho
    assert "ponte.renomearSeq" not in trecho
    assert "ponte.criarSequencia" not in trecho
    assert "ponte.ativarSeq" not in trecho


def test_diretor_sempre_duplica_antes_de_montar_inclusive_alvo_personalizado():
    js = FLUXO.read_text(encoding="utf-8")
    trecho = js[js.index("async function rodarDiretor") : js.index("function renderRefinar")]
    assert "irma = true;" in trecho
    assert "if (!alvo.personalizado && jaTemVideo) { irma = true; }" not in trecho
    assert trecho.index("await ponte.duplicarSeq") < trecho.index("aplicarClipsResolvendoMidias")
    assert 'return nomeA + " [IDEIA " + letra + "]";' in js
