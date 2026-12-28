"""F9: o Diretor escolhe seus acervos sem mandar o editor para Takes."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FLUXO = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"


def test_contrato_puro_marca_dois_acervos_em_duas_acoes():
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {estacoes:{},views:{},config:{PROJECT:"C:/VIBE"},ui:{},icons:{},
  estado:{},fila:{},proxyVigia:{},briefing:{},env:{},ponte:{CANCELADO:{}}};
const context = {window:{VIBE},document:{},console,Promise,JSON,Object,Array,Number,
  String,Boolean,Math,Date,RegExp,Error,isFinite,parseInt,parseFloat,
  setTimeout:function(){return 0;},clearTimeout:function(){},
  setInterval:function(){return 0;},clearInterval:function(){}};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),context,{filename:process.argv[1]});
const api = context.window.VIBE.diretorPoolUI;
assert.ok(api,"contrato do seletor de acervos ausente");
const todos = [
  {id:"evento-a",nome:"Cerimonia",manifesto:"C:/P/A_manifest.json",contagem:12},
  {id:"evento-b",nome:"Festa",manifesto:"C:/P/B_manifest.json",contagem:20}
];
const selecao = {sourceRefs:[]};
let opcoes = api.opcoes(todos,selecao);
opcoes = api.alternar(opcoes,"evento-a");
opcoes = api.alternar(opcoes,"evento-b");
assert.deepStrictEqual(Array.from(api.descritores(opcoes), function(d) {
  return [d.id,d.nome,d.manifesto];
}), [
  ["evento-a","Cerimonia","C:/P/A_manifest.json"],
  ["evento-b","Festa","C:/P/B_manifest.json"]
]);

const recarregadas = api.opcoes(todos,{sourceRefs:[
  {sourceId:"evento-b",path:"C:/P/B_manifest.json"}
]});
assert.strictEqual(recarregadas[0].selecionado,false);
assert.strictEqual(recarregadas[1].selecionado,true);
'''
    subprocess.run(
        ["node", "-e", harness, str(FLUXO)],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )


def test_seletor_fica_logo_abaixo_de_entender_e_preserva_pedido():
    js = FLUXO.read_text(encoding="utf-8")
    trecho = js[js.index('var btnEntender = ui.botao("Entender pedido"'):]
    assert '"Acervos deste corte"' in trecho
    assert 'VIBE.projectStore.salvarSelecaoFontes' in trecho
    assert 'd.sourceSelectionId' in trecho
    assert 'd.textoPedidoConfirmado = ""' in trecho
    assert 'd.textoPedido = ""' not in trecho[: trecho.index("// ---- dropdown")]
    assert trecho.index("pedidoBox.appendChild(btnEntender)") < trecho.index(
        '"Acervos deste corte"'
    ) < trecho.index("resultadoPedidoHost")

