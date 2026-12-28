"""Orquestrador do cérebro OF: manifest.json -> pipeline -> results.json.

Para cada clipe: shot-boundary -> fluxo -> classificação -> fatiamento -> veredito.
Usa o PROXY para análise quando existe (decode mais rápido); o veredito é o mesmo.
Os clipes são processados em PARALELO pelos núcleos da CPU (cada clipe é
independente). Framing (Haar) fica adiado pro v1.1 -> framing = "undefined".
"""
import json
import os
import sys

import cv2

# permite rodar o script por caminho absoluto (o painel faz spawn assim):
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from brain.of.presets import load_preset
from brain.of.flow import analisar_fluxo, blur_score
from brain.of.motion import classificar
from brain.of.slicer import fatiar
from brain.of.coalescer import montar_takes
from brain.of.shotcut import detectar_shots
from brain.of.verdict import julgar

# Amostragem temporal do optical flow: ~12 quadros/seg é suficiente pra
# classificar MOVIMENTO DE CÂMERA (pan/tilt/dolly). Suba pra 24 se quiser mais
# precisão (custa ~2x). NÃO reencoda — só escolhe quais frames processar.
TARGET_SAMPLE_FPS = 12
# Núcleos usados na análise paralela (deixa 1 livre pro sistema).
WORKERS = max(1, (os.cpu_count() or 4) - 1)


def _dim_original(path):
    """Resolução REAL do arquivo (w, h) via metadata do OpenCV — sem decodificar
    frames (instantâneo). A análise roda no proxy, mas o XML linka o ORIGINAL, então
    a resolução declarada precisa ser a dele. (0, 0) se não abrir."""
    try:
        cap = cv2.VideoCapture(str(path))
        w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
        cap.release()
        return w, h
    except Exception:
        return 0, 0


def _processar_clipe(arg):
    """Worker (top-level p/ multiprocessing): analisa UM clipe ->
    (sem_proxy, segmentos, (original, w, h))."""
    clipe, preset, usar_blur = arg
    src = clipe.get("proxy") or clipe["original"]
    sem_proxy = None if clipe.get("proxy") else clipe["nome"]

    shots = detectar_shots(src)
    flow = analisar_fluxo(src, preset["flow_scale"], preset["flow_step"],
                          target_fps=TARGET_SAMPLE_FPS)
    blur = blur_score(src) if usar_blur else None

    # Decupagem (preset "bruto"/coalescer) mantém takes inteiros; edição usa o slicer.
    if preset.get("modo") == "decupagem":
        trechos = montar_takes(flow, shots, preset)
    else:
        trechos = fatiar(classificar(flow, preset), preset)

    w, h = _dim_original(clipe["original"])

    segs = []
    for s in trechos:
        shot_id = next((i for i, (a, b) in enumerate(shots) if a <= s["in"] < b), 0)
        v = julgar(s, preset, blur)
        segs.append({
            "clipe_id": clipe["id"],
            "source_original": clipe["original"],
            "shot_id": shot_id,
            "in": round(s["in"], 3),
            "out": round(s["out"], 3),
            "motion_type": s["motion_type"],
            "framing": s.get("framing", "undefined"),
            "confidence": round(s["confidence"], 3),
            "veredito": v["veredito"],
            "motivo": v["motivo"],
        })
    return sem_proxy, segs, (clipe["original"], w, h)


def processar(manifest, progress=None, workers=1):
    """Processa os clipes. workers>1 paraleliza pelos núcleos (cada clipe é
    independente). progress(k, total) é chamado conforme cada clipe termina."""
    preset = load_preset(manifest["preset"], manifest.get("variante_evento"))
    usar_blur = manifest.get("gate_blur", True)
    clipes = manifest["clipes"]
    total = len(clipes)
    args = [(c, preset, usar_blur) for c in clipes]

    segmentos, sem_proxy = [], []
    resolucoes = {}
    bons = ruins = 0
    done = 0

    def _acumula(sp, segs, dim):
        nonlocal bons, ruins
        if sp:
            sem_proxy.append(sp)
        orig, w, h = dim
        if w and h:
            resolucoes[orig] = [w, h]
        for s in segs:
            segmentos.append(s)
            if s["veredito"] == "bom":
                bons += 1
            else:
                ruins += 1

    if workers and workers > 1 and total > 1:
        from multiprocessing import Pool
        with Pool(workers) as pool:
            for sp, segs, dim in pool.imap_unordered(_processar_clipe, args):
                _acumula(sp, segs, dim)
                done += 1
                if progress:
                    progress(done, total)
    else:
        for arg in args:
            sp, segs, dim = _processar_clipe(arg)
            _acumula(sp, segs, dim)
            done += 1
            if progress:
                progress(done, total)

    # ordem determinística (por clipe, depois por tempo) — independe da ordem de término
    segmentos.sort(key=lambda s: (s["clipe_id"], s["in"]))

    return {
        "versao": 1,
        "preset": manifest["preset"],
        "sequencia": manifest.get("sequencia"),
        "resolucoes": resolucoes,
        "resumo": {"bons": bons, "descartados": ruins,
                   "arquivos": total, "sem_proxy": sem_proxy},
        "segmentos": segmentos,
    }


def main():
    with open(sys.argv[1], encoding="utf-8") as f:
        manifest = json.load(f)

    def _p(k, n):
        print(f"PROGRESS {k}/{n}", flush=True)

    res = processar(manifest, progress=_p, workers=WORKERS)
    with open(sys.argv[2], "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=2)
    print(f"OK: {res['resumo']['bons']} bons / {res['resumo']['descartados']} descartados")


if __name__ == "__main__":
    main()
