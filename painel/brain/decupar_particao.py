"""Orquestrador do Estagio 2 — decupagem por PARTICAO (DP semi-Markov + ritmo por visao).

Producao "botao unico" (100% label-free, validado no gabarito 105_PANA):
  modo escala   : mu do evento = mediana das estimativas de visao (1 tile/fonte);
                  mu por fonte = shrink geometrico 0.65 da estimativa da fonte.
                  DP semi-Markov com kappa/sigma congelados do E1.
                  (A*=49.2% | usados=59.3% no gabarito)
  modo contagem : K por fonte = n de takes que a visao contou; DP-K com exatamente
                  K segmentos. (A*=49.0% | usados=72.2% — melhor metrica pratica)

Particiona o clipe INTEIRO [0, dur] (como o plugin fara — o span do editor nao e
conhecido em producao). Emite XMEML de track unica (label Forest) linkando SEMPRE
o ORIGINAL, pro editor abrir no Premiere e aparar (IA garimpa, ELE julga).

Uso:
  py -3.12 brain/decupar_particao.py --modo escala   --saida C:\\...\\DECUPADO_DP_ESCALA.xml
  py -3.12 brain/decupar_particao.py --modo contagem --saida C:\\...\\DECUPADO_DP_CONTAGEM.xml
"""
import argparse
import json
import os
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from brain.of.dp_particao import particionar_dp, particionar_dp_k
from brain import gerar_xmeml

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(RAIZ, "calibra", "of_fronteiras.json")
VISAO = os.path.join(RAIZ, "calibra", "e2b_visao.json")
ORIGINAIS = r"F:\EVENTO\2026\demo\DCIM\105_PANA"
CAP = (1.2, 12.0)
ALPHA = 0.65          # shrinkage validado no E2/E2b
SEQ = {"fps": 29.97, "w": 5888, "h": 3312, "par": 1.0, "fields": 0}


def mu_por_fonte(cache, visao, modo):
    """-> {fonte: parametro} (mu no modo escala; K no modo contagem)."""
    if modo == "contagem":
        return {s: max(1, int(visao[s]["n_takes"])) for s in cache if s in visao}
    esc = statistics.median(visao[s]["dur_tipica_s"] for s in cache if s in visao)
    out = {}
    for s in cache:
        v = visao.get(s, {}).get("dur_tipica_s", esc)
        mu = esc ** (1 - ALPHA) * v ** ALPHA
        out[s] = min(CAP[1], max(CAP[0], mu))
    return out


def particionar_fontes(cache, visao, modo):
    """-> {fonte: [(in,out), ...]} cobrindo [0, dur] de cada fonte."""
    par = mu_por_fonte(cache, visao, modo)
    tools = {}
    for s, entry in cache.items():
        dur = entry["dur"]
        if modo == "contagem":
            K = par[s]
            p = particionar_dp_k(0.0, dur, mu=dur / max(1, K), K=K)
        else:
            p = particionar_dp(0.0, dur, mu=par[s])
        tools[s] = [(t["in"], t["out"]) for t in p]
    return tools


def _resolucoes(paths):
    import cv2
    out = {}
    for p in paths:
        if not os.path.exists(p):
            continue
        cap = cv2.VideoCapture(p)
        w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
        cap.release()
        if w and h:
            out[p] = [w, h]
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--modo", choices=("escala", "contagem"), default="escala")
    ap.add_argument("--cache", default=CACHE)
    ap.add_argument("--visao", default=VISAO)
    ap.add_argument("--originais", default=ORIGINAIS)
    ap.add_argument("--saida", required=True)
    args = ap.parse_args()

    cache = json.load(open(args.cache))
    visao = json.load(open(args.visao))
    tools = particionar_fontes(cache, visao, args.modo)

    segmentos = []
    for s in sorted(tools):
        orig = os.path.join(args.originais, f"{s}.MOV")
        for a, b in tools[s]:
            segmentos.append({"source_original": orig, "in": a, "out": b, "veredito": "bom"})
    origs = sorted({seg["source_original"] for seg in segmentos})
    print(f"modo={args.modo}: {len(segmentos)} takes de {len(origs)} fontes; sondando resolucoes...")
    results = {"sequencia": dict(SEQ), "resolucoes": _resolucoes(origs), "segmentos": segmentos}

    xml = gerar_xmeml.gerar(results, seq_nome=f"DECUPADO_DP_{args.modo.upper()}")
    with open(args.saida, "w", encoding="utf-8") as f:
        f.write(xml)
    print(f"ok: {args.saida}")


if __name__ == "__main__":
    main()
