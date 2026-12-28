# -*- coding: utf-8 -*-
"""Resolucao do original pela extensao REAL do disco (mov, mp4, mxf, ...).

Roda com:  py -3.12 -m pytest brain/tests/test_formatos.py -q
"""
import os

import pytest

from brain import formatos as FMT


@pytest.fixture(autouse=True)
def _sem_cache():
    """O indice de pasta e cacheado por processo; cada teste comeca limpo."""
    FMT.limpar_cache()
    yield
    FMT.limpar_cache()


def _tocar(pasta, nome):
    open(os.path.join(str(pasta), nome), "w").close()


def test_resolve_mp4_minusculo(tmp_path):
    _tocar(tmp_path, "C0001.mp4")
    assert FMT.nome_original(str(tmp_path), "C0001") == "C0001.mp4"


def test_resolve_mp4_maiusculo(tmp_path):
    """Mesma camera grava .MP4; a comparacao e insensivel a caixa."""
    _tocar(tmp_path, "C0001.MP4")
    assert FMT.nome_original(str(tmp_path), "C0001") == "C0001.MP4"


def test_devolve_a_caixa_REAL_do_disco(tmp_path):
    """No Mac o filesystem e sensivel a caixa: devolver '.mov' pra um '.MOV'
    deixaria a midia offline. Vale o nome como esta gravado."""
    _tocar(tmp_path, "P1054193.MOV")
    assert FMT.nome_original(str(tmp_path), "P1054193") == "P1054193.MOV"


def test_prefere_o_que_existe_em_disco(tmp_path):
    """So o .mxf existe: nao pode chutar .MOV so porque vem antes na lista."""
    _tocar(tmp_path, "A003C001.mxf")
    assert FMT.nome_original(str(tmp_path), "A003C001") == "A003C001.mxf"


def test_sem_nada_em_disco_cai_no_MOV(tmp_path):
    """Manifesto legado apontando pra midia ausente/offline nao muda de
    comportamento — segue reconstruindo .MOV como sempre fez."""
    assert FMT.nome_original(str(tmp_path), "P1054193") == "P1054193.MOV"


def test_pasta_inexistente_nao_levanta(tmp_path):
    sumida = str(tmp_path / "nao_existe")
    assert FMT.nome_original(sumida, "X") == "X.MOV"


def test_cobre_os_formatos_de_camera_de_evento(tmp_path):
    """Cada extensao da lista resolve sozinha na sua propria pasta."""
    for i, ext in enumerate(FMT.EXTENSOES_VIDEO):
        sub = tmp_path / ("p%02d" % i)
        sub.mkdir()
        _tocar(sub, "CLIP" + ext)
        assert FMT.nome_original(str(sub), "CLIP") == "CLIP" + ext


def test_mov_ganha_de_mp4_quando_os_dois_existem(tmp_path):
    """Proxy .mp4 ao lado do original .mov: a ordem da lista desempata e o
    comportamento fica deterministico."""
    _tocar(tmp_path, "P1.mov")
    _tocar(tmp_path, "P1.mp4")
    assert FMT.nome_original(str(tmp_path), "P1") == "P1.mov"


# --- o dicionario `originais` continua sendo a fonte primaria ---

def test_manifesto_com_originais_nao_chega_no_fallback(tmp_path, monkeypatch):
    """`originais` e a verdade: com ele preenchido o disco nem e consultado."""
    from brain.editar import diretor as D

    def _explode(*a, **k):
        raise AssertionError("fallback de extensao nao devia ter sido chamado")

    monkeypatch.setattr(FMT, "nome_original", _explode)
    man = {
        "originais_dir": str(tmp_path),
        "originais": {"P1": "G:/evento/P1.mp4"},
        "resolucoes": {},
        "takes": [{"src": "P1", "in": 0.0, "out": 2.0, "pilha": "ouro", "score": 1.0}],
    }

    pool, _ = D.pool_movimento(man, pilhas=("ouro",))

    assert pool[0]["orig"] == "G:/evento/P1.mp4"


def test_sem_originais_o_diretor_acha_a_extensao_real(tmp_path):
    """Manifesto legado (sem `originais`) com material .MP4 parava offline."""
    from brain.editar import diretor as D

    _tocar(tmp_path, "C0001.MP4")
    man = {
        "originais_dir": str(tmp_path),
        "resolucoes": {},
        "takes": [{"src": "C0001", "in": 0.0, "out": 2.0, "pilha": "ouro", "score": 1.0}],
    }

    pool, _ = D.pool_movimento(man, pilhas=("ouro",))

    assert pool[0]["orig"].endswith("/C0001.MP4")
