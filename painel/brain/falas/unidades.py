# -*- coding: utf-8 -*-
"""Unidades de fala (fala 2.0, N0) — um take partido em frases com identidade.

`segmentar(palavras, pausas=None)` corta as palavras de UM take na MESMA
fronteira de `roteiro_fala.frases` (pontuação final `.!?…` ou vão ≥ 0,45 s) e
devolve, por unidade:

    {id, h, i0, i1, in, out, texto, fecha, pausa_antes, pausa_depois, flags}

- `i0` inclusivo, `i1` exclusivo, índices em `take["palavras"]`; cada palavra
  pertence a exatamente uma unidade e nenhuma se perde (as unidades cobrem
  0..len sem buraco nem sobreposição).
- `h` = `ids.hash_texto(texto)`; `id` = `<h>.<ordinal>` (ordinal entre unidades
  de mesmo texto no take) — conteúdo, não posição, como o id do trecho.
- `in`/`out` em segundos arredondados ao ms (3 casas); `pausa_antes` /
  `pausa_depois` = vão real até a palavra vizinha (maior entre o vão das
  palavras e a pausa do VAD contida nele); `None` na ponta do take.
- `flags` (lista ordenada): `inicia_conectivo`, `requer_antecedente`,
  `depende_da_pergunta`, `termina_em_funcional`, `incompleta`, `pista_retake`
  e, quando as palavras trazem `falante`, `outra_voz` (a unidade é de outro
  falante que não o dominante do take).

Puro (sem torch, sem rede); o léxico vem de `lexico_pt.json` ao lado.
"""
from __future__ import annotations

import json
import os
import re
import unicodedata

from brain.editar import roteiro_fala
from brain.falas import ids as _ids

LEXICO_PADRAO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "lexico_pt.json")
_PONTAS = ".,!?…;:\"'“”‘’()[]{}«»-–—/"
_cache_lexico = {}


def normalizar(palavra):
    """Forma de comparação: NFC, minúsculas, sem pontuação nas pontas, com acento."""
    s = unicodedata.normalize("NFC", str(palavra if palavra is not None else ""))
    s = s.replace("’", "'").strip().lower()
    return s.strip(_PONTAS + " ")


def carregar_lexico(caminho=None):
    """Lê (com cache por caminho) o léxico. `caminho` pode ser um dict já lido."""
    if isinstance(caminho, dict):
        return caminho
    p = os.path.abspath(caminho or LEXICO_PADRAO)
    if p not in _cache_lexico:
        with open(p, encoding="utf-8") as fh:
            _cache_lexico[p] = json.load(fh)
    return _cache_lexico[p]


def _num(v, padrao=0.0):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return padrao
    return f if f == f else padrao


def ngramas(lista):
    """Lista de n-gramas (strings) -> lista de tuplas de tokens normalizados,
    das mais longas para as mais curtas."""
    out = []
    for g in lista or []:
        toks = tuple(normalizar(t) for t in str(g).split() if normalizar(t))
        if toks:
            out.append(toks)
    out.sort(key=lambda t: -len(t))
    return out


def casa_no_inicio(toks, pos, grams):
    """Maior n-grama de `grams` que começa em `toks[pos]`, ou None."""
    for g in grams:
        if tuple(toks[pos:pos + len(g)]) == g:
            return g
    return None


def _pausa_no_vao(fim_anterior, inicio, pausas):
    melhor = max(0.0, inicio - fim_anterior)
    for p in pausas or []:
        if not isinstance(p, dict):
            continue
        a, b = _num(p.get("start"), None), _num(p.get("end"), None)
        if a is None or b is None or b < a:
            continue
        if a >= fim_anterior - 0.05 and b <= inicio + 0.05:
            melhor = max(melhor, b - a)
    return round(melhor, 3)


def _falante_dominante(palavras):
    tempo = {}
    for w in palavras:
        f = w.get("falante") if isinstance(w, dict) else None
        if f:
            tempo[f] = tempo.get(f, 0.0) + max(0.0, _num(w.get("end")) - _num(w.get("start")))
    if len(tempo) < 2:
        return None
    return max(sorted(tempo), key=lambda k: tempo[k])


_RE_PERGUNTA = re.compile(r"[?!]+[\"'”’)]*$")


def _flags(pal, toks, lex, dominante):
    flags = set()
    conectivos = ngramas(lex.get("conectivos_abertura"))
    anafora = ngramas(lex.get("anafora"))
    respostas = ngramas(lex.get("respostas_pergunta"))
    funcionais = set(normalizar(x) for x in lex.get("funcionais_fim") or [])
    pistas = lex.get("classes", {}).get("pista_retake", {})
    if toks and casa_no_inicio(toks, 0, conectivos):
        flags.add("inicia_conectivo")
    if toks and casa_no_inicio(toks, 0, anafora):
        flags.add("requer_antecedente")
    # resposta curta que só faz sentido com a pergunta («Sim, com certeza.»)
    if toks:
        g = casa_no_inicio(toks, 0, respostas)
        if g and (len(toks) <= 4 or str(pal[len(g) - 1].get("word") or "").strip()[-1:] in ",.!?…"):
            flags.add("depende_da_pergunta")
    ultima = str(pal[-1].get("word") or "").strip() if pal else ""
    if toks and toks[-1] in funcionais and not _RE_PERGUNTA.search(ultima):
        flags.add("termina_em_funcional")
    # incompleta: termina em palavra funcional («…que a gente foi pra») ou em
    # fragmento («pro-»); o take que acaba sem fechar a frase entra em segmentar()
    if "termina_em_funcional" in flags or ultima.endswith("-"):
        flags.add("incompleta")
    sempre = ngramas(pistas.get("sempre"))
    for k in range(len(toks)):
        if casa_no_inicio(toks, k, sempre):
            flags.add("pista_retake")
            break
    if "pista_retake" not in flags:
        isoladas = ngramas(pistas.get("se_isolada"))
        neutras = set(normalizar(x) for x in pistas.get("neutras") or [])
        if any(casa_no_inicio(toks, k, isoladas) for k in range(len(toks))) and \
                all(t in neutras or any(t in g for g in isoladas) for t in toks):
            flags.add("pista_retake")
    if dominante:
        tempo = {}
        for w in pal:
            f = w.get("falante")
            if f:
                tempo[f] = tempo.get(f, 0.0) + max(0.0, _num(w.get("end")) - _num(w.get("start")))
        if tempo and max(sorted(tempo), key=lambda k: tempo[k]) != dominante:
            flags.add("outra_voz")
    return sorted(flags)


def segmentar(palavras, pausas=None, lexico=None, respiro_s=roteiro_fala.RESPIRACAO_S):
    """Unidades do take (ver docstring do módulo). `palavras` = `take["palavras"]`,
    `pausas` = `take["pausas"]` (VAD) opcional. Nunca muta as palavras."""
    palavras = [w if isinstance(w, dict) else {"word": str(w or "")} for w in (palavras or [])]
    if not palavras:
        return []
    lex = carregar_lexico(lexico)
    dominante = _falante_dominante(palavras)
    grupos = roteiro_fala.frases(palavras, respiro_s)
    unidades, vistos, i0 = [], {}, 0
    for pal in grupos:
        i1 = i0 + len(pal)
        texto = " ".join(str(w.get("word") or "").strip() for w in pal).strip()
        toks = [normalizar(w.get("word")) for w in pal]
        toks = [t for t in toks if t]
        ultima = str(pal[-1].get("word") or "").strip()
        fecha = bool(roteiro_fala.FIM_FRASE.search(ultima))
        h = _ids.hash_texto(texto)
        n = vistos.get(h, 0)
        vistos[h] = n + 1
        antes = None
        if i0 > 0:
            antes = _pausa_no_vao(_num(palavras[i0 - 1].get("end")), _num(pal[0].get("start")), pausas)
        depois = None
        if i1 < len(palavras):
            depois = _pausa_no_vao(_num(pal[-1].get("end")), _num(palavras[i1].get("start")), pausas)
        flags = _flags(pal, toks, lex, dominante)
        if not fecha and i1 == len(palavras) and "incompleta" not in flags:
            # o take acabou sem fechar a frase: pensamento cortado pela gravação
            flags = sorted(set(flags) | {"incompleta"})
        unidades.append({
            "id": "%s.%d" % (h, n), "h": h, "i0": i0, "i1": i1,
            "in": round(_num(pal[0].get("start")), 3), "out": round(_num(pal[-1].get("end")), 3),
            "texto": texto, "fecha": fecha,
            "pausa_antes": antes, "pausa_depois": depois, "flags": flags,
        })
        i0 = i1
    return unidades


def unidade_de_cada_palavra(unidades, n):
    """Vetor `n` posições -> índice da unidade (para as travas da limpeza)."""
    dono = [0] * n
    for k, u in enumerate(unidades or []):
        for i in range(int(u["i0"]), min(n, int(u["i1"]))):
            dono[i] = k
    return dono


def cobre_tudo(unidades, n):
    """True se as unidades cobrem 0..n contíguas, sem buraco nem sobreposição."""
    pos = 0
    for u in unidades or []:
        try:
            a, b = int(u.get("i0")), int(u.get("i1"))
        except (TypeError, ValueError, AttributeError):
            return False
        if a != pos or b <= a:
            return False
        pos = b
    return pos == n
