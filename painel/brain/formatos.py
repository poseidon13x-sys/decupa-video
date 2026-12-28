# -*- coding: utf-8 -*-
"""Formatos de vídeo: descobre a extensão REAL de um original no disco.

Por que existe: a decupagem em si é agnóstica — ela guarda o caminho que o
Premiere entrega, no dicionário `originais`. Mas os pontos que RECONSTROEM o
caminho (manifesto legado, sem esse dicionário) chutavam ".MOV" fixo. Material
.MP4 — e qualquer câmera que não grave QuickTime — entrava offline no Premiere.

Aqui a extensão é PROCURADA no disco em vez de chutada. Sem nada no disco a
resposta continua sendo ".MOV", pra manifesto legado não mudar de comportamento.

O dicionário `originais` segue sendo a fonte primária: isto é só o fallback.
"""
import os

# Ordem = desempate quando o mesmo nome existe em mais de uma extensão (ex.: um
# proxy .mp4 ao lado do original .mov). Câmera de casamento/evento primeiro.
EXTENSOES_VIDEO = (
    ".mov", ".mp4", ".mxf", ".avi",
    ".mts", ".m2ts", ".m2t", ".ts",          # AVCHD/HDV (Sony, Panasonic, Canon)
    ".mkv", ".m4v", ".webm", ".wmv", ".asf", ".3gp", ".insv",
    ".m2v", ".mpg", ".mpeg", ".mpe",         # MPEG antigo
    ".vob", ".mod", ".tod", ".dv",           # DVD/camcorder/fita — acervo velho
    ".r3d", ".braw", ".ari",                 # RAW de cinema (RED, Blackmagic, ARRI)
    ".flv", ".f4v",                          # material web legado
)

EXT_LEGADO = ".MOV"      # resposta quando o disco não responde (comportamento antigo)

_CACHE = {}


def limpar_cache():
    """Zera o índice de pastas. Os consumidores são CLIs curtos (1 execução =
    1 montagem), então o cache não envelhece na prática — isto é pros testes."""
    _CACHE.clear()


def _indice(pasta):
    """{nome minúsculo: nome REAL} da pasta. Uma varredura por pasta em vez de um
    os.path.exists por extensão × take, e resolve caixa de graça: no Mac o
    filesystem é sensível a caixa e `.mov` não acha um arquivo `.MOV`."""
    chave = os.path.normcase(os.path.abspath(pasta))
    if chave in _CACHE:
        return _CACHE[chave]
    idx = {}
    try:
        for nome in os.listdir(pasta):
            idx.setdefault(nome.lower(), nome)
    except OSError:            # pasta sumida/sem permissão/drive desconectado
        pass
    _CACHE[chave] = idx
    return idx


def nome_original(pasta, src, extensoes=None):
    """`src` (nome sem extensão) -> nome REAL do arquivo dentro de `pasta`.

    Devolve o nome como está gravado no disco, preservando a caixa. Sem nada
    encontrado (ou sem pasta), cai em `src + '.MOV'` — o comportamento legado."""
    src = str(src or "")
    if not pasta or not src:
        return src + EXT_LEGADO
    idx = _indice(pasta)
    for ext in (extensoes or EXTENSOES_VIDEO):
        real = idx.get((src + ext).lower())
        if real:
            return real
    return src + EXT_LEGADO
