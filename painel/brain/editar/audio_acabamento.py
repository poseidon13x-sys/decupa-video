# -*- coding: utf-8 -*-
"""Acabamento de áudio (CÁLCULO) da aba "Áudio" do DECUPA.VIDEO.

Este módulo só CALCULA — quem APLICA no Premiere é o jsx (W2):
  - ducking  -> editarAplicarKeyframesVolume (keyframes de dB no clipe da música)
  - nivelar  -> editarAplicarGanho (Level estático por clipe de fala)
  - aparar   -> editarDesabilitarTrechos (razor + disable; NADA é apagado)

Assinatura do editor pro DUCKING (verbatim do plano, vira memória de método):
  POUCOS keyframes, diretos e LONGOS, lineares — não poluir. Blocos de fala com
  vão < MERGE_GAP (2,0 s) se UNEM num platô só (a música nunca sobe-e-desce entre
  eles). A descida começa RAMPA_ANTES (2,5 s) ANTES da fala e termina OVERSHOOT
  (0,3 s) DEPOIS do início dela (come um tiquinho). A subida suave SUBIDA_S (1,5 s)
  vem depois do fim do bloco. Redução REDUCAO_DB (-12 dB). => 4 keyframes por bloco.
  Blocos vizinhos são "clampados" pra os keyframes não se cruzarem (entalhe no meio
  do vão) e presos às bordas do clipe da música.

Fonte da fala (ducking/nivelar): manifest de fala da memória (pilhas
ouro/dúvida/variação, in/out por clipe mapeados na timeline pelo path) OU, como
fallback, VAD Silero rodando no python do .venv-narrativa (subprocess) sobre o WAV
extraído do trecho com ffmpeg. APARAR usa SEMPRE o VAD (precisa dos vãos de
silêncio, que o manifest não guarda).

CLI (CONTRATO):
  py -3.12 brain/editar/audio_acabamento.py <vibe_projeto.json> <timeline.json>
      --funcao ducking|nivelar|aparar [--fonte auto|manifest|vad]
  stdout: "PROGRESS k/n etapa" · "AVISO ..." · "RESUMO {json}" e ÚLTIMA linha = JSON:
    ducking -> {"alvoNodeId": "...", "keyframes": [{"t": 10.0, "db": 0}, ...]}
    nivelar -> {"ganhos": [{"nodeId": "...", "db": 2.5}]}
    aparar  -> {"cortes": [{"nodeId": "...", "t_ini": 1.2, "t_fim": 2.0}]}
"""
import argparse
import json
import os
import pathlib
import re
import subprocess
import sys

from brain import acervo_selecao as ACERVO_SELECAO
from brain.util.ffmpeg import resolver_ffmpeg
from brain import acervo_derivado as ACERVO_DERIVADO

from brain.narrativa.runtime import resolver_python_narrativa as _resolver_python_narrativa

_ROOT = pathlib.Path(__file__).resolve().parents[2]
# Contrato compartilhado (brain/narrativa/runtime-paths.json): venv do repo,
# narrativa_root do instalador ou a instalação em %LOCALAPPDATA%/DECUPA.VIDEO.
# Sem nenhuma, cai no caminho local (o mesmo que o doctor relata como faltando).
VENV_PY = _resolver_python_narrativa(str(_ROOT))

# --- Defaults da assinatura (todos sobrescrevíveis por config.ducking na memória) ---
MERGE_GAP = 2.0        # vão de fala menor que isso une num platô só
RAMPA_ANTES = 2.5      # descida começa tantos s ANTES da fala (faixa esperada 2-3)
OVERSHOOT = 0.3        # descida termina tantos s DEPOIS do início da fala ("um tiquinho")
SUBIDA_S = 1.5         # subida suave tantos s depois do fim do bloco
REDUCAO_DB = -12.0     # quanto a música abaixa durante a fala
NIVELAR_ALVO_DB = -16.0  # alvo de RMS pra nivelamento de fala
NIVELAR_LIMITE = 10.0    # ganho de nível travado em ±10 dB
APARAR_LIMITE = 1.2      # vão de silêncio maior que isso vira corte (desabilita)

PILHAS_FALA = {"ouro", "duvida", "variacao"}


def _p(k, n, etapa):
    print(f"PROGRESS {k}/{n} {etapa}", flush=True)


def _aviso(msg):
    print(f"AVISO {msg}", flush=True)


def _norm(path):
    """Normaliza path pra casar manifest x timeline (barras + minúsculas)."""
    if not path:
        return ""
    return path.replace("\\", "/").rstrip("/").lower()


# ------------------------------------------------------------------ CONFIG ----

def _cfg_ducking(vibe):
    d = (vibe.get("config") or {}).get("ducking") or {}
    return {
        "reducao_db": float(d.get("reducao_db", REDUCAO_DB)),
        # "rampa_s" é o slider leigo da memória (velocidade da rampa de descida)
        "rampa_antes": float(d.get("rampa_antes_s", d.get("rampa_s", RAMPA_ANTES))),
        "overshoot": float(d.get("overshoot_s", OVERSHOOT)),
        "subida": float(d.get("subida_s", SUBIDA_S)),
        "merge_gap": float(d.get("merge_gap_s", MERGE_GAP)),
    }


def _alvo_nivelar(vibe):
    return float((vibe.get("config") or {}).get("nivelar_alvo_db", NIVELAR_ALVO_DB))


# --------------------------------------------------- ASSINATURA (funções puras) --

def mesclar_blocos(intervalos, merge_gap):
    """Une intervalos de fala cujo vão é MENOR que merge_gap num platô só."""
    ivs = sorted((float(a), float(b)) for a, b in intervalos if b > a)
    if not ivs:
        return []
    out = [list(ivs[0])]
    for a, b in ivs[1:]:
        if a - out[-1][1] < merge_gap:          # vão curto (ou sobreposto) => une
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return [(a, b) for a, b in out]


def gerar_keyframes(blocos, reducao_db, rampa_antes, overshoot, subida,
                    t_min=None, t_max=None):
    """4 keyframes lineares por bloco na assinatura do editor.

    Por bloco [ini, fim]:
      (ini - rampa_antes, 0)          -> começa a descer ANTES da fala
      (ini + overshoot,   reducao_db) -> terminou de descer JÁ na fala (um tiquinho)
      (fim,               reducao_db) -> platô longo, segura abaixado
      (fim + subida,      0)          -> sobe suave depois do fim

    Blocos vizinhos cujos ramps se cruzariam viram um ENTALHE no meio do vão
    (a música sobe só um pouco e desce de novo) — nunca cruza, nunca polui.
    """
    blocos = sorted((float(a), float(b)) for a, b in blocos)
    kfs = []            # lista de [t, db]
    fim_prev = None
    for ini, fim in blocos:
        t_desc = ini - rampa_antes
        if fim_prev is not None and t_desc < fim_prev + subida:
            # blocos próximos: entalhe no meio do vão em vez de subir a 0 e descer
            m = (fim_prev + ini) / 2.0
            frac = (m - fim_prev) / subida if subida > 0 else 1.0
            frac = min(1.0, max(0.0, frac))
            val = reducao_db + (0.0 - reducao_db) * frac   # sobe de reducao rumo a 0
            kfs[-1] = [m, val]                              # troca a subida-a-0 anterior
            kfs.append([ini + overshoot, reducao_db])
            kfs.append([fim, reducao_db])
            kfs.append([fim + subida, 0.0])
        else:
            kfs.append([t_desc, 0.0])
            kfs.append([ini + overshoot, reducao_db])
            kfs.append([fim, reducao_db])
            kfs.append([fim + subida, 0.0])
        fim_prev = fim

    # prende às bordas do clipe da música
    if t_min is not None:
        for kf in kfs:
            if kf[0] < t_min:
                kf[0] = t_min
    if t_max is not None:
        for kf in kfs:
            if kf[0] > t_max:
                kf[0] = t_max

    # remove keyframes de tempo não-crescente (após clamp), mantendo o mais duckado
    limpos = []
    for t, db in kfs:
        t = round(float(t), 3)
        db = round(float(db), 3)
        if limpos and t <= limpos[-1]["t"] + 1e-6:
            if db < limpos[-1]["db"]:
                limpos[-1] = {"t": t, "db": db}
            continue
        limpos.append({"t": t, "db": db})
    return limpos


def ganho_para_alvo(rms_dbfs, alvo_db, limite=NIVELAR_LIMITE):
    """Ganho estático (dB) pra levar o RMS medido ao alvo, travado em ±limite."""
    g = alvo_db - rms_dbfs
    return round(max(-limite, min(limite, g)), 2)


def cortes_de_vaos(vaos, clip_start, limite=APARAR_LIMITE):
    """Vãos de silêncio (internos e pontas) MAIORES que limite -> trechos a cortar.

    Recebe os vãos do VAD (local ao clipe) e devolve pares (t_ini, t_fim) já em
    tempo de TIMELINE. Cobre tanto os buracos internos quanto as pontas (o VAD já
    inclui o vão antes da 1ª fala e depois da última)."""
    cortes = []
    for v in vaos:
        if float(v.get("dur", 0.0)) > limite:
            a = clip_start + float(v["start"])
            b = clip_start + float(v["end"])
            if b > a:
                cortes.append((round(a, 3), round(b, 3)))
    return cortes


# ---------------------------------------------------- Timeline / música / clipes --

def _resolver_musica(vibe, timeline, adivinhar=False):
    """Acha o clipe-alvo da música (onde entram os keyframes de ducking).

    Retorna (alvo_nodeId, music_paths, music_ids, start, end). alvo_nodeId=None se
    não achou (e adivinhar=False)."""
    camadas = vibe.get("camadas") or []
    music_paths = {_norm(c.get("fonteAudio")) for c in camadas if c.get("fonteAudio")}
    music_ids = {c.get("clipeMusicaNodeId") for c in camadas if c.get("clipeMusicaNodeId")}
    audio = timeline.get("audio") or []
    video = timeline.get("video") or []

    alvo = None
    for c in audio + video:                       # 1) por nodeId declarado na memória
        if c.get("nodeId") and c.get("nodeId") in music_ids:
            alvo = c
            break
    if alvo is None and music_paths:              # 2) por path da fonte de áudio
        cands = [c for c in audio if _norm(c.get("path")) in music_paths]
        if not cands:
            cands = [c for c in (audio + video) if _norm(c.get("path")) in music_paths]
        if cands:
            alvo = max(cands, key=lambda c: (c.get("end", 0) - c.get("start", 0)))
    if alvo is None and adivinhar and audio:      # 3) chute: maior clipe de áudio
        alvo = max(audio, key=lambda c: (c.get("end", 0) - c.get("start", 0)))
        _aviso("clipe de música não identificado pela memória — usando o maior "
               "clipe de áudio como alvo do ducking")

    if alvo is None:
        return None, music_paths, music_ids, None, None
    return (alvo.get("nodeId", ""), music_paths, music_ids,
            float(alvo.get("start", 0.0)), float(alvo.get("end")) if alvo.get("end") is not None else None)


def _candidatos(timeline, music_paths, music_ids, alvo_id):
    """Clipes de fala candidatos = tudo na timeline MENOS a música."""
    out = []
    for c in (timeline.get("video") or []) + (timeline.get("audio") or []):
        nid = c.get("nodeId", "")
        if nid and (nid == alvo_id or nid in music_ids):
            continue
        if _norm(c.get("path")) in music_paths:
            continue
        start = float(c.get("start", 0.0))
        end = float(c.get("end", 0.0))
        if end - start <= 0:
            continue
        out.append({"nodeId": nid, "path": c.get("path", ""),
                    "inPoint": float(c.get("inPoint", 0.0)),
                    "start": start, "end": end, "dur": end - start})
    return out


def _manifest_fala(vibe):
    """Lê o manifest de fala da memória -> {path_normalizado: [(in, out), ...]}."""
    dec = vibe.get("decupagens") or {}
    acervos = vibe.get("acervos") if isinstance(vibe.get("acervos"), dict) else {}
    marcados = vibe.get("eventos_marcados")
    movimentos = []
    if isinstance(marcados, list):
        movimentos = [acervos.get(nome) for nome in marcados if acervos.get(nome)]
    if not movimentos and dec.get("movimento"):
        movimentos = [dec.get("movimento")]
    unicos = []
    vistos = set()
    for movimento in movimentos:
        chave = _norm(os.path.abspath(movimento)) if isinstance(movimento, str) else ""
        if chave and chave not in vistos:
            vistos.add(chave)
            unicos.append(movimento)

    por_path = {}
    legado_usado = False
    if not unicos:
        unicos = [None]
    fontes = []
    for movimento in unicos:
        man_movimento = None
        if movimento:
            try:
                man_movimento = json.load(open(movimento, encoding="utf-8"))
            except Exception:
                continue
        resolvidos = ACERVO_DERIVADO.manifestos_referenciados(
            man_movimento, movimento or ".")
        fontes.extend(resolvidos or [(movimento, man_movimento)])
    if not fontes:
        fontes = [(None, None)]

    for caminho_fonte, man_movimento in fontes:
        tem_fala_propria = isinstance(man_movimento, dict) and isinstance(
            ((man_movimento.get("anotacoes") or {}).get("fala")), dict)
        man = ACERVO_SELECAO.fala_do_acervo(
            man_movimento, os.path.dirname(caminho_fonte) if caminho_fonte else ".", dec,
            permitir_legado=not legado_usado)
        if not isinstance(man, dict):
            continue
        if not tem_fala_propria:
            legado_usado = True
        orig = man.get("originais") or {}
        for t in man.get("takes") or []:
            if t.get("pilha") not in PILHAS_FALA:
                continue
            path = orig.get(t.get("src"))
            if not path:
                continue
            por_path.setdefault(_norm(path), []).append(
                (float(t["in"]), float(t["out"])))
    return por_path or None


def _intervalos_manifest(candidatos, por_path):
    """Mapeia os takes de fala do manifest pra tempo de TIMELINE, por clipe."""
    ivs = []
    marcados = []
    for c in candidatos:
        takes = por_path.get(_norm(c["path"]))
        if not takes:
            continue
        src_ini, src_fim = c["inPoint"], c["inPoint"] + c["dur"]
        achou = False
        for ti, to in takes:
            a = max(ti, src_ini)
            b = min(to, src_fim)
            if b > a:
                ivs.append((c["start"] + (a - c["inPoint"]),
                            c["start"] + (b - c["inPoint"])))
                achou = True
        if achou:
            marcados.append(c)
    return ivs, marcados


# ------------------------------------------------------------------- VAD / ffmpeg --

def _extrair_wav(path, ss, dur, wav):
    subprocess.run([resolver_ffmpeg(), "-hide_banner", "-loglevel", "error", "-y",
                    "-ss", f"{ss:.3f}", "-i", path, "-t", f"{dur:.3f}",
                    "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav],
                   check=True, timeout=600)


_VAD_CODE = (
    "import sys, json, os, pathlib\n"
    "sys.path.insert(0, sys.argv[2])\n"
    "try:\n"
    "    import torch\n"
    "    os.add_dll_directory(str(pathlib.Path(torch.__file__).parent / 'lib'))\n"
    "except Exception:\n"
    "    pass\n"
    "from brain.narrativa.n1_vad_fillers import rodar_vad, classificar_vaos\n"
    "fala, dur = rodar_vad(sys.argv[1])\n"
    "print(json.dumps({'fala': fala, 'dur': dur, 'vaos': classificar_vaos(fala, dur)}))\n"
)


def _vad_wav(wav):
    """Roda o VAD Silero no python do .venv-narrativa (subprocess). None se falhar."""
    try:
        r = subprocess.run([VENV_PY, "-c", _VAD_CODE, wav, str(_ROOT)],
                           capture_output=True, text=True, timeout=900)
    except Exception as e:
        _aviso(f"VAD subprocess falhou: {str(e)[:120]}")
        return None
    if r.returncode != 0:
        _aviso(f"VAD retornou erro: {(r.stderr or '')[:160].strip()}")
        return None
    for linha in reversed([x for x in r.stdout.splitlines() if x.strip()]):
        try:
            return json.loads(linha)
        except Exception:
            continue
    return None


def _vad_clipes(candidatos, work, min_fala=0.4):
    """Extrai o WAV de cada clipe e roda o VAD. None = VAD indisponível.

    Devolve [(clipe, vad)] só dos clipes com fala relevante (>= min_fala s)."""
    if not os.path.exists(VENV_PY):
        _aviso("VAD indisponível (.venv-narrativa não encontrado)")
        return None
    os.makedirs(work, exist_ok=True)
    res = []
    algum_ok = False
    for i, c in enumerate(candidatos):
        _p(i, len(candidatos), "extraindo e detectando fala (VAD)")
        wav = os.path.join(work, f"vad_{i}.wav")
        try:
            _extrair_wav(c["path"], c["inPoint"], c["dur"], wav)
        except Exception as e:
            _aviso(f"sem áudio em {os.path.basename(c['path'])}: {str(e)[:80]}")
            continue
        vad = _vad_wav(wav)
        try:
            os.remove(wav)
        except Exception:
            pass
        if vad is None:
            continue
        algum_ok = True
        if sum(b - a for a, b in vad.get("fala", [])) >= min_fala:
            res.append((c, vad))
    if not algum_ok:
        return None
    return res


def _rms_dbfs(path, ss, dur):
    """RMS (dBFS) do trecho via ffmpeg astats; fallback volumedetect. None se falhar."""
    try:
        r = subprocess.run(
            [resolver_ffmpeg(), "-hide_banner", "-nostats", "-ss", f"{ss:.3f}", "-i", path,
             "-t", f"{dur:.3f}", "-map", "a:0?",
             "-af", "astats=measure_perchannel=none:measure_overall=RMS_level",
             "-f", "null", "-"], capture_output=True, text=True, timeout=600)
        vals = re.findall(r"RMS level dB:\s*(-?\d+(?:\.\d+)?)", r.stderr)
        if vals:
            return float(vals[-1])
    except Exception:
        pass
    try:
        r = subprocess.run(
            [resolver_ffmpeg(), "-hide_banner", "-nostats", "-ss", f"{ss:.3f}", "-i", path,
             "-t", f"{dur:.3f}", "-af", "volumedetect", "-f", "null", "-"],
            capture_output=True, text=True, timeout=600)
        m = re.search(r"mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB", r.stderr)
        if m:
            return float(m.group(1))
    except Exception:
        pass
    return None


# -------------------------------------------------- resolução da fonte de fala --

def _intervalos_fala(vibe, candidatos, work, forcar):
    """Intervalos de fala em tempo de timeline (pro ducking). (ivs, fonte)."""
    if forcar != "vad":
        por_path = _manifest_fala(vibe)
        if por_path:
            ivs, _ = _intervalos_manifest(candidatos, por_path)
            if ivs:
                return ivs, "manifest"
            if forcar == "manifest":
                _aviso("manifest de fala não casou com a timeline")
                return [], "manifest"
    vc = _vad_clipes(candidatos, work)
    if not vc:
        return [], "vad"
    ivs = []
    for c, vad in vc:
        for a, b in vad.get("fala", []):
            ivs.append((c["start"] + a, c["start"] + b))
    return ivs, "vad"


def _clipes_fala(vibe, candidatos, work, forcar):
    """Clipes que carregam fala (pro nivelamento). (clipes, fonte)."""
    if forcar != "vad":
        por_path = _manifest_fala(vibe)
        if por_path:
            marc = [c for c in candidatos if por_path.get(_norm(c["path"]))]
            if marc:
                return marc, "manifest"
            if forcar == "manifest":
                return [], "manifest"
    vc = _vad_clipes(candidatos, work)
    if not vc:
        return [], "vad"
    return [c for c, _ in vc], "vad"


# ------------------------------------------------------------- FUNÇÕES DE TOPO --

def calcular_ducking(vibe, timeline, work, forcar="auto"):
    alvo_id, mp, mids, m_ini, m_fim = _resolver_musica(vibe, timeline, adivinhar=True)
    if alvo_id is None:
        _aviso("sem clipe de música na timeline — nada a fazer")
        return {"alvoNodeId": "", "keyframes": []}, {"funcao": "ducking",
                                                      "fonte": "-", "blocos": 0,
                                                      "keyframes": 0}
    cand = _candidatos(timeline, mp, mids, alvo_id)
    ivs, fonte = _intervalos_fala(vibe, cand, work, forcar)
    cfg = _cfg_ducking(vibe)
    blocos = mesclar_blocos(ivs, cfg["merge_gap"])
    kfs = gerar_keyframes(blocos, cfg["reducao_db"], cfg["rampa_antes"],
                          cfg["overshoot"], cfg["subida"], t_min=m_ini, t_max=m_fim)
    resumo = {"funcao": "ducking", "fonte": fonte, "blocos": len(blocos),
              "keyframes": len(kfs)}
    return {"alvoNodeId": alvo_id, "keyframes": kfs}, resumo


def calcular_nivelar(vibe, timeline, work, forcar="auto"):
    alvo_id, mp, mids, _a, _b = _resolver_musica(vibe, timeline, adivinhar=False)
    cand = _candidatos(timeline, mp, mids, alvo_id)
    clipes, fonte = _clipes_fala(vibe, cand, work, forcar)
    alvo_db = _alvo_nivelar(vibe)
    ganhos = []
    for i, c in enumerate(clipes):
        _p(i, len(clipes), "medindo RMS")
        rms = _rms_dbfs(c["path"], c["inPoint"], c["dur"])
        if rms is None or rms < -90:
            _aviso(f"RMS não medido em {os.path.basename(c['path'])}")
            continue
        ganhos.append({"nodeId": c["nodeId"], "db": ganho_para_alvo(rms, alvo_db)})
    resumo = {"funcao": "nivelar", "fonte": fonte, "alvo_db": alvo_db,
              "clipes": len(ganhos)}
    return {"ganhos": ganhos}, resumo


def calcular_aparar(vibe, timeline, work, forcar="auto"):
    # aparar SEMPRE via VAD (o manifest não guarda os vãos de silêncio)
    alvo_id, mp, mids, _a, _b = _resolver_musica(vibe, timeline, adivinhar=False)
    cand = _candidatos(timeline, mp, mids, alvo_id)
    lim = float((vibe.get("config") or {}).get("aparar_limite_s", APARAR_LIMITE))
    vc = _vad_clipes(cand, work)
    cortes = []
    if not vc:
        _aviso("aparar precisa do VAD (.venv-narrativa) — nada aparado")
    else:
        for c, vad in vc:
            for a, b in cortes_de_vaos(vad.get("vaos", []), c["start"], limite=lim):
                cortes.append({"nodeId": c["nodeId"], "t_ini": a, "t_fim": b})
    return {"cortes": cortes}, {"funcao": "aparar", "cortes": len(cortes)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("vibe")
    ap.add_argument("timeline")
    ap.add_argument("--funcao", required=True,
                    choices=("ducking", "nivelar", "aparar"))
    ap.add_argument("--fonte", choices=("auto", "manifest", "vad"), default="auto")
    args = ap.parse_args()

    vibe = json.load(open(args.vibe, encoding="utf-8"))
    timeline = json.load(open(args.timeline, encoding="utf-8"))
    base = os.path.dirname(os.path.abspath(args.vibe)) or "."
    # normaliza na borda: decupagens.* relativos (pasta auto-contida) viram
    # absolutos contra a pasta do projeto — consumidores internos usam direto.
    # Só mexe em STRING: campo estruturado (dict/lista) passa intacto, porque
    # `str(dict)` viraria caminho e o dado se perderia em silêncio.
    # Gêmea de diretor._normalizar_decupagens — DUPLICADA de propósito: importar
    # o diretor aqui fecha um ciclo (diretor -> fala_montagem -> fala_camada ->
    # audio_acabamento) e o ImportError estoura justamente ao rodar ESTE módulo
    # pela CLI, que é o caminho de produção. Mudou uma, muda a outra.
    dec = vibe.get("decupagens")
    if isinstance(dec, dict):
        for k, v in list(dec.items()):
            if isinstance(v, str) and v and not os.path.isabs(v):
                dec[k] = os.path.normpath(os.path.join(base, v))
    acervos = vibe.get("acervos")
    if isinstance(acervos, dict):
        for k, v in list(acervos.items()):
            if isinstance(v, str) and v and not os.path.isabs(v):
                acervos[k] = os.path.normpath(os.path.join(base, v))
    work = os.path.join(base, "_audio_acabamento")

    if args.funcao == "ducking":
        res, resumo = calcular_ducking(vibe, timeline, work, args.fonte)
    elif args.funcao == "nivelar":
        res, resumo = calcular_nivelar(vibe, timeline, work, args.fonte)
    else:
        res, resumo = calcular_aparar(vibe, timeline, work, args.fonte)

    print("RESUMO " + json.dumps(resumo, ensure_ascii=False), flush=True)
    print(json.dumps(res, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
