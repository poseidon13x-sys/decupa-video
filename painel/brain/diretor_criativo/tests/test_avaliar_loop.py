# -*- coding: utf-8 -*-
"""Testes do avaliador + loop: TESTE-ÂNCORA (motor atual reprova) e taxa de aprovação.

Aceite F3 do PRD: a partitura do Diretor ATUAL (grade fixa) é REPROVADA (<50); as do
M3 passam >=70% (>=70 de nota). Gerador e avaliador SEPARADOS.
"""
from __future__ import annotations

from brain.diretor_criativo import avaliar, loop, partitura


def _plano_motor_atual(musica, takes):
    """Emula o motor ATUAL: grade fixa uniforme (2 beats), TUDO no grid, TUDO corte,
    corte no MEIO do take (não no pico)."""
    periodo = 60.0 / musica["bpm"]
    step = 2 * periodo
    ev = []
    t = musica["fase_s"]
    i = 0
    while t < musica["dur_s"]:
        tk = takes[i % len(takes)]
        L = min(step, tk.dur_s)
        ins = tk.janela_in_s + max(0.0, (tk.dur_s - L) / 2.0)  # MEIO
        sec = "drop" if musica["secoes"]["drop"][0] <= t < musica["secoes"]["drop"][1] \
            else "pre_drop"
        ev.append({"t_timeline_s": round(t, 3), "movimento": "corte", "take_id": tk.id,
                   "in_s": round(ins, 3), "out_s": round(ins + L, 3), "velocidade": 1.0,
                   "motivo_leigo": "corte na batida", "secao": sec,
                   "dur_timeline_s": round(step, 3)})
        t += step
        i += 1
    return {"meta": {"motor": "atual_grade_fixa"}, "eventos": ev}


def test_ancora_motor_atual_reprova(receita, musica, takes_ricos):
    plano = _plano_motor_atual(musica, takes_ricos)
    mapa = {t.id: t for t in takes_ricos}
    av = avaliar.avaliar(plano, receita, takes=mapa)
    assert av["nota"] < 50, f"motor atual deveria reprovar, deu {av['nota']}"
    assert av["aprovado"] is False
    # críticas específicas presentes
    texto = " ".join(av["criticas"]).lower()
    assert "repet" in texto            # durações repetitivas / repetiu
    assert "batida cheia" in texto or "mecânico" in texto  # síncope ausente
    assert "movimento" in texto or "repertório" in texto   # repertório pobre


def test_m3_lote_passa_maioria(receita, musica, takes_ricos):
    res = loop.gerar_variantes(receita, musica, takes_ricos, n=20, ousadia=0.6)
    assert res["taxa_aprovacao"] >= 0.70, f"taxa {res['taxa_aprovacao']} < 0.70"
    assert res["nota_media"] >= 70


def test_loop_devolve_abc_ordenado(receita, musica, takes_ricos):
    res = loop.gerar_variantes(receita, musica, takes_ricos, n=12, ousadia=0.6)
    vs = res["variantes"]
    assert [v["rotulo"] for v in vs] == ["A", "B", "C"]
    notas = [v["nota"] for v in vs]
    assert notas == sorted(notas, reverse=True)  # A >= B >= C
    # cada variante carrega plano + avaliação
    assert all("plano" in v and "avaliacao" in v for v in vs)


def test_avaliador_separado_do_gerador():
    """Sanidade: gerador e avaliador são módulos distintos (não auto-aprovação)."""
    assert partitura.__name__ != avaliar.__name__
    assert not hasattr(partitura, "avaliar")
