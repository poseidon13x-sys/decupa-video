# -*- coding: utf-8 -*-
"""Métricas de qualidade dos rascunhos do Diretor (regressão da v3).

Uso: py -3.12 -m brain.editar.metricas_diretor <pasta_rascunhos> [manifest.json]

Lê RASCUNHO_*_clips.json e reporta, POR RASCUNHO:
  - repetições: (src,in,out) idênticos usados >1× (meta 0) e arquivos >1× (meta 0);
  - pares adjacentes com mesmo tema+sujeito (meta 0) — precisa do manifest p/ tags;
  - cortes/min;
  - % fala exposta (institucional): fração do tempo de V1-fala SEM B-roll de V2 por cima.
Sai com código 1 se alguma meta dura (repetição de take) falhar."""
import json
import os
import sys
import glob
from collections import Counter


def _base(o):
    return os.path.basename(str(o).replace("\\", "/"))


def _tags_por_src(manifest_path):
    if not manifest_path or not os.path.exists(manifest_path):
        return {}
    man = json.load(open(manifest_path, encoding="utf-8"))
    out = {}
    for t in man.get("takes", []):
        out[t["src"]] = (t.get("tema"), t.get("sujeito"))
    return out


def _pct_fala_exposta(clips, fps):
    """Institucional: clips vêm com 'track' (após o sobe-1-track: fala=V2/track1,
    B-roll=V3/track2) e 'audio'. Mede quanto do tempo de fala fica descoberto."""
    fala = [c for c in clips if c.get("audio") == "fala"]
    broll = [c for c in clips if c.get("audio") != "fala"
             and c.get("track", 0) > min((x.get("track", 0) for x in clips), default=0)]
    if not fala:
        return None
    dur_fala = sum(max(0.0, c["out"] - c["in"]) if "out" in c and "in" in c else 0 for c in fala)
    # aproxima por sobreposição no eixo START da timeline
    def _span(c):
        s = c.get("start", 0.0)
        d = (c.get("out", 0) - c.get("in", 0))
        return (s, s + d)
    falaspans = [_span(c) for c in fala]
    brollspans = [_span(c) for c in broll]
    coberto = 0.0
    total = 0.0
    for (a, b) in falaspans:
        total += (b - a)
        # subtrai as partes cobertas por qualquer broll
        cuts = []
        for (c, d) in brollspans:
            lo, hi = max(a, c), min(b, d)
            if hi > lo:
                cuts.append((lo, hi))
        cuts.sort()
        cur = a
        for (lo, hi) in cuts:
            if lo > cur:
                cur = max(cur, lo)
            coberto += max(0.0, hi - max(cur, lo))
            cur = max(cur, hi)
    exposto = max(0.0, total - coberto)
    return (exposto / total * 100.0) if total > 0 else None


def analisar(pasta, manifest_path=None):
    tags = _tags_por_src(manifest_path)
    falhou = False
    arqs = sorted(glob.glob(os.path.join(pasta, "RASCUNHO_*_clips.json")))
    if not arqs:
        print("nenhum RASCUNHO_*_clips.json em", pasta)
        return 1
    for p in arqs:
        d = json.load(open(p, encoding="utf-8"))
        clips = d.get("clips", [])
        fps = float(d.get("fps") or 30.0)
        nome = os.path.basename(p)
        # separa broll (track do topo) do resto p/ métricas de repetição de VÍDEO
        srcs = [_base(c.get("orig")) for c in clips]
        take_key = Counter((_base(c.get("orig")), round(c.get("in", 0), 3),
                            round(c.get("out", 0), 3)) for c in clips)
        rep_take = sum(v - 1 for v in take_key.values() if v > 1)
        rep_arq = sum(v - 1 for v in Counter(srcs).values() if v > 1)
        # pares adjacentes mesmo tema+sujeito (ordena por start dentro de cada track)
        adj = 0
        if tags:
            portrack = {}
            for c in clips:
                portrack.setdefault(c.get("track", 0), []).append(c)
            for tr, cs in portrack.items():
                cs = sorted(cs, key=lambda c: c.get("start", 0))
                for a, b in zip(cs, cs[1:]):
                    ka = tags.get(os.path.splitext(_base(a.get("orig")))[0])
                    kb = tags.get(os.path.splitext(_base(b.get("orig")))[0])
                    if ka and kb and ka[0] and ka == kb:
                        adj += 1
        dur = max((c.get("start", 0) + (c.get("out", 0) - c.get("in", 0)) for c in clips), default=0)
        cpm = (len(clips) / dur * 60.0) if dur > 0 else 0
        pexp = _pct_fala_exposta(clips, fps)
        print("== %s: %d clipes | %d arquivos distintos" % (nome, len(clips), len(set(srcs))))
        print("   repeticao TAKE: %d (meta 0) | repeticao ARQUIVO: %d (meta 0)" % (rep_take, rep_arq))
        print("   pares adjacentes mesmo tema+sujeito: %d (meta 0)" % adj)
        print("   cortes/min: %.1f | dur %.1fs" % (cpm, dur))
        if pexp is not None:
            print("   %% fala exposta (pessoa aparece): %.0f%% (meta 30-40)" % pexp)
        if rep_take > 0:
            falhou = True
    return 1 if falhou else 0


if __name__ == "__main__":
    pasta = sys.argv[1] if len(sys.argv) > 1 else "."
    man = sys.argv[2] if len(sys.argv) > 2 else None
    sys.exit(analisar(pasta, man))
