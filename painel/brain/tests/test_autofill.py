# -*- coding: utf-8 -*-
"""Testes do autofill: escolha do take certo + snap na grade 124bpm."""
import json
import os

import pytest

from brain.editar import autofill

_REAL = r"C:/Users/editor/Downloads/DECUPADO_OURO_manifest.json"
_STEP = 60.0 / 124.0                      # 1 beat @124bpm ~= 0.483871 s


def _manifest():
    """Manifest movimento sintetico: vizinhos no grupo 7/palco, um OURO otimo
    (C), um variacao de score MAIOR (D, deve perder pra OURO), um grupo/local
    errado (E) e um duvida (F). A/B sao os takes dos vizinhos."""
    return {
        "originais_dir": "F:/X",
        "resolucoes": {
            "F:/X/A.MOV": [1920, 1080], "F:/X/B.MOV": [1920, 1080],
            "F:/X/C.MOV": [1920, 1080], "F:/X/D.MOV": [1920, 1080],
            "F:/X/E.MOV": [1920, 1080], "F:/X/F.MOV": [1920, 1080]},
        "takes": [
            {"src": "A", "in": 0.0, "out": 5.0, "score": 1.0, "pilha": "ouro",
             "grupo": 7, "local": "palco"},
            {"src": "B", "in": 0.0, "out": 5.0, "score": 1.0, "pilha": "ouro",
             "grupo": 7, "local": "palco"},
            {"src": "C", "in": 10.0, "out": 20.0, "score": 2.5, "pilha": "ouro",
             "grupo": 7, "local": "palco"},
            {"src": "D", "in": 0.0, "out": 8.0, "score": 3.0, "pilha": "variacao",
             "grupo": 7, "local": "palco"},
            {"src": "E", "in": 0.0, "out": 8.0, "score": 5.0, "pilha": "ouro",
             "grupo": 99, "local": "cozinha"},
            {"src": "F", "in": 0.0, "out": 8.0, "score": 9.0, "pilha": "duvida",
             "grupo": 7, "local": "palco"}]}


def _timeline():
    """track de video 1 com vizinho esquerdo (A) e direito (B), buraco 4.0->6.0."""
    return {"seq": {"fps": 29.97, "in_s": 0.0, "out_s": 10.0},
            "video": [
                {"track": 1, "path": "F:/X/A.MOV", "start": 0.0, "end": 4.0,
                 "inPoint": 0.0},
                {"track": 1, "path": "F:/X/B.MOV", "start": 6.0, "end": 10.0,
                 "inPoint": 0.0}]}


def _camadas():
    return [{"id": "c1", "bpm": 124, "primeiraBatida": 0.0, "passo": 1}]


def test_escolhe_ouro_do_mesmo_grupo():
    ins = autofill.planejar_insercoes(_manifest(), _timeline(), _camadas())
    assert len(ins) == 1
    it = ins[0]
    # OURO do grupo 7 (C) ganha do variacao de score maior (D) e do grupo errado
    assert it["nome"] == "C"
    assert it["orig"] == "F:/X/C.MOV"


def test_bordas_fixas_e_take_no_proprio_buraco():
    """Revisao 11/jul: as BORDAS do vao sao FIXAS (os clipes existentes mandam
    — sem snap de borda) e a insercao carrega a TRACK do vao: o preenchimento
    entra NO PROPRIO BURACO, nunca numa track acima."""
    ins = autofill.planejar_insercoes(_manifest(), _timeline(), _camadas())
    it = ins[0]
    assert it["t"] == pytest.approx(4.0, abs=1e-3)           # borda esquerda fixa
    assert (it["out"] - it["in"]) == pytest.approx(2.0, abs=1e-3)   # vao inteiro
    assert it["track"] == 1                                   # a track do vao
    # corte centrado no meio do take C (mid=15.0)
    assert (it["in"] + it["out"]) / 2.0 == pytest.approx(15.0, abs=1e-3)


def test_n_takes_2_corta_na_batida_interna():
    """Revisao 11/jul (c): com grade, o corte INTERNO entre os N takes cai na
    batida mais proxima DENTRO do vao; bordas fixas; fontes nao repetem."""
    ins, vinfo = autofill.planejar_insercoes(
        _manifest(), _timeline(), _camadas(), n_takes=2, com_info=True)
    assert len(ins) == 2
    assert ins[0]["t"] == pytest.approx(4.0, abs=1e-3)        # borda fixa
    assert ins[1]["t"] == pytest.approx(10 * _STEP, abs=1e-3)  # batida ~4.839
    assert ins[0]["nome"] != ins[1]["nome"]                   # 2 fontes
    assert vinfo[0]["n"] == 2 and vinfo[0]["batida"] == 124
    assert vinfo[0]["dur"] == pytest.approx(2.0, abs=1e-3)
    assert vinfo[0]["track"] == 1


def test_cortes_do_vao_sem_grade_divide_igual():
    assert autofill._cortes_do_vao(None, 4.0, 6.0, 2) == [4.0, 5.0, 6.0]
    fr = autofill._cortes_do_vao(None, 0.0, 3.0, 3)
    assert fr == pytest.approx([0.0, 1.0, 2.0, 3.0])


def test_n_auto_decide_pelo_vao_e_pela_grade():
    cam99 = {"bpm": 99, "primeiraBatida": 0.0, "passo": 1}
    assert autofill._n_auto(4.2, cam99) == 2      # ~2 compassos de 2,42s
    assert autofill._n_auto(4.2, None) == 2       # 1 take a cada ~2,5s
    assert autofill._n_auto(1.0, None) == 1
    assert autofill._n_auto(60.0, None) == 4      # teto leigo


def test_nao_usa_take_ja_na_timeline():
    ins = autofill.planejar_insercoes(_manifest(), _timeline(), _camadas())
    nomes = {i["nome"] for i in ins}
    assert "A" not in nomes and "B" not in nomes      # vizinhos ja usados


def test_exclui_duvida_e_grupo_errado():
    ins = autofill.planejar_insercoes(_manifest(), _timeline(), _camadas())
    nomes = {i["nome"] for i in ins}
    assert "F" not in nomes                            # duvida fora
    assert "E" not in nomes                            # grupo 99 / cozinha fora


def test_vizinho_sem_grupo_aceita_qualquer_ouro():
    man = _manifest()
    # vizinhos sem grupo/local -> qualquer OURO passa, vence o de MAIOR score.
    # E (grupo 99/cozinha, OURO score 5.0) so entra por causa dessa regra e,
    # sendo o melhor score, ganha — prova que um OURO de outro grupo e aceito.
    man["takes"][0]["grupo"] = None
    man["takes"][1]["grupo"] = None
    man["takes"][0]["local"] = None
    man["takes"][1]["local"] = None
    ins = autofill.planejar_insercoes(man, _timeline(), _camadas())
    assert len(ins) == 1
    assert ins[0]["nome"] == "E"


def test_anti_repeticao_de_fonte_do_vizinho():
    man = _manifest()
    # unico candidato compativel tem o MESMO src de um vizinho -> nao pode entrar
    man["takes"] = [
        man["takes"][0], man["takes"][1],
        {"src": "A", "in": 30.0, "out": 40.0, "score": 9.0, "pilha": "ouro",
         "grupo": 7, "local": "palco"}]     # src A == vizinho esquerdo
    ins = autofill.planejar_insercoes(man, _timeline(), _camadas())
    assert ins == []                         # nada compativel fora do proprio src


def test_sem_camada_preenche_o_vao_inteiro():
    ins = autofill.planejar_insercoes(_manifest(), _timeline(), [])
    it = ins[0]
    assert it["t"] == pytest.approx(4.0, abs=1e-3)
    assert (it["out"] - it["in"]) == pytest.approx(2.0, abs=1e-3)


def test_regiao_limita_busca():
    # regiao so cobre ate 5.0: o buraco vira 4.0->5.0
    ins = autofill.planejar_insercoes(
        _manifest(), _timeline(), _camadas(), regiao=(0.0, 5.0))
    assert len(ins) == 1
    assert ins[0]["t"] >= 4.0 - 1e-6
    assert ins[0]["out"] - ins[0]["in"] <= 1.0 + 1e-6


@pytest.mark.skipif(not os.path.exists(_REAL), reason="manifest real ausente")
def test_smoke_manifest_real():
    with open(_REAL, encoding="utf-8") as f:
        man = json.load(f)
    mapa, od = autofill._mapa_src_path(man)
    # 2 takes OURO de src distintos viram os vizinhos, com um buraco entre eles
    ouros, vistos = [], set()
    for t in man["takes"]:
        s = autofill._take_src(t)
        if t.get("pilha") == "ouro" and s not in vistos:
            vistos.add(s)
            ouros.append(t)
        if len(ouros) == 2:
            break
    assert len(ouros) == 2
    esq, dir_ = ouros
    tl = {"seq": {"in_s": 0.0, "out_s": 12.0}, "video": [
        {"track": 1, "path": autofill._full_path(autofill._take_src(esq), mapa, od),
         "start": 0.0, "end": 4.0, "inPoint": esq["in"]},
        {"track": 1, "path": autofill._full_path(autofill._take_src(dir_), mapa, od),
         "start": 6.0, "end": 12.0, "inPoint": dir_["in"]}]}
    cam = [{"bpm": 124, "primeiraBatida": 0.0, "passo": 1}]
    ins = autofill.planejar_insercoes(man, tl, cam, regiao=(0.0, 12.0))
    assert len(ins) >= 1
    for it in ins:
        assert it["in"] < it["out"]
        assert str(it["orig"]).upper().endswith(".MOV")
        assert it["nome"] not in (autofill._take_src(esq), autofill._take_src(dir_))


# ------------------------------------------------------- fix(revisao) B1
def test_regiao_invalida_cai_no_fallback_do_span():
    """Regiao crua invalida (NaN/inf, negativa, out<=in, acima do teto 1e6)
    NAO e aceita: planejar_insercoes cai no fallback do span — o mesmo
    resultado da rota sem regiao (blindagem unificada com normalizarRegiao)."""
    tl = _timeline()
    tl["seq"]["in_s"] = 0.0
    tl["seq"]["out_s"] = 0.0                      # sem in/out -> span 0..10
    esperado = autofill.planejar_insercoes(_manifest(), tl, _camadas())
    assert len(esperado) == 1                     # sanidade: o buraco 4->6 enche
    ruins = [
        [-400000.0, 5.0],                         # sentinela negativa
        [float("nan"), 5.0],                      # NaN
        [float("inf"), float("inf")],             # infinito
        [5.0, 5.0],                               # out == in
        [6.0, 4.0],                               # out < in
        [2e6, 3e6],                               # acima do teto 1e6
        ["x", 5.0],                               # nao-numerica
    ]
    for reg in ruins:
        ins = autofill.planejar_insercoes(_manifest(), tl, _camadas(), reg)
        assert ins == esperado, "regiao %r devia cair no span" % (reg,)


def test_regiao_valida_continua_respeitada():
    """Regiao valida segue mandando: [0,2] nao cobre o buraco 4->6 -> nada."""
    ins = autofill.planejar_insercoes(_manifest(), _timeline(), _camadas(),
                                      [0.0, 2.0])
    assert ins == []
