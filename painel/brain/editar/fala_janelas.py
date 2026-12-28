# -*- coding: utf-8 -*-
"""Fala como esqueleto: segmentação (VAD) e janelas de cobertura de B-roll.

Módulo NEUTRO (Motor Unificado, spec 2026-07-16): movido verbatim de
``brain/editar/diretor.py`` para ser usado tanto pelo institucional clássico
quanto pelo motor criativo. ``diretor.py`` re-importa daqui (retrocompat)."""
from __future__ import annotations

import math


def segmentar_fala(take, vad, pausa_min=0.7):
    """Divide o take de fala nos vãos internos (Silero) maiores que `pausa_min`.

    Retorna a lista de sub-takes (cópias com in/out ajustados) na ordem — na
    timeline eles emendam CONTÍGUOS (a fala encurta; o B-roll por cima esconde
    as emendas). Sem VAD ou sem pausa longa, devolve [take] intacto."""
    ti, to = float(take["in"]), float(take["out"])
    vaos = [v for v in ((vad or {}).get("vaos") or [])
            if float(v.get("dur", 0)) >= pausa_min
            and ti + 0.2 < float(v["start"]) and float(v["end"]) < to - 0.2]
    if not vaos:
        return [dict(take)]
    segs, cursor = [], ti
    PAD = 0.12                                    # respiro natural na borda do corte
    for v in sorted(vaos, key=lambda x: float(x["start"])):
        fim = min(to, float(v["start"]) + PAD)
        if fim - cursor > 0.3:
            s = dict(take)
            s["in"], s["out"] = cursor, fim
            segs.append(s)
        cursor = max(cursor, float(v["end"]) - PAD)
    if to - cursor > 0.3:
        s = dict(take)
        s["in"], s["out"] = cursor, to
        segs.append(s)
    return segs or [dict(take)]


def _merge_intervalos(ivs):
    """Une intervalos [a,b] sobrepostos/encostados, ordenados por início."""
    ivs = sorted([list(x) for x in ivs if x[1] > x[0]], key=lambda x: x[0])
    out = []
    for a, b in ivs:
        if out and a <= out[-1][1] + 1e-6:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def _tempo_coberto(ivs, a, b):
    """Quanto de [a,b] é coberto pela união de `ivs`."""
    tot = 0.0
    for lo, hi in _merge_intervalos(ivs):
        x, y = max(a, lo), min(b, hi)
        if y > x:
            tot += y - x
    return tot


def janelas_fala(f_ini, f_fim, emendas, beat, alvo_expor=0.35,
                 estabelece_s=1.5, expor_ids=None, emenda_pre=0.5, emenda_pos=1.0,
                 offset=0.0, meia=None, cursor0=0.0):
    """Intervalos (s) de B-roll a COBRIR por cima de UMA fala em [f_ini,f_fim].

    Objetivo (decisão do usuário): a pessoa aparece ~30-40% do tempo. Sempre:
      • EXPÕE a abertura (~estabelece_s) — o espectador vê QUEM fala;
      • cada EMENDA interna (corte do segmentar_fala) leva cobertura [t-0.5, t+1.0]
        (≈2 B-rolls curtos) pra esconder o jump cut;
      • o resto é preenchido com blocos de ~2 batidas ALTERNADOS (cobre / deixa
        aparecer) até o tempo coberto chegar a (1-alvo_expor).
    Todas as bordas SNAPAM na grade (offset,meia) — o B-roll corta na batida.
    `expor_ids` (do LLM, opcional) força blocos expostos por índice.
    `cursor0` desloca as janelas prontas para a posição absoluta na timeline."""
    meia = meia if meia else beat / 2.0
    total = max(1e-6, f_fim - f_ini)
    alvo_cobrir = (1.0 - alvo_expor) * total

    def _grade_baixo(t):
        return offset + math.floor((t - offset) / meia + 1e-9) * meia

    def _grade_cima(t):
        return offset + math.ceil((t - offset) / meia - 1e-9) * meia

    def _snap(a, b):
        return [max(f_ini, _grade_baixo(a)), min(f_fim, _grade_cima(b))]

    cobrir = [_snap(e - emenda_pre, e + emenda_pos) for e in emendas
              if f_ini < e < f_fim]
    aberto_fim = min(f_fim, _grade_cima(f_ini + estabelece_s))   # abertura exposta
    passo = max(beat, 1e-3) * 2.0                                # bloco ~2 batidas
    blocos = []
    t = aberto_fim
    while t < f_fim - 1e-6:
        blocos.append([t, min(f_fim, t + passo)])
        t += passo
    # 1ª passada alternada (deixa buracos = pessoa aparece); 2ª passada preenche
    ordem = list(range(0, len(blocos), 2)) + list(range(1, len(blocos), 2))
    if expor_ids is not None:
        ordem = [i for i in range(len(blocos)) if i not in set(expor_ids)]
    for i in ordem:
        if _tempo_coberto(cobrir, f_ini, f_fim) >= alvo_cobrir - 1e-6:
            break
        b = blocos[i]
        if b[1] <= aberto_fim:           # não cobre a janela de abertura
            continue
        cobrir.append([max(b[0], aberto_fim), b[1]])
    resultado = _merge_intervalos(cobrir)
    if not cursor0:
        return resultado
    cursor0 = float(cursor0)
    return [[a + cursor0, b + cursor0] for a, b in resultado]
