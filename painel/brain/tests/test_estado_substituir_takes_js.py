# -*- coding: utf-8 -*-
"""Snapshot da aba Takes é VALOR ATÔMICO: substituir, nunca mesclar (fóssil 24/jul).

Desativar um eixo de filtro remove a chave do snapshot; o merge do patch()
preservava a chave antiga e o filtro "ressuscitava" a cada remontagem da aba
(reproduzido ao vivo via CDP 8098 no projeto 77b0fdba). Executa o estado.js
real no node.
"""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
ESTADO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "estado.js"

BOOT = r"""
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
assert.strictEqual(typeof est.substituirNavTakes, "function", "substituirNavTakes precisa existir");
"""

HARNESS_ATOMICO = BOOT + r"""
est.carregar();
est.definirProjeto("proj-1");
est.substituirNavTakes({ filtros: { pilha: ["ouro"], tema: ["palco_apresentacao"] }, ordem: "dur" });
// editor DESATIVA o tema: snapshot novo vem SEM a chave (eixo limpo)
est.substituirNavTakes({ filtros: { pilha: ["ouro"] }, ordem: "dur" });
assert.deepStrictEqual(est.dados().nav.takes, { filtros: { pilha: ["ouro"] }, ordem: "dur" },
  "eixo desativado ressuscitou (merge em vez de substituicao)");
const gravado = JSON.parse(lsStore["v4.estado::proj-1"]);
assert.deepStrictEqual(gravado.nav.takes, { filtros: { pilha: ["ouro"] }, ordem: "dur" },
  "persistencia manteve o eixo desativado");
console.log("OK");
"""

HARNESS_MIGRACAO_BOOT = BOOT + r"""
// boot: editor mexe (via substituicao) ANTES do id assentar -> migra pro projeto
est.carregar();
est.substituirNavTakes({ filtros: { pilha: ["ouro"] } });
est.definirProjeto("proj-abc");
assert.deepStrictEqual(est.dados().nav.takes, { filtros: { pilha: ["ouro"] } },
  "snapshot da sessao de boot perdido na migracao");
const gravado = JSON.parse(lsStore["v4.estado::proj-abc"]);
assert.deepStrictEqual(gravado.nav.takes.filtros, { pilha: ["ouro"] });
console.log("OK");
"""


def _roda(harness):
    return subprocess.run(["node", "-e", harness, str(ESTADO_JS)],
                          capture_output=True, text=True, timeout=60)


def test_substituir_nav_takes_atomico():
    out = _roda(HARNESS_ATOMICO)
    assert out.returncode == 0, out.stdout + out.stderr
    assert "OK" in out.stdout


def test_substituir_antes_do_id_assentar_migra():
    out = _roda(HARNESS_MIGRACAO_BOOT)
    assert out.returncode == 0, out.stdout + out.stderr
    assert "OK" in out.stdout
