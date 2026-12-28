# -*- coding: utf-8 -*-
"""Cópia verificada do backup (spec §3 etapa 1).

Material de evento é insubstituível. As regras aqui são de preservação, não de
conveniência:

- a origem NUNCA é modificada (aberta só para leitura);
- **nada é sobrescrito, nunca.** A entrega final usa `os.rename`, que no Windows
  FALHA se o destino existir — a garantia é do sistema operacional, não de um
  `if` nosso. Se já houver arquivo diferente com aquele nome (dois cartões com
  numeração repetida, por exemplo), o novo entra com nome livre e o conflito
  aparece no relatório;
- escreve em `<destino>.part` calculando blake2b em stream, depois RELÊ o que
  foi gravado e compara os hashes — só então promove ao nome final;
- destino já existente com o mesmo conteúdo (tamanho + hash) → pulado, e a
  retomada de uma corrente interrompida não recopia nada;
- `.part` órfão de execução anterior é descartado.
"""
from __future__ import annotations

import hashlib
import os

_BLOCO = 8 * 1024 * 1024  # 8 MB: grande o bastante pra HD externo não engasgar
_MAX_ALTERNATIVOS = 999


def _hash_arquivo(caminho: str, progresso=None) -> str:
    h = hashlib.blake2b(digest_size=16)
    total = os.path.getsize(caminho) if progresso else 0
    lidos = 0
    if progresso:
        progresso(0, total)
    with open(caminho, "rb") as f:
        while True:
            pedaco = f.read(_BLOCO)
            if not pedaco:
                break
            h.update(pedaco)
            lidos += len(pedaco)
            if progresso:
                progresso(lidos, total)
    return h.hexdigest()


def nome_livre(destino: str) -> str:
    """Primeiro nome ainda não ocupado: `P1054416.MOV` → `P1054416__2.MOV`.
    Usado quando o nome já existe com CONTEÚDO diferente — o que está lá fica."""
    if not os.path.exists(destino):
        return destino
    base, ext = os.path.splitext(destino)
    for n in range(2, _MAX_ALTERNATIVOS + 1):
        cand = "{}__{}{}".format(base, n, ext)
        if not os.path.exists(cand):
            return cand
    raise OSError("nomes alternativos esgotados para " + destino)


def copiar_verificado(origem: str, destino: str, progresso=None) -> dict:
    """Copia origem→destino com verificação por releitura.

    Devolve {"status": "ok"|"ja_existia"|"falha", "bytes": n, "hash": str, "motivo": str}.
    `progresso(bytes_copiados, bytes_total)` é chamado por bloco quando fornecido.
    Se esse callback expuser `progresso.verificacao`, ele também recebe os bytes
    relidos na conferência física do arquivo gravado.
    """
    try:
        total = os.path.getsize(origem)
    except OSError as e:
        return {"status": "falha", "bytes": 0, "hash": "", "motivo": f"origem inacessível: {e}"}

    os.makedirs(os.path.dirname(destino) or ".", exist_ok=True)
    part = destino + ".part"
    conflito = ""

    # Destino ocupado: ou é o MESMO arquivo (retomada — pula), ou é OUTRO
    # arquivo com o mesmo nome — e nesse caso o que já está lá é intocável.
    if os.path.exists(destino):
        mesmo = False
        try:
            if os.path.getsize(destino) == total:
                h_dest = _hash_arquivo(destino)
                if h_dest == _hash_arquivo(origem):
                    return {"status": "ja_existia", "bytes": total, "hash": h_dest,
                            "destino": destino, "motivo": "", "conflito": ""}
                mesmo = False
        except OSError:
            mesmo = False   # ilegível: trata como ocupado, NUNCA como descartável
        if not mesmo:
            ocupado = destino
            destino = nome_livre(destino)
            part = destino + ".part"
            conflito = ("já existia um arquivo diferente com este nome ({}); "
                        "o material novo entrou como {} e nada foi substituído"
                        ).format(os.path.basename(ocupado), os.path.basename(destino))

    try:
        if os.path.exists(part):
            os.remove(part)
    except OSError:
        pass

    h_origem = hashlib.blake2b(digest_size=16)
    copiados = 0
    try:
        with open(origem, "rb") as fo, open(part, "wb") as fd:
            while True:
                pedaco = fo.read(_BLOCO)
                if not pedaco:
                    break
                h_origem.update(pedaco)
                fd.write(pedaco)
                copiados += len(pedaco)
                if progresso:
                    progresso(copiados, total)
    except OSError as e:
        try:
            if os.path.exists(part):
                os.remove(part)
        except OSError:
            pass
        return {"status": "falha", "bytes": copiados, "hash": "", "destino": destino,
                "conflito": conflito, "motivo": f"cópia interrompida: {e}"}

    # verificação: RELER o que foi gravado (pega disco/cabo ruim, não só a RAM)
    try:
        progresso_verificacao = getattr(progresso, "verificacao", None)
        h_destino = (_hash_arquivo(part, progresso_verificacao)
                     if progresso_verificacao else _hash_arquivo(part))
    except OSError as e:
        return {"status": "falha", "bytes": copiados, "hash": "", "destino": destino,
                "conflito": conflito, "motivo": f"releitura falhou: {e}"}

    if h_destino != h_origem.hexdigest():
        try:
            os.remove(part)
        except OSError:
            pass
        return {"status": "falha", "bytes": copiados, "hash": "", "destino": destino,
                "conflito": conflito,
                "motivo": "verificação divergente (o arquivo gravado não confere com a origem)"}

    # Promoção final. os.rename (NÃO os.replace) porque no Windows ele FALHA se
    # o destino existir: a garantia de "nada é sobrescrito" passa a ser do
    # sistema operacional. Se alguém ocupou o nome enquanto copiávamos, o
    # arquivo entra com nome livre — o que já estava lá permanece intacto.
    for _ in range(3):
        try:
            os.rename(part, destino)
            return {"status": "conflito" if conflito else "ok", "bytes": total,
                    "hash": h_destino, "destino": destino, "conflito": conflito,
                    "motivo": conflito}
        except FileExistsError:
            novo = nome_livre(destino)
            conflito = ("o nome {} foi ocupado durante a cópia; o material entrou "
                        "como {} e nada foi substituído"
                        ).format(os.path.basename(destino), os.path.basename(novo))
            destino = novo
        except OSError as e:
            return {"status": "falha", "bytes": copiados, "hash": "", "destino": destino,
                    "conflito": conflito, "motivo": f"rename final falhou: {e}"}
    return {"status": "falha", "bytes": copiados, "hash": "", "destino": destino,
            "conflito": conflito, "motivo": "não consegui um nome livre para entregar o arquivo"}
