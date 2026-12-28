# -*- coding: utf-8 -*-
"""Contrato da fronteira do Burst: o painel repassa os frames e o host os usa.

O plano nasce em frames no motor; se a ponte (livre.js) ou o host (editar.jsx)
voltarem a trabalhar so em segundos, a duracao volta a oscilar em 23,976 fps.
"""
import io
import os
import re

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _ler(rel):
    return io.open(os.path.join(RAIZ, rel), encoding="utf-8").read()


def _corpo(fonte, nome):
    m = re.search(r"function " + nome + r"\([^)]*\) \{([\s\S]*?)\n\}", fonte)
    assert m, nome + " nao encontrada"
    return m.group(1)


def test_painel_repassa_frames_do_plano():
    livre = _ler("extension-vibe/js/v4/livre.js")
    m = re.search(r"function inserir\(insercoes, dumpEsperado\) \{([\s\S]*?)\n  \}", livre)
    assert m, "livre.js::inserir nao encontrada"
    assert "t_f" in m.group(1) and "dur_f" in m.group(1)


def test_host_posiciona_por_ticks_do_frame():
    editar = _ler("jsx/editar.jsx")
    corpo = _corpo(editar, "editarInserirClipes")
    assert "timebase" in corpo, "posicao tem que sair de seq.timebase (ticks por frame)"
    assert "t_f" in corpo


def test_host_fecha_subclipe_pela_duracao_em_frames():
    editar = _ler("jsx/editar.jsx")
    corpo = _corpo(editar, "_editarCriarSubclipVideo")
    assert "dur_f" in corpo and ".ticks" in corpo


def test_host_limita_pelo_fim_real_da_midia_nao_pelo_out_marcado():
    # Vivido 02/09: master com OUT marcado no monitor de origem (156,8f de 312f)
    # encolhia todo corte do Burst pra 3f. getOutPoint(1) e o OUT marcado; o fim
    # do arquivo mora em Column.Intrinsic.MediaDuration (ticks).
    editar = _ler("jsx/editar.jsx")
    corpo = re.sub(r"//[^\n]*", "", _corpo(editar, "_editarFimMidia"))  # so codigo
    assert "Column.Intrinsic.MediaDuration" in corpo
    assert corpo.index("Column.Intrinsic.MediaDuration") < corpo.index("getOutPoint"), \
        "getOutPoint(1) so pode ser o ultimo recurso"
