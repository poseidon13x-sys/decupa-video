# -*- coding: utf-8 -*-
"""Runtime real de estado.js: o que o editor mexeu antes do id assentar migra."""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
ESTADO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "estado.js"

HARNESS = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
const lsStore = {};
const localStorage = {getItem:function(k){return lsStore[k]||null;},setItem:function(k,v){lsStore[k]=String(v);},
  removeItem:function(k){delete lsStore[k];},key:function(i){return Object.keys(lsStore)[i]||null;},
  get length(){return Object.keys(lsStore).length;}};
const VIBE = { ui: { toast: function(){} } };
const window = { VIBE: VIBE, localStorage: localStorage };
window.window = window; globalThis.window = window; globalThis.localStorage = localStorage;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});
const est = VIBE.estado;
// USUÁRIO RETORNANTE: a chave legada já foi adotada em sessão antiga — o
// caminho de compat (carregar lendo CHAVE global) NÃO salva mais a sessão.
lsStore["v4.estado.legado.adotado"] = "1";
lsStore["v4.estado::proj-abc"] = JSON.stringify({ nav: { takes: { filtros: { tema: ["velho"] } } } });
// boot: id vazio, editor mexe nos filtros da Takes
est.carregar();
est.patch({ nav: { takes: { filtros: { pilha: ["ouro"] }, ordem: "dur" } } });
// id assenta (boot vazio -> real): estado da sessão NÃO pode ser descartado
est.definirProjeto("proj-abc");
const t1 = est.dados().nav.takes;
assert.deepStrictEqual(t1.filtros, { pilha: ["ouro"] }, "filtros da sessão perdidos na migração boot");
assert.strictEqual(t1.ordem, "dur");
// e ficou gravado na chave do projeto
const gravado = JSON.parse(lsStore["v4.estado::proj-abc"]);
assert.deepStrictEqual(gravado.nav.takes.filtros, { pilha: ["ouro"] });
// troca REAL de projeto (não-boot) continua recarregando da chave nova
lsStore["v4.estado::proj-2"] = JSON.stringify({ nav: { takes: { filtros: { tema: ["festa"] } } } });
est.definirProjeto("proj-2");
assert.deepStrictEqual(est.dados().nav.takes.filtros, { tema: ["festa"] }, "troca real deve ler a chave do projeto novo");
// mesmo id = no-op absoluto (não regrava)
const antes = lsStore["v4.estado::proj-2"];
est.definirProjeto("proj-2");
assert.strictEqual(lsStore["v4.estado::proj-2"], antes, "mesmo id regravou");
console.log("OK");
"""


def test_migracao_boot_preserva_sessao():
    out = subprocess.run(["node", "-e", HARNESS, "--", str(ESTADO_JS)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    assert "OK" in out.stdout
