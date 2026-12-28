# -*- coding: utf-8 -*-
"""Fatia 6: manual e automático compartilham o contrato visual da fila."""
import json
import subprocess
from pathlib import Path

from brain import corrente


RAIZ = Path(__file__).resolve().parents[2]
LARGADA_JS = RAIZ / "extension-vibe" / "js" / "v4" / "largada.js"
FILA_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fila.js"
FILA_UI_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fila-ui.js"

MATERIAL = {
    "clipes": [
        {"nome": "P1054581.MOV", "original": "F:/teste codex/videos/P1054581.MOV"},
        {"nome": "P1054582.MOV", "original": "F:/teste codex/videos/P1054582.MOV"},
        {"nome": "P1054583.MOV", "original": "F:/teste codex/videos/P1054583.MOV"},
    ]
}
ITENS_ESPERADOS = [
    {"id": "P1054581", "nome": "P1054581.MOV", "estado": "aguardando"},
    {"id": "P1054582", "nome": "P1054582.MOV", "estado": "aguardando"},
    {"id": "P1054583", "nome": "P1054583.MOV", "estado": "aguardando"},
]


def _itens_do_produtor_manual(material):
    script = r"""
const fs = require("fs"); const vm = require("vm");
const window = {VIBE:{}}; window.window = window; globalThis.window = window;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename:process.argv[1]});
console.log(JSON.stringify(window.VIBE.largada.itensProgresso(JSON.parse(process.argv[2]))));
"""
    out = subprocess.run(
        ["node", "-e", script, str(LARGADA_JS), json.dumps(material)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(out.stdout)


def test_manual_e_automatico_emitem_a_mesma_estrutura_para_o_mesmo_material():
    manual = _itens_do_produtor_manual(MATERIAL)
    automatico = corrente.itens_progresso_movimento(MATERIAL)

    assert manual == automatico == ITENS_ESPERADOS
    assert all(set(item) == {"id", "nome", "estado"} for item in automatico)


def test_corrente_aplica_o_evento_fonte_no_item_certo_sem_inventar_estado():
    itens = corrente.itens_progresso_movimento(MATERIAL)

    assert corrente.aplicar_evento_progresso(
        itens, {"id": "P1054582", "estado": "movimento_ok"}) is True
    assert corrente.aplicar_evento_progresso(
        itens, {"id": "P1054582", "estado": "ritmo_ok"}) is True
    assert corrente.aplicar_evento_progresso(
        itens, {"id": "P1054583", "estado": "estado_inventado"}) is False
    assert [item["estado"] for item in itens] == [
        "aguardando", "ritmo_ok", "aguardando"
    ]


def test_fila_desenha_igual_lista_manual_e_lista_espelhada_do_automatico():
    manual = _itens_do_produtor_manual(MATERIAL)
    automatico = corrente.itens_progresso_movimento(MATERIAL)
    for itens in (manual, automatico):
        corrente.aplicar_evento_progresso(
            itens, {"id": "P1054581", "estado": "ritmo_ok"})
        corrente.aplicar_evento_progresso(
            itens, {"id": "P1054582", "estado": "cache"})

    script = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
function elemento(tag) {
  const el = {tagName:tag, className:"", textContent:"", children:[], style:{}, listeners:{},
    appendChild(c){this.children.push(c); c.parentNode=this; return c;},
    addEventListener(n,fn){this.listeners[n]=fn;}, setAttribute(){}, scrollIntoView(){}};
  Object.defineProperty(el,"innerHTML",{get(){return "";},set(){this.children=[];}});
  return el;
}
let memoria = {};
const ponte = {lerMemoria:()=>memoria, salvarMemoria:(p)=>{memoria.fila=p.fila;}};
const contexto = {window:{VIBE:{ponte}}, console, document:{createElement:elemento},
  setTimeout:()=>1, clearTimeout:()=>{}, Date, JSON, Array, Number, String, Error, Math, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"), contexto, {filename:process.argv[1]});
vm.runInContext(fs.readFileSync(process.argv[2],"utf8"), contexto, {filename:process.argv[2]});
const fila = contexto.window.VIBE.fila, ui = contexto.window.VIBE.filaUI;
const manual = JSON.parse(process.argv[3]), automatico = JSON.parse(process.argv[4]);
fila.registrar({id:"manual",tipo:"movimento",origem:"voce",rotulo:"manual",
  etapa:"analisando fontes",progresso:{feito:4,total:6},itens:manual});
fila.registrar({id:"automatico",tipo:"preparacao",origem:"corrente",rotulo:"automatico",
  etapa:"analisando fontes",progresso:{feito:4,total:6},itens:[]});
// O automático nasce sem a lista no painel e a recebe do plano em disco.
fila.atualizar("automatico", {itens:automatico, etapa:"analisando fontes", feito:4, total:6});
const host = ui.el(); ui.abrir();
function caixas(no, out) {
  out = out || [];
  if (String(no.className || "").split(/\s+/).indexOf("fq-arquivo") >= 0) {
    out.push({classe:no.className, texto:no.textContent});
  }
  (no.children || []).forEach((c)=>caixas(c,out)); return out;
}
const desenhoManual = caixas(host);
fila.concluir("manual"); ui.render();
const desenhoAutomatico = caixas(host);
assert.deepStrictEqual(desenhoAutomatico, desenhoManual);
assert.strictEqual(desenhoAutomatico.length, 3);
assert.ok(desenhoAutomatico[0].classe.indexOf("pronto") >= 0);
assert.ok(desenhoAutomatico[1].classe.indexOf("cache") >= 0);
console.log("OK");
"""
    out = subprocess.run(
        ["node", "-e", script, str(FILA_JS), str(FILA_UI_JS),
         json.dumps(manual), json.dumps(automatico)],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert out.returncode == 0, out.stderr
    assert "OK" in out.stdout
