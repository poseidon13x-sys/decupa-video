"""Particao por programacao dinamica (semi-Markov) — Estagio 2.

Em vez de grade fixa, escolhe a particao contigua que maximiza:

    Score(P) = sum_i  w_dur * [ ll(d_i | mu, sigma) - ll_mode ]        (termo de duracao)
             + sum_{cortes interiores c}  [ -kappa + phi(c) ]          (custo/evidencia de corte)

    ll(d)  = -0.5*((ln d - ln mu)/sigma)^2 - ln d      (lognormal, constantes omitidas)
    phi(c) = sum_e w_e * max(0, 1 - |c - t_e|/h)       (evidencia triangular: shots/OF/visao)

O termo de duracao permite takes LONGOS onde nao ha evidencia (a grade nunca produz)
e curtos onde ha densidade — ataca os buckets 6-10s/>10s que a grade zera.
mu vem de fora (prior global, mediana prevista por fonte, ou corrigida pelo usuario).

Saida canonica identica a particao.py: [{"in","out","motion_type","confidence"}].
Anti-degenerados: d em [d_min, d_max] + prior lognormal (mata gigante e picote).
"""
import math

_EPS = 1e-9


def _ll(d, mu, sigma):
    z = (math.log(d) - math.log(mu)) / sigma
    return -0.5 * z * z - math.log(d)


def _ll_mode(mu, sigma):
    return _ll(mu * math.exp(-sigma * sigma), mu, sigma)


def _lattice(ini, fim, eventos, delta):
    pts = {round(ini, 3), round(fim, 3)}
    t = ini + delta
    while t < fim - _EPS:
        pts.add(round(t, 3))
        t += delta
    for e, _w in eventos:
        if ini + _EPS < e < fim - _EPS:
            pts.add(round(e, 3))
    return sorted(pts)


def _phi(c, eventos, h):
    s = 0.0
    for t, w in eventos:
        d = abs(c - t)
        if d < h:
            s += w * (1.0 - d / h)
    return s


def _take(a, b, mu, sigma):
    d = b - a
    conf = math.exp(_ll(d, mu, sigma) - _ll_mode(mu, sigma)) if d > 0 else 0.0
    return {"in": round(a, 3), "out": round(b, 3),
            "motion_type": "dp", "confidence": round(min(1.0, conf), 3)}


def particionar_dp(ini, fim, mu, sigma=0.55, kappa=1.0, eventos=(),
                   d_min=0.8, d_max=30.0, delta=0.25, h=0.35,
                   mu1=None, w_dur=1.0):
    """Particao contigua otima de [ini, fim]. eventos = [(t_seg, peso), ...].

    mu1: mediana propria do PRIMEIRO segmento (o editor abre mais curto); None = mu.
    Retorna lista canonica ordenada, disjunta, cobrindo [ini, fim] exatamente.
    """
    T = fim - ini
    if T <= max(d_min, 2 * _EPS):
        return [_take(ini, fim, mu, sigma)] if T > _EPS else []

    P = _lattice(ini, fim, eventos, delta)
    M = len(P)
    lm, lm1 = _ll_mode(mu, sigma), _ll_mode(mu1 or mu, sigma)
    phis = [_phi(p, eventos, h) for p in P]

    NEG = float("-inf")
    V = [NEG] * M
    back = [-1] * M
    V[0] = 0.0
    for j in range(1, M):
        pj = P[j]
        best, arg = NEG, -1
        for i in range(j - 1, -1, -1):
            d = pj - P[i]
            if d < d_min - _EPS:
                continue
            if d > d_max + _EPS:
                break
            if V[i] == NEG:
                continue
            m, base = (mu1 or mu, lm1) if i == 0 else (mu, lm)
            sc = V[i] + w_dur * (_ll(d, m, sigma) - base)
            if i > 0:
                sc += -kappa + phis[i]
            if sc > best:
                best, arg = sc, i
        V[j], back[j] = best, arg

    if V[-1] == NEG:                       # sem particao viavel (fonte esquisita)
        return [_take(ini, fim, mu, sigma)]

    cortes = []
    j = M - 1
    while j > 0:
        cortes.append(j)
        j = back[j]
    idx = [0] + sorted(cortes)
    out = []
    for a, b in zip(idx, idx[1:]):
        m = (mu1 or mu) if a == 0 else mu
        out.append(_take(P[a], P[b], m, sigma))
    return out


def particionar_dp_k(ini, fim, mu, K, sigma=0.55, eventos=(),
                     d_min=0.8, d_max=30.0, delta=0.25, h=0.35,
                     mu1=None, w_dur=1.0):
    """Variante B: exatamente K segmentos (usa N_s previsto; elimina kappa)."""
    T = fim - ini
    if K <= 1 or T <= max(d_min, 2 * _EPS):
        return [_take(ini, fim, mu, sigma)] if T > _EPS else []

    P = _lattice(ini, fim, eventos, delta)
    M = len(P)
    lm, lm1 = _ll_mode(mu, sigma), _ll_mode(mu1 or mu, sigma)
    phis = [_phi(p, eventos, h) for p in P]

    NEG = float("-inf")
    V = [[NEG] * (K + 1) for _ in range(M)]
    back = [[-1] * (K + 1) for _ in range(M)]
    V[0][0] = 0.0
    for j in range(1, M):
        pj = P[j]
        for i in range(j - 1, -1, -1):
            d = pj - P[i]
            if d < d_min - _EPS:
                continue
            if d > d_max + _EPS:
                break
            m, base = (mu1 or mu, lm1) if i == 0 else (mu, lm)
            seg = w_dur * (_ll(d, m, sigma) - base) + (phis[i] if i > 0 else 0.0)
            for k in range(1, K + 1):
                if V[i][k - 1] == NEG:
                    continue
                sc = V[i][k - 1] + seg
                if sc > V[j][k]:
                    V[j][k], back[j][k] = sc, i
    # melhor k viavel mais proximo de K (de cima pra baixo)
    for k in range(K, 0, -1):
        if V[M - 1][k] > NEG:
            break
    else:
        return [_take(ini, fim, mu, sigma)]

    idx, j = [], M - 1
    kk = k
    while j > 0:
        idx.append(j)
        j2 = back[j][kk]
        j, kk = j2, kk - 1
    idx = [0] + sorted(idx)
    out = []
    for a, b in zip(idx, idx[1:]):
        m = (mu1 or mu) if a == 0 else mu
        out.append(_take(P[a], P[b], m, sigma))
    return out
