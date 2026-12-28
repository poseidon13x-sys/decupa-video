"""Regressoes da ponte CEP -> helper UXP do Speed Ramp."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
BRIDGE = ROOT / "helper-uxp" / "fonte" / "ponte-speedramp.js"


def test_poller_uxp_nao_descarta_trigger_quando_fs_nativo_da_falso_negativo():
    """O localFileSystem e a fonte de verdade quando o fs hibrido diz false."""

    harness = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const intervals = [];
let triggerLido = false;
let triggerApagado = false;
let resposta = null;

const pasta = {
  createFile: async (nome) => ({
    write: async (texto) => {
      if (nome === "resultado_speed_ramp_clone_req12345.json") {
        resposta = JSON.parse(texto);
      }
    }
  })
};

const lfs = {
  getEntryWithUrl: async (url) => {
    if (url.endsWith("/speed_ramp_clone.trigger")) {
      return {
        read: async () => { triggerLido = true; return JSON.stringify({requestId:"req12345"}); },
        delete: async () => { triggerApagado = true; }
      };
    }
    if (url.endsWith("/speed_ramp_clone_job_req12345.json")) {
      return {read: async () => { throw new Error("job de prova interrompido"); }};
    }
    if (url.endsWith("/decupa_video_bridge_v1")) return pasta;
    throw new Error("entrada ausente: " + url);
  }
};

function mockRequire(nome) {
  if (nome === "process") return {env:{TEMP:"C:/Temp"}};
  if (nome === "fs") return {existsSync:() => false};
  if (nome === "uxp") return {storage:{localFileSystem:lfs}};
  throw new Error("modulo inesperado: " + nome);
}

const contexto = {
  document:{getElementById:() => null}, console, require:mockRequire,
  Promise, JSON, Object, Array, Number, String, Error, Math, Date, RegExp,
  setTimeout:() => 0, setInterval:(fn) => { intervals.push(fn); return intervals.length; }
};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});

(async () => {
  assert.strictEqual(intervals.length, 2);
  await intervals[1]();
  assert.strictEqual(triggerLido, true, "o poller ignorou o trigger que o localFileSystem conseguia ler");
  assert.strictEqual(triggerApagado, true);
  assert.ok(resposta, "o helper deve sempre responder ao CEP, inclusive quando o job falha");
  assert.strictEqual(resposta.requestId, "req12345");
  assert.strictEqual(resposta.ok, false);
})().catch((erro) => { console.error(erro); process.exitCode = 1; });
"""

    subprocess.run(
        ["node", "-e", harness, str(BRIDGE)],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
