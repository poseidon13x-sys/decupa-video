# -*- coding: utf-8 -*-
"""Agrupamento de retakes da fala pelo cliente comum (pronto para o pipeline).

Substituto de `pipeline_narrativa._qwen_grupos` — a migração em si é de outro
agente; aqui fica a função pronta, com o mesmo contrato de saída:

    agrupar(itens, modelo, registrar) ->
        {"grupos": [[int, …]], "incompletas": set[int], "bastidor": set[int]}
        ou None (sem chave, IA fora do ar ou resposta que não serviu)

O que muda em relação ao Qwen legado: json_schema `{grupos, incompletas,
bastidor}` (strict), política da fala (sem coleta de dados, parâmetros
exigidos), transcrição PRIMEIRO no pedido (cache), `reasoning.effort` explícito,
uma repetição mandando o erro de validação, e ids fora do intervalo descartados
(zero id inventado). Com um modelo que o catálogo diz não ter schema, o pedido
cai para `json_object` e a validação continua local.
"""
import json
import sys

from brain.ia import chaves
from brain.ia import openrouter as OR

MODELO_PADRAO = "openai/gpt-6-luna"
LIMITE_TEXTO = 400
MAX_TOKENS = 2000

ESQUEMA_GRUPOS = {
    "type": "object",
    "properties": {
        "grupos": {"type": "array",
                   "items": {"type": "array", "items": {"type": "integer"}}},
        "incompletas": {"type": "array", "items": {"type": "integer"}},
        "bastidor": {"type": "array", "items": {"type": "integer"}},
    },
    "required": ["grupos", "incompletas", "bastidor"],
    "additionalProperties": False,
}

INSTRUCOES = (
    "Estas são falas transcritas de takes BRUTOS de depoimento/entrevista em "
    "português, na ordem de gravação (lista TAKES acima). O entrevistado às "
    "vezes regrava a mesma fala várias vezes (tentativas). Responda SÓ um "
    "objeto JSON:\n"
    '{"grupos": [[ids da MESMA fala tentada de novo]], '
    '"incompletas": [ids de tentativa abortada/cortada no meio], '
    '"bastidor": [ids que são conversa de bastidor/instrução de gravação, '
    "não depoimento]}\n"
    "Regras: só agrupe quando o CONTEÚDO é claramente a mesma fala regravada "
    "(mesmo assunto reformulado conta). Fala única não entra em grupos. "
    "Ids fora de qualquer lista são depoimento normal. Use só ids da lista.")


def itens_de(takes, limite=LIMITE_TEXTO):
    """Takes do pipeline (`src`, `texto`) → itens `{id, fonte, texto}` (id = posição)."""
    saida = []
    for i, take in enumerate(takes or []):
        take = take if isinstance(take, dict) else {}
        saida.append({"id": i,
                      "fonte": take.get("src", take.get("fonte")),
                      "texto": str(take.get("texto") or "")[:limite]})
    return saida


def sanear(dados, n):
    """Só ids 0 ≤ id < n; grupo com < 2 ids some; id em dois grupos fica no 1º."""
    def _ids(lista):
        saida = []
        for valor in lista or []:
            try:
                i = int(valor)
            except (TypeError, ValueError):
                continue
            if 0 <= i < n and i not in saida:
                saida.append(i)
        return saida

    usados, grupos = set(), []
    for grupo in (dados or {}).get("grupos") or []:
        ids = [i for i in _ids(grupo if isinstance(grupo, list) else []) if i not in usados]
        if len(ids) >= 2:
            grupos.append(ids)
            usados.update(ids)
    return {"grupos": grupos,
            "incompletas": set(_ids((dados or {}).get("incompletas"))),
            "bastidor": set(_ids((dados or {}).get("bastidor")))}


def _aviso_stderr(texto):
    print("AVISO grupos: %s" % texto, file=sys.stderr, flush=True)


def agrupar(itens, modelo=MODELO_PADRAO, registrar=None, chave=None,
            esforco="low", ferramenta="falas_grupos", detalhe="agrupar retakes",
            session_id=None, politica=OR.POLITICA_FALA, temperatura=0,
            timeout=180, retries=3, catalogo=None, aviso=None):
    """Uma chamada (mais no máximo um reparo). `itens` = takes do pipeline
    (`{src, texto}`) ou já `{id, fonte, texto}` com id = posição.

    `registrar` = callback de custo (ex.: `brain.util.custos.registrar`);
    `temperatura` só vai se o catálogo aceita (Luna não aceita). Nunca levanta."""
    aviso = aviso or _aviso_stderr
    lista = list(itens or [])
    if not lista:
        return {"grupos": [], "incompletas": set(), "bastidor": set()}
    if chave is None:
        chave = chaves.ler(chaves.OPENROUTER)
    if not chave:
        return None
    if all(isinstance(t, dict) and "id" in t and "texto" in t and "src" not in t
           for t in lista):
        prontos = [{"id": int(t["id"]), "fonte": t.get("fonte"),
                    "texto": str(t.get("texto") or "")[:LIMITE_TEXTO]} for t in lista]
    else:
        prontos = itens_de(lista)
    try:
        resposta = OR.chat_json(
            modelo, ESQUEMA_GRUPOS,
            dado="TAKES:\n" + json.dumps(prontos, ensure_ascii=False),
            usuario=INSTRUCOES, chave=chave, esforco=esforco,
            max_tokens=MAX_TOKENS, temperatura=temperatura, politica=politica,
            session_id=session_id, registrar=registrar, ferramenta=ferramenta,
            detalhe=detalhe, timeout=timeout, retries=retries,
            nome_esquema="grupos_de_fala", catalogo=catalogo, aviso=aviso)
    except Exception as exc:
        aviso(str(exc)[:160] or type(exc).__name__)
        return None
    return sanear(resposta["dados"], len(lista))
