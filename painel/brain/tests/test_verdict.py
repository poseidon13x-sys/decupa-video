import pytest
from brain.of.verdict import julgar
from brain.of.presets import load_preset

P = load_preset("musical")


def test_movimento_intencional_em_foco_eh_bom():
    s = {"motion_type": "pan_right", "confidence": 0.8, "in": 0.0, "out": 2.0}
    assert julgar(s, P, blur=120.0)["veredito"] == "bom"


def test_static_eh_ruim():
    s = {"motion_type": "static", "confidence": 0.9, "in": 0.0, "out": 2.0}
    v = julgar(s, P, blur=120.0)
    assert v["veredito"] == "ruim" and v["motivo"] == "static"


def test_borrado_eh_ruim():
    s = {"motion_type": "pan_right", "confidence": 0.8, "in": 0.0, "out": 2.0}
    v = julgar(s, P, blur=10.0)
    assert v["veredito"] == "ruim" and v["motivo"] == "blur"


def test_confidence_baixa_eh_ruim():
    s = {"motion_type": "pan_right", "confidence": 0.3, "in": 0.0, "out": 2.0}
    v = julgar(s, P, blur=120.0)
    assert v["veredito"] == "ruim" and v["motivo"] == "confidence baixa"
