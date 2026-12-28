import json
import subprocess
import sys
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
PONTE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js"


def _json_final(stdout):
    """A carga util do harness e a ULTIMA linha: o ponte.js real pode logar no
    stdout ao carregar (ex.: "VIBE: limpeza de abertura removeu N artefato(s)
    tecnico(s) antigo(s).") e isso nao pode derrubar o parse."""
    linhas = [l for l in stdout.splitlines() if l.strip()]
    return json.loads(linhas[-1])


HARNESS = r"""
const fsReal = require("fs");
const vm = require("vm");
const EventEmitter = require("events");
const codigo = fsReal.readFileSync(process.argv[1], "utf8");

function ambiente(confirmar, files, alive, pid) {
  const listeners = {};
  const execSyncCalls = [];
  const execCalls = [];
  const spawns = [];
  let confirms = 0;
  const pythonReal = "C:\\Python312\\python.exe";
  const fakeFs = {
    mkdirSync: function () {},
    existsSync: function (p) {
      return p === pythonReal || Object.prototype.hasOwnProperty.call(files, p);
    },
    writeFileSync: function (p, data) { files[p] = String(data); },
    readFileSync: function (p) {
      if (!Object.prototype.hasOwnProperty.call(files, p)) { throw new Error("ENOENT"); }
      return files[p];
    },
    unlinkSync: function (p) { delete files[p]; },
    readdirSync: function () { return []; },
    statSync: function () { throw new Error("ENOENT"); }
  };
  const child = new EventEmitter();
  child.pid = pid;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = function () { alive.delete(pid); };
  const cp = {
    execFileSync: function () { return pythonReal + "\n"; },
    spawn: function (exe, args) {
      spawns.push({exe: exe, args: args});
      alive.add(pid);
      return child;
    },
    exec: function (cmd) {
      execCalls.push(String(cmd));
      const m = /\/PID\s+(\d+)/.exec(String(cmd));
      if (m) { alive.delete(Number(m[1])); }
    },
    execSync: function (cmd) {
      execSyncCalls.push(String(cmd));
      const m = /\/PID\s+(\d+)/.exec(String(cmd));
      if (m) { alive.delete(Number(m[1])); }
      return "";
    }
  };
  function join() {
    return Array.prototype.slice.call(arguments).join("/").replace(/\/+/, "/");
  }
  const VIBE = {
    env: {
      fs: fakeFs, path: {}, isCEP: true, isMac: false, cep: null,
      join: join, dirname: function () { return "/projeto"; }
    },
    config: {
      PROJECT: "/project", TMP: "/tmp", JSX: "/jsx", BRAIN: "/brain", VENV_PY: "python",
      PY_MAIN: "py", PY_MAIN_ARGS: ["-3.12"]
    },
    estado: {dados: function () { return {}; }, patch: function () {}}
  };
  const window = {
    VIBE: VIBE,
    cep_node: {require: function () { return cp; }},
    addEventListener: function (nome, fn) { listeners[nome] = fn; },
    confirm: function () { confirms++; return confirmar; }
  };
  window.window = window;
  const contexto = {
    window: window,
    process: {env: {}},
    Promise: Promise,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    console: console
  };
  vm.createContext(contexto);
  vm.runInContext(codigo, contexto, {filename: process.argv[1]});
  return {
    ponte: VIBE.ponte, listeners: listeners, execSyncCalls: execSyncCalls,
    execCalls: execCalls, spawns: spawns, confirms: function () { return confirms; }
  };
}

(async function () {
  const statePath = "/tmp/vibe_python_em_execucao.json";

  // Um PID persistido por build antigo pode agora pertencer a outro programa.
  const filesStale = {};
  filesStale[statePath] = JSON.stringify({pid: 4242, segundoPlano: true});
  const aliveStale = new Set([4242]);
  const stale = ambiente(true, filesStale, aliveStale, 4343);
  stale.ponte.cancelar();

  // Cancelar no dialogo mantem o painel e o trabalho vivos.
  const filesKeep = {};
  const aliveKeep = new Set();
  const keep = ambiente(false, filesKeep, aliveKeep, 5252);
  keep.ponte.rodarPython("/brain/decupar_pipeline.py", []).catch(function () {});
  const evento = {
    prevented: false, returnValue: null,
    preventDefault: function () { this.prevented = true; }
  };
  keep.listeners.beforeunload(evento);
  const keepAntesUnload = {
    vivo: aliveKeep.has(5252), ocupado: keep.ponte.ocupado(),
    prevented: evento.prevented, returnValue: evento.returnValue,
    kills: keep.execSyncCalls.slice()
  };
  keep.listeners.unload();

  // OK autoriza fechar e cancela sincronamente a arvore exata.
  const filesClose = {};
  const aliveClose = new Set();
  const close = ambiente(true, filesClose, aliveClose, 6262);
  close.ponte.rodarPython("/brain/decupar_pipeline.py", []).catch(function () {});
  close.listeners.beforeunload({preventDefault: function () {}});

  process.stdout.write(JSON.stringify({
    stale: {
      estadoExiste: Object.prototype.hasOwnProperty.call(filesStale, statePath),
      pidAlheioVivo: aliveStale.has(4242), kills: stale.execCalls.concat(stale.execSyncCalls),
      ocupado: stale.ponte.ocupado()
    },
    keep: {
      antesUnload: keepAntesUnload, vivoDepoisUnload: aliveKeep.has(5252),
      killsDepoisUnload: keep.execSyncCalls, confirms: keep.confirms()
    },
    close: {
      vivo: aliveClose.has(6262), ocupado: close.ponte.ocupado(),
      kills: close.execSyncCalls, confirms: close.confirms(), spawn: close.spawns[0]
    }
  }));
})().catch(function (e) {
  process.stderr.write(String(e && e.stack || e));
  process.exitCode = 1;
});
"""


REAL_PROCESS_HARNESS = r"""
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const cpReal = require("child_process");
const pontePath = process.argv[1];
const python = process.argv[2];
const sleeper = process.argv[3];
const codigo = fs.readFileSync(pontePath, "utf8");
let capturado = null;
const cp = {
  spawn: function () {
    capturado = cpReal.spawn.apply(cpReal, arguments);
    return capturado;
  },
  exec: function () { return cpReal.exec.apply(cpReal, arguments); },
  execSync: function () { return cpReal.execSync.apply(cpReal, arguments); },
  execFileSync: function () { return cpReal.execFileSync.apply(cpReal, arguments); }
};
const unrelated = cpReal.spawn(python, [sleeper, "30"], {windowsHide: true});
const listeners = {};
const VIBE = {
  env: {
    fs: fs, path: path, isCEP: true, isMac: process.platform === "darwin", cep: null,
    join: path.join, dirname: path.dirname
  },
  config: {
    PROJECT: path.dirname(sleeper), TMP: path.dirname(sleeper),
    JSX: path.dirname(pontePath), BRAIN: path.dirname(sleeper),
    VENV_PY: python, PY_MAIN: python, PY_MAIN_ARGS: []
  },
  estado: {dados: function () { return {}; }, patch: function () {}}
};
const window = {
  VIBE: VIBE, cep_node: {require: function () { return cp; }},
  addEventListener: function (nome, fn) { listeners[nome] = fn; },
  confirm: function () { return true; }
};
window.window = window;
const contexto = {
  window: window, process: process, Promise: Promise,
  setTimeout: setTimeout, clearTimeout: clearTimeout, console: console
};
vm.createContext(contexto);
vm.runInContext(codigo, contexto, {filename: pontePath});

function vivo(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return false; }
}
function esperar(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

(async function () {
  const promessa = VIBE.ponte.rodarPython(sleeper, ["30"], function () {}, {});
  await esperar(350);
  const alvoPid = capturado.pid;
  VIBE.ponte.cancelar();
  const resultado = await Promise.race([
    promessa.then(function () { return "resolveu"; }, function (e) { return String(e); }),
    esperar(8000).then(function () { return "timeout"; })
  ]);
  await esperar(250);
  const resposta = {
    resultado: resultado,
    alvoPid: alvoPid,
    alvoVivo: vivo(alvoPid),
    alheioPid: unrelated.pid,
    alheioVivo: vivo(unrelated.pid)
  };
  try {
    if (process.platform === "win32") {
      cpReal.execSync("taskkill /F /T /PID " + unrelated.pid, {stdio: "ignore", windowsHide: true});
    } else {
      unrelated.kill("SIGKILL");
    }
  } catch (e) {}
  process.stdout.write(JSON.stringify(resposta));
})().catch(function (e) {
  try { unrelated.kill("SIGKILL"); } catch (e2) {}
  process.stderr.write(String(e && e.stack || e));
  process.exitCode = 1;
});
"""


def test_fechamento_nao_promete_background_e_nunca_confia_em_pid_salvo():
    proc = subprocess.run(
        ["node", "-e", HARNESS, str(PONTE_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    resultado = _json_final(proc.stdout)

    assert resultado["stale"] == {
        "estadoExiste": False,
        "pidAlheioVivo": True,
        "kills": [],
        "ocupado": False,
    }

    antes = resultado["keep"]["antesUnload"]
    assert antes["vivo"] is True
    assert antes["ocupado"] is True
    assert antes["prevented"] is True
    assert antes["returnValue"] == "Trabalho em andamento"
    assert antes["kills"] == []
    assert resultado["keep"]["vivoDepoisUnload"] is False
    assert resultado["keep"]["confirms"] == 1

    assert resultado["close"]["vivo"] is False
    assert resultado["close"]["ocupado"] is False
    assert resultado["close"]["confirms"] == 1
    assert any("taskkill /F /T /PID 6262" in cmd for cmd in resultado["close"]["kills"])
    assert resultado["close"]["spawn"]["exe"] == r"C:\Python312\python.exe"
    spawn_args = resultado["close"]["spawn"]["args"]
    assert spawn_args[0] == "-c"
    assert spawn_args[2:] == ["/project", "/brain/decupar_pipeline.py"]


def test_cancelar_mata_so_a_arvore_python_aberta_pela_ponte(tmp_path):
    sleeper = tmp_path / "sleep.py"
    sleeper.write_text(
        "import sys\nimport time\ntime.sleep(float(sys.argv[1]))\n",
        encoding="utf-8",
    )
    # Arquivo temporario evita que o harness de processo/encerramento dependa
    # do limite e do parsing da command line longa de ``node -e`` no Windows.
    harness = tmp_path / "cancel-harness.js"
    harness.write_text(
        "process.argv.splice(1, 1);\n" + REAL_PROCESS_HARNESS,
        encoding="utf-8",
    )
    proc = subprocess.run(
        ["node", str(harness), str(PONTE_JS), sys.executable, str(sleeper)],
        cwd=RAIZ, check=False, stdin=subprocess.DEVNULL,
        capture_output=True, text=True, timeout=20,
    )
    assert proc.returncode == 0, proc.stderr
    resultado = _json_final(proc.stdout)

    assert resultado["resultado"] == "__vibe_cancelado__"
    assert resultado["alvoVivo"] is False
    assert resultado["alheioVivo"] is True
