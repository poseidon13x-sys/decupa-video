from brain.of.presets import load_preset, PRESET_KEYS


def test_presets_existem():
    # 5 de edição + o "bruto" (decupagem)
    assert set(PRESET_KEYS) == {"musical", "documentario", "tutorial", "entrevista", "vlog", "bruto"}


def test_bruto_tem_campos_do_coalescer():
    p = load_preset("bruto")
    assert p["modo"] == "decupagem"
    for campo in ["pause_min", "reversal_dip", "parallax_lock", "min_take"]:
        assert campo in p, f"faltou {campo}"


def test_musical_tem_todos_os_campos():
    p = load_preset("musical")
    for campo in ["static_threshold", "pan_min_ratio", "tilt_min_ratio",
                  "dolly_divergence_threshold", "travelling_parallax_threshold",
                  "blur_threshold", "smoothing_window", "hysteresis_frames",
                  "merge_gap_max", "min_segment", "target_segment", "max_segment"]:
        assert campo in p, f"faltou {campo}"
    assert p["static_threshold"] == 1.2


def test_variante_evento_aplica_delta():
    base = load_preset("musical")
    show = load_preset("musical", variante="show")
    assert set(show.keys()) == set(base.keys())
    assert show["static_threshold"] == 1.3
    assert show["max_segment"] == 1.8


def test_preset_desconhecido_levanta():
    import pytest
    with pytest.raises(KeyError):
        load_preset("inexistente")
