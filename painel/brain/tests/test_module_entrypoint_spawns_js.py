"""Contrato dos entrypoints Python diretos e da ponte ``rodarPython``.

As leituras e o maestro da Preparacao usam ``spawn`` direto porque nao fazem
parte da fila cancelavel do painel. Mesmo assim, precisam nascer com a mesma
raiz do aplicativo e o mesmo ``PYTHONPATH``. Sem isso, abrir o Premiere por um
atalho (cwd herdado = System32) pode transformar imports ``brain.*`` em
``ModuleNotFoundError``.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[2]
PONTE = ROOT / "extension-vibe" / "js" / "v4" / "ponte.js"


HARNESS = r"""
const fsReal = require("fs");
const vm = require("vm");
const EventEmitter = require("events");
const codigo = fsReal.readFileSync(process.argv[1], "utf8");
const plataforma = process.argv[2];
const acao = process.argv[3];
const projeto = process.argv[4] || (plataforma === "darwin"
  ? "/Applications/DECUPA Video Árvore/app"
  : "C:/Program Files/DECUPA Video Árvore/app");
const python = plataforma === "darwin"
  ? "/Applications/DECUPA Video Árvore/runtime/python/bin/python3"
  : "C:/Program Files/DECUPA Video Árvore/runtime/python/python.exe";
let captured = null;

function childNovo() {
  const child = new EventEmitter();
  child.pid = 8123;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = function () {};
  child.unref = function () {};
  return child;
}
const cp = {
  spawn: function (exe, args, opts) {
    captured = { exe: exe, args: args, opts: opts || {} };
    return childNovo();
  },
  exec: function () {},
  execSync: function () { return ""; },
  execFileSync: function () { return python + "\n"; }
};
function join() {
  return Array.prototype.slice.call(arguments).join("/").replace(/\/{2,}/g, "/");
}
const fakeFs = {
  mkdirSync: function () {},
  existsSync: function () { return false; },
  writeFileSync: function () {},
  renameSync: function () {},
  copyFileSync: function () {},
  unlinkSync: function () {},
  readdirSync: function () { return []; },
  statSync: function () { throw new Error("ENOENT"); },
  readFileSync: function () { throw new Error("ENOENT"); }
};
const VIBE = {
  env: {
    fs: fakeFs, path: {}, isCEP: true, isMac: plataforma === "darwin", cep: null,
    join: join, dirname: function (p) { return String(p).replace(/[\\/][^\\/]*$/, ""); }
  },
  config: {
    PROJECT: projeto, BRAIN: projeto + "/brain", JSX: projeto + "/jsx",
    TMP: projeto + "/tmp", VENV_PY: python, PY_MAIN: python,
    PY_MAIN_ARGS: [], EXTRA_PATH: plataforma === "darwin" ? "/private/ffmpeg" : "C:/private/ffmpeg"
  },
  estado: { dados: function () { return {}; }, patch: function () {} }
};
const window = {
  VIBE: VIBE,
  cep_node: { require: function () { return cp; } },
  addEventListener: function () {},
  confirm: function () { return true; }
};
window.window = window;
const baseEnv = plataforma === "darwin"
  ? { PATH: "/usr/bin", PYTHONPATH: "/legado" }
  : { Path: "C:/Windows/System32", PythonPath: "C:/legado" };
const contexto = {
  window: window,
  process: { env: baseEnv, kill: function () {} },
  Promise: Promise, setTimeout: setTimeout, clearTimeout: clearTimeout,
  console: console, Date: Date
};
vm.createContext(contexto);
vm.runInContext(codigo, contexto, { filename: process.argv[1] });

if (acao === "listar") {
  VIBE.ponte.corrente.listarOrigem(projeto + "/mídia com espaço");
} else if (acao === "formato") {
  VIBE.ponte.corrente.formato(projeto + "/mídia com espaço");
} else if (acao === "disparar") {
  VIBE.ponte.corrente.disparar({
    destino: projeto + "/saída com espaço", idLote: "lote-1"
  });
} else if (acao === "rodar") {
  VIBE.ponte.rodarPython(projeto + "/brain/reorganizar.py", ["--help"]);
} else if (acao === "rodar-hostil") {
  VIBE.ponte.rodarPython(
    projeto + "/brain/proxy entry ;[]'$.py",
    ["--lista", projeto + "/entrada ;[]'$.json", "--literal", "$(nao-executar)", "x;y"]
  );
} else {
  throw new Error("acao desconhecida");
}

setTimeout(function () {
  const opts = (captured && captured.opts) || {};
  const env = opts.env || {};
  process.stdout.write(JSON.stringify({
    exe: captured && captured.exe,
    args: (captured && captured.args) || [],
    cwd: opts.cwd || null,
    detached: !!opts.detached,
    pythonPath: env.PYTHONPATH || env.PythonPath || env.pythonpath || "",
    utf8: env.PYTHONUTF8 || "",
    ioEncoding: env.PYTHONIOENCODING || "",
    unbuffered: env.PYTHONUNBUFFERED || "",
    noBytecode: env.PYTHONDONTWRITEBYTECODE || "",
    pathEnv: env.PATH || env.Path || ""
  }));
}, 30);
"""


def _run(platform: str, action: str, project: str | None = None) -> dict:
    command = ["node", "-e", HARNESS, str(PONTE), platform, action]
    if project is not None:
        command.append(project)
    completed = subprocess.run(
        command,
        cwd=Path("C:/Windows/System32") if platform == "win32" else ROOT,
        check=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="strict",
        timeout=20,
    )
    lines = [line for line in completed.stdout.splitlines() if line.strip()]
    return json.loads(lines[-1])


@pytest.mark.parametrize("action", ["listar", "formato", "disparar"])
@pytest.mark.parametrize("platform,separator", [("win32", ";"), ("darwin", ":")])
def test_entrypoint_direto_ancora_runtime_e_imports(
    platform: str, separator: str, action: str
) -> None:
    result = _run(platform, action)
    project = (
        "/Applications/DECUPA Video Árvore/app"
        if platform == "darwin"
        else "C:/Program Files/DECUPA Video Árvore/app"
    )

    assert result["cwd"] == project
    assert result["pythonPath"].split(separator)[0] == project
    assert result["utf8"] == "1"
    assert result["ioEncoding"] == "utf-8"
    assert result["unbuffered"] == "1"
    assert result["noBytecode"] == "1"
    assert result["exe"].endswith("python3" if platform == "darwin" else "python.exe")
    assert any("brain/corrente.py" in arg for arg in result["args"])
    assert any("espaço" in arg for arg in result["args"])
    assert result["detached"] is (action == "disparar")


@pytest.mark.parametrize("platform", ["win32", "darwin"])
def test_rodar_python_nao_altera_runtime_instalado(platform: str) -> None:
    result = _run(platform, "rodar")

    assert result["noBytecode"] == "1"
    assert any("brain/reorganizar.py" in arg for arg in result["args"])


def test_rodar_python_bootstrapa_runtime_isolado_sem_interpolar_argv(
    tmp_path: Path,
) -> None:
    project = tmp_path / "projeto com espaço ;[]'$"
    brain = project / "brain"
    brain.mkdir(parents=True)
    (brain / "__init__.py").write_text("", encoding="utf-8")
    (brain / "marker.py").write_text("VALUE = 'brain-import-ok'\n", encoding="utf-8")
    script = brain / "proxy entry ;[]'$.py"
    script.write_text(
        "import json, sys\n"
        "from brain.marker import VALUE\n"
        "print(json.dumps({'marker': VALUE, 'argv': sys.argv}, ensure_ascii=True))\n",
        encoding="utf-8",
    )
    project_arg = project.as_posix()
    result = _run("win32", "rodar-hostil", project_arg)

    expected_script = project_arg + "/brain/proxy entry ;[]'$.py"
    expected_argv = [
        expected_script,
        "--lista",
        project_arg + "/entrada ;[]'$.json",
        "--literal",
        "$(nao-executar)",
        "x;y",
    ]
    assert result["args"][0] == "-c"
    bootstrap = result["args"][1]
    assert project_arg not in bootstrap
    assert expected_script not in bootstrap
    assert "$(nao-executar)" not in bootstrap
    assert result["args"][2:] == [project_arg, *expected_argv]

    # ``-I`` reproduz o contrato essencial do python312._pth: cwd e
    # PYTHONPATH nao tornam o checkout importavel. O bootstrap da ponte deve
    # funcionar usando somente a raiz/arquivo/argv posicionais e o pequeno
    # allowlist ambiental necessario para uma saida UTF-8 deterministica.
    allowed_env = {
        key: os.environ[key]
        for key in ("SYSTEMROOT", "WINDIR", "TEMP", "TMP")
        if key in os.environ
    }
    allowed_env.update(
        {
            "PYTHONIOENCODING": "utf-8",
            "PYTHONUTF8": "1",
            "PYTHONUNBUFFERED": "1",
            "PYTHONDONTWRITEBYTECODE": "1",
            "PYTHONPATH": str(tmp_path / "nao-usar"),
        }
    )
    completed = subprocess.run(
        [sys.executable, "-I", *result["args"]],
        cwd=tmp_path,
        env=allowed_env,
        check=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="strict",
        timeout=20,
    )
    payload = json.loads(completed.stdout.strip())
    assert payload == {"marker": "brain-import-ok", "argv": expected_argv}
