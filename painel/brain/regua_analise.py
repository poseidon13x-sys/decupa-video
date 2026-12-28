"""Regua de regressao comportamental da analise do DECUPA.VIDEO.

O snapshot guarda o comportamento observavel de cada fonte. A comparacao trata
cercas, takes, rotulo de movimento, amostragem e conjunto entregue como JUIZES.
As features e8 sao somente SENTINELAS: podem gerar aviso, nunca esconder uma
mudanca de saida nem reprovar sozinhas.

Convencao unica deste modulo: ``corte`` e a fronteira INTERIOR entre duas cenas.
Os extremos do arquivo nao contam como cortes.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import importlib.metadata
import json
import math
import os
from pathlib import Path
import platform
import statistics
import subprocess
import sys
from typing import Any

# O painel e o comando de campo executam este arquivo por caminho absoluto.
# Nesse modo, Python põe apenas ``brain/`` no sys.path; inclua a raiz antes dos
# imports do pacote, como os outros entrypoints do projeto já fazem.
RAIZ_REPO = Path(__file__).resolve().parents[1]
if str(RAIZ_REPO) not in sys.path:
    sys.path.insert(0, str(RAIZ_REPO))

from brain.regua_cobertura import (
    avaliar,
    casar_cortes,
    contido,
    cortes_particao,
)
from brain.util.ffmpeg import pasta_ffmpeg_do_runtime, resolver_ffmpeg


SCHEMA_SNAPSHOT = "decupa.regua-analise.snapshot/v1"
SCHEMA_COMPARACAO = "decupa.regua-analise.comparacao/v1"
CONVENCAO_CORTE = "fronteira_interior"
FEATURES = ("mag", "blur", "regvar", "fracao_estatica")
EXTENSOES_VIDEO = {".mov", ".mp4", ".mxf", ".m4v", ".avi"}
AMBIENTE_ROTA = (
    "DECUPAR_CACHE_ANALISE",
    "DECUPAR_CORTE_MIN_FRAMES",
    "DECUPAR_CORTE_MIN_SEG",
    "DECUPAR_CORTES",
    "DECUPAR_FLOW_GRAB",
    "DECUPAR_FUSAO",
    "DECUPAR_HWACCEL",
    "DECUPAR_HW_CONC",
    "DECUPAR_LEITOR",
    "DECUPAR_PRORES_HW",
    "DECUPAR_PROC_CONC",
    "DECUPAR_PROXY_CONC",
    "DECUPAR_TILE_HW",
)


class ErroRegua(ValueError):
    """Entrada de campo incompleta, com mensagem que o editor consegue agir."""


def _agora() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _versao_pacote(nome: str) -> str:
    try:
        return importlib.metadata.version(nome)
    except importlib.metadata.PackageNotFoundError:
        return "nao_encontrado"


def _commit_atual() -> str:
    try:
        resultado = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=RAIZ_REPO,
            check=False,
            capture_output=True,
            text=True,
            timeout=5,
        )
        return resultado.stdout.strip() if resultado.returncode == 0 else "desconhecido"
    except (OSError, subprocess.SubprocessError):
        return "desconhecido"


def _modelo_e8() -> str:
    for nome in ("e8_modelo_v2.json", "e8_modelo.json"):
        caminho = RAIZ_REPO / "calibra" / nome
        if caminho.is_file():
            resumo = hashlib.sha256(caminho.read_bytes()).hexdigest()[:16]
            return f"{nome}:{resumo}"
    return "nao_encontrado"


def _ffmpeg_info() -> dict[str, str]:
    caminho = resolver_ffmpeg()
    arquivo = Path(caminho).expanduser()
    existe = arquivo.is_file()
    absoluto = str(arquivo.resolve()) if existe else caminho
    override = os.environ.get("DECUPA_FFMPEG") or os.environ.get("VIBE_FFMPEG")
    if override and existe and os.path.normcase(os.path.abspath(override)) == os.path.normcase(absoluto):
        origem = "override"
    elif existe:
        runtime = os.path.normcase(os.path.abspath(pasta_ffmpeg_do_runtime()))
        try:
            no_runtime = os.path.commonpath([runtime, os.path.normcase(absoluto)]) == runtime
        except ValueError:
            no_runtime = False
        origem = "runtime_privado" if no_runtime else "path"
    else:
        origem = "nao_encontrado"

    versao = "nao_encontrado"
    try:
        resultado = subprocess.run(
            [absoluto, "-version"],
            check=False,
            capture_output=True,
            text=True,
            timeout=5,
        )
        primeira = next((linha.strip() for linha in resultado.stdout.splitlines() if linha.strip()), "")
        if resultado.returncode == 0 and primeira:
            versao = primeira
    except (OSError, subprocess.SubprocessError):
        pass
    return {"caminho": absoluto, "origem": origem, "versao": versao}


def _ambiente_decupa() -> dict[str, str]:
    return {nome: os.environ[nome] for nome in AMBIENTE_ROTA if nome in os.environ}


def _carimbo(**extras: Any) -> dict[str, Any]:
    try:
        import cv2
        cv2_versao = cv2.__version__
    except Exception:
        cv2_versao = "nao_encontrado"
    dados = {
        "gerado_em": _agora(),
        "maquina": platform.node() or "sem_nome",
        "plataforma": {
            "sistema": platform.system(),
            "versao": platform.release(),
            "arquitetura": platform.machine(),
            "python": platform.python_version(),
        },
        "versoes": {
            "cv2": cv2_versao,
            "scenedetect": _versao_pacote("scenedetect"),
        },
        "ffmpeg": _ffmpeg_info(),
        "ambiente_decupa": _ambiente_decupa(),
        "commit": _commit_atual(),
        "convencao_corte": CONVENCAO_CORTE,
        "modelo_e8": _modelo_e8(),
    }
    dados.update(extras)
    return dados


def escrever_json(caminho: str | os.PathLike[str], dados: dict[str, Any]) -> None:
    """Grava UTF-8 de forma atomica, sem deixar meio laudo em caso de falha."""
    destino = Path(caminho)
    destino.parent.mkdir(parents=True, exist_ok=True)
    temporario = destino.with_name(destino.name + f".{os.getpid()}.tmp")
    try:
        temporario.write_text(
            json.dumps(dados, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
            encoding="utf-8",
        )
        os.replace(temporario, destino)
    finally:
        if temporario.exists():
            temporario.unlink()


def ler_json(caminho: str | os.PathLike[str], rotulo: str = "laudo") -> dict[str, Any]:
    try:
        dados = json.loads(Path(caminho).read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise ErroRegua(f"Não encontrei o {rotulo}: {caminho}") from exc
    except (OSError, json.JSONDecodeError) as exc:
        raise ErroRegua(f"Não consegui ler o {rotulo}: {caminho} ({exc})") from exc
    if not isinstance(dados, dict):
        raise ErroRegua(f"O {rotulo} precisa ser um objeto JSON: {caminho}")
    return dados


def carregar_limites(valor: Any) -> dict[str, float]:
    """Normaliza o laudo do pre-passo da Fatia 2 em um limite por feature.

    Nao existe fallback numerico: sem arquivo/parametro, a sentinela apenas relata.
    """
    if valor is None or valor == "":
        return {}
    if isinstance(valor, (str, os.PathLike)):
        bruto = ler_json(valor, "arquivo de limites")
    elif isinstance(valor, dict):
        bruto = valor
    else:
        raise ErroRegua("Os limites de features precisam vir de um arquivo JSON ou objeto.")
    for chave in ("limites_features", "features", "limites"):
        if isinstance(bruto.get(chave), dict):
            bruto = bruto[chave]
            break
    limites: dict[str, float] = {}
    for feature in FEATURES:
        entrada = bruto.get(feature)
        if isinstance(entrada, dict):
            entrada = next(
                (entrada.get(k) for k in
                 ("limite_percentual", "max_desvio_percentual", "limite", "percentual")
                 if entrada.get(k) is not None),
                None,
            )
        if entrada is None:
            continue
        try:
            limite = float(entrada)
        except (TypeError, ValueError) as exc:
            raise ErroRegua(f"O limite de {feature} não é um número válido.") from exc
        if not math.isfinite(limite) or limite < 0:
            raise ErroRegua(f"O limite de {feature} precisa ser um percentual positivo.")
        limites[feature] = limite
    return limites


def _chave_fonte(fonte: dict[str, Any]) -> str:
    fonte_id = str(fonte.get("fonte_id") or fonte.get("id") or fonte.get("arquivo") or "sem_fonte")
    janela = str(fonte.get("janela_chave") or "arquivo_inteiro")
    return str(fonte.get("chave") or f"{fonte_id}::{janela}")


def _indexar_fontes(snapshot: dict[str, Any], lado: str) -> tuple[dict[str, dict[str, Any]], list[str]]:
    fontes = snapshot.get("fontes")
    if not isinstance(fontes, list):
        return {}, [f"O snapshot {lado} não tem uma lista de fontes."]
    indice: dict[str, dict[str, Any]] = {}
    erros: list[str] = []
    for pos, fonte in enumerate(fontes):
        if not isinstance(fonte, dict):
            erros.append(f"A fonte {pos + 1} do snapshot {lado} está ilegível.")
            continue
        chave = _chave_fonte(fonte)
        if chave in indice:
            erros.append(f"A fonte {chave} aparece duas vezes no snapshot {lado}.")
            continue
        indice[chave] = fonte
    return indice, erros


def _quase_igual(a: Any, b: Any) -> bool:
    try:
        return math.isclose(float(a), float(b), rel_tol=0.0, abs_tol=1e-12)
    except (TypeError, ValueError):
        return False


def _comparar_amostragem(
    atual: dict[str, Any], nova: dict[str, Any], erros: list[str]
) -> dict[str, Any]:
    a = atual.get("amostragem") if isinstance(atual.get("amostragem"), dict) else {}
    b = nova.get("amostragem") if isinstance(nova.get("amostragem"), dict) else {}
    ia = list(a.get("frame_index") or [])
    ib = list(b.get("frame_index") or [])
    qa = int(a.get("quantidade", len(ia)) or 0)
    qb = int(b.get("quantidade", len(ib)) or 0)
    if not ia:
        erros.append("A série atual está vazia; não dá para conferir a amostragem.")
    if not ib:
        erros.append("A série nova está vazia; não dá para conferir a amostragem.")
    if qa != len(ia):
        erros.append("A quantidade declarada da série atual não bate com os quadros guardados.")
    if qb != len(ib):
        erros.append("A quantidade declarada da série nova não bate com os quadros guardados.")
    quantidade_igual = qa == qb == len(ia) == len(ib) and bool(ia)
    fps_igual = _quase_igual(a.get("fps_amostra"), b.get("fps_amostra"))
    indices_iguais = ia == ib and bool(ia)
    if not quantidade_igual:
        erros.append("A quantidade de amostras mudou; o leitor não reproduziu a mesma série.")
    if not fps_igual:
        erros.append("O fps de amostragem mudou; a comparação exige o mesmo valor exato.")
    if not indices_iguais:
        erros.append("Os frame_index mudaram; a amostragem precisa ser idêntica.")
    return {
        "aprovada": quantidade_igual and fps_igual and indices_iguais,
        "quantidade_atual": qa,
        "quantidade_nova": qb,
        "quantidade_igual": quantidade_igual,
        "fps_amostra_atual": a.get("fps_amostra"),
        "fps_amostra_nova": b.get("fps_amostra"),
        "fps_amostra_igual": fps_igual,
        "frame_index_iguais": indices_iguais,
    }


def _interiores(intervalos: Any) -> list[float]:
    validos = []
    for par in intervalos or []:
        if isinstance(par, (list, tuple)) and len(par) >= 2:
            validos.append((float(par[0]), float(par[1])))
    pontos = cortes_particao(validos)
    if len(pontos) < 2:
        return []
    return [p for p in pontos if pontos[0] + 1e-9 < p < pontos[-1] - 1e-9]


def _pares_pontos(a: list[float], b: list[float], tau: float) -> list[tuple[int, int, float]]:
    candidatos = sorted(
        (abs(x - y), ai, bi)
        for ai, x in enumerate(a)
        for bi, y in enumerate(b)
        if abs(x - y) <= tau + 1e-9
    )
    usados_a: set[int] = set()
    usados_b: set[int] = set()
    pares: list[tuple[int, int, float]] = []
    for distancia, ai, bi in candidatos:
        if ai in usados_a or bi in usados_b:
            continue
        usados_a.add(ai)
        usados_b.add(bi)
        pares.append((ai, bi, distancia))
    return pares


def _comparar_cercas(
    atual: dict[str, Any], nova: dict[str, Any], tau: float, fps: float, erros: list[str]
) -> dict[str, Any]:
    a = _interiores(atual.get("cercas"))
    b = _interiores(nova.get("cercas"))
    matches, splits, merges = casar_cortes(a, b, tau=tau)
    # O casamento tolerado decide o gate; o casamento sem teto existe só para
    # dizer ao editor QUANTO a fronteira desviou quando reprova.
    pares_diagnostico = _pares_pontos(a, b, float("inf"))
    contagem_igual = len(a) == len(b)
    dentro = contagem_igual and matches == len(a) == len(b)
    maior_s = max((p[2] for p in pares_diagnostico), default=0.0)
    if not contagem_igual:
        erros.append(
            f"A contagem de cortes mudou: eram {len(a)} e agora são {len(b)}."
        )
    elif not dentro:
        erros.append("Uma fronteira de corte saiu da tolerância de 1 frame.")
    return {
        "convencao": CONVENCAO_CORTE,
        "quantidade_atual": len(a),
        "quantidade_nova": len(b),
        "contagem_igual": contagem_igual,
        "casados": matches,
        "splits": splits,
        "merges": merges,
        "maior_desvio_segundos": round(maior_s, 9),
        # cortes_particao normaliza segundos a 6 casas; quatro casas em frames
        # evita que 1 frame apareça no laudo como 0,99999 por esse arredondamento.
        "maior_desvio_frames": round(maior_s * fps, 4),
        "tolerancia_frames": 1,
        "dentro_da_tolerancia": dentro,
    }


def _intervalo_take(take: dict[str, Any]) -> tuple[float, float]:
    return float(take.get("in", 0.0)), float(take.get("out", 0.0))


def _casar_takes(
    atuais: list[dict[str, Any]], novos: list[dict[str, Any]],
    contain_thr: float = 0.70, bloat: float = 2.0,
) -> list[tuple[int, int]]:
    candidatos = []
    for ai, atual in enumerate(atuais):
        g = _intervalo_take(atual)
        dur_g = g[1] - g[0]
        if dur_g <= 0:
            continue
        for bi, novo in enumerate(novos):
            t = _intervalo_take(novo)
            dur_t = t[1] - t[0]
            credito = contido(g, t)
            if credito >= contain_thr and dur_t <= bloat * dur_g + 1e-9:
                distancia = abs(g[0] - t[0]) + abs(g[1] - t[1])
                candidatos.append((-credito, distancia, ai, bi))
    candidatos.sort()
    usados_a: set[int] = set()
    usados_b: set[int] = set()
    pares: list[tuple[int, int]] = []
    for _credito, _distancia, ai, bi in candidatos:
        if ai in usados_a or bi in usados_b:
            continue
        usados_a.add(ai)
        usados_b.add(bi)
        pares.append((ai, bi))
    pares.sort()
    return pares


def _iou(a: tuple[float, float], b: tuple[float, float]) -> float:
    inter = max(0.0, min(a[1], b[1]) - max(a[0], b[0]))
    uniao = max(a[1], b[1]) - min(a[0], b[0])
    return inter / uniao if uniao > 0 else 0.0


def _comparar_takes(
    atual: dict[str, Any], nova: dict[str, Any], tau: float,
    erros: list[str],
) -> tuple[dict[str, Any], list[tuple[int, int]]]:
    a = list(atual.get("takes") or [])
    b = list(nova.get("takes") or [])
    pares = _casar_takes(a, b)
    particao_a = {_chave_fonte(atual): [_intervalo_take(t) for t in a]}
    particao_b = {_chave_fonte(atual): [_intervalo_take(t) for t in b]}
    cobertura = avaliar(particao_a, particao_b, contain_thr=0.70, bloat=2.0, tau=tau)
    desvios = []
    ious = []
    for ai, bi in pares:
        ia, ib = _intervalo_take(a[ai]), _intervalo_take(b[bi])
        desvios.extend((abs(ia[0] - ib[0]), abs(ia[1] - ib[1])))
        ious.append(_iou(ia, ib))
    contagem_igual = len(a) == len(b)
    todos_casados = len(pares) == len(a) == len(b)
    bordas_ok = todos_casados and all(d <= tau + 1e-9 for d in desvios)
    if not contagem_igual:
        erros.append(f"A contagem de takes mudou: eram {len(a)} e agora são {len(b)}.")
    if contagem_igual and not todos_casados:
        erros.append("Nem todos os takes encontraram o mesmo trecho na rota nova.")
    if todos_casados and not bordas_ok:
        erros.append("Uma borda de take saiu da tolerância de 1 frame.")
    saida = {
        "quantidade_atual": len(a),
        "quantidade_nova": len(b),
        "contagem_igual": contagem_igual,
        "casados": len(pares),
        "A_estrela": cobertura["A_estrela"],
        "iou_medio": round(statistics.fmean(ious), 9) if ious else (1.0 if not a and not b else 0.0),
        "splits": cobertura["splits"],
        "merges": cobertura["merges"],
        "trim_seconds": round(cobertura["trim_seconds"], 9),
        "boundary_recall": cobertura["boundary_recall"],
        "boundary_precision": cobertura["boundary_precision"],
        "maior_desvio_segundos": round(max(desvios, default=0.0), 9),
        "bordas_dentro_da_tolerancia": bordas_ok,
    }
    return saida, pares


def _comparar_motion_type(
    atual: dict[str, Any], nova: dict[str, Any], pares: list[tuple[int, int]],
    erros: list[str],
) -> dict[str, Any]:
    a = list(atual.get("takes") or [])
    b = list(nova.get("takes") or [])
    divergencias = []
    for ai, bi in pares:
        ta = a[ai].get("motion_type")
        tb = b[bi].get("motion_type")
        if ta != tb:
            divergencias.append({"take_atual": ai, "take_novo": bi, "atual": ta, "novo": tb})
    completos = len(pares) == len(a) == len(b)
    iguais = completos and not divergencias
    if divergencias:
        erros.append(f"O motion_type mudou em {len(divergencias)} take(s).")
    return {
        "comparados": len(pares),
        "iguais": iguais,
        "divergencias": divergencias,
    }


def _desvio_percentual(atual: float, novo: float) -> float | None:
    if atual == 0:
        return 0.0 if novo == 0 else None
    return abs(novo - atual) / abs(atual) * 100.0


def _comparar_features(
    atual: dict[str, Any], nova: dict[str, Any], limites: dict[str, float],
    erros: list[str], avisos: list[str],
) -> dict[str, Any]:
    a = atual.get("features") if isinstance(atual.get("features"), dict) else {}
    b = nova.get("features") if isinstance(nova.get("features"), dict) else {}
    saida = {}
    for feature in FEATURES:
        va, vb = a.get(feature), b.get(feature)
        if not isinstance(va, (int, float)) or not isinstance(vb, (int, float)):
            erros.append(f"A série da feature {feature} está vazia ou ausente.")
            saida[feature] = {
                "atual": va, "novo": vb, "desvio_percentual": None,
                "limite_percentual": limites.get(feature), "fora_do_limite": False,
                "status": "sem_dado",
            }
            continue
        desvio = _desvio_percentual(float(va), float(vb))
        limite = limites.get(feature)
        fora = limite is not None and (desvio is None or desvio > limite + 1e-12)
        if fora:
            avisos.append(
                f"A sentinela {feature} passou do limite medido; a saída continuou sendo o juiz."
            )
        saida[feature] = {
            "atual": va,
            "novo": vb,
            "desvio_percentual": None if desvio is None else round(desvio, 9),
            "limite_percentual": limite,
            "fora_do_limite": fora,
            "status": "fora_do_limite" if fora else ("dentro_do_limite" if limite is not None else "sem_limite"),
        }
    return saida


def _id_take(fonte_id: str, take: dict[str, Any], indice: int) -> str:
    return f"{fonte_id}@{float(take.get('in', 0.0)):.6f}-{float(take.get('out', 0.0)):.6f}#{indice}"


def _ordem_escolhidos(takes: list[dict[str, Any]]) -> list[int]:
    escolhidos = [i for i, t in enumerate(takes) if bool(t.get("escolhido"))]
    return sorted(
        escolhidos,
        key=lambda i: (
            takes[i].get("ordem_entrega") is None,
            takes[i].get("ordem_entrega") if takes[i].get("ordem_entrega") is not None else i,
            i,
        ),
    )


def _comparar_entrega(
    atual: dict[str, Any], nova: dict[str, Any], pares: list[tuple[int, int]],
    modelo_igual: bool, erros: list[str], avisos: list[str],
) -> dict[str, Any]:
    a = list(atual.get("takes") or [])
    b = list(nova.get("takes") or [])
    disponivel_a = bool(atual.get("entrega_disponivel", any("escolhido" in t for t in a)))
    disponivel_b = bool(nova.get("entrega_disponivel", any("escolhido" in t for t in b)))
    if not disponivel_a or not disponivel_b:
        if disponivel_a != disponivel_b:
            erros.append("A entrega está disponível em uma rota e ausente na outra.")
        return {
            "comparada": False,
            "motivo": "a rodada não guardou a seleção final nas duas rotas",
            "disponivel_atual": disponivel_a,
            "disponivel_novo": disponivel_b,
            "conjunto_igual": None,
            "ordem_igual": None,
            "escolhidos_atual": [],
            "escolhidos_novo": [],
            "saíram": [],
            "entraram": [],
            "posicoes_atual": {},
            "posicoes_novo": {},
            "notas_comparaveis": False,
            "notas": [],
        }
    fonte_id = str(atual.get("fonte_id") or atual.get("id") or "fonte")
    mapa_b_a = {bi: ai for ai, bi in pares}
    ordem_a = _ordem_escolhidos(a)
    ordem_b_bruta = _ordem_escolhidos(b)
    set_a = set(ordem_a)
    set_b = {mapa_b_a.get(bi, f"novo:{bi}") for bi in ordem_b_bruta}
    conjunto_igual = set_a == set_b
    if not conjunto_igual:
        erros.append("O conjunto de takes escolhidos para a entrega mudou.")
    posicoes_a = {
        ai: (a[ai].get("ordem_entrega") if a[ai].get("ordem_entrega") is not None else pos)
        for pos, ai in enumerate(ordem_a)
    }
    posicoes_b = {
        mapa_b_a.get(bi, f"novo:{bi}"): (
            b[bi].get("ordem_entrega") if b[bi].get("ordem_entrega") is not None else pos
        )
        for pos, bi in enumerate(ordem_b_bruta)
    }
    ordem_igual = conjunto_igual and posicoes_a == posicoes_b
    if conjunto_igual and not ordem_igual:
        avisos.append("A ordem dos takes escolhidos mudou; confira o ranking no laudo.")
    notas = []
    if modelo_igual:
        for ai, bi in pares:
            va, vb = a[ai].get("nota"), b[bi].get("nota")
            if not isinstance(va, (int, float)) or not isinstance(vb, (int, float)):
                continue
            rel = _desvio_percentual(float(va), float(vb))
            notas.append({
                "take_atual": ai,
                "take_novo": bi,
                "atual": va,
                "novo": vb,
                "delta_absoluto": round(float(vb) - float(va), 9),
                "delta_percentual": None if rel is None else round(rel, 9),
            })
    else:
        avisos.append("As notas não foram comparadas porque o modelo e8 mudou.")
    sairam = sorted(set_a - {x for x in set_b if isinstance(x, int)})
    entraram_indices = {x for x in set_b if isinstance(x, int) and x not in set_a}
    entraram = []
    for bi in ordem_b_bruta:
        ai = mapa_b_a.get(bi)
        if ai in entraram_indices or ai is None:
            entraram.append(_id_take(fonte_id, b[bi], bi))
    return {
        "comparada": True,
        "motivo": "comparada",
        "disponivel_atual": True,
        "disponivel_novo": True,
        "conjunto_igual": conjunto_igual,
        "ordem_igual": ordem_igual,
        "escolhidos_atual": [_id_take(fonte_id, a[i], i) for i in ordem_a],
        "escolhidos_novo": [_id_take(fonte_id, b[i], i) for i in ordem_b_bruta],
        "saíram": [_id_take(fonte_id, a[i], i) for i in sairam],
        "entraram": entraram,
        "posicoes_atual": {str(k): v for k, v in posicoes_a.items()},
        "posicoes_novo": {str(k): v for k, v in posicoes_b.items()},
        "notas_comparaveis": modelo_igual,
        "notas": notas,
    }


def _comparar_vlm(
    atual: dict[str, Any], nova: dict[str, Any], gate_ativo: bool,
    erros: list[str], avisos: list[str],
) -> dict[str, Any]:
    a = atual.get("vlm") if isinstance(atual.get("vlm"), dict) else {}
    b = nova.get("vlm") if isinstance(nova.get("vlm"), dict) else {}
    comparavel = bool(a.get("comparavel") and b.get("comparavel"))
    if not comparavel:
        motivo = a.get("motivo") or b.get("motivo") or "sem respostas guardadas nas duas rotas"
        return {"comparavel": False, "igual": None, "gate_ativo": gate_ativo, "motivo": motivo}
    resposta_a = a.get("resposta", a.get("valor"))
    resposta_b = b.get("resposta", b.get("valor"))
    igual = resposta_a == resposta_b
    if not igual:
        mensagem = "A resposta do julgamento visual mudou entre as rotas."
        (erros if gate_ativo else avisos).append(mensagem)
    return {
        "comparavel": True,
        "igual": igual,
        "gate_ativo": gate_ativo,
        "atual": resposta_a,
        "novo": resposta_b,
        "motivo": "comparado",
    }


def _comparar_custos(a: Any, b: Any) -> dict[str, Any]:
    da = a if isinstance(a, dict) else {}
    db = b if isinstance(b, dict) else {}
    ea = da.get("estagios_ms") if isinstance(da.get("estagios_ms"), dict) else da
    eb = db.get("estagios_ms") if isinstance(db.get("estagios_ms"), dict) else db
    estagios = {}
    for nome in sorted(set(ea) | set(eb)):
        va, vb = ea.get(nome), eb.get(nome)
        ganho = None
        if isinstance(va, (int, float)) and va:
            ganho = (float(va) - float(vb or 0)) / float(va) * 100.0
        estagios[nome] = {
            "atual_ms": va,
            "novo_ms": vb,
            "delta_ms": (float(vb) - float(va)) if isinstance(va, (int, float)) and isinstance(vb, (int, float)) else None,
            "ganho_percentual": None if ganho is None else round(ganho, 6),
        }
    return {"estagios": estagios}


def _fonte_ausente(chave: str, fonte: dict[str, Any] | None, lado: str) -> dict[str, Any]:
    fonte = fonte or {}
    erro = f"Não encontrei a fonte {chave} no snapshot {lado}; não dá para comparar."
    return {
        "chave": chave,
        "fonte_id": fonte.get("fonte_id") or fonte.get("id"),
        "janela_chave": fonte.get("janela_chave") or "arquivo_inteiro",
        "aprovado": False,
        "amostragem": {}, "cercas": {}, "takes": {}, "motion_type": {},
        "features": {}, "entrega": {}, "vlm": {}, "custos": {},
        "avisos": [], "erros": [erro],
    }


def _comparar_fonte(
    atual: dict[str, Any], nova: dict[str, Any], limites: dict[str, float],
    modelo_igual: bool, gate_vlm: bool,
) -> dict[str, Any]:
    erros: list[str] = []
    avisos: list[str] = []
    chave = _chave_fonte(atual)
    fps = float(atual.get("fps_video") or nova.get("fps_video") or 0.0)
    if fps <= 0:
        erros.append("O fps do vídeo não está disponível; não dá para medir 1 frame.")
        fps = 1.0
    tau = 1.0 / fps
    amostragem = _comparar_amostragem(atual, nova, erros)
    cercas = _comparar_cercas(atual, nova, tau, fps, erros)
    takes, pares = _comparar_takes(atual, nova, tau, erros)
    motion = _comparar_motion_type(atual, nova, pares, erros)
    features = _comparar_features(atual, nova, limites, erros, avisos)
    entrega = _comparar_entrega(atual, nova, pares, modelo_igual, erros, avisos)
    vlm = _comparar_vlm(atual, nova, gate_vlm, erros, avisos)
    return {
        "chave": chave,
        "fonte_id": atual.get("fonte_id") or atual.get("id"),
        "janela_chave": atual.get("janela_chave") or "arquivo_inteiro",
        "aprovado": not erros,
        "amostragem": amostragem,
        "cercas": cercas,
        "takes": takes,
        "motion_type": motion,
        "features": features,
        "entrega": entrega,
        "vlm": vlm,
        "custos": _comparar_custos(atual.get("custos"), nova.get("custos")),
        "avisos": avisos,
        "erros": erros,
    }


def comparar_snapshots(
    atual: dict[str, Any],
    novo: dict[str, Any],
    limites_features: Any = None,
    gate_vlm: bool = False,
) -> dict[str, Any]:
    """Compara dois snapshots e devolve o laudo estavel consumido pelas fatias."""
    limites = carregar_limites(limites_features)
    indice_a, erros_a = _indexar_fontes(atual, "atual")
    indice_b, erros_b = _indexar_fontes(novo, "novo")
    erros_topo = erros_a + erros_b
    meta_a = atual.get("metadados") if isinstance(atual.get("metadados"), dict) else {}
    meta_b = novo.get("metadados") if isinstance(novo.get("metadados"), dict) else {}
    modelo_igual = meta_a.get("modelo_e8") == meta_b.get("modelo_e8")
    fontes = []
    for chave in sorted(set(indice_a) | set(indice_b)):
        if chave not in indice_a:
            fontes.append(_fonte_ausente(chave, indice_b.get(chave), "atual"))
        elif chave not in indice_b:
            fontes.append(_fonte_ausente(chave, indice_a.get(chave), "novo"))
        else:
            fontes.append(_comparar_fonte(
                indice_a[chave], indice_b[chave], limites, modelo_igual, gate_vlm,
            ))
    aprovadas = sum(1 for fonte in fontes if fonte["aprovado"])
    total = len(fontes)
    avisos_topo = [f"{f['chave']}: {aviso}" for f in fontes for aviso in f["avisos"]]
    erros_topo.extend(f"{f['chave']}: {erro}" for f in fontes for erro in f["erros"])
    aprovado = bool(total) and aprovadas == total and not erros_a and not erros_b
    return {
        "schema": SCHEMA_COMPARACAO,
        "tipo": "comparacao",
        "metadados": _carimbo(
            rota_atual=meta_a.get("rota"),
            rota_nova=meta_b.get("rota"),
            commit_atual=meta_a.get("commit"),
            commit_novo=meta_b.get("commit"),
            limites_features=limites,
            gate_vlm=bool(gate_vlm),
        ),
        "resultado": "APROVADO" if aprovado else "REPROVADO",
        "aprovado": aprovado,
        "resumo": {
            "fontes_comparadas": total,
            "fontes_aprovadas": aprovadas,
            "fontes_reprovadas": total - aprovadas,
            "percentual_preservado": round(100.0 * aprovadas / total, 6) if total else 0.0,
            "avisos": len(avisos_topo),
            "erros": len(erros_topo),
        },
        "fontes": fontes,
        "custos": _comparar_custos(atual.get("custos"), novo.get("custos")),
        "avisos": avisos_topo,
        "erros": erros_topo,
    }


def validar_degenerados_cobertura() -> dict[str, Any]:
    """Repete os tres portoes estruturais da regua A*+C reutilizada."""
    exato = {"S1": [(0.0, 3.0), (3.0, 6.0), (6.0, 9.0)]}
    gigante = {"S1": [(0.0, 9.0)]}
    picotado = {"S1": [(round(i * 0.3, 3), round((i + 1) * 0.3, 3)) for i in range(30)]}
    r_exato = avaliar(exato, exato)
    r_gigante = avaliar(exato, gigante)
    r_picotado = avaliar(exato, picotado)
    return {
        "exato": {"A_estrela": r_exato["A_estrela"], "splits": r_exato["splits"], "merges": r_exato["merges"]},
        "gigante": {"A_estrela": r_gigante["A_estrela"], "splits": r_gigante["splits"]},
        "picotado": {"A_estrela": r_picotado["A_estrela"]},
    }


def _resolver_caminho(base: Path, valor: Any) -> Path | None:
    if valor is None or valor == "":
        return None
    caminho = Path(str(valor)).expanduser()
    return caminho if caminho.is_absolute() else base / caminho


def _especificacao_da_rota(item: dict[str, Any], rota: str) -> dict[str, Any]:
    selecionado: Any = None
    for chave in ("rotas", "por_rota"):
        mapa = item.get(chave)
        if isinstance(mapa, dict) and rota in mapa:
            selecionado = mapa[rota]
            break
    if selecionado is None:
        return dict(item)
    saida = dict(item)
    if isinstance(selecionado, str):
        saida["analise"] = selecionado
    elif isinstance(selecionado, dict):
        saida.update(selecionado)
    else:
        raise ErroRegua(f"A rota {rota} de uma fonte está em formato inválido.")
    return saida


def _fontes_do_material(material: Path, rota: str) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    manifesto = material / "regua-material.json"
    if manifesto.is_file():
        config = ler_json(manifesto, "manifesto do material")
        fontes = config.get("fontes")
        if not isinstance(fontes, list) or not fontes:
            raise ErroRegua("O regua-material.json não tem nenhuma fonte para analisar.")
        normalizadas = []
        for item in fontes:
            if not isinstance(item, dict):
                raise ErroRegua("Uma fonte do regua-material.json está ilegível.")
            normalizadas.append(_especificacao_da_rota(item, rota))
        return normalizadas, config

    videos = sorted(
        p for p in material.rglob("*")
        if p.is_file() and p.suffix.casefold() in EXTENSOES_VIDEO
    )
    if not videos:
        raise ErroRegua(
            "Não encontrei vídeos no material. Aponte a pasta certa ou crie regua-material.json."
        )
    usados: dict[str, int] = {}
    fontes = []
    for video in videos:
        base_id = video.stem
        usados[base_id] = usados.get(base_id, 0) + 1
        fonte_id = base_id if usados[base_id] == 1 else f"{base_id}__{usados[base_id]}"
        fontes.append({
            "id": fonte_id,
            "analise": str(video.relative_to(material)),
            "original": str(video.relative_to(material)),
        })
    return fontes, {}


def _arquivo_da_fonte(material: Path, item: dict[str, Any]) -> Path:
    # Continuidade: quando existe proxy, ele continua sendo a verdade analisada.
    valor = item.get("analise") or item.get("proxy") or item.get("original") or item.get("arquivo")
    caminho = _resolver_caminho(material, valor)
    fonte_id = item.get("id") or item.get("fonte_id") or "sem nome"
    if caminho is None:
        raise ErroRegua(f"A fonte {fonte_id} não diz qual arquivo deve ser analisado.")
    if not caminho.is_file():
        raise ErroRegua(f"Não encontrei o arquivo da fonte {fonte_id}: {caminho}")
    return caminho


def _carregar_entrega(material: Path, valor: Any) -> tuple[list[dict[str, Any]], bool]:
    if valor is None or valor == "":
        return [], False
    if isinstance(valor, (str, os.PathLike)):
        caminho = _resolver_caminho(material, valor)
        if caminho is None or not caminho.is_file():
            raise ErroRegua(f"Não encontrei o manifesto de entrega: {caminho}")
        dados = ler_json(caminho, "manifesto de entrega")
    elif isinstance(valor, dict):
        dados = valor
    elif isinstance(valor, list):
        dados = {"takes": valor}
    else:
        raise ErroRegua("A entrega do material precisa ser um arquivo JSON, objeto ou lista de takes.")
    takes = dados.get("takes") or dados.get("escolhidos") or []
    if not isinstance(takes, list):
        raise ErroRegua("O manifesto de entrega não tem uma lista válida de takes.")
    return [t for t in takes if isinstance(t, dict)], True


def _media(valores: list[float]) -> float | None:
    return statistics.fmean(valores) if valores else None


def _fps_amostra(fps_video: float, frames: list[dict[str, Any]]) -> float:
    indices = [int(frame["frame_index"]) for frame in frames if "frame_index" in frame]
    passos = [
        b - a for a, b in zip(indices, indices[1:])
        if b > a
    ]
    if not passos:
        return float(fps_video)
    # Janelas distantes criam buracos grandes; o menor passo positivo e o stride
    # real usado pelo leitor dentro de cada janela.
    return float(fps_video) / max(1, min(passos))


def _regvar(frame: dict[str, Any]) -> float:
    regioes = frame.get("region_magnitudes") or []
    if not regioes:
        return 0.0
    media = statistics.fmean(float(x) for x in regioes)
    desvio = statistics.pstdev(float(x) for x in regioes)
    return desvio / (media + 1e-6)


def _aplicar_entrega(
    fonte_id: str,
    takes: list[dict[str, Any]],
    entrega: list[dict[str, Any]],
    disponivel: bool,
) -> list[dict[str, Any]]:
    saida = []
    for take in takes:
        registro = {
            "in": round(float(take["in"]), 9),
            "out": round(float(take["out"]), 9),
            "motion_type": take.get("motion_type"),
            "confidence": round(float(take.get("confidence") or 0.0), 9),
        }
        if disponivel:
            registro.update({"escolhido": False, "ordem_entrega": None, "nota": None})
        saida.append(registro)
    if not disponivel:
        return saida
    for ordem, escolhido in enumerate(entrega):
        escolhido_fonte = escolhido.get("fonteId") or escolhido.get("fonte_id") or escolhido.get("src")
        if escolhido_fonte is not None and str(escolhido_fonte) != fonte_id:
            continue
        try:
            intervalo = float(escolhido["in"]), float(escolhido["out"])
        except (KeyError, TypeError, ValueError):
            continue
        candidatos = sorted(
            (
                abs(registro["in"] - intervalo[0]) + abs(registro["out"] - intervalo[1]),
                indice,
            )
            for indice, registro in enumerate(saida)
        )
        if not candidatos:
            continue
        _distancia, indice = candidatos[0]
        saida[indice].update({
            "escolhido": True,
            "ordem_entrega": ordem,
            "nota": escolhido.get("nota", escolhido.get("score")),
        })
    return saida


def _capturar_fonte(
    material: Path,
    item: dict[str, Any],
    entrega: list[dict[str, Any]],
    entrega_disponivel: bool,
) -> dict[str, Any]:
    import cv2
    from brain.decupar_pipeline import (
        _intervalos_relimitados,
        _janela_chave,
        _janelas_com_handle,
        _janelas_normalizadas,
    )
    from brain.of.coalescer import montar_takes
    from brain.of.flow import analisar_fluxo
    from brain.of.presets import load_preset
    from brain.of.shotcut import detectar_shots

    caminho = _arquivo_da_fonte(material, item)
    fonte_id = str(item.get("id") or item.get("fonte_id") or caminho.stem)
    cap = cv2.VideoCapture(str(caminho))
    if not cap.isOpened():
        cap.release()
        raise ErroRegua(f"Não consegui abrir o vídeo da fonte {fonte_id}: {caminho.name}")
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
    total_frames = float(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0.0)
    cap.release()
    if fps <= 0:
        raise ErroRegua(f"O vídeo {caminho.name} não informou o fps; a régua não pode medir 1 frame.")
    duracao = total_frames / fps if total_frames > 0 else 0.0

    janelas = _janelas_normalizadas(item.get("janelas")) if "janelas" in item else None
    if janelas == []:
        raise ErroRegua(f"A fonte {fonte_id} recebeu janelas vazias ou inválidas.")
    janela_chave = str(item.get("janela_chave") or _janela_chave(janelas))
    janelas_analise = _janelas_com_handle(janelas, duracao)
    if janelas is None:
        fluxo = analisar_fluxo(str(caminho), flow_scale=480, target_fps=10)
        shots_analise = detectar_shots(str(caminho))
    else:
        fluxo = analisar_fluxo(
            str(caminho), flow_scale=480, target_fps=10, janelas=janelas_analise,
        )
        shots_analise = detectar_shots(str(caminho), janelas=janelas_analise)
    frames = list(fluxo.get("frames") or [])
    if not frames:
        raise ErroRegua(f"A série da fonte {fonte_id} ficou vazia; confira se o vídeo abre por inteiro.")
    preset = load_preset("bruto")
    shots = _intervalos_relimitados(shots_analise, janelas)
    if janelas is None:
        takes_crus = montar_takes(fluxo, shots, preset)
    else:
        takes_crus = []
        for pos, (inicio, fim) in enumerate(janelas):
            ha, hb = janelas_analise[pos]
            frames_janela = [
                frame for frame in frames
                if ha <= frame["frame_index"] / fluxo["fps"] < hb
            ]
            shots_janela = [
                (max(ha, a), min(hb, b)) for a, b in shots_analise
                if min(hb, b) > max(ha, a)
            ]
            if not frames_janela or not shots_janela:
                continue
            fluxo_janela = dict(fluxo)
            fluxo_janela["frames"] = frames_janela
            for take in montar_takes(fluxo_janela, shots_janela, preset):
                tin, tout = max(float(take["in"]), inicio), min(float(take["out"]), fim)
                if tout > tin:
                    novo = dict(take)
                    novo.update({"in": tin, "out": tout})
                    takes_crus.append(novo)

    mag = [float(frame["magnitude"]) for frame in frames]
    blur = [float(frame["blur"]) for frame in frames]
    regvar = [_regvar(frame) for frame in frames]
    static_thr = float(preset["static_threshold"])
    fps_amostra = _fps_amostra(float(fluxo["fps"]), frames)
    features = {
        "mag": round(float(_media(mag)), 9),
        "blur": round(float(_media(blur)), 9),
        "regvar": round(float(_media(regvar)), 9),
        "fracao_estatica": round(sum(valor < static_thr for valor in mag) / len(mag), 9),
    }
    takes = _aplicar_entrega(fonte_id, takes_crus, entrega, entrega_disponivel)
    vlm = item.get("vlm") if isinstance(item.get("vlm"), dict) else {
        "comparavel": False,
        "motivo": "sem resposta do julgamento visual guardada para esta fonte",
    }
    return {
        "chave": f"{fonte_id}::{janela_chave}",
        "fonte_id": fonte_id,
        "arquivo": caminho.name,
        "via_analise": "proxy" if item.get("proxy") and caminho == _resolver_caminho(material, item.get("proxy")) else "arquivo_indicado",
        "janela_chave": janela_chave,
        "fps_video": fps,
        "amostragem": {
            "quantidade": len(frames),
            "fps_amostra": fps_amostra,
            "frame_index": [int(frame["frame_index"]) for frame in frames],
        },
        "cercas": [[round(float(a), 9), round(float(b), 9)] for a, b in shots],
        "takes": takes,
        "features": features,
        "static_threshold": static_thr,
        "entrega_disponivel": entrega_disponivel,
        "vlm": vlm,
        "custos": {},
    }


def _custos_do_log(caminho: Path | None) -> dict[str, Any]:
    if caminho is None or not caminho.is_file():
        return {"estagios_ms": {}, "fonte": "run_log.jsonl não encontrado"}
    eventos = []
    try:
        for linha in caminho.read_text(encoding="utf-8", errors="replace").splitlines():
            try:
                evento = json.loads(linha)
            except json.JSONDecodeError:
                continue
            if isinstance(evento, dict):
                eventos.append(evento)
    except OSError as exc:
        return {"estagios_ms": {}, "fonte": f"não consegui ler run_log.jsonl: {exc}"}
    inicio = max((i for i, e in enumerate(eventos) if e.get("fase") == "inicio"), default=0)
    estagios: dict[str, float] = {}
    for evento in eventos[inicio:]:
        fase, duracao = evento.get("fase"), evento.get("dt_ms")
        if isinstance(fase, str) and isinstance(duracao, (int, float)):
            estagios[fase] = estagios.get(fase, 0.0) + float(duracao)
    return {"estagios_ms": estagios, "fonte": caminho.name}


def _snapshot_tem_entrega(snapshot: dict[str, Any]) -> bool:
    fontes = snapshot.get("fontes")
    if not isinstance(fontes, list) or not fontes:
        return False
    algum_escolhido = False
    for fonte in fontes:
        if not isinstance(fonte, dict):
            return False
        takes_raw = fonte.get("takes") or []
        if not isinstance(takes_raw, list) or any(
            not isinstance(take, dict) for take in takes_raw
        ):
            return False
        takes = list(takes_raw)
        disponivel = bool(
            fonte.get("entrega_disponivel", any("escolhido" in take for take in takes))
        )
        if not disponivel:
            return False
        algum_escolhido = algum_escolhido or any(
            take.get("escolhido") is True for take in takes
        )
    return algum_escolhido


def _snapshot_tem_custos(snapshot: dict[str, Any]) -> bool:
    custos = snapshot.get("custos")
    if not isinstance(custos, dict):
        return False
    estagios = custos.get("estagios_ms")
    return isinstance(estagios, dict) and bool(estagios)


def _exigir_snapshot_completo(
    snapshot: dict[str, Any], *, require_entrega: bool, require_custos: bool,
) -> None:
    if require_entrega and not _snapshot_tem_entrega(snapshot):
        raise ErroRegua(
            "A régua completa exige manifesto de entrega nas fontes; "
            "adicione 'entrega' ao regua-material.json ou remova --require-entrega."
        )
    if require_custos and not _snapshot_tem_custos(snapshot):
        raise ErroRegua(
            "A régua completa exige custos em run_log.jsonl; "
            "adicione 'run_log' ao regua-material.json ou remova --require-custos."
        )


def capturar_material(
    material: str | os.PathLike[str],
    rota: str,
    *,
    require_entrega: bool = False,
    require_custos: bool = False,
) -> dict[str, Any]:
    """Analisa o material sem escrever nele e devolve um snapshot commitavel."""
    if rota not in {"atual", "nova"}:
        raise ErroRegua("A rota precisa ser 'atual' ou 'nova'.")
    pasta = Path(material).expanduser()
    if not pasta.is_dir():
        raise ErroRegua(f"Não encontrei a pasta do material: {material}")
    fontes_spec, config = _fontes_do_material(pasta, rota)
    entrega, entrega_disponivel = _carregar_entrega(pasta, config.get("entrega"))
    fontes = []
    for item in fontes_spec:
        entrega_item, disp_item = _carregar_entrega(pasta, item.get("entrega"))
        fontes.append(_capturar_fonte(
            pasta,
            item,
            entrega_item if disp_item else entrega,
            disp_item or entrega_disponivel,
        ))
    run_log = _resolver_caminho(pasta, config.get("run_log"))
    if run_log is None:
        candidato = pasta / "analise" / "run_log.jsonl"
        run_log = candidato if candidato.is_file() else None
    snapshot = {
        "schema": SCHEMA_SNAPSHOT,
        "tipo": "snapshot",
        "metadados": _carimbo(
            rota=rota,
            material=pasta.name,
            referencia="continuidade_proxy",
        ),
        "fontes": fontes,
        "custos": _custos_do_log(run_log),
    }
    _exigir_snapshot_completo(
        snapshot, require_entrega=require_entrega, require_custos=require_custos,
    )
    return snapshot


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Régua de regressão da análise do DECUPA.VIDEO.",
    )
    parser.add_argument("--material", help="pasta do material de referência")
    parser.add_argument("--rota", choices=("atual", "nova"), help="rótulo da rota analisada")
    parser.add_argument("--saida", help="arquivo JSON que receberá o snapshot ou laudo")
    parser.add_argument("--comparar", nargs=2, metavar=("ATUAL.json", "NOVO.json"),
                        help="compara dois snapshots já capturados")
    parser.add_argument("--limites", help="JSON de limites por feature do pré-passo da Fatia 2")
    parser.add_argument("--gate-vlm", action="store_true",
                        help="faz mudança de resposta visual reprovar (uso da Fatia 7B)")
    parser.add_argument("--require-entrega", action="store_true",
                        help="recusa snapshot/comparação sem seleção final de entrega")
    parser.add_argument("--require-custos", action="store_true",
                        help="recusa snapshot/comparação sem tempos de run_log.jsonl")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        if args.comparar:
            atual = ler_json(args.comparar[0], "snapshot atual")
            novo = ler_json(args.comparar[1], "snapshot novo")
            _exigir_snapshot_completo(
                atual, require_entrega=args.require_entrega,
                require_custos=args.require_custos,
            )
            _exigir_snapshot_completo(
                novo, require_entrega=args.require_entrega,
                require_custos=args.require_custos,
            )
            laudo = comparar_snapshots(
                atual,
                novo,
                limites_features=args.limites,
                gate_vlm=args.gate_vlm,
            )
            if args.saida:
                escrever_json(args.saida, laudo)
                print(f"{laudo['resultado']}: laudo gravado em {args.saida}")
            else:
                print(json.dumps(laudo, ensure_ascii=False, indent=2, allow_nan=False))
            return 0 if laudo["aprovado"] else 1
        if not (args.material and args.rota and args.saida):
            raise ErroRegua(
                "Para capturar, informe --material, --rota atual|nova e --saida. "
                "Para comparar, use --comparar ATUAL.json NOVO.json."
            )
        snapshot = capturar_material(
            args.material,
            args.rota,
            require_entrega=args.require_entrega,
            require_custos=args.require_custos,
        )
        escrever_json(args.saida, snapshot)
        print(f"OK: snapshot da rota {args.rota} gravado em {args.saida}")
        return 0
    except ErroRegua as exc:
        print(f"ERRO: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
