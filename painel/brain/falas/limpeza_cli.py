# -*- coding: utf-8 -*-
"""Troca o perfil de limpeza de uma transcrição de fala SEM retranscrever.

Reaplica `limpeza.aplicar_no_manifesto` (vícios/marcadores por palavra) no
manifesto de fala de uma entrada do livro e regrava. Texto, in/out, ordem,
tempos e pilhas não mudam → os ids dos trechos (`ids.ids_dos_takes`) e a
impressão do manifesto (`livro.impressao_do_manifesto`) continuam iguais e as
decisões do editor no livro seguem valendo.

Uso (código 0 sempre; `PROGRESS k/n etapa` e `RESUMO {...}` na última linha):
  py -3.12 brain/falas/limpeza_cli.py --pasta P (--entrada E | --lote L | --acervo N)
      [--perfil limpo|natural|verbatim] [--jev on|off] [--pilhas]
      [--regionalismos cortar|manter]

- `--pasta` = pasta de trabalho do projeto (a do `falas/livro.json`).
- `--entrada` = id de entrada do livro («lote:…», «acervo:…», «transcricao:…»)
  OU o caminho de um manifesto de fala (lote/transcrição ou acervo com
  `anotacoes.fala`).
- `--lote L` / `--acervo N` = atalhos para «lote:L» / «acervo:N» no livro (o
  acervo também é achado pela memória do projeto, `vibe_projeto.json`).
- Sem `--perfil` (e sem `--regionalismos`), vale `falas/config.json`
  (`brain/falas/config.py`), depois o padrão «natural».
- `--jev on` pergunta ao Jev (`brain.ia.jev.em_lotes`, pergunta `noul` em
  inglês, state = só a unidade com o trecho entre [[ ]]) SÓ nas detecções
  ambíguas (tipo que o perfil corta e 0,5 ≤ conf < limiar); custo em
  custos.jsonl como `falas_limpeza`, decisão em `analise_fala/decisoes_motor.jsonl`
  ao lado do manifesto. `off` (padrão) não chama nada pago.
- `--pilhas` recalcula as pilhas pelo motor de variantes (`brain.falas.variantes
  .recalcular_pilhas(man, opcoes)`) quando ele existir; senão avisa e mantém.

Antes de regravar copia o manifesto para `<arquivo>.bak-limpeza-<data-hora>`.
Acervo é regravado por `acervo_selecao.publicar_fala` (atômico). Nada muda →
nada é gravado (sem backup).

RESUMO: {estado, perfil, takes, vicios{antes, depois}, marcadores, backup,
manifesto, tipo, travados, por_tipo, avisos}.
"""
from __future__ import annotations

import argparse
import datetime
import json
import os
import shutil
import sys

if __package__ in (None, ""):
    _RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    if _RAIZ not in sys.path:
        sys.path.insert(0, _RAIZ)

from brain import acervo_selecao as ACERVO_SELECAO  # noqa: E402
from brain import acervos  # noqa: E402
from brain.falas import config as CONFIG  # noqa: E402
from brain.falas import limpeza  # noqa: E402
from brain.falas import livro as LIVRO  # noqa: E402

MANIFEST_LOTE = "DECUPADO_FALA_manifest.json"


class ErroLimpeza(Exception):
    pass


def _p(k, n, etapa):
    print("PROGRESS %d/%d %s" % (k, n, etapa), flush=True)


def _ler_doc(p):
    try:
        with open(p, encoding="utf-8") as fh:
            doc = json.load(fh)
    except (OSError, ValueError) as exc:
        raise ErroLimpeza("não consegui ler o manifesto de fala (%s)" % exc)
    if not isinstance(doc, dict):
        raise ErroLimpeza("o manifesto de fala não tem formato válido")
    return doc


def _manifesto_da_entrada(pasta, eid):
    ent = (LIVRO.ler(pasta).get("entradas") or {}).get(eid)
    if not ent:
        return ""
    return LIVRO._absoluto(pasta, ent.get("manifesto")) or ""


def resolver_alvo(pasta, entrada=None, lote=None, acervo=None):
    """→ caminho do arquivo a regravar. Lança ErroLimpeza se não achar."""
    if entrada:
        if os.path.isfile(entrada):
            return os.path.abspath(entrada)
        p = _manifesto_da_entrada(pasta, str(entrada).strip())
        if p and os.path.isfile(p):
            return p
        raise ErroLimpeza("entrada não encontrada no livro: %s" % entrada)
    if lote:
        p = _manifesto_da_entrada(pasta, "lote:" + str(lote).strip())
        if p and os.path.isfile(p):
            return p
        cand = os.path.join(str(lote), MANIFEST_LOTE)
        if os.path.isfile(cand):
            return os.path.abspath(cand)
        raise ErroLimpeza("lote não encontrado no livro: %s" % lote)
    if acervo:
        nome = str(acervo).strip()
        p = _manifesto_da_entrada(pasta, "acervo:" + nome)
        if p and os.path.isfile(p):
            return p
        try:
            _mp, mem, _bak = acervos._ler_mem(pasta)
        except Exception:
            mem = {}
        valor = ((mem or {}).get("acervos") or {}).get(nome)
        p = LIVRO._absoluto(pasta, valor) if valor else ""
        if p and os.path.isfile(p):
            return p
        raise ErroLimpeza("acervo não encontrado: %s" % nome)
    raise ErroLimpeza("diga qual transcrição limpar: --entrada, --lote ou --acervo")


FERRAMENTA_JEV = "falas_limpeza"
# Jev: instruções em INGLÊS; o state leva SÓ a unidade, com o trecho entre [[ ]]
PERGUNTA_JEV = (
    "The state is one utterance from a Brazilian Portuguese video interview transcript. "
    "The span between [[ and ]] was flagged as a possible %s. Answer YES only if deleting "
    "exactly that span keeps the utterance grammatical and with the same meaning, removing "
    "only a filler, stutter, false start, self-repair, retake cue or verbal crutch. Answer NO "
    "if the span carries content (a verb, noun, name, number or the answer itself).")
CRITERIO_JEV = "YES = safe to cut the span; NO = keep it"
_TIPO_EN = {"hesitacao": "filled pause or hesitation", "repeticao": "stutter or repetition",
            "fragmento": "cut-off word fragment", "reinicio": "false start",
            "reparo": "self-repair (the corrected part)", "pista": "retake cue",
            "marcador": "discourse marker or verbal crutch", "regionalismo": "regional interjection",
            "outra_voz": "interviewer's voice", "alongamento": "lengthened hesitation"}


def state_jev(pedido):
    """Unidade com o trecho marcado: «eu acho que [[é]] a gente foi»."""
    palavras = str(pedido.get("unidade") or "").split(" ")
    i = int(pedido.get("indice_na_unidade") or 0)
    n = max(1, len(str(pedido.get("trecho") or "").split()))
    if 0 <= i < len(palavras):
        j = min(len(palavras), i + n) - 1
        palavras[i] = "[[" + palavras[i]
        palavras[j] = palavras[j] + "]]"
    return " ".join(palavras)


def _juiz_por_lotes(JEV, log):
    try:
        from brain.util.custos import registrar
    except Exception:
        registrar = None

    def juiz(pedidos):
        itens = [{"id": str(p["id"]), "state": state_jev(p), "tipo": p.get("tipo")} for p in pedidos]

        def perguntas(item):
            return {"cortar": JEV.noul(PERGUNTA_JEV % _TIPO_EN.get(item.get("tipo"), "disfluency"),
                                       CRITERIO_JEV)}

        res = JEV.em_lotes(itens, perguntas, registrar=registrar, ferramenta=FERRAMENTA_JEV,
                           detalhe="limpeza de vícios", log=log, etapa="limpeza")
        out = []
        for p in pedidos:
            r = (((res or {}).get("itens") or {}).get(str(p["id"])) or {}).get("respostas") or {}
            v = r.get("cortar")
            out.append(v.get("valor") if isinstance(v, dict) else None)
        return out

    return juiz


def _jev_do_projeto(avisos, log=None):
    try:
        from brain.ia import jev as JEV  # cliente do Jev (F1)
    except Exception as exc:
        avisos.append("jev indisponível (%s); segui sem juiz" % type(exc).__name__)
        return None
    fn = getattr(JEV, "juiz_vicios", None)
    if callable(fn):
        return fn
    if callable(getattr(JEV, "em_lotes", None)) and callable(getattr(JEV, "noul", None)):
        return _juiz_por_lotes(JEV, log)
    avisos.append("jev indisponível: brain.ia.jev sem em_lotes/noul; segui sem juiz")
    return None


def _recalcular_pilhas(man, opcoes, avisos):
    try:
        from brain.falas import variantes as VAR  # F4, pode ainda não existir
    except Exception:
        avisos.append("pilhas mantidas: o motor de variantes (brain/falas/variantes.py) ainda não existe")
        return man
    fn = getattr(VAR, "recalcular_pilhas", None)
    if not callable(fn):
        avisos.append("pilhas mantidas: brain.falas.variantes não tem recalcular_pilhas")
        return man
    return fn(man, opcoes)


def _gravar_lote(caminho, doc):
    tmp = caminho + ".tmp.%d" % os.getpid()
    try:
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(doc, fh, ensure_ascii=False, indent=1)
        os.replace(tmp, caminho)
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


def limpar(pasta, entrada=None, lote=None, acervo=None, perfil=None, jev="off",
           pilhas=False, regionalismos=None):
    """Núcleo do CLI (testável sem subprocesso). Devolve o RESUMO."""
    caminho = resolver_alvo(pasta, entrada, lote, acervo)
    cfg = CONFIG.resolver(pasta, {"perfil": perfil})
    perfil = cfg["perfil"]
    avisos = []
    doc = _ler_doc(caminho)
    anot = doc.get("anotacoes")
    eh_acervo = isinstance(anot, dict) and isinstance(anot.get("fala"), dict)
    man = anot["fala"] if eh_acervo else doc
    if not isinstance(man.get("takes"), list):
        raise ErroLimpeza("o manifesto não tem takes de fala")
    cortar_reg = cfg.get("cortar_regionalismos")
    if regionalismos:
        cortar_reg = regionalismos == "cortar"
    n = len(man["takes"])
    passo = max(1, n // 20)

    def progresso(k, total):
        if k == total or k % passo == 0:
            _p(k, total, "limpando vícios (%s)" % perfil)

    opcoes = {"cortar_regionalismos": bool(cortar_reg),
              "ha_entrevistador": cfg.get("ha_entrevistador"),
              "progresso": progresso}
    if str(jev or "off") == "on":
        juiz = _jev_do_projeto(avisos, log=os.path.dirname(caminho))
        if juiz is not None:
            opcoes["jev"] = juiz
    _p(0, max(1, n), "limpando vícios (%s)" % perfil)
    novo, rel = limpeza.aplicar_no_manifesto(man, perfil, opcoes)
    if pilhas:
        _p(0, 1, "recalculando pilhas")
        novo = _recalcular_pilhas(novo, opcoes, avisos)
        _p(1, 1, "pilhas ok")
    backup = None
    if json.dumps(novo, sort_keys=True, ensure_ascii=False) != json.dumps(man, sort_keys=True, ensure_ascii=False):
        base = caminho + ".bak-limpeza-" + datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        backup, k = base, 1
        while os.path.exists(backup):  # duas trocas no mesmo segundo: nunca sobrescrever backup
            k += 1
            backup = "%s-%d" % (base, k)
        shutil.copyfile(caminho, backup)
        if eh_acervo:
            ACERVO_SELECAO.publicar_fala(caminho, novo)
        else:
            _gravar_lote(caminho, novo)
    _p(1, 1, "limpeza ok")
    for a in rel["avisos"]:
        if a not in avisos:
            avisos.append(a)
    return {"estado": "ok", "perfil": rel["perfil"], "takes": rel["takes"],
            "vicios": rel["vicios"], "marcadores": rel["marcadores"], "backup": backup,
            "manifesto": caminho, "tipo": "acervo" if eh_acervo else "lote",
            "travados": rel["travados"], "por_tipo": rel["por_tipo"],
            "regionalismos": novo.get("limpeza", {}).get("regionalismos"), "avisos": avisos}


def main(argv=None):
    try:  # o RESUMO leva acento; o console do Windows não é UTF-8 por padrão
        sys.stdout.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass
    ap = argparse.ArgumentParser(prog="brain.falas.limpeza_cli")
    ap.add_argument("--pasta", required=True)
    alvo = ap.add_mutually_exclusive_group(required=True)
    alvo.add_argument("--entrada")
    alvo.add_argument("--lote")
    alvo.add_argument("--acervo")
    ap.add_argument("--perfil", choices=CONFIG.PERFIS, default=None)
    ap.add_argument("--jev", choices=("on", "off"), default="off")
    ap.add_argument("--pilhas", action="store_true")
    ap.add_argument("--regionalismos", choices=("cortar", "manter"), default=None)
    try:
        a = ap.parse_args(argv)
        resumo = limpar(a.pasta, entrada=a.entrada, lote=a.lote, acervo=a.acervo, perfil=a.perfil,
                        jev=a.jev, pilhas=a.pilhas, regionalismos=a.regionalismos)
    except SystemExit as exc:
        resumo = {"estado": "erro", "erro": "argumentos inválidos (%s)" % exc}
    except ErroLimpeza as exc:
        resumo = {"estado": "erro", "erro": str(exc)}
    except Exception as exc:  # o painel decide o que mostrar
        resumo = {"estado": "erro", "erro": "%s: %s" % (type(exc).__name__, exc)}
    print("RESUMO " + json.dumps(resumo, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
