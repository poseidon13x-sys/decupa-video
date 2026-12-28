# -*- coding: utf-8 -*-
"""Leitor único de chaves de API do motor.

Ordem: variável de ambiente → `.env` da raiz do projeto (projectRoot, dois
níveis acima de `brain/ia/`). `DECUPAR_DOTENV` aponta um `.env` alternativo e
SUBSTITUI o da raiz — é a mesma costura que `brain/editar/texto.py` já usa para
os testes isolarem o `.env` real do dono.

Regra de ouro: NENHUMA função daqui imprime, registra ou devolve em mensagem de
erro o VALOR de uma chave — só o nome.
"""
import os
from pathlib import Path

# brain/ia/chaves.py -> ia -> brain -> raiz do projeto
RAIZ = Path(__file__).resolve().parents[2]
ENV_DOTENV = "DECUPAR_DOTENV"
OPENROUTER = "OPENROUTER_API_KEY"


class SemChave(RuntimeError):
    """A chave pedida não está no ambiente nem no `.env`. A mensagem só traz o
    NOME da chave (nunca o valor)."""


def caminhos_env(raiz=None):
    """`.env` consultados, em ordem. `DECUPAR_DOTENV` substitui a raiz."""
    alternativo = os.environ.get(ENV_DOTENV)
    if alternativo:
        return [Path(alternativo)]
    return [Path(raiz or RAIZ) / ".env"]


def _do_arquivo(caminho, nome):
    try:
        with open(caminho, encoding="utf-8-sig") as arquivo:
            for linha in arquivo:
                limpa = linha.strip()
                if not limpa or limpa.startswith("#") or "=" not in limpa:
                    continue
                chave, valor = limpa.split("=", 1)
                chave = chave.strip()
                if chave.startswith("export "):
                    chave = chave[len("export "):].strip()
                if chave != nome:
                    continue
                valor = valor.strip().strip("\"'").strip()
                if valor:
                    return valor
    except OSError:
        pass
    return None


def ler(nome, raiz=None):
    """Valor da chave `nome` (str sem espaços nas pontas) ou None."""
    valor = os.environ.get(nome)
    if valor and valor.strip():
        return valor.strip()
    for caminho in caminhos_env(raiz):
        achado = _do_arquivo(caminho, nome)
        if achado:
            return achado
    return None


def tem(nome, raiz=None):
    """Só diz se a chave existe (para doctor/painel), sem expor o valor."""
    return bool(ler(nome, raiz))


def exigir(nome, raiz=None):
    """Como `ler`, mas levanta `SemChave` quando não acha."""
    valor = ler(nome, raiz)
    if not valor:
        raise SemChave("%s não encontrada (ambiente ou .env)" % nome)
    return valor


def openrouter(raiz=None):
    """Atalho: a `OPENROUTER_API_KEY` ou `SemChave`."""
    return exigir(OPENROUTER, raiz)
