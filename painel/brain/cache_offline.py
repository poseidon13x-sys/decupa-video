# -*- coding: utf-8 -*-
"""Cinto de segurança do cache de IA offline — amarra modelos/ ao ambiente.

O pacote offline traz os modelos em <raiz>/modelos/ (huggingface, torch,
nltk_data), mas o perfil de uma máquina limpa não sabe disso: sem apontar
HF_HOME/TORCH_HOME/NLTK_DATA para cá, a primeira decupagem de FALA tenta
baixar tudo da internet (auditoria _auditoria/02-rede.md, caixas C1–C4).

amarrar_cache() aponta as variáveis para o que veio embutido — só quando o
usuário ainda não definiu — e recria os arquivos de snapshot do cache
HuggingFace a partir de modelos/huggingface/LINKS.json (hardlinks, o layout
com que o pacote foi fechado). O instalador já faz isso; isto é o cinto de
segurança para funcionar também sem instalador.

Caminho de conveniência: NUNCA levanta exceção (fail-soft). Chamar no topo
dos módulos que importam torch/whisperx/nltk, ANTES dos imports pesados —
huggingface_hub captura HF_HOME no próprio import.

Restaurado em 2026-08-20 na bancada Mac (B2/B3): a reforma de UI trocou este
cinto pelos "componentes remotos" (download sob demanda) e a Narrativa parou
de rodar em máquina sem o baixador funcionando. Os dois convivem — se o
componente remoto chegar, ótimo; se a pasta modelos/ existir, a fala roda
offline do mesmo jeito.
"""
import json
import os
import sys

# Fonte local EXPLÍCITA de modelos, fora da raiz do produto (correção Mac
# 2026-08-20): quando o editor já tem os 5,6 GB de modelos em outro lugar do
# disco, quem dispara o Python (painel/instalador/script) exporta esta
# variável em vez de duplicar a pasta. Vence <raiz>/modelos quando é um
# diretório de verdade; se não for, o comportamento é exatamente o legado.
VAR_MODELOS = "DECUPA_MODELOS"


def _raiz_do_pacote(raiz=None):
    if raiz:
        return os.path.abspath(os.fspath(raiz))
    # brain/cache_offline.py -> a raiz do pacote é a pasta pai de brain/
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _pasta_modelos(raiz):
    """Onde estão os modelos: fonte local explícita ou <raiz>/modelos."""
    externa = os.environ.get(VAR_MODELOS)
    if externa:
        externa = os.path.abspath(os.path.expanduser(externa))
        if os.path.isdir(externa):
            return externa
    embutida = os.path.join(raiz, "modelos")
    return embutida if os.path.isdir(embutida) else None


def _amarrar_variaveis(modelos, res):
    hf = os.path.join(modelos, "huggingface")
    if os.path.isdir(hf):
        if not os.environ.get("HF_HOME"):
            os.environ["HF_HOME"] = hf
            res["HF_HOME"] = hf
        hub = os.path.join(hf, "hub")
        if not os.environ.get("HUGGINGFACE_HUB_CACHE"):
            os.environ["HUGGINGFACE_HUB_CACHE"] = hub
            res["HUGGINGFACE_HUB_CACHE"] = hub
    torch_dir = os.path.join(modelos, "torch")
    if os.path.isdir(torch_dir) and not os.environ.get("TORCH_HOME"):
        os.environ["TORCH_HOME"] = torch_dir
        res["TORCH_HOME"] = torch_dir
    nltk_dir = os.path.join(modelos, "nltk_data")
    if os.path.isdir(nltk_dir):
        atual = os.environ.get("NLTK_DATA")
        if not atual:
            os.environ["NLTK_DATA"] = nltk_dir
        elif nltk_dir not in atual.split(os.pathsep):
            os.environ["NLTK_DATA"] = atual + os.pathsep + nltk_dir
        res["NLTK_DATA"] = nltk_dir


def _aviso(res, msg):
    res["avisos"].append(msg)
    try:
        print("AVISO cache_offline: " + msg, file=sys.stderr)
    except Exception:
        pass


def _recriar_links(hf, res):
    """Recria os arquivos de snapshots faltantes (hardlink blob -> snapshot).

    Sem cópia silenciosa de arquivo grande: se o hardlink falhar, registra
    aviso no stderr e segue — o download ficaria por conta do HF na hora.
    """
    links_json = os.path.join(hf, "LINKS.json")
    if not os.path.isfile(links_json):
        return
    hub = os.path.join(hf, "hub")
    try:
        with open(links_json, encoding="utf-8") as fh:
            entradas = json.load(fh)
    except (OSError, ValueError) as e:
        _aviso(res, "não consegui ler LINKS.json ({})".format(e))
        return
    if not isinstance(entradas, list):
        _aviso(res, "LINKS.json não é uma lista de pares link/blob")
        return
    for ent in entradas:
        try:
            link, blob = ent["link"], ent["blob"]
        except (TypeError, KeyError):
            continue
        alvo = os.path.join(hub, link)
        fonte = os.path.join(hub, blob)
        if os.path.exists(alvo):
            res["links_presentes"] += 1
            continue
        if not os.path.isfile(fonte):
            _aviso(res, "blob ausente para {} ({})".format(link, blob))
            continue
        try:
            os.makedirs(os.path.dirname(alvo), exist_ok=True)
            os.link(fonte, alvo)
            res["links_recriados"] += 1
        except OSError as e:
            _aviso(res, "não consegui recriar {} via hardlink ({})".format(link, e))


def amarrar_cache(raiz=None):
    """Amarra o cache de IA embutido no pacote às variáveis de ambiente.

    Devolve um dicionário com o que foi amarrado (cada variável traz o
    caminho quando esta chamada a definiu, ou None) e quantos links de
    snapshot foram recriados. Nunca levanta exceção.
    """
    res = {
        "raiz": None,
        "modelos": None,
        "HF_HOME": None,
        "HUGGINGFACE_HUB_CACHE": None,
        "TORCH_HOME": None,
        "NLTK_DATA": None,
        "links_recriados": 0,
        "links_presentes": 0,
        "avisos": [],
    }
    try:
        raiz = _raiz_do_pacote(raiz)
        res["raiz"] = raiz
        modelos = _pasta_modelos(raiz)
        if not modelos:
            return res
        res["modelos"] = modelos
        _amarrar_variaveis(modelos, res)
        hf = os.path.join(modelos, "huggingface")
        if os.path.isdir(hf):
            _recriar_links(hf, res)
    except Exception as e:  # fail-soft de ponta a ponta
        _aviso(res, "falha inesperada, seguindo sem o cache embutido ({})".format(e))
    return res
