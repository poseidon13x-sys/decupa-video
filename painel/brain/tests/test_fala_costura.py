"""Costura determinística dos trechos ouro para a camada de fala."""

from copy import deepcopy
import random

import pytest

from brain.editar.fala_costura import costurar_auto, costurar_manual
from brain.editar.roteiro_fala import bloco_de_palavras, dentro_do_teto, duracao


def _palavras(*itens):
    return [
        {"word": palavra, "start": inicio, "end": fim}
        for palavra, inicio, fim in itens
    ]


def _take(src, palavras):
    return {
        "src": src,
        "in": palavras[0]["start"],
        "out": palavras[-1]["end"],
        "texto": " ".join(p["word"] for p in palavras),
        "palavras": palavras,
    }


class ClienteFixo:
    def __init__(self, ordem):
        self.ordem = list(ordem)
        self.chamadas = []

    def selecionar_ordenar(self, takes, *, seed):
        self.chamadas.append((deepcopy(takes), seed))
        return {"ordem": list(self.ordem)}


def _indice_contiguo(bloco, takes):
    """Devolve o início real; falha se o motor inventar ou pular palavras."""
    candidatos = [t for t in takes if t["src"] == bloco["src"]]
    for take in candidatos:
        reais = take["palavras"]
        tamanho = len(bloco["palavras"])
        for inicio in range(len(reais) - tamanho + 1):
            if reais[inicio:inicio + tamanho] == bloco["palavras"]:
                return inicio
    pytest.fail(f"bloco não é trecho word-level contínuo real: {bloco!r}")


def test_costurar_manual_preserva_ordem_do_editor_e_valida_fidelidade():
    segundo = bloco_de_palavras(
        "B.mov",
        _palavras(("segundo", 4.0, 4.4), ("trecho", 4.5, 5.0)),
        destino=8.0,
    )
    primeiro = bloco_de_palavras(
        "A.mov",
        _palavras(("primeiro", 1.0, 1.4), ("trecho", 1.5, 2.0)),
        destino=2.0,
    )
    escolhidos = [segundo, primeiro]
    original = deepcopy(escolhidos)

    roteiro = costurar_manual(escolhidos, 8.0)

    assert roteiro == {
        "teto_s": 8.0,
        "blocos": [segundo, primeiro],
        "favoritos": [],
    }
    assert escolhidos == original

    adulterado = deepcopy(primeiro)
    adulterado["texto"] = "texto inventado"
    with pytest.raises(ValueError, match="texto"):
        costurar_manual([adulterado], 8.0)


def test_costurar_auto_mock_entrega_roteiro_dentro_do_teto():
    takes = [
        _take("A.mov", _palavras(("A", 0.0, 0.5), ("inteira.", 0.5, 1.0))),
        _take("B.mov", _palavras(("B", 3.0, 3.5), ("inteira.", 3.5, 4.0))),
    ]

    roteiro = costurar_auto(takes, 1.0, cliente_llm=ClienteFixo([1, 0]))

    assert dentro_do_teto(roteiro)
    assert duracao(roteiro) == pytest.approx(1.0)
    assert [b["src"] for b in roteiro["blocos"]] == ["B.mov"]


def test_costurar_auto_prioriza_frase_e_so_desce_a_subfrase_com_teto_apertado():
    take = _take("fala.mov", _palavras(
        ("Primeira", 0.0, 0.4),
        ("frase.", 0.4, 1.0),
        ("Segunda", 1.15, 1.55),
        ("frase", 1.55, 2.0),
        ("longa.", 2.0, 2.7),
    ))
    cliente = ClienteFixo([0])

    na_fronteira = costurar_auto([take], 1.0, cliente_llm=cliente)
    apertado = costurar_auto([take], 0.45, cliente_llm=cliente)

    assert [b["texto"] for b in na_fronteira["blocos"]] == ["Primeira frase."]
    assert [b["texto"] for b in apertado["blocos"]] == ["Primeira"]
    assert dentro_do_teto(apertado)


def test_costurar_auto_trata_respiracao_como_fronteira_padrao():
    take = _take("respiro.mov", _palavras(
        ("antes", 0.0, 0.35),
        ("do", 0.35, 0.55),
        ("respiro", 0.55, 0.9),
        ("depois", 1.5, 1.85),
        ("dele", 1.85, 2.2),
    ))

    roteiro = costurar_auto([take], 0.9, cliente_llm=ClienteFixo([0]))

    assert [b["texto"] for b in roteiro["blocos"]] == ["antes do respiro"]


def test_costurar_auto_nunca_inventa_nem_pula_palavra_do_take_real():
    takes = [
        _take("A.mov", _palavras(
            ("Uma", 0.0, 0.2), ("fala", 0.2, 0.5), ("real.", 0.5, 0.8))),
        _take("B.mov", _palavras(
            ("Outra", 2.0, 2.3), ("frase", 2.3, 2.6),
            ("totalmente", 2.6, 3.0), ("real.", 3.0, 3.4))),
    ]

    roteiro = costurar_auto(takes, 1.45, cliente_llm=ClienteFixo([1, 0]))

    for bloco in roteiro["blocos"]:
        inicio = _indice_contiguo(bloco, takes)
        take = next(t for t in takes if t["src"] == bloco["src"])
        fim = inicio + len(bloco["palavras"])
        assert bloco["texto"] == " ".join(
            p["word"].strip() for p in take["palavras"][inicio:fim])


def test_costurar_auto_e_estavel_sob_mesma_seed_e_cliente_mockado():
    takes = [
        _take(f"{letra}.mov", _palavras((letra, i * 2.0, i * 2.0 + 0.5)))
        for i, letra in enumerate("ABCD")
    ]

    class ClientePorSeed:
        def selecionar_ordenar(self, itens, *, seed):
            ordem = list(range(len(itens)))
            random.Random(seed).shuffle(ordem)
            return {"ordem": ordem}

    um = costurar_auto(takes, 2.0, cliente_llm=ClientePorSeed(), seed=17)
    dois = costurar_auto(takes, 2.0, cliente_llm=ClientePorSeed(), seed=17)

    assert um == dois


def test_costurar_auto_sem_takes_suficientes_entrega_so_o_que_existe():
    take = _take(
        "unico.mov", _palavras(("Só", 8.0, 8.25), ("existe", 8.25, 8.7)))

    roteiro = costurar_auto([take], 12.0, cliente_llm=ClienteFixo([0]))

    assert [b["texto"] for b in roteiro["blocos"]] == ["Só existe"]
    assert duracao(roteiro) == pytest.approx(0.7)
    assert dentro_do_teto(roteiro)
    _indice_contiguo(roteiro["blocos"][0], [take])
