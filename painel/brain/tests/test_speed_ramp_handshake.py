"""Regressoes do bootstrap CEP <-> helper UXP do Speed Ramp."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
CEP_LIVRE = ROOT / "extension-vibe" / "js" / "v4" / "livre.js"
UXP_BRIDGE = ROOT / "helper-uxp" / "fonte" / "ponte-speedramp.js"
UXP_INDEX = ROOT / "helper-uxp" / "fonte" / "index.html"


def _run_node(harness: str, *paths: Path) -> None:
    subprocess.run(
        ["node", "-e", harness, *(str(path) for path in paths)],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )


def test_cep_cria_pasta_e_aguarda_heartbeat_com_prova_do_helper():
    harness = r"""
const assert = require("assert");
const realFs = require("fs");
const vm = require("vm");

const pasta = "C:/Temp/decupa_video_bridge_v1";
const heartbeat = pasta + "/speed_ramp_helper_heartbeat.json";
const prova = pasta + "/speed_ramp_helper_probe.json";
let pastaExiste = false;
let consultasHeartbeat = 0;
let nonce = "";
let mkdirChamado = false;

const fsFalso = {
  existsSync: (path) => {
    path = String(path).replace(/\\/g, "/");
    if (path === pasta) return pastaExiste;
    if (path === heartbeat) {
      consultasHeartbeat += 1;
      return pastaExiste && consultasHeartbeat >= 2;
    }
    if (path === prova) return !!nonce;
    return false;
  },
  mkdirSync: (path, opcoes) => {
    assert.strictEqual(String(path).replace(/\\/g, "/"), pasta);
    assert.strictEqual(opcoes.recursive, true);
    mkdirChamado = true;
    pastaExiste = true;
  },
  writeFileSync: (path, texto, encoding) => {
    assert.strictEqual(String(path).replace(/\\/g, "/"), prova);
    assert.strictEqual(encoding, "utf8");
    nonce = JSON.parse(texto).nonce;
  },
  readFileSync: (path, encoding) => {
    assert.strictEqual(String(path).replace(/\\/g, "/"), heartbeat);
    assert.strictEqual(encoding, "utf8");
    return JSON.stringify({
      schema: 1,
      helperVersion: "1.0.36",
      ts: Date.now(),
      pronto: true,
      nonce: nonce
    });
  },
  unlinkSync: () => { nonce = ""; }
};

const VIBE = {
  ui: {}, icons: {}, estado: {}, config: {},
  ponte: {CANCELADO: {}},
  env: {
    isCEP: true,
    fs: fsFalso,
    os: {tmpdir: () => "C:/Temp"},
    join: (...partes) => partes.join("/").replace(/\/+/g, "/")
  }
};
const contexto = {
  window: {VIBE}, document: {}, console, Promise, JSON, Object, Array,
  Number, String, Error, Math, Date, RegExp, isFinite,
  setTimeout: (fn) => { fn(); return 1; }, clearTimeout: () => {},
  setInterval: () => 1, clearInterval: () => {}
};
vm.createContext(contexto);
vm.runInContext(realFs.readFileSync(process.argv[1], "utf8"), contexto, {filename: process.argv[1]});

(async () => {
  await VIBE.rampHelperSaudavel();
  assert.strictEqual(mkdirChamado, true, "o CEP precisa criar a ponte DECUPA antes do preflight");
  assert.ok(consultasHeartbeat >= 2, "o CEP precisa aguardar o heartbeat em vez de falhar no primeiro instante");
})().catch((erro) => { console.error(erro); process.exitCode = 1; });
"""
    _run_node(harness, CEP_LIVRE)


def test_uxp_cria_pasta_grava_heartbeat_e_verificar_agora_responde_sem_pedido():
    harness = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const elementos = {};
function elemento(id) {
  return elementos[id] = {
    textContent: "",
    listeners: {},
    addEventListener: function (nome, fn) { this.listeners[nome] = fn; }
  };
}
const status = elemento("status");
const saida = elemento("saida");
const botao = elemento("btnVerificar");

let pastaCriada = false;
let heartbeat = null;
const pasta = {
  createFile: async (nome) => ({
    write: async (texto) => {
      if (nome === "speed_ramp_helper_heartbeat.json") heartbeat = JSON.parse(texto);
    }
  })
};
const pai = {
  createFolder: async (nome) => {
    assert.strictEqual(nome, "decupa_video_bridge_v1");
    pastaCriada = true;
    return pasta;
  }
};
const lfs = {
  getEntryWithUrl: async (url) => {
    if (url === "file:/C:/Temp/decupa_video_bridge_v1") {
      if (!pastaCriada) throw new Error("pasta ausente");
      return pasta;
    }
    if (url === "file:/C:/Temp") return pai;
    if (url.endsWith("/speed_ramp_helper_probe.json")) throw new Error("prova ausente");
    if (url.endsWith("/speed_ramp_clone.trigger")) throw new Error("sem pedido");
    throw new Error("entrada inesperada: " + url);
  }
};
function mockRequire(nome) {
  if (nome === "process") return {env: {TEMP: "C:/Temp"}};
  if (nome === "uxp") return {storage: {localFileSystem: lfs}};
  if (nome === "fs") return {existsSync: () => false};
  throw new Error("modulo inesperado: " + nome);
}
const contexto = {
  document: {getElementById: (id) => elementos[id] || null},
  console, require: mockRequire, Promise, JSON, Object, Array, Number,
  String, Error, Math, Date, RegExp,
  setTimeout: () => 0, setInterval: () => 0
};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename: process.argv[1]});

(async () => {
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(pastaCriada, true, "o helper deve criar a ponte DECUPA pelo diretorio TEMP pai");
  assert.ok(heartbeat, "o helper deve gravar o heartbeat depois de criar a pasta");
  assert.strictEqual(heartbeat.schema, 1);
  assert.strictEqual(heartbeat.helperVersion, "1.0.0");
  assert.strictEqual(heartbeat.pronto, true);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(heartbeat.capabilities)),
    ["speed_ramp_clone_v1", "transicao_commit_v1"]);
  assert.ok(Number(heartbeat.ts) > 0);

  assert.ok(botao.listeners.click, "Verificar agora precisa ter uma acao");
  await botao.listeners.click();
  assert.match(status.textContent, /ponte ativa; nenhum pedido pendente/i);
  assert.match(saida.textContent, /nenhum pedido pendente/i);
})().catch((erro) => { console.error(erro); process.exitCode = 1; });
"""
    _run_node(harness, UXP_BRIDGE)


def test_cep_recusa_helper_vivo_sem_capability_de_transicao_antes_do_preparo():
    harness = r"""
const assert = require("assert");
const realFs = require("fs");
const vm = require("vm");
const pasta = "C:/Temp/decupa_video_bridge_v1";
const heartbeat = pasta + "/speed_ramp_helper_heartbeat.json";
const prova = pasta + "/speed_ramp_helper_probe.json";
let nonce = "", agora = 0;
const fsFalso = {
  existsSync: (path) => {
    path = String(path).replace(/\\/g, "/");
    return path === pasta || path === heartbeat || (path === prova && !!nonce);
  },
  mkdirSync: () => {},
  writeFileSync: (path, texto) => { nonce = JSON.parse(texto).nonce; },
  readFileSync: () => JSON.stringify({schema:1, helperVersion:"1.0.0",
    ts:agora, pronto:true, nonce:nonce}),
  unlinkSync: (path) => { if (String(path).replace(/\\/g, "/") === prova) nonce = ""; }
};
const VIBE = {ui:{}, icons:{}, estado:{}, config:{}, ponte:{CANCELADO:{}},
  env:{isCEP:true, fs:fsFalso, os:{tmpdir:()=>"C:/Temp"},
    join:(...partes)=>partes.join("/").replace(/\/+/g, "/")}};
const DataFalsa = {now:()=>{agora += 1000; return agora;}};
const contexto = {window:{VIBE}, document:{}, console, Promise, JSON, Object, Array,
  Number, String, Error, Math, Date:DataFalsa, RegExp, isFinite,
  setTimeout:(fn)=>{Promise.resolve().then(fn); return 1;}, clearTimeout:()=>{},
  setInterval:()=>1, clearInterval:()=>{}};
vm.createContext(contexto);
vm.runInContext(realFs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
(async()=>{
  let erro = null;
  try { await VIBE.rampHelperSaudavel("transicao_commit_v1"); } catch (e) { erro = e; }
  assert.ok(erro, "helper antigo vivo não pode autorizar preparo de transição");
  assert.match(String(erro.message || erro), /atualiz/i);
})().catch((erro)=>{console.error(erro);process.exitCode=1;});
"""
    _run_node(harness, CEP_LIVRE)


def test_helper_nao_anuncia_ponte_pronta_antes_do_heartbeat():
    html = UXP_INDEX.read_text(encoding="utf-8")

    assert "Ponte pronta. Aguardando" not in html
    assert "preparando a ponte" in html.lower()
