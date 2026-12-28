# -*- coding: utf-8 -*-
"""IA da narrativa da fala (fala 2.0, F3): rodada 0, perguntas dinâmicas, partes,
candidatos por parte, juiz (Jev como camada de dados), crítica e pedido em texto.

Biblioteca pura (sem CLI — o `narrativa_cli.py` é da próxima fase). Cada etapa
recebe dados já projetados do livro e devolve um dict pronto para gravar:

  - `montar_digesto(trechos)`            → digesto (texto de TODAS as falas, rótulos F<n>);
  - `analisar(digesto, modelo_grosso)`    → ficha do corpus (analise.json);
  - `perguntar(ficha, historico, estados, texto_livre, rodada, modelo_grosso)`
                                          → ≤ 3 perguntas ou `fim` (perguntas-r<n>.json);
  - `partes(ficha, respostas, alvo_s, modelo_forte)` → 3–6 partes com Σ = alvo × 0,95;
  - `candidatos_por_parte(partes, candidatos, digesto, pedido_texto, modelo_grosso)`;
  - `juiz(candidatos, partes, pares, juiz_modelo)` → dados_juiz + emendas (Jev);
  - `criticar(proposta, candidatos, modelo_forte)` → trocas, fecho, sugestões;
  - `interpretar_pedido(texto, ficha, candidatos, modelo_grosso)` → estados extras etc.;
  - `estimar_custos(digesto, modelos)` → faixa de US$ por etapa, sem rede;
  - apoio: `ficha_local`, `resumir_respostas`, `texto_historico`, `distribuir`,
    `partes_reserva`, `partes_do_diretor`, `rotular_candidatos`, `validar_escolhas`,
    `heuristica_por_parte`, `checklist`, `pedido_local`, `eco_confere`.

Regras (contrato F3, 25/09):
  - o LLM NUNCA vê `trechoId`: vê rótulos `F<n>` (trecho do digesto), `F<n>.<k>`
    (candidato k do trecho F<n>) e `P<n>` (pessoa). O código traduz de volta e
    descarta o que não existe, contando em `descartados`/`avisos`;
  - o digesto vai PRIMEIRO na mensagem do usuário e o `SISTEMA` é o mesmo em todas
    as etapas (prefixo estável = cache); `session_id` = `sessao`;
  - política da fala do cliente comum (`provider.require_parameters`,
    `data_collection: deny`, `usage.include`); `reasoning.effort` = o do catálogo
    (Luna low, Opus medium; juiz de reserva Luna none dentro do `jev`);
  - custo de cada chamada vai para `custos.jsonl` pelo `registrar`
    (ferramenta `falas_narrativa` ou `narrativa_juiz`, detalhe
    `{narrativa, etapa}`, tokens com `raciocinio`) e volta no resultado
    (`custo_usd`, `custos[]`, `tokens`);
  - nenhuma etapa derruba o fluxo: IA fora do ar → reserva (banco fixo de
    perguntas, estruturas_pt.json, heurística, checklist em código) com `estado`
    = o motivo (sem_chave, sem_credito, …) e um aviso leigo;
  - `ia=IA_FALSA` (modo `--seco`) responde sem rede, determinístico, pelas
    heurísticas — e a resposta passa pela MESMA validação da IA de verdade.

Configuração comum (argumentos só-nomeados de toda etapa): `ia` (None = OpenRouter;
`IA_FALSA` ou qualquer objeto com `responder(etapa, contexto)`), `chave`, `sessao`,
`narrativa` (id da narrativa, vai no detalhe do custo), `registrar` (padrão
`brain.util.custos.registrar`, buscado na hora), `catalogo`.

Resultado comum (além do conteúdo da etapa): `ok` (resultado utilizável), `estado`
(pronto|sem_chave|sem_credito|modelo_indisponivel|contexto_excedido|json_invalido|
falhou), `motivo`, `fonte` (ia|seco|reserva|codigo|diretor|off), `custo_usd`,
`custos[{ferramenta, modelo, usd, tokens, etapa}]`, `tokens{entrada, saida,
raciocinio}`, `modelos_usados{papel: id}`, `avisos[]`.
"""
from __future__ import annotations

import copy
import json
import math
import os
import re
import unicodedata

from brain.ia import chaves as CHAVES
from brain.ia import esquema as ESQ
from brain.ia import jev as JEV
from brain.ia import openrouter as OR
from brain.ia.json_solto import RespostaIlegivel
from brain.util import custos as CUSTOS

PASTA = os.path.dirname(os.path.abspath(__file__))
ARQ_ESTRUTURAS = os.path.join(PASTA, "estruturas_pt.json")
ARQ_PERGUNTAS = os.path.join(PASTA, "perguntas_reserva.json")

FERRAMENTA = "falas_narrativa"
FERRAMENTA_JUIZ = "narrativa_juiz"
TITULO = "DECUPA.VIDEO - Narrativa da fala"
SCHEMA = 1

TIPOS = ("testemunho", "casamento", "institucional")
TONS = ("neutro", "emocionado", "engracado", "institucional")
PAPEIS_CAND = ("abertura", "meio", "fecho", "ponte")
ESTADOS_PLANO = ("obrigatoria", "fora")

MAX_PERGUNTAS = 3
HEADER_MAX = 12
LABEL_MAX = 60
DESCRICAO_MAX = 140
QUESTION_MAX = 200
MIN_OPCOES, MAX_OPCOES = 2, 4
PARTES_MIN, PARTES_MAX = 3, 6
PARTE_MIN_S = 3.0
FATOR_ALVO = 0.95
ROTULO_PARTE_MAX = 24
TEMAS_MAX = 8
TEMA_MAX = 60
FORTES_MAX = 12
FORTE_SCORE_MIN = 60
POR_PARTE_MAX = 10
ECO_TOKENS = 5
ECO_MIN_FRACAO = 0.8           # «eco ≥ 4/5 tokens»
FECHO_MAX = 160
SUGESTOES_MAX = 4
SUGESTAO_ROTULO_MAX = 30
SUGESTAO_PEDIDO_MAX = 140
CRITICA_ITERACOES = 2
TEXTO_DIGESTO_MAX = 1200       # caracteres por trecho no digesto
LIMITE_DIGESTO = 400000        # caracteres do digesto inteiro (≈ 115 mil tokens)
TEXTO_CAND_MAX = 400

# Checklist pt-BR da crítica (contrato F3)
ABRE_PROIBIDO = ("e", "aí", "então", "mas", "porque", "daí", "tipo", "né", "assim",
                 "é", "bom", "olha", "enfim")
FECHA_PROIBIDO = ("né", "sabe", "entendeu", "tá")

SISTEMA = (
    "Você é o assistente de narrativa do DECUPA.VIDEO: ajuda um editor de vídeo a "
    "montar um roteiro SÓ com falas reais já gravadas. Regras invioláveis: (1) nunca "
    "invente, reescreva ou resuma uma fala — cite apenas os rótulos que aparecem no "
    "material (F<n> para uma fala, F<n>.<k> para um recorte dela, P<n> para uma "
    "pessoa); (2) rótulo que não existe é descartado pelo sistema; (3) escreva em "
    "português do Brasil, frases curtas, para leigos; (4) responda SOMENTE com o JSON "
    "pedido.")

_RE_F = re.compile(r"^\s*[Ff]\s*(\d+)\s*$")
_RE_FK = re.compile(r"^\s*[Ff]\s*(\d+)\s*[.:]\s*(\d+)\s*$")
_RE_P = re.compile(r"^\s*[Pp]\s*(\d+)\s*$")


# ------------------------------------------------------------------ utilidades
def _num(v, padrao=0.0):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return padrao
    return f if math.isfinite(f) else padrao


def _txt(v, limite=None):
    s = " ".join(str(v if v is not None else "").split())
    if limite and len(s) > limite:
        corte = s[:limite - 1]
        if " " in corte[limite // 2:]:
            corte = corte[:corte.rfind(" ")]
        s = corte.rstrip(" ,;.:") + "…"
    return s


def _seg(v):
    """4.5 → «4,5 s»; 75 → «1:15»."""
    v = max(0.0, _num(v))
    if v >= 60:
        m, s = divmod(int(round(v)), 60)
        return "%d:%02d" % (m, s)
    return ("%.1f s" % v).replace(".", ",")


def normalizar(palavra):
    s = unicodedata.normalize("NFC", str(palavra or "")).lower().replace("’", "'")
    return s.strip(".,!?…;:\"'“”‘’()[]{}«»-–—/ ")


def sem_acento(s):
    return "".join(c for c in unicodedata.normalize("NFD", str(s or ""))
                   if unicodedata.category(c) != "Mn")


def tokens(texto):
    return [t for t in (normalizar(p) for p in str(texto or "").split()) if t]


def eco_confere(eco_ia, texto_real, n=ECO_TOKENS, fracao=ECO_MIN_FRACAO):
    """O eco da IA bate com o começo real do candidato? Compara as `n` primeiras
    palavras (sem acento/pontuação, em qualquer ordem): precisa de ≥ 80 % (4/5)."""
    real = [sem_acento(t) for t in tokens(texto_real)[:n]]
    dito = [sem_acento(t) for t in tokens(eco_ia)[:n]]
    if not real or not dito:
        return False
    sobra = list(dito)
    acertos = 0
    for t in real:
        if t in sobra:
            sobra.remove(t)
            acertos += 1
    return acertos >= int(math.ceil(fracao * len(real)))


def ref_f(valor):
    m = _RE_F.match(str(valor or ""))
    return ("F%d" % int(m.group(1))) if m else None


def ref_fk(valor):
    m = _RE_FK.match(str(valor or ""))
    return ("F%d.%d" % (int(m.group(1)), int(m.group(2)))) if m else None


def ref_p(valor):
    m = _RE_P.match(str(valor or ""))
    return ("P%d" % int(m.group(1))) if m else None


def _ler_json(caminho):
    with open(caminho, encoding="utf-8") as fh:
        return json.load(fh)


def estruturas():
    return _ler_json(ARQ_ESTRUTURAS)


def banco_perguntas():
    return _ler_json(ARQ_PERGUNTAS)


def _registrar_padrao(*a, **k):
    # buscado NA HORA: os testes trocam `brain.util.custos.registrar`
    return CUSTOS.registrar(*a, **k)


# ------------------------------------------------------------ conversa com a IA
class _Cfg(object):
    """Configuração + acumulador de custo/aviso de UMA etapa."""

    def __init__(self, etapa, ia=None, chave=None, sessao=None, narrativa=None,
                 registrar=None, catalogo=None):
        self.etapa = etapa
        self.ia = ia
        self.chave = chave
        self.sessao = sessao
        self.narrativa = narrativa
        self.registrar = registrar if registrar is not None else _registrar_padrao
        self.catalogo = catalogo
        self.custos = []
        self.avisos = []
        self.modelos = {}
        self.estado = "pronto"
        self.motivo = ""

    def detalhe(self, sub=None):
        return {"narrativa": self.narrativa, "etapa": sub or self.etapa}

    def aviso(self, texto):
        if texto and texto not in self.avisos:
            self.avisos.append(texto)

    def falhou(self, exc):
        self.estado, self.motivo = estado_de(exc)
        self.aviso(self.motivo)

    def somar(self, ferramenta, modelo, usd, tokens=None, sub=None):
        self.custos.append({"ferramenta": ferramenta, "modelo": modelo,
                            "usd": round(float(usd or 0.0), 12), "tokens": tokens,
                            "etapa": sub or self.etapa})

    def fechar(self, saida, fonte):
        """Acrescenta ao dict da etapa os campos comuns do resultado."""
        tok = {"entrada": 0, "saida": 0, "raciocinio": 0}
        for c in self.custos:
            for k in tok:
                tok[k] += int((c.get("tokens") or {}).get(k) or 0)
        saida.update({
            "ok": True, "estado": self.estado, "motivo": self.motivo, "fonte": fonte,
            "custo_usd": round(sum(c["usd"] for c in self.custos), 12),
            "custos": self.custos, "tokens": tok, "modelos_usados": dict(self.modelos),
            "avisos": list(self.avisos)})
        return saida


def estado_de(exc):
    """(estado do RESUMO, motivo leigo) de uma exceção da IA."""
    if isinstance(exc, CHAVES.SemChave):
        return "sem_chave", "a chave da OpenRouter não está configurada (Ajustes › Chaves)"
    if isinstance(exc, RespostaIlegivel):
        return "json_invalido", "a IA respondeu fora do formato combinado"
    if isinstance(exc, OR.ErroHTTP):
        corpo = str(exc).lower()
        if exc.codigo in (401, 403):
            return "sem_chave", "a OpenRouter recusou a chave (Ajustes › Chaves)"
        if exc.codigo == 402:
            return "sem_credito", "acabou o crédito da OpenRouter"
        if exc.codigo == 413 or "context" in corpo or "too long" in corpo:
            return "contexto_excedido", "o material não coube no modelo escolhido"
        if exc.codigo in (400, 404) and ("model" in corpo or exc.codigo == 404):
            return "modelo_indisponivel", "o modelo escolhido não está disponível agora"
        return "falhou", "a OpenRouter respondeu com erro %s" % exc.codigo
    return "falhou", "a IA não respondeu desta vez (%s)" % (
        str(exc)[:160] or type(exc).__name__)


def _pedir(cfg, papel, modelo, esquema, usuario, dado, contexto, max_tokens=1500,
           nome="resposta"):
    """Uma chamada JSON da etapa. Com `cfg.ia` (IA falsa) responde sem rede; a
    resposta falsa passa pelo MESMO esquema. -> dados (dict) ou levanta."""
    cfg.modelos[papel] = modelo
    if cfg.ia is not None:
        dados = cfg.ia.responder(cfg.etapa, copy.deepcopy(contexto))
        erros = ESQ.erros(dados, esquema)
        if erros:
            falha = RespostaIlegivel("a IA falsa respondeu fora do formato")
            falha.erros = erros
            raise falha
        cfg.somar(FERRAMENTA, modelo, 0.0, None)
        return dados
    try:
        resposta = OR.chat_json(
            modelo, esquema, sistema=SISTEMA, dado=dado or None, usuario=usuario,
            chave=cfg.chave, max_tokens=max_tokens, session_id=cfg.sessao,
            registrar=cfg.registrar, ferramenta=FERRAMENTA, detalhe=cfg.detalhe(),
            nome_esquema=nome, titulo=TITULO, catalogo=cfg.catalogo,
            aviso=cfg.aviso)
    except Exception as exc:
        custo = float(getattr(exc, "custo", 0.0) or 0.0)
        if custo:
            cfg.somar(FERRAMENTA, modelo, custo, None)
        raise
    cfg.somar(FERRAMENTA, resposta.get("modelo") or modelo, resposta.get("custo"),
              resposta.get("tokens"))
    return resposta.get("dados") or {}


# ------------------------------------------------------------------ digesto
_PALAVRAS_TIPO = {
    "casamento": ("casamento", "casar", "casal", "noiva", "noivo", "noivos", "aliança",
                  "marido", "esposa", "namoro", "namorado", "namorada", "altar", "festa"),
    "institucional": ("empresa", "equipe", "time", "cliente", "clientes", "evento",
                      "encontro", "projeto", "colaboradores", "parceiros", "mercado",
                      "resultado", "resultados", "negócio", "produto"),
    "testemunho": ("antes", "depois", "mudou", "mudança", "recomendo", "ajudou",
                   "vida", "consegui", "problema", "tratamento"),
}


def _score_de(t):
    s = t.get("score")
    if isinstance(s, (int, float)) and not isinstance(s, bool):
        return int(round(s))
    try:
        from brain.falas import heuristica as HEUR
        return int(HEUR.pontuar_heuristico(t).get("score") or 0)
    except Exception:
        return 0


def voz_de_fora(t):
    """Trecho de quem pergunta/bastidor: motivo da pilha ou todas as unidades
    marcadas `outra_voz`."""
    motivo = str(t.get("motivoPilha") or t.get("motivo_pilha") or "")
    if motivo in ("diretor", "bastidor"):
        return True
    us = [u for u in (t.get("unidades") or []) if isinstance(u, dict)]
    return bool(us) and all("outra_voz" in (u.get("flags") or []) for u in us)


def _util(t):
    return str(t.get("pilha") or "duvida") not in ("lixo",) and not voz_de_fora(t)


def montar_digesto(trechos, limite=LIMITE_DIGESTO):
    """Digesto de TODAS as falas (trechos projetados do livro, na ordem dada).

    -> {texto, rotulos{F<n>: trechoId}, pessoas{P<n>: pessoaId}, itens[{ref,
        trecho_id, pessoa_ref, pessoa_id, pessoa, sprite, dur_s, texto, pilha,
        score_h, voz_fora, fonte_id, arquivo}], avisos[]}
    Determinístico: os mesmos trechos na mesma ordem dão o mesmo texto (cache)."""
    itens, rotulos, pessoas, nomes = [], {}, {}, {}
    ordem_p = []
    for t in trechos or []:
        if not isinstance(t, dict):
            continue
        tid = str(t.get("id") or t.get("trecho_id") or t.get("trechoId") or "")
        if not tid:
            continue
        pid = str(t.get("pessoaId") or t.get("pessoa_id") or "")
        if pid not in ordem_p:
            ordem_p.append(pid)
            pessoas["P%d" % len(ordem_p)] = pid
            nomes[pid] = str(t.get("pessoa") or "")
        ref = "F%d" % (len(itens) + 1)
        rotulos[ref] = tid
        texto = _txt(t.get("textoEfetivo") if t.get("textoEfetivo") is not None
                     else t.get("texto"))
        itens.append({
            "ref": ref, "trecho_id": tid, "pessoa_ref": "P%d" % (ordem_p.index(pid) + 1),
            "pessoa_id": pid, "pessoa": str(t.get("pessoa") or ""),
            "sprite": str(t.get("spriteAbs") or t.get("sprite") or ""),
            "dur_s": round(_num(t.get("duracaoAposCortes"), _num(t.get("duracao"))), 3),
            "texto": texto, "pilha": str(t.get("pilha") or "duvida"),
            "score_h": _score_de(t), "voz_fora": voz_de_fora(t),
            "fonte_id": str(t.get("fonteId") or ""), "arquivo": str(t.get("arquivo") or ""),
            "util": _util(t)})
    linhas = ["MATERIAL COMPLETO — %d falas de %d pessoas." % (len(itens), len(pessoas)),
              "PESSOAS (rótulo = nome no livro):"]
    for pref, pid in pessoas.items():
        linhas.append("%s = %s" % (pref, nomes.get(pid) or "pessoa não identificada"))
    linhas.append("FALAS (rótulo | pessoa | duração | situação | fala):")
    avisos, total = [], 0
    for it in itens:
        situacao = "voz de fora" if it["voz_fora"] else {
            "ouro": "boa", "duvida": "dúvida", "variacao": "outra versão (retake)",
            "lixo": "descartada"}.get(it["pilha"], it["pilha"])
        fala = _txt(it["texto"], TEXTO_DIGESTO_MAX).replace('"', "'")
        linha = '%s | %s | %s | %s | "%s"' % (it["ref"], it["pessoa_ref"], _seg(it["dur_s"]),
                                               situacao, fala)
        total += len(linha)
        if limite and total > limite:
            avisos.append("o material é grande demais: a IA leu só as primeiras %d falas"
                          % (itens.index(it)))
            break
        linhas.append(linha)
    return {"texto": "\n".join(linhas), "rotulos": rotulos, "pessoas": pessoas,
            "itens": itens, "avisos": avisos}


def _digesto_de(obj):
    """Aceita o digesto (dict de `montar_digesto`), a ficha (que guarda texto +
    rótulos) ou uma lista de trechos."""
    if isinstance(obj, list):
        return montar_digesto(obj)
    obj = obj if isinstance(obj, dict) else {}
    if isinstance(obj.get("digesto"), dict):
        return obj["digesto"]
    if isinstance(obj.get("texto"), str) and isinstance(obj.get("rotulos"), dict):
        return obj
    return {"texto": str(obj.get("digesto") or ""), "rotulos": dict(obj.get("rotulos") or {}),
            "pessoas": dict(obj.get("pessoas_rotulos") or {}),
            "itens": list(obj.get("itens") or []), "avisos": []}


def tipo_por_palavras(digesto):
    """Tipo sugerido pelo vocabulário (reserva quando a IA não responde)."""
    conta = dict((k, 0) for k in _PALAVRAS_TIPO)
    for it in digesto.get("itens") or []:
        for tok in tokens(it.get("texto")):
            for tipo, lista in _PALAVRAS_TIPO.items():
                if tok in lista:
                    conta[tipo] += 1
    melhor = max(TIPOS, key=lambda k: (conta[k], k == "institucional"))
    return melhor if conta[melhor] > 0 else estruturas().get("padrao", "institucional")


def ficha_local(digesto):
    """A parte da ficha que o CÓDIGO calcula (sem IA): pessoas, minutagem útil,
    fortes pela heurística, voz de fora. Formato de analise.json."""
    dig = _digesto_de(digesto)
    itens = dig.get("itens") or []
    pessoas = []
    for pref, pid in (dig.get("pessoas") or {}).items():
        dele = [i for i in itens if i.get("pessoa_id") == pid]
        uteis = [i for i in dele if i.get("util")]
        com_sprite = sorted([i for i in dele if i.get("sprite")],
                            key=lambda i: (-int(i.get("score_h") or 0), itens.index(i)))
        fontes = []
        for i in dele:
            f = i.get("fonte_id") or i.get("arquivo")
            if f and f not in fontes:
                fontes.append(f)
        pessoas.append({
            "pessoaId": pid, "ref": pref, "nome": (dele[0].get("pessoa") if dele else "") or "",
            "nome_fonte": "livro", "sprite": com_sprite[0]["sprite"] if com_sprite else "",
            "fontes": fontes, "util_s": round(sum(i["dur_s"] for i in uteis), 1),
            "n_trechos": len(dele), "voz_fora": bool(dele) and all(i.get("voz_fora") for i in dele)})
    fortes = sorted([i for i in itens if i.get("util") and i.get("pilha") in ("ouro", "duvida")
                     and int(i.get("score_h") or 0) >= FORTE_SCORE_MIN],
                    key=lambda i: (-int(i.get("score_h") or 0), itens.index(i)))[:FORTES_MAX]
    return {"schema": SCHEMA, "pessoas": pessoas,
            "minutagem_util_s": round(sum(i["dur_s"] for i in itens if i.get("util")), 1),
            "temas": [], "fortes": [i["trecho_id"] for i in fortes], "fortes_ia": [],
            "fora_n": sum(1 for i in itens if i.get("voz_fora")),
            "tom": None, "tipo_sugerido": tipo_por_palavras(dig),
            "n_trechos": len(itens), "digesto": dig.get("texto") or "",
            "rotulos": dict(dig.get("rotulos") or {}),
            "pessoas_rotulos": dict(dig.get("pessoas") or {}), "itens": itens}


# ------------------------------------------------------------------ analisar
_LISTA_STR = {"type": "array", "items": {"type": "string"}}

ESQUEMA_ANALISE = {
    "type": "object", "additionalProperties": False,
    "required": ["pessoas", "temas", "fortes", "tom", "tipo_sugerido"],
    "properties": {
        "pessoas": {"type": "array", "maxItems": 40, "items": {
            "type": "object", "additionalProperties": False, "required": ["ref", "nome"],
            "properties": {"ref": {"type": "string"}, "nome": {"type": "string"}}}},
        "temas": {"type": "array", "maxItems": TEMAS_MAX, "items": {
            "type": "object", "additionalProperties": False, "required": ["tema", "refs"],
            "properties": {"tema": {"type": "string"}, "refs": _LISTA_STR}}},
        "fortes": _LISTA_STR,
        "tom": {"type": "string", "enum": list(TONS)},
        "tipo_sugerido": {"type": "string", "enum": list(TIPOS)},
    }}

INSTR_ANALISE = (
    "TAREFA: leia TODAS as falas acima e devolva a ficha do material.\n"
    "- pessoas: para cada P<n> cujo nome no livro é genérico («Pessoa 1», «pessoa não "
    "identificada»), o nome que a própria pessoa diz ao se apresentar («eu sou a …», «meu "
    "nome é …»); nome = \"\" se ela não se apresenta. Não invente nome.\n"
    "- temas: até %d assuntos que se repetem, cada um com os rótulos F<n> das falas que "
    "tratam dele (tema curto, até 6 palavras).\n"
    "- fortes: até %d rótulos F<n> das falas mais fortes para um vídeo (emoção, clareza, "
    "frase inteira).\n"
    "- tom: o tom dominante (neutro, emocionado, engracado, institucional).\n"
    "- tipo_sugerido: testemunho, casamento ou institucional.") % (TEMAS_MAX, FORTES_MAX)

NOME_GENERICO = re.compile(r"^\s*(pessoa(\s+\d+|\s+n[ãa]o\s+identificada)?)?\s*$", re.I)


def _nome_confere(nome, textos):
    """O nome que a IA deu aparece nas falas da própria pessoa?"""
    toks = [sem_acento(t) for t in tokens(nome)]
    if not toks or len(" ".join(toks)) < 2:
        return False
    fala = set()
    for txt in textos:
        fala.update(sem_acento(t) for t in tokens(txt))
    return all(t in fala for t in toks)


def _refs_validas(lista, rotulos, cont, chave="inventados"):
    saida = []
    for r in lista if isinstance(lista, list) else []:
        ref = ref_f(r)
        if ref is None or ref not in rotulos:
            cont[chave] = cont.get(chave, 0) + 1
            continue
        tid = rotulos[ref]
        if tid not in saida:
            saida.append(tid)
    return saida


def analisar(digesto, modelo_grosso, ia=None, chave=None, sessao=None, narrativa=None,
             registrar=None, catalogo=None):
    """Rodada 0: ficha do corpus (formato analise.json).

    `digesto` = dict de `montar_digesto` (ou a lista de trechos projetados). O
    código calcula pessoas/minutagem/fortes/voz de fora; a IA só acrescenta nome
    por autoapresentação (conferido nas falas da pessoa), temas, fortes_ia, tom e
    tipo — tudo por rótulo, traduzido para trechoId.
    -> ficha {schema, pessoas[{pessoaId, ref, nome, nome_fonte, sprite, fontes[],
       util_s, n_trechos, voz_fora}], minutagem_util_s, temas[{tema, trechoIds[]}],
       fortes[trechoId] (heurística), fortes_ia[trechoId], fora_n, tom,
       tipo_sugerido, n_trechos, digesto (texto), rotulos{F<n>: trechoId},
       pessoas_rotulos{P<n>: pessoaId}, itens[], descartados{}, + campos comuns}"""
    cfg = _Cfg("analisar", ia, chave, sessao, narrativa, registrar, catalogo)
    dig = _digesto_de(digesto)
    for a in dig.get("avisos") or []:
        cfg.aviso(a)
    ficha = ficha_local(dig)
    cont = {}
    if not dig.get("itens"):
        cfg.estado, cfg.motivo = "sem_trechos", "não há falas no escopo para ler"
        cfg.aviso(cfg.motivo)
        ficha["descartados"] = cont
        return cfg.fechar(ficha, "codigo")
    try:
        dados = _pedir(cfg, "grosso", modelo_grosso, ESQUEMA_ANALISE, INSTR_ANALISE,
                       dig["texto"], {"digesto": dig, "ficha": ficha}, 1800, "ficha")
    except Exception as exc:
        cfg.falhou(exc)
        cfg.aviso("a ficha saiu só com o que o sistema mede (sem temas nem nomes)")
        ficha["descartados"] = cont
        return cfg.fechar(ficha, "reserva")
    rot = dig.get("rotulos") or {}
    por_ref = dict((p["ref"], p) for p in ficha["pessoas"])
    textos = {}
    for it in dig.get("itens") or []:
        textos.setdefault(it.get("pessoa_ref"), []).append(it.get("texto") or "")
    for item in dados.get("pessoas") or []:
        pref = ref_p(item.get("ref"))
        nome = _txt(item.get("nome"), 40)
        if pref not in por_ref:
            cont["pessoas_inventadas"] = cont.get("pessoas_inventadas", 0) + 1
            continue
        p = por_ref[pref]
        if not nome or not NOME_GENERICO.match(p.get("nome") or ""):
            continue            # o livro já tem nome (o editor ou o motor deu)
        if _nome_confere(nome, textos.get(pref) or []):
            p["nome"], p["nome_fonte"] = nome, "autoapresentacao"
        else:
            cont["nomes_sem_prova"] = cont.get("nomes_sem_prova", 0) + 1
    temas = []
    for item in dados.get("temas") or []:
        ids = _refs_validas(item.get("refs"), rot, cont)
        tema = _txt(item.get("tema"), TEMA_MAX)
        if tema and ids:
            temas.append({"tema": tema, "trechoIds": ids})
    ficha["temas"] = temas[:TEMAS_MAX]
    ficha["fortes_ia"] = _refs_validas(dados.get("fortes"), rot, cont)[:FORTES_MAX]
    ficha["tom"] = dados.get("tom") if dados.get("tom") in TONS else None
    if dados.get("tipo_sugerido") in TIPOS:
        ficha["tipo_sugerido"] = dados["tipo_sugerido"]
    if cont.get("inventados"):
        cfg.aviso("a IA citou %d fala(s) que não existem; descartei" % cont["inventados"])
    ficha["descartados"] = cont
    return cfg.fechar(ficha, "seco" if ia is not None else "ia")


# ------------------------------------------------------------------ perguntar
ESQUEMA_PERGUNTAS = {
    "type": "object", "additionalProperties": False, "required": ["fim", "questions"],
    "properties": {
        "fim": {"type": "boolean"},
        "questions": {"type": "array", "maxItems": MAX_PERGUNTAS, "items": {
            "type": "object", "additionalProperties": False,
            "required": ["id", "header", "question", "multi_select", "options"],
            "properties": {
                "id": {"type": "string"}, "header": {"type": "string"},
                "question": {"type": "string"}, "multi_select": {"type": "boolean"},
                "options": {"type": "array", "maxItems": 6, "items": {
                    "type": "object", "additionalProperties": False,
                    "required": ["label", "description", "refs"],
                    "properties": {"label": {"type": "string"},
                                   "description": {"type": "string"},
                                   "refs": _LISTA_STR}}}}}}}}

INSTR_PERGUNTAS = (
    "TAREFA: você conduz um mini questionário com o editor para montar o vídeo com as "
    "falas acima. Rodada %d. Faça no máximo %d pergunta(s) NOVA(S) sobre o que o "
    "material ainda não responde (quem abre, quem fecha, qual história contar, que "
    "fala não pode faltar, tom). Regras: opções CONCRETAS tiradas das falas (cite em "
    "refs os rótulos F<n> da fala que a opção usa); header com até %d caracteres; "
    "label com até %d; description com até %d (pode ficar vazia); de 2 a 4 opções; "
    "não ponha a opção «decida por mim» (o sistema põe); não repita perguntas já "
    "feitas (ids: %s). Se o que já foi respondido basta para propor, devolva fim=true "
    "e questions=[].\n%s")

CODIGO_IDS = ("duracao", "uso", "quem_escolhe")
_RE_SLUG = re.compile(r"[^a-z0-9_]+")
_RE_DECIDA = re.compile(r"decid[ae]\s+(voc[eê]|por\s+mim)", re.I)


def _opcao(label, description="", trecho_ids=None, **extra):
    op = {"label": _txt(label, LABEL_MAX)}
    desc = _txt(description, DESCRICAO_MAX)
    if desc:
        op["description"] = desc
    if trecho_ids:
        op["trecho_ids"] = list(trecho_ids)
    op.update(extra)
    return op


def _pergunta(pid, header, question, options, multi=False, origem="ia"):
    return {"id": pid, "header": _txt(header)[:HEADER_MAX].strip(),
            "question": _txt(question, QUESTION_MAX), "multi_select": bool(multi),
            "options": options[:MAX_OPCOES], "decida_por_mim": True, "origem": origem}


def _rotulo_duracao(s):
    s = int(round(s))
    if s < 60:
        return "%d s" % s
    m, r = divmod(s, 60)
    return ("%d min" % m) if r == 0 else ("%d:%02d" % (m, r))


def pergunta_duracao(minutagem_util_s):
    """Duração com opções que cabem na fala útil (Σ das partes = alvo × 0,95)."""
    base = banco_perguntas()["comuns"]["duracao"]
    util = max(0.0, _num(minutagem_util_s))
    cabe = [s for s in base["opcoes_s"] if s <= util * FATOR_ALVO + 1e-6]
    escolhidas = [s for s in base["preferidas_s"] if s in cabe]
    for s in sorted(cabe, key=lambda s: abs(s - util * 0.5)):
        if len(escolhidas) >= 3:
            break
        if s not in escolhidas:
            escolhidas.append(s)
    if len(escolhidas) < 2:
        # material curto: o máximo que cabe (múltiplo de 5 s) e a metade dele
        teto = max(int(PARTE_MIN_S * 2), int(math.floor(util * FATOR_ALVO / 5.0) * 5))
        meio = max(int(PARTE_MIN_S * 2), int(round(teto / 2.0 / 5.0) * 5))
        escolhidas = sorted(set(escolhidas + [teto] + ([meio] if meio < teto else [])))
        if len(escolhidas) < 2:
            escolhidas = sorted(set(escolhidas + [max(int(PARTE_MIN_S), teto // 2)]))
    escolhidas = sorted(set(escolhidas))[:MAX_OPCOES]
    ops = [_opcao(_rotulo_duracao(s), "", None, valor_s=float(s)) for s in escolhidas]
    if util:
        ops[-1]["description"] = _txt("cabe no material (%s de fala útil)" % _seg(util),
                                      DESCRICAO_MAX)
    return _pergunta("duracao", base["header"], base["question"], ops, False, "codigo")


def pergunta_uso(tipo):
    base = banco_perguntas()["comuns"]["uso"]
    lista = base["options_por_tipo"].get(tipo) or base["options_por_tipo"]["institucional"]
    ops = [_opcao(o["label"], o.get("description", ""), None, valor=o.get("valor"))
           for o in lista]
    return _pergunta("uso", base["header"], base["question"], ops, False, "codigo")


def pergunta_quem_escolhe(n_fortes):
    base = banco_perguntas()["comuns"]["quem_escolhe"]
    ops = []
    for o in base["options"]:
        rot = o["label"]
        if "{n}" in rot:
            rot = rot.replace("{n}", str(n_fortes)) if n_fortes else o.get("label_sem_fortes", rot)
        ops.append(_opcao(rot, o.get("description", ""), None, valor=o.get("valor")))
    return _pergunta("quem_escolhe", base["header"], base["question"], ops, False, "codigo")


def _ja_perguntadas(historico):
    ids, textos = set(), set()
    for h in historico or []:
        if not isinstance(h, dict):
            continue
        for q in h.get("questions") or []:
            if isinstance(q, dict):
                ids.add(str(q.get("id") or ""))
                textos.add(sem_acento(normalizar(q.get("question"))))
        for r in h.get("respostas") or []:
            if isinstance(r, dict):
                ids.add(str(r.get("id") or ""))
    ids.discard("")
    return ids, textos


def _escolhas_txt(q, r):
    if r.get("decidaPorMim") or r.get("decida_por_mim"):
        return "decida por mim"
    ops = (q.get("options") or []) if isinstance(q, dict) else []
    saida = []
    for e in r.get("escolhas") or []:
        if isinstance(e, int) and not isinstance(e, bool) and 0 <= e < len(ops):
            saida.append(ops[e].get("label") or "")
        else:
            saida.append(str(e))
    if r.get("outro"):
        saida.append("outro: " + _txt(r.get("outro"), 200))
    return ", ".join(s for s in saida if s) or "(sem resposta)"


def texto_historico(historico):
    """Conversa até aqui, em linhas curtas (entra DEPOIS do digesto no prompt).
    `historico` = [{rodada, questions[], respostas[]} | {papel:"eu", tipo, texto}]."""
    linhas = []
    for h in historico or []:
        if not isinstance(h, dict):
            continue
        qs = dict((str(q.get("id")), q) for q in (h.get("questions") or []) if isinstance(q, dict))
        respondidas = set()
        for r in h.get("respostas") or []:
            if not isinstance(r, dict):
                continue
            respondidas.add(str(r.get("id")))
            q = qs.get(str(r.get("id"))) or {}
            linhas.append("- R%s «%s» → %s" % (h.get("rodada", "?"),
                                              _txt(q.get("question") or r.get("id"), 120),
                                              _escolhas_txt(q, r)))
        for qid, q in qs.items():
            if qid not in respondidas:
                linhas.append("- R%s «%s» → (sem resposta)" % (h.get("rodada", "?"),
                                                                _txt(q.get("question"), 120)))
        if h.get("texto") and h.get("papel") == "eu":
            linhas.append("- o editor escreveu: «%s»" % _txt(h.get("texto"), 400))
    return "\n".join(linhas) or "(nada ainda)"


def _inverso(rotulos):
    return dict((tid, ref) for ref, tid in (rotulos or {}).items())


def _estados_txt(estados, inverso):
    obr = [inverso[t] for t, e in (estados or {}).items() if e == "obrigatoria" and t in inverso]
    fora = [inverso[t] for t, e in (estados or {}).items() if e == "fora" and t in inverso]
    return "Obrigatórias (★): %s\nFora (✕): %s" % (", ".join(obr) or "nenhuma",
                                                  ", ".join(fora) or "nenhuma")


def _slug(v):
    s = _RE_SLUG.sub("_", sem_acento(str(v or "")).lower()).strip("_")
    return s[:24]


def _limpar_perguntas(dados, rotulos, itens_por_tid, proibidos, textos_vistos, cont):
    """Perguntas da IA → formato do contrato (ou descartadas e contadas)."""
    saida, vistos = [], set(proibidos)
    for q in (dados.get("questions") or []) if isinstance(dados, dict) else []:
        if not isinstance(q, dict):
            continue
        pid = _slug(q.get("id") or q.get("header"))
        texto_q = sem_acento(normalizar(q.get("question")))
        if not pid or pid in vistos or texto_q in textos_vistos or not texto_q:
            cont["repetidas"] = cont.get("repetidas", 0) + 1
            continue
        ops, labels = [], set()
        for o in q.get("options") or []:
            if not isinstance(o, dict):
                continue
            label = _txt(o.get("label"), LABEL_MAX)
            if not label or _RE_DECIDA.search(label) or label.lower() in labels:
                continue
            ids = _refs_validas(o.get("refs"), rotulos, cont)
            if o.get("refs") and not ids:
                continue            # opção ancorada só em fala que não existe
            if len(ids) == 1 and not re.search(r"\d\s*s\b", label):
                dur = (itens_por_tid.get(ids[0]) or {}).get("dur_s")
                rot = "%s · %s" % (label, _seg(dur)) if dur else label
                label = rot if len(rot) <= LABEL_MAX else label
            labels.add(label.lower())
            ops.append(_opcao(label, o.get("description"), ids))
        if len(ops) < MIN_OPCOES:
            cont["sem_opcoes"] = cont.get("sem_opcoes", 0) + 1
            continue
        vistos.add(pid)
        textos_vistos.add(texto_q)
        saida.append(_pergunta(pid, q.get("header") or pid, q.get("question"), ops,
                               q.get("multi_select")))
    return saida


def _reserva_perguntas(tipo, proibidos, n):
    banco = banco_perguntas()["por_tipo"]
    lista = banco.get(tipo) or banco["institucional"]
    saida = []
    for q in lista:
        if q["id"] in proibidos or len(saida) >= n:
            continue
        ops = [_opcao(o["label"], o.get("description", ""), None,
                      **({"valor": o["valor"]} if o.get("valor") else {}))
               for o in q["options"]]
        saida.append(_pergunta(q["id"], q["header"], q["question"], ops,
                               q.get("multi_select"), "reserva"))
    return saida


def perguntar(ficha, historico, estados, texto_livre, rodada, modelo_grosso, alvo_s=None,
              uso=None, alvo_externo=False, ia=None, chave=None, sessao=None, narrativa=None,
              registrar=None, catalogo=None):
    """≤ 3 perguntas da rodada (formato perguntas-r<n>.json) ou `fim: true`.

    - O CÓDIGO faz as comuns quando o plano não tem a resposta: duração (se não
      há `alvo_s` e o alvo não veio de fora — `alvo_externo`, ex.: Diretor), destino
      (`uso`) e, na rodada 1 sem ★/✕, «quem escolhe as falas»;
    - as vagas que sobram vão para a IA (perguntas do material, opções com
      `trecho_ids` reais via F<n>); pergunta repetida, opção sem fala e rótulo
      inventado são descartados; «decida por mim» é posto pelo código em todas;
    - IA fora do ar → banco fixo do tipo (perguntas_reserva.json).
    `historico` = [{rodada, questions[], respostas[]} | {papel:"eu", tipo:"texto", texto}].
    -> {schema, rodada, fim, questions[{id, header, question, multi_select,
        options[{label, description?, trecho_ids?, valor_s?|valor?}], decida_por_mim,
        origem: codigo|ia|reserva}], descartados{}, + campos comuns}"""
    cfg = _Cfg("perguntar", ia, chave, sessao, narrativa, registrar, catalogo)
    ficha = ficha if isinstance(ficha, dict) else {}
    rodada = int(_num(rodada, 1) or 1)
    dig = _digesto_de(ficha)
    rot = dig.get("rotulos") or {}
    inverso = _inverso(rot)
    itens_por_tid = dict((i.get("trecho_id"), i) for i in dig.get("itens") or [])
    ja_ids, ja_textos = _ja_perguntadas(historico)
    tipo = ficha.get("tipo_sugerido") if ficha.get("tipo_sugerido") in TIPOS else \
        estruturas().get("padrao", "institucional")
    questions = []
    if not alvo_s and not alvo_externo and "duracao" not in ja_ids:
        questions.append(pergunta_duracao(ficha.get("minutagem_util_s")))
    if not uso and "uso" not in ja_ids:
        questions.append(pergunta_uso(tipo))
    if rodada == 1 and not estados and "quem_escolhe" not in ja_ids \
            and len(questions) < MAX_PERGUNTAS:
        questions.append(pergunta_quem_escolhe(len(ficha.get("fortes") or [])))
    questions = questions[:MAX_PERGUNTAS]
    vagas = MAX_PERGUNTAS - len(questions)
    cont, fim, fonte = {}, False, "codigo"
    if vagas > 0 and dig.get("texto"):
        proibidos = set(ja_ids) | set(CODIGO_IDS) | set(q["id"] for q in questions)
        usuario = INSTR_PERGUNTAS % (
            rodada, vagas, HEADER_MAX, LABEL_MAX, DESCRICAO_MAX,
            ", ".join(sorted(proibidos)) or "nenhuma",
            "\n".join(["CONVERSA ATÉ AQUI:", texto_historico(historico),
                       _estados_txt(estados, inverso),
                       "PEDIDO LIVRE DO EDITOR: %s" % (_txt(texto_livre, 600) or "(nenhum)"),
                       _ficha_txt(ficha)]))
        contexto = {"rodada": rodada, "vagas": vagas, "ficha": _ficha_leve(ficha),
                    "itens": dig.get("itens") or [], "proibidos": sorted(proibidos),
                    "estados": dict(estados or {}), "texto_livre": texto_livre or "",
                    "historico": historico or []}
        try:
            dados = _pedir(cfg, "grosso", modelo_grosso, ESQUEMA_PERGUNTAS, usuario,
                           dig["texto"], contexto, 1400, "perguntas")
            novas = _limpar_perguntas(dados, rot, itens_por_tid, proibidos, set(ja_textos), cont)
            fonte = "seco" if ia is not None else "ia"
            if dados.get("fim") and not questions:
                fim = True
            elif novas:
                questions += novas[:vagas]
            elif not questions:
                reserva = _reserva_perguntas(tipo, proibidos, vagas)
                if reserva:
                    questions += reserva
                    fonte = "reserva"
                    cfg.aviso("a IA não trouxe pergunta aproveitável; usei as perguntas padrão")
                else:
                    fim = True
        except Exception as exc:
            cfg.falhou(exc)
            reserva = _reserva_perguntas(tipo, proibidos, vagas)
            questions += reserva
            fonte = "reserva"
            if not questions:
                fim = True
    elif not questions:
        fim = True
    if cont.get("inventados"):
        cfg.aviso("a IA citou %d fala(s) que não existem; descartei" % cont["inventados"])
    saida = {"schema": SCHEMA, "rodada": rodada, "fim": bool(fim and not questions),
             "questions": [] if fim and not questions else questions[:MAX_PERGUNTAS],
             "descartados": cont}
    return cfg.fechar(saida, fonte)


def _ficha_leve(ficha):
    return dict((k, copy.deepcopy(ficha.get(k))) for k in (
        "pessoas", "minutagem_util_s", "temas", "fortes", "fortes_ia", "fora_n", "tom",
        "tipo_sugerido", "rotulos", "pessoas_rotulos"))


def _ficha_txt(ficha):
    """Ficha em texto curto (rótulos, nunca ids) para as etapas seguintes."""
    inv = _inverso(ficha.get("rotulos") or {})
    pinv = _inverso(ficha.get("pessoas_rotulos") or {})
    linhas = ["FICHA: tipo %s; tom %s; %s de fala útil; %d trecho(s) de voz de fora." % (
        ficha.get("tipo_sugerido") or "?", ficha.get("tom") or "?",
        _seg(ficha.get("minutagem_util_s")), int(ficha.get("fora_n") or 0))]
    for p in ficha.get("pessoas") or []:
        ref = p.get("ref") or pinv.get(p.get("pessoaId")) or "?"
        linhas.append("%s = %s (%d falas, %s úteis)" % (ref, p.get("nome") or "sem nome",
                                                       int(p.get("n_trechos") or 0),
                                                       _seg(p.get("util_s"))))
    for t in ficha.get("temas") or []:
        refs = [inv[x] for x in t.get("trechoIds") or [] if x in inv]
        linhas.append("Tema «%s»: %s" % (t.get("tema"), ", ".join(refs)))
    fortes = [inv[x] for x in (ficha.get("fortes") or []) + (ficha.get("fortes_ia") or [])
              if x in inv]
    linhas.append("Fortes: %s" % (", ".join(sorted(set(fortes), key=fortes.index)) or "nenhuma"))
    return "\n".join(linhas)


def resumir_respostas(historico):
    """Respostas das rodadas → {alvo_s, uso, quem_escolhe, tom, decida_por_mim[],
    trecho_ids[] (das opções escolhidas), linhas[]} (entra em `partes`)."""
    saida = {"alvo_s": None, "uso": None, "quem_escolhe": None, "tom": None,
             "decida_por_mim": [], "trecho_ids": [], "linhas": []}
    for h in historico or []:
        if not isinstance(h, dict):
            continue
        qs = dict((str(q.get("id")), q) for q in (h.get("questions") or []) if isinstance(q, dict))
        for r in h.get("respostas") or []:
            if not isinstance(r, dict):
                continue
            qid = str(r.get("id") or "")
            q = qs.get(qid) or {}
            saida["linhas"].append("«%s» → %s" % (_txt(q.get("question") or qid, 120),
                                                  _escolhas_txt(q, r)))
            if r.get("decidaPorMim") or r.get("decida_por_mim"):
                saida["decida_por_mim"].append(qid)
                continue
            ops = q.get("options") or []
            for e in r.get("escolhas") or []:
                op = None
                if isinstance(e, int) and not isinstance(e, bool) and 0 <= e < len(ops):
                    op = ops[e]
                else:
                    op = next((o for o in ops if o.get("label") == e), None)
                if not op:
                    continue
                if qid == "duracao" and op.get("valor_s"):
                    saida["alvo_s"] = float(op["valor_s"])
                elif qid == "uso":
                    saida["uso"] = op.get("valor") or op.get("label")
                elif qid == "quem_escolhe":
                    saida["quem_escolhe"] = op.get("valor")
                elif op.get("valor") in TONS:
                    saida["tom"] = op["valor"]
                for tid in op.get("trecho_ids") or []:
                    if tid not in saida["trecho_ids"]:
                        saida["trecho_ids"].append(tid)
    return saida


# ------------------------------------------------------------------ partes
ESQUEMA_PARTES = {
    "type": "object", "additionalProperties": False, "required": ["partes"],
    "properties": {"partes": {"type": "array", "maxItems": PARTES_MAX, "items": {
        "type": "object", "additionalProperties": False,
        "required": ["rotulo", "pergunta_guia", "peso_pct"],
        "properties": {"rotulo": {"type": "string"}, "pergunta_guia": {"type": "string"},
                       "peso_pct": {"type": "number", "minimum": 1, "maximum": 100}}}}}}

INSTR_PARTES = (
    "TAREFA: proponha o esqueleto do vídeo de %s (fala útil disponível: %s) em %d a %d "
    "partes, na ordem em que vão aparecer. Cada parte: rotulo em MAIÚSCULAS (até %d "
    "caracteres, ex.: ABERTURA, A HISTÓRIA, FECHO), pergunta_guia (a pergunta que as "
    "falas dessa parte respondem) e peso_pct (quanto do tempo ela ocupa; somam 100). "
    "Use o que o editor respondeu e as falas acima; nada de parte que o material não "
    "sustenta.\n%s")


def distribuir(pesos, total_s, minimo_s=PARTE_MIN_S):
    """Segundos por parte: proporcional aos pesos, cada uma ≥ `minimo_s`, em
    décimos de segundo, Σ EXATA = total (arredondado a 0,1 s)."""
    n = len(pesos)
    if n == 0:
        return []
    T = int(round(max(0.0, _num(total_s)) * 10))
    M = int(round(minimo_s * 10))
    w = [max(1e-6, _num(p, 1.0)) for p in pesos]
    fixos = set()
    if T < M * n:           # não cabe o mínimo em todas: iguais (o chamador avisa)
        base = [T // n] * n
        for i in range(T - sum(base)):
            base[i] += 1
        return [b / 10.0 for b in base]
    while True:
        livres = [i for i in range(n) if i not in fixos]
        resto = T - M * len(fixos)
        soma = sum(w[i] for i in livres) or 1.0
        novos = [i for i in livres if resto * w[i] / soma < M]
        if not novos or len(novos) == len(livres):
            if novos:
                fixos.update(novos)
            break
        fixos.update(novos)
    livres = [i for i in range(n) if i not in fixos]
    resto = T - M * len(fixos)
    soma = sum(w[i] for i in livres) or 1.0
    exato = dict((i, resto * w[i] / soma) for i in livres)
    valores = dict((i, M) for i in fixos)
    for i in livres:
        valores[i] = int(math.floor(exato[i]))
    sobra = T - sum(valores.values())
    ordem = sorted(livres or list(range(n)), key=lambda i: (-(exato.get(i, 0) - valores[i]), -w[i], i))
    for k in range(max(0, sobra)):
        valores[ordem[k % len(ordem)]] += 1
    return [valores[i] / 10.0 for i in range(n)]


def _cabem(itens, total_s):
    """Tira partes do meio (as de menor peso) até todas caberem com ≥ 3 s."""
    itens = list(itens)
    while len(itens) > 1 and len(itens) * PARTE_MIN_S > total_s + 1e-9:
        meio = list(range(1, len(itens) - 1)) or [len(itens) - 1]
        tira = min(meio, key=lambda i: (_num(itens[i].get("peso_pct"), 0), -i))
        itens.pop(tira)
    return itens


def _montar_partes(itens, total_s):
    itens = _cabem(itens, total_s)
    segs = distribuir([i.get("peso_pct") for i in itens], total_s)
    n = len(itens)
    return [{"id": "p%d" % (k + 1), "rotulo": _txt(i.get("rotulo"))[:ROTULO_PARTE_MAX].strip().upper(),
             "pergunta_guia": _txt(i.get("pergunta_guia"), DESCRICAO_MAX),
             "papel": "abertura" if k == 0 and n > 1 else ("fecho" if k == n - 1 and n > 1 else "meio"),
             "alvo_s": segs[k]} for k, i in enumerate(itens)]


def partes_reserva(tipo, total_s):
    est = estruturas()
    e = est["estruturas"].get(tipo) or est["estruturas"][est.get("padrao", "institucional")]
    return _montar_partes(e["partes"], total_s)


def partes_do_diretor(contexto, alvo_s):
    """Partes = blocos do Diretor (rotulo = nome; alvo_s = alvo × peso_pct/100;
    papel = nome em minúsculas). Usa a mesma regra do solver
    (`roteiro_solver.partes_do_diretor`) quando ele está presente."""
    try:
        from brain.falas import roteiro_solver as _RS
        feitas = _RS.partes_do_diretor(contexto, alvo_s)
        if feitas:
            for p in feitas:
                p.setdefault("pergunta_guia", "")
                p["alvo_s"] = round(_num(p.get("alvo_s")), 1)
            return feitas
    except Exception:
        pass
    saida = []
    blocos = [b for b in (contexto or {}).get("blocos") or [] if isinstance(b, dict)]
    for k, b in enumerate(blocos):
        saida.append({"id": "p%d" % (k + 1), "rotulo": _txt(b.get("nome"))[:ROTULO_PARTE_MAX] or
                      "BLOCO %d" % (k + 1), "pergunta_guia": "",
                      "papel": (_txt(b.get("nome")) or "bloco %d" % (k + 1)).lower(),
                      "alvo_s": round(_num(alvo_s) * _num(b.get("peso_pct")) / 100.0, 1)})
    return saida


def partes(ficha, respostas, alvo_s, modelo_forte, tipo=None, contexto_diretor=None,
           ia=None, chave=None, sessao=None, narrativa=None, registrar=None, catalogo=None):
    """Esqueleto: 3–6 partes {id, rotulo, pergunta_guia, alvo_s}, Σ alvo_s =
    alvo × 0,95 (0,1 s), cada parte ≥ 3 s (menos partes quando o alvo é curto).

    `respostas` = saída de `resumir_respostas` (ou o histórico, que é resumido
    aqui). Com `contexto_diretor` com blocos, as partes são os blocos do Diretor
    (sem IA). IA fora → estruturas_pt.json do tipo.
    -> {partes[], alvo_s, total_s, tipo, + campos comuns}"""
    cfg = _Cfg("partes", ia, chave, sessao, narrativa, registrar, catalogo)
    ficha = ficha if isinstance(ficha, dict) else {}
    alvo = max(0.0, _num(alvo_s))
    total = round(alvo * FATOR_ALVO, 1)
    tipo = tipo if tipo in TIPOS else (ficha.get("tipo_sugerido") if ficha.get("tipo_sugerido")
                                       in TIPOS else estruturas().get("padrao"))
    base = {"alvo_s": alvo, "total_s": total, "tipo": tipo}
    if contexto_diretor and (contexto_diretor.get("blocos") or []):
        base["partes"] = partes_do_diretor(contexto_diretor, alvo)
        base["total_s"] = round(sum(p["alvo_s"] for p in base["partes"]), 1)
        if any(p["alvo_s"] < PARTE_MIN_S for p in base["partes"]):
            cfg.aviso("há bloco do Diretor com menos de 3 s de fala")
        return cfg.fechar(base, "diretor")
    if total < PARTE_MIN_S * PARTES_MIN:
        cfg.aviso("alvo curto: o vídeo sai com menos de 3 partes")
    if isinstance(respostas, list):
        respostas = resumir_respostas(respostas)
    respostas = respostas if isinstance(respostas, dict) else {}
    dig = _digesto_de(ficha)
    usuario = INSTR_PARTES % (_seg(alvo), _seg(ficha.get("minutagem_util_s")), PARTES_MIN,
                              PARTES_MAX, ROTULO_PARTE_MAX,
                              "\n".join([_ficha_txt(ficha), "RESPOSTAS DO EDITOR:"] +
                                        (respostas.get("linhas") or ["(nenhuma)"])))
    try:
        dados = _pedir(cfg, "forte", modelo_forte, ESQUEMA_PARTES, usuario, dig.get("texto") or "",
                       {"tipo": tipo, "total_s": total, "ficha": _ficha_leve(ficha),
                        "respostas": respostas}, 900, "partes")
        itens = [i for i in dados.get("partes") or []
                 if _txt(i.get("rotulo")) and _num(i.get("peso_pct"), 0) > 0]
        if len(itens) < PARTES_MIN:
            cfg.aviso("a IA propôs menos de %d partes; usei a estrutura padrão" % PARTES_MIN)
            base["partes"] = partes_reserva(tipo, total)
            return cfg.fechar(base, "reserva")
        base["partes"] = _montar_partes(itens[:PARTES_MAX], total)
        return cfg.fechar(base, "seco" if ia is not None else "ia")
    except Exception as exc:
        cfg.falhou(exc)
        base["partes"] = partes_reserva(tipo, total)
        return cfg.fechar(base, "reserva")


# ------------------------------------------------------- candidatos por parte
ESQUEMA_ESCOLHAS = {
    "type": "object", "additionalProperties": False, "required": ["escolhas"],
    "properties": {"escolhas": {"type": "array", "maxItems": PARTES_MAX * POR_PARTE_MAX,
                                "items": {
        "type": "object", "additionalProperties": False,
        "required": ["parte", "ref", "eco", "nota", "papel", "precisa_de"],
        "properties": {"parte": {"type": "string"}, "ref": {"type": "string"},
                       "eco": {"type": "string"},
                       "nota": {"type": "number", "minimum": 0, "maximum": 10},
                       "papel": {"type": "string", "enum": list(PAPEIS_CAND)},
                       "precisa_de": _LISTA_STR}}}}}

INSTR_ESCOLHAS = (
    "TAREFA: para cada parte do esqueleto, escolha até %d recortes (rótulos F<n>.<k> da "
    "lista RECORTES) que respondem à pergunta_guia dela, com nota de 0 a 10 (força para "
    "ESTA parte). eco = as %d primeiras palavras do recorte, copiadas exatamente. papel: "
    "abertura, meio, fecho ou ponte. precisa_de: rótulos F<n>.<k> que precisam vir ANTES "
    "para o recorte fazer sentido ([] se ele se sustenta). Respeite as ★ (entram) e o "
    "pedido do editor. Um recorte pode servir a mais de uma parte.\n%s")

_FLAGS_TXT = (("inicia_conectivo", "começa com conectivo"),
              ("requer_antecedente", "depende do que veio antes"),
              ("depende_da_pergunta", "responde a uma pergunta"),
              ("incompleta", "frase incompleta"))


def rotular_candidatos(candidatos, rotulos):
    """{«F<n>.<k>»: candidato} — F<n> = rótulo do trecho no digesto (a IA liga o
    recorte à fala inteira); k = ordem do candidato dentro do trecho. Candidato de
    trecho fora do digesto não entra (contado em `fora_do_digesto`)."""
    inv = _inverso(rotulos)
    mapa, por_trecho, fora = {}, {}, 0
    for c in candidatos or []:
        if not isinstance(c, dict):
            continue
        tid = str(c.get("trecho_id") or c.get("trechoId") or "")
        if tid not in inv:
            fora += 1
            continue
        k = por_trecho.get(tid, 0) + 1
        por_trecho[tid] = k
        mapa["%s.%d" % (inv[tid], k)] = c
    return mapa, fora


def _cand_txt(ref, c, estados):
    flags = [txt for f, txt in _FLAGS_TXT if (c.get("flags") or {}).get(f)]
    marca = " ★" if (estados or {}).get(c.get("trecho_id")) == "obrigatoria" else ""
    return '%s%s | %s | %s | %s | "%s"' % (
        ref, marca, _seg(c.get("dur_s")), c.get("pessoa") or "?",
        "; ".join(flags) or "ok", _txt(c.get("texto"), TEXTO_CAND_MAX).replace('"', "'"))


def _partes_txt(partes_):
    return "\n".join("%s | %s | %s | %s" % (p.get("id"), p.get("rotulo"), _seg(p.get("alvo_s")),
                                           p.get("pergunta_guia") or "")
                     for p in partes_ or [])


def papel_da_parte(partes_, pid):
    ids = [p.get("id") for p in partes_ or []]
    if pid not in ids:
        return "meio"
    k = ids.index(pid)
    return "abertura" if k == 0 else ("fecho" if k == len(ids) - 1 else "meio")


def heuristica_por_parte(partes_, mapa, estados=None, max_por_parte=POR_PARTE_MAX):
    """Escolha sem IA (reserva e IA falsa): por parte, os mais fortes pela
    heurística; abertura sem conectivo/anáfora/resposta solta, fecho prefere
    frase que fecha; ★ sempre entra. -> [(parte, ref, nota, papel)]."""
    refs = sorted(mapa, key=lambda r: (-int(mapa[r].get("score_h") or 0), r))
    usados, saida = {}, []
    for p in partes_ or []:
        papel = papel_da_parte(partes_, p.get("id"))
        cand = []
        for r in refs:
            c = mapa[r]
            fl = c.get("flags") or {}
            if fl.get("incompleta") or fl.get("outra_voz"):
                continue
            if papel == "abertura" and (fl.get("inicia_conectivo") or fl.get("requer_antecedente")
                                        or fl.get("depende_da_pergunta")):
                continue
            cand.append(r)
        if papel == "fecho":
            cand.sort(key=lambda r: (not mapa[r].get("fecha"), -int(mapa[r].get("score_h") or 0), r))
        cand.sort(key=lambda r: usados.get(mapa[r].get("trecho_id"), 0))   # espalha os trechos
        obr = [r for r in refs if (estados or {}).get(mapa[r].get("trecho_id")) == "obrigatoria"]
        pega = []
        for r in obr[:1] + cand:
            if r not in pega and len(pega) < max_por_parte:
                pega.append(r)
        for r in pega:
            tid = mapa[r].get("trecho_id")
            usados[tid] = usados.get(tid, 0) + 1
            nota = round(min(10.0, max(0.0, int(mapa[r].get("score_h") or 0) / 10.0)), 1)
            saida.append((p.get("id"), r, nota, papel))
    return saida


def _escolha(parte, ref, c, nota, papel, precisa):
    return {"parte": parte, "ref": c.get("cid") or ref, "cid": c.get("cid") or ref,
            "rotulo_ia": ref, "trecho_id": c.get("trecho_id"), "eco": c.get("eco") or
            " ".join(str(c.get("texto") or "").split()[:ECO_TOKENS]),
            "nota": nota, "papel": papel, "precisa_de": precisa,
            "texto": c.get("texto"), "dur_s": c.get("dur_s"), "pessoa": c.get("pessoa"),
            "pessoa_id": c.get("pessoa_id")}


def validar_escolhas(dados, partes_, mapa, max_por_parte=POR_PARTE_MAX):
    """Escolhas da IA → lista validada + contagem do que caiu. Nunca levanta."""
    cont = dict((k, 0) for k in ("ref_invalido", "eco_invalido", "parte_invalida",
                                 "nota_fora", "repetidos", "precisa_de_invalido",
                                 "acima_do_limite"))
    ids = set(p.get("id") for p in partes_ or [])
    vistos, por_parte = set(), {}
    for e in (dados.get("escolhas") or []) if isinstance(dados, dict) else []:
        if not isinstance(e, dict):
            continue
        parte = str(e.get("parte") or "").strip()
        if parte not in ids:
            cont["parte_invalida"] += 1
            continue
        ref = ref_fk(e.get("ref"))
        if ref is None or ref not in mapa:
            cont["ref_invalido"] += 1
            continue
        c = mapa[ref]
        if not eco_confere(e.get("eco"), c.get("texto") or c.get("eco")):
            cont["eco_invalido"] += 1
            continue
        nota = e.get("nota")
        if isinstance(nota, bool) or not isinstance(nota, (int, float)) or not 0 <= nota <= 10:
            cont["nota_fora"] += 1
            continue
        if (parte, ref) in vistos:
            cont["repetidos"] += 1
            continue
        vistos.add((parte, ref))
        precisa = []
        for x in e.get("precisa_de") or []:
            rx = ref_fk(x)
            if rx and rx in mapa and rx != ref:
                cid = mapa[rx].get("cid") or rx
                if cid not in precisa:
                    precisa.append(cid)
            else:
                cont["precisa_de_invalido"] += 1
        papel = e.get("papel") if e.get("papel") in PAPEIS_CAND else papel_da_parte(partes_, parte)
        por_parte.setdefault(parte, []).append(
            _escolha(parte, ref, c, round(float(nota), 1), papel, precisa))
    saida = []
    for p in partes_ or []:
        lista = sorted(por_parte.get(p.get("id")) or [], key=lambda x: -x["nota"])
        cont["acima_do_limite"] += max(0, len(lista) - max_por_parte)
        saida.extend(lista[:max_por_parte])
    return saida, cont


def candidatos_por_parte(partes, candidatos, digesto, pedido_texto, modelo_grosso,
                         estados=None, max_por_parte=POR_PARTE_MAX, ia=None, chave=None,
                         sessao=None, narrativa=None, registrar=None, catalogo=None):
    """A IA grossa aponta, por parte, os recortes que servem (nota 0–10, papel,
    antecedentes). `partes` = lista de `partes()["partes"]`; `candidatos` = os de
    `roteiro_candidatos.gerar` ({cid, trecho_id, texto, eco, dur_s, pessoa, flags,
    score_h, fecha…}); `digesto` = dict de `montar_digesto` ou a ficha.

    Validação: parte inexistente, rótulo inventado, eco que não bate (< 4/5 das
    primeiras palavras) e nota fora de 0–10 são descartados e contados.
    IA fora → heurística por parte.
    -> {escolhas[{parte, ref (= cid do candidato), cid, rotulo_ia, trecho_id, eco,
        nota, papel, precisa_de[cid], texto, dur_s, pessoa, pessoa_id}],
        por_parte{parte: [escolhas…]}, descartados{ref_invalido, eco_invalido,
        parte_invalida, nota_fora, repetidos, precisa_de_invalido, acima_do_limite,
        fora_do_digesto}, obrigatorias_sem_parte[trechoId], + campos comuns}"""
    parts = partes.get("partes") if isinstance(partes, dict) else partes
    parts = [p for p in parts or [] if isinstance(p, dict) and p.get("id")]
    cfg = _Cfg("candidatos", ia, chave, sessao, narrativa, registrar, catalogo)
    dig = _digesto_de(digesto)
    mapa, fora = rotular_candidatos(candidatos, dig.get("rotulos") or {})
    fonte = "codigo"
    cont = {}
    if not mapa or not parts:
        cfg.estado, cfg.motivo = "sem_trechos", "não há recortes de fala para escolher"
        cfg.aviso(cfg.motivo)
        escolhas = []
    else:
        usuario = INSTR_ESCOLHAS % (max_por_parte, ECO_TOKENS, "\n".join(
            ["PARTES (id | rótulo | tempo | pergunta_guia):", _partes_txt(parts),
             "RECORTES (rótulo | duração | pessoa | alertas | texto):"] +
            [_cand_txt(r, c, estados) for r, c in mapa.items()] +
            ["PEDIDO DO EDITOR: %s" % (_txt(pedido_texto, 600) or "(nenhum)")]))
        contexto = {"partes": parts, "recortes": mapa, "estados": dict(estados or {}),
                    "pedido": pedido_texto or "", "max_por_parte": max_por_parte}
        try:
            dados = _pedir(cfg, "grosso", modelo_grosso, ESQUEMA_ESCOLHAS, usuario,
                           dig.get("texto") or "", contexto,
                           120 + 70 * max_por_parte * len(parts), "escolhas")
            escolhas, cont = validar_escolhas(dados, parts, mapa, max_por_parte)
            fonte = "seco" if ia is not None else "ia"
            if cont.get("ref_invalido"):
                cfg.aviso("a IA citou %d recorte(s) que não existem; descartei" % cont["ref_invalido"])
            if cont.get("eco_invalido"):
                cfg.aviso("%d escolha(s) da IA não batiam com o texto real; descartei"
                          % cont["eco_invalido"])
            if not escolhas:
                cfg.aviso("nenhuma escolha da IA passou na conferência; usei a heurística")
                fonte = "reserva"
        except Exception as exc:
            cfg.falhou(exc)
            escolhas, fonte = [], "reserva"
        if fonte == "reserva":
            escolhas = [_escolha(p, r, mapa[r], nota, papel, [])
                        for p, r, nota, papel in heuristica_por_parte(parts, mapa, estados,
                                                                      max_por_parte)]
    cont["fora_do_digesto"] = fora
    por_parte = {}
    for e in escolhas:
        por_parte.setdefault(e["parte"], []).append(e)
    tids = set(e["trecho_id"] for e in escolhas)
    sem_parte = [t for t, v in (estados or {}).items()
                 if v == "obrigatoria" and t not in tids and
                 any(c.get("trecho_id") == t for c in mapa.values())]
    if sem_parte:
        cfg.aviso("%d fala(s) ★ ficaram sem parte; o montador encaixa" % len(sem_parte))
    notas_ia = {}
    for e in escolhas:
        notas_ia.setdefault(e["parte"], {})[e["cid"]] = {"nota": e["nota"],
                                                         "precisa_de": list(e["precisa_de"])}
    saida = {"escolhas": escolhas, "por_parte": por_parte, "notas_ia": notas_ia,
             "descartados": cont, "obrigatorias_sem_parte": sem_parte}
    return cfg.fechar(saida, fonte)


# ------------------------------------------------------------------ juiz (Jev)
NIVEIS_FORCA = ["unusable", "weak", "ok", "strong", "excellent"]
PERGUNTAS_BEAT = {
    "serve_ao_beat": JEV.noul(
        "The state has a BEAT (the guiding question of one part of an edited video) and "
        "an EXCERPT (a real spoken sentence in Brazilian Portuguese). Does the EXCERPT "
        "answer or illustrate the BEAT?",
        {"true": "The excerpt clearly answers or illustrates the beat.",
         "false": "The excerpt is off-topic for this beat."}),
    "autossuficiente": JEV.noul(
        "Can a viewer understand the EXCERPT on its own, without hearing anything said "
        "before it?",
        {"true": "It stands alone: no dangling reference, no missing subject.",
         "false": "It depends on something said before."}),
    "forca": JEV.nota("How strong is the EXCERPT as a soundbite for a short edited video? "
                      "Consider emotion, clarity and a complete sentence.", NIVEIS_FORCA),
    "tom": JEV.escolha("What is the dominant tone of the EXCERPT?",
                       {"neutro": "neutral, informative", "emocionado": "emotional, moved",
                        "engracado": "funny, light-hearted", "institucional": "corporate, formal"}),
    "precisa_de_contexto": JEV.noul(
        "Does the EXCERPT need the interviewer's question or a previous sentence to make "
        "sense?",
        {"true": "It needs context to make sense.", "false": "It makes sense without context."}),
}
PERGUNTAS_EMENDA = {
    "faz_sentido_depois": JEV.noul(
        "The state has two real spoken sentences from an edited video: PREVIOUS and NEXT. "
        "Does NEXT sound natural right after PREVIOUS (a coherent continuation, no "
        "dangling reference, no abrupt change of subject)?",
        {"true": "NEXT follows PREVIOUS naturally.",
         "false": "The cut from PREVIOUS to NEXT sounds loose or confusing."}),
}


def _valor(resp):
    return None if not isinstance(resp, dict) else resp.get("valor")


def _itens_do_juiz(candidatos, partes_):
    por_id = dict((p.get("id"), p) for p in partes_ or [] if isinstance(p, dict))
    itens, meta = [], {}
    for c in candidatos or []:
        if not isinstance(c, dict) or not c.get("texto"):
            continue
        cid = str(c.get("cid") or c.get("ref") or c.get("trecho_id") or "")
        parte = por_id.get(c.get("parte")) or {}
        iid = "%s@%s" % (cid, c.get("parte") or "-")
        if iid in meta:
            continue
        state = {"beat": ("%s: %s" % (parte.get("rotulo") or "", parte.get("pergunta_guia") or "")
                          ).strip(": ") or "(no beat)",
                 "excerpt": _txt(c.get("texto"), TEXTO_CAND_MAX),
                 "duration_s": round(_num(c.get("dur_s")), 1)}
        itens.append({"id": iid, "state": state})
        meta[iid] = c
    return itens, meta


def _pares_do_juiz(pares, candidatos):
    texto = {}
    for c in candidatos or []:
        if isinstance(c, dict):
            for k in (c.get("cid"), c.get("ref"), c.get("trecho_id")):
                if k and c.get("texto"):
                    texto.setdefault(str(k), c)
    itens, meta = [], {}
    for p in pares or []:
        a, b = (p.get("de"), p.get("para")) if isinstance(p, dict) else (tuple(p) + (None, None))[:2]
        ca, cb = texto.get(str(a)), texto.get(str(b))
        if not ca or not cb:
            continue
        iid = "%s>%s" % (a, b)
        if iid in meta:
            continue
        itens.append({"id": iid, "state": {"previous": _txt(ca.get("texto"), TEXTO_CAND_MAX),
                                           "next": _txt(cb.get("texto"), TEXTO_CAND_MAX)}})
        meta[iid] = (ca, cb, a, b)
    return itens, meta


def juiz(candidatos, partes, pares, juiz_modelo, pasta_cache_jev=None, log=None,
         ia=None, chave=None, sessao=None, narrativa=None, registrar=None, catalogo=None):
    """Jev como camada de dados: por candidato × parte (serve_ao_beat, autossuficiente,
    forca 0–4, tom, precisa_de_contexto) e por emenda A → B (faz_sentido_depois 0–1).

    `candidatos` = escolhas de `candidatos_por_parte` (cada uma com `parte`,
    `cid`/`ref`, `trecho_id`, `texto`); `pares` = [{de, para} | (de, para)] por cid.
    Instruções em inglês; state só com o trecho/beat; em lote (`jev.em_lotes`,
    cache em .ia_cache/jev, reserva Luna effort none). `juiz_modelo` "off"/None =
    desligado. Nunca levanta: sem juiz → listas vazias + aviso.
    -> {dados_juiz[{trecho_id, ref, parte, serve_ao_beat, autossuficiente, forca,
        tom, precisa_de_contexto, fonte}], emendas[{de, para, de_ref, para_ref,
        faz_sentido, fonte}], falhas, pedidos, + campos comuns}"""
    cfg = _Cfg("juiz", ia, chave, sessao, narrativa, registrar, catalogo)
    parts = partes.get("partes") if isinstance(partes, dict) else partes
    saida = {"dados_juiz": [], "emendas": [], "falhas": 0, "pedidos": 0}
    if not juiz_modelo or str(juiz_modelo).lower() in ("off", "nenhum", "none"):
        cfg.aviso("juiz desligado: a proposta sai sem os dados do Jev")
        return cfg.fechar(saida, "off")
    cfg.modelos["juiz"] = juiz_modelo
    itens, meta = _itens_do_juiz(candidatos, parts)
    itens_e, meta_e = _pares_do_juiz(pares, candidatos)
    try:
        if ia is not None:
            cru = ia.responder("juiz", {"itens": copy.deepcopy(itens), "pares": copy.deepcopy(itens_e),
                                        "perguntas": sorted(PERGUNTAS_BEAT),
                                        "perguntas_emenda": sorted(PERGUNTAS_EMENDA)})
            res_b = {"itens": dict((i, {"ok": True, "fonte": "seco", "respostas": _norm(r, PERGUNTAS_BEAT)})
                                   for i, r in (cru.get("itens") or {}).items())}
            res_e = {"itens": dict((i, {"ok": True, "fonte": "seco", "respostas": _norm(r, PERGUNTAS_EMENDA)})
                                   for i, r in (cru.get("pares") or {}).items())}
            fonte = "seco"
        else:
            opcoes = {"modelo": juiz_modelo, "chave": chave, "registrar": cfg.registrar,
                      "ferramenta": FERRAMENTA_JUIZ, "detalhe": cfg.detalhe("juiz"),
                      "session_id": sessao, "log": log, "etapa": "narrativa_juiz"}
            if pasta_cache_jev:
                opcoes["pasta_cache_jev"] = pasta_cache_jev
            res_b = JEV.em_lotes(itens, PERGUNTAS_BEAT, **opcoes) if itens else {"itens": {}}
            opcoes["detalhe"] = cfg.detalhe("juiz_emendas")
            res_e = JEV.em_lotes(itens_e, PERGUNTAS_EMENDA, **opcoes) if itens_e else {"itens": {}}
            custo = float(res_b.get("custo") or 0.0) + float(res_e.get("custo") or 0.0)
            cfg.somar(FERRAMENTA_JUIZ, juiz_modelo, custo, None)
            saida["pedidos"] = int(res_b.get("pedidos") or 0) + int(res_e.get("pedidos") or 0)
            fontes = set(v.get("fonte") for r in (res_b, res_e) for v in (r.get("itens") or {}).values()
                         if v.get("ok"))
            fonte = fontes.pop() if len(fontes) == 1 else ("misto" if fontes else "nenhuma")
    except Exception as exc:
        cfg.aviso("o juiz não respondeu (%s); a proposta sai sem os dados dele"
                  % (str(exc)[:120] or type(exc).__name__))
        return cfg.fechar(saida, "nenhuma")
    erros = []
    for iid, c in meta.items():
        item = (res_b.get("itens") or {}).get(iid) or {}
        r = item.get("respostas") or {}
        if not item.get("ok") or not r:
            saida["falhas"] += 1
            if item.get("erro"):
                erros.append(str(item["erro"]))
            continue
        saida["dados_juiz"].append({
            "trecho_id": c.get("trecho_id"), "ref": c.get("cid") or c.get("ref"),
            "cid": c.get("cid") or c.get("ref"), "parte": c.get("parte"), "serve_ao_beat": _valor(r.get("serve_ao_beat")),
            "autossuficiente": _valor(r.get("autossuficiente")), "forca": _valor(r.get("forca")),
            "tom": _valor(r.get("tom")), "precisa_de_contexto": _valor(r.get("precisa_de_contexto")),
            "fonte": item.get("fonte")})
    for iid, (ca, cb, a, b) in meta_e.items():
        item = (res_e.get("itens") or {}).get(iid) or {}
        v = _valor((item.get("respostas") or {}).get("faz_sentido_depois"))
        if not item.get("ok") or v is None:
            saida["falhas"] += 1
            if item.get("erro"):
                erros.append(str(item["erro"]))
            continue
        saida["emendas"].append({"de": ca.get("trecho_id"), "para": cb.get("trecho_id"),
                                 "de_ref": a, "para_ref": b, "faz_sentido": round(float(v), 3),
                                 "fonte": item.get("fonte")})
    if fonte in ("reserva", "misto"):
        cfg.modelos["juiz_reserva"] = JEV.MODELO_RESERVA
    if saida["falhas"] and not saida["dados_juiz"] and not saida["emendas"] and erros:
        cfg.estado, cfg.motivo = ("sem_chave", "a chave da OpenRouter não está configurada "
                                  "(Ajustes › Chaves)") if "sem chave" in erros[0] else \
            ("falhou", "o juiz não respondeu desta vez")
    if saida["falhas"]:
        cfg.aviso("o juiz não respondeu %d de %d pergunta(s)%s" % (
            saida["falhas"], len(meta) + len(meta_e), (" (%s)" % erros[0][:120]) if erros else ""))
    return cfg.fechar(saida, fonte)


def _norm(respostas, perguntas):
    saida = {}
    for qid, perg in perguntas.items():
        n = JEV.normalizar((respostas or {}).get(qid), perg)
        if n is not None:
            saida[qid] = n
    return saida


# ------------------------------------------------------------------ crítica
ESQUEMA_CRITICA = {
    "type": "object", "additionalProperties": False,
    "required": ["trocas", "fecho", "sugestoes"],
    "properties": {
        "trocas": {"type": "array", "maxItems": 3, "items": {
            "type": "object", "additionalProperties": False,
            "required": ["sai", "entra", "motivo"],
            "properties": {"sai": {"type": "string"}, "entra": {"type": "string"},
                           "motivo": {"type": "string"}}}},
        "fecho": {"type": "string"},
        "sugestoes": {"type": "array", "maxItems": SUGESTOES_MAX, "items": {
            "type": "object", "additionalProperties": False, "required": ["rotulo", "pedido"],
            "properties": {"rotulo": {"type": "string"}, "pedido": {"type": "string"}}}}}}

INSTR_CRITICA = (
    "TAREFA: revise a PROPOSTA (blocos na ordem em que o vídeo toca) como um editor "
    "exigente. Checklist: o 1º bloco não pode abrir com «e, aí, então, mas, porque, daí, "
    "tipo, né, assim, é, bom, olha, enfim»; o último não pode fechar com «né?, sabe?, "
    "entendeu?, tá?»; nada de anáfora solta («isso», «ele», «lá» sem antecedente); nada "
    "de resposta que só faz sentido com a pergunta do entrevistador. Problemas que o "
    "sistema já achou: %s.\n"
    "trocas: até 3, cada uma troca um bloco (sai = rótulo de um bloco da PROPOSTA) por um "
    "recorte da RESERVA (entra = rótulo da RESERVA), com motivo curto. Só troque se "
    "melhora. fecho: UMA frase curta (até %d caracteres) sobre o resultado, sem citar "
    "fala. sugestoes: até %d próximos pedidos (rotulo até %d caracteres, pedido até %d; "
    "ex.: «Versão de 40 s», «Mais emoção»).\n%s")


def _abre_mal(texto):
    toks = tokens(texto)
    return bool(toks) and toks[0] in ABRE_PROIBIDO


def _fecha_mal(texto):
    toks = tokens(texto)
    return bool(toks) and toks[-1] in FECHA_PROIBIDO


def checklist(blocos, por_cid=None):
    """Problemas pt-BR da proposta, em código (sem IA). `blocos` na ordem.
    -> [{ordem, regra, texto}] com regra ∈ abre_com_conectivo | fecha_com_muleta |
    anafora_solta | depende_da_pergunta."""
    por_cid = por_cid or {}
    probs, vistos = [], set()
    for k, b in enumerate(blocos or []):
        c = por_cid.get(b.get("cid")) or {}
        fl = dict(c.get("flags") or {})
        fl.update(b.get("flags") or {})
        ordem = b.get("ordem", k + 1)
        texto = b.get("texto") or c.get("texto") or ""
        if k == 0 and _abre_mal(texto):
            probs.append({"ordem": ordem, "regra": "abre_com_conectivo",
                          "texto": "a proposta abre com «%s»" % tokens(texto)[0]})
        if k == len(blocos) - 1 and _fecha_mal(texto):
            probs.append({"ordem": ordem, "regra": "fecha_com_muleta",
                          "texto": "a proposta fecha com «%s?»" % tokens(texto)[-1]})
        precisa = [x for x in (b.get("precisa_de") or c.get("precisa_de") or [])]
        if fl.get("requer_antecedente") and (k == 0 or (precisa and not all(p in vistos for p in precisa))):
            probs.append({"ordem": ordem, "regra": "anafora_solta",
                          "texto": "o bloco %s depende de algo que não foi dito antes" % ordem})
        if fl.get("depende_da_pergunta"):
            probs.append({"ordem": ordem, "regra": "depende_da_pergunta",
                          "texto": "o bloco %s só faz sentido com a pergunta" % ordem})
        vistos.add(b.get("cid"))
    return probs


def _mapa_critica(blocos, candidatos, digesto):
    """Rótulos F<n>.<k> para blocos e reserva (mesmo esquema das escolhas)."""
    dig = _digesto_de(digesto) if digesto else {}
    rot = dict(dig.get("rotulos") or {})
    if not rot:
        for x in list(blocos or []) + list(candidatos or []):
            tid = x.get("trecho_id") or x.get("trechoId")
            if tid and tid not in rot.values():
                rot["F%d" % (len(rot) + 1)] = tid
    pool, cids = [], set()
    for x in list(candidatos or []) + list(blocos or []):
        cid = x.get("cid") or x.get("ref")
        if cid and cid not in cids and x.get("texto"):
            cids.add(cid)
            c = dict(x)
            c["cid"] = cid
            c["trecho_id"] = x.get("trecho_id") or x.get("trechoId")
            pool.append(c)
    mapa, _ = rotular_candidatos(pool, rot)
    por_cid = dict((c.get("cid"), r) for r, c in mapa.items())
    return mapa, por_cid, dig.get("texto") or ""


def _fecho_valido(fecho, blocos):
    """Frase curta sem rótulo nem citação inventada (aspas só com texto real)."""
    f = _txt(re.sub(r"\bF\d+(\.\d+)?\b", "", str(fecho or "")), FECHO_MAX)
    if not f:
        return ""
    reais = [sem_acento(" ".join(tokens(b.get("texto")))) for b in blocos or []]
    for citado in re.findall(r"[«\"“]([^»\"”]+)[»\"”]", f):
        alvo = sem_acento(" ".join(tokens(citado)))
        if alvo and not any(alvo in r for r in reais):
            return ""
    return f


def fecho_padrao(blocos, alvo_s):
    dur = sum(_num(b.get("dur_s")) for b in blocos or [])
    return "Proposta com %d fala(s), %s%s." % (
        len(blocos or []), _seg(dur), (" (alvo %s)" % _seg(alvo_s)) if alvo_s else "")


def sugestoes_padrao(alvo_s):
    alvo = _num(alvo_s)
    saida = []
    if alvo >= 20:
        curto = int(round(alvo * 0.6 / 5.0) * 5)
        saida.append({"rotulo": "Versão de %s" % _rotulo_duracao(curto),
                      "pedido": "faça uma versão de %d segundos" % curto})
    saida.append({"rotulo": "Mais emoção", "pedido": "mais emoção, com as falas mais fortes"})
    saida.append({"rotulo": "Trocar uma fala", "pedido": "troque a fala mais fraca por outra"})
    return saida


def _ligar_blocos(blocos, candidatos):
    """Bloco da proposta sem `cid` (o formato proposta-<n>.json não o exige) ganha
    o do candidato do mesmo trecho e mesmos tempos (±50 ms); sem par, um id
    próprio «B<ordem>» — ele pode sair numa troca, mas nunca volta como entrada."""
    for k, b in enumerate(blocos):
        if b.get("cid"):
            continue
        tid = b.get("trecho_id") or b.get("trechoId")
        par = None
        for c in candidatos or []:
            if not isinstance(c, dict) or (c.get("trecho_id") or c.get("trechoId")) != tid:
                continue
            if abs(_num(c.get("in_s")) - _num(b.get("in_s"))) <= 0.05 and \
                    abs(_num(c.get("out_s")) - _num(b.get("out_s"))) <= 0.05:
                par = c
                break
        b["cid"] = (par.get("cid") or par.get("ref")) if par else "B%s" % b.get("ordem", k + 1)
        if par and not b.get("flags") and par.get("flags"):
            b["flags"] = copy.deepcopy(par["flags"])


def _aplicar_troca(bloco, cand):
    novo = dict(bloco)
    for k in ("trecho_id", "trechoId", "cid", "texto", "dur_s", "in_s", "out_s", "pessoa",
              "pessoa_id", "sprite", "src", "runs", "palavras_fora", "pausas_cortadas",
              "flags", "eco", "aviso"):
        if k in cand:
            novo[k] = copy.deepcopy(cand[k])
        elif k == "aviso":
            novo.pop("aviso", None)
    novo["trechoId"] = novo.get("trecho_id")
    return novo


def criticar(proposta, candidatos, modelo_forte, digesto=None, dados_juiz=None,
             iteracoes=CRITICA_ITERACOES, ia=None, chave=None, sessao=None, narrativa=None,
             registrar=None, catalogo=None):
    """Crítica da proposta (IA forte, ≤ 2 iterações) + checklist pt-BR em código.

    `proposta` = {blocos[{ordem, parte, cid, trecho_id, texto, dur_s, …}], alvo_s,
    duracao_s}; `candidatos` = os validados (só eles podem ENTRAR numa troca);
    `digesto` = dict de `montar_digesto`/ficha (vai primeiro no prompt).
    Troca só vale se `sai` é bloco da proposta e `entra` é candidato validado fora
    dela; o resto é descartado e contado. O fecho não pode citar fala que não está
    nos blocos (senão vira o fecho padrão do código).
    -> {blocos (revisados), duracao_s, trocas[{iteracao, sai, sai_trecho, entra,
        entra_trecho, motivo}], problemas_antes[], problemas[], fecho,
        sugestoes[{rotulo, pedido}], iteracoes, descartados{}, + campos comuns}"""
    cfg = _Cfg("criticar", ia, chave, sessao, narrativa, registrar, catalogo)
    proposta = proposta if isinstance(proposta, dict) else {}
    blocos = [dict(b) for b in proposta.get("blocos") or [] if isinstance(b, dict)]
    alvo = _num(proposta.get("alvo_s"))
    _ligar_blocos(blocos, candidatos)
    mapa, rot_por_cid, dig_txt = _mapa_critica(blocos, candidatos, digesto)
    cand_por_cid = dict((c.get("cid"), c) for c in mapa.values())
    antes = checklist(blocos, cand_por_cid)
    cont = {"sai_invalido": 0, "entra_invalido": 0, "repetidos": 0}
    trocas, fecho, sugestoes, feitas, fonte = [], "", [], 0, "codigo"
    problemas = antes
    juiz_txt = ""
    if dados_juiz:
        linhas = []
        for d in dados_juiz:
            r = rot_por_cid.get(d.get("ref"))
            if r:
                linhas.append("%s: serve %.2f · sozinha %.2f · força %.1f/4 · tom %s" % (
                    r, _num(d.get("serve_ao_beat"), -1), _num(d.get("autossuficiente"), -1),
                    _num(d.get("forca"), -1), d.get("tom") or "?"))
        juiz_txt = "\n".join(["DADOS DO JUIZ:"] + linhas[:120]) if linhas else ""
    while blocos and feitas < max(0, int(iteracoes or 0)):
        feitas += 1
        na_prop = set(b.get("cid") for b in blocos)
        prop_txt = ["PROPOSTA (rótulo | parte | duração | pessoa | texto):"]
        for b in blocos:
            prop_txt.append('%s | %s | %s | %s | "%s"' % (
                rot_por_cid.get(b.get("cid"), "?"), b.get("parte") or "", _seg(b.get("dur_s")),
                b.get("pessoa") or "?", _txt(b.get("texto"), TEXTO_CAND_MAX).replace('"', "'")))
        reserva = [r for r, c in mapa.items() if c.get("cid") not in na_prop]
        usuario = INSTR_CRITICA % (
            "; ".join(p["texto"] for p in problemas) or "nenhum", FECHO_MAX, SUGESTOES_MAX,
            SUGESTAO_ROTULO_MAX, SUGESTAO_PEDIDO_MAX, "\n".join(
                prop_txt + ["RESERVA (rótulo | duração | pessoa | alertas | texto):"] +
                [_cand_txt(r, mapa[r], None) for r in reserva] +
                ["Duração: %s (alvo %s)." % (_seg(sum(_num(b.get("dur_s")) for b in blocos)),
                                             _seg(alvo))] + ([juiz_txt] if juiz_txt else [])))
        contexto = {"blocos": blocos, "rotulos_blocos": dict((b.get("cid"), rot_por_cid.get(b.get("cid")))
                                                            for b in blocos),
                    "reserva": dict((r, mapa[r]) for r in reserva), "problemas": problemas,
                    "alvo_s": alvo, "iteracao": feitas}
        try:
            dados = _pedir(cfg, "forte", modelo_forte, ESQUEMA_CRITICA, usuario, dig_txt, contexto,
                           900, "critica")
        except Exception as exc:
            cfg.falhou(exc)
            fonte = "reserva" if fonte == "codigo" else fonte
            break
        fonte = "seco" if ia is not None else "ia"
        novas = []
        for s in dados.get("sugestoes") or []:
            rotulo = _txt(s.get("rotulo"), SUGESTAO_ROTULO_MAX)
            pedido = _txt(s.get("pedido"), SUGESTAO_PEDIDO_MAX)
            if rotulo and pedido and rotulo.lower() not in [x["rotulo"].lower() for x in novas]:
                novas.append({"rotulo": rotulo, "pedido": pedido})
        sugestoes = novas or sugestoes
        aplicou, saidos = 0, set()
        for t in dados.get("trocas") or []:
            sai, entra = ref_fk(t.get("sai")), ref_fk(t.get("entra"))
            if sai is None or sai not in mapa or mapa[sai].get("cid") not in na_prop:
                cont["sai_invalido"] += 1
                continue
            if entra is None or entra not in mapa or mapa[entra].get("cid") in na_prop:
                cont["entra_invalido"] += 1
                continue
            if sai in saidos:
                cont["repetidos"] += 1
                continue
            saidos.add(sai)
            c_sai, c_entra = mapa[sai], mapa[entra]
            k = next(i for i, b in enumerate(blocos) if b.get("cid") == c_sai.get("cid"))
            blocos[k] = _aplicar_troca(blocos[k], c_entra)
            na_prop.discard(c_sai.get("cid"))
            na_prop.add(c_entra.get("cid"))
            trocas.append({"iteracao": feitas, "sai": c_sai.get("cid"),
                           "sai_trecho": c_sai.get("trecho_id"), "entra": c_entra.get("cid"),
                           "entra_trecho": c_entra.get("trecho_id"),
                           "motivo": _txt(t.get("motivo"), DESCRICAO_MAX)})
            aplicou += 1
        # o fecho é conferido DEPOIS das trocas: só vale citar o que ficou na proposta
        valido = _fecho_valido(dados.get("fecho"), blocos)
        if valido:
            fecho = valido
        elif dados.get("fecho"):
            cont["fecho_recusado"] = cont.get("fecho_recusado", 0) + 1
        problemas = checklist(blocos, cand_por_cid)
        if not aplicou or not problemas:
            break
    if cont["sai_invalido"] or cont["entra_invalido"]:
        cfg.aviso("%d troca(s) sugerida(s) pela IA não valiam (fala fora da lista); descartei"
                  % (cont["sai_invalido"] + cont["entra_invalido"]))
    for p in problemas:
        cfg.aviso(p["texto"])
    saida = {"blocos": blocos, "duracao_s": round(sum(_num(b.get("dur_s")) for b in blocos), 3),
             "trocas": trocas, "problemas_antes": antes, "problemas": problemas,
             "fecho": _fecho_valido(fecho, blocos) or fecho_padrao(blocos, alvo),
             "sugestoes": sugestoes or sugestoes_padrao(alvo), "iteracoes": feitas,
             "descartados": cont}
    return cfg.fechar(saida, fonte)


# ------------------------------------------------------------ pedido em texto
_REF_NULO = {"type": ["string", "null"]}
ESQUEMA_PEDIDO = {
    "type": "object", "additionalProperties": False,
    "required": ["obrigatorias", "fora", "alvo_s", "tom", "pessoa_abre", "pessoa_fecha",
                 "pessoas_fora"],
    "properties": {
        "obrigatorias": _LISTA_STR, "fora": _LISTA_STR,
        "alvo_s": {"type": ["number", "null"], "minimum": 0, "maximum": 3600},
        "tom": {"type": ["string", "null"], "enum": list(TONS) + [None]},
        "pessoa_abre": _REF_NULO, "pessoa_fecha": _REF_NULO, "pessoas_fora": _LISTA_STR}}

INSTR_PEDIDO = (
    "TAREFA: traduza o PEDIDO do editor em ajustes para a próxima proposta. "
    "obrigatorias/fora: rótulos F<n> de falas que ele manda usar ou tirar; alvo_s: nova "
    "duração em segundos (null se não falou de tempo); tom (null se não falou); "
    "pessoa_abre/pessoa_fecha: rótulo P<n> de quem abre/fecha (null se não falou); "
    "pessoas_fora: rótulos P<n> de quem não deve aparecer. Não invente nada que o pedido "
    "não diz.\nPEDIDO: «%s»\n%s")

_RE_DUR = re.compile(r"(\d+(?:[.,]\d+)?)\s*(segundos?|seg|s|minutos?|min)\b", re.I)
_VERBOS = (("fora", ("tira", "tirar", "tire", "sem", "remove", "remova", "exclui", "não usa",
                     "nao usa", "não use", "nao use", "fora")),
           ("fecha", ("fecha", "fechar", "feche", "termina", "terminar", "encerra", "encerrar")),
           ("abre", ("abre", "abrir", "abra", "começa", "comeca", "começar", "inicia")))


def _classe_da_clausula(txt):
    t = " " + sem_acento(txt.lower()) + " "
    for classe, verbos in _VERBOS:
        if any((" " + sem_acento(v) + " ") in t for v in verbos):
            return classe
    return None


def pedido_local(texto, ficha, alvo_atual=None):
    """Leitura do pedido SEM IA (reserva e IA falsa): duração, tom e pessoas
    pelo nome que está na ficha. -> mesmo formato de `interpretar_pedido`
    (rótulos P<n> já traduzidos para pessoaId)."""
    ficha = ficha if isinstance(ficha, dict) else {}
    bruto = str(texto or "")
    saida = {"estados_extra": {}, "alvo_s": None, "tom": None, "pessoa_abre": None,
             "pessoa_fecha": None, "pessoas_fora": []}
    m = _RE_DUR.search(bruto)
    if m:
        v = float(m.group(1).replace(",", "."))
        saida["alvo_s"] = v * 60.0 if m.group(2).lower().startswith("min") else v
    elif alvo_atual and re.search(r"mais\s+curt", bruto, re.I):
        saida["alvo_s"] = round(_num(alvo_atual) * 0.75, 1)
    elif alvo_atual and re.search(r"mais\s+long", bruto, re.I):
        saida["alvo_s"] = round(_num(alvo_atual) * 1.25, 1)
    base = sem_acento(bruto.lower())
    if re.search(r"emoc|emocion|chorar", base):
        saida["tom"] = "emocionado"
    elif re.search(r"engracad|divertid|humor", base):
        saida["tom"] = "engracado"
    elif re.search(r"institucional|formal|corporativ", base):
        saida["tom"] = "institucional"
    nomes = []
    for p in ficha.get("pessoas") or []:
        nome = str(p.get("nome") or "")
        if nome and not NOME_GENERICO.match(nome):
            nomes.append((sem_acento(normalizar(nome.split()[0])), p.get("pessoaId")))
    for clausula in re.split(r",|;|\be\b|\.", bruto):
        toks = [sem_acento(t) for t in tokens(clausula)]
        classe = _classe_da_clausula(clausula)
        for primeiro, pid in nomes:
            if primeiro and primeiro in toks and classe:
                if classe == "fora" and pid not in saida["pessoas_fora"]:
                    saida["pessoas_fora"].append(pid)
                elif classe == "fecha":
                    saida["pessoa_fecha"] = pid
                elif classe == "abre":
                    saida["pessoa_abre"] = pid
    return saida


def interpretar_pedido(texto, ficha, candidatos, modelo_grosso, alvo_atual=None, ia=None,
                       chave=None, sessao=None, narrativa=None, registrar=None, catalogo=None):
    """Pedido livre («tira a Marina e fecha só com o Rafael», «versão de 40 s») →
    ajustes para o próximo `montar`. Rótulos F<n>/P<n> da IA viram trechoId/
    pessoaId; o que não existe é descartado e contado. `candidatos` (opcional)
    restringe as falas aceitas às que têm recorte. IA fora → `pedido_local`.
    -> {estados_extra{trechoId: obrigatoria|fora}, alvo_s|None, tom|None,
        pessoa_abre|None, pessoa_fecha|None, pessoas_fora[pessoaId], descartados{},
        + campos comuns}"""
    cfg = _Cfg("pedido", ia, chave, sessao, narrativa, registrar, catalogo)
    ficha = ficha if isinstance(ficha, dict) else {}
    dig = _digesto_de(ficha)
    rot = dict(dig.get("rotulos") or {})
    prot = dict(ficha.get("pessoas_rotulos") or dig.get("pessoas") or {})
    validos = set(str(c.get("trecho_id") or c.get("trechoId")) for c in candidatos or []
                  if isinstance(c, dict)) or set(rot.values())
    cont = {}
    if not _txt(texto):
        return cfg.fechar(dict(pedido_local("", ficha), descartados=cont), "codigo")
    usuario = INSTR_PEDIDO % (_txt(texto, 800), _ficha_txt(ficha))
    try:
        dados = _pedir(cfg, "grosso", modelo_grosso, ESQUEMA_PEDIDO, usuario,
                       dig.get("texto") or "", {"texto": texto, "ficha": _ficha_leve(ficha),
                                                 "alvo_atual": alvo_atual}, 500, "pedido")
    except Exception as exc:
        cfg.falhou(exc)
        cfg.aviso("li o pedido sem a IA: só duração, tom e nomes de pessoas")
        return cfg.fechar(dict(pedido_local(texto, ficha, alvo_atual), descartados=cont), "reserva")

    def _p(v):
        r = ref_p(v)
        if v is None:
            return None
        if r in prot:
            return prot[r]
        cont["pessoas_inventadas"] = cont.get("pessoas_inventadas", 0) + 1
        return None

    estados = {}
    for chave_, estado in (("obrigatorias", "obrigatoria"), ("fora", "fora")):
        for tid in _refs_validas(dados.get(chave_), rot, cont):
            if tid in validos:
                estados[tid] = estado
            else:
                cont["sem_recorte"] = cont.get("sem_recorte", 0) + 1
    fora = []
    for v in dados.get("pessoas_fora") or []:
        pid = _p(v)
        if pid and pid not in fora:
            fora.append(pid)
    alvo = dados.get("alvo_s")
    saida = {"estados_extra": estados,
             "alvo_s": round(float(alvo), 1) if isinstance(alvo, (int, float))
             and not isinstance(alvo, bool) and alvo > 0 else None,
             "tom": dados.get("tom") if dados.get("tom") in TONS else None,
             "pessoa_abre": _p(dados.get("pessoa_abre")),
             "pessoa_fecha": _p(dados.get("pessoa_fecha")),
             "pessoas_fora": fora, "descartados": cont}
    if cont.get("inventados") or cont.get("pessoas_inventadas"):
        cfg.aviso("a IA citou fala ou pessoa que não existe; descartei")
    return cfg.fechar(saida, "seco" if ia is not None else "ia")


# ------------------------------------------------------------------ estimativa
TOKENS_POR_CARACTERE = 1 / 3.5


def _tok(caracteres):
    return int(math.ceil(max(0, caracteres) * TOKENS_POR_CARACTERE))


def estimar_custos(digesto, modelos=None, n_candidatos=0, n_partes=4, n_blocos=8,
                   max_por_parte=POR_PARTE_MAX, catalogo=None):
    """Faixa de custo (US$) de cada etapa SEM chamar nada (para `narrativa_cli
    estimar`). `modelos` = {grosso, forte, juiz} (padrão: recomendados do
    catálogo). `usd_min` = saída típica sem raciocínio; `usd_max` = teto de
    `max_tokens` + orçamento de raciocínio do esforço do catálogo (a crítica
    conta as 2 iterações).
    -> {etapas{analisar|perguntar|partes|candidatos|juiz|criticar|pedido:
        {modelo, tokens_entrada, usd_min, usd_max}}, usd_min, usd_max, sem_preco[]}"""
    from brain.ia import catalogo as CAT
    cat = catalogo if catalogo is not None else CAT.carregar()
    mods = dict(modelos or {})
    for papel in ("grosso", "forte", "juiz"):
        if not mods.get(papel):
            mods[papel] = CAT.recomendado(papel, cat)[0]
    dig = _digesto_de(digesto)
    base = _tok(len(SISTEMA) + len(dig.get("texto") or ""))
    n_cand = int(n_candidatos or 0)
    n_esc = int(n_partes) * int(max_por_parte)
    plano = [  # etapa, papel, entrada extra (tokens), saída típica, teto de saída, chamadas
        ("analisar", "grosso", 400, 500, 1800, 1),
        ("perguntar", "grosso", 800, 400, 1400, 1),
        ("partes", "forte", 600, 300, 900, 1),
        ("candidatos", "grosso", 300 + 45 * n_cand, 35 * n_esc, 120 + 70 * n_esc, 1),
        ("criticar", "forte", 500 + 60 * n_blocos + 45 * n_cand, 400, 900, CRITICA_ITERACOES),
        ("pedido", "grosso", 500, 120, 500, 1)]
    saida = {"etapas": {}, "usd_min": 0.0, "usd_max": 0.0, "sem_preco": []}
    for etapa, papel, extra, tipica, teto, chamadas in plano:
        modelo = mods[papel]
        esforco = CAT.esforco_efetivo(modelo, None, cat)
        rac = OR.ORCAMENTO_RACIOCINIO.get(esforco, 0) if esforco else 0
        ent = base + extra
        umin = CAT.estimar_usd(modelo, ent, tipica, cat)
        umax = CAT.estimar_usd(modelo, ent, teto + rac, cat)
        if umin is None or umax is None:
            saida["sem_preco"].append(modelo)
            umin = umax = 0.0
        saida["etapas"][etapa] = {"modelo": modelo, "tokens_entrada": ent,
                                  "usd_min": round(umin, 6), "usd_max": round(umax * chamadas, 6)}
    juiz = mods["juiz"]
    if str(juiz).lower() in ("off", "nenhum", "none", ""):
        saida["etapas"]["juiz"] = {"modelo": None, "tokens_entrada": 0, "usd_min": 0.0, "usd_max": 0.0}
    else:
        itens = n_esc + max(0, n_blocos - 1)
        ent = itens * 400          # state (~120) + as 5 perguntas em inglês (~280)
        u = CAT.estimar_usd(juiz, ent, itens * 30, cat)
        if u is None:
            saida["sem_preco"].append(juiz)
            u = 0.0
        saida["etapas"]["juiz"] = {"modelo": juiz, "tokens_entrada": ent,
                                   "usd_min": round(u, 6), "usd_max": round(u, 6)}
    saida["usd_min"] = round(sum(e["usd_min"] for e in saida["etapas"].values()), 6)
    saida["usd_max"] = round(sum(e["usd_max"] for e in saida["etapas"].values()), 6)
    saida["sem_preco"] = sorted(set(saida["sem_preco"]))
    return saida

# ------------------------------------------------------------------ IA falsa
_RE_APRESENTA = re.compile(
    r"\b(?:[Ee]u\s+sou\s+(?:o|a)|[Mm]eu\s+nome\s+(?:é|e)|[Mm]e\s+chamo|[Aa]qui\s+(?:é|e)\s+(?:o|a))\s+"
    r"([A-ZÀ-Ý][\wÀ-ÿ]+)", re.U)
_PARADAS = set("a o as os de da do das dos que e é em um uma para pra com por no na nos nas "
               "se eu ele ela a gente muito mais foi ser ter isso esse essa aqui lá já não "
               "sim mas como quando porque então tipo assim né".split())


class IAFalsa(object):
    """IA determinística do modo `--seco` (testes e fixtures, sem rede).

    `responder(etapa, contexto)` devolve o MESMO JSON que a IA de verdade
    devolveria (com rótulos F<n>/F<n>.<k>/P<n>), montado pelas heurísticas — e a
    etapa valida e traduz como faria com a resposta real. Etapas: analisar,
    perguntar, partes, candidatos, juiz, criticar, pedido."""

    def responder(self, etapa, contexto):
        fn = getattr(self, "_" + str(etapa), None)
        if fn is None:
            raise ValueError("etapa desconhecida da IA falsa: %s" % etapa)
        return fn(contexto or {})

    # rodada 0
    def _analisar(self, ctx):
        dig = ctx.get("digesto") or {}
        itens = dig.get("itens") or []
        inv = _inverso(dig.get("rotulos") or {})
        pessoas = []
        for pref in dig.get("pessoas") or {}:
            nome = ""
            for it in itens:
                if it.get("pessoa_ref") == pref:
                    m = _RE_APRESENTA.search(it.get("texto") or "")
                    if m:
                        nome = m.group(1)
                        break
            pessoas.append({"ref": pref, "nome": nome})
        conta = {}
        for it in itens:
            if not it.get("util"):
                continue
            for tok in set(tokens(it.get("texto"))):
                if len(tok) >= 5 and tok not in _PARADAS:
                    conta[tok] = conta.get(tok, 0) + 1
        temas = []
        for tok, n in sorted(conta.items(), key=lambda kv: (-kv[1], kv[0]))[:3]:
            if n < 2:
                break
            refs = [it["ref"] for it in itens if tok in tokens(it.get("texto"))][:6]
            temas.append({"tema": tok, "refs": refs})
        fortes = [inv[t] for t in (ctx.get("ficha") or {}).get("fortes") or [] if t in inv][:5]
        texto = " ".join(it.get("texto") or "" for it in itens).lower()
        tom = "emocionado" if re.search(r"emo[cç]|amor|chor|cora[cç]", texto) else "neutro"
        return {"pessoas": pessoas, "temas": temas, "fortes": fortes, "tom": tom,
                "tipo_sugerido": tipo_por_palavras(dig)}

    def _perguntar(self, ctx):
        if int(ctx.get("rodada") or 1) >= 3:
            return {"fim": True, "questions": []}
        itens = [i for i in ctx.get("itens") or [] if i.get("util")]
        nomes = dict((p.get("pessoaId"), p.get("nome")) for p in (ctx.get("ficha") or {}).get("pessoas") or [])
        fortes = sorted(itens, key=lambda i: (-int(i.get("score_h") or 0), i["ref"]))
        por_pessoa = []
        for i in fortes:
            if i.get("pessoa_id") not in [x.get("pessoa_id") for x in por_pessoa]:
                por_pessoa.append(i)
        modelos = [("abertura_ia", "Abertura", "Quem abre o vídeo?"),
                   ("fecho_ia", "Fecho", "Com qual fala o vídeo termina?")]
        qs = []
        for qid, header, pergunta in modelos:
            if qid in (ctx.get("proibidos") or []) or len(qs) >= int(ctx.get("vagas") or 0):
                continue
            base = por_pessoa if qid == "abertura_ia" else fortes
            ops = [{"label": "Com %s" % (nomes.get(i.get("pessoa_id")) or "a fala %s" % i["ref"]),
                    "description": " ".join((i.get("texto") or "").split()[:12]), "refs": [i["ref"]]}
                   for i in base[:3]]
            if len(ops) >= 2:
                qs.append({"id": qid, "header": header, "question": pergunta,
                           "multi_select": False, "options": ops})
        return {"fim": not qs, "questions": qs}

    def _partes(self, ctx):
        est = estruturas()
        e = est["estruturas"].get(ctx.get("tipo")) or est["estruturas"][est.get("padrao")]
        return {"partes": [{"rotulo": p["rotulo"], "pergunta_guia": p["pergunta_guia"],
                            "peso_pct": p["peso_pct"]} for p in e["partes"]]}

    def _candidatos(self, ctx):
        mapa = ctx.get("recortes") or {}
        escolhas = []
        for parte, ref, nota, papel in heuristica_por_parte(
                ctx.get("partes") or [], mapa, ctx.get("estados"),
                min(3, int(ctx.get("max_por_parte") or 3))):
            escolhas.append({"parte": parte, "ref": ref,
                             "eco": " ".join(str(mapa[ref].get("texto") or "").split()[:ECO_TOKENS]),
                             "nota": nota, "papel": papel, "precisa_de": []})
        return {"escolhas": escolhas}

    def _juiz(self, ctx):
        itens = {}
        for it in ctx.get("itens") or []:
            st = it.get("state") or {}
            toks = tokens(st.get("excerpt"))
            solto = bool(toks) and toks[0] in ABRE_PROIBIDO + ("isso", "ele", "ela", "lá")
            itens[it["id"]] = {
                "serve_ao_beat": {"type": "noul", "noul": 0.7},
                "autossuficiente": {"type": "noul", "noul": 0.2 if solto else 0.85},
                "forca": {"type": "score", "score": min(4.0, round(len(toks) / 5.0, 2))},
                "tom": {"type": "choice", "choice": "neutro", "probabilities": {"neutro": 1.0}},
                "precisa_de_contexto": {"type": "noul", "noul": 0.8 if solto else 0.15}}
        pares = {}
        for it in ctx.get("pares") or []:
            toks = tokens((it.get("state") or {}).get("next"))
            solto = bool(toks) and toks[0] in ABRE_PROIBIDO
            pares[it["id"]] = {"faz_sentido_depois": {"type": "noul", "noul": 0.3 if solto else 0.8}}
        return {"itens": itens, "pares": pares}

    def _criticar(self, ctx):
        blocos = ctx.get("blocos") or []
        rot = ctx.get("rotulos_blocos") or {}
        reserva = ctx.get("reserva") or {}
        trocas = []
        if blocos and any(p.get("regra") == "abre_com_conectivo" and p.get("ordem") ==
                          blocos[0].get("ordem", 1) for p in ctx.get("problemas") or []):
            limpos = sorted([r for r, c in reserva.items() if not _abre_mal(c.get("texto"))
                             and not any((c.get("flags") or {}).get(f) for f in
                                         ("inicia_conectivo", "requer_antecedente",
                                          "depende_da_pergunta", "incompleta"))],
                            key=lambda r: (-int(reserva[r].get("score_h") or 0), r))
            if limpos and rot.get(blocos[0].get("cid")):
                trocas.append({"sai": rot[blocos[0].get("cid")], "entra": limpos[0],
                               "motivo": "abre sem conectivo"})
        return {"trocas": trocas, "fecho": "Proposta montada com %d falas." % len(blocos),
                "sugestoes": sugestoes_padrao(ctx.get("alvo_s"))}

    def _pedido(self, ctx):
        ficha = ctx.get("ficha") or {}
        loc = pedido_local(ctx.get("texto"), ficha, ctx.get("alvo_atual"))
        pinv = _inverso(ficha.get("pessoas_rotulos") or {})
        return {"obrigatorias": [], "fora": [], "alvo_s": loc["alvo_s"], "tom": loc["tom"],
                "pessoa_abre": pinv.get(loc["pessoa_abre"]),
                "pessoa_fecha": pinv.get(loc["pessoa_fecha"]),
                "pessoas_fora": [pinv[p] for p in loc["pessoas_fora"] if p in pinv]}


IA_FALSA = IAFalsa()
