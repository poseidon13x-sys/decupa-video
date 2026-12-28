# -*- coding: utf-8 -*-
"""«mudou: …» entre duas propostas (fala 2.0, F3) — frases leigas, pelo código.

`mudou(anterior, atual)` -> lista de frases curtas, na ordem:

1. pessoa que saiu / entrou («Pessoa 2 saiu», «Pessoa 3 entrou»);
2. fala que trocou de parte («Pessoa 1 «isso representa» subiu pro meio» /
   «… desceu pro fecho»);
3. parte que passou a ter uma pessoa só («fecho só Pessoa 2»);
4. fala que entrou / saiu com a pessoa ainda no roteiro («entrou «…» (Pessoa 1)»);
5. fala que ficou mais curta / mais longa (mesmo trecho, outro corte);
6. ordem trocada dentro de uma parte («ordem mudou na abertura»);
7. duração total («ficou 4 s mais curto»), a partir de 1 s de diferença.

Sem proposta anterior -> []. Tudo sai dos blocos (pessoa, papel/parte,
trecho_id, texto real): nada é inventado.
"""
from __future__ import annotations

import math

from brain.falas import unidades as UNID

ECO = 3
MIN_DELTA_S = 1.0
MAX_FRASES = 8


def _num(v, padrao=0.0):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return padrao
    return f if math.isfinite(f) else padrao


def _blocos(p):
    return sorted([b for b in ((p or {}).get("blocos") or []) if isinstance(b, dict)],
                  key=lambda b: int(_num(b.get("ordem"))))


def _tid(b):
    return str(b.get("trecho_id") or b.get("trechoId") or "")


def _pessoa(b):
    return str(b.get("pessoa") or "Pessoa não identificada")


def _chave_pessoa(b):
    return str(b.get("pessoa_id") or b.get("pessoa") or "")


def _papel(b):
    return str(b.get("papel") or b.get("parte_rotulo") or b.get("parte") or "").lower()


def eco(texto, n=ECO):
    toks = [t for t in str(texto or "").split() if UNID.normalizar(t)]
    return " ".join(UNID.normalizar(t) for t in toks[:n])


def _ordem_papeis(anterior, atual):
    ordem = []
    for p in ((atual or {}).get("partes") or []) + ((anterior or {}).get("partes") or []):
        if isinstance(p, dict):
            papel = str(p.get("papel") or p.get("rotulo") or p.get("id") or "").lower()
            if papel and papel not in ordem:
                ordem.append(papel)
    for b in _blocos(atual) + _blocos(anterior):
        if _papel(b) and _papel(b) not in ordem:
            ordem.append(_papel(b))
    return ordem


def _na_parte(papel):
    """«pro meio» / «pra abertura» (artigo pelo gênero da última letra)."""
    return ("pra " if papel.endswith("a") else "pro ") + papel


def _em_parte(papel):
    return ("na " if papel.endswith("a") else "no ") + papel


def mudou(anterior, atual):
    """Frases leigas do que mudou (ver docstring do módulo)."""
    if not isinstance(anterior, dict) or not isinstance(atual, dict):
        return []
    ba, bn = _blocos(anterior), _blocos(atual)
    frases = []

    def por(lista):
        out = {}
        for b in lista:
            out.setdefault(_chave_pessoa(b), b)
        return out

    pa, pn = por(ba), por(bn)
    for k in pa:
        if k not in pn:
            frases.append("%s saiu" % _pessoa(pa[k]))
    for k in pn:
        if k not in pa:
            frases.append("%s entrou" % _pessoa(pn[k]))

    ordem = _ordem_papeis(anterior, atual)
    ta = dict((_tid(b), b) for b in ba)
    tn = dict((_tid(b), b) for b in bn)
    for t, b in tn.items():
        a = ta.get(t)
        if a is None or _papel(a) == _papel(b) or not _papel(b):
            continue
        ia = ordem.index(_papel(a)) if _papel(a) in ordem else -1
        ib = ordem.index(_papel(b)) if _papel(b) in ordem else -1
        verbo = "subiu" if ib < ia else "desceu"
        frases.append("%s «%s» %s %s" % (_pessoa(b), eco(b.get("texto")), verbo, _na_parte(_papel(b))))

    def pessoas_por_parte(lista):
        out = {}
        for b in lista:
            out.setdefault(_papel(b), [])
            if _chave_pessoa(b) not in [_chave_pessoa(x) for x in out[_papel(b)]]:
                out[_papel(b)].append(b)
        return out

    ppa, ppn = pessoas_por_parte(ba), pessoas_por_parte(bn)
    for papel in ordem:
        agora = ppn.get(papel) or []
        antes = ppa.get(papel) or []
        if papel and len(agora) == 1 and len(antes) > 1:
            frases.append("%s só %s" % (papel, _pessoa(agora[0])))

    for t, b in tn.items():
        if t not in ta and _chave_pessoa(b) in pa:
            frases.append("entrou «%s» (%s)" % (eco(b.get("texto")), _pessoa(b)))
    for t, a in ta.items():
        if t not in tn and _chave_pessoa(a) in pn:
            frases.append("saiu «%s» (%s)" % (eco(a.get("texto")), _pessoa(a)))

    for t, b in tn.items():
        a = ta.get(t)
        if a is None or str(a.get("texto") or "") == str(b.get("texto") or ""):
            continue
        d = _num(b.get("dur_s")) - _num(a.get("dur_s"))
        if abs(d) >= 0.05:
            frases.append("%s «%s» ficou mais %s" % (_pessoa(b), eco(b.get("texto")),
                                                    "curta" if d < 0 else "longa"))

    for papel in ordem:
        sa = [_tid(b) for b in ba if _papel(b) == papel and _tid(b) in tn and _papel(tn[_tid(b)]) == papel]
        sn = [_tid(b) for b in bn if _papel(b) == papel and _tid(b) in ta and _papel(ta[_tid(b)]) == papel]
        if len(sa) > 1 and sa != sn and sorted(sa) == sorted(sn):
            frases.append("ordem mudou %s" % _em_parte(papel))

    da, dn = _num(anterior.get("duracao_s")), _num(atual.get("duracao_s"))
    if abs(dn - da) >= MIN_DELTA_S:
        frases.append("ficou %d s mais %s" % (int(round(abs(dn - da))), "curto" if dn < da else "longo"))

    vistos, out = set(), []
    for f in frases:
        if f not in vistos:
            vistos.add(f)
            out.append(f)
    return out[:MAX_FRASES]
