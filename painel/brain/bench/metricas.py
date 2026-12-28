# -*- coding: utf-8 -*-
"""Métricas da bancada da fala — funções PURAS, sem biblioteca nova.

Tudo em coordenadas de TEMPO DA FONTE: ids de trecho mudam quando a
transcrição muda, o tempo na mídia não. Uma palavra é `{fonte, start, end,
word?, classe?}`; um intervalo é `{fonte, in, out}`. `fonte` já vem
normalizada por quem chama (`acervo_selecao.normalizar_fonte`).

- casamento de palavras por fonte + |Δ meio| ≤ 0,15 s (guloso pelo menor Δ,
  preferindo o mesmo texto; um para um);
- precisão / recall / F1 (global e por classe);
- F1 por PARES de retake (dois trechos no mesmo grupo = um par);
- ranking: R-precision, P@k, nDCG@k;
- WER por programação dinâmica (substituição, remoção, inserção).
"""
from __future__ import annotations

import math

from brain.falas import ids as _ids

TOL_MEIO_S = 0.15
SOBREPOSICAO_MINIMA = 0.5
_EPS = 1e-9


# ------------------------------------------------------------------ básicos
def num(v, padrao=0.0):
    try:
        n = float(v)
    except (TypeError, ValueError):
        return padrao
    return n if math.isfinite(n) else padrao


def meio(p):
    """Meio da palavra; aceita `meio` pronto ou `start`/`end`."""
    if p.get("meio") is not None:
        return num(p.get("meio"))
    a = num(p.get("start"))
    b = num(p.get("end"), a)
    return (a + b) / 2.0


def token(texto):
    """Texto normalizado de UMA palavra (minúsculas, sem acento, sem pontuação)."""
    return _ids.normalizar_texto(texto)


def tokens(texto):
    return [t for t in _ids.normalizar_texto(texto).split() if t]


def razao(a, b):
    """a/b com None quando b = 0 (métrica indefinida não vira 0 nem 100 %)."""
    return None if not b else float(a) / float(b)


def prf(tp, fp, fn):
    p = razao(tp, tp + fp)
    r = razao(tp, tp + fn)
    f1 = None
    if p is not None and r is not None:
        f1 = 0.0 if (p + r) <= 0 else 2.0 * p * r / (p + r)
    return {"tp": int(tp), "fp": int(fp), "fn": int(fn),
            "precisao": p, "recall": r, "f1": f1}


# -------------------------------------------------------------- casamento
def casar(ouro, pred, tol=TOL_MEIO_S, usar_texto=True):
    """Casa palavras do gabarito (`ouro`) com as do motor (`pred`).

    Mesmo `fonte` e |Δ meio| ≤ `tol`. Guloso: primeiro os pares de mesmo
    texto (quando `usar_texto`), depois o menor Δ; cada palavra casa no máximo
    uma vez. Devolve `(pares[(i_ouro, i_pred, delta)], sobra_ouro[], sobra_pred[])`.
    """
    por_fonte = {}
    for j, p in enumerate(pred):
        por_fonte.setdefault(str(p.get("fonte") or ""), []).append(j)
    candidatos = []
    for i, o in enumerate(ouro):
        mo = meio(o)
        to = token(o.get("word")) if usar_texto else ""
        for j in por_fonte.get(str(o.get("fonte") or ""), []):
            d = abs(meio(pred[j]) - mo)
            if d <= tol + _EPS:
                diferente = 0
                if usar_texto:
                    tp_ = token(pred[j].get("word"))
                    diferente = 0 if (to and tp_ and to == tp_) else 1
                candidatos.append((diferente, d, i, j))
    candidatos.sort()
    usados_o, usados_p, pares = set(), set(), []
    for _dif, d, i, j in candidatos:
        if i in usados_o or j in usados_p:
            continue
        usados_o.add(i)
        usados_p.add(j)
        pares.append((i, j, round(d, 6)))
    pares.sort()
    sobra_o = [i for i in range(len(ouro)) if i not in usados_o]
    sobra_p = [j for j in range(len(pred)) if j not in usados_p]
    return pares, sobra_o, sobra_p


def prf_casamento(ouro, pred, tol=TOL_MEIO_S, classes_recall=None):
    """P/R/F1 do corte: TP = palavra do motor que casou com uma riscada do
    dono (de qualquer classe); FP = cortada pelo motor e mantida pelo dono;
    FN = riscada do dono, das `classes_recall` (todas, se None), que o motor
    não cortou. Devolve também os pares para quem quiser detalhar."""
    pares, sobra_o, sobra_p = casar(ouro, pred, tol)
    fn = [i for i in sobra_o
          if classes_recall is None or str(ouro[i].get("classe") or "") in classes_recall]
    out = prf(len(pares), len(sobra_p), len(fn))
    out["pares"] = pares
    out["sobra_ouro"] = fn
    out["sobra_pred"] = sobra_p
    return out


def prf_por_classe(ouro, pred, classes, tol=TOL_MEIO_S):
    """Por classe c: TP_c = palavra do motor com classe c casada com riscada
    de classe c; FP_c = do motor com classe c sem par de classe c; FN_c =
    riscada de classe c sem par de classe c. O casamento é o mesmo do global."""
    pares, _so, _sp = casar(ouro, pred, tol)
    par_de_pred = {j: i for i, j, _d in pares}
    par_de_ouro = {i: j for i, j, _d in pares}
    out = {}
    for c in classes:
        tp = fp = fn = 0
        for j, p in enumerate(pred):
            if str(p.get("classe") or "") != c:
                continue
            i = par_de_pred.get(j)
            if i is not None and str(ouro[i].get("classe") or "") == c:
                tp += 1
            else:
                fp += 1
        for i, o in enumerate(ouro):
            if str(o.get("classe") or "") != c:
                continue
            j = par_de_ouro.get(i)
            if j is None or str(pred[j].get("classe") or "") != c:
                fn += 1
        out[c] = prf(tp, fp, fn)
        out[c]["ouro"] = sum(1 for o in ouro if str(o.get("classe") or "") == c)
        out[c]["motor"] = sum(1 for p in pred if str(p.get("classe") or "") == c)
    return out


# ------------------------------------------------------------- intervalos
def sobreposicao(a_in, a_out, b_in, b_out):
    """Fração do MENOR intervalo coberta pela interseção (0..1)."""
    inter = min(a_out, b_out) - max(a_in, b_in)
    menor = min(a_out - a_in, b_out - b_in)
    if menor <= _EPS:
        # intervalo degenerado: conta se o ponto cai dentro do outro
        if a_out - a_in <= _EPS:
            return 1.0 if b_in - _EPS <= a_in <= b_out + _EPS else 0.0
        return 1.0 if a_in - _EPS <= b_in <= a_out + _EPS else 0.0
    return max(0.0, inter) / menor


def sobrepoe(a, b, minimo=SOBREPOSICAO_MINIMA):
    if str(a.get("fonte") or "") != str(b.get("fonte") or ""):
        return 0.0
    s = sobreposicao(num(a.get("in")), num(a.get("out")), num(b.get("in")), num(b.get("out")))
    return s if s >= minimo - _EPS else 0.0


def melhor_intervalo(alvo, lista, minimo=SOBREPOSICAO_MINIMA):
    """Índice do intervalo de `lista` que mais sobrepõe `alvo` (mesma fonte,
    ≥ `minimo`), ou -1."""
    melhor, nota = -1, 0.0
    for k, iv in enumerate(lista):
        s = sobrepoe(alvo, iv, minimo)
        if s > nota + _EPS:
            melhor, nota = k, s
    return melhor


def dentro(p, intervalos, folga=0.0):
    """A palavra (pelo meio) cai em algum intervalo da mesma fonte?"""
    m = meio(p)
    f = str(p.get("fonte") or "")
    for iv in intervalos:
        if str(iv.get("fonte") or "") == f and num(iv.get("in")) - folga - _EPS <= m <= num(iv.get("out")) + folga + _EPS:
            return True
    return False


# ---------------------------------------------------------------- retakes
def pares_de_grupos(grupos):
    """Grupos = listas de ids hasháveis; devolve o conjunto de pares não
    ordenados (frozenset) de membros do mesmo grupo."""
    pares = set()
    for g in grupos:
        membros = sorted(set(g), key=lambda x: str(x))
        for a in range(len(membros)):
            for b in range(a + 1, len(membros)):
                pares.add(frozenset((membros[a], membros[b])))
    return pares


def f1_pares(grupos_ouro, grupos_pred):
    """F1 por pares de retake: TP = pares que o dono e o motor puseram juntos."""
    po, pp = pares_de_grupos(grupos_ouro), pares_de_grupos(grupos_pred)
    return prf(len(po & pp), len(pp - po), len(po - pp))


def grupos_em_ids(grupos_ouro_iv, grupos_pred_iv, minimo=SOBREPOSICAO_MINIMA):
    """Traduz grupos de INTERVALOS em grupos de ids comparáveis: cada membro
    do gabarito vira `("o", g, k)`; cada membro do motor vira o id do membro do
    gabarito que ele mais sobrepõe (mesma fonte, ≥ `minimo`) ou `("p", g, k)`
    quando não sobrepõe nenhum (par que só o motor viu)."""
    todos = []
    for g, grupo in enumerate(grupos_ouro_iv):
        for k, iv in enumerate(grupo):
            todos.append((("o", g, k), iv))
    ouro_ids = [[("o", g, k) for k in range(len(grupo))] for g, grupo in enumerate(grupos_ouro_iv)]
    pred_ids = []
    for g, grupo in enumerate(grupos_pred_iv):
        ids = []
        for k, iv in enumerate(grupo):
            melhor = melhor_intervalo(iv, [t[1] for t in todos], minimo)
            ids.append(todos[melhor][0] if melhor >= 0 else ("p", g, k))
        pred_ids.append(ids)
    return ouro_ids, pred_ids


# ---------------------------------------------------------------- ranking
def precisao_em_k(ranking, relevantes, k):
    """P@k: fração dos k primeiros que é relevante (k maior que o ranking
    conta as posições vazias como erro, que é o padrão da literatura)."""
    if k <= 0:
        return None
    rel = set(relevantes)
    return sum(1 for x in list(ranking)[:k] if x in rel) / float(k)


def r_precision(ranking, relevantes):
    rel = set(relevantes)
    if not rel:
        return None
    return precisao_em_k(ranking, rel, len(rel))


def ndcg(ranking, relevancias, k=None):
    """nDCG@k com ganho `rel` (dict id→ganho, ou conjunto = ganho 1) e
    desconto log2(posição + 1)."""
    if not isinstance(relevancias, dict):
        relevancias = {x: 1.0 for x in relevancias}
    lista = list(ranking)
    if k is not None:
        lista = lista[:k]
    dcg = sum(num(relevancias.get(x, 0.0)) / math.log2(i + 2) for i, x in enumerate(lista))
    ideais = sorted((num(v) for v in relevancias.values()), reverse=True)
    if k is not None:
        ideais = ideais[:k]
    idcg = sum(g / math.log2(i + 2) for i, g in enumerate(ideais))
    return None if idcg <= 0 else dcg / idcg


# -------------------------------------------------------------------- WER
def wer(referencia, hipotese):
    """WER por programação dinâmica (Levenshtein por palavra). Aceita texto
    ou lista de tokens; texto é normalizado (sem acento/pontuação)."""
    ref = tokens(referencia) if isinstance(referencia, str) else [str(t) for t in referencia]
    hip = tokens(hipotese) if isinstance(hipotese, str) else [str(t) for t in hipotese]
    n, m = len(ref), len(hip)
    # custo[i][j] = (erros, subst, remoções, inserções) alinhando ref[:i] com hip[:j]
    ant = [(j, 0, 0, j) for j in range(m + 1)]
    for i in range(1, n + 1):
        atual = [(i, 0, i, 0)] + [None] * m
        for j in range(1, m + 1):
            if ref[i - 1] == hip[j - 1]:
                atual[j] = ant[j - 1]
                continue
            s, d, ins = ant[j - 1], ant[j], atual[j - 1]
            opcoes = [(s[0] + 1, s[1] + 1, s[2], s[3]),
                      (d[0] + 1, d[1], d[2] + 1, d[3]),
                      (ins[0] + 1, ins[1], ins[2], ins[3] + 1)]
            atual[j] = min(opcoes)
        ant = atual
    erros, sub, rem, ins = ant[m]
    return {"wer": razao(erros, n) if n else (0.0 if m == 0 else None),
            "erros": erros, "substituicoes": sub, "remocoes": rem, "insercoes": ins,
            "n_ref": n, "n_hip": m}
