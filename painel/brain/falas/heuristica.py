# -*- coding: utf-8 -*-
"""Nota heurística de um trecho de fala (fala 2.0, F5) — grátis, local, determinística.

`pontuar_heuristico(trecho)` → `{score, motivo, partes}`:

- `score`  inteiro 0–100 (soma das partes, teto 100);
- `partes` {nome: pontos} com TODAS as parcelas (a soma dos pesos cheios é 100);
- `motivo` frase leiga com as 3 maiores parcelas («ouro, frase inteira, sem vícios»).

Pesos (constantes nomeadas num só lugar — os números do dono são ilustração,
calibráveis pela bancada; subir `PESOS_VERSAO` quando mudar qualquer um):

| parte       | cheio | regra                                                                 |
|-------------|------:|-----------------------------------------------------------------------|
| pilha       | 30    | ouro 30 · variação 12 · dúvida 5 · lixo 0                              |
| duracao     | 15    | duração efetiva (pós-cortes) 4–25 s = 15; fora, proporcional           |
| completa    | 15    | a frase fecha (`qualidade.completa`, senão a última unidade não é      |
|             |       | `incompleta`)                                                          |
| fluencia    | 12    | 12·(1 − min(1, vícios restantes por minuto / 10))                      |
| asr         | 8     | 8·clamp((média do score das palavras mantidas − 0,70) / 0,25)          |
| abre_bem    | 5     | 1ª unidade sem conectivo/anáfora/resposta solta e sem vício/marcador   |
|             |       | na 1ª palavra                                                          |
| pessoa      | 5     | falante identificado                                                   |
| variante    | 5     | versão única ou a escolhida do grupo de retake                         |
| sem_risco   | 5     | nenhuma palavra riscada à mão (o risco de vício não conta)             |

«Vício restante» = palavra com `vicio: true` que continua no trecho (sem
`fora`): o «tirar vícios» do painel marca `fora` nelas, então quem limpou não
perde ponto. «Risco manual» = palavra `fora` que NÃO é vício.

O trecho é o projetado do livro (§5.2 da spec FALAS: `pilha`,
`duracaoAposCortes`, `palavras` com `fora`, `pausas`, `falante`, `pessoaId`,
`textoEfetivo`); os campos do motor 2.0 que a projeção carrega do take
(`qualidade`, `variante`, `motivoPilha` — ou `motivo_pilha` no take cru) são
usados quando existem — sem eles a nota cai para o que dá para medir nas
palavras. As unidades são recalculadas sobre as palavras MANTIDAS (as do take
apontam índices do take inteiro, que o risco do editor desloca). Nunca levanta.
"""
from __future__ import annotations

import math

from brain.falas import ids as _ids
from brain.falas import unidades as _UNID

PESOS_VERSAO = "h1-2026-09-25"
PESOS = {"pilha": 30.0, "duracao": 15.0, "completa": 15.0, "fluencia": 12.0,
         "asr": 8.0, "abre_bem": 5.0, "pessoa": 5.0, "variante": 5.0, "sem_risco": 5.0}
ORDEM = ("pilha", "duracao", "completa", "fluencia", "asr", "abre_bem", "pessoa",
         "variante", "sem_risco")
PILHA = {"ouro": 30.0, "variacao": 12.0, "duvida": 5.0, "lixo": 0.0}
DURACAO_MIN_S = 4.0
DURACAO_MAX_S = 25.0
VICIOS_POR_MIN_TETO = 10.0
ASR_PISO = 0.70
ASR_FAIXA = 0.25
ASR_SEM_DADO = 0.5          # fração do peso quando não há score de ASR nenhum
FLAGS_ABRE_MAL = ("inicia_conectivo", "requer_antecedente", "depende_da_pergunta")
PARTES_NO_MOTIVO = 3


def _num(v, padrao=None):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return padrao
    return f if math.isfinite(f) else padrao


def _palavras(trecho):
    return [w for w in (trecho.get("palavras") or []) if isinstance(w, dict)]


def _mantidas(trecho):
    """Palavras que ficam no trecho; sem `palavras`, pseudo-palavras do texto."""
    pal = _palavras(trecho)
    if pal:
        return [w for w in pal if not w.get("fora")]
    texto = str(trecho.get("textoEfetivo") or trecho.get("texto_efetivo") or trecho.get("texto") or "")
    return [{"word": t} for t in texto.split()]


def _duracao(trecho):
    for chave in ("duracaoAposCortes", "duracao"):
        d = _num(trecho.get(chave))
        if d is not None:
            return max(0.0, d)
    a, b = _num(trecho.get("in"), 0.0), _num(trecho.get("out"), 0.0)
    return max(0.0, b - a)


def _parte_duracao(d):
    if d <= 0:
        return 0.0
    if d < DURACAO_MIN_S:
        return PESOS["duracao"] * d / DURACAO_MIN_S
    if d > DURACAO_MAX_S:
        return PESOS["duracao"] * DURACAO_MAX_S / d
    return PESOS["duracao"]


def _unidades(mantidas, trecho):
    try:
        return _UNID.segmentar(mantidas, trecho.get("pausas"))
    except Exception:
        return []


def _completa(trecho, unid):
    q = trecho.get("qualidade")
    if isinstance(q, dict) and isinstance(q.get("completa"), bool):
        return q["completa"]
    if not unid:
        return False
    return "incompleta" not in (unid[-1].get("flags") or [])


def _abre_bem(mantidas, unid):
    if not mantidas or not unid:
        return False
    if any(f in (unid[0].get("flags") or []) for f in FLAGS_ABRE_MAL):
        return False
    primeira = mantidas[0]
    return not (primeira.get("vicio") or primeira.get("marcador"))


def _asr_media(trecho, mantidas):
    scores = [_num(w.get("score")) for w in mantidas if "score" in w]
    scores = [s for s in scores if s is not None]
    if scores:
        return sum(scores) / len(scores)
    q = trecho.get("qualidade")
    if isinstance(q, dict):
        return _num(q.get("asr_media"))
    return None


def _pessoa(trecho):
    if str(trecho.get("falante") or "").strip():
        return True
    pid = str(trecho.get("pessoaId") or "")
    return bool(pid) and not pid.endswith("::nao-identificada")


def _variante(trecho):
    """(pontos cheios?, rótulo) — única ou escolhida = sim."""
    var = trecho.get("variante")
    if isinstance(var, dict) and isinstance(var.get("escolhida"), bool):
        return var["escolhida"], ("melhor versão do retake" if var["escolhida"] else "")
    motivo = str(trecho.get("motivoPilha") or trecho.get("motivo_pilha") or "")
    if motivo == "vencedora":
        return True, "melhor versão do retake"
    if motivo == "variacao" or str(trecho.get("pilha") or "") == "variacao":
        return False, ""
    return True, "versão única"


def _frase(nome, pontos, ctx):
    cheio = pontos >= PESOS[nome] - 1e-9
    if nome == "pilha":
        return {"ouro": "ouro", "variacao": "variação de retake",
                "duvida": "na dúvida"}.get(ctx["pilha"], "pilha " + ctx["pilha"])
    if nome == "duracao":
        return "duração boa" if cheio else (
            "duração curta" if ctx["duracao"] < DURACAO_MIN_S else "duração longa")
    if nome == "completa":
        return "frase inteira"
    if nome == "fluencia":
        return "sem vícios" if cheio else "poucos vícios"
    if nome == "asr":
        return "áudio bem entendido" if pontos >= PESOS["asr"] * 0.75 else "áudio razoável"
    if nome == "abre_bem":
        return "começo limpo"
    if nome == "pessoa":
        return "pessoa identificada"
    if nome == "variante":
        return ctx["variante"] or "versão única"
    return "sem cortes à mão"


def pontuar_heuristico(trecho):
    """{score, motivo, partes} de um trecho projetado (ver docstring do módulo)."""
    trecho = trecho if isinstance(trecho, dict) else {}
    mantidas = _mantidas(trecho)
    unid = _unidades(mantidas, trecho)
    pilha = str(trecho.get("pilha") or "duvida")
    dur = _duracao(trecho)

    vicios = sum(1 for w in mantidas if w.get("vicio"))
    if vicios == 0:
        por_min = 0.0
    elif dur <= 0:
        por_min = VICIOS_POR_MIN_TETO
    else:
        por_min = vicios / (dur / 60.0)
    media = _asr_media(trecho, mantidas)
    if media is None:
        asr = PESOS["asr"] * ASR_SEM_DADO
    else:
        asr = PESOS["asr"] * min(1.0, max(0.0, (media - ASR_PISO) / ASR_FAIXA))
    riscos = sum(1 for w in _palavras(trecho) if w.get("fora") and not w.get("vicio"))
    var_ok, var_rotulo = _variante(trecho)

    partes = {
        "pilha": PILHA.get(pilha, PILHA["duvida"]),
        "duracao": _parte_duracao(dur),
        "completa": PESOS["completa"] if _completa(trecho, unid) else 0.0,
        "fluencia": PESOS["fluencia"] * (1.0 - min(1.0, por_min / VICIOS_POR_MIN_TETO)),
        "asr": asr,
        "abre_bem": PESOS["abre_bem"] if _abre_bem(mantidas, unid) else 0.0,
        "pessoa": PESOS["pessoa"] if _pessoa(trecho) else 0.0,
        "variante": PESOS["variante"] if var_ok else 0.0,
        "sem_risco": PESOS["sem_risco"] if riscos == 0 else 0.0,
    }
    if not mantidas:
        # tudo riscado: nada do que sobra vale ponto
        partes = dict((k, 0.0) for k in ORDEM)
    partes = dict((k, round(partes[k], 2)) for k in ORDEM)
    score = int(round(min(100.0, max(0.0, sum(partes.values())))))

    ctx = {"pilha": pilha, "duracao": dur, "variante": var_rotulo}
    maiores = sorted([k for k in ORDEM if partes[k] > 0],
                     key=lambda k: (-partes[k], ORDEM.index(k)))[:PARTES_NO_MOTIVO]
    motivo = ", ".join(_frase(k, partes[k], ctx) for k in maiores) or "trecho vazio"
    return {"score": score, "motivo": motivo, "partes": partes}


def impressao_textos(trechos):
    """Hash dos textos EFETIVOS (id|texto, em ordem de id): muda quando o editor
    risca/devolve palavra ou a transcrição muda. Mesmo FNV-1a dos ids."""
    linhas = sorted("%s|%s" % (t.get("id", ""), t.get("textoEfetivo") or "")
                    for t in (trechos or []) if isinstance(t, dict))
    return _ids.fnv1a32(str(len(linhas)) + "\n" + "\n".join(linhas))


def hash_texto(trecho):
    """Hash do texto efetivo de UM trecho (para saber se a nota da IA envelheceu)."""
    return _ids.fnv1a32(str((trecho or {}).get("textoEfetivo") or ""))
