# -*- coding: utf-8 -*-
"""Juiz Jev (TypeSafe, `typesafe/jev-1.13`) pela OpenRouter.

O Jev não escreve texto: recebe um `state` (o trecho/beat — NUNCA o corpus
inteiro) e perguntas tipadas, e devolve decisões com probabilidade:

  - noul   → `{"type":"noul","noul":0.83}` (probabilidade do SIM; sem confiança)
  - choice → `{"choice":"b","probabilities":{…},"confidence":0.9}`
  - score  → `{"score":1.15,"legend":{…},"probabilities":{"0":…},"confidence":…}`

Pedido: `POST https://openrouter.ai/api/alpha/decisions` com
`{model, state, questions:{id:{type, instructions, criteria}}}`. Instruções e
critérios em INGLÊS (em espanhol o Jev perdeu 3–6 pontos).

Regras deste módulo:
  - nunca derruba o motor: `decidir` sempre devolve um dict (`ok` diz se deu);
  - cache em `.ia_cache/jev/<sha1>.json` (mesmo state + perguntas = mesma resposta);
  - reserva quando o Jev falha: GPT-6 Luna com `reasoning.effort=none` e
    json_schema (mesmas perguntas, respostas no mesmo formato normalizado);
  - custo pelo callback `registrar` e, quando o chamador pede, uma linha por
    decisão em `<pasta>/analise_fala/decisoes_motor.jsonl` (sem o texto do state).
"""
import hashlib
import json
import math
import os
import tempfile
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

from brain.ia import chaves
from brain.ia import openrouter as OR

URL = "https://openrouter.ai/api/alpha/decisions"
MODELO = "typesafe/jev-1.13"
MODELO_RESERVA = "openai/gpt-6-luna"
TETO_TOKENS_STATE = 24000     # contexto do Jev = 32k (state + perguntas)
PARALELO = 4
MAX_NIVEIS = 10
ARQUIVO_DECISOES = os.path.join("analise_fala", "decisoes_motor.jsonl")

SISTEMA_RESERVA = (
    "You are a strict, literal judge. Read the STATE and answer every question "
    "independently (questions do not see each other). Use only what is in the "
    "STATE. Answer ONLY with JSON that matches the schema.")

_TRAVA_LOG = threading.Lock()


def pasta_cache(raiz=None):
    return Path(raiz or chaves.RAIZ) / ".ia_cache" / "jev"


# ------------------------------------------------------------- perguntas
def noul(instrucoes, criterio=None):
    """Pergunta sim/não. A resposta é a probabilidade do SIM.

    A API do Jev exige `criteria` de noul como OBJETO {"true": ..., "false": ...}
    (string devolve HTTP 400 — conferido ao vivo em 25/09). Aceita dict pronto
    ou uma string (vira o lado "true"; "false" = "Otherwise.")."""
    pergunta = {"type": "noul", "instructions": str(instrucoes)}
    if isinstance(criterio, dict):
        pergunta["criteria"] = {"true": str(criterio.get("true", "Yes.")),
                                "false": str(criterio.get("false", "Otherwise."))}
    elif criterio:
        pergunta["criteria"] = {"true": str(criterio), "false": "Otherwise."}
    return pergunta


def escolha(instrucoes, opcoes):
    """Uma entre até 255 opções. `opcoes` = {chave: descrição} ou lista de chaves."""
    if isinstance(opcoes, dict):
        criterios = {str(k): str(v) for k, v in opcoes.items()}
    else:
        criterios = {str(k): str(k) for k in opcoes}
    if not 2 <= len(criterios) <= 255:
        raise ValueError("choice precisa de 2 a 255 opções")
    return {"type": "choice", "instructions": str(instrucoes), "criteria": criterios}


def nota(instrucoes, niveis):
    """Escala ordenada (2 a 10 níveis, do pior ao melhor). A resposta é a
    posição ponderada (0 … n-1)."""
    niveis = [str(n) for n in niveis]
    if not 2 <= len(niveis) <= MAX_NIVEIS:
        raise ValueError("score precisa de 2 a %d níveis" % MAX_NIVEIS)
    return {"type": "score", "instructions": str(instrucoes), "criteria": niveis}


# ------------------------------------------------------------- utilidades
def texto_do_state(state):
    if isinstance(state, str):
        return state
    return json.dumps(state, ensure_ascii=False, sort_keys=True)


def estimar_tokens(texto):
    """Estimativa conservadora para pt-BR (≈ 3,5 caracteres por token)."""
    return int(math.ceil(len(str(texto or "")) / 3.5))


def chave_cache(modelo, state, perguntas):
    bruto = json.dumps({"m": modelo, "s": state, "q": perguntas},
                       ensure_ascii=False, sort_keys=True)
    return hashlib.sha1(bruto.encode("utf-8")).hexdigest()


def _num(valor):
    try:
        return float(valor)
    except (TypeError, ValueError):
        return None


def normalizar(resposta, pergunta=None):
    """Resposta crua de uma pergunta → `{tipo, valor, probabilidades,
    confianca}` (+ `sim` no noul, `nivel` no score). None se não der para ler."""
    if not isinstance(resposta, dict):
        return None
    tipo = resposta.get("type") or (pergunta or {}).get("type")
    probs = resposta.get("probabilities")
    probs = probs if isinstance(probs, dict) else {}
    conf = _num(resposta.get("confidence"))
    if tipo == "noul":
        bruto = resposta.get("noul")
        if isinstance(bruto, bool):
            valor = 1.0 if bruto else 0.0
        else:
            valor = _num(bruto)
        if valor is None:
            return None
        valor = min(1.0, max(0.0, valor))
        return {"tipo": "noul", "valor": valor, "sim": valor >= 0.5,
                "probabilidades": probs, "confianca": conf}
    if tipo == "choice":
        valor = resposta.get("choice")
        if valor is None:
            return None
        opcoes = (pergunta or {}).get("criteria")
        if isinstance(opcoes, dict) and str(valor) not in opcoes:
            return None     # opção inventada não passa
        return {"tipo": "choice", "valor": str(valor),
                "probabilidades": probs, "confianca": conf}
    if tipo == "score":
        valor = _num(resposta.get("score"))
        if valor is None:
            return None
        niveis = (pergunta or {}).get("criteria")
        if isinstance(niveis, list) and niveis:
            valor = min(float(len(niveis) - 1), max(0.0, valor))
        return {"tipo": "score", "valor": valor, "nivel": int(round(valor)),
                "probabilidades": probs, "confianca": conf}
    return None


def _normalizar_todas(respostas, perguntas):
    saida = {}
    for qid, pergunta in perguntas.items():
        item = normalizar((respostas or {}).get(qid), pergunta)
        if item is not None:
            saida[qid] = item
    return saida


def _ler_cache(caminho):
    try:
        with open(caminho, encoding="utf-8") as arquivo:
            dado = json.load(arquivo)
        return dado if isinstance(dado, dict) and isinstance(dado.get("respostas"), dict) else None
    except (OSError, ValueError):
        return None


def _gravar_cache(caminho, dado):
    try:
        caminho.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(prefix=".jev-", suffix=".tmp", dir=str(caminho.parent))
        with os.fdopen(fd, "w", encoding="utf-8") as arquivo:
            json.dump(dado, arquivo, ensure_ascii=False)
        os.replace(tmp, str(caminho))
    except Exception:
        pass


def arquivo_decisoes(log):
    """`log` = pasta de trabalho (→ analise_fala/decisoes_motor.jsonl) ou o
    próprio arquivo `.jsonl`."""
    caminho = str(log)
    if caminho.lower().endswith(".jsonl"):
        return caminho
    return os.path.join(caminho, ARQUIVO_DECISOES)


def _logar(log, registro):
    if not log:
        return
    try:
        caminho = arquivo_decisoes(log)
        os.makedirs(os.path.dirname(caminho) or ".", exist_ok=True)
        linha = json.dumps(registro, ensure_ascii=False, separators=(",", ":"))
        with _TRAVA_LOG:
            with open(caminho, "a", encoding="utf-8") as arquivo:
                arquivo.write(linha + "\n")
    except Exception:
        pass


def _registrar(registrar, ferramenta, modelo, custo, estimado, detalhe, tokens):
    if not registrar or not ferramenta:
        return
    kwargs = {"detalhe": detalhe, "estimado": estimado}
    if tokens:
        kwargs["tokens"] = tokens
    try:
        registrar(ferramenta, modelo, "usd", custo, **kwargs)
    except Exception:
        pass


# ------------------------------------------------------------------ Jev
def _post(pedido, chave, url, timeout, retries, espera):
    """Um POST no /decisions. Repete em 429/5xx e rede; levanta no resto."""
    dados = json.dumps(pedido, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=dados, headers={
        "Authorization": "Bearer %s" % chave,
        "Content-Type": "application/json",
        "HTTP-Referer": OR.REFERER,
        "X-Title": "DECUPA.VIDEO - Juiz da fala",
    })
    espera = espera or (lambda i: 1.0 * (i + 1))
    for i in range(max(1, retries)):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resposta:
                return json.loads(resposta.read())
        except urllib.error.HTTPError as exc:
            if exc.code in OR.RETRY_HTTP and i < retries - 1:
                time.sleep(espera(i))
                continue
            raise OR.ErroHTTP(exc.code, exc.read()[:200])
        except (urllib.error.URLError, TimeoutError):
            if i < retries - 1:
                time.sleep(espera(i))
                continue
            raise
    raise RuntimeError("falha após retries")


def esquema_reserva(perguntas):
    """json_schema com uma propriedade por pergunta (modo strict)."""
    props = {}
    for qid, pergunta in perguntas.items():
        tipo = pergunta.get("type")
        if tipo == "noul":
            props[qid] = {"type": "number", "minimum": 0, "maximum": 1}
        elif tipo == "choice":
            props[qid] = {"type": "string", "enum": list(pergunta.get("criteria") or {})}
        else:
            niveis = pergunta.get("criteria") or []
            props[qid] = {"type": "integer", "minimum": 0,
                          "maximum": max(1, len(niveis) - 1)}
    return {"type": "object", "properties": props, "required": list(props),
            "additionalProperties": False}


def pedido_reserva(perguntas):
    """Texto das perguntas para o modelo de reserva (em inglês, como o Jev)."""
    linhas = ["QUESTIONS (answer each key of the JSON):"]
    for qid, pergunta in perguntas.items():
        tipo = pergunta.get("type")
        instr = pergunta.get("instructions") or ""
        if tipo == "noul":
            extra = pergunta.get("criteria")
            if isinstance(extra, dict):
                extra = "YES when %s NO when %s" % (extra.get("true", ""), extra.get("false", ""))
            linhas.append('- "%s": probability from 0 to 1 that the answer is YES. %s%s'
                          % (qid, instr, (" Criteria: %s" % extra) if extra else ""))
        elif tipo == "choice":
            opcoes = "; ".join('"%s" = %s' % (k, v)
                               for k, v in (pergunta.get("criteria") or {}).items())
            linhas.append('- "%s": pick exactly one option key. %s Options: %s'
                          % (qid, instr, opcoes))
        else:
            niveis = "; ".join("%d = %s" % (i, n)
                               for i, n in enumerate(pergunta.get("criteria") or []))
            linhas.append('- "%s": integer level (worst to best). %s Levels: %s'
                          % (qid, instr, niveis))
    return "\n".join(linhas)


def _reserva(state_txt, perguntas, modelo, chave, registrar, ferramenta,
             detalhe, session_id, timeout, retries):
    resposta = OR.chat_json(
        modelo, esquema_reserva(perguntas), sistema=SISTEMA_RESERVA,
        dado="STATE:\n" + state_txt, usuario=pedido_reserva(perguntas),
        chave=chave, esforco="none", max_tokens=200 + 40 * len(perguntas),
        politica=OR.POLITICA_FALA, session_id=session_id,
        registrar=registrar, ferramenta=ferramenta, detalhe=detalhe,
        timeout=timeout, retries=retries, nome_esquema="decisoes")
    dados = resposta["dados"] or {}
    respostas = {}
    for qid, pergunta in perguntas.items():
        valor = dados.get(qid)
        tipo = pergunta.get("type")
        if tipo == "noul":
            cru = {"type": "noul", "noul": valor}
        elif tipo == "choice":
            cru = {"type": "choice", "choice": valor,
                   "probabilities": {str(valor): 1.0} if valor is not None else {}}
        else:
            cru = {"type": "score", "score": valor}
        item = normalizar(cru, pergunta)
        if item is not None:
            respostas[qid] = item
    return respostas, resposta["custo"], resposta["estimado"]


def decidir(state, perguntas, modelo=MODELO, chave=None, cache=True,
            pasta_cache_jev=None, registrar=None, ferramenta="falas_narrativa",
            detalhe=None, reserva=True, modelo_reserva=MODELO_RESERVA,
            timeout=30, retries=2, espera=None, url=URL, log=None, etapa=None,
            contexto=None, session_id=None, teto_tokens=TETO_TOKENS_STATE):
    """Faz as perguntas sobre UM state. Nunca levanta.

    -> {"ok", "fonte": "jev"|"cache"|"reserva"|"nenhuma", "modelo",
        "respostas": {id: {tipo, valor, probabilidades, confianca, …}},
        "custo", "estimado", "erro"}"""
    saida = {"ok": False, "fonte": "nenhuma", "modelo": None, "respostas": {},
             "custo": 0.0, "estimado": False, "erro": None}
    try:
        if not isinstance(perguntas, dict) or not perguntas:
            saida["erro"] = "nenhuma pergunta"
            return saida
        state_txt = texto_do_state(state)
        assinatura = hashlib.sha1(state_txt.encode("utf-8")).hexdigest()
        chave_c = chave_cache(modelo, state, perguntas)
        arquivo = Path(pasta_cache_jev or pasta_cache()) / (chave_c + ".json")
        if cache:
            guardado = _ler_cache(arquivo)
            if guardado:
                saida.update(ok=True, fonte="cache", modelo=guardado.get("modelo") or modelo,
                             respostas=guardado["respostas"])
                _logar(log, _linha_log(etapa, saida, perguntas, assinatura, contexto))
                return saida
        if chave is None:
            chave = chaves.ler(chaves.OPENROUTER)
        if not chave:
            saida["erro"] = "sem chave da OpenRouter"
            return saida
        erro_jev = None
        if estimar_tokens(state_txt) > teto_tokens:
            erro_jev = "state grande demais para o Jev (%d tokens estimados)" % (
                estimar_tokens(state_txt))
        else:
            try:
                bruto = _post({"model": modelo, "state": state, "questions": perguntas},
                              chave, url, timeout, retries, espera)
                custo, estimado = OR.custo_de(bruto)
                uso = bruto.get("usage") if isinstance(bruto, dict) else None
                tokens = None
                if isinstance(uso, dict):
                    tokens = {k: v for k, v in (
                        ("entrada", uso.get("input_tokens")),
                        ("saida", uso.get("output_tokens"))) if v is not None} or None
                _registrar(registrar, ferramenta, modelo, custo, estimado, detalhe, tokens)
                saida["custo"], saida["estimado"] = custo, estimado
                respostas = _normalizar_todas(
                    bruto.get("answers") if isinstance(bruto, dict) else None, perguntas)
                if respostas:
                    saida.update(ok=True, fonte="jev",
                                 modelo=(bruto.get("model") if isinstance(bruto, dict)
                                         else None) or modelo,
                                 respostas=respostas)
                    if cache and len(respostas) == len(perguntas):
                        _gravar_cache(arquivo, {"modelo": saida["modelo"],
                                                "respostas": respostas})
                    _logar(log, _linha_log(etapa, saida, perguntas, assinatura, contexto))
                    return saida
                erro_jev = "o Jev respondeu sem decisões legíveis"
            except Exception as exc:
                erro_jev = "o Jev não respondeu (%s)" % (str(exc)[:160] or type(exc).__name__)
        saida["erro"] = erro_jev
        if reserva and modelo_reserva:
            try:
                respostas, custo, estimado = _reserva(
                    state_txt, perguntas, modelo_reserva, chave, registrar,
                    ferramenta, detalhe, session_id, max(timeout, 60), retries)
                saida["custo"] += custo
                saida["estimado"] = saida["estimado"] or estimado
                if respostas:
                    saida.update(ok=True, fonte="reserva", modelo=modelo_reserva,
                                 respostas=respostas)
            except Exception as exc:
                saida["erro"] = "%s; reserva falhou (%s)" % (
                    erro_jev, str(exc)[:160] or type(exc).__name__)
        _logar(log, _linha_log(etapa, saida, perguntas, assinatura, contexto))
        return saida
    except Exception as exc:       # nunca derruba o motor
        saida["erro"] = "juiz indisponível (%s)" % (str(exc)[:160] or type(exc).__name__)
        return saida


def _linha_log(etapa, saida, perguntas, assinatura, contexto):
    return {"ts": datetime.now().isoformat(timespec="seconds"),
            "etapa": etapa, "fonte": saida["fonte"], "modelo": saida["modelo"],
            "ok": saida["ok"], "perguntas": list(perguntas),
            "respostas": {k: v.get("valor") for k, v in saida["respostas"].items()},
            "custo": saida["custo"], "erro": saida["erro"],
            "state_sha1": assinatura, "contexto": contexto}


# --------------------------------------------------------------- em lotes
def _empacotar(itens, perguntas_de, max_itens, teto):
    """Grupos de itens por pedido: até `max_itens` e até `teto` tokens de state."""
    pacotes, atual, tokens = [], [], 0
    for item in itens:
        custo = estimar_tokens(texto_do_state(item.get("state")))
        if atual and (len(atual) >= max_itens or tokens + custo > teto):
            pacotes.append(atual)
            atual, tokens = [], 0
        atual.append(item)
        tokens += custo
    if atual:
        pacotes.append(atual)
    return pacotes


def _pedido_do_pacote(pacote, perguntas_de):
    """Um item: state e perguntas como vieram. Vários: state = lista de itens e
    cada pergunta ganha o prefixo que aponta o item (`i<n>__<id>`)."""
    if len(pacote) == 1:
        item = pacote[0]
        return item.get("state"), perguntas_de(item), {
            qid: (item.get("id"), qid) for qid in perguntas_de(item)}
    state = {"items": [{"id": str(item.get("id")), "content": item.get("state")}
                       for item in pacote]}
    perguntas, mapa = {}, {}
    for n, item in enumerate(pacote):
        for qid, pergunta in perguntas_de(item).items():
            nova = dict(pergunta)
            nova["instructions"] = (
                'Consider ONLY the item whose id is "%s" in the state; ignore the '
                "other items. %s" % (item.get("id"), pergunta.get("instructions") or ""))
            chave_q = "i%d__%s" % (n, qid)
            perguntas[chave_q] = nova
            mapa[chave_q] = (item.get("id"), qid)
    return state, perguntas, mapa


def em_lotes(itens, perguntas, max_itens_por_pedido=1, teto_tokens=TETO_TOKENS_STATE,
             paralelo=PARALELO, **opcoes):
    """Muitas decisões, `paralelo` pedidos por vez (padrão 4).

    `itens` = [{"id", "state"}]; `perguntas` = dict comum ou função(item) → dict.
    Padrão: UM item por pedido (o state leva só o trecho/beat). Com
    `max_itens_por_pedido` > 1, junta itens até `teto_tokens` de state.
    `opcoes` vão para `decidir` (chave, registrar, ferramenta, log, etapa…).
    Nunca levanta.
    -> {"itens": {id: {ok, fonte, respostas, erro}}, "custo", "pedidos", "falhas"}"""
    itens = [i for i in (itens or []) if isinstance(i, dict) and i.get("id") is not None]
    perguntas_de = perguntas if callable(perguntas) else (lambda _item: perguntas)
    pacotes = _empacotar(itens, perguntas_de, max(1, int(max_itens_por_pedido or 1)),
                         teto_tokens)
    resultado = {"itens": {}, "custo": 0.0, "pedidos": len(pacotes), "falhas": 0}

    def _um(pacote):
        try:
            state, pergs, mapa = _pedido_do_pacote(pacote, perguntas_de)
            return pacote, mapa, decidir(state, pergs, teto_tokens=max(
                teto_tokens, TETO_TOKENS_STATE), **opcoes)
        except Exception as exc:
            return pacote, {}, {"ok": False, "fonte": "nenhuma", "respostas": {},
                                "custo": 0.0, "erro": str(exc)[:160]}

    with ThreadPoolExecutor(max_workers=max(1, int(paralelo or 1))) as pool:
        feitos = list(pool.map(_um, pacotes))
    for pacote, mapa, decisao in feitos:
        resultado["custo"] += float(decisao.get("custo") or 0.0)
        if not decisao.get("ok"):
            resultado["falhas"] += 1
        por_item = {str(item.get("id")): {"ok": decisao.get("ok"),
                                          "fonte": decisao.get("fonte"),
                                          "respostas": {}, "erro": decisao.get("erro")}
                    for item in pacote}
        for chave_q, valor in (decisao.get("respostas") or {}).items():
            dono = mapa.get(chave_q)
            if dono:
                por_item[str(dono[0])]["respostas"][dono[1]] = valor
        resultado["itens"].update(por_item)
    return resultado
