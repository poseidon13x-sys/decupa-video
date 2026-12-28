# -*- coding: utf-8 -*-
"""Burst — duracao ancorada no IN e plano frame-exato (medido no Premiere em 02/09).

Sequencia real de 23,976 fps. Pedido de 8 frames com take de 7 entregou 7 + 1
frame de buraco nos 12 cortes (clamp ao `out` do take). Com take folgado, o
plano em milissegundos (0.167 s onde o exato era 0.166833) fez um corte sair
com 5 frames em vez de 4.

Decisao do dono: o `in` do take e a ancora, o `out` vem da configuracao do
Burst, a diferenca e coberta lendo mais midia — nunca mudando a velocidade.

Roda: py -3.12 -m pytest brain/editar/test_burst_duracao_frames.py -q
"""
import random

from brain.editar import livre as L

FPS = 23.976023976024


def _take(src, in_f, dur_f, fps=FPS):
    return {"src": src, "in": in_f / fps, "out": (in_f + dur_f) / fps,
            "orig": "F:/bruto/" + src + ".MOV", "proxy": None, "score": 5.0,
            "nome": src, "peak_frac": None, "grupo": None, "local": None,
            "pilha": "ouro"}


def _frames(seg, fps=FPS):
    return seg * fps


def test_burst_ancora_no_in_e_estica_alem_do_out_do_take():
    # take de 7 frames, pedido de 8: antes encolhia para 7 e deixava 1 de buraco
    pool = [_take("P1052633", 154, 7)]
    ins = L.burst_plan(pool, 305 / FPS, FPS, 8, 3, random.Random(1))
    assert len(ins) == 3
    for it in ins:
        assert abs(_frames(it["in"]) - 154) < 1e-6          # ancora no IN do take
        assert abs(_frames(it["out"] - it["in"]) - 8) < 1e-6  # out = in + config


def test_burst_plano_e_frame_exato_em_23976():
    pool = [_take("A", 154, 7), _take("B", 900, 40)]
    ins = L.burst_plan(pool, 305 / FPS, FPS, 4, 6, random.Random(2))
    for k, it in enumerate(ins):
        assert abs(_frames(it["t"]) - (305 + 4 * k)) < 1e-6     # posicao na grade
        assert abs(_frames(it["out"] - it["in"]) - 4) < 1e-6    # duracao exata
        assert abs(_frames(it["in"]) - round(_frames(it["in"]))) < 1e-6


def test_burst_carrega_frames_inteiros_para_o_host():
    pool = [_take("A", 154, 7)]
    it = L.burst_plan(pool, 305 / FPS, FPS, 4, 1, random.Random(0))[0]
    assert it["t_f"] == 305 and it["in_f"] == 154 and it["out_f"] == 158
    assert it["dur_f"] == 4 and abs(it["fps"] - FPS) < 1e-9
    assert it["t"] == it["t_f"] / FPS and it["in"] == it["in_f"] / FPS


def test_burst_nao_arredonda_para_milissegundo():
    # 154/23.976 = 6.42308... — arredondado a 3 casas viraria 6.423 e perderia frame
    pool = [_take("A", 154, 7)]
    it = L.burst_plan(pool, 305 / FPS, FPS, 4, 1, random.Random(0))[0]
    assert it["in"] != round(it["in"], 3)
    assert it["t"] != round(it["t"], 3)


def test_burst_nao_descarta_take_curto():
    # com a ancora no IN o `out` do take nao importa: take curto entra na rajada
    pool = [_take("CURTO", 10, 3), _take("LONGO1", 100, 200), _take("LONGO2", 500, 200)]
    ins = L.burst_plan(pool, 0.0, FPS, 24, 30, random.Random(4))
    assert "CURTO" in {it["src"] for it in ins}
    for it in ins:
        assert abs(_frames(it["out"] - it["in"]) - 24) < 1e-6
