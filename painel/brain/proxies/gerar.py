# -*- coding: utf-8 -*-
"""Geração de proxies 1-a-1, anti-duplicata (spec §4).

Quem nomeia é o plugin: escreve `<base>_Proxy.part.mov`, confere com ffprobe,
renomeia pro nome final. A raiz do sufixo `_1` (o AME que não sobrescreve)
deixa de existir porque:
  - saída final já existente e VÁLIDA → anexa em vez de re-gerar;
  - saída existente e inválida (0 bytes, truncada) → limpa e refaz;
  - `.part` órfão de execução anterior → limpo.
Legado tolerado: `<base>_Proxy(_N).<ext>` são todos candidatos do mesmo
original; vale o mais recente que confere.
"""
from __future__ import annotations

import os
import re
import subprocess
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from queue import Queue

from brain.ingest import manifesto
from brain.proxies import conferir as _conf
from brain.proxies import concorrencia, receita

_EXTS_PROXY = ("mov", "mp4", "m4v", "mxf", "avi", "mkv")
_TIMEOUT_FFMPEG = 4 * 60 * 60  # teto duro por arquivo (4 h): trava vira falha, não noite perdida
_MOTIVO_VIDEO_ILEGIVEL = (
    "não consegui ler este vídeo. Ele pode estar corrompido, incompleto ou ainda "
    "sendo gravado, ou estar em um formato não suportado. Os demais arquivos "
    "seguem normalmente."
)
_FFMPEGS_ATIVOS = set()
_FFMPEGS_LOCK = threading.Lock()


def _promover_proxy(part, alvo):
    """Promove o proxy após locks transitórios do Windows, com teto curto.

    ffprobe/antivírus/AME podem soltar o último handle poucos milissegundos
    depois de a validação terminar. Só sharing/lock violation (32/33) ganha
    novas tentativas; qualquer outro erro continua fail-closed imediatamente.
    """
    esperas = (0.10, 0.25, 0.50)
    for tentativa in range(len(esperas) + 1):
        try:
            os.replace(part, alvo)
            return
        except OSError as exc:
            if getattr(exc, "winerror", None) not in (32, 33) or tentativa >= len(esperas):
                raise
            time.sleep(esperas[tentativa])


def caminho_proxy(original: str) -> str:
    return manifesto.caminho_proxy_de(original)


def candidatos_existentes(original: str) -> list[str]:
    """Proxies já existentes deste original (convenção + sufixo legado _N),
    do mais recente pro mais antigo. wp9: é o resolvedor único de
    `proxies_camera` — olha `Proxies`, `Proxy`, `_proxies`… e o lado do
    original, com as mesmas 6 extensões."""
    from brain.ingest import proxies_camera
    return proxies_camera.candidatos_de_proxy(original)


def _limpar_parts(original: str) -> None:
    alvo = caminho_proxy(original)
    part = os.path.splitext(alvo)[0] + ".part.mov"
    try:
        if os.path.exists(part):
            os.remove(part)
    except OSError:
        pass


def limpar_parciais(original: str) -> None:
    """Apaga o `.part` deste original — a sobra de uma transcodificação que
    foi cortada no meio (cancelamento). O proxy final nunca é tocado: ele só
    existe depois de conferido e promovido."""
    _limpar_parts(original)


def _registrar_ffmpeg(processo) -> None:
    with _FFMPEGS_LOCK:
        _FFMPEGS_ATIVOS.add(processo)


def _desregistrar_ffmpeg(processo) -> None:
    with _FFMPEGS_LOCK:
        _FFMPEGS_ATIVOS.discard(processo)


def _ffmpegs_ativos() -> list:
    with _FFMPEGS_LOCK:
        return list(_FFMPEGS_ATIVOS)


def _matar_ffmpeg(processo) -> None:
    try:
        if processo.poll() is None:
            processo.kill()
        processo.wait(timeout=10)
    except Exception:
        pass


def cancelar_ffmpegs_ativos() -> None:
    """Mata cada ffmpeg conhecido pelo processo, inclusive os do pool/prova."""
    with _FFMPEGS_LOCK:
        processos = list(_FFMPEGS_ATIVOS)
        _FFMPEGS_ATIVOS.clear()
    for processo in processos:
        _matar_ffmpeg(processo)


def _rodar_ffmpeg(cmd, timeout=_TIMEOUT_FFMPEG):
    # Popen permite cancelar TODOS os ffmpegs em voo; o retorno imita run().
    processo = subprocess.Popen(
        cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        encoding="utf-8", errors="replace",
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    _registrar_ffmpeg(processo)
    try:
        stdout, stderr = processo.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        _matar_ffmpeg(processo)
        raise
    except BaseException:
        _matar_ffmpeg(processo)
        raise
    finally:
        _desregistrar_ffmpeg(processo)
    return subprocess.CompletedProcess(
        cmd, processo.returncode, stdout=stdout, stderr=stderr)


def _via_do_comando(cmd: list[str]) -> str:
    if "prores_videotoolbox" in cmd:
        return "prores_videotoolbox"
    if "libx264" in cmd:
        return "cpu"
    if "h264_qsv" in cmd:
        return "qsv"
    if "h264_amf" in cmd:
        return "amf"
    if "h264_nvenc" in cmd:
        return "cuda" if "-hwaccel" in cmd and "cuda" in cmd else "nvenc"
    if "h264_videotoolbox" in cmd:
        return "videotoolbox" if "-hwaccel" in cmd else "vtenc"
    return "cpu"


def _transcodificar(original, probe, escala, via, executar, sondar,
                    codec="h264") -> dict:
    """Uma tentativa completa por UMA via: gera o .part, confere e promove."""
    alvo = caminho_proxy(original)
    os.makedirs(os.path.dirname(alvo), exist_ok=True)
    part = os.path.splitext(alvo)[0] + ".part.mov"
    cmd = receita.montar_comando(
        original, part, probe or {}, escala, via, codec=codec)
    via_real = _via_do_comando(cmd)
    try:
        r = executar(cmd)
    except subprocess.TimeoutExpired:
        _limpar_parts(original)
        return {"status": "falha", "proxy": None, "via": via_real,
                "motivos": ["transcodificação excedeu o tempo limite"]}
    except OSError as e:
        _limpar_parts(original)
        return {"status": "falha", "proxy": None, "via": via_real,
                "motivos": ["ffmpeg indisponível: {}".format(e)]}
    if r.returncode != 0:
        _limpar_parts(original)
        rabo = (r.stderr or "").strip().splitlines()[-1:] or ["código {}".format(r.returncode)]
        return {"status": "falha", "proxy": None, "via": via_real,
                "motivos": rabo, "stderr": r.stderr or ""}

    p_novo = sondar(part)
    veredito = _conf.conferir(probe, p_novo)
    if veredito["veredito"] != "ok":
        _limpar_parts(original)
        return {"status": "divergente", "proxy": None, "via": via_real,
                "motivos": veredito["motivos"],
                "avisos": veredito.get("avisos") or []}

    # promoção atômica (se um final inválido sobrou de outra era, sai da frente)
    try:
        if os.path.exists(alvo):
            os.remove(alvo)
        _promover_proxy(part, alvo)
    except OSError as e:
        _limpar_parts(original)
        return {"status": "falha", "proxy": None, "via": via_real,
                "motivos": ["rename final falhou: {}".format(e)]}
    return {"status": "ok", "proxy": alvo, "via": via_real, "motivos": [],
            "avisos": veredito.get("avisos") or []}


def adotar_caminho(original: str, proxy: str, probe: dict | None,
                   via: str = "cpu", sondar=manifesto.sondar) -> dict | None:
    """Valida um proxy explicitamente escolhido, sem procurar nem escrever."""
    try:
        if (os.path.normcase(os.path.abspath(original)) ==
                os.path.normcase(os.path.abspath(proxy))):
            return None
        if os.path.getsize(proxy) == 0:
            return None
    except (OSError, TypeError, ValueError):
        return None
    p_cand = sondar(proxy)
    if not p_cand:
        return None
    # metadado cosmético diferente (cor, proporção) NÃO manda regerar: vem
    # como aviso junto da adoção. Era esta reprovação que fazia o editor
    # refazer o cartão inteiro por um proxy que servia.
    veredito = _conf.conferir(probe, p_cand)
    if veredito["veredito"] == "ok":
        return {"status": "ja_existia", "proxy": proxy, "via": via,
                "motivos": [], "avisos": veredito.get("avisos") or []}
    return None


def adotar_existente(original: str, probe: dict | None, via: str = "cpu",
                     sondar=manifesto.sondar) -> dict | None:
    """Localiza e valida um proxy final existente, estritamente read-only."""
    for cand in candidatos_existentes(original):
        adotado = adotar_caminho(original, cand, probe, via, sondar)
        if adotado is not None:
            return adotado
    return None


def preparar_um(original: str, probe: dict | None, via: str = "cpu",
                sondar=manifesto.sondar) -> dict | None:
    """Resolve contingência e adoção antes de ocupar uma vaga de encoder."""
    from brain.ingest import listar
    contingencia_cinema = listar.so_contingencia(original)
    contingencia_vfr = _conf.eh_vfr(probe)
    if not contingencia_cinema and not contingencia_vfr:
        # Preserva a limpeza histórica para a rota que o próprio FFmpeg gera;
        # não toca um .part da contingência, que pode pertencer ao AME em voo.
        _limpar_parts(original)
    # 1) adoção: candidato existente que confere vale inclusive para material
    # que, sem ele, iria ao Media Encoder. O proxy pronto é a verdade mais nova;
    # classificar a fonte antes dele deixava a fila presa numa contingência velha.
    adotado = adotar_existente(original, probe, via, sondar)
    if adotado is not None:
        return adotado

    if contingencia_cinema:
        return {"status": "contingencia", "proxy": None, "via": via,
                "motivos": ["formato de câmera de cinema — transcodificação pelo Media Encoder"]}
    if contingencia_vfr:
        return {"status": "contingencia", "proxy": None, "via": via,
                "motivos": ["taxa de quadros variável — transcodificação pelo Media Encoder"]}
    return None


def _gerar_preparado(original: str, probe: dict | None, escala: str,
                     via: str, codec: str, executar=_rodar_ffmpeg,
                     sondar=manifesto.sondar,
                     adiar_falha_memoria: bool = False) -> dict:
    """Transcodifica quem já passou pela triagem serial do lote."""

    # 2) geração pela via escolhida
    codec = "prores" if str(codec).lower() == "prores" else "h264"
    via = receita.normalizar_via(via)
    if codec == "prores" and via != "prores_videotoolbox":
        via = "cpu"
    r = _transcodificar(original, probe, escala, via, executar, sondar, codec)

    # 3) queda POR ARQUIVO: a placa não decodifica tudo (H.264 4:2:2, ProRes e
    #    DNxHD ficam de fora da NVDEC). Um clipe fora do padrão no meio do
    #    cartão cai pro processador sozinho, em vez de derrubar o lote.
    if r["status"] in ("falha", "divergente") and r.get("via") != "cpu":
        if adiar_falha_memoria and concorrencia.eh_falha_memoria(r):
            r["status"] = "falha_memoria"
            return r
        motivo_hw = "; ".join(r.get("motivos") or [])
        r = _transcodificar(
            original, probe, escala, "cpu", executar, sondar, codec)
        r["motivos"] = list(r.get("motivos") or [])
        if r["status"] == "ok":
            r["caiu_para_cpu"] = motivo_hw
        else:
            r["motivos"].append("na placa: " + motivo_hw)
    return r


def gerar_um(original: str, probe: dict | None, escala: str = "metade",
             via: str = "cpu", executar=_rodar_ffmpeg,
             sondar=manifesto.sondar, codec: str = "h264") -> dict:
    """Gera (ou adota) o proxy de UM original.

    Devolve {"status": "ok"|"ja_existia"|"divergente"|"falha"|"contingencia",
             "proxy": caminho|None, "via": str, "motivos": [str]}.
    """
    preparado = preparar_um(original, probe, via, sondar)
    if preparado is not None:
        return preparado
    return _gerar_preparado(
        original, probe, escala, via, codec, executar=executar, sondar=sondar)


def _agregar_resultado(res: dict, nome: str, r: dict,
                       via: str, codec: str) -> int:
    st = r.get("status")
    if r.get("avisos") and st in ("ok", "ja_existia"):
        res["avisos"].append({"arquivo": nome, "avisos": list(r["avisos"])})
    if codec == "prores" and r.get("caiu_para_cpu"):
        import json
        print("AVISO " + json.dumps({
            "arquivo": nome,
            "aviso": "O motor ProRes da Apple recusou este arquivo; usei o processador.",
            "motivo": r["caiu_para_cpu"],
        }, ensure_ascii=False), flush=True)
    if st in ("ok", "ja_existia", "contingencia"):
        res[st] += 1
        if st == "ok":
            v = r.get("via") or via
            res["vias"][v] = res["vias"].get(v, 0) + 1
            try:
                return os.path.getsize(r.get("proxy") or "")
            except OSError:
                pass
    else:
        res["falhas"].append({"arquivo": nome,
                              "motivos": r.get("motivos") or [st]})
    return 0


def _resultado_entrada(caminho: str, args) -> tuple[dict, dict | None]:
    """Classifica uma entrada. Trabalho não terminal volta separado."""
    nome = os.path.basename(caminho)
    if not os.path.exists(caminho):
        return ({"status": "falha", "proxy": None, "via": "cpu",
                 "motivos": ["o arquivo não está mais no disco"]}, None)
    situacao, probe = manifesto.classificar(caminho)
    if situacao == "ilegivel":
        return ({"status": "falha", "proxy": None, "via": "cpu",
                 "motivos": [_MOTIVO_VIDEO_ILEGIVEL]}, None)
    preparado = preparar_um(caminho, probe, "cpu", sondar=manifesto.sondar)
    if preparado is not None:
        return preparado, None
    if args.codec == "prores":
        via = receita.detectar_via(caminho, probe, codec="prores")
    else:
        via = receita.detectar_via(caminho, probe)
    return {}, {"caminho": caminho, "nome": nome, "probe": probe, "via": via}


def _executar_pool(trabalhos: list[dict], n: int, total: int,
                   progresso: int, args, resultados: dict[int, tuple]) -> int:
    """Fila limitada e redimensionável: falha de memória reduz N e volta à fila."""
    import json

    fila = deque(trabalhos)
    concluidos = Queue()
    futuros = {}
    limite = max(1, n)
    executor = ThreadPoolExecutor(max_workers=limite)
    try:
        while fila or futuros:
            while fila and len(futuros) < limite:
                trabalho = fila.popleft()
                futuro = executor.submit(
                    _gerar_preparado,
                    trabalho["caminho"], trabalho["probe"], args.escala,
                    trabalho["via"], args.codec,
                    adiar_falha_memoria=limite > 1)
                futuros[futuro] = trabalho
                futuro.add_done_callback(concluidos.put)

            futuro = concluidos.get()
            trabalho = futuros.pop(futuro)
            try:
                resultado = futuro.result()
            except Exception as exc:
                resultado = {"status": "falha", "proxy": None,
                             "via": trabalho["via"], "motivos": [str(exc)]}

            if resultado.get("status") == "falha_memoria":
                if limite == 1:
                    resultado["status"] = "falha"
                    resultado["motivos"] = list(
                        resultado.get("motivos") or ["falta de memória"])
                else:
                    anterior = limite
                    limite -= 1
                    fila.appendleft(trabalho)
                    print("AVISO " + json.dumps({
                        "arquivo": trabalho["nome"],
                        "aviso": "A placa ficou sem memória; reduzi a fila de {} para {} e vou refazer este arquivo.".format(
                            anterior, limite),
                    }, ensure_ascii=False), flush=True)
                    continue

            progresso += 1
            print("PROGRESS %d/%d %s" % (
                progresso, total, trabalho["nome"]), flush=True)
            resultados[trabalho["indice"]] = (
                trabalho["nome"], resultado, trabalho["via"])
    except KeyboardInterrupt:
        cancelar_ffmpegs_ativos()
        for futuro in futuros:
            futuro.cancel()
        raise
    finally:
        executor.shutdown(wait=True, cancel_futures=True)
    return progresso


# ------------------------------------------------------------------------ CLI
def main(argv=None):
    """Chamada pelo painel (etapa 3 do Começar, 31/07): gera proxies pra uma
    LISTA de originais já na bin — a mesma receita e a mesma prova de via da
    Preparação automática, sem exigir a corrente inteira. Protocolo do painel:
    "PROGRESS k/n nome" por arquivo + "RESUMO {json}" no fim (erros leigos)."""
    import argparse
    import json

    ap = argparse.ArgumentParser(description="Proxies ffmpeg para uma lista de originais")
    ap.add_argument("--lista", required=True,
                    help="arquivo texto com um caminho de original por linha (utf-8)")
    ap.add_argument("--escala", default="metade", choices=sorted(receita.ESCALAS))
    ap.add_argument("--codec", default="h264", choices=("h264", "prores"))
    args = ap.parse_args(argv)

    try:
        with open(args.lista, encoding="utf-8") as fh:
            originais = [ln.strip() for ln in fh if ln.strip()]
    except OSError:
        print("RESUMO " + json.dumps(
            {"erro": "não consegui ler a lista de arquivos — tente de novo."},
            ensure_ascii=False))
        return 0
    if not originais:
        print("RESUMO " + json.dumps(
            {"erro": "a lista veio vazia — nada pra gerar."}, ensure_ascii=False))
        return 0

    res = {"total": len(originais), "ok": 0, "ja_existia": 0, "contingencia": 0,
           "falhas": [], "avisos": [], "vias": {}, "mb_gerados": 0.0}
    bytes_gerados = 0
    try:
        if concorrencia.solicitacao() == 1:
            # Caminho antigo intocado: linha no início e nenhuma prova de N.
            for i, caminho in enumerate(originais):
                nome = os.path.basename(caminho)
                print("PROGRESS %d/%d %s" % (
                    i + 1, len(originais), nome), flush=True)
                try:
                    if not os.path.exists(caminho):
                        res["falhas"].append({
                            "arquivo": nome,
                            "motivos": ["o arquivo não está mais no disco"]})
                        continue
                    situacao, probe = manifesto.classificar(caminho)
                    if situacao == "ilegivel":
                        res["falhas"].append({
                            "arquivo": nome, "motivos": [_MOTIVO_VIDEO_ILEGIVEL]})
                        continue
                    if args.codec == "prores":
                        via = receita.detectar_via(
                            caminho, probe, codec="prores")
                        r = gerar_um(
                            caminho, probe, args.escala, via, codec="prores")
                    else:
                        via = receita.detectar_via(caminho, probe)
                        # Mantem a chamada posicional antiga para integradores locais.
                        r = gerar_um(caminho, probe, args.escala, via)
                except Exception as e:  # um clipe podre não derruba o lote
                    res["falhas"].append({"arquivo": nome, "motivos": [str(e)]})
                    continue
                bytes_gerados += _agregar_resultado(
                    res, nome, r, via, args.codec)
        else:
            # N>1: triagem serial primeiro; só transcodificação ocupa o pool.
            resultados = {}
            trabalhos = []
            progresso = 0
            for indice, caminho in enumerate(originais):
                nome = os.path.basename(caminho)
                try:
                    terminal, trabalho = _resultado_entrada(caminho, args)
                except Exception as exc:
                    terminal = {"status": "falha", "proxy": None, "via": "cpu",
                                "motivos": [str(exc)]}
                    trabalho = None
                if trabalho is not None:
                    trabalho["indice"] = indice
                    trabalhos.append(trabalho)
                    continue
                progresso += 1
                print("PROGRESS %d/%d %s" % (
                    progresso, len(originais), nome), flush=True)
                resultados[indice] = (
                    nome, terminal, terminal.get("via") or "cpu")

            if trabalhos:
                try:
                    n = concorrencia.resolver_n(
                        trabalhos, args.escala, args.codec, executar=_rodar_ffmpeg)
                except Exception as exc:
                    n = 1
                    print("AVISO " + json.dumps({
                        "aviso": "Não consegui provar a fila paralela; segui um por vez.",
                        "motivo": str(exc),
                    }, ensure_ascii=False), flush=True)
                progresso = _executar_pool(
                    trabalhos, n, len(originais), progresso, args, resultados)

            # Agrega na ordem original: o RESUMO fica idêntico ao serial mesmo
            # quando as conclusões (e as linhas PROGRESS) chegam fora de ordem.
            for indice in range(len(originais)):
                nome, resultado, via = resultados[indice]
                bytes_gerados += _agregar_resultado(
                    res, nome, resultado, via, args.codec)
    except KeyboardInterrupt:
        cancelar_ffmpegs_ativos()
        raise
    res["mb_gerados"] = round(bytes_gerados / (1024.0 * 1024.0), 2)
    print("RESUMO " + json.dumps(res, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    import sys
    sys.exit(main())
