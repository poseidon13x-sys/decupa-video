# -*- coding: utf-8 -*-
"""R2-08: cobertura e grade se reconciliam pelo footage real, em segundos."""

import copy
import random

import pytest

from brain.editar import diretor as D
from brain.editar import montador as M


FPS = 30.0


def _camada(duracao=2.0, inicio=0.0, markers=None):
    camada = {
        "id": "cobertura",
        "primeiraBatida": inicio,
        "duracaoModo": "digitada",
        "duracaoValor": duracao,
        "musica": {"dur_s": duracao},
    }
    if markers is not None:
        camada.update({"tipoGrade": "markers", "cutTimes": list(markers)})
    return camada


def _take(nome, duracao, tier=0):
    return {
        "orig": f"F:/{nome}.mov",
        "src": f"{nome}.mov",
        "nome": nome,
        "in": 0.0,
        "out": duracao,
        "tier": tier,
        "score": 0.8,
    }


def _clip(take, inicio_f, duracao_f, in_f=0):
    return {
        "orig": take["orig"],
        "in": in_f / FPS,
        "out": (in_f + duracao_f) / FPS,
        "start": inicio_f / FPS,
        "end": (inicio_f + duracao_f) / FPS,
        "dur_timeline_s": duracao_f / FPS,
        "_start_f": inicio_f,
        "_dur_f": duracao_f,
        "track": 0,
        "audio": "nenhum",
    }


def _perfil(**extra):
    perfil = M.carregar_perfil({})
    perfil.update(extra)
    return perfil


def test_lacuna_de_dez_frames_fecha_por_repeticao_consentida():
    take = _take("A", 50 / FPS)
    camada = _camada()
    inicial = [_clip(take, 0, 50)]

    cobertura = D.completar_cobertura_segura(
        inicial, [camada], [take],
        _perfil(permitir_repeticao=True), FPS,
    )

    assert cobertura["adicionados"] == 1
    assert [c["orig"] for c in cobertura["clips"]].count(take["orig"]) == 2
    assert D._faltas_de_cobertura(cobertura["clips"], [camada], FPS)[0] == []
    assert D.validar_cobertura_total(cobertura["clips"], [camada], FPS)["ok"]
    repetido = max(cobertura["clips"], key=lambda c: c["start"])
    assert 0.0 <= repetido["in"] < repetido["out"] <= take["out"]


def test_grade_automatica_fecha_dez_frames_que_o_casamento_deixou():
    take = _take("A", 50 / FPS)
    camada = _camada()
    perfil = _perfil(permitir_repeticao=True)
    slots = [{"t": 0.0, "dur_s": 2.0, "secao": "drop", "burst": False}]
    brutos, cursor_f = M.atribuir_takes(
        slots, [take], perfil, random.Random(7), FPS,
        t_ref=0.0, cursor_frame=0, estado={},
    )
    timeline = D.clips_para_timeline([brutos], [camada], {}, FPS)

    assert cursor_f == 60
    assert brutos[0]["end_f"] == 50
    cobertura = D.completar_cobertura_segura(
        timeline, [camada], [take], perfil, FPS,
    )

    assert D._faltas_de_cobertura(cobertura["clips"], [camada], FPS)[0] == []
    assert D.validar_cobertura_total(cobertura["clips"], [camada], FPS)["ok"]


def test_sem_consentimento_material_insuficiente_continua_recusado_com_lacuna_clara():
    take = _take("A", 50 / FPS)
    camada = _camada()
    cobertura = D.completar_cobertura_segura(
        [_clip(take, 0, 50)], [camada], [take],
        _perfil(permitir_repeticao=False), FPS,
    )

    with pytest.raises(D.CoberturaIncompleta, match=r"faltam 0,33 s"):
        D.validar_cobertura_total(cobertura["clips"], [camada], FPS)


def test_reserva_inedita_e_esgotada_antes_de_alongar_o_usado():
    usado = _take("ouro", 2.0, tier=0)
    reserva = _take("duvida", 0.5, tier=2)
    camada = _camada(duracao=1.5)
    inicial = [_clip(usado, 0, 30)]

    cobertura = D.completar_cobertura_segura(
        inicial, [camada], [usado, reserva],
        _perfil(permitir_repeticao=False, alongar_max=1.6), FPS,
    )

    assert cobertura["adicionados"] == 1
    assert cobertura["clips"][0] == inicial[0]
    assert cobertura["clips"][1]["orig"] == reserva["orig"]
    assert D._faltas_de_cobertura(cobertura["clips"], [camada], FPS)[0] == []


def test_depois_da_reserva_alonga_dentro_do_limite_existente():
    usado = _take("ouro", 1.5)
    camada = _camada(duracao=1.5)

    cobertura = D.completar_cobertura_segura(
        [_clip(usado, 0, 30)], [camada], [usado],
        _perfil(permitir_repeticao=False, alongar_max=1.6), FPS,
    )

    assert cobertura["adicionados"] == 0
    assert cobertura["clips"][0]["end"] == pytest.approx(1.5)
    assert cobertura["clips"][0]["out"] == pytest.approx(1.5)
    assert D._faltas_de_cobertura(cobertura["clips"], [camada], FPS)[0] == []


def test_montador_mantem_fronteiras_dos_markers_quando_take_e_curto():
    markers = [10.0, 11.5, 12.0]
    camada = _camada(duracao=2.0, inicio=10.0, markers=markers)
    take = _take("curto", 1.4)
    perfil = _perfil(permitir_repeticao=True)
    slots, fundidos = M.planejar_slots_cortes(markers, camada, t_ref=markers[0])

    brutos, _ = M.atribuir_takes(
        slots, [take], perfil, random.Random(7), FPS,
        t_ref=0.0, cursor_frame=0, estado={},
    )

    assert fundidos == 0
    assert brutos[1]["start_f"] == int(round((markers[1] - markers[0]) * FPS))


def test_markers_fecha_por_repeticao_sem_criar_corte_fora_dos_markers():
    markers = [10.0, 11.5, 12.0]
    camada = _camada(duracao=2.0, inicio=10.0, markers=markers)
    curto = _take("curto", 1.4)
    longo_ja_usado = _take("longo", 1.5)
    timeline = [
        _clip(curto, 300, 42),
        _clip(longo_ja_usado, 345, 15),
    ]
    perfil = _perfil(permitir_repeticao=True)

    cobertura = D.completar_cobertura_segura(
        timeline, [camada], [curto, longo_ja_usado], perfil, FPS,
    )

    assert camada["cutTimes"] == markers
    assert D._faltas_de_cobertura(cobertura["clips"], [camada], FPS)[0] == []
    assert D.validar_cobertura_total(cobertura["clips"], [camada], FPS)["ok"]
    cortes = {int(round(c["start"] * FPS)) for c in cobertura["clips"]}
    assert cortes == {int(round(t * FPS)) for t in markers[:-1]}
    repetidos = [c for c in cobertura["clips"]
                 if c["orig"] == longo_ja_usado["orig"]]
    assert len(repetidos) == 2
    assert len(cobertura["clips"]) == len(markers) - 1


def test_caso_ja_coberto_fica_identico_e_receita_medida_nao_e_mutada():
    take = _take("inteiro", 2.0)
    camada = _camada()
    inicial = [_clip(take, 0, 60)]
    perfil = _perfil(cortes_por_min=47.0, permitir_repeticao=True)
    antes = copy.deepcopy((inicial, [take], perfil))

    cobertura = D.completar_cobertura_segura(
        inicial, [camada], [take], perfil, FPS,
    )

    assert cobertura == {"clips": inicial, "adicionados": 0}
    assert (inicial, [take], perfil) == antes
    assert perfil["cortes_por_min"] == 47.0
    assert take["score"] == 0.8 and take["tier"] == 0


def test_cobertura_de_musica_recortada_nao_reabre_janela_negativa():
    camada = _camada()
    camada["clipeMusicaStartSeq"] = 0.0
    camada["musica"].update({
        "sourceIn": 66.0, "sourceOut": 68.0,
        "offset_timeline": -66.0, "fim_timeline": 2.0,
    })
    take = _take("inteiro", 2.0)
    inicial = [_clip(take, 0, 60)]

    assert D._faltas_de_cobertura(inicial, [camada], FPS)[0] == []
    cobertura = D.completar_cobertura_segura(
        inicial, [camada], [take], _perfil(permitir_repeticao=True), FPS)

    assert cobertura == {"clips": inicial, "adicionados": 0}
    assert all(c["start"] >= 0 for c in cobertura["clips"])
