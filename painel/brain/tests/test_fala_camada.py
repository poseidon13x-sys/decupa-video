# -*- coding: utf-8 -*-
"""Contrato do aplicador puro de fala sobre qualquer montagem."""
from __future__ import annotations

from copy import deepcopy
from inspect import signature

import pytest

from brain.editar.audio_acabamento import REDUCAO_DB
from brain.editar.fala_camada import (
    anti_drop,
    aplicar_fala,
    cobertura_mista,
    desaceleracao,
)


FPS = 30.0


def _bloco(src, inicio, fim, *, destino=None, texto=None):
    palavra = {"word": texto or src, "start": inicio, "end": fim}
    return {
        "src": src,
        "in_s": inicio,
        "out_s": fim,
        "palavras": [palavra],
        "texto": palavra["word"],
        "destino": destino,
    }


def _bloco_palavras(src, itens, *, destino=None):
    """Bloco word-level; item = (word, start, end) ou (word, start, end, fora)."""
    palavras = []
    for item in itens:
        palavra = {"word": item[0], "start": item[1], "end": item[2]}
        if len(item) > 3 and item[3]:
            palavra["fora"] = True
        palavras.append(palavra)
    mantidas = [p for p in palavras if not p.get("fora")]
    ref = mantidas or palavras
    return {
        "src": src,
        "in_s": ref[0]["start"],
        "out_s": ref[-1]["end"],
        "palavras": palavras,
        "texto": " ".join(p["word"].strip() for p in mantidas),
        "destino": destino,
    }


def _roteiro(blocos, teto_s=30.0):
    return {"teto_s": teto_s, "blocos": blocos, "favoritos": []}


def _base():
    return [
        {"orig": "B-roll A.mov", "in": 0.0, "out": 2.0,
         "start": 0.0, "end": 2.0, "dur_timeline_s": 2.0,
         "track": 0, "audio": "nenhum", "take_id": "A",
         "movimento": "corte", "ritmo": None},
        {"orig": "B-roll B.mov", "in": 3.0, "out": 5.0,
         "start": 0.0, "end": 2.0, "dur_timeline_s": 2.0,
         "track": 2, "audio": "nenhum", "take_id": "B",
         "movimento": "corte", "ritmo": None},
    ]


def _aplicar(base, roteiro, fps=FPS, **kwargs):
    return aplicar_fala(
        base, roteiro,
        musica={"offset_timeline": 0.0, "fim_timeline": 60.0},
        fps=fps, beat=0.5, **kwargs)


@pytest.mark.parametrize("fps", [30.0, 59.94])
def test_fala_verbatim_em_trilha_propria_ordem_contigua_e_frame_exata(fps):
    roteiro = _roteiro([
        _bloco("Fala 1.mov", 1.0, 2.0, texto="primeiro"),
        _bloco("Fala 2.mov", 4.0, 5.5, texto="segundo"),
    ])

    resultado = _aplicar(_base(), roteiro, fps=fps)
    falas = [c for c in resultado["clips"] if c["audio"] == "fala"]

    assert [c["orig"] for c in falas] == ["Fala 1.mov", "Fala 2.mov"]
    assert {c["track"] for c in falas} == {3}
    assert all(c["track"] not in {0, 2} for c in falas)
    assert falas[0]["_start_f"] + falas[0]["_dur_f"] == falas[1]["_start_f"]
    assert falas[0]["end"] == falas[1]["start"]
    for clip in falas:
        assert clip["_start_f"] == round(clip["start"] * fps)
        assert clip["_start_f"] + clip["_dur_f"] == round(clip["end"] * fps)
        assert clip["in"] * fps == pytest.approx(round(clip["in"] * fps))
        assert clip["out"] * fps == pytest.approx(round(clip["out"] * fps))


def test_montagem_base_permanece_intacta_e_a_camada_e_aditiva():
    base = _base()
    antes = deepcopy(base)

    resultado = _aplicar(base, _roteiro([_bloco("Fala.mov", 1.0, 2.0)]))

    assert base == antes
    assert resultado["clips"][:len(base)] == antes
    assert len(resultado["clips"]) == len(base) + 1


def test_ducking_reusa_assinatura_e_une_vao_menor_que_dois_segundos():
    roteiro = _roteiro([
        _bloco("Fala 1.mov", 0.0, 1.0, destino=10.0),
        _bloco("Fala 2.mov", 0.0, 1.0, destino=12.0),
    ])

    resultado = _aplicar(_base(), roteiro)

    assert resultado["zonas_fala"] == [[10.0, 11.0], [12.0, 13.0]]
    assert len(resultado["ducking"]) == 4
    assert [k["db"] for k in resultado["ducking"]] == [0.0, REDUCAO_DB,
                                                           REDUCAO_DB, 0.0]
    assert resultado["ducking"][0]["t"] == pytest.approx(7.5)
    assert resultado["ducking"][2]["t"] == pytest.approx(13.0)


def test_fidelidade_todo_clip_vem_de_bloco_real_e_nada_cai_fora_das_zonas():
    blocos = [
        _bloco("Fonte A.mov", 3.0, 4.0, destino=2.0, texto="fala real A"),
        _bloco("Fonte B.mov", 8.0, 9.0, destino=8.0, texto="fala real B"),
    ]

    resultado = _aplicar([], _roteiro(blocos))
    falas = [c for c in resultado["clips"] if c["audio"] == "fala"]
    referencias_reais = {
        (b["src"], b["in_s"], b["out_s"], f"fala:{b['src']}#{b['in_s']}")
        for b in blocos
    }

    assert {(c["orig"], c["in"], c["out"], c["take_id"]) for c in falas} \
        == referencias_reais
    assert [(c["start"], c["end"]) for c in falas] == [tuple(z) for z in
                                                           resultado["zonas_fala"]]


def test_ancora_move_tudo_e_destino_reancora_so_o_bloco_marcado():
    roteiro = _roteiro([
        _bloco("Fala 1.mov", 0.0, 1.0),
        _bloco("Fala 2.mov", 0.0, 1.0, destino=5.0),
        _bloco("Fala 3.mov", 0.0, 0.5),
    ])

    resultado = _aplicar([], roteiro, ancora=7.0)
    falas = [c for c in resultado["clips"] if c["audio"] == "fala"]

    assert [(c["start"], c["end"]) for c in falas] == [
        (7.0, 8.0), (12.0, 13.0), (13.0, 13.5),
    ]
    assert resultado["zonas_fala"] == [[7.0, 8.0], [12.0, 13.0], [13.0, 13.5]]


def test_estouro_do_teto_nao_trava_e_vira_aviso_leigo():
    resultado = _aplicar(
        [], _roteiro([_bloco("Fala.mov", 0.0, 2.0)], teto_s=1.0))

    assert len(resultado["clips"]) == 1
    assert resultado["avisos"]
    assert "teto" in resultado["avisos"][0].lower()


def test_palavra_riscada_no_meio_vira_dois_clips_sem_gap():
    bloco = _bloco_palavras("Fala.mov", [
        ("um", 1.0, 1.4),
        ("dois", 1.4, 2.0, True),   # riscada: sai do áudio
        ("três", 2.0, 2.4),
    ])

    resultado = _aplicar(_base(), _roteiro([bloco]))
    falas = [c for c in resultado["clips"] if c["audio"] == "fala"]

    assert len(falas) == 2
    # o tempo da palavra riscada (1.4→2.0) é EXCLUÍDO: os runs se encostam
    assert falas[0]["in"] == 1.0 and falas[0]["out"] == 1.4
    assert falas[1]["in"] == 2.0 and falas[1]["out"] == 2.4
    assert falas[0]["end"] == falas[1]["start"]                    # 0 gap
    assert falas[0]["_start_f"] + falas[0]["_dur_f"] == falas[1]["_start_f"]
    assert resultado["zonas_fala"] == [[0.0, 0.4], [0.4, 0.8]]
    # take_id inclui o índice do run pra não colidir
    assert falas[0]["take_id"] == "fala:Fala.mov#1.0~0"
    assert falas[1]["take_id"] == "fala:Fala.mov#1.0~1"
    # ducking cobre a fala inteira (runs contíguos se fundem)
    assert resultado["ducking"]


def test_sem_risco_saida_identica_take_id_sem_indice():
    bloco = _bloco_palavras("Fala.mov", [
        ("um", 1.0, 1.4),
        ("dois", 1.4, 2.0),
        ("três", 2.0, 2.4),
    ])

    resultado = _aplicar(_base(), _roteiro([bloco]))
    falas = [c for c in resultado["clips"] if c["audio"] == "fala"]

    assert len(falas) == 1
    assert falas[0]["in"] == 1.0 and falas[0]["out"] == 2.4
    assert falas[0]["take_id"] == "fala:Fala.mov#1.0"   # sem "~", regressão
    assert resultado["zonas_fala"] == [[0.0, 1.4]]


def test_extensoes_editoriais_documentadas_mas_ainda_nao_implementadas():
    assert str(signature(cobertura_mista)) == \
        "(clips, zonas_fala, *, beat, perfil=None, janelas_grade=None)"
    assert str(signature(desaceleracao)) == \
        "(clips, zonas_fala, *, fps, beat, perfil=None)"
    assert str(signature(anti_drop)) == \
        "(roteiro, *, musica, fps, ancora=0.0, perfil=None)"
    pytest.xfail(
        "cobertura mista, desaceleração e anti-drop dependem do contrato "
        "editorial da próxima extensão; o núcleo seguro não deve simulá-las")
