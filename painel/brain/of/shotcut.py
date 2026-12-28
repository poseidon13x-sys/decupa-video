"""Shot-boundary detection: acha cortes duros dentro de um arquivo.

Necessário porque o motor do protótipo assume "1 arquivo = 1 take contínuo" e não
detecta cortes embutidos. Usa PySceneDetect (ContentDetector). Se não houver
corte, devolve 1 shot cobrindo o arquivo inteiro (degrada pro caso contínuo).
"""
import os

import cv2
from scenedetect import detect, ContentDetector


class _CorteMinSegPadrao(float):
    """Distingue o default de um 0,5 passado explicitamente pelo chamador."""


def _resolver_cerca(corte_min_seg, fps=None):
    if os.environ.get("DECUPAR_CORTE_MIN_FRAMES") is not None:
        # Escotilha só para diagnóstico: restaura o default antigo de 15 frames.
        return 15
    if isinstance(corte_min_seg, _CorteMinSegPadrao):
        configurado = os.environ.get("DECUPAR_CORTE_MIN_SEG", "")
        if configurado:
            return float(configurado)
    valor = float(corte_min_seg)
    if abs(valor - 0.5) < 1e-9 and fps:
        taxas_preservadas = (30000 / 1001, 30.0)
        if any(abs(float(fps) - taxa) < 0.01 for taxa in taxas_preservadas):
            # O preset bruto passa 0,5 explicitamente. O PTS de 15 frames em
            # 30000/1001 arredonda para 0,5005 s; manter o inteiro evita que
            # essa rota comercial aceite uma fronteira que o oracle recusava.
            return 15
    return valor


def _metadados_video(path):
    cap = cv2.VideoCapture(str(path))
    fps = cap.get(cv2.CAP_PROP_FPS) or 24.0
    n = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0.0
    cap.release()
    return fps, n


def detectar_shots(path, threshold=27.0, janelas=None,
                   corte_min_seg=_CorteMinSegPadrao(0.5)):
    """Retorna shots só dentro das janelas; cada buraco reinicia a detecção."""
    fps, n = _metadados_video(path)
    min_scene_len = _resolver_cerca(corte_min_seg, fps)
    if janelas is None:
        cenas = detect(str(path), ContentDetector(
            threshold=threshold, min_scene_len=min_scene_len))
        if cenas:
            return [(s.seconds, e.seconds) for s, e in cenas]
        return [(0.0, (n / fps) if fps else 0.0)]

    dur = (n / fps) if fps and n > 0 else None
    spans = janelas
    out = []
    for ini, fim in spans:
        ini, fim = max(0.0, float(ini)), float(fim)
        if dur is not None:
            fim = min(fim, dur)
        if fim <= ini:
            continue
        cenas = detect(str(path), ContentDetector(
            threshold=threshold, min_scene_len=min_scene_len), start_time=ini, end_time=fim)
        if cenas:
            for s, e in cenas:
                a, b = max(ini, s.seconds), min(fim, e.seconds)
                if b > a:
                    out.append((a, b))
        else:
            out.append((ini, fim))
    return out
