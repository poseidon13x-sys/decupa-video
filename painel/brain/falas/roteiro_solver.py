# -*- coding: utf-8 -*-
"""Solver da narrativa (fala 2.0, F3) — escolhe e ordena os candidatos no alvo.

Código puro, sem IA, sem OR-Tools, sem numpy: busca em FEIXE determinística.

`partes_do_diretor(contexto_diretor, alvo_s)` -> partes do Diretor
    [{id:"p<n>", rotulo:<nome>, papel:<nome em minúsculas>, alvo_s}], com
    alvo da parte = alvo × peso_pct / Σpesos (pesos que não somam 100 são
    normalizados; nenhum peso válido = partes iguais).

`partes_padrao(alvo_s)` -> abertura 20 % · meio 60 % · fecho 20 % (quando não
    há partes da IA nem do Diretor).

`resolver(candidatos, partes, alvo_s, tolerancia_s, notas_ia={}, dados_juiz={},
          emendas={}, obrigatorios=[], seed=0, largura=400, max_por_parte=3,
          top_por_parte=10)` -> solução (ver `_solucao`).

Entradas:
- `candidatos` = saída de `roteiro_candidatos.gerar` (usa cid, trecho_id,
  dur_s, score_h, flags, grupos_variante/grupo_variante, src/fonte_id,
  in_s/out_s, pessoa_id, ordem_livro, precisa_de?).
- `partes` = [{id, rotulo, alvo_s}] na ordem da narrativa.
- `notas_ia`: {parte_id: {cid|trecho_id: nota}} (candidatos por beat) ou
  {cid|trecho_id: nota} (nota global). Nota 0–10 (acima de 10 = 0–100) ou
  dict {nota, precisa_de?}. Parte COM notas só aceita os candidatos notados
  nela (mais os obrigatórios); parte sem notas aceita todos, com nota_ia =
  score_h/100.
- `dados_juiz`: {cid|trecho_id: número 0–1 | {forca, serve_ao_beat,
  autossuficiente}} ou lista [{trecho_id|cid, …}] (formato da proposta e do
  narrativa_ia). juiz = média dos presentes entre forca/4 (score 0–4 do Jev;
  valor ≤ 1 é tido como já normalizado), serve_ao_beat e autossuficiente
  (probabilidade 0–1 do noul; bool vale True=1/False=0); None é ignorado.
  Sem dado = 0,5.
- `emendas`: {"F1>F2": x} | {(de, para): x} | {de: {para: x}} | [{de, para,
  faz_sentido}] com faz_sentido 0–1 entre cids (ou trecho_ids) vizinhos.
  Soma μ·(x − 0,5) por par vizinho conhecido; < 0,35 vira aviso.
- `obrigatorios`: trecho_ids (ou cids) que TÊM de entrar.

Valor de um bloco = 0,6·nota_ia + 0,3·score_h/100 + 0,1·juiz (+ ruído
determinístico ≤ 0,001 quando seed ≠ 0, só para desempate). Valor da
solução = Σ valor·dur/alvo (média ponderada pelo tempo) + emendas −
λ·|duração − alvo|/alvo − λ_parte·Σ|dur_parte − alvo_parte|/alvo.

Restrições DURAS: no máximo 1 candidato por trecho_id e por grupo de
variante (qualquer um de `grupos_variante`); sem sobreposição de tempo na
mesma fonte; candidato `incompleta` nunca; clipe ≥ 0,8 s; o 1º bloco não
abre com conectivo, anáfora nem resposta solta; o dependente (`precisa_de`
explícito ou flag `requer_antecedente`) só entra depois do seu antecedente
(explícito: o próprio; flag: um bloco anterior da MESMA pessoa); blocos na
ordem das partes (dentro da parte, na ordem do livro); obrigatórios entram
(o feixe favorece quem os tem; o que não couber sai em
`faltaram_obrigatorios`).

Sem solução dentro de alvo ± tolerância: a solução principal é a mais perto
do alvo, marcada `fora_da_tolerancia` («abaixo»|«acima»), e `alternativas`
traz a melhor abaixo E a melhor acima (quando existem).
`batidas_s` do Diretor NÃO são usadas nesta rodada (pendência registrada).
"""
from __future__ import annotations

import heapq
import math

from brain.falas import ids as _ids

LARGURA = 400
MAX_POR_PARTE = 3
TOP_POR_PARTE = 10
PESO_NOTA = 0.6
PESO_HEUR = 0.3
PESO_JUIZ = 0.1
LAMBDA = 2.0               # peso do desvio total (fração do alvo)
LAMBDA_PARTE = 0.3         # peso do desvio de cada parte
MU_EMENDA = 0.05
EMENDA_FRACA = 0.35
BONUS_OBRIG = 10.0         # só no ranqueamento do feixe
MIN_CLIPE_S = 0.8
JUIZ_PADRAO = 0.5
PARTES_PADRAO = (("abertura", "Abertura", 20.0), ("meio", "Meio", 60.0), ("fecho", "Fecho", 20.0))
FLAGS_ABERTURA = ("inicia_conectivo", "requer_antecedente", "depende_da_pergunta")


def _num(v, padrao=0.0):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return padrao
    return f if math.isfinite(f) else padrao


# ------------------------------------------------------------------ partes
def partes_do_diretor(contexto_diretor, alvo_s):
    """Blocos do Diretor -> partes da proposta (ver docstring do módulo)."""
    ctx = contexto_diretor if isinstance(contexto_diretor, dict) else {}
    blocos = [b for b in (ctx.get("blocos") or []) if isinstance(b, dict)]
    if not blocos:
        return []
    alvo = max(0.0, _num(alvo_s))
    pesos = [max(0.0, _num(b.get("peso_pct"))) for b in blocos]
    soma = sum(pesos)
    if soma <= 0:
        pesos = [1.0] * len(blocos)
        soma = float(len(blocos))
    out = []
    for n, (b, p) in enumerate(zip(blocos, pesos)):
        nome = str(b.get("nome") or "").strip() or ("Parte %d" % (n + 1))
        out.append({"id": "p%d" % (n + 1), "rotulo": nome, "papel": nome.lower(),
                    "alvo_s": round(alvo * p / soma, 3), "peso_pct": round(100.0 * p / soma, 3)})
    return out


def partes_padrao(alvo_s):
    alvo = max(0.0, _num(alvo_s))
    return [{"id": pid, "rotulo": rot, "papel": pid, "alvo_s": round(alvo * pct / 100.0, 3)}
            for pid, rot, pct in PARTES_PADRAO]


def papel_da_parte(parte):
    return str((parte or {}).get("papel") or (parte or {}).get("rotulo") or (parte or {}).get("id") or "").lower()


# ------------------------------------------------------------ leitura das notas
def _nota_normal(v):
    if isinstance(v, dict):
        v = v.get("nota", v.get("score"))
    f = _num(v, None)
    if f is None:
        return None
    f = f / 100.0 if f > 10.0 else f / 10.0      # 0–10 (acima de 10: 0–100)
    return min(1.0, max(0.0, f))


def _precisa_de(v):
    if isinstance(v, dict):
        p = v.get("precisa_de")
        if isinstance(p, (list, tuple)):
            return [str(x) for x in p if x]
        return [str(p)] if p else []
    return []


def _chaves(c):
    return (c.get("cid") or "", c.get("trecho_id") or "")


def _buscar(mapa, c):
    for k in _chaves(c):
        if k and k in mapa:
            return mapa[k]
    return None


def _notas_por_parte(notas_ia, partes):
    """-> ({parte_id: {chave: valor}}, {chave: valor} global)."""
    notas = notas_ia if isinstance(notas_ia, dict) else {}
    ids = set(str(p.get("id")) for p in partes)
    por_parte, glob = {}, {}
    for k, v in notas.items():
        if str(k) in ids and isinstance(v, dict) and not ("nota" in v or "score" in v):
            por_parte[str(k)] = v
        else:
            glob[str(k)] = v
    return por_parte, glob


def _juiz_mapa(dados_juiz):
    if isinstance(dados_juiz, list):
        out = {}
        for d in dados_juiz:
            if isinstance(d, dict):
                for k in (d.get("cid"), d.get("trecho_id"), d.get("trechoId")):
                    if k:
                        out[str(k)] = d
        return out
    return dict((str(k), v) for k, v in (dados_juiz or {}).items()) if isinstance(dados_juiz, dict) else {}


def _fracao(x):
    """bool -> 1/0; número -> recortado em 0–1; resto -> None."""
    if isinstance(x, bool):
        return 1.0 if x else 0.0
    f = _num(x, None)
    return None if f is None else min(1.0, max(0.0, f))


def _juiz_valor(v):
    """Nota do juiz 0–1 (ver `dados_juiz` na docstring do módulo)."""
    if v is None:
        return JUIZ_PADRAO
    if not isinstance(v, dict):
        f = _num(v, None)
        return JUIZ_PADRAO if f is None else min(1.0, max(0.0, f if f <= 1.0 else f / 10.0))
    partes = []
    f = None if isinstance(v.get("forca"), bool) else _num(v.get("forca"), None)
    if f is not None:
        partes.append(min(1.0, max(0.0, f / 4.0 if f > 1.0 else f)))   # 0–4 do Jev
    for chave in ("serve_ao_beat", "autossuficiente"):
        x = _fracao(v.get(chave))
        if x is not None:
            partes.append(x)
    return sum(partes) / len(partes) if partes else JUIZ_PADRAO


def _emendas_mapa(emendas):
    out = {}
    if isinstance(emendas, list):
        for e in emendas:
            if isinstance(e, dict) and e.get("de") and e.get("para"):
                out[(str(e["de"]), str(e["para"]))] = _num(e.get("faz_sentido"), 0.5)
        return out
    if not isinstance(emendas, dict):
        return out
    for k, v in emendas.items():
        if isinstance(k, tuple) and len(k) == 2:
            out[(str(k[0]), str(k[1]))] = _num(v, 0.5)
        elif isinstance(v, dict):
            for para, x in v.items():
                out[(str(k), str(para))] = _num(x, 0.5)
        elif isinstance(k, str) and ">" in k:
            a, b = k.split(">", 1)
            out[(a.strip(), b.strip())] = _num(v, 0.5)
    return out


def _emenda(mapa, a, b):
    for ka in _chaves(a):
        for kb in _chaves(b):
            if ka and kb and (ka, kb) in mapa:
                return mapa[(ka, kb)]
    return None


def _ruido(seed, cid):
    if not seed:
        return 0.0
    h = int(_ids.fnv1a32("%s|%s" % (seed, cid)), 16)
    return (h % 1000) / 1000000.0


# ------------------------------------------------------------ preparação
def _grupos(c):
    gs = [g for g in (c.get("grupos_variante") or []) if g]
    if not gs and c.get("grupo_variante"):
        gs = [c["grupo_variante"]]
    return tuple(gs)


def _fonte(c):
    return (str(c.get("fonte_id") or ""), str(c.get("src") or ""))


def _flag(c, nome):
    return bool((c.get("flags") or {}).get(nome))


def _ordem_livro(c):
    return (c.get("ordem_livro", 0), _num(c.get("in_s")), _num(c.get("out_s")), str(c.get("cid") or ""))


def _base_valida(c):
    """Filtro que vale para qualquer posição: não incompleta, clipe ≥ 0,8 s."""
    return (not _flag(c, "incompleta")) and _num(c.get("dur_s")) >= MIN_CLIPE_S - 1e-9 and \
        not _flag(c, "outra_voz")


def _preparar(candidatos, partes, notas_ia, dados_juiz, obrigatorios, seed):
    """Candidatos com valor por parte e, por parte, a lista ranqueada dos válidos."""
    por_parte, glob = _notas_por_parte(notas_ia, partes)
    juiz = _juiz_mapa(dados_juiz)
    obrig = set(str(x) for x in (obrigatorios or []) if x)
    cands = [c for c in (candidatos or []) if isinstance(c, dict) and c.get("trecho_id")]
    cands.sort(key=_ordem_livro)
    info = []
    for idx, c in enumerate(cands):
        v_juiz = _juiz_valor(_buscar(juiz, c))
        g = _buscar(glob, c)
        info.append({
            "i": idx, "c": c, "ok": _base_valida(c), "dur": round(_num(c.get("dur_s")), 3),
            "h": min(1.0, max(0.0, _num(c.get("score_h")) / 100.0)), "juiz": v_juiz,
            "nota_glob": _nota_normal(g) if g is not None else None,
            "precisa": _precisa_de(g), "grupos": _grupos(c), "fonte": _fonte(c),
            "obrig": bool(obrig & set(k for k in _chaves(c) if k)) or c.get("estado") == "obrigatoria",
            "ruido": _ruido(seed, c.get("cid") or idx),
            "t": c["trecho_id"], "in": _num(c.get("in_s")), "out": _num(c.get("out_s")),
            "pid": str(c.get("pessoa_id") or ""), "chaves": tuple(k for k in _chaves(c) if k),
            "abre_mal": any(_flag(c, f) for f in FLAGS_ABERTURA),
            "req_ant": _flag(c, "requer_antecedente"), "ordem": _ordem_livro(c),
        })
        if c.get("precisa_de"):
            p = c["precisa_de"]
            info[-1]["precisa"] += [str(x) for x in (p if isinstance(p, (list, tuple)) else [p]) if x]
    opcoes, valores = [], []
    for p in partes:
        notas_p = por_parte.get(str(p.get("id")))
        vals = {}
        for it in info:
            if not it["ok"]:
                continue
            nota = None
            if notas_p is not None:
                bruto = _buscar(notas_p, it["c"])
                if bruto is None and not it["obrig"]:
                    continue
                nota = _nota_normal(bruto) if bruto is not None else None
                if bruto is not None:
                    it["precisa"] = it["precisa"] + [x for x in _precisa_de(bruto) if x not in it["precisa"]]
            if nota is None:
                nota = it["nota_glob"] if it["nota_glob"] is not None else it["h"]
            vals[it["i"]] = PESO_NOTA * nota + PESO_HEUR * it["h"] + PESO_JUIZ * it["juiz"] + it["ruido"]
        # lista inteira ranqueada; o feixe tira dela, por estado, os `top_n`
        # melhores AINDA disponíveis (+ o melhor de cada obrigatório)
        opcoes.append(sorted(vals, key=lambda i: (-vals[i], _ordem_livro(info[i]["c"]))))
        valores.append(vals)
    return info, opcoes, valores



# ------------------------------------------------------------------ feixe
class _Estado(object):
    """Estado do feixe (imutável na prática: cada acréscimo cria outro)."""
    __slots__ = ("seq", "dur", "wv", "trechos", "grupos", "fontes", "pessoas", "usados",
                 "emenda", "dpart", "obrig", "fracas", "ultimo")

    def __getitem__(self, nome):
        return getattr(self, nome)


def _novo_estado(n_partes):
    st = _Estado()
    st.seq, st.dur, st.wv = (), 0.0, 0.0
    st.trechos, st.grupos, st.pessoas, st.usados, st.obrig = (), (), (), (), ()
    st.fontes, st.fracas, st.emenda, st.ultimo = (), (), 0.0, None
    st.dpart = (0.0,) * n_partes
    return st


def _cabe(st, it, conhecidos):
    """Restrições duras para acrescentar `it` ao fim do estado `st`."""
    if it["t"] in st.trechos:
        return False
    for g in it["grupos"]:
        if g in st.grupos:
            return False
    if not st.seq and it["abre_mal"]:
        return False
    a, b, f = it["in"], it["out"], it["fonte"]
    for ff, x, y in st.fontes:
        if ff == f and a < y - 1e-6 and x < b - 1e-6:
            return False
    precisa = [p for p in it["precisa"] if p in conhecidos]
    if precisa:
        for p in precisa:
            if p not in st.usados:
                return False
    elif it["req_ant"]:
        if not it["pid"] or it["pid"] not in st.pessoas:
            return False
    return True


def _acrescentar(st, it, k, v, emendas):
    c = it["c"]
    novo = _Estado()
    novo.emenda, novo.fracas = st.emenda, st.fracas
    if st.ultimo is not None and emendas:
        x = _emenda(emendas, st.ultimo, c)
        if x is not None:
            novo.emenda = st.emenda + MU_EMENDA * (min(1.0, max(0.0, x)) - 0.5)
            if x < EMENDA_FRACA:
                novo.fracas = st.fracas + ((st.ultimo.get("cid"), c.get("cid"), round(x, 3)),)
    novo.ultimo = c
    # conjuntos pequenos (≤ 3 por parte): tupla com busca linear é mais barata
    novo.seq = st.seq + ((it["i"], k, v),)
    novo.dur = st.dur + it["dur"]
    novo.wv = st.wv + v * it["dur"]
    novo.trechos = st.trechos + (it["t"],)
    novo.grupos = st.grupos + it["grupos"] if it["grupos"] else st.grupos
    novo.fontes = st.fontes + ((it["fonte"], it["in"], it["out"]),)
    novo.pessoas = st.pessoas + (it["pid"],) if it["pid"] else st.pessoas
    novo.usados = st.usados + it["chaves"]
    dp = st.dpart
    novo.dpart = dp[:k] + (dp[k] + it["dur"],) + dp[k + 1:]
    novo.obrig = st.obrig + (it["t"],) if it["obrig"] and it["t"] not in st.obrig else st.obrig
    return novo


def _valor(st, partes, alvo, ate, final):
    """Valor do estado depois das partes 0..`ate` (final = alvo inteiro)."""
    base = alvo if alvo > 0 else 1.0
    esperado = alvo if final else sum(_num(p.get("alvo_s")) for p in partes[:ate + 1])
    pen_parte = sum(abs(st.dpart[j] - _num(partes[j].get("alvo_s"))) for j in range(ate + 1))
    return (st.wv / base + st.emenda - LAMBDA * abs(st.dur - esperado) / base
            - LAMBDA_PARTE * pen_parte / base)


def _chave_rapida(st, alvos, esperado, base, ate):
    """= `_chave_feixe` com os alvos já lidos (laço quente do feixe)."""
    pen = 0.0
    dp = st.dpart
    for j in range(ate + 1):
        pen += abs(dp[j] - alvos[j])
    v = st.wv / base + st.emenda - LAMBDA * abs(st.dur - esperado) / base - LAMBDA_PARTE * pen / base
    return (-(v + BONUS_OBRIG * len(st.obrig)), round(st.dur, 3), st.seq)


def _chave_feixe(st, partes, alvo, ate):
    alvos = [_num(p.get("alvo_s")) for p in partes]
    return _chave_rapida(st, alvos, sum(alvos[:ate + 1]), alvo if alvo > 0 else 1.0, ate)


def _disponiveis(st, ranqueados, info, top_n):
    """Os `top_n` melhores da parte ainda livres para o estado (trecho e grupo
    não usados) + o melhor de cada obrigatório que falta, na ordem do livro."""
    ops, obrig_vistos = [], set()
    for i in ranqueados:
        it = info[i]
        t = it["t"]
        if t in st.trechos or any(g in st.grupos for g in it["grupos"]):
            continue
        if len(ops) < top_n:
            ops.append(i)
            if it["obrig"]:
                obrig_vistos.add(t)
        elif it["obrig"] and t not in obrig_vistos:
            obrig_vistos.add(t)
            ops.append(i)
    return sorted(ops, key=lambda i: info[i]["ordem"])


def _feixe(info, opcoes, valores, partes, alvo, largura, max_por_parte, emendas, conhecidos,
           top_n=TOP_POR_PARTE, tol=0.0):
    """Parte a parte: cada estado ganha 0..`max_por_parte` candidatos (na ordem
    do livro) entre os `top_n` disponíveis; ficam os `largura` melhores."""
    n = len(partes)
    feixe = [_novo_estado(n)]
    fundo = max(0, int(max_por_parte))
    alvos = [_num(p.get("alvo_s")) for p in partes]
    base = alvo if alvo > 0 else 1.0
    teto = alvo + max(0.0, tol)           # passou disso, crescer só piora
    for k in range(n):
        vals = valores[k]
        prox = []

        def expandir(st, ops, pos, prof):
            for j in range(pos, len(ops)):
                it = info[ops[j]]
                if not _cabe(st, it, conhecidos):
                    continue
                novo = _acrescentar(st, it, k, vals[ops[j]], emendas)
                prox.append(novo)
                if prof + 1 < fundo and novo.dur < teto:
                    expandir(novo, ops, j + 1, prof + 1)

        for st in feixe:
            prox.append(st)                       # a parte pode ficar vazia
            if fundo and st.dur < teto:
                expandir(st, _disponiveis(st, opcoes[k], info, top_n), 0, 0)
        esperado = sum(alvos[:k + 1])
        feixe = heapq.nsmallest(max(1, int(largura)), prox,
                                key=lambda s: _chave_rapida(s, alvos, esperado, base, k))
    return feixe


# ------------------------------------------------------------------ saída
def _solucao(st, info, partes, alvo, tol, avisos, extra=None):
    """Estado -> solução:
    {ok, dentro, fora_da_tolerancia (None|"abaixo"|"acima"), duracao_s, alvo_s,
     tolerancia_s, desvio_s, valor, escolhas[{ordem, cid, trecho_id, parte,
     rotulo, papel, dur_s, valor}], partes[{id, rotulo, papel, alvo_s, dur_s}],
     emendas_fracas[{de, para, faz_sentido}], obrigatorios_dentro[],
     faltaram_obrigatorios[], avisos[]} (+ alternativas no topo)."""
    escolhas = []
    for n, (i, k, v) in enumerate(st.seq):
        c = info[i]["c"]
        p = partes[k]
        escolhas.append({"ordem": n + 1, "cid": c.get("cid") or "", "trecho_id": c["trecho_id"],
                         "parte": str(p.get("id")), "rotulo": str(p.get("rotulo") or ""),
                         "papel": papel_da_parte(p), "dur_s": info[i]["dur"],
                         "in_s": info[i]["in"], "out_s": info[i]["out"], "valor": round(v, 4)})
    dur = round(st["dur"], 3)
    desvio = round(dur - alvo, 3)
    dentro = abs(desvio) <= tol + 1e-6
    fora = None if dentro else ("abaixo" if desvio < 0 else "acima")
    out = {
        "ok": bool(escolhas), "dentro": dentro, "fora_da_tolerancia": fora,
        "duracao_s": dur, "alvo_s": round(alvo, 3), "tolerancia_s": round(tol, 3), "desvio_s": desvio,
        "valor": round(_valor(st, partes, alvo, len(partes) - 1, True), 6),
        "escolhas": escolhas,
        "partes": [{"id": str(p.get("id")), "rotulo": str(p.get("rotulo") or ""), "papel": papel_da_parte(p),
                    "alvo_s": round(_num(p.get("alvo_s")), 3), "dur_s": round(st["dpart"][j], 3)}
                   for j, p in enumerate(partes)],
        "emendas_fracas": [{"de": a, "para": b, "faz_sentido": x} for a, b, x in st["fracas"]],
        "obrigatorios_dentro": sorted(set(st["obrig"])),
        "avisos": list(avisos),
    }
    if extra:
        out.update(extra)
    return out


def _vazia(partes, alvo, tol, avisos):
    st = _novo_estado(len(partes))
    sol = _solucao(st, [], partes, alvo, tol, avisos)
    sol["alternativas"] = {"abaixo": None, "acima": None}
    sol["faltaram_obrigatorios"] = []
    return sol


def resolver(candidatos, partes, alvo_s, tolerancia_s, notas_ia=None, dados_juiz=None, emendas=None,
             obrigatorios=None, seed=0, largura=LARGURA, max_por_parte=MAX_POR_PARTE,
             top_por_parte=TOP_POR_PARTE):
    """Busca em feixe (ver docstring do módulo) -> solução."""
    alvo = max(0.0, _num(alvo_s))
    tol = max(0.0, _num(tolerancia_s))
    partes = [p for p in (partes or []) if isinstance(p, dict)] or partes_padrao(alvo)
    avisos = []
    info, opcoes, valores = _preparar(candidatos, partes, notas_ia or {}, dados_juiz or {},
                                      obrigatorios or [], seed)
    invalidos = [it for it in info if not it["ok"]]
    if invalidos:
        avisos.append("%d candidato(s) ignorado(s): frase incompleta, voz de fora ou clipe < 0,8 s"
                      % len(invalidos))
    for k, p in enumerate(partes):
        if not opcoes[k]:
            avisos.append("parte «%s» sem candidato" % (p.get("rotulo") or p.get("id")))
    if not any(opcoes):
        return _vazia(partes, alvo, tol, avisos + ["nenhum candidato utilizável"])
    conhecidos = set()
    for it in info:
        conhecidos.update(k for k in _chaves(it["c"]) if k)
    finais = _feixe(info, opcoes, valores, partes, alvo, largura, max_por_parte,
                    _emendas_mapa(emendas), conhecidos, max(1, int(top_por_parte)), tol)
    obrig_trechos = set(it["c"]["trecho_id"] for it in info if it["obrig"])
    melhor_n = max(len(s["obrig"]) for s in finais) if finais else 0
    pool = [s for s in finais if len(s["obrig"]) == melhor_n and s["seq"]] or finais

    def chave_final(s):
        return (-_valor(s, partes, alvo, len(partes) - 1, True), abs(s["dur"] - alvo),
                tuple(x[0] for x in s["seq"]))

    pool.sort(key=chave_final)
    dentro = [s for s in pool if abs(s["dur"] - alvo) <= tol + 1e-6]
    faltaram = sorted(obrig_trechos - set(pool[0]["obrig"] if pool else ()))
    if faltaram:
        avisos.append("obrigatória(s) que não coube(ram): %s" % ", ".join(faltaram))
    if dentro:
        sol = _solucao(dentro[0], info, partes, alvo, tol, avisos)
        sol["alternativas"] = {"abaixo": None, "acima": None}
    else:
        abaixo = [s for s in pool if s["dur"] < alvo - tol]
        acima = [s for s in pool if s["dur"] > alvo + tol]
        sa = _solucao(abaixo[0], info, partes, alvo, tol, avisos) if abaixo else None
        sc = _solucao(acima[0], info, partes, alvo, tol, avisos) if acima else None
        if sa and sc:
            principal = sa if abs(sa["desvio_s"]) <= abs(sc["desvio_s"]) else sc
        else:
            principal = sa or sc
        if principal is None:
            return _vazia(partes, alvo, tol, avisos + ["nenhuma combinação válida"])
        sol = dict(principal)
        sol["avisos"] = list(avisos) + ["nenhuma combinação coube em %.1f ± %.1f s; a mais perto tem %.1f s"
                                        % (alvo, tol, principal["duracao_s"])]
        sol["alternativas"] = {"abaixo": sa, "acima": sc}
    sol["faltaram_obrigatorios"] = faltaram
    sol["seed"] = int(_num(seed))
    sol["pendencias"] = ["batidas_s do Diretor ainda não guiam o corte (só ecoadas na proposta)"]
    return sol
