# -*- coding: utf-8 -*-
"""Regras globais de adjacencia e planejamento de enquadramento.

Este modulo nao filtra takes. Ele soma pesos ao score de base e sempre devolve
um candidato quando o chamador fornece um pool nao vazio. Os pesos e limiares
ficam em um bloco calibravel; as unicas travas fixas sao limites fisicos e o
teto de produto de 20% para punch-in, decidido pelo editor.
"""
from __future__ import annotations

import copy
import math
import unicodedata
from dataclasses import dataclass, field
from typing import Any, Callable, Iterable, Sequence


FONTE_CONFIG = (
    "default calibravel - regras de emenda; continuidade portada do institucional de referência e "
    "normalizacao aprovada pelo editor em 2026-07-12"
)
TETO_PUNCH_PRODUTO = 0.20


def configuracao_padrao() -> dict[str, Any]:
    """Retorna defaults com procedencia, todos sobrescritiveis pela receita.

    Os pesos da continuidade (+18/-22) sao o ponto de partida do institucional. Eles nao
    sao tratados como assinatura de nenhum estilo e devem ser recalibrados por
    tipo de projeto.
    """
    return {
        "fonte": FONTE_CONFIG,
        "calibravel": True,
        "ativo": True,
        "gap_gritante": 35.0,
        "movimento": {
            "fonte": "continuidade validada em producao (institucional de referencia)",
            "calibravel": True,
            "ativo": True,
            "bonus_combo": 18.0,
            "penalidade_monotonia": -22.0,
            "teto_combo": 3,
        },
        "regra_30": {
            "fonte": "default calibravel - anti-jump-cut por enq + conteudo",
            "calibravel": True,
            "ativo": True,
            "penalidade_jump": -24.0,
            "teto_consecutivo": 2,
        },
        "eye_trace": {
            "fonte": "default calibravel - proximidade no frame composto",
            "calibravel": True,
            "ativo": True,
            "distancia_boa": 0.12,
            "distancia_ruim": 0.30,
            "bonus_proximo": 12.0,
            "penalidade_distante": -8.0,
            "teto_consecutivo": 2,
        },
        "punch_in": {
            "fonte": "decisao do editor 2026-07-12: maximo multiplicativo de 20%",
            "calibravel": True,
            "ativo": True,
            "teto_frac": TETO_PUNCH_PRODUTO,
            "budget_frac": 0.15,
        },
    }


def _merge(base: dict[str, Any], novo: dict[str, Any]) -> dict[str, Any]:
    for chave, valor in novo.items():
        if isinstance(valor, dict) and isinstance(base.get(chave), dict):
            _merge(base[chave], valor)
        else:
            base[chave] = copy.deepcopy(valor)
    return base


def _numero(valor: Any, default: float) -> float:
    try:
        numero = float(valor)
    except (TypeError, ValueError):
        return default
    return numero if math.isfinite(numero) else default


def _inteiro(valor: Any, default: int) -> int:
    try:
        return int(valor)
    except (TypeError, ValueError):
        return default


def resolver_config(config_ou_receita: dict[str, Any] | None = None) -> dict[str, Any]:
    """Mescla e saneia uma configuracao ou o bloco ``receita['emenda']``."""
    if (isinstance(config_ou_receita, dict)
            and config_ou_receita.get("_resolvida") is True
            and all(isinstance(config_ou_receita.get(k), dict)
                    for k in ("movimento", "regra_30", "eye_trace", "punch_in"))):
        return config_ou_receita
    base = configuracao_padrao()
    recebido = config_ou_receita or {}
    if "emenda" in recebido and isinstance(recebido.get("emenda"), dict):
        recebido = recebido["emenda"]
    elif not any(chave in recebido for chave in (
            "ativo", "gap_gritante", "movimento", "regra_30", "eye_trace", "punch_in")):
        # E uma receita sem bloco de emenda, nao uma configuracao avulsa.
        recebido = {}
    if isinstance(recebido, dict):
        _merge(base, recebido)

    base["ativo"] = bool(base.get("ativo", True))
    base["gap_gritante"] = max(0.0, _numero(base.get("gap_gritante"), 35.0))
    mov = base["movimento"]
    mov["ativo"] = bool(mov.get("ativo", True))
    mov["bonus_combo"] = _numero(mov.get("bonus_combo"), 18.0)
    mov["penalidade_monotonia"] = _numero(mov.get("penalidade_monotonia"), -22.0)
    mov["teto_combo"] = max(1, _inteiro(mov.get("teto_combo"), 3))
    r30 = base["regra_30"]
    r30["ativo"] = bool(r30.get("ativo", True))
    r30["penalidade_jump"] = _numero(r30.get("penalidade_jump"), -24.0)
    r30["teto_consecutivo"] = max(0, _inteiro(r30.get("teto_consecutivo"), 2))
    eye = base["eye_trace"]
    eye["ativo"] = bool(eye.get("ativo", True))
    eye["distancia_boa"] = max(0.0, _numero(eye.get("distancia_boa"), 0.12))
    eye["distancia_ruim"] = max(
        eye["distancia_boa"], _numero(eye.get("distancia_ruim"), 0.30)
    )
    eye["bonus_proximo"] = _numero(eye.get("bonus_proximo"), 12.0)
    eye["penalidade_distante"] = _numero(eye.get("penalidade_distante"), -8.0)
    eye["teto_consecutivo"] = max(0, _inteiro(eye.get("teto_consecutivo"), 2))
    punch = base["punch_in"]
    punch["ativo"] = bool(punch.get("ativo", True))
    punch["teto_frac"] = min(
        TETO_PUNCH_PRODUTO,
        max(0.0, _numero(punch.get("teto_frac"), TETO_PUNCH_PRODUTO)),
    )
    punch["budget_frac"] = min(
        1.0, max(0.0, _numero(punch.get("budget_frac"), 0.15))
    )
    base["_resolvida"] = True
    return base


def validar_config(config: dict[str, Any]) -> list[str]:
    """Valida procedencia dos blocos calibraveis e limites de produto."""
    problemas: list[str] = []
    for nome in (None, "movimento", "regra_30", "eye_trace", "punch_in"):
        bloco = config if nome is None else config.get(nome)
        rotulo = "emenda" if nome is None else nome
        if not isinstance(bloco, dict):
            problemas.append(f"bloco '{rotulo}' ausente ou invalido")
            continue
        if "fonte" not in bloco:
            problemas.append(f"bloco '{rotulo}' sem 'fonte'")
        if "calibravel" not in bloco:
            problemas.append(f"bloco '{rotulo}' sem 'calibravel'")
    teto = ((config.get("punch_in") or {}).get("teto_frac"))
    if _numero(teto, -1.0) < 0 or _numero(teto, 1.0) > TETO_PUNCH_PRODUTO:
        problemas.append("punch_in.teto_frac fora do limite de produto 0..0.20")
    return problemas


def tail_run(seq: Sequence[str]) -> int:
    """Comprimento do combo atual, portado verbatim do institucional de referência."""
    if not seq or seq[-1] == "nenhuma":
        return 0
    n = 0
    for x in reversed(seq):
        if x == seq[-1]:
            n += 1
        else:
            break
    return n


def _valor(take: Any, chave: str, default: Any = None) -> Any:
    if isinstance(take, dict):
        return take.get(chave, default)
    return getattr(take, chave, default)


def _texto(valor: Any) -> str | None:
    if valor is None:
        return None
    txt = unicodedata.normalize("NFKD", str(valor).strip().lower())
    txt = "".join(c for c in txt if not unicodedata.combining(c))
    return " ".join(txt.split()) or None


def normalizar_pos_sujeito(valor: Any) -> tuple[float, float] | None:
    """Aceita ``[x,y]`` ou ``{x,y}``; devolve coordenadas normalizadas 0..1."""
    if isinstance(valor, dict):
        x, y = valor.get("x"), valor.get("y")
    elif isinstance(valor, (list, tuple)) and len(valor) >= 2:
        x, y = valor[0], valor[1]
    else:
        return None
    x = _numero(x, math.nan)
    y = _numero(y, math.nan)
    if not (math.isfinite(x) and math.isfinite(y) and 0.0 <= x <= 1.0 and 0.0 <= y <= 1.0):
        return None
    return x, y


def geometria_take(
    take: Any,
    seq_w: float,
    seq_h: float,
    config: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """Espelha a normalizacao por altura de ``enquadrar.jsx``.

    A escala final maxima e multiplicativa sobre ``escala_base_pct``. O orcamento
    de pixel impede novo zoom quando a fonte ja esta ampliada para caber na seq.
    """
    src_w = _numero(_valor(take, "src_w"), 0.0)
    src_h = _numero(_valor(take, "src_h"), 0.0)
    seq_w = _numero(seq_w, 0.0)
    seq_h = _numero(seq_h, 0.0)
    if min(src_w, src_h, seq_w, seq_h) <= 0:
        return None
    cfg = resolver_config(config)
    teto = cfg["punch_in"]["teto_frac"]
    escala_base = seq_h / src_h * 100.0
    razao_w = (src_w * (escala_base / 100.0)) / seq_w
    sobra_x = max(0.0, (razao_w - 1.0) / 2.0)
    z_sem_perda = max(0.0, src_h / seq_h - 1.0)
    z_permitido = min(teto, z_sem_perda)
    pos_origem = normalizar_pos_sujeito(_valor(take, "pos_sujeito"))
    pos_composta = None
    if pos_origem is not None:
        pos_composta = (
            0.5 + (pos_origem[0] - 0.5) * razao_w,
            pos_origem[1],
        )
    return {
        "src_w": src_w,
        "src_h": src_h,
        "seq_w": seq_w,
        "seq_h": seq_h,
        "escala_base_pct": escala_base,
        "escala_max_pct": escala_base * (1.0 + z_permitido),
        "razao_conteudo_w": razao_w,
        "sobra_base_norm": {"x": sobra_x, "y": 0.0},
        "z_sem_perda": z_sem_perda,
        "z_permitido": z_permitido,
        "pos_sujeito_origem": pos_origem,
        "pos_sujeito_composta": pos_composta,
        "suspeita_scaleframe": escala_base / 100.0 >= 4.0,
    }


def _pos_composta(take: Any, seq_w: float | None, seq_h: float | None,
                   config: dict[str, Any]) -> tuple[float, float] | None:
    if seq_w and seq_h:
        geo = geometria_take(take, seq_w, seq_h, config)
        if geo is not None:
            return geo["pos_sujeito_composta"]
    return normalizar_pos_sujeito(_valor(take, "pos_sujeito"))


def pontuar_emenda(
    anterior: Any | None,
    candidato: Any,
    *,
    direcoes_recentes: Sequence[str] = (),
    consecutivos: dict[str, int] | None = None,
    contexto: dict[str, Any] | None = None,
    config: dict[str, Any] | None = None,
    seq_w: float | None = None,
    seq_h: float | None = None,
) -> dict[str, Any]:
    """Pontua as tres regras. Nenhuma delas reprova o candidato."""
    cfg = resolver_config(config)
    consecutivos = consecutivos or {}
    contexto = contexto or {}
    resultado: dict[str, Any] = {
        "delta": 0.0,
        "regras": {},
        "gate": None,
    }
    if anterior is None or not cfg["ativo"]:
        resultado["gate"] = "sem_anterior" if anterior is None else "desligado"
        return resultado
    if contexto.get("em_burst"):
        resultado["gate"] = "burst"
        return resultado
    if contexto.get("protegido") or contexto.get("hero") or contexto.get("drop"):
        resultado["gate"] = "hero_drop"
        return resultado

    total = 0.0
    mov_cfg = cfg["movimento"]
    direcao = _texto(_valor(candidato, "direcao")) or "nenhuma"
    combo = tail_run(list(direcoes_recentes))
    last_dir = direcoes_recentes[-1] if direcoes_recentes else "nenhuma"
    delta_mov = 0.0
    aplicada_mov = False
    if mov_cfg["ativo"] and direcao != "nenhuma" and direcao == last_dir:
        aplicada_mov = True
        delta_mov = (mov_cfg["bonus_combo"] if combo < mov_cfg["teto_combo"]
                     else mov_cfg["penalidade_monotonia"])
        total += delta_mov
    resultado["regras"]["movimento"] = {
        "aplicada": aplicada_mov,
        "delta": delta_mov,
        "combo": combo,
        "direcao": direcao,
    }

    r30_cfg = cfg["regra_30"]
    teto_30 = r30_cfg["teto_consecutivo"]
    gate_30 = r30_cfg["ativo"] and teto_30 > 0 and consecutivos.get("regra_30", 0) >= teto_30
    enq_a = _texto(_valor(anterior, "enq"))
    enq_b = _texto(_valor(candidato, "enq"))
    cont_a = _texto(_valor(anterior, "conteudo")) or _texto(_valor(anterior, "tema"))
    cont_b = _texto(_valor(candidato, "conteudo")) or _texto(_valor(candidato, "tema"))
    disponivel_30 = all((enq_a, enq_b, cont_a, cont_b))
    jump = bool(disponivel_30 and enq_a == enq_b and cont_a == cont_b)
    delta_30 = 0.0
    if r30_cfg["ativo"] and disponivel_30 and not gate_30 and jump:
        delta_30 = r30_cfg["penalidade_jump"]
        total += delta_30
    resultado["regras"]["regra_30"] = {
        "disponivel": disponivel_30,
        "aplicada": bool(r30_cfg["ativo"] and disponivel_30 and not gate_30),
        "jump_cut": jump,
        "obedeceu": (not jump) if disponivel_30 else None,
        "delta": delta_30,
        "gate_teto": gate_30,
    }

    eye_cfg = cfg["eye_trace"]
    teto_eye = eye_cfg["teto_consecutivo"]
    gate_eye = eye_cfg["ativo"] and teto_eye > 0 and consecutivos.get("eye_trace", 0) >= teto_eye
    pos_a = _pos_composta(anterior, seq_w, seq_h, cfg)
    pos_b = _pos_composta(candidato, seq_w, seq_h, cfg)
    distancia = None
    delta_eye = 0.0
    obedeceu_eye = None
    if pos_a is not None and pos_b is not None:
        distancia = math.dist(pos_a, pos_b)
        obedeceu_eye = distancia <= eye_cfg["distancia_boa"]
        if eye_cfg["ativo"] and not gate_eye:
            if obedeceu_eye:
                delta_eye = eye_cfg["bonus_proximo"]
            elif distancia >= eye_cfg["distancia_ruim"]:
                delta_eye = eye_cfg["penalidade_distante"]
            total += delta_eye
    resultado["regras"]["eye_trace"] = {
        "disponivel": distancia is not None,
        "aplicada": bool(eye_cfg["ativo"] and distancia is not None and not gate_eye),
        "distancia": distancia,
        "obedeceu": obedeceu_eye,
        "delta": delta_eye,
        "gate_teto": gate_eye,
    }
    resultado["delta"] = total
    return resultado


@dataclass
class EstadoEmenda:
    """Estado curto das adjacencias ja escolhidas numa partitura."""

    config: dict[str, Any] = field(default_factory=configuracao_padrao)
    seq_w: float | None = None
    seq_h: float | None = None
    ultimo: Any | None = None
    direcoes: list[str] = field(default_factory=list)
    consecutivos: dict[str, int] = field(
        default_factory=lambda: {"regra_30": 0, "eye_trace": 0}
    )

    def __post_init__(self) -> None:
        self.config = resolver_config(self.config)

    def pontuar(self, candidato: Any, contexto: dict[str, Any] | None = None) -> dict[str, Any]:
        return pontuar_emenda(
            self.ultimo,
            candidato,
            direcoes_recentes=self.direcoes,
            consecutivos=self.consecutivos,
            contexto=contexto,
            config=self.config,
            seq_w=self.seq_w,
            seq_h=self.seq_h,
        )

    def registrar(self, take: Any, decisao: dict[str, Any] | None = None) -> None:
        direcao = _texto(_valor(take, "direcao")) or "nenhuma"
        self.direcoes.append(direcao)
        self.direcoes = self.direcoes[-16:]
        regras = (decisao or {}).get("regras") or {}
        if (decisao or {}).get("cedeu_gap") or (decisao or {}).get("gate"):
            self.consecutivos = {"regra_30": 0, "eye_trace": 0}
        else:
            for nome in ("regra_30", "eye_trace"):
                regra = regras.get(nome) or {}
                if regra.get("aplicada") and regra.get("obedeceu") is True:
                    self.consecutivos[nome] = self.consecutivos.get(nome, 0) + 1
                else:
                    self.consecutivos[nome] = 0
        self.ultimo = take


def escolher_candidato(
    candidatos: Sequence[Any],
    score_base: Callable[[Any], float],
    estado: EstadoEmenda,
    *,
    contexto: dict[str, Any] | None = None,
    desempates: Sequence[float] | None = None,
) -> tuple[Any | None, dict[str, Any] | None]:
    """Escolhe por score base + adjacencia, com gate de gap e sem filtro duro."""
    if not candidatos:
        return None, None
    bases = [_numero(score_base(t), 0.0) for t in candidatos]
    desempates = list(desempates or [0.0] * len(candidatos))
    if len(desempates) < len(candidatos):
        desempates.extend([0.0] * (len(candidatos) - len(desempates)))
    ordem_base = sorted(range(len(candidatos)), key=lambda i: (bases[i], desempates[i]),
                        reverse=True)
    melhor_i = ordem_base[0]
    segundo = bases[ordem_base[1]] if len(ordem_base) > 1 else bases[melhor_i]
    gap = bases[melhor_i] - segundo
    cfg = estado.config
    if len(candidatos) > 1 and gap >= cfg["gap_gritante"]:
        escolhido = candidatos[melhor_i]
        decisao = estado.pontuar(escolhido, contexto)
        decisao.update({
            "score_base": bases[melhor_i],
            "score_total": bases[melhor_i],
            "cedeu_gap": True,
            "gap_base": gap,
        })
        estado.registrar(escolhido, decisao)
        return escolhido, decisao

    avaliacoes = [estado.pontuar(t, contexto) for t in candidatos]
    totais = [bases[i] + avaliacoes[i]["delta"] for i in range(len(candidatos))]
    escolhido_i = max(
        range(len(candidatos)),
        key=lambda i: (totais[i], bases[i], desempates[i]),
    )
    escolhido = candidatos[escolhido_i]
    decisao = avaliacoes[escolhido_i]
    decisao.update({
        "score_base": bases[escolhido_i],
        "score_total": totais[escolhido_i],
        "cedeu_gap": False,
        "gap_base": gap,
    })
    estado.registrar(escolhido, decisao)
    return escolhido, decisao


def planejar_correcao_eye(
    anterior: dict[str, Any],
    atual: dict[str, Any],
) -> dict[str, Any] | None:
    """Calcula correcao estatica sem revelar borda e sem exceder pixel disponivel."""
    pos_a = anterior.get("pos_sujeito_composta")
    pos_b = atual.get("pos_sujeito_composta")
    if pos_a is None or pos_b is None:
        return None
    dx = float(pos_a[0]) - float(pos_b[0])
    dy = float(pos_a[1]) - float(pos_b[1])
    razao_w = max(1e-9, float(atual["razao_conteudo_w"]))
    z_x = max(0.0, (1.0 + 2.0 * abs(dx)) / razao_w - 1.0)
    z_y = max(0.0, 2.0 * abs(dy))
    z = min(float(atual["z_permitido"]), max(z_x, z_y))
    slack_x = max(0.0, (razao_w * (1.0 + z) - 1.0) / 2.0)
    slack_y = z / 2.0
    shift_x = min(slack_x, max(-slack_x, dx))
    shift_y = min(slack_y, max(-slack_y, dy))
    antes = math.dist(pos_a, pos_b)
    depois = math.dist(pos_a, (pos_b[0] + shift_x, pos_b[1] + shift_y))
    ganho = antes - depois
    if ganho <= 1e-9:
        return None
    return {
        "correcao_eye": True,
        "z_frac": z,
        "escala_final_pct": float(atual["escala_base_pct"]) * (1.0 + z),
        "posicao_norm": (0.5 + shift_x, 0.5 + shift_y),
        "deslocamento_norm": (shift_x, shift_y),
        "distancia_antes": antes,
        "distancia_depois": depois,
        "ganho_distancia": ganho,
        "estatico": True,
        "keyframes": False,
    }


def normalizar_eventos(
    eventos: Iterable[dict[str, Any]],
    takes: Iterable[Any],
    *,
    seq_w: float,
    seq_h: float,
    config: dict[str, Any] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Anexa escala base a cada evento e aplica o budget de correcao eye-trace."""
    cfg = resolver_config(config)
    saida = [copy.deepcopy(ev) for ev in eventos]
    por_id = {_valor(t, "id"): t for t in takes}
    geos: list[dict[str, Any] | None] = []
    for ev in saida:
        geo = geometria_take(por_id.get(ev.get("take_id")), seq_w, seq_h, cfg)
        geos.append(geo)
        if geo is not None:
            ev["normalizacao"] = {
                "escala_base_pct": geo["escala_base_pct"],
                "escala_final_pct": geo["escala_base_pct"],
                "z_frac": 0.0,
                "posicao_norm": (0.5, 0.5),
                "correcao_eye": False,
                "z_permitido": geo["z_permitido"],
                "suspeita_scaleframe": geo["suspeita_scaleframe"],
            }

    candidatos: list[tuple[float, int, dict[str, Any]]] = []
    if cfg["punch_in"]["ativo"] and cfg["eye_trace"]["ativo"]:
        for i in range(1, len(saida)):
            ev = saida[i]
            protegido = (
                ev.get("movimento") in ("burst", "hero")
                or ev.get("ancora") == "drop"
                or "drop_idx" in ev
            )
            if protegido or geos[i - 1] is None or geos[i] is None:
                continue
            plano = planejar_correcao_eye(geos[i - 1], geos[i])
            if plano is not None:
                candidatos.append((plano["ganho_distancia"], i, plano))

    n_cortes = max(0, len(saida) - 1)
    budget = int(math.floor(n_cortes * cfg["punch_in"]["budget_frac"] + 1e-12))
    aplicados = 0
    for _, i, plano in sorted(candidatos, key=lambda x: (-x[0], x[1]))[:budget]:
        saida[i]["normalizacao"].update(plano)
        aplicados += 1
    meta = {
        "fonte": cfg["fonte"],
        "calibravel": cfg["calibravel"],
        "n_cortes": n_cortes,
        "budget_punch": budget,
        "punch_aplicados": aplicados,
        "teto_punch_frac": cfg["punch_in"]["teto_frac"],
    }
    return saida, meta
