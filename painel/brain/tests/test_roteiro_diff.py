# -*- coding: utf-8 -*-
"""«mudou: …» entre propostas (fala 2.0, F3): brain/falas/roteiro_diff.py."""
from __future__ import annotations

from brain.falas import roteiro_diff as RD


def _b(ordem, tid, pessoa, papel, texto, dur=5.0):
    return {"ordem": ordem, "trecho_id": tid, "trechoId": tid, "pessoa": pessoa,
            "pessoa_id": "f::" + pessoa, "papel": papel, "texto": texto, "dur_s": dur}


PARTES = [{"id": "a", "rotulo": "Abertura", "papel": "abertura"}, {"id": "m", "rotulo": "Meio", "papel": "meio"},
          {"id": "f", "rotulo": "Fecho", "papel": "fecho"}]


def _p(blocos):
    return {"partes": PARTES, "blocos": blocos, "duracao_s": sum(b["dur_s"] for b in blocos)}


def test_sem_anterior_nao_mudou_nada():
    assert RD.mudou(None, _p([_b(1, "t1", "Ana", "abertura", "oi.")])) == []


def test_pessoa_saiu_fala_subiu_e_fecho_so_uma():
    antes = _p([_b(1, "t1", "Ana", "abertura", "Tudo começou cedo."),
                _b(2, "t2", "Beto", "meio", "Foi um dia bonito."),
                _b(3, "t3", "Caio", "fecho", "Isso representa tudo pra mim."),
                _b(4, "t4", "Duda", "fecho", "Obrigada a todos.")])
    depois = _p([_b(1, "t1", "Ana", "abertura", "Tudo começou cedo."),
                 _b(2, "t3", "Caio", "meio", "Isso representa tudo pra mim."),
                 _b(3, "t4", "Duda", "fecho", "Obrigada a todos.")])
    frases = RD.mudou(antes, depois)
    assert frases[0] == "Beto saiu"
    assert "Caio «isso representa tudo» subiu pro meio" in frases
    assert "fecho só Duda" in frases
    assert "ficou 5 s mais curto" in frases


def test_entrou_desceu_encurtou_e_ordem():
    antes = _p([_b(1, "t1", "Ana", "abertura", "Tudo começou cedo."),
                _b(2, "t2", "Ana", "meio", "Depois a gente dançou.", 6.0),
                _b(3, "t5", "Ana", "meio", "E aí veio a festa.")])
    depois = _p([_b(1, "t1", "Ana", "abertura", "Tudo começou cedo."),
                 _b(2, "t5", "Ana", "meio", "E aí veio a festa."),
                 _b(3, "t2", "Ana", "meio", "a gente dançou.", 4.5),
                 _b(4, "t9", "Ana", "fecho", "Valeu demais."),
                 _b(5, "t7", "Eva", "fecho", "Foi perfeito.")])
    frases = RD.mudou(antes, depois)
    assert "Eva entrou" in frases
    assert "entrou «valeu demais» (Ana)" in frases
    assert "Ana «a gente dançou» ficou mais curta" in frases
    assert "ordem mudou no meio" in frases
    mov = _p([_b(1, "t5", "Ana", "fecho", "E aí veio a festa.")])
    assert "Ana «e aí veio» desceu pro fecho" in RD.mudou(_p([_b(1, "t5", "Ana", "abertura", "E aí veio a festa.")]), mov)
