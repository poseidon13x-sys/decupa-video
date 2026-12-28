"""CPA-003: a fila so termina o cancelamento junto com o executor."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FILA_JS = ROOT / "extension-vibe" / "js" / "v4" / "fila.js"


HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let ocupado = true, memoria = {}, timers = {}, proximo = 1;
const ponte = {
  ocupado:function () { return ocupado; }, lerMemoria:function () { return memoria; },
  salvarMemoria:function (patch) { memoria.fila = JSON.parse(JSON.stringify(patch.fila)); }
};
const contexto = {window:{VIBE:{ponte:ponte}}, console:console, JSON:JSON, Array:Array,
  Number:Number, String:String, Error:Error, Date:Date, isFinite:isFinite,
  setTimeout:function (fn) { const id = proximo++; timers[id] = fn; return id; },
  clearTimeout:function (id) { delete timers[id]; }};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
const fila = contexto.window.VIBE.fila;
function novo(id) { return fila.registrar({id:id,tipo:"movimento",origem:"voce",rotulo:id,progresso:{feito:0,total:1}}); }
novo("primeiro"); novo("segundo");

fila.cancelar("primeiro");
let lista = fila.listar();
assert.strictEqual(lista[0].estado, "rodando", "pedido nao pode fingir processo terminado");
assert.strictEqual(lista[0].cancelamentoPendente, true);
assert.strictEqual(fila.pausada(), true);
assert.strictEqual(lista[1].estado, "na_fila");
assert.strictEqual(fila.concluir("primeiro"), null, "callback tardio nao promove sucesso");
assert.strictEqual(fila.continuar(), null, "continuar nao fura cancelamento pendente");
assert.strictEqual(fila.listar()[1].estado, "na_fila");

ocupado = false;
fila.cancelar("primeiro");
lista = fila.listar();
assert.strictEqual(lista[0].estado, "cancelado");
assert.strictEqual(lista[1].estado, "na_fila");
fila.continuar();
assert.strictEqual(fila.listar()[1].estado, "rodando", "proximo so inicia depois do terminal verdadeiro");
"""


def test_fila_espera_terminal_real_e_ignora_sucesso_tardio():
    proc = subprocess.run(
        ["node", "-e", HARNESS, str(FILA_JS)],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
    )
    assert proc.returncode == 0, proc.stderr

