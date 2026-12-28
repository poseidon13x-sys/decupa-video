"""Veredito bom/ruim de um segmento, só por cena+movimento (sem fala).

Ordem dos descartes define o motivo reportado. Critério:
  - static/undefined  -> sem movimento intencional
  - blur < limiar     -> fora de foco
  - confidence < 0.4  -> classificação instável
  - duração < mínimo  -> curto demais
"""
_CONF_MIN = 0.4


def julgar(seg, preset, blur):
    dur = seg["out"] - seg["in"]
    mt = seg["motion_type"]
    if mt in ("static", "undefined"):
        return {"veredito": "ruim", "motivo": "static" if mt == "static" else "sem movimento"}
    if blur is not None and blur < preset["blur_threshold"]:
        return {"veredito": "ruim", "motivo": "blur"}
    if seg["confidence"] < _CONF_MIN:
        return {"veredito": "ruim", "motivo": "confidence baixa"}
    # decupagem usa min_take (take um pouco maior que o corte final); edição usa min_segment
    min_dur = preset.get("min_take", preset["min_segment"])
    if dur < min_dur:
        return {"veredito": "ruim", "motivo": "curto"}
    return {"veredito": "bom", "motivo": "movimento intencional, em foco"}
