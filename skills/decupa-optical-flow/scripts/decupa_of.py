# -*- coding: utf-8 -*-
r"""
decupa_of.py  -  decupagem de brutos por OPTICAL FLOW (etapa 1, sem IA, sem token) + visão opcional (etapa 2).

Mede o movimento de câmera de cada bruto, acha os takes contínuos (in/out), dá nota com o modelo calibrado no
gabarito de um editor (AUC 0,83), veta borrão/parado/curto, mede o SOLAVANCO de cada take escolhido (tremor de mão,
engasgo de cadência, trecho instável) e apara o in/out quando o tranco está na ponta. Sai um XML para o Premiere/
DaVinci (trilhas OURO, DÚVIDA, LIXO) + JSON + CSV.

Funciona em QUALQUER frame rate (23,976, 24, 25, 29,97, 30, 50, 59,94, 60, 120, VFR de celular) e QUALQUER
resolução/proporção (720p a 8K, 16:9, 4:3, 1:1, 9:16, com rotação de celular) SEM mexer na calibragem: tudo é medido
numa grade fixa de tempo (1 amostra a cada 0,1001 s, normalizada pelo intervalo real entre os quadros) e num quadro
de análise com o lado menor = 270 px. A régua de solavanco mede em % da altura do quadro por segundo.

Requisitos: Python 3.10+, numpy, opencv-python, ffmpeg e ffprobe no PATH.  (pip install numpy opencv-python)

Uso:
  python decupa_of.py analisar <pasta ou arquivos...> [--saida PASTA] [--compressao 2.7] [--orc-ouro MIN]
                      [--orc-duvida 6] [--seq-fps 23.976] [--sem-regua] [--workers N]
  python decupa_of.py ia <pasta de saída>        # etapa 2 opcional (visão); precisa de chave de API: ver LEIA-ME
  python decupa_of.py medir <arquivo> [t0 t1]    # só imprime as medidas de um trecho (para conferir)

  --compressao  bruto:ouro. 2,7 = institucional/evento (padrão); 6 = aftermovie/pílula (bem mais seletivo).
  --orc-ouro    minutos de OURO (sobrepõe a compressão). --orc-duvida: minutos de DÚVIDA (padrão 6).
  --seq-fps     frame rate da sua timeline (padrão 23.976): é nele que o ENGASGO (judder) é medido.
  --saida-altura  altura da entrega em px (padrão 1080), só para mostrar o tremor também em px.
"""
import argparse
import base64
import csv
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

# =====================================================================================================================
# CALIBRAGEM  (não mude: é o que foi medido no gabarito do editor)
# =====================================================================================================================
DT_REF = 3 / 29.97          # 0,1001 s: intervalo entre amostras da calibragem (29,97p passo 3 = 59,94p passo 6)
LADO_REF = 270              # lado menor do quadro de análise da calibragem (480x270 em 16:9)
LARG_REF, ALT_REF = 480, 270

# preset "bruto" (decupagem de evento). Tempos em segundos; magnitudes em px por amostra no quadro de referência.
PRESET = {
    "static_threshold": 1.0, "pan_min_ratio": 1.6, "tilt_min_ratio": 1.6, "dolly_divergence_threshold": 0.45,
    "travelling_parallax_threshold": 0.30, "blur_threshold": 50.0, "smoothing_window": 4, "hysteresis_frames": 3,
    "merge_gap_max": 0.3, "min_segment": 1.0, "target_segment": 3.0, "max_segment": 8.0,
    "pause_min": 0.40,        # pausa parada que separa takes
    "reversal_dip": 0.45,     # inversão de sentido só corta se a velocidade cair abaixo de 45% do pico local
    "parallax_lock": 0.30,    # paralaxe alta = órbita: a "inversão" é espacial, não corta
    "min_take": 1.5,          # take mais curto que isso = lixo "curto"
    "coerencia_seg": 0.6,     # apara a entrada/saída errática (câmera "achando o take")
    "coerencia_skip_par": False,
}
# variações por tipo de evento (sobrepõem o preset): --evento show|festa|casamento|formatura
VARIANTES = {"show": {"static_threshold": 1.3, "max_segment": 1.8}, "festa": {"static_threshold": 1.3, "max_segment": 2.0},
             "casamento": {"static_threshold": 0.9, "max_segment": 4.0}, "formatura": {"static_threshold": 1.0, "max_segment": 3.0}}

PISO_MAG = 0.35             # abaixo disso a amostra é parada/ruído
PISO_MOV_SUAVE = 1.5        # movimento mínimo para a suavidade da aceleração valer cheia
JANELA_SUAVE_S = 0.5
BLUR_MIN = 150.0            # veto de foco: pior trecho (p10) do take abaixo disto = desfocado
FRAC_ESTATICA_MAX = 0.5     # veto: metade do take parado

# MODELO DE NOTA (regressão logística, 15 medidas, AUC 0,83 em validação cruzada no gabarito do editor).
# nota = soma(w * (medida - mu) / sd) + b   ->  quanto maior, mais "take que o editor guardaria".
MODELO = {
    "feats": ["blur_p10", "borda_fim", "borda_ini", "direcionalidade", "div_media", "dur", "fracao_estatica",
              "mag_media", "mov_assunto", "mov_camera", "pos_centro", "regvar_media", "reversoes_ps",
              "suavidade_acel", "tremor_residual"],
    "mu": [753.4981794871795, 0.26153846153846155, 0.26666666666666666, 0.6234133079048559, 0.4331150542727114,
           4.948533333333333, 0.010698331965628527, 5.680956433483199, 3.2688436144424435, 2.4982530785232897,
           0.5129990704560062, 0.5285862545587119, 0.8098438105670921, 0.15174779115155732, 0.4350417407572525],
    "sd": [656.5080436717133, 0.43947251867956005, 0.44221663871405337, 0.2747494159706992, 1.214468728415192,
           6.170037826224166, 0.069814271232771, 3.3586026886993854, 2.215705959599608, 2.664463946867234,
           0.3082994095855653, 0.1979285712631949, 0.7373245352421999, 0.09164094915614557, 0.23687417694749946],
    "w": [-0.25764475772027706, -0.6461350872728157, -0.587529455034002, 0.6195313985051277, 0.10543874368359876,
          -0.010872336421343097, -0.508358141344399, 1.4607670050856112, -1.0150731802035045, -0.7738623663478212,
          0.1842855343607224, -0.07973184331565665, 0.24173149506378538, 0.9989553384293136, -0.670440597578177],
    "b": -0.7202564108539845,
}

# RÉGUA DE SOLAVANCO (calibrada em montagens reais: px de uma saída 1920 de altura, por quadro de 23,976).
# Aqui vira % da altura do quadro POR SEGUNDO, que não depende de resolução nem de frame rate.
_C = 23.976 / 1920.0
REGUA = {
    "tremido_mao": 4.5 * _C,      # TREMIDO: tremor de mão acima disto (0,056 alturas/s)
    "atencao_mao": 3.0 * _C,      # atenção-tremor
    "giro": 0.2 * 23.976,         # TREMIDO: giro (roll) de mão, graus por segundo (RMS)
    "engasgo": 4.0 * _C,          # ENGASGO: parte do tremor que vem só da cadência (judder)
    "engasgo_razao": 1.25,        # ... e o que se vê é >= 1,25x o tremor de mão
    "janela": 5.0 * _C,           # TRECHO-INSTÁVEL: pior 0,5 s passa disto ...
    "janela_razao": 3.0,          # ... e é >= 3x o tremor do take inteiro
    "pan_rapido": 15.0 * _C,      # chicote (só informativo)
    "queda_foco": 0.55,           # FOCO-OSCILA: pior quadro / mediana do take
    "confianca": 0.35,            # CONFERIR: rastreio pouco confiável (fumaça, strobe, escuro)
}
REGUA_LADO = 202                  # lado menor do quadro de análise da régua (360x202 em 16:9)
REGUA_JANELA_S = 0.4              # alisamento da trajetória (meia-largura 0,2 s)
REGUA_PIOR_S = 0.5


# =====================================================================================================================
# VÍDEO: sondagem e decodificação numa grade fixa de tempo
# =====================================================================================================================
def _fr(s):
    try:
        a, b = str(s).split("/")
        return float(a) / float(b) if float(b) else 0.0
    except Exception:
        try:
            return float(s)
        except Exception:
            return 0.0


_PROBE = {}


def sondar(path):
    """dict(w, h, fps, dur, vfr): largura/altura COMO EXIBIDAS (rotação do celular aplicada)."""
    if path in _PROBE:
        return _PROBE[path]
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                        "stream=width,height,avg_frame_rate,r_frame_rate,duration:stream_side_data=rotation:"
                        "stream_tags=rotate:format=duration", "-of", "json", path], capture_output=True, text=True)
    j = json.loads(r.stdout or "{}")
    if not j.get("streams"):
        raise IOError("sem vídeo legível: %s" % path)
    s = j["streams"][0]
    rot = 0
    for sd in s.get("side_data_list", []) or []:
        if "rotation" in sd:
            rot = int(round(float(sd["rotation"])))
    if not rot:
        try:
            rot = int((s.get("tags") or {}).get("rotate", 0))
        except Exception:
            rot = 0
    w, h = int(s["width"]), int(s["height"])
    if abs(rot) % 180 == 90:
        w, h = h, w
    avg, rr = _fr(s.get("avg_frame_rate")), _fr(s.get("r_frame_rate"))
    fps = avg or rr or 30.0
    dur = _fr(s.get("duration")) or _fr((j.get("format") or {}).get("duration"))
    _PROBE[path] = dict(w=w, h=h, fps=fps, dur=dur, vfr=bool(avg and rr and abs(avg - rr) > 0.05 * rr))
    return _PROBE[path]


def tamanho_analise(w, h, lado):
    """Quadro de análise com o lado MENOR = `lado` px (pares). 16:9 com lado 270 = 480x270, igual à calibragem."""
    if w >= h:
        aw, ah = lado * w / h, lado
    else:
        aw, ah = lado, lado * h / w
    return int(round(aw / 2)) * 2, int(round(ah / 2)) * 2


_RE_PTS = re.compile(rb"pts_time:\s*(-?[0-9.]+(?:e-?[0-9]+)?)")


class LeituraIncompleta(IOError):
    """O ffmpeg parou antes do fim do trecho (placa de vídeo sobrecarregada, arquivo cortado)."""


def com_releitura(medir):
    """Roda medir(hw=True); se a leitura por placa de vídeo vier incompleta, mede de novo pelo processador."""
    try:
        return medir(True)
    except LeituraIncompleta:
        return medir(False)


def amostras(path, t0=0.0, t1=None, passo=DT_REF, lado=LADO_REF, todos=False, hw=True):
    """Gerador de (t, quadro_cinza) com t em segundos do ARQUIVO.
    todos=False: 1 quadro por ponto da grade t0, t0+passo, t0+2*passo... (o 1º quadro em cada ponto, tolerância de
                 meio quadro): é a amostragem da calibragem, sem depender do fps.
    todos=True : todos os quadros nativos (régua de solavanco).
    O tempo de cada quadro vem do próprio arquivo (pts), então VFR de celular também funciona."""
    info = sondar(path)
    W, H = tamanho_analise(info["w"], info["h"], lado)
    tol = 0.5 / max(info["fps"], 1.0)
    vf = []
    if not todos:   # 1º quadro de cada célula da grade (sem rajada depois de buraco em VFR)
        vf.append("select='isnan(prev_selected_t)+gt(floor((t-start_t+%.6f)/%.6f)\\,floor((prev_selected_t-start_t+%.6f)/%.6f))'"
                  % (tol, passo, tol, passo))
    vf += ["scale=%d:%d:flags=area" % (W, H), "format=gray", "showinfo"]
    cmd = ["ffmpeg", "-hide_banner", "-nostdin", "-loglevel", "info"]
    if hw:
        cmd += ["-hwaccel", "auto"]
    if t0 > 0:
        cmd += ["-ss", "%.3f" % t0]
    cmd += ["-i", path]
    if t1 is not None:
        cmd += ["-t", "%.3f" % max(0.05, t1 - t0)]
    cmd += ["-map", "0:v:0", "-an", "-vf", ",".join(vf), "-fps_mode", "passthrough", "-f", "rawvideo", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    pts, fim, erro = [], [False], []

    def ler_err():
        for linha in p.stderr:
            m = _RE_PTS.search(linha) if b"showinfo" in linha.lower() or b"Parsed_showinfo" in linha else None
            if m:
                pts.append(float(m.group(1)))
            elif b"rror" in linha:
                erro.append(linha.decode("utf-8", "replace").strip())
        fim[0] = True

    th = threading.Thread(target=ler_err, daemon=True)
    th.start()
    n_bytes, k, base, t = W * H, 0, None, t0
    try:
        while True:
            buf = p.stdout.read(n_bytes)
            if not buf or len(buf) < n_bytes:
                break
            while len(pts) <= k and not fim[0]:
                time.sleep(0.001)
            if len(pts) <= k:
                break
            if base is None:
                base = pts[k]
            t = t0 + (pts[k] - base)
            k += 1
            yield t, np.frombuffer(buf, np.uint8).reshape(H, W)
    finally:
        try:
            p.stdout.close()
        except Exception:
            pass
        p.wait()
        th.join(timeout=5)
    fim_esperado = min(t1 if t1 is not None else info["dur"], info["dur"] or 1e9)
    if k and (p.returncode or fim_esperado - t > max(0.5, 3 * passo)):
        if hw:
            raise LeituraIncompleta("leitura parou em %.1f s de %.1f s" % (t, fim_esperado))
        print("  aviso: %s só pôde ser lido até %.1f s de %.1f s" % (os.path.basename(path), t, fim_esperado))
    if k == 0 and hw:                     # alguns sistemas não decodificam por hardware: tenta de novo em software
        yield from amostras(path, t0, t1, passo, lado, todos, hw=False)
    elif k == 0 and erro:
        raise IOError("ffmpeg não leu %s: %s" % (os.path.basename(path), erro[-1][:160]))


# =====================================================================================================================
# ETAPA 1a: série de movimento (Farneback) normalizada
# =====================================================================================================================
def _raio_medio(W, H):
    ys, xs = np.mgrid[0:H, 0:W]
    return float(np.mean(np.hypot(xs - W / 2.0, ys - H / 2.0)))


_RAIO_REF = _raio_medio(LARG_REF, ALT_REF)


def serie_movimento(path, t0=0.0, t1=None):
    return com_releitura(lambda hw: _serie_movimento(path, t0, t1, hw))


def _serie_movimento(path, t0, t1, hw):
    """Série do bruto: 1 linha a cada 0,1 s com mag, h, v (direção da CÂMERA), div (zoom/dolly), blur (nitidez),
    regvar (paralaxe relativa) e par (paralaxe absoluta). Tudo convertido para a régua da calibragem:
      * deslocamento acumulado lido numa grade uniforme de 0,1001 s: o mesmo movimento dá o mesmo número em qualquer
        fps ou em VFR (ver o comentário no fim da função);
      * quadro com lado menor 270 px: o mesmo movimento dá o mesmo número em 720p, 4K ou 8K;
      * divergência x (raio médio da referência / raio médio deste quadro): proporções diferentes de 16:9."""
    info = sondar(path)
    W, H = tamanho_analise(info["w"], info["h"], LADO_REF)
    ys, xs = np.mgrid[0:H, 0:W]
    dxr, dyr = xs - W / 2.0, ys - H / 2.0
    dist = np.sqrt(dxr ** 2 + dyr ** 2) + 1e-6
    k_div = _RAIO_REF / _raio_medio(W, H)
    gh, gw = H // 3, W // 3
    nomes = ("mag", "h", "v", "div")
    pts, brutos, nit = [], [], []         # instante, deslocamento desde o quadro anterior (px) e nitidez
    prev, tprev = None, None
    tq, hq = [], []                       # tempo e histograma de cada quadro amostrado (corte de câmera)
    for t, g in amostras(path, t0, t1, hw=hw):
        hst = cv2.calcHist([g], [0], None, [32], [0, 256])
        tq.append(t); hq.append(hst / (hst.sum() + 1e-9))
        if prev is not None and t - tprev <= 1e-4:
            continue
        if prev is None:
            brutos.append([0.0] * 13)
        else:
            f = cv2.calcOpticalFlowFarneback(prev, g, None, 0.5, 3, 15, 3, 5, 1.2, 0)
            mag = cv2.magnitude(f[..., 0], f[..., 1])
            reg = [float(np.mean(mag[r * gh:(r + 1) * gh, c * gw:(c + 1) * gw])) for r in range(3) for c in range(3)]
            brutos.append([float(np.mean(mag)),
                           -float(np.mean(f[..., 0])), -float(np.mean(f[..., 1])),      # flow negado = sentido da câmera
                           float(np.mean((f[..., 0] * dxr + f[..., 1] * dyr) / dist)) * k_div] + reg)
        pts.append(t)
        nit.append(float(cv2.Laplacian(g, cv2.CV_64F).var()) * K_BLUR)
        prev, tprev = g, t
    S = {k: [] for k in ("t", "mag", "h", "v", "div", "blur", "regvar", "par")}
    if len(pts) >= 2:
        # Em 24p e 25p os quadros não caem na grade de 0,1001 s (o intervalo alterna entre 2 e 3 quadros), e essa
        # irregularidade virava «tremor» falso. O deslocamento ACUMULADO é lido na grade uniforme e derivado de novo.
        # Em 30p, 60p e 120p os quadros já caem na grade e o resultado é o mesmo número da calibragem.
        acum = np.cumsum(np.asarray(brutos), axis=0)
        grade = np.arange(pts[0], pts[-1] + 0.5 * DT_REF, DT_REF)
        grade = grade[grade <= pts[-1] + 1e-3]
        d = np.diff(np.stack([np.interp(grade, pts, acum[:, j]) for j in range(acum.shape[1])], axis=1), axis=0)
        reg = d[:, 4:]
        S["t"] = [round(float(x), 4) for x in grade[1:]]
        for j, k in enumerate(nomes):
            S[k] = [round(float(x), 4) for x in d[:, j]]
        S["blur"] = [round(float(x), 1) for x in np.interp(grade[1:], pts, nit)]
        S["regvar"] = [round(float(x), 4) for x in reg.std(axis=1) / (reg.mean(axis=1) + 1e-6)]
        S["par"] = [round(float(x), 4) for x in reg.std(axis=1)]
    S["fps_amostra"] = 1.0 / DT_REF
    S["fps_video"], S["dur"], S["w"], S["h_px"] = info["fps"], info["dur"], info["w"], info["h"]
    S["dur"] = S["dur"] or ((S["t"][-1] + DT_REF) if S["t"] else 0.0)
    S["cortes"] = detectar_cortes(tq, hq)
    return S


# Nitidez = variância do Laplaciano no quadro de análise (redução por ÁREA, que não depende da resolução de origem).
# A calibragem media num proxy de 1/4 da resolução reduzido de novo por interpolação linear, o que fazia a MESMA cena
# medir mais "nítida" numa câmera 5,9K do que numa 4K. K_BLUR traz a medida nova para a mesma escala, na média do
# gabarito (5,9K 29,97p e 4K 59,94p), e mantém o veto de foco (BLUR_MIN 150) com a mesma seletividade.
K_BLUR = 1.22               # medido em 24 clipes do gabarito: mesma fração reprovada pelo veto de foco (5,7% x 5,8%)


def detectar_cortes(tq, hq, lim=0.45):
    """Corte seco DENTRO do arquivo (material já editado, troca de câmera): o histograma muda e NÃO volta no quadro
    seguinte (flash e strobe voltam). Arquivo de câmera normal não tem corte: devolve lista vazia."""
    cortes = []
    for j in range(1, len(hq)):
        if cv2.compareHist(hq[j - 1], hq[j], cv2.HISTCMP_BHATTACHARYYA) < lim:
            continue
        if j + 1 < len(hq) and cv2.compareHist(hq[j - 1], hq[j + 1], cv2.HISTCMP_BHATTACHARYYA) < lim:
            continue
        if not cortes or tq[j] - cortes[-1] > 0.5:
            cortes.append(round(tq[j], 3))
    return cortes


def shots_de(S):
    """Trechos contínuos de câmera [(ini, fim)] a partir dos cortes."""
    if not S["t"]:
        return []
    ini, fim = S["t"][0] - DT_REF, S["t"][-1] + DT_REF
    pts = [ini] + [c for c in S.get("cortes", []) if ini < c < fim] + [fim]
    return [(a, b) for a, b in zip(pts, pts[1:]) if b - a > 0.2]


# =====================================================================================================================
# ETAPA 1b: takes contínuos (in/out) — o "coalescedor"
# =====================================================================================================================
def _media_movel(x, janela):
    x = np.asarray(x, float)
    w = min(int(janela), len(x))
    if w % 2 == 0:
        w -= 1
    if w <= 1:
        return x.copy()
    return np.convolve(x, np.ones(w) / w, mode="same")


def _classifica(mag, h, v, dv, blur, par, p):
    """Tipo de movimento de UMA amostra (já alisada)."""
    if mag < p["static_threshold"]:
        return "static"
    ah, av = abs(h), abs(v)
    ediv = 0.0 if blur < p["blur_threshold"] else dv        # amostra borrada: divergência não é confiável
    if abs(ediv) > p["dolly_divergence_threshold"] and abs(ediv) > max(ah, av) * 0.5:
        return "dolly_in" if ediv > 0 else "dolly_out"
    if ah > p["static_threshold"] and ah / (av + 1e-6) > p["pan_min_ratio"]:
        return "pan_right" if h > 0 else "pan_left"
    if av > p["static_threshold"] and av / (ah + 1e-6) > p["tilt_min_ratio"]:
        return "tilt_down" if v > 0 else "tilt_up"
    if abs(ediv) > p["dolly_divergence_threshold"]:
        return "dolly_in" if ediv > 0 else "dolly_out"
    if par > p["travelling_parallax_threshold"]:
        return "travelling"
    return "undefined"


def montar_takes(S, p):
    """Take = corrida MÁXIMA de movimento contínuo dentro de um trecho de câmera. Fronteira só em:
      (a) corte de câmera; (b) pausa parada >= pause_min (o parado das pontas é aparado, não vira take);
      (c) inversão CONFIRMADA de sentido: o eixo dominante troca de sinal E a velocidade cai num vale (< reversal_dip
          x o pico local) E a paralaxe é baixa. Paralaxe alta = órbita: a «inversão» é primeiro plano x fundo, não corta.
    Depois apara a entrada/saída errática (a câmera «achando» o take) até haver 0,6 s coerente com a direção do take."""
    t = np.asarray(S["t"], float)
    n = len(t)
    if n == 0:
        return []
    sw = p["smoothing_window"]
    mag, hh, vv, dv = (_media_movel(S[k], sw) for k in ("mag", "h", "v", "div"))
    blur, par = np.asarray(S["blur"], float), np.asarray(S["par"], float)
    fa = 1.0 / DT_REF
    moving = mag >= p["static_threshold"]
    pause_q = max(1, int(round(p["pause_min"] * fa)))
    win = max(1, int(round(0.4 * fa)))
    coh = int(round(p.get("coerencia_seg", 0.0) * fa))
    shots = shots_de(S)

    def grupo(i):
        for k, (a, b) in enumerate(shots):
            if a <= t[i] < b:
                return k
        return len(shots) - 1

    grupos = defaultdict(list)
    for i in range(n):
        grupos[grupo(i)].append(i)

    def apara_fim(cur):
        j = len(cur) - 1
        while j >= 0 and not moving[cur[j]]:
            j -= 1
        return cur[:j + 1]

    def pausas(pos):
        takes, cur, parado = [], [], 0
        for k in pos:
            if moving[k]:
                parado = 0
                cur.append(k)
            else:
                parado += 1
                if cur:
                    cur.append(k)
                if parado >= pause_q and cur:
                    takes.append(apara_fim(cur))
                    cur, parado = [], 0
        if cur:
            takes.append(apara_fim(cur))
        return [x for x in takes if x]

    def inversoes(pos):
        if len(pos) < 3:
            return [pos]
        eixo = hh if np.abs(hh[pos]).sum() >= np.abs(vv[pos]).sum() else vv
        eps = p["static_threshold"]
        cuts, ult_sinal, ult_i = [], 0, None
        for i, k in enumerate(pos):
            s = 1 if eixo[k] > eps else (-1 if eixo[k] < -eps else 0)
            if s == 0:
                continue
            if ult_sinal and s != ult_sinal and ult_i is not None:
                a, b = ult_i, i
                piv = min(range(a, b + 1), key=lambda j: mag[pos[j]])
                lo, hi = max(0, piv - win), min(len(pos) - 1, piv + win)
                pico = max(mag[pos[j]] for j in range(lo, hi + 1)) or 1e-6
                par_loc = sum(par[pos[j]] for j in range(a, b + 1)) / (b - a + 1)
                if mag[pos[piv]] < p["reversal_dip"] * pico and par_loc < p["parallax_lock"]:
                    cuts.append(piv)
            ult_sinal, ult_i = s, i
        if not cuts:
            return [pos]
        res, ant = [], 0
        for c in cuts:
            res.append(pos[ant:c + 1])
            ant = c + 1
        res.append(pos[ant:])
        return [r for r in res if r]

    def coerente_trim(pos):
        if coh <= 1 or len(pos) < 2 * coh:
            return pos
        if p.get("coerencia_skip_par", True) and par[pos].mean() >= p["parallax_lock"]:
            return pos
        if np.abs(hh[pos]).sum() >= np.abs(vv[pos]).sum():
            ch, ou = hh, vv
        else:
            ch, ou = vv, hh
        sinal = 1 if ch[pos].sum() >= 0 else -1

        def ok(k):
            return abs(ch[k]) >= abs(ou[k]) and (1 if ch[k] >= 0 else -1) == sinal

        def primeiro(seq):
            c = 0
            for i, k in enumerate(seq):
                c = c + 1 if ok(k) else 0
                if c >= coh:
                    return i - coh + 1
            return 0
        lo = primeiro(pos)
        hi = len(pos) - primeiro(list(reversed(pos)))
        if hi <= lo or (hi - lo) < len(pos) // 2:
            return pos
        return pos[lo:hi]

    def rotulo(pos):
        if par[pos].mean() >= p["parallax_lock"]:
            return "orbital"
        cont = defaultdict(int)
        mov = 0
        for k in pos:
            mt = _classifica(mag[k], hh[k], vv[k], dv[k], blur[k], par[k], p)
            if mt in ("static", "undefined"):
                continue
            cont[mt] += 1
            mov += 1
        if not cont:
            return "composto"
        top, topn = max(cont.items(), key=lambda x: x[1])
        return top if topn >= 0.5 * mov else "composto"

    out = []
    for g in sorted(grupos):
        for tk in pausas(grupos[g]):
            for rk in inversoes(tk):
                rk = coerente_trim(rk)
                if rk:
                    out.append({"in": round(float(t[rk[0]]), 3), "out": round(float(t[rk[-1]]) + DT_REF, 3),
                                "tipo": rotulo(rk), "continuidade": round(float(moving[rk].mean()), 3)})
    return out


# =====================================================================================================================
# ETAPA 1c: medidas de qualidade do movimento por take (o critério do editor em números)
# =====================================================================================================================
def _fatia(S, a, b):
    t = np.asarray(S["t"])
    m = (t >= a) & (t < b)
    return {k: np.asarray(S[k], float)[m] for k in ("mag", "h", "v", "div", "blur", "regvar")}


def medidas_take(S, a, b):
    """Take bom = UM movimento contínuo e intencional (simples ou combinado, ex. tilt -> órbita), com curva de
    aceleração. «Procurando enquadramento» e troca de direção (direita -> esquerda) = lixo.
      direcionalidade  deslocamento líquido / caminho total (1 = um movimento só; ~0 = vaivém)
      reversoes_ps     inversões de sentido por segundo no eixo dominante (a câmera «procurando»)
      tremor_residual  RMS do desvio em relação ao caminho alisado (0,5 s), relativo à velocidade = tremor de mão
      suavidade_acel   curva de aceleração suave (alto) x serrilhada (baixo); zero se a câmera não anda
      fracao_estatica  fração do take parada
      blur_p10         nitidez do PIOR trecho (a média escondia 1-2 s desfocados)
      mov_camera       deslocamento coerente do quadro (câmera); mov_assunto = coisas se mexendo com a câmera parada
      borda_ini/fim    o take encosta no começo/fim do arquivo (quase nunca é ouro)"""
    f = _fatia(S, a, b)
    mag, h, v = f["mag"], f["h"], f["v"]
    if len(mag) == 0:
        return None
    fa = 1.0 / DT_REF
    n_al = max(2, int(round(JANELA_SUAVE_S * fa)))

    def al(x):
        k = min(n_al, len(x))
        if len(x) < 3 or k < 2:
            return np.asarray(x, float)
        return np.convolve(x, np.ones(k) / k, mode="same")

    caminho = float(np.sum(np.hypot(h, v)))
    direc = float(np.hypot(h.sum(), v.sum())) / caminho if caminho > 1e-6 else 0.0
    eixo = h if np.abs(h).sum() >= np.abs(v).sum() else v
    sinal, rev = 0, 0
    for x in eixo:
        if abs(x) < PISO_MAG:
            continue
        s = 1 if x > 0 else -1
        if sinal and s != sinal:
            rev += 1
        sinal = s
    rev_ps = rev / max(len(eixo) / fa, 1e-6)
    if len(h) >= 4:
        rh, rv = h - al(h), v - al(v)
        tremor = float(np.sqrt(np.mean(rh ** 2 + rv ** 2))) / (float(np.mean(np.hypot(h, v))) + 1e-6)
    else:
        tremor = 0.0
    suav = 0.0
    if len(mag) >= 4:
        gate = max(0.0, min(1.0, (float(np.mean(mag)) - PISO_MAG) / (PISO_MOV_SUAVE - PISO_MAG)))
        if gate > 0:
            suav = gate / (1.0 + float(np.std(np.diff(al(mag)))) * 10.0)
    dh, dv_ = float(np.median(h)), float(np.median(v))
    dur_f = S["dur"]
    return {
        "dur": b - a, "direcionalidade": direc, "reversoes_ps": rev_ps, "tremor_residual": tremor,
        "suavidade_acel": suav, "mag_media": float(np.mean(mag)), "fracao_estatica": float(np.mean(mag < PISO_MAG)),
        "div_media": float(np.mean(f["div"])), "regvar_media": float(np.mean(f["regvar"])),
        "blur_medio": float(np.mean(f["blur"])), "blur_p10": float(np.percentile(f["blur"], 10)),
        "mov_camera": math.hypot(dh, dv_), "mov_assunto": float(np.mean(np.hypot(h - dh, v - dv_))),
        "borda_ini": 1.0 if a < 1.5 else 0.0, "borda_fim": 1.0 if b > dur_f - 1.5 else 0.0,
        "pos_centro": ((a + b) / 2.0) / max(dur_f, 1e-6),
    }


def nota(m):
    x = (np.array([m[k] for k in MODELO["feats"]]) - np.array(MODELO["mu"])) / np.array(MODELO["sd"])
    return float(x @ np.array(MODELO["w"]) + MODELO["b"])


def etiquetas(m, tipo=None):
    if not m:
        return []
    tg = []
    est = m["fracao_estatica"] >= 0.5
    if est:
        tg.append("parado")
    if not est and m["suavidade_acel"] >= 0.30 and m["tremor_residual"] <= 0.35:
        tg.append("suave")
    if m["mag_media"] >= 8.0:
        tg.append("intenso")
    if tipo == "orbital" or m["regvar_media"] >= 0.85:
        tg.append("orbita")
    return tg


def motivo_lixo(m, min_take):
    if not m:
        return "sem-dados"
    if m["fracao_estatica"] >= FRAC_ESTATICA_MAX:
        return "parado"
    if m["blur_p10"] < BLUR_MIN:
        return "desfocado"
    if m["dur"] < min_take:
        return "curto"
    return "nao-coube"


# =====================================================================================================================
# ETAPA 1d: candidatos (partição por programação dinâmica em vários ritmos + takes do coalescedor) e seleção
# =====================================================================================================================
def _ll(d, mu, sg):
    z = (math.log(d) - math.log(mu)) / sg
    return -0.5 * z * z - math.log(d)


def _ll_moda(mu, sg):
    return _ll(mu * math.exp(-sg * sg), mu, sg)


def _grade(a, b, delta=0.25):
    pts = {round(a, 3), round(b, 3)}
    x = a + delta
    while x < b - 1e-9:
        pts.add(round(x, 3))
        x += delta
    return sorted(pts)


def particao_dp(a, b, mu, sg=0.55, kappa=1.0, d_min=0.8, d_max=30.0):
    """Partição contígua ótima de [a, b] com duração típica `mu` (prior log-normal) e custo por corte."""
    T = b - a
    if T <= d_min:
        return [(a, b)] if T > 0 else []
    P = _grade(a, b)
    M = len(P)
    lm = _ll_moda(mu, sg)
    V, back = [-math.inf] * M, [-1] * M
    V[0] = 0.0
    for j in range(1, M):
        best, arg = -math.inf, -1
        for i in range(j - 1, -1, -1):
            d = P[j] - P[i]
            if d < d_min - 1e-9:
                continue
            if d > d_max + 1e-9:
                break
            if V[i] == -math.inf:
                continue
            sc = V[i] + _ll(d, mu, sg) - lm - (kappa if i > 0 else 0.0)
            if sc > best:
                best, arg = sc, i
        V[j], back[j] = best, arg
    if V[-1] == -math.inf:
        return [(a, b)]
    idx, j = [], M - 1
    while j > 0:
        idx.append(j)
        j = back[j]
    idx = [0] + sorted(idx)
    return [(P[x], P[y]) for x, y in zip(idx, idx[1:])]


def particao_dp_k(a, b, K, sg=0.55, d_min=0.8, d_max=30.0):
    """Exatamente K segmentos (duração típica = (b-a)/K)."""
    T = b - a
    if K <= 1 or T <= d_min:
        return [(a, b)] if T > 0 else []
    mu = T / K
    P = _grade(a, b)
    M = len(P)
    lm = _ll_moda(mu, sg)
    V = [[-math.inf] * (K + 1) for _ in range(M)]
    back = [[-1] * (K + 1) for _ in range(M)]
    V[0][0] = 0.0
    for j in range(1, M):
        for i in range(j - 1, -1, -1):
            d = P[j] - P[i]
            if d < d_min - 1e-9:
                continue
            if d > d_max + 1e-9:
                break
            seg = _ll(d, mu, sg) - lm
            for k in range(1, K + 1):
                if V[i][k - 1] == -math.inf:
                    continue
                sc = V[i][k - 1] + seg
                if sc > V[j][k]:
                    V[j][k], back[j][k] = sc, i
    for k in range(K, 0, -1):
        if V[M - 1][k] > -math.inf:
            break
    else:
        return [(a, b)]
    idx, j, kk = [], M - 1, k
    while j > 0:
        idx.append(j)
        j, kk = back[j][kk], kk - 1
    idx = [0] + sorted(idx)
    return [(P[x], P[y]) for x, y in zip(idx, idx[1:])]


def _sob(a, b):
    return max(0.0, min(a[1], b[1]) - max(a[0], b[0]))


def candidatos_fonte(S, takes, mu=4.0):
    """Pool de trechos candidatos de um bruto: partições em 3 ritmos (0,6x, 1x, 1,5x de 4 s), em K-1/K/K+1 pedaços,
    fusões de 2 e 3 vizinhos, e os takes do coalescedor. Sobreposição só no rascunho; a seleção é disjunta."""
    if not S["t"]:
        return []
    a, b = max(0.0, S["t"][0] - DT_REF), S["t"][-1] + DT_REF
    parts = [particao_dp(a, b, mu * fm) for fm in (0.6, 1.0, 1.5)]
    K = max(1, int(round((b - a) / 4.0)))
    if K <= 40:                       # arquivo muito longo: a variante de K fixo fica cara e não acrescenta
        parts += [particao_dp_k(a, b, kk) for kk in sorted({max(1, K - 1), K, K + 1})]
    segs = []
    for pt in parts:
        segs += pt
        segs += [(x[0], y[1]) for x, y in zip(pt, pt[1:])]
        segs += [(x[0], z[1]) for x, y, z in zip(pt, pt[1:], pt[2:])]
    segs += [(tk["in"], tk["out"]) for tk in takes if tk["out"] - tk["in"] >= 0.8]
    segs.sort(key=lambda x: (x[0], -(x[1] - x[0])))
    kept = []
    for c in segs:
        d = c[1] - c[0]
        if d < 0.8 or d > 35:
            continue
        if any(_sob(c, k) / (max(c[1], k[1]) - min(c[0], k[0])) > 0.92 for k in kept):
            continue
        kept.append(c)
    return kept


def _tipo_do_coalescedor(takes, a, b):
    melhor, sb = None, 0.0
    for tk in takes:
        o = _sob((a, b), (tk["in"], tk["out"]))
        if o > sb:
            sb, melhor = o, tk
    return (melhor["tipo"], melhor["continuidade"]) if melhor else (None, None)


def reprovado(c):
    """Vetos eliminatórios (nem ouro nem dúvida)."""
    m = c["med"]
    if m["blur_p10"] < BLUR_MIN or m["fracao_estatica"] >= FRAC_ESTATICA_MAX:
        return True
    return bool(c.get("vetado"))


def selecionar(cand, orc_ouro_s, orc_duv_s):
    """Guloso pela nota, disjunto por arquivo, com orçamento travado: OURO até o orçamento, depois DÚVIDA."""
    ordem = sorted(range(len(cand)), key=lambda i: -cand[i]["nota"])
    ocup = defaultdict(list)
    for c in cand:
        c["pilha"] = ""
    acc = 0.0
    for i in ordem:
        c = cand[i]
        seg, d = (c["in"], c["out"]), c["out"] - c["in"]
        if reprovado(c) or any(_sob(seg, e) > 0.15 for e in ocup[c["src"]]):
            continue
        if acc + d <= orc_ouro_s:
            c["pilha"] = "ouro"
            ocup[c["src"]].append(seg)
            acc += d
    ex = 0.0
    for i in ordem:
        c = cand[i]
        if c["pilha"]:
            continue
        seg, d = (c["in"], c["out"]), c["out"] - c["in"]
        if reprovado(c) or any(_sob(seg, e) > 0.15 for e in ocup[c["src"]]):
            continue
        if ex + d <= orc_duv_s:
            c["pilha"] = "duvida"
            ocup[c["src"]].append(seg)
            ex += d
    return [c for c in cand if c["pilha"]]


def sobras(escolhidos, series):
    """O que não foi escolhido vira LIXO em blocos contíguos (nada some: dá para conferir na trilha de lixo)."""
    por = defaultdict(list)
    for c in escolhidos:
        por[c["src"]].append((c["in"], c["out"]))
    lixo = []
    for src, S in series.items():
        if not S["t"]:
            continue
        ini, fim = 0.0, S["dur"]
        t = ini
        for a, b in sorted(por.get(src, [])):
            if a - t > 0.5:
                lixo.append({"src": src, "in": round(t, 3), "out": round(a, 3)})
            t = max(t, b)
        if fim - t > 0.5:
            lixo.append({"src": src, "in": round(t, 3), "out": round(fim, 3)})
    return lixo


# =====================================================================================================================
# RÉGUA DE SOLAVANCO: tremor de mão, engasgo de cadência e trecho instável de cada take escolhido
# =====================================================================================================================
def _mov_lk(a, b):
    """Deslocamento do CENTRO do quadro (zoom/dolly não entram, só translação e giro), giro em graus, confiança."""
    cx, cy = a.shape[1] / 2.0, a.shape[0] / 2.0
    pts = cv2.goodFeaturesToTrack(a, maxCorners=400, qualityLevel=0.01, minDistance=6, blockSize=5)
    if pts is not None and len(pts) >= 12:
        nxt, st, _ = cv2.calcOpticalFlowPyrLK(a, b, pts, None, winSize=(21, 21), maxLevel=3)
        ok = st.reshape(-1) == 1
        if ok.sum() >= 10:
            M, inl = cv2.estimateAffinePartial2D(pts[ok], nxt[ok], method=cv2.RANSAC, ransacReprojThreshold=1.5)
            if M is not None:
                dx = M[0, 0] * cx + M[0, 1] * cy + M[0, 2] - cx
                dy = M[1, 0] * cx + M[1, 1] * cy + M[1, 2] - cy
                return float(dx), float(dy), math.degrees(math.atan2(M[1, 0], M[0, 0])), float(inl.sum()) / len(pts)
    win = cv2.createHanningWindow(a.shape[::-1], cv2.CV_32F)
    (dx, dy), resp = cv2.phaseCorrelate(a.astype(np.float32), b.astype(np.float32), win)
    return float(dx), float(dy), 0.0, float(min(resp, 1.0)) * 0.5


def _nitidez(g):
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    faixa = float(np.percentile(g, 99) - np.percentile(g, 1)) + 8.0
    return float(np.percentile(np.sqrt(gx * gx + gy * gy), 95)) / faixa


def _alisar_g(v, jan):
    """Gaussiana (meia-largura jan) com bordas renormalizadas: velocidade constante passa intacta até a ponta."""
    v = np.asarray(v, float)
    n = len(v)
    if n < 3:
        return v.copy()
    k = np.exp(-0.5 * (np.arange(-jan, jan + 1) / (jan / 2.0)) ** 2)
    return np.convolve(v, k)[jan:jan + n] / np.convolve(np.ones(n), k)[jan:jan + n]


def medir_solavanco(path, a, b, T):
    return com_releitura(lambda hw: _medir_solavanco(path, a, b, T, hw))


def _medir_solavanco(path, a, b, T, hw):
    """Mede o take [a, b) como ele vai aparecer numa timeline de T quadros/s.
      saida   = o que o espectador vê na timeline (mão + engasgo da conversão de cadência)
      mao     = só o tremor da câmera (quadros únicos da fonte, sem os repetidos de 60p gravado como 30p)
      engasgo = raiz(saida² - mao²): o tranco que vem só da cadência (29,97 numa timeline 23,976 anda 1-1-1-2)
    Unidade: fração da ALTURA do quadro por segundo (não depende de resolução nem de fps). O alisamento da trajetória
    é de 0,4 s; os 5% piores quadros ficam fora (um tranco isolado não é tremido); flash e luz acendendo ficam fora."""
    ts, mv, dif, lum, nit = [], [], [], [], []
    prev = None
    altura = None
    for t, g in amostras(path, a, b, lado=REGUA_LADO, todos=True, hw=hw):
        altura = g.shape[0]
        ts.append(t)
        lum.append(float(g.mean()))
        nit.append(_nitidez(g))
        if prev is not None:
            mv.append(_mov_lk(prev, g))
            dif.append(float(cv2.mean(cv2.absdiff(g, prev))[0]))
        prev = g
    n = len(ts)
    if n < 6:
        return {"n": n, "curto": True}
    ts = np.asarray(ts)
    mv = np.asarray(mv)                      # (n-1, 4): dx, dy, giro, conf entre quadros nativos consecutivos
    dif = np.asarray(dif)
    lum = np.asarray(lum)
    # quadros repetidos (60p gravado como 30p): diferença ~0 ou bem menor que os vizinhos
    viz = np.minimum(np.r_[dif[1:], np.inf], np.r_[np.inf, dif[:-1]])
    dup = (dif < 0.15) | (dif < 0.62 * viz)
    unic = np.r_[True, ~dup]
    # flashes / luz acendendo / par sem confiança: velocidade interpolada
    salto = np.abs(np.diff(lum)) > max(10.0, 0.12 * float(np.median(lum)))
    ruim = salto | (mv[:, 3] < 0.08)
    vel = mv[:, :3].copy()
    if ruim.any() and (~ruim).any():
        idx = np.arange(len(vel))
        for c in range(3):
            vel[ruim, c] = np.interp(idx[ruim], idx[~ruim], vel[~ruim, c])
    X = np.vstack([np.zeros((1, 3)), np.cumsum(vel, axis=0)])        # trajetória em cada quadro nativo
    tout = np.arange(ts[0], ts[-1] + 1e-9, 1.0 / T)                   # instantes da timeline
    if len(tout) < 5:
        return {"n": n, "curto": True}
    mostrado = np.searchsorted(ts, tout + 1e-6, side="right") - 1      # quadro que a timeline mostra (segura o anterior)
    Xs = X[np.clip(mostrado, 0, n - 1)]
    ku = np.nonzero(unic)[0]
    Xm = np.stack([np.interp(tout, ts[ku], X[ku, c]) for c in range(3)], axis=1)
    fl = np.zeros(len(tout) - 1, bool)
    for j in np.nonzero(ruim)[0]:
        fl |= (tout[:-1] < ts[j + 1]) & (tout[1:] > ts[j])
    jan = max(2, int(round(REGUA_JANELA_S / 2 * T)))
    esc = T / float(altura)                  # px de análise por quadro -> alturas por segundo

    def residuo(Xg):
        v = np.diff(Xg, axis=0)
        e = v - np.stack([_alisar_g(v[:, c], jan) for c in range(3)], axis=1)
        ok = ~fl if (~fl).sum() >= 3 else np.ones(len(v), bool)
        e2 = np.sort((e[:, 0] ** 2 + e[:, 1] ** 2)[ok])
        e2 = e2[:max(1, int(math.ceil(0.95 * len(e2))))]
        trem = float(np.sqrt(np.mean(e2))) * esc
        giro = float(np.sqrt(np.mean(e[ok, 2] ** 2))) * T
        pan = float(np.median(np.hypot(_alisar_g(v[:, 0], jan), _alisar_g(v[:, 1], jan)))) * esc
        tranco = np.hypot(e[:, 0], e[:, 1]) * esc
        if fl.any() and (~fl).any():
            tranco[fl] = np.median(tranco[~fl])
        return trem, giro, pan, tranco

    t_sai, g_sai, pan, _ = residuo(Xs)
    t_mao, g_mao, _, tr_mao = residuo(Xm)
    w = min(max(4, int(round(REGUA_PIOR_S * T))), len(tr_mao))
    cs = np.r_[0.0, np.cumsum(tr_mao ** 2)]
    jan_rms = np.sqrt((cs[w:] - cs[:-w]) / w)
    pj = int(np.argmax(jan_rms))
    nit = np.asarray(nit)
    med_nit = float(np.median(nit))
    fps_u = (len(ku) - 1) / (ts[ku[-1]] - ts[ku[0]]) if len(ku) > 1 and ts[ku[-1]] > ts[ku[0]] else None
    r = dict(n=n, tremor_saida=t_sai, tremor_mao=t_mao, engasgo=math.sqrt(max(t_sai ** 2 - t_mao ** 2, 0.0)),
             giro_mao=g_mao, pan=pan, pior_janela=float(jan_rms[pj]), pior_janela_t=round(float(tout[pj] - a), 2),
             nitidez=med_nit, queda_foco=float(nit.min() / med_nit) if med_nit > 0 else 1.0,
             confianca=float(np.median(mv[:, 3])), fps_unico=round(fps_u, 2) if fps_u else None, flashes=int(salto.sum()))
    # trecho firme mais longo (janelas de 0,5 s abaixo da régua de TREMIDO): base para aparar o in/out
    lim = REGUA["tremido_mao"]
    ruim_q = np.zeros(len(tr_mao), bool)
    for j in np.nonzero(jan_rms > lim)[0]:
        ruim_q[j:j + w] = True
    melhor, ini = (0, 0), None
    for j, x in enumerate(np.r_[ruim_q, True]):
        if not x and ini is None:
            ini = j
        elif x and ini is not None:
            if j - ini > melhor[1] - melhor[0]:
                melhor = (ini, j)
            ini = None
    r["firme"] = (round(float(tout[melhor[0]]), 3), round(float(tout[min(melhor[1], len(tout) - 1)]), 3)) \
        if melhor[1] > melhor[0] else None
    r["tem_tranco"] = bool(ruim_q.any())
    return r


def alertas_solavanco(r):
    if r.get("curto"):
        return []
    a = []
    if r["tremor_mao"] > REGUA["tremido_mao"] or r["giro_mao"] > REGUA["giro"]:
        a.append("TREMIDO")
    elif r["tremor_mao"] > REGUA["atencao_mao"]:
        a.append("atencao-tremor")
    if "TREMIDO" not in a and r["pior_janela"] >= REGUA["janela"] and r["pior_janela"] >= REGUA["janela_razao"] * r["tremor_mao"]:
        a.append("TRECHO-INSTAVEL(+%.1fs)" % r["pior_janela_t"])
    if r["engasgo"] >= REGUA["engasgo"] and r["tremor_saida"] >= REGUA["engasgo_razao"] * r["tremor_mao"]:
        a.append("ENGASGO")
    if r["pan"] > REGUA["pan_rapido"]:
        a.append("chicote")
    if r["queda_foco"] < REGUA["queda_foco"]:
        a.append("FOCO-OSCILA")
    if r["confianca"] < REGUA["confianca"]:
        a.append("CONFERIR")
    return a


def px(valor, T, altura_saida):
    """Converte alturas/s para px por quadro numa entrega de `altura_saida` px a T quadros/s (só para ler)."""
    return round(valor * altura_saida / T, 2)


# =====================================================================================================================
# ENCADEAMENTO DA ETAPA 1
# =====================================================================================================================
EXT = (".mov", ".mp4", ".mxf", ".mts", ".m2ts", ".avi", ".mkv", ".m4v", ".3gp", ".webm", ".insv", ".lrv")


def listar_videos(entradas, saida):
    vs = []
    for e in entradas:
        if os.path.isdir(e):
            for raiz, pastas, arqs in os.walk(e):
                pastas[:] = [p for p in pastas if p.lower() not in ("proxies", "proxy", "_decupa_of")
                             and os.path.abspath(os.path.join(raiz, p)) != os.path.abspath(saida)]
                vs += [os.path.join(raiz, a) for a in sorted(arqs) if a.lower().endswith(EXT) and not a.startswith("._")]
        elif os.path.isfile(e):
            vs.append(e)
    return sorted(dict.fromkeys(os.path.abspath(v) for v in vs))


def _ids(paths):
    base = defaultdict(list)
    for p in paths:
        base[os.path.splitext(os.path.basename(p))[0]].append(p)
    ids = {}
    for b, ps in base.items():
        for p in ps:
            ids[p] = b if len(ps) == 1 else "%s_%s" % (b, hashlib.sha1(p.encode()).hexdigest()[:4])
    return ids


VERSAO_SERIE = "of-invariante-2"


def serie_com_cache(path, pasta_cache):
    st = os.stat(path)
    chave = hashlib.sha1(("%s|%d|%d|%s|%.6f" % (path, st.st_size, int(st.st_mtime), VERSAO_SERIE, K_BLUR)).encode()).hexdigest()[:16]
    arq = os.path.join(pasta_cache, "%s_%s.json" % (os.path.splitext(os.path.basename(path))[0][:40], chave))
    if os.path.exists(arq):
        try:
            return json.load(open(arq, encoding="utf-8"))
        except Exception:
            pass
    S = serie_movimento(path)
    tmp = arq + ".tmp"
    json.dump(S, open(tmp, "w", encoding="utf-8"))
    os.replace(tmp, arq)
    return S


def _medir_takes(lista, origem, T, workers):
    def um(c):
        try:
            r = medir_solavanco(origem[c["src"]], c["in"], c["out"], T)
        except Exception as e:
            r = {"erro": str(e)[:160]}
        return c, r
    with ThreadPoolExecutor(max_workers=max(1, workers)) as ex:
        for c, r in ex.map(um, lista):
            c["solavanco"] = r
            c["alertas"] = alertas_solavanco(r) if "erro" not in r else ["ERRO-MEDIDA"]


def aplicar_regua(cand, origem, orc_ouro_s, orc_duv_s, T, workers, juiz_ia=None, log=print):
    """Laço: seleciona -> mede o solavanco do que entrou -> apara o tranco da ponta ou tira o take tremido ->
    (etapa 2, se ligada: a IA olha o take e pode vetar) -> seleciona de novo para repor o orçamento.
    Só para quando todo take escolhido foi medido (cada volta mede ou veta alguém, então sempre termina)."""
    esc = selecionar(cand, orc_ouro_s, orc_duv_s)
    for volta in range(2 * len(cand) + 2):
        mudou = False
        novos = [c for c in esc if "solavanco" not in c]
        if novos:
            log("  régua de solavanco: medindo %d take(s) (volta %d)..." % (len(novos), volta + 1))
            _medir_takes(novos, origem, T, workers)
            for c in novos:
                r = c.get("solavanco") or {}
                if r.get("curto") or "erro" in r:
                    continue
                firme = r.get("firme")
                if r.get("tem_tranco") and firme and firme[1] - firme[0] >= PRESET["min_take"] \
                        and (firme[1] - firme[0]) < (c["out"] - c["in"]) - 0.05:
                    c["in_original"], c["out_original"] = c["in"], c["out"]
                    c["in"], c["out"] = round(max(c["in"], firme[0]), 3), round(min(c["out"], firme[1]), 3)
                    c["aparado"] = True
                    c["alertas"] = [x for x in c["alertas"] if x != "TREMIDO" and not x.startswith("TRECHO")] + ["aparado"]
                elif "TREMIDO" in c["alertas"]:
                    c["vetado"] = "tremido"
                    mudou = True
        if juiz_ia is not None:
            sem_ia = [c for c in esc if "ia" not in c and not c.get("vetado")]
            if sem_ia:
                log("  etapa 2 (IA): olhando %d take(s)..." % len(sem_ia))
                for c in juiz_ia(sem_ia):
                    if c.get("ia", {}).get("veto") or c.get("ia", {}).get("foco") == "cacando":
                        c["vetado"] = "ia: " + (", ".join(c["ia"].get("problemas") or []) or c["ia"].get("foco") or "veto")
                        mudou = True
        if not mudou and not novos:
            return esc
        esc = selecionar(cand, orc_ouro_s, orc_duv_s)
    return esc


def sugestao(c, T):
    r = c.get("solavanco") or {}
    s = []
    if "ENGASGO" in c.get("alertas", []):
        fu = r.get("fps_unico") or 0
        if fu and fu > T * 1.01:
            s.append("engasgo de cadência: velocidade %d%% põe 1 quadro da fonte por quadro da timeline" % round(100 * T / fu))
        else:
            s.append("engasgo de cadência: use outro trecho, frame blending ou interpolação óptica no clipe")
    if any(a.startswith("TRECHO") for a in c.get("alertas", [])):
        s.append("tranco no meio do take (+%.1fs): corte antes/depois ou use outro take" % r.get("pior_janela_t", 0))
    if "atencao-tremor" in c.get("alertas", []):
        s.append("tremor no limite: conferir no olho (estabilizador leve resolve)")
    return "; ".join(s)


def conferir_ffmpeg():
    falta = [x for x in ("ffmpeg", "ffprobe") if not shutil.which(x)]
    if falta:
        print("Falta %s no PATH. Windows: winget install Gyan.FFmpeg | Mac: brew install ffmpeg" % " e ".join(falta))
    return not falta


def analisar(args):
    saida = os.path.abspath(args.saida or os.path.join(args.entradas[0] if os.path.isdir(args.entradas[0])
                                                        else os.path.dirname(os.path.abspath(args.entradas[0])), "_decupa_of"))
    os.makedirs(os.path.join(saida, "series"), exist_ok=True)
    vids = listar_videos(args.entradas, saida)
    if not vids:
        print("nenhum vídeo encontrado")
        return 1
    ids = _ids(vids)
    origem = {ids[p]: p for p in vids}
    p = dict(PRESET)
    if args.evento:
        p.update(VARIANTES[args.evento])
    T = float(args.seq_fps)
    print("ETAPA 1 (optical flow, sem IA): %d vídeo(s) | timeline %.3f q/s | saída em %s" % (len(vids), T, saida))
    t0 = time.time()
    series = {}

    def um(path):
        try:
            return path, serie_com_cache(path, os.path.join(saida, "series")), None
        except Exception as e:
            return path, None, str(e)[:160]
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as ex:
        for k, (path, S, erro) in enumerate(ex.map(um, vids), 1):
            if erro:
                print("  [%d/%d] %s: ERRO %s" % (k, len(vids), os.path.basename(path), erro))
                continue
            series[ids[path]] = S
            print("  [%d/%d] %s  %.1f s  %.2f q/s  %dx%d" % (k, len(vids), os.path.basename(path), S["dur"],
                                                          S["fps_video"], S["w"], S["h_px"]), flush=True)
    print("  movimento medido em %.0f s" % (time.time() - t0))
    # takes do coalescedor, candidatos e notas
    cand, coal = [], {}
    for src, S in series.items():
        tk = montar_takes(S, p)
        coal[src] = tk
        for a, b in candidatos_fonte(S, tk):
            m = medidas_take(S, a, b)
            if m is None:
                continue
            tipo, cont = _tipo_do_coalescedor(tk, a, b)
            cand.append({"src": src, "in": round(a, 3), "out": round(b, 3), "nota": round(nota(m), 3), "med": m,
                         "tipo": tipo, "etiquetas": etiquetas(m, tipo)})
    bruto_min = sum(S["dur"] for S in series.values()) / 60.0
    orc_ouro = args.orc_ouro if args.orc_ouro else max(1.0, bruto_min / args.compressao)
    print("  %d candidatos | bruto %.1f min -> orçamento de OURO %.1f min, DÚVIDA %.1f min"
          % (len(cand), bruto_min, orc_ouro, args.orc_duvida))
    if args.sem_regua:
        esc = selecionar(cand, orc_ouro * 60, args.orc_duvida * 60)
    else:
        esc = aplicar_regua(cand, origem, orc_ouro * 60, args.orc_duvida * 60, T, max(1, args.workers))
    salvar(saida, args, series, origem, cand, esc, T)
    return 0


# =====================================================================================================================
# SAÍDA: XML (Premiere / DaVinci), JSON e CSV
# =====================================================================================================================
LABELS = {"lixo": "Rose", "duvida": "Cerulean", "ouro": "Lavender"}
TICKS = 254016000000


def _x(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def _rate(fps):
    tb = int(round(fps))
    return "<rate><timebase>%d</timebase><ntsc>%s</ntsc></rate>" % (tb, "TRUE" if abs(fps - tb) > 1e-3 else "FALSE")


def _pathurl(p):
    from urllib.parse import quote
    p = os.path.abspath(p).replace("\\", "/")
    if not p.startswith("/"):
        p = "/" + p
    return "file://localhost" + quote(p, safe="/:")


def gerar_xml(pilhas, series, origem, T, nome_seq):
    """Uma sequência com 3 trilhas de vídeo: V1 LIXO (rosa), V2 DÚVIDA (azul), V3 OURO (lavanda). Cada clipe aponta
    para o ORIGINAL com o in/out do take (nada é renderizado)."""
    from collections import Counter
    W, H = Counter((S["w"], S["h_px"]) for S in series.values()).most_common(1)[0][0]
    files, n = {}, [0]

    def file_el(src):
        path = origem[src]
        if src in files:
            return '<file id="%s"/>' % files[src]
        files[src] = "file-%d" % (len(files) + 1)
        S = series[src]
        return ('<file id="%s"><name>%s</name><pathurl>%s</pathurl>%s<duration>%d</duration>'
                '<media><video><samplecharacteristics>%s<width>%d</width><height>%d</height></samplecharacteristics>'
                '</video></media></file>' % (files[src], _x(os.path.basename(path)), _x(_pathurl(path)), _rate(T),
                                             int(round(S["dur"] * T)), _rate(S["fps_video"]), S["w"], S["h_px"]))

    def escala_el(src):
        """Escala para o quadro inteiro caber na sequência (4K em 1080 entraria recortado, 720p entraria pequeno)."""
        S = series[src]
        esc = 100.0 * min(W / float(S["w"]), H / float(S["h_px"]))
        if abs(esc - 100.0) < 0.05:
            return ""
        return ('<filter><effect><name>Basic Motion</name><effectid>basic</effectid><effectcategory>motion</effectcategory>'
                '<effecttype>motion</effecttype><mediatype>video</mediatype><parameter authoringApp="PremierePro">'
                '<parameterid>scale</parameterid><name>Scale</name><valuemin>0</valuemin><valuemax>1000</valuemax>'
                '<value>%.3f</value></parameter></effect></filter>' % esc)

    trilhas, durs = [], [1]
    for pilha in ("lixo", "duvida", "ouro"):
        itens = sorted(pilhas[pilha], key=lambda c: (origem[c["src"]], c["in"]))
        tl, xs = 0, []
        for c in itens:
            i_f, o_f = int(round(c["in"] * T)), int(round(c["out"] * T))
            d = max(1, o_f - i_f)
            n[0] += 1
            xs.append('<clipitem id="clipitem-%d"><name>%s</name><duration>%d</duration>%s<start>%d</start><end>%d</end>'
                      '<in>%d</in><out>%d</out><pproTicksIn>%d</pproTicksIn><pproTicksOut>%d</pproTicksOut>%s%s'
                      '<labels><label2>%s</label2></labels></clipitem>'
                      % (n[0], _x(c.get("nome") or c["src"]), d, _rate(T), tl, tl + d, i_f, i_f + d,
                         round(i_f / T * TICKS), round((i_f + d) / T * TICKS), file_el(c["src"]), escala_el(c["src"]), LABELS[pilha]))
            tl += d
        trilhas.append("<track>%s</track>" % "".join(xs))
        durs.append(tl)
    fmt = ('<format><samplecharacteristics>%s<width>%d</width><height>%d</height>'
           '<pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics></format>'
           % (_rate(T), W, H))
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="4"><sequence id="sequence-1">'
            '<name>%s</name><duration>%d</duration>%s<media><video>%s%s</video></media></sequence></xmeml>\n'
            % (_x(nome_seq), max(durs), _rate(T), fmt, "".join(trilhas)))


def salvar(saida, args, series, origem, cand, esc, T):
    alt = args.saida_altura
    lixo = sobras(esc, series)
    for l in lixo:
        S = series[l["src"]]
        m = medidas_take(S, l["in"], l["out"])
        l["med"] = m
        l["motivo"] = motivo_lixo(m, PRESET["min_take"])
    for c in cand:                                    # takes tirados pela régua aparecem no lixo com o motivo
        if c.get("vetado") and not c.get("pilha"):
            for l in lixo:
                if l["src"] == c["src"] and _sob((l["in"], l["out"]), (c["in"], c["out"])) > 0.5 * (c["out"] - c["in"]):
                    l["motivo"] = c["vetado"] if isinstance(c["vetado"], str) else "vetado"
    pilhas = {"ouro": [], "duvida": [], "lixo": []}
    linhas = []
    for c in sorted(esc, key=lambda c: (c["pilha"] != "ouro", -c["nota"])):
        base = os.path.splitext(os.path.basename(origem[c["src"]]))[0]
        alerta = " ".join(a for a in c.get("alertas", []) if a.isupper() or a == "aparado")
        c["nome"] = "%s %+.2f%s" % (base, c["nota"], (" " + alerta) if alerta else "")
        if c.get("ia", {}).get("sujeito"):
            c["nome"] += " · " + c["ia"]["sujeito"]
        pilhas[c["pilha"]].append(c)
    for l in lixo:
        l["nome"] = "%s lixo:%s" % (os.path.splitext(os.path.basename(origem[l["src"]]))[0], l["motivo"])
        pilhas["lixo"].append(l)
    xml = gerar_xml(pilhas, series, origem, T, "DECUPA_OF")
    open(os.path.join(saida, "DECUPA_OF.xml"), "w", encoding="utf-8").write(xml)

    def reg(c, pilha):
        r = c.get("solavanco") or {}
        d = {"arquivo": origem[c["src"]], "src": c["src"], "pilha": pilha, "in": c["in"], "out": c["out"],
             "dur": round(c["out"] - c["in"], 3), "nota": c.get("nota"), "tipo": c.get("tipo"),
             "etiquetas": c.get("etiquetas", []), "motivo": c.get("motivo"), "alertas": c.get("alertas", []),
             "sugestao": sugestao(c, T) if pilha != "lixo" else "",
             "medidas": {k: (round(v, 4) if isinstance(v, float) else v) for k, v in (c.get("med") or {}).items()}}
        if c.get("aparado"):
            d["in_original"], d["out_original"] = c["in_original"], c["out_original"]
        if r and not r.get("curto") and "erro" not in r:
            d["solavanco"] = {"tremor_mao_px": px(r["tremor_mao"], T, alt), "tremor_visto_px": px(r["tremor_saida"], T, alt),
                              "engasgo_px": px(r["engasgo"], T, alt), "pior_0_5s_px": px(r["pior_janela"], T, alt),
                              "pior_0_5s_em": r["pior_janela_t"], "giro_grau_s": round(r["giro_mao"], 2),
                              "fps_real": r["fps_unico"], "queda_foco": round(r["queda_foco"], 3),
                              "confianca": round(r["confianca"], 3),
                              "unidade": "px por quadro numa entrega de %d px de altura a %.3f q/s" % (alt, T)}
        if c.get("ia"):
            d["ia"] = c["ia"]
        return d

    regs = [reg(c, c["pilha"]) for c in pilhas["ouro"] + pilhas["duvida"]] + [reg(l, "lixo") for l in lixo]
    json.dump({"versao": VERSAO_SERIE, "timeline_fps": T, "altura_saida": alt, "regua": REGUA, "preset": PRESET,
               "takes": regs}, open(os.path.join(saida, "decupa_of.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    # candidatos (para a etapa 2 refazer a seleção sem medir o movimento de novo)
    json.dump({"orc_ouro_s": None, "cand": [{k: v for k, v in c.items() if k not in ("pilha",)} for c in cand],
               "origem": origem, "args": vars(args)},
              open(os.path.join(saida, "candidatos.json"), "w", encoding="utf-8"), ensure_ascii=False, default=str)
    with open(os.path.join(saida, "decupa_of.csv"), "w", encoding="utf-8-sig", newline="") as fh:
        w = csv.writer(fh, delimiter=";")
        w.writerow(["pilha", "arquivo", "in", "out", "dur", "nota", "tipo", "alertas", "tremor_mao_px", "engasgo_px",
                    "motivo_lixo", "sugestao"])
        for d in regs:
            s = d.get("solavanco") or {}
            w.writerow([d["pilha"], os.path.basename(d["arquivo"]), str(d["in"]).replace(".", ","),
                        str(d["out"]).replace(".", ","), str(d["dur"]).replace(".", ","),
                        "" if d["nota"] is None else str(d["nota"]).replace(".", ","), d.get("tipo") or "",
                        " ".join(d["alertas"]), str(s.get("tremor_mao_px", "")).replace(".", ","),
                        str(s.get("engasgo_px", "")).replace(".", ","), d.get("motivo") or "", d["sugestao"]])
    def soma(l):
        return sum(c["out"] - c["in"] for c in l) / 60.0
    na = sum(1 for c in pilhas["ouro"] + pilhas["duvida"] if c.get("aparado"))
    nt = sum(1 for l in lixo if l.get("motivo") == "tremido")
    print("PRONTO: OURO %d takes (%.1f min) | DÚVIDA %d (%.1f min) | LIXO %d blocos (%.1f min) | aparados %d | tirados por tremor %d"
          % (len(pilhas["ouro"]), soma(pilhas["ouro"]), len(pilhas["duvida"]), soma(pilhas["duvida"]),
             len(lixo), soma(lixo), na, nt))
    print("  XML: %s\n  JSON: %s\n  CSV: %s" % (os.path.join(saida, "DECUPA_OF.xml"), os.path.join(saida, "decupa_of.json"),
                                               os.path.join(saida, "decupa_of.csv")))


# =====================================================================================================================
# ETAPA 2 (OPCIONAL): visão por IA barata, só nos takes que entraram em OURO/DÚVIDA
# =====================================================================================================================
PROMPT_IA = """Mosaico de 12 quadros de UM take bruto de vídeo de evento, em ordem (início -> fim).
Avalie como um editor experiente. Responda APENAS um objeto JSON, sem texto fora dele:
{"veto": true|false, "problemas": ["..."], "foco": "nitido|soft|cacando", "balde": "hero|cobertura",
 "sujeito": "<até 4 palavras>", "peak_frac": 0.0-1.0}
problemas = o que estraga o plano e faria um editor descartar: lixeira ou lixo à vista, fios/cabos/tripé/case,
extintor ou placa de saída em destaque, equipe/garçom/segurança atravessando, cinegrafista ou fotógrafo no quadro,
celular erguido na frente, assunto obstruído, pessoa de costas ou de olho fechado no momento principal,
quadro sem assunto, luz estourada ou escuro demais. Lista vazia se não houver nada.
veto = true só se um problema estraga o take inteiro (não só um canto ou um instante).
foco: nitido; soft = levemente mole; cacando = foco pulsando/procurando (defeito).
balde: hero = destaque (intencional, assunto claro); cobertura = genérico, respiro.
peak_frac = onde está o melhor momento do take (0 = início, 1 = fim)."""


def _cfg_ia(args):
    chave = os.environ.get("DECUPA_IA_CHAVE") or os.environ.get("OPENROUTER_API_KEY") or ""
    return {"url": args.url or os.environ.get("DECUPA_IA_URL") or "https://openrouter.ai/api/v1/chat/completions",
            "modelo": args.modelo or os.environ.get("DECUPA_IA_MODELO") or "qwen/qwen3-vl-32b-instruct",
            "chave": chave.strip()}


def mosaico(path, a, b, jpg):
    """12 quadros do take num mosaico 4x3 (lado maior de cada quadro = 512 px): 1 imagem, 1 chamada por take."""
    dur = max(0.2, b - a)
    vf = "fps=%.5f,scale='if(gt(iw,ih),512,-2)':'if(gt(iw,ih),-2,512)',tile=4x3" % (12.0 / dur)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", "%.3f" % a, "-t", "%.3f" % dur, "-i", path, "-vf", vf,
                    "-frames:v", "1", "-q:v", "3", jpg], check=True)
    return jpg


def _post_ia(cfg, jpg, cache_dir):
    dados = open(jpg, "rb").read()
    ck = os.path.join(cache_dir, hashlib.sha1((cfg["modelo"] + PROMPT_IA).encode() + dados).hexdigest()[:20] + ".json")
    if os.path.exists(ck):
        return json.load(open(ck, encoding="utf-8")), True
    corpo = json.dumps({"model": cfg["modelo"], "temperature": 0, "max_tokens": 300,
                        "response_format": {"type": "json_object"}, "usage": {"include": True},
                        "messages": [{"role": "user", "content": [
                            {"type": "text", "text": PROMPT_IA},
                            {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + base64.b64encode(dados).decode()}}]}]}).encode()
    req = urllib.request.Request(cfg["url"], data=corpo, headers={"Authorization": "Bearer " + cfg["chave"],
                                                                   "Content-Type": "application/json"})
    for i in range(5):
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                resp = json.loads(r.read())
            if resp.get("choices"):
                json.dump(resp, open(ck, "w", encoding="utf-8"))
            return resp, False
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503) and i < 4:
                time.sleep(2 ** i * 2)
                continue
            raise RuntimeError("HTTP %d: %s" % (e.code, e.read()[:200]))
        except (urllib.error.URLError, TimeoutError):
            if i < 4:
                time.sleep(2 ** i * 2)
                continue
            raise


def _ler_json(txt):
    if isinstance(txt, list):
        txt = " ".join(p.get("text", "") for p in txt if isinstance(p, dict))
    txt = txt or ""
    try:
        o = json.loads(txt)
    except Exception:
        i, j = txt.find("{"), txt.rfind("}")
        try:
            o = json.loads(txt[i:j + 1]) if i >= 0 and j > i else {}
        except Exception:
            o = {}
    foco = str(o.get("foco") or "").strip().lower()
    foco = {"desfocado": "soft", "suave": "soft", "hunting": "cacando", "caçando": "cacando"}.get(foco, foco)
    probs = o.get("problemas") or []
    if isinstance(probs, str):
        probs = [probs]
    return {"veto": bool(o.get("veto") is True or str(o.get("veto")).lower() == "true"),
            "problemas": [str(x)[:60] for x in probs][:6],
            "foco": foco if foco in ("nitido", "soft", "cacando") else None,
            "balde": o.get("balde") if o.get("balde") in ("hero", "cobertura") else None,
            "sujeito": (str(o.get("sujeito") or "").strip()[:40]) or None,
            "peak_frac": max(0.0, min(1.0, float(o["peak_frac"]))) if isinstance(o.get("peak_frac"), (int, float)) else None}


def etapa_ia(args):
    saida = os.path.abspath(args.pasta)
    C = json.load(open(os.path.join(saida, "candidatos.json"), encoding="utf-8"))
    cand, origem, a0 = C["cand"], C["origem"], argparse.Namespace(**C["args"])
    cfg = _cfg_ia(args)
    if not cfg["chave"]:
        print("Sem chave de API. Defina OPENROUTER_API_KEY (ou DECUPA_IA_CHAVE + DECUPA_IA_URL + DECUPA_IA_MODELO para "
              "qualquer API compatível com OpenAI que aceite imagem). A etapa 1 continua valendo sem isto.")
        return 1
    T = float(a0.seq_fps)
    series = {src: serie_com_cache(path, os.path.join(saida, "series")) for src, path in origem.items()}
    bruto_min = sum(S["dur"] for S in series.values()) / 60.0
    orc_ouro = a0.orc_ouro if a0.orc_ouro else max(1.0, bruto_min / a0.compressao)
    pasta_m = os.path.join(saida, "ia_mosaicos")
    pasta_c = os.path.join(saida, "ia_cache")
    os.makedirs(pasta_m, exist_ok=True)
    os.makedirs(pasta_c, exist_ok=True)
    gasto = {"us": 0.0, "n": 0, "cache": 0}

    def juiz(lista):
        def um(c):
            jpg = os.path.join(pasta_m, "%s_%.2f.jpg" % (c["src"], c["in"]))
            try:
                mosaico(origem[c["src"]], c["in"], c["out"], jpg)
                resp, do_cache = _post_ia(cfg, jpg, pasta_c)
                c["ia"] = _ler_json(resp["choices"][0]["message"].get("content"))
                u = resp.get("usage") or {}
                if do_cache:
                    gasto["cache"] += 1
                else:
                    gasto["n"] += 1
                    gasto["us"] += float(u.get("cost") or 0.0)
            except Exception as e:
                c["ia"] = {"erro": str(e)[:160]}
            return c
        with ThreadPoolExecutor(max_workers=4) as ex:
            return list(ex.map(um, lista))

    print("ETAPA 2 (visão, opcional): modelo %s" % cfg["modelo"])
    esc = aplicar_regua(cand, origem, orc_ouro * 60, a0.orc_duvida * 60, T, max(1, a0.workers), juiz_ia=juiz)
    salvar(saida, a0, series, origem, cand, esc, T)
    print("  chamadas novas: %d | do cache: %d | custo informado pela API: US$ %.4f" % (gasto["n"], gasto["cache"], gasto["us"]))
    return 0


# =====================================================================================================================
def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description="Decupagem por optical flow (etapa 1) + visão opcional (etapa 2).")
    sub = ap.add_subparsers(dest="cmd")
    a = sub.add_parser("analisar", help="etapa 1: optical flow, sem IA")
    a.add_argument("entradas", nargs="+")
    a.add_argument("--saida")
    a.add_argument("--compressao", type=float, default=2.7)
    a.add_argument("--orc-ouro", type=float, default=0.0)
    a.add_argument("--orc-duvida", type=float, default=6.0)
    a.add_argument("--seq-fps", type=float, default=23.976)
    a.add_argument("--saida-altura", type=int, default=1080)
    a.add_argument("--evento", choices=sorted(VARIANTES))
    a.add_argument("--sem-regua", action="store_true")
    a.add_argument("--workers", type=int, default=3)
    i = sub.add_parser("ia", help="etapa 2 (opcional): visão por IA nos takes escolhidos")
    i.add_argument("pasta")
    i.add_argument("--modelo")
    i.add_argument("--url")
    m = sub.add_parser("medir", help="imprime as medidas de um trecho")
    m.add_argument("arquivo")
    m.add_argument("t0", nargs="?", type=float, default=0.0)
    m.add_argument("t1", nargs="?", type=float)
    m.add_argument("--seq-fps", type=float, default=23.976)
    args = ap.parse_args()
    if args.cmd and not conferir_ffmpeg():
        return 1
    if args.cmd == "analisar":
        return analisar(args)
    if args.cmd == "ia":
        return etapa_ia(args)
    if args.cmd == "medir":
        S = serie_movimento(args.arquivo, args.t0, args.t1)
        a_, b_ = (S["t"][0] - DT_REF, S["t"][-1] + DT_REF) if S["t"] else (0, 0)
        m_ = medidas_take(S, a_, b_)
        print(json.dumps({"medidas": m_, "nota": nota(m_) if m_ else None, "takes": montar_takes(S, PRESET)},
                         ensure_ascii=False, indent=1, default=float))
        r = medir_solavanco(args.arquivo, a_, b_, args.seq_fps)
        print(json.dumps({"solavanco": {k: v for k, v in r.items()}, "alertas": alertas_solavanco(r)},
                         ensure_ascii=False, indent=1, default=float))
        return 0
    ap.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(main())
