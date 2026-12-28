"""Runtime real do painel para o Diretor por texto da P5-B."""
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FLUXO = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"


def test_receita_fechada_mapeia_para_o_diretor_existente_no_js_real():
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {
  estacoes: {}, views: {}, config: {PROJECT: process.argv[2].replace(/\\/g, "/")},
  ui: {}, icons: {}, estado: {}, fila: {}, proxyVigia: {}, briefing: {},
  env: {}, ponte: {CANCELADO: {}}
};
const context = {window:{VIBE}, document:{}, console, Promise, JSON, Object, Array,
  Number, String, Boolean, Math, Date, RegExp, Error, isFinite, parseInt, parseFloat,
  setTimeout:()=>0, clearTimeout:()=>{}, setInterval:()=>0, clearInterval:()=>{}};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context, {filename:process.argv[1]});
const api = context.window.VIBE.diretorTextoUI;
assert.ok(api, "contrato do Diretor por texto não exposto");
let d = {modo:"batida", fala:{ligado:false}, criativo:{ligado:false, receita:"nicho",
  ousadia:0.5, cronologico:false}, efeitos:{ligado:false, permitidos:[]}};
api.aplicarReceita(d, {corte:"formatura", fala:"camada", efeitos:["flash","glitch"],
  ousadia:"ousada", cronologico:true, assuntos:[{id:"u1", uso:"somente"}]});
assert.strictEqual(d.criativo.ligado, true);
assert.strictEqual(d.criativo.receita, "formatura");
assert.strictEqual(d.falaPapel, "camada");
assert.strictEqual(d.modo, "batida");
assert.deepStrictEqual(d.efeitos.permitidos, ["flash","glitch"]);
assert.strictEqual(d.criativo.ousadia, 0.85);
assert.strictEqual(d.criativo.cronologico, true);
api.aplicarReceita(d, {corte:"regras", fala:"off", efeitos:[], ousadia:"segura",
  cronologico:false, assuntos:[]});
assert.strictEqual(d.criativo.ligado, false);
assert.strictEqual(d.falaPapel, "off");
assert.strictEqual(d.efeitos.ligado, false);
assert.strictEqual(d.criativo.ousadia, 0.15);
'''
    subprocess.run(["node", "-e", harness, str(FLUXO), str(ROOT)], cwd=ROOT,
                   check=True, capture_output=True, text=True)


def test_painel_tem_duas_confirmacoes_e_nunca_manda_texto_livre_ao_planejador():
    js = FLUXO.read_text(encoding="utf-8")
    assert '"Descreva o vídeo"' in js
    assert '"Entender pedido"' in js
    assert '"Entendi assim"' in js
    assert '"Confirmar receita"' in js
    assert '"Corrigir pedido"' in js
    assert 'ponte.BRAIN + "/diretor_texto_cli.py"' in js
    assert 'pedido.receitaTextoPath = caminhoReceitaTexto;' in js
    assert 'args.push("--receita-texto", str(p.receitaTextoPath))' in \
        (FLUXO.parent / "diretor-args.js").read_text(encoding="utf-8")
    # A segunda confirmação continua sendo a prévia existente, depois do planejamento.
    assert 'VIBE.previaDiretor.montarPrevia' in js
    assert 'ok: "montar", cancelar: "cancelar"' in js
    # O texto cru só alimenta o interpretador; o diretor.py recebe o JSON fechado.
    trecho = js[js.index('ponte.BRAIN + "/diretor_texto_cli.py"'):]
    assert 'args.push("--pedido"' not in trecho


def test_fluxo_tocado_permanece_es5_estrito():
    js = FLUXO.read_text(encoding="utf-8")
    assert "=>" not in js
    subprocess.run(["node", "--check", str(FLUXO)], cwd=ROOT, check=True,
                   capture_output=True, text=True)
