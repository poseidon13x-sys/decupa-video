"""Diagnóstico visual de decupagem — pra CALIBRAR o preset "bruto" no material real
sem chutar número (o usuário JULGA, a IA mede).

Roda o motor num ou mais clipes e gera um `diagnostico.html` (tema escuro) com, por
clipe, uma FAIXA horizontal mostrando:
  - a curva de MAGNITUDE de movimento (o que o coalescedor enxerga);
  - zonas ESTÁTICAS sombreadas (cinza);
  - a intensidade de PARALLAX (banda no topo — alto = órbita/gimbal);
  - as FRONTEIRAS de take propostas (linhas), com o motivo inferido (corte/pausa/inversão);
  - cada take colorido por veredito (verde=bom, vermelho=descartado) + thumbnail.

O usuário abre no navegador, aponta onde o motor errou ("essa órbita foi cortada",
"isso são 2 takes"), e a gente ajusta static_threshold/pause_min/reversal_dip/
parallax_lock/min_take até bater no olho dele.

Uso:
    py -3.12 brain/diagnostico.py <clipe1> [<clipe2> ...] [--preset bruto] [--out saida.html]
Passe o PROXY (mais rápido) ou o original — tanto faz pro diagnóstico.
"""
import base64
import json
import os
import sys

import cv2

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from brain.of.presets import load_preset
from brain.of.flow import analisar_fluxo
from brain.of.shotcut import detectar_shots
from brain.of.coalescer import montar_takes, _parallax
from brain.of.motion import _smooth
from brain.of.verdict import julgar

TARGET_SAMPLE_FPS = 12
W, H = 1000, 150          # dimensões da faixa (SVG)
PAD_T, BAND = 22, 10      # topo (parallax band) e altura da band


def analisar(path, preset):
    shots = detectar_shots(path)
    flow = analisar_fluxo(path, preset["flow_scale"], preset["flow_step"],
                          target_fps=TARGET_SAMPLE_FPS)
    takes = montar_takes(flow, shots, preset)
    frames = flow["frames"]
    fps = flow["fps"] or 24.0
    sm = _smooth(frames, preset.get("smoothing_window", 3))
    t = [f["frame_index"] / fps for f in sm]
    mag = [f["magnitude"] for f in sm]
    par = [_parallax(f) for f in sm]
    moving = [m >= preset["static_threshold"] for m in mag]
    for tk in takes:
        v = julgar(tk, preset, blur=None)   # gate de blur fica pro run real
        tk["veredito"], tk["motivo"] = v["veredito"], v["motivo"]
    dur = (frames[-1]["frame_index"] / fps + 1.0 / fps) if frames else 0.0
    return {"path": path, "shots": shots, "takes": takes, "t": t, "mag": mag,
            "par": par, "moving": moving, "fps": fps, "dur": max(dur, 1e-6)}


def _motivo(prev_out, this_in, shots, eps):
    if prev_out is None:
        return "início"
    for (a, _b) in shots:
        if a > 0 and abs(this_in - a) <= eps:
            return "corte"
    if (this_in - prev_out) > eps:
        return "pausa"
    return "inversão"


def _thumb(path, tsec, w=150):
    try:
        cap = cv2.VideoCapture(str(path))
        fps = cap.get(cv2.CAP_PROP_FPS) or 24.0
        cap.set(cv2.CAP_PROP_POS_FRAMES, max(0, int(tsec * fps)))
        ok, fr = cap.read()
        cap.release()
        if not ok:
            return ""
        h = max(1, int(fr.shape[0] * w / fr.shape[1]))
        fr = cv2.resize(fr, (w, h))
        ok, buf = cv2.imencode(".jpg", fr, [cv2.IMWRITE_JPEG_QUALITY, 68])
        return "data:image/jpeg;base64," + base64.b64encode(buf).decode() if ok else ""
    except Exception:
        return ""


def _svg(d):
    dur = d["dur"]
    def x(ts): return ts / dur * W
    maxmag = max(d["mag"]) or 1.0
    maxpar = max(d["par"]) or 1.0
    y0, y1 = PAD_T + BAND, H - 14

    def y(m): return y1 - (m / maxmag) * (y1 - y0)

    parts = [f'<svg viewBox="0 0 {W} {H}" width="100%" preserveAspectRatio="none">']
    parts.append(f'<rect x="0" y="0" width="{W}" height="{H}" fill="#141416"/>')

    # zonas estáticas (cinza) + banda de parallax (laranja translúcido)
    for i in range(len(d["t"]) - 1):
        xa, xb = x(d["t"][i]), x(d["t"][i + 1])
        if not d["moving"][i]:
            parts.append(f'<rect x="{xa:.1f}" y="{y0}" width="{max(0.5, xb-xa):.1f}" '
                         f'height="{y1-y0}" fill="#2a2a2e"/>')
        op = min(0.9, d["par"][i] / maxpar)
        parts.append(f'<rect x="{xa:.1f}" y="{PAD_T}" width="{max(0.5, xb-xa):.1f}" '
                     f'height="{BAND}" fill="#ff7a3c" opacity="{op:.2f}"/>')

    # takes: retângulo por veredito
    for tk in d["takes"]:
        xa, xb = x(tk["in"]), x(tk["out"])
        col = "#2f6d3a" if tk["veredito"] == "bom" else "#6d2f34"
        parts.append(f'<rect x="{xa:.1f}" y="{y0}" width="{max(1,xb-xa):.1f}" '
                     f'height="{y1-y0}" fill="{col}" opacity="0.35"/>')

    # curva de magnitude
    pts = " ".join(f"{x(d['t'][i]):.1f},{y(d['mag'][i]):.1f}" for i in range(len(d["t"])))
    parts.append(f'<polyline points="{pts}" fill="none" stroke="#ece6da" stroke-width="1.2"/>')

    # linha do static_threshold (referência)
    # (marcada pela transição das zonas cinzas; sem número aqui pra não poluir)

    # fronteiras + motivo
    prev_out = None
    for tk in d["takes"]:
        xi = x(tk["in"])
        mot = _motivo(prev_out, tk["in"], d["shots"], eps=0.2)
        color = {"corte": "#7ab8ff", "pausa": "#9a9a9f", "inversão": "#ffce8a",
                 "início": "#555"}.get(mot, "#fff")
        parts.append(f'<line x1="{xi:.1f}" y1="{PAD_T}" x2="{xi:.1f}" y2="{y1}" '
                     f'stroke="{color}" stroke-width="1.4" stroke-dasharray="3,2"/>')
        parts.append(f'<text x="{xi+2:.1f}" y="{PAD_T-8}" fill="{color}" '
                     f'font-size="9">{mot}</text>')
        prev_out = tk["out"]
    parts.append("</svg>")
    return "".join(parts)


def _bloco(d):
    nome = os.path.basename(d["path"])
    bons = sum(1 for t in d["takes"] if t["veredito"] == "bom")
    ruins = len(d["takes"]) - bons
    thumbs = []
    for i, tk in enumerate(d["takes"], 1):
        mid = (tk["in"] + tk["out"]) / 2
        img = _thumb(d["path"], mid)
        cls = "bom" if tk["veredito"] == "bom" else "ruim"
        cap = (f'#{i} · {tk["in"]:.1f}–{tk["out"]:.1f}s ({tk["out"]-tk["in"]:.1f}s)<br>'
               f'{tk["motion_type"]} · {tk["veredito"]}'
               + (f' ({tk["motivo"]})' if tk["veredito"] == "ruim" else ''))
        thumbs.append(f'<figure class="{cls}"><img src="{img}"/><figcaption>{cap}'
                      f'</figcaption></figure>')
    return (
        f'<section><h2>{nome} <span class="meta">{d["dur"]:.1f}s · '
        f'{len(d["takes"])} takes · {bons} bons / {ruins} descartados</span></h2>'
        f'<div class="strip">{_svg(d)}</div>'
        f'<div class="thumbs">{"".join(thumbs)}</div></section>'
    )


_CSS = """
*{box-sizing:border-box} body{margin:0;background:#111113;color:#d8d8da;
font-family:"Segoe UI",system-ui,sans-serif;font-size:13px;padding:18px}
h1{font-size:17px;color:#ece6da;margin:0 0 4px} .sub{color:#9a9a9f;margin:0 0 18px}
section{margin:0 0 26px;border:1px solid #2a2a2e;border-radius:8px;padding:12px 14px;background:#161618}
h2{font-size:14px;margin:0 0 8px;color:#ece6da} h2 .meta{font-size:11px;color:#9a9a9f;font-weight:400;margin-left:8px}
.strip{border:1px solid #2a2a2e;border-radius:5px;overflow:hidden;height:150px}
.legend{font-size:11px;color:#9a9a9f;margin:6px 0 10px}
.legend b{font-weight:600} .legend .c{display:inline-block;width:10px;height:10px;border-radius:2px;margin:0 3px -1px 10px}
.thumbs{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
figure{margin:0;width:150px;font-size:10px;color:#b8b8bc}
figure img{width:150px;display:block;border-radius:4px;border:2px solid #2f6d3a}
figure.ruim img{border-color:#6d2f34}
figcaption{margin-top:3px;line-height:1.3}
"""

_LEGEND = ('<div class="legend"><b>Faixa:</b> curva branca = magnitude de movimento · '
           'cinza = estático · <span class="c" style="background:#ff7a3c"></span>banda laranja = parallax (alto=órbita) · '
           'linhas: <span style="color:#7ab8ff">corte</span> / '
           '<span style="color:#9a9a9f">pausa</span> / '
           '<span style="color:#ffce8a">inversão</span></div>')


def gerar_html(dados, preset_nome):
    blocos = "".join(_bloco(d) for d in dados)
    return (f'<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">'
            f'<title>Diagnóstico de decupagem</title><style>{_CSS}</style></head><body>'
            f'<h1>Diagnóstico de decupagem</h1>'
            f'<p class="sub">preset <b>{preset_nome}</b> · aponte onde o motor errou; '
            f'os limiares se ajustam a partir disso.</p>{_LEGEND}{blocos}</body></html>')


def _payload(d):
    """Serializa um clipe analisado pra JSON que as UIs (pool/diagnóstico) consomem.
    O preview mp4 tem o MESMO timeline do proxy, então os segundos de in/out batem."""
    base = os.path.splitext(os.path.basename(d["path"]))[0]
    if base.lower().endswith("_proxy"):
        base = base[:-6]
    return {
        "nome": os.path.basename(d["path"]),
        "preview": f"previews/{base}.mp4",
        "fps": d["fps"], "dur": d["dur"], "shots": d["shots"],
        "t": [round(x, 3) for x in d["t"]],
        "mag": [round(x, 4) for x in d["mag"]],
        "par": [round(x, 4) for x in d["par"]],
        "moving": [1 if m else 0 for m in d["moving"]],
        "takes": d["takes"],
    }


def main():
    args = list(sys.argv[1:])
    preset_nome = "bruto"
    out = None
    dados_path = None
    no_html = False
    clipes = []
    i = 0
    while i < len(args):
        if args[i] == "--preset":
            preset_nome = args[i + 1]; i += 2
        elif args[i] == "--out":
            out = args[i + 1]; i += 2
        elif args[i] == "--dados":
            dados_path = args[i + 1]; i += 2
        elif args[i] == "--no-html":
            no_html = True; i += 1
        else:
            clipes.append(args[i]); i += 1
    if not clipes:
        print("uso: diagnostico.py <clipe...> [--preset bruto] [--out x.html] [--dados x.json] [--no-html]")
        return
    if out is None and not no_html and not dados_path:
        out = os.path.join(os.getcwd(), "diagnostico.html")
    preset = load_preset(preset_nome)
    dados = []
    for c in clipes:
        print(f"analisando {os.path.basename(c)}…", flush=True)
        dados.append(analisar(c, preset))
    if out and not no_html:
        with open(out, "w", encoding="utf-8") as f:
            f.write(gerar_html(dados, preset_nome))
        print(f"OK: {out}")
    if dados_path:
        with open(dados_path, "w", encoding="utf-8") as f:
            json.dump([_payload(d) for d in dados], f, ensure_ascii=False)
        print(f"OK dados: {dados_path}")


if __name__ == "__main__":
    main()
