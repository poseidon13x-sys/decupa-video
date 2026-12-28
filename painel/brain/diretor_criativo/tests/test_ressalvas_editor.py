# -*- coding: utf-8 -*-
"""Testes das RESSALVAS DO EDITOR (10/jul) no modo cronológico + loop.

Regra 1 — ZONAS INTOCÁVEIS: entrada e encerramento do evento nunca são puxados fora de
ordem pela quebra de gap gritante (a quebra é NEGADA com motivo leigo, `zona_segurou`).
Regra 2 — VARIEDADE é requisito: as variantes A/B/C precisam DIVERGIR de verdade
(distância mínima calibrável); seeds convergentes re-amostram até um teto e AVISAM leigo.
"""
from __future__ import annotations

import random

from brain.diretor_criativo import cronologico, loop, partitura
from brain.diretor_criativo.gramatica import Take


# --------------------------- Regra 1: zonas intocáveis ---------------------------
def test_zona_encerramento_nega_quebra():
    """Quebra tentando puxar o momento mais forte da zona de ENCERRAMENTO -> NEGADA com
    motivo leigo; sem a zona, a mesma quebra acontecia (prova que a regra segurou)."""
    drops = [{"intensidade": 1.0}, {"intensidade": 0.5}]
    momentos = [{"forca": 0.20, "rank_crono": 10}, {"forca": 0.25, "rank_crono": 50},
                {"forca": 0.95, "rank_crono": 95}]
    # SEM zonas (retrocompat): o gap gritante rouba o momento do FIM do evento
    sem = cronologico.alocar_drops_momentos(drops, momentos, limiar_gap=0.35, n_total=100)
    assert sem[0]["quebra"] and sem[0]["momento_idx"] == 2

    # COM zona de encerramento: quebra NEGADA, ordem preservada, motivo leigo registrado
    com = cronologico.alocar_drops_momentos(drops, momentos, limiar_gap=0.35, n_total=100,
                                            zona_encerramento_frac=0.1)
    assert not com[0]["quebra"] and com[0]["momento_idx"] == 1
    assert com[0]["zona_segurou"] is True
    assert "encerramento" in com[0]["motivo_zona"]
    assert "fecho" in com[0]["motivo_zona"]          # língua leiga, não jargão
    # o momento do fim fica na posição NATURAL (base cronológica do último drop)
    assert com[1]["momento_idx"] == 2 and not com[1]["quebra"]


def test_zona_entrada_nega_quebra():
    """Idem pra zona de ENTRADA: o drop mais intenso (2º) tentaria roubar o momento
    forte do COMEÇO do evento — negado; a entrada fica com o drop da posição natural."""
    drops = [{"intensidade": 0.5}, {"intensidade": 1.0}]
    momentos = [{"forca": 0.95, "rank_crono": 2}, {"forca": 0.20, "rank_crono": 50},
                {"forca": 0.25, "rank_crono": 80}]
    # SEM zonas: o drop 2 (mais intenso) rouba o momento da ENTRADA (fora de ordem)
    sem = cronologico.alocar_drops_momentos(drops, momentos, limiar_gap=0.35, n_total=100)
    assert sem[1]["quebra"] and sem[1]["momento_idx"] == 0

    # COM zona de entrada: quebra NEGADA com motivo leigo; entrada fica no lugar dela
    com = cronologico.alocar_drops_momentos(drops, momentos, limiar_gap=0.35, n_total=100,
                                            zona_entrada_frac=0.1)
    assert not com[1]["quebra"] and com[1]["momento_idx"] == 2
    assert com[1]["zona_segurou"] is True
    assert "entrada" in com[1]["motivo_zona"]
    assert "abertura" in com[1]["motivo_zona"]       # língua leiga
    # o momento da entrada continua com o drop da posição natural (o 1º)
    assert com[0]["momento_idx"] == 0 and not com[0]["quebra"]


def _takes_com_ts(n=60):
    rng = random.Random(11)
    out = []
    for i in range(n):
        out.append(Take(
            id=f"Z{i}", dur_s=round(rng.uniform(0.8, 5.0), 2),
            fps_origem=rng.choice([30, 50, 60]),
            mag_media=round(rng.uniform(0.1, 1.0), 2),
            peak_frac=round(rng.uniform(0.2, 0.9), 2),
            nota_juiz=round(rng.uniform(0.0, 1.0), 2),
            tema=rng.choice(["palco", "plateia", "dj"]), gente=rng.choice([True, False]),
            janela_in_s=round(rng.uniform(0.0, 5.0), 2),
            timestamp_gravacao=float(i * 10), ts_origem="rtc"))
    return out


def test_meta_zonas_com_fonte(receita, musica):
    """A partitura carrega as zonas no meta (frações + fonte '10/jul' + quebras seguradas);
    com o toggle OFF, nada de zona no meta."""
    takes = _takes_com_ts(60)
    m = dict(musica)
    m["drops"] = [{"t": 30.0, "intensidade": 1.0}, {"t": 66.0, "intensidade": 0.6}]
    p = partitura.gerar_partitura(receita, m, takes, seed=3, cronologico=True)
    z = p["meta"]["cronologico_zonas"]
    assert z is not None
    assert z["entrada_frac"] == 0.1 and z["encerramento_frac"] == 0.1   # default da casa
    assert "10/jul" in z["fonte"]
    assert isinstance(z["seguras"], list)

    p2 = partitura.gerar_partitura(receita, m, takes, seed=3)           # toggle OFF
    assert p2["meta"]["cronologico_zonas"] is None


# --------------------------- Regra 2: variedade (anti-fôrma) ---------------------------
def test_distancia_metrica_basica(receita, musica, takes_ricos):
    """Partitura idêntica -> distância 0; seeds diferentes -> distância > 0 (e <= 1)."""
    p1 = partitura.gerar_partitura(receita, musica, takes_ricos, seed=1, ousadia=0.6)
    p2 = partitura.gerar_partitura(receita, musica, takes_ricos, seed=2, ousadia=0.6)
    assert loop.distancia_partituras(p1, p1) == 0.0
    d = loop.distancia_partituras(p1, p2)
    assert 0.0 < d <= 1.0


def test_variantes_divergem_de_verdade(receita, musica, takes_ricos):
    """As A/B/C entregues divergem par a par pelo mínimo calibrável (default da casa)."""
    res = loop.gerar_variantes(receita, musica, takes_ricos, n=16, ousadia=0.6)
    assert len(res["variantes"]) == 3
    div = res["diversidade"]
    assert div["min"] > 0
    assert len(div["distancias"]) == 3                       # 3 pares (A-B, A-C, B-C)
    assert all(d >= div["min"] for d in div["distancias"])
    assert res["aviso_diversidade"] is None
    assert "10/jul" in div["fonte"]
    notas = [v["nota"] for v in res["variantes"]]
    assert notas == sorted(notas, reverse=True)              # A continua a melhor


def test_convergencia_reamostra_e_avisa(receita, musica, takes_ricos):
    """Seeds convergentes (exigência impossível): RE-AMOSTRA com seeds novas até o teto,
    AVISA em língua leiga e MESMO ASSIM entrega as 3 melhores (não trava o editor)."""
    res = loop.gerar_variantes(receita, musica, takes_ricos, n=6, ousadia=0.6,
                               diversidade_min=0.95, diversidade_max_rodadas=2)
    assert res["n_geradas"] == 6 * 3                         # lote inicial + 2 rodadas novas
    assert res["diversidade"]["rodadas"] == 2
    assert res["diversidade"]["convergiu"] is True
    assert res["aviso_diversidade"] and "formato" in res["aviso_diversidade"]
    assert len(res["variantes"]) == 3
    notas = [v["nota"] for v in res["variantes"]]
    assert notas == sorted(notas, reverse=True)
    # seeds todas distintas (re-amostra nunca repete semente)
    seeds = [t["seed"] for t in res["todas"]]
    assert len(seeds) == len(set(seeds))


def test_diversidade_calibravel_na_receita(receita, musica, takes_ricos):
    """`estrutura.diversidade_min`/`diversidade_max_rodadas` vêm da receita (calibráveis)."""
    r = dict(receita)
    r["estrutura"] = {"fonte": "declarado pelo editor 10/jul (variar o resultado)",
                      "calibravel": True, "diversidade_min": 0.95,
                      "diversidade_max_rodadas": 0}
    res = loop.gerar_variantes(r, musica, takes_ricos, n=6, ousadia=0.6)
    assert res["n_geradas"] == 6                             # teto 0: não re-amostra
    assert res["diversidade"]["min"] == 0.95
    assert res["diversidade"]["convergiu"] is True and res["aviso_diversidade"]
