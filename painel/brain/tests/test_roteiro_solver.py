# -*- coding: utf-8 -*-
"""Solver da narrativa (fala 2.0, F3): brain/falas/roteiro_solver.py (candidatos sintéticos)."""
from __future__ import annotations

import pytest

from brain.falas import roteiro_solver as RS


def _cand(n, dur, score=70, flags=None, **kw):
    fl = {"inicia_conectivo": False, "requer_antecedente": False, "depende_da_pergunta": False,
          "incompleta": False, "outra_voz": False}
    fl.update(flags or {})
    c = {"cid": "F%d" % n, "trecho_id": "t%d" % n, "dur_s": dur, "score_h": score, "flags": fl,
         "in_s": 100.0 * n, "out_s": 100.0 * n + dur, "src": "S%d" % (n % 3), "fonte_id": "f%d" % (n % 3),
         "pessoa_id": "p%d" % (n % 4), "pessoa": "Pessoa %d" % (n % 4), "ordem_livro": n,
         "grupos_variante": [], "grupo_variante": None, "estado": None}
    c.update(kw)
    return c


def _banco(n=40):
    return [_cand(i, round(2.0 + (i * 7 % 11) * 0.9, 2), 50 + (i * 13 % 50)) for i in range(1, n + 1)]


def _ids(sol):
    return [e["cid"] for e in sol["escolhas"]]


def test_alvo_40_mais_ou_menos_1():
    sol = RS.resolver(_banco(), RS.partes_padrao(40), 40, 1)
    assert sol["ok"] and sol["dentro"]
    assert 39.0 <= sol["duracao_s"] <= 41.0
    assert sol["fora_da_tolerancia"] is None
    assert abs(sum(e["dur_s"] for e in sol["escolhas"]) - sol["duracao_s"]) < 1e-6
    # ordem das partes respeitada e ≤ 3 por parte
    idx = [["abertura", "meio", "fecho"].index(e["parte"]) for e in sol["escolhas"]]
    assert idx == sorted(idx)
    for p in ("abertura", "meio", "fecho"):
        assert sum(1 for e in sol["escolhas"] if e["parte"] == p) <= RS.MAX_POR_PARTE
    assert [e["ordem"] for e in sol["escolhas"]] == list(range(1, len(sol["escolhas"]) + 1))


def test_obrigatorio_entra_mesmo_fraco():
    cs = _banco()
    fraco = _cand(99, 4.0, score=5)
    sol = RS.resolver(cs + [fraco], RS.partes_padrao(40), 40, 1, obrigatorios=["t99"])
    assert "t99" in [e["trecho_id"] for e in sol["escolhas"]]
    assert sol["faltaram_obrigatorios"] == []
    # estado «obrigatoria» vindo do plano vale o mesmo
    fraco2 = _cand(98, 4.0, score=5, estado="obrigatoria")
    sol2 = RS.resolver(cs + [fraco2], RS.partes_padrao(40), 40, 1)
    assert "t98" in [e["trecho_id"] for e in sol2["escolhas"]]


def test_uma_versao_por_familia_de_retake_e_por_trecho():
    cs = _banco(12)
    a = _cand(50, 6.0, score=99, grupos_variante=["lote#g0"], grupo_variante="lote#g0")
    b = _cand(51, 6.0, score=98, grupos_variante=["lote#g0"], grupo_variante="lote#g0")
    # mesmo trecho, dois recortes
    c1 = _cand(52, 5.0, score=97)
    c2 = dict(_cand(53, 4.0, score=97), trecho_id="t52", in_s=5210.0, out_s=5214.0)
    sol = RS.resolver(cs + [a, b, c1, c2], RS.partes_padrao(30), 30, 2)
    ts = [e["trecho_id"] for e in sol["escolhas"]]
    assert len(ts) == len(set(ts))
    assert len(set(["t50", "t51"]) & set(ts)) <= 1
    assert set(["t50", "t51"]) & set(ts)          # o melhor da família entra


def test_incompleta_nunca_e_abertura_limpa():
    cs = _banco(20)
    inc = _cand(60, 8.0, score=100, flags={"incompleta": True})
    con = _cand(0, 8.0, score=100, flags={"inicia_conectivo": True}, ordem_livro=-1)
    sol = RS.resolver(cs + [inc, con], RS.partes_padrao(30), 30, 2)
    assert "F60" not in _ids(sol)
    primeiro = [c for c in cs + [inc, con] if c["cid"] == sol["escolhas"][0]["cid"]][0]
    assert not any(primeiro["flags"][f] for f in RS.FLAGS_ABERTURA)


def test_antecedente_antes_do_dependente():
    cs = [_cand(1, 5.0, 60, pessoa_id="pA"), _cand(2, 5.0, 99, pessoa_id="pB", flags={"requer_antecedente": True}),
          _cand(3, 5.0, 50, pessoa_id="pC")]
    sol = RS.resolver(cs, [{"id": "p1", "rotulo": "Tudo", "alvo_s": 10}], 10, 0.5)
    assert "F2" not in _ids(sol)                 # ninguém da mesma pessoa antes
    cs[0]["pessoa_id"] = "pB"
    sol = RS.resolver(cs, [{"id": "p1", "rotulo": "Tudo", "alvo_s": 10}], 10, 0.5)
    assert _ids(sol) == ["F1", "F2"]
    # antecedente explícito (precisa_de) da IA
    notas = {"p1": {"F3": {"nota": 9, "precisa_de": "F1"}, "F1": 5}}
    cs[1]["flags"]["requer_antecedente"] = False
    sol = RS.resolver(cs, [{"id": "p1", "rotulo": "Tudo", "alvo_s": 10}], 10, 0.5, notas_ia=notas)
    assert _ids(sol) == ["F1", "F3"]


def test_sem_sobreposicao_na_mesma_fonte():
    a = _cand(1, 6.0, 90, src="S", fonte_id="f", in_s=10.0, out_s=16.0)
    b = _cand(2, 6.0, 90, src="S", fonte_id="f", in_s=14.0, out_s=20.0)
    c = _cand(3, 6.0, 40, src="S", fonte_id="f", in_s=30.0, out_s=36.0)
    sol = RS.resolver([a, b, c], [{"id": "p1", "rotulo": "Tudo", "alvo_s": 12}], 12, 0.5)
    assert sol["dentro"]
    assert not {"F1", "F2"} <= set(_ids(sol))


def test_deterministico_com_seed():
    cs = _banco()
    um = RS.resolver(cs, RS.partes_padrao(40), 40, 1, seed=7)
    dois = RS.resolver(cs, RS.partes_padrao(40), 40, 1, seed=7)
    assert um == dois
    assert RS.resolver(cs, RS.partes_padrao(40), 40, 1) == RS.resolver(cs, RS.partes_padrao(40), 40, 1)
    assert um["seed"] == 7 and um["dentro"]


def test_fora_da_tolerancia_abaixo_e_acima():
    pouco = [_cand(i, 3.0, 80) for i in range(1, 4)]
    sol = RS.resolver(pouco, RS.partes_padrao(40), 40, 1)
    assert not sol["dentro"] and sol["fora_da_tolerancia"] == "abaixo"
    assert sol["duracao_s"] == pytest.approx(9.0)
    assert sol["alternativas"]["abaixo"]["duracao_s"] == pytest.approx(9.0)
    assert sol["alternativas"]["acima"] is None
    grandes = [_cand(i, 15.0, 80) for i in range(1, 5)]
    sol = RS.resolver(grandes, [{"id": "p1", "rotulo": "Tudo", "alvo_s": 20}], 20, 1)
    assert not sol["dentro"]
    assert sol["alternativas"]["abaixo"]["duracao_s"] == pytest.approx(15.0)
    assert sol["alternativas"]["acima"]["duracao_s"] == pytest.approx(30.0)
    assert sol["alternativas"]["abaixo"]["fora_da_tolerancia"] == "abaixo"
    assert sol["alternativas"]["acima"]["fora_da_tolerancia"] == "acima"
    assert sol["duracao_s"] == pytest.approx(15.0)       # a mais perto
    assert any("nenhuma combinação coube" in a for a in sol["avisos"])


def test_partes_do_diretor_pesos_50_30_20():
    ctx = {"musica_s": 89, "folga_s": 7, "batidas_s": [1.0, 2.5],
           "blocos": [{"nome": "Abertura", "peso_pct": 50}, {"nome": "Meio", "peso_pct": 30},
                      {"nome": "Fecho", "peso_pct": 20}], "origem": "diretor"}
    ps = RS.partes_do_diretor(ctx, 82)
    assert [p["rotulo"] for p in ps] == ["Abertura", "Meio", "Fecho"]
    assert [p["papel"] for p in ps] == ["abertura", "meio", "fecho"]
    assert [p["alvo_s"] for p in ps] == [41.0, 24.6, 16.4]
    assert [p["id"] for p in ps] == ["p1", "p2", "p3"]


def test_partes_do_diretor_normaliza_pesos():
    ps = RS.partes_do_diretor({"blocos": [{"nome": "A", "peso_pct": 2}, {"nome": "B", "peso_pct": 1},
                                          {"nome": "C", "peso_pct": 1}]}, 60)
    assert [p["alvo_s"] for p in ps] == [30.0, 15.0, 15.0]
    assert sum(p["alvo_s"] for p in ps) == pytest.approx(60.0)
    iguais = RS.partes_do_diretor({"blocos": [{"nome": "A"}, {"nome": "B", "peso_pct": "x"}]}, 10)
    assert [p["alvo_s"] for p in iguais] == [5.0, 5.0]
    assert RS.partes_do_diretor(None, 10) == [] and RS.partes_do_diretor({"blocos": []}, 10) == []


def test_notas_da_ia_por_parte_restringem_e_mandam():
    cs = _banco(20)
    # F3 = 11 s, F5 = 5,6 s, F9 = 9,2 s, F11 = 2 s
    partes = [{"id": "a", "rotulo": "Abertura", "alvo_s": 10}, {"id": "b", "rotulo": "Fecho", "alvo_s": 10}]
    notas = {"a": {"F3": 10, "F5": 2}, "b": {"F9": 9, "F11": 1}}
    sol = RS.resolver(cs, partes, 20, 2, notas_ia=notas)
    por_parte = dict((e["cid"], e["parte"]) for e in sol["escolhas"])
    for cid, parte in por_parte.items():
        assert cid in notas[parte]
    assert por_parte.get("F3") == "a" and por_parte.get("F9") == "b"


def test_emenda_fraca_vira_aviso_e_juiz_pesa():
    cs = [_cand(1, 5.0, 80), _cand(2, 5.0, 80)]
    parte = [{"id": "p", "rotulo": "Tudo", "alvo_s": 10}]
    sol = RS.resolver(cs, parte, 10, 0.5, emendas=[{"de": "F1", "para": "F2", "faz_sentido": 0.1}])
    assert sol["emendas_fracas"] == [{"de": "F1", "para": "F2", "faz_sentido": 0.1}]
    cs2 = [_cand(1, 5.0, 80), _cand(2, 5.0, 80)]
    forte = RS.resolver(cs2, [{"id": "p", "rotulo": "Tudo", "alvo_s": 5}], 5, 0.5,
                        dados_juiz=[{"trecho_id": "t2", "forca": 1.0, "serve_ao_beat": True}])
    assert _ids(forte) == ["F2"]


def test_sem_candidato_nao_quebra():
    sol = RS.resolver([], RS.partes_padrao(30), 30, 1)
    assert sol["ok"] is False and sol["escolhas"] == []
    assert sol["alternativas"] == {"abaixo": None, "acima": None}


def test_juiz_no_formato_do_narrativa_ia_floats_e_forca_0_a_4():
    lista = [{"trecho_id": "t2", "ref": "F2", "cid": "F2", "parte": "p", "serve_ao_beat": 0.9,
              "autossuficiente": 0.8, "forca": 4, "tom": "emocionado", "precisa_de_contexto": False,
              "fonte": "jev"},
             {"trecho_id": "t1", "ref": "F1", "cid": "F1", "parte": "p", "serve_ao_beat": 0.1,
              "autossuficiente": 0.2, "forca": 1.0, "tom": "neutro", "precisa_de_contexto": True,
              "fonte": "jev"}]
    mapa = RS._juiz_mapa(lista)
    assert RS._juiz_valor(mapa["t2"]) == pytest.approx((1.0 + 0.9 + 0.8) / 3)
    assert RS._juiz_valor(mapa["F1"]) == pytest.approx((1.0 + 0.1 + 0.2) / 3)    # forca ≤ 1 = já normalizada
    assert RS._juiz_valor({"forca": 3}) == pytest.approx(0.75)
    cs = [_cand(1, 5.0, 80), _cand(2, 5.0, 80)]
    lista[1]["forca"] = 0
    sol = RS.resolver(cs, [{"id": "p", "rotulo": "Tudo", "alvo_s": 5}], 5, 0.5, dados_juiz=lista)
    assert _ids(sol) == ["F2"]


def test_juiz_bool_antigo_e_none_parcial():
    assert RS._juiz_valor({"serve_ao_beat": True, "autossuficiente": False}) == pytest.approx(0.5)
    assert RS._juiz_valor({"serve_ao_beat": True, "autossuficiente": True, "forca": 0.8}) == pytest.approx(
        (1.0 + 1.0 + 0.8) / 3)
    assert RS._juiz_valor({"serve_ao_beat": None, "autossuficiente": 0.6, "forca": None}) == pytest.approx(0.6)
    assert RS._juiz_valor({"serve_ao_beat": None, "tom": "x"}) == RS.JUIZ_PADRAO
    assert RS._juiz_valor(None) == RS.JUIZ_PADRAO
