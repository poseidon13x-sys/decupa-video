# -*- coding: utf-8 -*-
"""Todo take que entra no projeto leva junto o proxy conhecido do manifesto."""
from pathlib import Path

from brain.editar import diretor, livre


RAIZ = Path(__file__).resolve().parents[2]
PONTE = (RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js").read_text(encoding="utf-8")
FLUXO = (RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js").read_text(encoding="utf-8")
LIVRE_JS = (RAIZ / "extension-vibe" / "js" / "v4" / "livre.js").read_text(encoding="utf-8")
TAKES_JSX = (RAIZ / "jsx" / "takes.jsx").read_text(encoding="utf-8")


def _take(proxy="F:/evento/Proxies/A_Proxy.mov"):
    return {
        "src": "A", "in": 1.0, "out": 5.0, "orig": "F:/evento/A.MOV",
        "proxy": proxy, "score": 8.0, "pilha": "ouro",
    }


def test_take_ja_importado_tambem_passa_pelo_anexo_de_proxy():
    """O bug: o attach ficava dentro de ``if (!item)`` e ignorava item existente."""
    corpo = TAKES_JSX.split("function takesImportarEAbrirNoSource", 1)[1].split(
        "\nfunction ", 1)[0]
    assert "_takesAnexarProxy(item, proxyPath)" in corpo
    assert "function _takesAnexarProxy" in TAKES_JSX


def test_ponte_oferece_preparo_unico_e_livre_o_usa_antes_das_insercoes():
    assert "function prepararMidias(" in PONTE
    assert "prepararMidias: prepararMidias" in PONTE
    trecho_inserir = LIVRE_JS.split("function inserir(insercoes", 1)[1].split(
        "\n  function ", 1)[0]
    trecho_track = LIVRE_JS.split("function inserirNaTrack(insercoes", 1)[1].split(
        "\n  function ", 1)[0]
    assert "prepararMidias(insercoes)" in trecho_inserir
    assert "prepararMidias(insercoes)" in trecho_track


def test_montar_prepara_o_lote_inteiro_antes_do_primeiro_overwrite():
    trecho = FLUXO.split("var pos = 0.0, falhas = []", 1)[1].split(
        "prog.mostrar(false)", 1)[0]
    assert "ponte.prepararMidias" in trecho
    assert trecho.index("ponte.prepararMidias") < trecho.index("ponte.colocarTake")
    assert "o._proxy" in FLUXO


def test_diretor_anexa_proxies_antes_de_tentar_mutar_a_timeline():
    trecho = FLUXO.split("function aplicarClipsResolvendoMidias", 1)[1].split(
        "\n  function ", 1)[0]
    assert "ponte.anexarProxiesDoPlano" in trecho
    assert trecho.index("ponte.anexarProxiesDoPlano") < trecho.index("ponte.aplicarClips")


def test_livre_preserva_proxy_nas_midias_que_devolve_ao_painel():
    take = _take()
    burst = livre.burst_plan([take], 0.0, 30.0, 30, 1,
                             __import__("random").Random(1))
    surpresa, _ = livre.surpresa_pick(
        [take], __import__("random").Random(1), 1.0, 30.0)
    dupla = livre.planejar_dupla_exposicao(
        [{"path": "F:/evento/B.MOV", "start": 0.0, "end": 1.0}], [take])
    assert burst[0]["proxy"] == take["proxy"]
    assert surpresa["proxy"] == take["proxy"]
    assert dupla[0]["proxy"] == take["proxy"]


def test_diretor_carrega_e_carimba_proxy_no_plano_final():
    man = {
        "originais": {"A": "F:/evento/A.MOV"},
        "proxies": {"A": "F:/evento/Proxies/A_Proxy.mov"},
        "sequencia": {"fps": 30},
        "takes": [{"src": "A", "in": 0, "out": 3, "pilha": "ouro"}],
    }
    pool, _ = diretor.pool_movimento(man)
    assert pool[0]["proxy"].endswith("A_Proxy.mov")
    clips = [{"orig": "F:/evento/A.MOV", "in": 0, "out": 1}]
    diretor.carimbar_proxies(clips, pool)
    assert clips[0]["proxy"].endswith("A_Proxy.mov")
