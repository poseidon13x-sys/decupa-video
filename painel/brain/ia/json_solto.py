# -*- coding: utf-8 -*-
"""Leitura tolerante do JSON que a IA devolve + um pedido de reparo.

Movido de `brain/resumo_evento_cli.py` (25/09/2026) SEM mudar comportamento: o
CLI do Resumo continua expondo `_parse_json_solto`, `_falar_json`,
`RespostaIlegivel` e `INSTR_REPARO` como apelidos destes nomes.
"""
import json
import re
import sys

INSTR_REPARO = (
    "Sua resposta anterior não veio no formato combinado ({motivo}). "
    "Devolva SOMENTE o JSON pedido, sem texto em volta.")
LIMITE_ECO_REPARO = 2000     # quanto da resposta torta volta no pedido de reparo


class RespostaIlegivel(RuntimeError):
    """A IA respondeu, mas não veio JSON aproveitável. A mensagem já é o recado
    leigo que vai para o painel — nada de jargão de parser."""


def parse_json_solto(texto):
    """A resposta às vezes vem com conversa ou cerca de markdown em volta.

    Quando não dá para achar JSON nenhum, o erro sobe já traduzido: jargão de
    parser («Expecting value: line 1 column 1») não é recado de editor."""
    txt = str(texto or "").strip()
    if txt.startswith("```"):
        txt = re.sub(r"^```[a-zA-Z]*\s*", "", txt)
        txt = re.sub(r"```\s*$", "", txt).strip()
    try:
        return json.loads(txt)
    except Exception:
        i, j = txt.find("{"), txt.rfind("}")
        if i >= 0 and j > i:
            try:
                return json.loads(txt[i:j + 1])
            except Exception:
                pass
        raise RespostaIlegivel(
            "a IA devolveu uma resposta vazia ou fora do formato combinado")


def _aviso_no_log(texto):
    """Bastidor da conversa com a IA: vai só para o stderr (não vira linha no
    painel). Idêntico ao `_aviso(..., so_no_log=True)` do Resumo."""
    print("AVISO " + str(texto), flush=True, file=sys.stderr)


class Reparos(object):
    """Contador simples de pedidos de reparo que ainda cabem."""

    def __init__(self, sobrando=1):
        self.sobrando = max(0, int(sobrando or 0))

    def pegar(self):
        if self.sobrando <= 0:
            return False
        self.sobrando -= 1
        return True


def falar_json(falar, sistema, usuario, max_tokens, reparos, exige=None,
               aviso=None):
    """Pede o JSON à IA; se a resposta vier fora do formato, pede UMA vez de novo.

    `falar(sistema, usuario, max_tokens) -> texto`; `reparos.pegar()` diz se
    ainda cabe um reparo. Responder com conversa em volta do JSON é o tropeço
    mais comum da IA — e o mais barato de consertar. O segundo pedido leva tudo
    de novo — a mesma instrução, o mesmo dossiê e a resposta torta em anexo:
    quando a resposta veio vazia ou cortada não há o que reformatar, e sem o
    material na frente a IA não teria como acertar. Se a segunda resposta
    também não vier legível — ou vier sem o que foi pedido (`exige`) — o recado
    sobe e quem chamou decide: descartar aquele trecho ou dar a rodada por
    falhada."""
    texto = falar(sistema, usuario, max_tokens)
    try:
        return parse_json_solto(texto)
    except RespostaIlegivel as tropeco:
        if not reparos.pegar():
            raise
        (aviso or _aviso_no_log)("a IA respondeu fora do formato; pedi de novo")
        pedido = (INSTR_REPARO.format(motivo=tropeco)
                  + "\n\nPedido original:\n" + usuario
                  + "\n\nSua resposta anterior (truncada):\n"
                  + str(texto or "")[:LIMITE_ECO_REPARO])
        dados = parse_json_solto(falar(sistema, pedido, max_tokens))
        if exige and not (isinstance(dados, dict) and dados.get(exige)):
            # veio JSON, mas não o JSON que foi pedido: para quem chamou isso é
            # o mesmo que não ter vindo nada aproveitável
            raise tropeco
        return dados
