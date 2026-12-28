# -*- coding: utf-8 -*-
"""Blocos da proposta (fala 2.0, F3) — solução do solver -> `proposta-<n>.json`.

`montar_blocos(solucao, candidatos, trechos_projetados)` -> blocos do contrato:

    {ordem, parte, parte_rotulo, papel, trecho_id, trechoId, cid, tipo, src,
     fonte_id, in_s, out_s, dur_s, runs[{in_s,out_s}], pessoa, pessoa_id,
     sprite, texto, palavras_fora[{i,word,start}], pausas_cortadas[{start,end}],
     grupos_variante[], mostrar_pessoa, aviso?}

Os tempos e o texto são RECALCULADOS na projeção fresca do livro
(`trechos_projetados`), com as marcas do candidato, pela regra do livro
(`roteiro_candidatos.efetivo` = `livro.aplicar_decisao` → `livro.runs_do_take`
+ folga): o Diretor corta pelos `runs`. `palavras_fora` é a lista COMPLETA
que o painel grava no livro ao aceitar (decidirLote). `mostrar_pessoa` é
true só na PRIMEIRA aparição da pessoa na proposta.

`topo(solucao, blocos, n=1, origem_alvo="falas", folga_s=0, contexto_diretor=None)`
-> o dicionário da proposta com `duracao_s = Σ runs` (recalculado dos blocos),
`dentro`, `fora_da_tolerancia` (só quando fora), eco do contexto do Diretor e os
campos que o `narrativa_cli` completa (mudou, fecho, sugestoes, dados_juiz,
emendas, custos, modelos_usados), com `texto_md` já escrito pelo código.
"""
from __future__ import annotations

import copy
import math

from brain.falas import roteiro_candidatos as RC

SCHEMA = 1


def _num(v, padrao=0.0):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return padrao
    return f if math.isfinite(f) else padrao


def _mapa_trechos(trechos_projetados):
    return dict((RC.tid(t), t) for t in (trechos_projetados or []) if isinstance(t, dict) and RC.tid(t))


def _candidato(escolha, por_cid, por_trecho):
    c = por_cid.get(escolha.get("cid") or "")
    if c is not None and c.get("trecho_id") == escolha.get("trecho_id"):
        return c
    # cid de outra rodada: o mesmo trecho com o mesmo intervalo
    for c in por_trecho.get(escolha.get("trecho_id") or "", []):
        if abs(_num(c.get("in_s")) - _num(escolha.get("in_s"), -1)) < 1e-3 and \
                abs(_num(c.get("out_s")) - _num(escolha.get("out_s"), -1)) < 1e-3:
            return c
    return None


def bloco(cand, trecho, ordem=1, parte=None):
    """UM bloco a partir do candidato e do trecho fresco -> (bloco, aviso|None)."""
    parte = parte or {}
    marcas = copy.deepcopy(cand.get("palavras_fora") or [])
    cortes = copy.deepcopy(cand.get("pausas_cortadas") or [])
    ef = RC.efetivo(trecho, marcas if RC._palavras(trecho) else [], cortes)
    if ef is None:
        return None, "trecho %s ficou sem palavra no livro" % RC.tid(trecho)
    aviso = None
    if ef["texto"] != str(cand.get("texto") or ""):
        aviso = "a transcrição do trecho mudou desde os candidatos"
    t_id = RC.tid(trecho)
    b = {
        "ordem": int(ordem), "parte": str(parte.get("id") or ""),
        "parte_rotulo": str(parte.get("rotulo") or ""), "papel": str(parte.get("papel") or "").lower(),
        "trecho_id": t_id, "trechoId": t_id, "cid": str(cand.get("cid") or ""),
        "tipo": str(cand.get("tipo") or ""),
        "src": str(trecho.get("src") or cand.get("src") or ""),
        "fonte_id": str(trecho.get("fonteId") or cand.get("fonte_id") or ""),
        "in_s": ef["in_s"], "out_s": ef["out_s"], "dur_s": ef["dur_s"],
        "runs": [{"in_s": r["in_s"], "out_s": r["out_s"]} for r in ef["runs"]],
        "pessoa": str(trecho.get("pessoa") or cand.get("pessoa") or ""),
        "pessoa_id": str(trecho.get("pessoaId") or cand.get("pessoa_id") or ""),
        "sprite": str(trecho.get("spriteAbs") or trecho.get("sprite") or cand.get("sprite") or ""),
        "texto": ef["texto"], "palavras_fora": marcas, "pausas_cortadas": cortes,
        "grupos_variante": list(cand.get("grupos_variante") or []),
        "mostrar_pessoa": False,
    }
    avisos = [x for x in (cand.get("aviso"), aviso) if x]
    if avisos:
        b["aviso"] = " · ".join(avisos)
    return b, None


def marcar_pessoas(blocos):
    """`mostrar_pessoa` = true só na primeira aparição de cada pessoa (in place)."""
    vistos = set()
    for b in blocos:
        chave = b.get("pessoa_id") or b.get("pessoa") or ""
        b["mostrar_pessoa"] = chave not in vistos
        vistos.add(chave)
    return blocos


def montar_blocos(solucao, candidatos, trechos_projetados):
    """Blocos na ordem da solução (ver docstring do módulo). O que não achar
    trecho/candidato cai fora e vai em `solucao["avisos_blocos"]`."""
    sol = solucao or {}
    por_cid = dict((c.get("cid"), c) for c in candidatos or [] if isinstance(c, dict) and c.get("cid"))
    por_trecho = {}
    for c in candidatos or []:
        if isinstance(c, dict):
            por_trecho.setdefault(c.get("trecho_id") or "", []).append(c)
    trechos = _mapa_trechos(trechos_projetados)
    partes = dict((str(p.get("id")), p) for p in sol.get("partes") or [] if isinstance(p, dict))
    blocos, avisos = [], []
    for e in sol.get("escolhas") or []:
        cand = _candidato(e, por_cid, por_trecho)
        if cand is None:
            avisos.append("candidato %s não existe mais" % (e.get("cid") or e.get("trecho_id")))
            continue
        trecho = trechos.get(cand.get("trecho_id"))
        if trecho is None:
            avisos.append("trecho %s não está no livro" % cand.get("trecho_id"))
            continue
        parte = partes.get(str(e.get("parte"))) or {"id": e.get("parte"), "rotulo": e.get("rotulo"),
                                                     "papel": e.get("papel")}
        b, erro = bloco(cand, trecho, len(blocos) + 1, parte)
        if b is None:
            avisos.append(erro)
            continue
        blocos.append(b)
    if avisos and isinstance(solucao, dict):
        solucao["avisos_blocos"] = avisos
    return marcar_pessoas(blocos)


def duracao(blocos):
    return round(sum(_num(r.get("out_s")) - _num(r.get("in_s"))
                     for b in blocos or [] for r in b.get("runs") or []), 3)


def topo(solucao, blocos, n=1, origem_alvo="falas", folga_s=0.0, contexto_diretor=None,
         alvo_s=None, tolerancia_s=None):
    """A proposta inteira (ver docstring do módulo)."""
    from brain.falas import roteiro_md as MD
    sol = solucao or {}
    alvo = round(_num(alvo_s if alvo_s is not None else sol.get("alvo_s")), 3)
    tol = round(_num(tolerancia_s if tolerancia_s is not None else sol.get("tolerancia_s")), 3)
    dur = duracao(blocos)
    desvio = dur - alvo
    dentro = abs(desvio) <= tol + 0.005
    por_parte = {}
    for b in blocos or []:
        por_parte[b.get("parte")] = por_parte.get(b.get("parte"), 0.0) + _num(b.get("dur_s"))
    partes = []
    for p in sol.get("partes") or []:
        partes.append({"id": str(p.get("id")), "rotulo": str(p.get("rotulo") or ""),
                       "papel": str(p.get("papel") or p.get("rotulo") or "").lower(),
                       "alvo_s": round(_num(p.get("alvo_s")), 3),
                       "dur_s": round(por_parte.get(str(p.get("id")), 0.0), 3)})
    ctx = copy.deepcopy(contexto_diretor) if isinstance(contexto_diretor, dict) else None
    avisos = list(sol.get("avisos") or []) + list(sol.get("avisos_blocos") or [])
    prop = {
        "schema": SCHEMA, "n": int(n), "alvo_s": alvo, "tolerancia_s": tol, "duracao_s": dur,
        "dentro": dentro,
        "origem_alvo": "diretor" if origem_alvo == "diretor" else "falas",
        "folga_s": round(_num(folga_s), 3) if origem_alvo == "diretor" else 0.0,
        "contexto_diretor": ctx,
        "batidas_s": list((ctx or {}).get("batidas_s") or []),
        "partes": partes, "blocos": blocos or [],
        "mudou": [], "fecho": "", "sugestoes": [], "dados_juiz": [], "emendas": [],
        "custo_usd": 0.0, "custos": [], "modelos_usados": {},
        "avisos": avisos,
    }
    if not dentro:
        prop["fora_da_tolerancia"] = "abaixo" if desvio < 0 else "acima"
    prop["texto_md"] = MD.md(prop)
    return prop


def proposta(solucao, candidatos, trechos_projetados, n=1, origem_alvo="falas", folga_s=0.0,
             contexto_diretor=None):
    """Atalho: `montar_blocos` + `topo`."""
    blocos = montar_blocos(solucao, candidatos, trechos_projetados)
    return topo(solucao, blocos, n=n, origem_alvo=origem_alvo, folga_s=folga_s,
                contexto_diretor=contexto_diretor)
