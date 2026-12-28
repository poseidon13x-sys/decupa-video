"""F9: o diagnóstico de proxy identifica a cópia exata do item e da bin."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
JSX = ROOT / "jsx" / "_debug_proxy.jsx"
FLUXO = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"


def test_diagnostico_normaliza_caminho_e_grava_identidades_nativas():
    jsx = JSX.read_text(encoding="utf-8")
    assert "_dbgNorm(ppV) === _dbgNorm(media)" in jsx
    assert "itemNodeId" in jsx
    assert "nodeId" in jsx
    assert "binNodeId" in jsx
    assert "String(ch.nodeId" in jsx
    assert "String(b.nodeId" in jsx


def test_tela_exibe_item_e_bin_para_distinguir_copias_iguais():
    js = FLUXO.read_text(encoding="utf-8")
    trecho = js[js.index('var diag = ui.botao("Por que aparece sem proxy?') :]
    assert '" · item " + (it.itemNodeId || it.nodeId || "?")' in trecho
    assert '" · bin " + (it.binNodeId || "?")' in trecho
    assert '(d.binNodeId || "?")' in trecho
    subprocess.run(
        ["node", "--check", str(FLUXO)], cwd=ROOT,
        check=True, capture_output=True, text=True,
    )
