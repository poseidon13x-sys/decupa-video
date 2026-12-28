# -*- coding: utf-8 -*-
"""Borda fina entre a aba Takes e o calibrador puro da F13a.

Só lê ``flow_series`` e ``fronteiras.json`` já produzidos pela decupagem. Não
abre vídeo, não recalcula fluxo e não grava preset. A confirmação também passa
pelo construtor/validador central da F13a antes de voltar ao ProjectStore.
"""
import argparse
import itertools
import json
import math
import os
import sys


RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if RAIZ not in sys.path:
    sys.path.insert(0, RAIZ)

from brain.calibrador_decupagem import avaliar_deltas, criar_perfil_versionado
from brain.of.presets import ErroPerfilDecupagem, load_preset


class ErroCalibracaoUI(ValueError):
    """Pedido da interface incompleto ou sem cache seguro para avaliar."""


def _ler_json(caminho, rotulo):
    try:
        with open(caminho, encoding="utf-8") as arquivo:
            dado = json.load(arquivo)
    except (OSError, ValueError, TypeError) as exc:
        raise ErroCalibracaoUI(f"não consegui ler {rotulo}: {exc}") from exc
    if not isinstance(dado, dict):
        raise ErroCalibracaoUI(f"{rotulo} está em um formato inválido")
    return dado


def _lista_numerica(serie, nome, quantidade, padrao=None):
    valores = serie.get(nome)
    if valores is None and padrao is not None:
        return [padrao] * quantidade
    if not isinstance(valores, list) or len(valores) != quantidade:
        raise ErroCalibracaoUI(
            "a análise pronta desta fonte está incompleta; decupe novamente com proxy")
    saida = []
    for valor in valores:
        try:
            numero = float(valor)
        except (TypeError, ValueError) as exc:
            raise ErroCalibracaoUI(
                "a análise pronta desta fonte contém um valor inválido") from exc
        if not math.isfinite(numero):
            raise ErroCalibracaoUI(
                "a análise pronta desta fonte contém um valor inválido")
        saida.append(numero)
    return saida


def _serie_para_fluxo(serie):
    """Reconstrói só os campos consumidos pelo coalescedor, sem mídia.

    ``regvar`` é o desvio regional normalizado salvo pelo pipeline. Um vetor
    simétrico recompõe esse mesmo desvio, a única estatística regional que o
    coalescedor/veredito usam na avaliação.
    """
    tempos = serie.get("t")
    if not isinstance(tempos, list) or not tempos:
        raise ErroCalibracaoUI(
            "a análise pronta desta fonte está vazia; decupe novamente com proxy")
    quantidade = len(tempos)
    try:
        fps = float(serie.get("fps_video"))
    except (TypeError, ValueError) as exc:
        raise ErroCalibracaoUI("a análise pronta não informa o FPS da fonte") from exc
    if not math.isfinite(fps) or fps <= 0:
        raise ErroCalibracaoUI("a análise pronta não informa o FPS da fonte")
    mags = _lista_numerica(serie, "mag", quantidade)
    hs = _lista_numerica(serie, "h", quantidade)
    vs = _lista_numerica(serie, "v", quantidade)
    divs = _lista_numerica(serie, "div", quantidade)
    blurs = _lista_numerica(serie, "blur", quantidade, 300.0)
    variacoes = _lista_numerica(serie, "regvar", quantidade, 0.0)
    frames = []
    for i, tempo in enumerate(tempos):
        try:
            t = float(tempo)
        except (TypeError, ValueError) as exc:
            raise ErroCalibracaoUI(
                "a análise pronta desta fonte contém um tempo inválido") from exc
        if not math.isfinite(t) or t < 0:
            raise ErroCalibracaoUI(
                "a análise pronta desta fonte contém um tempo inválido")
        mag = mags[i]
        desvio = max(0.0, variacoes[i]) * (abs(mag) + 1e-6)
        regioes = [mag - desvio, mag + desvio] * 4
        frames.append({
            "frame_index": int(round(t * fps)),
            "magnitude": mag,
            "mean_h": hs[i],
            "mean_v": vs[i],
            "divergence": divs[i],
            "blur": blurs[i],
            "region_magnitudes": regioes,
        })
    return {"fps": fps, "frames": frames}


def deltas_candidatos():
    """Varredura curta, determinística e somente sobre campos calibráveis."""
    base = load_preset("bruto")
    candidatos = {"baseline": {}}
    combinacoes = itertools.product(
        (0.25, base["pause_min"], 0.65),
        (0.8, base["static_threshold"], 1.2),
        (2, base["smoothing_window"], 6),
        (1.0, base["min_take"], 2.0),
    )
    for indice, (pausa, estatico, suavizacao, minimo) in enumerate(combinacoes, 1):
        valores = {
            "pause_min": pausa,
            "static_threshold": estatico,
            "smoothing_window": suavizacao,
            "min_take": minimo,
        }
        deltas = {campo: valor for campo, valor in valores.items()
                  if valor != base[campo]}
        if not deltas:
            continue
        candidatos[f"ajuste_{indice:03d}"] = deltas
    extras = (
        {"coerencia_seg": 0.3},
        {"coerencia_seg": 0.9},
        {"reversal_dip": 0.3},
        {"reversal_dip": 0.6},
    )
    for indice, deltas in enumerate(extras, 1):
        candidatos[f"borda_{indice:02d}"] = deltas
    return candidatos


def _fronteiras_da_fonte(pasta_analise, cache_id):
    caminhos = [os.path.join(pasta_analise, "fronteiras.json")]
    perfis = os.path.join(pasta_analise, "perfis_decupagem")
    if os.path.isdir(perfis):
        for nome in sorted(os.listdir(perfis)):
            caminhos.append(os.path.join(perfis, nome, "fronteiras.json"))
    for caminho in caminhos:
        if not os.path.isfile(caminho):
            continue
        fronteiras = _ler_json(caminho, "as fronteiras da decupagem")
        entrada = fronteiras.get(cache_id)
        if isinstance(entrada, dict) and isinstance(entrada.get("shots"), list):
            return entrada["shots"]
    raise ErroCalibracaoUI(
        "não achei a análise pronta desta fonte; decupe novamente com proxy antes de calibrar")


def _com_dados_de_analise(amostra):
    if not isinstance(amostra, dict):
        raise ErroCalibracaoUI("um exemplo da calibração está inválido")
    fonte_id = str(amostra.get("fonte_id") or "").strip()
    cache_id = str(amostra.get("cache_id") or "").strip()
    manifesto = str(amostra.get("manifesto") or "").strip()
    if not fonte_id or not cache_id or not manifesto:
        raise ErroCalibracaoUI(
            "um exemplo perdeu a ligação com a decupagem de origem")
    if cache_id in (".", "..") or "/" in cache_id or "\\" in cache_id:
        raise ErroCalibracaoUI("a identidade da fonte na análise está inválida")
    pasta = os.path.dirname(os.path.abspath(manifesto))
    analise = os.path.join(pasta, "analise")
    fluxo_path = os.path.join(analise, "flow_series", cache_id + ".json")
    if not os.path.isfile(fluxo_path):
        raise ErroCalibracaoUI(
            "não achei a análise pronta desta fonte; decupe novamente com proxy antes de calibrar")
    return {
        "fonte_id": fonte_id,
        "takes_editor": amostra.get("takes_editor"),
        "fluxo": _serie_para_fluxo(_ler_json(fluxo_path, "a análise de movimento")),
        "shots": _fronteiras_da_fonte(analise, cache_id),
    }


def avaliar(pedido):
    if not isinstance(pedido, dict):
        raise ErroCalibracaoUI("o pedido da calibração está inválido")
    projeto_id = str(pedido.get("projeto_id") or "").strip()
    amostras = pedido.get("amostras")
    if not projeto_id or not isinstance(amostras, list) or not amostras:
        raise ErroCalibracaoUI(
            "faltam o projeto ou os takes de exemplo para comparar")
    resultado = avaliar_deltas(
        [_com_dados_de_analise(amostra) for amostra in amostras],
        deltas_candidatos(),
        baseline="baseline",
    )
    resultado["projeto_id"] = projeto_id
    return resultado


def criar_perfil(pedido):
    if not isinstance(pedido, dict):
        raise ErroCalibracaoUI("a confirmação da calibração está inválida")
    return criar_perfil_versionado(
        projeto_id=str(pedido.get("projeto_id") or "").strip(),
        perfil_id=str(pedido.get("perfil_id") or "").strip(),
        revisao=pedido.get("revisao"),
        deltas=pedido.get("deltas"),
        avaliacao=pedido.get("avaliacao"),
        candidato=pedido.get("candidato"),
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description="Calibrador de decupagem da aba Takes.")
    parser.add_argument("acao", choices=("avaliar", "criar-perfil"))
    parser.add_argument("--entrada", required=True)
    args = parser.parse_args(argv)
    try:
        pedido = _ler_json(args.entrada, "o pedido da calibração")
        resultado = avaliar(pedido) if args.acao == "avaliar" else criar_perfil(pedido)
    except (ErroCalibracaoUI, ErroPerfilDecupagem, OSError, ValueError) as exc:
        sys.stderr.write(str(exc) + "\n")
        return 2
    print("RESUMO " + json.dumps(resultado, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
