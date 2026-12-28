"""Calibrador puro de fronteiras da decupagem (F13a).

Este módulo não abre vídeo, não conhece pastas e não grava o preset global. Ele
recebe os cortes do editor e candidatos já calculados ou análises de movimento
em memória. Assim as antigas sondas ``calibra_boundary``/``calibra_fullclip``
viram uma peça reutilizável pelo produto e testável com sinais sintéticos.

As métricas ficam separadas de propósito: IoU nunca compensa um merge, extra ou
take perdido escondido dentro de uma nota única.
"""
import math
import statistics
from copy import deepcopy

from brain.of.coalescer import montar_takes
from brain.of.presets import load_preset, normalizar_perfil_decupagem
from brain.of.verdict import julgar

IOU_CASAMENTO = 0.30
IOU_COBERTURA = 0.15
_CAMPOS_COMPARACAO = (
    "iou_medio",
    "iou_casados",
    "casados",
    "merges",
    "extras",
    "perdidos",
    "delta_in_medio_s",
    "delta_out_medio_s",
)


def iou(a, b):
    """Interseção sobre união de dois intervalos em segundos."""
    sobreposicao = max(0.0, min(a[1], b[1]) - max(a[0], b[0]))
    uniao = (a[1] - a[0]) + (b[1] - b[0]) - sobreposicao
    return sobreposicao / uniao if uniao > 0 else 0.0


def _intervalo(valor):
    if isinstance(valor, dict):
        inicio, fim = valor.get("in"), valor.get("out")
    elif isinstance(valor, (list, tuple)) and len(valor) == 2:
        inicio, fim = valor
    else:
        raise ValueError("cada take precisa ter in e out")
    try:
        inicio, fim = float(inicio), float(fim)
    except (TypeError, ValueError) as exc:
        raise ValueError("in e out do take precisam ser números") from exc
    if not (math.isfinite(inicio) and math.isfinite(fim) and fim > inicio):
        raise ValueError("cada take precisa ter out maior que in")
    return (inicio, fim)


def _por_fonte(amostras):
    fontes = {}
    for amostra in amostras or []:
        if not isinstance(amostra, dict):
            raise ValueError("cada amostra precisa ser um objeto")
        fonte = str(amostra.get("fonte_id") or amostra.get("fonteId") or "").strip()
        if not fonte:
            raise ValueError("cada amostra precisa informar fonte_id")
        brutos = amostra.get("takes_editor")
        if brutos is None:
            brutos = amostra.get("takes")
        if not isinstance(brutos, (list, tuple)):
            raise ValueError("cada amostra precisa trazer a lista takes_editor")
        fontes.setdefault(fonte, []).extend(_intervalo(t) for t in brutos)
    if not any(fontes.values()):
        raise ValueError("a amostra precisa ter ao menos um take do editor")
    return fontes


def _intervalos_candidato(valor):
    if valor is None:
        return [], []
    if isinstance(valor, dict):
        todos_brutos = valor.get("todos") or []
        aceitos_brutos = valor.get("aceitos")
        if aceitos_brutos is None:
            aceitos_brutos = todos_brutos
    elif isinstance(valor, (list, tuple)):
        todos_brutos = aceitos_brutos = valor
    else:
        raise ValueError("os candidatos de cada fonte precisam ser uma lista ou objeto")
    return ([_intervalo(t) for t in todos_brutos],
            [_intervalo(t) for t in aceitos_brutos])


def _avaliar_um(manual_por_fonte, candidato_por_fonte,
                 iou_casamento=IOU_CASAMENTO, iou_cobertura=IOU_COBERTURA):
    ious = []
    ious_casados = []
    deltas_in = []
    deltas_out = []
    merges = extras = perdidos = candidatos_aceitos = candidatos_todos = 0
    detalhes = {}

    for fonte, manuais in manual_por_fonte.items():
        todos, aceitos = _intervalos_candidato((candidato_por_fonte or {}).get(fonte))
        candidatos_todos += len(todos)
        candidatos_aceitos += len(aceitos)
        merges_fonte = sum(
            1 for motor in todos
            if sum(1 for editor in manuais if iou(motor, editor) > iou_cobertura) >= 2)
        extras_fonte = sum(
            1 for motor in aceitos
            if not any(iou(motor, editor) > iou_cobertura for editor in manuais))
        merges += merges_fonte
        extras += extras_fonte
        perdidos_fonte = 0
        for editor in manuais:
            pares = [(iou(motor, editor), motor) for motor in aceitos]
            melhor_iou, melhor = max(pares, default=(0.0, None), key=lambda x: x[0])
            ious.append(melhor_iou)
            if melhor_iou < iou_casamento or melhor is None:
                perdidos += 1
                perdidos_fonte += 1
            else:
                ious_casados.append(melhor_iou)
                deltas_in.append(melhor[0] - editor[0])
                deltas_out.append(melhor[1] - editor[1])
        detalhes[fonte] = {
            "takes_editor": len(manuais),
            "candidatos": len(aceitos),
            "merges": merges_fonte,
            "extras": extras_fonte,
            "perdidos": perdidos_fonte,
        }

    def _media(valores):
        return round(statistics.mean(valores), 6) if valores else 0.0

    return {
        "takes_editor": sum(len(v) for v in manual_por_fonte.values()),
        "candidatos_todos": candidatos_todos,
        "candidatos_aceitos": candidatos_aceitos,
        "iou_medio": _media(ious),
        "iou_casados": _media(ious_casados),
        "casados": len(ious_casados),
        "merges": merges,
        "extras": extras,
        "perdidos": perdidos,
        "delta_in_medio_s": _media(deltas_in),
        "delta_out_medio_s": _media(deltas_out),
        "por_fonte": detalhes,
        "bloqueios": [],
    }


def _comparar(antes, depois):
    return {
        campo: round(float(depois[campo]) - float(antes[campo]), 6)
        for campo in _CAMPOS_COMPARACAO
    }


def avaliar_candidatos(amostras, candidatos, baseline="baseline",
                       iou_casamento=IOU_CASAMENTO,
                       iou_cobertura=IOU_COBERTURA):
    """Avalia candidatos de fronteira e devolve comparação explícita.

    ``candidatos`` é ``{nome: {fonte: {todos, aceitos}}}``. ``todos`` mede
    merges no clipe cheio; ``aceitos`` mede IoU, extras e perdidos, preservando
    as duas perspectivas das sondas antigas.
    """
    manual = _por_fonte(amostras)
    if not isinstance(candidatos, dict) or baseline not in candidatos:
        raise ValueError("os candidatos precisam incluir o baseline")
    avaliacoes = {
        nome: _avaliar_um(manual, por_fonte, iou_casamento, iou_cobertura)
        for nome, por_fonte in candidatos.items()
    }
    base = avaliacoes[baseline]
    comparacoes = {}
    elegiveis = []
    for nome, avaliacao in avaliacoes.items():
        comparacoes[nome] = _comparar(base, avaliacao)
        if nome == baseline:
            continue
        for metrica in ("merges", "extras", "perdidos"):
            if avaliacao[metrica] > base[metrica]:
                avaliacao["bloqueios"].append(metrica)
        nao_piora_iou = avaliacao["iou_medio"] >= base["iou_medio"]
        melhorou = (
            avaliacao["iou_medio"] > base["iou_medio"]
            or any(avaliacao[m] < base[m] for m in ("merges", "extras", "perdidos"))
        )
        if not avaliacao["bloqueios"] and nao_piora_iou and melhorou:
            elegiveis.append(nome)

    recomendado = baseline
    if elegiveis:
        recomendado = max(
            elegiveis,
            key=lambda nome: (
                avaliacoes[nome]["iou_medio"],
                -avaliacoes[nome]["perdidos"],
                -avaliacoes[nome]["merges"],
                -avaliacoes[nome]["extras"],
                nome,
            ),
        )
    return {
        "schema": 1,
        "baseline": baseline,
        "amostra": {
            "fontes": len(manual),
            "takes_editor": sum(len(v) for v in manual.values()),
            "duracao_editor_s": round(sum(b - a for v in manual.values() for a, b in v), 3),
        },
        "avaliacoes": avaliacoes,
        "comparacoes": comparacoes,
        "recomendado": recomendado,
        "comparacao": comparacoes[recomendado],
    }


def avaliar_deltas(amostras, deltas_por_candidato, baseline="baseline"):
    """Roda o coalescedor sobre análises em memória; não decodifica mídia."""
    if not isinstance(deltas_por_candidato, dict) or baseline not in deltas_por_candidato:
        raise ValueError("as opções de deltas precisam incluir o baseline")
    candidatos = {nome: {} for nome in deltas_por_candidato}
    for amostra in amostras or []:
        fonte = str(amostra.get("fonte_id") or amostra.get("fonteId") or "").strip()
        fluxo = amostra.get("fluxo")
        shots = amostra.get("shots")
        if not fonte or not isinstance(fluxo, dict) or not isinstance(shots, (list, tuple)):
            raise ValueError("avaliar deltas exige fonte_id, fluxo e shots em cada amostra")
        for nome, deltas in deltas_por_candidato.items():
            preset = load_preset("bruto", deltas=deltas)
            todos = montar_takes(fluxo, shots, preset)
            aceitos = [
                take for take in todos
                if julgar(take, preset, blur=None)["veredito"] == "bom"
            ]
            candidatos[nome][fonte] = {"todos": todos, "aceitos": aceitos}

    resultado = avaliar_candidatos(amostras, candidatos, baseline=baseline)
    resultado["deltas_por_candidato"] = deepcopy(deltas_por_candidato)
    resultado["deltas_recomendados"] = deepcopy(
        deltas_por_candidato[resultado["recomendado"]])
    return resultado


def criar_perfil_versionado(projeto_id, perfil_id, revisao, deltas,
                            avaliacao, candidato=None):
    """Materializa os deltas confirmáveis pela F13b sem copiar o preset bruto."""
    if not isinstance(avaliacao, dict):
        raise ValueError("a avaliação antes/depois é obrigatória")
    baseline = avaliacao.get("baseline")
    candidato = candidato or avaliacao.get("recomendado")
    avaliacoes = avaliacao.get("avaliacoes") or {}
    if baseline not in avaliacoes or candidato not in avaliacoes:
        raise ValueError("a avaliação não contém baseline e candidato")
    depois = avaliacoes[candidato]
    if depois.get("bloqueios"):
        raise ValueError("o candidato tem bloqueios de merge, extra ou perdido")
    perfil = {
        "schema": 1,
        "id": perfil_id,
        "projeto_id": projeto_id,
        "revisao": revisao,
        "preset_base": "bruto",
        "deltas": deepcopy(deltas),
        "avaliacao": {
            "baseline": baseline,
            "candidato": candidato,
            "amostra": deepcopy(avaliacao.get("amostra") or {}),
            "antes": deepcopy(avaliacoes[baseline]),
            "depois": deepcopy(depois),
            "comparacao": _comparar(avaliacoes[baseline], depois),
        },
    }
    return normalizar_perfil_decupagem(perfil, projeto_id=projeto_id)
