# -*- coding: utf-8 -*-
"""Fixtures compartilhadas dos testes do Diretor Criativo.

Testes ISOLADOS: não dependem da medição dos vídeos (usam receita/takes SINTÉTICOS).
Onde os styledna medidos existem em saida/, alguns testes fazem asserções extras.
"""
from __future__ import annotations

import random
import sys
from pathlib import Path

import pytest

# repo root no sys.path (funciona rodando de qualquer diretório)
RAIZ = Path(__file__).resolve().parents[3]
if str(RAIZ) not in sys.path:
    sys.path.insert(0, str(RAIZ))

from brain.diretor_criativo import esquema  # noqa: E402
from brain.diretor_criativo.gramatica import Take  # noqa: E402

SAIDA = RAIZ / "docs" / "diretor-criativo" / "saida"


@pytest.fixture
def receita():
    """Receita sintética no formato styledna (valida em esquema.validar_styledna).
    Números escolhidos pra parecer uma assinatura de festa: variação alta, síncope alta,
    hero no drop, rajadas em fill."""
    fonte = "sintético de teste"
    dna = {
        "tipo": "teste_festa", "fonte": "sintetico", "n_videos": 3,
        "duracoes": esquema.bloco(fonte, mediana_s=0.5, media_s=0.8, p10_s=0.15,
                                  p90_s=1.8, cv=0.9, mediana_beats=1.0, p10_beats=0.3,
                                  p90_beats=3.6),
        "repeticao": esquema.bloco(fonte, run_max=3, taxa_pares_similares=0.2,
                                   tolerancia_frac=0.15),
        "bursts": esquema.bloco(fonte, n=12, taxa_por_min=1.5, frac_em_fill=0.7,
                                limiar_dur_rel=0.5, limiar_run=3),
        "heroes": esquema.bloco(fonte, n=20, taxa_por_min=2.0, frac_no_drop=0.5,
                                limiar_dur_rel=2.0),
        "arco": esquema.bloco(fonte, densidade_por_terco_cpm=[40.0, 60.0, 50.0],
                              densidade_por_secao_cpm={"pre_drop": 45.0, "drop": 60.0,
                                                       "fade": 35.0}),
        "microtiming": esquema.bloco(fonte, frac_no_grid=0.25, frac_antecipado=0.4,
                                     frac_atrasado=0.35, offset_ms_p50=5.0,
                                     offset_ms_abs_p50=100.0, offset_ms_p10=-160.0,
                                     offset_ms_p90=170.0, limiar_grid_ms=40.0),
        "respiros": esquema.bloco(fonte, n_pos_burst=6, frac_burst_seguido=0.5,
                                  dur_mediana_s=1.5, limiar_dur_rel=1.5),
        "slowmo": {"status": "nao_medido", "fonte": "stub_v2"},
    }
    assert esquema.validar_styledna(dna) == []
    return dna


def _musica_base():
    return {"bpm": 124, "fase_s": 0.1, "dur_s": 100.0, "drop_s": 42.0,
            "secoes": {"pre_drop": [0.0, 42.0], "drop": [42.0, 75.0],
                       "fade": [75.0, 100.0]},
            "fills": [{"t": 20.0}, {"t": 40.0}, {"t": 60.0}, {"t": 80.0}]}


def _onsets_densos(dur: float, passo: float, t0: float) -> list[float]:
    """Onsets sintéticos DENSOS (espaçamento < janela de busca da ancoragem): garantem
    que TODO corte tem um onset alcançável na janela — os testes exercitam a REGRA de
    ancoragem, não a detecção musical (essa é testada em onsets_musicais)."""
    out, t = [], t0
    while t < dur:
        out.append(round(t, 4))
        t += passo
    return out


@pytest.fixture
def musica():
    """Música sintética COM onsets por camada (contrato novo, 09/jul): corte fora do
    grid só existe cravado em onset real — sem onsets o gerador é fail-closed (tudo
    no beat; ver fixture musica_sem_onsets)."""
    m = _musica_base()
    m["onsets_harmonicos"] = _onsets_densos(m["dur_s"], 0.12, 0.15)
    m["onsets_rapidos"] = _onsets_densos(m["dur_s"], 0.11, 0.05)
    return m


@pytest.fixture
def musica_sem_onsets():
    """Mesma música, SEM análise de onsets — o gerador deve fail-closed (tudo no beat,
    nada de síncope inventada)."""
    return _musica_base()


@pytest.fixture
def takes_ricos():
    """Takes sintéticos COM fps/mag/peak — exercitam a gramática inteira (slow-mo/ramp)."""
    rng = random.Random(42)
    out = []
    for i in range(120):
        out.append(Take(
            id=f"T{i}", dur_s=round(rng.uniform(0.6, 6.0), 2),
            fps_origem=rng.choice([30, 30, 50, 60, 120]),
            mag_media=round(rng.uniform(0.05, 1.0), 2),
            peak_frac=round(rng.uniform(0.2, 0.9), 2),
            nota_juiz=round(rng.uniform(0.0, 1.0), 2),
            tema=rng.choice(["palco", "plateia", "dj", "detalhe"]),
            gente=rng.choice([True, False]),
            janela_in_s=round(rng.uniform(0.0, 10.0), 2)))
    return out


@pytest.fixture
def takes_pobres():
    """Takes sem fps/mag/peak (como o manifest real de hoje) — slow-mo/ramp bloqueados."""
    rng = random.Random(7)
    out = []
    for i in range(80):
        out.append(Take(id=f"P{i}", dur_s=round(rng.uniform(0.5, 5.0), 2),
                        nota_juiz=round(rng.uniform(0.0, 1.0), 2),
                        janela_in_s=round(rng.uniform(0.0, 8.0), 2)))
    return out
