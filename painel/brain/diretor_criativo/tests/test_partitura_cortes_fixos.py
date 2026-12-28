# -*- coding: utf-8 -*-
"""Partitura sobre CORTES FIXOS (markers do editor) — WP1, gravação de 25/08.

Contrato duro: N markers -> N-1 vãos, na posição e na quantidade. A receita só
decide O QUE entra em cada vão (take, movimento, ordem). O motor nunca cria,
move ou funde corte. Na gravação, 21 markers viraram 48 cortes porque o motor
criativo só sabia andar pela batida; o guard do painel recusou e nada foi
montado.
"""
from __future__ import annotations

import json
import pathlib
import random

import pytest

from brain.diretor_criativo import partitura
from brain.diretor_criativo.gramatica import Take

FIXTURE = (pathlib.Path(__file__).resolve().parents[3] / "brain" / "tests" / "fixtures"
           / "markers-21.json")


def _cortes_reais() -> list[float]:
    """Os 21 markers reais da sequência «Sequência 01 [IDEIA C]» (camada c3)."""
    vp = json.loads(FIXTURE.read_text(encoding="utf-8-sig"))
    cam = next(c for c in vp["camadas"] if c.get("id") == "c3")
    cortes = sorted(float(t) for t in cam["cutTimes"])
    assert len(cortes) == 21
    base = cortes[0]
    return [round(c - base, 6) for c in cortes]


def _musica(fps: float = 23.976, bpm: int = 122, dur: float = 20.0) -> dict:
    return {"bpm": bpm, "fase_s": 0.0, "dur_s": dur, "fps": fps,
            "secoes": {"pre_drop": [0.0, 7.5], "drop": [7.5, 19.0], "fade": [19.0, dur]},
            "fills": [], "drops": [7.5]}


def test_21_markers_reais_viram_exatamente_20_vaos(receita, takes_ricos):
    cortes = _cortes_reais()
    p = partitura.gerar_partitura_cortes_fixos(
        receita, _musica(), takes_ricos, cortes, seed=3, ousadia=0.5)
    ev = p["eventos"]
    assert len(ev) == 20, [e["t_timeline_s"] for e in ev]
    assert [e["t_timeline_s"] for e in ev] == [round(c, 3) for c in cortes[:-1]]
    for e, a, b in zip(ev, cortes, cortes[1:]):
        assert e["dur_timeline_s"] == pytest.approx(b - a, abs=1e-3)
        assert e["in_s"] < e["out_s"]
        assert e["ancora"] in ("marker", "drop")
        assert "vão" in e["motivo_leigo"]
    # material de sobra (120 takes): nenhum take repetido
    ids = [e["take_id"] for e in ev]
    assert len(set(ids)) == len(ids)
    assert p["meta"]["cortes_fixos"] is True
    assert p["meta"]["n_vaos"] == 20
    assert p["meta"]["vaos_vazios"] == []
    assert p["meta"]["vaos_repetidos"] == []


def test_mesma_seed_mesma_saida_e_seeds_diferentes_variam(receita, takes_ricos):
    cortes = _cortes_reais()
    a = partitura.gerar_partitura_cortes_fixos(receita, _musica(), takes_ricos, cortes, seed=1)
    b = partitura.gerar_partitura_cortes_fixos(receita, _musica(), takes_ricos, cortes, seed=1)
    c = partitura.gerar_partitura_cortes_fixos(receita, _musica(), takes_ricos, cortes, seed=2)
    assert [e["take_id"] for e in a["eventos"]] == [e["take_id"] for e in b["eventos"]]
    assert [e["take_id"] for e in a["eventos"]] != [e["take_id"] for e in c["eventos"]]
    # a geometria NUNCA muda com a seed
    assert [e["t_timeline_s"] for e in a["eventos"]] == [e["t_timeline_s"] for e in c["eventos"]]


def test_vao_curto_como_rajada_vira_burst_e_o_resto_nunca_e_burst(receita, takes_ricos):
    fps = 30.0
    cortes = [0.0, 1.0, 1.0 + 2.0 / fps, 1.0 + 4.0 / fps, 3.0, 5.0]
    p = partitura.gerar_partitura_cortes_fixos(
        receita, _musica(fps=fps), takes_ricos, cortes, seed=0)
    movs = [e["movimento"] for e in p["eventos"]]
    assert len(movs) == 5
    assert movs[1] == "burst" and movs[2] == "burst"
    assert movs[0] != "burst" and movs[3] != "burst" and movs[4] != "burst"


def test_corte_no_drop_e_ancorado_no_drop(receita, takes_ricos):
    cortes = [0.0, 2.0, 7.5, 9.0, 12.0]
    p = partitura.gerar_partitura_cortes_fixos(
        receita, _musica(), takes_ricos, cortes, seed=0)
    no_drop = [e for e in p["eventos"] if e["t_timeline_s"] == 7.5]
    assert no_drop and no_drop[0]["ancora"] == "drop" and no_drop[0]["drop_idx"] == 0
    assert all(e["ancora"] == "marker" for e in p["eventos"] if e["t_timeline_s"] != 7.5)


def test_sem_material_inedito_repete_take_e_avisa(receita):
    takes = [Take(id=f"T{i}", dur_s=3.0, nota_juiz=0.5, janela_in_s=0.0) for i in range(3)]
    cortes = [0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0]      # 6 vãos, 3 takes
    p = partitura.gerar_partitura_cortes_fixos(receita, _musica(), takes, cortes, seed=0)
    assert len(p["eventos"]) == 6
    assert p["meta"]["vaos_vazios"] == []
    assert len(p["meta"]["vaos_repetidos"]) == 3
    for e in p["eventos"]:
        if e.get("repetido"):
            assert "repeti" in e["motivo_leigo"]


def test_vao_que_nenhum_take_cobre_fica_declarado_como_vazio(receita):
    takes = [Take(id=f"T{i}", dur_s=0.8, nota_juiz=0.5, janela_in_s=0.0) for i in range(10)]
    cortes = [0.0, 0.5, 4.0, 4.5, 5.0]                # o vão 2 (0.5->4.0) não cabe em take de 0.8s
    p = partitura.gerar_partitura_cortes_fixos(receita, _musica(), takes, cortes, seed=0)
    assert p["meta"]["vaos_vazios"] == [1]
    assert [e["t_timeline_s"] for e in p["eventos"]] == [0.0, 4.0, 4.5]


def test_modo_cronologico_serve_takes_na_ordem_do_evento(receita):
    rng = random.Random(1)
    takes = []
    for i in range(40):
        takes.append(Take(id=f"T{i:02d}", dur_s=round(rng.uniform(1.5, 4.0), 2),
                          nota_juiz=round(rng.uniform(0.0, 1.0), 2),
                          timestamp_gravacao=1000.0 + i * 60.0, ts_origem="rtc"))
    cortes = [float(i) for i in range(0, 21)]         # 20 vãos de 1s
    p = partitura.gerar_partitura_cortes_fixos(
        receita, _musica(dur=21.0), takes, cortes, seed=0, cronologico=True)
    assert p["meta"]["cronologico"] is True
    assert p["meta"]["cronologico_ordem"]["degradado"] is False
    ts = [next(t.timestamp_gravacao for t in takes if t.id == e["take_id"])
          for e in p["eventos"]]
    # tendência não-decrescente: o último vem depois do primeiro, e as quebras
    # locais ficam dentro da janela do cursor (nunca um salto pra trás grande)
    assert ts[-1] > ts[0]
    assert sum(1 for a, b in zip(ts, ts[1:]) if b < a) <= len(ts) // 3
