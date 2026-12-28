"""Fatiamento dos segmentos de movimento em trechos exportáveis (em segundos).

Portado de G:\\PROJETO ANTIGO\\sistema\\decupagem\\segmentation\\slicer.py.
Descarta STATIC/UNDEFINED, confidence < 0.4 e trechos curtos; quebra segmentos
maiores que max_segment em pedaços de target_segment.
"""
_SKIP = {"static", "undefined"}
_CONF_MIN = 0.4  # hardcoded no protótipo; pode virar campo do preset depois


def _split(seg, preset):
    """Divide um segmento (em segundos) em trechos de até target_segment."""
    target = preset["target_segment"]
    mn = preset["min_segment"]
    mx = preset["max_segment"]
    total = seg["out"] - seg["in"]
    if total <= mx:
        return [(seg["in"], seg["out"])]
    chunks = []
    pos = seg["in"]
    while pos < seg["out"] - 1e-9:
        end = min(pos + target, seg["out"])
        if (end - pos) >= mn - 1e-9:
            chunks.append((pos, end))
        pos = end
    return chunks


def fatiar(segmentos, preset):
    """Lista de segmentos -> lista de trechos exportáveis (mesma forma, em segundos)."""
    out = []
    for seg in segmentos:
        if seg["motion_type"] in _SKIP:
            continue
        if seg["confidence"] < _CONF_MIN:
            continue
        for a, b in _split(seg, preset):
            if (b - a) < preset["min_segment"] - 1e-9:
                continue
            out.append({
                "in": a,
                "out": b,
                "motion_type": seg["motion_type"],
                "confidence": seg["confidence"],
            })
    return out
