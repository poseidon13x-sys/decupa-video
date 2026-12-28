# -*- coding: utf-8 -*-
"""Narrativa da fala (fala 2.0, F3) — a CLI que a aba FALAS chama.

Uso (código 0 SEMPRE; `PROGRESS k/n etapa` antes; `RESUMO {...}` na última linha):

  py -3.12 brain/falas/narrativa_cli.py analisar  --pasta P --plano <plano.json>
        [--acervo N | --entrada E] [--modelo-grosso M] [--sessao S] [--seco]
  py -3.12 brain/falas/narrativa_cli.py perguntar --pasta P --plano <plano.json> [--rodada n]
        [--modelo-grosso M] [--sessao S] [--seco] [--alvo-s S] [--contexto-diretor <json|@arq>]
  py -3.12 brain/falas/narrativa_cli.py montar    --pasta P --plano <plano.json> [--versao n]
        [--pedido "texto"] [--modelo-grosso M] [--modelo-forte M] [--juiz <id|off>] [--seed k]
        [--sessao S] [--seco] [--alvo-s S] [--contexto-diretor <json|@arq>]
  py -3.12 brain/falas/narrativa_cli.py estimar   --pasta P --plano <plano.json>
  py -3.12 brain/falas/narrativa_cli.py listar    --pasta P

Flags aceitas em todos (o painel manda o que tem): --acervo, --entrada, --perfil
limpo|natural|verbatim, --saida <arquivo> (grava ali em vez do caminho padrão, só no
fim), --modelo-grosso/--modelo-forte/--juiz.

Arquivos (pasta da narrativa = a pasta do plano.json; o painel usa
`<pasta>/falas/narrativas/<id>/plano.json`):
  plano.json          do PAINEL — a CLI só LÊ (estados ★/✕, respostas, texto livre,
                      alvo, tolerância, uso, perfil, modelos);
  analise.json        `analisar`: a ficha INTEIRA de `narrativa_ia.analisar` (digesto em
                      texto + rótulos + itens) + {criadoEm, narrativa, escopo, impressao};
  perguntas-r<n>.json `perguntar`: ≤ 3 perguntas ou `fim: true`;
  proposta-<n>.json   `montar`: blocos validados, mudou, fecho, sugestões, juiz, custos,
                      texto_md (contrato com o Diretor: origem_alvo, folga_s,
                      contexto_diretor; bloco com trechoId, runs, papel, mostrar_pessoa).
Gravação: `acervos.com_trava` sobre o PRÓPRIO arquivo + gravação atômica com `.bak`.

Leis: a CLI nunca decide fala (nenhuma chamada a `livro.decidir`/`decidir_lote`:
aceitar é gesto do painel); nunca inventa texto (todo bloco vem de trechoId + tempos
reais da projeção fresca e passa pelo `roteiro_validar` ANTES de gravar; bloco que
não passa é tirado e contado nos avisos); o LLM só vê rótulos (F<n>, F<n>.<k>, P<n>).

Cancelar: o painel cria o arquivo `cancelar` na pasta da narrativa; a CLI confere
entre as etapas, apaga o arquivo e sai com `estado: cancelado` sem gravar.

RESUMO = {ok, estado: pronto|sem_chave|sem_trechos|modelo_indisponivel|
contexto_excedido|sem_credito|json_invalido|cancelado|falhou, motivo (leigo), saida
(arquivo gravado ou ""), custo_usd, tokens{entrada,saida,raciocinio}, modelos_usados,
avisos[], subcomando, narrativa, + campos do subcomando}. `ok:true` com estado
diferente de `pronto` = o arquivo FOI gravado, mas uma etapa da IA falhou e saiu pela
reserva (heurística/banco fixo); `motivo` diz qual. `--seco` = IA falsa determinística
(sem rede, sem custo) para testes e fixtures.
"""
from __future__ import annotations

import argparse
import copy
import glob
import json
import os
import re
import sys
import time

if __package__ in (None, ""):
    _RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    if _RAIZ not in sys.path:
        sys.path.insert(0, _RAIZ)

from brain import acervos  # noqa: E402
from brain.falas import config as CONFIG  # noqa: E402
from brain.falas import heuristica as HEUR  # noqa: E402
from brain.falas import livro as LIVRO  # noqa: E402
from brain.falas import narrativa_ia as N  # noqa: E402
from brain.falas import roteiro_blocos as RB  # noqa: E402
from brain.falas import roteiro_candidatos as RC  # noqa: E402
from brain.falas import roteiro_diff as RD  # noqa: E402
from brain.falas import roteiro_md as MD  # noqa: E402
from brain.falas import roteiro_solver as RS  # noqa: E402
from brain.falas import roteiro_validar as RV  # noqa: E402
from brain.ia import catalogo as CAT  # noqa: E402
from brain.ia import chaves as CHAVES  # noqa: E402
from brain.ia import openrouter as OR  # noqa: E402

SCHEMA = 1
SUBCOMANDOS = ("analisar", "perguntar", "montar", "estimar", "listar")
ESTADOS = ("pronto", "sem_chave", "sem_trechos", "modelo_indisponivel", "contexto_excedido",
           "sem_credito", "json_invalido", "cancelado", "falhou")
PAPEIS = ("grosso", "forte", "juiz")
JUIZ_OFF = ("off", "nenhum", "none", "")
PERFIS = ("limpo", "natural", "verbatim")
ARQ_PLANO = "plano.json"
ARQ_ANALISE = "analise.json"
ARQ_CANCELAR = "cancelar"
TIMEOUT_S = 90                 # teto de cada chamada à OpenRouter (contrato C12)
ALVO_PADRAO_S = 60.0
ALVO_MIN_S = 5.0
FRACAO_CONTEXTO = 0.8          # acima de 80 % do contexto do modelo = contexto_excedido
TOKENS_POR_CARACTERE = 1 / 3.5
SEG_POR_BLOCO = 6.0            # só para a estimativa de custo
_RE_PERGUNTAS = re.compile(r"^perguntas-r(\d+)\.json$")
_RE_PROPOSTA = re.compile(r"^proposta-(\d+)\.json$")


class Falha(Exception):
    """Parada leiga: vira o RESUMO com `estado` e `motivo`."""

    def __init__(self, estado, motivo):
        Exception.__init__(self, motivo)
        self.estado = estado if estado in ESTADOS else "falhou"
        self.motivo = motivo


# ------------------------------------------------------------------ utilidades
def _p(k, n, etapa):
    print("PROGRESS %d/%d %s" % (k, n, etapa), flush=True)


def _agora():
    return time.strftime("%Y-%m-%dT%H:%M:%S")


def _num(v, padrao=0.0):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return padrao
    return f if f == f and f not in (float("inf"), float("-inf")) else padrao


def _seg(s):
    return ("%.1f s" % _num(s)).replace(".", ",")


def _ler_json(p, bak=True):
    for cand in ((p, p + ".bak") if bak else (p,)):
        try:
            with open(cand, encoding="utf-8") as fh:
                dado = json.load(fh)
        except (OSError, ValueError):
            continue
        if isinstance(dado, dict):
            return dado
    return None


def gravar(caminho, doc):
    """Reler-dentro-da-trava não se aplica (o motor é o único escritor destes
    arquivos), mas a trava é a MESMA do livro/painel (`acervos.com_trava`, `.lock`
    com O_EXCL) e a escrita é atômica com `.bak`."""
    caminho = os.path.abspath(caminho)
    os.makedirs(os.path.dirname(caminho), exist_ok=True)

    def _fazer():
        acervos._escrever(caminho, doc, guardar_bak=True)
        return caminho

    return acervos.com_trava(caminho, _fazer)


def _aviso(lista, texto):
    if texto and texto not in lista:
        lista.append(texto)


class Conta(object):
    """Soma custo/tokens/modelos/avisos das etapas de UMA execução."""

    def __init__(self):
        self.custos = []
        self.custo = 0.0
        self.tokens = {"entrada": 0, "saida": 0, "raciocinio": 0}
        self.modelos = {}
        self.avisos = []
        self.estado = "pronto"
        self.motivo = ""
        self.descartados = 0

    def somar(self, res, etapa=None):
        if not isinstance(res, dict):
            return res
        for c in res.get("custos") or []:
            item = {"ferramenta": c.get("ferramenta"), "modelo": c.get("modelo"),
                    "usd": round(_num(c.get("usd")), 12), "tokens": c.get("tokens"),
                    "etapa": c.get("etapa") or etapa}
            self.custos.append(item)
        self.custo += _num(res.get("custo_usd"))
        for k in self.tokens:
            self.tokens[k] += int(_num((res.get("tokens") or {}).get(k)))
        for papel, mod in (res.get("modelos_usados") or {}).items():
            if mod:
                self.modelos[papel] = mod
        for a in res.get("avisos") or []:
            _aviso(self.avisos, a)
        est = res.get("estado")
        if est and est not in ("pronto", "sem_trechos") and self.estado == "pronto":
            self.estado = est if est in ESTADOS else "falhou"
            self.motivo = res.get("motivo") or ""
        self.descartados += _descartados(res.get("descartados"))
        return res


def _descartados(cont):
    """Rótulos inventados/inválidos que a validação jogou fora."""
    if not isinstance(cont, dict):
        return 0
    chaves = ("inventados", "pessoas_inventadas", "ref_invalido", "eco_invalido",
              "parte_invalida", "precisa_de_invalido", "sai_invalido", "entra_invalido")
    return int(sum(_num(cont.get(k)) for k in chaves))


def resumo(sub, narrativa="", **campos):
    base = {"ok": False, "estado": "falhou", "motivo": "", "saida": "", "custo_usd": 0.0,
            "tokens": {"entrada": 0, "saida": 0, "raciocinio": 0}, "modelos_usados": {},
            "avisos": [], "subcomando": sub, "narrativa": narrativa}
    base.update(campos)
    return base


def _fechar(sub, narrativa, conta, saida, **extra):
    """RESUMO de sucesso (arquivo gravado)."""
    return resumo(sub, narrativa, ok=True, estado=conta.estado,
                  motivo=conta.motivo if conta.estado != "pronto" else "",
                  saida=saida, custo_usd=round(conta.custo, 8), tokens=dict(conta.tokens),
                  modelos_usados=dict(conta.modelos), avisos=list(conta.avisos),
                  ids_descartados=conta.descartados, **extra)


# ------------------------------------------------------------------ plano e pasta
def carregar_plano(caminho):
    """-> (plano, pasta da narrativa, id). O plano é do painel: só leitura."""
    if not caminho:
        raise Falha("falhou", "faltou o plano da narrativa (--plano)")
    caminho = os.path.abspath(caminho)
    plano = _ler_json(caminho)
    if plano is None:
        raise Falha("falhou", "não consegui ler o plano da narrativa (plano.json)")
    pasta_n = os.path.dirname(caminho)
    nid = str(plano.get("id") or os.path.basename(pasta_n) or "narrativa")
    plano.setdefault("estados", {})
    plano.setdefault("historico", [])
    plano.setdefault("respostas", [])
    if not isinstance(plano["estados"], dict):
        plano["estados"] = {}
    return plano, pasta_n, nid


def conferir_cancelar(pasta_n):
    p = os.path.join(pasta_n, ARQ_CANCELAR)
    if os.path.exists(p):
        try:
            os.remove(p)
        except OSError:
            pass
        raise Falha("cancelado", "você cancelou; nada foi gravado desta vez")


def estados_validos(estados):
    return dict((str(k), v) for k, v in (estados or {}).items()
                if v in ("obrigatoria", "fora") and k)


def filtro_de(a, plano):
    """--entrada › --acervo › plano.entradaId › plano.acervo."""
    entrada = getattr(a, "entrada", None)
    acervo = getattr(a, "acervo", None)
    if not entrada and not acervo:
        entrada = plano.get("entradaId") or ""
        acervo = plano.get("acervo") or ""
    if entrada:
        return {"entrada": str(entrada)}
    if acervo:
        return {"acervo": str(acervo)}
    return {}


def carregar_trechos(pasta, filtro):
    try:
        lista = LIVRO.trechos(pasta, filtro or None)
    except Exception as exc:
        raise Falha("falhou", "não consegui ler o livro de falas (%s)"
                    % (str(exc)[:120] or type(exc).__name__))
    lista = [t for t in lista if isinstance(t, dict) and t.get("id")
             and str(t.get("textoEfetivo") or t.get("texto") or "").strip()]
    if not lista:
        raise Falha("sem_trechos", "não há falas transcritas neste escopo — transcreva ou "
                                   "publique as falas primeiro")
    return lista


# ------------------------------------------------------------------ modelos
def modelos_de(a, plano, pasta, cat):
    """{grosso, forte, juiz} = flag › plano.modelos › falas/config.json › recomendado."""
    try:
        cfg = (CONFIG.ler(pasta).get("modelos") or {})
    except Exception:
        cfg = {}
    do_plano = plano.get("modelos") if isinstance(plano.get("modelos"), dict) else {}
    flags = {"grosso": getattr(a, "modelo_grosso", None), "forte": getattr(a, "modelo_forte", None),
             "juiz": getattr(a, "juiz", None)}
    mods, avisos = {}, []
    for papel in PAPEIS:
        m = flags.get(papel)
        if m is None or m == "":
            m = do_plano.get(papel) or cfg.get(papel)
        if m is None or m == "":
            m, aviso = CAT.recomendado(papel, cat)
            _aviso(avisos, aviso)
        mods[papel] = str(m)
    if mods["juiz"].lower() in JUIZ_OFF:
        mods["juiz"] = "off"
    return mods, avisos


def conferir_modelos(mods, papeis, cat):
    for papel in papeis:
        m = mods.get(papel)
        if papel == "juiz" and m == "off":
            continue
        if not m or CAT.achar(m, cat) is None:
            raise Falha("modelo_indisponivel",
                        "o modelo escolhido (%s) não está na lista de modelos disponíveis — "
                        "troque em Ajustes › IA da fala" % (m or "nenhum"))


def conferir_contexto(modelo, texto, cat):
    item = CAT.achar(modelo, cat) or {}
    ctx = _num(item.get("contexto"), 0)
    tokens = int(len(texto or "") * TOKENS_POR_CARACTERE) + 1
    if ctx > 0 and tokens > ctx * FRACAO_CONTEXTO:
        raise Falha("contexto_excedido",
                    "o material (~%d mil tokens) não cabe no modelo escolhido (%s) — escolha "
                    "um acervo menor ou um modelo com mais contexto" % (tokens // 1000, modelo))


def conferir_chave(seco):
    if not seco and not CHAVES.tem(CHAVES.OPENROUTER):
        raise Falha("sem_chave", "a chave da OpenRouter não está configurada (Ajustes › Chaves)")


def comuns(a, nid, seco):
    """Kwargs comuns das etapas do narrativa_ia."""
    return {"ia": N.IA_FALSA if seco else None,
            "sessao": getattr(a, "sessao", None) or ("decupa-narrativa-" + nid),
            "narrativa": nid}


# ------------------------------------------------------------------ conversa
def _rodadas_em_disco(pasta_n):
    out = {}
    for p in glob.glob(os.path.join(pasta_n, "perguntas-r*.json")):
        m = _RE_PERGUNTAS.match(os.path.basename(p))
        if m:
            out[int(m.group(1))] = p
    return out


def historico_de(plano, pasta_n, antes_de=None):
    """Histórico no formato do narrativa_ia: [{rodada, questions[], respostas[]} |
    {papel:"eu", tipo:"texto", texto, rodada?}], rodada a rodada, com o texto livre
    do editor logo depois da rodada em que ele escreveu (sem rodada = no fim)."""
    respostas = {}
    for r in plano.get("respostas") or []:
        if isinstance(r, dict):
            n = int(_num(r.get("rodada"), 0))
            respostas.setdefault(n, []).extend(x for x in r.get("respostas") or [] if isinstance(x, dict))
    disco = _rodadas_em_disco(pasta_n)
    rodadas = sorted(set(disco) | set(respostas))
    if antes_de is not None:
        rodadas = [n for n in rodadas if n < int(antes_de)]
    textos = [h for h in plano.get("historico") or []
              if isinstance(h, dict) and h.get("papel") == "eu" and h.get("tipo") == "texto"
              and str(h.get("texto") or "").strip()]
    saida = []
    for n in rodadas:
        perg = _ler_json(disco[n]) if n in disco else None
        saida.append({"rodada": n, "questions": list((perg or {}).get("questions") or []),
                      "respostas": respostas.get(n, [])})
        for h in textos:
            if int(_num(h.get("rodada"), -1)) == n:
                saida.append({"papel": "eu", "tipo": "texto", "texto": h.get("texto"), "rodada": n})
    for h in textos:
        rod = int(_num(h.get("rodada"), -1))
        if rod not in rodadas:
            saida.append({"papel": "eu", "tipo": "texto", "texto": h.get("texto"), "rodada": rod})
    return saida


def ultimo_texto(plano):
    for h in reversed(plano.get("historico") or []):
        if isinstance(h, dict) and h.get("papel") == "eu" and h.get("tipo") == "texto" \
                and str(h.get("texto") or "").strip():
            return str(h.get("texto"))
    return ""


def ficha_atual(pasta_n, trechos, avisos):
    """analise.json (a ficha inteira de `analisar`) reaproveitada como digesto.
    Sem ela, ou com as falas mudadas desde a leitura, refaz a parte do CÓDIGO
    (sem IA, sem custo) e guarda o que a IA já tinha dito dos trechos que ficaram."""
    imp = HEUR.impressao_textos(trechos)
    ficha = _ler_json(os.path.join(pasta_n, ARQ_ANALISE))
    if ficha and ficha.get("impressao") == imp and ficha.get("rotulos"):
        return ficha
    nova = N.ficha_local(N.montar_digesto(trechos))
    nova["impressao"] = imp
    if not ficha:
        _aviso(avisos, "as falas ainda não foram lidas pela IA; usei só o que o sistema mede")
        return nova
    _aviso(avisos, "as falas mudaram desde a leitura; atualizei a lista sem pedir à IA de novo")
    vivos = set(nova["rotulos"].values())
    temas = []
    for t in ficha.get("temas") or []:
        if isinstance(t, dict):
            ids = [x for x in t.get("trechoIds") or [] if x in vivos]
            if ids:
                temas.append(dict(t, trechoIds=ids))
    nova["temas"] = temas
    nova["fortes_ia"] = [x for x in ficha.get("fortes_ia") or [] if x in vivos]
    for k in ("tom", "tipo_sugerido"):
        if ficha.get(k):
            nova[k] = ficha[k]
    nomes = dict((p.get("pessoaId"), p) for p in ficha.get("pessoas") or [] if isinstance(p, dict))
    for p in nova["pessoas"]:
        velho = nomes.get(p.get("pessoaId")) or {}
        if velho.get("nome_fonte") == "autoapresentacao" and N.NOME_GENERICO.match(p.get("nome") or ""):
            p["nome"], p["nome_fonte"] = velho.get("nome"), "autoapresentacao"
    return nova


# ------------------------------------------------------------------ alvo
def contexto_diretor_de(valor):
    """--contexto-diretor <json|@arquivo> -> dict ou None."""
    if valor in (None, ""):
        return None
    texto = str(valor)
    try:
        if texto.startswith("@"):
            with open(texto[1:], encoding="utf-8-sig") as fh:
                dado = json.load(fh)
        else:
            dado = json.loads(texto)
    except (OSError, ValueError):
        raise Falha("falhou", "o contexto do Diretor veio ilegível")
    if not isinstance(dado, dict):
        raise Falha("falhou", "o contexto do Diretor veio ilegível")
    dado.setdefault("origem", "diretor")
    return dado


def tolerancia_de(plano, alvo):
    """plano.tolerancia_s; sem ela: ±1 s até 60 s, ±3 % acima (plano do painel)."""
    tol = _num(plano.get("tolerancia_s"), 0.0)
    if tol > 0:
        return round(tol, 3)
    return 1.0 if alvo <= 60 else round(alvo * 0.03, 2)


def alvo_de(a, plano, ctx, respostas, pedido_alvo, ficha, avisos):
    """-> (alvo_s, origem_alvo, folga_s, externo). Ordem: --alvo-s › Diretor
    (música − folga) › pedido em texto › plano.alvo_s › resposta «duração» ›
    padrão (60 s, limitado a 60 % da fala útil)."""
    externo = _num(getattr(a, "alvo_s", None), 0.0)
    if ctx is not None:
        folga = max(0.0, _num(ctx.get("folga_s")))
        alvo = externo if externo > 0 else _num(ctx.get("musica_s")) - folga
        if alvo <= 0:
            raise Falha("falhou", "o contexto do Diretor não traz a duração da música")
        if pedido_alvo:
            _aviso(avisos, "a duração vem do Diretor; ignorei a duração pedida no texto")
        return round(alvo, 3), "diretor", round(folga, 3), True
    if externo > 0:
        if pedido_alvo:
            _aviso(avisos, "a duração veio de fora (--alvo-s); ignorei a duração pedida no texto")
        return round(externo, 3), "falas", 0.0, True
    for v in (pedido_alvo, plano.get("alvo_s"), (respostas or {}).get("alvo_s")):
        if _num(v) > 0:
            return round(_num(v), 3), "falas", 0.0, False
    util = _num((ficha or {}).get("minutagem_util_s"))
    alvo = ALVO_PADRAO_S if util <= 0 else max(ALVO_MIN_S, min(ALVO_PADRAO_S, round(util * 0.6)))
    _aviso(avisos, "a duração ainda não foi escolhida; usei %s" % _seg(alvo))
    return float(alvo), "falas", 0.0, False


def perfil_de(a, plano):
    p = getattr(a, "perfil", None) or plano.get("perfil") or ""
    return p if p in PERFIS else ""


# ------------------------------------------------------------------ analisar
def cmd_analisar(a):
    plano, pasta_n, nid = carregar_plano(a.plano)
    conta = Conta()
    cat = CAT.carregar()
    _p(1, 3, "lendo as falas")
    trechos = carregar_trechos(a.pasta, filtro_de(a, plano))
    dig = N.montar_digesto(trechos)
    mods, avisos = modelos_de(a, plano, a.pasta, cat)
    for x in avisos:
        _aviso(conta.avisos, x)
    conferir_modelos(mods, ("grosso",), cat)
    conferir_contexto(mods["grosso"], N.SISTEMA + dig.get("texto", ""), cat)
    conferir_chave(a.seco)
    conferir_cancelar(pasta_n)
    _p(2, 3, "lendo as falas com a IA")
    ficha = conta.somar(N.analisar(dig, mods["grosso"], **comuns(a, nid, a.seco)))
    conferir_cancelar(pasta_n)
    ficha["criadoEm"] = _agora()
    ficha["narrativa"] = nid
    ficha["escopo"] = filtro_de(a, plano)
    ficha["impressao"] = HEUR.impressao_textos(trechos)
    _p(3, 3, "gravando a leitura das falas")
    saida = gravar(a.saida or os.path.join(pasta_n, ARQ_ANALISE), ficha)
    return _fechar("analisar", nid, conta, saida, trechos=len(trechos),
                   pessoas=len(ficha.get("pessoas") or []), temas=len(ficha.get("temas") or []),
                   minutagem_util_s=ficha.get("minutagem_util_s"))


# ------------------------------------------------------------------ perguntar
def cmd_perguntar(a):
    plano, pasta_n, nid = carregar_plano(a.plano)
    conta = Conta()
    cat = CAT.carregar()
    _p(1, 3, "lendo as falas")
    trechos = carregar_trechos(a.pasta, filtro_de(a, plano))
    ficha = ficha_atual(pasta_n, trechos, conta.avisos)
    ctx = contexto_diretor_de(getattr(a, "contexto_diretor", None))
    rodada = int(_num(a.rodada, 0))
    if rodada <= 0:
        rodada = 1 + max([0] + list(_rodadas_em_disco(pasta_n)))
    historico = historico_de(plano, pasta_n, antes_de=rodada)
    resp = N.resumir_respostas(historico)
    externo = bool(ctx is not None or _num(getattr(a, "alvo_s", None)) > 0)
    alvo = None
    if externo:
        alvo = alvo_de(a, plano, ctx, resp, None, ficha, conta.avisos)[0]
    elif _num(plano.get("alvo_s")) > 0:
        alvo = _num(plano.get("alvo_s"))
    elif _num(resp.get("alvo_s")) > 0:
        alvo = _num(resp.get("alvo_s"))
    mods, avisos = modelos_de(a, plano, a.pasta, cat)
    for x in avisos:
        _aviso(conta.avisos, x)
    conferir_modelos(mods, ("grosso",), cat)
    conferir_contexto(mods["grosso"], N.SISTEMA + str(ficha.get("digesto") or ""), cat)
    conferir_chave(a.seco)
    conferir_cancelar(pasta_n)
    _p(2, 3, "perguntando")
    doc = conta.somar(N.perguntar(
        ficha, historico, estados_validos(plano.get("estados")), ultimo_texto(plano), rodada,
        mods["grosso"], alvo_s=alvo, uso=plano.get("uso") or resp.get("uso"),
        alvo_externo=externo, **comuns(a, nid, a.seco)))
    conferir_cancelar(pasta_n)
    doc["criadoEm"] = _agora()
    doc["narrativa"] = nid
    doc["alvo_externo"] = externo
    _p(3, 3, "gravando as perguntas")
    saida = gravar(a.saida or os.path.join(pasta_n, "perguntas-r%d.json" % rodada), doc)
    return _fechar("perguntar", nid, conta, saida, rodada=rodada, fim=bool(doc.get("fim")),
                   perguntas=len(doc.get("questions") or []))


# ------------------------------------------------------------------ montar: apoio
def _propostas_em_disco(pasta_n):
    out = {}
    for p in glob.glob(os.path.join(pasta_n, "proposta-*.json")):
        m = _RE_PROPOSTA.match(os.path.basename(p))
        if m:
            out[int(m.group(1))] = p
    return out


def proposta_anterior(pasta_n, n):
    """A proposta de número mais alto abaixo de `n` (base do «mudou»)."""
    disco = _propostas_em_disco(pasta_n)
    menores = [k for k in disco if k < n]
    return _ler_json(disco[max(menores)]) if menores else None


def partes_reaproveitaveis(anterior, alvo, origem):
    """Partes da versão anterior quando nada que as define mudou (mesmo alvo,
    mesma origem, sem pedido novo) — o esqueleto não é refeito à toa."""
    if not isinstance(anterior, dict) or anterior.get("origem_alvo") != origem:
        return None
    if abs(_num(anterior.get("alvo_s")) - alvo) > 0.01:
        return None
    partes = [p for p in anterior.get("partes") or [] if isinstance(p, dict) and p.get("id")]
    if not partes:
        return None
    return [{"id": str(p["id"]), "rotulo": p.get("rotulo") or "", "papel": p.get("papel") or "",
             "alvo_s": _num(p.get("alvo_s")), "pergunta_guia": p.get("pergunta_guia") or ""}
            for p in partes]


def aplicar_pedido(estados, ped, trechos, avisos):
    """estados do plano ⊕ o que o pedido em texto mudou (só nesta rodada)."""
    novos = dict(estados)
    for tid, v in ((ped or {}).get("estados_extra") or {}).items():
        novos[str(tid)] = v
    fora = set((ped or {}).get("pessoas_fora") or [])
    if fora:
        n = 0
        for t in trechos:
            if t.get("pessoaId") in fora:
                if novos.get(t["id"]) == "obrigatoria":
                    _aviso(avisos, "o pedido tirou uma pessoa que tinha fala ★; tirei também")
                novos[t["id"]] = "fora"
                n += 1
        if not n:
            _aviso(avisos, "a pessoa que o pedido mandou tirar não tem falas aqui")
    return novos


def forcar_pessoa(notas_ia, partes, cands, pessoa_id, qual, avisos):
    """«abre com a X» / «fecha com a Y»: o solver não tem esse parâmetro — a parte
    de abertura (qual=0) ou de fecho (qual=-1) passa a aceitar SÓ recortes dessa
    pessoa (parte com notas só aceita os notados + obrigatórios)."""
    if not pessoa_id or not partes:
        return
    parte = str(partes[qual].get("id"))
    por_cid = RC.por_cid(cands)
    dela = [c for c in cands if c.get("pessoa_id") == pessoa_id
            and not (c.get("flags") or {}).get("incompleta")]
    if not dela:
        _aviso(avisos, "a pessoa pedida para %s não tem fala utilizável" %
               ("abrir" if qual == 0 else "fechar"))
        return
    atuais = dict(notas_ia.get(parte) or {})
    novas = dict((cid, v) for cid, v in atuais.items()
                 if (por_cid.get(cid) or {}).get("pessoa_id") == pessoa_id)
    if not novas:
        novas = dict((c["cid"], {"nota": round(_num(c.get("score_h"), 50) / 10.0, 1), "precisa_de": []})
                     for c in dela)
    notas_ia[parte] = novas


def pares_vizinhos(sol):
    esc = [e for e in (sol or {}).get("escolhas") or [] if e.get("cid")]
    return [{"de": esc[i]["cid"], "para": esc[i + 1]["cid"]} for i in range(len(esc) - 1)]


def blocos_conferidos(blocos, trechos, avisos, erros):
    """Todo bloco passa pelo validador ANTES de gravar: um a um, somando ao que
    já passou (pega sobreposição e família de retake); o que não passa sai."""
    aceitos = []
    for b in blocos:
        teste = [dict(x) for x in aceitos] + [dict(b)]
        RB.marcar_pessoas(teste)
        r = RV.validar({"blocos": teste, "duracao_s": RB.duracao(teste), "alvo_s": 0}, trechos)
        if r["ok"]:
            aceitos.append(b)
        else:
            erros.extend(r["erros"])
            _aviso(avisos, "tirei uma fala que não bateu com o livro de falas («%s»)"
                   % " ".join(str(b.get("texto") or "").split()[:5]))
    for k, b in enumerate(aceitos):
        b["ordem"] = k + 1
    return RB.marcar_pessoas(aceitos)


def proposta_conferida(sol, cands, trechos, n, origem, folga, ctx, alvo, tol, avisos, erros):
    blocos = blocos_conferidos(RB.montar_blocos(sol, cands, trechos), trechos, avisos, erros)
    prop = RB.topo(sol, blocos, n=n, origem_alvo=origem, folga_s=folga, contexto_diretor=ctx,
                   alvo_s=alvo, tolerancia_s=tol)
    r = RV.validar(prop, trechos)
    return prop, r


def solucao_dos_blocos(sol, blocos):
    """Solução com as escolhas trocadas pela crítica (mesma ordem/parte)."""
    nova = dict(sol)
    nova["escolhas"] = [{"ordem": k + 1, "cid": b.get("cid"), "trecho_id": b.get("trecho_id"),
                         "parte": b.get("parte"), "rotulo": b.get("parte_rotulo"),
                         "papel": b.get("papel"), "dur_s": b.get("dur_s"),
                         "in_s": b.get("in_s"), "out_s": b.get("out_s")}
                        for k, b in enumerate(blocos)]
    return nova


def dados_juiz_da(res):
    campos = ("trecho_id", "cid", "parte", "serve_ao_beat", "autossuficiente", "forca", "tom",
              "precisa_de_contexto", "fonte")
    return [dict((k, d.get(k)) for k in campos) for d in (res or {}).get("dados_juiz") or []]


def emendas_da(res):
    campos = ("de", "para", "faz_sentido", "de_ref", "para_ref", "fonte")
    return [dict((k, e.get(k)) for k in campos) for e in (res or {}).get("emendas") or []]


# ------------------------------------------------------------------ montar
def cmd_montar(a):
    plano, pasta_n, nid = carregar_plano(a.plano)
    conta = Conta()
    cat = CAT.carregar()
    disco = _propostas_em_disco(pasta_n)
    n = int(_num(a.versao, 0)) or (1 + max([0] + list(disco)))
    pedido = str(a.pedido or "").strip()
    mods, avisos = modelos_de(a, plano, a.pasta, cat)
    for x in avisos:
        _aviso(conta.avisos, x)
    juiz_on = mods["juiz"] != "off"
    etapas = ["lendo as falas"] + (["lendo o seu pedido"] if pedido else []) + \
        ["montando as partes", "montando a proposta %d" % n] + \
        (["conferindo com o juiz"] if juiz_on else []) + \
        ["revisando a proposta %d" % n, "gravando a proposta %d" % n]
    passo = [0]

    def prog():
        passo[0] += 1
        _p(passo[0], len(etapas), etapas[passo[0] - 1])

    prog()
    trechos = carregar_trechos(a.pasta, filtro_de(a, plano))
    ficha = ficha_atual(pasta_n, trechos, conta.avisos)
    ctx = contexto_diretor_de(getattr(a, "contexto_diretor", None))
    conferir_modelos(mods, ("grosso", "forte", "juiz"), cat)
    conferir_contexto(mods["grosso"], N.SISTEMA + str(ficha.get("digesto") or ""), cat)
    conferir_contexto(mods["forte"], N.SISTEMA + str(ficha.get("digesto") or ""), cat)
    conferir_chave(a.seco)
    kw = comuns(a, nid, a.seco)
    perfil = perfil_de(a, plano)
    opc = {"cortar_vicios": perfil != "verbatim"}
    estados = estados_validos(plano.get("estados"))
    cands = RC.gerar(trechos, dict(opc, estados=estados))
    anterior = proposta_anterior(pasta_n, n)
    historico = historico_de(plano, pasta_n)
    resp = N.resumir_respostas(historico)
    ped = None
    if pedido:
        conferir_cancelar(pasta_n)
        prog()
        alvo_atual = _num((anterior or {}).get("alvo_s")) or _num(plano.get("alvo_s")) or None
        ped = conta.somar(N.interpretar_pedido(pedido, ficha, cands, mods["grosso"],
                                               alvo_atual=alvo_atual, **kw), "pedido")
        novos = aplicar_pedido(estados, ped, trechos, conta.avisos)
        if novos != estados:
            estados = novos
            cands = RC.gerar(trechos, dict(opc, estados=estados))
    if not cands:
        raise Falha("sem_trechos", "nenhuma fala sobrou para montar (todas marcadas fora, "
                                   "descartadas ou curtas demais)")
    alvo, origem, folga, _externo = alvo_de(a, plano, ctx, resp, (ped or {}).get("alvo_s"),
                                            ficha, conta.avisos)
    tol = tolerancia_de(plano, alvo)
    obrig = [t for t, v in estados.items() if v == "obrigatoria"]

    conferir_cancelar(pasta_n)
    prog()                                                   # partes
    fonte_partes = "ia"
    if ctx is not None and (ctx.get("blocos") or []):
        partes = RS.partes_do_diretor(ctx, alvo)
        for p in partes:
            p.setdefault("pergunta_guia", "")
        fonte_partes = "diretor"
    else:
        partes = None if pedido else partes_reaproveitaveis(anterior, alvo, origem)
        if partes:
            fonte_partes = "anterior"
        else:
            r_partes = dict(resp)
            r_partes["linhas"] = list(resp.get("linhas") or []) + (
                ["pedido do editor: «%s»" % pedido] if pedido else [])
            res_p = conta.somar(N.partes(ficha, r_partes, alvo, mods["forte"],
                                         contexto_diretor=ctx, **kw), "partes")
            partes = [dict(p) for p in res_p.get("partes") or []]
            fonte_partes = res_p.get("fonte") or "ia"
    if not partes:
        partes = RS.partes_padrao(alvo)
        fonte_partes = "codigo"

    conferir_cancelar(pasta_n)
    prog()                                                   # escolhas por parte
    texto_pedido = pedido or ultimo_texto(plano)
    esc = conta.somar(N.candidatos_por_parte(partes, cands, ficha, texto_pedido, mods["grosso"],
                                             estados=estados, **kw), "candidatos")
    notas_ia = copy.deepcopy(esc.get("notas_ia") or {})
    if ped and ctx is None:
        forcar_pessoa(notas_ia, partes, cands, ped.get("pessoa_abre"), 0, conta.avisos)
        forcar_pessoa(notas_ia, partes, cands, ped.get("pessoa_fecha"), -1, conta.avisos)
    seed = int(_num(a.seed, 0))
    res_j = None
    if not juiz_on:
        _aviso(conta.avisos, "juiz desligado: a proposta sai sem os dados do Jev")
    else:
        conferir_cancelar(pasta_n)
        prog()                                               # juiz
        sol0 = RS.resolver(cands, partes, alvo, tol, notas_ia=notas_ia, obrigatorios=obrig,
                           seed=seed)
        res_j = conta.somar(N.juiz(
            esc.get("escolhas") or [], partes, pares_vizinhos(sol0), mods["juiz"],
            pasta_cache_jev=os.path.join(a.pasta, ".ia_cache", "jev"),
            log=os.path.join(a.pasta, LIVRO.SUBPASTA, "decisoes_motor.jsonl"), **kw), "juiz")
    sol = RS.resolver(cands, partes, alvo, tol, notas_ia=notas_ia,
                      dados_juiz=(res_j or {}).get("dados_juiz") or None,
                      emendas=(res_j or {}).get("emendas") or None, obrigatorios=obrig, seed=seed)
    if not sol.get("escolhas"):
        raise Falha("sem_trechos", "nenhuma combinação de falas coube na duração pedida")
    erros = []
    prop, val = proposta_conferida(sol, cands, trechos, n, origem, folga, ctx, alvo, tol,
                                   conta.avisos, erros)
    if not val["ok"] or not prop.get("blocos"):
        raise Falha("falhou", "a proposta não passou na conferência com o livro de falas")

    conferir_cancelar(pasta_n)
    prog()                                                   # crítica
    validos = set(e.get("cid") for e in esc.get("escolhas") or []) | \
        set(b.get("cid") for b in prop["blocos"])
    por_cid = RC.por_cid(cands)
    crit = conta.somar(N.criticar(prop, [por_cid[c] for c in sorted(validos) if c in por_cid],
                                  mods["forte"], digesto=ficha, dados_juiz=dados_juiz_da(res_j),
                                  **kw), "criticar")
    trocas = list(crit.get("trocas") or [])
    if trocas:
        sol2 = solucao_dos_blocos(sol, crit.get("blocos") or [])
        erros2 = []
        prop2, val2 = proposta_conferida(sol2, cands, trechos, n, origem, folga, ctx, alvo, tol,
                                         conta.avisos, erros2)
        if val2["ok"] and prop2.get("blocos"):
            prop, sol, erros = prop2, sol2, erros + erros2
        else:
            trocas = []
            _aviso(conta.avisos, "a revisão da IA trocou falas que não fecharam; fiquei com a "
                                 "montagem antes da revisão")
    conferir_cancelar(pasta_n)

    guia = dict((str(p.get("id")), p.get("pergunta_guia") or "") for p in partes)
    for p in prop["partes"]:
        p["pergunta_guia"] = guia.get(p["id"], "")
    prop["mudou"] = RD.mudou(anterior, prop) if anterior else []
    # o fecho da IA só vale se o que ele cita ficou nos blocos (a revisão pode ter
    # sido desfeita); senão, a frase padrão do código
    prop["fecho"] = N._fecho_valido(crit.get("fecho"), prop["blocos"]) or \
        N.fecho_padrao(prop["blocos"], alvo)
    prop["sugestoes"] = list(crit.get("sugestoes") or N.sugestoes_padrao(alvo))
    prop["dados_juiz"] = dados_juiz_da(res_j)
    prop["emendas"] = emendas_da(res_j)
    prop["custos"] = [dict(c) for c in conta.custos]
    prop["custo_usd"] = round(conta.custo, 8)
    prop["modelos_usados"] = dict(conta.modelos)
    for x in conta.avisos:
        _aviso(prop["avisos"], x)
    prop.update({
        "narrativa": nid, "criadoEm": _agora(), "pedido": pedido or None, "seed": seed,
        "perfil": perfil or None, "fonte_partes": fonte_partes,
        "pedido_aplicado": None if not ped else dict(
            (k, copy.deepcopy(ped.get(k))) for k in ("estados_extra", "alvo_s", "tom",
                                                      "pessoa_abre", "pessoa_fecha", "pessoas_fora")),
        "trocas": trocas, "problemas": list(crit.get("problemas") or []),
        "obrigatorios_dentro": list(sol.get("obrigatorios_dentro") or []),
        "faltaram_obrigatorios": list(sol.get("faltaram_obrigatorios") or []),
        "pendencias": list(sol.get("pendencias") or []),
        "validacao": {"ok": True, "erros_descartados": erros[:20],
                      "avisos": list(RV.validar(prop, trechos)["avisos"])},
        "ids_descartados": conta.descartados})
    prop["texto_md"] = MD.md(prop)
    final = RV.validar(prop, trechos)
    if not final["ok"]:
        raise Falha("falhou", "a proposta não passou na conferência com o livro de falas")
    prog()
    saida = gravar(a.saida or os.path.join(pasta_n, "proposta-%d.json" % n), prop)
    return _fechar("montar", nid, conta, saida, n=n, alvo_s=prop["alvo_s"],
                   tolerancia_s=prop["tolerancia_s"], duracao_s=prop["duracao_s"],
                   dentro=prop["dentro"], fora_da_tolerancia=prop.get("fora_da_tolerancia"),
                   origem_alvo=prop["origem_alvo"], blocos=len(prop["blocos"]),
                   mudou=list(prop["mudou"]))


# ------------------------------------------------------------------ estimar
def cmd_estimar(a):
    """Custo previsto por etapa, SEM rede e sem gravar (compatível com a faixa do
    VIBE.falasIA.estimar: usd_min/usd_max por etapa)."""
    plano, pasta_n, nid = carregar_plano(a.plano)
    cat = CAT.carregar()
    avisos = []
    _p(1, 2, "lendo as falas")
    trechos = carregar_trechos(a.pasta, filtro_de(a, plano))
    ficha = ficha_atual(pasta_n, trechos, avisos)
    mods, av = modelos_de(a, plano, a.pasta, cat)
    for x in av:
        _aviso(avisos, x)
    ctx = contexto_diretor_de(getattr(a, "contexto_diretor", None))
    cands = RC.gerar(trechos, {"estados": estados_validos(plano.get("estados"))})
    alvo = alvo_de(a, plano, ctx, N.resumir_respostas(historico_de(plano, pasta_n)), None,
                   ficha, [])[0]
    n_partes = len((ctx or {}).get("blocos") or []) or 4
    n_blocos = max(3, int(round(alvo / SEG_POR_BLOCO)))
    _p(2, 2, "estimando o custo")
    est = N.estimar_custos(ficha, dict(mods, juiz=mods["juiz"]), n_candidatos=len(cands),
                           n_partes=n_partes, n_blocos=n_blocos, catalogo=cat)
    por_etapa = dict((etapa, {"modelo": e.get("modelo"), "min": e.get("usd_min"),
                              "max": e.get("usd_max"), "tokens_entrada": e.get("tokens_entrada")})
                     for etapa, e in (est.get("etapas") or {}).items())
    if est.get("sem_preco"):
        _aviso(avisos, "sem preço conhecido para: %s" % ", ".join(est["sem_preco"]))
    return resumo("estimar", nid, ok=True, estado="pronto", avisos=avisos,
                  modelos_usados=dict(mods), custo_estimado_usd=por_etapa,
                  custo_estimado_total={"min": est.get("usd_min"), "max": est.get("usd_max")},
                  estimativa=est, alvo_s=alvo, candidatos=len(cands), trechos=len(trechos))


# ------------------------------------------------------------------ listar
def pasta_narrativas(pasta):
    return os.path.join(str(pasta or ""), LIVRO.SUBPASTA, "narrativas")


def cmd_listar(a):
    base = pasta_narrativas(a.pasta)
    _p(1, 1, "listando as narrativas")
    lista = []
    for nome in sorted(os.listdir(base)) if os.path.isdir(base) else []:
        d = os.path.join(base, nome)
        if not os.path.isdir(d):
            continue
        plano = _ler_json(os.path.join(d, ARQ_PLANO)) or {}
        aprovada = _ler_json(os.path.join(d, "aprovada.json"), bak=False)
        props = sorted(_propostas_em_disco(d))
        ultima = _ler_json(os.path.join(d, "proposta-%d.json" % props[-1])) if props else None
        lista.append({
            "id": str(plano.get("id") or nome), "pasta": d, "plano": bool(plano),
            "criadoEm": plano.get("criadoEm"), "acervo": plano.get("acervo") or "",
            "entradaId": plano.get("entradaId") or "", "alvo_s": plano.get("alvo_s"),
            "analise": os.path.exists(os.path.join(d, ARQ_ANALISE)),
            "perguntas": sorted(_rodadas_em_disco(d)), "propostas": props,
            "propostaAtual": plano.get("propostaAtual"),
            "ultima": None if not ultima else {"n": ultima.get("n"), "duracao_s": ultima.get("duracao_s"),
                                                "dentro": ultima.get("dentro"),
                                                "origem_alvo": ultima.get("origem_alvo"),
                                                "blocos": len(ultima.get("blocos") or [])},
            "aprovada": bool(aprovada),
            "aprovadaEm": (aprovada or {}).get("aprovadaEm") or plano.get("aprovadaEm")})
    lista.sort(key=lambda x: (str(x.get("criadoEm") or ""), x["id"]), reverse=True)
    return resumo("listar", "", ok=True, estado="pronto", saida=base, narrativas=lista)


# ------------------------------------------------------------------ main
CMDS = {"analisar": cmd_analisar, "perguntar": cmd_perguntar, "montar": cmd_montar,
        "estimar": cmd_estimar, "listar": cmd_listar}


def _nid_de(a):
    try:
        return carregar_plano(getattr(a, "plano", None))[2]
    except Exception:
        return ""


def executar(sub, a):
    """Roda o subcomando e devolve o dict do RESUMO. Nunca levanta."""
    try:
        return CMDS[sub](a)
    except Falha as f:
        return resumo(sub, _nid_de(a), estado=f.estado, motivo=f.motivo)
    except KeyboardInterrupt:
        return resumo(sub, _nid_de(a), estado="cancelado", motivo="você cancelou; nada foi gravado")
    except Exception as exc:        # rede de segurança: nunca stacktrace no painel
        print("AVISO narrativa: %s: %s" % (type(exc).__name__, str(exc)[:300]),
              file=sys.stderr, flush=True)
        return resumo(sub, _nid_de(a), estado="falhou",
                      motivo="não consegui terminar desta vez (%s)" % (str(exc)[:160] or
                                                                         type(exc).__name__))


def _parser():
    comum = argparse.ArgumentParser(add_help=False)
    comum.add_argument("--pasta", required=True, help="pasta de trabalho (a do falas/livro.json)")
    comum.add_argument("--plano", default=None, help="falas/narrativas/<id>/plano.json")
    grupo = comum.add_mutually_exclusive_group()
    grupo.add_argument("--acervo", default=None)
    grupo.add_argument("--entrada", default=None)
    comum.add_argument("--modelo-grosso", dest="modelo_grosso", default=None)
    comum.add_argument("--modelo-forte", dest="modelo_forte", default=None)
    comum.add_argument("--juiz", default=None, help="id do juiz ou off")
    comum.add_argument("--perfil", default=None, choices=PERFIS)
    comum.add_argument("--sessao", default=None)
    comum.add_argument("--saida", default=None, help="arquivo de saída (gravado só no fim)")
    comum.add_argument("--seco", action="store_true", help="IA falsa determinística, sem rede")
    comum.add_argument("--alvo-s", dest="alvo_s", type=float, default=None)
    comum.add_argument("--contexto-diretor", dest="contexto_diretor", default=None)
    ap = argparse.ArgumentParser(prog="brain.falas.narrativa_cli",
                                 description="Narrativa da fala: analisar, perguntar, montar.")
    subs = ap.add_subparsers(dest="sub")
    subs.add_parser("analisar", parents=[comum])
    p = subs.add_parser("perguntar", parents=[comum])
    p.add_argument("--rodada", type=int, default=None)
    p = subs.add_parser("montar", parents=[comum])
    p.add_argument("--versao", type=int, default=None)
    p.add_argument("--pedido", default=None)
    p.add_argument("--seed", type=int, default=0)
    subs.add_parser("estimar", parents=[comum])
    subs.add_parser("listar", parents=[comum])
    return ap


def _com_teto_de_tempo(fn, teto=TIMEOUT_S):
    """Cada chamada à OpenRouter com timeout ≤ `teto` s (o narrativa_ia não expõe
    o timeout; o `openrouter.chat` é buscado pelo nome na hora da chamada)."""
    original = OR.chat

    def chat(*args, **kwargs):
        kwargs["timeout"] = min(_num(kwargs.get("timeout"), teto) or teto, teto)
        return original(*args, **kwargs)

    OR.chat = chat
    try:
        return fn()
    finally:
        OR.chat = original


def main(argv=None):
    try:  # o RESUMO leva acento; o console do Windows não é UTF-8 por padrão
        sys.stdout.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass
    argv = list(sys.argv[1:] if argv is None else argv)
    sub = argv[0] if argv and argv[0] in SUBCOMANDOS else ""
    try:
        a = _parser().parse_args(argv)
    except SystemExit:
        a = None
    if a is None or not a.sub:
        motivo = ("subcomando desconhecido (use: %s)" % ", ".join(SUBCOMANDOS)) if not sub \
            else "argumentos inválidos"
        saida = resumo(sub or (argv[0] if argv else ""), "", estado="falhou", motivo=motivo)
    elif a.sub != "listar" and not a.plano:
        saida = resumo(a.sub, "", estado="falhou", motivo="faltou o plano da narrativa (--plano)")
    else:
        saida = _com_teto_de_tempo(lambda: executar(a.sub, a))
    print("RESUMO " + json.dumps(saida, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
