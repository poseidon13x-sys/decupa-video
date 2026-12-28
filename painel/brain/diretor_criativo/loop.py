# -*- coding: utf-8 -*-
"""M4 — Loop GAN-style: gera N partituras -> avalia -> top-3 (A/B/C) DIVERGENTES.

O gerador (partitura) e o avaliador (avaliar) são MÓDULOS SEPARADOS — nunca o mesmo
código se auto-aprova (agente avaliando o próprio trabalho é otimista patológico).
Aqui só se orquestra: N seeds -> N partituras -> régua -> as 3 melhores APROVADAS
viram as variantes A/B/C que o editor escolhe VENDO (padrão FESTAS_OPCAO_A/B/C).

RESSALVA DO EDITOR — VARIEDADE É REQUISITO (declarado 10/jul, verbatim "ele precisa
editar de varias formas, nao entregar 1 formato padrao ... é importante ter estilos
diferentes de video, com edições diferentes, brincadeiras diferentes, pra variar o
resultado"): as A/B/C não podem sair quase iguais. Mede-se a DISTÂNCIA entre partituras
(distribuição de movimentos por seção + sequência de tratamentos de drop + assinatura de
durações) e exige-se distância mínima calibrável (`estrutura.diversidade_min`, fonte em
FONTE_DIVERSIDADE). Se as N seeds convergirem, RE-AMOSTRA com seeds novas até um teto
(`estrutura.diversidade_max_rodadas`) e, se ainda assim convergir, AVISA em língua leiga
(`aviso_diversidade`) em vez de fingir variedade que não existe.

Uso típico (programático):
    res = gerar_variantes(receita, musica, takes, n=20, ousadia=0.6)
    res["variantes"]  # [{"rotulo":"A","nota":..,"plano":..,"avaliacao":..}, ...]
"""
from __future__ import annotations

from typing import Any

from . import avaliar as _avaliar
from . import esquema, gramatica, partitura
from .gramatica import Take

_ROTULOS = ["A", "B", "C"]

# Fonte da regra de variedade (carimbo de procedência — nunca some do output).
FONTE_DIVERSIDADE = "declarado pelo editor 10/jul (variar o resultado)"
# Defaults CALIBRÁVEIS da casa (não hardcode de estilo; exigência de variedade da régua).
# distância 0..1; default conservador pra pedir divergência real sem re-amostrar à toa.
_DIVERSIDADE_MIN_PADRAO = 0.06
_DIVERSIDADE_RODADAS_PADRAO = 3
# bins de duração (segundos) da assinatura — resolução fixa, log-ish, do sub-frame ao herói.
_DUR_BINS = [0.1, 0.2, 0.35, 0.6, 1.0, 1.6, 2.5]


# --------------------------- métrica de distância entre partituras ---------------------------
def _assinatura(plano: dict[str, Any]) -> dict[str, Any]:
    """Assinatura de uma partitura pra medir DISTÂNCIA (anti-fôrma): (1) distribuição de
    movimentos POR SEÇÃO, (2) sequência de TRATAMENTOS de drop, (3) histograma de DURAÇÕES.
    Pura e determinística."""
    ev = plano.get("eventos", [])
    por_secao: dict[str, dict[str, int]] = {}
    for e in ev:
        s = e.get("secao", "?")
        m = e.get("movimento", "?")
        por_secao.setdefault(s, {})
        por_secao[s][m] = por_secao[s].get(m, 0) + 1
    mov_frac: dict[str, dict[str, float]] = {}
    for s, cont in por_secao.items():
        tot = sum(cont.values()) or 1
        mov_frac[s] = {m: c / tot for m, c in cont.items()}

    drops = (plano.get("meta", {}) or {}).get("drops", []) or []
    trat_seq = tuple((d.get("tratamento") or "-") for d in drops)

    durs = [float(e.get("dur_timeline_s", 0.0)) for e in ev]
    hist = [0] * (len(_DUR_BINS) + 1)
    for x in durs:
        col = 0
        while col < len(_DUR_BINS) and x > _DUR_BINS[col]:
            col += 1
        hist[col] += 1
    tot = sum(hist) or 1
    dur_hist = [h / tot for h in hist]
    return {"mov": mov_frac, "trat": trat_seq, "dur": dur_hist}


def _tv(a: dict[str, float], b: dict[str, float]) -> float:
    """Distância de variação total entre 2 distribuições (chave->frac). 0..1."""
    chaves = set(a) | set(b)
    return 0.5 * sum(abs(a.get(k, 0.0) - b.get(k, 0.0)) for k in chaves)


def distancia_partituras(pa: dict[str, Any], pb: dict[str, Any]) -> float:
    """Distância 0..1 entre DUAS partituras: média dos eixos DISPONÍVEIS (sem peso mágico) —
    (1) movimentos por seção (TV média sobre a união de seções), (2) tratamentos de drop
    (Hamming normalizado; só conta quando há drops), (3) durações (TV entre histogramas).
    Quanto MAIOR, mais 'estilos/edições diferentes' — o oposto de entregar 1 formato padrão."""
    sa, sb = _assinatura(pa), _assinatura(pb)
    secoes = set(sa["mov"]) | set(sb["mov"])
    d_mov = (sum(_tv(sa["mov"].get(s, {}), sb["mov"].get(s, {})) for s in secoes)
             / len(secoes)) if secoes else 0.0
    d_dur = 0.5 * sum(abs(x - y) for x, y in zip(sa["dur"], sb["dur"]))
    eixos = [d_mov, d_dur]
    ta, tb = sa["trat"], sb["trat"]
    L = max(len(ta), len(tb))
    if L:                                          # tratamentos só entram com drops
        dif = sum(1 for k in range(L)
                  if (ta[k] if k < len(ta) else None) != (tb[k] if k < len(tb) else None))
        eixos.append(dif / L)
    return sum(eixos) / len(eixos)


def _selecionar_diversas(pool: list[dict[str, Any]], top: int,
                         div_min: float) -> list[dict[str, Any]]:
    """Guloso a partir da MELHOR nota: entra quem estiver a distância >= div_min de TODAS as
    já escolhidas. `pool` já vem ordenado por nota desc. Preserva 'A é a melhor'."""
    escolhidas: list[dict[str, Any]] = []
    for cand in pool:
        if len(escolhidas) >= top:
            break
        if all(distancia_partituras(cand["plano"], e["plano"]) >= div_min
               for e in escolhidas):
            escolhidas.append(cand)
    return escolhidas


def _pares_distancias(escolhidas: list[dict[str, Any]]) -> list[float]:
    dists: list[float] = []
    for a in range(len(escolhidas)):
        for b in range(a + 1, len(escolhidas)):
            dists.append(round(distancia_partituras(escolhidas[a]["plano"],
                                                    escolhidas[b]["plano"]), 3))
    return dists


def _ler_diversidade(receita: dict[str, Any], override_min: float | None,
                     override_rodadas: int | None) -> dict[str, Any]:
    """Exigência de variedade: `estrutura.diversidade_min` + `estrutura.diversidade_max_rodadas`
    (calibráveis, com defaults da casa). Params explícitos VENCEM a receita."""
    est = receita.get("estrutura") or {}
    dmin = (override_min if override_min is not None
            else float(esquema.ler(est, "diversidade_min", _DIVERSIDADE_MIN_PADRAO)))
    rod = (override_rodadas if override_rodadas is not None
           else int(esquema.ler(est, "diversidade_max_rodadas", _DIVERSIDADE_RODADAS_PADRAO)))
    return {"min": max(0.0, dmin), "max_rodadas": max(0, rod)}


def gerar_variantes(receita: dict[str, Any], musica: dict[str, Any],
                    takes: list[Take], *, n: int = 20, seed_base: int = 0,
                    ousadia: float = 0.5, limiares: dict[str, Any] | None = None,
                    config: dict[str, Any] | None = None,
                    aceitar_optical_flow: bool = False,
                    cronologico: bool | None = None,
                    top: int = 3,
                    diversidade_min: float | None = None,
                    diversidade_max_rodadas: int | None = None) -> dict[str, Any]:
    """Gera `n` partituras (seeds distintas), avalia todas e devolve as `top` melhores QUE
    DIVERGEM ENTRE SI (Regra 2, 10/jul) como variantes rotuladas A/B/C + estatística do lote.
    Determinístico por seed_base. `cronologico` (default None -> lê da receita) liga o modo
    cronológico em todas.

    VARIEDADE: escolhe as `top` mais bem avaliadas cuja distância par-a-par >= `diversidade_min`
    (calibrável). Se as seeds convergirem, RE-AMOSTRA com seeds novas até `diversidade_max_rodadas`;
    se ainda convergir, preenche com as melhores restantes e AVISA honesto (`aviso_diversidade`)."""
    limiares = limiares or gramatica.limiares_padrao()
    cfg = config or _avaliar.config_padrao()
    div = _ler_diversidade(receita, diversidade_min, diversidade_max_rodadas)
    div_min, max_rodadas = div["min"], div["max_rodadas"]

    mapa_takes = {t.id: t for t in takes}
    avaliadas: list[dict[str, Any]] = []

    def _gera_lote(base: int, k: int) -> None:
        for i in range(k):
            seed = base + i
            plano = partitura.gerar_partitura(
                receita, musica, takes, seed=seed, limiares=limiares, ousadia=ousadia,
                aceitar_optical_flow=aceitar_optical_flow, cronologico=cronologico)
            av = _avaliar.avaliar(plano, receita, config=cfg, takes=mapa_takes)
            avaliadas.append({"seed": seed, "nota": av["nota"], "aprovado": av["aprovado"],
                              "plano": plano, "avaliacao": av})

    _gera_lote(seed_base, n)

    # seleção com DIVERSIDADE + re-amostragem até o teto (Regra 2, 10/jul)
    rodadas = 0
    while True:
        avaliadas.sort(key=lambda x: x["nota"], reverse=True)
        aprovadas = [a for a in avaliadas if a["aprovado"]]
        pool = aprovadas or avaliadas
        escolhidas = _selecionar_diversas(pool, top, div_min)
        if len(escolhidas) >= min(top, len(pool)) or rodadas >= max_rodadas:
            break
        rodadas += 1
        _gera_lote(seed_base + len(avaliadas), n)     # seeds novas, nunca repetidas

    n_diversas = len(escolhidas)
    convergiu = n_diversas < min(top, len(pool))
    # no teto, ainda entrega A/B/C: preenche com as melhores restantes (honesto no aviso)
    if len(escolhidas) < top:
        ja = {id(e) for e in escolhidas}
        for cand in pool:
            if len(escolhidas) >= top:
                break
            if id(cand) not in ja:
                escolhidas.append(cand)
                ja.add(id(cand))
    escolhidas.sort(key=lambda x: x["nota"], reverse=True)   # 'A é a melhor' sempre

    aviso = None
    if convergiu:
        aviso = (
            f"Só consegui {n_diversas} montagem(ns) realmente diferente(s) em "
            f"{len(avaliadas)} tentativas — as demais convergiram pro mesmo formato "
            f"(variedade mínima exigida {div_min:.2f}). Entreguei as melhores mesmo "
            f"assim; pra variar mais, traga mais material ou afrouxe a exigência "
            f"(estrutura.diversidade_min).")

    variantes = []
    for rot, a in zip(_ROTULOS, escolhidas):
        variantes.append({"rotulo": rot, "seed": a["seed"], "nota": a["nota"],
                          "aprovado": a["aprovado"], "plano": a["plano"],
                          "avaliacao": a["avaliacao"]})

    notas = [a["nota"] for a in avaliadas]
    n_aprovadas = sum(1 for a in avaliadas if a["aprovado"])
    total = len(avaliadas)
    return {
        "n_geradas": total,
        "n_aprovadas": n_aprovadas,
        "taxa_aprovacao": round(n_aprovadas / total, 3) if total else 0.0,
        "nota_min": min(notas) if notas else 0.0,
        "nota_max": max(notas) if notas else 0.0,
        "nota_media": round(sum(notas) / len(notas), 1) if notas else 0.0,
        "variantes": variantes,
        "diversidade": {"min": div_min, "distancias": _pares_distancias(escolhidas),
                        "convergiu": convergiu, "rodadas": rodadas,
                        "fonte": FONTE_DIVERSIDADE},
        "aviso_diversidade": aviso,
        "todas": [{"seed": a["seed"], "nota": a["nota"], "aprovado": a["aprovado"]}
                  for a in avaliadas],
    }
