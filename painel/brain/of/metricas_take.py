"""Metricas de QUALIDADE DE MOVIMENTO por take (Estagio 3 / braço A) — o criterio
do editor em numeros. Portado/adaptado do decupa (`of-metrics.ts`, tremor residual
v3 / direcionalidade / reversoes) sobre as series do flow (`analisar_fluxo`).

Criterio do editor (verbatim, jul/2026): take bom = UM movimento continuo e
intencional (simples ou COMBINADO, ex. tilt->orbital), com curva de aceleracao;
"procurando enquadramento" / troca de direcao (direita->esquerda) = lixo.

  direcionalidade  deslocamento liquido / caminho total (1 = um movimento so;
                   ~0 = vaivem). Movimento COMBINADO continuo (curva) mantem
                   valor alto porque a direcao gira suave, nao inverte.
  reversoes_ps     inversoes de sentido no eixo dominante por segundo, com
                   histerese (so conta acima de um piso de magnitude) = a
                   "camera procurando".
  tremor_residual  RMS do desvio perpendicular ao caminho SUAVIZADO (janela
                   ~0.5s) — separa tremor de mao de travelling intencional.
  suavidade_acel   1/(1+std(diff(mag suavizada))) — curva de aceleracao com
                   intencao e suave; erratica e serrilhada. GATED por movimento
                   real (Onda 1.1): camera parada tem std(diff)=0 e saia com o
                   valor MAXIMO — como e' o peso dominante do modelo, o score
                   premiava take parado. Agora escala 0->1 entre PISO_MAG e
                   PISO_MOV_SUAVE (mag_media do take).
  fracao_estatica  fracao de amostras abaixo do piso de movimento.
  blur_p10         percentil 10 da serie de nitidez (Laplaciano) no take = o
                   PIOR trecho; a media escondia 1-2s desfocados num take nitido.
  mov_camera       magnitude do drift mediano por eixo = movimento da CAMERA
                   (fundo coerente); mov_assunto = residuo medio |fluxo-drift|
                   = coisas se mexendo em quadro com camera parada.
  borda_ini/fim    o take encosta no inicio/fim do ARQUIVO (medido no gabarito:
                   bordas quase nunca sao ouro — 4%/1%).
"""
import math

import numpy as np

PISO_MAG = 0.35          # px/frame @480w: abaixo disso e' estatico/ruido
PISO_MOV_SUAVE = 1.5     # px/frame @480w: mag_media pra suavidade valer cheia
JANELA_SUAVE_S = 0.5


def _fatia(serie, t, a, b):
    t = np.asarray(t)
    m = (t >= a) & (t < b)
    return {k: np.asarray(v)[m] for k, v in serie.items() if k in ("mag", "h", "v", "div", "blur", "regvar")}


def _suaviza(x, n):
    n = min(int(n), len(x))          # kernel > sinal: numpy 'same' devolveria len(k)
    if len(x) < 3 or n < 2:
        return np.asarray(x, dtype=float)
    k = np.ones(n) / n
    return np.convolve(x, k, mode="same")


def direcionalidade(h, v):
    h, v = np.asarray(h), np.asarray(v)
    caminho = float(np.sum(np.hypot(h, v)))
    if caminho < 1e-6:
        return 0.0
    liquido = float(np.hypot(np.sum(h), np.sum(v)))
    return liquido / caminho


def reversoes_ps(h, v, fps_amostra, piso=PISO_MAG):
    """Inversoes de sinal no eixo de maior energia, com histerese no piso."""
    h, v = np.asarray(h), np.asarray(v)
    eixo = h if np.sum(np.abs(h)) >= np.sum(np.abs(v)) else v
    sinal_ant, rev, n = 0, 0, len(eixo)
    for x in eixo:
        if abs(x) < piso:
            continue
        s = 1 if x > 0 else -1
        if sinal_ant and s != sinal_ant:
            rev += 1
        sinal_ant = s
    dur = n / fps_amostra if fps_amostra > 0 else 1.0
    return rev / max(dur, 1e-6)


def tremor_residual(h, v, fps_amostra):
    """RMS do residuo (caminho cru - caminho suavizado ~0.5s), normalizado pela
    magnitude media (tremor RELATIVO ao movimento)."""
    h, v = np.asarray(h, dtype=float), np.asarray(v, dtype=float)
    if len(h) < 4:
        return 0.0
    n = max(2, int(round(JANELA_SUAVE_S * fps_amostra)))
    rh, rv = h - _suaviza(h, n), v - _suaviza(v, n)
    rms = float(np.sqrt(np.mean(rh ** 2 + rv ** 2)))
    escala = float(np.mean(np.hypot(h, v))) + 1e-6
    return rms / escala


def suavidade_acel(mag, fps_amostra):
    mag = np.asarray(mag, dtype=float)
    if len(mag) < 4:
        return 0.0
    # gate por movimento real: sem movimento nao ha "curva de aceleracao" a
    # premiar (parado => std(diff)=0 => valor maximo espurio).
    gate = (float(np.mean(mag)) - PISO_MAG) / (PISO_MOV_SUAVE - PISO_MAG)
    gate = max(0.0, min(1.0, gate))
    if gate == 0.0:
        return 0.0
    n = max(2, int(round(JANELA_SUAVE_S * fps_amostra)))
    d = np.diff(_suaviza(mag, n))
    return gate / (1.0 + float(np.std(d)) * 10.0)


def mov_camera_assunto(h, v):
    """Separa movimento de CAMERA (drift mediano por eixo — o fundo coerente)
    de movimento de ASSUNTO (residuo medio |fluxo - drift|). Camera parada com
    gente passando: drift ~0, residuo alto. Travelling limpo: drift alto,
    residuo ~0. -> (mov_camera, mov_assunto)."""
    h, v = np.asarray(h, dtype=float), np.asarray(v, dtype=float)
    if len(h) == 0:
        return 0.0, 0.0
    dh, dv = float(np.median(h)), float(np.median(v))
    cam = math.hypot(dh, dv)
    assunto = float(np.mean(np.hypot(h - dh, v - dv)))
    return cam, assunto


def caracterizar_take(serie, t_in, t_out, dur_fonte):
    """serie = registro do cache flow_series {t, mag, h, v, div, blur, regvar,
    fps_amostra}. -> dict de features do take [t_in, t_out)."""
    fps = serie.get("fps_amostra", 10.0)
    f = _fatia(serie, serie["t"], t_in, t_out)
    mag, h, v = f["mag"], f["h"], f["v"]
    if len(mag) == 0:
        return None
    cam, assunto = mov_camera_assunto(h, v)
    return {
        "dur": t_out - t_in,
        "direcionalidade": direcionalidade(h, v),
        "reversoes_ps": reversoes_ps(h, v, fps),
        "tremor_residual": tremor_residual(h, v, fps),
        "suavidade_acel": suavidade_acel(mag, fps),
        "mag_media": float(np.mean(mag)),
        "fracao_estatica": float(np.mean(mag < PISO_MAG)),
        "div_media": float(np.mean(f["div"])),
        "regvar_media": float(np.mean(f["regvar"])) if len(f["regvar"]) else 0.0,
        "blur_medio": float(np.mean(f["blur"])) if len(f["blur"]) else 0.0,
        "blur_p10": float(np.percentile(f["blur"], 10)) if len(f["blur"]) else 0.0,
        "mov_camera": cam,
        "mov_assunto": assunto,
        "borda_ini": 1.0 if t_in < 1.5 else 0.0,
        "borda_fim": 1.0 if t_out > dur_fonte - 1.5 else 0.0,
        "pos_centro": ((t_in + t_out) / 2.0) / max(dur_fonte, 1e-6),
    }
