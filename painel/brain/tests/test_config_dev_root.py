"""O painel local deve usar o checkout aberto, nunca um caminho antigo fixo."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
CONFIG_JS = RAIZ / "extension-vibe" / "js" / "v4" / "config.js"

HARNESS = r"""
const fs = require("fs");
const vm = require("vm");
const code = fs.readFileSync(process.argv[1], "utf8");
const href = process.argv[2];
const window = { location: { href: href } };
window.window = window;
const context = {
  window: window,
  navigator: { platform: "Win32" },
  decodeURIComponent: decodeURIComponent,
  console: console
};
vm.createContext(context);
vm.runInContext(code, context, { filename: process.argv[1] });
process.stdout.write(JSON.stringify(window.VIBE.config));
"""


def test_dev_resolve_raiz_pelo_index_aberto_com_espacos():
    proc = subprocess.run(
        [
            "node",
            "-e",
            HARNESS,
            str(CONFIG_JS),
            "file:///J:/DECUPA%20AI%20RELEASE/extension-vibe/index4.html",
        ],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
    )

    config = json.loads(proc.stdout)
    assert config["PROJECT"] == "J:/DECUPA AI RELEASE"
    assert config["source"] == "document.location"
    assert "decupar-plugin" not in json.dumps(config)
