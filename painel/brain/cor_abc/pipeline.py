import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import re
import unicodedata

import cv2
import numpy as np

from brain.util.ffmpeg import resolver_ffmpeg


ANALISADOR_VERSAO = "cor-abc-frames-v5"

# Calibração feita pelo dono com takes reais de Sony (18/08/2026): em unidades dos
# sliders do Lumetri, somada ao preset antes dos tetos e das travas de segurança.
CALIBRACAO_SONY = {"contraste": 30.0, "pretos": -3.0,
                   "realces": -10.0, "saturacao": 15.0}


def _clamp(v, lo, hi):
    return round(max(lo, min(hi, float(v))), 3)


def medir_frames(frames):
    if not frames:
        raise ValueError("nenhum frame legível")
    medias, cromas, rgbs, pixels, pixels_pele = [], [], [], [], []
    for bgr in frames:
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
        luma = rgb[..., 0] * .2126 + rgb[..., 1] * .7152 + rgb[..., 2] * .0722
        medias.append(float(np.median(luma)))
        cromas.append(float(np.mean(np.max(rgb, axis=2) - np.min(rgb, axis=2))))
        rgbs.append(np.mean(rgb, axis=(0, 1)))
        pixels.append(luma.reshape(-1))
        # A parte totalmente clipada da pele perde a cor e deixa de parecer pele.
        # Por isso detectamos a pele ainda preservada e medimos tambem a vizinhanca.
        ycrcb = cv2.cvtColor(bgr, cv2.COLOR_BGR2YCrCb)
        cr, cb = ycrcb[..., 1], ycrcb[..., 2]
        semente_pele = ((cr >= 130) & (cr <= 185) &
                        (cb >= 75) & (cb <= 140) & (luma >= .18))
        if np.any(semente_pele):
            vizinhanca = cv2.dilate(semente_pele.astype(np.uint8),
                                    np.ones((11, 11), np.uint8), iterations=2).astype(bool)
            pixels_pele.append(luma[vizinhanca])
    px = np.concatenate(pixels)
    pele = np.concatenate(pixels_pele) if pixels_pele else np.asarray([], dtype=np.float32)
    return {"luma": float(np.median(medias)), "p05": float(np.percentile(px, 5)),
            "p95": float(np.percentile(px, 95)), "croma": float(np.median(cromas)),
            "p99": float(np.percentile(px, 99)),
            "clip_ratio": float(np.mean(px >= .97)),
            "skin_p95": float(np.percentile(pele, 95)) if pele.size else 0.0,
            "skin_clip_ratio": float(np.mean(pele >= .92)) if pele.size else 0.0,
            "rgb": np.median(np.asarray(rgbs), axis=0).tolist(),
            "variacao": float(max(medias) - min(medias))}


def pontos_do_corte(clip, quantidade=3):
    ini, fim = float(clip.get("inSeconds", 0)), float(clip.get("outSeconds", 0))
    if fim <= ini:
        fim = ini + .2
    return [round(float(v), 6) for v in np.linspace(
        ini + (fim-ini)*.12, fim - (fim-ini)*.12, quantidade)]


def precisa_ampliar(medidas):
    return (float(medidas.get("variacao", 0)) > .08 or
            float(medidas.get("p95", 0)) > .92 or
            float(medidas.get("p05", 1)) < .025 or
            (float(medidas.get("skin_p95", 0)) >= .93 and
             float(medidas.get("skin_clip_ratio", 0)) >= .025))


def chave_cache(clip):
    media = os.path.abspath(str(clip.get("analiseMedia") or clip.get("media") or ""))
    try:
        st = os.stat(media)
        identidade = [media.lower(), st.st_size, st.st_mtime_ns]
    except OSError:
        identidade = [media.lower(), 0, 0]
    payload = [ANALISADOR_VERSAO, identidade,
               round(float(clip.get("inSeconds", 0)), 4),
               round(float(clip.get("outSeconds", 0)), 4),
               str(clip.get("sprite") or "")]
    return hashlib.sha256(json.dumps(payload, ensure_ascii=False).encode("utf-8")).hexdigest()


def amostrar_sprite(caminho, quantidade=3):
    imagem = cv2.imread(os.fspath(caminho), cv2.IMREAD_COLOR)
    if imagem is None or imagem.shape[0] < 3 or imagem.shape[1] < 4:
        return []
    altura, largura = imagem.shape[:2]
    indices = [1, 6, 10] if quantidade <= 3 else [1, 3, 6, 8, 10]
    frames = []
    for indice in indices:
        row, col = divmod(indice, 4)
        y0, y1 = round(row*altura/3), round((row+1)*altura/3)
        x0, x1 = round(col*largura/4), round((col+1)*largura/4)
        frames.append(imagem[y0:y1, x0:x1].copy())
    return frames


def amostrar(clip, quantidade=3, cap=None):
    proprio = cap is None
    cap = cap or cv2.VideoCapture(str(clip.get("analiseMedia") or clip["media"]))
    if not cap.isOpened():
        return []
    out = []
    for seg in pontos_do_corte(clip, quantidade):
        cap.set(cv2.CAP_PROP_POS_MSEC, seg * 1000)
        ok, frame = cap.read()
        if ok and frame is not None:
            h, w = frame.shape[:2]
            if w > 640:
                frame = cv2.resize(frame, (640, max(2, round(h*640/w))))
            out.append(frame)
    if proprio:
        cap.release()
    return out


def _pngs_do_pipe(payload):
    assinatura = b"\x89PNG\r\n\x1a\n"
    frames, inicio = [], 0
    while True:
        inicio = payload.find(assinatura, inicio)
        if inicio < 0:
            break
        cursor, fim = inicio + len(assinatura), None
        while cursor + 12 <= len(payload):
            tamanho = int.from_bytes(payload[cursor:cursor+4], "big")
            tipo = payload[cursor+4:cursor+8]
            cursor += 12 + tamanho
            if cursor > len(payload):
                break
            if tipo == b"IEND":
                fim = cursor
                break
        if fim is None:
            break
        dados = np.frombuffer(payload[inicio:fim], dtype=np.uint8)
        frame = cv2.imdecode(dados, cv2.IMREAD_COLOR)
        if frame is not None:
            frames.append(frame)
        inicio = fim
    return frames


def amostrar_ffmpeg(clip, quantidade=3, largura=960, timeout=30):
    """Decodifica o trecho original ja reduzido e devolve PNGs apenas em memoria."""
    original = str(clip.get("media") or "")
    media = str(clip.get("analiseMedia") or original)
    ini, fim = float(clip.get("inSeconds", 0)), float(clip.get("outSeconds", 0))
    if not media or fim <= ini or quantidade < 1:
        return []
    duracao = fim - ini
    inicio_amostra = ini + duracao * .12
    intervalo = max(.001, duracao * .76)
    fps = 1.0 if quantidade == 1 else (quantidade - 1) / intervalo
    eh_proxy = bool(clip.get("analiseMedia") and
                    os.path.normcase(os.path.abspath(media)) !=
                    os.path.normcase(os.path.abspath(original)))
    filtro = "setpts=PTS-STARTPTS,fps={:.9f}:start_time=0".format(fps)
    if not eh_proxy:
        filtro += ",scale={}:-2:flags=lanczos".format(int(largura))
    base = [resolver_ffmpeg(), "-hide_banner", "-loglevel", "error"]
    final = ["-ss", "{:.6f}".format(inicio_amostra),
             "-t", "{:.6f}".format(intervalo + 1.0/max(fps, .001)),
             "-i", media, "-map", "0:v:0", "-an", "-sn", "-dn",
             "-vf", filtro, "-frames:v", str(int(quantidade)),
             "-f", "image2pipe", "-vcodec", "png", "pipe:1"]
    for cmd in (base + ["-hwaccel", "auto"] + final, base + final):
        try:
            proc = subprocess.run(
                cmd, capture_output=True, timeout=timeout,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except (OSError, subprocess.TimeoutExpired):
            continue
        if proc.returncode == 0:
            frames = _pngs_do_pipe(proc.stdout)
            if len(frames) == quantidade:
                return frames
    return []


def _tecnico(m):
    luma = max(.015, m["luma"])
    exposicao = _clamp(math.log(.42/luma, 2), -2.5, 3.0)
    faixa = max(.02, m["p95"] - m["p05"])
    contraste = _clamp((.72-faixa)*85, -30, 65)
    saturacao = _clamp(100*(.16/max(.025, m["croma"])), 60, 180)
    r, g, b = m["rgb"]
    temperatura = _clamp((b-r)*90, -35, 35)
    tonalidade = _clamp((max(r,b)-g)*70, -25, 25)
    return {"temperatura": temperatura, "tonalidade": tonalidade,
            "saturacao": saturacao, "exposicao": exposicao, "contraste": contraste,
            "realces": _clamp((.92-m["p95"])*70, -35, 35),
            "sombras": _clamp((.06-m["p05"])*100, -30, 40),
            "brancos": _clamp((.94-m["p95"])*80, -35, 35),
            "pretos": _clamp((.035-m["p05"])*90, -30, 30)}


def _misturar(a, b, peso_b):
    out = {}
    for k, v in a.items():
        base_b = b.get(k, 100 if k == "saturacao" else 0)
        out[k] = _clamp(v*(1-peso_b)+base_b*peso_b,
                        40 if k == "saturacao" else (-2.5 if k == "exposicao" else -100),
                        200 if k == "saturacao" else (3 if k == "exposicao" else 100))
    return out


def gerar_variantes(manifest, medidas, prior=None):
    prior = prior or {}
    saidas = {k: {"schema": 1, "variante": k, "clips": []} for k in "ABC"}
    for clip in manifest.get("clips", []):
        m = medidas[clip["id"]]
        tecnico = _tecnico(m)
        confianca = _clamp(1 - min(1, m["variacao"]/.5)*.55 - (0.2 if m["p95"]-m["p05"] < .08 else 0), 0.2, 1)
        # A é a régua técnica; B inclina fortemente ao padrão histórico; C mantém
        # o técnico como espinha dorsal e usa o histórico só quando confiável.
        vals = {"A": tecnico,
                "B": _misturar(tecnico, prior, .58 if prior else .18),
                "C": _misturar(tecnico, prior, (.28*confianca) if prior else .08)}
        if confianca < .6:
            vals = {k: _misturar({x: (100 if x=="saturacao" else 0) for x in v}, v, .55)
                    for k, v in vals.items()}
        avisos = ["variação alta: ajuste conservador"] if confianca < .6 else []
        for k in "ABC":
            saidas[k]["clips"].append({"id": clip["id"], "media": clip["media"],
                "valores": vals[k], "confianca": confianca, "avisos": avisos})
    return saidas


_ANCORAS_EDITOR_V2 = (
    # p95, exposição, contraste, realces, sombras, brancos
    (.24414, 3.0, -44.4, 0.0, 0.0, -55.6),
    (.56266, 1.6, -24.4, 0.0, 8.9, -40.0),
    (.69634, 1.6, -33.3, 0.0, -13.3, -20.0),
    (.862201, 0.0, 4.4, -8.5, 20.0, -28.9),
)


def _interpolar_ancoras(p95):
    """Interpola o estilo tonal observado sem extrapolar além dos exemplos."""
    p95 = float(p95)
    if p95 <= _ANCORAS_EDITOR_V2[0][0]:
        return _ANCORAS_EDITOR_V2[0][1:]
    if p95 >= _ANCORAS_EDITOR_V2[-1][0]:
        return _ANCORAS_EDITOR_V2[-1][1:]
    for esquerda, direita in zip(_ANCORAS_EDITOR_V2, _ANCORAS_EDITOR_V2[1:]):
        if esquerda[0] <= p95 <= direita[0]:
            peso = (p95-esquerda[0])/(direita[0]-esquerda[0])
            return tuple(a+(b-a)*peso for a, b in zip(esquerda[1:], direita[1:]))
    raise AssertionError("p95 fora das âncoras")


def _camera(clip):
    declarada = str(clip.get("camera", "")).lower()
    if declarada:
        return declarada
    nome = Path(str(clip.get("media", ""))).name.lower()
    if nome.startswith("p"):
        return "panasonic"
    if nome.startswith("gh") or "gopro" in nome:
        return "gopro"
    if nome.startswith("c") or "sony" in nome:
        return "sony"
    return "desconhecida"


def _texto_semantico(contexto):
    partes = []
    for chave in ("local", "sujeito", "cena", "framing", "tema", "subtipo",
                  "gente", "foco", "camera", "balde", "mov_tags", "motion_type"):
        valor = (contexto or {}).get(chave)
        if valor is not None:
            partes.append(str(valor))
    texto = " ".join(partes).lower()
    texto = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", " ", texto).strip()


def classificar_contexto_cor(contexto):
    """Transforma tags existentes em prioridade editorial; nunca mede exposicao."""
    contexto = contexto if isinstance(contexto, dict) else {}
    texto = _texto_semantico(contexto)
    framing = _texto_semantico({"framing": contexto.get("framing")})
    regras = (
        ("palco", ("palco", "show", "cantor", "cantora", "banda", "orquestra",
                    "microfone", "dj", "performance")),
        ("gastronomia", ("gastronomia", "comida", "buffet", "cozinha", "prato",
                         "chef", "doce", "bebida", "garcom")),
        ("exterior", ("externo", "exterior", "rua", "jardim", "praia", "fachada",
                      "ceu", "drone")),
        ("retrato", ("pessoa", "mulher", "homem", "casal", "rosto", "noiva",
                     "noivo", "convidado", "depoimento", "entrevista", "familia")),
        ("produto_detalhe", ("produto", "joia", "decoracao", "detalhe")),
        ("interior", ("interior", "salao", "sala", "auditorio", "igreja")),
    )
    perfil, achados = "generico", []
    for candidato, palavras in regras:
        achados = [p for p in palavras if re.search(r"\b" + re.escape(p), texto)]
        if achados:
            perfil = candidato
            break
    if perfil == "generico" and framing == "detalhe":
        perfil, achados = "produto_detalhe", ["framing:detalhe"]
    elif perfil == "generico" and (str(contexto.get("gente", "")).lower() not in
                                    ("", "0", "false", "none")):
        perfil, achados = "retrato", ["gente"]
    preenchidos = sum(contexto.get(k) not in (None, "") for k in
                      ("local", "sujeito", "cena", "framing", "tema", "gente"))
    confianca = 0.0 if perfil == "generico" else min(.95, .48 + .08 * preenchidos)
    termos_pessoas = ("pessoa", "mulher", "homem", "grupo", "casal", "rosto",
                      "noiva", "noivo", "convidado", "cantor", "entrevista")
    prioridade_pessoas = any(re.search(r"\b" + p, texto) for p in termos_pessoas)
    return {"perfil": perfil, "confianca": round(confianca, 3),
            "evidencias": achados[:4], "prioridadePessoas": prioridade_pessoas}


def _e_retrato_contraluz(semantica, medidas):
    """Pessoas escuras diante de telão/janela clipada; não é pele toda estourada."""
    return (bool(semantica.get("prioridadePessoas")) and
            float(medidas.get("luma", 1)) <= .24 and
            float(medidas.get("p05", 1)) <= .06 and
            float(medidas.get("p95", 0)) >= .95 and
            float(medidas.get("clip_ratio", 0)) >= .08 and
            .025 <= float(medidas.get("skin_clip_ratio", 0)) <= .12)


def _perfil_cor(semantica, medidas):
    if _e_retrato_contraluz(semantica, medidas):
        return "retrato_contraluz"
    return semantica.get("perfil", "generico")


def _retrato_contraluz_variante(base, variante):
    # Compressão de alcance: abre pessoas, segura o telão e não levanta pretos.
    luz = {
        "A": (.8, -15.0, -48.0, 38.0, 0.0),
        "B": (1.2, -23.0, -47.0, 55.0, 6.0),
        "C": (1.6, -29.6, -45.9, 73.0, 13.2),
    }[variante]
    v = dict(base)
    v.update({"temperatura": 0.0, "tonalidade": 0.0, "saturacao": 100.0,
              "exposicao": luz[0], "contraste": luz[1], "realces": luz[2],
              "sombras": luz[3], "brancos": luz[4], "pretos": 0.0})
    return v


def _aplicar_prior_semantico(base, semantica, medidas):
    """Aplica apenas limites de intencao respaldados tambem pelos pixels."""
    v = dict(base)
    perfil = semantica["perfil"]
    luma, p95 = float(medidas.get("luma", 0)), float(medidas.get("p95", 0))
    if perfil == "palco" and luma < .20 and p95 >= .45:
        # Palco escuro costuma ser intencional: nao transforma fundo preto em cinza.
        v["exposicao"] = min(float(v["exposicao"]), 1.6)
        v["sombras"] = min(float(v["sombras"]), 9.0)
    elif perfil == "exterior" and p95 >= .92:
        # Ceu/fachada clara: limita ganho, sem declarar clipping por tag.
        v["exposicao"] = min(float(v["exposicao"]), .5)
        v["realces"] = min(float(v["realces"]), -8.0)
        v["brancos"] = min(float(v["brancos"]), -12.0)
    return v


def _editor_v2(m, camera):
    exposicao, contraste, realces, sombras, brancos = _interpolar_ancoras(m["p95"])
    r, g, b = m["rgb"]
    limite_sat = 125 if camera == "sony" else 108
    # A crominância baixa pede apenas reposição moderada; nunca tenta normalizar
    # toda cena para uma crominância fixa, causa da saturação extrema do V1.
    saturacao = 100 + max(0, .075-float(m["croma"]))*150
    return {
        "temperatura": _clamp((b-r)*70, -18, 18),
        "tonalidade": _clamp((max(r, b)-g)*45, -12, 12),
        "saturacao": _clamp(saturacao, 95, limite_sat),
        "exposicao": _clamp(exposicao, 0, 3),
        "contraste": _clamp(contraste, -55, 8),
        "realces": _clamp(realces, -35, 0),
        "sombras": _clamp(sombras, -25, 25),
        "brancos": _clamp(brancos, -60, 0),
        "pretos": _clamp(-max(0, (.018-float(m["p05"]))*180), -9, 0),
    }


def _proteger_altas_luzes(base, medidas):
    """Veta ganho de exposicao e recupera altas luzes quando o estouro e real."""
    pele_estourada = (float(medidas.get("skin_p95", 0)) >= .93 and
                      float(medidas.get("skin_clip_ratio", 0)) >= .025)
    estouro_amplo = (float(medidas.get("p99", 0)) >= .985 and
                     float(medidas.get("clip_ratio", 0)) >= .08)
    if not (pele_estourada or estouro_amplo):
        return base

    v = dict(base)
    severidade = float(medidas.get(
        "skin_clip_ratio" if pele_estourada else "clip_ratio", 0))
    v["exposicao"] = 0.0
    # Calibrado nos dois casos reais fornecidos pelo editor: estouro localizado
    # pede só um pequeno mergulho nas sombras; pele amplamente clipada pede uma
    # recuperação forte. Em nenhum caso de estouro as sombras podem subir.
    alvo_sombras = _clamp(20.0 - 320.0 * severidade, -65, 0)
    alvo_realces = _clamp(-35.0 - 82.0 * severidade, -60, -15)
    alvo_brancos = _clamp(-53.0 - 21.0 * severidade, -60, -35)
    v["sombras"] = min(float(v["sombras"]), alvo_sombras)
    v["realces"] = min(float(v["realces"]), alvo_realces)
    v["brancos"] = min(float(v["brancos"]), alvo_brancos)
    return v


def _retrato_high_key_com_pele_preservada(medidas):
    """Fundo claro/iluminado nao e estouro de pele nem pede recuperacao tonal."""
    skin_p95 = float(medidas.get("skin_p95", 0))
    return (float(medidas.get("luma", 0)) >= .55 and
            float(medidas.get("p05", 0)) >= .07 and
            float(medidas.get("p95", 0)) >= .82 and
            .65 <= skin_p95 < .93 and
            float(medidas.get("skin_clip_ratio", 1)) < .06 and
            float(medidas.get("clip_ratio", 1)) < .08)


def _variar_v2(base, variante, medidas=None, semantica=None):
    v = dict(base)
    if _e_retrato_contraluz(semantica or {}, medidas or {}):
        return _retrato_contraluz_variante(v, variante)
    if _retrato_high_key_com_pele_preservada(medidas or {}):
        # A = neutra, B = brilho leve, C = referencia calibrada pelo editor.
        realces, brancos = {"A": (0.0, 0.0), "B": (7.0, 10.0),
                            "C": (13.8, 18.9)}[variante]
        v.update({"exposicao": 0.0, "contraste": 0.0,
                  "realces": realces, "sombras": 0.0,
                  "brancos": brancos, "pretos": 0.0})
        return v
    if variante == "A":  # conservador: menos ganho, mais proteção dos brancos
        v["exposicao"] = _clamp(v["exposicao"]-.3, 0, 3)
        v["contraste"] = _clamp(v["contraste"]+5, -55, 8)
        v["brancos"] = _clamp(v["brancos"]-7, -60, 0)
    elif variante == "B":  # tonal: abre um pouco mais as sombras/meios
        v["exposicao"] = _clamp(v["exposicao"]+.2, 0, 3)
        v["contraste"] = _clamp(v["contraste"]-5, -55, 8)
        v["sombras"] = _clamp(v["sombras"]+4, -25, 25)
    v = _aplicar_prior_semantico(v, semantica or classificar_contexto_cor({}),
                                medidas or {})
    return _proteger_altas_luzes(v, medidas or {})


def gerar_variantes_v2(manifest, medidas):
    """Gera três opções seguras calibradas pelo feedback visual do editor."""
    nomes = {"A": "CONSERVADOR", "B": "TONAL", "C": "ADAPTATIVO"}
    saidas = {k: {"schema": 2, "variante": nomes[k], "clips": []} for k in "ABC"}
    for clip in manifest.get("clips", []):
        m = medidas[clip["id"]]
        camera = _camera(clip)
        base = _editor_v2(m, camera)
        contexto = clip.get("contextoCor") if isinstance(clip.get("contextoCor"), dict) else {}
        semantica = classificar_contexto_cor(contexto)
        perfil_cor = _perfil_cor(semantica, m)
        confianca = _clamp(1-min(1, float(m["variacao"])/.5)*.55, .2, 1)
        avisos = ["variação alta: validar quadro crítico"] if confianca < .6 else []
        for k in "ABC":
            identidade = {
                campo: clip[campo]
                for campo in ("track", "clipIndex", "startTicks", "inTicks", "outTicks",
                              "inSeconds", "outSeconds")
                if campo in clip
            }
            saidas[k]["clips"].append({
                "id": clip["id"], "media": clip["media"], "camera": camera,
                **identidade,
                "valores": _variar_v2(base, k, m, semantica), "confianca": confianca,
                "perfilSemantico": semantica["perfil"],
                "perfilCor": perfil_cor,
                "confiancaSemantica": semantica["confianca"],
                "evidenciasSemanticas": semantica["evidencias"],
                "contextoCorUsado": contexto,
                "avisos": avisos,
            })
    return saidas


def gerar_resultado_livre(manifest, medidas, configuracao=None):
    """Materializa uma calibragem V2 para o botão da aba Livre.

    A intensidade mistura os nove controles com o estado neutro do Lumetri.
    Tetos editáveis só podem tornar o preset mais conservador que os limites V2.
    """
    cfg = configuracao or {}
    chave = {"conservador": "A", "tonal": "B", "adaptativo": "C"}.get(
        str(cfg.get("calibragem", "adaptativo")).lower(), "C")
    intensidade = _clamp(cfg.get("intensidade", 100), 0, 100) / 100.0
    teto_pg = _clamp(cfg.get("saturacao_pan_gopro", 108), 95, 108)
    teto_sony = _clamp(cfg.get("saturacao_sony", 125), 95, 125)
    variantes = gerar_variantes_v2(manifest, medidas)
    saida = {"schema": 2, "origem": "livre", "calibragem": chave, "clips": []}
    for item in variantes[chave]["clips"]:
        valores = dict(item["valores"])
        if item["camera"] == "sony":
            for controle, ajuste in CALIBRACAO_SONY.items():
                valores[controle] = valores[controle] + ajuste
        teto = teto_sony if item["camera"] == "sony" else teto_pg
        valores["saturacao"] = min(valores["saturacao"], teto)
        for controle in valores:
            neutro = 100 if controle == "saturacao" else 0
            valores[controle] = _clamp(
                neutro + (valores[controle]-neutro)*intensidade,
                40 if controle == "saturacao" else (-9 if controle == "pretos" else -100),
                200 if controle == "saturacao" else (3 if controle == "exposicao" else 100),
            )
        saida["clips"].append({**item, "valores": valores})
    return saida


def executar(manifest_path, out_dir, prior=None):
    manifest = json.loads(Path(manifest_path).read_text(encoding="utf-8"))
    medidas, falhas = {}, []
    for clip in manifest.get("clips", []):
        try:
            medidas[clip["id"]] = medir_frames(amostrar(clip))
        except Exception as exc:
            falhas.append({"id": clip["id"], "erro": str(exc)})
    valido = {**manifest, "clips": [c for c in manifest.get("clips", []) if c["id"] in medidas]}
    variantes = gerar_variantes(valido, medidas, prior or {})
    out = Path(out_dir); out.mkdir(parents=True, exist_ok=True)
    for k, dados in variantes.items():
        (out/f"results_{k}.json").write_text(json.dumps(dados, ensure_ascii=False, indent=2), encoding="utf-8")
    rel = {"clips_manifesto": len(manifest.get("clips", [])), "clips_medidos": len(medidas),
           "falhas": falhas, "medidas": medidas, "prior": prior or {}}
    (out/"relatorio.json").write_text(json.dumps(rel, ensure_ascii=False, indent=2), encoding="utf-8")
    return rel


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("manifest"); p.add_argument("out_dir")
    p.add_argument("--prior", default="")
    a = p.parse_args(argv)
    prior = json.loads(Path(a.prior).read_text(encoding="utf-8")) if a.prior else {}
    print(json.dumps(executar(a.manifest, a.out_dir, prior), ensure_ascii=False))


if __name__ == "__main__":
    main()
