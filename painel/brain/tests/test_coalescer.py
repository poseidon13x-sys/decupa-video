"""Testes do coalescedor de decupagem — em `flow` SINTÉTICO (sem Farneback), pra
validar o MECANISMO de fronteira de take de forma determinística.

fps=24, step=2 -> sample_fps=12. Usa um preset FIXO de teste (valores escolhidos
pra exercitar cada mecanismo), DESACOPLADO do preset "bruto" de produção — assim a
calibração do bruto no material real não quebra estes testes de mecanismo.
"""
from brain.of.coalescer import montar_takes
from brain.of.verdict import julgar

SHOTS = [(0.0, 1000.0)]


def _region(mag, par):
    """9+ células com desvio-padrão == par (metade em mag+par, metade em mag-par)."""
    return [mag + par, mag - par] * 4


def _val(x, i):
    return x[i] if isinstance(x, (list, tuple)) else x


def flow_from(segments):
    """segments: lista de (count, mag, h, v, par); h/v/mag podem ser escalar ou lista."""
    frames, idx = [], 0
    for (count, mag, h, v, par) in segments:
        for j in range(count):
            m = float(_val(mag, j))
            frames.append({
                "frame_index": idx,
                "magnitude": m,
                "mean_h": float(_val(h, j)),
                "mean_v": float(_val(v, j)),
                "divergence": 0.0,
                "region_magnitudes": _region(m, float(_val(par, j))),
                "blur": 300.0,
            })
            idx += 2
    return {"fps": 24.0, "frames": frames}


def _bruto():
    """Preset FIXO de teste (não é o de produção) — valores calibrados pra os
    fixtures sintéticos: static 1.0, pause_min 0.35 (pause_frames=4), reversal_dip
    0.5, parallax_lock 0.30, smoothing 3, min_take 1.2."""
    return {
        "static_threshold": 1.0, "pan_min_ratio": 1.6, "tilt_min_ratio": 1.6,
        "dolly_divergence_threshold": 0.45, "travelling_parallax_threshold": 0.30,
        "blur_threshold": 50.0, "smoothing_window": 3, "min_segment": 1.0,
        "pause_min": 0.35, "reversal_dip": 0.5, "parallax_lock": 0.30, "min_take": 1.2,
    }


def test_gesto_continuo_multitipo_vira_um_take():
    # pan (h) que vira tilt (v) SEM parar -> um gesto contínuo = 1 take
    flow = flow_from([(15, 3, 3, 0, 0.05), (15, 3, 0, 3, 0.05)])
    takes = montar_takes(flow, SHOTS, _bruto())
    assert len(takes) == 1


def test_pausa_real_separa_em_dois_takes_aparados():
    # movimento, PAUSA estática sustentada (8 frames > pause_frames 4), movimento
    flow = flow_from([(12, 3, 3, 0, 0.05), (8, 0, 0, 0, 0.05), (12, 3, 3, 0, 0.05)])
    takes = montar_takes(flow, SHOTS, _bruto())
    assert len(takes) == 2
    # o estático foi aparado: há um buraco entre o fim do 1º e o início do 2º
    assert takes[0]["out"] < takes[1]["in"]
    assert takes[0]["in"] == 0.0


def test_orbita_gimbal_nao_e_cortada_trava_de_parallax():
    # h inverte (+3 -> -3) com um VALE de magnitude no pivô, MAS parallax alto (0.5)
    # => é órbita/gimbal, um take só (trava de parallax)
    flow = flow_from([
        (12, 3, 3, 0, 0.5),
        (4, 1.2, [1.2, 0.4, -0.4, -1.2], 0, 0.5),
        (12, 3, -3, 0, 0.5),
    ])
    takes = montar_takes(flow, SHOTS, _bruto())
    assert len(takes) == 1
    assert takes[0]["motion_type"] == "orbital"


def test_inversao_com_vale_e_parallax_baixo_corta_em_dois():
    # mesma inversão-com-vale, mas parallax BAIXO (0.05) => desaceleração real = 2 takes
    flow = flow_from([
        (12, 3, 3, 0, 0.05),
        (4, 1.2, [1.2, 0.4, -0.4, -1.2], 0, 0.05),
        (12, 3, -3, 0, 0.05),
    ])
    takes = montar_takes(flow, SHOTS, _bruto())
    assert len(takes) == 2


def test_blip_curto_e_reprovado_por_min_take():
    # take curtíssimo (~0.25s) sobrevive ao coalescer mas cai no veredito (min_take 1.2)
    flow = flow_from([(3, 3, 3, 0, 0.05)])
    takes = montar_takes(flow, SHOTS, _bruto())
    assert len(takes) == 1
    dur = takes[0]["out"] - takes[0]["in"]
    assert dur < 1.0
    v = julgar(takes[0], _bruto(), blur=None)
    assert v["veredito"] == "ruim" and v["motivo"] == "curto"


def test_trim_coerencia_apara_lead_in():
    # entrada = tilt (v) "achando o take"; corpo = pan (h). O trim de coerência
    # apara o tilt inicial (eixo/direção diferente do gesto dominante).
    flow = flow_from([(6, 3, 0, 3, 0.05), (20, 3, 3, 0, 0.05)])
    p = _bruto(); p["coerencia_seg"] = 0.4
    takes = montar_takes(flow, SHOTS, p)
    assert len(takes) == 1
    assert takes[0]["in"] > 0.2          # aparou o lead-in (~0.5s)
    # sem o trim (coerencia_seg ausente) o take começa em 0
    assert montar_takes(flow, SHOTS, _bruto())[0]["in"] == 0.0


def test_corte_de_camera_separa_takes():
    # dois shots (corte em ~1.0s): mesmo movimento contínuo vira 2 takes (1 por shot)
    flow = flow_from([(24, 3, 3, 0, 0.05)])   # 24 frames @ step2 => 0..46 -> ~2s
    shots = [(0.0, 1.0), (1.0, 1000.0)]
    takes = montar_takes(flow, shots, _bruto())
    assert len(takes) == 2
