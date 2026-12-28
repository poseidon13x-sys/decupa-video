# -*- coding: utf-8 -*-
"""Onsets por CAMADA musical — percussiva × harmônica × rápida (HPSS numpy puro).

Motivação (regra declarada pelo editor, 09/jul, verbatim):
  "as vezes eu sincronizo os cortes com elementos da musica que estão no bpm, a regra
   do BPM parece falha por conta disso, porque nem sempre eu fico cortando na grade,
   muitas das vezes eu me referencio em elementos melódicos como acordes, leads, brass
   graves, etc, eu evito elementos mt rapidos, só uso eles como base de edição em
   momentos mt curtos, antes de fim de compassos longos, se fizer sentido"

Ou seja: o corte "fora do grid" dele NÃO é offset aleatório — é ANCORAGEM em onsets de
outra camada (acordes/leads/brass). Este módulo separa a trilha em componente
harmônica × percussiva (HPSS por median-filtering na magnitude da STFT — Fitzgerald
2010) e devolve TRÊS listas de onsets, em segundos:

  percussivos — transientes largos em frequência (kick/snare); ~grade do BPM
  harmonicos  — mudanças na camada SUSTENTADA, banda grave-média (80–2000 Hz):
                acordes, leads, brass graves — as âncoras melódicas do editor
  rapidos     — transientes na banda aguda (>= 4000 Hz): hats/arps/shakers — a camada
                que o editor EVITA como âncora (só em janelas curtas antes de fim de
                compasso longo)

Limitações (documentadas de propósito):
  - HPSS por median-filtering separa TEXTURA (sustentado × transiente), não
    instrumento: brass em staccato curto vaza pra camada percussiva; voz sustentada
    entra na harmônica. É uma aproximação, não separação de fontes.
  - Resolução temporal = HOP/SR ≈ 12 ms (suficiente pra tolerância de ±40 ms do
    fingerprint, mas não pra medir offset fino de 1 frame).
  - O pico do fluxo espectral marca a MUDANÇA (ataque do acorde/lead); acordes em
    fade-in lento podem passar sem onset — o vácuo medido carrega esse falso-negativo.
  - Nenhum número daqui é regra de montagem: quem vira regra é o styledna (a medição
    de ancoragem feita pelo fingerprint com estes onsets).

Só numpy + ffmpeg (extração de áudio). NÃO depende de brain/editar/analisar_trilha.py
(aquele módulo é do motor atual e não deve ser tocado); a grade de beats continua
vindo dele via fingerprint.analisar_audio.
"""
from __future__ import annotations

import subprocess
from typing import Any

import numpy as np

try:
    from brain.util.ffmpeg import resolver_ffmpeg
except ImportError:                  # rodando com brain/ como raiz do sys.path
    try:
        from util.ffmpeg import resolver_ffmpeg
    except ImportError:              # carregado avulso: nome puro, como antes
        def resolver_ffmpeg():
            return "ffmpeg"

SR = 22050
N_FFT = 2048
HOP = 256                    # ~11.6 ms por frame (fino o bastante p/ tolerância 40 ms)

# kernels do median filtering (defaults tipo librosa 31x31, convertidos p/ esta STFT)
KERNEL_T_S = 0.35            # harmônico = mediana ao longo do TEMPO (~0.35 s)
KERNEL_F_HZ = 300.0          # percussivo = mediana ao longo da FREQUÊNCIA (~300 Hz)

# bandas das camadas (Hz)
BANDA_HARMONICA = (80.0, 2000.0)     # acordes / brass graves / leads
BANDA_RAPIDA = (4000.0, 10500.0)     # hats / arps / shakers

# picking de picos (parâmetros de DETECÇÃO, não de estilo)
MIN_SEP_HARM_S = 0.18        # acordes/leads não mudam mais rápido que isso
MIN_SEP_PERC_S = 0.09
MIN_SEP_RAPIDO_S = 0.05
SENSIBILIDADE = 1.2          # limiar = média móvel + SENS * desvio global do fluxo


# --------------------------- áudio ---------------------------
def carregar_audio(path: str, sr: int = SR) -> np.ndarray:
    """Extrai o áudio (mono, float32) de qualquer mídia via ffmpeg (-vn)."""
    p = subprocess.run(
        [resolver_ffmpeg(), "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(sr),
         "-f", "f32le", "-"],
        capture_output=True, timeout=600)
    if p.returncode != 0:
        raise RuntimeError(f"ffmpeg falhou em {path}: {p.stderr[:300]!r}")
    return np.frombuffer(p.stdout, dtype=np.float32).copy()


# --------------------------- STFT ---------------------------
def _stft_mag(y: np.ndarray, n_fft: int = N_FFT, hop: int = HOP) -> np.ndarray:
    """Magnitude da STFT (freq x frames), janela de Hann, sem dependências."""
    if len(y) < n_fft:
        y = np.pad(y, (0, n_fft - len(y)))
    n_frames = 1 + (len(y) - n_fft) // hop
    janela = np.hanning(n_fft).astype(np.float32)
    idx = np.arange(n_fft)[None, :] + hop * np.arange(n_frames)[:, None]
    quadros = y[idx] * janela[None, :]
    S = np.abs(np.fft.rfft(quadros, axis=1)).T.astype(np.float32)  # (freq, frames)
    return S


def _mediana_no_tempo(S: np.ndarray, k: int) -> np.ndarray:
    """Mediana móvel ao longo do eixo do TEMPO, linha a linha (memória contida)."""
    k = max(3, k | 1)  # ímpar
    pad = k // 2
    out = np.empty_like(S)
    for i in range(S.shape[0]):
        linha = np.pad(S[i], (pad, pad), mode="edge")
        jan = np.lib.stride_tricks.sliding_window_view(linha, k)
        out[i] = np.median(jan, axis=-1)
    return out


def _mediana_na_freq(S: np.ndarray, k: int) -> np.ndarray:
    """Mediana móvel ao longo do eixo da FREQUÊNCIA (em blocos de frames)."""
    k = max(3, k | 1)
    pad = k // 2
    out = np.empty_like(S)
    bloco = 1024
    for j0 in range(0, S.shape[1], bloco):
        sub = S[:, j0:j0 + bloco]
        sub_p = np.pad(sub, ((pad, pad), (0, 0)), mode="edge")
        jan = np.lib.stride_tricks.sliding_window_view(sub_p, k, axis=0)
        out[:, j0:j0 + bloco] = np.median(jan, axis=-1)
    return out


def hpss_mascaras(S: np.ndarray, sr: int = SR, n_fft: int = N_FFT,
                  hop: int = HOP) -> tuple[np.ndarray, np.ndarray]:
    """Máscaras soft (Wiener) harmônica e percussiva da STFT (Fitzgerald 2010).
    Harmônico = liso no tempo (mediana no tempo); percussivo = liso na frequência."""
    k_t = int(round(KERNEL_T_S * sr / hop))
    k_f = int(round(KERNEL_F_HZ * n_fft / sr))
    H = _mediana_no_tempo(S, k_t)
    P = _mediana_na_freq(S, k_f)
    H2, P2 = H ** 2, P ** 2
    tot = H2 + P2 + 1e-10
    return H2 / tot, P2 / tot


# --------------------------- fluxo + picos ---------------------------
def _fluxo(S: np.ndarray, mascara: np.ndarray, banda_hz: tuple[float, float] | None,
           sr: int = SR, n_fft: int = N_FFT) -> np.ndarray:
    """Fluxo espectral (soma dos aumentos de energia) da componente mascarada,
    opcionalmente restrito a uma banda de frequência."""
    comp = S * mascara
    if banda_hz is not None:
        freqs = np.fft.rfftfreq(n_fft, d=1.0 / sr)
        sel = (freqs >= banda_hz[0]) & (freqs <= banda_hz[1])
        comp = comp[sel]
    dif = np.diff(comp, axis=1, prepend=comp[:, :1])
    fluxo = np.maximum(dif, 0.0).sum(axis=0)
    # suaviza levinho (3 frames) pra juntar ataques serrilhados
    return np.convolve(fluxo, np.ones(3) / 3.0, mode="same")


def _picos(env: np.ndarray, sr_env: float, min_sep_s: float,
           sensibilidade: float = SENSIBILIDADE) -> list[float]:
    """Picos do envelope acima de um limiar adaptativo (média móvel ~2 s + fração do
    desvio global), com separação mínima (greedy por amplitude)."""
    n = len(env)
    if n < 4 or float(env.max()) <= 0:
        return []
    w = max(3, int(round(2.0 * sr_env)))
    kern = np.ones(w) / w
    base = np.convolve(env, kern, mode="same")
    thr = base + sensibilidade * float(env.std())
    cand = np.where((env[1:-1] > env[:-2]) & (env[1:-1] >= env[2:]) &
                    (env[1:-1] > thr[1:-1]))[0] + 1
    if cand.size == 0:
        return []
    min_sep = max(1, int(round(min_sep_s * sr_env)))
    escolhidos: list[int] = []
    for i in cand[np.argsort(env[cand])[::-1]]:      # greedy por amplitude
        if all(abs(i - j) >= min_sep for j in escolhidos):
            escolhidos.append(int(i))
    return sorted(i / sr_env for i in escolhidos)


# --------------------------- API ---------------------------
def onsets_de_amostras(y: np.ndarray, sr: int = SR) -> dict[str, Any]:
    """Onsets por camada a partir das amostras (testável sem ffmpeg).
    Retorna {'percussivos': [s], 'harmonicos': [s], 'rapidos': [s], 'meta': {...}}."""
    y = np.asarray(y, dtype=np.float32)
    S = _stft_mag(y)
    mH, mP = hpss_mascaras(S, sr=sr)
    sr_env = sr / HOP
    env_p = _fluxo(S, mP, None, sr=sr)
    env_h = _fluxo(S, mH, BANDA_HARMONICA, sr=sr)
    env_r = _fluxo(S, mP, BANDA_RAPIDA, sr=sr)
    return {
        "percussivos": [round(t, 4) for t in _picos(env_p, sr_env, MIN_SEP_PERC_S)],
        "harmonicos": [round(t, 4) for t in _picos(env_h, sr_env, MIN_SEP_HARM_S)],
        "rapidos": [round(t, 4) for t in _picos(env_r, sr_env, MIN_SEP_RAPIDO_S)],
        "meta": {
            "metodo": "HPSS median-filtering (Fitzgerald 2010) + fluxo espectral por banda",
            "sr": sr, "n_fft": N_FFT, "hop": HOP,
            "resolucao_ms": round(1000.0 * HOP / sr, 1),
            "banda_harmonica_hz": list(BANDA_HARMONICA),
            "banda_rapida_hz": list(BANDA_RAPIDA),
            "limitacao": "separa textura (sustentado×transiente), não instrumento; "
                         "aproximação — ver docstring do módulo",
        },
    }


def onsets_do_video(path: str) -> dict[str, Any]:
    """Onsets por camada do áudio de um vídeo/áudio (ffmpeg -vn)."""
    return onsets_de_amostras(carregar_audio(path))
