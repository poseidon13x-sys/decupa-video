# -*- coding: utf-8 -*-
"""Cliente comum de chat da OpenRouter para o motor (só biblioteca padrão).

Três camadas:
  - `corpo(...)`      monta o JSON do pedido (puro, sem rede — testável);
  - `chat(...)`       manda, repete em 429/500/502/503 e rede, lê texto, custo e
                      tokens e (se pedido) registra o custo pelo callback;
  - `chat_json(...)`  como `chat`, mas lê JSON, valida no esquema e repete UMA
                      vez mandando o erro de validação.

Política da fala (`POLITICA_FALA`, padrão): `provider.require_parameters=true`
e `data_collection="deny"`; `reasoning.effort` explícito (o do catálogo quando o
chamador não diz); `max_tokens` = saída + orçamento de raciocínio;
`session_id`; `usage.include`; o dado grande (transcrição) vai PRIMEIRO na
mensagem do usuário, com `cache_control` quando o catálogo diz que o modelo
usa cache explícito; `temperature`/`seed` só se o catálogo aceita.

Chamadores legados (Resumo do evento, costura) passam `politica=None`: o corpo
sai byte a byte como antes (mesmas chaves, mesma ordem), sem `provider`,
`reasoning` nem `session_id`.

`urllib.request.urlopen` e `time.sleep` são buscados NA HORA da chamada — os
testes do repo trocam `urllib.request.urlopen` por atributo.
"""
import copy
import json
import os
import time
import urllib.error
import urllib.request

from brain.ia import catalogo as CAT
from brain.ia import chaves
from brain.ia import esquema as ESQ
from brain.ia.json_solto import (LIMITE_ECO_REPARO, RespostaIlegivel,
                                 parse_json_solto)

API_URL = "https://openrouter.ai/api/v1/chat/completions"
ENV_URL = "DECUPA_OPENROUTER_URL"      # gateway próprio no lugar da OpenRouter
REFERER = "https://decupa.video"

POLITICA_FALA = {"provider": {"require_parameters": True,
                              "data_collection": "deny"}}
RETRY_HTTP = (429, 500, 502, 503)
MAX_TOKENS_PADRAO = 2000

# Orçamento de raciocínio somado ao `max_tokens` quando o esforço é este.
ORCAMENTO_RACIOCINIO = {"none": 0, "minimal": 1024, "low": 2048,
                        "medium": 8192, "high": 16384, "xhigh": 32768,
                        "max": 32768}

INSTR_REPARO_ESQUEMA = (
    "Sua resposta anterior não passou na validação do formato combinado:\n"
    "{erros}\n"
    "Devolva SOMENTE o JSON pedido, completo e corrigido, sem texto em volta.")

SemChave = chaves.SemChave


class ErroHTTP(RuntimeError):
    """HTTP que não vale repetir (ou que esgotou as repetições). A mensagem é a
    mesma que o Resumo sempre mostrou: `HTTP <código>: <200 bytes do corpo>`."""

    def __init__(self, codigo, trecho):
        self.codigo = codigo
        super().__init__("HTTP %s: %s" % (codigo, trecho))


def endereco():
    """Padrão OpenRouter; `DECUPA_OPENROUTER_URL` troca (lido na hora)."""
    return os.environ.get(ENV_URL) or API_URL


def espera_padrao(i):
    """Espera da repetição `i` (0, 1, …): 2 s, 4 s, 8 s — a do Resumo."""
    return (2 ** i) * 2


# ------------------------------------------------------------------- corpo
def montar_mensagens(modelo, sistema=None, usuario=None, dado=None,
                     catalogo=None):
    """Mensagens com o dado grande PRIMEIRO (prefixo estável = cache).

    Com cache explícito (Anthropic/Qwen) o dado vira uma parte com
    `cache_control`; sem ele, texto corrido `dado + "\\n\\n" + usuario` (o
    cache automático da OpenAI/DeepSeek pega o prefixo). Mantenha o `sistema`
    estável entre etapas para o prefixo inteiro ser reaproveitado."""
    msgs = []
    if sistema is not None:
        msgs.append({"role": "system", "content": sistema})
    if dado is None:
        conteudo = usuario if usuario is not None else ""
    elif CAT.cache_explicito(modelo, catalogo):
        conteudo = [{"type": "text", "text": str(dado),
                     "cache_control": {"type": "ephemeral"}}]
        if usuario:
            conteudo.append({"type": "text", "text": str(usuario)})
    else:
        conteudo = str(dado) + ("\n\n" + str(usuario) if usuario else "")
    msgs.append({"role": "user", "content": conteudo})
    return msgs


def _formato(modelo, esquema, nome_esquema, json_objeto, catalogo, politica):
    if esquema is not None:
        if politica is None or CAT.estruturado(modelo, catalogo):
            return {"type": "json_schema",
                    "json_schema": {"name": nome_esquema, "strict": True,
                                    "schema": esquema}}
        return {"type": "json_object"}    # validação continua local
    if json_objeto:
        return {"type": "json_object"}
    return None


def corpo(modelo, mensagens=None, sistema=None, usuario=None, dado=None,
          max_tokens=None, temperatura=None, seed=None, esforco=None,
          orcamento_raciocinio=None, esquema=None, nome_esquema="resposta",
          json_objeto=False, politica=POLITICA_FALA, session_id=None,
          usage=True, extra=None, catalogo=None):
    """O dict do pedido. Ordem das chaves (importa para o legado byte a byte):
    model, messages, temperature, seed, max_tokens, reasoning,
    response_format, provider, session_id, usage, extras."""
    cat = catalogo if catalogo is not None else CAT.carregar()
    if mensagens is None:
        mensagens = montar_mensagens(modelo, sistema, usuario, dado, cat)
    pedido = {"model": modelo, "messages": mensagens}
    if temperatura is not None and CAT.aceita(modelo, "temperature", cat):
        pedido["temperature"] = temperatura
    if seed is not None and CAT.aceita(modelo, "seed", cat):
        pedido["seed"] = int(seed)
    if politica is None:
        if max_tokens is not None:
            pedido["max_tokens"] = max_tokens
        if esforco is not None:
            pedido["reasoning"] = {"effort": esforco}
    else:
        efetivo = CAT.esforco_efetivo(modelo, esforco, cat)
        saida = int(max_tokens if max_tokens is not None else MAX_TOKENS_PADRAO)
        if orcamento_raciocinio is not None:
            extra_rac = int(orcamento_raciocinio)
        else:
            extra_rac = ORCAMENTO_RACIOCINIO.get(efetivo, 0) if efetivo else 0
        pedido["max_tokens"] = saida + extra_rac
        if efetivo:
            pedido["reasoning"] = {"effort": efetivo}
    formato = _formato(modelo, esquema, nome_esquema, json_objeto, cat, politica)
    if formato is not None:
        pedido["response_format"] = formato
    if politica is not None:
        for chave, valor in politica.items():
            pedido[chave] = copy.deepcopy(valor)
        if session_id:
            pedido["session_id"] = str(session_id)
    if usage:
        pedido["usage"] = {"include": True}
    if extra:
        pedido.update(extra)
    return pedido


# -------------------------------------------------------------- resposta
def _int(valor):
    try:
        return int(valor)
    except (TypeError, ValueError):
        return None


def tokens_de(uso):
    """`{entrada, saida, raciocinio, cache_lida}` só com o que veio; None se nada."""
    if not isinstance(uso, dict):
        return None
    det_saida = uso.get("completion_tokens_details") or {}
    det_entrada = uso.get("prompt_tokens_details") or {}
    campos = {
        "entrada": _int(uso.get("prompt_tokens")),
        "saida": _int(uso.get("completion_tokens")),
        "raciocinio": _int(det_saida.get("reasoning_tokens")
                           if isinstance(det_saida, dict) else None),
        "cache_lida": _int(det_entrada.get("cached_tokens")
                           if isinstance(det_entrada, dict) else None),
    }
    campos = {k: v for k, v in campos.items() if v is not None}
    return campos or None


def custo_de(dado):
    """(custo, estimado): `usage.cost` real, ou 0.0 marcado como estimado."""
    uso = dado.get("usage") if isinstance(dado, dict) else None
    bruto = uso.get("cost") if isinstance(uso, dict) else None
    try:
        return float(bruto), False
    except (TypeError, ValueError):
        return 0.0, True


def _texto_de(dado):
    if isinstance(dado, dict) and "choices" not in dado and dado.get("error"):
        erro = dado.get("error")
        msg = erro.get("message") if isinstance(erro, dict) else erro
        raise RuntimeError("OpenRouter recusou o pedido: %s" % str(msg)[:200])
    escolha = dado["choices"][0]
    msg = escolha["message"]
    texto = msg.get("content")
    if isinstance(texto, list):
        texto = " ".join(p.get("text", "") for p in texto if isinstance(p, dict))
    return texto or "", escolha.get("finish_reason")


def _registrar(registrar, ferramenta, modelo, custo, estimado, detalhe, tokens):
    """Chamada exata: registrar(ferramenta, modelo, "usd", custo,
    detalhe=..., estimado=...[, tokens=...]) — `tokens` só quando a API contou.
    Telemetria nunca derruba a chamada."""
    if not registrar or not ferramenta:
        return
    kwargs = {"detalhe": detalhe, "estimado": estimado}
    if tokens:
        kwargs["tokens"] = tokens
    try:
        registrar(ferramenta, modelo, "usd", custo, **kwargs)
    except Exception:
        pass


# ------------------------------------------------------------------- chat
def chat(modelo, mensagens=None, chave=None, url=None, titulo=None,
         timeout=120, retries=3, espera=None, retry_http=RETRY_HTTP,
         registrar=None, ferramenta=None, detalhe=None, **opcoes):
    """Uma conversa. `opcoes` vão para `corpo()` (sistema, usuario, dado,
    max_tokens, temperatura, seed, esforco, orcamento_raciocinio, esquema,
    nome_esquema, json_objeto, politica, session_id, usage, extra, catalogo).

    Sem `chave`, lê `OPENROUTER_API_KEY` (levanta `SemChave`).
    -> {"texto", "custo", "estimado", "tokens", "modelo", "id", "fim", "bruto"}
    """
    if chave is None:
        chave = chaves.openrouter()
    pedido = corpo(modelo, mensagens, **opcoes)
    dados = json.dumps(pedido).encode()
    cabecalhos = {"Authorization": "Bearer %s" % chave,
                  "Content-Type": "application/json"}
    if titulo:
        cabecalhos["HTTP-Referer"] = REFERER
        cabecalhos["X-Title"] = titulo
    req = urllib.request.Request(url or endereco(), data=dados, headers=cabecalhos)
    espera = espera or espera_padrao
    for i in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resposta:
                dado = json.loads(resposta.read())
            custo, estimado = custo_de(dado)
            tokens = tokens_de(dado.get("usage") if isinstance(dado, dict) else None)
            _registrar(registrar, ferramenta, modelo, custo, estimado, detalhe, tokens)
            texto, fim = _texto_de(dado)
            return {"texto": texto, "custo": custo, "estimado": estimado,
                    "tokens": tokens, "modelo": dado.get("model") or modelo,
                    "id": dado.get("id"), "fim": fim, "bruto": dado}
        except urllib.error.HTTPError as exc:
            if exc.code in retry_http and i < retries - 1:
                time.sleep(espera(i))
                continue
            raise ErroHTTP(exc.code, exc.read()[:200])
        except (urllib.error.URLError, TimeoutError):
            if i < retries - 1:
                time.sleep(espera(i))
                continue
            raise
    raise RuntimeError("falha após retries")


def _somar_tokens(a, b):
    if not a:
        return dict(b) if b else None
    if not b:
        return dict(a)
    soma = dict(a)
    for k, v in b.items():
        soma[k] = (soma.get(k) or 0) + v
    return soma


def chat_json(modelo, esquema=None, sistema=None, usuario=None, dado=None,
              mensagens=None, reparar=True, aviso=None, catalogo=None, **opcoes):
    """Pede JSON (json_schema quando há `esquema`), lê com tolerância, valida e,
    se não passar, repete UMA vez mandando os erros (a resposta torta vai como
    turno do assistente — o prefixo do pedido fica igual e o cache vale).

    `opcoes` vão para `chat()` (chave, max_tokens, esforco, politica,
    session_id, registrar, ferramenta, detalhe, retries, …). Cada chamada
    registra o próprio custo.
    -> {"dados", "texto", "custo", "estimado", "tokens", "tentativas", "modelo"}
    Levanta `RespostaIlegivel` (com `.erros`, `.custo`, `.tentativas`) se a
    segunda resposta também não servir; `SemChave`/`ErroHTTP` sobem como são."""
    cat = catalogo if catalogo is not None else CAT.carregar()
    if mensagens is None:
        mensagens = montar_mensagens(modelo, sistema, usuario, dado, cat)
    if esquema is None:
        opcoes.setdefault("json_objeto", True)
    total = {"custo": 0.0, "estimado": False, "tokens": None, "tentativas": 0}

    def _uma(msgs):
        resposta = chat(modelo, msgs, esquema=esquema, catalogo=cat, **opcoes)
        total["custo"] += resposta["custo"]
        total["estimado"] = total["estimado"] or resposta["estimado"]
        total["tokens"] = _somar_tokens(total["tokens"], resposta["tokens"])
        total["tentativas"] += 1
        try:
            lido = parse_json_solto(resposta["texto"])
        except RespostaIlegivel as exc:
            return resposta, None, [str(exc)]
        return resposta, lido, (ESQ.erros(lido, esquema) if esquema else [])

    resposta, lido, erros = _uma(mensagens)
    if erros and reparar:
        try:
            (aviso or (lambda t: None))(
                "a IA respondeu fora do formato; pedi de novo")
        except Exception:
            pass
        reparo = list(mensagens) + [
            {"role": "assistant",
             "content": (resposta["texto"] or "(resposta vazia)")[:LIMITE_ECO_REPARO]},
            {"role": "user",
             "content": INSTR_REPARO_ESQUEMA.format(
                 erros="\n".join("- " + e for e in erros[:12]))},
        ]
        resposta, lido, erros = _uma(reparo)
    if erros:
        falha = RespostaIlegivel(
            "a IA devolveu uma resposta fora do formato combinado")
        falha.erros = erros
        falha.custo = total["custo"]
        falha.tentativas = total["tentativas"]
        raise falha
    return {"dados": lido, "texto": resposta["texto"], "custo": total["custo"],
            "estimado": total["estimado"], "tokens": total["tokens"],
            "tentativas": total["tentativas"], "modelo": resposta["modelo"]}
