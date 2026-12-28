# -*- coding: utf-8 -*-
"""Testes do adaptador de manifest: tolerância a campos ausentes + derivações."""
from __future__ import annotations

import os

from brain.diretor_criativo import adaptador_manifest as adap

MANIFEST_REAL = r"C:\Users\editor\Downloads\DECUPADO_OURO_manifest.json"


def test_manifest_minimo_sem_campos_extras():
    man = {"sequencia": {"fps": 29.97},
           "takes": [
               {"src": "A", "in": 1.0, "out": 3.0, "score": 2.0, "sujeito": "pessoas dançando"},
               {"src": "B", "in": 0.0, "out": 1.5, "score": 1.0, "local": "palco"},
               {"src": "C", "in": 5.0, "out": 4.0},   # janela inválida (out<in) -> descarta
           ]}
    takes, info = adap.takes_do_manifest(man)
    assert info["n_takes"] == 2 and info["n_descartados"] == 1
    a, b = takes
    assert a.dur_s == 2.0 and a.janela_in_s == 1.0
    assert a.gente is True                    # 'pessoas' no sujeito
    assert a.fps_origem is None               # não vem no manifest -> None (fail-closed)
    assert a.peak_frac is None and a.mag_media is None
    # nota normalizada 0..1 (score 2.0 é o maior -> 1.0; 1.0 é o menor -> 0.0)
    assert a.nota_juiz == 1.0 and b.nota_juiz == 0.0
    assert b.tema == "palco"
    assert "fps_origem" in info["campos_ausentes_comuns"]


def test_take_sem_in_out_nao_derruba():
    man = {"takes": [{"src": "X"}, {"src": "Y", "in": 0.0, "out": 2.0}]}
    takes, info = adap.takes_do_manifest(man)
    assert info["n_takes"] == 1  # X descartado, Y fica


def test_manifest_vazio_ou_ruim():
    assert adap.takes_do_manifest({})[0] == []
    assert adap.takes_do_manifest({"takes": "isso não é lista"})[0] == []


def test_manifest_carrega_sinais_de_emenda_e_posicao_opcional():
    man = {
        "resolucoes": {"C:/orig/P1.MOV": [3840, 2160]},
        "takes": [{
            "src": "P1", "in": 0, "out": 2, "score": 1,
            "direcao": "direita", "movimento": "pan", "mov_intensidade": "alta",
            "enquadramento": "medio", "conteudo": "dj", "ocupacao": "cheio",
            "pos_sujeito": {"x": 0.25, "y": 0.6},
        }],
    }
    take = adap.takes_do_manifest(man)[0][0]
    assert (take.src_w, take.src_h) == (3840, 2160)
    assert take.direcao == "direita" and take.movimento == "pan"
    assert take.enq == "medio" and take.conteudo == "dj"
    assert take.pos_sujeito == (0.25, 0.6)


def test_carregar_arquivo_inexistente_nao_levanta():
    takes, info = adap.carregar(r"C:\nao\existe\manifest.json")
    assert takes == [] and "erro" in info


def test_manifest_real_se_presente():
    if not os.path.isfile(MANIFEST_REAL):
        return  # sem o manifest real neste ambiente — pula
    takes, info = adap.carregar(MANIFEST_REAL)
    assert info["n_takes"] > 50
    assert all(0.0 <= t.nota_juiz <= 1.0 for t in takes if t.nota_juiz is not None)
    assert all(t.dur_s > 0 for t in takes)
    assert "fps_origem" in info["campos_ausentes_comuns"]
