"""Gera um XMEML (FCP7 v4) da sequência "DECUPADO" a partir do results.json.

Bons em V1 (label verde), descartados em V2 (label vermelho). Linka SEMPRE o
ORIGINAL (`file://localhost/`), nunca o proxy. Ticks corretos, sem speed.
v1: takes VÍDEO-ONLY (mudos) — passthrough de áudio fica pro v1.1.

Regras seguidas (ver editor-ia-magnum-opus/04-integracao-premiere/formato-xmeml.md):
ticks 254016000000; ntsc=TRUE p/ fps fracionário; <name> de <file> único
(desambigua homônimos); out-in == end-start.
"""
import json
import os
import sys

import cv2

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from brain.xml_media import dur_frames, pathurl

TICKS = 254016000000
# Labels do Premiere (paleta padrão). Forest = verde vivo. NÃO existe "Red" na
# paleta padrão; a mais próxima de vermelho é Rose (rosa-avermelhado). O Premiere
# honra <label2> no import de FCP7 XML na prática (oficialmente "unsupported").
_LABEL_BOM = "Forest"   # verde
_LABEL_RUIM = "Rose"    # rosa-avermelhado (o "vermelho" possível na paleta padrão)


def _xml(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _rate(tb, ntsc):
    return f"<rate><timebase>{tb}</timebase><ntsc>{'TRUE' if ntsc else 'FALSE'}</ntsc></rate>"


def _seq_format(seqinfo, tb, ntsc):
    """Bloco <format> da sequência = geometria da sequência-mãe. Vazio quando não
    sabemos as settings da mãe (aí o Premiere infere — comportamento antigo)."""
    if not seqinfo:
        return ""
    w = int(seqinfo.get("w") or 1920)
    h = int(seqinfo.get("h") or 1080)
    par = float(seqinfo.get("par") or 1.0)
    fields = int(seqinfo.get("fields") or 0)
    # PAR: só cravamos o keyword "square" quando é pixel quadrado (caso do footage
    # digital moderno); fora disso deixamos o Premiere inferir pela dimensão.
    par_tag = "<pixelaspectratio>square</pixelaspectratio>" if abs(par - 1.0) < 0.01 else ""
    fd = "none" if fields == 0 else "lower"
    return (
        f"<format><samplecharacteristics>{_rate(tb, ntsc)}"
        f"<width>{w}</width><height>{h}</height>{par_tag}"
        f"<fielddominance>{fd}</fielddominance></samplecharacteristics></format>"
    )


def gerar(results, fps=None, seq_nome="DECUPADO"):
    seqinfo = results.get("sequencia") or {}
    resolucoes = results.get("resolucoes") or {}
    # fps da timeline = fps da sequência-mãe quando disponível; senão o passado/fallback.
    if seqinfo.get("fps"):
        fps = seqinfo["fps"]
    if not fps:
        fps = 24.0
    ntsc = abs(fps - round(fps)) > 1e-3
    tb = int(round(fps))
    bons = [s for s in results["segmentos"] if s["veredito"] == "bom"]
    ruins = [s for s in results["segmentos"] if s["veredito"] == "ruim"]

    # registra cada arquivo original -> id/nome únicos + maior out usado (p/ duração do file)
    files = {}
    for s in bons + ruins:
        orig = s["source_original"]
        out_f = int(round(s["out"] * fps))
        if orig not in files:
            base = orig.replace("\\", "/").rsplit("/", 1)[-1]
            k = sum(1 for f in files.values() if f["base"] == base)
            files[orig] = {"id": f"file-{len(files) + 1}", "base": base,
                           "name": base if not k else f"{base}_{k}", "max_out_f": out_f}
        else:
            files[orig]["max_out_f"] = max(files[orig]["max_out_f"], out_f)

    emitted = set()
    counter = [0]

    def file_el(orig):
        f = files[orig]
        if f["id"] in emitted:
            return f'<file id="{f["id"]}"/>'
        emitted.add(f["id"])
        url = pathurl(orig)
        fw, fh = resolucoes.get(orig, [1920, 1080])
        # duração REAL do master (não o maior out usado) — senão o item na bin fica
        # truncado no último corte. Fallback = max_out_f quando o arquivo não sonda.
        dur_f = dur_frames(orig, fps)
        dur_f = max(dur_f, f["max_out_f"]) if dur_f else f["max_out_f"]
        return (
            f'<file id="{f["id"]}"><name>{_xml(f["name"])}</name>'
            f'<pathurl>{url}</pathurl>{_rate(tb, ntsc)}'
            f'<duration>{dur_f}</duration>'
            f'<media><video><samplecharacteristics>{_rate(tb, ntsc)}'
            f'<width>{int(fw)}</width><height>{int(fh)}</height></samplecharacteristics></video></media>'
            f'</file>'
        )

    def montar_track(segs, label):
        tl = 0
        itens = []
        for s in segs:
            in_f = int(round(s["in"] * fps))
            out_f = int(round(s["out"] * fps))
            dur_f = max(1, out_f - in_f)
            start, end = tl, tl + dur_f
            tl = end
            counter[0] += 1
            itens.append(
                f'<clipitem id="clipitem-{counter[0]}"><name>{_xml(files[s["source_original"]]["name"])}</name>'
                f'<duration>{dur_f}</duration>{_rate(tb, ntsc)}'
                f'<start>{start}</start><end>{end}</end><in>{in_f}</in><out>{out_f}</out>'
                f'<pproTicksIn>{round(in_f / fps * TICKS)}</pproTicksIn>'
                f'<pproTicksOut>{round(out_f / fps * TICKS)}</pproTicksOut>'
                f'{file_el(s["source_original"])}'
                f'<labels><label2>{label}</label2></labels>'
                f'</clipitem>'
            )
        return "".join(itens), tl

    v1, len1 = montar_track(bons, _LABEL_BOM)
    v2, len2 = montar_track(ruins, _LABEL_RUIM)
    seqdur = max(len1, len2, 1)

    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n'
        '<xmeml version="4">'
        f'<sequence id="sequence-1"><name>{_xml(seq_nome)}</name>'
        f'<duration>{seqdur}</duration>{_rate(tb, ntsc)}'
        '<media><video>'
        f'{_seq_format(seqinfo, tb, ntsc)}'
        f'<track>{v1}</track>'
        f'<track>{v2}</track>'
        '</video></media>'
        '</sequence></xmeml>'
    )


_LABEL_BALDE = {"hero": "Lavender", "cobertura": "Iris", "lixo": "Rose"}


def gerar_baldes(results, fps=None, seq_nome="DECUPADO_V11", ordem=("cobertura", "hero", "lixo")):
    """Como gerar(), mas emite uma track por BALDE (hero/cobertura/lixo) com as cores do
    gabarito (hero=Lavender, cobertura=Iris, lixo=Rose). `ordem` = de baixo pra cima
    (cobertura na base, hero em cima, como o assembly do usuario). Segmentos precisam de
    {source_original, in, out, balde}. Linka SEMPRE o ORIGINAL."""
    seqinfo = results.get("sequencia") or {}
    resolucoes = results.get("resolucoes") or {}
    if seqinfo.get("fps"):
        fps = seqinfo["fps"]
    if not fps:
        fps = 24.0
    ntsc = abs(fps - round(fps)) > 1e-3
    tb = int(round(fps))
    segs_all = results["segmentos"]

    files = {}
    for s in segs_all:
        orig = s["source_original"]
        out_f = int(round(s["out"] * fps))
        if orig not in files:
            base = orig.replace("\\", "/").rsplit("/", 1)[-1]
            k = sum(1 for f in files.values() if f["base"] == base)
            files[orig] = {"id": f"file-{len(files) + 1}", "base": base,
                           "name": base if not k else f"{base}_{k}", "max_out_f": out_f}
        else:
            files[orig]["max_out_f"] = max(files[orig]["max_out_f"], out_f)

    emitted = set()
    counter = [0]

    def file_el(orig):
        f = files[orig]
        if f["id"] in emitted:
            return f'<file id="{f["id"]}"/>'
        emitted.add(f["id"])
        url = pathurl(orig)
        fw, fh = resolucoes.get(orig, [1920, 1080])
        # duração REAL do master (não o maior out usado) — senão o item na bin fica
        # truncado no último corte. Fallback = max_out_f quando o arquivo não sonda.
        dur_f = dur_frames(orig, fps)
        dur_f = max(dur_f, f["max_out_f"]) if dur_f else f["max_out_f"]
        return (
            f'<file id="{f["id"]}"><name>{_xml(f["name"])}</name>'
            f'<pathurl>{url}</pathurl>{_rate(tb, ntsc)}'
            f'<duration>{dur_f}</duration>'
            f'<media><video><samplecharacteristics>{_rate(tb, ntsc)}'
            f'<width>{int(fw)}</width><height>{int(fh)}</height></samplecharacteristics></video></media>'
            f'</file>'
        )

    def montar_track(segs, label):
        tl = 0
        itens = []
        for s in segs:
            in_f = int(round(s["in"] * fps))
            out_f = int(round(s["out"] * fps))
            dur_f = max(1, out_f - in_f)
            start, end = tl, tl + dur_f
            tl = end
            counter[0] += 1
            itens.append(
                f'<clipitem id="clipitem-{counter[0]}"><name>{_xml(files[s["source_original"]]["name"])}</name>'
                f'<duration>{dur_f}</duration>{_rate(tb, ntsc)}'
                f'<start>{start}</start><end>{end}</end><in>{in_f}</in><out>{out_f}</out>'
                f'<pproTicksIn>{round(in_f / fps * TICKS)}</pproTicksIn>'
                f'<pproTicksOut>{round(out_f / fps * TICKS)}</pproTicksOut>'
                f'{file_el(s["source_original"])}'
                f'<labels><label2>{label}</label2></labels>'
                f'</clipitem>'
            )
        return "".join(itens), tl

    tracks_xml, seqdur = [], 1
    for balde in ordem:
        segs = [s for s in segs_all if s.get("balde") == balde]
        tx, ln = montar_track(segs, _LABEL_BALDE.get(balde, "Rose"))
        tracks_xml.append(f"<track>{tx}</track>")
        seqdur = max(seqdur, ln)

    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n'
        '<xmeml version="4">'
        f'<sequence id="sequence-1"><name>{_xml(seq_nome)}</name>'
        f'<duration>{seqdur}</duration>{_rate(tb, ntsc)}'
        '<media><video>'
        f'{_seq_format(seqinfo, tb, ntsc)}'
        f'{"".join(tracks_xml)}'
        '</video></media>'
        '</sequence></xmeml>'
    )


def _fps_do_arquivo(path):
    cap = cv2.VideoCapture(str(path))
    fps = cap.get(cv2.CAP_PROP_FPS) or 24.0
    cap.release()
    return float(fps)


def main():
    """CLI: results.json -> DECUPADO.xml. Descobre o fps do 1º arquivo via OpenCV."""
    with open(sys.argv[1], encoding="utf-8") as f:
        res = json.load(f)
    seqinfo = res.get("sequencia") or {}
    # fps da mãe quando disponível; senão sonda o 1º arquivo (fallback antigo).
    fps = seqinfo.get("fps") or (
        _fps_do_arquivo(res["segmentos"][0]["source_original"]) if res["segmentos"] else 24.0)
    xml = gerar(res, fps=fps, seq_nome="DECUPADO")
    with open(sys.argv[2], "w", encoding="utf-8") as f:
        f.write(xml)
    print(f"OK: XMEML com {len(res['segmentos'])} clipitems, fps={fps}")


if __name__ == "__main__":
    main()
