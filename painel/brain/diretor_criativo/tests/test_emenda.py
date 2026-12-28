# -*- coding: utf-8 -*-
from __future__ import annotations

import pytest

from brain.diretor_criativo import emenda
from brain.diretor_criativo.gramatica import Take


def _take(ident: str, **kwargs):
    base = {"id": ident, "dur_s": 2.0, "nota_juiz": 0.5}
    base.update(kwargs)
    return Take(**base)


def test_config_tem_procedencia_e_teto_de_produto():
    cfg = emenda.resolver_config({"emenda": {
        "punch_in": {"teto_frac": 0.9},
        "regra_30": {"penalidade_jump": -3},
    }})
    assert emenda.validar_config(cfg) == []
    assert cfg["punch_in"]["teto_frac"] == 0.20
    assert cfg["regra_30"]["penalidade_jump"] == -3


def test_combo_movimento_portado_e_quebra_depois_de_tres():
    a = _take("a", direcao="direita")
    b = _take("b", direcao="direita")
    bonus = emenda.pontuar_emenda(a, b, direcoes_recentes=["direita", "direita"])
    quebra = emenda.pontuar_emenda(
        a, b, direcoes_recentes=["direita", "direita", "direita"])
    assert emenda.tail_run(["esquerda", "direita", "direita"]) == 2
    assert bonus["regras"]["movimento"]["delta"] == 18
    assert quebra["regras"]["movimento"]["delta"] == -22


def test_regra_30_pune_mesmo_plano_e_conteudo_sem_filtrar():
    anterior = _take("a", enq="medio", conteudo="dj")
    jump = _take("b", enq="medio", conteudo="dj", nota_juiz=1.0)
    variado = _take("c", enq="aberto", conteudo="dj", nota_juiz=0.2)
    estado = emenda.EstadoEmenda()
    estado.registrar(anterior)
    decisao = estado.pontuar(jump)
    assert decisao["regras"]["regra_30"]["jump_cut"] is True
    assert decisao["regras"]["regra_30"]["delta"] < 0

    # Gap de qualidade e maior que o limiar: o take forte ganha mesmo violando.
    escolhido, info = emenda.escolher_candidato(
        [jump, variado], lambda t: t.nota_juiz * 100, estado)
    assert escolhido is jump
    assert info["cedeu_gap"] is True


def test_eye_trace_opcional_e_teto_consecutivo():
    a = _take("a", pos_sujeito=(0.50, 0.50))
    perto = _take("b", pos_sujeito=(0.55, 0.50))
    sem_campo = _take("c")
    assert emenda.pontuar_emenda(a, sem_campo)["regras"]["eye_trace"]["disponivel"] is False
    d = emenda.pontuar_emenda(a, perto)
    assert d["regras"]["eye_trace"]["delta"] > 0
    bloqueada = emenda.pontuar_emenda(
        a, perto, consecutivos={"eye_trace": 2, "regra_30": 0})
    assert bloqueada["regras"]["eye_trace"]["gate_teto"] is True
    assert bloqueada["regras"]["eye_trace"]["delta"] == 0


@pytest.mark.parametrize("contexto,gate", [
    ({"em_burst": True}, "burst"),
    ({"protegido": True}, "hero_drop"),
    ({"hero": True}, "hero_drop"),
    ({"drop": True}, "hero_drop"),
])
def test_gates_burst_hero_drop_desligam_regras(contexto, gate):
    a = _take("a", direcao="dir", enq="medio", conteudo="x", pos_sujeito=(0.1, 0.5))
    b = _take("b", direcao="dir", enq="medio", conteudo="x", pos_sujeito=(0.9, 0.5))
    d = emenda.pontuar_emenda(a, b, direcoes_recentes=["dir"], contexto=contexto)
    assert d["delta"] == 0 and d["gate"] == gate


def test_seletor_nunca_deixa_buraco():
    estado = emenda.EstadoEmenda()
    unico = _take("unico")
    escolhido, _ = emenda.escolher_candidato([unico], lambda _: -9999, estado)
    assert escolhido is unico
    assert emenda.escolher_candidato([], lambda _: 0, estado) == (None, None)


def test_normalizacao_multiplicativa_e_gate_de_pixel():
    sony = _take("sony", src_w=5888, src_h=3312, pos_sujeito=(0.5, 0.5))
    geo = emenda.geometria_take(sony, 3840, 2160)
    assert geo["escala_base_pct"] == pytest.approx(2160 / 3312 * 100)
    assert geo["escala_max_pct"] == pytest.approx(geo["escala_base_pct"] * 1.2)

    gopro = _take("gopro", src_w=1920, src_h=1080, pos_sujeito=(0.5, 0.5))
    geo_gopro = emenda.geometria_take(gopro, 3840, 2160)
    assert geo_gopro["escala_base_pct"] == 200
    assert geo_gopro["z_sem_perda"] == 0
    assert geo_gopro["z_permitido"] == 0

    seis_k = _take("6k", src_w=6000, src_h=1080 / 0.33)
    geo_6k = emenda.geometria_take(seis_k, 1920, 1080)
    assert geo_6k["escala_base_pct"] == pytest.approx(33.0)
    assert geo_6k["escala_max_pct"] == pytest.approx(39.6)


def test_budget_punch_e_protecao_de_hero():
    takes = []
    eventos = []
    for i in range(6):
        takes.append(_take(
            f"t{i}", src_w=3840, src_h=2160,
            pos_sujeito=((0.15 if i % 2 == 0 else 0.85), 0.5)))
        eventos.append({
            "take_id": f"t{i}", "movimento": "hero" if i == 3 else "corte",
            "ancora": "beat", "t_timeline_s": i, "dur_timeline_s": 1,
        })
    cfg = emenda.resolver_config({"emenda": {"punch_in": {"budget_frac": 0.4}}})
    saida, meta = emenda.normalizar_eventos(
        eventos, takes, seq_w=1920, seq_h=1080, config=cfg)
    corrigidos = [e for e in saida if (e.get("normalizacao") or {}).get("correcao_eye")]
    assert meta["budget_punch"] == 2
    assert len(corrigidos) <= 2
    assert saida[3]["normalizacao"]["correcao_eye"] is False
    assert all(e["normalizacao"]["z_frac"] <= 0.20 for e in corrigidos)

