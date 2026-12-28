# -*- coding: utf-8 -*-
"""P04 (unificação 2B): a régua da batida vive no analisar_trilha e o script
emite o "sim" literal da batida (`confianca_batida`/`batida_confiavel`).

O portão do painel (portao.confiancaBatida) só confia na análise automática
com o veredito EXPLÍCITO do motor. Antes, analisar_trilha.py nunca emitia o
campo e o painel vivia de um workaround no portao.js (aceitar análise sem o
campo), que deixava qualquer número de BPM passar. A régua é uma só — a mesma
do trilha_timeline (fonte única): autocorrelação em que o pico do BPM precisa
se destacar do percentil 90 dos outros andamentos.
"""
import importlib.util
import json
import sys
from pathlib import Path

import numpy as np

RAIZ = Path(__file__).resolve().parents[2]


def _carregar_modulo(nome, caminho):
    spec = importlib.util.spec_from_file_location(nome, str(caminho))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _analisar_trilha():
    return _carregar_modulo("at_teste_confianca",
                            RAIZ / "brain" / "editar" / "analisar_trilha.py")


def _trilha_timeline():
    return _carregar_modulo("tt_teste_confianca",
                            RAIZ / "brain" / "editar" / "trilha_timeline.py")


def test_regua_no_analisar_trilha_distingue_batida_de_curva_lisa():
    # mesmos dados de bancada do test_som_fatia2 (pulso nítido × curva lisa)
    at = _analisar_trilha()
    pulso = np.zeros(600, dtype=np.float64)
    pulso[2::10] = 1.0
    pulso[3::10] = 0.35
    lisa = 0.5 + 0.02 * np.sin(np.linspace(0, 3 * np.pi, 600))
    assert at.confianca_da_batida(pulso, 120.0, 20.0) >= 0.55
    assert at.confianca_da_batida(lisa, 120.0, 20.0) < 0.35
    assert at.LIMIAR_CONFIANCA == 0.45


def test_trilha_timeline_delega_pra_fonte_unica(monkeypatch):
    """O quantizador de markers e o assistente da grade têm que confiar pela
    MESMA régua — trilha_timeline delega, não mantém cópia própria."""
    tt = _trilha_timeline()

    class _Regua:
        @staticmethod
        def confianca_da_batida(flux, bpm, fps):
            return 0.777

    monkeypatch.setattr(tt, "_analisar_trilha", lambda: _Regua)
    assert tt.confianca_da_batida([0.0] * 64, 120.0, 20.0) == 0.777


def _saida_do_main(at, monkeypatch, capsys, y, *extra):
    monkeypatch.setattr(at, "carregar", lambda _p: y)
    monkeypatch.setattr(sys, "argv", ["analisar_trilha.py", "fake.wav"] + list(extra))
    at.main()
    return json.loads(capsys.readouterr().out.strip().splitlines()[-1])


def _audio_de_clique(at, n_batidas=60, lag_frames=21):
    """Rajadas de ruído exatamente a cada `lag_frames` janelas de onset —
    batida cravada (≈123 BPM em SR/HOP da casa)."""
    rng = np.random.default_rng(7)
    y = np.zeros(n_batidas * lag_frames * at.HOP + at.N_FFT, dtype=np.float32)
    for b in range(n_batidas):
        i = b * lag_frames * at.HOP
        y[i:i + at.HOP] = rng.standard_normal(at.HOP).astype(np.float32)
    return y


def test_script_emite_veredito_confiavel_para_batida_cravada(monkeypatch, capsys):
    at = _analisar_trilha()
    bpm = int(round(60.0 * (at.SR / at.HOP) / 21))
    saida = _saida_do_main(at, monkeypatch, capsys, _audio_de_clique(at),
                           "--bpm-travado", str(bpm))
    assert isinstance(saida["confianca_batida"], float)
    assert saida["batida_confiavel"] is True
    assert saida["confianca_batida"] >= at.LIMIAR_CONFIANCA


def test_script_nao_finge_batida_em_pad_ambiente(monkeypatch, capsys):
    """Ruído com swell lento = o "curva lisa" da bancada (música ambiente sem
    pulso). Um tom puro NÃO serve de caso negativo: o leakage espectral do FFT
    com hop fixo cria um fluxo periódico artificial que engana qualquer régua
    de autocorrelação — medido aqui: seno 220 Hz dá confiança 1.0."""
    at = _analisar_trilha()
    rng = np.random.default_rng(11)
    t = np.arange(at.SR * 20) / float(at.SR)
    pad = (rng.standard_normal(at.SR * 20) *
           (0.5 + 0.4 * np.sin(2 * np.pi * 0.07 * t))).astype(np.float32)
    saida = _saida_do_main(at, monkeypatch, capsys, pad)
    assert saida["batida_confiavel"] is False
    assert saida["confianca_batida"] < at.LIMIAR_CONFIANCA
