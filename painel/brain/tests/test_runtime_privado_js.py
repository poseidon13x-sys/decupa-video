"""Runtime Python PRIVADO (instalador novo, endurecimento P0).

Contrato: quando o config.json ao lado do index4.html traz um `pythonPath`
absoluto, o painel usa ELE como interpretador principal (Win e Mac), largando o
launcher fragil `py -3.12` que nao enxerga Python gerenciado por uv/Astral/Store.
E quando traz `ffmpegDir`, essa pasta entra no EXTRA_PATH pra o brain achar o
ffmpeg embarcado sem depender do PATH do usuario (que so vale apos reboot).

Sem `pythonPath` no config.json, tudo cai EXATAMENTE no comportamento antigo
(retrocompat: py -3.12 no Windows).
"""
import json
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
CONFIG_JS = RAIZ / "extension-vibe" / "js" / "v4" / "config.js"
PONTE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js"


CONFIG_HARNESS = r"""
const fsReal = require("fs");
const vm = require("vm");
const codigo = fsReal.readFileSync(process.argv[1], "utf8");
const cfgJsonText = process.argv[2];
const plataforma = process.argv[3] || "win32";

const EXT = "C:/ext/extension-vibe";
const CFG = EXT + "/config.json";
const files = {};
files[CFG] = cfgJsonText;
const parsed = JSON.parse(cfgJsonText);
const pyPath = parsed.pythonPath ? String(parsed.pythonPath).replace(/\\/g, "/") : null;

const fakeFs = {
  existsSync: function (p) {
    p = String(p);
    if (Object.prototype.hasOwnProperty.call(files, p)) { return true; }
    if (pyPath && p === pyPath) { return true; }
    return false;
  },
  readFileSync: function (p) {
    p = String(p);
    if (!Object.prototype.hasOwnProperty.call(files, p)) { throw new Error("ENOENT " + p); }
    return files[p];
  }
};
const fakePath = {
  join: function () { return Array.prototype.slice.call(arguments).join("/").replace(/\/{2,}/g, "/"); },
  dirname: function (p) { return String(p).replace(/[\/\\][^\/\\]*$/, ""); }
};
const fakeOs = { tmpdir: function () { return "C:/tmp"; }, platform: function () { return plataforma; } };
function req(m) { if (m === "fs") { return fakeFs; } if (m === "path") { return fakePath; } if (m === "os") { return fakeOs; } return {}; }
const window = {
  __adobe_cep__: { getSystemPath: function () { return EXT; } },
  cep_node: { require: req }
};
window.window = window;
const contexto = { window: window, navigator: { platform: "Win32" }, process: { env: {} }, console: console, decodeURIComponent: decodeURIComponent };
vm.createContext(contexto);
vm.runInContext(codigo, contexto, { filename: process.argv[1] });
process.stdout.write(JSON.stringify(window.VIBE.config));
"""


PONTE_HARNESS = r"""
const fsReal = require("fs");
const vm = require("vm");
const EventEmitter = require("events");
const codigo = fsReal.readFileSync(process.argv[1], "utf8");
const plataforma = process.argv[2] || "win32";
const envInicial = process.argv[3]
  ? JSON.parse(process.argv[3])
  : { Path: "C:/windows/system32" };
const caminho = process.argv[4] || "rodar";
let captured = null;
const child = new EventEmitter();
child.pid = 999;
child.stdout = new EventEmitter();
child.stderr = new EventEmitter();
child.kill = function () {};
const cp = {
  spawn: function (exe, args, opts) { captured = { exe: exe, args: args, opts: opts }; return child; },
  exec: function () {}, execSync: function () { return ""; },
  execFileSync: function () { return "C:\\priv\\python.exe\n"; }
};
function join() { return Array.prototype.slice.call(arguments).join("/").replace(/\/+/, "/"); }
const fakeFs = {
  mkdirSync: function () {}, existsSync: function () { return true; },
  writeFileSync: function () {}, readFileSync: function () { throw new Error("ENOENT"); },
  unlinkSync: function () {}, readdirSync: function () { return []; }, statSync: function () { throw new Error("ENOENT"); }
};
const VIBE = {
  env: { fs: fakeFs, path: {}, isCEP: true, isMac: plataforma === "darwin", cep: null, join: join, dirname: function () { return "/p"; } },
  config: {
    PROJECT: "C:/repo", TMP: "/tmp", JSX: "/jsx", BRAIN: "/brain", VENV_PY: "python",
    PY_MAIN: "C:/priv/python.exe", PY_MAIN_ARGS: [], EXTRA_PATH: "C:/priv/ffmpeg/bin",
    FFMPEG_DIR: "C:/priv/ffmpeg/bin",
    FFMPEG_STRICT: true
  },
  estado: { dados: function () { return {}; }, patch: function () {} }
};
const window = {
  VIBE: VIBE, cep_node: { require: function () { return cp; } },
  addEventListener: function () {}, confirm: function () { return true; }
};
window.window = window;
const contexto = {
  window: window, process: { env: envInicial },
  Promise: Promise, setTimeout: setTimeout, clearTimeout: clearTimeout, console: console
};
vm.createContext(contexto);
vm.runInContext(codigo, contexto, { filename: process.argv[1] });
if (caminho === "corrente") {
  VIBE.ponte.corrente.listarOrigem("E:/fixture").catch(function () {});
} else {
  VIBE.ponte.rodarPython("/brain/x.py", [], function () {}, {}).catch(function () {});
}
setTimeout(function () {
  const env = (captured && captured.opts && captured.opts.env) || {};
  process.stdout.write(JSON.stringify({
    exe: captured && captured.exe,
    pathEnv: env.Path || env.PATH || "",
    pythonPath: env.PYTHONPATH || "",
    ffmpegStrict: env.DECUPA_FFMPEG_STRICT || "",
    ffmpeg: env.DECUPA_FFMPEG || "",
    ffprobe: env.DECUPA_FFPROBE || "",
    cwd: captured && captured.opts && captured.opts.cwd,
    windowsHide: !!(captured && captured.opts && captured.opts.windowsHide),
    detached: !!(captured && captured.opts && captured.opts.detached)
  }));
}, 60);
"""


def _rodar(harness, alvo, *extra):
    proc = subprocess.run(
        ["node", "-e", harness, str(alvo), *extra],
        cwd=RAIZ, check=True, capture_output=True, text=True, timeout=20,
    )
    # ultima linha nao vazia: config.js/ponte.js reais podem logar ao carregar
    # (ex.: limpeza de abertura) e a carga util do harness vem sempre por ultimo
    linhas = [l for l in proc.stdout.splitlines() if l.strip()]
    return json.loads(linhas[-1])


def test_config_usa_python_privado_quando_presente():
    cfg_json = json.dumps({
        "projectRoot": "C:/Users/amigo/AppData/Local/VIBE EDITING",
        "pythonPath": "C:/Users/amigo/AppData/Local/DECUPA.AI/runtime/python.exe",
        "ffmpegDir": "C:/Users/amigo/AppData/Local/DECUPA.AI/runtime/ffmpeg",
    })
    cfg = _rodar(CONFIG_HARNESS, CONFIG_JS, cfg_json, "win32")
    assert cfg["PY_MAIN"] == "C:/Users/amigo/AppData/Local/DECUPA.AI/runtime/python.exe"
    assert cfg["PY_MAIN_ARGS"] == []
    assert "C:/Users/amigo/AppData/Local/DECUPA.AI/runtime/ffmpeg" in cfg["EXTRA_PATH"]
    assert cfg["FFMPEG_DIR"] == "C:/Users/amigo/AppData/Local/DECUPA.AI/runtime/ffmpeg"
    assert cfg["FFMPEG_STRICT"] is True


def test_config_mac_usa_python_privado_sem_depender_de_localappdata():
    python = "/Users/colega/Library/Application Support/DECUPA.VIDEO/current/.venv/bin/python"
    cfg_json = json.dumps({
        "projectRoot": "/Users/colega/Library/Application Support/DECUPA.VIDEO/current",
        "pythonPath": python,
    })

    cfg = _rodar(CONFIG_HARNESS, CONFIG_JS, cfg_json, "darwin")

    assert cfg["PY_MAIN"] == python
    assert cfg["PY_MAIN_ARGS"] == []
    assert "LOCALAPPDATA" not in cfg["PY_MAIN"]


def test_contrato_da_narrativa_mantem_bin_python3_no_mac_sem_base_windows():
    contrato = json.loads(
        (RAIZ / "brain" / "narrativa" / "runtime-paths.json").read_text(
            encoding="utf-8-sig"
        )
    )
    mac = contrato["platforms"]["darwin"]

    assert any(item["relative"].endswith("bin/python3") for item in mac)
    assert all(item.get("base") != "localappdata" for item in mac)


def test_config_cai_no_launcher_antigo_sem_pythonpath():
    cfg_json = json.dumps({"projectRoot": "C:/Users/amigo/AppData/Local/VIBE EDITING"})
    cfg = _rodar(CONFIG_HARNESS, CONFIG_JS, cfg_json, "win32")
    assert cfg["PY_MAIN"] == "py"
    assert cfg["PY_MAIN_ARGS"] == ["-3.12"]
    assert cfg["EXTRA_PATH"] == ""
    assert cfg["FFMPEG_STRICT"] is False


def test_ponte_injeta_ffmpeg_privado_na_frente_do_path_no_windows():
    r = _rodar(PONTE_HARNESS, PONTE_JS)
    assert r["exe"] == "C:/priv/python.exe"
    assert r["pathEnv"].startswith("C:/priv/ffmpeg/bin;")
    assert "C:/windows/system32" in r["pathEnv"]
    assert r["ffmpegStrict"] == "1"
    assert r["ffmpeg"] == "C:/priv/ffmpeg/bin/ffmpeg.exe"
    assert r["ffprobe"] == "C:/priv/ffmpeg/bin/ffprobe.exe"
    assert r["windowsHide"] is True
    assert not r["detached"]


def test_ponte_corrente_injeta_par_ffmpeg_privado_no_windows():
    r = _rodar(
        PONTE_HARNESS,
        PONTE_JS,
        "win32",
        json.dumps({"Path": "C:/windows/system32"}),
        "corrente",
    )

    assert r["ffmpegStrict"] == "1"
    assert r["ffmpeg"] == "C:/priv/ffmpeg/bin/ffmpeg.exe"
    assert r["ffprobe"] == "C:/priv/ffmpeg/bin/ffprobe.exe"


def test_ponte_inicia_todo_python_na_raiz_e_expoe_o_pacote_brain():
    r = _rodar(PONTE_HARNESS, PONTE_JS)

    assert r["cwd"] == "C:/repo"
    assert r["pythonPath"].split(";")[0] == "C:/repo"


def test_ponte_no_mac_sempre_publica_pythonpath_com_caixa_correta():
    r = _rodar(
        PONTE_HARNESS,
        PONTE_JS,
        "darwin",
        json.dumps({"PATH": "/usr/bin", "pythonpath": "/incorreto"}),
    )

    assert r["cwd"] == "C:/repo"
    assert r["pythonPath"] == "C:/repo"
    assert r["detached"] is True
