# -*- coding: utf-8 -*-
"""brain/ia/json_solto.py — movido do Resumo do evento sem mudar comportamento."""
import pytest

from brain import resumo_evento_cli as CLI
from brain.ia import json_solto


def test_resumo_mantem_os_apelidos():
    assert CLI._parse_json_solto is json_solto.parse_json_solto
    assert CLI._falar_json is json_solto.falar_json
    assert CLI.RespostaIlegivel is json_solto.RespostaIlegivel
    assert CLI.INSTR_REPARO == json_solto.INSTR_REPARO
    assert CLI.LIMITE_ECO_REPARO == json_solto.LIMITE_ECO_REPARO == 2000


@pytest.mark.parametrize("texto", [
    '{"a": 1}',
    '```json\n{"a": 1}\n```',
    'Claro! Aqui está: {"a": 1} espero ter ajudado',
])
def test_parse_tolera_cerca_e_conversa(texto):
    assert json_solto.parse_json_solto(texto) == {"a": 1}


@pytest.mark.parametrize("texto", ["", None, "sem json nenhum", "{quebrado"])
def test_parse_ilegivel_da_recado_leigo(texto):
    with pytest.raises(json_solto.RespostaIlegivel) as erro:
        json_solto.parse_json_solto(texto)
    assert "Expecting" not in str(erro.value)


def test_falar_json_repara_uma_vez_e_avisa_no_stderr(capsys):
    pedidos = []

    def falar(sistema, usuario, max_tokens):
        pedidos.append(usuario)
        return "desculpe" if len(pedidos) == 1 else '{"ok": true}'

    dados = json_solto.falar_json(falar, "sis", "PEDIDO", 100, json_solto.Reparos(1))
    assert dados == {"ok": True}
    assert len(pedidos) == 2
    assert "Pedido original:\nPEDIDO" in pedidos[1]
    assert "desculpe" in pedidos[1]
    saida = capsys.readouterr()
    assert "AVISO a IA respondeu fora do formato" in saida.err
    assert saida.out == ""


def test_falar_json_sem_reparo_sobrando_sobe_o_erro():
    with pytest.raises(json_solto.RespostaIlegivel):
        json_solto.falar_json(lambda *a: "nada", "s", "u", 10, json_solto.Reparos(0))


def test_falar_json_exige_campo():
    respostas = iter(["lixo", '{"outra": 1}'])
    with pytest.raises(json_solto.RespostaIlegivel):
        json_solto.falar_json(lambda *a: next(respostas), "s", "u", 10,
                              json_solto.Reparos(1), exige="acontecimentos")
