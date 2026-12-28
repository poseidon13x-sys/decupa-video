# -*- coding: utf-8 -*-
"""Regra editorial de drone no elenco do Diretor IA."""

from brain.editar import diretor as D


def _take(i, *, drone=False, score=1.0):
    pasta = "F:/evento/drone" if drone else "F:/evento/camera"
    nome = ("DJI_" if drone else "CAM_") + f"{i:04d}"
    return {
        "src": nome,
        "orig": f"{pasta}/{nome}.MP4",
        "in": 0.0,
        "out": 4.0,
        "score": score,
        "tier": 0,
        "cena_uid": f"cena-{nome}",
        "tema": "arquitetura_urbano" if drone else "pessoas",
        "sujeito": "vista aerea" if drone else f"pessoa {i}",
    }


def _quantos_drone(takes):
    return sum(D.subtipo_visual(t) == "drone" for t in takes)


def test_subtipo_drone_e_conservador_e_nao_confunde_todo_externo():
    assert D.subtipo_visual({"subtipo": "drone"}) == "drone"
    assert D.subtipo_visual({"orig": "F:/evento/drone/DJI_0001.MP4"}) == "drone"
    assert D.subtipo_visual({"src": "DJI_0002", "orig": "F:/evento/aereas/DJI_0002.MP4"}) == "drone"
    assert D.subtipo_visual({"local": "externo", "orig": "F:/evento/camera/P1054686.MOV"}) is None


def test_video_de_ate_90s_usa_no_maximo_dois_drones_no_elenco():
    drones = [_take(i, drone=True, score=100 - i) for i in range(6)]
    terrestres = [_take(i + 20, score=20 - i) for i in range(10)]

    elenco = D.montar_elenco(drones + terrestres, 60.0, {"cortes_por_min": 8})

    assert _quantos_drone(elenco) <= 2
    assert len(elenco) >= 8


def test_video_longo_nunca_passa_de_tres_drones_no_elenco():
    drones = [_take(i, drone=True, score=100 - i) for i in range(7)]
    terrestres = [_take(i + 20, score=20 - i) for i in range(10)]

    elenco = D.montar_elenco(drones + terrestres, 180.0, {"cortes_por_min": 2})

    assert _quantos_drone(elenco) <= 3
    assert len(elenco) >= 8
