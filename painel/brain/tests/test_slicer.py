from brain.of.slicer import fatiar
from brain.of.presets import load_preset


def test_descarta_segmento_curto_demais():
    preset = load_preset("documentario")  # min_segment=2.0
    segs = [{"in": 0.0, "out": 0.5, "motion_type": "pan_right", "confidence": 0.9}]
    assert fatiar(segs, preset) == []


def test_quebra_segmento_longo_no_max():
    preset = load_preset("musical")  # max_segment=2.0
    segs = [{"in": 0.0, "out": 6.0, "motion_type": "travelling", "confidence": 0.9}]
    out = fatiar(segs, preset)
    assert all((s["out"] - s["in"]) <= preset["max_segment"] + 1e-6 for s in out)
    assert len(out) >= 3


def test_descarta_static_e_confidence_baixa():
    preset = load_preset("musical")
    segs = [
        {"in": 0.0, "out": 3.0, "motion_type": "static", "confidence": 0.9},
        {"in": 0.0, "out": 3.0, "motion_type": "pan_right", "confidence": 0.2},
    ]
    assert fatiar(segs, preset) == []
