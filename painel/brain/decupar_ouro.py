"""Decupagem SELECAO-FIRST (Estagio 3B) — entrega o OURO, nao a particao.

Pipeline: POOL rico de candidatos (particoes DP em varios ritmos/fases + fusoes +
corridas do coalescer; sobreposicao permitida SO no rascunho) -> SCORE de movimento
(perfil logistico aprendido do gabarito do editor: suavidade de aceleracao,
direcionalidade, tremor, bordas...) -> GATES eliminatorios (foco/estatico) ->
SELECAO DISJUNTA com orcamento travado (anti-trapaca: pra entrar take, sai take) +
caps de diversidade (GRUPO semantico da visao, ARQUIVO e CENA-BURRA por
proximidade de tempo; perdedoras de nota-ouro viram "variacao") -> XML 3 tracks
(V1 LIXO=Rose contiguo, V2 DUVIDA=Cerulean, V3 OURO=Lavender) + manifest JSON
(score/grupo/pilha por take) pro futuro editor automatico.

Teto honesto medido (gabarito 105_PANA): pureza-takes ~50% no ouro @12.5min
(oraculo do pool: 93%) — o gap e' escolha de momento do editor, nao sinal.
IA garimpa, ELE julga.

Uso: py -3.12 brain/decupar_ouro.py --saida C:\\...\\DECUPADO_OURO.xml
     [--orc-ouro 12.5] [--orc-duvida 6] [--tags <dir e13_tags>]
"""
import argparse
import json
import math
import os
import statistics
import sys
from collections import defaultdict

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from brain.of.dp_particao import particionar_dp, particionar_dp_k
from brain.of.metricas_take import caracterizar_take
from brain.visao.cena_uid import atribuir_cena_uid
from brain import take_meta
from brain import xml_acervo as _XA

# O gerador de XMEML mudou de casa (brain/xml_acervo.py): a biblioteca de acervos
# precisa dele pra REGERAR o XML a partir do manifesto e nao pode arrastar numpy +
# brain.of + brain.visao so' pra montar texto. Os nomes continuam AQUI porque e' o
# que reorganizar/reclassificar/narrativa/pipeline e a suite ja chamam — mesmo
# padrao de decupar_pipeline.ErroDeAcervo. SEQ e' o MESMO dicionario nos dois
# modulos (global mutavel: os chamadores fazem D.SEQ.update(...) — ver a nota de
# divida tecnica em xml_acervo.py).
TICKS = _XA.TICKS
SEQ = _XA.SEQ
LABELS = _XA.LABELS
ORDEM_TRACKS = _XA.ORDEM_TRACKS
SEQ_NOME_LEGADO = _XA.SEQ_NOME_LEGADO
_xml = _XA._xml
_rate = _XA._rate
seq_nome_de = _XA.seq_nome_de
sujeito_ascii = _XA.sujeito_ascii
gerar_xml = _XA.gerar_xml
plano_nativo = _XA.plano_nativo
montar_pilhas = _XA.montar_pilhas
_resolucoes = _XA._resolucoes
_orientacoes = _XA._orientacoes

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAL = os.path.join(RAIZ, "calibra")
ORIGINAIS = r"F:\EVENTO\2026\demo\DCIM\105_PANA"
ALPHA = 0.65


def carregar_modelo(cal_dir=CAL):
    """Prefere o modelo v2 (Onda 1.3: suavidade_acel gated + decomposicao de
    movimento camera/assunto; nitidez so' como gate na selecao); cai no v1 se o v2
    nao existir. Os dois schemas (13 vs 15 feats) convivem sem tocar em pontuar()
    porque o vetor de score e' montado por mod['feats']."""
    v2 = os.path.join(cal_dir, "e8_modelo_v2.json")
    v1 = os.path.join(cal_dir, "e8_modelo.json")
    return json.load(open(v2 if os.path.exists(v2) else v1))


def carregar():
    cache = json.load(open(os.path.join(CAL, "of_fronteiras.json")))
    vis = json.load(open(os.path.join(CAL, "e2b_visao.json")))
    return cache, vis, carregar_modelo()


def _ov(a, b):
    return max(0.0, min(a[1], b[1]) - max(a[0], b[0]))


def pool_fonte(s, cache, vis, esc, janelas=None):
    dur = cache[s]["dur"]
    v = vis.get(s, {}).get("dur_tipica_s", esc)
    mu0 = min(12, max(1.2, esc ** (1 - ALPHA) * v ** ALPHA))
    segs, parts = [], []
    regioes = janelas if janelas is not None else [(0.0, dur)]
    for ini, fim in regioes:
        for fm in (0.6, 1.0, 1.5):
            parts.append([(t["in"], t["out"]) for t in particionar_dp(ini, fim, mu=mu0 * fm)])
        K = max(1, int(vis.get(s, {}).get("n_takes", 3)))
        for kk in {max(1, K - 1), K, K + 1}:
            parts.append([(t["in"], t["out"]) for t in particionar_dp_k(ini, fim, mu=(fim - ini) / kk, K=kk)])
    for p in parts:
        segs += p
        segs += [(a[0], b[1]) for a, b in zip(p, p[1:])]
        segs += [(a[0], c[1]) for a, b, c in zip(p, p[1:], p[2:])]
    segs += [(a, b) for a, b in cache[s].get("coalescer", []) if b - a >= 0.8 and
             any(a >= ini - 1e-6 and b <= fim + 1e-6 for ini, fim in regioes)]
    segs.sort(key=lambda x: (x[0], -(x[1] - x[0])))
    kept = []
    for c in segs:
        d = c[1] - c[0]
        if d < 0.8 or d > 35:
            continue
        if any((_ov(c, k) / (max(c[1], k[1]) - min(c[0], k[0]))) > 0.92 for k in kept):
            continue
        kept.append(c)
    return kept


def pontuar(cache, vis, mod, fs_dir, on_prog=None, janelas_por_fonte=None):
    esc = statistics.median(vis[s]["dur_tipica_s"] for s in cache if s in vis)
    W, B = np.array(mod["w"]), mod["b"]
    MU, SD = np.array(mod["mu"]), np.array(mod["sd"])
    cand = []
    fontes_ord = sorted(cache)
    Ns = max(1, len(fontes_ord))
    for _i, s in enumerate(fontes_ord):
        if on_prog:
            on_prog(_i, Ns)
        p = os.path.join(fs_dir, f"{s}.json")
        if not os.path.exists(p):
            continue
        serie = json.load(open(p))
        for a, b in pool_fonte(s, cache, vis, esc, (janelas_por_fonte or {}).get(s)):
            f = caracterizar_take(serie, a, b, cache[s]["dur"])
            if f is None:
                continue
            x = (np.array([f[k] for k in mod["feats"]]) - MU) / SD
            cand.append({"src": s, "in": round(a, 3), "out": round(b, 3),
                         "score": round(float(x @ W + B), 3),
                         # features de gate (Onda 1.2) — lidas por selecionar()
                         "blur_p10": round(f["blur_p10"], 1),
                         "fracao_estatica": round(f["fracao_estatica"], 3)})
    if on_prog:
        on_prog(Ns, Ns)
    return cand


BLUR_MIN_PADRAO = 150.0     # blur_p10 abaixo disso = trecho desfocado (veto de foco)
GAP_CENA_S = 8.0            # centros a < isso no MESMO arquivo = "cena burra" (1 cluster)


def _reprovado(c, blur_min):
    """Veto ELIMINATORIO (foco/estatico): candidato tecnicamente ruim que nao
    deve entrar nem no ouro nem na duvida. Permissivo se o campo faltar (cache
    antigo sem as features da Onda 1.1 / sem visao)."""
    if c.get("blur_p10") is not None and c["blur_p10"] < blur_min:
        return True
    if c.get("fracao_estatica") is not None and c["fracao_estatica"] >= 0.5:
        return True
    if c.get("foco") == "cacando":      # Onda 2.3: visao v2 viu a lente cacando foco
        return True
    return False


def selecionar(cand, cache, orc_ouro_s, orc_duv_s, grupos=None, cap_grupo=2,
               cap_arquivo=3, cap_cena=2, blur_min=BLUR_MIN_PADRAO):
    """greedy por score, disjunto por fonte, orcamento travado, com:
      - GATES eliminatorios (foco/estatico) antes de qualquer pilha;
      - cap por GRUPO semantico (visao), por ARQUIVO e por CENA-BURRA (janelas
        com centro a < GAP_CENA_S no mesmo arquivo = 1 cluster deterministico).
    Quem perdeu SO por algum cap com score de nivel-ouro vira pilha VARIACAO
    (nota alta, sem orcamento proprio) — nao se mistura com a duvida real."""
    ordem = sorted(range(len(cand)), key=lambda i: -cand[i]["score"])
    ocup = defaultdict(list)
    usados_grupo = defaultdict(int)
    usados_arquivo = defaultdict(int)
    centros_arquivo = defaultdict(list)     # src -> [(centro, cluster_id)]
    usados_cena = defaultdict(int)          # (src, cluster_id) -> n
    ac = 0.0
    corte_ouro = None
    perdeu_por_cap = set()

    def cena_de(src, centro):
        """id de cluster deterministico: agrupa por proximidade de centro (<GAP)
        no mesmo arquivo. Reusa o cluster do vizinho mais proximo se couber."""
        for cen, cid in centros_arquivo[src]:
            if abs(cen - centro) < GAP_CENA_S:
                return cid
        cid = len(centros_arquivo[src])
        return cid

    for i in ordem:
        c = cand[i]
        seg = (c["in"], c["out"])
        d = c["out"] - c["in"]
        c["pilha"] = ""
        if _reprovado(c, blur_min):
            continue
        if any(_ov(seg, e) > 0.15 for e in ocup[c["src"]]):
            continue
        g = grupos.get((c["src"], round(c["in"], 1))) if grupos else None
        centro = (c["in"] + c["out"]) / 2.0
        cid = cena_de(c["src"], centro)
        if ac + d <= orc_ouro_s:
            if ((g is not None and usados_grupo[g] >= cap_grupo)
                    or usados_arquivo[c["src"]] >= cap_arquivo
                    or usados_cena[(c["src"], cid)] >= cap_cena):
                perdeu_por_cap.add(i)
                continue
            c["pilha"] = "ouro"
            ocup[c["src"]].append(seg)
            ac += d
            corte_ouro = c["score"]
            if g is not None:
                usados_grupo[g] += 1
            usados_arquivo[c["src"]] += 1
            centros_arquivo[c["src"]].append((centro, cid))
            usados_cena[(c["src"], cid)] += 1
    ex = 0.0
    for i in ordem:
        c = cand[i]
        if c["pilha"]:
            continue
        if _reprovado(c, blur_min):
            continue
        seg = (c["in"], c["out"])
        d = c["out"] - c["in"]
        if any(_ov(seg, e) > 0.15 for e in ocup[c["src"]]):
            continue
        if i in perdeu_por_cap and corte_ouro is not None and c["score"] >= corte_ouro:
            c["pilha"] = "variacao"          # nota de ouro, perdeu pro irmao do cap
            ocup[c["src"]].append(seg)
        elif ex + d <= orc_duv_s:
            c["pilha"] = "duvida"
            ocup[c["src"]].append(seg)
            ex += d
    return [c for c in cand if c.get("pilha")]


def complemento_lixo(escolhidos, cache, janelas_por_fonte=None):
    """regioes NAO selecionadas de cada fonte como blocos contiguos (nada apagado)."""
    lixo = []
    por = defaultdict(list)
    for c in escolhidos:
        por[c["src"]].append((c["in"], c["out"]))
    for s in sorted(cache):
        pts = sorted(por.get(s, []))
        for ini, fim in (janelas_por_fonte or {}).get(s, [(0.0, cache[s]["dur"])]):
            t = ini
            for a, b in pts:
                a, b = max(a, ini), min(b, fim)
                if b <= a:
                    continue
                if a - t > 0.5:
                    lixo.append({"src": s, "in": round(t, 3), "out": round(a, 3)})
                t = max(t, b)
            if fim - t > 0.5:
                lixo.append({"src": s, "in": round(t, 3), "out": round(fim, 3)})
    return lixo


def carregar_grupos(tags_dir, manifest_path):
    """etiquetas semanticas -> grupo = mesmo local+sujeito-chave em janela de arquivos."""
    if not (tags_dir and os.path.isdir(tags_dir) and os.path.exists(manifest_path)):
        return None, {}
    man = json.load(open(manifest_path))
    tags = {}
    for t in man:
        p = os.path.join(tags_dir, f"{t['id']}.json")
        if os.path.exists(p):
            try:
                tags[(t["src"], round(t["in"], 1))] = json.load(
                    open(p, encoding="utf-8", errors="replace"))
            except (json.JSONDecodeError, UnicodeDecodeError):
                continue      # etiqueta corrompida (encoding) -> take fica sem grupo
    # Onda 2.3: grupo = cena_uid (chave primaria `cena` da visao v2; fallback
    # local+tema+sujeito pra tags antigas) — logica unica em visao/cena_uid.py
    pseudo = [{"src": s, "in": tin, "cena": tg.get("cena"), "local": tg.get("local"),
               "tema": tg.get("tema"), "sujeito": tg.get("sujeito")}
              for (s, tin), tg in tags.items()]
    grupos = atribuir_cena_uid(pseudo)
    return grupos, tags


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--saida", required=True)
    ap.add_argument("--orc-ouro", type=float, default=12.5)
    ap.add_argument("--orc-duvida", type=float, default=6.0)
    ap.add_argument("--originais", default=ORIGINAIS)
    ap.add_argument("--tags", default=None)
    ap.add_argument("--manifest-takes", default=None)
    args = ap.parse_args()

    cache, vis, mod = carregar()
    fs_dir = os.path.join(CAL, "flow_series")
    print("pontuando pool...")
    cand = pontuar(cache, vis, mod, fs_dir)
    grupos, tags = carregar_grupos(args.tags, args.manifest_takes or "")
    # mapa de grupo por candidato: herda do take de tag mais proximo da mesma fonte
    gmap = {}
    if grupos:
        por_fonte = defaultdict(list)
        for (s, tin), g in grupos.items():
            por_fonte[s].append((tin, g))
        for c in cand:
            centro = (c["in"] + c["out"]) / 2
            opts = por_fonte.get(c["src"])
            if opts:
                tin_prox = min(opts, key=lambda x: abs(x[0] - centro))
                gmap[(c["src"], round(c["in"], 1))] = tin_prox[1]
                # veto semantico (Onda 2.3): herda o `foco` da tag mais proxima
                tg = tags.get((c["src"], round(tin_prox[0], 1)))
                if tg and tg.get("foco"):
                    c["foco"] = tg["foco"]
    escolhidos = selecionar(cand, cache, args.orc_ouro * 60, args.orc_duvida * 60,
                            grupos=gmap if grupos else None)
    lixo = complemento_lixo(escolhidos, cache)

    # cache de series flow por fonte (pra o bloco `mov` do manifest v4)
    _series = {}

    def _serie(src):
        if src not in _series:
            p = os.path.join(fs_dir, f"{src}.json")
            _series[src] = json.load(open(p)) if os.path.exists(p) else None
        return _series[src]

    def _campos_visao(tg):
        tg = tg or {}
        return {"local": tg.get("local"), "sujeito": tg.get("sujeito"),
                "framing": tg.get("framing"), "balde": tg.get("balde"),
                "movimento_motivado": tg.get("movimento_motivado"),
                "peak_frac": tg.get("peak_frac"), "tema": tg.get("tema"), "gente": tg.get("gente"),
                "cena": tg.get("cena"), "foco": tg.get("foco"), "camera": tg.get("camera"),
                "subtipo": tg.get("subtipo")}

    def _mov(src, tin, tout):
        serie = _serie(src)
        if serie is None:
            return None, None, None, None
        mov, feats = take_meta.mov_de_serie(serie, tin, tout, cache[src]["dur"])
        mtype, mconf = take_meta.motion_do_coalescer(cache[src].get("coalescer_mov"), tin, tout)
        return mov, feats, mtype, mconf

    pilhas = {k: [] for k in ORDEM_TRACKS}
    takes_man = []
    for c in escolhidos:
        g = gmap.get((c["src"], round(c["in"], 1))) if gmap else None
        tg = None
        if grupos:
            tg = tags.get(min(((s, t) for (s, t) in tags if s == c["src"]),
                              key=lambda k: abs(k[1] - c["in"]), default=(None, None)))
        suj = sujeito_ascii(tg["sujeito"] if tg else "")
        nome = c["src"] + (f"_{suj}" if suj else "")          # <fonte>_<assunto>
        pilhas[c["pilha"]].append({"orig": os.path.join(args.originais, f"{c['src']}.MOV"),
                                   "in": c["in"], "out": c["out"], "nome": nome})
        mov, feats, mtype, mconf = _mov(c["src"], c["in"], c["out"])
        rec = {"src": c["src"], "in": c["in"], "out": c["out"],
               "score": c["score"], "pilha": c["pilha"], "grupo": g}
        rec.update(_campos_visao(tg))
        rec.update({"mov": mov, "mov_tags": take_meta.derivar_mov_tags(feats, mtype),
                    "motion_type": mtype, "motion_conf": mconf,
                    "proxy": None, "sprite": None})
        takes_man.append(rec)
    atribuir_cena_uid(takes_man)             # Onda 2.3: identidade de cena no manifest
    lixo_man = []
    for l in lixo:
        pilhas["lixo"].append({"orig": os.path.join(args.originais, f"{l['src']}.MOV"),
                               "in": l["in"], "out": l["out"]})
        mov, feats, mtype, mconf = _mov(l["src"], l["in"], l["out"])
        lixo_man.append({"src": l["src"], "in": l["in"], "out": l["out"],
                         "motivo": take_meta.motivo_lixo(feats),
                         "mov": mov, "mov_tags": take_meta.derivar_mov_tags(feats, mtype),
                         "motion_type": mtype, "motion_conf": mconf,
                         "proxy": None, "sprite": None,
                         **_campos_visao(None)})

    origs = sorted({i["orig"] for p in pilhas.values() for i in p})
    print(" ".join(f"{k}={len(pilhas[k])}({sum(i['out']-i['in'] for i in pilhas[k])/60:.1f}m)"
                   for k in ORDEM_TRACKS) + " | sondando resolucoes...")
    orientacoes = _orientacoes(origs)
    resolucoes = _resolucoes(origs, orientacoes=orientacoes)
    xml = gerar_xml(pilhas, resolucoes, orientacoes=orientacoes)
    with open(args.saida, "w", encoding="utf-8") as f:
        f.write(xml)
    mpath = os.path.splitext(args.saida)[0] + "_manifest.json"
    manifest = {"sequencia": dict(SEQ), "originais_dir": args.originais,
                "proxies": {}, "resolucoes": resolucoes,
                "orientacoes": orientacoes, "takes": takes_man,
                "lixo": lixo_man}
    json.dump(manifest, open(mpath, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"ok: {args.saida}\nmanifest: {mpath}")


if __name__ == "__main__":
    main()
