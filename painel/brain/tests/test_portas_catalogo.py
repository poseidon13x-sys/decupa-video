"""Transições: o projeto não traz mídia; cada pessoa monta a própria biblioteca."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]
PORTAS_JS = RAIZ / "extension-vibe" / "js" / "v4" / "portas.js"
TRANSICOES = RAIZ / "transicoes"
sys.path.insert(0, str(TRANSICOES))
import montar_catalogo as M  # noqa: E402

precisa_ffmpeg = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg ausente")


def _gerar(destino: Path, *args: str) -> None:
    destino.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args, str(destino)], check=True)


def _video(destino: Path) -> None:
    _gerar(destino, "-f", "lavfi", "-i", "testsrc=s=320x180:d=0.5", "-pix_fmt", "yuv420p")


def _som(destino: Path) -> None:
    # silêncio de 0,2 s e depois um tom: o ponto forte precisa cair depois de 0,2 s
    _gerar(destino, "-f", "lavfi", "-i", "sine=f=440:d=0.3", "-af", "adelay=200")


def test_catalogo_de_transicoes_vem_da_raiz_configurada():
    codigo = PORTAS_JS.read_text(encoding="utf-8")
    assert 'cfg.PROJECT + "/transicoes/catalogo_transicoes.json"' in codigo
    assert "C:/Users/" not in codigo


def test_repositorio_nao_versiona_midia_de_transicao():
    if not (RAIZ.parent / ".git").exists() or not shutil.which("git"):
        pytest.skip("fora de um clone do Git")
    r = subprocess.run(["git", "ls-files", "painel/transicoes"], cwd=RAIZ.parent, capture_output=True, text=True)
    assert set(r.stdout.split()) == {"painel/transicoes/LEIA-ME.md", "painel/transicoes/montar_catalogo.py"}


@precisa_ffmpeg
def test_monta_catalogo_com_acento_subpasta_e_nome_repetido(tmp_path: Path):
    _video(tmp_path / "lib/overlays/luz/Clarão 1.mp4")
    _video(tmp_path / "lib/overlays/solto.mp4")
    _som(tmp_path / "lib/sfx/impacto grave.wav")
    _som(tmp_path / "lib/sfx/solto.wav")
    (tmp_path / "lib/sfx/quebrado.wav").write_bytes(b"nada")

    M.montar(tmp_path)
    cat = json.loads((tmp_path / "catalogo_transicoes.json").read_text(encoding="utf-8"))

    assert {o["id"]: o["tags"] for o in cat["overlays"]} == {"Clarão 1": ["luz"], "solto": ["abstrato"]}
    assert [s["id"] for s in cat["sfx"]] == ["impacto grave", "solto_2"]
    assert cat["sfx"][0]["categoria"] == "impacto"
    assert 0.2 <= cat["sfx"][0]["attack"] <= 0.5
    for item in [*cat["overlays"], *cat["sfx"]]:
        for campo in ("file", "thumb"):
            if campo in item:
                assert not Path(item[campo]).is_absolute() and (tmp_path / item[campo]).is_file()
        # os campos que o painel exige em validarCatalogoProprietario
        assert item["dur"] > 0 and item["licenca"] == "propria"
    assert all(o["w"] == 320 and o["h"] == 180 for o in cat["overlays"])


@precisa_ffmpeg
def test_sem_som_explica_o_que_falta_e_nao_grava(tmp_path: Path):
    _video(tmp_path / "lib/overlays/a.mp4")
    with pytest.raises(SystemExit) as e:
        M.montar(tmp_path)
    assert "1 vídeo(s) e 0 som(ns)" in str(e.value)
    assert not (tmp_path / "catalogo_transicoes.json").exists()
