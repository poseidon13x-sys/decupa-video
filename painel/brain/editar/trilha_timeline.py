# -*- coding: utf-8 -*-
"""Trilha VIRTUAL: a música que o Diretor ouve é a da TIMELINE, não a de um arquivo.

Pedido do editor (02/08/2026): a edição dele tem DUAS músicas cortadas e
reordenadas na mão. O `analisar_trilha.py` só sabe ler um arquivo inteiro, e
exportar a mixagem a cada mudança não é fluxo de trabalho. Aqui a trilha é
composta:

  1. o host devolve os clipes de áudio da sequência (caminho, posição, janela);
  2. cada ARQUIVO é analisado uma vez (com cache por conteúdo) — curvas de
     energia (RMS) e de ataque (onset), decimadas a 20 Hz;
  3. as curvas são recortadas pela janela de cada pedaço e coladas na posição em
     que vão SOAR — nasce a curva da obra;
  4. a estrutura (viradas, seções, acentos, silêncios) é RE-DERIVADA sobre a obra.

Decisão do editor sobre identidade: pedaços do MESMO arquivo são **uma música
só** — cortar e reordenar é reestruturar, e a estrutura se lê de novo na ordem em
que a obra soa. Nada é exportado, nada da trilha dele é alterado.

Todos os tempos da saída estão em segundos de TIMELINE (o campo `coords` diz
isso; o resto do brain trabalha em coords de ARQUIVO — misturar os dois é a
classe de bug que o CONTRATO documenta como decisão D2).

Uso:
  py -3.12 brain/editar/trilha_timeline.py <trilha_host.json> <pasta_saida>
      [--cortes t1,t2,...] [--tol-sugestao 0.25]
Saída: `PROGRESS k/n`, `AVISO ...`, `TRILHA <path>` e, na última linha, o resumo
JSON (sem a curva — a curva vai só pro arquivo).
"""
import argparse
import hashlib
import importlib.util
import json
import os
import sys
from pathlib import Path

import numpy as np

PASSO_S = 0.05                       # 20 Hz: resolução da curva da obra
# 3 (B6): `analisar_trilha` passou a tirar a média LOCAL do envelope antes da
# autocorrelação — o BPM e a confiança de faixa densa mudaram. O cache guarda
# esses dois números por arquivo; sem virar a versão, a bancada que já ouviu a
# música continuaria servindo o veredito velho ("não achei batida confiável").
VERSAO = 3

# extensões que valem como TRILHA. Áudio vindo de arquivo de vídeo é som de
# câmera (ambiente/fala do bruto), não música — fica de fora, contado num aviso.
EXT_AUDIO = {".wav", ".mp3", ".m4a", ".aac", ".flac", ".aif", ".aiff",
             ".ogg", ".opus", ".wma"}

_AT_PATH = Path(__file__).resolve().parent / "analisar_trilha.py"


def _analisar_trilha():
    """Carrega `analisar_trilha` por caminho (lazy — só quando for medir de fato).
    Mesmo padrão do diretor_criativo: não modifica aquele arquivo nem exige
    pacote instalado."""
    if not _AT_PATH.exists():
        raise ImportError(f"não achei analisar_trilha em {_AT_PATH}")
    spec = importlib.util.spec_from_file_location("_vibe_analisar_trilha", str(_AT_PATH))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# ---------------------------------------------------------------------------
# 1) leitura do host -> pedaços de música
# ---------------------------------------------------------------------------
def _norm(p):
    return str(p or "").replace("\\", "/")


def eh_arquivo_de_audio(path):
    return os.path.splitext(_norm(path))[1].lower() in EXT_AUDIO


def musicas_da_timeline(host):
    """Agrupa os clipes de áudio da sequência POR ARQUIVO (= por música).

    Devolve `(musicas, avisos)`, com `musicas` ordenadas pela 1ª aparição e cada
    uma com os `trechos` na ordem em que soam:
      {"path", "nome", "trechos": [{"inicio","fim","fonte_in","fonte_out"}]}
    """
    clipes = (host or {}).get("clipes") or []
    avisos, camera, mudos, desabilitados = [], 0, 0, 0
    sem_arquivo, por_nome = [], 0
    porArquivo = {}
    for cl in clipes:
        path = _norm(cl.get("path"))
        if not path:
            # medido ao vivo (02/08): TrackItem de áudio pode chegar sem mídia
            # identificável. Some da conta — mas NUNCA calado: foi assim que uma
            # das duas músicas da edição ficou de fora sem ninguém perceber.
            if not cl.get("desabilitado") and not cl.get("trilhaMuda"):
                sem_arquivo.append(str(cl.get("nome") or "sem nome"))
            continue
        if cl.get("achadoPorNome"):
            por_nome += 1
        if cl.get("desabilitado"):
            desabilitados += 1
            continue
        if cl.get("trilhaMuda"):
            mudos += 1
            continue
        if not eh_arquivo_de_audio(path):
            camera += 1
            continue
        try:
            inicio = float(cl.get("startSeq"))
            fim = float(cl.get("endSeq"))
            fin = float(cl.get("sourceIn") or 0.0)
            fout = float(cl.get("sourceOut") or 0.0)
        except (TypeError, ValueError):
            continue
        if not (fim > inicio):
            continue
        if not (fout > fin):
            fout = fin + (fim - inicio)
        chave = path.lower()
        alvo = porArquivo.setdefault(chave, {
            "path": path, "nome": path.rsplit("/", 1)[-1], "trechos": []})
        alvo["trechos"].append({"inicio": round(inicio, 3), "fim": round(fim, 3),
                                "fonte_in": round(fin, 3), "fonte_out": round(fout, 3)})
    musicas = []
    for m in porArquivo.values():
        m["trechos"].sort(key=lambda t: t["inicio"])
        musicas.append(m)
    musicas.sort(key=lambda m: m["trechos"][0]["inicio"])
    if camera:
        avisos.append(f"ignorei {camera} clipe(s) de áudio das câmeras (não são trilha)")
    if mudos:
        avisos.append(f"ignorei {mudos} clipe(s) em faixa muda")
    if desabilitados:
        avisos.append(f"ignorei {desabilitados} clipe(s) desabilitado(s)")
    if por_nome:
        avisos.append(f"{por_nome} clipe(s) de música reconhecidos pelo NOME do arquivo "
                      "(o projeto não expôs o caminho)")
    if sem_arquivo:
        nomes = ", ".join(sem_arquivo[:3]) + ("…" if len(sem_arquivo) > 3 else "")
        avisos.append(f"{len(sem_arquivo)} clipe(s) de áudio que não consegui "
                      f"identificar ficaram de fora: {nomes}")
    return musicas, avisos


def assinatura(musicas):
    """Impressão digital dos pedaços: muda quando o editor recorta/move/troca a
    trilha. É com ela que o painel sabe que a leitura envelheceu."""
    partes = []
    for m in musicas:
        for t in m["trechos"]:
            partes.append("%s|%.3f|%.3f|%.3f|%.3f" % (
                m["path"].lower(), t["inicio"], t["fim"], t["fonte_in"], t["fonte_out"]))
    return hashlib.sha1("\n".join(partes).encode("utf-8")).hexdigest()


# ---------------------------------------------------------------------------
# 2) análise por ARQUIVO, com cache por conteúdo
# ---------------------------------------------------------------------------
def _chave_cache(path):
    try:
        st = os.stat(path)
        marca = f"{path.lower()}|{st.st_size}|{int(st.st_mtime)}"
    except OSError:
        marca = f"{path.lower()}|ausente"
    return hashlib.sha1(marca.encode("utf-8")).hexdigest()


def _decimar(v, fps_origem):
    """Reamostra uma curva pro passo canônico (20 Hz), por média de blocos."""
    v = np.asarray(v, dtype=np.float64)
    if v.size == 0:
        return np.zeros(0)
    n_alvo = max(1, int(round(v.size / fps_origem / PASSO_S)))
    idx = np.linspace(0, v.size, n_alvo + 1).astype(int)
    cs = np.concatenate([[0.0], np.cumsum(v)])
    larg = np.maximum(1, idx[1:] - idx[:-1])
    return (cs[idx[1:]] - cs[idx[:-1]]) / larg


def confianca_da_batida(flux, bpm, fps):
    """Delega pra `analisar_trilha.confianca_da_batida` (fonte única da régua;
    o assistente da grade e a leitura da timeline têm que confiar igual)."""
    return _analisar_trilha().confianca_da_batida(flux, bpm, fps)


def analisar_arquivo(path, pasta_cache, carregar=None):
    """Curvas do ARQUIVO (energia e ataque, 20 Hz) + BPM sugerido, com cache.

    `carregar(path) -> np.ndarray mono` é injetável pros testes (produção usa o
    `analisar_trilha.carregar`, que é ffmpeg)."""
    cache = Path(pasta_cache) / f"{_chave_cache(path)}.json"
    if cache.exists():
        try:
            dados = json.loads(cache.read_text(encoding="utf-8"))
            if int(dados.get("versao") or 0) == VERSAO:
                return {"dur_s": float(dados["dur_s"]),
                        "bpm_sugerido": dados.get("bpm_sugerido"),
                        "fase_s": dados.get("fase_s"),
                        "confianca_batida": float(dados.get("confianca_batida") or 0),
                        "batida_confiavel": dados.get("batida_confiavel") is True,
                        "rms": np.asarray(dados["rms"], dtype=np.float64),
                        "onset": np.asarray(dados["onset"], dtype=np.float64),
                        "do_cache": True}
        except (ValueError, KeyError, OSError):
            pass                        # cache corrompido é cache ausente
    at = _analisar_trilha()
    y = (carregar or at.carregar)(path)
    y = np.asarray(y, dtype=np.float32)
    dur = len(y) / at.SR if len(y) else 0.0
    flux = at.onset_env(y) if len(y) > at.N_FFT else np.zeros(1)
    rms_lin, fps_rms = at.rms_curva(y)
    fps_env = at.SR / at.HOP
    bpm, fase, confianca = None, None, 0.0
    try:
        if len(flux) > 8:
            bpm = round(float(at.detectar_bpm(flux)), 2)
            fase = round(float(at.fase_do_beat(flux, bpm)), 3)
            confianca = confianca_da_batida(flux, bpm, fps_env)
    except Exception:                   # BPM é sugestão; nunca derruba a leitura
        bpm, fase, confianca = None, None, 0.0
    saida = {"dur_s": dur, "bpm_sugerido": bpm,
             "fase_s": fase, "confianca_batida": confianca,
             "batida_confiavel": bool(bpm and confianca >= 0.45),
             "rms": _decimar(rms_lin, fps_rms), "onset": _decimar(flux, fps_env),
             "do_cache": False}
    try:
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_text(json.dumps({
            "versao": VERSAO, "dur_s": round(dur, 3), "bpm_sugerido": bpm,
            "fase_s": fase, "confianca_batida": confianca,
            "batida_confiavel": saida["batida_confiavel"],
            "rms": [round(float(x), 6) for x in saida["rms"]],
            "onset": [round(float(x), 6) for x in saida["onset"]],
        }), encoding="utf-8")
    except OSError:
        pass                            # sem cache a leitura só fica mais lenta
    return saida


# ---------------------------------------------------------------------------
# 3) composição da OBRA
# ---------------------------------------------------------------------------
def _janela(curva, t0, t1):
    a = max(0, int(round(t0 / PASSO_S)))
    b = min(len(curva), int(round(t1 / PASSO_S)))
    return curva[a:b] if b > a else np.zeros(0)


def compor(musicas, analises, dur_obra):
    """Cola as curvas dos pedaços na linha do tempo da obra.

    Sobreposição (duas trilhas ao mesmo tempo / crossfade) resolve por MÁXIMO:
    somar dobraria a energia e inventaria um pico que ninguém vai ouvir."""
    n = max(1, int(round(dur_obra / PASSO_S)))
    rms = np.zeros(n)
    onset = np.zeros(n)
    for m in musicas:
        an = analises.get(m["path"].lower())
        if not an:
            continue
        for t in m["trechos"]:
            larg = int(round((t["fim"] - t["inicio"]) / PASSO_S))
            if larg <= 0:
                continue
            ini = int(round(t["inicio"] / PASSO_S))
            if ini >= n:
                continue
            larg = min(larg, n - ini)
            for nome, curva in (("rms", rms), ("onset", onset)):
                pedaco = _janela(an[nome], t["fonte_in"], t["fonte_out"])
                if pedaco.size == 0:
                    continue
                if pedaco.size < larg:      # pedaço mais curto que o slot: completa
                    pedaco = np.concatenate([pedaco, np.zeros(larg - pedaco.size)])
                curva[ini:ini + larg] = np.maximum(curva[ini:ini + larg], pedaco[:larg])
    return rms, onset


# ---------------------------------------------------------------------------
# 4) estrutura RE-DERIVADA sobre a obra
# ---------------------------------------------------------------------------
def _suavizar(v, seg):
    k = max(1, int(round(seg / PASSO_S)))
    if k <= 1 or len(v) <= 1:
        return v
    return np.convolve(v, np.ones(k) / k, mode="same")


def detectar_viradas(rms, dist_min_s=8.0, rel=0.35, borda_s=3.0):
    """Subidas SUSTENTADAS de energia: média(4s depois) − média(3s antes) na curva
    suavizada ~1s. Todos os máximos locais com passo >= `rel` × o maior, separados
    por pelo menos `dist_min_s`. É o método do `analisar_trilha`, aberto pra
    multi-pico — uma obra emendada tem várias viradas, não uma só.

    As BORDAS ficam de fora (`borda_s`): virada precisa de pista pra ser medida, e
    "a música começa" não é virada. Medido ao vivo em 02/08: sem isso, a obra que
    já entra forte reportava uma virada em 0,0s."""
    if len(rms) < 4:
        return []
    s = _suavizar(rms, 1.0)
    n = len(s)
    Wa = max(1, int(3.0 / PASSO_S))
    Wb = max(1, int(4.0 / PASSO_S))
    cs = np.concatenate([[0.0], np.cumsum(s)])
    i = np.arange(n)
    a0 = np.maximum(0, i - Wa)
    b1 = np.minimum(n, i + Wb)
    antes = (cs[i] - cs[a0]) / np.maximum(1, i - a0)
    depois = (cs[b1] - cs[i]) / np.maximum(1, b1 - i)
    passo = depois - antes
    borda = int(round(borda_s / PASSO_S))
    if n > 2 * borda + 2:
        passo[:borda] = 0.0
        passo[n - borda:] = 0.0
    if float(passo.max()) <= 0:
        return []
    limiar = float(passo.max()) * rel
    dist = max(1, int(round(dist_min_s / PASSO_S)))
    ordem = np.argsort(-passo)
    escolhidos = []
    for idx in ordem:
        if passo[idx] < limiar:
            break
        if all(abs(int(idx) - e) >= dist for e in escolhidos):
            escolhidos.append(int(idx))
    return sorted(round(e * PASSO_S, 3) for e in escolhidos)


def _fade_start(rms, dur):
    s = _suavizar(rms, 0.5)
    db = 20.0 * np.log10(s + 1e-9)
    acima = np.where(db >= float(db.max()) - 3.0)[0]
    if len(acima) == 0:
        return dur
    return float(min(dur, acima[-1] * PASSO_S + 0.5))


def detectar_acentos(onset, limiar=1.6, janela_s=0.5, contexto_s=8.0):
    """Acentos ("fills"): energia de ataque numa janela de 0,5 s dividida pela
    mediana móvel do contexto. Sai como [{t, intensidade}] — SEM `compasso`: numa
    trilha emendada não existe compasso confiável, e quem consome (o
    `montador.fill_ativo`) só lê `t` e `intensidade`.

    Só entra quem é PICO LOCAL (mais forte que as janelas vizinhas). Sem isso,
    música dançante marcava acento a cada meio segundo — 26 "acentos" em 22s na
    edição real de 02/08, que é o mesmo que nenhum."""
    if len(onset) < 4:
        return []
    jan = max(1, int(round(janela_s / PASSO_S)))
    ctx = max(jan * 2, int(round(contexto_s / PASSO_S)))
    cs = np.concatenate([[0.0], np.cumsum(onset)])
    n = len(onset)
    i = np.arange(0, n - jan, jan)
    energia = cs[i + jan] - cs[i]
    if energia.size == 0:
        return []
    acentos = []
    for k, e in enumerate(energia):
        anterior = energia[k - 1] if k > 0 else 0.0
        seguinte = energia[k + 1] if k + 1 < energia.size else 0.0
        if e < anterior or e < seguinte:       # não é o topo da vizinhança
            continue
        a = max(0, int(i[k] - ctx // 2))
        b = min(n, int(i[k] + ctx // 2))
        base = float(np.median(onset[a:b])) * jan
        if base <= 1e-9:
            continue
        inten = float(e) / base
        if inten >= limiar:
            acentos.append({"t": round(float(i[k]) * PASSO_S, 3),
                            "intensidade": round(inten, 3)})
    return acentos


def detectar_silencios(rms, minimo_s=0.4, rel=0.03):
    """Vãos onde a obra fica em silêncio (entre músicas, respiros)."""
    if len(rms) == 0:
        return []
    p95 = float(np.percentile(rms, 95))
    if p95 <= 0:
        return []
    quieto = rms < p95 * rel
    saida, ini = [], None
    for k, q in enumerate(quieto):
        if q and ini is None:
            ini = k
        elif not q and ini is not None:
            if (k - ini) * PASSO_S >= minimo_s:
                saida.append([round(ini * PASSO_S, 3), round(k * PASSO_S, 3)])
            ini = None
    if ini is not None and (len(quieto) - ini) * PASSO_S >= minimo_s:
        saida.append([round(ini * PASSO_S, 3), round(len(quieto) * PASSO_S, 3)])
    return saida


def estrutura(rms, onset, dur):
    """Viradas, seções, acentos e silêncios da OBRA (coords de timeline)."""
    viradas = detectar_viradas(rms)
    primeira = viradas[0] if viradas else 0.0
    fade = _fade_start(rms, dur)
    if fade <= primeira:
        fade = dur
    return {
        "drop_s": round(float(primeira), 3),
        "drops": viradas,
        "secoes": {"pre_drop": [0.0, round(float(primeira), 3)],
                   "drop": [round(float(primeira), 3), round(float(fade), 3)],
                   "fade": [round(float(fade), 3), round(float(dur), 3)]},
        "fills": detectar_acentos(onset),
        "silencios": detectar_silencios(rms),
    }


def _mascara_janelas(v, passo_s, janelas):
    """Cópia da curva com zeros fora das janelas (coords de timeline)."""
    import numpy as _np
    m = _np.zeros_like(v)
    n = len(v)
    for j in janelas or []:
        a = max(0, int(float(j["inicio"]) / passo_s))
        b = min(n, int(float(j["fim"]) / passo_s))
        if b > a:
            m[a:b] = v[a:b]
    return m


def _anexar_estrutura_por_musica(musicas, rms, onset, dur, passo_s):
    """m["estrutura"] = estrutura() da curva SÓ daquela música (aditivo).

    O global (drop/secoes da obra) continua sendo calculado como sempre —
    quem lê o formato antigo não muda. Spec 2026-08-06 (Diretor multigrade)."""
    for m in musicas or []:
        js = m.get("trechos") or m.get("janelas") or []
        if not js:
            continue
        rms_m = _mascara_janelas(rms, passo_s, js)
        onset_m = _mascara_janelas(onset, passo_s, js)
        est = estrutura(rms_m, onset_m, dur)
        # Zerar fora cria uma subida técnica um passo antes do início da
        # janela. Ela não pertence à música e não pode virar um drop falso.
        drops = [d for d in est["drops"]
                 if any(float(j["inicio"]) <= float(d) <= float(j["fim"])
                        for j in js)]
        if drops != est["drops"]:
            primeira = drops[0] if drops else 0.0
            fade = float(est["secoes"]["fade"][0])
            if fade <= primeira:
                fade = dur
            est["drop_s"] = round(float(primeira), 3)
            est["drops"] = drops
            est["secoes"]["pre_drop"] = [0.0, round(float(primeira), 3)]
            est["secoes"]["drop"] = [round(float(primeira), 3),
                                      round(float(fade), 3)]
        inicio_musica = min(float(j["inicio"]) for j in js)
        fim_pre_drop = max(inicio_musica,
                           float(est["secoes"]["pre_drop"][1]))
        est["secoes"]["pre_drop"] = [round(inicio_musica, 3),
                                       round(fim_pre_drop, 3)]
        m["estrutura"] = est


def musica_da_janela(trilha, t0, t1):
    """A música que cobre MAIS tempo de [t0, t1]; empate = maior confiança.

    Porte do contextoDaBatida do painel (som.js:63-82) para o motor."""
    melhor, melhor_chave = None, (0.0, 0.0)
    for m in (trilha or {}).get("musicas") or []:
        cobre = 0.0
        for j in m.get("trechos") or m.get("janelas") or []:
            cobre += max(0.0, min(float(t1), float(j["fim"]))
                         - max(float(t0), float(j["inicio"])))
        chave = (cobre, float(m.get("confianca_batida") or 0.0))
        if cobre > 0 and chave > melhor_chave:
            melhor, melhor_chave = m, chave
    return melhor


def fatia_da_trilha(trilha, t0, t1):
    """Cópia rasa da trilha vista pela camada [t0, t1] (aditivo, spec 2026-08-06).

    musicas = só a dona da janela; secoes/drops = os DELA quando existe
    `estrutura` (Task D1); sem estrutura, os globais de sempre (regressão)."""
    trilha = trilha or {}
    dona = musica_da_janela(trilha, t0, t1)
    fatia = dict(trilha)
    if dona is None:
        return fatia
    fatia["musicas"] = [dona]
    est = dona.get("estrutura") or {}
    if est.get("secoes"):
        fatia["secoes"] = est["secoes"]
    if est.get("drops") is not None:
        fatia["drops"] = [d for d in est["drops"]
                           if t0 - 0.001 <= d <= t1 + 0.001]
    if est.get("drop_s") is not None:
        fatia["drop_s"] = est["drop_s"]
    return fatia


def sugerir_cortes(trilha, cortes=None, tol=0.25, dist_min=1.5, forca_min=2.0,
                   maximo=12):
    """Momentos fortes da obra que o editor ainda NÃO marcou.

    Candidatos: viradas, entradas de música e acentos fortes. Descarta o que já
    tem marcador dele por perto (tol) e o que ficaria colado noutra sugestão.

    Poucas e boas: `dist_min` de 1,5 s e teto de `maximo`. Na primeira medição ao
    vivo (02/08) a lista saiu com uma sugestão a cada meio segundo — inútil pra
    quem vai olhar a régua e decidir."""
    cortes = sorted(float(c) for c in (cortes or []))
    cands = []
    for t in (trilha.get("drops") or []):
        cands.append({"t": float(t), "motivo": "virada", "forca": 1.0})
    for m in (trilha.get("musicas") or []):
        for i, tr in enumerate(m.get("trechos") or []):
            cands.append({"t": float(tr["inicio"]),
                          "motivo": "entrada da música" if i == 0 else "emenda da música",
                          "forca": 0.9})
    for f in (trilha.get("fills") or []):
        if float(f.get("intensidade") or 0) >= forca_min:
            cands.append({"t": float(f["t"]), "motivo": "acento",
                          "forca": round(min(1.0, float(f["intensidade"]) / 3.0), 3)})
    # escolha gulosa pela FORÇA (não pela ordem no tempo): quando duas sugestões
    # brigam pelo mesmo instante, quem fica é a mais forte — senão um acento
    # qualquer 0,4s antes roubaria o lugar da virada.
    cands.sort(key=lambda c: (-c["forca"], c["t"]))
    saida = []
    for c in cands:
        if c["t"] <= 0:
            continue
        if any(abs(c["t"] - x) <= tol for x in cortes):
            continue
        if any(abs(c["t"] - s["t"]) < dist_min for s in saida):
            continue
        saida.append({"t": round(c["t"], 3), "motivo": c["motivo"], "forca": c["forca"]})
        if len(saida) >= maximo:
            break
    saida.sort(key=lambda s: s["t"])
    return saida


# ---------------------------------------------------------------------------
# 5) orquestração
# ---------------------------------------------------------------------------
def ler_trilha(host, pasta_saida, carregar=None, cortes=None, tol=0.25):
    """Do JSON do host ao `trilha_obra.json`. Devolve (trilha, sugestoes)."""
    musicas, avisos = musicas_da_timeline(host)
    pasta = Path(pasta_saida)
    pasta.mkdir(parents=True, exist_ok=True)
    cache = pasta / "cache"
    analises = {}
    for k, m in enumerate(musicas, 1):
        print(f"PROGRESS {k}/{len(musicas)} ouvindo {m['nome']}", flush=True)
        try:
            an = analisar_arquivo(m["path"], cache, carregar=carregar)
        except Exception as e:            # arquivo offline/corrompido não derruba
            # o MOTIVO vai junto: com só o nome da exceção ("RuntimeError") o
            # editor não descobre se foi ffmpeg ausente, arquivo offline ou
            # mídia ilegível — foi assim que o B6 ficou cego na bancada Mac.
            motivo = str(e).strip() or type(e).__name__
            avisos.append(f"não consegui ouvir {m['nome']}: {motivo[:300]}")
            m["dur_arquivo_s"] = None
            m["bpm_sugerido"] = None
            m["fase_s"] = None
            m["confianca_batida"] = 0.0
            m["batida_confiavel"] = False
            continue
        analises[m["path"].lower()] = an
        m["dur_arquivo_s"] = round(float(an["dur_s"]), 3)
        m["bpm_sugerido"] = an["bpm_sugerido"]
        m["fase_s"] = an.get("fase_s")
        m["confianca_batida"] = an.get("confianca_batida", 0.0)
        m["batida_confiavel"] = an.get("batida_confiavel") is True
    dur = 0.0
    for m in musicas:
        for t in m["trechos"]:
            dur = max(dur, float(t["fim"]))
    if dur <= 0:
        dur = float((host or {}).get("fim_s") or 0.0)
    rms, onset = compor(musicas, analises, dur)
    _anexar_estrutura_por_musica(musicas, rms, onset, dur, PASSO_S)
    pico = float(np.percentile(rms, 99)) if len(rms) else 0.0
    normal = (rms / pico).clip(0.0, 1.0) if pico > 0 else rms
    trilha = {
        "versao": VERSAO, "fonte": "timeline", "coords": "timeline",
        "sequenceId": str((host or {}).get("sequenceId") or ""),
        "sequenceName": str((host or {}).get("sequenceName") or ""),
        "dur_s": round(float(dur), 3),
        "assinatura": assinatura(musicas),
        "musicas": musicas,
        "energia": {"passo_s": PASSO_S,
                    "v": [round(float(x), 4) for x in normal]},
        "avisos": avisos,
    }
    trilha.update(estrutura(rms, onset, dur))
    if musicas and not any(m.get("batida_confiavel") for m in musicas):
        avisos.append("não achei batida confiável para quantizar os markers")
    sugestoes = sugerir_cortes(trilha, cortes, tol=tol)
    destino = pasta / "trilha_obra.json"
    destino.write_text(json.dumps(trilha, ensure_ascii=False), encoding="utf-8")
    print(f"TRILHA {destino}", flush=True)
    return trilha, sugestoes


def resumo(trilha, sugestoes, path):
    """O que o painel mostra — sem a curva (que é grande e não é pra ler)."""
    return {
        "path": str(path), "dur_s": trilha["dur_s"],
        "assinatura": trilha["assinatura"],
        "sequenceId": trilha["sequenceId"],
        "energia": trilha.get("energia") or {"passo_s": PASSO_S, "v": []},
        "musicas": [{"nome": m["nome"], "path": m["path"],
                     "trechos": len(m.get("trechos") or []),
                     "janelas": m.get("trechos") or [],
                     "bpm_sugerido": m.get("bpm_sugerido"),
                     "estrutura": m.get("estrutura"),
                     "fase_s": m.get("fase_s"),
                     "confianca_batida": m.get("confianca_batida", 0.0),
                     "batida_confiavel": m.get("batida_confiavel") is True}
                    for m in trilha["musicas"]],
        "trechos": sum(len(m["trechos"]) for m in trilha["musicas"]),
        "drops": trilha["drops"], "fills": len(trilha["fills"]),
        "silencios": len(trilha["silencios"]),
        "sugestoes": sugestoes, "avisos": trilha["avisos"],
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("host_json", help="JSON do editarLerTrilhaTimeline")
    ap.add_argument("pasta_saida")
    ap.add_argument("--cortes", default="", help="markers do editor (csv), pra sugestão")
    ap.add_argument("--tol-sugestao", type=float, default=0.25)
    args = ap.parse_args()

    host = json.loads(Path(args.host_json).read_text(encoding="utf-8-sig"))
    cortes = [float(c) for c in args.cortes.split(",") if c.strip()]
    trilha, sugestoes = ler_trilha(host, args.pasta_saida, cortes=cortes,
                                   tol=args.tol_sugestao)
    if not trilha["musicas"]:
        print("AVISO não achei música nesta timeline", flush=True)
    print(json.dumps(resumo(trilha, sugestoes,
                            Path(args.pasta_saida) / "trilha_obra.json"),
                     ensure_ascii=False), flush=True)


if __name__ == "__main__":
    sys.exit(main())
