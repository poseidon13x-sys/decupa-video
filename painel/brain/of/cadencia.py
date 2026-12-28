"""P0 — aprende a cadencia da DISTRIBUICAO real do editor (nada hardcoded tipo '5s').

Da particao do gabarito extrai: mediana das duracoes (cadencia base), piso de fusao
(~p10, abaixo do qual o take e curto demais e funde) e limiar de 'longo demais' (~p90,
acima do qual a P2 fatia). Emite deltas para o preset do motor (slicer._split etc.).
"""
import statistics


def _durs(regioes):
    """Aceita {fonte:[(in,out)]} (achatado) ou {fonte:{balde:[(in,out)]}}."""
    out = []
    for v in regioes.values():
        lst = (t for sub in v.values() for t in sub) if isinstance(v, dict) else v
        out.extend(b - a for a, b in lst if b > a)
    return sorted(out)


def aprender_cadencia(regioes, durs=None):
    d = durs if durs is not None else _durs(regioes)
    d = sorted(x for x in d if x > 0)
    if not d:
        return {"mediana": 3.5, "piso_fusao": 1.0, "limiar_longo": 9.0}
    med = statistics.median(d)
    if len(d) >= 2:
        q = statistics.quantiles(d, n=10)  # 9 cortes -> deciles
        p10, p90 = q[0], q[8]
    else:
        p10 = p90 = d[0]
    return {"mediana": round(med, 3),
            "piso_fusao": round(max(0.4, p10), 3),
            "limiar_longo": round(p90, 3)}


def deltas_preset(cad):
    """Mapeia a cadencia aprendida para os campos que slicer._split consome."""
    return {"target_segment": cad["mediana"],
            "min_segment": cad["piso_fusao"],
            "min_take": cad["piso_fusao"],
            "max_segment": cad["limiar_longo"]}
