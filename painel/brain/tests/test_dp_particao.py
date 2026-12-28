import pytest

from brain.of.dp_particao import particionar_dp, particionar_dp_k


def _spans(p):
    return [(t["in"], t["out"]) for t in p]


def _contiguo(p, ini, fim):
    assert p[0]["in"] == pytest.approx(ini, abs=1e-3)
    assert p[-1]["out"] == pytest.approx(fim, abs=1e-3)
    for a, b in zip(p, p[1:]):
        assert a["out"] == pytest.approx(b["in"], abs=1e-3)


def test_contiguidade_e_limites():
    p = particionar_dp(0.0, 20.0, mu=3.0)
    _contiguo(p, 0.0, 20.0)
    for t in p:
        d = t["out"] - t["in"]
        assert 0.8 - 1e-6 <= d <= 30.0 + 1e-6


def test_fonte_curta_vira_um_take():
    p = particionar_dp(0.0, 0.5, mu=3.0)
    assert _spans(p) == [(0.0, 0.5)]


def test_numero_de_segmentos_segue_mu():
    p = particionar_dp(0.0, 30.0, mu=3.0, sigma=0.55, kappa=1.0)
    assert 7 <= len(p) <= 13


def test_determinismo():
    a = particionar_dp(0.0, 25.0, mu=3.5, eventos=[(7.3, 1.0)])
    b = particionar_dp(0.0, 25.0, mu=3.5, eventos=[(7.3, 1.0)])
    assert _spans(a) == _spans(b)


def test_evento_atrai_corte():
    ev = [(4.6, 3.0)]
    p = particionar_dp(0.0, 10.0, mu=5.0, kappa=0.5, eventos=ev)
    cortes = [t["in"] for t in p[1:]]
    assert any(abs(c - 4.6) < 0.2 for c in cortes)


def test_sem_gigante_mesmo_com_mu_enorme():
    p = particionar_dp(0.0, 100.0, mu=50.0)
    _contiguo(p, 0.0, 100.0)
    assert all(t["out"] - t["in"] <= 30.0 + 1e-6 for t in p)


def test_dp_k_conta_exata():
    p = particionar_dp_k(0.0, 12.0, mu=3.0, K=4)
    _contiguo(p, 0.0, 12.0)
    assert len(p) == 4


def test_dp_k_infactivel_degrada_sem_quebrar():
    # K=40 em 5s violaria d_min; deve devolver a melhor particao viavel
    p = particionar_dp_k(0.0, 5.0, mu=1.0, K=40)
    _contiguo(p, 0.0, 5.0)
    assert all(t["out"] - t["in"] >= 0.8 - 1e-6 for t in p)


def test_mu1_encurta_primeiro_take():
    sem = particionar_dp(0.0, 40.0, mu=4.0)
    com = particionar_dp(0.0, 40.0, mu=4.0, mu1=1.5)
    d_sem = sem[0]["out"] - sem[0]["in"]
    d_com = com[0]["out"] - com[0]["in"]
    assert d_com < d_sem
