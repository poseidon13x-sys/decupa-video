# -*- coding: utf-8 -*-
"""Esquema compartilhado do styledna (medido, nicho) + contrato de metadados de take.

O styledna é a ÚNICA fonte dos números de estilo. Tanto o fingerprint (M1) quanto o
nicho (M2), o gerador (M3) e o avaliador (M4) leem/escrevem ESTA estrutura. Cada BLOCO
de estilo carrega `fonte` (de onde veio o número) e `calibravel` (o editor pode mexer).

Blocos de estilo do styledna (todos com fonte/calibravel):
  duracoes     — distribuição de durações de plano (s e beats): mediana, p10, p90, cv
  repeticao    — run_max de durações similares + taxa; tolerancia_frac (±15% default)
  bursts       — rajadas MEDIDAS: taxa/min, fração em fill, frames típicos dos membros
  heroes       — planos longos (dur>2x mediana): taxa/min, fração no drop
  arco         — densidade de cortes por terço e por seção musical
  microtiming  — offsets ao beat: % no grid (±40ms), % antecipado/atrasado, banda
  ancoragem    — em que CAMADA musical cada corte crava: beat / onset harmônico
                 (acorde/lead/brass) / onset rápido (hats) / vácuo + regra da camada
                 rápida (janela curta antes de fim de compasso longo)
  respiros     — plano longo pós-burst: fração e duração
  slowmo       — STUB v2 (não medido por visão agora)

Blocos de REGRA DECLARADA (fonte = fala do editor, calibravel: false):
  drop_no_grid — "o drop eu sempre corto no grid ... nunca em sincope" (09/jul);
                 ativo + verificação medida (offset do corte mais próximo do drop)
  rajada_regra — "rajada é sempre takes com no maximo 3 frames de duracao" (09/jul)
  abertura     — ordem declarada de take de abertura: fachada_rua > drone >
                 espaco_vazio (09/jul); a ORDEM é declarada, keywords calibráveis

Blocos opcionais de MULTI-DROP / ESTRUTURA (09/jul; todos com fonte/calibravel):
  drops_tratamento — escada de "tratamentos" (combinações de movimentos) por drop, do
                     menor pro maior; banda_empate (quando 2 drops são ~iguais em
                     intensidade) e crescer (empate cresce pro final). O gerador filtra
                     a escada pelas capacidades do pool. Ausente -> default calibrável.
  estrutura        — modo cronológico + variedade: cronologico (default OFF), limiar_gap
                     (só cede a cronologia com gap gritante de score), janela_lookahead_frac
                     (fatia do vídeo que o seletor enxerga à frente). RESSALVAS do editor
                     (10/jul): zona_entrada_frac / zona_encerramento_frac (frações da linha
                     do tempo do evento INTOCÁVEIS pela quebra — entrada/encerramento nunca
                     remontados fora de ordem; default 0.1) e diversidade_min /
                     diversidade_max_rodadas (as variantes A/B/C têm que DIVERGIR de
                     verdade; re-amostra seeds até o teto e avisa leigo se convergir).
                     Ausente -> defaults.

Convenção: coordenadas de take SEMPRE em tempo do ARQUIVO original.
"""
from __future__ import annotations

import re
from typing import Any

# --- Mapa arquivo -> tipo (DADO do gabarito-montagem.md; provisório, editor confirma) ---
# Nomes conferem com a pasta VERSOES REDUZIDAS PARA ANALISE (sufixo _1 das reduzidas).
VIDEO_TIPO: dict[str, str] = {
    # festa_eletronica / show (prioritário — 9 vídeos)
    "REFERENCIA FESTA ELETRONICA 01": "festa_eletronica",
    "REFERENCIA FESTA ELETRONICA 02": "festa_eletronica",
    "REFERENCIA FESTA ELETRONICA 03": "festa_eletronica",
    "REFERENCIA FESTA ELETRONICA 04": "festa_eletronica",
    "REFERENCIA FESTA ELETRONICA 05": "festa_eletronica",
    "REFERENCIA FESTA ELETRONICA 06": "festa_eletronica",
    "REFERENCIA FESTA ELETRONICA 07": "festa_eletronica",
    "REFERENCIA FESTA ELETRONICA 08": "festa_eletronica",
    "REFERENCIA FESTA ELETRONICA 09_1": "festa_eletronica",
    # emocional / religioso
    "REFERENCIA EMOCIONAL 01": "emocional",
    "REFERENCIA EMOCIONAL 02": "emocional",
    # formatura
    "REFERENCIA FORMATURA 01": "formatura",
    "REFERENCIA FORMATURA 02_1": "formatura",
    # institucional / comercial
    "REFERENCIA INSTITUCIONAL 01": "institucional",
    "REFERENCIA INSTITUCIONAL 02": "institucional",
    "REFERENCIA INSTITUCIONAL 03": "institucional",
    "REFERENCIA INSTITUCIONAL 04": "institucional",
    "REFERENCIA INSTITUCIONAL 05": "institucional",
}

TIPOS = ["festa_eletronica", "emocional", "formatura", "institucional"]


def tipo_de(base: str) -> str:
    """Classifica um vídeo pelo nome-base (sem extensão) em um TIPO do gabarito.

    Tolerante ao sufixo `_1` das cópias reduzidas (`REFERENCIA ... 01_1` casa a chave
    `REFERENCIA ... 01`; `REFERENCIA ... 09_1_1` casa `REFERENCIA ... 09_1`). tipo é
    CLASSIFICAÇÃO (não medição) — deve ser recomputado a cada rodada, nunca
    congelado no cache de fingerprint. Retorna 'desconhecido' se nada casar."""
    if base in VIDEO_TIPO:
        return VIDEO_TIPO[base]
    despido = re.sub(r"_1$", "", base)
    return VIDEO_TIPO.get(despido, "desconhecido")

# Chaves de metadados são as do bloco de estilo (não são "números de estilo").
META_KEYS = {"fonte", "calibravel", "nota", "_nota", "status", "interface"}


def bloco(fonte: str, calibravel: bool = True, **valores: Any) -> dict[str, Any]:
    """Monta um bloco de estilo carimbando a fonte e calibravel."""
    d: dict[str, Any] = dict(valores)
    d["fonte"] = fonte
    d["calibravel"] = calibravel
    return d


def ler(bloco_dict: dict[str, Any], chave: str, default: Any = None) -> Any:
    """Lê um número de estilo de um bloco (ignora metadados). Nunca hardcode: sempre
    passe pelo styledna. `default` só é usado quando a chave falta (styledna parcial)."""
    if bloco_dict is None:
        return default
    return bloco_dict.get(chave, default)


def validar_styledna(dna: dict[str, Any]) -> list[str]:
    """Retorna lista de problemas (vazia = ok). Garante que todo bloco de estilo tem
    fonte+calibravel — a trava contra número de estilo sem procedência."""
    problemas: list[str] = []
    blocos_estilo = ["duracoes", "repeticao", "bursts", "heroes", "arco",
                     "microtiming", "respiros"]
    # blocos OPCIONAIS (regras declaradas/ancoragem/multi-drop): se presentes, exigem procedência
    blocos_opcionais = ["ancoragem", "drop_no_grid", "rajada_regra", "abertura",
                        "drops_tratamento", "estrutura", "emenda"]
    for nome in blocos_estilo:
        b = dna.get(nome)
        if not isinstance(b, dict):
            problemas.append(f"bloco '{nome}' ausente ou inválido")
            continue
        if "fonte" not in b:
            problemas.append(f"bloco '{nome}' sem 'fonte'")
        if "calibravel" not in b:
            problemas.append(f"bloco '{nome}' sem 'calibravel'")
    for nome in blocos_opcionais:
        b = dna.get(nome)
        if b is None:
            continue  # opcional: styledna antigo continua válido
        if not isinstance(b, dict):
            problemas.append(f"bloco '{nome}' inválido (não é objeto)")
            continue
        if "fonte" not in b:
            problemas.append(f"bloco '{nome}' sem 'fonte'")
        if "calibravel" not in b:
            problemas.append(f"bloco '{nome}' sem 'calibravel'")
    if "slowmo" in dna and dna["slowmo"].get("status") != "nao_medido":
        # v1: slowmo é stub; se algum dia medir, tudo bem, mas avisa a mudança de contrato
        pass
    return problemas


# --- Contrato de metadados de TAKE (o que o gerador espera de cada bruto decupado) ---
# Documentado aqui; a dataclass viva está em gramatica.Take. Campos:
#   id            (str)   identificador do take
#   dur_s         (float) duração disponível do trecho, em s (tempo do ARQUIVO)
#   fps_origem    (float) fps de captação do bruto (gate físico de slow-mo)
#   mag_media     (float) magnitude média do optical flow (quanta ação) 0..~
#   peak_frac     (float) posição do PICO do gesto dentro do take (0..1)  [curva_pico_frac]
#   nota_juiz     (float) nota do juiz e8 (0..1)
#   tema          (str)   tema/categoria visual
#   gente         (bool|int) tem pessoa/rosto em destaque
#   timestamp_gravacao (float) hora de gravação do bruto (só p/ modo cronológico; opcional)
#   ts_origem     (str)   origem do timestamp: rtc / media_created / nome / None
#   src_w/src_h   (float) resolução do arquivo original (normalização por altura)
#   direcao       (str)   direção do movimento de câmera ou "nenhuma"
#   movimento     (str)   estático / pan / tilt / zoom / travelling
#   mov_intensidade (str) baixa / media / alta
#   enq           (str)   tamanho do plano (regra dos 30 graus)
#   conteudo      (str)   sujeito/categoria visual (regra dos 30 graus)
#   subtipo       (str)   subcategoria editorial opcional (hoje: drone)
#   ocupacao      (str)   vazio / poucas / media / cheio
#   pos_sujeito   ([x,y]) ponto de interesse normalizado 0..1 (opcional; eye-trace)
CONTRATO_TAKE = [
    "id", "dur_s", "fps_origem", "mag_media", "peak_frac", "nota_juiz", "tema", "gente",
    "timestamp_gravacao", "ts_origem", "src_w", "src_h", "direcao", "movimento",
    "mov_intensidade", "enq", "conteudo", "subtipo", "ocupacao", "pos_sujeito",
]
