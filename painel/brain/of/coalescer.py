"""Coalescedor de DECUPAGEM — mantém takes inteiros (o oposto do slicer de edição).

Filosofia (magnum opus `decupagem-of-presets.md §5`: "1 arquivo = 1 take contínuo"):
na decupagem o take é longo e contínuo; NÃO se pica um gesto em pedaços de batida
(isso é edição). Aqui um take = uma corrida MAXIMAL de movimento contínuo dentro de
um shot, com fronteiras só em:
  (a) corte de câmera  — limite de shot (PySceneDetect, `shotcut.py`);
  (b) pausa real       — trecho estático sustentado (>= `pause_min`) — o estático das
                         pontas é APARADO, não vira take;
  (c) inversão confirmada — o fluxo dominante do quadro troca de sinal E há um VALE de
                         magnitude no pivô (desaceleração real), com parallax baixo.

Trava de parallax (a pegadinha do gimbal/órbita): quando a variância regional
(parallax) está alta e a energia de movimento NÃO cai, a "inversão" é espacial
(primeiro plano × fundo), não temporal — é uma órbita, um take só. Não corta.

Os limiares (`pause_min`, `reversal_dip`, `parallax_lock`, `min_take`) vêm do preset
"bruto" e são CALIBRADOS no material real (ver `diagnostico.py`), não chutados.
"""
import numpy as np

from brain.of.motion import _smooth, _classify_frame


def _parallax(f):
    rm = f.get("region_magnitudes")
    return float(np.std(rm)) if rm else 0.0


def _trim_trailing_static(cur, moving):
    """Remove estático do fim (o do começo nunca entra: `cur` só começa em frame
    de movimento)."""
    j = len(cur) - 1
    while j >= 0 and not moving[cur[j]]:
        j -= 1
    return cur[:j + 1]


def _pause_splits(positions, moving, pause_frames):
    """Quebra a lista de posições de um shot em takes, cortando só onde houver
    estático sustentado por >= pause_frames. Estático curto é PONTEADO (fica dentro
    do take). Cada take sai aparado do estático nas pontas."""
    takes, cur, static_run = [], [], 0
    for k in positions:
        if moving[k]:
            static_run = 0
            cur.append(k)
        else:
            static_run += 1
            if cur:
                cur.append(k)
            if static_run >= pause_frames and cur:
                takes.append(_trim_trailing_static(cur, moving))
                cur, static_run = [], 0
    if cur:
        takes.append(_trim_trailing_static(cur, moving))
    return [t for t in takes if t]


def _reversal_splits(pos, sm, mag, par, static_thr, reversal_dip, parallax_lock, win):
    """Dentro de um take, corta em inversões CONFIRMADAS: o eixo dominante troca de
    sinal, há um vale de magnitude no pivô (dip < reversal_dip * pico local) E o
    parallax local é baixo. Parallax alto = órbita -> não corta."""
    if len(pos) < 3:
        return [pos]
    sum_h = sum(abs(sm[k]["mean_h"]) for k in pos)
    sum_v = sum(abs(sm[k]["mean_v"]) for k in pos)
    key = "mean_h" if sum_h >= sum_v else "mean_v"
    sig = [sm[k][key] for k in pos]
    eps = static_thr

    cuts = []
    last_sign, last_i = 0, None
    for i, val in enumerate(sig):
        s = 1 if val > eps else (-1 if val < -eps else 0)
        if s == 0:
            continue
        if last_sign != 0 and s != last_sign and last_i is not None:
            a, b = last_i, i
            piv = min(range(a, b + 1), key=lambda j: mag[pos[j]])
            lo, hi = max(0, piv - win), min(len(pos) - 1, piv + win)
            local_peak = max(mag[pos[j]] for j in range(lo, hi + 1)) or 1e-6
            local_par = sum(par[pos[j]] for j in range(a, b + 1)) / (b - a + 1)
            if mag[pos[piv]] < reversal_dip * local_peak and local_par < parallax_lock:
                cuts.append(piv)
        last_sign, last_i = s, i

    if not cuts:
        return [pos]
    result, prev = [], 0
    for c in cuts:
        result.append(pos[prev:c + 1])
        prev = c + 1
    result.append(pos[prev:])
    return [r for r in result if r]


def _rotular(pos, sm, par, parallax_lock, preset):
    """Rótulo do take (secundário na decupagem): 'orbital' se parallax médio alto;
    senão o tipo de movimento dominante (>=50%); senão 'composto'. Nunca 'undefined'
    (o coalescedor já removeu o estático)."""
    mean_par = sum(par[k] for k in pos) / len(pos)
    if mean_par >= parallax_lock:
        return "orbital"
    counts, moving_cnt = {}, 0
    for k in pos:
        mt = _classify_frame(sm[k], preset)
        if mt in ("static", "undefined"):
            continue
        counts[mt] = counts.get(mt, 0) + 1
        moving_cnt += 1
    if not counts:
        return "composto"
    top, topn = max(counts.items(), key=lambda x: x[1])
    return top if topn >= 0.5 * moving_cnt else "composto"


def _trim_coerente(pos, sm, par, parallax_lock, run, skip_par=True):
    """Apara a ENTRADA/saída errática (a câmera "achando o take": tilt teto→baixo
    antes do gesto). Corta as pontas até haver `run` frames seguidos COERENTES com a
    direção dominante do take (mesmo eixo dominante + mesmo sinal). Não corta mais que
    metade. skip_par=True pula órbita (parallax alto: direção muda de propósito) — mas
    isso desliga o trim justo nos clipes orbitais, que também têm lead-in a aparar."""
    if run <= 1 or len(pos) < 2 * run:
        return pos
    if skip_par and sum(par[k] for k in pos) / len(pos) >= parallax_lock:
        return pos
    sh = sum(abs(sm[k]["mean_h"]) for k in pos)
    sv = sum(abs(sm[k]["mean_v"]) for k in pos)
    key, oth = ("mean_h", "mean_v") if sh >= sv else ("mean_v", "mean_h")
    gsign = 1 if sum(sm[k][key] for k in pos) >= 0 else -1

    def coerente(k):
        return abs(sm[k][key]) >= abs(sm[k][oth]) and (1 if sm[k][key] >= 0 else -1) == gsign

    def primeiro_estavel(seq):
        c = 0
        for i, k in enumerate(seq):
            c = c + 1 if coerente(k) else 0
            if c >= run:
                return i - run + 1
        return 0

    lo = primeiro_estavel(pos)
    hi = len(pos) - primeiro_estavel(list(reversed(pos)))
    if hi <= lo or (hi - lo) < len(pos) // 2:
        return pos
    return pos[lo:hi]


def montar_takes(flow, shots, preset):
    """flow = {"fps","frames"} + shots [(ini_s,fim_s),...] -> takes inteiros
    [{"in","out","motion_type","confidence"}] em SEGUNDOS. `confidence` = fração de
    frames em movimento (medida de CONTINUIDADE, não de pureza de tipo — órbita mistura
    tipos de propósito)."""
    frames = flow.get("frames") or []
    fps = flow.get("fps") or 24.0
    if not frames:
        return []

    step = (frames[1]["frame_index"] - frames[0]["frame_index"]) if len(frames) > 1 else 1
    step = step or 1
    sample_fps = fps / step

    static_thr = preset["static_threshold"]
    pause_min = preset.get("pause_min", 0.35)
    reversal_dip = preset.get("reversal_dip", 0.5)
    parallax_lock = preset.get("parallax_lock", preset.get("travelling_parallax_threshold", 0.3))
    smoothing = preset.get("smoothing_window", 3)

    sm = _smooth(frames, smoothing)
    n = len(sm)
    mag = [f["magnitude"] for f in sm]
    par = [_parallax(f) for f in sm]
    moving = [m >= static_thr for m in mag]
    tsec = [f["frame_index"] / fps for f in sm]

    pause_frames = max(1, int(round(pause_min * sample_fps)))
    win = max(1, int(round(0.4 * sample_fps)))
    coh_run = int(round(preset.get("coerencia_seg", 0.0) * sample_fps))  # 0 = trim desligado

    def shot_of(ti):
        for si, (a, b) in enumerate(shots):
            if a <= ti < b:
                return si
        return (len(shots) - 1) if shots else 0

    grupos = {}
    for k in range(n):
        grupos.setdefault(shot_of(tsec[k]), []).append(k)

    takes_pos = []
    for si in sorted(grupos):
        for tk in _pause_splits(grupos[si], moving, pause_frames):
            for rk in _reversal_splits(tk, sm, mag, par, static_thr,
                                       reversal_dip, parallax_lock, win):
                rk = _trim_coerente(rk, sm, par, parallax_lock, coh_run,
                                    preset.get("coerencia_skip_par", True))
                if rk:
                    takes_pos.append(rk)

    out = []
    for pos in takes_pos:
        i0, i1 = pos[0], pos[-1]
        tin = sm[i0]["frame_index"] / fps
        tout = (sm[i1]["frame_index"] + step) / fps
        cont = sum(1 for k in pos if moving[k]) / len(pos)
        out.append({
            "in": tin,
            "out": tout,
            "motion_type": _rotular(pos, sm, par, parallax_lock, preset),
            "confidence": cont,
        })
    return out
