# -*- coding: utf-8 -*-
"""F11: contrato editorial da cobertura sobre fala já montada."""
from __future__ import annotations

from copy import deepcopy

import pytest

from brain.editar import fala_camada


def _camada(alvo_status="ready"):
    return {
        "mode": "existingTimeline",
        "status": alvo_status,
        "sequenceId": "seq-A",
        "fps": 25,
        "cuts": [
            {"id": "c1", "timelineStart": 10.0, "timelineEnd": 14.0,
             "videoTrack": 1, "audioTrack": 0},
            {"id": "c2", "timelineStart": 14.0, "timelineEnd": 18.0,
             "videoTrack": 1, "audioTrack": 0},
            {"id": "c3", "timelineStart": 18.0, "timelineEnd": 22.0,
             "videoTrack": 2, "audioTrack": 0},
        ],
        "seams": [
            {"id": "s1", "at": 14.0, "required": True},
            {"id": "s2", "at": 18.0, "required": True},
        ],
        "transcript": {"text": "fala pronta", "segments": []},
    }


def _receita():
    clips = []
    for indice, inicio in enumerate(range(10, 22, 2)):
        clips.append({
            "orig": "B%02d.mov" % indice,
            "in": 30.0, "out": 32.0,
            "start": float(inicio), "end": float(inicio + 2),
            "dur_timeline_s": 2.0, "track": 0, "audio": "nenhum",
        })
    return clips


def _duracao(intervalos):
    return sum(fim - inicio for inicio, fim in intervalos)


def test_emendas_sao_obrigatorias_e_pessoa_so_aparece_sem_jump_cut():
    camada = _camada()
    receita = _receita()
    camada_antes, receita_antes = deepcopy(camada), deepcopy(receita)

    plano = fala_camada.planejar_fala_existente(
        receita, camada, beat=1.0, perfil={"alvo_expor_fala": 0.45})

    assert plano["applicationMode"] == "speechOverlay"
    assert plano["sequenceId"] == "seq-A"
    assert plano["targetVideoTrack"] == 3
    assert plano["clips"]
    assert all(c["audio"] == "nenhum" and c["track"] == 3
               for c in plano["clips"])
    for emenda in (14.0, 18.0):
        assert any(inicio <= emenda <= fim
                   for inicio, fim in plano["zonas_cobertura"]), (
            "toda emenda manual precisa ficar escondida por B-roll")
        assert not any(inicio < emenda < fim
                       for inicio, fim in plano["zonas_expostas"]), (
            "a pessoa nunca pode ficar visível no frame do jump cut")
    assert camada == camada_antes
    assert receita == receita_antes


def test_exposicao_segue_receita_em_vez_de_trinta_por_cento_fixo():
    camada = _camada()
    mais_pessoa = fala_camada.planejar_fala_existente(
        _receita(), camada, beat=1.0,
        perfil={"alvo_expor_fala": 0.55})
    menos_pessoa = fala_camada.planejar_fala_existente(
        _receita(), camada, beat=1.0,
        perfil={"alvo_expor_fala": 0.20})

    assert mais_pessoa["alvo_expor_fala"] == 0.55
    assert menos_pessoa["alvo_expor_fala"] == 0.20
    assert _duracao(mais_pessoa["zonas_cobertura"]) < \
        _duracao(menos_pessoa["zonas_cobertura"])
    assert mais_pessoa["exposicao_real"] > menos_pessoa["exposicao_real"]


def test_recorta_o_broll_da_receita_sem_inventar_fonte_ou_deixar_buraco():
    plano = fala_camada.planejar_fala_existente(
        _receita(), _camada(), beat=1.0,
        perfil={"alvo_expor_fala": 0.45})

    for inicio, fim in plano["zonas_cobertura"]:
        cursor = inicio
        clips = sorted((c for c in plano["clips"]
                        if c["end"] > inicio and c["start"] < fim),
                       key=lambda c: c["start"])
        for clip in clips:
            assert clip["start"] >= inicio - 1e-6
            assert clip["end"] <= fim + 1e-6
            assert clip["out"] - clip["in"] == pytest.approx(
                clip["end"] - clip["start"])
            assert clip["in"] >= 30.0 and clip["out"] <= 32.0
            assert clip["start"] <= cursor + 1 / 25
            cursor = max(cursor, clip["end"])
        assert cursor >= fim - 1 / 25


def test_recusa_camada_nao_pronta_ou_receita_sem_imagem_suficiente():
    with pytest.raises(ValueError, match="transcrita"):
        fala_camada.planejar_fala_existente(
            _receita(), _camada("captured"), beat=1.0)

    receita_curta = _receita()[:1]
    with pytest.raises(ValueError, match="não cobre"):
        fala_camada.planejar_fala_existente(
            receita_curta, _camada(), beat=1.0,
            perfil={"alvo_expor_fala": 0.20})
