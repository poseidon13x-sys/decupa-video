"""Contrato puro do roteiro usado pela camada de fala."""

import pytest

from brain.editar.fala_janelas import janelas_fala
from brain.editar.roteiro_fala import (
    EPS,
    bloco_de_palavras,
    dentro_do_teto,
    duracao,
    duracao_bloco,
    palavras_mantidas,
    runs_mantidos,
    validar,
)


def _palavras(*itens):
    return [
        {"word": palavra, "start": inicio, "end": fim}
        for palavra, inicio, fim in itens
    ]


def _bloco(texto, inicio, fim, destino=None):
    return {
        "src": "fala-01",
        "in_s": inicio,
        "out_s": fim,
        "palavras": _palavras((texto, inicio, fim)),
        "texto": texto,
        "destino": destino,
    }


def test_duracao_soma_blocos():
    roteiro = {
        "teto_s": 10.0,
        "blocos": [_bloco("primeiro", 1.0, 2.25),
                   _bloco("segundo", 8.0, 10.5)],
        "favoritos": [],
    }

    assert duracao(roteiro) == pytest.approx(3.75)


def test_dentro_do_teto_respeita_borda_e_epsilon():
    na_borda = {"teto_s": 1.0,
                "blocos": [_bloco("fala", 0.0, 1.0 + EPS)],
                "favoritos": []}
    fora = {"teto_s": 1.0,
            "blocos": [_bloco("fala", 0.0, 1.0 + EPS * 2.0)],
            "favoritos": []}

    assert dentro_do_teto(na_borda) is True
    assert dentro_do_teto(fora) is False


def test_bloco_de_palavras_deriva_limites_e_texto_reais():
    palavras = _palavras(
        ("  Eu", 3.1254, 3.4),
        ("falei  ", 3.5, 3.9),
        ("isso", 4.0, 4.3216),
    )

    bloco = bloco_de_palavras("A001", palavras, destino=12.5)

    assert bloco == {
        "src": "A001",
        "in_s": 3.1254,
        "out_s": 4.3216,
        "palavras": palavras,
        "texto": "Eu falei isso",
        "destino": 12.5,
    }


def test_validar_rejeita_texto_adulterado():
    bloco = _bloco("fala real", 1.0, 2.0)
    bloco["palavras"] = _palavras(("fala", 1.0, 1.4), ("real", 1.5, 2.0))
    bloco["texto"] = "fala inventada"

    with pytest.raises(ValueError, match="texto"):
        validar({"teto_s": 5.0, "blocos": [bloco], "favoritos": []})


def test_validar_e_idempotente_e_mantem_ordenacao_estavel():
    sem_ancora_a = _bloco("sem ancora a", 5.1116, 6.2224)
    sem_ancora_b = _bloco("sem ancora b", 7.3336, 8.4444)
    ancora_tarde = _bloco("ancora tarde", 3.1116, 4.2224, destino=9.0)
    ancora_cedo = _bloco("ancora cedo", 1.1116, 2.2224, destino=2.0)
    roteiro = {
        "teto_s": 20.0,
        "blocos": [ancora_tarde, sem_ancora_a, ancora_cedo, sem_ancora_b],
        "favoritos": [],
    }

    uma_vez = validar(roteiro)
    duas_vezes = validar(uma_vez)

    assert [b["texto"] for b in uma_vez["blocos"]] == [
        "ancora cedo", "sem ancora b", "ancora tarde", "sem ancora a",
    ]
    assert [(b["in_s"], b["out_s"]) for b in uma_vez["blocos"]] == [
        (1.112, 2.222), (7.334, 8.444), (3.112, 4.222), (5.112, 6.222),
    ]
    assert duas_vezes == uma_vez


def _bloco_palavras(itens, texto=None, destino=None):
    """Bloco word-level; cada item é (word, start, end) ou (word, start, end, fora)."""
    palavras = []
    for item in itens:
        palavra = {"word": item[0], "start": item[1], "end": item[2]}
        if len(item) > 3 and item[3]:
            palavra["fora"] = True
        palavras.append(palavra)
    mantidas = [p for p in palavras if not p.get("fora")]
    ref = mantidas or palavras
    return {
        "src": "fala-02",
        "in_s": ref[0]["start"],
        "out_s": ref[-1]["end"],
        "palavras": palavras,
        "texto": texto if texto is not None
        else " ".join(p["word"].strip() for p in mantidas),
        "destino": destino,
    }


def test_runs_mantidos_risca_meio_gera_dois_runs():
    bloco = _bloco_palavras([
        ("Como", 1.0, 1.2),
        ("é", 1.2, 1.3),
        ("que", 1.3, 1.5),
        ("a", 1.5, 1.6, True),
        ("mãe", 1.6, 1.9, True),
        ("tá", 2.0, 2.2),
    ])

    mantidas = palavras_mantidas(bloco)
    runs = runs_mantidos(bloco)

    assert [p["word"] for p in mantidas] == ["Como", "é", "que", "tá"]
    assert len(runs) == 2
    assert (runs[0]["in_s"], runs[0]["out_s"]) == (1.0, 1.5)
    assert (runs[1]["in_s"], runs[1]["out_s"]) == (2.0, 2.2)
    assert runs[0]["texto"] == "Como é que"
    assert runs[1]["texto"] == "tá"


def test_riscar_ponta_encolhe_in_out_e_duracao():
    bloco = _bloco_palavras([
        ("ééé", 0.0, 0.4, True),
        ("a", 0.4, 0.6),
        ("gente", 0.6, 1.0),
        ("realizou", 1.0, 1.6),
    ])

    normalizado = validar({"teto_s": 30.0, "blocos": [bloco], "favoritos": []})
    b = normalizado["blocos"][0]

    assert b["in_s"] == 0.4 and b["out_s"] == 1.6
    assert len(runs_mantidos(bloco)) == 1
    assert duracao_bloco(bloco) == pytest.approx(1.2)
    assert duracao(normalizado) == pytest.approx(1.2)


def test_validar_deriva_das_mantidas_e_trava_fidelidade():
    ok = _bloco_palavras([
        ("essa", 0.0, 0.3),
        ("voz", 0.3, 0.6, True),
        ("aqui", 0.6, 0.9),
    ])
    assert ok["texto"] == "essa aqui"
    validado = validar({"teto_s": 5.0, "blocos": [ok], "favoritos": []})
    assert validado["blocos"][0]["texto"] == "essa aqui"

    adulterado = _bloco_palavras([
        ("essa", 0.0, 0.3),
        ("voz", 0.3, 0.6, True),
        ("aqui", 0.6, 0.9),
    ], texto="essa voz aqui")
    with pytest.raises(ValueError, match="texto"):
        validar({"teto_s": 5.0, "blocos": [adulterado], "favoritos": []})


def test_bloco_sem_mantida_e_invalido():
    vazio = _bloco_palavras([
        ("tudo", 0.0, 0.3, True),
        ("fora", 0.3, 0.6, True),
    ], texto="")
    with pytest.raises(ValueError, match="palavra"):
        validar({"teto_s": 5.0, "blocos": [vazio], "favoritos": []})


def test_sem_risco_e_identico_ao_comportamento_antigo():
    bloco = _bloco_palavras([
        ("nada", 1.0, 1.4),
        ("riscado", 1.4, 2.0),
    ])
    assert len(runs_mantidos(bloco)) == 1
    assert duracao_bloco(bloco) == pytest.approx(1.0)
    assert duracao({"blocos": [bloco]}) == pytest.approx(
        float(bloco["out_s"]) - float(bloco["in_s"]))


def test_janelas_fala_cursor_zero_preserva_resultado_atual():
    args = (1.25, 11.25, [4.1, 8.8], 0.5)
    kwargs = {"alvo_expor": 0.35, "offset": 0.1, "meia": 0.25}

    atual = janelas_fala(*args, **kwargs)
    com_cursor_zero = janelas_fala(*args, cursor0=0.0, **kwargs)

    assert com_cursor_zero == atual


def test_janelas_fala_cursor_absoluto_desloca_todas_as_bordas():
    args = (1.25, 11.25, [4.1, 8.8], 0.5)
    kwargs = {"alvo_expor": 0.35, "offset": 0.1, "meia": 0.25}
    cursor0 = 37.125

    base = janelas_fala(*args, **kwargs)
    deslocadas = janelas_fala(*args, cursor0=cursor0, **kwargs)

    assert len(deslocadas) == len(base)
    for deslocada, (inicio, fim) in zip(deslocadas, base):
        assert deslocada == pytest.approx([inicio + cursor0, fim + cursor0])
