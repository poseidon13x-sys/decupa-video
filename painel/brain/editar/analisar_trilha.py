# -*- coding: utf-8 -*-
"""Análise de trilha pro Grid em BPM do painel DECUPA.VIDEO.

Conhecimento do autoeditor de referência (magnum opus, trilha-e-batida.md):
  - onset = fluxo espectral (soma dos max(0, diff das magnitudes FFT));
  - BPM por autocorrelação do onset — mas o auto-detect ERRA (123,05 sendo 124,
    oitava errada em faixa calma), então a saída é SUGESTÃO: bpm bruto + inteiro
    arredondado + candidatos de oitava (÷2/×2). O número final é sempre travado
    pelo editor no painel (ou via Tap BPM).
  - fase do beat: dobra o onset no período e acha o deslocamento mais forte —
    sugestão pro "1"; o editor pode cravar pelo playhead.

Uso: py -3.12 brain\\editar\\analisar_trilha.py <audio> [--bpm-travado N] [--completa]
Saída: última linha é um JSON:
  {"bpm_bruto","sugestao","oitavas","fase_s","pico_onset_s","dur_s",
   "confianca_batida","batida_confiavel"}
Com --bpm-travado, recalcula só a fase pro BPM confirmado.

Com --completa (análise COMPLETA da trilha, formato do CONTRATO/referência _music.json),
soma ao MESMO JSON os campos:
  {"drop_s","secoes","fills"}
  - drop_s: maior salto de energia (RMS), SNAPADO ao downbeat mais próximo da
    grade ancorada na fase detectada. É SUGESTÃO editável (o editor crava no painel).
  - secoes: {"pre_drop":[0, drop_s], "drop":[drop_s, fade_start],
             "fade":[fade_start, dur]} — fade_start = último ponto com RMS >= max-3dB,
    snapado ao compasso.
  - fills: [{"compasso","t","intensidade"}] — por compasso do DROP, energia de onset
    da 2ª metade do compasso ÷ mediana (escalar único sobre os compassos do drop, o
    método da referência festas_music). Lista só intensidade >= 1.3; o consumidor filtra >= 1.6.
Método herdado do autoeditor de referência (pilula_prep_audio / festas_audio_124).
"""
import argparse
import json
import os
import shutil
import subprocess
import sys

import numpy as np

SR = 22050
N_FFT = 1024
HOP = 512
BPM_MIN, BPM_MAX = 60, 200


# ---------- ffmpeg: achar o binário sem depender do PATH do painel ----------
# O painel injeta o ffmpeg no PATH (config.json -> extraPath/ffmpegDir), mas o
# brain também roda FORA dele: pela venv da bancada, pelo doctor, pelos testes,
# pelo trilha_timeline chamado na mão. No macOS o PATH de um app de GUI é o
# mínimo do sistema (/usr/bin:/bin:/usr/sbin:/sbin) e `ffmpeg` some — medido na
# bancada Mac: "FileNotFoundError: [Errno 2] No such file or directory: 'ffmpeg'".
# No produto empacotado, DECUPA_FFMPEG_STRICT exige o par privado da revisão.
# Fora dele, desenvolvimento/legado preservam os fallbacks históricos.
def pasta_ffmpeg_do_runtime():
    """Pasta onde o instalador do DECUPA.VIDEO deixa o ffmpeg PRIVADO."""
    home = os.path.expanduser("~")
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or os.path.join(home, "AppData", "Local")
        return os.path.join(base, "DECUPA.VIDEO", "current", "runtime", "ffmpeg")
    return os.path.join(home, "Library", "Application Support",
                        "DECUPA.VIDEO", "current", "runtime", "ffmpeg")


def pasta_ffmpeg_legado():
    home = os.path.expanduser("~")
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or os.path.join(home, "AppData", "Local")
        return os.path.join(base, "DECUPA.VIDEO", "ffmpeg")
    return os.path.join(home, "Library", "Application Support", "DECUPA.VIDEO", "ffmpeg")


def _candidatos_ffmpeg():
    exe = "ffmpeg.exe" if os.name == "nt" else "ffmpeg"
    cands = []
    env = os.environ.get("DECUPA_FFMPEG") or os.environ.get("VIBE_FFMPEG")
    if env:
        cands.append(env)
    cands.append(os.path.join(pasta_ffmpeg_do_runtime(), exe))
    cands.append(os.path.join(pasta_ffmpeg_legado(), exe))
    if os.name == "nt":
        home = os.path.expanduser("~")
        base = os.environ.get("LOCALAPPDATA") or os.path.join(home, "AppData", "Local")
        cands.append(os.path.join(base, "Programs", "DECUPA.VIDEO", "ffmpeg", exe))
    else:
        # rede de segurança do Mac: app de GUI não herda o PATH do terminal
        cands += ["/opt/homebrew/bin/" + exe, "/usr/local/bin/" + exe,
                  "/opt/local/bin/" + exe]
    return cands


def resolver_ffmpeg():
    """Caminho utilizável; no modo comercial aceita só o par privado."""
    if os.environ.get("DECUPA_FFMPEG_STRICT", "").strip().casefold() in {
        "1", "true", "yes", "on",
    }:
        pastas = []
        ffmpeg_env = os.environ.get("DECUPA_FFMPEG")
        if ffmpeg_env:
            pastas.append(os.path.dirname(ffmpeg_env))
        ffmpeg_dir = os.environ.get("DECUPA_FFMPEG_DIR")
        if ffmpeg_dir:
            pastas.append(ffmpeg_dir)
        pastas.extend((pasta_ffmpeg_do_runtime(), pasta_ffmpeg_legado()))

        sufixo = ".exe" if os.name == "nt" else ""
        ausentes_por_pasta = []
        pastas_verificadas = []
        for pasta in pastas:
            if not pasta or pasta in pastas_verificadas:
                continue
            pastas_verificadas.append(pasta)
            caminhos = {
                nome: os.path.join(pasta, nome + sufixo)
                for nome in ("ffmpeg", "ffprobe")
            }
            ausentes = [
                nome for nome, caminho in caminhos.items()
                if not (os.path.isfile(caminho) and os.access(caminho, os.X_OK))
            ]
            if not ausentes:
                return caminhos["ffmpeg"]
            ausentes_por_pasta.append(ausentes)

        ausentes = min(ausentes_por_pasta, key=len, default=["ffmpeg", "ffprobe"])
        raise FileNotFoundError(
            "runtime FFmpeg privado incompleto; ausente: %s; "
            "pastas verificadas: %s"
            % (", ".join(ausentes), ", ".join(pastas_verificadas))
        )
    for c in _candidatos_ffmpeg():
        if c and os.path.isfile(c) and os.access(c, os.X_OK):
            return c
    achado = shutil.which("ffmpeg")
    if achado:
        return achado
    return "ffmpeg"                  # deixa o erro estourar com nome honesto


def carregar(path):
    ff = resolver_ffmpeg()
    try:
        p = subprocess.run(
            [ff, "-hide_banner", "-loglevel", "error", "-i", path,
             "-vn", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
            capture_output=True, timeout=600, check=True)
    except FileNotFoundError:
        # mensagem que o painel mostra pro editor: sem isso ele via um traceback
        raise RuntimeError(
            "não achei o ffmpeg — nem no PATH nem no runtime do DECUPA.VIDEO "
            "(%s). Reinstale o DECUPA.VIDEO ou instale o ffmpeg."
            % pasta_ffmpeg_do_runtime())
    except subprocess.CalledProcessError as e:
        detalhe = (e.stderr or b"").decode("utf-8", "replace").strip()
        raise RuntimeError("o ffmpeg não conseguiu ler «%s»%s"
                           % (path, (": " + detalhe[-400:]) if detalhe else ""))
    y = np.frombuffer(p.stdout, dtype=np.float32)
    if y.size < N_FFT * 4:
        raise RuntimeError("«%s» não tem áudio suficiente para medir a batida "
                           "(%.2fs)" % (path, y.size / float(SR)))
    return y


def onset_env(y):
    n = (len(y) - N_FFT) // HOP
    janela = np.hanning(N_FFT)
    mags = np.empty((n, N_FFT // 2 + 1), dtype=np.float32)
    for i in range(n):
        seg = y[i * HOP:i * HOP + N_FFT] * janela
        mags[i] = np.abs(np.fft.rfft(seg))
    flux = np.maximum(0.0, np.diff(mags, axis=0)).sum(axis=1)
    flux -= flux.min()
    if flux.max() > 0:
        flux /= flux.max()
    return flux                      # 1 amostra a cada HOP/SR segundos


# Janela da média MÓVEL que tira a estrutura lenta do envelope antes da
# autocorrelação. 60/BPM_MIN = 1,0 s = o período do andamento mais lento que a
# gente procura; tudo mais lento que isso é ARRANJO (seção, swell, sustentado),
# não batida.
#
# Por que isso existe (bug B6 da bancada Mac, medido em "Eternal Eclipse — The
# Ritual"): tirar só a média GLOBAL deixa a estrutura lenta dentro do sinal, e
# numa faixa densa/sustentada (épica, orquestral, lo-fi cheio) essa estrutura
# domina a autocorrelação — o ac/energia ficava 0,50–0,70 em TODOS os lags de
# 60 a 200 BPM. Resultado medido: o pico verdadeiro (lag 30 = 86 BPM, 0,69)
# empatava com o baseline, o detector escolhia um lag qualquer (114 BPM) e a
# confiança saía 0,03 → "não achei batida confiável" numa música com batida
# óbvia. Com a média local removida, o mesmo arquivo dá 86 BPM e confiança 1,0.
JANELA_DETREND_S = 60.0 / BPM_MIN


def _sem_media_local(flux, fps):
    """Envelope de onset com a média LOCAL removida (destendência).

    Passa o que oscila no ritmo da batida (período <= JANELA_DETREND_S) e
    derruba o que oscila no ritmo do arranjo. Cai pra média global quando o
    trecho é curto demais pra janela (envelopes sintéticos dos testes)."""
    v = np.asarray(flux, dtype=np.float64)
    k = int(round(float(fps or 0) * JANELA_DETREND_S))
    if k < 3 or v.size <= k:
        return v - v.mean()
    esq, dir_ = k // 2, k - 1 - k // 2
    vp = np.pad(v, (esq, dir_), mode="edge")     # borda replicada: sem degrau falso
    local = np.convolve(vp, np.ones(k) / k, mode="valid")[:v.size]
    return v - local


def detectar_bpm(flux):
    fps = SR / HOP
    lag_min = int(round(fps * 60.0 / BPM_MAX))
    lag_max = int(round(fps * 60.0 / BPM_MIN))
    x = _sem_media_local(flux, fps)
    ac = np.correlate(x, x, mode="full")[len(x) - 1:]
    ac = ac[: lag_max + 2]
    if len(ac) <= lag_min + 2:
        return 120.0
    seg = ac[lag_min:lag_max + 1].copy()
    # leve preferência por andamentos comuns (peso gaussiano em ~120 BPM)
    lags = np.arange(lag_min, lag_max + 1)
    bpms = 60.0 * fps / lags
    seg *= np.exp(-0.5 * ((np.log2(bpms / 120.0)) / 1.0) ** 2)
    lag = lag_min + int(np.argmax(seg))
    # refino parabólico do pico (sub-amostra) pro bpm bruto sair honesto
    if lag_min < lag < lag_max:
        a, b, c = ac[lag - 1], ac[lag], ac[lag + 1]
        den = a - 2 * b + c
        if abs(den) > 1e-9:
            lag = lag + 0.5 * (a - c) / den
    return 60.0 * fps / lag


# flux[i] compara as janelas i e i+1; o ataque aparece quando chega no MEIO da
# janela, não no começo. Sem somar isto a batida saía ~58 ms adiantada em toda
# música (1 a 3 quadros), e o corte caía antes do som.
ATRASO_FLUX_S = (0.5 * HOP + 0.5 * N_FFT) / SR


def refinar_bpm(flux, bpm):
    """Afina o andamento usando a faixa inteira.

    O pico da autocorrelação mede UM intervalo de batida: a 128 BPM, uma amostra
    vale ~6 BPM e o arredondamento errava 1 BPM (0,3 s de deriva em 40 s). Aqui o
    envelope inteiro é comparado com um pulso regular em volta do valor achado."""
    fps = SR / HOP
    x = _sem_media_local(flux, fps)
    if len(x) < fps * 8:
        return bpm
    t = np.arange(len(x)) / fps
    candidatos = np.arange(bpm * 0.98, bpm * 1.02, 0.02)
    forca = np.zeros(len(candidatos))
    for h in (1, 2, 4):
        forca += np.array([abs(np.dot(x, np.exp(-2j * np.pi * h * b / 60.0 * t)))
                           for b in candidatos])
    return float(candidatos[int(np.argmax(forca))])


def fase_do_beat(flux, bpm):
    fps = SR / HOP
    periodo = fps * 60.0 / bpm
    n_fases = max(8, int(round(periodo)))
    forca = np.zeros(n_fases)
    idx = np.arange(len(flux))
    for f in range(n_fases):
        sel = np.abs((idx - f * periodo / n_fases) % periodo) < 1.0
        forca[f] = flux[sel].sum()
    melhor = int(np.argmax(forca))
    # centro de massa em volta do pico: sem ele a fase só cai em degraus de 23 ms
    centro = melhor * periodo / n_fases
    dist = (idx - centro + periodo / 2.0) % periodo - periodo / 2.0
    perto = np.abs(dist) <= 2.0
    peso = flux[perto] - np.median(flux)
    peso = np.maximum(0.0, peso)
    if peso.sum() > 0:
        centro += float((dist[perto] * peso).sum() / peso.sum())
    return (centro / fps + ATRASO_FLUX_S) % (periodo / fps)


# Limiar único de confiança da batida (o mesmo do trilha_timeline): abaixo
# disso a análise vira modo manual no painel, nunca grade inventada.
LIMIAR_CONFIANCA = 0.45


def confianca_da_batida(flux, bpm, fps):
    """Confiança conservadora da periodicidade (0..1).

    Autocorrelação alta sozinha engana em música ambiente: uma curva muito lisa
    fica parecida com ela mesma em *todos* os andamentos. Aqui o pico do BPM
    precisa se destacar do percentil 90 dos outros lags. Foi essa diferença que
    separou, na bancada, Feel So Close/loops de bateria da curva lisa de Ember.

    A comparação roda sobre o envelope SEM A MÉDIA LOCAL (`_sem_media_local`):
    do contrário a estrutura lenta da faixa levanta o piso de todos os lags
    junto com o pico e o destaque zera em música densa (B6 — ver o comentário
    de JANELA_DETREND_S).
    """
    v = np.asarray(flux, dtype=np.float64)
    if v.size < 16 or not (float(bpm or 0) > 0) or not (float(fps or 0) > 0):
        return 0.0
    x = _sem_media_local(v, fps)
    energia = float(np.dot(x, x))
    if energia <= 1e-12:
        return 0.0
    ac = np.correlate(x, x, mode="full")[len(x) - 1:]
    lag = int(round(float(fps) * 60.0 / float(bpm)))
    if lag <= 0 or lag >= len(ac):
        return 0.0
    # Mesma faixa de busca do detector (60..200 BPM), sem depender de detalhes
    # privados do módulo carregado.
    lo = max(1, int(round(float(fps) * 60.0 / 200.0)))
    hi = min(len(ac) - 1, int(round(float(fps) * 60.0 / 60.0)))
    if hi <= lo:
        return 0.0
    seg = ac[lo:hi + 1] / energia
    pico = float(ac[lag]) / energia
    referencia = float(np.percentile(seg, 90))
    # 0,15 de destaque já é uma periodicidade muito nítida; abaixo de 0,05 a
    # leitura não tem sustentação suficiente para mover markers do editor.
    return round(float(np.clip((pico - referencia) / 0.15, 0.0, 1.0)), 3)


# ---------- Análise COMPLETA (--completa): drop / seções / fills ----------
RMS_WIN = 2048                       # janela do RMS (amostras)


def rms_curva(y):
    """Curva de energia (RMS) por frame (hop=HOP), vetorizada por soma acumulada.
    Retorna (rms_lin, fps_rms)."""
    y = y.astype(np.float64)
    cs = np.concatenate([[0.0], np.cumsum(y * y)])
    n = 1 + max(0, (len(y) - RMS_WIN) // HOP)
    if n <= 0:
        return np.zeros(1), SR / HOP
    idx = np.arange(n) * HOP
    somas = cs[idx + RMS_WIN] - cs[idx]
    return np.sqrt(somas / RMS_WIN + 1e-12), SR / HOP


def _suavizar(v, win_frames):
    k = max(1, int(win_frames))
    if k <= 1 or len(v) <= 1:
        return v
    ker = np.ones(k) / k
    return np.convolve(v, ker, mode="same")


def detectar_drop(rms_lin, fps, dur, bar):
    """Maior subida SUSTENTADA de energia (média depois - média antes) na curva
    RMS suavizada ~1s — o 'drop'. Restringe a busca (precisa de runway; não no fim).
    Retorna o tempo BRUTO (ainda sem snap). Método da referência pilula_prep_audio."""
    rms_s = _suavizar(rms_lin, 1.0 * fps)
    n = len(rms_s)
    Wa = max(1, int(3.0 * fps))
    Wb = max(1, int(4.0 * fps))
    lo = max(int(max(6.0, bar) * fps), Wa)
    hi = int(min(0.62 * dur, dur - 5.0) * fps)
    if hi <= lo + 1 or n <= lo + 1:
        return max(6.0, dur * 0.2)
    hi = min(hi, n - 1)
    cs = np.concatenate([[0.0], np.cumsum(rms_s)])
    i = np.arange(lo, hi)
    a0 = np.maximum(0, i - Wa)
    b1 = np.minimum(n, i + Wb)
    antes = (cs[i] - cs[a0]) / np.maximum(1, i - a0)
    depois = (cs[b1] - cs[i]) / np.maximum(1, b1 - i)
    passo = depois - antes
    return float(i[int(np.argmax(passo))]) / fps


def _fade_start(rms_lin, fps, dur):
    """Último ponto com RMS >= (max - 3 dB), + um rabinho (0,5s). Ainda sem snap."""
    rms_s = _suavizar(rms_lin, 0.5 * fps)
    db = 20.0 * np.log10(rms_s + 1e-9)
    thr = float(db.max()) - 3.0
    acima = np.where(db >= thr)[0]
    if len(acima) == 0:
        return dur
    return min(dur, acima[-1] / fps + 0.5)


def _onset_energia(flux, t0, t1, fps_env):
    a = max(0, int(t0 * fps_env))
    b = min(len(flux), int(t1 * fps_env))
    return float(flux[a:b].sum()) if b > a else 0.0


def analise_completa(y, flux, dur, bpm, fase):
    """Parte extra do --completa: {drop_s, secoes, fills}.
    - flux: envelope de onset (saída de onset_env), reaproveitado pros fills.
    - drop = maior salto de energia (RMS), refinado no ataque real (maior onset numa
      janela enviesada pra frente, à la referência festas_audio) — o drop É um downbeat.
    - a grade de COMPASSOS é ANCORADA no drop (offset = drop % bar): isso alinha os
      compassos à estrutura musical real. A `fase` (fase de BATIDA) sozinha não diz
      qual das 4 batidas é o "1"; o drop diz. Por isso snapamos o drop à batida mais
      próxima da fase detectada e usamos ele como âncora dos downbeats.
    Todos os números são SUGESTÃO editável (o editor crava no painel)."""
    periodo = 60.0 / bpm
    bar = 4.0 * periodo
    fps_env = SR / HOP

    # --- drop: maior salto de energia (RMS) + ataque real do drop ---
    # o step RMS é suavizado ~1s, então dispara um TIQUINHO antes do ataque; o ataque
    # real é o onset mais forte numa janela enviesada pra frente (o drop É um downbeat).
    rms_lin, fps_rms = rms_curva(y)
    drop_raw = detectar_drop(rms_lin, fps_rms, dur, bar)
    lo_t = max(0.0, drop_raw - 0.5 * periodo)
    hi_t = min(dur, drop_raw + 1.5 * periodo)
    a = int(lo_t * fps_env)
    b = min(len(flux), int(hi_t * fps_env))
    drop_s = ((a + int(np.argmax(flux[a:b]))) / fps_env + ATRASO_FLUX_S
              if b > a else drop_raw)
    drop_s = float(min(max(0.0, drop_s), dur))

    # grade de compassos ancorada no drop (o drop é downbeat)
    offset = drop_s - bar * np.floor(drop_s / bar) if bar > 0 else 0.0

    def snap_bar(t):
        return offset + round((t - offset) / bar) * bar

    # --- fade_start: último RMS forte (>= max-3dB), snapado no compasso, clampado ---
    fade_raw = _fade_start(rms_lin, fps_rms, dur)
    fade_start = snap_bar(fade_raw)
    if fade_start <= drop_s:
        fade_start = drop_s + bar
    if fade_start > dur + 1e-6:                    # não passar do fim
        k = int((dur - offset) // bar)
        fade_start = offset + k * bar
        if fade_start <= drop_s:
            fade_start = min(dur, drop_s + bar)
    fade_start = float(min(max(drop_s, fade_start), dur))

    # --- fills: por compasso do DROP, energia onset da 2ª metade ÷ mediana ---
    # mediana = escalar único sobre os compassos do drop (métoda referência festas_music).
    compassos = []
    bar_ini = drop_s
    while bar_ini + bar <= fade_start + 1e-6:
        e2 = _onset_energia(flux, bar_ini + bar / 2.0, bar_ini + bar, fps_env)
        comp = int(round((bar_ini - offset) / bar))    # nº do compasso desde o início
        compassos.append((comp, bar_ini, e2))
        bar_ini += bar
    med = float(np.median([e for _, _, e in compassos])) if compassos else 0.0
    fills = []
    for comp, t, e2 in compassos:
        inten = (e2 / med) if med > 0 else 0.0
        if inten >= 1.3:                               # consumidor filtra >= 1.6
            fills.append({"compasso": comp, "t": round(float(t), 3),
                          "intensidade": round(float(inten), 3)})

    return {
        "drop_s": round(drop_s, 3),
        "secoes": {"pre_drop": [0.0, round(drop_s, 3)],
                   "drop": [round(drop_s, 3), round(fade_start, 3)],
                   "fade": [round(fade_start, 3), round(float(dur), 3)]},
        "fills": fills,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("audio")
    ap.add_argument("--bpm-travado", type=float, default=0.0)
    ap.add_argument("--completa", action="store_true",
                    help="soma drop_s/secoes/fills ao JSON (análise completa da trilha)")
    args = ap.parse_args()

    y = carregar(args.audio)
    dur = len(y) / SR
    flux = onset_env(y)

    if args.bpm_travado > 0:
        bpm_final = args.bpm_travado
        bruto = None
    else:
        bruto = refinar_bpm(flux, detectar_bpm(flux))
        bpm_final = round(bruto)     # sempre arredondar o quebrado

    oitavas = sorted({int(round(b)) for b in
                      (bpm_final / 2, bpm_final, bpm_final * 2)
                      if BPM_MIN <= b <= BPM_MAX * 1.25})
    fase = fase_do_beat(flux, bpm_final)
    pico = float(np.argmax(flux)) * HOP / SR + ATRASO_FLUX_S

    saida = {
        "bpm_bruto": round(float(bruto), 2) if bruto else None,
        "sugestao": int(round(bpm_final)),
        "oitavas": [int(o) for o in oitavas],
        "fase_s": round(float(fase), 3),
        "pico_onset_s": round(float(pico), 2),
        "dur_s": round(float(dur), 2)}

    # O portão do painel (portao.confiancaBatida) só aceita a análise com o
    # "sim" literal da batida: sem estes campos o assistente caía SEMPRE no
    # modo manual ("não achei batida confiável") e a luzinha morria.
    confianca = confianca_da_batida(flux, bpm_final, SR / HOP)
    saida["confianca_batida"] = confianca
    saida["batida_confiavel"] = bool(confianca >= LIMIAR_CONFIANCA)

    if args.completa:
        saida.update(analise_completa(y, flux, dur, bpm_final, fase))

    print(json.dumps(saida), flush=True)


if __name__ == "__main__":
    # O painel mostra o stderr cru pro editor quando o script morre. Erro NOSSO
    # (ffmpeg ausente, arquivo ilegível) sai como UMA frase; qualquer outro
    # continua com traceback completo, que é o que serve pra depurar.
    try:
        main()
    except RuntimeError as erro:
        print(str(erro), file=sys.stderr, flush=True)
        sys.exit(2)
