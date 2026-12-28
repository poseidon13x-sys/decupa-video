# -*- coding: utf-8 -*-
"""Auditoria do backup: a confirmação de que o cartão pode ser esvaziado.

A cópia já verifica arquivo a arquivo, mas isso é a garantia de QUEM COPIOU.
Esta camada é independente e responde outra pergunta: **o lote inteiro está
redondo?** Ela reabre o DESTINO do zero, compara tamanho e hash de cada par,
procura o que ficou de fora e devolve um veredito único. Quando a cópia já
mediu o hash (o caminho normal), é contra ele que o destino é comparado — a
origem não precisa ser lida de novo, e o segundo passe deixa de dobrar o
tempo do backup. Sem esse hash (plano antigo), relê os dois lados.

Grava `backup_manifest.json` com o hash de cada arquivo entregue. Com ele dá
para reconferir o backup meses depois — sem o cartão, sem o plugin, sem nada
além dos arquivos.

Regra de ouro: esta camada NUNCA apaga, move ou renomeia nada. Ela só lê e
relata.
"""
from __future__ import annotations

import json
import os
import shutil
from datetime import datetime, timezone

from brain.ingest.copiar import _hash_arquivo

NOME_MANIFESTO = "backup_manifest.json"


def _agora():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def conferir_par(origem: str, destino: str, hash_esperado=None,
                 progresso=None) -> dict:
    """Compara UM par origem→destino. Nada é modificado.

    Com `hash_esperado` (o hash que a cópia já mediu), relê SÓ o destino e
    compara com ele: a origem foi lida e comparada byte a byte na hora de
    copiar, e reler o cartão inteiro de novo dobrava o tempo do backup sem
    responder nada novo. Sem `hash_esperado` (plano antigo), relê os dois.
    `progresso(lidos, total)` acompanha a releitura do destino."""
    r = {"origem": origem, "destino": destino, "nome": os.path.basename(origem),
         "bytes": 0, "hash": "", "ok": False, "motivo": ""}
    if not os.path.isfile(destino):
        r["motivo"] = "não chegou ao destino"
        return r
    try:
        tam_d = os.path.getsize(destino)
        r["bytes"] = tam_d
    except OSError as e:
        r["motivo"] = "destino ilegível: {}".format(e)
        return r

    origem_viva = os.path.isfile(origem)
    if origem_viva:
        try:
            tam_o = os.path.getsize(origem)
        except OSError as e:
            r["motivo"] = "origem ilegível: {}".format(e)
            return r
        if tam_o != tam_d:
            r["motivo"] = "tamanho diferente (origem {} · destino {})".format(tam_o, tam_d)
            return r

    try:
        h_d = _hash_arquivo(destino, progresso) if progresso else _hash_arquivo(destino)
    except OSError as e:
        r["motivo"] = "não consegui reler o destino: {}".format(e)
        return r
    r["hash"] = h_d

    if hash_esperado:
        if h_d != str(hash_esperado):
            r["motivo"] = "conteúdo diferente do que foi copiado"
            return r
        if not origem_viva:
            r["motivo"] = "origem indisponível — conferido só o destino"
        r["ok"] = True
        return r

    if origem_viva:
        try:
            h_o = _hash_arquivo(origem)
        except OSError as e:
            r["motivo"] = "não consegui reler a origem: {}".format(e)
            return r
        if h_o != h_d:
            r["motivo"] = "conteúdo diferente da origem"
            return r
    else:
        # cartão já removido: dá pra confirmar integridade contra o manifesto,
        # nunca contra a origem. Quem chama decide se isso basta.
        r["motivo"] = "origem indisponível — conferido só o destino"

    r["ok"] = True
    return r


def conferir_lote(mapa: dict, progresso=None, cancelado=None, hashes=None,
                  progresso_bytes=None) -> dict:
    """mapa = {origem: destino} (o mesmo do plano da corrente).

    `cancelado()` é consultado ENTRE arquivos: o editor que manda parar no
    meio de uma auditoria de 24 GB não espera ela terminar — o veredito vira
    "cancelada" e quem chamou trata como cancelamento, nunca como problema.
    `hashes` = {destino: hash medido na cópia}; quando o arquivo está lá, a
    origem não é relida (ver `conferir_par`). `progresso_bytes(lidos, total)`
    acompanha a releitura de CADA destino, para a barra andar dentro de um
    arquivo grande.

    Devolve {"total", "conferidos", "divergentes":[...], "faltando":[...],
             "bytes", "itens":[...], "sem_origem", "veredito", "em"}.
    """
    itens, divergentes, faltando = [], [], []
    bytes_ok = 0
    sem_origem = 0
    total = len(mapa)
    feitos = 0
    esperados = hashes or {}
    for origem, destino in mapa.items():
        if cancelado is not None and cancelado():
            return {"total": total, "conferidos": len(itens) - len(divergentes) - len(faltando),
                    "divergentes": divergentes, "faltando": faltando,
                    "bytes": bytes_ok, "itens": itens, "sem_origem": sem_origem,
                    "veredito": "cancelada", "em": _agora()}
        r = conferir_par(origem, destino, hash_esperado=esperados.get(destino),
                         progresso=progresso_bytes)
        feitos += 1
        if progresso:
            progresso(feitos, total, r)
        itens.append(r)
        if not r["ok"]:
            (faltando if r["motivo"] == "não chegou ao destino" else divergentes).append(
                {"nome": r["nome"], "motivo": r["motivo"]})
            continue
        bytes_ok += r["bytes"]
        if "origem indisponível" in r["motivo"]:
            sem_origem += 1

    conferidos = len(itens) - len(divergentes) - len(faltando)
    if divergentes or faltando:
        veredito = "problemas"
    elif sem_origem:
        veredito = "ok_sem_origem"
    else:
        veredito = "ok"
    return {"total": total, "conferidos": conferidos, "divergentes": divergentes,
            "faltando": faltando, "bytes": bytes_ok, "itens": itens,
            "sem_origem": sem_origem, "veredito": veredito, "em": _agora()}


def gravar_manifesto(pasta_trabalho: str, resultado: dict, extra=None) -> str:
    """Grava o manifesto de backup (hashes) do lado do material.
    Escrita atômica; nunca sobrescreve por cima de um arquivo pela metade."""
    os.makedirs(pasta_trabalho, exist_ok=True)
    caminho = os.path.join(pasta_trabalho, NOME_MANIFESTO)
    dados = {
        "versao": 1,
        "geradoEm": resultado.get("em") or _agora(),
        "veredito": resultado.get("veredito"),
        "total": resultado.get("total", 0),
        "conferidos": resultado.get("conferidos", 0),
        "bytes": resultado.get("bytes", 0),
        "divergentes": resultado.get("divergentes", []),
        "faltando": resultado.get("faltando", []),
        "arquivos": [{"nome": i["nome"], "destino": i["destino"],
                      "origem": i["origem"], "bytes": i["bytes"], "hash": i["hash"]}
                     for i in resultado.get("itens", []) if i.get("hash")],
    }
    if extra:
        dados.update(extra)
    tmp = caminho + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(dados, f, ensure_ascii=False, indent=1)
    os.replace(tmp, caminho)     # só o NOSSO manifesto é substituído, nunca mídia
    return caminho


def reconferir_do_manifesto(pasta_trabalho: str, progresso=None) -> dict:
    """Confere o material contra o manifesto — sem precisar do cartão.
    É o 'meu backup ainda está íntegro?' de meses depois."""
    caminho = os.path.join(pasta_trabalho, NOME_MANIFESTO)
    with open(caminho, "r", encoding="utf-8-sig") as f:
        man = json.load(f)
    arquivos = man.get("arquivos", [])
    divergentes, faltando = [], []
    ok = 0
    for i, a in enumerate(arquivos):
        destino = a.get("destino") or ""
        if progresso:
            progresso(i + 1, len(arquivos), a.get("nome"))
        if not os.path.isfile(destino):
            faltando.append({"nome": a.get("nome"), "motivo": "arquivo não está mais no lugar"})
            continue
        try:
            if os.path.getsize(destino) != a.get("bytes"):
                divergentes.append({"nome": a.get("nome"), "motivo": "tamanho mudou"})
                continue
            if _hash_arquivo(destino) != a.get("hash"):
                divergentes.append({"nome": a.get("nome"), "motivo": "conteúdo mudou"})
                continue
        except OSError as e:
            divergentes.append({"nome": a.get("nome"), "motivo": "ilegível: {}".format(e)})
            continue
        ok += 1
    return {"total": len(arquivos), "conferidos": ok, "divergentes": divergentes,
            "faltando": faltando, "em": _agora(),
            "veredito": "ok" if not divergentes and not faltando else "problemas"}


def espaco_livre(pasta: str) -> int:
    """Bytes livres no volume de destino (0 se não der pra saber)."""
    try:
        alvo = pasta
        while alvo and not os.path.isdir(alvo):
            pai = os.path.dirname(alvo)
            if pai == alvo:
                break
            alvo = pai
        return int(shutil.disk_usage(alvo or ".").free)
    except (OSError, ValueError):
        return 0


def cabe(pasta_destino: str, bytes_necessarios: int, folga=0.03) -> dict:
    """Confere ANTES de começar: copiar 86 GB numa pasta com 10 GB livres só
    falha no meio, e aí o cartão já pode ter voltado pra câmera."""
    livre = espaco_livre(pasta_destino)
    preciso = int(bytes_necessarios * (1.0 + folga))
    return {"cabe": livre == 0 or livre >= preciso, "livre": livre,
            "necessario": preciso, "medido": livre > 0}
