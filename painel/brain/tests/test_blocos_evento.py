# -*- coding: utf-8 -*-
"""Contratos da spec aprovada de blocos por evento e ancoras de drop."""
from brain.editar import blocos_evento as B


def _take(evento, nome, dur=2.0, inicio=0.0):
    return {
        "_evento": evento,
        "src": nome,
        "orig": f"F:/{evento}/{nome}.mov",
        "in": inicio,
        "out": inicio + dur,
    }


def test_ordem_remove_acervo_ausente_e_anexa_novo_sem_quebrar():
    ordem, ausentes = B.normalizar_ordem(
        ["Evento 3", "Removido", "Evento 1"],
        ["Evento 1", "Evento 2", "Evento 3"],
    )

    assert ordem == ["Evento 3", "Evento 1", "Evento 2"]
    assert ausentes == ["Removido"]


def test_blocos_sao_proporcionais_ao_material_e_contiguos():
    grupos = [
        ("A", [_take("A", "a1"), _take("A", "a2"), _take("A", "a3")]),
        ("B", [_take("B", "b1")]),
    ]

    plano = B.planejar_blocos(
        40.0, grupos, bpm=120.0, fase_s=0.0, momentos_musicais=[]
    )

    assert [(b["evento"], b["inicio"], b["fim"]) for b in plano] == [
        ("A", 0.0, 30.0),
        ("B", 30.0, 40.0),
    ]


def test_fronteira_prefere_drop_proximo_e_sem_drop_cai_na_batida():
    grupos = [
        ("A", [_take("A", "a1")]),
        ("B", [_take("B", "b1")]),
    ]

    com_drop = B.planejar_blocos(
        20.0, grupos, bpm=120.0, fase_s=0.0,
        momentos_musicais=[{"t": 11.0, "tipo": "drop"}],
    )
    sem_drop = B.planejar_blocos(
        19.4, grupos, bpm=120.0, fase_s=0.1, momentos_musicais=[]
    )

    assert com_drop[0]["fim"] == 11.0
    assert com_drop[0]["fronteira"] == "drop"
    assert sem_drop[0]["fim"] == 9.6
    assert sem_drop[0]["fronteira"] == "batida"


def test_bloco_pobre_nao_estica_ate_drop_alem_do_material():
    grupos = [
        ("Pobre", [_take("Pobre", "unico", dur=2.0)]),
        ("Rico", [_take("Rico", "longo", dur=6.0)]),
    ]

    plano = B.planejar_blocos(
        8.0, grupos, bpm=120.0, fase_s=0.0,
        momentos_musicais=[{"t": 4.0, "tipo": "drop"}],
    )

    assert plano[0]["fim"] == 2.0
    assert plano[1]["inicio"] == 2.0
    assert plano[0]["fim"] <= plano[0]["material_s"]
    assert "Pobre" in plano[0]["aviso"]
    assert "encolheu" in plano[0]["aviso"]


def test_ancora_usa_orig_e_in_e_nao_colide_por_src():
    pool = [
        _take("Evento 1", "C0001", inicio=1.0),
        _take("Evento 2", "C0001", inicio=12.4),
    ]
    ancoras = [{
        "drop": 0,
        "acervo": "Evento 2",
        "orig": "F:/Evento 2/C0001.mov",
        "in": 12.4,
    }]

    fixadas, avisos = B.resolver_ancoras(ancoras, pool, n_drops=1)

    assert fixadas[0]["_evento"] == "Evento 2"
    assert fixadas[0]["in"] == 12.4
    assert avisos == []


def test_ultima_ancora_do_mesmo_drop_vence_e_invalida_avisa():
    a = _take("A", "a")
    b = _take("B", "b")
    fixadas, avisos = B.resolver_ancoras([
        {"drop": 0, "acervo": "A", "orig": a["orig"], "in": a["in"]},
        {"drop": 0, "acervo": "B", "orig": b["orig"], "in": b["in"]},
        {"drop": 7, "acervo": "B", "orig": b["orig"], "in": b["in"]},
    ], [a, b], n_drops=1)

    assert fixadas == {0: b}
    assert any("drop 8" in aviso for aviso in avisos)


def test_fatia_musical_desloca_drops_fills_e_secoes():
    musica = {
        "bpm": 120.0,
        "fase_s": 0.0,
        "dur_s": 30.0,
        "drops": [{"t": 5.0, "intensidade": 0.4}, {"t": 15.0, "intensidade": 1.0}],
        "fills": [{"t": 12.0, "intensidade": 2.0}],
        "secoes": {"pre_drop": [0.0, 15.0], "drop": [15.0, 25.0]},
    }

    fatia, indices = B.fatiar_musica(musica, 10.0, 20.0)

    assert fatia["dur_s"] == 10.0
    assert fatia["drops"] == [{"t": 5.0, "intensidade": 1.0}]
    assert fatia["fills"] == [{"t": 2.0, "intensidade": 2.0}]
    assert fatia["secoes"] == {"pre_drop": [0.0, 5.0], "drop": [5.0, 10.0]}
    assert indices == {1: 0}
