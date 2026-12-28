# -*- coding: utf-8 -*-
"""Costura pura de trechos ouro para o roteiro da camada de fala."""

from __future__ import annotations

from copy import deepcopy
import json
import re
import time

from brain.editar.roteiro_fala import EPS, bloco_de_palavras, dentro_do_teto, validar


RESPIRACAO_S = 0.45
_FIM_FRASE = re.compile(r"[.!?…]+[\"'”’)]*$")


class ClienteQwenOpenRouter:
    """Cliente de produção compatível com o Qwen3 já usado na narrativa.

    Transporte pelo cliente comum `brain/ia/openrouter.py` em modo legado
    (`politica=None`): o pedido é o de sempre (modelo, prompt, `temperature` 0,
    `seed`, `max_tokens` 1000, json_object) e a política de 3 tentativas com
    espera 4-8 s continua aqui. Melhoria consciente (25/09/2026): o pedido
    passa a mandar `usage.include` e o custo vira linha «narrativa» /
    «costura automática» no `custos.jsonl`."""

    def selecionar_ordenar(self, takes, *, seed):
        # Importação tardia: testes e costuras com fake não carregam o pipeline
        # pesado. Modelo, endpoint e descoberta da chave continuam com a fonte
        # de verdade já usada por pipeline_narrativa._qwen_grupos.
        from brain.ia import openrouter
        from brain.narrativa.pipeline_narrativa import (
            API_URL,
            MODELO_QWEN,
            _key_openrouter,
        )
        from brain.util.custos import registrar

        chave = _key_openrouter()
        if not chave:
            raise RuntimeError("OPENROUTER_API_KEY não encontrada")

        prompt = (
            "Você monta uma fala curta de vídeo com trechos reais já aprovados. "
            "Selecione só os takes que formam a narrativa mais clara e devolva "
            "a ordem por conteúdo, não pela gravação. Responda SOMENTE JSON no "
            'formato {"ordem":[ids]}. Não crie ids.\n\nTAKES:\n'
            + json.dumps(takes, ensure_ascii=False)
        )

        for tentativa in range(3):
            try:
                conteudo = openrouter.chat(
                    MODELO_QWEN,
                    [{"role": "user", "content": prompt}],
                    chave=chave,
                    url=API_URL,
                    timeout=180,
                    retries=1,
                    politica=None,
                    temperatura=0,
                    seed=int(seed),
                    max_tokens=1000,
                    json_objeto=True,
                    registrar=registrar,
                    ferramenta="narrativa",
                    detalhe="costura automática",
                )["texto"]
                achado = re.search(r"\{.*\}", conteudo, re.S)
                return json.loads(achado.group(0) if achado else conteudo)
            except Exception:
                if tentativa == 2:
                    raise
                time.sleep(4 * (tentativa + 1))


def _preparar_manual(blocos_escolhidos, teto_s):
    blocos = deepcopy(list(blocos_escolhidos))
    marcador = "_fala_costura_ordem"
    valores_anteriores = []
    for indice, bloco in enumerate(blocos):
        valores_anteriores.append((marcador in bloco, bloco.get(marcador)))
        bloco[marcador] = indice

    roteiro = validar({
        "teto_s": float(teto_s),
        "blocos": blocos,
        "favoritos": [],
    })
    roteiro["blocos"].sort(key=lambda bloco: bloco[marcador])
    for bloco, (existia, valor) in zip(roteiro["blocos"], valores_anteriores):
        if existia:
            bloco[marcador] = valor
        else:
            bloco.pop(marcador, None)
    return roteiro


def costurar_manual(blocos_escolhidos, teto_s):
    """Monta e valida o roteiro sem mudar a ordem escolhida pelo editor."""
    return _preparar_manual(blocos_escolhidos, teto_s)


def _limite_eh_fronteira(palavras, indice):
    atual = palavras[indice]
    if _FIM_FRASE.search(str(atual["word"]).strip()):
        return True
    if indice == len(palavras) - 1:
        return True
    proxima = palavras[indice + 1]
    return float(proxima["start"]) - float(atual["end"]) >= RESPIRACAO_S


def _frases(take):
    palavras = take["palavras"]
    inicio = 0
    saida = []
    for indice in range(len(palavras)):
        if _limite_eh_fronteira(palavras, indice):
            saida.append(palavras[inicio:indice + 1])
            inicio = indice + 1
    return saida


def _duracao_palavras(palavras):
    """Duração que restará depois do arredondamento feito por validar()."""
    return round(float(palavras[-1]["end"]), 3) - round(
        float(palavras[0]["start"]), 3)


def _itens_para_cliente(takes):
    itens = []
    for indice, take in enumerate(takes):
        itens.append({
            "id": indice,
            "src": take["src"],
            "texto": take.get("texto") or " ".join(
                str(p["word"]).strip() for p in take["palavras"]),
            "duracao_s": round(_duracao_palavras(take["palavras"]), 3),
        })
    return itens


def _chamar_cliente(cliente, itens, seed):
    metodos = ("selecionar_ordenar", "ordenar_selecionar", "selecionar", "ordenar")
    for nome in metodos:
        metodo = getattr(cliente, nome, None)
        if callable(metodo):
            return metodo(deepcopy(itens), seed=seed)
    if callable(cliente):
        return cliente(deepcopy(itens), seed=seed)
    raise TypeError(
        "cliente_llm precisa ser chamável ou oferecer selecionar_ordenar(takes, seed=...)"
    )


def _extrair_ordem(resposta, takes):
    if isinstance(resposta, str):
        achado = re.search(r"\{.*\}", resposta, re.S)
        resposta = json.loads(achado.group(0) if achado else resposta)
    if isinstance(resposta, dict):
        for chave in ("ordem", "selecionados", "selecao", "ids"):
            if chave in resposta:
                resposta = resposta[chave]
                break
        else:
            resposta = []

    por_src = {str(take["src"]): indice for indice, take in enumerate(takes)}
    ordem = []
    vistos = set()
    for valor in resposta or []:
        try:
            indice = int(valor)
        except (TypeError, ValueError):
            indice = por_src.get(str(valor), -1)
        if 0 <= indice < len(takes) and indice not in vistos:
            ordem.append(indice)
            vistos.add(indice)
    return ordem


def _maior_prefixo_que_cabe(palavras, teto_s):
    melhor = []
    for fim in range(1, len(palavras) + 1):
        trecho = palavras[:fim]
        if _duracao_palavras(trecho) <= teto_s + EPS:
            melhor = trecho
        else:
            break
    return melhor


def costurar_auto(takes_ouro, teto_s, *, cliente_llm=None, seed=0):
    """Seleciona por conteúdo e costura somente palavras contíguas dos takes.

    O cliente recebe uma lista enxuta de takes com ``id/src/texto/duracao_s`` e
    deve devolver ``{"ordem": [ids]}``. Um callable com a mesma assinatura
    também é aceito. Quando omitido, usa Qwen3 via OpenRouter.
    """
    teto_s = float(teto_s)
    if teto_s < 0:
        raise ValueError("teto_s não pode ser negativo")

    takes = deepcopy(list(takes_ouro))
    if not takes or teto_s <= EPS:
        return validar({"teto_s": teto_s, "blocos": [], "favoritos": []})
    for take in takes:
        if not take.get("palavras"):
            raise ValueError("todo take ouro precisa ter palavras word-level")

    cliente = cliente_llm if cliente_llm is not None else ClienteQwenOpenRouter()
    resposta = _chamar_cliente(cliente, _itens_para_cliente(takes), int(seed))
    ordem = _extrair_ordem(resposta, takes)

    candidatos = []
    for indice in ordem:
        for palavras in _frases(takes[indice]):
            candidatos.append((takes[indice]["src"], palavras))

    blocos = []
    restante = teto_s
    for src, palavras in candidatos:
        duracao = _duracao_palavras(palavras)
        if duracao <= restante + EPS:
            blocos.append(bloco_de_palavras(src, palavras))
            restante -= duracao

    # Qualidade antes de preenchimento: só sacrifica uma fronteira natural se,
    # sem isso, nenhuma frase inteira puder ser entregue.
    if not blocos:
        for src, palavras in candidatos:
            trecho = _maior_prefixo_que_cabe(palavras, teto_s)
            if trecho:
                blocos.append(bloco_de_palavras(src, trecho))
                break

    roteiro = validar({"teto_s": teto_s, "blocos": blocos, "favoritos": []})
    if not dentro_do_teto(roteiro):
        raise AssertionError("costura automática ultrapassou o teto")
    return roteiro
