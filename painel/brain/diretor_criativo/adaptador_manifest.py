# -*- coding: utf-8 -*-
"""M3 — Adaptador do manifest do decupado -> lista de gramatica.Take.

Contrato REAL observado (DECUPADO_*_manifest.json):
  {
    "sequencia": {"fps": 29.97, "w": ..., "h": ...},
    "originais_dir": "...",
    "resolucoes": {"<path>.MOV": [w, h], ...},
    "takes": [{"src","in","out","score","pilha","grupo","local","sujeito"}, ...],
    "lixo": [...]
  }

TOLERANTE a campos ausentes (o manifest de hoje NÃO traz fps_origem, mag_media,
peak_frac, tema, gente). Regras de derivação conservadoras:
  - id           = f"{src}#{i}"  (único, estável na ordem do manifest)
  - dur_s        = out - in       (janela disponível)
  - janela_in_s  = in             (tempo de ARQUIVO — regra da casa)
  - nota_juiz    = score normalizado 0..1 (min-max entre os takes do manifest)
  - fps_origem   = None  (desconhecido -> slow-mo fail-closed, salvo opt-in)
  - mag_media    = None  (não medido aqui)
  - peak_frac    = None  (sem curva medida -> fatiar usa o meio da janela)
  - tema         = local (proxy de categoria visual)
  - gente        = heurística leve no 'sujeito' (pessoa/gente/rosto/... -> True)

Nunca levanta por campo faltando; um take sem in/out válidos é descartado (com aviso
no retorno em `descartados`).
"""
from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from . import emenda
from .gramatica import Take

# pistas de "tem gente" no campo livre 'sujeito' (heurística conservadora)
_PISTAS_GENTE = ("pessoa", "pessoas", "gente", "rosto", "rostos", "público",
                 "publico", "plateia", "convidad", "noiv", "dançando", "dancando",
                 "casal", "homem", "mulher", "criança", "crianca", "galera", "multidão",
                 "multidao", "dj", "cantor", "cantora", "banda", "palestrante")


def _f(v: Any) -> float | None:
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _infere_gente(sujeito: Any) -> bool | None:
    if not isinstance(sujeito, str) or not sujeito.strip():
        return None
    s = sujeito.lower()
    return any(p in s for p in _PISTAS_GENTE) or None


# chaves de timestamp de GRAVAÇÃO aceitas no take, em ordem de confiança + origem carimbada
# (usado só pelo MODO CRONOLÓGICO). Tolerante: campo ausente -> (None, None).
_TS_CHAVES = (("timestamp_gravacao", "media_created"), ("creation_time", "media_created"),
              ("rec_time", "rtc"), ("rtc", "rtc"), ("gravado_em", "media_created"))


def _ts_gravacao(t: dict[str, Any]) -> tuple[float | None, str | None]:
    """Extrai (timestamp_epoch_s, origem) de um take do manifest se algum campo de
    hora de gravação existir. Aceita número (epoch/relativo) ou string ISO-8601
    (ffprobe `creation_time`). Nunca levanta: campo ruim -> (None, None)."""
    for chave, origem in _TS_CHAVES:
        if chave not in t or t[chave] is None:
            continue
        v = t[chave]
        num = _f(v)
        if num is not None:
            return num, origem
        if isinstance(v, str) and v.strip():
            s = v.strip().replace("Z", "+00:00")
            try:
                return datetime.fromisoformat(s).timestamp(), origem
            except ValueError:
                continue
    return None, None


def _normalizar_notas(scores: list[float | None]) -> list[float | None]:
    validos = [s for s in scores if s is not None]
    if not validos:
        return scores
    lo, hi = min(validos), max(validos)
    span = hi - lo
    out: list[float | None] = []
    for s in scores:
        if s is None:
            out.append(None)
        elif span <= 1e-9:
            out.append(0.5)
        else:
            out.append(round((s - lo) / span, 4))
    return out


def _resolucao_de(src: Any, resolucoes: dict[str, Any]) -> tuple[float | None, float | None]:
    """Resolve a resolução mesmo quando a chave traz path/extensão e ``src`` não."""
    if not src or not isinstance(resolucoes, dict):
        return None, None
    alvo = str(src).replace("\\", "/").lower()
    alvo_base = alvo.rsplit("/", 1)[-1]
    alvo_stem = alvo_base.rsplit(".", 1)[0]
    for chave, valor in resolucoes.items():
        k = str(chave).replace("\\", "/").lower()
        base = k.rsplit("/", 1)[-1]
        stem = base.rsplit(".", 1)[0]
        if k not in (alvo, alvo_base, alvo_stem) and base not in (alvo_base, alvo_stem) \
                and stem != alvo_stem:
            continue
        if isinstance(valor, dict):
            w, h = _f(valor.get("w") or valor.get("width")), _f(valor.get("h") or valor.get("height"))
        elif isinstance(valor, (list, tuple)) and len(valor) >= 2:
            w, h = _f(valor[0]), _f(valor[1])
        else:
            continue
        if w and h and w > 0 and h > 0:
            return w, h
    return None, None


def _primeiro(take: dict[str, Any], *chaves: str) -> Any:
    for chave in chaves:
        if take.get(chave) is not None:
            return take[chave]
    return None


def takes_do_manifest(manifest: dict[str, Any]) -> tuple[list[Take], dict[str, Any]]:
    """Converte um manifest carregado (dict) em (takes, info). `info` traz contagens e
    descartados pra transparência. Tolera qualquer campo ausente."""
    seq = manifest.get("sequencia") or {}
    fps_seq = _f(seq.get("fps"))          # fps da SEQUÊNCIA (não é fps de captação!)
    resolucoes = manifest.get("resolucoes") or {}
    brutos = manifest.get("takes") or []
    if not isinstance(brutos, list):
        return [], {"erro": "campo 'takes' ausente ou não-lista", "n": 0}

    scores = [_f(t.get("score")) if isinstance(t, dict) else None for t in brutos]
    notas = _normalizar_notas(scores)

    takes: list[Take] = []
    descartados: list[dict[str, Any]] = []
    for i, t in enumerate(brutos):
        if not isinstance(t, dict):
            descartados.append({"idx": i, "motivo": "take não é objeto"})
            continue
        ini = _f(t.get("in"))
        fim = _f(t.get("out"))
        if ini is None or fim is None or fim - ini <= 1e-3:
            descartados.append({"idx": i, "src": t.get("src"),
                                "motivo": "in/out inválidos ou janela vazia"})
            continue
        src = t.get("src")
        src_w, src_h = _resolucao_de(src, resolucoes)
        ts, ts_org = _ts_gravacao(t)               # hora de gravação (só p/ cronológico)
        takes.append(Take(
            id=f"{src}#{i}" if src is not None else f"take#{i}",
            dur_s=round(fim - ini, 4),
            fps_origem=_f(t.get("fps_origem")),    # ausente -> fail-closed no slow-mo
            mag_media=_f(t.get("mag_media")),      # se um dia o manifest trouxer, usa
            peak_frac=_f(t.get("peak_frac")),
            nota_juiz=notas[i],
            tema=t.get("local") or t.get("tema"),
            gente=(t.get("gente") if isinstance(t.get("gente"), bool)
                    else _infere_gente(t.get("sujeito"))),
            janela_in_s=round(ini, 4),
            src=src,
            timestamp_gravacao=ts,
            ts_origem=ts_org,
            src_w=src_w,
            src_h=src_h,
            direcao=_primeiro(t, "direcao", "direction"),
            movimento=_primeiro(t, "movimento", "mov", "camera"),
            mov_intensidade=_primeiro(t, "mov_intensidade", "movint"),
            enq=_primeiro(t, "enq", "enquadramento", "framing"),
            conteudo=_primeiro(t, "conteudo", "tema"),
            subtipo=t.get("subtipo"),
            ocupacao=t.get("ocupacao"),
            pos_sujeito=emenda.normalizar_pos_sujeito(t.get("pos_sujeito")),
            extra={"pilha": t.get("pilha"), "grupo": t.get("grupo"),
                   "sujeito": t.get("sujeito"), "subtipo": t.get("subtipo"),
                   "score_bruto": scores[i],
                   "fps_sequencia": fps_seq},
        ))

    n_com_ts = sum(1 for t in takes if t.timestamp_gravacao is not None)
    info = {
        "n_takes": len(takes),
        "n_descartados": len(descartados),
        "descartados": descartados[:20],
        "fps_sequencia": fps_seq,
        "aviso_slowmo": ("manifest não traz fps de captação por take -> slow-mo "
                         "fica bloqueado a menos que o editor ligue Optical Flow"),
        "campos_ausentes_comuns": [c for c in ("fps_origem", "mag_media", "peak_frac")
                                   if all(c not in b for b in brutos if isinstance(b, dict))],
        "n_com_timestamp_gravacao": n_com_ts,
        "aviso_cronologico": (None if n_com_ts == len(takes) and takes else
                              ("nem todo take tem hora de gravação -> o modo cronológico "
                               "degrada por ordem de nome de arquivo (nunca inventa ordem)")),
    }
    return takes, info


def carregar(caminho: str) -> tuple[list[Take], dict[str, Any]]:
    """Lê o JSON do manifest e adapta. Erro de arquivo/JSON vira info, não exceção."""
    try:
        with open(caminho, encoding="utf-8") as fh:
            manifest = json.load(fh)
    except (OSError, json.JSONDecodeError) as e:
        return [], {"erro": f"falha lendo manifest: {e}", "n_takes": 0}
    return takes_do_manifest(manifest)
