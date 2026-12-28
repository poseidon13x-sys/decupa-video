"""P1 — particao contigua da fonte (sem gaps, sem sobreposicao; espelha o editor, que
tila a fonte inteira). Duas estrategias, escolhidas por medicao no Portao 2:

  particao_grade    (a) — grade ritmica na cadencia aprendida (content-blind).
  particao_conteudo (b) — corta nas descontinuidades reais (shots + fronteiras do
                          coalescer) e subdivide os vaos > limiar_longo; preenche os
                          gaps de estatico que o coalescer descarta, mantendo contiguidade.

Forma canonica de saida: [{"in","out","motion_type","confidence"}] em segundos.
"""
from brain.of import slicer


def _take(a, b, motion="grade", conf=1.0):
    return {"in": round(a, 3), "out": round(b, 3), "motion_type": motion, "confidence": conf}


def particao_grade(ini, fim, cad):
    step = max(0.2, cad["mediana"])
    out, t = [], float(ini)
    while t < fim - 1e-6:
        e = min(t + step, fim)
        out.append(_take(t, e))
        t = e
    if not out:
        out.append(_take(ini, fim))
    return out


def _subdividir_longos(takes, cad, preset=None):
    """Quebra takes > limiar_longo em pedacos de mediana (deterministico, slicer._split)."""
    p = dict(preset or {})
    p["target_segment"] = cad["mediana"]
    p["min_segment"] = cad["piso_fusao"]
    p["max_segment"] = cad["limiar_longo"]
    out = []
    for tk in takes:
        if (tk["out"] - tk["in"]) > cad["limiar_longo"] + 1e-9:
            for a, b in slicer._split(tk, p):
                out.append(_take(a, b, tk.get("motion_type", "grade"), tk.get("confidence", 1.0)))
        else:
            out.append(tk)
    return out


def particao_conteudo(fronteiras, ini, fim, cad, preset=None):
    """(b) Recebe FRONTEIRAS ja detectadas (bordas de shots/coalescer, em segundos),
    monta a particao contigua [ini,fim] cortando nelas, e subdivide vaos longos.
    `fronteiras` = iteravel de tempos de corte (serao clampados/dedup no span)."""
    cortes = sorted({round(c, 3) for c in fronteiras if ini + 1e-6 < c < fim - 1e-6})
    pontos = [float(ini)] + cortes + [float(fim)]
    takes = [_take(pontos[i], pontos[i + 1], "conteudo")
             for i in range(len(pontos) - 1) if pontos[i + 1] - pontos[i] > 1e-6]
    return _subdividir_longos(takes, cad, preset)
