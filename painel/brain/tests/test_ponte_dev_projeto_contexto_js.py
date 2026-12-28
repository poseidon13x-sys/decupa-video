# -*- coding: utf-8 -*-
"""Contrato do harness: identificar o projeto dev não suspende as ferramentas."""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
PONTE_JS = V4 / "ponte.js"
SEQUENCE_CONTEXT_JS = V4 / "sequence-context.js"


HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const store = {};
const localStorage = {
  getItem: function (key) {
    return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
  },
  setItem: function (key, value) { store[key] = String(value); },
  removeItem: function (key) { delete store[key]; },
  key: function (index) { return Object.keys(store)[index] || null; },
  get length() { return Object.keys(store).length; }
};
function join() {
  return Array.prototype.slice.call(arguments).join("/").replace(/\/+/g, "/");
}
function dirname(path) { return String(path).replace(/[\\/][^\\/]*$/, ""); }

const VIBE = {
  env: {
    fs: null, path: null, isCEP: false, isMac: false, cep: null,
    join: join, dirname: dirname
  },
  config: {TMP: "C:/tmp", JSX: "C:/jsx", BRAIN: "C:/brain", VENV_PY: "python"},
  estado: {
    dados: function () { return {}; },
    patch: function () {},
    definirProjeto: function () {}
  }
};
const window = {
  VIBE: VIBE,
  localStorage: localStorage,
  addEventListener: function () {},
  confirm: function () { return true; }
};
window.window = window;
globalThis.window = window;
globalThis.localStorage = localStorage;

vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});
vm.runInThisContext(fs.readFileSync(process.argv[2], "utf8"), {filename: process.argv[2]});

(async function () {
  assert.strictEqual(VIBE.sequenceContext.pronto(), true);
  const projeto = await VIBE.ponte.projetoInfo();
  assert.strictEqual(projeto.id, "dev-doc-id-0001");
  assert.strictEqual(
    VIBE.sequenceContext.pronto(),
    true,
    "o projeto único do harness não pode deixar todas as ferramentas suspensas"
  );
  const contexto = await VIBE.sequenceContext.capturar("teste do harness");
  assert.strictEqual(
    contexto.sequenceID,
    "seq-dev-1",
    "a timeline simulada precisa de identidade para as ferramentas da aba Livre"
  );
  assert.strictEqual(contexto.nome, "DECUPA.VIDEO ▸ EDIÇÃO A");
})().catch(function (erro) {
  console.error(erro && erro.stack ? erro.stack : erro);
  process.exitCode = 1;
});
"""


def test_identidade_do_projeto_dev_nao_suspende_o_contexto_da_timeline():
    resultado = subprocess.run(
        ["node", "-e", HARNESS, str(PONTE_JS), str(SEQUENCE_CONTEXT_JS)],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert resultado.returncode == 0, resultado.stdout + resultado.stderr
