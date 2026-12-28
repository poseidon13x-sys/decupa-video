from brain.of.flow import analisar_fluxo
from brain.of.motion import classificar, MOTION_TYPES
from brain.of.presets import load_preset


def test_vocab_fechado():
    assert MOTION_TYPES == ["static", "pan_left", "pan_right", "tilt_up", "tilt_down",
                            "dolly_in", "dolly_out", "travelling", "undefined"]


def test_pan_classifica_como_pan(clip_pan):
    flow = analisar_fluxo(clip_pan, flow_scale=480, flow_step=2)
    segs = classificar(flow, load_preset("musical"))
    tipos = {s["motion_type"] for s in segs}
    assert tipos & {"pan_left", "pan_right"}


def test_static_classifica_como_static(clip_static):
    flow = analisar_fluxo(clip_static, flow_scale=480, flow_step=2)
    segs = classificar(flow, load_preset("musical"))
    assert all(s["motion_type"] in ("static", "undefined") for s in segs)
