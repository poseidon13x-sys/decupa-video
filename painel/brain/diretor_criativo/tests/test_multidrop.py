# -*- coding: utf-8 -*-
"""Testes de MULTI-DROP (spec 09/jul): snap em TODO drop, retrocompat, contraste,
hierarquia pela intensidade e crescer-no-empate. As regras de composição 1+3+4.
"""
from __future__ import annotations

from brain.diretor_criativo import partitura


def _musica_2_drops(base, t1, i1, t2, i2):
    m = dict(base)
    m["drops"] = [{"t": t1, "intensidade": i1}, {"t": t2, "intensidade": i2}]
    m["secoes"] = {"pre_drop": [0.0, t1], "drop": [t1, m["dur_s"] - 10],
                   "fade": [m["dur_s"] - 10, m["dur_s"]]}
    return m


def test_snap_exato_em_todos_os_drops(receita, musica, takes_ricos):
    """Regra dura 7 vale pra CADA drop: os 2 drops cravam EXATO no grid (offset zero),
    em todas as seeds."""
    m = _musica_2_drops(musica, 30.0, 1.0, 66.0, 0.55)
    for seed in range(10):
        p = partitura.gerar_partitura(receita, m, takes_ricos, seed=seed, ousadia=0.6)
        no_drop = [e for e in p["eventos"] if e["ancora"] == "drop"]
        assert len(no_drop) == 2, f"seed {seed}: {len(no_drop)} drops cravados (esperado 2)"
        alvos = sorted(e["t_timeline_s"] for e in no_drop)
        assert alvos == [30.0, 66.0], f"seed {seed}: drops cravados em {alvos}"
        assert all("drop" in e["motivo_leigo"].lower() for e in no_drop)
        assert {e.get("drop_idx") for e in no_drop} == {0, 1}


def test_retrocompat_drop_s_escalar(receita, musica, takes_ricos):
    """`drop_s` escalar (formato antigo) carrega como lista de 1 — n_drops==1, um drop
    cravado, saída no formato novo (meta.drops)."""
    p = partitura.gerar_partitura(receita, musica, takes_ricos, seed=1, ousadia=0.6)
    assert p["meta"]["n_drops"] == 1
    assert len(p["meta"]["drops"]) == 1
    assert p["meta"]["drops"][0]["t"] == 42.0
    # single-drop NÃO recebe tratamento (só 2+): fica idêntico ao motor de hoje
    assert p["meta"]["drops"][0]["tratamento"] is None
    assert len([e for e in p["eventos"] if e["ancora"] == "drop"]) == 1


def test_contraste_vizinhos_distintos(receita, musica, takes_ricos):
    """Regra dura de CONTRASTE: drops vizinhos NUNCA com o mesmo tratamento."""
    m = _musica_2_drops(musica, 30.0, 0.9, 66.0, 0.6)
    for seed in range(6):
        p = partitura.gerar_partitura(receita, m, takes_ricos, seed=seed, ousadia=0.6)
        trats = [e["tratamento"] for e in sorted(
            (e for e in p["eventos"] if e["ancora"] == "drop"),
            key=lambda e: e["drop_idx"])]
        assert len(trats) == 2 and trats[0] != trats[1], \
            f"seed {seed}: drops vizinhos com tratamento igual {trats}"


def test_hierarquia_drop_mais_forte_recebe_mais(receita):
    """HIERARQUIA DA MÚSICA: o drop mais INTENSO recebe o tratamento MAIOR — mesmo sendo
    o PRIMEIRO (a hierarquia vem da música, não da posição)."""
    ladder = [["hero"], ["burst", "hero"], ["slowmo"], ["burst", "slowmo"]]
    drops = [{"t": 10.0, "intensidade": 0.95}, {"t": 50.0, "intensidade": 0.30}]
    combos = partitura._atribuir_tratamentos(drops, ladder, receita)
    assert ladder.index(combos[0]) > ladder.index(combos[1]), \
        f"drop forte (1º) devia receber tratamento maior: {combos}"


def test_crescer_no_empate(receita):
    """DEFAULT CRESCER: intensidades ~iguais (dentro da banda) -> o tratamento cresce pro
    FINAL (o último drop recebe o maior)."""
    ladder = [["hero"], ["burst", "hero"], ["slowmo"], ["burst", "slowmo"]]
    drops = [{"t": 10.0, "intensidade": 0.50}, {"t": 50.0, "intensidade": 0.50}]
    combos = partitura._atribuir_tratamentos(drops, ladder, receita)
    assert ladder.index(combos[1]) > ladder.index(combos[0]), \
        f"empate devia crescer pro final: {combos}"


def test_crescer_sem_intensidade(receita):
    """Sem intensidade medida (None): também cresce pro final (nada hardcoded, fallback)."""
    ladder = [["hero"], ["burst", "hero"], ["slowmo"]]
    drops = [{"t": 10.0, "intensidade": None}, {"t": 50.0, "intensidade": None}]
    combos = partitura._atribuir_tratamentos(drops, ladder, receita)
    assert ladder.index(combos[1]) >= ladder.index(combos[0])
    assert combos[0] != combos[1]  # contraste ainda vale


def test_contraste_quando_rungs_colidem(receita):
    """Mais drops que degraus da escada: o contraste força vizinhos distintos por bump."""
    ladder = [["hero"], ["burst", "hero"]]
    drops = [{"t": 10.0, "intensidade": 0.5}, {"t": 30.0, "intensidade": 0.5},
             {"t": 60.0, "intensidade": 0.5}]
    combos = partitura._atribuir_tratamentos(drops, ladder, receita)
    for i in range(1, len(combos)):
        assert combos[i] != combos[i - 1], f"vizinhos iguais em {i}: {combos}"


def test_saida_formato_drops(receita, musica, takes_ricos):
    """meta.drops no formato novo: t + intensidade + tratamento por drop."""
    m = _musica_2_drops(musica, 30.0, 1.0, 66.0, 0.55)
    p = partitura.gerar_partitura(receita, m, takes_ricos, seed=2, ousadia=0.6)
    assert p["meta"]["n_drops"] == 2
    for d in p["meta"]["drops"]:
        assert set(d) >= {"t", "intensidade", "tratamento"}
        assert d["tratamento"] is not None
    assert p["meta"]["cronologico"] is False   # toggle default OFF
