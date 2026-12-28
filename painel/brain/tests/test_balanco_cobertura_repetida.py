# -*- coding: utf-8 -*-
"""O painel dizia "sem repetir take" quando o fim da música era coberto repetindo."""
from brain.editar.diretor import _balanco


def _clip(take_id):
    return {"take_id": take_id, "orig": "a.mp4", "in": 0.0, "out": 1.0}


def test_cobertura_repetida_conta_como_repeticao():
    clips = [_clip("a#0"), _clip("a#cobertura-repetida"), _clip("a#cobertura-repetida")]
    assert _balanco({"repetir": True}, clips, [])["repetidos"] == 2


def test_cobertura_com_take_novo_nao_conta():
    assert _balanco({}, [_clip("a#0"), _clip("b#cobertura")], [])["repetidos"] == 0
