# -*- coding: utf-8 -*-
"""Validador da proposta (fala 2.0, F3) — a última trava contra fala inventada.

`validar(proposta, trechos_projetados)` -> {ok, erros[], avisos[]}; `ok` =
nenhum erro. Confere, contra a projeção FRESCA do livro:

- todo bloco aponta um trecho que existe e `trecho_id == trechoId`;
- `runs` não vazios, cada um com in < out e dentro de [in_s, out_s] do bloco;
  in_s/out_s do bloco = pontas dos runs (±0,01);
- os runs são os que a regra do livro dá para as marcas do bloco
  (`palavras_fora`/`pausas_cortadas` via `roteiro_candidatos.efetivo`), ±0,01;
- `dur_s` do bloco = Σ runs e `duracao_s` da proposta = Σ runs de todos (±0,01);
- `mostrar_pessoa` true na 1ª aparição da pessoa e false nas seguintes;
- `texto` == as palavras reais mantidas no intervalo (nunca reescrito);
- soma dentro de alvo ± tolerância, ou `fora_da_tolerancia` declarado e
  coerente («abaixo»/«acima»); `dentro` coerente;
- sem sobreposição de tempo entre blocos da mesma fonte;
- corte colado (< 40 ms da palavra vizinha e sem pausa ≥ 150 ms) = aviso;
- no máximo 1 bloco por grupo de variante (recalculado no trecho);
- compatível com `brain.editar.roteiro_fala.validar` (blocos convertidos por
  `bloco_de_palavras`).
"""
from __future__ import annotations

import copy
import math

from brain.editar import roteiro_fala
from brain.falas import livro as LIVRO
from brain.falas import roteiro_candidatos as RC

TOL_S = 0.01


def _num(v, padrao=0.0):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return padrao
    return f if math.isfinite(f) else padrao


def _mantidas_idx(trecho, marcas):
    """Índices das palavras que ficam com estas marcas (regra do livro)."""
    pal = RC._palavras(trecho)
    take = {"palavras": pal, "pausas": []}
    proj = LIVRO.aplicar_decisao(take, {"palavrasFora": marcas or [], "pausasCortadas": []})
    return [i for i, w in enumerate(proj.get("palavras") or []) if not w.get("fora")]


def _rotulo(b, k):
    return "bloco %s" % (b.get("ordem") if b.get("ordem") is not None else k + 1)


def _conferir_bloco(b, k, trecho, erros, avisos):
    r = _rotulo(b, k)
    runs = [x for x in (b.get("runs") or []) if isinstance(x, dict)]
    if not runs:
        erros.append("%s: sem runs" % r)
        return None
    a_b, z_b = _num(b.get("in_s")), _num(b.get("out_s"))
    for x in runs:
        a, z = _num(x.get("in_s")), _num(x.get("out_s"))
        if not z > a:
            erros.append("%s: run vazio ou invertido (%.3f–%.3f)" % (r, a, z))
        if a < a_b - TOL_S or z > z_b + TOL_S:
            erros.append("%s: run %.3f–%.3f fora do intervalo %.3f–%.3f" % (r, a, z, a_b, z_b))
    if abs(_num(runs[0].get("in_s")) - a_b) > TOL_S or abs(_num(runs[-1].get("out_s")) - z_b) > TOL_S:
        erros.append("%s: in_s/out_s não batem com as pontas dos runs" % r)
    soma = sum(_num(x.get("out_s")) - _num(x.get("in_s")) for x in runs)
    if abs(soma - _num(b.get("dur_s"))) > TOL_S:
        erros.append("%s: dur_s %.3f ≠ Σ runs %.3f" % (r, _num(b.get("dur_s")), soma))
    marcas = b.get("palavras_fora") or []
    ef = RC.efetivo(trecho, marcas if RC._palavras(trecho) else [], b.get("pausas_cortadas") or [])
    if ef is None:
        erros.append("%s: não sobra palavra no trecho com essas marcas" % r)
        return soma
    if str(b.get("texto") or "") != ef["texto"]:
        erros.append("%s: texto diferente das palavras reais do trecho" % r)
    certos = ef["runs"]
    if len(certos) != len(runs) or any(
            abs(_num(x.get("in_s")) - y["in_s"]) > TOL_S or abs(_num(x.get("out_s")) - y["out_s"]) > TOL_S
            for x, y in zip(runs, certos)):
        erros.append("%s: runs não são os das palavras mantidas (regra do livro)" % r)
    pal = RC._palavras(trecho)
    if pal:
        manter = set(_mantidas_idx(trecho, marcas))
        aviso = RC.aviso_de_corte(pal, manter, RC._pausas(trecho))
        if aviso:
            avisos.append("%s: %s" % (r, aviso))
        grupos = RC.grupos_variante(trecho, sorted(manter))
        # compatibilidade com o validador do roteiro de fala (texto × palavras)
        try:
            base = roteiro_fala.bloco_de_palavras(b.get("src") or trecho.get("src") or "",
                                                   [copy.deepcopy(pal[i]) for i in sorted(manter)])
            for w in base["palavras"]:
                w.pop("fora", None)
            base["texto"] = str(b.get("texto") or "")
            roteiro_fala.validar({"blocos": [base], "teto_s": 1e9})
        except (ValueError, KeyError, TypeError) as e:
            erros.append("%s: roteiro_fala.validar recusou (%s)" % (r, e))
        return soma, grupos
    return soma, [g for g in [RC._grupo_do_take(trecho)] if g]


def validar(proposta, trechos_projetados):
    """{ok, erros[], avisos[]} (ver docstring do módulo)."""
    erros, avisos = [], []
    prop = proposta if isinstance(proposta, dict) else {}
    mapa = dict((RC.tid(t), t) for t in (trechos_projetados or []) if isinstance(t, dict) and RC.tid(t))
    blocos = [b for b in (prop.get("blocos") or []) if isinstance(b, dict)]
    total, pessoas, grupos_usados, por_fonte = 0.0, set(), {}, {}
    for k, b in enumerate(blocos):
        r = _rotulo(b, k)
        t_id = str(b.get("trecho_id") or "")
        if t_id != str(b.get("trechoId") or ""):
            erros.append("%s: trecho_id ≠ trechoId" % r)
        trecho = mapa.get(t_id)
        if trecho is None:
            erros.append("%s: trecho %s não existe no livro" % (r, t_id or "(vazio)"))
            continue
        res = _conferir_bloco(b, k, trecho, erros, avisos)
        if res is None:
            continue
        soma, grupos = res if isinstance(res, tuple) else (res, [])
        total += soma
        chave = b.get("pessoa_id") or b.get("pessoa") or ""
        esperado = chave not in pessoas
        if bool(b.get("mostrar_pessoa")) != esperado:
            erros.append("%s: mostrar_pessoa deveria ser %s" % (r, "true" if esperado else "false"))
        pessoas.add(chave)
        for g in grupos:
            if g in grupos_usados:
                erros.append("%s: mesma família de retake do %s (%s)" % (r, grupos_usados[g], g))
            else:
                grupos_usados[g] = r
        fonte = (str(trecho.get("fonteId") or ""), str(trecho.get("src") or ""))
        for x in b.get("runs") or []:
            a, z = _num(x.get("in_s")), _num(x.get("out_s"))
            for (a2, z2, r2) in por_fonte.get(fonte, []):
                if a < z2 - 1e-6 and a2 < z - 1e-6:
                    erros.append("%s: sobrepõe o %s na mesma fonte" % (r, r2))
                    break
        por_fonte.setdefault(fonte, []).extend(
            (_num(x.get("in_s")), _num(x.get("out_s")), r) for x in b.get("runs") or [])
    if abs(total - _num(prop.get("duracao_s"))) > TOL_S:
        erros.append("duracao_s %.3f ≠ Σ runs %.3f" % (_num(prop.get("duracao_s")), total))
    alvo, tol = _num(prop.get("alvo_s")), _num(prop.get("tolerancia_s"))
    if alvo > 0:
        desvio = total - alvo
        dentro = abs(desvio) <= tol + TOL_S
        fora = prop.get("fora_da_tolerancia")
        if bool(prop.get("dentro")) != dentro:
            erros.append("dentro=%s mas a soma %.2f s está %s de %.1f ± %.1f s"
                         % (bool(prop.get("dentro")), total, "dentro" if dentro else "fora", alvo, tol))
        if not dentro:
            lado = "abaixo" if desvio < 0 else "acima"
            if fora != lado:
                erros.append("soma %.2f s fora de %.1f ± %.1f s sem fora_da_tolerancia=«%s»"
                             % (total, alvo, tol, lado))
        elif fora:
            erros.append("fora_da_tolerancia declarado com a soma dentro do alvo")
    if not blocos:
        avisos.append("proposta sem blocos")
    return {"ok": not erros, "erros": erros, "avisos": avisos}
