"""Contrato visual mínimo da marca no painel comercial."""

import hashlib
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
CSS = ROOT / "extension-vibe" / "css" / "v4.css"
FONT = ROOT / "extension-vibe" / "assets" / "fonts" / "Archivo[wdth,wght].ttf"
LICENSE = ROOT / "extension-vibe" / "assets" / "fonts" / "OFL-Archivo.txt"


def test_logo_usa_archivo_expanded_bold_sem_redesenhar_o_painel():
    css = CSS.read_text(encoding="utf-8")

    assert '@font-face' in css
    assert 'font-family: "Archivo DECUPA"' in css
    assert 'url("../assets/fonts/Archivo[wdth,wght].ttf")' in css
    assert '.logo {' in css
    assert 'font-family: "Archivo DECUPA", sans-serif' in css
    assert 'font-weight: 700' in css
    assert 'font-stretch: 125%' in css
    assert 'font-variation-settings: "wdth" 125, "wght" 700' in css


def test_fonte_oficial_e_licenca_entram_juntas_no_produto():
    assert FONT.is_file()
    assert hashlib.sha256(FONT.read_bytes()).hexdigest().upper() == (
        "0E094A7D3C7C4C25CF1310C4B30014F1DAE9332220B1C2C88F4FA996F0B05053"
    )
    licenca = LICENSE.read_text(encoding="utf-8")
    assert "Copyright 2020 The Archivo Project Authors" in licenca
    assert "SIL OPEN FONT LICENSE Version 1.1" in licenca
