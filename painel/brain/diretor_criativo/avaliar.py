# -*- coding: utf-8 -*-
"""M4 — Avaliador de partitura (a RÉGUA anti-monotonia).

Nota 0-100 + críticas ESPECÍFICAS em pt-BR leigo. Métricas calibradas PELO styledna
da receita (nunca hardcode de estilo): coeficiente de variação mínimo, repetição
máxima, presença de movimentos por seção, banda de síncope, % de corte no pico.

Princípio GAN: o avaliador é SEPARADO do gerador. O gerador não se auto-aprova — quem
aprova é esta régua. O TESTE-ÂNCORA é o motor ATUAL (grade fixa, tudo no grid): tem
que REPROVAR aqui (<50); as partituras do M3 passam (>=70) na maioria.

`config` é um bloco calibrável (fonte/calibravel) — os PESOS e as frações de exigência
moram ali, não no código.
"""
from __future__ import annotations

from statistics import mean, pstdev
from typing import Any

from . import esquema
from .gramatica import Take


def config_padrao() -> dict[str, Any]:
    """Pesos e frações de exigência da régua. Calibrável (não é número de ESTILO
    medido; é o quão exigente a régua é). Some 1.0 nos pesos com pico; sem pico
    (sem takes), renormaliza os demais."""
    return {
        "fonte": "default calibrável (não medido) — exigência da régua; ajuste no painel",
        "calibravel": True,
        "limiar_aprovacao": 70.0,
        "pesos": {"variacao": 0.25, "repeticao": 0.20, "movimentos": 0.20,
                  "sincope": 0.25, "pico": 0.10},
        # CV mínimo aceitável = clamp(receita.cv, [lo,hi]) * fracao
        "cv_fracao": 0.6, "cv_clamp": [0.30, 0.90],
        # folga em cima do run_max da assinatura antes de penalizar
        "run_folga": 1,
        # tolerância da fração fora-do-grid vs alvo da assinatura
        "sincope_tol": 0.20,
        # corte no pico: peak deve cair nos últimos `pico_zona` da fatia
        "pico_zona": 0.4, "pico_alvo_frac": 0.5,
        # exigir hero no drop se a assinatura põe >= este frac de heroes no drop
        "hero_drop_exige_frac": 0.25,
        "min_movimentos_distintos": 3,
        # MULTI-DROP (só entra quando há 2+ drops): peso e tolerância do snap exato.
        # Mede: todo drop tem solução cravada? snap exato em todos? drops vizinhos com
        # tratamento DISTINTO (contraste)? Zero impacto no caso single-drop (não medido).
        "peso_drops": 0.15, "gap_snap_s": 0.02,
        # CRONOLOGIA (só entra com o toggle cronológico ligado + takes disponíveis):
        # pune corte que "volta no tempo" SEM aviso de quebra.
        "peso_cronologia": 0.15,
    }


def _clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def _run_max_similar(durs: list[float], tol: float) -> int:
    if len(durs) < 2:
        return 1 if durs else 0
    run = run_max = 1
    for a, b in zip(durs, durs[1:]):
        m = (a + b) / 2.0
        if m > 0 and abs(a - b) / m <= tol:
            run += 1
            run_max = max(run_max, run)
        else:
            run = 1
    return run_max


def avaliar(plano: dict[str, Any], receita: dict[str, Any], *,
            config: dict[str, Any] | None = None,
            takes: dict[str, Take] | None = None) -> dict[str, Any]:
    """Avalia uma partitura contra a receita. Retorna {nota, aprovado, criticas,
    metricas, pesos}. `takes` (id->Take) é opcional: com ele a métrica '% corte no
    pico' entra; sem ele, o peso é redistribuído."""
    cfg = config or config_padrao()
    ev = plano.get("eventos", [])
    durs = [float(e.get("dur_timeline_s", 0.0)) for e in ev]
    criticas: list[str] = []
    metr: dict[str, Any] = {}

    d = receita.get("duracoes", {})
    rep = receita.get("repeticao", {})
    mt = receita.get("microtiming", {})
    heroes = receita.get("heroes", {})
    tol = esquema.ler(rep, "tolerancia_frac", 0.15)

    # ---------- 1) variação (CV) ----------
    cv = (pstdev(durs) / mean(durs)) if len(durs) > 1 and mean(durs) > 0 else 0.0
    cv_ref = esquema.ler(d, "cv", 0.5)
    lo, hi = cfg["cv_clamp"]
    cv_alvo = _clamp(cv_ref, lo, hi) * cfg["cv_fracao"]
    s_cv = _clamp(cv / cv_alvo, 0.0, 1.0) if cv_alvo > 0 else 1.0
    metr["cv"] = round(cv, 3)
    metr["cv_alvo"] = round(cv_alvo, 3)
    if s_cv < 0.75:
        criticas.append(
            f"Durações repetitivas demais: variação {cv:.2f} (a sua assinatura pede "
            f"pelo menos {cv_alvo:.2f}). Fica 'quadrado' — misture cortes bem curtos "
            f"e planos longos.")

    # ---------- 2) repetição (run máxima) ----------
    run = _run_max_similar(durs, tol)
    run_ref = int(esquema.ler(rep, "run_max", 2)) + int(cfg["run_folga"])
    s_run = 1.0 if run <= run_ref else _clamp(run_ref / run, 0.0, 1.0)
    metr["run_max"] = run
    metr["run_max_alvo"] = run_ref
    if run > run_ref:
        criticas.append(
            f"Você repetiu a mesma duração {run} cortes seguidos — o seu limite é "
            f"{run_ref}. Quebre a sequência com um plano de duração diferente.")

    # ---------- 3) movimentos por seção ----------
    movs = [e.get("movimento") for e in ev]
    distintos = set(movs)
    n_distintos = len(distintos)
    s_mov = _clamp(n_distintos / cfg["min_movimentos_distintos"], 0.0, 1.0)
    metr["movimentos"] = {k: movs.count(k) for k in sorted(distintos)}
    if n_distintos < cfg["min_movimentos_distintos"]:
        criticas.append(
            f"Repertório pobre: só {n_distintos} tipo(s) de movimento "
            f"({', '.join(sorted(distintos))}). Falta rajada/herói/respiro — "
            f"o motor está cortando de um jeito só.")
    # hero no drop exigido?
    frac_drop_ref = esquema.ler(heroes, "frac_no_drop", 0.0)
    tem_drop = any(e.get("secao") == "drop" for e in ev)
    if tem_drop and frac_drop_ref >= cfg["hero_drop_exige_frac"]:
        hero_no_drop = any(e.get("secao") == "drop" and e.get("movimento") == "hero"
                           for e in ev)
        if not hero_no_drop:
            s_mov *= 0.6
            criticas.append(
                "O drop (auge da música) passou sem nenhum plano-herói segurado — "
                "a sua assinatura segura um take forte no drop.")

    # ---------- 4) síncope (fora do grid) ----------
    fora = 0
    for e in ev:
        mo = e.get("motivo_leigo", "")
        if "ANTES da batida" in mo or "DEPOIS da batida" in mo:
            fora += 1
    frac_fora = fora / len(ev) if ev else 0.0
    # Alvo de "fora do grid": com o bloco 'ancoragem' medido na receita, o alvo é a
    # fração fora-do-grid ENTRE os cortes com âncora nomeável (beat/harmônico/rápido).
    # O 'vácuo' medido fica de fora de propósito: pela regra declarada (09/jul), corte
    # fora do grid NUNCA é offset aleatório — o gerador é fail-closed e não reproduz
    # vácuo por design; cobrar vácuo da partitura seria cobrar violação da regra.
    # Sem o bloco 'ancoragem', cai no alvo antigo (1 - microtiming.frac_no_grid).
    anc = receita.get("ancoragem") or {}
    fb = esquema.ler(anc, "frac_beat", None)
    fh = esquema.ler(anc, "frac_harmonico", None)
    if fb is not None and fh is not None:
        fr = esquema.ler(anc, "frac_rapido", 0.0) or 0.0
        denom = (fb or 0.0) + (fh or 0.0) + fr
        alvo_fora = ((fh or 0.0) + fr) / denom if denom > 0 else 0.0
    else:
        alvo_fora = 1.0 - esquema.ler(mt, "frac_no_grid", 0.3)
    dist = abs(frac_fora - alvo_fora)
    s_sinc = _clamp(1.0 - dist / max(1e-6, cfg["sincope_tol"] + alvo_fora), 0.0, 1.0)
    metr["frac_fora_grid"] = round(frac_fora, 3)
    metr["frac_fora_grid_alvo"] = round(alvo_fora, 3)
    if frac_fora < alvo_fora - cfg["sincope_tol"]:
        criticas.append(
            f"Mecânico demais: {round(frac_fora*100)}% dos cortes caem na batida cheia; "
            f"a sua assinatura sai do grid ~{round(alvo_fora*100)}% das vezes (síncope: "
            f"antecipa pra criar tensão, atrasa pra criar peso).")

    # ---------- 5) corte no pico (opcional, precisa dos takes) ----------
    usa_pico = takes is not None
    s_pico = None
    if usa_pico:
        no_pico = 0
        contados = 0
        for e in ev:
            tk = takes.get(e.get("take_id"))
            if tk is None or tk.peak_frac is None:
                continue
            contados += 1
            ins, outs = float(e["in_s"]), float(e["out_s"])
            pico = tk.pico_s()
            L = outs - ins
            if L > 0 and ins <= pico <= outs and (pico - ins) / L >= (1.0 - cfg["pico_zona"]):
                no_pico += 1
        if contados:
            frac_pico = no_pico / contados
            s_pico = _clamp(frac_pico / max(1e-6, cfg["pico_alvo_frac"]), 0.0, 1.0)
            metr["frac_corte_no_pico"] = round(frac_pico, 3)
            if frac_pico < cfg["pico_alvo_frac"]:
                criticas.append(
                    f"{round((1-frac_pico)*100)}% dos cortes pegam o meio do take, não o "
                    f"pico do gesto — o corte perde o impacto (regra: cortar no pico).")
        else:
            usa_pico = False

    # ---------- 6) MULTI-DROP (só com 2+ drops): solução em todos, snap exato, contraste ----------
    meta = plano.get("meta", {})
    n_drops = int(meta.get("n_drops", 0) or 0)
    drop_ev = [e for e in ev if e.get("ancora") == "drop"]
    s_drops = None
    if n_drops >= 2:
        drops_meta = meta.get("drops", []) or []
        alvos = [round(float(d["t"]), 3) for d in drops_meta if d.get("t") is not None]
        cobertura = len(drop_ev) / n_drops if n_drops else 0.0
        tol_snap = cfg.get("gap_snap_s", 0.02)
        exatos = sum(1 for e in drop_ev
                     if any(abs(e["t_timeline_s"] - a) <= tol_snap for a in alvos))
        snap_ok = exatos / len(drop_ev) if drop_ev else 0.0
        trats = [e.get("tratamento")
                 for e in sorted(drop_ev, key=lambda e: e.get("drop_idx", 0))]
        gemeos = sum(1 for a, b in zip(trats, trats[1:]) if a is not None and a == b)
        contraste_ok = 1.0 - gemeos / max(1, len(trats) - 1)
        s_drops = _clamp(0.34 * cobertura + 0.33 * snap_ok + 0.33 * contraste_ok, 0.0, 1.0)
        metr["drops_cobertura"] = round(cobertura, 3)
        metr["drops_snap_exato"] = round(snap_ok, 3)
        metr["drops_contraste"] = round(contraste_ok, 3)
        if cobertura < 1.0:
            criticas.append(
                f"Faltou plano cravado em {n_drops - len(drop_ev)} drop(s): todo drop tem "
                "que receber a sua solução (nenhum drop passa em branco).")
        if snap_ok < 1.0:
            criticas.append(
                "Algum drop não caiu EXATO na batida do drop — a sua regra é cravar o corte "
                "do drop no grid, nunca em síncope (vale pra TODOS os drops).")
        if gemeos > 0:
            criticas.append(
                f"{gemeos} par(es) de drops vizinhos com o MESMO tratamento — drops seguidos "
                "têm que ser tratados de forma diferente (contraste deliberado).")

    # ---------- 7) CRONOLOGIA (só com toggle ligado + takes): ordem do evento respeitada ----
    s_cro = None
    if meta.get("cronologico") and takes is not None:
        seq = []
        for e in ev:
            if e.get("quebra_cronologia"):
                continue                      # quebra AVISADA (gap gritante) não é violação
            tk = takes.get(e.get("take_id"))
            if tk is not None and tk.timestamp_gravacao is not None:
                seq.append(tk.timestamp_gravacao)
        viol = sum(1 for a, b in zip(seq, seq[1:]) if b < a - 1e-6)
        s_cro = (_clamp(1.0 - viol / max(1, len(seq) - 1), 0.0, 1.0)
                 if len(seq) > 1 else 1.0)
        metr["cronologia_violacoes"] = viol
        if viol > 0:
            criticas.append(
                f"Modo cronológico ligado, mas {viol} corte(s) voltam no tempo SEM aviso — "
                "o vídeo tem que seguir a ordem do evento (ou avisar a quebra explicitamente).")

    # ---------- nota ponderada ----------
    pesos = dict(cfg["pesos"])
    subs = {"variacao": s_cv, "repeticao": s_run, "movimentos": s_mov, "sincope": s_sinc}
    if usa_pico and s_pico is not None:
        subs["pico"] = s_pico
    else:
        pesos.pop("pico", None)
    if s_drops is not None:
        subs["drops"] = s_drops
        pesos["drops"] = cfg.get("peso_drops", 0.15)
    if s_cro is not None:
        subs["cronologia"] = s_cro
        pesos["cronologia"] = cfg.get("peso_cronologia", 0.15)
    total_peso = sum(pesos[k] for k in subs)
    nota = 100.0 * sum(subs[k] * pesos[k] for k in subs) / total_peso if total_peso else 0.0
    nota = round(nota, 1)
    aprovado = nota >= cfg["limiar_aprovacao"]
    if aprovado and not criticas:
        criticas.append("Montagem viva: variação, repertório, síncope e pico dentro da "
                        "sua assinatura. Pronta pra virar variante.")

    return {
        "nota": nota,
        "aprovado": aprovado,
        "limiar_aprovacao": cfg["limiar_aprovacao"],
        "criticas": criticas,
        "metricas": metr,
        "subscores": {k: round(v, 3) for k, v in subs.items()},
        "pesos": {k: pesos[k] for k in subs},
    }
