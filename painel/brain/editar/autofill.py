# -*- coding: utf-8 -*-
"""Autofill de buracos da timeline (aba Editar do DECUPA.VIDEO).

Preenche os vaos (buracos) da track de video MAIS ALTA dentro de uma regiao
com o MELHOR take ainda NAO usado, de grupo/tema compativel com os vizinhos do
buraco, cortado na grade da camada local e centrado no meio do take. Nada e
apagado nem sobrescrito: a saida e so uma lista de insercoes.

Metodo (regras do editor, verbatim do desenho aprovado):
  - vizinhos do buraco -> mapeia pro manifest movimento por PATH + overlap de
    in/out (pega o take de origem de cada vizinho pra saber grupo/local/pilha);
  - candidatos = takes NAO usados na timeline; pilha ouro > variacao (duvida e
    lixo fora); grupo/tema compativel = MESMO grupo OU MESMA tag local; se o
    vizinho nao tem grupo, vale qualquer OURO;
  - melhor score; anti-repeticao de fonte (nao repete src de vizinho nem de
    insercao ja escolhida);
  - duracao cortada pra caber SNAPADA na grade da camada local
    (vibe_projeto.camadas: bpm/primeiraBatida/passo);
  - corte centrado no MEIO do take (source_mid, porte da referência/protótipo).

Uso: py -3.12 brain\\editar\\autofill.py <vibe_projeto.json> <timeline.json>
     [--regiao in,out]
Saida: <pasta do projeto>\\insercoes.json =
  [{"t": 33.1, "orig": "F:/...MOV", "in": 5.2, "out": 8.1, "nome": "..."}]
stdout: linhas PROGRESS k/n etapa, AVISO ..., e no fim RESUMO {json}.
"""
import argparse
import json
import math
import os
import sys

# o painel roda este arquivo como script (sys.path[0] = brain/editar), então a
# raiz precisa entrar na mão pro `from brain import ...` resolver — mesmo guarda
# que o diretor.py e o reorganizar.py já usam
_RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if _RAIZ not in sys.path:
    sys.path.insert(0, _RAIZ)

from brain import formatos as FMT  # noqa: E402

# prioridade de pilha; duvida/lixo ficam de fora (nem entram no dict)
_PILHA = {"ouro": 2, "variacao": 1}
_EPS = 1e-3


# ------------------------------------------------------------------ utilidades
def _norm(p):
    """basename sem extensao, barras normalizadas -> casa com o 'src' do manifest."""
    b = os.path.basename(str(p or "").replace("\\", "/"))
    return os.path.splitext(b)[0]


def _take_src(t):
    return t.get("src") or _norm(t.get("path", ""))


def _overlap(a0, a1, b0, b1):
    return max(0.0, min(a1, b1) - max(a0, b0))


def _mapa_src_path(manifest):
    """src -> caminho completo. Usa 'resolucoes' (chaves = paths) e cai pro
    'originais_dir' + a extensao REAL achada no disco quando o take nao aparece
    nas resolucoes (antes chutava .MOV e deixava material .MP4 offline)."""
    mapa = {}
    for full in (manifest.get("resolucoes") or {}):
        mapa.setdefault(_norm(full), str(full).replace("\\", "/"))
    for k, v in (manifest.get("originais") or {}).items():
        mapa.setdefault(k, str(v).replace("\\", "/"))
    od = str(manifest.get("originais_dir") or "").replace("\\", "/")
    return mapa, od


def _full_path(src, mapa, od):
    if src in mapa:
        return mapa[src]
    if od:
        # extensão REAL do disco (mov/mp4/mxf/...), não mais ".MOV" chutado
        return od.rstrip("/") + "/" + FMT.nome_original(od, src)
    return src


# ------------------------------------------------------- casamento com manifest
def _mapear(clip, manifest):
    """Take de origem de um clipe da timeline: mesmo src + maior overlap de
    in/out. Se nao achar, devolve um pseudo-vizinho so com o src (sem grupo)."""
    src = _norm(clip.get("path", ""))
    ci = clip.get("inPoint", 0.0) or 0.0
    cdur = (clip.get("end", 0.0) or 0.0) - (clip.get("start", 0.0) or 0.0)
    melhor, mov = None, 0.0
    for t in (manifest.get("takes") or []):
        if _take_src(t) != src:
            continue
        ov = _overlap(t.get("in", 0.0), t.get("out", 0.0), ci, ci + cdur)
        if ov > mov:
            mov, melhor = ov, t
    if melhor:
        return melhor
    return {"src": src, "grupo": None, "local": None, "pilha": None}


def _takes_usados(manifest, timeline):
    """indices dos takes que JA estao na timeline (qualquer track): mesmo src e
    overlap de source-range com algum clipe."""
    usados = set()
    clips = timeline.get("video") or []
    for i, t in enumerate(manifest.get("takes") or []):
        src = _take_src(t)
        ti, to = t.get("in", 0.0), t.get("out", 0.0)
        for c in clips:
            if _norm(c.get("path", "")) != src:
                continue
            ci = c.get("inPoint", 0.0) or 0.0
            cdur = (c.get("end", 0.0) or 0.0) - (c.get("start", 0.0) or 0.0)
            if _overlap(ti, to, ci, ci + cdur) > _EPS:
                usados.add(i)
                break
    return usados


# --------------------------------------------------------------- buracos/track
def _track_mais_alta(clips, r0, r1):
    """maior indice de track de video com clipe dentro da regiao."""
    tracks = [c.get("track", 0) for c in clips
              if _overlap(c.get("start", 0.0), c.get("end", 0.0), r0, r1) > _EPS]
    return max(tracks) if tracks else None


def _buracos(clips_track, r0, r1):
    """vaos [ini, fim] onde NAO ha clipe, dentro de [r0, r1]. Inclui gap inicial
    (r0->1o clipe) e final (ultimo->r1)."""
    segs = sorted(
        (max(c.get("start", 0.0), r0), min(c.get("end", 0.0), r1))
        for c in clips_track
        if _overlap(c.get("start", 0.0), c.get("end", 0.0), r0, r1) > _EPS)
    holes, cur = [], r0
    for s, e in segs:
        if s - cur > _EPS:
            holes.append((cur, s))
        cur = max(cur, e)
    if r1 - cur > _EPS:
        holes.append((cur, r1))
    return holes


def _vizinhos(clips_track, h0, h1):
    """clipe imediatamente a esquerda (termina em h0) e a direita (comeca em h1)."""
    esq = dir_ = None
    for c in clips_track:
        if c.get("end", 0.0) <= h0 + _EPS:
            if esq is None or c.get("end", 0.0) > esq.get("end", 0.0):
                esq = c
        if c.get("start", 0.0) >= h1 - _EPS:
            if dir_ is None or c.get("start", 0.0) < dir_.get("start", 0.0):
                dir_ = c
    return esq, dir_


# ----------------------------------------------------------------- grade local
def _camada_local(camadas, t):
    """camada dona do instante t: a de maior primeiraBatida <= t (posicao manda)."""
    cs = sorted((c for c in (camadas or []) if c.get("bpm")),
                key=lambda c: c.get("primeiraBatida", 0.0))
    if not cs:
        return None
    ativa = cs[0]
    for c in cs:
        if c.get("primeiraBatida", 0.0) <= t + 1e-6:
            ativa = c
        else:
            break
    return ativa


def _n_auto(dur, camada):
    """quantos takes cabem no vao (o "auto" do editor, revisao 11/jul):
    com grade, ~1 take por compasso (4 batidas); sem grade, 1 a cada 2,5 s.
    Sempre entre 1 e 4."""
    try:
        dur = float(dur)
    except (TypeError, ValueError):
        return 1
    if camada and camada.get("bpm"):
        comp = (60.0 / float(camada["bpm"])) * (camada.get("passo", 1) or 1) * 4.0
        n = round(dur / comp) if comp > 0 else 1
    else:
        n = round(dur / 2.5)
    return max(1, min(4, int(n)))


def _cortes_do_vao(camada, h0, h1, n):
    """fronteiras do vao dividido em ~n pedacos (revisao 11/jul):
    - BORDAS h0/h1 FIXAS (os clipes existentes mandam);
    - cortes INTERNOS na batida mais proxima DENTRO do vao (com grade);
      sem grade, divisao igual;
    - pedaco minimo ~0,12 s (2 ideais na mesma batida viram 1 corte).
    Retorna [h0, c1, ..., h1]."""
    n = max(1, int(n))
    dur = h1 - h0
    if n == 1 or dur <= _EPS:
        return [h0, h1]
    ideais = [h0 + dur * k / n for k in range(1, n)]
    pontos = []
    if camada and camada.get("bpm"):
        step = (60.0 / float(camada["bpm"])) * (camada.get("passo", 1) or 1)
        first = camada.get("primeiraBatida", 0.0) or 0.0
        for x in ideais:
            b = first + round((x - first) / step) * step
            if b <= h0 + _EPS or b >= h1 - _EPS:   # batida na borda/fora: fica no ideal
                b = x
            pontos.append(b)
    else:
        pontos = ideais
    out = [h0]
    for p in sorted(pontos):
        if p - out[-1] > 0.12:
            out.append(p)
    if h1 - out[-1] > 0.12:
        out.append(h1)
    else:
        out[-1] = h1
    return out


def _snap_dur(camada, h0, h1):
    """encolhe o buraco pras bordas da grade (inicio pra cima, fim pra baixo) pra
    o corte cair na batida. Sem camada ou buraco menor que 1 passo -> usa o vao."""
    if not camada:
        return h0, h1
    step = (60.0 / camada["bpm"]) * (camada.get("passo", 1) or 1)
    first = camada.get("primeiraBatida", 0.0) or 0.0
    ini = first + math.ceil((h0 - first) / step - 1e-6) * step
    fim = first + math.floor((h1 - first) / step + 1e-6) * step
    if fim - ini > _EPS and ini >= h0 - 1e-6 and fim <= h1 + 1e-6:
        return ini, fim
    # fallback: arredonda pro mais proximo, preso dentro do buraco
    a = min(max(first + round((h0 - first) / step) * step, h0), h1)
    b = min(max(first + round((h1 - first) / step) * step, h0), h1)
    if b - a > _EPS:
        return a, b
    return h0, h1


def _cortar_centrado(take, dur):
    """source in/out centrados no meio do take. Se dur >= take, usa o take todo."""
    ti, to = take.get("in", 0.0), take.get("out", 0.0)
    if dur >= (to - ti) - 1e-6:
        return ti, to
    mid = (ti + to) / 2.0
    return mid - dur / 2.0, mid + dur / 2.0


# ------------------------------------------------------------------ escolha
def _escolher(manifest, viz_takes, usados, excl_src):
    """melhor take compativel com os vizinhos. Ranking:
       (mesmo grupo, prioridade de pilha, score) — tudo desc."""
    compat_grupos = {v.get("grupo") for v in viz_takes if v.get("grupo") is not None}
    compat_locais = {v.get("local") for v in viz_takes if v.get("local")}
    # vizinho sem grupo (ou nenhum vizinho com grupo) -> qualquer OURO serve
    algum_sem_grupo = (not compat_grupos) or any(
        v.get("grupo") is None for v in viz_takes)

    cands = []
    for i, t in enumerate(manifest.get("takes") or []):
        if i in usados:
            continue
        pil = t.get("pilha")
        if pil not in _PILHA:                       # duvida/lixo fora
            continue
        src = _take_src(t)
        if src in excl_src:                         # anti-repeticao de fonte
            continue
        g_ok = t.get("grupo") is not None and t.get("grupo") in compat_grupos
        l_ok = bool(t.get("local")) and t.get("local") in compat_locais
        ouro_ok = algum_sem_grupo and pil == "ouro"
        if not (g_ok or l_ok or ouro_ok):
            continue
        cands.append((1 if g_ok else 0, _PILHA[pil], t.get("score", 0.0), i, t))
    if not cands:
        return None
    cands.sort(key=lambda x: (x[0], x[1], x[2]), reverse=True)
    return cands[0]


# --------------------------------------------------------------- motor puro
def planejar_insercoes(manifest, timeline, camadas, regiao=None,
                       n_takes=1, com_info=False):
    """Retorna a lista de insercoes (dicts do contrato). Funcao PURA (dicts),
    testavel sem IO.

    Revisao 11/jul: cada insercao carrega a TRACK do vao (o preenchimento
    entra NO PROPRIO BURACO, na mesma track — nunca joga o take pra cima);
    n_takes (int ou "auto") divide cada vao com os cortes internos na batida
    da grade (bordas fixas). com_info=True devolve (insercoes, vaos_info)."""
    clips = list(timeline.get("video") or [])
    seq = timeline.get("seq") or {}
    # fix(revisao) B1: re-valida a regiao recebida com o MESMO criterio do
    # normalizarRegiao do painel (in>=0, out>in, valores finitos, teto 1e6).
    # Regiao invalida (sentinela positiva absurda, NaN, out<=in) NAO e mais
    # aceita crua: cai no fallback do span, igual a rota sem regiao — a
    # blindagem vale por qualquer porta de entrada (CLI --regiao, Diretor).
    r0 = r1 = None
    if regiao:
        try:
            r0, r1 = float(regiao[0]), float(regiao[1])
        except (TypeError, ValueError, IndexError):
            r0 = r1 = None
        if r0 is not None and not (
                math.isfinite(r0) and math.isfinite(r1)
                and 0.0 <= r0 < r1 <= 1e6):
            r0 = r1 = None
    if r0 is None:
        r0 = float(seq.get("in_s", 0.0) or 0.0)
        r1 = float(seq.get("out_s", 0.0) or 0.0)
        if r1 <= r0:                                # sequencia sem in/out -> span
            if not clips:
                return []
            r0 = min(c.get("start", 0.0) for c in clips)
            r1 = max(c.get("end", 0.0) for c in clips)

    top = _track_mais_alta(clips, r0, r1)
    if top is None:
        return []
    ctrack = [c for c in clips if c.get("track", 0) == top]
    holes = _buracos(ctrack, r0, r1)

    usados = _takes_usados(manifest, timeline)
    mapa, od = _mapa_src_path(manifest)

    insercoes, usados_ins, vaos_info = [], set(), []
    for h0, h1 in holes:
        esq, dir_ = _vizinhos(ctrack, h0, h1)
        viz_takes, excl = [], set(usados_ins)
        for nb in (esq, dir_):
            if nb:
                viz_takes.append(_mapear(nb, manifest))
                excl.add(_norm(nb.get("path", "")))
        if not viz_takes:                            # buraco sem vizinho: pula
            continue
        cam = _camada_local(camadas, h0)
        # revisao 11/jul: BORDAS DO VAO FIXAS (os clipes existentes mandam);
        # so os cortes INTERNOS procuram a batida da grade.
        n = _n_auto(h1 - h0, cam) if n_takes == "auto" else max(1, int(n_takes or 1))
        frentes = _cortes_do_vao(cam, h0, h1, n)
        colocados = 0
        excl_vao = set(excl)
        for k in range(len(frentes) - 1):
            a, b = frentes[k], frentes[k + 1]
            best = _escolher(manifest, viz_takes, usados, excl_vao)
            if not best:
                break
            _, _, _, idx, take = best
            si, so = _cortar_centrado(take, b - a)
            src = _take_src(take)
            insercoes.append({
                "t": round(a, 3),
                "orig": _full_path(src, mapa, od),
                "in": round(si, 3),
                "out": round(so, 3),
                "nome": src,
                "track": top})
            usados.add(idx)
            usados_ins.add(src)
            excl_vao.add(src)
            colocados += 1
        if colocados:
            vaos_info.append({
                "t0": round(h0, 3), "t1": round(h1, 3),
                "dur": round(h1 - h0, 3), "n": colocados,
                "batida": (cam.get("bpm") if (cam and colocados > 1) else None),
                "track": top})
    if com_info:
        return insercoes, vaos_info
    return insercoes


# ------------------------------------------------------------------------ CLI
def _carregar(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _resolver(base_dir, p):
    if not p:
        return None
    return p if os.path.isabs(p) else os.path.normpath(os.path.join(base_dir, p))


def main(argv=None):
    ap = argparse.ArgumentParser(description="Autofill de buracos da timeline.")
    ap.add_argument("vibe")
    ap.add_argument("timeline")
    ap.add_argument("--regiao", default="", help="in,out em segundos")
    args = ap.parse_args(argv)

    print("PROGRESS 1/3 lendo memoria e timeline", flush=True)
    vibe = _carregar(args.vibe)
    timeline = _carregar(args.timeline)
    base = os.path.dirname(os.path.abspath(args.vibe))
    saida = os.path.join(base, "insercoes.json")

    mov = _resolver(base, (vibe.get("decupagens") or {}).get("movimento"))
    if not mov or not os.path.exists(mov):
        print("AVISO manifest de movimento ausente — nada a preencher", flush=True)
        with open(saida, "w", encoding="utf-8") as f:
            json.dump([], f, ensure_ascii=False, indent=1)
        print("RESUMO " + json.dumps(
            {"insercoes": saida, "n_buracos": 0, "n_inseridos": 0}), flush=True)
        return 0

    manifest = _carregar(mov)
    regiao = None
    if args.regiao:
        partes = args.regiao.replace(";", ",").split(",")
        if len(partes) == 2:
            regiao = (float(partes[0]), float(partes[1]))

    print("PROGRESS 2/3 procurando buracos e candidatos", flush=True)
    insercoes = planejar_insercoes(
        manifest, timeline, vibe.get("camadas") or [], regiao)

    print("PROGRESS 3/3 gravando insercoes", flush=True)
    with open(saida, "w", encoding="utf-8") as f:
        json.dump(insercoes, f, ensure_ascii=False, indent=1)
    print("RESUMO " + json.dumps(
        {"insercoes": saida, "n_inseridos": len(insercoes)}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
