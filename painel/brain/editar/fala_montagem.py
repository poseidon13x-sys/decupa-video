# -*- coding: utf-8 -*-
"""Fronteira opcional entre uma montagem pronta e a camada de fala."""
from __future__ import annotations

import json
import os
from collections.abc import Mapping

from brain.editar.fala_camada import aplicar_fala
from brain.editar.roteiro_fala import validar


def carregar_roteiro_fala(valor):
    """Aceita o roteiro já carregado ou o caminho de um JSON e o valida."""
    if valor is None or valor == "":
        return None
    if isinstance(valor, Mapping):
        return validar(dict(valor))
    if isinstance(valor, (str, os.PathLike)):
        with open(os.fspath(valor), encoding="utf-8") as arquivo:
            roteiro = json.load(arquivo)
        if not isinstance(roteiro, dict):
            raise ValueError("o JSON do roteiro de fala precisa conter um objeto")
        return validar(roteiro)
    raise TypeError("roteiro_fala precisa ser um objeto ou caminho de JSON")


def aplicar_roteiro_fala(
    resultado,
    roteiro_fala,
    *,
    musica,
    fps,
    beat,
    ancora=0.0,
    perfil=None,
    janelas_grade=None,
):
    """Injeta fala somente quando a rota recebeu um roteiro.

    Sem roteiro, devolve o mesmo objeto para preservar integralmente o caminho
    anterior. Com roteiro, devolve uma cópia rasa com os quatro campos gerados
    pelo aplicador puro; a lista de clips original não é alterada.
    """
    roteiro = carregar_roteiro_fala(roteiro_fala)
    if roteiro is None:
        return resultado
    camada = aplicar_fala(
        resultado["clips"], roteiro, musica=musica, fps=fps, beat=beat,
        ancora=ancora, perfil=perfil, janelas_grade=janelas_grade,
    )
    combinado = dict(resultado)
    combinado.update(camada)
    return combinado

