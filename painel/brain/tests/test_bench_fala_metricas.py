# -*- coding: utf-8 -*-
"""Bancada da fala — métricas puras (`brain/bench/metricas.py`): casamento por
fonte + |Δ meio| ≤ 0,15 s, P/R/F1 (global e por classe), F1 por pares de
retake, R-precision/P@k/nDCG e WER por programação dinâmica."""
import math

import pytest

from brain.bench import metricas as M


def _p(fonte, start, end=None, word="", classe=""):
    return {"fonte": fonte, "start": start, "end": start + 0.3 if end is None else end,
            "word": word, "classe": classe}


# ------------------------------------------------------------- casamento
def test_casa_pelo_meio_ate_015s_inclusive():
    ouro = [_p("a", 1.0, 1.3, "é")]
    assert len(M.casar(ouro, [_p("a", 1.15, 1.45, "é")])[0]) == 1      # Δ = 0,15
    assert len(M.casar(ouro, [_p("a", 1.16, 1.46, "é")])[0]) == 0      # Δ = 0,16
    assert M.TOL_MEIO_S == 0.15


def test_fonte_diferente_nunca_casa():
    pares, so, sp = M.casar([_p("a", 1.0)], [_p("b", 1.0)])
    assert pares == [] and so == [0] and sp == [0]


def test_casamento_um_para_um_prefere_mesmo_texto():
    ouro = [_p("a", 1.0, 1.2, "né"), _p("a", 1.25, 1.45, "tá")]
    pred = [_p("a", 1.12, 1.32, "tá")]  # mais perto do «né», mas o texto é «tá»
    pares, so, sp = M.casar(ouro, pred)
    assert [(i, j) for i, j, _d in pares] == [(1, 0)]
    assert so == [0] and sp == []
    pares, _so, _sp = M.casar(ouro, pred, usar_texto=False)
    assert [(i, j) for i, j, _d in pares] == [(0, 0)]


def test_meio_aceita_campo_pronto():
    assert M.meio({"meio": 2.5, "start": 0, "end": 1}) == 2.5
    assert M.meio({"start": 1.0, "end": 2.0}) == 1.5


# ---------------------------------------------------------------- P/R/F1
def test_prf_com_denominador_zero_fica_indefinido():
    r = M.prf(0, 0, 0)
    assert r["precisao"] is None and r["recall"] is None and r["f1"] is None
    r = M.prf(0, 0, 3)
    assert r["precisao"] is None and r["recall"] == 0.0 and r["f1"] is None
    r = M.prf(3, 1, 1)
    assert r["precisao"] == 0.75 and r["recall"] == 0.75 and r["f1"] == pytest.approx(0.75)


def test_prf_casamento_so_cobra_recall_das_classes_pedidas():
    ouro = [_p("a", 1.0, classe="vicio"), _p("a", 3.0, classe="edicao")]
    pred = [_p("a", 1.05), _p("a", 5.0)]
    r = M.prf_casamento(ouro, pred, classes_recall=("vicio",))
    assert (r["tp"], r["fp"], r["fn"]) == (1, 1, 0)
    r = M.prf_casamento(ouro, pred)
    assert (r["tp"], r["fp"], r["fn"]) == (1, 1, 1)


def test_prf_por_classe():
    ouro = [_p("a", 1.0, classe="vicio"), _p("a", 2.0, classe="marcador"), _p("a", 3.0, classe="marcador")]
    pred = [_p("a", 1.0, classe="vicio"), _p("a", 2.0, classe="vicio"), _p("a", 9.0, classe="marcador")]
    r = M.prf_por_classe(ouro, pred, ("vicio", "marcador"))
    assert (r["vicio"]["tp"], r["vicio"]["fp"], r["vicio"]["fn"]) == (1, 1, 0)
    assert (r["marcador"]["tp"], r["marcador"]["fp"], r["marcador"]["fn"]) == (0, 1, 2)
    assert r["marcador"]["ouro"] == 2 and r["marcador"]["motor"] == 1


# ------------------------------------------------------------ intervalos
def test_sobreposicao_pelo_menor_intervalo():
    assert M.sobreposicao(0, 10, 2, 4) == 1.0
    assert M.sobreposicao(0, 4, 2, 6) == 0.5
    assert M.sobreposicao(0, 1, 2, 3) == 0.0
    assert M.sobreposicao(2, 2, 1, 3) == 1.0  # ponto dentro


def test_melhor_intervalo_e_dentro():
    lista = [{"fonte": "a", "in": 0, "out": 5}, {"fonte": "a", "in": 4, "out": 10}, {"fonte": "b", "in": 0, "out": 10}]
    assert M.melhor_intervalo({"fonte": "a", "in": 6, "out": 9}, lista) == 1
    assert M.melhor_intervalo({"fonte": "c", "in": 6, "out": 9}, lista) == -1
    assert M.dentro({"fonte": "b", "start": 9.8, "end": 10.0}, lista)
    assert not M.dentro({"fonte": "a", "start": 10.5, "end": 10.7}, lista)


# --------------------------------------------------------------- retakes
def test_f1_por_pares():
    ouro = [["t1", "t2", "t3"], ["t4", "t5"]]       # pares: 12 13 23 45
    pred = [["t1", "t2"], ["t3", "t6"]]             # pares: 12 36
    r = M.f1_pares(ouro, pred)
    assert (r["tp"], r["fp"], r["fn"]) == (1, 1, 3)
    assert r["f1"] == pytest.approx(2 * 0.5 * 0.25 / 0.75)


def test_grupos_de_intervalos_viram_ids_comparaveis():
    ouro = [[{"fonte": "a", "in": 0, "out": 5}, {"fonte": "a", "in": 6, "out": 10}]]
    pred = [[{"fonte": "a", "in": 0.2, "out": 5.1}, {"fonte": "a", "in": 6.1, "out": 9.9}],
            [{"fonte": "b", "in": 0, "out": 1}, {"fonte": "b", "in": 2, "out": 3}]]
    io, ip = M.grupos_em_ids(ouro, pred)
    assert ip[0] == io[0]
    assert all(x[0] == "p" for x in ip[1])
    r = M.f1_pares(io, ip)
    assert (r["tp"], r["fp"], r["fn"]) == (1, 1, 0)


# --------------------------------------------------------------- ranking
def test_ranking():
    ranking = ["a", "x", "b", "y", "c"]
    rel = {"a", "b", "c"}
    assert M.r_precision(ranking, rel) == pytest.approx(2 / 3)
    assert M.precisao_em_k(ranking, rel, 5) == pytest.approx(0.6)
    assert M.precisao_em_k(ranking, rel, 10) == pytest.approx(0.3)
    dcg = 1 + 1 / math.log2(4) + 1 / math.log2(6)
    idcg = 1 + 1 / math.log2(3) + 1 / math.log2(4)
    assert M.ndcg(ranking, rel, 10) == pytest.approx(dcg / idcg)
    assert M.ndcg(["a", "b", "c"], rel) == pytest.approx(1.0)
    assert M.r_precision(ranking, set()) is None
    assert M.ndcg(ranking, {"a": 3.0, "b": 1.0}, 1) == pytest.approx(1.0)


# ------------------------------------------------------------------- WER
def test_wer_por_programacao_dinamica():
    assert M.wer("a gente foi", "a gente foi")["wer"] == 0.0
    w = M.wer("o evento foi muito bom", "o evento foi bom demais")
    assert (w["substituicoes"] + w["remocoes"] + w["insercoes"]) == w["erros"] == 2
    assert w["wer"] == pytest.approx(2 / 5)
    w = M.wer("a b c", "")
    assert (w["remocoes"], w["wer"]) == (3, 1.0)
    w = M.wer("", "a")
    assert w["insercoes"] == 1 and w["wer"] is None
    assert M.wer("", "")["wer"] == 0.0


def test_wer_normaliza_acento_e_pontuacao():
    assert M.wer("Logística, né?", "logistica ne")["wer"] == 0.0
    assert M.wer(["ACME"], ["ACMI"])["substituicoes"] == 1
