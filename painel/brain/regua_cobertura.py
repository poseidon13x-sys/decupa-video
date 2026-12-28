"""Regua A*+C — mede a decupagem automatica como REPRODUCAO DA PARTICAO do editor,
nao como copia da duracao exata (que a footage nao codifica).

Fato que a orienta: a decupagem do editor e uma particao contigua perfeita da fonte
(gap=0 entre takes consecutivos) -> existe UM conjunto de cortes compartilhado; "in"
de um take = "out" do vizinho. Logo medimos duas visoes complementares:

  A* (cobertura creditada) — a ferramenta te ENTREGA o momento pra aparar?
     par (g,t) mesma fonte com contido(g,t)>=0.70 (miolo de g dentro de t),
     guarda de bloat dur(t)<=lambda*dur(g) (mata o take-gigante que "contem tudo"),
     casamento 1:1 (um take da ferramenta credita <=1 take do gabarito). A*=creditados/total.

  Ancoragem de corte — a ferramenta acertou os teus CORTES (dentro de tau)?
     boundary_recall/precision sobre o conjunto de cortes interior (folga tau "levemente frouxa").

  C (esforco) — quanto trabalho sobra? (splits, merges, trim_seconds).

Degenerados (Portao 0): T=G -> A*=100%,Esforco=0 ; gigante -> A* baixo ; picotar -> A*~0.
Entradas em segundos, no formato {fonte: [(in_s, out_s), ...]} (use `achatar` sobre o
retorno de regua_gabarito.parse_regioes).
"""

_BUCKETS = ("<2", "2-4", "4-6", "6-10", ">10")


def achatar(reg):
    """{fonte:{balde:[(in,out)]}} -> {fonte:[(in,out)]} (particao unica, ordenada)."""
    return {s: sorted(t for lst in bs.values() for t in lst) for s, bs in reg.items()}


def _overlap(a, c):
    return max(0.0, min(a[1], c[1]) - max(a[0], c[0]))


def contido(g, t):
    """Fracao do take do GABARITO g que cai dentro do take da ferramenta t (direcional)."""
    dg = g[1] - g[0]
    return _overlap(g, t) / dg if dg > 0 else 0.0


def cobertura_creditada(gab, tool, contain_thr=0.70, bloat=2.0):
    """-> dict(reproduzidos, total, trim_seconds, por_take).
    por_take = [(fonte, g, dur_g, casou_bool)] para quebra por bucket."""
    reproduzidos, trim_seconds, por_take = 0, 0.0, []
    for s, G in gab.items():
        T = tool.get(s, [])
        cand = []
        for gi, g in enumerate(G):
            dg = g[1] - g[0]
            if dg <= 0:
                continue
            for ti, t in enumerate(T):
                dt = t[1] - t[0]
                c = contido(g, t)
                if c >= contain_thr and dt <= bloat * dg + 1e-9:
                    cand.append((c, gi, ti))
        cand.sort(key=lambda x: -x[0])
        usedg, usedt, match_ti = set(), set(), {}
        for c, gi, ti in cand:
            if gi in usedg or ti in usedt:
                continue
            usedg.add(gi)
            usedt.add(ti)
            match_ti[gi] = ti
        for gi, g in enumerate(G):
            casou = gi in usedg
            por_take.append((s, g, g[1] - g[0], casou))
            if casou:
                reproduzidos += 1
                t = T[match_ti[gi]]
                trim_seconds += max(0.0, g[0] - t[0]) + max(0.0, t[1] - g[1])
    total = sum(len(G) for G in gab.values())
    return {"reproduzidos": reproduzidos, "total": total,
            "trim_seconds": trim_seconds, "por_take": por_take}


def cortes_particao(takes):
    """Uniao ordenada e dedup de todos os in/out = o conjunto de cortes da particao."""
    pts = set()
    for a, b in takes:
        pts.add(round(a, 6))
        pts.add(round(b, 6))
    return sorted(pts)


def _interiores(cortes, lo, hi):
    """Cortes estritamente dentro do span [lo,hi] (exclui os dois extremos da particao)."""
    return [c for c in cortes if lo + 1e-9 < c < hi - 1e-9]


def casar_cortes(C, D, tau=0.5):
    """Casamento guloso 1:1 por distancia (<=tau). -> (matches, splits, merges)."""
    cands = []
    for ci, c in enumerate(C):
        for di, d in enumerate(D):
            dist = abs(c - d)
            if dist <= tau + 1e-9:
                cands.append((dist, ci, di))
    cands.sort()
    uc, ud, m = set(), set(), 0
    for dist, ci, di in cands:
        if ci in uc or di in ud:
            continue
        uc.add(ci)
        ud.add(di)
        m += 1
    return m, len(C) - m, len(D) - m


def avaliar(gab, tool, contain_thr=0.70, bloat=2.0, tau=0.5):
    """Roda A* + ancoragem de corte + esforco, com quebra por bucket de duracao.
    gab/tool: {fonte: [(in,out)]}. Cortes comparados no SPAN que o editor cobriu."""
    cov = cobertura_creditada(gab, tool, contain_thr, bloat)
    total = cov["total"]
    a_estrela = cov["reproduzidos"] / total if total else 0.0

    tot_ci = tot_di = tot_splits = tot_merges = 0
    for s, G in gab.items():
        if not G:
            continue
        Cc = cortes_particao(G)
        lo, hi = Cc[0], Cc[-1]
        Ci = _interiores(Cc, lo, hi)
        Di = _interiores(cortes_particao(tool.get(s, [])), lo, hi)
        m, splits, merges = casar_cortes(Ci, Di, tau)
        tot_ci += len(Ci)
        tot_di += len(Di)
        tot_splits += splits
        tot_merges += merges

    b_recall = 1.0 - tot_splits / tot_ci if tot_ci else 1.0
    b_prec = 1.0 - tot_merges / tot_di if tot_di else 1.0

    buckets = {k: {"reproduzidos": 0, "total": 0} for k in _BUCKETS}
    for s, g, dur, casou in cov["por_take"]:
        k = ("<2" if dur < 2 else "2-4" if dur < 4 else "4-6" if dur < 6
             else "6-10" if dur < 10 else ">10")
        buckets[k]["total"] += 1
        if casou:
            buckets[k]["reproduzidos"] += 1

    return {
        "A_estrela": a_estrela,
        "reproduzidos": cov["reproduzidos"], "total": total,
        "splits": tot_splits, "merges": tot_merges,
        "trim_seconds": cov["trim_seconds"],
        "boundary_recall": b_recall, "boundary_precision": b_prec,
        "buckets": buckets,
    }
