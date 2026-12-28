import json
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
AJUSTES_JS = RAIZ / "extension-vibe" / "js" / "v4" / "ajustes.js"
PORTAS_JS = RAIZ / "extension-vibe" / "js" / "v4" / "portas.js"
NAV_JS = RAIZ / "extension-vibe" / "js" / "v4" / "nav.js"
ENQUADRAR_JSX = RAIZ / "jsx" / "enquadrar.jsx"


def test_ajustes_remove_spikes_e_mantem_proxy_legado_fora_da_interface_normal():
    codigo = AJUSTES_JS.read_text(encoding="utf-8")
    inicio_gate = codigo.index("if (ctx.mostrarLegado === true)")
    proxy = codigo.index("PROXIES (AME nativo)", inicio_gate)
    fim_gate = codigo.index("// ---- ORDEM NA TIMELINE", proxy)

    assert inicio_gate < proxy < fim_gate
    assert "SPIKE F4" not in codigo
    assert "SPIKE ENCODER" not in codigo
    assert "spikeLivre" not in codigo
    assert "spikeEncoder" not in codigo
    nav = NAV_JS.read_text(encoding="utf-8")
    assert 'localStorage.getItem("vibe.dev.mostrarLegado")' not in nav
    assert "mostrarLegado: true" not in nav


def test_enquadrar_tem_fallback_portatil_e_escolha_persistida():
    portas = PORTAS_JS.read_text(encoding="utf-8")
    ajustes = AJUSTES_JS.read_text(encoding="utf-8")

    assert 'm.enquadrar.filedefs' in portas
    assert 'ponte().salvarMemoria({ enquadrar: { filedefs: escolhido } })' in ajustes
    assert 'ponte().salvarMemoria({ enquadrar: { filedefs: "" } })' in ajustes


def test_enquadrar_sem_cache_configurado_nao_abre_caminho_local():
    harness = r"""
const fs = require("fs");
const vm = require("vm");
const codigo = fs.readFileSync(process.argv[1], "utf8")
  .replace(/^#target[^\n]*\n/m, "");
let abriu = 0;
const ctx = {
  $: {global: {}},
  File: function () { abriu++; throw new Error("nao deveria abrir arquivo"); }
};
vm.createContext(ctx);
vm.runInContext(codigo, ctx, {filename: process.argv[1]});
process.stdout.write(JSON.stringify({cache: ctx._eqCache(), abriu: abriu, path: ctx.EQ_CACHE_PATH}));
"""
    proc = subprocess.run(
        ["node", "-e", harness, str(ENQUADRAR_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    resultado = json.loads(proc.stdout)

    assert resultado == {"cache": None, "abriu": 0, "path": ""}
    codigo = ENQUADRAR_JSX.read_text(encoding="utf-8")
    assert "C:/Users/editor/Documents/cliente video editor" not in codigo
