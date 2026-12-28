import math

import pytest

from brain.of.cadencia_fonte import features_fonte, prever_loo, treinar, prever, CAP


def _entry(dur, n_coal=4, med=3.0):
    coal = [(i * (dur / n_coal), i * (dur / n_coal) + med) for i in range(n_coal)]
    return {"dur": dur, "shots": [(0, dur)], "coalescer": coal,
            "fronteiras": [], "fps": 30.0}


def test_features_basicas():
    f = features_fonte(_entry(60.0, n_coal=5, med=4.0))
    assert f["ln_dur"] == pytest.approx(math.log(60.0))
    assert f["n_coal"] == 5
    assert 0.0 < f["frac_movel"] <= 1.0


def test_loo_recupera_relacao_linear():
    # mediana do editor = dur/10 -> relacao log-linear perfeita, LOO deve acertar bem
    cache, alvos = {}, {}
    for i, dur in enumerate((20, 30, 45, 60, 80, 100, 35, 55, 70, 90, 25, 40)):
        s = f"F{i:02d}"
        cache[s] = _entry(float(dur), n_coal=3 + i % 4, med=2.0 + (i % 3))
        alvos[s] = dur / 10.0
    prev = prever_loo(cache, alvos, lam=0.1)
    erros = [abs(math.log(prev[s]) - math.log(alvos[s])) for s in alvos]
    assert sorted(erros)[len(erros) // 2] < 0.25  # mediana do erro em ln < 25%


def test_cap_de_sanidade():
    cache, alvos = {}, {}
    for i in range(8):
        s = f"F{i}"
        cache[s] = _entry(30.0 + i)
        alvos[s] = 100.0  # alvo absurdo -> previsao capada
    prev = prever_loo(cache, alvos)
    assert all(CAP[0] <= v <= CAP[1] for v in prev.values())


def test_treinar_e_prever_consistentes():
    cache, alvos = {}, {}
    for i, dur in enumerate((20, 40, 60, 80, 100, 120)):
        s = f"F{i}"
        cache[s] = _entry(float(dur))
        alvos[s] = dur / 12.0
    m = treinar(cache, alvos, lam=0.1)
    mu = prever(m, _entry(70.0))
    assert CAP[0] <= mu <= CAP[1]
    assert mu == pytest.approx(70 / 12.0, rel=0.5)
