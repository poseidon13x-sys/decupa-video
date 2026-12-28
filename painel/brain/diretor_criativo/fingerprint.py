# -*- coding: utf-8 -*-
"""M1 — Fingerprint engine: a assinatura MEDIDA dos vídeos prontos.

Pipeline por vídeo final (.mp4):
  1. shot-boundary: PySceneDetect ContentDetector (threshold ~27, referência do
     projeto). min_scene_len em NÍVEL DE FRAME (1 frame) — a rajada do editor é
     "takes com no máximo 3 frames" (declarado 09/jul), então a detecção não pode
     engolir cena de 2-3 frames. Cache por vídeo em saida/cache/ (o nome do cache
     carrega os parâmetros de detecção — mudou parâmetro, cache antigo invalida).
  2. áudio do próprio mp4 -> analisar_trilha.py (BPM/beats/seções/drop/fills). O
     analisador é IMPORTADO por caminho (não modifica o repo, não depende de config
     de pacote). BPM é auto (best-effort): sem editor pra travar, os números em BEAT
     carregam essa incerteza (documentado no relatório).
  2b. onsets por CAMADA musical (onsets_musicais, HPSS): cada corte é classificado
     como ancorado no BEAT, num onset HARMÔNICO (acorde/lead/brass — regra declarada
     do editor 09/jul), num onset RÁPIDO (hats/arps) ou no VÁCUO.
  3. métricas do fingerprint (durações, repetição, bursts, heroes, arco, micro-timing,
     respiros, ancoragem, offset do corte no drop). Slow-mo/ramp = STUB v2.

Agrega por TIPO (grupos do gabarito-montagem.md) -> styledna_assinatura_<tipo>.json.

Nenhum número de ESTILO é hardcoded: as saídas VIRAM o styledna. Os poucos parâmetros
de DETECÇÃO (threshold, limiares de burst/hero) têm defaults documentados e são
carimbados na saída como calibráveis. EXCEÇÃO deliberada: BURST_MAX_FRAMES é regra
DECLARADA pelo editor (não medida, não calibrável) e vai pro styledna como tal.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

import numpy as np

try:
    from brain.util.ffmpeg import resolver_ffprobe
except ImportError:                  # rodando com brain/ como raiz do sys.path
    try:
        from util.ffmpeg import resolver_ffprobe
    except ImportError:              # carregado avulso: nome puro, como antes
        def resolver_ffprobe():
            return "ffprobe"

from . import esquema, onsets_musicais

# --- Parâmetros de DETECÇÃO (não são "números de estilo"; são de medição) ---
# Documentados e calibráveis; viram metadado na saída, não regra de montagem.
THRESHOLD_CONTENT = 27.0     # referência do projeto p/ ContentDetector
MIN_CENA_FRAMES = 1          # frame-level: rajada declarada = takes de 2-3 FRAMES
TOL_SIMILAR = 0.15          # ±15% p/ "durações similares" (repetição/monotonia)
BURST_RUN_MIN = 3           # rajada = >= 3 micro-takes seguidos (calibrável)
HERO_DUR_REL = 2.0          # hero = dur > 2x mediana
RESPIRO_DUR_REL = 1.5       # respiro = plano longo (>1.5x mediana) pós-burst
GRID_MS = 40.0              # "no grid"/"ancorado" = |offset| <= 40 ms

# --- Regra DECLARADA pelo editor (09/jul, verbatim): "rajada é sempre takes com no
# maximo 3 frames de duracao" — número de ASSINATURA, não de detecção. calibravel:
# false no styledna. fps-aware: 3 frames no fps do PRÓPRIO vídeo.
BURST_MAX_FRAMES = 3
FONTE_RAJADA = ("declarado pelo editor 09/jul (verbatim: 'rajada é sempre takes com "
                "no maximo 3 frames de duracao')")
FONTE_DROP = ("declarado pelo editor 09/jul (verbatim: 'o drop eu sempre corto no "
              "grid, o take do drop sempre é cortado na batida exata do drop, nunca "
              "em sincope, é um padrao meu')")
FONTE_ANCORAGEM = ("declarado pelo editor 09/jul ('me referencio em elementos "
                   "melódicos como acordes, leads, brass graves'; evita elementos "
                   "rápidos, 'só em momentos mt curtos, antes de fim de compassos "
                   "longos')")


# ---------- import do analisar_trilha por caminho (isolado, não modifica o repo) ----------
def _carregar_analisar_trilha():
    p = Path(__file__).resolve().parent.parent / "editar" / "analisar_trilha.py"
    spec = importlib.util.spec_from_file_location("_vibe_analisar_trilha", str(p))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)  # type: ignore[union-attr]
    return mod


_AT = None


def _at():
    global _AT
    if _AT is None:
        _AT = _carregar_analisar_trilha()
    return _AT


# ---------- assinatura de arquivo p/ cache ----------
def _assinatura_arquivo(path: str) -> str:
    st = os.stat(path)
    h = hashlib.sha1(f"{os.path.basename(path)}|{st.st_size}|{int(st.st_mtime)}".encode())
    return h.hexdigest()[:16]


def _nome_base(path: str) -> str:
    b = os.path.basename(path)
    return os.path.splitext(b)[0]


# ---------- 1) shot-detection ----------
def detectar_cortes(video: str, threshold: float = THRESHOLD_CONTENT,
                    min_cena_frames: int = MIN_CENA_FRAMES) -> dict[str, Any]:
    """Detecta cortes (fronteiras de cena) com PySceneDetect ContentDetector.
    min_scene_len direto em FRAMES (nível de frame por padrão): a rajada declarada
    do editor é take de 2-3 frames — min_scene_len de 0.1s engolia cena de 2 frames
    a 30fps. Retorna {cortes:[t...], shots:[{t,dur}...], dur_video, fps, n_cortes}."""
    from scenedetect import detect, ContentDetector  # import tardio (pesa)

    fps = _fps_video(video)
    min_frames = max(1, int(min_cena_frames))
    cenas = detect(video, ContentDetector(threshold=threshold, min_scene_len=min_frames))
    shots = []
    for ini, fim in cenas:
        a = ini.get_seconds()
        b = fim.get_seconds()
        if b - a > 1e-3:
            shots.append({"t": round(a, 4), "dur": round(b - a, 4)})
    if not shots:
        dur = _dur_video(video)
        shots = [{"t": 0.0, "dur": round(dur, 4)}]
    dur_video = shots[-1]["t"] + shots[-1]["dur"]
    cortes = [s["t"] for s in shots[1:]]  # fronteiras internas (exclui o 0)
    return {"cortes": [round(c, 4) for c in cortes], "shots": shots,
            "dur_video": round(dur_video, 4), "fps": fps, "n_cortes": len(cortes)}


def _fps_video(video: str) -> float:
    out = subprocess.run(
        [resolver_ffprobe(), "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=r_frame_rate", "-of", "default=noprint_wrappers=1:nokey=1", video],
        capture_output=True, text=True, timeout=60).stdout.strip()
    try:
        num, den = out.split("/")
        return float(num) / float(den) if float(den) else float(num)
    except Exception:
        return 30.0


def _dur_video(video: str) -> float:
    out = subprocess.run(
        [resolver_ffprobe(), "-v", "error", "-show_entries", "format=duration",
         "-of", "default=noprint_wrappers=1:nokey=1", video],
        capture_output=True, text=True, timeout=60).stdout.strip()
    try:
        return float(out)
    except Exception:
        return 0.0


# ---------- 2) áudio -> analisar_trilha ----------
def analisar_audio(video: str) -> dict[str, Any]:
    """Analisa o áudio do próprio mp4 (BPM/fase/drop/seções/fills) via analisar_trilha.
    analisar_trilha.carregar já usa ffmpeg -vn, então lê o áudio direto do mp4."""
    at = _at()
    y = at.carregar(video)
    dur = len(y) / at.SR
    flux = at.onset_env(y)
    bpm = round(at.detectar_bpm(flux))
    fase = at.fase_do_beat(flux, bpm)
    completa = at.analise_completa(y, flux, dur, bpm, fase)
    return {
        "bpm": int(bpm), "fase_s": round(float(fase), 3), "dur_s": round(float(dur), 3),
        "drop_s": completa["drop_s"], "secoes": completa["secoes"],
        "fills": completa["fills"],
    }


# ---------- 3) métricas do fingerprint ----------
def _secao_de(t: float, secoes: dict[str, list[float]]) -> str:
    for nome, (a, b) in secoes.items():
        if a <= t < b:
            return nome
    return "fade"


def _perto_de_fill(t: float, fills: list[dict], bar_s: float) -> bool:
    return any(abs(t - f["t"]) <= 0.5 * bar_s for f in fills)


def _offset_beat_ms(t: float, fase: float, periodo: float) -> float:
    """Offset (ms) do corte ao beat mais próximo. Negativo = antecipado (antes do
    beat, tensão); positivo = atrasado (depois, peso)."""
    k = round((t - fase) / periodo)
    nearest = fase + k * periodo
    return (t - nearest) * 1000.0


def _run_max_similar(durs: list[float], tol: float) -> tuple[int, float]:
    """Maior sequência de durações consecutivas 'similares' (±tol) e a taxa de pares
    adjacentes similares. run=1 significa nenhum par similar seguido."""
    if len(durs) < 2:
        return (1 if durs else 0), 0.0
    similares = 0
    run = 1
    run_max = 1
    for a, b in zip(durs, durs[1:]):
        media = (a + b) / 2.0
        sim = media > 0 and abs(b - a) / media <= tol
        if sim:
            similares += 1
            run += 1
            run_max = max(run_max, run)
        else:
            run = 1
    taxa = similares / (len(durs) - 1)
    return run_max, taxa


def _pctl(a: list[float], q: float) -> float:
    return float(np.percentile(a, q)) if a else 0.0


def calcular_fingerprint(shots: list[dict], audio: dict[str, Any], fps: float,
                         onsets: dict[str, Any] | None = None) -> dict[str, Any]:
    """Computa os blocos do fingerprint de UM vídeo a partir dos shots + análise de
    áudio + fps do vídeo (a rajada declarada é em FRAMES) + onsets por camada
    (opcional; sem eles o bloco 'ancoragem' sai como nao_medido).
    Guarda também arrays crus (durs_s/durs_beats/offsets_ms) p/ a agregação por tipo."""
    durs = [s["dur"] for s in shots]
    starts = [s["t"] for s in shots]
    dur_video = starts[-1] + durs[-1] if shots else 0.0
    dur_min = dur_video / 60.0 if dur_video > 0 else 0.0
    bpm = max(1, audio["bpm"])
    periodo = 60.0 / bpm
    bar_s = 4.0 * periodo
    fase = audio["fase_s"]
    secoes = audio["secoes"]
    fills = audio["fills"]
    drop_s = audio["drop_s"]
    fps = max(1.0, float(fps))

    mediana = float(np.median(durs)) if durs else 0.0
    media = float(np.mean(durs)) if durs else 0.0
    cv = float(np.std(durs) / media) if media > 0 else 0.0
    durs_beats = [d / periodo for d in durs]

    run_max, taxa_rep = _run_max_similar(durs, TOL_SIMILAR)

    # rajadas (regra DECLARADA 09/jul): runs >= BURST_RUN_MIN de takes com dur <=
    # BURST_MAX_FRAMES no fps DESTE vídeo (+0.49 frame de folga p/ erro de float).
    limiar_burst = (BURST_MAX_FRAMES + 0.49) / fps
    bursts = []
    i = 0
    n = len(shots)
    while i < n:
        if durs[i] <= limiar_burst:
            j = i
            while j < n and durs[j] <= limiar_burst:
                j += 1
            if j - i >= BURST_RUN_MIN:
                t0 = starts[i]
                sec = _secao_de(t0, secoes)
                bursts.append({"t": round(t0, 3), "count": j - i, "secao": sec,
                               "em_fill": _perto_de_fill(t0, fills, bar_s),
                               "membros_frames": [round(durs[k] * fps, 1)
                                                  for k in range(i, j)],
                               "fim_idx": j})
            i = j
        else:
            i += 1
    bursts_em_fill = sum(1 for b in bursts if b["em_fill"])
    burst_por_secao: dict[str, int] = {}
    for b in bursts:
        burst_por_secao[b["secao"]] = burst_por_secao.get(b["secao"], 0) + 1

    # heroes: dur > HERO_DUR_REL*mediana
    limiar_hero = HERO_DUR_REL * mediana
    heroes = [{"t": round(starts[k], 3), "dur": round(durs[k], 3),
               "secao": _secao_de(starts[k], secoes)}
              for k in range(n) if durs[k] > limiar_hero]
    heroes_no_drop = sum(1 for h in heroes if h["secao"] == "drop")
    hero_por_secao: dict[str, int] = {}
    for h in heroes:
        hero_por_secao[h["secao"]] = hero_por_secao.get(h["secao"], 0) + 1

    # respiros: plano longo (>RESPIRO_DUR_REL*mediana) logo após um burst
    limiar_resp = RESPIRO_DUR_REL * mediana
    respiro_durs = []
    for b in bursts:
        idx = b["fim_idx"]
        if idx < n and durs[idx] > limiar_resp:
            respiro_durs.append(durs[idx])
    frac_burst_resp = (len(respiro_durs) / len(bursts)) if bursts else 0.0

    # arco: densidade por terço (cortes/min) e por seção
    cortes_t = starts[1:]  # fronteiras internas
    tercos = [0.0, 0.0, 0.0]
    for t in cortes_t:
        idx = min(2, int(t / dur_video * 3)) if dur_video > 0 else 0
        tercos[idx] += 1
    terco_dur_min = (dur_video / 3.0) / 60.0 if dur_video > 0 else 1.0
    por_terco_cpm = [round(c / terco_dur_min, 2) if terco_dur_min > 0 else 0.0
                     for c in tercos]
    por_secao_cpm = {}
    for nome, (a, b) in secoes.items():
        sec_min = (b - a) / 60.0
        cnt = sum(1 for t in cortes_t if a <= t < b)
        por_secao_cpm[nome] = round(cnt / sec_min, 2) if sec_min > 0 else 0.0

    # micro-timing: offset de cada corte interno ao beat mais próximo
    offsets = [_offset_beat_ms(t, fase, periodo) for t in cortes_t]
    if offsets:
        no_grid = sum(1 for o in offsets if abs(o) <= GRID_MS) / len(offsets)
        antecip = sum(1 for o in offsets if o < -GRID_MS) / len(offsets)
        atrasado = sum(1 for o in offsets if o > GRID_MS) / len(offsets)
    else:
        no_grid = antecip = atrasado = 0.0

    # drop no grid (regra DECLARADA 09/jul): offset do corte mais próximo do drop.
    # drop_s vem snapado ao downbeat pela análise de trilha; se o corte de entrada
    # do take do drop crava no beat do drop, este offset fica ~0.
    drop_off_ms = None
    if cortes_t and drop_s and 0.0 < float(drop_s) < dur_video:
        drop_off_ms = round(1000.0 * min((c - float(drop_s) for c in cortes_t),
                                         key=abs), 1)

    # ancoragem por camada musical (regra DECLARADA 09/jul): cada corte cai no BEAT,
    # num onset HARMÔNICO (acorde/lead/brass), num onset RÁPIDO (hats/arps) ou no
    # VÁCUO. Prioridade beat > harmônico > rápido. 'cobertura_acaso_*' = fração do
    # tempo coberta por ±tol de algum onset daquela camada (o quanto a camada
    # explicaria POR ACASO — honestidade estatística da verificação).
    if onsets is not None and cortes_t:
        oh = np.asarray(onsets.get("harmonicos", []), dtype=float)
        orap = np.asarray(onsets.get("rapidos", []), dtype=float)
        tol_s = GRID_MS / 1000.0
        cont = {"beat": 0, "harmonico": 0, "rapido": 0, "vacuo": 0}
        for t_c, off in zip(cortes_t, offsets):
            if abs(off) <= GRID_MS:
                cont["beat"] += 1
            elif oh.size and float(np.min(np.abs(oh - t_c))) <= tol_s:
                cont["harmonico"] += 1
            elif orap.size and float(np.min(np.abs(orap - t_c))) <= tol_s:
                cont["rapido"] += 1
            else:
                cont["vacuo"] += 1
        nc = len(cortes_t)
        ancoragem = {
            "status": "medido",
            "n_cortes": nc,
            **{k: v for k, v in cont.items()},
            **{f"frac_{k}": round(v / nc, 3) for k, v in cont.items()},
            "tolerancia_ms": GRID_MS,
            "n_onsets_harmonicos": int(oh.size),
            "n_onsets_rapidos": int(orap.size),
            "cobertura_acaso_harmonico": round(min(1.0, oh.size * 2 * tol_s / dur_video), 3)
                                          if dur_video > 0 else 0.0,
            "cobertura_acaso_rapido": round(min(1.0, orap.size * 2 * tol_s / dur_video), 3)
                                       if dur_video > 0 else 0.0,
        }
    else:
        ancoragem = {"status": "nao_medido", "nota": "sem onsets por camada"}

    return {
        "n_cortes": len(cortes_t),
        "dur_s": round(dur_video, 3),
        "dur_min": round(dur_min, 4),
        "durs_s": [round(d, 4) for d in durs],
        "durs_beats": [round(d, 4) for d in durs_beats],
        "offsets_ms": [round(o, 1) for o in offsets],
        "duracoes": {"mediana_s": round(mediana, 3), "media_s": round(media, 3),
                     "p10_s": round(_pctl(durs, 10), 3), "p90_s": round(_pctl(durs, 90), 3),
                     "cv": round(cv, 3), "mediana_beats": round(float(np.median(durs_beats)), 3) if durs_beats else 0.0,
                     "p10_beats": round(_pctl(durs_beats, 10), 3),
                     "p90_beats": round(_pctl(durs_beats, 90), 3)},
        "repeticao": {"run_max": run_max, "taxa": round(taxa_rep, 3)},
        "bursts": {"n": len(bursts), "em_fill": bursts_em_fill,
                   "por_secao": burst_por_secao, "lista": bursts,
                   "max_frames": BURST_MAX_FRAMES, "fps": round(fps, 3)},
        "ancoragem": ancoragem,
        "drop_corte_offset_ms": drop_off_ms,
        "heroes": {"n": len(heroes), "no_drop": heroes_no_drop,
                   "por_secao": hero_por_secao, "lista": heroes},
        "respiros": {"n_pos_burst": len(respiro_durs), "durs": [round(d, 3) for d in respiro_durs],
                     "frac_burst_seguido": round(frac_burst_resp, 3)},
        "arco": {"por_terco_cpm": por_terco_cpm, "por_secao_cpm": por_secao_cpm},
        "microtiming": {"frac_no_grid": round(no_grid, 3),
                        "frac_antecipado": round(antecip, 3),
                        "frac_atrasado": round(atrasado, 3),
                        "offset_ms_p50": round(_pctl(offsets, 50), 1) if offsets else 0.0,
                        "offset_ms_abs_p50": round(float(np.median(np.abs(offsets))), 1) if offsets else 0.0,
                        "offset_ms_p10": round(_pctl(offsets, 10), 1) if offsets else 0.0,
                        "offset_ms_p90": round(_pctl(offsets, 90), 1) if offsets else 0.0},
        "slowmo": detectar_slowmo(None),
    }


# --- Filtro anti-STROBE (parâmetro de DETECÇÃO, calibrável — não é estilo) ---
# Princípio (medido no acervo, 09/jul): rajada REAL do editor = runs CURTOS (3-5)
# de takes de 2-3 frames (a referência tem run máximo 3); strobe/flash
# (shows com luz pulsante, flashes de fotógrafo) gera runs LONGOS de "cenas" de 1-2
# frames — uma referência com run de 35, REFERENCIA INSTITUCIONAL 03 run de 51. Há um vão na
# distribuição (runs 1-5 abundantes; depois 6, 7, 8, 10, 35, 51), então o corte em
# run >= 6 de cenas <= 2 frames separa os dois regimes. Limitação documentada: sem os
# pixels não dá pra confirmar a alternância A-B-A; se um corte real cair DENTRO de um
# run de strobe, ele é perdido junto (raro; o editor é o gate da calibração).
STROBE_DUR_MAX_FRAMES = 2    # "micro-cena": dur <= este nº de frames
STROBE_RUN_MIN = 6           # run de micro-cenas >= isto = strobe (colapsa num shot)
FONTE_STROBE = ("filtro de detecção calibrável (não medido, não é estilo): colapsa "
                "runs >= run_min de cenas <= dur_max_frames — falso corte de "
                "strobe/flash; rajada real (runs 3-5 de 2-3f) passa intacta")


def filtrar_strobe(shots: list[dict], fps: float,
                   dur_max_frames: int = STROBE_DUR_MAX_FRAMES,
                   run_min: int = STROBE_RUN_MIN) -> tuple[list[dict], dict[str, Any]]:
    """Colapsa cada run de >= `run_min` micro-cenas consecutivas (dur <= dur_max_frames
    no fps do vídeo) num shot ÚNICO (strobe/flash = falso corte). Retorna
    (shots_filtrados, info do filtro)."""
    fps = max(1.0, float(fps))
    limiar = (dur_max_frames + 0.49) / fps
    out: list[dict] = []
    n_runs = 0
    n_removidos = 0
    i, n = 0, len(shots)
    while i < n:
        if shots[i]["dur"] <= limiar:
            j = i
            while j < n and shots[j]["dur"] <= limiar:
                j += 1
            if j - i >= run_min:      # strobe: vira UM shot contínuo
                dur_total = sum(s["dur"] for s in shots[i:j])
                out.append({"t": shots[i]["t"], "dur": round(dur_total, 4)})
                n_runs += 1
                n_removidos += (j - i) - 1
            else:                     # rajada real (ou micro-corte isolado): mantém
                out.extend(shots[i:j])
            i = j
        else:
            out.append(shots[i])
            i += 1
    info = {"ativo": True, "dur_max_frames": dur_max_frames, "run_min": run_min,
            "n_runs_colapsados": n_runs, "n_cortes_removidos": n_removidos,
            "fonte": FONTE_STROBE, "calibravel": True}
    return out, info


def fingerprint_filtrado(fp_cache: dict[str, Any], aplicar_strobe: bool = True,
                         dur_max_frames: int = STROBE_DUR_MAX_FRAMES,
                         run_min: int = STROBE_RUN_MIN) -> dict[str, Any]:
    """Recomputa o fingerprint de um dict em FORMA DE CACHE (o que fingerprint_video
    devolve/grava), aplicando o filtro anti-strobe — SEM re-analisar o vídeo:
    reconstrói os shots de durs_s (starts por soma cumulativa) e recalcula tudo.
    O cache continua CRU de propósito (filtro calibrável re-rodável do cache).
    `fills` não são guardados no cache: o em_fill dos bursts é recuperado da lista
    de bursts da medição original por timestamp (colapsar um run não desloca os
    shots seguintes, então bursts reais mantêm o mesmo t)."""
    fps = max(1.0, float(fp_cache.get("fps", 30.0)))
    shots: list[dict] = []
    t = 0.0
    for d_ in fp_cache["durs_s"]:
        shots.append({"t": round(t, 4), "dur": d_})
        t += d_
    if aplicar_strobe:
        shots, info = filtrar_strobe(shots, fps, dur_max_frames, run_min)
    else:
        info = {"ativo": False, "fonte": FONTE_STROBE, "calibravel": True}
    audio = {"bpm": fp_cache["bpm"], "fase_s": fp_cache["fase_s"],
             "drop_s": fp_cache.get("drop_s"), "secoes": fp_cache["secoes"],
             "fills": []}   # fills não estão no cache; em_fill é recuperado abaixo
    ons = fp_cache.get("onsets")
    fp = calcular_fingerprint(shots, audio, fps, onsets=ons)
    # recupera em_fill da medição original (por t arredondado)
    ts_em_fill = {round(b["t"], 2)
                  for b in (fp_cache.get("bursts") or {}).get("lista", [])
                  if b.get("em_fill")}
    for b in fp["bursts"]["lista"]:
        b["em_fill"] = round(b["t"], 2) in ts_em_fill
    fp["bursts"]["em_fill"] = sum(1 for b in fp["bursts"]["lista"] if b["em_fill"])
    fp["filtro_strobe"] = info
    for k in ("video", "tipo", "bpm", "fase_s", "drop_s", "secoes", "fills_n",
              "fps", "threshold", "min_cena_frames", "onsets"):
        if k in fp_cache:
            fp[k] = fp_cache[k]
    return fp


def detectar_slowmo(video: str | None) -> dict[str, Any]:
    """STUB v2 — detecção de slow-mo/ramp por VISÃO fica pra v2 (interface pronta).
    Contrato futuro: retorna {'status','clips':[{t,dur,fator,tipo}]}. Hoje: nao_medido."""
    return {"status": "nao_medido", "fonte": "stub_v2",
            "interface": "detectar_slowmo(video) -> {'status','clips':[{t,dur,fator,tipo}]}",
            "clips": []}


# ---------- orquestração por vídeo (com cache) ----------
def fingerprint_video(video: str, cache_dir: str, forcar: bool = False) -> dict[str, Any]:
    """Fingerprint completo de UM vídeo, com cache por assinatura de arquivo + os
    PARÂMETROS de detecção no nome (mudou threshold/min_scene_len -> cache antigo
    invalida sozinho). Re-rodar com o mesmo arquivo NÃO re-analisa (lê o cache)."""
    os.makedirs(cache_dir, exist_ok=True)
    base = _nome_base(video)
    assin = _assinatura_arquivo(video)
    tag = f"thr{int(THRESHOLD_CONTENT)}mcf{MIN_CENA_FRAMES}"
    cache_path = os.path.join(cache_dir, f"fp_{base}__{assin}_{tag}.json")
    if os.path.exists(cache_path) and not forcar:
        with open(cache_path, encoding="utf-8") as fh:
            return json.load(fh)

    det = detectar_cortes(video)
    audio = analisar_audio(video)
    ons = onsets_musicais.onsets_do_video(video)
    fp = calcular_fingerprint(det["shots"], audio, det["fps"], onsets=ons)
    fp.update({
        "video": base,
        "tipo": esquema.tipo_de(base),
        "bpm": audio["bpm"], "fase_s": audio["fase_s"], "drop_s": audio["drop_s"],
        "secoes": audio["secoes"], "fills_n": len(audio["fills"]),
        "fps": det["fps"], "threshold": THRESHOLD_CONTENT,
        "min_cena_frames": MIN_CENA_FRAMES,
        # onsets guardados no cache p/ reagregação sem re-análise
        "onsets": {"harmonicos": ons["harmonicos"], "rapidos": ons["rapidos"],
                   "n_percussivos": len(ons["percussivos"]), "meta": ons["meta"]},
    })
    with open(cache_path, "w", encoding="utf-8") as fh:
        json.dump(fp, fh, ensure_ascii=False, indent=2)
    return fp


# ---------- agregação por tipo -> styledna ----------
def _fonte_med(n: int) -> str:
    return f"medido: agregado de {n} vídeo(s) do acervo (VERSOES REDUZIDAS PARA ANALISE)"


def agregar_tipo(tipo: str, fps: list[dict]) -> dict[str, Any]:
    """Agrega uma lista de fingerprints por-vídeo (mesmo tipo) num styledna medido."""
    n = len(fps)
    fonte = _fonte_med(n)
    durs_s: list[float] = []
    durs_beats: list[float] = []
    offsets: list[float] = []
    for f in fps:
        durs_s += f["durs_s"]
        durs_beats += f["durs_beats"]
        offsets += f["offsets_ms"]
    dur_total_min = sum(f["dur_min"] for f in fps)
    n_cortes_total = sum(f["n_cortes"] for f in fps)

    media = float(np.mean(durs_s)) if durs_s else 0.0
    cv = float(np.std(durs_s) / media) if media > 0 else 0.0

    run_por_video = [f["repeticao"]["run_max"] for f in fps]
    # ceiling robusto: p75 dos run_max por vídeo (evita 1 vídeo ruidoso inflar)
    run_max = int(round(_pctl(run_por_video, 75))) if run_por_video else 1
    pares = sum(len(f["durs_s"]) - 1 for f in fps if len(f["durs_s"]) > 1)
    taxa_rep = (sum(f["repeticao"]["taxa"] * max(0, len(f["durs_s"]) - 1) for f in fps)
                / pares) if pares > 0 else 0.0

    n_bursts = sum(f["bursts"]["n"] for f in fps)
    bursts_em_fill = sum(f["bursts"]["em_fill"] for f in fps)
    membros_frames: list[float] = []
    for f in fps:
        for b in f["bursts"].get("lista", []):
            membros_frames += b.get("membros_frames", [])
    n_heroes = sum(f["heroes"]["n"] for f in fps)
    heroes_no_drop = sum(f["heroes"]["no_drop"] for f in fps)
    n_resp = sum(f["respiros"]["n_pos_burst"] for f in fps)
    resp_durs: list[float] = []
    for f in fps:
        resp_durs += f["respiros"]["durs"]

    por_terco = np.mean([f["arco"]["por_terco_cpm"] for f in fps], axis=0).tolist() if fps else [0, 0, 0]
    secoes_nomes = ["pre_drop", "drop", "fade"]
    por_secao = {s: round(float(np.mean([f["arco"]["por_secao_cpm"].get(s, 0.0) for f in fps])), 2)
                 for s in secoes_nomes}

    if offsets:
        no_grid = sum(1 for o in offsets if abs(o) <= GRID_MS) / len(offsets)
        antecip = sum(1 for o in offsets if o < -GRID_MS) / len(offsets)
        atrasado = sum(1 for o in offsets if o > GRID_MS) / len(offsets)
    else:
        no_grid = antecip = atrasado = 0.0

    # ancoragem agregada (pooled pelos cortes de cada vídeo)
    anc_keys = ("beat", "harmonico", "rapido", "vacuo")
    anc_tot = {k: 0 for k in anc_keys}
    anc_n = 0
    for f in fps:
        a = f.get("ancoragem") or {}
        if a.get("status") == "medido":
            anc_n += a["n_cortes"]
            for k in anc_keys:
                anc_tot[k] += a.get(k, 0)

    # verificação do drop no grid (offset do corte mais próximo do drop, por vídeo)
    drop_offsets = {f["video"]: f.get("drop_corte_offset_ms") for f in fps}

    # resumo do filtro anti-strobe (se os fingerprints passaram por ele)
    filtros = [f.get("filtro_strobe") for f in fps if f.get("filtro_strobe")]
    filtro_strobe = None
    if filtros:
        filtro_strobe = {
            "ativo": all(fl.get("ativo") for fl in filtros),
            "dur_max_frames": filtros[0].get("dur_max_frames"),
            "run_min": filtros[0].get("run_min"),
            "n_runs_colapsados": sum(fl.get("n_runs_colapsados", 0) for fl in filtros),
            "n_cortes_removidos": sum(fl.get("n_cortes_removidos", 0) for fl in filtros),
            "fonte": FONTE_STROBE, "calibravel": True,
        }

    return {
        "tipo": tipo,
        "fonte": "medido",
        "n_videos": n,
        "videos": [f["video"] for f in fps],
        "dur_total_min": round(dur_total_min, 2),
        "n_cortes_total": n_cortes_total,
        "deteccao": {"detector": "PySceneDetect ContentDetector",
                     "threshold": THRESHOLD_CONTENT,
                     "min_cena_frames": MIN_CENA_FRAMES,
                     "filtro_strobe": filtro_strobe,
                     "fonte": "referência do projeto (PRD F1); min_scene_len em nível "
                              "de frame por causa da rajada declarada (2-3 frames); "
                              "filtro_strobe colapsa falso corte de luz pulsante; "
                              "calibrável",
                     "calibravel": True},
        # ---- regras DECLARADAS pelo editor (09/jul) — não calibráveis ----
        "drop_no_grid": esquema.bloco(
            FONTE_DROP, calibravel=False, ativo=True,
            verificacao={"offsets_ms_por_video": drop_offsets,
                         "tolerancia_ms": GRID_MS,
                         "nota": "drop_s é automático (sem o editor travar): offset "
                                 "grande pode ser drop mal detectado, não regra violada"}),
        "rajada_regra": esquema.bloco(
            FONTE_RAJADA, calibravel=False, max_frames=BURST_MAX_FRAMES),
        "abertura": esquema.bloco(
            "declarado pelo editor 09/jul (verbatim: 'eu geralmente abro o video com "
            "takes abertos do espaço vazio, e se tiver videos da rua com fachada, "
            "geralmente eu abro com esses takes, ou drone se tiver na gravação')",
            calibravel=True,  # a ORDEM é declarada; keywords/aplicação são calibráveis
            ordem=["fachada_rua", "drone", "espaco_vazio"]),
        "duracoes": esquema.bloco(
            fonte, mediana_s=round(float(np.median(durs_s)), 3) if durs_s else 0.0,
            media_s=round(media, 3),
            p10_s=round(_pctl(durs_s, 10), 3), p90_s=round(_pctl(durs_s, 90), 3),
            cv=round(cv, 3),
            mediana_beats=round(float(np.median(durs_beats)), 3) if durs_beats else 0.0,
            p10_beats=round(_pctl(durs_beats, 10), 3),
            p90_beats=round(_pctl(durs_beats, 90), 3)),
        "repeticao": esquema.bloco(
            fonte, run_max=run_max, run_max_por_video=run_por_video,
            taxa_pares_similares=round(taxa_rep, 3), tolerancia_frac=TOL_SIMILAR),
        "bursts": esquema.bloco(
            fonte + f"; critério de rajada = {FONTE_RAJADA}", n=n_bursts,
            taxa_por_min=round(n_bursts / dur_total_min, 3) if dur_total_min > 0 else 0.0,
            frac_em_fill=round(bursts_em_fill / n_bursts, 3) if n_bursts else 0.0,
            max_frames=BURST_MAX_FRAMES, limiar_run=BURST_RUN_MIN,
            mediana_frames_membros=round(float(np.median(membros_frames)), 1)
                                    if membros_frames else 0.0,
            n_takes_em_rajada=len(membros_frames)),
        "heroes": esquema.bloco(
            fonte, n=n_heroes,
            taxa_por_min=round(n_heroes / dur_total_min, 3) if dur_total_min > 0 else 0.0,
            frac_no_drop=round(heroes_no_drop / n_heroes, 3) if n_heroes else 0.0,
            limiar_dur_rel=HERO_DUR_REL),
        "arco": esquema.bloco(
            fonte, densidade_por_terco_cpm=[round(x, 2) for x in por_terco],
            densidade_por_secao_cpm=por_secao),
        "microtiming": esquema.bloco(
            fonte, frac_no_grid=round(no_grid, 3),
            frac_antecipado=round(antecip, 3), frac_atrasado=round(atrasado, 3),
            offset_ms_p50=round(_pctl(offsets, 50), 1) if offsets else 0.0,
            offset_ms_abs_p50=round(float(np.median(np.abs(offsets))), 1) if offsets else 0.0,
            offset_ms_p10=round(_pctl(offsets, 10), 1) if offsets else 0.0,
            offset_ms_p90=round(_pctl(offsets, 90), 1) if offsets else 0.0,
            limiar_grid_ms=GRID_MS),
        "ancoragem": esquema.bloco(
            fonte + f"; interpretação = {FONTE_ANCORAGEM}",
            **({f"frac_{k}": round(anc_tot[k] / anc_n, 3) for k in anc_keys}
               if anc_n else {f"frac_{k}": 0.0 for k in anc_keys}),
            n_cortes_medidos=anc_n,
            tolerancia_ms=GRID_MS,
            camada_rapida={
                "janela_max_beats": 1.0, "a_cada_compassos": 4,
                "nota": "interpretação calibrável do 'só em momentos mt curtos, antes "
                        "de fim de compassos longos' (não é número medido)"}),
        "respiros": esquema.bloco(
            fonte, n_pos_burst=n_resp,
            frac_burst_seguido=round(n_resp / n_bursts, 3) if n_bursts else 0.0,
            dur_mediana_s=round(float(np.median(resp_durs)), 3) if resp_durs else 0.0,
            limiar_dur_rel=RESPIRO_DUR_REL),
        "slowmo": {"status": "nao_medido", "fonte": "stub_v2",
                   "nota": "detecção por visão fica pra v2 (ver fingerprint.detectar_slowmo)"},
    }
