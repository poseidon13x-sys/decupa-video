# -*- coding: utf-8 -*-
"""Diretor Criativo — inteligência de MONTAGEM com repertório (DECUPA.VIDEO).

Pacote ISOLADO (plugável no painel depois). Nada aqui modifica o repo existente.

Módulos:
  fingerprint          — M1: shot-detection + assinatura medida dos vídeos prontos
  medir_fingerprint    — M1: CLI que roda o fingerprint no acervo e agrega por tipo
  relatorio            — M1: relatório HTML leigo (pt-BR, offline, tema escuro)
  gramatica            — M3: vocabulário de movimentos {corte,burst,hero,slowmo,ramp,respiro}
  partitura            — M3: gerador de partitura (amostra da receita + regras duras)
  adaptador_manifest   — M3: contrato de import do manifest real do decupar
  avaliar              — M4: régua anti-monotonia (gerador != avaliador)
  loop                 — M4: gera N partituras -> avalia -> top-3 (A/B/C)

Convenção de coordenadas (regra da casa): coordenadas de take (in_s/out_s) SEMPRE
em tempo do ARQUIVO original.

Regra de estilo: nenhum número de ESTILO é hardcoded no código — todos saem de um
JSON de receita (styledna). Ver esquema.campo() e os defaults marcados
{"fonte": "...", "calibravel": true}.
"""

__all__ = [
    "esquema",
    "fingerprint",
    "gramatica",
    "partitura",
    "adaptador_manifest",
    "emenda",
    "avaliar",
    "loop",
]

__version__ = "0.1.0"
