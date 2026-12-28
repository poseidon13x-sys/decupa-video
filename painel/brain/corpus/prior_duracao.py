"""Prior de duracao do corpus (E3): ajusta ln(mediana_takes) ~ ln(dur_bruto) nas
decupagens historicas e emite um modelo held-out honesto pro 105_PANA.

Tudo que o modelo sabe vem do CORPUS (nem a mediana global do gabarito entra):
  mu(s) = exp(b0 + b1*ln(dur_s))   com cap [1.2, 12] e shrinkage geometrico
  pro global do CORPUS (alpha congelado do E2 = 0.65).
"""
import json
import math
import os
import statistics

CAP = (1.2, 12.0)


def dataset(corpus, min_takes=3):
    """-> [(ln_dur, ln_med)] dos brutos com dur conhecida e takes suficientes."""
    pares = []
    for e in corpus.values():
        if not e.get("dur") or len(e["takes"]) < min_takes:
            continue
        med = statistics.median(b - a for a, b in e["takes"])
        if med > 0 and e["dur"] > 0:
            pares.append((math.log(e["dur"]), math.log(med)))
    return pares


def ajustar(pares):
    """Minimos quadrados 1D -> modelo dict {b0, b1, sigma_res, mu_global, n}."""
    n = len(pares)
    xs = [p[0] for p in pares]
    ys = [p[1] for p in pares]
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    b1 = sum((x - mx) * (y - my) for x, y in pares) / sxx if sxx > 0 else 0.0
    b0 = my - b1 * mx
    res = [y - (b0 + b1 * x) for x, y in pares]
    sigma = (sum(r * r for r in res) / max(1, n - 2)) ** 0.5
    return {"b0": b0, "b1": b1, "sigma_res": sigma,
            "mu_global": math.exp(my), "n": n, "cap": list(CAP)}


def prever_mu(modelo, dur_s, alpha=0.65):
    """mu previsto pro bruto de duracao dur_s, com shrinkage pro global DO CORPUS."""
    raw = math.exp(modelo["b0"] + modelo["b1"] * math.log(max(dur_s, 0.1)))
    mu = modelo["mu_global"] ** (1 - alpha) * raw ** alpha
    lo, hi = modelo["cap"]
    return min(hi, max(lo, mu))


if __name__ == "__main__":
    raiz = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    corpus = json.load(open(os.path.join(raiz, "calibra", "corpus_institucional.json")))
    pares = dataset(corpus)
    m = ajustar(pares)
    dst = os.path.join(raiz, "calibra", "prior_corpus.json")
    json.dump(m, open(dst, "w"), indent=1)
    print(f"n={m['n']}  ln(med) = {m['b0']:.3f} + {m['b1']:.3f}*ln(dur)  "
          f"sigma_res={m['sigma_res']:.3f}  mu_global_corpus={m['mu_global']:.2f}s")
    print(f"salvo: {dst}")
