# -*- coding: utf-8 -*-
"""Lista a origem (cartão de memória ou pasta) para a Preparação automática.

Devolve só arquivos de vídeo, recursivo, ignorando pastas de proxy e arquivos
ocultos/de sistema. A ordem é por nome (a mesma que o usuário vê no explorador),
para a seleção por intervalo (Shift) do painel casar com a lista.
"""
from __future__ import annotations

import os
from datetime import datetime, timezone

from brain.formatos import EXTENSOES_VIDEO

# Cobertura obrigatória da spec §4: câmeras de mercado (.mov/.mp4/AVCHD/MXF...)
# + RAW de cinema (entra no backup/importação; proxy só via contingência AME).
EXTENSOES_SO_CONTINGENCIA = {".braw", ".r3d", ".ari"}

# wp9: TODAS as grafias de pasta de proxy são pasta técnica (Proxies, Proxy,
# _proxies, _proxy — case-insensitive); antes `_proxies` virava material.
_PASTAS_IGNORADAS = {"proxies", "proxy", "_proxies", "_proxy",
                     "_decupar", "system volume information", "$recycle.bin"}


def eh_video(nome: str) -> bool:
    return os.path.splitext(nome)[1].lower() in EXTENSOES_VIDEO


def so_contingencia(nome: str) -> bool:
    """Formato que o backup cobre mas o motor ffmpeg não transcodifica."""
    return os.path.splitext(nome)[1].lower() in EXTENSOES_SO_CONTINGENCIA


def listar_origem(pasta: str) -> list[dict]:
    """Varre a pasta recursivamente e devolve os vídeos como
    [{nome, caminho, bytes, mtime}] (mtime ISO-8601 UTC), ordenados por caminho.
    Nunca modifica nada na origem.
    """
    achados: list[dict] = []
    for raiz, dirs, arquivos in os.walk(pasta):
        dirs[:] = [d for d in dirs if d.lower() not in _PASTAS_IGNORADAS and not d.startswith(".")]
        for nome in arquivos:
            # Um cartão pode ser entregue já com nomes *_Proxy.mp4. O nome não
            # transforma a mídia escolhida em resíduo; só pastas técnicas nossas
            # (Proxies/_decupar) ficam de fora.
            if nome.startswith(".") or not eh_video(nome):
                continue
            caminho = os.path.join(raiz, nome)
            try:
                st = os.stat(caminho)
            except OSError:
                continue
            achados.append({
                "nome": nome,
                "caminho": caminho,
                "bytes": int(st.st_size),
                "mtime": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc)
                                 .isoformat(timespec="seconds"),
            })
    achados.sort(key=lambda a: a["caminho"].lower())
    return achados
