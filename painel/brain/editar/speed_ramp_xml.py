"""Gera sequencias temporarias video-only com Time Remap linear.

O Premiere nao expoe Time Remapping no DOM. Este modulo transforma o FCP XML
exportado pela propria sequencia, preservando os filtros do clip selecionado.
Cada XML de saida contem somente video e serve como origem do clone UXP; ele
nao e a entrega final e nunca traz audio.
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import re
import sys
import uuid
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path


PRESETS = {
    "suave": {"pico_pct": 400, "plato_f": 2, "rampa_f": 9},
    "assinatura": {"pico_pct": 1200, "plato_f": 3, "rampa_f": 7},
    "agressivo": {"pico_pct": 2000, "plato_f": 4, "rampa_f": 5},
}
VIBE_TAG = "[VIBE_SPEEDRAMP_V1]"
VIBE_NAME_SUFFIX = " [RAMP]"
VIBE_SLOW_TAG = "[VIBE_SLOWMO_V1]"
VIBE_SLOW_NAME_SUFFIX = " [SLOW]"
VIBE_RHYTHM_EVENT_PREFIX = "VIBE_RHYTHM_EVENT:"


@dataclass(frozen=True)
class EdgeSettings:
    pico_pct: float
    plato_f: int
    rampa_f: int

    @property
    def pico(self) -> float:
        return self.pico_pct / 100.0


@dataclass(frozen=True)
class RampProfile:
    entrada: EdgeSettings | None = None
    saida: EdgeSettings | None = None


@dataclass(frozen=True)
class RampSettings:
    pico_pct: float
    plato_f: int
    rampa_f: int
    entrada: bool
    saida: bool

    @property
    def pico(self) -> float:
        return self.pico_pct / 100.0

    @property
    def edge(self) -> EdgeSettings:
        return EdgeSettings(self.pico_pct, self.plato_f, self.rampa_f)


def _text(parent: ET.Element, tag: str, value: object) -> ET.Element:
    node = ET.SubElement(parent, tag)
    node.text = str(value)
    return node


def _int_text(node: ET.Element | None, default: int = 0) -> int:
    try:
        return int(float(node.text)) if node is not None and node.text else default
    except (TypeError, ValueError):
        return default


def _rate_fps(rate: ET.Element | None, default: float) -> float:
    if rate is None:
        return default
    timebase = _int_text(rate.find("timebase"), round(default))
    ntsc = (rate.findtext("ntsc") or "FALSE").upper() == "TRUE"
    return timebase * 1000.0 / 1001.0 if ntsc else float(timebase)


def normalize_settings(raw: dict) -> RampSettings:
    preset = PRESETS.get(str(raw.get("preset", "assinatura")), PRESETS["assinatura"])
    pico = float(raw.get("pico_pct", preset["pico_pct"]))
    plato = int(round(float(raw.get("plato_f", preset["plato_f"]))))
    rampa = int(round(float(raw.get("rampa_f", preset["rampa_f"]))))
    ponta = str(raw.get("ponta", "entrada"))
    if not 110 <= pico <= 5000:
        raise ValueError("pico deve ficar entre 110% e 5000%")
    if not 1 <= plato <= 30:
        raise ValueError("plato deve ficar entre 1 e 30 frames")
    if not 1 <= rampa <= 60:
        raise ValueError("transicao deve ficar entre 1 e 60 frames")
    if ponta not in {"entrada", "saida", "ambas"}:
        raise ValueError("ponta invalida")
    return RampSettings(pico, plato, rampa, ponta != "saida", ponta != "entrada")


def _as_profile(settings: RampSettings | RampProfile) -> RampProfile:
    if isinstance(settings, RampProfile):
        return settings
    return RampProfile(settings.edge if settings.entrada else None, settings.edge if settings.saida else None)


def graph_points(start: int, end: int, settings: RampSettings | RampProfile) -> list[dict]:
    """Integra o perfil de velocidade e devolve keyframes do graphdict."""
    profile = _as_profile(settings)
    span = end - start
    entry_span = (profile.entrada.plato_f + profile.entrada.rampa_f) if profile.entrada else 0
    exit_span = (profile.saida.plato_f + profile.saida.rampa_f) if profile.saida else 0
    min_span = entry_span + exit_span + 2
    if span < min_span:
        raise ValueError(f"curto demais: precisa de pelo menos {min_span} frames")

    boundaries: list[tuple[int, float, str | None]] = [
        (0, profile.entrada.pico if profile.entrada else 1.0, None)
    ]
    if profile.entrada:
        boundaries.extend(
            [
                (profile.entrada.plato_f, profile.entrada.pico, "ramp_start"),
                (entry_span, 1.0, "ramp_end"),
            ]
        )
    if profile.saida:
        exit_start = span - exit_span
        exit_end = span - profile.saida.plato_f
        boundaries.extend([(exit_start, 1.0, "ramp_start"), (exit_end, profile.saida.pico, "ramp_end")])
    boundaries.append((span, profile.saida.pico if profile.saida else 1.0, None))
    boundaries.sort(key=lambda item: item[0])

    points: list[dict] = []
    value = float(start)
    previous_x, previous_speed = boundaries[0][0], boundaries[0][1]
    points.append({"when": start, "value": round(value), "kind": "virtual_in"})
    for x, speed, kind in boundaries[1:]:
        width = x - previous_x
        if kind == "ramp_end":
            value += width * (previous_speed + speed) / 2.0
        else:
            value += width * previous_speed
        point_kind = kind or ("virtual_out" if x == span else None)
        points.append({"when": start + x, "value": round(value), "kind": point_kind})
        previous_x, previous_speed = x, speed
    return points


def _timeremap_filter(
    points: list[dict], value_max: int, *, variable_speed: bool = True,
    speed_override: float | None = None,
) -> ET.Element:
    filt = ET.Element("filter")
    effect = ET.SubElement(filt, "effect")
    for tag, value in (
        ("name", "Time Remap"),
        ("effectid", "timeremap"),
        ("effectcategory", "motion"),
        ("effecttype", "motion"),
        ("mediatype", "video"),
    ):
        _text(effect, tag, value)

    def parameter(pid: str, name: str, value: object, low: object | None = None, high: object | None = None):
        p = ET.SubElement(effect, "parameter", {"authoringApp": "PremierePro"})
        _text(p, "parameterid", pid)
        _text(p, "name", name)
        if low is not None:
            _text(p, "valuemin", low)
        if high is not None:
            _text(p, "valuemax", high)
        _text(p, "value", value)
        return p

    parameter("variablespeed", "variablespeed", 1 if variable_speed else 0, 0, 1)
    average = speed_override if speed_override is not None else (
        (points[-1]["value"] - points[0]["value"]) /
        max(1, points[-1]["when"] - points[0]["when"])
    )
    parameter("speed", "speed", f"{average * 100:.3f}", -100000, 100000)
    parameter("reverse", "reverse", "FALSE")
    parameter("frameblending", "frameblending", "FALSE")
    graph = parameter("graphdict", "graphdict", 0, 0, max(value_max, points[-1]["value"]))
    for point in points:
        key = ET.SubElement(graph, "keyframe")
        _text(key, "when", point["when"])
        _text(key, "value", point["value"])
        if point["kind"] == "virtual_in":
            _text(key, "speedvirtualkf", "TRUE")
            _text(key, "speedkfstart", "TRUE")
            _text(key, "speedkfin", "TRUE")
        elif point["kind"] == "virtual_out":
            _text(key, "speedvirtualkf", "TRUE")
            _text(key, "speedkfout", "TRUE")
            _text(key, "speedkfend", "TRUE")
        elif point["kind"] == "ramp_start":
            _text(key, "pproRampStart", "TRUE")
        elif point["kind"] == "ramp_end":
            _text(key, "pproRampEnd", "TRUE")
    interpolation = ET.SubElement(graph, "interpolation")
    _text(interpolation, "name", "FCPCurve")
    return filt


def _find_file_def(root: ET.Element, file_id: str) -> ET.Element | None:
    for file_node in root.iter("file"):
        if file_node.get("id") == file_id and len(file_node):
            return file_node
    return None


def _clip_path(clip: ET.Element, root: ET.Element) -> str:
    file_node = clip.find("file")
    if file_node is None:
        return ""
    if not len(file_node) and file_node.get("id"):
        file_node = _find_file_def(root, file_node.get("id", ""))
    return (file_node.findtext("pathurl") if file_node is not None else "") or ""


def _find_clip(root: ET.Element, track_index: int, target: dict, fps: float) -> ET.Element:
    sequence = root.find("sequence")
    if sequence is None:
        sequence = root.find("./project/children/sequence")
    if sequence is None:
        raise ValueError("XML exportado nao contem sequencia")
    tracks = sequence.findall("./media/video/track")
    if track_index < 0 or track_index >= len(tracks):
        raise ValueError(f"track V{track_index + 1} nao existe no XML")
    wanted = round(float(target["start"]) * fps)
    candidates = list(tracks[track_index].findall("clipitem"))
    if target.get("path"):
        path_tail = str(target["path"]).replace("\\", "/").lower().split("/")[-1]
        matching = [c for c in candidates if path_tail in _clip_path(c, root).lower()]
        if matching:
            candidates = matching
    if not candidates:
        raise ValueError("clipe selecionado nao apareceu no XML")
    return min(candidates, key=lambda c: abs(_int_text(c.find("start")) - wanted))


def _timeremap_effect(clip: ET.Element) -> ET.Element | None:
    for effect in clip.findall("./filter/effect"):
        if effect.findtext("effectid") == "timeremap":
            for param in effect.findall("parameter"):
                if param.findtext("parameterid") == "variablespeed" and param.findtext("value") == "1":
                    return effect
    return None


def _is_vibe_ramp(clip: ET.Element) -> bool:
    return VIBE_TAG in (clip.findtext("./logginginfo/lognote") or "") or (
        (clip.findtext("name") or "").endswith(VIBE_NAME_SUFFIX)
    )


def _is_vibe_slow(clip: ET.Element) -> bool:
    return VIBE_SLOW_TAG in (clip.findtext("./logginginfo/lognote") or "") or (
        (clip.findtext("name") or "").endswith(VIBE_SLOW_NAME_SUFFIX)
    )


def _constant_speed_changed(clip: ET.Element) -> bool:
    for effect in clip.findall("./filter/effect"):
        if effect.findtext("effectid") != "timeremap":
            continue
        params = {p.findtext("parameterid"): p.findtext("value")
                  for p in effect.findall("parameter")}
        if params.get("variablespeed") == "0":
            try:
                return abs(float(params.get("speed", "100")) - 100.0) > 1e-3
            except (TypeError, ValueError):
                return True
    return False


def _edge_from_pair(
    first: dict, second: dict, virtual_in: dict, virtual_out: dict, side: str
) -> EdgeSettings:
    rampa = second["when"] - first["when"]
    if rampa <= 0:
        raise ValueError("rampa DECUPA.VIDEO existente ficou ilegivel")
    if side == "entrada":
        plato = first["when"] - virtual_in["when"]
        denom = max(1, first["when"] - virtual_in["when"])
        peak = (first["value"] - virtual_in["value"]) / denom
    else:
        plato = virtual_out["when"] - second["when"]
        denom = max(1, virtual_out["when"] - second["when"])
        peak = (virtual_out["value"] - second["value"]) / denom
    if plato <= 0 or peak < 1.0:
        raise ValueError("rampa DECUPA.VIDEO existente ficou ilegivel")
    return EdgeSettings(round(peak * 100, 3), plato, rampa)


def _existing_profile(clip: ET.Element, domain_start: int, domain_end: int) -> RampProfile:
    effect = _timeremap_effect(clip)
    if effect is None:
        return RampProfile()
    if not _is_vibe_ramp(clip):
        raise ValueError("o clipe tem uma rampa manual; nao vou sobrescrever")
    graph = None
    for param in effect.findall("parameter"):
        if param.findtext("parameterid") == "graphdict":
            graph = param
            break
    if graph is None:
        raise ValueError("rampa DECUPA.VIDEO existente ficou ilegivel")
    points = []
    for key in graph.findall("keyframe"):
        kind = None
        if key.findtext("pproRampStart") == "TRUE":
            kind = "start"
        elif key.findtext("pproRampEnd") == "TRUE":
            kind = "end"
        points.append({"when": _int_text(key.find("when")), "value": _int_text(key.find("value")), "kind": kind})
    points.sort(key=lambda p: p["when"])
    starts = [p for p in points if p["kind"] == "start"]
    ends = [p for p in points if p["kind"] == "end"]
    if not points or len(starts) != len(ends) or not starts:
        raise ValueError("rampa DECUPA.VIDEO existente ficou ilegivel")
    virtual_in = min(points, key=lambda p: abs(p["when"] - domain_start))
    virtual_out = min(points, key=lambda p: abs(p["when"] - domain_end))
    middle = (domain_start + domain_end) / 2.0
    entrada = saida = None
    for first, second in zip(starts, ends):
        side = "entrada" if first["when"] < middle else "saida"
        edge = _edge_from_pair(first, second, virtual_in, virtual_out, side)
        if side == "entrada":
            entrada = edge
        else:
            saida = edge
    return RampProfile(entrada, saida)


def _raw_graph_points(clip: ET.Element) -> list[dict]:
    effect = _timeremap_effect(clip)
    if effect is None:
        return []
    graph = None
    for param in effect.findall("parameter"):
        if param.findtext("parameterid") == "graphdict":
            graph = param
            break
    if graph is None:
        return []
    points = []
    for key in graph.findall("keyframe"):
        kind = None
        if key.findtext("pproRampStart") == "TRUE":
            kind = "ramp_start"
        elif key.findtext("pproRampEnd") == "TRUE":
            kind = "ramp_end"
        points.append({"when": _int_text(key.find("when")), "value": _int_text(key.find("value")), "kind": kind})
    return sorted(points, key=lambda point: point["when"])


def _pair_for_side(points: list[dict], side: str, middle: float) -> tuple[dict, dict] | None:
    starts = [p for p in points if p["kind"] == "ramp_start"]
    ends = [p for p in points if p["kind"] == "ramp_end"]
    pairs = list(zip(starts, ends))
    for pair in pairs:
        is_entry = pair[0]["when"] < middle
        if (side == "entrada" and is_entry) or (side == "saida" and not is_entry):
            return pair
    return None


def _preserve_existing_points(
    generated: list[dict], clip: ET.Element, domain_start: int, domain_end: int,
    preserve_entry: bool, preserve_exit: bool,
) -> None:
    old = _raw_graph_points(clip)
    if not old:
        return
    middle = (domain_start + domain_end) / 2.0
    if preserve_entry:
        old_pair = _pair_for_side(old, "entrada", middle)
        new_pair = _pair_for_side(generated, "entrada", middle)
        if old_pair and new_pair:
            delta = old_pair[1]["value"] - new_pair[1]["value"]
            cutoff = new_pair[1]["when"]
            new_pair[0].update(when=old_pair[0]["when"], value=old_pair[0]["value"])
            new_pair[1].update(when=old_pair[1]["when"], value=old_pair[1]["value"])
            for point in generated:
                if point is not new_pair[1] and point["when"] > cutoff:
                    point["value"] += delta
    if preserve_exit:
        old_pair = _pair_for_side(old, "saida", middle)
        new_pair = _pair_for_side(generated, "saida", middle)
        if old_pair and new_pair:
            old_out = min(old, key=lambda p: abs(p["when"] - domain_end))
            new_out = generated[-1]
            ramp_delta = old_pair[1]["value"] - old_pair[0]["value"]
            plateau_delta = old_out["value"] - old_pair[1]["value"]
            new_pair[1]["value"] = new_pair[0]["value"] + ramp_delta
            new_out["value"] = new_pair[1]["value"] + plateau_delta


def _merge_profile(existing: RampProfile, request: RampSettings) -> RampProfile:
    return RampProfile(
        request.edge if request.entrada else existing.entrada,
        request.edge if request.saida else existing.saida,
    )


def _edge_weight(edge: EdgeSettings | None) -> float:
    return 0.0 if edge is None else edge.plato_f + edge.rampa_f / 2.0


def _edge_extra(edge: EdgeSettings | None) -> float:
    return 0.0 if edge is None else (edge.pico - 1.0) * _edge_weight(edge)


def _cap_profile(
    existing: RampProfile, request: RampSettings, span: int,
    available_after_in: int | None,
) -> tuple[RampProfile, bool, float]:
    """Preserva a ponta oposta e limita somente as pontas pedidas agora."""
    merged = _merge_profile(existing, request)
    if available_after_in is None:
        return merged, False, request.pico_pct
    available_extra = available_after_in - span
    if available_extra < -1:
        raise ValueError("a janela editorial ou a midia fonte nao cobre a duracao do clipe")
    locked_extra = 0.0
    if not request.entrada:
        locked_extra += _edge_extra(existing.entrada)
    if not request.saida:
        locked_extra += _edge_extra(existing.saida)
    remaining = available_extra - locked_extra
    adjustable_weight = (request.entrada + request.saida) * _edge_weight(request.edge)
    if adjustable_weight <= 0:
        return merged, False, request.pico_pct
    max_peak = 1.0 + max(0.0, remaining) / adjustable_weight
    actual_peak = min(request.pico, max_peak)
    if actual_peak < 1.01:
        raise ValueError("sem midia restante para acrescentar essa ponta; a rampa existente foi preservada")
    capped = actual_peak + 1e-6 < request.pico
    if capped:
        edge = EdgeSettings(round(actual_peak * 100, 3), request.plato_f, request.rampa_f)
        merged = RampProfile(edge if request.entrada else existing.entrada,
                             edge if request.saida else existing.saida)
    return merged, capped, round(actual_peak * 100, 3)


def _mark_vibe_ramp(clip: ET.Element) -> None:
    _mark_vibe_temporal(clip, VIBE_TAG, VIBE_NAME_SUFFIX)


def _mark_vibe_temporal(clip: ET.Element, tag: str, suffix: str) -> None:
    name = clip.find("name")
    if name is not None and not (name.text or "").endswith(suffix):
        name.text = (name.text or "clipe") + suffix
    _append_log_tag(clip, tag)


def _append_log_tag(clip: ET.Element, tag: str) -> None:
    logging = clip.find("logginginfo")
    if logging is None:
        logging = ET.SubElement(clip, "logginginfo")
    note = logging.find("lognote")
    if note is None:
        note = ET.SubElement(logging, "lognote")
    current = note.text or ""
    if tag not in current:
        note.text = (current.rstrip() + "\n" + tag).lstrip()


def _safe_rhythm_event(event: dict) -> tuple[str, str]:
    raw = str(event.get("id") or "").strip()
    if not raw:
        raise ValueError("evento de ritmo sem id")
    clean = re.sub(r"[^A-Za-z0-9_-]+", "_", raw).strip("_")
    if not clean:
        clean = "evento"
    if clean != raw or len(clean) > 48:
        digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:8]
        clean = clean[:39].rstrip("_") + "_" + digest
    return clean, "[" + VIBE_RHYTHM_EVENT_PREFIX + clean + "]"


def _expand_file(clip: ET.Element, root: ET.Element) -> None:
    file_node = clip.find("file")
    if file_node is None or len(file_node) or not file_node.get("id"):
        return
    full = _find_file_def(root, file_node.get("id", ""))
    if full is not None:
        index = list(clip).index(file_node)
        clip.remove(file_node)
        clip.insert(index, copy.deepcopy(full))


def _temporal_output_xml(
    root: ET.Element,
    source_sequence: ET.Element,
    clip: ET.Element,
    target: dict,
    track_index: int,
    timeline_duration: int,
) -> tuple[str, str]:
    """Isola o TrackItem temporal em uma sequencia video-only de igual duracao."""
    clip.find("start").text = "0"
    clip.find("end").text = str(timeline_duration)

    sequence = copy.deepcopy(source_sequence)
    sequence.set("id", "decupa-video-ramp-" + uuid.uuid4().hex)
    temp_name = str(target["temp_name"])
    sequence.find("name").text = temp_name
    token = "{" + temp_name + "}"
    clip_name = clip.find("name")
    if clip_name is not None and token not in (clip_name.text or ""):
        clip_name.text = (clip_name.text or "clipe") + " " + token
    duration_node = sequence.find("duration")
    if duration_node is not None:
        duration_node.text = str(timeline_duration)
    media = sequence.find("media")
    if media is None:
        raise ValueError("sequencia sem media")
    audio = media.find("audio")
    if audio is not None:
        media.remove(audio)
    video = media.find("video")
    if video is None:
        raise ValueError("sequencia sem video")
    tracks = video.findall("track")
    if track_index < 0 or track_index >= len(tracks):
        raise ValueError(f"track V{track_index + 1} nao existe no XML")
    for track in tracks:
        for child in list(track):
            track.remove(child)
    tracks[track_index].append(clip)

    out_root = ET.Element("xmeml", {"version": root.get("version", "5")})
    out_root.append(sequence)
    xml = ET.tostring(out_root, encoding="unicode", short_empty_elements=True)
    return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n' + xml, token


def build_temp_xml(
    root: ET.Element,
    target: dict,
    settings: RampSettings,
    fps: float,
    *,
    timeline_duration_frames: int | None = None,
    source_window_after_in: int | None = None,
    extra_log_tags: tuple[str, ...] = (),
) -> tuple[str, dict]:
    source_sequence = root.find("sequence")
    if source_sequence is None:
        source_sequence = root.find("./project/children/sequence")
    if source_sequence is None:
        raise ValueError("XML exportado nao contem sequencia")
    track_index = int(target["track"])
    source_clip = _find_clip(root, track_index, target, fps)
    clip = copy.deepcopy(source_clip)
    _expand_file(clip, root)
    for link in list(clip.findall("link")):
        clip.remove(link)
    planted_duration = _int_text(source_clip.find("end")) - _int_text(source_clip.find("start"))
    timeline_duration = (planted_duration if timeline_duration_frames is None
                         else int(timeline_duration_frames))
    if timeline_duration < 1:
        raise ValueError("clipe sem duracao na timeline")
    domain_start = _int_text(source_clip.find("in"))
    domain_end = (domain_start + timeline_duration if timeline_duration_frames is not None
                  else _int_text(source_clip.find("out"), domain_start + timeline_duration))
    if domain_end <= domain_start:
        domain_end = domain_start + timeline_duration
    existing = _existing_profile(source_clip, domain_start, domain_end)

    file_node = clip.find("file")
    file_frames = _int_text(file_node.find("duration") if file_node is not None else None)
    sequence_rate = source_sequence.find("rate")
    file_rate = file_node.find("rate") if file_node is not None else None
    file_fps = _rate_fps(file_rate, fps)
    available = round(file_frames * fps / file_fps) if file_frames else 0
    physical_after_in = max(0, available - domain_start) if available else None
    limits = [limit for limit in (physical_after_in, source_window_after_in)
              if limit is not None]
    available_after_in = min(limits) if limits else None
    profile, capped, actual_peak = _cap_profile(
        existing, settings, domain_end - domain_start, available_after_in)
    points = graph_points(domain_start, domain_end, profile)
    _preserve_existing_points(points, source_clip, domain_start, domain_end,
                              bool(existing.entrada and not settings.entrada),
                              bool(existing.saida and not settings.saida))

    for filt in list(clip.findall("filter")):
        effect = filt.find("effect")
        if effect is not None and effect.findtext("effectid") == "timeremap":
            clip.remove(filt)
    clip.append(_timeremap_filter(points, available or points[-1]["value"]))
    _mark_vibe_ramp(clip)
    for tag in extra_log_tags:
        _append_log_tag(clip, tag)
    xml, token = _temporal_output_xml(
        root, source_sequence, clip, target, track_index, timeline_duration)
    return xml, {
        "temp_name": str(target["temp_name"]),
        "token": token,
        "track": track_index,
        "start": float(target["start"]),
        "end": float(target["end"]),
        # `end` e o fim real do TrackItem reencontrado. O adapter agora emite
        # boundaries frame-exatos; ainda usamos o TrackItem real como verdade
        # da duracao esperada do clone.
        "expected_end": float(target["end"]),
        "plant_end": float(target.get("plant_end", target["end"])),
        "path": str(target.get("expected_path") or target.get("path") or ""),
        "nodeId": str(target.get("expected_nodeId") or target.get("nodeId") or ""),
        "duration_frames": timeline_duration,
        "planted_duration_frames": planted_duration,
        "source_limit_frames": available_after_in,
        "points": points,
        "actual_peak_pct": actual_peak,
        "capped": capped,
        "preserved_entry": bool(existing.entrada and not settings.entrada),
        "preserved_exit": bool(existing.saida and not settings.saida),
    }


def _constant_points(start: int, end: int, speed: float) -> list[dict]:
    span = end - start
    if span < 1:
        raise ValueError("clipe sem duracao para slow motion")
    source_end = round(start + span * speed)
    return [
        {"when": start, "value": start, "kind": "virtual_in"},
        # XMEML separa o domínio temporal (when) do cursor de fonte (value).
        # Em slow constante o clipe continua ocupando todo o slot, embora leia
        # apenas `span * speed` frames da mídia.
        {"when": end, "value": source_end, "kind": "virtual_out"},
    ]


def _rhythm_params(event: dict) -> tuple[str, dict]:
    params = event.get("params") if isinstance(event.get("params"), dict) else event
    tipo = str(event.get("tipo") or params.get("tipo") or "")
    if tipo not in {"speed_ramp_linear", "slowmo_constante"}:
        raise ValueError(f"evento de ritmo nao suportado: {tipo or 'vazio'}")
    if params.get("reverso") or params.get("boomerang"):
        raise ValueError("reverso/boomerang nao sao permitidos")
    return tipo, params


def _timeline_duration_from_target(target: dict, fps: float, fallback: int) -> int:
    try:
        start = target.get("timeline_start", target["start"])
        end = target.get("timeline_end", target["end"])
        duration = int(round((float(end) - float(start)) * fps))
    except (KeyError, TypeError, ValueError):
        duration = fallback
    return duration if duration > 0 else fallback


def _source_window_after_in(target: dict, fps: float) -> int | None:
    """Converte a janela editorial em frames relativos, sem arredondar o in absoluto."""
    if target.get("source_in") is None or target.get("source_out") is None:
        return None
    try:
        return max(0, int(round(
            (float(target["source_out"]) - float(target["source_in"])) * fps)))
    except (TypeError, ValueError):
        raise ValueError("janela editorial de fonte invalida")


def build_rhythm_temp_xml(
    root: ET.Element, target: dict, event: dict, fps: float, *, allow_optical_flow: bool = False
) -> tuple[str, dict]:
    """Converte um evento do Diretor no mesmo TrackItem video-only usado pela LIVRE."""
    tipo, params = _rhythm_params(event)
    track_index = int(target["track"])
    source_sequence = root.find("sequence")
    if source_sequence is None:
        source_sequence = root.find("./project/children/sequence")
    if source_sequence is None:
        raise ValueError("XML exportado nao contem sequencia")
    source_clip = _find_clip(root, track_index, target, fps)
    event_id, event_tag = _safe_rhythm_event(event)
    if event_tag in (source_clip.findtext("./logginginfo/lognote") or ""):
        return "", {
            "already_applied": True, "event_id": event_id, "event_tag": event_tag,
            "track": track_index, "start": float(target["start"]),
            "end": float(target["end"]),
            "expected_end": float(target["end"]),
            "plant_end": float(target.get("plant_end", target["end"])),
            "path": str(target.get("expected_path") or target.get("path") or ""),
            "nodeId": str(target.get("expected_nodeId") or target.get("nodeId") or ""),
        }
    planted_duration = _int_text(source_clip.find("end")) - _int_text(source_clip.find("start"))
    timeline_duration = _timeline_duration_from_target(target, fps, planted_duration)
    if timeline_duration < 1:
        raise ValueError("clipe sem duracao na timeline")
    editorial_after_in = _source_window_after_in(target, fps)

    if tipo == "speed_ramp_linear":
        if str(params.get("interpolacao") or "linear") != "linear":
            raise ValueError("speed ramp do Diretor deve ser linear")
        ponta = str(params.get("ponta") or "")
        if ponta not in {"in", "out"}:
            raise ValueError("speed ramp do Diretor deve ser IN ou OUT")
        base = float(params.get("velocidade_base", 1.0))
        if abs(base - 1.0) > 1e-3:
            raise ValueError("velocidade base diferente de 100% ainda nao e suportada")
        extremo = float(params.get("velocidade_extremo", 1.15))
        transicao_frac = float(params.get("transicao_frac", 0.25))
        rampa_f = int(params.get("rampa_f") or round(timeline_duration * transicao_frac))
        settings = normalize_settings({
            "pico_pct": extremo * 100.0,
            "plato_f": int(params.get("plato_f") or 2),
            "rampa_f": max(1, rampa_f),
            "ponta": "entrada" if ponta == "in" else "saida",
        })
        if _is_vibe_slow(source_clip) or _constant_speed_changed(source_clip):
            raise ValueError("o clipe ja tem slow motion constante; nao vou sobrescrever com rampa")
        # O plantio guarda a janela editorial, que pode ser menor ou maior que o
        # slot. O graphdict sempre usa a duracao final; o gate nao le alem dela.
        ramp_root = copy.deepcopy(root)
        xml, meta = build_temp_xml(
            ramp_root, target, settings, fps,
            timeline_duration_frames=timeline_duration,
            source_window_after_in=editorial_after_in,
            extra_log_tags=(event_tag,),
        )
        meta.update({"tipo": tipo, "optical_flow": False, "name_suffix": VIBE_NAME_SUFFIX,
                     "event_id": event_id, "event_tag": event_tag,
                     "already_applied": False})
        return xml, meta

    speed = float(params.get("velocidade", 0.5))
    if not 0.05 <= speed < 1.0:
        raise ValueError("slow motion constante deve ficar entre 5% e menos de 100%")
    optical_requested = bool(params.get("optical_flow"))
    if optical_requested and not allow_optical_flow:
        raise ValueError("Optical Flow nao foi autorizado para esta montagem")
    if optical_requested:
        raise ValueError("Optical Flow ainda nao tem transporte XML comprovado; evento nao aplicado")

    clip = copy.deepcopy(source_clip)
    _expand_file(clip, root)
    for link in list(clip.findall("link")):
        clip.remove(link)
    for filt in list(clip.findall("filter")):
        effect = filt.find("effect")
        if effect is not None and effect.findtext("effectid") == "timeremap":
            variable = next((p.findtext("value") for p in effect.findall("parameter")
                             if p.findtext("parameterid") == "variablespeed"), "0")
            if variable == "1":
                raise ValueError("o clipe ja tem velocidade variavel; slow motion nao foi sobreposto")
            if _is_vibe_slow(source_clip) or _constant_speed_changed(source_clip):
                raise ValueError("o clipe ja tem slow motion constante; nao vou sobrescrever")
            clip.remove(filt)
    domain_start = _int_text(source_clip.find("in"))
    domain_end = domain_start + timeline_duration
    points = _constant_points(domain_start, domain_end, speed)
    file_node = clip.find("file")
    file_frames = _int_text(file_node.find("duration") if file_node is not None else None)
    file_fps = _rate_fps(file_node.find("rate") if file_node is not None else None, fps)
    available = round(file_frames * fps / file_fps) if file_frames else None
    physical_after_in = max(0, available - domain_start) if available is not None else None
    limits = [limit for limit in (physical_after_in, editorial_after_in)
              if limit is not None]
    source_limit = min(limits) if limits else None
    consumed = points[-1]["value"] - domain_start
    if source_limit is not None and consumed > source_limit:
        raise ValueError("a janela editorial ou a midia fonte nao cobre o slow motion")
    clip.find("out").text = str(points[-1]["value"])
    clip.append(_timeremap_filter(
        points, available or points[-1]["value"],
        variable_speed=False, speed_override=speed))
    _mark_vibe_temporal(clip, VIBE_SLOW_TAG, VIBE_SLOW_NAME_SUFFIX)
    _append_log_tag(clip, event_tag)
    xml, token = _temporal_output_xml(
        root, source_sequence, clip, target, track_index, timeline_duration)
    return xml, {
        "temp_name": str(target["temp_name"]), "token": token,
        "track": track_index, "start": float(target["start"]), "end": float(target["end"]),
        "expected_end": float(target["end"]),
        "plant_end": float(target.get("plant_end", target["end"])),
        "path": str(target.get("expected_path") or target.get("path") or ""),
        "nodeId": str(target.get("expected_nodeId") or target.get("nodeId") or ""),
        "duration_frames": timeline_duration, "planted_duration_frames": planted_duration,
        "source_limit_frames": source_limit, "points": points,
        "actual_speed_pct": round(speed * 100.0, 3), "capped": False,
        "tipo": tipo, "optical_flow": False, "name_suffix": VIBE_SLOW_NAME_SUFFIX,
        "event_id": event_id, "event_tag": event_tag, "already_applied": False,
    }


def run(job: dict) -> dict:
    export_path = Path(job["export_xml"])
    output_dir = Path(job["output_dir"])
    output_dir.mkdir(parents=True, exist_ok=True)
    root = ET.parse(export_path).getroot()
    fps = float(job["fps"])
    rhythm_event = job.get("rhythm_event")
    settings = None if rhythm_event else normalize_settings(job.get("settings", {}))
    output_prefix = str(job.get("output_prefix") or "vibe_ramp")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,48}", output_prefix):
        raise ValueError("prefixo de arquivo temporario invalido")
    generated, skipped = [], []
    for index, target in enumerate(job.get("targets", [])):
        try:
            if rhythm_event:
                xml, meta = build_rhythm_temp_xml(
                    root, target, rhythm_event, fps,
                    allow_optical_flow=bool(job.get("allow_optical_flow", False)))
            else:
                xml, meta = build_temp_xml(root, target, settings, fps)
            if meta.get("already_applied"):
                reconciled = dict(meta)
                reconciled.update({"name": target.get("name", "clipe"),
                                   "reason": "evento de ritmo ja aplicado"})
                skipped.append(reconciled)
                continue
            path = output_dir / f"{output_prefix}_{index + 1}_{uuid.uuid4().hex[:8]}.xml"
            path.write_text(xml, encoding="utf-8")
            meta["xml"] = str(path)
            meta["name"] = target.get("name", "clipe")
            generated.append(meta)
        except Exception as exc:  # erro por clipe nao derruba o lote
            skipped.append({"name": target.get("name", "clipe"), "reason": str(exc)})
    return {"generated": generated, "skipped": skipped,
            "settings": settings.__dict__ if settings else None,
            "rhythm_type": (rhythm_event or {}).get("tipo") if rhythm_event else None}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("job_json")
    args = parser.parse_args(argv)
    try:
        job = json.loads(Path(args.job_json).read_text(encoding="utf-8"))
        result = run(job)
        print("RESUMO " + json.dumps(result, ensure_ascii=False))
        for item in result["generated"]:
            print("XML " + item["xml"])
        return 0
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
