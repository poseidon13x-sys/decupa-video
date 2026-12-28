"""Cadencia POR FONTE (Estagio 2 / E2) — prever a mediana de duracao dos takes do
editor em cada fonte a partir de features da propria footage (todas disponiveis em
runtime, sem gabarito): duracao do clipe, shots, takes do coalescer, fracao movel.

Motivacao medida: spearman(mediana do editor, dur da fonte) = +0.64; a DP com a
mediana VERDADEIRA por fonte da 64.1% vs 51.5% com mediana global -> quanto da
diferenca uma mediana PREVISTA recupera?

Modelo deliberadamente pequeno (83 pontos): ridge em features padronizadas, alvo
ln(mediana). Validacao leave-one-out. Cap de sanidade em [1.2, 12] s.
`cadencia.py` (prior global) permanece intacto; este modulo e a camada por-fonte.
"""
import math

import numpy as np

CAP = (1.2, 12.0)

FEATURES = ("ln_dur", "n_shots", "n_coal", "ln_med_coal", "frac_movel")


def features_fonte(entry):
    """entry = registro do cache OF {fronteiras, shots, coalescer, dur, fps}."""
    dur = max(entry["dur"], 0.1)
    coal = entry.get("coalescer") or []
    durs = [b - a for a, b in coal if b - a > 0]
    med_coal = float(np.median(durs)) if durs else dur
    return {
        "ln_dur": math.log(dur),
        "n_shots": float(len(entry.get("shots") or [])),
        "n_coal": float(len(coal)),
        "ln_med_coal": math.log(max(med_coal, 0.1)),
        "frac_movel": min(1.0, sum(durs) / dur),
    }


def _matriz(cache, fontes):
    X = np.array([[features_fonte(cache[s])[f] for f in FEATURES] for s in fontes])
    return X


def _ridge_fit(X, y, lam=1.0):
    """Ridge em features padronizadas; devolve (w, b, mean, std)."""
    mean, std = X.mean(axis=0), X.std(axis=0)
    std[std < 1e-9] = 1.0
    Z = (X - mean) / std
    A = Z.T @ Z + lam * np.eye(Z.shape[1])
    w = np.linalg.solve(A, Z.T @ (y - y.mean()))
    return w, y.mean(), mean, std


def _ridge_prever(w, b, mean, std, X):
    Z = (X - mean) / std
    return Z @ w + b


def prever_loo(cache, alvos, lam=1.0):
    """alvos = {fonte: mediana_verdadeira}. Leave-one-out honesto.
    -> {fonte: mu_previsto} com cap de sanidade."""
    fontes = sorted(alvos)
    X = _matriz(cache, fontes)
    y = np.array([math.log(alvos[s]) for s in fontes])
    out = {}
    for i, s in enumerate(fontes):
        m = np.ones(len(fontes), bool)
        m[i] = False
        w, b, mean, std = _ridge_fit(X[m], y[m], lam)
        mu = math.exp(float(_ridge_prever(w, b, mean, std, X[i:i + 1])[0]))
        out[s] = min(CAP[1], max(CAP[0], mu))
    return out


def treinar(cache, alvos, lam=1.0):
    """Ajusta no dataset inteiro -> modelo dict serializavel (pra usar no corpus/runtime)."""
    fontes = sorted(alvos)
    X = _matriz(cache, fontes)
    y = np.array([math.log(alvos[s]) for s in fontes])
    w, b, mean, std = _ridge_fit(X, y, lam)
    return {"w": w.tolist(), "b": float(b), "mean": mean.tolist(),
            "std": std.tolist(), "features": list(FEATURES), "cap": list(CAP)}


def prever_knn_loo(cache, alvos, k=7, feats=("ln_dur", "ln_med_coal")):
    """kNN leave-one-out (vencedor do E2): mediana dos k vizinhos em ln.
    Aceita features extras por fonte via cache[s] (ex.: visao do E2b)."""
    fontes = sorted(alvos)
    X = np.array([[features_fonte(cache[s])[f] if f in FEATURES else cache[s][f]
                   for f in feats] for s in fontes])
    mean, std = X.mean(axis=0), X.std(axis=0)
    std[std < 1e-9] = 1.0
    Z = (X - mean) / std
    ly = np.log(np.array([alvos[s] for s in fontes]))
    out = {}
    for i, s in enumerate(fontes):
        d = np.linalg.norm(Z - Z[i], axis=1)
        d[i] = np.inf
        mu = math.exp(float(np.median(ly[np.argsort(d)[:k]])))
        out[s] = min(CAP[1], max(CAP[0], mu))
    return out


def encolher(prev, mu_global, alpha=0.65):
    """Shrinkage geometrico pro prior global: mu = g^(1-a) * prev^a.
    a=0.65 validado aninhado no E2 (54.4% vs 51.5% global)."""
    return {s: mu_global ** (1 - alpha) * p ** alpha for s, p in prev.items()}


def prever(modelo, entry):
    """Aplica um modelo treinado a um registro de cache OF -> mu (s), com cap."""
    x = np.array([[features_fonte(entry)[f] for f in modelo["features"]]])
    mu = math.exp(float(_ridge_prever(np.array(modelo["w"]), modelo["b"],
                                      np.array(modelo["mean"]), np.array(modelo["std"]), x)[0]))
    lo, hi = modelo["cap"]
    return min(hi, max(lo, mu))
