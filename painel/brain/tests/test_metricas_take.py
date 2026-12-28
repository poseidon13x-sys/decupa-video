import numpy as np
import pytest

from brain.of.metricas_take import (direcionalidade, reversoes_ps, tremor_residual,
                                    suavidade_acel, caracterizar_take,
                                    mov_camera_assunto, PISO_MOV_SUAVE)

FPS = 10.0


def test_dolly_puro_direcional():
    h = [2.0] * 40
    v = [0.0] * 40
    assert direcionalidade(h, v) == pytest.approx(1.0, abs=0.01)
    assert reversoes_ps(h, v, FPS) == 0.0


def test_vaivem_derruba_direcionalidade_e_gera_reversoes():
    h = ([2.0] * 10 + [-2.0] * 10) * 2
    v = [0.0] * 40
    assert direcionalidade(h, v) < 0.15
    assert reversoes_ps(h, v, FPS) >= 0.5


def test_curva_combinada_continua_e_direcional():
    # tilt->orbital: direcao GIRA suave 90 graus, sem inverter -> direcionalidade alta
    ang = np.linspace(0, np.pi / 2, 40)
    h = 2.0 * np.cos(ang)
    v = 2.0 * np.sin(ang)
    assert direcionalidade(h, v) > 0.85
    assert reversoes_ps(h, v, FPS) == 0.0


def test_tremor_residual_separa_maozada_de_travelling():
    rng = np.random.default_rng(7)
    limpo_h = np.full(60, 2.0)
    sujo_h = limpo_h + rng.normal(0, 0.8, 60)
    v = np.zeros(60)
    assert tremor_residual(sujo_h, v, FPS) > 3 * tremor_residual(limpo_h, v, FPS)


def test_suavidade_acel_prefere_rampa_a_serrilha():
    rampa = np.linspace(0.5, 3.0, 50)
    serrilha = np.tile([0.5, 3.0], 25)
    assert suavidade_acel(rampa, FPS) > suavidade_acel(serrilha, FPS)


# ---------------- suavidade condicionada a movimento (Onda 1.1) ----------------
def test_suavidade_acel_zero_com_camera_parada():
    # mag constante ~0: antes dava o MAXIMO (std(diff)=0 -> 1.0); agora o gate
    # de movimento zera — parado nao e' "suave", e' parado.
    parado = np.full(50, 0.1)
    assert suavidade_acel(parado, FPS) == 0.0


def test_suavidade_acel_rampa_do_gate_entre_piso_e_teto():
    # curva constante em magnitudes crescentes dentro da rampa do gate: quanto
    # mais movimento real, mais a suavidade vale (0 no piso -> cheia no teto).
    quase_parado = np.full(50, 0.45)                                  # gate ~0.09
    meio = np.full(50, (0.35 + PISO_MOV_SUAVE) / 2.0)                 # gate 0.5
    cheio = np.full(50, PISO_MOV_SUAVE + 1.0)                         # gate 1.0
    s_qp, s_meio, s_cheio = (suavidade_acel(x, FPS) for x in (quase_parado, meio, cheio))
    assert 0.0 < s_qp < s_meio < s_cheio


def test_suavidade_acel_movimento_real_ainda_prefere_rampa():
    # com movimento de verdade (mag >= teto) o criterio original permanece
    rampa = np.linspace(2.0, 5.0, 50)
    serrilha = np.tile([2.0, 5.0], 25)
    assert suavidade_acel(rampa, FPS) > suavidade_acel(serrilha, FPS)


# ---------------- mov_camera / mov_assunto (Onda 1.1) ----------------
def test_mov_camera_assunto_travelling_puro():
    # fluxo dominante coerente (h=2, v=0): tudo e' camera, nada e' assunto
    h, v = np.full(60, 2.0), np.zeros(60)
    cam, ass = mov_camera_assunto(h, v)
    assert cam == pytest.approx(2.0, abs=0.05)
    assert ass == pytest.approx(0.0, abs=0.05)


def test_mov_camera_assunto_camera_parada_gente_passando():
    # drift mediano ~0 (camera parada), residuo oscilando = assunto em quadro
    rng = np.random.default_rng(11)
    h, v = rng.normal(0.0, 1.5, 80), rng.normal(0.0, 1.5, 80)
    cam, ass = mov_camera_assunto(h, v)
    assert ass > cam
    assert ass > 0.8


def test_mov_camera_assunto_vazio():
    assert mov_camera_assunto([], []) == (0.0, 0.0)


# ---------------- caracterizar_take: features novas (Onda 1.1) ----------------
def test_caracterizar_take_features_novas():
    n = 100
    blur = [500.0] * n
    blur[10:25] = [80.0] * 15          # 1.5s desfocado: p10 tem que enxergar
    serie = {"t": [i / FPS for i in range(n)], "mag": [2.0] * n, "h": [2.0] * n,
             "v": [0.0] * n, "div": [0.0] * n, "blur": blur,
             "regvar": [0.1] * n, "fps_amostra": FPS}
    f = caracterizar_take(serie, 0.0, 10.0, dur_fonte=10.0)
    assert f["blur_p10"] == pytest.approx(80.0)             # pior trecho, nao a media
    assert f["blur_medio"] > f["blur_p10"]
    assert f["mov_camera"] == pytest.approx(2.0, abs=0.05)
    assert f["mov_assunto"] == pytest.approx(0.0, abs=0.05)


def test_caracterizar_take_parado_nao_ganha_suavidade():
    n = 100
    serie = {"t": [i / FPS for i in range(n)], "mag": [0.1] * n, "h": [0.1] * n,
             "v": [0.0] * n, "div": [0.0] * n, "blur": [100.0] * n,
             "regvar": [0.1] * n, "fps_amostra": FPS}
    f = caracterizar_take(serie, 0.0, 5.0, dur_fonte=10.0)
    assert f["suavidade_acel"] == 0.0
    assert f["fracao_estatica"] == 1.0


def test_caracterizar_take_bordas_e_fatia():
    n = 100
    serie = {"t": [i / FPS for i in range(n)], "mag": [1.0] * n, "h": [1.0] * n,
             "v": [0.0] * n, "div": [0.0] * n, "blur": [100.0] * n,
             "regvar": [0.1] * n, "fps_amostra": FPS}
    f = caracterizar_take(serie, 0.0, 3.0, dur_fonte=10.0)
    assert f["borda_ini"] == 1.0 and f["borda_fim"] == 0.0
    g = caracterizar_take(serie, 6.0, 10.0, dur_fonte=10.0)
    assert g["borda_fim"] == 1.0
    assert f["dur"] == pytest.approx(3.0)
    assert f["direcionalidade"] == pytest.approx(1.0, abs=0.01)
