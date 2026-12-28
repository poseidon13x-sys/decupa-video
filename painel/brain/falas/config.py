# -*- coding: utf-8 -*-
"""Configuração da fala do projeto — `<pastaTrabalho>/falas/config.json`.

O painel grava (aba FALAS › ajustes), o motor lê. Formato:

    {"schema": 1, "perfil": "limpo|natural|verbatim",
     "asr": "auto|eleven|whisperx", "nuvemConsentida": bool,
     "jev": "auto|on|off", "keyterms": [str],
     "cortar_regionalismos": bool, "ha_entrevistador": "auto"|true|false,
     "modelos": {"grosso": id, "forte": id, "juiz": id}}

Chaves desconhecidas são preservadas (o painel pode guardar mais coisa);
`cortarRegionalismos`/`haEntrevistador` (camelCase) são aceitos na leitura.
Escrita = reler DENTRO da trava de `acervos.com_trava` (a mesma do livro e do
painel) → aplicar o patch → gravar atômico com `.bak`.

Ordem de precedência no motor (`resolver`): flag da linha de comando →
config.json → ambiente (`DECUPA_FALA_NUVEM=1`, só para o consentimento de
nuvem) → padrão. `asr_efetivo`: «auto» só vira Eleven com chave E consentimento.

CLI (`RESUMO {...}` na última linha, código 0):
  py -3.12 brain/falas/config.py ler --pasta P
  py -3.12 brain/falas/config.py definir --pasta P [--perfil natural] [--asr auto]
      [--nuvem-consentida on|off] [--jev auto|on|off] [--keyterms "Empresa Exemplo,Evento Exemplo"]
      [--cortar-regionalismos on|off] [--ha-entrevistador auto|on|off]
      [--modelo-grosso ID] [--modelo-forte ID] [--modelo-juiz ID]
"""
from __future__ import annotations

import argparse
import copy
import json
import os
import sys

if __package__ in (None, ""):
    _RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    if _RAIZ not in sys.path:
        sys.path.insert(0, _RAIZ)

from brain import acervos  # noqa: E402

SCHEMA = 1
SUBPASTA = "falas"
ARQUIVO = "config.json"
PERFIS = ("limpo", "natural", "verbatim")
ASR = ("auto", "eleven", "whisperx")
JEV = ("auto", "on", "off")
ENTREVISTADOR = ("auto", True, False)
MODELOS_PADRAO = {"grosso": "openai/gpt-6-luna",
                  "forte": "anthropic/claude-opus-5.5",
                  "juiz": "typesafe/jev-1.13"}
PADRAO = {"schema": SCHEMA, "perfil": "natural", "asr": "auto", "nuvemConsentida": False,
          "jev": "auto", "keyterms": [], "cortar_regionalismos": False,
          "ha_entrevistador": "auto", "modelos": dict(MODELOS_PADRAO)}
_ALIASES = {"cortarRegionalismos": "cortar_regionalismos", "haEntrevistador": "ha_entrevistador",
            "nuvem_consentida": "nuvemConsentida"}


def caminho(pasta):
    return os.path.join(str(pasta or ""), SUBPASTA, ARQUIVO)


def _bool(v, nome):
    if isinstance(v, bool):
        return v
    s = str(v).strip().lower()
    if s in ("1", "true", "on", "sim", "yes"):
        return True
    if s in ("0", "false", "off", "nao", "não", "no"):
        return False
    raise ValueError("%s: esperado on|off, veio %r" % (nome, v))


def _entrevistador(v):
    if v is None or str(v).strip().lower() == "auto":
        return "auto"
    return _bool(v, "ha_entrevistador")


def _keyterms(v):
    if isinstance(v, str):
        v = v.split(",")
    out, vistos = [], set()
    for t in v or []:
        s = " ".join(str(t or "").split())
        if s and s.casefold() not in vistos:
            vistos.add(s.casefold())
            out.append(s)
    return out


def normalizar(cfg):
    """Aliases camelCase → nomes canônicos + validação de tipos. Lança ValueError."""
    out = {}
    for k, v in (cfg or {}).items():
        out[_ALIASES.get(k, k)] = v
    if "perfil" in out:
        p = str(out["perfil"] or "").strip().lower()
        if p not in PERFIS:
            raise ValueError("perfil inválido: %r (use %s)" % (out["perfil"], "|".join(PERFIS)))
        out["perfil"] = p
    if "asr" in out:
        a = str(out["asr"] or "").strip().lower()
        if a not in ASR:
            raise ValueError("asr inválido: %r (use %s)" % (out["asr"], "|".join(ASR)))
        out["asr"] = a
    if "jev" in out:
        j = out["jev"]
        j = "on" if j is True else ("off" if j is False else str(j or "").strip().lower())
        if j not in JEV:
            raise ValueError("jev inválido: %r (use %s)" % (out["jev"], "|".join(JEV)))
        out["jev"] = j
    if "nuvemConsentida" in out:
        out["nuvemConsentida"] = _bool(out["nuvemConsentida"], "nuvemConsentida")
    if "cortar_regionalismos" in out:
        out["cortar_regionalismos"] = _bool(out["cortar_regionalismos"], "cortar_regionalismos")
    if "ha_entrevistador" in out:
        out["ha_entrevistador"] = _entrevistador(out["ha_entrevistador"])
    if "keyterms" in out:
        out["keyterms"] = _keyterms(out["keyterms"])
    if "modelos" in out:
        if not isinstance(out["modelos"], dict):
            raise ValueError("modelos: esperado objeto {grosso, forte, juiz}")
        out["modelos"] = dict((str(k), str(v).strip()) for k, v in out["modelos"].items()
                              if v is not None and str(v).strip())
    return out


def lidos(pasta):
    """Só o que está GRAVADO no arquivo (normalizado) — base da precedência.
    Arquivo ausente/ilegível → {} (cai no .bak como o resto da casa)."""
    p = caminho(pasta)
    for cand in (p, p + ".bak"):
        try:
            with open(cand, encoding="utf-8") as fh:
                doc = json.load(fh)
        except (OSError, ValueError):
            continue
        if isinstance(doc, dict):
            try:
                return normalizar(doc)
            except ValueError:
                return {}
    return {}


def _mesclar(base, gravado):
    cfg = copy.deepcopy(base)
    for k, v in gravado.items():
        if k == "modelos":
            m = dict(MODELOS_PADRAO)
            m.update(v)
            cfg["modelos"] = m
        else:
            cfg[k] = copy.deepcopy(v)
    cfg["schema"] = SCHEMA
    return cfg


def ler(pasta):
    """Configuração completa: padrão ⊕ arquivo."""
    return _mesclar(PADRAO, lidos(pasta))


def gravar(pasta, patch):
    """Aplica `patch` (chaves canônicas ou camelCase) sob a trava e devolve a
    configuração completa. `modelos` é mesclado (não substitui os outros papéis)."""
    patch = normalizar(patch)
    p = caminho(pasta)
    os.makedirs(os.path.dirname(p), exist_ok=True)

    def _fazer():
        atual = {}
        try:
            with open(p, encoding="utf-8") as fh:
                doc = json.load(fh)
            if isinstance(doc, dict):
                atual = dict((_ALIASES.get(k, k), v) for k, v in doc.items())
        except (OSError, ValueError):
            atual = lidos(pasta)
        novo = dict(atual)
        for k, v in patch.items():
            if k == "modelos":
                m = dict(atual.get("modelos") or {})
                m.update(v)
                novo["modelos"] = m
            else:
                novo[k] = v
        novo["schema"] = SCHEMA
        if json.dumps(novo, sort_keys=True, ensure_ascii=False) != \
                json.dumps(atual, sort_keys=True, ensure_ascii=False):
            acervos._escrever(p, novo, guardar_bak=True)
        return novo

    gravado = acervos.com_trava(p, _fazer)
    return _mesclar(PADRAO, normalizar(gravado))


def resolver(pasta, flags=None, env=None):
    """Configuração efetiva: flag (valor não-None) → config.json → ambiente →
    padrão. Devolve o dict completo + `origem{chave: flag|config|env|padrao}`."""
    flags = normalizar(dict((k, v) for k, v in (flags or {}).items() if v is not None))
    env = os.environ if env is None else env
    gravado = lidos(pasta)
    cfg = _mesclar(PADRAO, gravado)
    origem = dict((k, "config" if k in gravado else "padrao") for k in PADRAO if k != "schema")
    if "nuvemConsentida" not in gravado and str(env.get("DECUPA_FALA_NUVEM") or "").strip() == "1":
        cfg["nuvemConsentida"] = True
        origem["nuvemConsentida"] = "env"
    for k, v in flags.items():
        if k == "modelos":
            cfg["modelos"].update(v)
        else:
            cfg[k] = v
        origem[k] = "flag"
    cfg["origem"] = origem
    return cfg


def asr_efetivo(cfg, tem_chave_eleven):
    """«eleven»/«whisperx» explícitos valem; «auto» só vira Eleven com chave E
    consentimento de nuvem (senão WhisperX local)."""
    asr = str((cfg or {}).get("asr") or "auto")
    if asr in ("eleven", "whisperx"):
        return asr
    return "eleven" if (tem_chave_eleven and (cfg or {}).get("nuvemConsentida")) else "whisperx"


# ------------------------------------------------------------------- CLI
def _cli_ler(a):
    return {"estado": "ok", "config": ler(a.pasta), "arquivo": caminho(a.pasta)}


def _cli_definir(a):
    patch = {}
    for campo, chave in (("perfil", "perfil"), ("asr", "asr"), ("jev", "jev"),
                         ("nuvem_consentida", "nuvemConsentida"),
                         ("cortar_regionalismos", "cortar_regionalismos"),
                         ("ha_entrevistador", "ha_entrevistador"), ("keyterms", "keyterms")):
        v = getattr(a, campo)
        if v is not None:
            patch[chave] = v
    modelos = dict((papel, getattr(a, "modelo_" + papel)) for papel in ("grosso", "forte", "juiz")
                   if getattr(a, "modelo_" + papel))
    if modelos:
        patch["modelos"] = modelos
    if not patch:
        raise SystemExit("nada para definir (use --perfil, --asr, --jev, --keyterms…)")
    return {"estado": "ok", "config": gravar(a.pasta, patch), "arquivo": caminho(a.pasta),
            "definido": sorted(patch)}


def main(argv=None):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass
    ap = argparse.ArgumentParser(prog="brain.falas.config")
    sub = ap.add_subparsers(dest="cmd")
    le = sub.add_parser("ler")
    le.add_argument("--pasta", required=True)
    le.set_defaults(fn=_cli_ler)
    de = sub.add_parser("definir")
    de.add_argument("--pasta", required=True)
    de.add_argument("--perfil", choices=PERFIS)
    de.add_argument("--asr", choices=ASR)
    de.add_argument("--jev", choices=JEV)
    de.add_argument("--nuvem-consentida", dest="nuvem_consentida", choices=("on", "off"))
    de.add_argument("--cortar-regionalismos", dest="cortar_regionalismos", choices=("on", "off"))
    de.add_argument("--ha-entrevistador", dest="ha_entrevistador", choices=("auto", "on", "off"))
    de.add_argument("--keyterms", default=None, help="lista separada por vírgula (vazia limpa)")
    for papel in ("grosso", "forte", "juiz"):
        de.add_argument("--modelo-" + papel, dest="modelo_" + papel, default=None)
    de.set_defaults(fn=_cli_definir)
    try:
        a = ap.parse_args(argv)
        if not getattr(a, "fn", None):
            raise SystemExit("subcomando: ler | definir")
        resumo = a.fn(a)
    except SystemExit as exc:
        resumo = {"estado": "erro", "erro": str(exc)}
    except Exception as exc:  # o painel decide o que mostrar
        resumo = {"estado": "erro", "erro": "%s: %s" % (type(exc).__name__, exc)}
    print("RESUMO " + json.dumps(resumo, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
