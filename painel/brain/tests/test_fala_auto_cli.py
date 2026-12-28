# -*- coding: utf-8 -*-
"""Entrada do painel para a costura automática da camada de fala."""
import io
import json

import pytest

from brain.editar.fala_auto_cli import gerar_roteiro_auto, main
from brain.editar.roteiro_fala import dentro_do_teto


class ClienteMock:
    def __init__(self, ordem):
        self.ordem = list(ordem)
        self.chamadas = []

    def selecionar_ordenar(self, takes, *, seed):
        self.chamadas.append((takes, seed))
        return {"ordem": self.ordem}


def _manifesto(tmp_path):
    caminho = tmp_path / "DECUPADO_FALA_manifest.json"
    caminho.write_text(json.dumps({
        "originais": {
            "fala_a": "D:/originais/Entrevista A.mov",
            "fala_b": "D:/originais/Entrevista B.mov",
            "descartada": "D:/originais/Descartada.mov",
        },
        "takes": [
            {
                "src": "fala_a", "in": 0.0, "out": 1.0, "pilha": "ouro",
                "texto": "Primeira fala.",
                "palavras": [
                    {"word": "Primeira", "start": 0.0, "end": 0.45},
                    {"word": "fala.", "start": 0.45, "end": 1.0},
                ],
            },
            {
                "src": "descartada", "in": 2.0, "out": 2.4,
                "pilha": "variacao", "texto": "Não pode entrar.",
                "palavras": [
                    {"word": "Não", "start": 2.0, "end": 2.2},
                    {"word": "entra.", "start": 2.2, "end": 2.4},
                ],
            },
            {
                "src": "fala_b", "in": 4.0, "out": 5.0, "pilha": "ouro",
                "texto": "Segunda fala.",
                "palavras": [
                    {"word": "Segunda", "start": 4.0, "end": 4.5},
                    {"word": "fala.", "start": 4.5, "end": 5.0},
                ],
            },
        ],
    }, ensure_ascii=False), encoding="utf-8")
    return caminho


def test_entrada_auto_filtra_ouro_resolve_original_e_respeita_teto(tmp_path):
    caminho = _manifesto(tmp_path)
    cliente = ClienteMock([1, 0])

    roteiro = gerar_roteiro_auto(
        caminho, 1.0, seed=37, cliente_llm=cliente)

    assert dentro_do_teto(roteiro)
    assert [bloco["src"] for bloco in roteiro["blocos"]] == [
        "D:/originais/Entrevista B.mov"]
    assert roteiro["blocos"][0]["texto"] == "Segunda fala."
    assert roteiro["blocos"][0]["palavras"] == [
        {"word": "Segunda", "start": 4.0, "end": 4.5},
        {"word": "fala.", "start": 4.5, "end": 5.0},
    ]
    assert cliente.chamadas[0][1] == 37
    assert [take["src"] for take in cliente.chamadas[0][0]] == [
        "D:/originais/Entrevista A.mov",
        "D:/originais/Entrevista B.mov",
    ]


def test_main_injetavel_imprime_o_roteiro_json_que_o_painel_le(tmp_path):
    caminho = _manifesto(tmp_path)
    saida = io.StringIO()

    retorno = main(
        [str(caminho), "1.0", "--seed", "9"],
        cliente_llm=ClienteMock([0, 1]), saida=saida)

    impresso = json.loads(saida.getvalue().strip().splitlines()[-1])
    assert impresso == retorno
    assert dentro_do_teto(impresso)
    assert impresso["blocos"][0]["src"] == "D:/originais/Entrevista A.mov"


def test_entrada_auto_recusa_manifesto_sem_take_ouro_em_linguagem_leiga(tmp_path):
    caminho = tmp_path / "DECUPADO_FALA_manifest.json"
    caminho.write_text(json.dumps({
        "takes": [{"src": "x", "pilha": "variacao", "texto": "fora"}]
    }), encoding="utf-8")

    with pytest.raises(ValueError, match="fala ouro"):
        gerar_roteiro_auto(caminho, 10, cliente_llm=ClienteMock([]))
