# -*- coding: utf-8 -*-
"""Modelo puro do roteiro usado pela camada de fala."""

from __future__ import annotations

from copy import deepcopy
import re


EPS = 1e-9

# Fronteira de frase — a MESMA de ``fala_costura._frases`` (pontuação final
# ``.!?…``, com aspas/parêntese de fecho opcionais, ou vão ≥ 0,45 s entre duas
# palavras). Pública para as unidades da fala 2.0 (``brain/falas/unidades.py``).
RESPIRACAO_S = 0.45
FIM_FRASE = re.compile(r"[.!?…]+[\"'”’)]*$")


def _texto_das_palavras(palavras):
    """Reconstrói o texto verbatim de uma sequência de palavras reais."""
    return " ".join(palavra["word"].strip() for palavra in palavras)


def _eh_fronteira(palavras, indice, respiro_s):
    atual = palavras[indice]
    if FIM_FRASE.search(str(atual.get("word") or "").strip()):
        return True
    if indice == len(palavras) - 1:
        return True
    proxima = palavras[indice + 1]
    try:
        vao = float(proxima.get("start") or 0.0) - float(atual.get("end") or 0.0)
    except (TypeError, ValueError):
        return False
    return vao >= respiro_s


def frases(palavras, respiro_s=RESPIRACAO_S):
    """Parte ``palavras`` em frases CONTÍGUAS: fecha a frase na palavra com
    pontuação final (``FIM_FRASE``) ou quando o vão até a próxima é
    ≥ ``respiro_s``; a última palavra sempre fecha. Toda palavra cai em
    exatamente uma frase, na ordem (mesma regra de ``fala_costura._frases``).
    Devolve lista de listas (as próprias palavras, sem cópia)."""
    palavras = list(palavras or [])
    inicio = 0
    saida = []
    for indice in range(len(palavras)):
        if _eh_fronteira(palavras, indice, float(respiro_s)):
            saida.append(palavras[inicio:indice + 1])
            inicio = indice + 1
    return saida


def bloco_de_palavras(src, palavras, destino=None):
    """Cria um bloco cujos limites e texto vêm apenas das palavras recebidas."""
    palavras = deepcopy(list(palavras))
    if not palavras:
        raise ValueError("um bloco de fala precisa ter palavras")
    return {
        "src": src,
        "in_s": palavras[0]["start"],
        "out_s": palavras[-1]["end"],
        "palavras": palavras,
        "texto": _texto_das_palavras(palavras),
        "destino": destino,
    }


def palavras_mantidas(bloco):
    """Palavras que ficam (as não riscadas com ``fora``)."""
    return [p for p in (bloco.get("palavras") or []) if not p.get("fora")]


def runs_mantidos(bloco):
    """Sub-sequências CONTÍGUAS de palavras mantidas; cada run vira um clip.

    REGRA ÚNICA, espelhada em ``VIBE.falaCompleta.runsDoBloco`` (os dois lados
    são conferidos contra ``brain/tests/casos_runs_fala.json``): uma palavra
    riscada (``fora``) no meio quebra o run em dois, e uma pausa com
    ``cortada`` entre a última palavra mantida e a próxima também quebra
    (spec 2026-08-06 — respiros/vícios removíveis pela aba Fala). Sem risco e
    sem corte (ou sem palavras word-level) devolve um único run igual ao bloco
    inteiro — é o caminho de regressão: a montagem sem risco continua idêntica
    à de hoje.
    """
    palavras = bloco.get("palavras") or []
    if not palavras:
        return [{
            "in_s": float(bloco["in_s"]),
            "out_s": float(bloco["out_s"]),
            "texto": bloco.get("texto", ""),
            "palavras": [],
        }]
    cortes = [p for p in (bloco.get("pausas") or []) if p.get("cortada")]
    tolerancia_s = 0.001
    epsilon_numerico = 1e-12

    def _corta(fim_anterior, inicio_atual):
        """Só a pausa CONTIDA no vão entre as duas palavras quebra.

        A folga inclusiva é de 1ms; o epsilon compensa apenas a representação
        binária dos números no limite, sem ampliar a regra temporal.
        """
        return any(float(c["start"]) + epsilon_numerico
                   >= fim_anterior - tolerancia_s and
                   float(c["end"]) <= inicio_atual + tolerancia_s
                   + epsilon_numerico for c in cortes)

    runs, atual = [], []
    for palavra in palavras:
        if palavra.get("fora"):
            if atual:
                runs.append(atual)
                atual = []
            continue
        # ``atual`` vazio = a quebra já aconteceu (palavra riscada logo antes);
        # não olhar pausa aqui é o que impede fora+pausa de quebrar duas vezes.
        if atual and _corta(float(atual[-1]["end"]), float(palavra["start"])):
            runs.append(atual)
            atual = []
        atual.append(palavra)
    if atual:
        runs.append(atual)
    return [{
        "in_s": run[0]["start"],
        "out_s": run[-1]["end"],
        "texto": _texto_das_palavras(run),
        "palavras": run,
    } for run in runs]


def duracao_bloco(bloco):
    """Tempo que o bloco ocupa na timeline (soma dos runs mantidos).

    Sem risco e sem pausa cortada (ou sem palavras) cai em ``out_s - in_s`` —
    idêntico a hoje.
    """
    palavras = bloco.get("palavras") or []
    tem_corte = any(p.get("cortada") for p in (bloco.get("pausas") or []))
    if not palavras or (not tem_corte
                        and not any(p.get("fora") for p in palavras)):
        return float(bloco["out_s"]) - float(bloco["in_s"])
    return sum(run["out_s"] - run["in_s"] for run in runs_mantidos(bloco))


def duracao(roteiro):
    """Soma a duração de todos os blocos do roteiro, em segundos."""
    return sum(duracao_bloco(bloco) for bloco in roteiro["blocos"])


def dentro_do_teto(roteiro):
    """Informa se a fala cabe no teto, tolerando apenas ruído de ponto flutuante."""
    return duracao(roteiro) <= float(roteiro["teto_s"]) + EPS


def _ordenar_blocos(blocos):
    """Ordena âncoras sem separar delas os blocos que fluem em seguida."""
    iniciais, grupos = [], []
    for bloco in blocos:
        if bloco.get("destino") is not None:
            grupos.append([bloco])
        elif grupos:
            grupos[-1].append(bloco)
        else:
            iniciais.append(bloco)
    grupos.sort(key=lambda grupo: float(grupo[0]["destino"]))
    return iniciais + [bloco for grupo in grupos for bloco in grupo]


def validar(roteiro):
    """Valida fidelidade, normaliza limites e ordena âncoras de forma estável."""
    normalizado = deepcopy(roteiro)
    for bloco in normalizado["blocos"]:
        palavras = bloco.get("palavras") or []
        mantidas = [p for p in palavras if not p.get("fora")]
        if palavras and not mantidas:
            raise ValueError(
                "um bloco de fala precisa manter ao menos uma palavra")
        base = mantidas if mantidas else palavras
        if base:
            texto_real = _texto_das_palavras(base)
            if bloco["texto"] != texto_real:
                raise ValueError(
                    "texto do bloco não corresponde às palavras mantidas")
            bloco["in_s"] = round(float(base[0]["start"]), 3)
            bloco["out_s"] = round(float(base[-1]["end"]), 3)
        else:
            bloco["in_s"] = round(float(bloco["in_s"]), 3)
            bloco["out_s"] = round(float(bloco["out_s"]), 3)

    normalizado["blocos"] = _ordenar_blocos(normalizado["blocos"])
    return normalizado
