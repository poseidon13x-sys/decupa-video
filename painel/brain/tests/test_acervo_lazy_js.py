# -*- coding: utf-8 -*-
"""Trazer acervo NAO importa nada no Premiere (lazy, spec 24/jul tarde §F1)."""
from pathlib import Path

PONTE = (Path(__file__).resolve().parents[2] / "extension-vibe" / "js" / "v4" / "ponte.js").read_text(encoding="utf-8")

def test_trazer_e_lazy_por_padrao():
    corpo = PONTE.split("function importarAcervo")[1].split("\n  function ")[0]
    # o import do XMEML so roda quando materializar for pedido explicitamente
    assert "materializar" in corpo, "importarAcervo precisa do modo materializar opcional"
    assert "importarXml" in corpo  # o caminho antigo continua existindo p/ decupagem propria

def test_chamadores_de_trazer_nao_materializam():
    takes = (Path(__file__).resolve().parents[2] / "extension-vibe" / "js" / "v4" / "takes.js").read_text(encoding="utf-8")
    ajustes = (Path(__file__).resolve().parents[2] / "extension-vibe" / "js" / "v4" / "ajustes.js").read_text(encoding="utf-8")
    assert "importarAcervo(" in takes and "materializar" not in takes.split("importarAcervo(")[1][:120]
    assert "importarAcervo(" not in ajustes
    assert 'VIBE.nav.irAba("takes")' in ajustes
