# -*- coding: utf-8 -*-
"""Onde mora o Python da Narrativa (fala por IA) - contrato compartilhado.

``brain/narrativa/runtime-paths.json`` e lido pelo painel (config.js) e pelo
motor (aqui). Cada candidato e relativo ao repo/projectRoot; com ``"base"`` ele
passa a ser relativo a uma pasta FORA do repo:

  "localappdata"  -> %LOCALAPPDATA% (Windows). E o caso do dev-install: o
                     painel roda do worktree, mas a Narrativa instalada vive
                     em %LOCALAPPDATA%/DECUPA.VIDEO/current - antes disso,
                     toda reinstalacao "sumia" com a fala.
  "home"          -> pasta do usuario

Regra de todo consumidor (corrente, doctor, audio_acabamento, painel): o
primeiro candidato que existe em disco vence; se nenhum existir, o ULTIMO
(o destino local do instalador) e o que se relata como "faltando".
"""
from __future__ import annotations

import json
import os
import sys

SCHEMA = "decupa.video/narrativa-runtime-paths/v1"
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CONTRATO_RELATIVO = os.path.join("brain", "narrativa", "runtime-paths.json")


def chave_plataforma(plataforma: str | None = None) -> str:
    bruta = str(plataforma or sys.platform).lower()
    if bruta.startswith("win"):
        return "win32"
    return "darwin" if bruta == "darwin" else "linux"


def base_fora_do_repo(tipo: str, chave: str) -> str:
    """Pasta-base de um candidato com "base". Vazio = candidato descartado."""
    t = str(tipo or "").lower()
    if t == "home":
        return os.path.expanduser("~")
    if t == "localappdata" and chave == "win32":
        return (os.environ.get("LOCALAPPDATA")
                or os.path.join(os.path.expanduser("~"), "AppData", "Local"))
    return ""


def caminhos_python_narrativa(repo: str = REPO,
                              plataforma: str | None = None) -> list[str]:
    """Todos os candidatos do contrato, na ordem, ja absolutos."""
    chave = chave_plataforma(plataforma)
    try:
        with open(os.path.join(repo, CONTRATO_RELATIVO), "r",
                  encoding="utf-8-sig") as arquivo:
            contrato = json.load(arquivo)
    except (OSError, ValueError):
        return []
    if not isinstance(contrato, dict) or contrato.get("schema") != SCHEMA:
        return []
    itens = (contrato.get("platforms") or {}).get(chave)
    if not isinstance(itens, list):
        return []
    caminhos = []
    for item in itens:
        item = item or {}
        relativo = str(item.get("relative") or "")
        if not relativo or os.path.isabs(relativo):
            continue
        base = repo
        if item.get("base"):
            base = base_fora_do_repo(str(item["base"]), chave)
            if not base:
                continue
        caminhos.append(os.path.abspath(os.path.join(base, relativo)))
    return caminhos


def resolver_python_narrativa(repo: str = REPO,
                              plataforma: str | None = None) -> str:
    caminhos = caminhos_python_narrativa(repo, plataforma)
    for caminho in caminhos:
        if os.path.exists(caminho):
            return caminho
    # O ultimo candidato e o destino local do instalador. Devolve-lo mesmo
    # ausente faz todos os consumidores relatarem a mesma falta.
    return caminhos[-1] if caminhos else ""
