# -*- coding: utf-8 -*-
"""N2 — similaridade, nota e vetos do motor de variantes (fala 2.0, F4).

Frases inventadas; nada de cliente."""
import pytest

from brain.falas import unidades as U
from brain.falas import variantes as V


def _palavras(texto, inicio=1.0, dur=0.25, vao=0.08, score=0.9, vaos=None):
    """Texto → palavras com tempo. `vaos` = {índice: vão antes da palavra}."""
    out, t = [], float(inicio)
    for i, tok in enumerate(texto.split()):
        if out:
            t += (vaos or {}).get(i, vao)
        w = {"word": tok, "start": round(t, 3), "end": round(t + dur, 3)}
        if score is not None:
            w["score"] = score
        out.append(w)
        t += dur
    return out


def _membro(texto, t=0, src="C0001", inicio=1.0, **kw):
    pal = _palavras(texto, inicio, **kw)
    take = {"src": src, "in": pal[0]["start"], "out": pal[-1]["end"], "palavras": pal, "pausas": []}
    us = U.segmentar(pal)
    assert len(us) == 1, "o texto do teste virou mais de uma unidade"
    return V.membro(take, 0, t, us)


# ------------------------------------------------------------ constantes
def test_pesos_e_limiares_do_plano():
    pesos = (V.PESO_COMPLETUDE, V.PESO_FLUENCIA, V.PESO_ASR, V.PESO_COBERTURA, V.PESO_ULTIMA)
    assert pesos == (0.30, 0.25, 0.15, 0.20, 0.10)
    assert sum(pesos) == pytest.approx(1.0)
    assert (V.SIM_FORTE, V.SIM_PISTA, V.SIM_CINZA_MIN, V.SIM_LISTA) == (0.72, 0.55, 0.50, 0.85)
    assert (V.JANELA_UNIDADES, V.JANELA_S, V.JANELA_TAKES) == (3, 60.0, 3)
    assert (V.DELTA_EMPATE, V.CONF_JEV_CHOICE, V.FATOR_JACCARD, V.PREFIXO_RECOMECO) == (0.05, 0.6, 0.9, 3)


# ----------------------------------------------------------- similaridade
def test_similaridade_identica_e_simetrica():
    a = "Foi o dia mais feliz da minha vida."
    b = "Foi o dia mais feliz da nossa vida."
    assert V.similaridade(a, a) == 1.0
    assert V.similaridade(a, b) == V.similaridade(b, a)
    assert V.similaridade(a, b) == pytest.approx(0.875)


def test_similaridade_ignora_vicios():
    limpa = "A nossa missão é cuidar das pessoas."
    suja = "A nossa missão é, ééé, hum, cuidar das pessoas."
    assert V.similaridade(limpa, suja) == 1.0
    # palavra marcada como vício pela limpeza também sai
    pal = _palavras("A nossa missão tipo é cuidar das pessoas.")
    pal[3].update(vicio=True, vicio_tipo="marcador")
    assert V.tokens(pal) == V.tokens(limpa)
    # reinício/reparo marcados continuam contando: são conteúdo da tentativa
    pal2 = _palavras("A nossa missão")
    for w in pal2:
        w.update(vicio=True, vicio_tipo="reinicio")
    assert V.tokens(pal2) == ["a", "nossa", "missão"]


def test_similaridade_e_o_maximo_entre_lev_e_jaccard():
    a, b = "o cliente chegou cedo", "cedo chegou o cliente"
    ta, tb = V.tokens(a), V.tokens(b)
    lev = V.lev_tokens(ta, tb)
    jac = V.jaccard_3gramas(ta, tb)
    assert V.FATOR_JACCARD * jac > lev
    assert V.similaridade(a, b) == pytest.approx(round(V.FATOR_JACCARD * jac, 4))
    assert V.similaridade("", "qualquer coisa") == 0.0


def test_prefixo():
    assert V.prefixo("A gente começou a empresa em", "A gente começou a empresa em 2010.") == 6
    assert V.prefixo("Eu acho que o evento", "Eu acho que a equipe") == 3
    assert V.prefixo("Ééé eu acho", "eu acho") == 2       # hesitação não conta
    assert V.prefixo("Hoje", "Ontem") == 0


# ------------------------------------------------------------------ nota
def test_nota_de_uma_frase_limpa_e_completa():
    m = _membro("O evento foi um sucesso absoluto.")
    p = V.partes(m)
    assert (p["completude"], p["fluencia"], p["asr"], p["cobertura"], p["ultima"]) == (1.0, 1.0, 0.9, 1.0, 1.0)
    assert V.score(m) == pytest.approx(0.30 + 0.25 + 0.15 * 0.9 + 0.20 + 0.10)


def test_completude_incompleta_aberta_e_fechada():
    assert V.partes(_membro("O meu pai trabalhava na fábrica de"))["completude"] == 0.0
    # no meio do take, cortada por pausa e sem pontuação: «aberta», não incompleta
    aberta = _membro("O meu pai trabalhava na fábrica")
    aberta["unidade"] = dict(aberta["unidade"], flags=[], fecha=False)
    assert V.partes(aberta)["completude"] == V.COMPLETUDE_ABERTA
    assert V.partes(_membro("O meu pai trabalhava na fábrica."))["completude"] == 1.0
    # reticências: a voz sumiu, não é frase fechada
    assert V.partes(_membro("O meu pai trabalhava na fábrica..."))["completude"] == V.COMPLETUDE_ABERTA
    assert V.reticencias("foi assim…") and V.reticencias('ele disse "tchau..."') and not V.reticencias("fim.")


def test_fluencia_cai_com_vicio_e_pausa():
    limpa = V.partes(_membro("A nossa missão é cuidar das pessoas."))
    com_vicio = V.partes(_membro("A nossa missão é ééé cuidar das pessoas."))
    com_pausa = V.partes(_membro("A nossa missão é cuidar das pessoas.", vaos={4: 0.35}))
    assert limpa["fluencia"] == 1.0
    assert com_vicio["vicios"] == 1 and com_vicio["fluencia"] < 1.0
    assert com_pausa["pausas"] == 1 and com_pausa["fluencia"] < 1.0
    # taxa de 1 evento/s zera a fluência
    ruim = V.partes(_membro("é ééé hum né é", dur=0.2))
    assert ruim["fluencia"] == 0.0


def test_asr_media_e_neutro_sem_score():
    assert V.partes(_membro("Tudo certo por aqui.", score=0.5))["asr"] == 0.5
    assert V.partes(_membro("Tudo certo por aqui.", score=None))["asr"] == V.ASR_NEUTRO


def test_cobertura_do_conteudo_do_grupo():
    curta = _membro("A empresa faz trinta anos.", t=0)
    longa = _membro("A empresa faz trinta anos este ano com vocês.", t=1, inicio=20.0)
    g = [curta, longa]
    assert V.partes(longa, g)["cobertura"] == 1.0
    assert V.partes(curta, g)["cobertura"] < 1.0


def test_ultima_linear_no_tempo():
    ms = [_membro("Nosso time é forte.", t=0, inicio=1.0),
          _membro("Nosso time é forte.", t=0, inicio=5.0),
          _membro("Nosso time é forte.", t=0, inicio=9.0)]
    for n, m in enumerate(ms):
        m["id"] = "0:%d" % n
    assert [V.partes(m, ms)["ultima"] for m in ms] == [0.0, 0.5, 1.0]


def test_ordem_temporal_fonte_pelo_in_e_arquivos_pela_ordem_do_manifesto():
    a = _membro("Nosso time é forte.", t=0, src="C0001", inicio=50.0)
    b = _membro("Nosso time é forte.", t=1, src="C0001", inicio=10.0)
    c = _membro("Nosso time é forte.", t=2, src="C0002", inicio=0.5)
    assert [m["id"] for m in V.ordem_temporal([c, a, b])] == ["1:0", "0:0", "2:0"]


# ------------------------------------------------------------------ vetos
def test_incompleta_nunca_vence_completa():
    completa = _membro("O meu pai trabalhava na fábrica.", t=0, score=0.3)
    incompleta = _membro("O meu pai trabalhava na fábrica de", t=1, inicio=10.0)
    r = V.escolher([completa, incompleta])
    assert r["escolhida"] == "0:0"
    assert {x["id"]: x["veto"] for x in r["ranking"]}["1:0"] == "incompleta"


def test_uma_palavra_nunca_vence_quando_ha_alternativa():
    longa = _membro("Esse evento foi pau, pau mesmo, do começo ao fim.", t=0, score=0.6)
    pau = _membro("Pau!", t=1, inicio=20.0, score=1.0)
    r = V.escolher([longa, pau])
    assert r["escolhida"] == "0:0"
    assert r["ranking"][1]["veto"] == "uma_palavra"
    assert V.partes(pau, [longa, pau])["score"] > 0      # tem nota; só não pode vencer


def test_todas_incompletas_escolhe_pela_nota():
    a = _membro("Nosso maior desafio foi a", t=0)
    b = _membro("Nosso maior desafio foi a logística do", t=1, inicio=10.0)
    r = V.escolher([a, b])
    assert all(x["veto"] is None for x in r["ranking"])
    assert r["escolhida"] == "1:0"


def test_ranking_e_motivo():
    a = _membro("A nossa missão é cuidar das pessoas.", t=0)
    b = _membro("A nossa missão é ééé cuidar hum das ééé pessoas.", t=1, inicio=10.0, score=0.4)
    r = V.escolher([a, b])
    assert r["criterio"] == "score" and r["escolhida"] == "0:0"
    assert [x["rank"] for x in r["ranking"]] == [1, 2]
    assert r["motivo"].startswith("maior nota")
    assert V.escolher([a])["criterio"] == "unica"
    assert V.escolher([])["escolhida"] is None
