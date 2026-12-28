# -*- coding: utf-8 -*-
"""Logica das ferramentas da aba LIVRE (DECUPA.VIDEO v4 — Fase E).

Uma so CLI para as ferramentas de playhead que precisam de logica testavel:
burst, take surpresa, trocar take, tapa-buraco e mini-diretor. Tudo em funcoes
PURAS (dicts, sem IO) + um `main()` fininho que le um "job" JSON e imprime o
resultado como `RESUMO {json}` (o JS le e manda pro jsx `editarInserirClipes` /
`livreSubstituir`). Nada aqui toca a timeline do usuario: so calcula insercoes.

Regras herdadas do motor (verbatim do desenho aprovado, sem virar botao):
  - anti-repeticao de fonte consecutiva (nao repete o MESMO src em cortes seguidos);
  - corte CENTRADO no meio do take (source_mid), preso dentro de [in,out];
  - grade em frames (cortes caem na batida +-1 frame por mais longo que seja o video).

Reuso:
  - `autofill.planejar_insercoes` (tapa-buraco) e `autofill._full_path`/`_mapa_src_path`
    (resolver src->ORIGINAL — sempre o original, nunca o proxy, por decisao do projeto);
  - `montador.planejar_slots` + `montador.atribuir_takes` (mini-diretor local).

Uso:
  py -3.12 brain\\editar\\livre.py --acao burst|surpresa|trocar|tapaburaco|vao|minidiretor
      --job <job.json>   (ou o job pelo stdin)
stdout: linhas PROGRESS/AVISO e no fim RESUMO {json}.
"""
import argparse
import json
import math
import os
import random
import sys
from collections import deque

# import robusto (rodado como modulo `brain.editar.livre` ou script solto)
try:  # pragma: no cover - caminho de pacote
    from brain.editar import autofill, montador
    from brain import acervo_selecao as ACERVO_SELECAO
except Exception:  # pragma: no cover - script solto
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(
        os.path.abspath(__file__)))))
    from brain.editar import autofill, montador
    from brain import acervo_selecao as ACERVO_SELECAO

_EPS = 1e-3
# pilhas aproveitaveis por padrao (lixo so entra se pedido explicitamente)
_PILHAS_PADRAO = ("ouro", "variacao", "duvida")


# ------------------------------------------------------------------ utilidades
def norm_src(p):
    """basename sem extensao -> casa com o 'src' do manifest."""
    b = os.path.basename(str(p or "").replace("\\", "/"))
    return os.path.splitext(b)[0]


def _dur(t):
    return float(t.get("out", 0.0)) - float(t.get("in", 0.0))


def corte_centrado(take, dur_s, fps, usar_pico=False):
    """Recorta `dur_s` do take centrado no meio (ou no pico), travado em frame.

    Nunca ultrapassa [in,out] do take. Retorna (in_s, out_s, in_f, out_f)."""
    fps = float(fps) or 30.0
    ti = float(take.get("in", 0.0))
    to = float(take.get("out", 0.0))
    ti_f = int(round(ti * fps))
    to_f = int(round(to * fps))
    avail_f = max(1, to_f - ti_f)
    d_f = max(1, int(round(float(dur_s) * fps)))
    if d_f > avail_f:
        d_f = avail_f
    if usar_pico and take.get("peak_frac") is not None:
        centro_f = ti_f + int(round(float(take["peak_frac"]) * avail_f))
    else:
        centro_f = (ti_f + to_f) // 2
    in_f = centro_f - d_f // 2
    if in_f < ti_f:
        in_f = ti_f
    if in_f + d_f > to_f:
        in_f = to_f - d_f
    out_f = in_f + d_f
    return in_f / fps, out_f / fps, in_f, out_f


def corte_ancorado(take, dur_frames, fps):
    """Corte de `dur_frames` a partir do IN do take, travado em frame.

    Decisao do dono (02/09): o `in` do take e a ancora e o `out` vem da
    configuracao — o `out` marcado na decupagem e ignorado, porque a midia
    quase sempre continua depois dele. O pool nao conhece o fim do arquivo;
    quem sabe e o Premiere, e o host encurta e avisa se a midia acabar. Nunca
    muda a velocidade. Retorna (in_f, out_f)."""
    fps = float(fps) or 30.0
    in_f = int(round(float(take.get("in", 0.0)) * fps))
    return in_f, in_f + max(1, int(dur_frames))


def selecionar_sequencia(pool, n, rng, min_dur_s=None):
    """`n` takes do pool SEM repetir a fonte em cortes consecutivos.

    Embaralha e roda em rodizio; quando o proximo escolhido tem o mesmo src do
    anterior, procura mais a frente um src diferente e troca (so aceita repetido
    se TODO o resto tiver a mesma fonte). Pool com uma unica fonte -> repete
    (nao ha alternativa)."""
    if not pool:
        return []
    cand = list(pool)
    if min_dur_s:
        longos = [t for t in cand if _dur(t) >= float(min_dur_s) - _EPS]
        if longos:
            cand = longos
    base = list(cand)
    rng.shuffle(base)
    out, i, ultimo, guarda = [], 0, None, 0
    multi = len({norm_src_de(t) for t in cand}) > 1
    while len(out) < n and guarda < n * 20 + 100:
        guarda += 1
        if i >= len(base):
            rng.shuffle(base)
            i = 0
        tk = base[i]
        i += 1
        if multi and norm_src_de(tk) == ultimo:
            trocou = False
            for j in range(i, len(base)):
                if norm_src_de(base[j]) != ultimo:
                    base[i - 1], base[j] = base[j], base[i - 1]
                    tk = base[i - 1]
                    trocou = True
                    break
            if not trocou:
                pass  # resto todo da mesma fonte: aceita
        out.append(tk)
        ultimo = norm_src_de(tk)
    return out[:n]


def norm_src_de(t):
    return t.get("src") or norm_src(t.get("orig") or t.get("path", ""))


# ------------------------------------------------------------------ pool do job
def _pool_de_manifest(manifest, pilhas, incluir_lixo):
    mapa, od = autofill._mapa_src_path(manifest)
    proxies = manifest.get("proxies") or {}
    out = []

    def add(t, pilha_forcada=None):
        src = t.get("src") or norm_src(t.get("path", ""))
        original = autofill._full_path(src, mapa, od)
        if ACERVO_SELECAO.take_e_fala(manifest, t, original):
            return
        out.append({
            "src": src,
            "in": float(t.get("in", 0.0)),
            "out": float(t.get("out", 0.0)),
            "orig": original,
            "proxy": t.get("proxy") or proxies.get(src),
            "score": float(t.get("score", 0.0) or 0.0),
            "nome": src,
            "peak_frac": t.get("peak_frac"),
            "grupo": t.get("grupo"),
            "local": t.get("local"),
            "pilha": pilha_forcada or t.get("pilha") or "duvida",
        })
    for t in (manifest.get("takes") or []):
        if (t.get("pilha") or "duvida") in pilhas:
            add(t)
    if incluir_lixo:
        for t in (manifest.get("lixo") or []):
            add(t, "lixo")
    return out


def _pool_de_clips(clips, fontes_fala=None):
    """Pool a partir de clipes da timeline (selecao) — orig = path do clipe."""
    out = []
    fontes_fala = {ACERVO_SELECAO.normalizar_fonte(p)
                   for p in (fontes_fala or set()) if p}
    for c in clips or []:
        path = str(c.get("path", ""))
        if (str(c.get("origem") or "").casefold() == "fala" or
                ACERVO_SELECAO.normalizar_fonte(path) in fontes_fala):
            raise ValueError(
                "A seleção tem Fala. Use Montar ▸ Fala para colocar esse trecho; "
                "deixe apenas clipes de imagem selecionados para esta ferramenta.")
        ci = float(c.get("inPoint", 0.0) or 0.0)
        cdur = float(c.get("end", 0.0) or 0.0) - float(c.get("start", 0.0) or 0.0)
        out.append({
            "src": norm_src(path), "in": ci, "out": ci + max(0.0, cdur),
            "orig": path.replace("\\", "/"), "proxy": None,
            "score": 0.0, "nome": norm_src(path), "peak_frac": None,
            "grupo": None, "local": None, "pilha": "selecao",
        })
    return out


def _pool_de_refs_clips(clips):
    """Pool a partir de refs JA resolvidas pelo painel cruzando eventos (multi-evento).

    O painel resolve cada ref no manifesto do SEU evento e manda o clip pronto
    (orig por evento — dois eventos com o mesmo src NAO se confundem). Aqui so
    normaliza pro formato do pool; nao depende do manifest ativo."""
    out = []
    for c in clips or []:
        if str(c.get("origem") or "").casefold() == "fala":
            raise ValueError(
                "Essa pool tem Fala. Use Montar ▸ Fala para colocar esse trecho; "
                "crie a pool de imagem novamente na aba Takes.")
        src = c.get("src") or norm_src(c.get("orig", ""))
        item = {
            "src": src,
            "in": float(c.get("in", 0.0)),
            "out": float(c.get("out", 0.0)),
            "orig": str(c.get("orig", "")).replace("\\", "/"),
            "proxy": c.get("proxy"),
            "score": float(c.get("score", 0.0) or 0.0),
            "nome": src,
            "peak_frac": c.get("peak_frac"),
            "grupo": c.get("grupo"),
            "local": c.get("local"),
            "pilha": c.get("pilha") or "duvida",
        }
        for chave in ("v", "eventoId", "inFrame"):
            if chave in c:
                item[chave] = c[chave]
        out.append(item)
    return out


def pool_de_job(job, manifest=None):
    """Constroi a lista de takes da pool a partir da spec do job.

    spec = job["pool"]:
      {"tipo":"pilha","pilhas":["ouro",...]}   -> pilhas do manifest
      {"tipo":"aleatorio"}                       -> todas as pilhas aproveitaveis
      {"tipo":"refs","takes":[{"src","in"}]}     -> subconjunto (pools do usuario)
      {"tipo":"selecao","clips":[...]}           -> clipes selecionados na timeline
    """
    spec = job.get("pool") or {"tipo": "aleatorio"}
    tipo = spec.get("tipo", "aleatorio")
    if tipo == "selecao":
        fontes_fala = ACERVO_SELECAO.fontes_de_fala(manifest)
        return _pool_de_clips(spec.get("clips") or job.get("selecao") or [],
                              fontes_fala)
    # refs multi-evento: o painel ja resolveu os clips (orig por evento) e eles NAO
    # dependem do manifest ativo — resolve ANTES do guard de manifest None, senao
    # ref de evento nao-ativo cairia calada. PRESENCA do campo (nao o valor): uma
    # pool resolvida VAZIA e vazia de proposito, nunca "tenta o ativo".
    if tipo == "refs" and "clips" in spec:
        return _pool_de_refs_clips(spec.get("clips"))
    if manifest is None:
        return []
    if tipo == "pilha":
        pilhas = spec.get("pilhas") or ["ouro"]
        return _pool_de_manifest(manifest, set(pilhas), "lixo" in pilhas)
    if tipo == "refs":
        alvo = _pool_de_manifest(manifest, set(_PILHAS_PADRAO), True)
        refs = spec.get("takes") or []
        fps = float((manifest.get("sequencia") or {}).get("fps") or manifest.get("fps") or 30.0)
        chaves_v1 = {(norm_src(r.get("src", "")), round(float(r.get("in", 0.0)), 1))
                     for r in refs if int(r.get("v", 1) or 1) != 2}
        chaves_v2 = {(str(r.get("orig", "")).replace("\\", "/").lower(),
                      int(r.get("inFrame", -1)))
                     for r in refs if int(r.get("v", 1) or 1) == 2}
        return [t for t in alvo if
                (norm_src(t["src"]), round(t["in"], 1)) in chaves_v1 or
                (str(t.get("orig", "")).replace("\\", "/").lower(),
                 round(float(t["in"]) * fps)) in chaves_v2]
    # aleatorio
    return _pool_de_manifest(manifest, set(_PILHAS_PADRAO), False)


def manifesto_sintetico_da_pool(pool, manifest_base=None):
    """Manifesto minimo para o autofill usar exatamente a pool ja resolvida.

    Cada original recebe uma chave propria quando dois eventos repetem o mesmo
    ``src``. Assim o dicionario ``originais`` nunca aponta ambos para o ativo.
    A funcao e pura; pool vazia produz manifesto vazio, sem ressuscitar takes.
    """
    base = manifest_base or {}
    origens_por_src = {}
    for t in pool or []:
        src = str(t.get("src") or norm_src(t.get("orig", "")))
        orig = str(t.get("orig") or "").replace("\\", "/")
        origens_por_src.setdefault(src.lower(), set()).add(orig.lower())

    takes, originais, proxies = [], {}, {}
    for i, t in enumerate(pool or []):
        src_exibicao = str(t.get("src") or norm_src(t.get("orig", "")))
        chave = src_exibicao
        if len(origens_por_src.get(src_exibicao.lower(), set())) > 1:
            chave = "__pool_%04d__%s" % (i, src_exibicao)
        item = {
            "src": chave,
            "in": float(t.get("in", 0.0)),
            "out": float(t.get("out", 0.0)),
            "score": float(t.get("score", 0.0) or 0.0),
            "pilha": t.get("pilha") or "duvida",
            "grupo": t.get("grupo"),
            "local": t.get("local"),
            "peak_frac": t.get("peak_frac"),
        }
        takes.append(item)
        originais[chave] = str(t.get("orig") or src_exibicao).replace("\\", "/")
        if t.get("proxy"):
            proxies[chave] = str(t["proxy"]).replace("\\", "/")
    return {
        "sequencia": dict(base.get("sequencia") or {}),
        "takes": takes,
        "lixo": [],
        "originais": originais,
        "proxies": proxies,
        "resolucoes": {},
        "originais_dir": "",
    }


def filtrar_manifest_pela_pool(manifest, pool):
    """Compatibilidade interna: agora cria o manifesto da pool, sem filtrar o ativo."""
    return manifesto_sintetico_da_pool(pool, manifest)


# ------------------------------------------------------------------ burst
def burst_plan(pool, playhead_s, fps, dur_frames, n_takes, rng, inicio_s=None,
               hits=None):
    """Rajada de `n_takes` cortes UNIFORMES de `dur_frames` a partir do playhead.

    Cortes consecutivos, cada um da duracao do slider; anti-repeticao de fonte
    consecutiva; corte ancorado no IN do take (ver corte_ancorado). Retorna
    insercoes [{t,t_f,orig,in,out,in_f,out_f,dur_f,fps,nome,src}] — segundos
    sem arredondar e o mesmo plano em frames inteiros.

    `hits` (opcional) = posicoes EXPLICITAS na timeline (modo "encaixar nos
    fills": o JS converte os fills arquivo->timeline via offset_timeline e manda
    aqui); cada hit vira 1 corte da duracao do slider, no lugar da rajada
    consecutiva."""
    if not pool:
        return []
    fps = float(fps) or 30.0
    df = max(1, int(dur_frames))
    if hits:
        posicoes_f = sorted(int(round(float(h) * fps)) for h in hits)
    else:
        n = max(1, int(n_takes))
        inicio = float(playhead_s if inicio_s is None else inicio_s)
        t_f = int(round(inicio * fps))
        posicoes_f = [t_f + k * df for k in range(n)]
    # Decisao do dono (02/09): o `out` do take nao filtra nem limita — sem
    # min_dur_s, take curto entra na rajada como qualquer outro.
    escolhidos = selecionar_sequencia(pool, len(posicoes_f), rng)
    ins = []
    for pos_f, tk in zip(posicoes_f, escolhidos):
        in_f, out_f = corte_ancorado(tk, df, fps)
        # Segundos SEM arredondar: a 23,976 fps um frame sao 41,7 ms e o
        # milissegundo caia no frame vizinho (medido: 4 frames virando 5).
        # Os campos *_f levam o mesmo plano em frames inteiros pro host.
        ins.append({
            "t": pos_f / fps, "t_f": pos_f, "orig": tk["orig"],
            "in": in_f / fps, "out": out_f / fps,
            "in_f": in_f, "out_f": out_f, "dur_f": df, "fps": fps,
            "nome": tk.get("nome") or tk["src"], "src": tk["src"],
            "proxy": tk.get("proxy")})
    return ins


# ------------------------------------------------------------------ surpresa
def surpresa_pick(pool, rng, dur_s, fps, usados=None, playhead_s=0.0):
    """1 take aleatorio da pool no playhead (anti-repeticao com `usados`).

    `dur_s` = duracao alvo (da grade local ou do slider). Retorna
    (insercao, take) ou (None, None)."""
    if not pool:
        return None, None
    usados = set(usados or [])
    livres = [t for t in pool if t["src"] not in usados] or list(pool)
    tk = rng.choice(livres)
    _, _, in_f, out_f = corte_centrado(tk, dur_s, fps)
    fps = float(fps) or 30.0
    t_f = int(round(float(playhead_s) * fps))
    ins = {"t": round(t_f / fps, 3), "orig": tk["orig"],
           "in": round(in_f / fps, 3), "out": round(out_f / fps, 3),
           "nome": tk.get("nome") or tk["src"], "src": tk["src"],
           "proxy": tk.get("proxy")}
    return ins, tk


# ------------------------------------------------------------------ trocar
def clipe_sob_playhead(timeline, playhead_s, track=None):
    """Clipe de video sob o playhead (o da track mais alta, ignorando desabilitados)."""
    ph = float(playhead_s)
    cands = []
    for c in (timeline.get("video") or []):
        if c.get("desabilitado"):
            continue
        if float(c.get("start", 0.0)) <= ph < float(c.get("end", 0.0)):
            if track is None or c.get("track") == track:
                cands.append(c)
    if not cands:
        return None
    cands.sort(key=lambda c: c.get("track", 0), reverse=True)
    return cands[0]


def candidatos_troca(clip, pool, excl_src=None):
    """Takes de outra fonte, ordenados por nota, sem filtrar por duracao.

    A duracao deixou de ser um gate: quem conhece a midia real expande a
    janela e, se necessario, faz a troca parcial no helper do Premiere.
    (`excl_src` = fontes a evitar.)"""
    excl = {norm_src(src) for src in (excl_src or [])}
    atual = norm_src(clip.get("path", ""))
    cands = [t for t in pool
             if norm_src_de(t) != atual and norm_src_de(t) not in excl]
    cands.sort(key=lambda t: t.get("score", 0.0), reverse=True)
    return cands


def escolher_take_troca(clip, pool, ciclo=0, excl_src=None, take_escolhido=None):
    """Escolhe o take doador da troca.

    Se `take_escolhido` (dict com orig/in/out, vindo da aba Takes) chegar, usa
    EXATAMENTE esse take -- troca assertiva com o que o editor escolheu, sem
    ciclar a pool e sem o filtro de fonte-diferente (ele mandou de proposito).
    Senao, cai no padrao: candidatos da pool por nota, ciclados por `ciclo`.

    Retorna (tk, n_candidatos, ciclo_efetivo); (None, 0, 0) quando nao ha take.
    """
    if take_escolhido and take_escolhido.get("orig"):
        tk = {
            "src": take_escolhido.get("src") or norm_src(take_escolhido["orig"]),
            "orig": take_escolhido["orig"],
            "in": float(take_escolhido.get("in", 0.0) or 0.0),
            "out": float(take_escolhido.get("out", 0.0) or 0.0),
            "score": float(take_escolhido.get("score", 0.0) or 0.0),
            "proxy": take_escolhido.get("proxy"),
        }
        return tk, 1, 0
    cands = candidatos_troca(clip, pool, excl_src)
    if not cands:
        return None, 0, 0
    ciclo = int(ciclo or 0) % len(cands)
    return cands[ciclo], len(cands), ciclo


def planejar_dupla_exposicao(alvos, pool, ciclo=0):
    """Escolhe um take doador diferente para cada alvo, com duracao suficiente.

    Enquanto houver alternativas, um mesmo doador nao se repete no lote. Fontes
    que ja sao alvo tambem ficam de fora, evitando uma falsa dupla exposicao.
    """
    alvos = list(alvos or [])
    fontes_alvo = {norm_src(a.get("path", "")) for a in alvos}
    candidatos = [t for t in (pool or []) if norm_src_de(t) not in fontes_alvo]
    candidatos.sort(key=lambda t: t.get("score", 0.0), reverse=True)
    if candidatos:
        giro = int(ciclo or 0) % len(candidatos)
        candidatos = candidatos[giro:] + candidatos[:giro]
    usados = set()
    saida = []
    for indice, alvo in enumerate(alvos):
        dur = max(0.0, float(alvo.get("end", 0.0)) - float(alvo.get("start", 0.0)))
        validos = [t for t in candidatos
                   if _dur(t) >= dur - _EPS and norm_src_de(t) not in usados]
        if not validos:
            validos = [t for t in candidatos if _dur(t) >= dur - _EPS]
        if not validos:
            return []
        take = validos[0]
        usados.add(norm_src_de(take))
        inicio, fim, _, _ = corte_centrado(take, dur, 1000.0)
        saida.append({
            "alvo_index": indice,
            "orig": take["orig"],
            "in": round(inicio, 3),
            "out": round(fim, 3),
            "nome": take.get("nome") or take.get("src") or norm_src(take["orig"]),
            "src": take.get("src") or norm_src(take["orig"]),
            "proxy": take.get("proxy"),
        })
    return saida


# ------------------------------------------------------------------ tapa-buraco
def vao_proximo(timeline, playhead_s, track=None):
    """Vao (buraco) mais proximo do playhead na track de video mais alta.

    Retorna [ini, fim] ou None. Distancia = 0 se o playhead cai dentro do vao."""
    clips = timeline.get("video") or []
    if not clips:
        return None
    if track is None:
        track = max(c.get("track", 0) for c in clips)
    ctrack = sorted((c for c in clips if c.get("track") == track),
                    key=lambda c: c.get("start", 0.0))
    gaps = []
    for a, b in zip(ctrack, ctrack[1:]):
        g0, g1 = float(a.get("end", 0.0)), float(b.get("start", 0.0))
        if g1 - g0 > _EPS:
            gaps.append((g0, g1))
    if not gaps:
        return None
    ph = float(playhead_s)

    def dist(g):
        g0, g1 = g
        if ph < g0:
            return g0 - ph
        if ph > g1:
            return ph - g1
        return 0.0
    gaps.sort(key=dist)
    return list(gaps[0])


# --------------------------------------------- tapa-buraco: modo SELECAO (A2)
# Adendo 10/jul (verbatim do editor): "o preencher o vao precisa entender quais
# clips eu estou selecionando na timeline e interpretar o vao entre elas ...
# SEMPRE respeitando o espaco e a selecao manual na timeline".
_PILHA_ORD = {"ouro": 3, "variacao": 2, "duvida": 1, "selecao": 1, "lixo": 0}


def vaos_da_selecao(sel, eps=1e-3):
    """Vaos entre os clipes SELECIONADOS, par a par na ORDEM DO TEMPO.

    Clipes que se sobrepoem (tracks diferentes) nao geram vao; o vao e o
    espaco/distancia real entre o fim de um selecionado e o inicio do proximo.
    Revisao 11/jul: cada vao carrega a TRACK do vizinho ESQUERDO — vao vazio
    e preenchido NO PROPRIO BURACO, nessa track. Retorna [[g0, g1, track]]."""
    cs = sorted(sel or [], key=lambda c: float(c.get("start", 0.0)))
    out = []
    fim_max = None
    trk = 0
    for c in cs:
        c0, c1 = float(c.get("start", 0.0)), float(c.get("end", 0.0))
        if fim_max is not None and c0 - fim_max > eps:
            out.append([fim_max, c0, trk])
        if fim_max is None or c1 >= fim_max:   # o dono do fim mais tarde manda na track
            fim_max = c1
            trk = int(c.get("track", 0) or 0)
    return out


ERRO_TAPABURACO_SELECAO = (
    "Selecione exatamente dois vídeos na mesma faixa de vídeo, "
    "com um buraco entre eles."
)


def selecao_tapaburaco(timeline, eps=1e-3):
    """Valida o gesto estrito da acao Tapa-buraco, sem procurar outro vao."""
    selecionados = [c for c in ((timeline or {}).get("video") or [])
                    if c.get("selecionado")]
    if len(selecionados) != 2:
        return selecionados, ERRO_TAPABURACO_SELECAO
    selecionados.sort(key=lambda c: float(c.get("start", 0.0)))
    esquerdo, direito = selecionados
    try:
        mesma_track = int(esquerdo.get("track", 0) or 0) == int(
            direito.get("track", 0) or 0)
        tem_buraco = (float(direito.get("start", 0.0))
                      - float(esquerdo.get("end", 0.0))) > eps
    except (TypeError, ValueError):
        mesma_track = tem_buraco = False
    if not mesma_track or not tem_buraco:
        return selecionados, ERRO_TAPABURACO_SELECAO
    return selecionados, None


def ocupantes_no_vao(timeline, g0, g1, eps=1e-3):
    """Quantos clipes de video NAO-selecionados ja ocupam o intervalo.

    E o "ja parece estar preenchido" do editor — o motor so CONTA; quem decide
    preencher por cima e o editor (pergunta no painel, nunca pula em silencio)."""
    n = 0
    for c in (timeline.get("video") or []):
        if c.get("selecionado") or c.get("desabilitado"):
            continue
        if (float(c.get("start", 0.0)) < g1 - eps
                and float(c.get("end", 0.0)) > g0 + eps):
            n += 1
    return n


def tapaburaco_selecao(pool, sel, timeline, fps, camadas=None, n_takes=1):
    """Planeja o preenchimento dos vaos ENTRE os clipes selecionados.

    Revisao 11/jul: cada vao e dividido em n_takes pedacos (ou "auto" — o
    motor decide pelo tamanho do vao e pela grade); BORDAS fixas, cortes
    INTERNOS na batida da grade (sem grade, divisao igual); vao vazio entra
    NO PROPRIO BURACO (track do vao). Melhor take da pool sem repetir fonte
    (nem a dos vizinhos selecionados); corte centrado. Funcao PURA.
    Retorna (insercoes, vaos_info):
      insercoes = [{t, orig, in, out, nome, track, vao, parcial}]
      vaos_info = [{t0, t1, dur, track, n, batida, ocupados}]."""
    vaos = vaos_da_selecao(sel)
    viz = {norm_src(c.get("path", "")) for c in (sel or [])}
    usados = set()
    insercoes, vinfo = [], []
    for vidx, (g0, g1, trk) in enumerate(vaos):
        dur = g1 - g0
        cam = autofill._camada_local(camadas or [], g0)
        n = autofill._n_auto(dur, cam) if n_takes == "auto" else max(1, int(n_takes or 1))
        frentes = autofill._cortes_do_vao(cam, g0, g1, n)
        colocados = 0
        for k in range(len(frentes) - 1):
            a, b = frentes[k], frentes[k + 1]
            seg = b - a
            cands = []
            for t in pool or []:
                src = norm_src_de(t)
                if src in usados or src in viz:
                    continue
                cabe = 1 if _dur(t) >= seg - _EPS else 0
                cands.append((cabe, _PILHA_ORD.get(t.get("pilha") or "duvida", 1),
                              float(t.get("score", 0.0) or 0.0), _dur(t), t))
            if not cands:
                break
            cands.sort(key=lambda x: (x[0], x[1], x[2], x[3]), reverse=True)
            take = cands[0][4]
            d = min(seg, _dur(take))
            in_s, out_s, _, _ = corte_centrado(take, d, fps)
            insercoes.append({
                "t": round(a, 3), "orig": take["orig"],
                "in": round(in_s, 3), "out": round(out_s, 3),
                "nome": take.get("src") or take.get("nome"),
                "proxy": take.get("proxy"),
                "track": trk, "vao": vidx,
                # take mais curto que o pedaco: preenche o que da e AVISA
                "parcial": round(d, 3) if d < seg - 0.05 else None})
            usados.add(norm_src_de(take))
            colocados += 1
        vinfo.append({"t0": round(g0, 3), "t1": round(g1, 3),
                      "dur": round(dur, 3), "track": trk, "n": colocados,
                      "batida": (cam.get("bpm") if (cam and colocados > 1) else None),
                      "ocupados": ocupantes_no_vao(timeline, g0, g1)})
    return insercoes, vinfo


# ------------------------------------------------------------------ mini-diretor
def minidiretor_plan(pool, camada, playhead_s, fps, n_compassos, estilo, rng):
    """Monta `n_compassos` a partir do playhead com a pool (grade local).

    Reusa o motor do Diretor (planejar_slots + atribuir_takes). Retorna
    insercoes [{t,orig,in,out,nome,src}] pra ir em track ACIMA do playhead."""
    if not pool or not camada or not camada.get("bpm"):
        return []
    import copy
    perfil = copy.deepcopy(montador.PERFIL_PADRAO)
    mult = perfil["estilo_mult"].get(estilo, 1.0)
    perfil["estilo_mult"] = {estilo: mult}
    bd = montador.beat_dur(camada["bpm"])
    t0 = float(playhead_s)
    t1 = t0 + max(1, int(n_compassos)) * 4.0 * bd
    cam = dict(camada)
    slots = montador.planejar_slots(t0, t1, cam, perfil, rng, estilo=estilo)
    ordem = sorted(pool, key=lambda t: t.get("score", 0.0), reverse=True)
    fps = float(fps) or 30.0
    t_ref = float(cam.get("primeiraBatida", 0.0) or 0.0)
    clips, _ = montador.atribuir_takes(slots, ordem, perfil, rng, fps, t_ref=t_ref,
                                       cursor_frame=int(round(t0 * fps)))
    proxies = {norm_src_de(t): t.get("proxy") for t in pool if t.get("proxy")}
    ins = []
    for c in clips:
        ins.append({
            "t": round(c["start_f"] / fps, 3), "orig": c["orig"],
            "in": round(c["in_f"] / fps, 3), "out": round(c["out_f"] / fps, 3),
            "nome": c.get("nome") or c["src"], "src": c["src"],
            "proxy": proxies.get(norm_src(c["orig"]))})
    return ins


# =========================================================================
#  CLI
# =========================================================================
def _carregar_job(args):
    if args.job:
        with open(args.job, encoding="utf-8") as f:
            return json.load(f)
    data = sys.stdin.read()
    return json.loads(data) if data.strip() else {}


def _manifest_do_job(job):
    mp = job.get("manifest")
    if mp and os.path.exists(mp):
        with open(mp, encoding="utf-8") as f:
            return json.load(f)
    return None


def _rng(job):
    return random.Random(job.get("seed"))


def _dur_total(ins, fps):
    return round(sum(i["out"] - i["in"] for i in ins), 3)


def _saida(obj):
    print("RESUMO " + json.dumps(obj, ensure_ascii=False), flush=True)
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(description="Ferramentas da aba LIVRE do DECUPA.VIDEO.")
    ap.add_argument("--acao", required=True,
                    choices=("burst", "surpresa", "trocar", "exposicao", "tapaburaco",
                             "vao", "minidiretor"))
    ap.add_argument("--job", default="", help="caminho do job.json (ou stdin)")
    args = ap.parse_args(argv)

    print("PROGRESS 1/2 lendo job", flush=True)
    job = _carregar_job(args)
    fps = float(job.get("fps") or 30.0)
    ph = float(job.get("playhead") or 0.0)
    manifest = _manifest_do_job(job)
    rng = _rng(job)

    print("PROGRESS 2/2 calculando " + args.acao, flush=True)

    if args.acao == "burst":
        pool = pool_de_job(job, manifest)
        if not pool:
            print("AVISO pool vazia (decupe ou selecione clipes primeiro)", flush=True)
            return _saida({"insercoes": [], "n": 0})
        ins = burst_plan(pool, ph, fps, job.get("dur_frames", 4),
                         job.get("n_takes", 12), rng, job.get("inicio_s"),
                         job.get("hits"))
        return _saida({"insercoes": ins, "n": len(ins),
                       "dur_total_s": _dur_total(ins, fps)})

    if args.acao == "surpresa":
        pool = pool_de_job(job, manifest)
        if not pool:
            print("AVISO pool vazia", flush=True)
            return _saida({"insercoes": [], "n": 0})
        ins, tk = surpresa_pick(pool, rng, float(job.get("dur_s") or 1.0), fps,
                                job.get("usados"), ph)
        return _saida({"insercoes": [ins] if ins else [], "n": 1 if ins else 0,
                       "take": (tk["src"] if tk else None)})

    if args.acao == "trocar":
        tl = job.get("timeline") or {}
        clip = clipe_sob_playhead(tl, ph, job.get("track"))
        if not clip:
            print("AVISO nenhum clipe sob o playhead", flush=True)
            return _saida({"substituir": None, "motivo": "sem_clipe"})
        pool = pool_de_job(job, manifest)
        escolhido = job.get("take_escolhido")
        tk, n_cands, ciclo = escolher_take_troca(
            clip, pool, job.get("ciclo", 0), job.get("excl_src"), escolhido)
        if not tk:
            return _saida({"substituir": None, "motivo": "sem_candidato",
                           "atual": norm_src(clip.get("path", "")),
                           "dur": round(float(clip.get("end", 0)) - float(clip.get("start", 0)), 3)})
        dur = float(clip.get("end", 0.0)) - float(clip.get("start", 0.0))
        in_s, out_s, _, _ = corte_centrado(tk, dur, fps)
        return _saida({"substituir": {
            "track": clip.get("track"), "nodeId": clip.get("nodeId"),
            "start": round(float(clip.get("start", 0.0)), 3), "dur": round(dur, 3),
            "orig": tk["orig"], "in": round(in_s, 3), "out": round(out_s, 3),
            "nome": tk["src"], "proxy": tk.get("proxy")},
            "atual": norm_src(clip.get("path", "")), "candidato": tk["src"],
                       "n_candidatos": n_cands, "ciclo": ciclo,
                       "escolhido": bool(escolhido and escolhido.get("orig"))})

    if args.acao == "exposicao":
        pool = pool_de_job(job, manifest)
        doadores = planejar_dupla_exposicao(job.get("targets") or job.get("alvos") or [],
                                             pool, job.get("ciclo", 0))
        motivo = "" if doadores else "sem_outro_take"
        return _saida({"doadores": doadores, "n": len(doadores), "motivo": motivo})

    if args.acao == "vao":
        tl = job.get("timeline") or {}
        vao = vao_proximo(tl, ph, job.get("track"))
        return _saida({"regiao": vao})

    if args.acao == "tapaburaco":
        tl = job.get("timeline") or {}
        # R10 (22/jul): o gesto e o contrato. Somente dois videos selecionados,
        # na mesma track e com um buraco real entre eles podem definir o alvo.
        # Nunca cair em regiao/playhead/sequencia inteira nesta acao.
        sel, erro_sel = selecao_tapaburaco(tl)
        if erro_sel:
            print("AVISO " + erro_sel, flush=True)
            return _saida({"erro": erro_sel, "insercoes": [], "n": 0,
                           "modo": "selecao", "vaos": [], "ocupados": 0,
                           "n_sel": len(sel)})
        n_takes = job.get("n_takes", 1)
        if n_takes != "auto":
            try:
                n_takes = max(1, int(n_takes))
            except (TypeError, ValueError):
                n_takes = 1
        pool_sel = pool_de_job(job, manifest)
        vaos_info = vaos_da_selecao(sel)
        if not pool_sel:
            print("AVISO pool vazia", flush=True)
            vinfo = [{"t0": round(v[0], 3), "t1": round(v[1], 3),
                      "dur": round(v[1] - v[0], 3), "track": v[2],
                      "ocupados": ocupantes_no_vao(tl, v[0], v[1])}
                     for v in vaos_info]
            return _saida({"insercoes": [], "n": 0, "modo": "selecao",
                           "vaos": vinfo,
                           "ocupados": sum(v["ocupados"] for v in vinfo),
                           "n_sel": len(sel)})
        ins, vinfo = tapaburaco_selecao(pool_sel, sel, tl, fps,
                                        job.get("camadas") or [], n_takes)
        return _saida({"insercoes": ins, "n": len(ins), "modo": "selecao",
                       "vaos": vinfo, "n_sel": len(sel),
                       "ocupados": sum(v["ocupados"] for v in vinfo)})

    if args.acao == "minidiretor":
        pool = pool_de_job(job, manifest)
        camada = job.get("camada")
        if not pool:
            print("AVISO pool vazia", flush=True)
            return _saida({"insercoes": [], "n": 0})
        if not camada or not camada.get("bpm"):
            print("AVISO sem grade local (crie uma camada com BPM)", flush=True)
            return _saida({"insercoes": [], "n": 0, "motivo": "sem_grade"})
        ins = minidiretor_plan(pool, camada, ph, fps, job.get("compassos", 4),
                               job.get("estilo", "padrao"), rng)
        return _saida({"insercoes": ins, "n": len(ins),
                       "dur_total_s": _dur_total(ins, fps)})

    return 1


if __name__ == "__main__":
    sys.exit(main())
