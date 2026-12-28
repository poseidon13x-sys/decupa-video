# -*- coding: utf-8 -*-
"""Testes da gramática: pré-condições (com GATE físico de slow-mo) e fatiar no pico."""
from __future__ import annotations

import random

from brain.diretor_criativo import gramatica, partitura
from brain.diretor_criativo.gramatica import Take

L = gramatica.limiares_padrao()


def _take(**kw):
    base = dict(id="t", dur_s=3.0, janela_in_s=0.0)
    base.update(kw)
    return Take(**base)


def test_limiares_tem_fonte_e_calibravel():
    assert L["fonte"] and L["calibravel"] is True


def test_corte_sempre_elegivel():
    ok, _ = gramatica.elegivel("corte", _take(dur_s=0.05), L)
    assert ok


def test_slowmo_gate_fisico_fps():
    # 30fps sem opt-in -> bloqueado
    ok, motivo = gramatica.elegivel("slowmo", _take(fps_origem=30, mag_media=0.8), L)
    assert not ok and "50fps" in motivo or "Optical Flow" in motivo
    # 60fps com ação e fôlego -> ok
    ok, _ = gramatica.elegivel("slowmo", _take(fps_origem=60, mag_media=0.8, dur_s=2.0), L)
    assert ok
    # 30fps COM opt-in de Optical Flow -> liberado
    ok, _ = gramatica.elegivel("slowmo", _take(fps_origem=30, mag_media=0.8, dur_s=2.0),
                               L, aceitar_optical_flow=True)
    assert ok


def test_slowmo_fps_desconhecido_bloqueia_por_padrao():
    ok, motivo = gramatica.elegivel("slowmo", _take(fps_origem=None, mag_media=0.9), L)
    assert not ok and "desconhecido" in motivo
    ok, _ = gramatica.elegivel("slowmo", _take(fps_origem=None, mag_media=0.9, dur_s=2.0),
                               L, aceitar_optical_flow=True)
    assert ok


def test_hero_precisa_nota_e_duracao():
    assert not gramatica.elegivel("hero", _take(nota_juiz=0.3, dur_s=2.0), L)[0]  # nota baixa
    assert not gramatica.elegivel("hero", _take(nota_juiz=0.9, dur_s=0.5), L)[0]  # curto
    assert gramatica.elegivel("hero", _take(nota_juiz=0.9, dur_s=2.0), L)[0]


def test_ramp_precisa_curva_de_pico():
    assert not gramatica.elegivel("ramp", _take(peak_frac=None, dur_s=2.0), L)[0]
    assert gramatica.elegivel("ramp", _take(peak_frac=0.6, dur_s=2.0), L)[0]


def test_respiro_calmo_e_longo():
    assert not gramatica.elegivel("respiro", _take(dur_s=0.5), L)[0]        # curto
    assert not gramatica.elegivel("respiro", _take(dur_s=3.0, mag_media=0.95), L)[0]  # agitado
    assert gramatica.elegivel("respiro", _take(dur_s=3.0, mag_media=0.2), L)[0]


def test_pico_s_sem_peak_usa_meio():
    t = _take(dur_s=4.0, janela_in_s=10.0, peak_frac=None)
    assert abs(t.pico_s() - 12.0) < 1e-6  # meio da janela [10,14]


def test_fatiar_corta_no_pico_dentro_da_janela():
    t = _take(dur_s=5.0, janela_in_s=2.0, peak_frac=0.8)  # janela [2,7], pico em 6.0
    mov = gramatica.instanciar("corte", L)
    in_s, out_s = gramatica.fatiar(t, dur_timeline_s=1.0, mov=mov, limiares=L)
    assert 2.0 <= in_s < out_s <= 7.0
    # o pico (6.0) deve estar DENTRO da fatia, perto do fim (corte no pico)
    assert in_s <= 6.0 <= out_s
    assert abs((out_s - in_s) - 1.0) < 0.05  # velocidade 1 -> fonte ~= timeline


def test_fatiar_slowmo_consome_menos_fonte():
    t = _take(dur_s=6.0, janela_in_s=0.0, peak_frac=0.5, fps_origem=60, mag_media=0.8)
    mov = gramatica.instanciar("slowmo", L)  # velocidade 0.5
    in_s, out_s = gramatica.fatiar(t, dur_timeline_s=2.0, mov=mov, limiares=L)
    # 2s de timeline a 0.5x -> ~1s de fonte
    assert abs((out_s - in_s) - 1.0) < 0.06
    assert mov.eh_lento


def test_fatiar_ramp_reserva_o_pico_do_perfil_xml_em_vez_da_media_legada():
    t = _take(dur_s=10.0, janela_in_s=0.0, peak_frac=0.5)
    mov = gramatica.instanciar("ramp", L)
    in_s, out_s = gramatica.fatiar(t, dur_timeline_s=2.0, mov=mov, limiares=L)

    # O gesto legado 0.65 -> 1.15 tinha média 0.90 e entregava só 1.8 s.
    # O XML automático parte de 1.0 e chega a 1.15; 2.3 s é uma reserva
    # conservadora que cobre a integral do perfil sem depender do fps posterior.
    assert abs(mov.velocidade_efetiva - 0.9) < 1e-9
    assert abs((out_s - in_s) - 2.3) < 0.01
    assert out_s - in_s >= 2.0


def test_estoque_nao_escolhe_ramp_elegivel_mas_curto_para_o_slot():
    curto = _take(id="curto", dur_s=0.8, peak_frac=0.5, mag_media=1.0)
    longo = _take(id="longo", dur_s=4.0, peak_frac=0.5, mag_media=0.1)
    mov = gramatica.instanciar("ramp", L)

    assert gramatica.elegivel("ramp", curto, L)[0]
    assert not gramatica.cobre_slot(curto, 2.5, mov, L)
    estoque = partitura._Estoque([curto, longo], random.Random(1))
    escolhido = estoque.pegar("ramp", L, False, dur_timeline_s=2.5)
    assert escolhido is longo
