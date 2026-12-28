"""Optical flow denso (Farneback) frame a frame.

Portado de G:\\PROJETO ANTIGO\\sistema\\decupagem\\analysis\\flow.py.
CORREÇÃO vs. protótipo: o fps é LIDO do arquivo (o protótipo assumia ~24 fixo). A
função pública devolve `{"fps", "frames":[...]}` com chaves simples (dict), em
vez do dataclass FlowFrame, para integrar com o resto do cérebro.
"""
import os

import cv2
import numpy as np


def _divergence(flow):
    """Divergência do campo vetorial (expansão radial a partir do centro)."""
    h, w = flow.shape[:2]
    cx, cy = w / 2.0, h / 2.0
    ys, xs = np.mgrid[0:h, 0:w]
    dx = xs - cx
    dy = ys - cy
    dist = np.sqrt(dx ** 2 + dy ** 2) + 1e-6
    radial = (flow[..., 0] * dx + flow[..., 1] * dy) / dist
    return float(np.mean(radial))


def _region_magnitudes(mag, grid=3):
    """Magnitudes médias num grid NxN de regiões (sinal de parallax/travelling)."""
    h, w = mag.shape
    ch, cw = h // grid, w // grid
    out = []
    for r in range(grid):
        for c in range(grid):
            cell = mag[r * ch:(r + 1) * ch, c * cw:(c + 1) * cw]
            out.append(float(np.mean(cell)))
    return out


def analisar_fluxo(path, flow_scale=480, flow_step=2, target_fps=None, janelas=None):
    """Calcula o optical flow Farneback amostrando frames, redimensionando para
    `flow_scale` de largura. Retorna `{"fps": float, "frames": [ {...} ]}`.

    Se `target_fps` for dado, amostra a ~target_fps quadros/seg (consistente em
    footage de fps variado) — calcula o passo a partir do fps REAL do arquivo,
    SEM reencodar (só escolhe quais frames processar). Senão usa `flow_step` fixo.

    Cada frame: magnitude, mean_h/mean_v (direção da CÂMERA, com o flow negado),
    divergence, region_magnitudes, blur (variância do Laplaciano), frame_index.
    """
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise IOError(f"Não foi possível abrir o vídeo: {path}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 24.0
    if target_fps:
        flow_step = max(1, int(round(fps / float(target_fps))))

    frames = []
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    spans = janelas if janelas is not None else [(0.0, None)]
    usar_grab = os.environ.get("DECUPAR_FLOW_GRAB", "1") != "0"
    try:
        for ini_s, fim_s in spans:
            ini = max(0, int(np.ceil(float(ini_s) * fps - 1e-9)))
            fim = None if fim_s is None else int(np.ceil(float(fim_s) * fps - 1e-9))
            if fim is not None and total > 0:
                fim = min(total, fim)
            if fim is not None and fim <= ini:
                continue
            cap.set(cv2.CAP_PROP_POS_FRAMES, ini)
            prev = None  # uma janela distante nunca calcula flow atravessando o buraco
            idx = ini
            while fim is None or idx < fim:
                amostrado = (idx - ini) % flow_step == 0
                if usar_grab:
                    ok = cap.grab()
                    if not ok:
                        break
                    if not amostrado:
                        idx += 1
                        continue
                    ok, frame = cap.retrieve()
                else:
                    ok, frame = cap.read()
                if not ok:
                    break
                if not amostrado:
                    idx += 1
                    continue
                h, w = frame.shape[:2]
                sh = max(1, int(h * flow_scale / w))
                small = cv2.resize(frame, (flow_scale, sh))
                gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
                if prev is not None:
                    flow = cv2.calcOpticalFlowFarneback(
                        prev, gray, None, 0.5, 3, 15, 3, 5, 1.2, 0)
                    mag, _ang = cv2.cartToPolar(flow[..., 0], flow[..., 1])
                    frames.append({
                        "frame_index": idx,
                        "magnitude": float(np.mean(mag)),
                        # flow negado = direção da câmera (flow X+ = câmera p/ esquerda)
                        "mean_h": -float(np.mean(flow[..., 0])),
                        "mean_v": -float(np.mean(flow[..., 1])),
                        "divergence": _divergence(flow),
                        "region_magnitudes": _region_magnitudes(mag),
                        "blur": float(cv2.Laplacian(gray, cv2.CV_64F).var()),
                    })
                prev = gray
                idx += 1
    finally:
        cap.release()
    return {"fps": float(fps), "frames": frames}


def blur_score(path):
    """Nitidez média do clipe = média da variância do Laplaciano (baixo = borrado)."""
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise IOError(f"Não foi possível abrir o vídeo: {path}")
    vals = []
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            vals.append(float(cv2.Laplacian(gray, cv2.CV_64F).var()))
    finally:
        cap.release()
    return float(np.mean(vals)) if vals else 0.0
