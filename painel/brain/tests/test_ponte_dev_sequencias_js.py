# -*- coding: utf-8 -*-
"""Contrato do modo dev: criar/ativar sequência precisa persistir na sessão.

O assistente de Preparar confirma a criação e a ativação consultando listarSeqs.
Se o mock devolver sempre a mesma fotografia, a demonstração pública trava mesmo
depois de criar a sequência com sucesso.
"""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
PONTE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js"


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
const VIBE = {
  env: {fs: null, path: null, isCEP: false, isMac: false, cep: null, join: join},
  config: {TMP: "C:/tmp", JSX: "C:/jsx", BRAIN: "C:/brain", VENV_PY: "python"}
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

const pontePath = process.argv[1];
vm.runInThisContext(fs.readFileSync(pontePath, "utf8"), {filename: pontePath});

(async function () {
  const nome = "DECUPA.VIDEO ▸ EDIÇÃO A";
  const antes = await VIBE.ponte.listarSeqs();
  assert.strictEqual(antes.seqs.filter(function (seq) { return seq.nome === nome; }).length, 0);

  const criada = await VIBE.ponte.criarSequencia(nome, 2160, 3840, 29.97);
  assert.strictEqual(criada.ok, true);

  const depois = await VIBE.ponte.listarSeqs();
  const achadas = depois.seqs.filter(function (seq) { return seq.nome === nome; });
  assert.strictEqual(achadas.length, 1, "listarSeqs deve confirmar a sequência recém-criada");

  await VIBE.ponte.criarSequencia(nome, 2160, 3840, 29.97);
  const semDuplicar = await VIBE.ponte.listarSeqs();
  assert.strictEqual(
    semDuplicar.seqs.filter(function (seq) { return seq.nome === nome; }).length,
    1,
    "repetir a confirmação não pode duplicar a sequência simulada"
  );

  await VIBE.ponte.ativarSeq(achadas[0]);
  const ativa = await VIBE.ponte.listarSeqs();
  assert.strictEqual(ativa.ativa, nome, "listarSeqs deve confirmar a ativação simulada");
})().catch(function (erro) {
  console.error(erro && erro.stack ? erro.stack : erro);
  process.exitCode = 1;
});
"""


def test_modo_dev_persiste_criacao_e_ativacao_de_sequencia_na_sessao():
    resultado = subprocess.run(
        ["node", "-e", HARNESS, str(PONTE_JS)],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert resultado.returncode == 0, resultado.stdout + resultado.stderr

