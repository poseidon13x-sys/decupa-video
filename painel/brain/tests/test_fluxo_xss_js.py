"""Regressões XSS na Preparação: dados vindos do projeto nunca viram HTML."""

from __future__ import annotations

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FLUXO = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"


def _trecho(start: str, end: str) -> str:
    source = FLUXO.read_text(encoding="utf-8")
    return source[source.index(start) : source.index(end, source.index(start))]


def test_bins_e_resumo_do_projeto_nao_interpolam_dados_em_inner_html() -> None:
    resumo = _trecho("function renderResumoProjeto", "function wsteps")
    bins = _trecho("function binPicker", "function wizPasso1")

    assert "; d.innerHTML" not in resumo
    assert "row.innerHTML" not in bins
    assert ".textContent" in resumo
    assert ".textContent" in bins

    checked = subprocess.run(
        ["node", "--check", str(FLUXO)], capture_output=True, text=True, timeout=20
    )
    assert checked.returncode == 0, checked.stderr
