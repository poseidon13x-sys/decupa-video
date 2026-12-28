# -*- coding: utf-8 -*-
"""M1 — Relatório HTML LEIGO (pt-BR) do fingerprint. Offline, tema escuro, sem libs.

Um card por TIPO (a assinatura agregada) + um card por VÍDEO. Todos os números viram
frases que o dono lê em 2 min ("você repete a mesma duração no máx. 2 cortes seguidos").
"""
from __future__ import annotations

import html
import json
from datetime import datetime
from typing import Any

TITULO = "Fingerprint de montagem — a assinatura medida"

CSS = """
:root{--bg:#0d1117;--card:#161b22;--card2:#1c2330;--ink:#e6edf3;--dim:#9aa7b4;
--acc:#58a6ff;--good:#3fb950;--warn:#d29922;--bad:#f85149;--line:#30363d}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);
font:15px/1.55 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif}
.wrap{max-width:1100px;margin:0 auto;padding:28px 18px 80px}
h1{font-size:26px;margin:0 0 4px}
h2{font-size:19px;margin:34px 0 12px;border-bottom:1px solid var(--line);padding-bottom:6px}
.sub{color:var(--dim);margin:0 0 18px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 18px}
.card.tipo{background:var(--card2);border-color:#2b3648}
.card h3{margin:0 0 4px;font-size:17px}
.card .meta{color:var(--dim);font-size:12.5px;margin:0 0 10px}
.frase{margin:7px 0;padding-left:22px;position:relative}
.frase:before{content:"›";position:absolute;left:6px;color:var(--acc);font-weight:700}
.kpis{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 4px}
.kpi{background:#0b1220;border:1px solid var(--line);border-radius:8px;padding:6px 10px;font-size:12.5px}
.kpi b{color:var(--acc);font-size:15px;display:block}
.b-good{color:var(--good)}.b-warn{color:var(--warn)}.b-bad{color:var(--bad)}
.legenda{color:var(--dim);font-size:12.5px;margin-top:6px}
.note{background:#12202e;border-left:3px solid var(--acc);padding:10px 14px;border-radius:6px;
margin:14px 0;color:#cfe3f5;font-size:13.5px}
code{background:#0b1220;padding:1px 5px;border-radius:4px;font-size:12.5px}
"""


def _f(x, n=1):
    try:
        return f"{float(x):.{n}f}"
    except Exception:
        return str(x)


def _pct(x):
    return f"{round(float(x) * 100)}%"


def _card_tipo(dna: dict[str, Any]) -> str:
    d = dna["duracoes"]
    r = dna["repeticao"]
    b = dna["bursts"]
    h = dna["heroes"]
    mt = dna["microtiming"]
    arco = dna["arco"]
    resp = dna["respiros"]
    tercos = arco["densidade_por_terco_cpm"]
    frases = []
    frases.append(f"Você <b>varia bastante</b> a duração dos cortes: índice de variação "
                  f"<b>{_f(d['cv'], 2)}</b> (0 = tudo igual; quanto maior, mais repertório). "
                  f"Corte típico <b>{_f(d['mediana_s'], 2)}s</b> "
                  f"(vai de {_f(d['p10_s'], 2)}s a {_f(d['p90_s'], 2)}s).")
    frases.append(f"Você repete a mesma duração no <b>máximo {r['run_max']} cortes seguidos</b> "
                  f"— contra a grade fixa do motor atual, que repete a mesma duração "
                  f"dezenas de cortes em sequência.")
    frases.append(f"Você corta <b>na batida cheia {_pct(mt['frac_no_grid'])}</b> das vezes; "
                  f"nas outras você sai do grid de propósito (<b>síncope</b>): "
                  f"{_pct(mt['frac_antecipado'])} <i>antes</i> da batida (cria tensão), "
                  f"{_pct(mt['frac_atrasado'])} <i>depois</i> (cria peso). "
                  f"Fora do grid, o corte desloca tipicamente ~{_f(abs(mt['offset_ms_abs_p50']),0)} ms.")
    if b["n"]:
        frases.append(f"<b>Rajadas</b> (sequências de cortes rápidos): {b['n']} no total "
                      f"(~{_f(b['taxa_por_min'], 1)}/min); <b>{_pct(b['frac_em_fill'])}</b> "
                      f"caem em cima de uma virada da música (fill).")
    if h["n"]:
        frases.append(f"<b>Planos-herói</b> (segurados, longos): {h['n']}; "
                      f"<b>{_pct(h['frac_no_drop'])}</b> no drop (o auge).")
    if resp["n_pos_burst"]:
        frases.append(f"<b>Respiro</b>: {_pct(resp['frac_burst_seguido'])} das rajadas são "
                      f"seguidas de um plano longo pra respirar (~{_f(resp['dur_mediana_s'],1)}s).")
    frases.append(f"<b>Arco</b> (cortes/min por terço): começo {_f(tercos[0],0)} · "
                  f"meio {_f(tercos[1],0)} · fim {_f(tercos[2],0)}.")

    kpis = [
        ("Variação (CV)", _f(d["cv"], 2)),
        ("Repete no máx.", f"{r['run_max']}×"),
        ("Fora do grid", _pct(1 - mt["frac_no_grid"])),
        ("Rajadas", str(b["n"])),
        ("Heróis", str(h["n"])),
        ("Corte típico", f"{_f(d['mediana_s'],2)}s"),
    ]
    kpi_html = "".join(f'<div class="kpi"><b>{html.escape(v)}</b>{html.escape(k)}</div>'
                       for k, v in kpis)
    fr = "".join(f'<div class="frase">{s}</div>' for s in frases)
    return (f'<div class="card tipo"><h3>Assinatura: {html.escape(dna["tipo"])}</h3>'
            f'<p class="meta">{dna["n_videos"]} vídeos · {_f(dna["dur_total_min"],1)} min · '
            f'{dna["n_cortes_total"]} cortes medidos</p>'
            f'<div class="kpis">{kpi_html}</div>{fr}</div>')


def _card_video(fp: dict[str, Any]) -> str:
    d = fp["duracoes"]
    r = fp["repeticao"]
    mt = fp["microtiming"]
    kpis = [
        ("Cortes", str(fp["n_cortes"])),
        ("Corte típico", f"{_f(d['mediana_s'],2)}s"),
        ("Variação", _f(d["cv"], 2)),
        ("Repete", f"{r['run_max']}×"),
        ("Rajadas", str(fp["bursts"]["n"])),
        ("Heróis", str(fp["heroes"]["n"])),
        ("BPM", str(fp.get("bpm", "?"))),
        ("Fora grid", _pct(1 - mt["frac_no_grid"])),
    ]
    kpi_html = "".join(f'<div class="kpi"><b>{html.escape(v)}</b>{html.escape(k)}</div>'
                       for k, v in kpis)
    return (f'<div class="card"><h3>{html.escape(fp["video"])}</h3>'
            f'<p class="meta">tipo: {html.escape(fp.get("tipo","?"))} · '
            f'{_f(fp["dur_s"],0)}s · drop ~{_f(fp.get("drop_s",0),0)}s</p>'
            f'<div class="kpis">{kpi_html}</div></div>')


def gerar(por_video: list[dict], dnas: dict[str, dict], path: str) -> str:
    quando = datetime.now().strftime("%Y-%m-%d %H:%M")
    partes = [f'<div class="wrap"><h1>{TITULO}</h1>',
              f'<p class="sub">gerado {quando} · {len(por_video)} vídeos · '
              f'shot-detection PySceneDetect (threshold 27) + análise de trilha '
              f'(BPM/seções/drop) · offline</p>']
    partes.append('<div class="note">Como ler: cada número é uma característica MEDIDA da '
                  'sua montagem pronta. A "variação" alta e a repetição baixa são o oposto '
                  'do vídeo "quadrado" (grade fixa). O <b>BPM é automático</b> (sem você travar), '
                  'então os números de síncope são uma boa estimativa, não gabarito fino.</div>')

    if dnas:
        partes.append('<h2>Assinatura por tipo de edição</h2>')
        partes.append('<div class="grid">')
        # festa_eletronica primeiro (prioritário)
        ordem = [t for t in ["festa_eletronica", "emocional", "formatura", "institucional"]
                 if t in dnas]
        for t in ordem:
            partes.append(_card_tipo(dnas[t]))
        partes.append('</div>')

    partes.append('<h2>Vídeo a vídeo</h2><div class="grid">')
    for fp in sorted(por_video, key=lambda x: (x.get("tipo", ""), x.get("video", ""))):
        partes.append(_card_video(fp))
    partes.append('</div></div>')

    doc = (f'<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">'
           f'<meta name="viewport" content="width=device-width,initial-scale=1">'
           f'<title>{TITULO}</title><style>{CSS}</style></head>'
           f'<body>{"".join(partes)}</body></html>')
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(doc)
    return path
