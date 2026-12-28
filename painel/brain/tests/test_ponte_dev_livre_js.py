# -*- coding: utf-8 -*-
"""Contratos dos retornos simulados usados pelas ferramentas da aba Livre."""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
PONTE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js"


HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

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
  estado: {dados: function () { return {}; }, patch: function () {}}
};
const window = {
  VIBE: VIBE,
  localStorage: {getItem: function () { return null; }, setItem: function () {}},
  addEventListener: function () {},
  confirm: function () { return true; }
};
window.window = window;
globalThis.window = window;
globalThis.localStorage = window.localStorage;

vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});

(async function () {
  const genInfo = VIBE.ponte.jsonDe(await VIBE.ponte.evalJsx("genInfo", []));
  const timelineInicial = VIBE.ponte.jsonDe(await VIBE.ponte.evalJsx(
    "editarDumpTimeline",
    ["seq-dev-1"]
  ));
  assert.strictEqual(
    genInfo.sequenceID,
    timelineInicial.seq.sequenceID,
    "a Transicao IA e a aba Livre precisam enxergar a mesma timeline simulada"
  );

  const resposta = await VIBE.ponte.evalJsx(
    "livreTrocarClipe",
    ["0", "10", "F:/take.mov", "2", "6", "take ▸ 0:02.0"]
  );
  const detalhe = VIBE.ponte.jsonDe(resposta);
  assert.strictEqual(detalhe.source_in, 2);
  assert.strictEqual(detalhe.source_out, 6);
  assert.strictEqual(detalhe.video_only, true);

  const limpeza = VIBE.ponte.jsonDe(await VIBE.ponte.evalJsx(
    "editarLimparGridLote",
    ["grid_c1", "400", "seq-dev-1"]
  ));
  assert.strictEqual(limpeza.apagados, 0);
  assert.strictEqual(limpeza.restam, 0);

  VIBE.ponte.parseOk(await VIBE.ponte.evalJsx(
    "editarGerarGrid",
    ["120", "0", "215", "1", "grid_c1", "0", "4000", "seq-dev-1"]
  ));
  const grade = VIBE.ponte.jsonDe(await VIBE.ponte.evalJsx(
    "editarLerGrid",
    ["grid_c1", "seq-dev-1"]
  ));
  assert.strictEqual(grade.n, 430);
  assert.strictEqual(grade.inicio, 0);
  assert.strictEqual(grade.fim, 214.5);

  const removida = VIBE.ponte.jsonDe(await VIBE.ponte.evalJsx(
    "editarLimparGridLote",
    ["grid_c1", "400", "seq-dev-1"]
  ));
  assert.strictEqual(removida.apagados, 400);
  assert.strictEqual(removida.restam, 30);
  const restante = VIBE.ponte.jsonDe(await VIBE.ponte.evalJsx(
    "editarLimparGridLote",
    ["grid_c1", "400", "seq-dev-1"]
  ));
  assert.strictEqual(restante.apagados, 30);
  assert.strictEqual(restante.restam, 0);
  const vazia = VIBE.ponte.jsonDe(await VIBE.ponte.evalJsx(
    "editarLerGrid",
    ["grid_c1", "seq-dev-1"]
  ));
  assert.strictEqual(vazia.n, 0);

  const cortes = VIBE.ponte.jsonDe(await VIBE.ponte.evalJsx(
    "livreCortarClipesBatida",
    [JSON.stringify([
      {track: 0, t: 8, fps: 29.97},
      {track: 0, t: 12.5, fps: 29.97}
    ])]
  ));
  assert.strictEqual(cortes.length, 2);
  assert.ok(cortes.every(function (item) { return item.ok === true; }));
  const timelineCortada = VIBE.ponte.jsonDe(await VIBE.ponte.evalJsx(
    "editarDumpTimeline",
    ["seq-dev-1"]
  ));
  assert.ok(timelineCortada.video.some(function (clip) {
    return clip.track === 0 && clip.start === 8;
  }));
  assert.ok(timelineCortada.video.some(function (clip) {
    return clip.track === 0 && clip.start === 12.5;
  }));
})().catch(function (erro) {
  console.error(erro && erro.stack ? erro.stack : erro);
  process.exitCode = 1;
});
"""


def test_ferramentas_dev_recebem_confirmacoes_estruturadas():
    resultado = subprocess.run(
        ["node", "-e", HARNESS, str(PONTE_JS)],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert resultado.returncode == 0, resultado.stdout + resultado.stderr
