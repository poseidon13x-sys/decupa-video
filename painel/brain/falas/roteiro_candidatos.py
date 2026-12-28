# -*- coding: utf-8 -*-
"""Candidatos da narrativa (fala 2.0, F3) — os pedaços de fala que o roteiro pode usar.

`gerar(trechos_projetados, opcoes)` recebe os trechos PROJETADOS do livro
(`brain.falas.livro.trechos`: transcrição ⊕ decisões do editor) e devolve a
lista de candidatos que o solver (`roteiro_solver`) combina. Código puro:
sem IA, sem rede, determinístico.

Um candidato é um intervalo de UM trecho (take):

    {cid:"F<n>", trecho_id, trechoId, unidade_ids[], i0, i1, in_s, out_s, dur_s,
     texto, eco, pessoa, pessoa_id, sprite, grupo_variante, grupos_variante[],
     flags{inicia_conectivo, requer_antecedente, depende_da_pergunta,
           incompleta, outra_voz}, score_h, motivo_h, pilha, estado,
     src, fonte_id, entrada_id, arquivo, tipo, n_unidades, fecha,
     runs[{in_s,out_s}], palavras_fora[{i,word,start}], pausas_cortadas[{start,end}],
     recuperada, aviso?}

Regras (contrato F3, 25/09):
- só unidades não-variação (`papel` unica|escolhida; sem `papel` = unica) e
  sem `outra_voz`; unidade inteiramente cortada (vícios do perfil + riscos do
  editor) é transparente — não conta e não quebra a sequência;
- spans de 1–3 unidades contíguas com duração efetiva entre 0,8 s e 25 s;
- subunidades cortadas em pausa ≥ 0,3 s (começo e fim da frase; frase > 25 s
  ganha também os pedaços do meio);
- variante «sem marcador inicial» (as palavras `marcador` do começo ficam de
  fora) — dá elasticidade de duração;
- excluídos: trecho com estado «fora» no plano, pilha lixo (salvo recuperada:
  ★ obrigatória, escolhido/favorito no livro ou campo `recuperada`) e pilha
  variação (salvo promovida pelos mesmos sinais);
- no máximo 400 candidatos (os mais fortes pela `heuristica`, garantido o
  melhor de cada trecho e todos os dos obrigatórios); o que caiu vai no
  relatório (`gerar_detalhado`) e no `log`.

Tempos e texto: os vícios que o perfil manda cortar (`vicio: true`) e o que o
editor riscou (`fora`) ficam de fora; `palavras_fora` é a lista COMPLETA de
marcas que o livro precisa guardar no trecho para reproduzir o candidato
(palavras fora do intervalo + vícios + riscos), e `runs` sai de
`livro.aplicar_decisao` → `livro.runs_do_take` (+ folga do livro), a mesma regra
da projeção. O texto é a junção das palavras reais mantidas — nunca reescrito.

O `cid` é só o rótulo que a IA vê («F12»); vale dentro de uma chamada (gerado
de novo, determinístico, a cada rodada). O código traduz de volta para o
`trecho_id` (id do livro) e descarta o que não existir.
"""
from __future__ import annotations

import math

from brain.falas import heuristica as HEUR
from brain.falas import livro as LIVRO
from brain.falas import unidades as UNID

MAX_CANDIDATOS = 400
MAX_UNIDADES = 3
MAX_DUR_S = 25.0
MIN_DUR_S = 0.8            # «clipe ≥ 0,8 s»: menor que isso nem vira candidato
PAUSA_SUB_S = 0.3          # pausa que parte a frase em subunidades
MAX_CORTES_SUB = 6         # no máximo as 6 pausas mais longas de uma frase
MAX_POR_OBRIGATORIO = 24   # candidatos garantidos de cada trecho ★
ECO_PALAVRAS = 5
COLADO_S = 0.04            # corte com menos que isso até a palavra vizinha = «colado»
PAUSA_SEGURA_S = 0.15      # corte dentro de silêncio ≥ 150 ms é seguro
FLAGS = ("inicia_conectivo", "requer_antecedente", "depende_da_pergunta", "incompleta",
         "outra_voz")
FLAGS_ABERTURA = ("inicia_conectivo", "requer_antecedente", "depende_da_pergunta")
PAPEIS_OK = ("unica", "escolhida")
TIPOS = ("unidades", "sem_marcador", "subunidade", "take")
ESTADOS = ("obrigatoria", "fora")
AVISO_COMECO = "começa colado na palavra anterior: conferir no ouvido"
AVISO_FIM = "termina colado na palavra seguinte: conferir no ouvido"


# ------------------------------------------------------------------ utilidades
def _num(v, padrao=0.0):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return padrao
    return f if math.isfinite(f) else padrao


def _palavras(trecho):
    return [w for w in ((trecho or {}).get("palavras") or []) if isinstance(w, dict)]


def _pausas(trecho):
    return [p for p in ((trecho or {}).get("pausas") or []) if isinstance(p, dict)]


def _palavra(w):
    return str((w or {}).get("word") or "").strip()


def _juntar(palavras):
    """Texto verbatim das palavras (a mesma junção de `livro.texto_efetivo`)."""
    return " ".join(_palavra(w) for w in palavras).strip()


def tid(trecho):
    """Id do trecho no livro (projeção: `id`; manifesto efetivo: `trecho_id`)."""
    t = trecho or {}
    return str(t.get("id") or t.get("trecho_id") or t.get("trechoId") or "")


def marca(palavras, i):
    """Marca de palavra no formato do livro (`palavrasFora`)."""
    w = palavras[i]
    return {"i": int(i), "word": _palavra(w), "start": _num(w.get("start"))}


def marcas_fora(trecho, manter):
    """Lista COMPLETA de marcas para o livro: toda palavra que não está em
    `manter` (conjunto de índices) fica `fora`."""
    pal = _palavras(trecho)
    return [marca(pal, i) for i in range(len(pal)) if i not in manter]


def pausas_cortadas(trecho):
    """Pausas que o editor cortou no trecho (lista completa, formato do livro)."""
    return [{"start": _num(p.get("start")), "end": _num(p.get("end"))}
            for p in _pausas(trecho) if p.get("cortada")]


def efetivo(trecho, marcas=None, cortes=None):
    """O que o trecho vira com estas decisões — a regra do livro, não outra.

    `marcas` = `palavrasFora` (None = as `fora` que o trecho já traz);
    `cortes` = `pausasCortadas` (None = as `cortada` do trecho). Devolve
    {runs:[{in_s,out_s}], texto, in_s, out_s, dur_s, mantidas:[índices],
    palavras (com `fora` aplicado)} ou None quando não sobra palavra."""
    pal = _palavras(trecho)
    if marcas is None:
        marcas = [marca(pal, i) for i, w in enumerate(pal) if w.get("fora")]
    if cortes is None:
        cortes = pausas_cortadas(trecho)
    take = {"in": _num(trecho.get("in")), "out": _num(trecho.get("out"), _num(trecho.get("in"))),
            "texto": str(trecho.get("texto") or ""), "palavras": pal, "pausas": _pausas(trecho)}
    proj = LIVRO.aplicar_decisao(take, {"palavrasFora": marcas, "pausasCortadas": cortes})
    palavras = [w for w in (proj.get("palavras") or []) if isinstance(w, dict)]
    if palavras:
        mantidas = [i for i, w in enumerate(palavras) if not w.get("fora")]
        if not mantidas:
            return None
        brutos = LIVRO.runs_do_take(proj)
        brutos = LIVRO._aplicar_folga(brutos, trecho.get("folgaIn"), trecho.get("folgaOut"))
        texto = LIVRO.texto_efetivo(proj)
    else:
        # transcrição sem palavras: o trecho inteiro, como a projeção do livro
        mantidas = []
        brutos = [r for r in (trecho.get("runs") or []) if isinstance(r, dict)] or \
            [{"in": take["in"], "out": take["out"]}]
        texto = str(trecho.get("textoEfetivo") or trecho.get("texto") or "").strip()
        if not texto:
            return None
    runs = []
    for r in brutos:
        a, b = round(_num(r.get("in")), 3), round(_num(r.get("out")), 3)
        if b > a:
            runs.append({"in_s": a, "out_s": b})
    if not runs:
        return None
    dur = round(sum(r["out_s"] - r["in_s"] for r in runs), 3)
    return {"runs": runs, "texto": texto, "in_s": runs[0]["in_s"], "out_s": runs[-1]["out_s"],
            "dur_s": dur, "mantidas": mantidas, "palavras": palavras}


# -------------------------------------------------------------- unidades/grupos
def unidades_do_trecho(trecho, lexico=None):
    """Unidades do motor 2.0 quando cobrem as palavras; senão segmenta de novo
    (manifesto antigo → todas `unica`)."""
    pal = _palavras(trecho)
    us = [u for u in (trecho.get("unidades") or []) if isinstance(u, dict)]
    if us and UNID.cobre_tudo(us, len(pal)):
        return us
    if not pal:
        return []
    try:
        return UNID.segmentar(pal, _pausas(trecho), lexico)
    except Exception:
        return [{"id": "u0", "i0": 0, "i1": len(pal), "flags": [], "fecha": True}]


def _flags_da(u):
    return set(str(f) for f in (u.get("flags") or []))


def _grupo_do_take(trecho):
    var = trecho.get("variante")
    g = var.get("grupo") if isinstance(var, dict) else None
    if g is None:
        g = trecho.get("grupo")
    if g is None or g == "":
        return None
    return "%s#t%s" % (str(trecho.get("entradaId") or ""), g)


def grupos_variante(trecho, indices, unidades=None):
    """Famílias de retake tocadas pelas palavras `indices` do trecho: as
    unidades com `grupo_variante` que contêm alguma delas + o grupo do take
    inteiro. Com prefixo da entrada (os ids `v1`/`g0` são por manifesto)."""
    ent = str(trecho.get("entradaId") or "")
    us = unidades if unidades is not None else unidades_do_trecho(trecho)
    idx = set(indices or [])
    out = []
    for u in us:
        g = u.get("grupo_variante")
        if g is None or g == "":
            continue
        a, b = int(_num(u.get("i0"))), int(_num(u.get("i1")))
        if any(a <= i < b for i in idx):
            chave = "%s#%s" % (ent, g)
            if chave not in out:
                out.append(chave)
    gt = _grupo_do_take(trecho)
    if gt and gt not in out:
        out.append(gt)
    return out


# ------------------------------------------------------------------ bandeiras
def _funcional_no_fim(palavra, lexico=None):
    """Palavra final que deixa a frase aberta («…a gente foi pra», «pro-»)."""
    bruta = _palavra(palavra)
    if bruta.endswith("-"):
        return True
    if bruta[-1:] in ("?", "!"):
        return False
    lex = UNID.carregar_lexico(lexico)
    funcionais = set(UNID.normalizar(x) for x in lex.get("funcionais_fim") or [])
    return UNID.normalizar(bruta) in funcionais


def _abertura(palavras_mantidas, lexico=None):
    """Bandeiras de abertura recalculadas nas palavras que de fato ficam."""
    try:
        us = UNID.segmentar(palavras_mantidas, None, lexico)
    except Exception:
        return set()
    return (_flags_da(us[0]) & set(FLAGS_ABERTURA)) if us else set()


def _silencio(fim, inicio, pausas):
    """Maior silêncio no vão [fim, inicio]: o próprio vão ou a pausa do VAD nele."""
    melhor = max(0.0, inicio - fim)
    for p in pausas:
        a, b = _num(p.get("start"), None), _num(p.get("end"), None)
        if a is None or b is None or b < a:
            continue
        if a >= fim - 0.05 and b <= inicio + 0.05:
            melhor = max(melhor, b - a)
    return melhor


def folga_de_corte(palavras, k, lado, pausas):
    """Silêncio entre a palavra `k` e a vizinha do `lado` (-1 antes, +1 depois);
    None quando não há vizinha (ponta do take)."""
    viz = k + lado
    if viz < 0 or viz >= len(palavras):
        return None
    if lado < 0:
        return _silencio(_num(palavras[viz].get("end")), _num(palavras[k].get("start")), pausas)
    return _silencio(_num(palavras[k].get("end")), _num(palavras[viz].get("start")), pausas)


def aviso_de_corte(palavras, manter, pausas):
    """Corte «colado» NAS PONTAS do candidato: a primeira (última) palavra
    mantida encosta a menos de 40 ms da vizinha que fica de fora, sem silêncio
    ≥ 150 ms no vão. Os cortes de dentro são os vícios do perfil / riscos do
    editor (o mesmo que o «tirar vícios» faz) e não avisam. -> aviso leigo | ""."""
    if not manter:
        return ""
    ordem = sorted(manter)
    avisos = []
    for k, lado, texto in ((ordem[0], -1, AVISO_COMECO), (ordem[-1], 1, AVISO_FIM)):
        if (k + lado) in manter:
            continue
        vao = folga_de_corte(palavras, k, lado, pausas)
        if vao is not None and vao < COLADO_S - 1e-9:
            avisos.append(texto)
    return " · ".join(avisos)


# ------------------------------------------------------------ elegibilidade
def estado_de(trecho, estados):
    """Estado do trecho no plano da narrativa: «obrigatoria» | «fora» | None."""
    e = (estados or {}).get(tid(trecho))
    return e if e in ESTADOS else None


def recuperada(trecho, estado=None):
    """Sinal do editor que tira o trecho do lixo/da variação: ★ obrigatória no
    plano, escolhido/favorito no livro ou `recuperada` na projeção/decisão."""
    t = trecho or {}
    if estado == "obrigatoria" or t.get("escolhido") or t.get("favorito") or t.get("recuperada"):
        return True
    dec = t.get("decisao")
    return bool(isinstance(dec, dict) and dec.get("recuperada"))


def motivo_de_fora(trecho, estado=None):
    """Por que o trecho inteiro não gera candidato (None = entra)."""
    if estado == "fora":
        return "fora"
    pilha = str((trecho or {}).get("pilha") or "duvida")
    if pilha in ("lixo", "variacao") and not recuperada(trecho, estado):
        return pilha
    return None


def _papel_ok(u):
    return str(u.get("papel") or "unica") in PAPEIS_OK


def _manter_base(pal, cortar_vicios):
    """Índices que ficam antes de qualquer recorte: sem `fora` do editor e, com
    `cortar_vicios`, sem os vícios que o perfil manda cortar."""
    return set(i for i, w in enumerate(pal)
               if not w.get("fora") and not (cortar_vicios and w.get("vicio")))


# ------------------------------------------------------------- um candidato
def _pseudo_trecho(trecho, manter, ef, i0, i1):
    """O trecho recortado ao candidato, no formato que a heurística lê."""
    pal = _palavras(trecho)
    palavras = []
    for i in range(i0, i1):
        w = dict(pal[i])
        riscada = bool(w.pop("fora", None))
        if i not in manter:
            w["fora"] = True
            if not riscada:
                # recorte do candidato (marcador inicial, vício do perfil) não é
                # «risco à mão» do editor: não tira o ponto de `sem_risco`
                w["vicio"] = True
        palavras.append(w)
    q = trecho.get("qualidade")
    qual = {"asr_media": q.get("asr_media")} if isinstance(q, dict) and q.get("asr_media") is not None else None
    var = trecho.get("variante")
    pausas = [p for p in _pausas(trecho)
              if _num(p.get("start")) >= ef["in_s"] - 1e-6 and _num(p.get("end")) <= ef["out_s"] + 1e-6]
    return {"pilha": trecho.get("pilha"), "palavras": palavras, "pausas": pausas,
            "falante": trecho.get("falante"), "pessoaId": trecho.get("pessoaId"),
            "qualidade": qual, "variante": var if isinstance(var, dict) and var.get("escolhida") is True else None,
            "motivoPilha": trecho.get("motivoPilha") or trecho.get("motivo_pilha"),
            "duracaoAposCortes": ef["dur_s"], "textoEfetivo": ef["texto"]}


def _montar(trecho, manter, us_idx, us, tipo, ctx):
    """Candidato (sem cid) com as palavras `manter` do trecho -> (cand, None)
    ou (None, motivo_da_recusa)."""
    pal = _palavras(trecho)
    marcas = marcas_fora(trecho, manter) if pal else []
    ef = efetivo(trecho, marcas, pausas_cortadas(trecho))
    if ef is None:
        return None, "sem_palavras"
    if ef["dur_s"] < ctx["min_dur_s"] - 1e-9:
        return None, "curto"
    if ef["dur_s"] > ctx["max_dur_s"] + 1e-9:
        return None, "longo"
    if pal:
        ordem = sorted(manter)
        mantidas = [pal[i] for i in ordem]
        i0, i1 = ordem[0], ordem[-1] + 1
        flags = _abertura(mantidas, ctx["lexico"])
        base = ctx["base"]
        incompleta = any("incompleta" in _flags_da(us[k]) for k in us_idx[:-1])
        ult = us[us_idx[-1]]
        resto = [i for i in range(ordem[-1] + 1, int(_num(ult.get("i1")))) if i in base]
        if not resto and "incompleta" in _flags_da(ult):
            incompleta = True       # a frase (ou o take) acaba aberta
        if _funcional_no_fim(pal[ordem[-1]], ctx["lexico"]):
            incompleta = True       # recorte que termina em «de/que/pra…» ou «pro-»
        ultima = _palavra(pal[ordem[-1]])
        aviso = aviso_de_corte(pal, set(manter), _pausas(trecho))
        grupos = grupos_variante(trecho, ordem, us)
    else:
        toks = ef["texto"].split()
        mantidas = [{"word": t} for t in toks]
        i0 = i1 = 0
        flags = _abertura(mantidas, ctx["lexico"])
        ultima = toks[-1] if toks else ""
        incompleta = bool(toks) and _funcional_no_fim({"word": ultima}, ctx["lexico"])
        aviso = ""
        grupos = [g for g in [_grupo_do_take(trecho)] if g]
    if incompleta:
        flags.add("incompleta")
    nota = HEUR.pontuar_heuristico(_pseudo_trecho(trecho, set(manter), ef, i0, i1) if pal else {
        "pilha": trecho.get("pilha"), "textoEfetivo": ef["texto"], "duracaoAposCortes": ef["dur_s"],
        "falante": trecho.get("falante"), "pessoaId": trecho.get("pessoaId")})
    t_id = tid(trecho)
    estado = ctx["estado"]
    cand = {
        "cid": "", "trecho_id": t_id, "trechoId": t_id,
        "unidade_ids": [str(us[k].get("id") or "") for k in us_idx],
        "i0": i0, "i1": i1, "in_s": ef["in_s"], "out_s": ef["out_s"], "dur_s": ef["dur_s"],
        "texto": ef["texto"], "eco": _juntar(mantidas[:ECO_PALAVRAS]),
        "pessoa": str(trecho.get("pessoa") or ""),
        "pessoa_id": str(trecho.get("pessoaId") or trecho.get("pessoa_id") or ""),
        "sprite": str(trecho.get("spriteAbs") or trecho.get("sprite") or ""),
        "grupo_variante": grupos[0] if grupos else None, "grupos_variante": grupos,
        "flags": dict((f, f in flags) for f in FLAGS),
        "score_h": int(nota.get("score") or 0), "motivo_h": str(nota.get("motivo") or ""),
        "pilha": str(trecho.get("pilha") or "duvida"), "estado": estado,
        "src": str(trecho.get("src") or ""), "fonte_id": str(trecho.get("fonteId") or ""),
        "entrada_id": str(trecho.get("entradaId") or ""), "arquivo": str(trecho.get("arquivo") or ""),
        "tipo": tipo, "n_unidades": len(us_idx), "fecha": bool(UNID.roteiro_fala.FIM_FRASE.search(ultima)),
        "runs": ef["runs"], "palavras_fora": marcas, "pausas_cortadas": pausas_cortadas(trecho),
        "recuperada": bool(str(trecho.get("pilha") or "") in ("lixo", "variacao")),
        "ordem_livro": ctx["pos"],
    }
    if aviso:
        cand["aviso"] = aviso
    return cand, None


# ------------------------------------------------------------- enumeração
def _opcoes(opcoes):
    o = dict(opcoes or {})
    return {
        "estados": o.get("estados") or {},
        "cortar_vicios": o.get("cortar_vicios", True) is not False,
        "max_candidatos": int(_num(o.get("max_candidatos"), MAX_CANDIDATOS) or MAX_CANDIDATOS),
        "max_unidades": max(1, int(_num(o.get("max_unidades"), MAX_UNIDADES) or MAX_UNIDADES)),
        "max_dur_s": _num(o.get("max_dur_s"), MAX_DUR_S) or MAX_DUR_S,
        "min_dur_s": _num(o.get("min_dur_s"), MIN_DUR_S),
        "pausa_sub_s": _num(o.get("pausa_sub_s"), PAUSA_SUB_S) or PAUSA_SUB_S,
        "sem_marcador": o.get("sem_marcador", True) is not False,
        "subunidades": o.get("subunidades", True) is not False,
        "lexico": o.get("lexico"),
        "log": o.get("log"),
    }


def _logar(o, texto):
    log = o.get("log")
    if callable(log):
        log(texto)
    elif isinstance(log, list):
        log.append(texto)


def _base(pal, cortar_vicios):
    """Índices que podem ficar: sem risco do editor, sem vício do perfil e
    nunca a voz de fora (entrevistador), mesmo quando só marcada."""
    return set(i for i in _manter_base(pal, cortar_vicios)
               if str(pal[i].get("vicio_tipo") or "") != "outra_voz")


def _unidade_ok(u, permite_variacao):
    if "outra_voz" in _flags_da(u):
        return False
    if _papel_ok(u):
        return True
    return permite_variacao and str(u.get("papel") or "") == "variacao"


def _segmentos(us, base, permite_variacao):
    """Sequências de unidades aproveitáveis: [(k, [índices mantidos])…]. Unidade
    toda cortada é transparente; variação/outra voz quebra a sequência."""
    segs, atual = [], []
    for k, u in enumerate(us):
        a, b = int(_num(u.get("i0"))), int(_num(u.get("i1")))
        kept = [i for i in range(a, b) if i in base]
        if not kept:
            continue
        if not _unidade_ok(u, permite_variacao):
            if atual:
                segs.append(atual)
            atual = []
            continue
        atual.append((k, kept))
    if atual:
        segs.append(atual)
    return segs


def _sem_marcador(pal, manter):
    """Tira as palavras `marcador` (ou vício que o perfil manteve) do começo."""
    ordem = sorted(manter)
    j = 0
    while j < len(ordem) and (pal[ordem[j]].get("marcador") or pal[ordem[j]].get("vicio")):
        j += 1
    if j == 0 or j >= len(ordem):
        return None
    return set(ordem[j:])


def _vao_depois(pal, i, pausas):
    return folga_de_corte(pal, i, 1, pausas)


def _vao_antes(pal, i, pausas):
    return folga_de_corte(pal, i, -1, pausas)


def _subunidades(pal, kept, pausas, o, longa):
    """Pedaços de UMA unidade cortados em pausa ≥ `pausa_sub_s`: começos
    (até cada pausa) e finais (de cada pausa); unidade longa (> teto) ganha
    também os pedaços do meio. Só as `MAX_CORTES_SUB` maiores pausas."""
    thr = o["pausa_sub_s"] - 1e-9
    fins, inis = [], []
    for j in range(len(kept) - 1):
        d = _vao_depois(pal, kept[j], pausas)
        if d is not None and d >= thr:
            fins.append((d, j))
        a = _vao_antes(pal, kept[j + 1], pausas)
        if a is not None and a >= thr:
            inis.append((a, j + 1))
    fins = sorted(j for _, j in sorted(fins, key=lambda x: (-x[0], x[1]))[:MAX_CORTES_SUB])
    inis = sorted(j for _, j in sorted(inis, key=lambda x: (-x[0], x[1]))[:MAX_CORTES_SUB])
    pedacos = []
    for j in fins:
        pedacos.append(kept[:j + 1])
    for j in inis:
        pedacos.append(kept[j:])
    if longa:
        for s in inis:
            for e in fins:
                if s <= e:
                    pedacos.append(kept[s:e + 1])
    return [set(p) for p in pedacos if p and len(p) < len(kept)]


def _do_trecho(trecho, pos, o, stats):
    """Candidatos (sem cid) de UM trecho -> (lista, motivo_de_exclusão|None)."""
    estado = estado_de(trecho, o["estados"])
    motivo = motivo_de_fora(trecho, estado)
    if motivo:
        return [], motivo
    pal = _palavras(trecho)
    ctx = {"lexico": o["lexico"], "min_dur_s": o["min_dur_s"], "max_dur_s": o["max_dur_s"],
           "estado": estado, "pos": pos, "base": set()}
    if not pal:
        cand, rec = _montar(trecho, set(), [0], [{"id": "take"}], "take", ctx)
        if rec:
            stats[rec] = stats.get(rec, 0) + 1
        return ([cand] if cand else []), (None if cand else "sem_palavras")
    base = _base(pal, o["cortar_vicios"])
    ctx["base"] = base
    us = unidades_do_trecho(trecho, o["lexico"])
    permite_var = str(trecho.get("pilha") or "") == "variacao" and recuperada(trecho, estado)
    segs = _segmentos(us, base, permite_var)
    vistos, out = set(), []
    pausas = _pausas(trecho)

    def tentar(tipo, us_idx, manter):
        chave = tuple(sorted(manter))
        if not chave or chave in vistos:
            return None
        vistos.add(chave)
        cand, rec = _montar(trecho, manter, us_idx, us, tipo, ctx)
        if rec:
            stats[rec] = stats.get(rec, 0) + 1
            return rec
        out.append(cand)
        return None

    for seg in segs:
        for a in range(len(seg)):
            for n in range(1, o["max_unidades"] + 1):
                if a + n > len(seg):
                    break
                parte = seg[a:a + n]
                us_idx = [k for k, _ in parte]
                manter = set(i for _, kept in parte for i in kept)
                inteiro = len(segs) == 1 and n == len(seg)
                rec = tentar("take" if inteiro else "unidades", us_idx, manter)
                if o["sem_marcador"]:
                    sm = _sem_marcador(pal, manter)
                    if sm:
                        tentar("sem_marcador", us_idx, sm)
                if rec == "longo":
                    break          # crescer só aumenta a duração
        if o["subunidades"]:
            for k, kept in seg:
                longa = (_num(pal[kept[-1]].get("end")) - _num(pal[kept[0]].get("start"))) > o["max_dur_s"]
                for manter in _subunidades(pal, kept, pausas, o, longa):
                    tentar("subunidade", [k], manter)
    return out, (None if out else "sem_candidato")


# ------------------------------------------------------------ corte e rótulos
def _forca(c):
    """Chave de ordenação «mais forte primeiro» (determinística)."""
    return (-int(c.get("score_h") or 0), -_num(c.get("dur_s")), c.get("ordem_livro", 0),
            _num(c.get("in_s")), _num(c.get("out_s")), TIPOS.index(c["tipo"]) if c.get("tipo") in TIPOS else 9)


def _posicao(c):
    """Ordem final (a do livro): trecho, começo, fim, tipo."""
    return (c.get("ordem_livro", 0), _num(c.get("in_s")), _num(c.get("out_s")),
            TIPOS.index(c["tipo"]) if c.get("tipo") in TIPOS else 9)


def _cortar(todos, maximo):
    """(ficam, caem): garante o melhor de cada trecho e até `MAX_POR_OBRIGATORIO`
    de cada ★; completa com os mais fortes até `maximo`."""
    fortes = sorted(todos, key=_forca)
    garantidos, vistos_trecho, por_obrig = [], set(), {}
    for c in fortes:
        t = c["trecho_id"]
        g = False
        if c.get("estado") == "obrigatoria" and por_obrig.get(t, 0) < MAX_POR_OBRIGATORIO:
            por_obrig[t] = por_obrig.get(t, 0) + 1
            g = True
        if t not in vistos_trecho:
            vistos_trecho.add(t)
            g = True
        if g:
            garantidos.append(c)
    # obrigatórios primeiro quando nem os garantidos cabem
    garantidos.sort(key=lambda c: (c.get("estado") != "obrigatoria",) + _forca(c))
    ficam = garantidos[:maximo]
    marcados = set(id(c) for c in ficam)
    for c in fortes:
        if len(ficam) >= maximo:
            break
        if id(c) not in marcados:
            ficam.append(c)
            marcados.add(id(c))
    caem = [c for c in fortes if id(c) not in marcados]
    return ficam, caem


def gerar_detalhado(trechos_projetados, opcoes=None):
    """`gerar` com o relatório: {candidatos, caidos[{trecho_id, tipo, in_s,
    out_s, dur_s, score_h, motivo:"limite"}], excluidos[{trecho_id, motivo}],
    recusas{motivo: n}, total_gerado, log[]}."""
    o = _opcoes(opcoes)
    log_local = []
    externo = o.get("log")

    def logar(texto):
        log_local.append(texto)
        if externo is not None:
            _logar({"log": externo}, texto)

    todos, excluidos, stats = [], [], {}
    for pos, t in enumerate(trechos_projetados or []):
        if not isinstance(t, dict) or not tid(t):
            continue
        lista, motivo = _do_trecho(t, pos, o, stats)
        if motivo and not lista:
            excluidos.append({"trecho_id": tid(t), "motivo": motivo})
        todos.extend(lista)
    ficam, caem = _cortar(todos, o["max_candidatos"])
    ficam.sort(key=_posicao)
    for n, c in enumerate(ficam):
        c["cid"] = "F%d" % (n + 1)
    caidos = [{"trecho_id": c["trecho_id"], "tipo": c["tipo"], "in_s": c["in_s"], "out_s": c["out_s"],
               "dur_s": c["dur_s"], "score_h": c["score_h"], "motivo": "limite"} for c in caem]
    if caidos:
        logar("candidatos: %d gerados, %d ficaram (limite %d); caíram %d, nota máx. %d"
              % (len(todos), len(ficam), o["max_candidatos"], len(caidos),
                 max(c["score_h"] for c in caidos)))
    for e in excluidos:
        logar("trecho %s fora dos candidatos: %s" % (e["trecho_id"], e["motivo"]))
    return {"candidatos": ficam, "caidos": caidos, "excluidos": excluidos, "recusas": stats,
            "total_gerado": len(todos), "log": log_local}


def gerar(trechos_projetados, opcoes=None):
    """Candidatos da narrativa (ver docstring do módulo). `opcoes`:
    {estados:{trechoId:"obrigatoria"|"fora"} (do plano), cortar_vicios=True,
    max_candidatos=400, max_unidades=3, max_dur_s=25, min_dur_s=0,8,
    pausa_sub_s=0,3, sem_marcador=True, subunidades=True, lexico, log (lista
    ou função que recebe cada linha do que caiu)}."""
    return gerar_detalhado(trechos_projetados, opcoes)["candidatos"]


# ------------------------------------------------------------ tradução F<n>
def por_cid(candidatos):
    return dict((c["cid"], c) for c in candidatos or [] if c.get("cid"))


def traduzir(cids, candidatos):
    """Rótulos que a IA devolveu -> (candidatos válidos na ordem, inválidos).
    Aceita «F12», «f12», «[F12]»; repetido conta uma vez."""
    mapa = por_cid(candidatos)
    ok, ruins, vistos = [], [], set()
    for bruto in cids or []:
        r = str(bruto or "").strip().strip("[]()«»\"' ").upper()
        c = mapa.get(r)
        if c is None:
            ruins.append(str(bruto))
        elif r not in vistos:
            vistos.add(r)
            ok.append(c)
    return ok, ruins
