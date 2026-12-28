# -*- coding: utf-8 -*-
"""Teste da HIERARQUIA DA MÚSICA: intensidade de cada drop = energia da seção na trilha,
medida REUSANDO `analisar_trilha.rms_curva` (import por caminho). Sinal SINTÉTICO (numpy),
sem ffmpeg — a seção mais forte tem que dar a intensidade maior.
"""
from __future__ import annotations

import numpy as np

from brain.diretor_criativo import intensidade_drops as idrop


def _sinal_duas_secoes(sr=22050, dur_a=2.0, dur_b=2.0, amp_a=0.1, amp_b=0.8):
    """Ruído branco em 2 blocos: [0, dur_a) fraco, [dur_a, dur_a+dur_b) forte."""
    rng = np.random.default_rng(0)
    a = (amp_a * rng.standard_normal(int(sr * dur_a))).astype(np.float32)
    b = (amp_b * rng.standard_normal(int(sr * dur_b))).astype(np.float32)
    return np.concatenate([a, b])


def test_secao_mais_forte_da_intensidade_maior():
    sr = 22050
    y = _sinal_duas_secoes(sr, 2.0, 2.0, amp_a=0.1, amp_b=0.8)
    dur = len(y) / sr
    drops = [0.0, 2.0]                       # drop 1 na seção fraca, drop 2 na forte
    inten = idrop.medir_intensidade(y, sr, drops, dur)
    assert len(inten) == 2
    assert inten[1] > inten[0], f"seção forte devia vencer: {inten}"
    assert abs(max(inten) - 1.0) < 1e-6      # normalizado: a mais forte vira ~1.0


def test_intensidade_ordem_invertida():
    """Se a seção forte vem PRIMEIRO, a intensidade maior é a do 1º drop (hierarquia
    segue a energia, não a posição)."""
    sr = 22050
    y = _sinal_duas_secoes(sr, 2.0, 2.0, amp_a=0.9, amp_b=0.15)
    dur = len(y) / sr
    inten = idrop.medir_intensidade(y, sr, [0.0, 2.0], dur)
    assert inten[0] > inten[1], f"drop 1 (seção forte) devia vencer: {inten}"


def test_enriquecer_drops_sem_audio_nao_levanta():
    """enriquecer_drops com caminho inválido não levanta: devolve a música com aviso."""
    m = {"drop_s": 10.0, "dur_s": 30.0}
    out = idrop.enriquecer_drops(m, r"C:\nao\existe\trilha.wav")
    assert "_aviso_intensidade" in out
