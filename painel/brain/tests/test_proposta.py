"""Testes do propositor de janelas deslizantes."""
from brain.of.proposta import janelas_deslizantes, nms


def test_candidato_longo_vira_varias_janelas():
    # candidato de 10s, durs (3,4,6) stride 1.5 -> varias janelas sobrepostas
    js = janelas_deslizantes([(0.0, 10.0)], durs=(3, 4, 6), stride=1.5)
    assert len(js) > 5
    assert all(0.0 <= a < b <= 10.0 for a, b in js)
    # tem janela de cada duracao presente
    durs_emit = {round(b - a, 1) for a, b in js}
    assert {3.0, 4.0, 6.0} <= durs_emit


def test_candidato_curto_mantido_inteiro():
    js = janelas_deslizantes([(2.0, 4.0)], durs=(3, 4, 6), stride=1.5, dur_min=1.2)
    assert (2.0, 4.0) in js


def test_candidato_curtissimo_descartado():
    # 0.8s < dur_min 1.2 -> nao entra
    js = janelas_deslizantes([(0.0, 0.8)], durs=(3, 4, 6), stride=1.5, dur_min=1.2)
    assert js == []


def test_nms_colapsa_sobrepostas_mantendo_maior_score():
    # tres janelas quase iguais + uma distante -> NMS mantem a de maior score e a distante
    ws = [(0.0, 4.0, 0.5), (0.2, 4.2, 0.9), (0.1, 4.1, 0.3), (20.0, 24.0, 0.7)]
    keep = nms(ws, iou_max=0.5)
    assert (0.2, 4.2, 0.9) in keep
    assert (20.0, 24.0, 0.7) in keep
    assert len(keep) == 2
