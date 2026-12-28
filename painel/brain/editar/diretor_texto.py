"""Fronteira fechada da P5-A entre um pedido em texto e o Diretor.

Este módulo só entende e valida uma receita. Ele não lê memória, não resolve
acervos, não adapta o pool e nunca chama o planejador: essas conexões pertencem
à P5-B, depois da confirmação humana.
"""
from copy import deepcopy
import json
import re
import unicodedata
import uuid

from .diretor import _parse_json


class ErroDiretorTexto(ValueError):
    """A resposta não pertence ao contrato fechado do Diretor por texto."""


_CATALOGO = {
    "corte": ["regras", "festa_eletronica", "formatura", "emocional", "nicho"],
    "fala": ["off", "camada", "espinha"],
    "efeitos": ["flash", "bounce", "glitch", "flicker"],
    "ousadia": ["segura", "equilibrada", "ousada"],
    "cronologico": [False, True],
    "uso_assunto": ["priorizar", "somente"],
}
_GRUPOS = {"entendi", "preciso_confirmar", "nao_consigo_ainda"}
_CAMPOS_RECEITA = {"corte", "fala", "efeitos", "ousadia", "cronologico", "assuntos"}


def catalogo_fechado():
    """Devolve uma cópia do único vocabulário que pode chegar ao Diretor."""
    return deepcopy(_CATALOGO)


def _texto(valor):
    if not isinstance(valor, str) or not valor.strip():
        raise ErroDiretorTexto("texto obrigatório inválido")
    return valor.strip()


def _uuid(valor):
    if not isinstance(valor, str):
        raise ErroDiretorTexto("id do assunto inválido")
    try:
        normalizado = str(uuid.UUID(valor))
    except (ValueError, AttributeError, TypeError):
        raise ErroDiretorTexto("id do assunto não é UUID")
    if normalizado != valor.casefold():
        raise ErroDiretorTexto("id do assunto não é UUID canônico")
    return normalizado


def _manifesto_do(descritor):
    if not isinstance(descritor, dict):
        raise ErroDiretorTexto("descritor de evento inválido")
    evento = descritor.get("id", descritor.get("eventoId"))
    if not isinstance(evento, str) or not evento.strip():
        raise ErroDiretorTexto("descritor sem id de evento")
    manifesto = descritor.get("man", descritor.get("manifesto"))
    if not isinstance(manifesto, dict):
        raise ErroDiretorTexto("descritor sem manifesto explícito")
    return evento.strip(), manifesto


def dicionario_assuntos(selecionados, avisar=None):
    """Extrai somente assuntos aprovados dos manifestos já selecionados.

    ``selecionados`` é exatamente a lista de descritores materializada pelo
    resolvedor da ponte. Não há leitura de ``mem.acervos`` nem de disco aqui.
    """
    if not isinstance(selecionados, list):
        raise ErroDiretorTexto("eventos selecionados inválidos")
    resultado, pares, metadados = [], set(), {}
    invalidos = 0
    for descritor in selecionados:
        evento, manifesto = _manifesto_do(descritor)
        anotacoes = manifesto.get("anotacoes") or {}
        assuntos = anotacoes.get("assuntos_nomeados") if isinstance(anotacoes, dict) else None
        if assuntos is None:
            continue
        if not isinstance(assuntos, dict):
            invalidos += 1
            continue
        for assunto_id, assunto in assuntos.items():
            try:
                if not isinstance(assunto, dict):
                    raise ErroDiretorTexto("assunto nomeado inválido")
                uid = _uuid(assunto_id)
                nome = _texto(assunto.get("nome"))
                tipo = _texto(assunto.get("tipo"))
                anterior = metadados.get(uid)
                atual = (_normalizar_texto(nome), tipo)
                if anterior is not None and anterior != atual:
                    raise ErroDiretorTexto(
                        "o mesmo id de assunto tem nome ou tipo conflitante")
                par = (uid, evento)
                if par in pares:
                    raise ErroDiretorTexto("assunto repetido no mesmo evento")
                ocorrencias = assunto.get("ocorrencias")
                if not isinstance(ocorrencias, list):
                    raise ErroDiretorTexto("ocorrências do assunto inválidas")
                aprovadas = sum(1 for ocorrencia in ocorrencias
                                 if isinstance(ocorrencia, dict) and
                                 ocorrencia.get("decisao") == "aprovado")
            except ErroDiretorTexto:
                invalidos += 1
                continue
            metadados[uid] = atual
            if not aprovadas:
                continue
            pares.add(par)
            resultado.append({"id": uid, "nome": nome, "tipo": tipo,
                              "evento": evento, "qtd_aprovada": aprovadas})
    if invalidos and callable(avisar):
        plural = "assuntos" if invalidos != 1 else "assunto"
        avisar("Ignorei %d %s com dados incompletos; os demais continuam disponíveis."
               % (invalidos, plural))
    return resultado


def _normalizar_texto(valor):
    return unicodedata.normalize("NFC", valor).casefold()


def _ambiguos_no_texto(pedido, assuntos):
    """Não escolhe por nome quando dois IDs aprovados têm o mesmo rótulo."""
    texto = _normalizar_texto(pedido)
    por_nome = {}
    for assunto in assuntos:
        nome = _normalizar_texto(assunto["nome"])
        por_nome.setdefault(nome, {}).setdefault(assunto["id"], []).append(assunto)
    ambiguos = []
    for nome, por_id in por_nome.items():
        if nome and re.search(r"(?<!\w)%s(?!\w)" % re.escape(nome), texto) and len(por_id) > 1:
            for candidatos in por_id.values():
                ambiguos.extend(candidatos)
    return ambiguos


def _validar_receita(receita, assuntos):
    if not isinstance(receita, dict) or set(receita) != _CAMPOS_RECEITA:
        raise ErroDiretorTexto("schema da receita inválido")
    saida = {}
    for campo in ("corte", "fala", "ousadia"):
        valor = receita[campo]
        if not isinstance(valor, str) or valor not in _CATALOGO[campo]:
            raise ErroDiretorTexto("valor fechado inválido")
        saida[campo] = valor
    if type(receita["cronologico"]) is not bool:
        raise ErroDiretorTexto("cronológico precisa ser booleano")
    saida["cronologico"] = receita["cronologico"]
    efeitos = receita["efeitos"]
    if not isinstance(efeitos, list) or any(not isinstance(efeito, str) for efeito in efeitos):
        raise ErroDiretorTexto("lista de efeitos inválida")
    if len(efeitos) != len(set(efeitos)) or any(efeito not in _CATALOGO["efeitos"] for efeito in efeitos):
        raise ErroDiretorTexto("efeito não permitido")
    saida["efeitos"] = list(efeitos)
    conhecidos = {assunto["id"] for assunto in assuntos}
    escolhas, vistos = [], set()
    if not isinstance(receita["assuntos"], list):
        raise ErroDiretorTexto("lista de assuntos inválida")
    for escolha in receita["assuntos"]:
        if not isinstance(escolha, dict) or set(escolha) != {"id", "uso"}:
            raise ErroDiretorTexto("assunto precisa conter só id e uso")
        uid = _uuid(escolha.get("id"))
        uso = escolha.get("uso")
        if uid not in conhecidos or uid in vistos or not isinstance(uso, str) or uso not in _CATALOGO["uso_assunto"]:
            raise ErroDiretorTexto("assunto não permitido")
        vistos.add(uid)
        escolhas.append({"id": uid, "uso": uso})
    saida["assuntos"] = escolhas
    return saida


def validar_resposta(resposta, assuntos):
    """Valida completamente a resposta do LLM antes de qualquer planejador."""
    if not isinstance(resposta, dict) or not isinstance(resposta.get("grupo"), str):
        raise ErroDiretorTexto("resposta inválida")
    grupo = resposta["grupo"]
    if grupo not in _GRUPOS:
        raise ErroDiretorTexto("grupo de resposta inválido")
    if grupo != "entendi":
        if set(resposta) != {"grupo"}:
            raise ErroDiretorTexto("resposta sem receita inválida")
        return {"grupo": grupo}
    if set(resposta) != {"grupo", "receita"}:
        raise ErroDiretorTexto("resposta com receita inválida")
    return {"grupo": "entendi", "receita": _validar_receita(resposta["receita"], assuntos)}


def _nao_consigo(codigo):
    return {"grupo": "nao_consigo_ainda", "codigo": codigo}


def interpretar_pedido(pedido, selecionados, chamar_llm):
    """Interpreta texto com LLM injetado, mas só devolve dados fechados e seguros.

    O chamador injeta o transporte já existente. Esta função não cria cliente de
    rede e tampouco importa/chama o planejador do Diretor.
    """
    if not isinstance(pedido, str) or not pedido.strip():
        return {"grupo": "preciso_confirmar"}
    if "glow" in _normalizar_texto(pedido):
        return _nao_consigo("efeito_nao_disponivel")
    try:
        assuntos = dicionario_assuntos(
            selecionados, avisar=lambda mensagem: print(
                "AVISO " + mensagem, flush=True))
    except ErroDiretorTexto:
        return _nao_consigo("dicionario_invalido")
    ambiguos = _ambiguos_no_texto(pedido, assuntos)
    if ambiguos:
        return {"grupo": "preciso_confirmar", "assuntos": deepcopy(ambiguos)}
    if not callable(chamar_llm):
        return _nao_consigo("interpretador_indisponivel")
    prompt = json.dumps({
        "pedido": pedido,
        "catalogo": catalogo_fechado(),
        "assuntos": assuntos,
        "resposta": {
            "grupo": "entendi|preciso_confirmar|nao_consigo_ainda",
            "receita": {"corte": "id fechado", "fala": "id fechado",
                         "efeitos": ["ids fechados"], "ousadia": "id fechado",
                         "cronologico": False, "assuntos": [{"id": "UUID", "uso": "id fechado"}]},
        },
    }, ensure_ascii=False)
    try:
        bruto = chamar_llm(prompt)
        if not isinstance(bruto, str):
            raise ErroDiretorTexto("LLM não devolveu JSON")
        return validar_resposta(_parse_json(bruto), assuntos)
    except Exception:
        return _nao_consigo("resposta_invalida")
