"""Materializa em memória os takes referenciados por um acervo de assunto."""
from copy import deepcopy
import json
import os


def _canon(caminho):
    return str(caminho or "").replace("\\", "/").casefold()


def _ler(caminho):
    try:
        with open(caminho, encoding="utf-8") as arquivo:
            dado = json.load(arquivo)
    except (OSError, TypeError, ValueError):
        return None
    return dado if isinstance(dado, dict) else None


def _frame(segundos, fps):
    from brain.assunto_imagem import _frame as frame_canonico
    return frame_canonico(segundos, fps)


def manifestos_referenciados(manifesto, caminho_derivado):
    """Fontes reais de um derivado; manifesto comum continua sendo uma fonte."""
    if (not isinstance(manifesto, dict) or
            manifesto.get("derivado_assunto") is not True or
            not isinstance(manifesto.get("referencias"), list)):
        return [(caminho_derivado, manifesto)] if isinstance(manifesto, dict) else []

    pasta = os.path.dirname(os.path.abspath(caminho_derivado or "."))
    fontes, vistos = [], set()
    for referencia in manifesto.get("referencias") or []:
        if not isinstance(referencia, dict) or not referencia.get("manifestoOrigem"):
            continue
        caminho = str(referencia["manifestoOrigem"])
        if not os.path.isabs(caminho):
            caminho = os.path.join(pasta, caminho)
        chave = os.path.normcase(os.path.abspath(caminho))
        if chave in vistos:
            continue
        vistos.add(chave)
        fonte = _ler(caminho)
        if fonte is not None:
            fontes.append((caminho, fonte))
    return fontes


def materializar(manifesto, caminho_derivado):
    """Devolve a visão com takes reais sem modificar nenhum manifesto no disco."""
    if (not isinstance(manifesto, dict) or
            manifesto.get("derivado_assunto") is not True or
            not isinstance(manifesto.get("referencias"), list)):
        return manifesto

    resultado = deepcopy(manifesto)
    takes, lixo, originais, resolucoes, orientacoes, assuntos = [], [], {}, {}, {}, {}
    uid = str(resultado.get("assunto_uuid") or "")
    pasta = os.path.dirname(os.path.abspath(caminho_derivado or "."))

    for indice, referencia in enumerate(resultado.get("referencias") or []):
        if not isinstance(referencia, dict) or not referencia.get("manifestoOrigem"):
            continue
        caminho_origem = str(referencia["manifestoOrigem"])
        if not os.path.isabs(caminho_origem):
            caminho_origem = os.path.join(pasta, caminho_origem)
        fonte = _ler(caminho_origem)
        if fonte is None:
            continue
        try:
            fps = float(((fonte.get("sequencia") or {}).get("fps")) or
                        fonte.get("fps") or 30)
            frame_referencia = float(referencia.get("inFrame"))
        except (TypeError, ValueError):
            continue
        mapas_originais = fonte.get("originais") or {}
        mapas_proxy = fonte.get("proxies") or {}
        achado, descartado = None, False
        for lista, eh_lixo in ((fonte.get("takes") or [], False),
                               (fonte.get("lixo") or [], True)):
            for item in lista:
                if not isinstance(item, dict):
                    continue
                original = item.get("orig") or mapas_originais.get(item.get("src")) or item.get("src")
                try:
                    mesmo_frame = _frame(item.get("in") or 0, fps) == frame_referencia
                except (TypeError, ValueError):
                    mesmo_frame = False
                if _canon(original) == _canon(referencia.get("orig")) and mesmo_frame:
                    achado, descartado = item, eh_lixo
                    break
            if achado is not None:
                break
        if achado is None:
            continue

        copia = deepcopy(achado)
        chave = "ASSUNTO_REF_%d" % indice
        src_origem = achado.get("src")
        copia["src"] = chave
        copia["_eventoIdOrigem"] = str(referencia.get("eventoIdOrigem") or "")
        copia["_manifestoOrigem"] = caminho_origem
        copia["_vibeDirOrigem"] = os.path.dirname(caminho_origem).replace("\\", "/")
        originais[chave] = referencia.get("orig")
        caminho_original = referencia.get("orig")
        mapa_resolucoes = fonte.get("resolucoes") or {}
        mapa_orientacoes = fonte.get("orientacoes") or {}
        for mapa, destino in ((mapa_resolucoes, resolucoes),
                              (mapa_orientacoes, orientacoes)):
            for caminho_mapa, valor_mapa in mapa.items():
                if _canon(caminho_mapa) == _canon(caminho_original):
                    destino[caminho_original] = deepcopy(valor_mapa)
                    break
        proxy = achado.get("proxy") or mapas_proxy.get(src_origem)
        if proxy:
            copia["proxy"] = proxy
        (lixo if descartado else takes).append(copia)

        assunto_fonte = (((fonte.get("anotacoes") or {}).get("assuntos_nomeados") or {})
                          .get(uid))
        if not uid or not isinstance(assunto_fonte, dict):
            continue
        if uid not in assuntos:
            assuntos[uid] = {chave_a: deepcopy(valor)
                             for chave_a, valor in assunto_fonte.items()
                             if chave_a != "ocorrencias"}
            assuntos[uid]["ocorrencias"] = []
        for ocorrencia in assunto_fonte.get("ocorrencias") or []:
            if (isinstance(ocorrencia, dict) and
                    _canon(ocorrencia.get("orig")) == _canon(referencia.get("orig")) and
                    ocorrencia.get("inFrame") == referencia.get("inFrame")):
                assuntos[uid]["ocorrencias"].append(deepcopy(ocorrencia))

    resultado["takes"] = takes
    resultado["lixo"] = lixo
    resultado["originais"] = originais
    resultado["proxies"] = {}
    resultado["resolucoes"] = resolucoes
    resultado["orientacoes"] = orientacoes
    anotacoes = resultado.get("anotacoes")
    if not isinstance(anotacoes, dict):
        anotacoes = {}
    resultado["anotacoes"] = anotacoes
    resultado["anotacoes"]["assuntos_nomeados"] = assuntos
    return resultado
