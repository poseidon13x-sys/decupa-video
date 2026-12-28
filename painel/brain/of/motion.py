"""Classificação de movimento de câmera a partir dos frames de fluxo.

Portado de G:\\PROJETO ANTIGO\\sistema\\decupagem\\analysis\\motion.py
(7 passos: suavização → classificação → histerese → agrupa → filtra →
confidence → merge). CORREÇÕES vs. protótipo:
  - lê o fps REAL (o protótipo multiplicava por 24 fixo em min_frames/max_gap);
  - lê TODOS os campos do preset (no protótipo 7 campos eram descartados);
  - saída em SEGUNDOS (dicts), não em frames.
"""
import numpy as np

MOTION_TYPES = ["static", "pan_left", "pan_right", "tilt_up", "tilt_down",
                "dolly_in", "dolly_out", "travelling", "undefined"]
_EPS = 1e-6


def _smooth(frames, window):
    """Média móvel em magnitude/mean_h/mean_v/divergence (absorve tremor)."""
    if window <= 1 or len(frames) <= 1:
        return frames
    w = min(window, len(frames))
    if w % 2 == 0:
        w -= 1
    if w <= 1:
        return frames
    kernel = np.ones(w) / w

    def conv(key):
        return np.convolve(np.array([f[key] for f in frames]), kernel, mode="same")

    mag, h, v, dv = conv("magnitude"), conv("mean_h"), conv("mean_v"), conv("divergence")
    out = []
    for i, f in enumerate(frames):
        g = dict(f)
        g["magnitude"], g["mean_h"] = float(mag[i]), float(h[i])
        g["mean_v"], g["divergence"] = float(v[i]), float(dv[i])
        out.append(g)
    return out


def _classify_frame(f, p):
    """Classifica um frame em um MOTION_TYPE (string). Desconta divergência falsa
    quando o frame está borrado (blur < blur_threshold)."""
    if f["magnitude"] < p["static_threshold"]:
        return "static"
    h, v = f["mean_h"], f["mean_v"]
    ah, av = abs(h), abs(v)
    eff_div = 0.0 if f["blur"] < p["blur_threshold"] else f["divergence"]

    if abs(eff_div) > p["dolly_divergence_threshold"]:
        if abs(eff_div) > max(ah, av) * 0.5:
            return "dolly_in" if eff_div > 0 else "dolly_out"
    if ah > p["static_threshold"] and ah / (av + _EPS) > p["pan_min_ratio"]:
        return "pan_right" if h > 0 else "pan_left"
    if av > p["static_threshold"] and av / (ah + _EPS) > p["tilt_min_ratio"]:
        return "tilt_down" if v > 0 else "tilt_up"
    if abs(eff_div) > p["dolly_divergence_threshold"]:
        return "dolly_in" if eff_div > 0 else "dolly_out"
    if float(np.std(f["region_magnitudes"])) > p["travelling_parallax_threshold"]:
        return "travelling"
    return "undefined"


def _hysteresis(pairs, min_run):
    """Exige `min_run` frames consecutivos pra confirmar mudança de tipo."""
    if min_run <= 1 or not pairs:
        return pairs
    result = []
    stable = pairs[0][1]
    pending = []
    for f, mt in pairs:
        if mt == stable:
            for pf, _ in pending:
                result.append((pf, stable))
            pending = []
            result.append((f, stable))
        else:
            pending.append((f, mt))
            if len(pending) >= min_run:
                stable = mt
                result.extend(pending)
                pending = []
    for pf, _ in pending:
        result.append((pf, stable))
    return result


def _merge(segs, max_gap_frames):
    """Funde segmentos adjacentes do mesmo tipo separados por gap curto."""
    if max_gap_frames <= 0 or len(segs) < 2:
        return segs
    merged = [dict(segs[0])]
    for s in segs[1:]:
        prev = merged[-1]
        gap = s["_sf"] - prev["_ef"]
        if s["motion_type"] == prev["motion_type"] and gap <= max_gap_frames:
            n_prev = prev["_ef"] - prev["_sf"] + 1
            n_seg = s["_ef"] - s["_sf"] + 1
            total = n_prev + n_seg
            prev["_ef"] = s["_ef"]
            prev["confidence"] = (prev["confidence"] * n_prev + s["confidence"] * n_seg) / total
        else:
            merged.append(dict(s))
    return merged


def classificar(flow, preset):
    """flow = {"fps", "frames"} -> lista de segmentos em SEGUNDOS:
    [{"in","out","motion_type","confidence"}]. Inclui STATIC/UNDEFINED (o slicer
    é quem filtra)."""
    frames = flow["frames"]
    fps = flow["fps"] or 24.0
    if not frames:
        return []
    step = (frames[1]["frame_index"] - frames[0]["frame_index"]) if len(frames) > 1 else 1
    step = step or 1
    min_frames = max(1, int(preset["min_segment"] * fps / step))

    smoothed = _smooth(frames, preset["smoothing_window"])
    pairs = [(f, _classify_frame(f, preset)) for f in smoothed]
    raw = [mt for _, mt in pairs]
    stabilized = _hysteresis(pairs, preset["hysteresis_frames"])

    segs = []
    i = 0
    while i < len(stabilized):
        cur = stabilized[i][1]
        j = i + 1
        while j < len(stabilized) and stabilized[j][1] == cur:
            j += 1
        n = j - i
        if n >= min_frames:
            sf = stabilized[i][0]["frame_index"]
            ef = stabilized[j - 1][0]["frame_index"]
            concord = sum(1 for k in range(i, j) if raw[k] == cur)
            segs.append({"_sf": sf, "_ef": ef, "motion_type": cur, "confidence": concord / n})
        i = j

    max_gap = max(1, int(preset["merge_gap_max"] * fps / step))
    segs = _merge(segs, max_gap)

    out = []
    for s in segs:
        out.append({
            "in": s["_sf"] / fps,
            "out": (s["_ef"] + step) / fps,
            "motion_type": s["motion_type"],
            "confidence": s["confidence"],
        })
    return out
