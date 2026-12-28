# -*- coding: utf-8 -*-
"""Texto do roteiro (fala 2.0, F3) — escrito pelo CÓDIGO, nunca pela IA.

`md(proposta)`:

    ### ABERTURA
    - «a gente se conheceu na faculdade» [Pessoa 1 · C0101 0:04 · 2,8 s](fala:<trechoId>)

    ### MEIO
    …

Partes na ordem da proposta, rótulo em MAIÚSCULAS; cada bloco numa linha com
o texto REAL do bloco entre «», pessoa, clipe (src sem extensão), começo no
clipe (m:ss) e duração (vírgula decimal) e o link `fala:<trechoId>` (o painel
transforma em clique que foca o card). Bloco de parte desconhecida vai para
o fim, sob o próprio papel.

`texto_puro(proposta)` — o mesmo, para copiar: parte em maiúsculas e as falas,
sem link nem metadado.

`exportar(proposta, fmt)` — «md» | «txt» | «csv» (ordem;parte;pessoa;clipe;
in_s;out_s;dur_s;trecho_id;texto — separador «;», texto entre aspas).
"""
from __future__ import annotations

import math
import os

FORMATOS = ("md", "txt", "csv")


def _num(v, padrao=0.0):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return padrao
    return f if math.isfinite(f) else padrao


def tempo(s):
    """Segundos -> «m:ss» (ou «h:mm:ss»)."""
    t = int(math.floor(max(0.0, _num(s)) + 1e-6))
    h, resto = divmod(t, 3600)
    m, seg = divmod(resto, 60)
    return "%d:%02d:%02d" % (h, m, seg) if h else "%d:%02d" % (m, seg)


def segundos(s):
    """Duração -> «11,1 s»."""
    return ("%.1f" % _num(s)).replace(".", ",") + " s"


def clipe(bloco):
    src = str((bloco or {}).get("src") or "")
    base = os.path.basename(src.replace("\\", "/"))
    raiz, ext = os.path.splitext(base)
    return raiz if ext and len(ext) <= 5 else base


def _sem_colchete(texto):
    return str(texto or "").replace("[", "(").replace("]", ")").replace("\n", " ").strip()


def _grupos(proposta):
    """[(rotulo, [blocos…])] na ordem das partes; o resto no fim."""
    prop = proposta or {}
    blocos = sorted([b for b in prop.get("blocos") or [] if isinstance(b, dict)],
                    key=lambda b: int(_num(b.get("ordem"))))
    partes = [p for p in prop.get("partes") or [] if isinstance(p, dict)]
    ids = [str(p.get("id")) for p in partes]
    grupos = [(str(p.get("rotulo") or p.get("papel") or p.get("id") or ""), []) for p in partes]
    extra = {}
    ordem_extra = []
    for b in blocos:
        pid = str(b.get("parte") or "")
        if pid in ids:
            grupos[ids.index(pid)][1].append(b)
        else:
            rot = str(b.get("parte_rotulo") or b.get("papel") or "")
            if rot not in extra:
                extra[rot] = []
                ordem_extra.append(rot)
            extra[rot].append(b)
    return [g for g in grupos if g[1]] + [(r, extra[r]) for r in ordem_extra]


def linha_md(bloco):
    b = bloco or {}
    tid = str(b.get("trechoId") or b.get("trecho_id") or "")
    meta = "%s · %s %s · %s" % (_sem_colchete(b.get("pessoa") or "Pessoa não identificada"),
                                clipe(b), tempo(b.get("in_s")), segundos(b.get("dur_s")))
    return "- «%s» [%s](fala:%s)" % (str(b.get("texto") or "").strip(), meta, tid)


def md(proposta):
    linhas = []
    for rot, blocos in _grupos(proposta):
        if linhas:
            linhas.append("")
        if rot:
            linhas.append("### " + rot.upper())
        for b in blocos:
            linhas.append(linha_md(b))
    return "\n".join(linhas)


def texto_puro(proposta):
    linhas = []
    for rot, blocos in _grupos(proposta):
        if linhas:
            linhas.append("")
        if rot:
            linhas.append(rot.upper())
        for b in blocos:
            linhas.append(str(b.get("texto") or "").strip())
    return "\n".join(linhas)


def _csv_campo(v):
    s = str(v if v is not None else "")
    if any(ch in s for ch in ';"\n\r'):
        s = '"' + s.replace('"', '""') + '"'
    return s


def csv(proposta):
    cab = ("ordem", "parte", "pessoa", "clipe", "in_s", "out_s", "dur_s", "trecho_id", "texto")
    linhas = [";".join(cab)]
    for rot, blocos in _grupos(proposta):
        for b in blocos:
            linhas.append(";".join(_csv_campo(x) for x in (
                int(_num(b.get("ordem"))), rot, b.get("pessoa") or "", clipe(b),
                "%.3f" % _num(b.get("in_s")), "%.3f" % _num(b.get("out_s")), "%.3f" % _num(b.get("dur_s")),
                b.get("trechoId") or b.get("trecho_id") or "", str(b.get("texto") or "").strip())))
    return "\n".join(linhas) + "\n"


def exportar(proposta, fmt="md"):
    """Texto no formato pedido (md | txt | csv); outro formato = ValueError."""
    f = str(fmt or "md").lower().lstrip(".")
    if f == "md":
        return md(proposta)
    if f == "txt":
        return texto_puro(proposta)
    if f == "csv":
        return csv(proposta)
    raise ValueError("formato desconhecido: %s (use md, txt ou csv)" % fmt)
