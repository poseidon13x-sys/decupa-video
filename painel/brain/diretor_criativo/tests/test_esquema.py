# -*- coding: utf-8 -*-
"""Testes do esquema: classificação por tipo (tolerante ao sufixo _1), bloco e validação."""
from __future__ import annotations

import glob
import json
import os

from brain.diretor_criativo import esquema
from brain.diretor_criativo.tests.conftest import SAIDA

DIR_VIDEOS = r"C:\Users\editor\Desktop\MATERIAIS PORTFOLIO\VERSOES REDUZIDAS PARA ANALISE"


def test_tipo_de_exato_e_com_sufixo():
    assert esquema.tipo_de("REFERENCIA INSTITUCIONAL 01") == "institucional"
    # reduzidas trazem _1 no fim; deve casar a chave sem _1
    assert esquema.tipo_de("REFERENCIA FESTA ELETRONICA 01_1") == "festa_eletronica"
    # sufixo duplo _1_1: tira UM _1 e casa a chave que termina em _1
    assert esquema.tipo_de("REFERENCIA FESTA ELETRONICA 09_1_1") == "festa_eletronica"
    assert esquema.tipo_de("REFERENCIA FORMATURA 02_1_1") == "formatura"
    assert esquema.tipo_de("arquivo que nao existe") == "desconhecido"


def test_todos_os_videos_da_pasta_classificam():
    """Se o corpus existe, TODOS os 18 devem cair num tipo conhecido (nenhum 'desconhecido')."""
    import pytest

    if not os.path.isdir(DIR_VIDEOS):
        pytest.skip("corpus externo ausente: pasta do acervo não existe neste ambiente")
    vids = glob.glob(os.path.join(DIR_VIDEOS, "*.mp4"))
    if not vids:
        pytest.skip("corpus externo ausente: pasta do acervo existe mas está sem os MP4 reduzidos")
    from collections import Counter
    c = Counter(esquema.tipo_de(os.path.splitext(os.path.basename(v))[0]) for v in vids)
    assert c.get("desconhecido", 0) == 0, f"vídeos sem tipo: {c}"
    assert c["festa_eletronica"] == 9  # prioritário


def test_bloco_carimba_fonte_e_calibravel():
    b = esquema.bloco("minha fonte", cv=0.5)
    assert b["fonte"] == "minha fonte" and b["calibravel"] is True and b["cv"] == 0.5


def test_validar_styledna_pega_bloco_sem_fonte():
    dna = {"duracoes": {"cv": 0.5}}  # sem fonte/calibravel e faltando blocos
    problemas = esquema.validar_styledna(dna)
    assert any("duracoes" in p for p in problemas)
    assert any("bursts" in p for p in problemas)


def test_styledna_medidos_no_disco_validam():
    """Se a medição já rodou, os styledna emitidos devem passar na validação."""
    arquivos = glob.glob(str(SAIDA / "styledna_*.json"))
    for p in arquivos:
        dna = json.load(open(p, encoding="utf-8"))
        assert esquema.validar_styledna(dna) == [], f"{os.path.basename(p)} inválido"
