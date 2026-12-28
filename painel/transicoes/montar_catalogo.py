# -*- coding: utf-8 -*-
"""Monta a biblioteca de Transições do painel com os SEUS vídeos e sons.

1. Ponha os vídeos em lib/overlays (.mp4 ou .mov) e os sons em lib/sfx (.wav ou .mp3).
2. Rode:  python montar_catalogo.py
3. Feche e abra o painel.

Subpastas de lib/overlays viram filtro no painel (ex.: luz, glitch, film, abstrato, liquid).
Precisa de ffmpeg no PATH e do numpy, que o INSTALAR.md já coloca. Os originais não são alterados.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np

AQUI = Path(__file__).resolve().parent
VIDEO, SOM = (".mp4", ".mov"), (".wav", ".mp3")
CATEGORIAS = {"impacto": ("impact", "hit", "boom"), "click": ("click", "clique"), "riser": ("riser", "subida")}
TAXA = 48000


def sondar(p):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration",
                        "-of", "json", str(p)], capture_output=True, text=True, encoding="utf-8")
    d = json.loads(r.stdout or "{}")
    dur = float(d.get("format", {}).get("duration") or 0)
    if r.returncode or dur <= 0:
        raise ValueError("não consegui ler o arquivo")
    return dur, d.get("streams", [])


def video(p, raiz, ident):
    dur, faixas = sondar(p)
    v = next((f for f in faixas if f.get("codec_type") == "video"), None)
    if not v:
        raise ValueError("não tem imagem")
    mini = raiz / "thumbs" / (ident + ".jpg")
    mini.parent.mkdir(exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "%.3f" % (dur / 2), "-i", str(p), "-frames:v", "1",
                    "-vf", "scale=320:-2", str(mini)], check=True)
    sub = p.parent.name.casefold()
    return {"id": ident, "file": p.relative_to(raiz).as_posix(), "thumb": "thumbs/%s.jpg" % ident, "dur": round(dur, 3),
            "w": v["width"], "h": v["height"], "tags": [sub if sub != "overlays" else "abstrato"], "licenca": "propria"}


def som(p, raiz, ident):
    dur, _ = sondar(p)
    pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", str(p), "-ac", "1", "-ar", str(TAXA), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    x = np.abs(np.frombuffer(pcm, np.float32))
    nome = p.stem.casefold()
    cat = next((c for c, ps in CATEGORIAS.items() if any(q in nome for q in ps)), "whoosh")
    return {"id": ident, "file": p.relative_to(raiz).as_posix(), "dur": round(dur, 3), "categoria": cat, "grupo": "transicao",
            "attack": round(float(x.argmax()) / TAXA, 3) if len(x) else 0.0,  # ponto mais forte: cai em cima do corte
            "desc": p.stem.replace("_", " "), "licenca": "propria"}


def montar(raiz=AQUI):
    raiz, cat, usados = Path(raiz), {"overlays": [], "sfx": []}, set()
    for chave, exts, ler in (("overlays", VIDEO, video), ("sfx", SOM, som)):
        pasta = raiz / "lib" / chave
        pasta.mkdir(parents=True, exist_ok=True)
        for p in sorted(q for q in pasta.rglob("*") if q.suffix.lower() in exts and not q.name.startswith(".")):
            ident, n = p.stem, 2
            while ident.casefold() in usados:
                ident, n = "%s_%d" % (p.stem, n), n + 1
            usados.add(ident.casefold())
            try:
                cat[chave].append(ler(p, raiz, ident))
            except (ValueError, subprocess.CalledProcessError) as e:
                print("pulei %s: %s" % (p.name, e))
    if not cat["overlays"] or not cat["sfx"]:
        sys.exit("Faltou material: achei %d vídeo(s) e %d som(ns). O painel precisa de pelo menos um de cada.\n"
                 "Vídeos: %s\nSons: %s" % (len(cat["overlays"]), len(cat["sfx"]),
                                          raiz / "lib" / "overlays", raiz / "lib" / "sfx"))
    destino = raiz / "catalogo_transicoes.json"
    tmp = destino.with_suffix(".tmp")
    tmp.write_text(json.dumps(cat, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, destino)
    return cat


if __name__ == "__main__":
    for s in (sys.stdout, sys.stderr):
        s.reconfigure(encoding="utf-8", errors="replace")
    c = montar()
    print("Biblioteca pronta: %d vídeos e %d sons. Feche e abra o painel." % (len(c["overlays"]), len(c["sfx"])))
