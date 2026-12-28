# -*- coding: utf-8 -*-
"""Variantes e retakes (fala 2.0, F4.1/F4.3) — quem é tentativa de quem e qual fica.

Módulo puro (sem rede, a não ser o juiz Jev quando pedido) que trabalha sobre
as UNIDADES de `brain.falas.unidades.segmentar`. Não mexe em pilha, texto,
in/out, tempos nem ordem dos takes: só acrescenta campos nas unidades e marca
as palavras das tentativas descartadas DENTRO do take.

Similaridade
    `similaridade(a, b) = max(lev_tokens, 0,9 · jaccard_3gramas)`, sobre os
    tokens normalizados SEM vício (palavras com `vicio`/`marcador` e formas de
    hesitação do léxico ficam de fora). `prefixo(a, b)` = tokens iguais no
    começo.

Agrupamento dentro do take — `grupos_no_take(unidades, jev=None, palavras=None)`
    Pares (i, j) com j ≤ i+3 e vão ≤ 60 s. Viram variantes quando:
      - `sim ≥ 0,72` (ambas com ≥ 2 tokens) — «similar»;
      - recomeço: A abandonada (flag `incompleta`, não fecha ou termina em
        reticências) e os 3 primeiros tokens iguais (ou A inteira, se tiver
        2) — «recomeco»;
      - pista de retake («desculpa», «vou de novo»…) numa unidade entre as
        duas baixa o limiar para 0,55 — «pista».
    PROTEÇÃO CONTRA LISTA: duas unidades que fecham, com `sim < 0,85` e só o
    começo igual (as duas seguem além do começo comum e terminam diferente;
    se uma é só o começo da outra, é extensão), NÃO agrupam («A gente teve X.
    A gente teve Y.»), a não ser que haja pista entre elas.
    Zona cinzenta (0,50 ≤ sim < 0,72): com o juiz ligado, pergunta `noul` ao
    Jev (instrução em inglês; state = só as duas unidades); sem juiz, não
    agrupa e anota `talvez_variante_de` na segunda.

Agrupamento entre takes — `grupos_entre_takes(takes, fonte=None, jev=None)`
    Na MESMA fonte, até 3 takes adiante e ≤ 60 s de vão: as 2 últimas
    unidades de A × as 2 primeiras de B, com as mesmas regras. Com
    `entre_arquivos=True`, o último take de um arquivo também encosta no
    primeiro do arquivo seguinte na ordem do manifesto (câmera reiniciada;
    sem relógio comum, a janela de 60 s não vale). Desligado por padrão:
    em multicâmera a mesma fala aparece em dois arquivos ao mesmo tempo.

Nota — `score(membro, grupo)` em [0, 1]
    0,30 completude (1 fecha; 0,6 aberta ou com reticências; 0 incompleta)
    + 0,25 fluência (vícios e pausas por segundo) + 0,15
    confiança do ASR + 0,20 cobertura do conteúdo do grupo + 0,10 posição
    no tempo (a última ganha o peso cheio). `partes(...)` devolve cada parcela.

Escolha — `escolher(grupo, jev=None)`
    Vetos: incompleta nunca vence completa; vencedora de 1 palavra proibida
    quando há alternativa. Entre as que sobram, a maior nota; se as de cima
    ficam a menos de 0,05, desempate pelo Jev (`choice`, vale com confiança
    ≥ 0,6); sem juiz, confiança baixa ou erro, fica a ÚLTIMA (mesma fonte →
    maior `in`; fontes diferentes → ordem do manifesto).

Saída por unidade (aditiva): `grupo_variante`, `papel` (unica|escolhida|
variacao), `rank`, `score`, `motivo`, `criterio` (score|jev|ultima) e, quando
for o caso, `talvez_variante_de` (id da unidade). As palavras das variantes
não escolhidas que moram no MESMO take da escolhida ganham `vicio_tipo =
"reinicio"`, `vicio_regra = "var.variante"` e `vicio:true` (ou `marcador:true`
num perfil que não corta reinício), guardando o carimbo anterior em
`var_antes` para a próxima rodada desfazer. Palavra que a limpeza já cortou
fica como está.

Juiz (`jev`): None/"off" = nada pago; "on"/True = `brain.ia.jev.decidir` com o
custo em custos.jsonl como `falas_variantes`; dict = {"modo": "on", + opções
de `decidir` (registrar, log, chave, pasta_cache_jev, session_id…), "decidir":
função opcional}; função = `decidir(state, perguntas, **kw)` com o mesmo
contrato de `brain.ia.jev.decidir` (usado nos testes). O juiz nunca derruba o
motor: erro vira aviso e a regra determinística decide.
"""
from __future__ import annotations

import copy
import re
import unicodedata

from brain.falas import unidades as U

VERSAO = 1

# ------------------------------------------------------------ agrupamento
SIM_FORTE = 0.72            # agrupa sem perguntar
SIM_PISTA = 0.55            # limiar quando há pista de retake entre as duas
SIM_CINZA_MIN = 0.50        # abaixo disso nem pergunta
SIM_LISTA = 0.85            # proteção contra lista vale abaixo disso
FATOR_JACCARD = 0.9
PREFIXO_RECOMECO = 3        # tokens iguais no começo para o recomeço
MIN_TOKENS_SIM = 2          # unidade de 1 token não agrupa por similaridade
JANELA_UNIDADES = 3         # j ≤ i + 3
JANELA_S = 60.0             # vão máximo entre as duas (s)
JANELA_TAKES = 3            # entre takes: até 3 takes adiante na mesma fonte
BORDA_UNIDADES = 2          # últimas de A × primeiras de B

# ------------------------------------------------------------------ nota
PESO_COMPLETUDE = 0.30
PESO_FLUENCIA = 0.25
PESO_ASR = 0.15
PESO_COBERTURA = 0.20
PESO_ULTIMA = 0.10
COMPLETUDE_ABERTA = 0.6     # não fecha com pontuação, mas não está marcada incompleta
TAXA_DISFLUENCIA_MAX = 1.0  # eventos (vício ou pausa) por segundo que zeram a fluência
PAUSA_HESITACAO_S = 0.25    # vão interno que conta como pausa de hesitação
DUR_MIN_S = 0.3
ASR_NEUTRO = 0.8            # sem `score` nas palavras

# --------------------------------------------------------------- escolha
DELTA_EMPATE = 0.05
CONF_JEV_CHOICE = 0.6
LIMIAR_JEV_NOUL = 0.6

# ------------------------------------------------------------------ juiz
FERRAMENTA_JEV = "falas_variantes"
REGRA_REINICIO = "var.variante"
CONF_REINICIO = 0.9
TIPOS_CONTEUDO = ("reinicio", "reparo")   # vício que ainda conta como conteúdo na similaridade
CAMPOS_MARCA = ("vicio", "marcador", "vicio_tipo", "vicio_conf", "vicio_regra")
CAMPOS_UNIDADE = ("grupo_variante", "papel", "rank", "score", "motivo", "criterio",
                  "talvez_variante_de")

INSTR_NOUL = (
    "Both passages come from the same raw interview recording, in the order they "
    "were spoken (A first, then B). Is B a new attempt (a retake) at saying the same "
    "thing as A, so that a video editor would keep only one of the two? Answer NO if "
    "B continues the thought, adds a new item to a list, or says something different.")
CRIT_NOUL = (
    "YES only when A and B carry the same idea and one replaces the other. Similar "
    "openings alone (like 'we had X' / 'we had Y') are a list, not a retake.")
CRIT_NOUL_NAO = (
    "NO when B continues the thought, adds a new item to a list or says something "
    "different from A.")
INSTR_CHOICE = (
    "These are alternative takes of the same sentence from a raw interview recording, "
    "listed in the order they were spoken. Which single version should the editor keep "
    "in the final cut? Prefer the version that says the whole idea completely, fluently "
    "and naturally, without stumbles or cut-off words.")


# ============================================================= tokens
def _sem_acento(s):
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def _hesitacoes(lex):
    h = (lex.get("classes") or {}).get("hesitacao") or {}
    formas = set(U.normalizar(x) for x in h.get("formas") or [])
    rx = h.get("regex_alongada")
    return formas, (re.compile(rx) if rx else None)


def _marca_propria(w):
    return str(w.get("vicio_regra") or "").startswith("var.")


def tokens(x, lexico=None):
    """Tokens de comparação: normalizados, sem vício. `x` = texto, lista de
    palavras (dicts do manifesto) ou lista de strings. Palavra com `vicio` ou
    `marcador` de RUÍDO (hesitação, marcador, repetição, fragmento, pista…, ou
    sem tipo — a marca antiga) fica de fora; as de reinício/reparo ficam, porque
    são conteúdo de uma tentativa (a limpeza pode ter cortado a tentativa
    inteira). Formas de hesitação do léxico saem sempre."""
    lex = U.carregar_lexico(lexico)
    formas, rx = _hesitacoes(lex)
    if x is None:
        brutos = []
    elif isinstance(x, str):
        brutos = x.split()
    else:
        brutos = []
        for w in x:
            if isinstance(w, dict):
                if (w.get("vicio") or w.get("marcador")) and not _marca_propria(w)                         and w.get("vicio_tipo") not in TIPOS_CONTEUDO:
                    continue
                brutos.append(w.get("word"))
            else:
                brutos.append(w)
    out = []
    for b in brutos:
        for t in str(b if b is not None else "").split():
            n = U.normalizar(t)
            if not n or n in formas or (rx is not None and rx.match(n)):
                continue
            out.append(n)
    return out


def lev_tokens(ta, tb):
    """1 − distância de edição por token / maior comprimento (0 se algum vazio)."""
    if not ta or not tb:
        return 0.0
    ant = list(range(len(tb) + 1))
    for i, a in enumerate(ta, 1):
        atual = [i] + [0] * len(tb)
        for j, b in enumerate(tb, 1):
            atual[j] = min(ant[j] + 1, atual[j - 1] + 1, ant[j - 1] + (a != b))
        ant = atual
    return 1.0 - ant[-1] / float(max(len(ta), len(tb)))


def _trigramas(ta):
    s = " %s " % _sem_acento(" ".join(ta))
    return set(s[k:k + 3] for k in range(max(0, len(s) - 2)))


def jaccard_3gramas(ta, tb):
    """Jaccard dos 3-gramas de caracteres (sem acento) do texto sem vício."""
    if not ta or not tb:
        return 0.0
    a, b = _trigramas(ta), _trigramas(tb)
    return len(a & b) / float(len(a | b)) if (a or b) else 0.0


def similaridade(a, b, lexico=None):
    """max(lev_tokens, 0,9 · jaccard_3gramas) em [0, 1], sem palavras de vício."""
    ta, tb = tokens(a, lexico), tokens(b, lexico)
    return _sim_toks(ta, tb)


def _sim_toks(ta, tb):
    return round(max(lev_tokens(ta, tb), FATOR_JACCARD * jaccard_3gramas(ta, tb)), 4)


def prefixo(a, b, lexico=None):
    """Quantos tokens (sem vício) iguais no começo das duas."""
    return _prefixo_toks(tokens(a, lexico), tokens(b, lexico))


def _prefixo_toks(ta, tb):
    n = 0
    for x, y in zip(ta, tb):
        if x != y:
            break
        n += 1
    return n


def _sufixo_toks(ta, tb):
    n = 0
    for x, y in zip(reversed(ta), reversed(tb)):
        if x != y:
            break
        n += 1
    return n


# ============================================================= juiz
class _Juiz(object):
    """Adapta `jev` (None|"off"|"on"|True|dict|função) a uma chamada só."""

    def __init__(self, jev):
        self.decidir = None
        self.opcoes = {}
        self.consultas = 0
        self.respondidas = 0
        self.custo = 0.0
        self.avisos = []
        if jev is None or jev is False or (isinstance(jev, str) and jev.strip().lower() in ("", "off")):
            return
        if isinstance(jev, _Juiz):
            self.__dict__ = jev.__dict__
            return
        if callable(jev):
            self.decidir = jev
            return
        if isinstance(jev, dict):
            opcoes = dict(jev)
            modo = str(opcoes.pop("modo", "on")).strip().lower()
            fn = opcoes.pop("decidir", None)
            if modo == "off":
                return
            self.decidir = fn if callable(fn) else _decidir_real
            self.opcoes = opcoes
        elif jev is True or (isinstance(jev, str) and jev.strip().lower() == "on"):
            self.decidir = _decidir_real
        else:
            return
        if self.decidir is _decidir_real and "registrar" not in self.opcoes:
            try:
                from brain.util.custos import registrar
                self.opcoes["registrar"] = registrar
            except Exception:
                pass

    @property
    def ativo(self):
        return self.decidir is not None

    def perguntar(self, state, perguntas, detalhe, contexto=None):
        """-> respostas normalizadas ({id: {tipo, valor, confianca…}}) ou None."""
        if not self.ativo:
            return None
        self.consultas += 1
        kw = dict(self.opcoes)
        kw.setdefault("ferramenta", FERRAMENTA_JEV)
        kw.setdefault("detalhe", detalhe)
        kw.setdefault("etapa", "variantes")
        if contexto is not None:
            kw.setdefault("contexto", contexto)
        try:
            r = self.decidir(state, perguntas, **kw) or {}
        except Exception as exc:          # o juiz nunca derruba o motor
            self._avisar("juiz indisponível (%s: %s)" % (type(exc).__name__, str(exc)[:120]))
            return None
        try:
            self.custo += float(r.get("custo") or 0.0)
        except (TypeError, ValueError):
            pass
        if not r.get("ok"):
            self._avisar("juiz sem resposta (%s)" % (str(r.get("erro") or "erro desconhecido")[:160]))
            return None
        self.respondidas += 1
        return r.get("respostas") or {}

    def _avisar(self, texto):
        if texto not in self.avisos:
            self.avisos.append(texto)

    def relatorio(self):
        return {"consultas": self.consultas, "respondidas": self.respondidas,
                "custo": round(self.custo, 6)}


def _decidir_real(state, perguntas, **kw):
    from brain.ia import jev as JEV
    return JEV.decidir(state, perguntas, **kw)


# As perguntas saem SÓ pelos construtores de `brain.ia.jev` (noul/escolha):
# montada à mão, o critério do `noul` ia como string e o Jev devolvia HTTP 400
# `invalid_type` («esperava objeto em questions.retake») — bancada DEPOIMENTOS 25/09.
def _pergunta_noul():
    from brain.ia import jev as JEV
    return JEV.noul(INSTR_NOUL, {"true": CRIT_NOUL, "false": CRIT_NOUL_NAO})


def _pergunta_choice(chaves):
    from brain.ia import jev as JEV
    return JEV.escolha(INSTR_CHOICE, dict((k, "version %s" % k) for k in chaves))


# ============================================================= pares
def _texto(u, palavras):
    if palavras is not None:
        pal = palavras[int(u["i0"]):int(u["i1"])]
        t = " ".join(str(w.get("word") or "").strip() for w in pal if isinstance(w, dict)).strip()
        if t:
            return t
    return str(u.get("texto") or "")


def _info(u, palavras, lex):
    """Tokens e flags de uma unidade (com as palavras do take quando houver)."""
    pal = palavras[int(u["i0"]):int(u["i1"])] if palavras is not None else u.get("texto")
    toks = tokens(pal, lex)
    flags = set(u.get("flags") or [])
    return {"u": u, "toks": toks, "flags": flags, "texto": _texto(u, palavras),
            "fecha": bool(u.get("fecha")), "incompleta": "incompleta" in flags,
            "reticencias": reticencias(_texto(u, palavras)),
            "membro": bool(toks) and "pista_retake" not in flags and "outra_voz" not in flags,
            "in": U._num(u.get("in")), "out": U._num(u.get("out"))}


def reticencias(texto):
    """Termina em «...»/«…»: a pessoa deixou a frase no ar (o ASR põe
    reticências quando a voz some) — não conta como frase fechada."""
    t = str(texto or "").rstrip().rstrip("\"'”’)»")
    return t.endswith("...") or t.endswith("…")


def _abandonada(ia):
    return ia["incompleta"] or not ia["fecha"] or ia["reticencias"]


def _completa(ia):
    return ia["fecha"] and not ia["incompleta"] and not ia["reticencias"]


def _avaliar_par(ia, ib, pista_entre):
    """Regras determinísticas de um par. -> (motivo|None, sim, cinza: bool).
    motivo ∈ lista|similar|recomeco|pista; cinza = zona cinzenta sem regra."""
    ta, tb = ia["toks"], ib["toks"]
    sim = _sim_toks(ta, tb)
    pre = _prefixo_toks(ta, tb)
    # proteção contra lista: as duas fecham, parecidas só no começo (as duas
    # seguem além do começo comum e terminam diferente; se uma é o começo da
    # outra, é extensão, não lista)
    if not pista_entre and _completa(ia) and _completa(ib) and sim < SIM_LISTA             and pre >= 1 and len(ta) > pre and len(tb) > pre and _sufixo_toks(ta, tb) == 0:
        return "lista", sim, False
    curtas = len(ta) < MIN_TOKENS_SIM or len(tb) < MIN_TOKENS_SIM
    if sim >= SIM_FORTE and not curtas:
        return "similar", sim, False
    if _abandonada(ia) and len(ta) >= 2 and pre >= min(PREFIXO_RECOMECO, len(ta)) and len(tb) >= 2:
        return "recomeco", sim, False
    if pista_entre and sim >= SIM_PISTA and not curtas:
        return "pista", sim, False
    return None, sim, bool(SIM_CINZA_MIN <= sim < SIM_FORTE and not curtas)


class _Uniao(object):
    def __init__(self):
        self.pai = {}

    def achar(self, x):
        self.pai.setdefault(x, x)
        while self.pai[x] != x:
            self.pai[x] = self.pai[self.pai[x]]
            x = self.pai[x]
        return x

    def unir(self, a, b):
        ra, rb = self.achar(a), self.achar(b)
        if ra != rb:
            if rb < ra:
                ra, rb = rb, ra
            self.pai[rb] = ra

    def grupos(self):
        por = {}
        for x in list(self.pai):
            por.setdefault(self.achar(x), []).append(x)
        return sorted((sorted(g) for g in por.values() if len(g) > 1), key=lambda g: g[0])


def _pares_no_take(infos, chave):
    """Pares de UM take: (aceitos, cinzentos, listas), com as chaves `chave(k)`.

    Enumeração: se A–B e B–C são lista, A–C também é, mesmo que A e C sejam
    quase iguais («… apoio da família. / … dos amigos. / … da comunidade.»)."""
    brutos = []
    n = len(infos)
    for i in range(n):
        if not infos[i]["membro"]:
            continue
        for j in range(i + 1, min(n, i + JANELA_UNIDADES + 1)):
            if infos[j]["in"] - infos[i]["out"] > JANELA_S:
                break
            if not infos[j]["membro"]:
                continue
            pista = any("pista_retake" in infos[k]["flags"] for k in range(i + 1, j))
            motivo, sim, cinza = _avaliar_par(infos[i], infos[j], pista)
            brutos.append((i, j, motivo, sim, cinza))
    lista = set((i, j) for i, j, motivo, _s, _c in brutos if motivo == "lista")

    def enumeracao(i, j):
        return any((i, m) in lista and (m, j) in lista for m in range(i + 1, j))

    pares, cinzas, listas = [], [], []
    for i, j, motivo, sim, cinza in brutos:
        reg = {"a": chave(i), "b": chave(j), "sim": sim}
        if motivo == "lista":
            if sim >= SIM_CINZA_MIN:        # lista de frases que nem se parecem não interessa
                listas.append(reg)
        elif (motivo == "similar" or cinza) and enumeracao(i, j):
            reg["enumeracao"] = True
            listas.append(reg)
        elif motivo:
            reg["motivo"] = motivo
            pares.append(reg)
        elif cinza:
            reg["_textos"] = (infos[i]["texto"], infos[j]["texto"])
            cinzas.append(reg)
    return pares, cinzas, listas


def _fechar(pares, cinzas, listas, juiz):
    """Junta os pares em grupos. Zona cinzenta: com juiz, pergunta `noul` só
    para o par que ainda não está no mesmo grupo (instrução em inglês; state =
    as duas unidades); sem juiz ou com erro, vira `talvez`."""
    uf = _Uniao()
    for p in pares:
        uf.unir(p["a"], p["b"])
    pares = list(pares)
    talvez = []
    for c in cinzas:
        textos = c.pop("_textos", ("", ""))
        if uf.achar(c["a"]) == uf.achar(c["b"]):
            continue
        if juiz is not None and juiz.ativo:
            resp = juiz.perguntar({"A": textos[0], "B": textos[1]}, {"retake": _pergunta_noul()},
                                  "agrupar variantes", {"a": _rotulo(c["a"]), "b": _rotulo(c["b"])})
            v = None
            if resp is not None:
                try:
                    v = float((resp.get("retake") or {}).get("valor"))
                except (TypeError, ValueError):
                    juiz._avisar("juiz sem resposta legível para um par da zona cinzenta")
            if v is not None:
                if v >= LIMIAR_JEV_NOUL:
                    novo = dict(c, motivo="jev", jev=round(v, 4))
                    pares.append(novo)
                    uf.unir(c["a"], c["b"])
                continue          # o juiz disse que não: nem «talvez»
        talvez.append(c)
    grupos = uf.grupos()
    talvez = [z for z in talvez if uf.achar(z["a"]) != uf.achar(z["b"])]
    return {"grupos": grupos, "pares": pares, "talvez": talvez, "listas": listas}


def _rotulo(x):
    return "%d:%d" % x if isinstance(x, tuple) else x


def grupos_no_take(unidades, jev=None, palavras=None, lexico=None):
    """Variantes dentro de um take. `unidades` = saída de `segmentar`;
    `palavras` (opcional) = `take["palavras"]` para tirar os vícios marcados.

    -> {"grupos": [[k, ...]], "pares": [{a, b, sim, motivo}], "talvez":
        [{a, b, sim}], "listas": [{a, b, sim}], "jev": {consultas, respondidas,
        custo}, "avisos": []}  (k = índice da unidade)."""
    lex = U.carregar_lexico(lexico)
    juiz = _Juiz(jev)
    infos = [_info(u, palavras, lex) for u in (unidades or [])]
    pares, cinzas, listas = _pares_no_take(infos, lambda k: k)
    saida = _fechar(pares, cinzas, listas, juiz)
    saida.update(jev=juiz.relatorio(), avisos=list(juiz.avisos))
    return saida


# ============================================================= entre takes
def unidades_do_take(take, lexico=None):
    """`take["unidades"]` se cobrirem todas as palavras; senão segmenta."""
    palavras = take.get("palavras") or []
    us = take.get("unidades")
    if isinstance(us, list) and U.cobre_tudo(us, len(palavras)):
        return us
    return U.segmentar(palavras, take.get("pausas"), lexico)


def _vizinhos(takes, fonte, entre_arquivos):
    """Pares de takes (p, q) a comparar: mesma fonte (≤ 3 adiante, ≤ 60 s) e,
    com `entre_arquivos`, último de um arquivo × primeiro do seguinte."""
    por_fonte, ordem_fontes = {}, []
    for t, tk in enumerate(takes):
        if not isinstance(tk, dict):
            continue
        src = tk.get("src")
        if fonte is not None and src != fonte:
            continue
        if src not in por_fonte:
            por_fonte[src] = []
            ordem_fontes.append(src)
        por_fonte[src].append(t)
    pares = []
    for src in ordem_fontes:
        idx = sorted(por_fonte[src], key=lambda t: (U._num(takes[t].get("in")), t))
        for a in range(len(idx)):
            for b in range(a + 1, min(len(idx), a + JANELA_TAKES + 1)):
                p, q = idx[a], idx[b]
                if U._num(takes[q].get("in")) - U._num(takes[p].get("out")) > JANELA_S:
                    break
                pares.append((p, q, False))
    if entre_arquivos and fonte is None:
        for s0, s1 in zip(ordem_fontes, ordem_fontes[1:]):
            ult = max(por_fonte[s0], key=lambda t: (U._num(takes[t].get("in")), t))
            pri = min(por_fonte[s1], key=lambda t: (U._num(takes[t].get("in")), t))
            pares.append((ult, pri, True))
    return pares


def _pares_entre(takes, infos_de, fonte=None, entre_arquivos=False):
    """Pares na emenda entre takes: (aceitos, cinzentos, listas), membros (t, k)."""
    pares, cinzas, listas = [], [], []
    for p, q, arquivos in _vizinhos(takes, fonte, entre_arquivos):
        ia_s, ib_s = infos_de(p), infos_de(q)
        if not ia_s or not ib_s:
            continue
        cauda = list(range(max(0, len(ia_s) - BORDA_UNIDADES), len(ia_s)))
        cabeca = list(range(0, min(BORDA_UNIDADES, len(ib_s))))
        for ka in cauda:
            if not ia_s[ka]["membro"]:
                continue
            for kb in cabeca:
                if not ib_s[kb]["membro"]:
                    continue
                pista = any("pista_retake" in ia_s[k]["flags"] for k in range(ka + 1, len(ia_s))) or                     any("pista_retake" in ib_s[k]["flags"] for k in range(0, kb))
                motivo, sim, cinza = _avaliar_par(ia_s[ka], ib_s[kb], pista)
                reg = {"a": (p, ka), "b": (q, kb), "sim": sim}
                if arquivos:
                    reg["entre_arquivos"] = True
                if motivo == "lista":
                    if sim >= SIM_CINZA_MIN:
                        listas.append(reg)
                elif motivo:
                    reg["motivo"] = motivo
                    pares.append(reg)
                elif cinza:
                    reg["_textos"] = (ia_s[ka]["texto"], ib_s[kb]["texto"])
                    cinzas.append(reg)
    return pares, cinzas, listas


def _infos_por_take(takes, lex):
    cache = {}

    def infos_de(t):
        if t not in cache:
            tk = takes[t]
            cache[t] = [_info(u, tk.get("palavras") or [], lex) for u in unidades_do_take(tk, lex)]
        return cache[t]
    return infos_de


def grupos_entre_takes(takes, fonte=None, jev=None, lexico=None, entre_arquivos=False):
    """Variantes na emenda entre takes (ver docstring do módulo). `fonte` limita
    a um `src`. -> mesmo formato de `grupos_no_take`, com membros `(t, k)`
    (índice do take no manifesto, índice da unidade)."""
    lex = U.carregar_lexico(lexico)
    juiz = _Juiz(jev)
    takes = takes or []
    pares, cinzas, listas = _pares_entre(takes, _infos_por_take(takes, lex), fonte, entre_arquivos)
    saida = _fechar(pares, cinzas, listas, juiz)
    saida.update(jev=juiz.relatorio(), avisos=list(juiz.avisos))
    return saida


# ============================================================= nota
def membro(take, k, t=0, unidades=None, lexico=None):
    """Membro de grupo a partir do take: {id, t, k, unidade, palavras, pausas,
    fonte, ordem}. `palavras` = só as da unidade."""
    us = unidades if unidades is not None else unidades_do_take(take, lexico)
    u = us[k]
    pal = (take.get("palavras") or [])[int(u["i0"]):int(u["i1"])]
    return {"id": "%d:%d" % (t, k), "t": t, "k": k, "unidade": u, "palavras": pal,
            "pausas": take.get("pausas") or [], "fonte": take.get("src"), "ordem": t}


def _in(m):
    return U._num((m.get("unidade") or {}).get("in"))


def ordem_temporal(grupo):
    """Membros do mais antigo ao mais novo: mesma fonte → `in`; fontes
    diferentes → ordem do manifesto (menor `ordem` do take daquela fonte)."""
    pos_fonte = {}
    for m in grupo:
        f = m.get("fonte")
        o = m.get("ordem", 0)
        pos_fonte[f] = min(pos_fonte.get(f, o), o)
    return sorted(grupo, key=lambda m: (pos_fonte.get(m.get("fonte"), 0), _in(m), m.get("ordem", 0),
                                        U._num((m.get("unidade") or {}).get("i0"))))


def _conteudo(toks, lex):
    funcionais = set(U.normalizar(x) for x in lex.get("funcionais_fim") or [])
    return set(t for t in toks if t not in funcionais)


def _eventos_disfluencia(m, lex):
    formas, rx = _hesitacoes(lex)
    pal = [w for w in m.get("palavras") or [] if isinstance(w, dict)]
    vicios = 0
    for w in pal:
        if w.get("vicio") and not _marca_propria(w):
            vicios += 1
            continue
        n = U.normalizar(w.get("word"))
        if n and (n in formas or (rx is not None and rx.match(n))):
            vicios += 1
    pausas = 0
    for a, b in zip(pal, pal[1:]):
        if U._num(b.get("start")) - U._num(a.get("end")) >= PAUSA_HESITACAO_S:
            pausas += 1
    u = m.get("unidade") or {}
    a, b = U._num(u.get("in")), U._num(u.get("out"))
    for p in m.get("pausas") or []:
        if isinstance(p, dict):
            pa, pb = U._num(p.get("start"), None), U._num(p.get("end"), None)
            if pa is not None and pb is not None and pa > a + 0.05 and pb < b - 0.05 \
                    and pb - pa >= PAUSA_HESITACAO_S:
                pausas += 1
    return vicios, pausas


def _num_toks(m, lex):
    return len(tokens(m.get("palavras") or (m.get("unidade") or {}).get("texto"), lex))


def partes(m, grupo=None, lexico=None):
    """Parcelas da nota (cada uma em [0, 1]) e a nota ponderada."""
    lex = U.carregar_lexico(lexico)
    grupo = list(grupo) if grupo else [m]
    u = m.get("unidade") or {}
    flags = set(u.get("flags") or [])
    if "incompleta" in flags:
        completude = 0.0
    elif u.get("fecha") and not reticencias(_texto_membro(m)):
        completude = 1.0
    else:
        completude = COMPLETUDE_ABERTA
    dur = max(DUR_MIN_S, U._num(u.get("out")) - U._num(u.get("in")))
    vicios, pausas = _eventos_disfluencia(m, lex)
    fluencia = max(0.0, 1.0 - ((vicios + pausas) / dur) / TAXA_DISFLUENCIA_MAX)
    notas = [U._num(w.get("score"), None) for w in m.get("palavras") or []
             if isinstance(w, dict) and w.get("score") is not None]
    notas = [min(1.0, max(0.0, x)) for x in notas if x is not None]
    asr = sum(notas) / len(notas) if notas else ASR_NEUTRO
    meu = _conteudo(tokens(m.get("palavras") or u.get("texto"), lex), lex)
    todos = set()
    for g in grupo:
        todos |= _conteudo(tokens(g.get("palavras") or (g.get("unidade") or {}).get("texto"), lex), lex)
    cobertura = (len(meu & todos) / float(len(todos))) if todos else 1.0
    ordem = [g.get("id") for g in ordem_temporal(grupo)]
    if len(ordem) <= 1 or m.get("id") not in ordem:
        ultima = 1.0
    else:
        ultima = ordem.index(m.get("id")) / float(len(ordem) - 1)
    nota = (PESO_COMPLETUDE * completude + PESO_FLUENCIA * fluencia + PESO_ASR * asr
            + PESO_COBERTURA * cobertura + PESO_ULTIMA * ultima)
    return {"completude": round(completude, 4), "fluencia": round(fluencia, 4),
            "asr": round(asr, 4), "cobertura": round(cobertura, 4), "ultima": round(ultima, 4),
            "vicios": vicios, "pausas": pausas, "score": round(nota, 4)}


def score(m, grupo=None, lexico=None):
    """Nota do membro em [0, 1] (ver `partes`)."""
    return partes(m, grupo, lexico)["score"]


# ============================================================= escolha
def _fmt(x):
    return ("%.2f" % x).replace(".", ",")


def escolher(grupo, jev=None, lexico=None):
    """Qual variante fica. `grupo` = lista de membros (ver `membro`).

    -> {"escolhida": id, "criterio": "unica"|"score"|"jev"|"ultima",
        "motivo": texto, "ranking": [{id, rank, score, partes, veto}],
        "jev": {consultas, respondidas, custo}, "avisos": []}"""
    lex = U.carregar_lexico(lexico)
    juiz = _Juiz(jev)
    grupo = [m for m in (grupo or []) if isinstance(m, dict)]
    if not grupo:
        return {"escolhida": None, "criterio": None, "motivo": "grupo vazio", "ranking": [],
                "jev": juiz.relatorio(), "avisos": []}
    pts = {m["id"]: partes(m, grupo, lex) for m in grupo}
    veto = {m["id"]: None for m in grupo}
    completas = [m for m in grupo if pts[m["id"]]["completude"] > 0.0]
    if completas:
        for m in grupo:
            if pts[m["id"]]["completude"] == 0.0:
                veto[m["id"]] = "incompleta"
    livres = [m for m in grupo if veto[m["id"]] is None]
    if any(_num_toks(m, lex) >= 2 for m in livres):
        for m in livres:
            if _num_toks(m, lex) < 2:
                veto[m["id"]] = "uma_palavra"
    elegiveis = [m for m in grupo if veto[m["id"]] is None] or list(grupo)
    tempo = [m["id"] for m in ordem_temporal(grupo)]
    elegiveis.sort(key=lambda m: (-pts[m["id"]]["score"], -tempo.index(m["id"])))
    topo = elegiveis[0]
    empatados = [m for m in elegiveis if pts[topo["id"]]["score"] - pts[m["id"]]["score"] < DELTA_EMPATE]
    if len(grupo) == 1:
        escolhida, criterio, motivo = topo, "unica", "sem variante"
    elif len(empatados) < 2:
        escolhida, criterio = topo, "score"
        seg = elegiveis[1] if len(elegiveis) > 1 else None
        if seg is not None:
            motivo = "maior nota (%s × %s)" % (_fmt(pts[topo["id"]]["score"]), _fmt(pts[seg["id"]]["score"]))
        else:
            motivo = "a única sem veto (%s)" % ", ".join(sorted(set(v for v in veto.values() if v)))
    else:
        em_ordem = [m for m in ordem_temporal(empatados)]
        delta = pts[topo["id"]]["score"] - min(pts[m["id"]]["score"] for m in empatados)
        escolhida, criterio = em_ordem[-1], "ultima"
        motivo = "empate (Δ %s): a última" % _fmt(delta)
        if juiz.ativo:
            chaves = [chr(ord("a") + n) for n in range(len(em_ordem))]
            state = {"versions": {c: _texto_membro(m) for c, m in zip(chaves, em_ordem)}}
            resp = juiz.perguntar(state, {"melhor": _pergunta_choice(chaves)}, "desempate de variantes",
                                  {"membros": [m["id"] for m in em_ordem]})
            r = (resp or {}).get("melhor") if resp is not None else None
            if isinstance(r, dict) and r.get("valor") in chaves:
                conf = r.get("confianca")
                if conf is None:
                    conf = (r.get("probabilidades") or {}).get(r["valor"])
                try:
                    conf = float(conf)
                except (TypeError, ValueError):
                    conf = None
                if conf is not None and conf >= CONF_JEV_CHOICE:
                    escolhida = em_ordem[chaves.index(r["valor"])]
                    criterio = "jev"
                    motivo = "empate (Δ %s): juiz escolheu (conf %s)" % (_fmt(delta), _fmt(conf))
                else:
                    motivo = "empate (Δ %s): juiz inseguro (conf %s), fica a última" % (
                        _fmt(delta), _fmt(conf) if conf is not None else "?")
            elif resp is not None:
                motivo = "empate (Δ %s): juiz sem escolha legível, fica a última" % _fmt(delta)
                juiz._avisar("juiz sem escolha legível no desempate")
            else:
                motivo = "empate (Δ %s): juiz falhou, fica a última" % _fmt(delta)
    resto = [m for m in grupo if m is not escolhida]
    resto.sort(key=lambda m: (veto[m["id"]] is not None, -pts[m["id"]]["score"], -tempo.index(m["id"])))
    ranking = []
    for n, m in enumerate([escolhida] + resto, 1):
        ranking.append({"id": m["id"], "rank": n, "score": pts[m["id"]]["score"],
                        "partes": pts[m["id"]], "veto": veto[m["id"]]})
    return {"escolhida": escolhida["id"], "criterio": criterio, "motivo": motivo,
            "ranking": ranking, "jev": juiz.relatorio(), "avisos": list(juiz.avisos)}


def _texto_membro(m):
    pal = m.get("palavras") or []
    t = " ".join(str(w.get("word") or "").strip() for w in pal if isinstance(w, dict)).strip()
    return t or str((m.get("unidade") or {}).get("texto") or "")


# ============================================================= manifesto
def limpar_marcas(palavras):
    """Desfaz as marcas deste módulo (`vicio_regra` var.*), devolvendo o carimbo
    anterior guardado em `var_antes`. Idempotente."""
    for w in palavras or []:
        if not isinstance(w, dict) or not _marca_propria(w):
            continue
        for c in CAMPOS_MARCA:
            w.pop(c, None)
        antes = w.pop("var_antes", None)
        if isinstance(antes, dict):
            for c in CAMPOS_MARCA:
                if c in antes:
                    w[c] = antes[c]


def _marcar_reinicio(palavras, corta):
    n = 0
    for w in palavras:
        if not isinstance(w, dict) or (w.get("vicio") and not _marca_propria(w)):
            continue       # a limpeza já cortou: fica como está
        antes = {c: w[c] for c in CAMPOS_MARCA if c in w}
        if antes:
            w["var_antes"] = antes
        for c in CAMPOS_MARCA:
            w.pop(c, None)
        w["vicio_tipo"] = "reinicio"
        w["vicio_conf"] = CONF_REINICIO
        w["vicio_regra"] = REGRA_REINICIO
        w["vicio" if corta else "marcador"] = True
        n += 1
    return n


def _corta_reinicio(perfil, lex):
    try:
        from brain.falas import limpeza
        return "reinicio" in limpeza.perfil_de(perfil, lex)["cortar"]
    except Exception:
        return str(perfil or "natural") != "verbatim"


def agrupar(takes, jev=None, lexico=None, entre_arquivos=False, so_no_take=False):
    """Grupos de variantes do manifesto inteiro (dentro de cada take ∪ entre
    takes). -> {"grupos": [[(t, k), ...]], "pares", "talvez", "listas", "jev",
    "avisos"}. Membros `(t, k)`. `so_no_take=True` não olha a emenda entre
    takes (o pipeline agrupa takes inteiros por conta própria)."""
    lex = U.carregar_lexico(lexico)
    juiz = _Juiz(jev)
    takes = takes or []
    infos_de = _infos_por_take(takes, lex)
    pares, cinzas, listas = [], [], []
    for t, tk in enumerate(takes):
        if not isinstance(tk, dict):
            continue
        p, c, ls = _pares_no_take(infos_de(t), lambda k, t=t: (t, k))
        pares += p
        cinzas += c
        listas += ls
    if not so_no_take:
        p, c, ls = _pares_entre(takes, infos_de, None, entre_arquivos)
        pares += p
        cinzas += c
        listas += ls
    saida = _fechar(pares, cinzas, listas, juiz)
    saida.update(jev=juiz.relatorio(), avisos=list(juiz.avisos))
    return saida


def aplicar_no_manifesto(man, opcoes=None):
    """Cópia do manifesto de fala com as variantes anotadas em TODOS os takes.

    `opcoes`: `jev` (ver docstring do módulo), `lexico`, `perfil` (padrão =
    `man["limpeza"]["perfil"]` ou natural; decide `vicio` × `marcador` do
    reinício), `entre_arquivos` (bool), `progresso(k, n)`; aditivos:
    `jev_escolha` (juiz só do desempate — ausente/None = o mesmo `jev`; é o
    «auto» do pipeline: agrupa sem juiz e desempata com ele) e `so_no_take`
    (bool: só variantes DENTRO de cada take).
    Garante `take["unidades"]` (segmenta se faltar), apaga as anotações e
    marcas antigas deste módulo e refaz tudo: idempotente. Não mexe em
    texto/in/out/tempos/pilha/ordem. -> (novo, relatorio)"""
    opcoes = dict(opcoes or {})
    lex = U.carregar_lexico(opcoes.get("lexico"))
    perfil = opcoes.get("perfil") or ((man or {}).get("limpeza") or {}).get("perfil") or "natural"
    corta = _corta_reinicio(perfil, lex)
    juiz = _Juiz(opcoes.get("jev"))
    juiz_esc = _Juiz(opcoes["jev_escolha"]) if opcoes.get("jev_escolha") is not None else juiz
    novo = copy.deepcopy(man or {})
    takes = novo.get("takes") or []
    rel = {"takes": 0, "unidades": 0, "grupos": 0, "no_take": 0, "entre_takes": 0,
           "variacoes": 0, "reinicio_palavras": 0, "talvez": 0, "listas": 0,
           "criterios": {}, "jev": {}, "avisos": [], "decisoes": []}
    for tk in takes:
        if not isinstance(tk, dict):
            continue
        limpar_marcas(tk.get("palavras"))
        tk["unidades"] = [dict(u) for u in unidades_do_take(tk, lex)]
        for u in tk["unidades"]:
            for c in CAMPOS_UNIDADE:
                u.pop(c, None)
        rel["takes"] += 1
        rel["unidades"] += len(tk["unidades"])
    ag = agrupar(takes, juiz, lex, bool(opcoes.get("entre_arquivos")),
                 so_no_take=bool(opcoes.get("so_no_take")))
    rel["listas"] = len(ag["listas"])
    progresso = opcoes.get("progresso")
    no_grupo = set()
    for n, g in enumerate(ag["grupos"], 1):
        if callable(progresso):
            progresso(n, len(ag["grupos"]))
        membros = [membro(takes[t], k, t, takes[t]["unidades"], lex) for t, k in g]
        esc = escolher(membros, juiz_esc, lex)
        gid = "v%d" % n
        por_id = {m["id"]: m for m in membros}
        vencedora = por_id[esc["escolhida"]]
        rel["grupos"] += 1
        rel["no_take" if len(set(t for t, _ in g)) == 1 else "entre_takes"] += 1
        rel["criterios"][esc["criterio"]] = rel["criterios"].get(esc["criterio"], 0) + 1
        for r in esc["ranking"]:
            m = por_id[r["id"]]
            u = takes[m["t"]]["unidades"][m["k"]]
            escolhida = r["id"] == esc["escolhida"]
            u["grupo_variante"] = gid
            u["papel"] = "escolhida" if escolhida else "variacao"
            u["rank"] = r["rank"]
            u["score"] = r["score"]
            u["criterio"] = esc["criterio"]
            u["motivo"] = esc["motivo"] if escolhida else (
                ("vetada: %s" % r["veto"]) if r["veto"] else "variante de %s" % vencedora["unidade"]["id"])
            no_grupo.add((m["t"], m["k"]))
            if not escolhida:
                rel["variacoes"] += 1
                if m["t"] == vencedora["t"]:
                    pal = (takes[m["t"]].get("palavras") or [])[int(u["i0"]):int(u["i1"])]
                    rel["reinicio_palavras"] += _marcar_reinicio(pal, corta)
        rel["decisoes"].append({"grupo": gid, "membros": [r["id"] for r in esc["ranking"]],
                                "escolhida": esc["escolhida"], "criterio": esc["criterio"],
                                "scores": [r["score"] for r in esc["ranking"]]})
    for t, tk in enumerate(takes):
        if not isinstance(tk, dict):
            continue
        for k, u in enumerate(tk["unidades"]):
            if (t, k) in no_grupo:
                continue
            u["grupo_variante"] = None
            u["papel"] = "unica"
            u["rank"] = None
            u["score"] = score(membro(tk, k, t, tk["unidades"], lex), None, lex)
    for z in ag["talvez"]:
        (ta, ka), (tb, kb) = z["a"], z["b"]
        ub = takes[tb]["unidades"][kb]
        if ub.get("papel") == "unica" and "talvez_variante_de" not in ub:
            ub["talvez_variante_de"] = takes[ta]["unidades"][ka]["id"] if ta == tb else \
                "%d:%s" % (ta, takes[ta]["unidades"][ka]["id"])
            rel["talvez"] += 1
    juizes = [juiz] if juiz_esc is juiz else [juiz, juiz_esc]
    rel["jev"] = {"consultas": sum(j.consultas for j in juizes),
                  "respondidas": sum(j.respondidas for j in juizes),
                  "custo": round(sum(j.custo for j in juizes), 6)}
    rel["avisos"] = []
    for j in juizes:
        rel["avisos"] += [a for a in j.avisos if a not in rel["avisos"]]
    novo["variantes"] = {"versao": VERSAO, "jev": bool(rel["jev"]["respondidas"]),
                         "entre_arquivos": bool(opcoes.get("entre_arquivos")),
                         "grupos": rel["grupos"], "talvez": rel["talvez"]}
    return novo, rel
