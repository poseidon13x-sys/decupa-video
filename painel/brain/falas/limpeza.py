# -*- coding: utf-8 -*-
"""Limpeza de vícios da fala (fala 2.0, N1) — regras determinísticas + perfis.

`marcar_take(take, perfil, lexico=None, jev=None, opcoes=None)` carimba as
palavras de UM take e devolve um relatório. Cada palavra detectada recebe
`vicio_tipo`, `vicio_conf`, `vicio_regra` e EXATAMENTE UM de:

- `vicio: true`    — o perfil corta esse tipo E a confiança ≥ limiar do perfil
                     (é o que o botão «tirar vícios» da FALAS risca);
- `marcador: true` — detectado, mas o perfil mantém (a FALAS só destaca).

Palavra não detectada fica sem nenhum desses campos. Idempotente: as marcas
antigas (inclusive o `vicio` da regra de 0,30 s do pipeline) são limpas antes.
Nunca toca `word/start/end/score/fora`, o texto, os tempos nem a pilha.

Regras (id → tipo, confiança típica):
  hes.lexico       hesitação inequívoca do léxico («éé», «hum», «ãh»…)       0,95
  hes.isolada      «é/eh/ã/ah» com vão ≥ 0,12 s ou vírgula dos dois lados     0,72–0,85
  hes.alongada     «é/e/a/o» ≥ 0,30 s seguido de vão                          0,60–0,85
  hes.compat_030   a regra antiga (n1_vad_fillers: léxico + isolado 0,30 s)   0,90
  rep.imediata     1–4 palavras repetidas com vão ≤ 0,8 s; fica a última      0,72–0,90
  rep.enfase       repetição de ênfase («muito muito») — só marcador          0,40
  frag.prefixo     fragmento < 0,2 s (ou «pro-») prefixo da próxima            0,78–0,90
  rei.ngrama       n-grama ≥ 3 repetido em ≤ 15 palavras sem ponto final      0,60–0,82
  rep.reparo       reparando + interregno («quer dizer», «ou melhor», «não,»)  0,78–0,85
  pista.retake     «peraí», «deixa eu falar de novo»…                         0,80–0,90
  mrc.abertura     «então/aí/bom,/olha,…» abrindo a unidade                   0,80
  mrc.fim          «né», «sabe?», «entendeu?», «tá?» fechando a unidade       0,72–0,85
  mrc.meio         «né», «tipo», «assim,» no meio                             0,75–0,80
  mrc.repetido     «aí/daí/então» conectivo ≥ 3× em 10 s                      0,78
  reg.regionalismo «uai», «bah», «pô», «cara,»…                               0,80–0,85
  voz.outra        palavra de outro falante que não o dominante do take       0,80–0,92

Conflito na mesma palavra: vence a hesitação garantida (hes.lexico /
hes.compat_030), depois a detecção FIRME (conf ≥ 0,70), depois a de maior
prioridade do tipo, depois a de maior confiança. Travas: «a gente»,
números e nomes próprios nunca são vício (um trecho de várias palavras que
contém um deles vira só marcador — nunca corte parcial); N1 nunca corta mais
de 50 % das palavras de uma unidade (hesitação inequívoca — hes.lexico /
hes.compat_030 — não conta; unidade inteira detectada é pura disfluência e
não trava), rebaixando a marcador os trechos de menor confiança.

`aplicar_no_manifesto(man, perfil, opcoes)` → `(novo, relatorio)` faz o mesmo
em todos os takes de uma cópia do manifesto e grava `limpeza{versao, perfil,
lexico, jev, regionalismos}` no topo (aditivo).

Juiz (opcional, `jev`): função `jev(pedidos) -> [prob|None, ...]` chamada UMA
vez por take com as detecções ambíguas (tipo que o perfil corta e 0,5 ≤ conf <
limiar). Cada pedido: `{id, unidade, trecho, palavra, indice_na_unidade, tipo,
regra, conf}`; a resposta, alinhada, é a probabilidade de a palavra ser vício
a cortar. Com resposta, `vicio_conf` vira a probabilidade e a regra ganha
`+jev`. Erro do juiz nunca derruba a limpeza (vira aviso no relatório).
"""
from __future__ import annotations

import copy
import json
import math
import re

from brain.editar import roteiro_fala
from brain.falas import ids as _ids
from brain.falas import unidades as U
from brain.narrativa import n1_vad_fillers as _N1

VERSAO = 1
FIRME = 0.70
CONF_MIN_JEV = 0.50
VAO_ISOLA_S = 0.12
ALONGADA_S = 0.30
FRAG_S = 0.20
REP_VAO_S = 0.80
REI_N = 3
REI_JANELA = 15
TRAVA_FRACAO = 0.5
CAMPOS = ("vicio", "marcador", "vicio_tipo", "vicio_conf", "vicio_regra")
GARANTIDAS = ("hes.lexico", "hes.compat_030")
PRIORIDADE = {"pista": 90, "reparo": 80, "reinicio": 70, "fragmento": 60, "repeticao": 50,
              "hesitacao": 40, "alongamento": 40, "marcador": 30, "outra_voz": 25,
              "regionalismo": 20}
_PONT_DEPOIS = re.compile(r"[,.;:!?…\-–—]+[\"'”’)]*$")
_PONT_ANTES = re.compile(r"[,.;:!?…]+[\"'”’)]*$")
_RE_DIGITO = re.compile(r"\d")

normalizar = U.normalizar
carregar_lexico = U.carregar_lexico


# ------------------------------------------------------------------ contexto
class _Ctx(object):
    """Visão pré-calculada das palavras de um take (tokens, vãos, unidades)."""

    def __init__(self, palavras, unidades, lex):
        self.p = palavras
        self.n = n = len(palavras)
        self.raw = [str(w.get("word") or "").strip() for w in palavras]
        self.tok = [normalizar(r) for r in self.raw]
        self.ini = [U._num(w.get("start")) for w in palavras]
        self.fim = [U._num(w.get("end")) for w in palavras]
        self.dur = [max(0.0, self.fim[i] - self.ini[i]) for i in range(n)]
        self.vao_antes = [math.inf] + [max(0.0, self.ini[i] - self.fim[i - 1]) for i in range(1, n)]
        self.vao_depois = [max(0.0, self.ini[i + 1] - self.fim[i]) for i in range(n - 1)] + [math.inf]
        self.final = [bool(roteiro_fala.FIM_FRASE.search(r)) for r in self.raw]
        self.pont = [bool(_PONT_DEPOIS.search(r)) for r in self.raw]
        self.virgula = [r.endswith(",") or r.endswith(";") or r.endswith(":") for r in self.raw]
        self.unidades = unidades
        self.dono = U.unidade_de_cada_palavra(unidades, n)
        self.u_ini = [False] * n
        for u in unidades:
            if 0 <= int(u["i0"]) < n:
                self.u_ini[int(u["i0"])] = True
        self.lex = lex
        self.excecao = self._excecoes(lex)
        self.protegido = self._protegidos(lex)

    # separação real (vão) e por pontuação, dos dois lados
    def gap_antes(self, i):
        return self.vao_antes[i] >= VAO_ISOLA_S

    def gap_depois(self, i):
        return self.vao_depois[i] >= VAO_ISOLA_S

    def pont_antes(self, i):
        return i > 0 and bool(_PONT_ANTES.search(self.raw[i - 1]))

    def sep_antes(self, i):
        return i == 0 or self.gap_antes(i) or self.pont_antes(i)

    def sep_depois(self, i):
        return i == self.n - 1 or self.gap_depois(i) or self.pont[i]

    def _excecoes(self, lex):
        cobre = [False] * self.n
        grams = U.ngramas(lex.get("excecoes"))
        for k in range(self.n):
            g = U.casa_no_inicio(self.tok, k, grams)
            if g:
                for j in range(k, min(self.n, k + len(g))):
                    cobre[j] = True
        return cobre

    def _formas_lexicais(self, lex):
        formas = set()
        cls = lex.get("classes") or {}

        def junta(v):
            if isinstance(v, dict):
                for x in v.values():
                    junta(x)
            elif isinstance(v, list):
                for x in v:
                    if isinstance(x, str):
                        for t in x.split():
                            formas.add(normalizar(t))
        junta(cls)
        return formas

    def _protegidos(self, lex):
        prot = [False] * self.n
        pr = lex.get("protegidos") or {}
        grams = U.ngramas(pr.get("ngramas"))
        for k in range(self.n):
            g = U.casa_no_inicio(self.tok, k, grams)
            if g:
                for j in range(k, min(self.n, k + len(g))):
                    prot[j] = True
        numeros = set(normalizar(x) for x in pr.get("numeros") or [])
        formas = self._formas_lexicais(lex)
        for i in range(self.n):
            t, r = self.tok[i], self.raw[i]
            if not t:
                continue
            if _RE_DIGITO.search(r) or t in numeros:
                prot[i] = True
                continue
            # nome próprio: maiúscula fora do início de frase/unidade, fora do léxico
            inicio = self.u_ini[i] or i == 0 or self.final[i - 1]
            if (r[:1].isupper() and not inicio and len(t) > 1 and t != "eu"
                    and t not in formas):
                prot[i] = True
        return prot


class _Det(object):
    __slots__ = ("idx", "tipo", "conf", "regra", "grupo")

    def __init__(self, idx, tipo, conf, regra, grupo):
        self.idx, self.tipo, self.conf, self.regra, self.grupo = idx, tipo, conf, regra, grupo


class _Coletor(object):
    def __init__(self):
        self.dets = []
        self._g = 0

    def add(self, indices, tipo, conf, regra):
        indices = [int(i) for i in indices]
        if not indices:
            return
        self._g += 1
        for i in indices:
            self.dets.append(_Det(i, tipo, float(conf), regra, self._g))


# ------------------------------------------------------------------ regras
def _r_hesitacao(c, lex, col):
    hes = (lex.get("classes") or {}).get("hesitacao") or {}
    formas = set(normalizar(x) for x in hes.get("formas") or [])
    rx = re.compile(hes.get("regex_alongada") or r"^\b$")
    ambiguas = set(normalizar(x) for x in hes.get("ambiguas") or [])
    teto = dict((normalizar(k), float(v)) for k, v in (hes.get("conf_ambigua") or {}).items())
    alongaveis = set(normalizar(x) for x in hes.get("alongaveis") or [])
    fracas = set(normalizar(x) for x in hes.get("alongaveis_fracas") or [])
    funcionais = set(normalizar(x) for x in lex.get("funcionais_fim") or [])
    for i in range(c.n):
        t = c.tok[i]
        if not t:
            continue
        if t in formas:
            col.add([i], "hesitacao", 0.95, "hes.lexico")
            continue
        if rx.match(t):
            col.add([i], "hesitacao", 0.90, "hes.lexico")
            continue
        if c.excecao[i]:
            continue
        abre_resposta = (c.u_ini[i] and t in ("é", "eh") and c.virgula[i] and not c.gap_depois(i))
        # «É, foi lindo.» abrindo a unidade é marcador de concordância (mrc.abertura),
        # não hesitação — o perfil natural mantém
        if t in ambiguas and not abre_resposta and c.sep_antes(i) and c.sep_depois(i):
            por_vao = (i == 0 or c.gap_antes(i)) + (i == c.n - 1 or c.gap_depois(i))
            conf = {2: 0.85, 1: 0.80, 0: 0.72}[por_vao]
            conf = min(conf, teto.get(t, 1.0))
            col.add([i], "hesitacao", conf, "hes.isolada")
        if t in alongaveis and c.dur[i] >= ALONGADA_S and c.sep_depois(i):
            prox = c.tok[i + 1] if i + 1 < c.n else ""
            if t in fracas and prox not in funcionais:
                continue  # «entregar o… evento»: artigo do substantivo, nunca corta
            if c.sep_antes(i):
                conf = 0.72 if t in fracas else (0.80 if t == "e" else 0.85)
            elif t in fracas:
                continue
            else:
                conf = 0.65 if t == "e" else 0.60
            col.add([i], "hesitacao", conf, "hes.alongada")


def _r_compat(c, col):
    """A regra antiga, idêntica a `n1_vad_fillers.achar_fillers` (mesma
    normalização, mesmas listas, 0,30 s dos dois lados, ponta do take conta
    como isolada) — o que o motor antigo marcava continua vício."""
    for i, w in enumerate(c.p):
        txt = str(w.get("word") or "").strip().strip(".,!?…").lower()
        if txt in _N1.FILLERS_SEMPRE:
            col.add([i], "hesitacao", 0.90, "hes.compat_030")
            continue
        if txt in _N1.FILLERS_SE_ISOLADO:
            antes = c.fim[i - 1] if i > 0 else 0.0
            depois = c.ini[i + 1] if i + 1 < c.n else c.fim[i] + 9
            if (c.ini[i] - antes) >= _N1.PAUSA_ISOLA and (depois - c.fim[i]) >= _N1.PAUSA_ISOLA:
                col.add([i], "hesitacao", 0.90, "hes.compat_030")


def _enfase(c, lex, i, k):
    grams = set(U.ngramas(lex.get("enfase_repeticao")))
    if tuple(c.tok[i:i + k]) in grams:
        return True
    # a cópia repetida fecha a frase e a primeira terminou em pausa gráfica:
    # dobra de ênfase («Pode, pode.», «vai ser pra você, vai ser pra você.»)
    if c.pont[i + k - 1] and c.pont[i + 2 * k - 1]:
        return True
    if k == 1 and c.virgula[i]:
        t = c.tok[i]
        # lista/ênfase: «X, X e X» ou «X, X, X»
        for j in range(i + 2, min(c.n, i + 5)):
            if c.tok[j] == t and (c.tok[j - 1] == "e" or c.virgula[j - 1]):
                return True
    return False


def _r_repeticao(c, lex, col):
    hes = set(normalizar(x) for x in ((lex.get("classes") or {}).get("hesitacao") or {}).get("formas") or [])
    feito = set()
    for k in (4, 3, 2, 1):
        for i in range(0, c.n - 2 * k + 1):
            a, b = c.tok[i:i + k], c.tok[i + k:i + 2 * k]
            if a != b or not all(a):
                continue
            if all(j in feito for j in range(i, i + k)):
                continue
            if k == 1 and a[0] in hes:
                continue
            if any(c.final[j] for j in range(i, i + k)):
                continue
            if c.ini[i + k] - c.fim[i + k - 1] > REP_VAO_S:
                continue
            idx = list(range(i, i + k))
            if _enfase(c, lex, i, k):
                col.add(idx, "repeticao", 0.40, "rep.enfase")
            else:
                virg = c.virgula[i + k - 1]
                conf = 0.90 if not virg else (0.80 if k == 1 else 0.72)
                col.add(idx, "repeticao", conf, "rep.imediata")
            feito.update(idx)


def _r_fragmento(c, lex, col):
    funcionais = set(normalizar(x) for x in lex.get("funcionais_fim") or [])
    hes = set(normalizar(x) for x in ((lex.get("classes") or {}).get("hesitacao") or {}).get("formas") or [])
    for i in range(c.n):
        t, r = c.tok[i], c.raw[i]
        if not t:
            continue
        cortado = r.endswith("-") or r.endswith("…") or r.endswith("...")
        nxt = i + 1
        while nxt < c.n and c.tok[nxt] in hes:
            nxt += 1
        prox = c.tok[nxt] if nxt < c.n else ""
        prefixo = bool(prox) and prox != t and prox.startswith(t) and c.ini[nxt] - c.fim[i] <= 1.0
        if prefixo and cortado:
            col.add([i], "fragmento", 0.90, "frag.prefixo")
        elif prefixo and c.dur[i] < FRAG_S and len(t) >= 2 and t not in funcionais:
            col.add([i], "fragmento", 0.78, "frag.prefixo")
        elif r.endswith("-") and len(t) <= 8:
            # palavra cortada no meio e abandonada («tra- é um projeto»)
            col.add([i], "fragmento", 0.80, "frag.prefixo")


def _r_reinicio(c, col):
    i = 0
    while i < c.n:
        achou = False
        for j in range(i + REI_N, min(c.n - REI_N + 1, i + REI_JANELA + 1)):
            if any(c.final[x] for x in range(i, j)):
                break
            if c.tok[i:i + REI_N] != c.tok[j:j + REI_N] or not all(c.tok[i:i + REI_N]):
                continue
            m = REI_N
            while j + m < c.n and i + m < j and c.tok[i + m] == c.tok[j + m]:
                m += 1
            if j - i == m and m <= 4:
                break  # repetição imediata curta: é da rep.imediata
            if c.virgula[j - 1] and j - i > m:
                # «a gente teve almoço, a gente teve café»: lista/paralelismo, não reinício
                i, achou = j, True
                break
            virg = any(c.virgula[x] for x in range(i, j))
            col.add(range(i, j), "reinicio", 0.60 if virg else 0.82, "rei.ngrama")
            i, achou = j, True
            break
        if not achou:
            i += 1


def _r_reparo(c, lex, col):
    rep = (lex.get("classes") or {}).get("reparo") or {}
    fortes = U.ngramas(rep.get("interregnos_fortes"))
    fracos = U.ngramas(rep.get("interregnos_fracos"))
    janela = int(rep.get("janela_reparando") or 6)
    for p in range(1, c.n):
        g = U.casa_no_inicio(c.tok, p, fortes)
        forte = bool(g)
        if not g:
            g = U.casa_no_inicio(c.tok, p, fracos)
        if not g or c.excecao[p]:
            continue
        q = p + len(g)
        if q >= c.n or not c.tok[q] or c.tok[q] in g:
            continue  # «não, não, não foi» é ênfase, não reparo
        separado = c.pont_antes(p) or c.gap_antes(p)
        if not forte and not (c.pont_antes(p) and c.virgula[q - 1]):
            continue  # «não» só é interregno entre vírgulas: «na terça, não, na quarta»
        a = -1
        for x in range(p - 1, max(-1, p - 1 - janela), -1):
            if x < p - 1 and c.final[x]:
                break
            if c.tok[x] == c.tok[q]:
                a = x
                break
        if a < 0:
            continue  # sem sobreposição não há reparo seguro
        if forte:
            conf = 0.85 if separado else 0.80
        else:
            conf = 0.80 if c.tok[p] in ("desculpa", "perdão") else 0.78
        col.add(range(a, q), "reparo", conf, "rep.reparo")


def _r_pista(c, lex, col):
    pis = (lex.get("classes") or {}).get("pista_retake") or {}
    sempre = U.ngramas(pis.get("sempre"))
    isoladas = U.ngramas(pis.get("se_isolada"))
    neutras = set(normalizar(x) for x in pis.get("neutras") or [])
    for u in c.unidades:
        a, b = int(u["i0"]), int(u["i1"])
        cob_sempre, cob_iso = set(), set()
        for k in range(a, b):
            g = U.casa_no_inicio(c.tok[:b], k, sempre)
            if g:
                cob_sempre.update(range(k, k + len(g)))
                continue
            g = U.casa_no_inicio(c.tok[:b], k, isoladas)
            if g:
                cob_iso.update(range(k, k + len(g)))
        resto = [k for k in range(a, b) if k not in cob_sempre and k not in cob_iso and c.tok[k]]
        so_neutras = all(c.tok[k] in neutras for k in resto)
        if cob_sempre and so_neutras:
            col.add(range(a, b), "pista", 0.90, "pista.retake")
        elif cob_sempre:
            col.add(sorted(cob_sempre), "pista", 0.90, "pista.retake")
        elif cob_iso and so_neutras:
            col.add(range(a, b), "pista", 0.80, "pista.retake")


def _r_marcadores(c, lex, col):
    cls = lex.get("classes") or {}
    ab = cls.get("marcador_abertura") or {}
    sem_pausa, com_pausa = U.ngramas(ab.get("sem_pausa")), U.ngramas(ab.get("com_pausa"))
    hes = set(normalizar(x) for x in (cls.get("hesitacao") or {}).get("formas") or [])
    fe = cls.get("marcador_fecho") or {}
    fecho_sempre, fecho_cond = U.ngramas(fe.get("sempre")), U.ngramas(fe.get("com_pausa_ou_pergunta"))
    li = cls.get("marcador_livre") or {}
    livre_sempre = U.ngramas(li.get("sempre"))
    isolado = set(normalizar(x) for x in li.get("isolado") or [])
    ctx_tipo = li.get("tipo_contexto") or {}
    determinantes = set(normalizar(x) for x in ctx_tipo.get("determinantes") or [])
    seguintes = set(normalizar(x) for x in ctx_tipo.get("seguintes") or [])
    pronomes = set(normalizar(x) for x in lex.get("pronomes_sujeito") or [])

    # abertura: cadeia de marcadores no começo de cada unidade
    for u in c.unidades:
        p, b = int(u["i0"]), int(u["i1"])
        while p < b:
            if c.tok[p] in hes:
                p += 1
                continue
            if c.excecao[p]:
                break
            g = U.casa_no_inicio(c.tok[:b], p, sem_pausa)
            if g and p + len(g) < b:
                col.add(range(p, p + len(g)), "marcador", 0.80, "mrc.abertura")
                p += len(g)
                continue
            g = U.casa_no_inicio(c.tok[:b], p, com_pausa)
            if g and p + len(g) < b and c.sep_depois(p + len(g) - 1):
                col.add(range(p, p + len(g)), "marcador", 0.80, "mrc.abertura")
                p += len(g)
                continue
            break

    # fecho: marcador que encerra a unidade
    for u in c.unidades:
        a, e = int(u["i0"]), int(u["i1"]) - 1
        for sempre, grams in ((True, fecho_sempre), (False, fecho_cond)):
            feito = False
            for g in grams:
                s = e - len(g) + 1
                if s < a or tuple(c.tok[s:e + 1]) != g or c.excecao[s]:
                    continue
                if sempre:
                    col.add(range(s, e + 1), "marcador", 0.85, "mrc.fim")
                else:
                    if s > 0 and c.tok[s - 1] in pronomes:
                        continue  # «você sabe», «ele tá»: é verbo
                    pergunta = "?" in c.raw[e]
                    antes = s > a and (c.pont_antes(s) or c.gap_antes(s))
                    if g == ("assim",):
                        if not antes:
                            continue  # «foi assim.» é conteúdo
                        conf = 0.72
                    elif pergunta:
                        conf = 0.80
                    elif antes:
                        conf = 0.75
                    else:
                        continue
                    col.add(range(s, e + 1), "marcador", conf, "mrc.fim")
                feito = True
                break
            if feito:
                break

    # meio: «né» e locuções em qualquer ponto; «tipo/assim/sabe…» isolados
    for i in range(c.n):
        if not c.tok[i]:
            continue
        g = U.casa_no_inicio(c.tok, i, livre_sempre)
        if g and not c.excecao[i]:
            col.add(range(i, i + len(g)), "marcador", 0.80, "mrc.meio")
            continue
        t = c.tok[i]
        if t not in isolado or c.excecao[i]:
            continue
        ant = c.tok[i - 1] if i > 0 else ""
        prox = c.tok[i + 1] if i + 1 < c.n else ""
        sep2 = c.sep_antes(i) and c.sep_depois(i)
        if t == "tipo":
            if ant in determinantes or prox in seguintes:
                continue
            col.add([i], "marcador", 0.80 if sep2 else 0.75, "mrc.meio")
        elif sep2 and i > 0 and i < c.n - 1 and not c.u_ini[i]:
            if t in ("sabe", "entendeu") and ant in pronomes:
                continue
            col.add([i], "marcador", 0.78, "mrc.meio")

    # repetido: conectivo «aí/daí/então» ≥ 3× em 10 s
    repetidos = set(normalizar(x) for x in li.get("repetido") or [])
    minimo = int(li.get("repetido_minimo") or 3)
    janela = float(li.get("repetido_janela_s") or 10.0)
    occ = []
    for i in range(c.n - 1):
        if c.tok[i] not in repetidos or c.excecao[i] or c.final[i] or "?" in c.raw[i]:
            continue
        if c.u_ini[i] or c.sep_antes(i) or (i > 0 and c.tok[i - 1] == "e"):
            occ.append(i)
    marcar = set()
    for x in range(len(occ)):
        for y in range(x + minimo - 1, len(occ)):
            if c.ini[occ[y]] - c.ini[occ[x]] <= janela:
                marcar.update(occ[x:y + 1])
            else:
                break
    for i in sorted(marcar):
        col.add([i], "marcador", 0.78, "mrc.repetido")


def _r_regionalismo(c, lex, col):
    reg = (lex.get("classes") or {}).get("regionalismo") or {}
    sempre = set(normalizar(x) for x in reg.get("sempre") or [])
    isolado = set(normalizar(x) for x in reg.get("isolado") or [])
    det = set(normalizar(x) for x in (((lex.get("classes") or {}).get("marcador_livre") or {})
                                      .get("tipo_contexto") or {}).get("determinantes") or [])
    for i in range(c.n):
        t = c.tok[i]
        if not t or c.excecao[i]:
            continue
        if t in sempre:
            col.add([i], "regionalismo", 0.85, "reg.regionalismo")
        elif t in isolado and c.sep_antes(i) and c.sep_depois(i) and \
                not (i > 0 and c.tok[i - 1] in det):
            col.add([i], "regionalismo", 0.80, "reg.regionalismo")


def _r_outra_voz(c, opcoes, col):
    dom = U._falante_dominante(c.p)
    if not dom:
        return
    diretor = opcoes.get("diretor")
    ha = opcoes.get("ha_entrevistador")
    for i, w in enumerate(c.p):
        f = w.get("falante")
        if f and f != dom:
            forte = (diretor is not None and f == diretor) or ha is True
            col.add([i], "outra_voz", 0.92 if forte else 0.80, "voz.outra")


# ------------------------------------------------------------------ perfil
def perfil_de(perfil, lexico=None):
    """Nome («limpo|natural|verbatim») ou dict → `{nome, cortar[], conf_min, outra_voz_conf_min}`."""
    lex = carregar_lexico(lexico)
    if isinstance(perfil, dict):
        p = dict(perfil)
        p.setdefault("nome", "custom")
    else:
        nome = str(perfil or lex.get("perfil_padrao") or "natural").strip().lower()
        perfis = lex.get("perfis") or {}
        if nome not in perfis:
            raise ValueError("perfil desconhecido: %s (use %s)" % (nome, "|".join(sorted(perfis))))
        p = dict(perfis[nome])
        p["nome"] = nome
    p["cortar"] = list(p.get("cortar") or [])
    p["conf_min"] = float(p.get("conf_min", 1.01))
    p["outra_voz_conf_min"] = float(p.get("outra_voz_conf_min", p["conf_min"]))
    return p


def _limiar(p, tipo):
    return p["outra_voz_conf_min"] if tipo == "outra_voz" else p["conf_min"]


def _limpar_marcas(palavras):
    for w in palavras:
        if isinstance(w, dict):
            for k in CAMPOS:
                w.pop(k, None)


def _unidades_do_take(take, palavras, lex):
    us = take.get("unidades")
    if isinstance(us, list) and U.cobre_tudo(us, len(palavras)):
        return us
    return U.segmentar(palavras, take.get("pausas"), lex)


def _chave(d):
    # garantida (hesitação inequívoca / regra antiga) > firme (≥ 0,70) > fraca;
    # dentro do nível, prioridade do tipo e depois confiança
    nivel = 2 if d.regra in GARANTIDAS else (1 if d.conf >= FIRME else 0)
    return (nivel, PRIORIDADE.get(d.tipo, 0), d.conf)


def _consultar_jev(jev, c, vencedor, cortar, p, rel):
    grupos = {}
    for i, d in vencedor.items():
        if d.tipo in cortar and CONF_MIN_JEV <= d.conf < _limiar(p, d.tipo):
            grupos.setdefault(d.grupo, []).append(i)
    if not grupos:
        return
    ordem = sorted(grupos, key=lambda g: min(grupos[g]))
    pedidos = []
    for k, g in enumerate(ordem):
        idx = sorted(grupos[g])
        d = vencedor[idx[0]]
        u = c.unidades[c.dono[idx[0]]]
        pedidos.append({"id": k, "unidade": u["texto"],
                        "trecho": " ".join(c.raw[i] for i in idx),
                        "palavra": c.raw[idx[0]], "indice_na_unidade": idx[0] - int(u["i0"]),
                        "tipo": d.tipo, "regra": d.regra, "conf": round(d.conf, 3)})
    rel["jev"]["consultas"] += len(pedidos)
    try:
        resp = list(jev(pedidos) or [])
    except Exception as exc:  # o juiz nunca derruba a limpeza
        rel["avisos"].append("jev: %s: %s" % (type(exc).__name__, str(exc)[:160]))
        return
    for k, g in enumerate(ordem):
        prob = resp[k] if k < len(resp) else None
        try:
            prob = float(prob)
        except (TypeError, ValueError):
            continue
        if not (0.0 <= prob <= 1.0):
            continue
        rel["jev"]["respondidas"] += 1
        for i in grupos[g]:
            d = vencedor[i]
            vencedor[i] = _Det(i, d.tipo, prob, d.regra + "+jev", d.grupo)


def marcar_take(take, perfil, lexico=None, jev=None, opcoes=None):
    """Carimba as palavras do take (in place) e devolve o relatório:
    `{perfil, palavras, unidades, vicios, marcadores, por_tipo{tipo: vicios},
    por_regra{regra: detectadas}, travados, jev{consultas, respondidas}, avisos,
    deteccoes[{i, word, tipo, conf, regra, acao}]}`."""
    lex = carregar_lexico(lexico)
    p = perfil_de(perfil, lex)
    opcoes = dict(opcoes or {})
    rel = {"perfil": p["nome"], "palavras": 0, "unidades": 0, "vicios": 0, "marcadores": 0,
           "por_tipo": {}, "por_regra": {}, "travados": 0,
           "jev": {"consultas": 0, "respondidas": 0}, "avisos": [], "deteccoes": []}
    palavras = [w for w in (take or {}).get("palavras") or [] if isinstance(w, dict)]
    if len(palavras) != len((take or {}).get("palavras") or []):
        rel["avisos"].append("palavras fora do formato foram ignoradas")
    _limpar_marcas(palavras)
    rel["palavras"] = len(palavras)
    if not palavras:
        return rel
    unidades = _unidades_do_take(take, palavras, lex)
    rel["unidades"] = len(unidades)
    c = _Ctx(palavras, unidades, lex)
    col = _Coletor()
    _r_compat(c, col)
    _r_hesitacao(c, lex, col)
    _r_repeticao(c, lex, col)
    _r_fragmento(c, lex, col)
    _r_reinicio(c, col)
    _r_reparo(c, lex, col)
    _r_pista(c, lex, col)
    _r_marcadores(c, lex, col)
    _r_regionalismo(c, lex, col)
    _r_outra_voz(c, opcoes, col)

    # trava: protegido nunca é vício; trecho que contém protegido vira só marcador
    grupos_com_protegido = set(d.grupo for d in col.dets if c.protegido[d.idx])
    vencedor = {}
    for d in col.dets:
        if c.protegido[d.idx]:
            continue
        if d.grupo in grupos_com_protegido and d.conf > 0.60:
            d = _Det(d.idx, d.tipo, 0.60, d.regra, d.grupo)
        rel["por_regra"][d.regra] = rel["por_regra"].get(d.regra, 0) + 1
        atual = vencedor.get(d.idx)
        if atual is None or _chave(d) > _chave(atual):
            vencedor[d.idx] = d

    cortar = set(p["cortar"])
    if opcoes.get("cortar_regionalismos") and cortar:
        cortar.add("regionalismo")
    if jev is not None and cortar:
        _consultar_jev(jev, c, vencedor, cortar, p, rel)

    corta = dict((i, d.tipo in cortar and d.conf >= _limiar(p, d.tipo)) for i, d in vencedor.items())

    # trava dos 50 % por unidade (garantidas fora da conta; unidade toda detectada não trava)
    for u in unidades:
        a, b = int(u["i0"]), int(u["i1"])
        if all(i in vencedor for i in range(a, b)):
            continue
        resto = [i for i in range(a, b) if not (i in vencedor and vencedor[i].regra in GARANTIDAS)]
        cortadas = [i for i in resto if corta.get(i)]
        if len(cortadas) <= TRAVA_FRACAO * len(resto):
            continue
        por_grupo = {}
        for i in cortadas:
            por_grupo.setdefault(vencedor[i].grupo, []).append(i)
        # rebaixa primeiro o trecho de menor confiança (empate: o mais tardio)
        ordem = sorted(por_grupo, key=lambda g: (vencedor[por_grupo[g][0]].conf, -min(por_grupo[g])))
        n_cort = len(cortadas)
        for g in ordem:
            if n_cort <= TRAVA_FRACAO * len(resto):
                break
            for i in por_grupo[g]:
                corta[i] = False
                rel["travados"] += 1
            n_cort -= len(por_grupo[g])

    for i in sorted(vencedor):
        d = vencedor[i]
        w = palavras[i]
        w["vicio_tipo"] = d.tipo
        w["vicio_conf"] = round(d.conf, 3)
        w["vicio_regra"] = d.regra
        if corta.get(i):
            w["vicio"] = True
            rel["vicios"] += 1
            rel["por_tipo"][d.tipo] = rel["por_tipo"].get(d.tipo, 0) + 1
        else:
            w["marcador"] = True
            rel["marcadores"] += 1
        rel["deteccoes"].append({"i": i, "word": c.raw[i], "tipo": d.tipo, "conf": round(d.conf, 3),
                                 "regra": d.regra, "acao": "vicio" if corta.get(i) else "marcador"})
    return rel


# ------------------------------------------------------------------ manifesto
def assinatura_lexico(lexico=None):
    lex = carregar_lexico(lexico)
    corpo = json.dumps(lex, sort_keys=True, ensure_ascii=False)
    return "%s.%s" % (lex.get("versao") or "?", _ids.fnv1a32(corpo))


def contar_vicios(man):
    return sum(1 for t in (man or {}).get("takes") or [] if isinstance(t, dict)
               for w in t.get("palavras") or [] if isinstance(w, dict) and w.get("vicio"))


def aplicar_no_manifesto(man, perfil, opcoes=None):
    """Cópia do manifesto de fala com a limpeza do perfil em TODOS os takes.
    `opcoes`: `lexico` (dict/caminho), `jev` (função juiz), `cortar_regionalismos`,
    `ha_entrevistador`, `diretor`, `progresso(k, n)` (chamado por take).
    Não mexe em texto/in/out/ordem/tempos/pilha."""
    opcoes = dict(opcoes or {})
    lex = carregar_lexico(opcoes.get("lexico"))
    p = perfil_de(perfil, lex)
    novo = copy.deepcopy(man or {})
    rel = {"perfil": p["nome"], "takes": 0, "palavras": 0,
           "vicios": {"antes": contar_vicios(man), "depois": 0}, "marcadores": 0,
           "por_tipo": {}, "por_regra": {}, "travados": 0,
           "jev": {"consultas": 0, "respondidas": 0}, "avisos": []}
    jev = opcoes.get("jev")
    progresso = opcoes.get("progresso")
    takes = novo.get("takes") or []
    for k, t in enumerate(takes):
        if callable(progresso):
            progresso(k + 1, len(takes))
        if not isinstance(t, dict):
            continue
        r = marcar_take(t, p, lex, jev=jev, opcoes=opcoes)
        rel["takes"] += 1
        rel["palavras"] += r["palavras"]
        rel["vicios"]["depois"] += r["vicios"]
        rel["marcadores"] += r["marcadores"]
        rel["travados"] += r["travados"]
        for chave in ("por_tipo", "por_regra"):
            for k, v in r[chave].items():
                rel[chave][k] = rel[chave].get(k, 0) + v
        for k in ("consultas", "respondidas"):
            rel["jev"][k] += r["jev"][k]
        for a in r["avisos"]:
            if a not in rel["avisos"]:
                rel["avisos"].append(a)
    novo["limpeza"] = {"versao": VERSAO, "perfil": p["nome"], "lexico": assinatura_lexico(lex),
                       "jev": bool(jev is not None and rel["jev"]["respondidas"]),
                       "regionalismos": "cortar" if (opcoes.get("cortar_regionalismos") and p["cortar"])
                       else "manter"}
    return novo, rel
