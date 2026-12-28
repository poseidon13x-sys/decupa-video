# -*- coding: utf-8 -*-
"""Identidade estável do trecho de fala — espelho de `fala.js`.

`trechoId = <fonteId>.<fnv1a32(texto normalizado)>.<ordinal>`: conteúdo, não
posição. Re-transcrever com o mesmo texto devolve o mesmo id; os dois lados
(JS e Python) são conferidos contra `brain/tests/casos_id_trecho_fala.json`.
"""
import re
import unicodedata

from brain.acervo_selecao import normalizar_fonte

_OFFSET = 2166136261
_MASCARA = 0xFFFFFFFF
_NAO_ALFANUM = re.compile(r"[^a-z0-9]+")


def fnv1a32(texto):
    """FNV-1a de 32 bits sobre as unidades UTF-16 da string — a MESMA conta de
    `fala.js` (`charCodeAt` + shifts). Devolve hex sem zeros à esquerda, como
    `(h >>> 0).toString(16)`."""
    dados = str(texto if texto is not None else "").encode("utf-16-le")
    h = _OFFSET
    for i in range(0, len(dados), 2):
        cu = dados[i] | (dados[i + 1] << 8)
        h ^= cu
        h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) & _MASCARA
    return format(h, "x")


def normalizar_texto(texto):
    """Minúsculas, sem acento (NFD), só [a-z0-9] e espaços simples."""
    s = str(texto if texto is not None else "").lower()
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if not (0x300 <= ord(c) <= 0x36F))
    return _NAO_ALFANUM.sub(" ", s).strip()


def fonte_id(original):
    """Identidade da mídia: barras normais + casefold (portátil Win/Mac)."""
    return fnv1a32(normalizar_fonte(original))


def hash_texto(texto):
    return fnv1a32(normalizar_texto(texto))


def id_do_trecho(fonte, texto, ordinal=0):
    return "%s.%s.%d" % (str(fonte or ""), hash_texto(texto), int(ordinal or 0))


def fonte_do_id(trecho_id):
    """`a81f3c2e.5d3e9a10.0` -> `a81f3c2e`."""
    return str(trecho_id or "").split(".", 1)[0]


def ids_dos_takes(takes, fonte_por_src):
    """Lista de ids na ORDEM dos takes: mesmo texto na mesma fonte ganha ordinal
    `.0/.1/...` pela ordem de `in`."""
    ordem = sorted(range(len(takes)),
                   key=lambda i: (float((takes[i] or {}).get("in") or 0), i))
    vistos = {}
    ids = [""] * len(takes)
    for i in ordem:
        t = takes[i] or {}
        fonte = fonte_por_src.get(str(t.get("src") or ""), "")
        base = fonte + "." + hash_texto(t.get("texto") or "")
        n = vistos.get(base, 0)
        vistos[base] = n + 1
        ids[i] = "%s.%d" % (base, n)
    return ids
