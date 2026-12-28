# -*- coding: utf-8 -*-
"""Particao musical por evento e identidade das ancoras do Diretor.

Modulo puro: nao le disco, nao conhece CEP e nao muta o pool recebido. O modo
misturado nao passa por ele, preservando o caminho historico byte a byte.
"""
from __future__ import annotations

import copy
import math
from typing import Any, Iterable


def normalizar_ordem(ordem: Iterable[str], disponiveis: Iterable[str]):
    """Remove referencias mortas, deduplica e anexa eventos novos na ordem atual."""
    existentes = [str(nome) for nome in disponiveis if str(nome)]
    existentes_set = set(existentes)
    saida, ausentes, vistos = [], [], set()
    for nome in ordem or []:
        nome = str(nome)
        if not nome or nome in vistos:
            continue
        vistos.add(nome)
        if nome in existentes_set:
            saida.append(nome)
        else:
            ausentes.append(nome)
    for nome in existentes:
        if nome not in vistos:
            saida.append(nome)
            vistos.add(nome)
    return saida, ausentes


def _campo(take: Any, nome: str, default=None):
    if isinstance(take, dict):
        return take.get(nome, default)
    if nome == "_evento":
        extra = getattr(take, "extra", None) or {}
        return extra.get("evento", default)
    if nome == "orig":
        return getattr(take, "src", default)
    if nome == "in":
        return getattr(take, "janela_in_s", default)
    if nome == "out":
        inicio = getattr(take, "janela_in_s", None)
        duracao = getattr(take, "dur_s", None)
        return inicio + duracao if inicio is not None and duracao is not None else default
    return getattr(take, nome, default)


def evento_do_take(take: Any) -> str:
    return str(_campo(take, "_evento", "") or "")


def agrupar_pool(pool: Iterable[Any], ordem: Iterable[str]):
    """Agrupa sem reordenar o interior de cada evento."""
    grupos = []
    for nome in ordem or []:
        itens = [take for take in pool if evento_do_take(take) == str(nome)]
        if itens:
            grupos.append((str(nome), itens))
    return grupos


def _duracao_material(take: Any) -> float:
    try:
        return max(0.0, float(_campo(take, "out")) - float(_campo(take, "in")))
    except (TypeError, ValueError):
        return 0.0


def _batida_mais_proxima(alvo: float, bpm: float, fase_s: float) -> float:
    periodo = 60.0 / bpm
    indice = round((alvo - fase_s) / periodo)
    return fase_s + indice * periodo


def planejar_blocos(
    duracao_s: float,
    grupos: Iterable[tuple[str, list[Any]]],
    *,
    bpm: float,
    fase_s: float = 0.0,
    momentos_musicais: Iterable[dict[str, Any]] | None = None,
):
    """Fatia a duracao pelo material e aproxima cada fronteira da musica.

    Drop/virada vence quando esta a no maximo um compasso do ponto proporcional;
    sem candidato nessa janela, a fronteira cai na batida mais proxima.
    """
    duracao = max(0.0, float(duracao_s or 0.0))
    bpm = float(bpm or 0.0)
    if duracao <= 0 or bpm <= 0 or not math.isfinite(bpm):
        return []
    grupos = [(str(nome), list(itens)) for nome, itens in grupos if itens]
    if not grupos:
        return []
    if len(grupos) == 1:
        return [{"evento": grupos[0][0], "inicio": 0.0, "fim": duracao,
                 "fronteira": "fim", "material_s": sum(
                     _duracao_material(t) for t in grupos[0][1])}]
    pesos = [sum(_duracao_material(t) for t in itens) for _, itens in grupos]
    pesos = [peso if peso > 1e-9 else float(len(grupos[i][1]))
             for i, peso in enumerate(pesos)]
    total = sum(pesos)
    # Quando o conjunto inteiro cobre a duração pedida, uma virada musical não
    # pode inflar um bloco além de todo o material único daquele evento. O tempo
    # recusado fica disponível aos blocos seguintes. Se nem o conjunto inteiro
    # cobre a obra, mantemos a divisão proporcional e o gate de cobertura dará o
    # erro honesto depois, em vez de inventar uma partição impossível.
    capacidade_suficiente = total + 1e-9 >= duracao
    periodo = 60.0 / bpm
    tolerancia = 4.0 * periodo
    momentos = []
    for item in momentos_musicais or []:
        try:
            tempo = float(item.get("t"))
        except (AttributeError, TypeError, ValueError):
            continue
        if math.isfinite(tempo) and 0 < tempo < duracao:
            momentos.append({"t": tempo, "tipo": str(item.get("tipo") or "virada")})

    fronteiras = []
    acumulado = 0.0
    anterior = 0.0
    for indice, peso in enumerate(pesos[:-1]):
        acumulado += peso
        alvo = duracao * acumulado / total
        restante = len(pesos) - indice - 1
        minimo = anterior + periodo
        maximo = duracao - restante * periodo
        minimo_musical, maximo_musical = minimo, maximo
        proximos_sem_capacidade = [
            m for m in momentos
            if minimo_musical <= m["t"] <= maximo_musical
            and abs(m["t"] - alvo) <= tolerancia + 1e-9
        ]
        if proximos_sem_capacidade:
            fronteira_sem_capacidade = min(
                proximos_sem_capacidade,
                key=lambda m: (abs(m["t"] - alvo), m["t"]),
            )["t"]
        else:
            fronteira_sem_capacidade = min(
                max(_batida_mais_proxima(alvo, bpm, fase_s), minimo_musical),
                maximo_musical,
            )
        maximo_capacidade = None
        if capacidade_suficiente:
            minimo_capacidade = duracao - sum(pesos[indice + 1:])
            maximo_capacidade = anterior + peso
            minimo = max(anterior, minimo, minimo_capacidade)
            maximo = min(maximo, maximo_capacidade)
            if maximo < minimo:
                # Evento menor que uma batida: capacidade física vence o piso
                # musical; a fronteira continua contígua e sem repetição.
                limite_curto = max(anterior, min(duracao, maximo_capacidade))
                minimo = maximo = limite_curto
        proximos = [m for m in momentos if minimo <= m["t"] <= maximo
                    and abs(m["t"] - alvo) <= tolerancia + 1e-9]
        if proximos:
            escolhido = min(proximos, key=lambda m: (abs(m["t"] - alvo), m["t"]))
            tempo, tipo = escolhido["t"], escolhido["tipo"]
        else:
            tempo = _batida_mais_proxima(alvo, bpm, fase_s)
            tempo = min(max(tempo, minimo), maximo)
            tipo = "batida"
        tempo = round(tempo, 6)
        encolheu = bool(
            capacidade_suficiente
            and maximo_capacidade is not None
            and fronteira_sem_capacidade > maximo_capacidade + 1e-9
        )
        fronteiras.append((tempo, tipo, encolheu))
        anterior = tempo

    saida, inicio = [], 0.0
    for indice, (nome, itens) in enumerate(grupos):
        if indice < len(fronteiras):
            fim, tipo, encolheu = fronteiras[indice]
        else:
            fim, tipo, encolheu = duracao, "fim", False
        bloco = {"evento": nome, "inicio": round(inicio, 6),
                 "fim": round(fim, 6), "fronteira": tipo,
                 "material_s": round(pesos[indice], 6)}
        if encolheu:
            bloco["aviso"] = (
                f"o bloco '{nome}' encolheu para {fim - inicio:.2f}s porque "
                f"tinha apenas {pesos[indice]:.2f}s de material unico; "
                "o tempo restante foi devolvido aos blocos seguintes"
            )
        saida.append(bloco)
        inicio = fim
    return saida


def _norm_path(valor: Any) -> str:
    return str(valor or "").replace("\\", "/").casefold()


def resolver_ancoras(ancoras: Iterable[dict[str, Any]], pool: Iterable[Any], *, n_drops: int):
    """Resolve a identidade forte orig+in; entradas posteriores sobrescrevem o drop."""
    pool = list(pool)
    fixadas, avisos = {}, []
    for ancora in ancoras or []:
        if not isinstance(ancora, dict):
            avisos.append("uma ancora veio em formato invalido e foi ignorada")
            continue
        try:
            drop = int(ancora.get("drop"))
        except (TypeError, ValueError):
            avisos.append("uma ancora veio sem numero de drop e foi ignorada")
            continue
        if drop < 0 or drop >= int(n_drops):
            avisos.append(f"a ancora do drop {drop + 1} nao existe mais e foi ignorada")
            continue
        try:
            inicio = float(ancora.get("in"))
        except (TypeError, ValueError):
            avisos.append(f"a ancora do drop {drop + 1} veio sem ponto de entrada")
            continue
        orig = _norm_path(ancora.get("orig"))
        evento = str(ancora.get("acervo") or "")
        candidatos = []
        for take in pool:
            if orig != _norm_path(_campo(take, "orig")):
                continue
            if abs(float(_campo(take, "in", -1e9)) - inicio) > 1e-4:
                continue
            evento_take = evento_do_take(take)
            if evento and evento_take and evento_take != evento:
                continue
            candidatos.append(take)
        if not candidatos:
            nome = evento or str(ancora.get("orig") or "take")
            avisos.append(f"a ancora do drop {drop + 1} ({nome}) saiu do pool e foi ignorada")
            continue
        fixadas[drop] = candidatos[-1]
    return fixadas, avisos


def _tempo(item: Any) -> float | None:
    valor = item.get("t") if isinstance(item, dict) else item
    try:
        numero = float(valor)
    except (TypeError, ValueError):
        return None
    return numero if math.isfinite(numero) else None


def filtrar_ancoras_por_bloco(fixadas: dict[int, Any], drops: Iterable[Any],
                              blocos: Iterable[dict[str, Any]]):
    """Recusa nominalmente pins cujo take pertence a outro bloco no tempo do drop."""
    drops, blocos = list(drops or []), list(blocos or [])
    validas, avisos = {}, []
    for indice, take in (fixadas or {}).items():
        tempo = _tempo(drops[indice]) if 0 <= int(indice) < len(drops) else None
        bloco = next((item for item in blocos
                      if tempo is not None
                      and float(item["inicio"]) - 1e-9 <= tempo
                      < float(item["fim"]) - 1e-9), None)
        if bloco is None and tempo is not None and blocos:
            ultimo = blocos[-1]
            if abs(tempo - float(ultimo["fim"])) <= 1e-9:
                bloco = ultimo
        evento_take = evento_do_take(take)
        evento_bloco = str((bloco or {}).get("evento") or "")
        if bloco is not None and evento_take and evento_bloco != evento_take:
            avisos.append(
                f"a ancora do drop {int(indice) + 1} pertence ao acervo "
                f"'{evento_take}', mas esse drop cai no bloco '{evento_bloco}'; "
                "a escolha foi ignorada")
            continue
        validas[int(indice)] = take
    return validas, avisos


def fatiar_musica(musica: dict[str, Any], inicio_s: float, fim_s: float):
    """Recorta metadados musicais e devolve mapa drop-global -> drop-local."""
    inicio, fim = float(inicio_s), float(fim_s)
    if not fim > inicio:
        raise ValueError("fatia musical precisa ter fim maior que inicio")
    fatia = copy.deepcopy(musica or {})
    fatia["dur_s"] = round(fim - inicio, 6)
    bpm = float(fatia.get("bpm") or 0.0)
    if bpm > 0:
        periodo = 60.0 / bpm
        fatia["fase_s"] = round((float(fatia.get("fase_s") or 0.0) - inicio) % periodo, 6)

    drops_brutos = fatia.get("drops")
    if not isinstance(drops_brutos, list):
        drops_brutos = [fatia["drop_s"]] if fatia.get("drop_s") is not None else []
    drops, indices = [], {}
    for global_idx, item in enumerate(drops_brutos):
        tempo = _tempo(item)
        if tempo is None or not (inicio <= tempo < fim):
            continue
        novo = copy.deepcopy(item) if isinstance(item, dict) else tempo
        if isinstance(novo, dict):
            novo["t"] = round(tempo - inicio, 6)
        else:
            novo = round(tempo - inicio, 6)
        indices[global_idx] = len(drops)
        drops.append(novo)
    fatia["drops"] = drops
    fatia["drop_s"] = (_tempo(drops[0]) if drops else None)

    fills = []
    for item in fatia.get("fills") or []:
        tempo = _tempo(item)
        if tempo is None or not (inicio <= tempo < fim):
            continue
        novo = copy.deepcopy(item) if isinstance(item, dict) else tempo
        if isinstance(novo, dict):
            novo["t"] = round(tempo - inicio, 6)
        else:
            novo = round(tempo - inicio, 6)
        fills.append(novo)
    fatia["fills"] = fills

    secoes = {}
    for nome, faixa in (fatia.get("secoes") or {}).items():
        if not isinstance(faixa, (list, tuple)) or len(faixa) != 2:
            continue
        a = max(inicio, float(faixa[0]))
        b = min(fim, float(faixa[1]))
        if b > a:
            secoes[nome] = [round(a - inicio, 6), round(b - inicio, 6)]
    fatia["secoes"] = secoes
    return fatia, indices
