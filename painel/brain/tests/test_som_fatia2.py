# -*- coding: utf-8 -*-
"""Fatia 2 — um só mapa de som alimenta onda, BPM e quantização."""
import importlib.util
from pathlib import Path

import numpy as np


RAIZ = Path(__file__).resolve().parents[2]
MODULO = RAIZ / "brain" / "editar" / "trilha_timeline.py"


def _modulo():
    spec = importlib.util.spec_from_file_location("vibe_trilha_timeline", MODULO)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_confianca_separa_pulso_de_curva_sem_pico_de_periodicidade():
    mod = _modulo()
    # Uma batida de 120 BPM no envelope de onset (20 Hz) tem pulso a cada 10 pontos.
    pulso = np.zeros(600, dtype=np.float64)
    pulso[2::10] = 1.0
    pulso[3::10] = 0.35
    conf_pulso = mod.confianca_da_batida(pulso, 120.0, 20.0)

    # Uma curva muito lisa pode ter autocorrelação alta em todos os lags; isso não
    # é prova de batida. O pico precisa se destacar dos outros andamentos.
    lisa = 0.5 + 0.02 * np.sin(np.linspace(0, 3 * np.pi, 600))
    conf_lisa = mod.confianca_da_batida(lisa, 120.0, 20.0)

    assert conf_pulso >= 0.55
    assert conf_lisa < 0.35


def test_resumo_leva_o_mesmo_envelope_e_as_reguas_1_16_ao_painel(tmp_path):
    mod = _modulo()
    trilha = {
        "dur_s": 12.0,
        "assinatura": "abc",
        "sequenceId": "seq-A",
        "energia": {"passo_s": 0.05, "v": [0.0, 0.4, 1.0, 0.2]},
        "musicas": [{
            "nome": "batida.wav", "path": "C:/batida.wav",
            "bpm_sugerido": 184.57, "fase_s": 0.08,
            "confianca_batida": 0.82, "batida_confiavel": True,
            "trechos": [{"inicio": 0.0, "fim": 12.0,
                          "fonte_in": 0.0, "fonte_out": 12.0}],
        }],
        "drops": [4.0], "fills": [], "silencios": [], "avisos": [],
    }
    r = mod.resumo(trilha, [{"t": 6.0, "motivo": "acento", "forca": 0.8}],
                   tmp_path / "trilha_obra.json")

    assert r["energia"] == trilha["energia"]
    assert r["musicas"][0]["fase_s"] == 0.08
    assert r["musicas"][0]["confianca_batida"] == 0.82
    assert r["musicas"][0]["batida_confiavel"] is True
    assert r["musicas"][0]["trechos"] == 1
    assert r["musicas"][0]["janelas"][0]["inicio"] == 0.0
    assert r["musicas"][0]["janelas"][0]["fonte_in"] == 0.0
