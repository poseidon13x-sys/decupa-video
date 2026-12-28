# -*- coding: utf-8 -*-
"""Texto do roteiro escrito pelo código (fala 2.0, F3): brain/falas/roteiro_md.py."""
from __future__ import annotations

import pytest

from brain.falas import roteiro_md as MD


def _prop():
    return {
        "partes": [{"id": "p1", "rotulo": "Abertura"}, {"id": "p2", "rotulo": "Meio"},
                   {"id": "p3", "rotulo": "Fecho"}],
        "blocos": [
            {"ordem": 2, "parte": "p2", "trecho_id": "f1.bbb.0", "trechoId": "f1.bbb.0", "src": "C0102",
             "in_s": 74.9, "dur_s": 6.94, "pessoa": "Pessoa 2", "texto": 'ela disse "sim"; e riu'},
            {"ordem": 1, "parte": "p1", "trecho_id": "f1.aaa.0", "trechoId": "f1.aaa.0",
             "src": "D:/brutos/C0101.MP4", "in_s": 14.2, "dur_s": 11.06, "pessoa": "Pessoa 1",
             "texto": "a gente se conheceu na faculdade."},
            {"ordem": 3, "parte": "zz", "papel": "extra", "trecho_id": "f2.ccc.0", "trechoId": "f2.ccc.0",
             "src": "LAPELA", "in_s": 3725.0, "dur_s": 2.0, "pessoa": "", "texto": "obrigado a todos."},
        ],
    }


def test_md_partes_em_maiusculas_e_link_fala():
    texto = MD.md(_prop())
    linhas = texto.split("\n")
    assert linhas[0] == "### ABERTURA"
    assert linhas[1] == "- «a gente se conheceu na faculdade.» [Pessoa 1 · C0101 0:14 · 11,1 s](fala:f1.aaa.0)"
    assert "### MEIO" in linhas and "### FECHO" not in linhas      # parte vazia não aparece
    assert "- «ela disse \"sim\"; e riu» [Pessoa 2 · C0102 1:14 · 6,9 s](fala:f1.bbb.0)" in linhas
    # bloco de parte desconhecida vai para o fim, sob o próprio papel
    assert linhas[-2] == "### EXTRA"
    assert linhas[-1] == "- «obrigado a todos.» [Pessoa não identificada · LAPELA 1:02:05 · 2,0 s](fala:f2.ccc.0)"


def test_texto_puro_sem_link_nem_metadado():
    t = MD.texto_puro(_prop())
    assert "fala:" not in t and "·" not in t
    assert t.split("\n")[:2] == ["ABERTURA", "a gente se conheceu na faculdade."]


def test_exportar_md_txt_csv():
    p = _prop()
    assert MD.exportar(p, "md") == MD.md(p)
    assert MD.exportar(p, "TXT") == MD.texto_puro(p)
    csv = MD.exportar(p, "csv").split("\n")
    assert csv[0] == "ordem;parte;pessoa;clipe;in_s;out_s;dur_s;trecho_id;texto"
    assert csv[1].startswith("1;Abertura;Pessoa 1;C0101;14.200;")
    assert csv[2].endswith(';f1.bbb.0;"ela disse ""sim""; e riu"')
    with pytest.raises(ValueError):
        MD.exportar(p, "docx")


def test_formatos_de_tempo():
    assert MD.tempo(0) == "0:00" and MD.tempo(59.99) == "0:59" and MD.tempo(61) == "1:01"
    assert MD.tempo(3600) == "1:00:00"
    assert MD.segundos(11.06) == "11,1 s" and MD.segundos(0.04) == "0,0 s"
    assert MD.md({"blocos": []}) == ""
