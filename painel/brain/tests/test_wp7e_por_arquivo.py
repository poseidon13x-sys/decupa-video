# -*- coding: utf-8 -*-
"""wp7e — o estado POR ARQUIVO existe em todos os elos que tocam arquivo.

Pedido do dono (26/08): a barra de progresso tem que voltar a mostrar a lista
dos arquivos, preenchendo, um a um. O painel só consegue pintar isso se o
brain gravar o que aconteceu com CADA arquivo — e até aqui:

  * a cópia não carimbava nada para o arquivo que JÁ estava no destino (ele
    ficava «esperando» para sempre na tela, embora estivesse pronto);
  * o movimento só existia em ``estado.itens`` (uma lista à parte, com id sem
    extensão) e nunca em ``porArquivo``;
  * o arquivo que o movimento PULA (é fala) ou que ele recusa (sem proxy) não
    deixava rastro nenhum por arquivo;
  * a fala não gravava nada por arquivo.

``estado.itens`` continua intacto (pin do contrato manual × automático,
``test_preparacao_contrato_progresso_f6``): o wp7e só ESPELHA.
"""
import os

import pytest

from brain import corrente
from brain.ingest import manifesto as mod_manifesto
from brain.proxies import gerar as mod_gerar
from brain.proxies import receita as mod_receita


def _plano(tmp_path, modo="cartao", etapas=None):
    origem = tmp_path / "cartao"
    destino = tmp_path / "evento"
    origem.mkdir(exist_ok=True)
    destino.mkdir(exist_ok=True)
    plano = {
        "versao": 1, "criadoEm": "2026-08-26T04:00:00+00:00", "modo": modo,
        "origem": str(origem), "destino": str(destino), "selecao": [],
        "etapas": etapas or {"backup": modo == "cartao", "proxies": False,
                             "movimento": False, "fala": False},
        "fala": {"modo": "todos", "arquivos": []},
        "preset": {"escala": "metade", "encoder": "libx264"},
        "mapa": {}, "estado": {"fase": "criado", "erro": None, "porArquivo": {}},
        "saidas": {}, "aterrissagem": {"estado": "pendente"},
        "pid": 0, "heartbeat": "",
    }
    caminho = str(tmp_path / "corrente.json")
    corrente.salvar_plano(caminho, plano)
    return caminho, origem, destino


def _selecionar(caminho, arquivos):
    plano = corrente.carregar_plano(caminho)
    plano["selecao"] = [str(a) for a in arquivos]
    corrente.salvar_plano(caminho, plano)


@pytest.fixture
def sem_ffmpeg(monkeypatch):
    monkeypatch.setattr(mod_manifesto, "classificar",
                        lambda c, executar=None: ("ok", {
                            "fps": 30.0, "fps_medio": 30.0, "duracao": 4.0,
                            "largura": 1920, "altura": 1080, "frames": 120,
                            "audios": [], "timecode": "", "bytes": 10}))
    monkeypatch.setattr(mod_receita, "detectar_via", lambda *a, **k: "cpu")

    def fake_gerar(original, probe, escala="metade", via="cpu", **kw):
        alvo = mod_gerar.caminho_proxy(original)
        os.makedirs(os.path.dirname(alvo), exist_ok=True)
        with open(alvo, "wb") as f:
            f.write(b"proxy")
        return {"status": "ok", "proxy": alvo, "via": via, "motivos": []}

    monkeypatch.setattr(mod_gerar, "gerar_um", fake_gerar)
    return fake_gerar


# ------------------------------------------------------------------ cópia
def test_arquivo_que_ja_estava_no_destino_tambem_carimba_a_copia(
        tmp_path, sem_ffmpeg):
    """Retomada: o que já estava lá é PULADO pelo laço — e ficava sem fato
    nenhum no porArquivo, ou seja, «esperando» na lista da tela até o fim."""
    caminho, origem, destino = _plano(tmp_path, modo="cartao")
    a = origem / "A.MOV"; a.write_bytes(b"take-a")
    b = origem / "B.MOV"; b.write_bytes(b"take-b")
    _selecionar(caminho, [a, b])
    # A.MOV já entregue no destino por uma rodada anterior
    (destino / "A.MOV").write_bytes(b"take-a")
    plano = corrente.carregar_plano(caminho)
    plano["mapa"] = {str(a): str(destino / "A.MOV")}
    corrente.salvar_plano(caminho, plano)

    assert corrente.Corrente(caminho).executar() == 0
    por = corrente.carregar_plano(caminho)["estado"]["porArquivo"]
    assert por["A.MOV"]["copia"] == "ja_existia"
    assert por["B.MOV"]["copia"] == "ok"


# -------------------------------------------------------------- movimento
def _maestro_movimento(tmp_path, arquivos_fala=None, com_proxy=True):
    caminho = tmp_path / "corrente.json"
    itens = []
    for i in range(3):
        original = tmp_path / "P{}.MOV".format(i + 1)
        original.write_bytes(b"original")
        if com_proxy:
            proxies = tmp_path / "Proxies"
            proxies.mkdir(exist_ok=True)
            (proxies / "P{}_Proxy.mov".format(i + 1)).write_bytes(b"proxy")
        itens.append({"caminho": str(original), "probe": {"fps": 29.97}})
    plano = {
        "destino": str(tmp_path),
        "etapas": {"proxies": True, "movimento": True, "fala": False},
        "fala": {"modo": "selecao", "arquivos": arquivos_fala or []},
        "estado": {"fase": "proxies", "erro": None, "porArquivo": {}},
        "saidas": {},
    }
    corrente.salvar_plano(str(caminho), plano)
    maestro = corrente.Corrente(str(caminho))
    maestro._itens = itens
    return maestro, itens


def test_movimento_carimba_por_arquivo_quem_ele_pulou_por_ser_fala(tmp_path):
    maestro, itens = _maestro_movimento(
        tmp_path, arquivos_fala=[itens_i for itens_i in []] or None)
    # marca os dois primeiros como fala
    maestro.plano["fala"] = {"modo": "selecao",
                             "arquivos": [itens[0]["caminho"], itens[1]["caminho"]]}
    maestro._rodar_pipeline = lambda *_a: {
        "ok": True, "xmls": [], "resumo": {"takes": 1}, "motivo": ""}

    assert maestro._etapa_movimento() is True
    por = maestro.plano["estado"]["porArquivo"]
    assert por["P1.MOV"]["movimento"] == "pulado_fala"
    assert por["P2.MOV"]["movimento"] == "pulado_fala"
    # o que não é fala nunca é carimbado como fala — o destino dele é o gate
    # do proxy, e é ele que decide a frase da linha
    assert por.get("P3.MOV", {}).get("movimento") != "pulado_fala"


def test_movimento_carimba_por_arquivo_quem_ficou_sem_proxy(tmp_path):
    maestro, _itens = _maestro_movimento(tmp_path, com_proxy=False)
    maestro._rodar_pipeline = lambda *_a: {
        "ok": True, "xmls": [], "resumo": {}, "motivo": ""}

    assert maestro._etapa_movimento() is True
    por = maestro.plano["estado"]["porArquivo"]
    assert [n for n in por if por[n].get("movimento") == "sem_proxy"] == [
        "P1.MOV", "P2.MOV", "P3.MOV"]


def test_o_evento_fonte_espelha_o_item_no_por_arquivo_sem_mexer_nos_itens(
        tmp_path):
    caminho = tmp_path / "corrente.json"
    corrente.salvar_plano(str(caminho), {
        "destino": str(tmp_path), "etapas": {}, "saidas": {},
        "estado": {"fase": "movimento", "erro": None, "porArquivo": {},
                   "itens": [{"id": "P1", "nome": "P1.MOV", "estado": "aguardando"},
                             {"id": "P2", "nome": "P2.MOV", "estado": "aguardando"}]},
    })
    maestro = corrente.Corrente(str(caminho))

    maestro._evento_fonte({"id": "P1", "estado": "movimento_ok"})
    maestro._evento_fonte({"id": "P1", "estado": "ritmo_ok"})
    maestro._evento_fonte({"id": "P2", "estado": "erro"})
    # evento de quem não está na lista não inventa arquivo nenhum
    maestro._evento_fonte({"id": "P9", "estado": "ritmo_ok"})

    est = corrente.carregar_plano(str(caminho))["estado"]
    assert est["porArquivo"]["P1.MOV"]["movimento"] == "ritmo_ok"
    assert est["porArquivo"]["P2.MOV"]["movimento"] == "erro"
    assert "P9.MOV" not in est["porArquivo"]
    # o contrato de itens continua byte a byte o de sempre
    assert est["itens"] == [
        {"id": "P1", "nome": "P1.MOV", "estado": "ritmo_ok"},
        {"id": "P2", "nome": "P2.MOV", "estado": "erro"}]


# ------------------------------------------------------------------- fala
def _maestro_fala(tmp_path, venv=True):
    caminho = tmp_path / "corrente.json"
    itens = []
    for i in range(2):
        original = tmp_path / "F{}.MOV".format(i + 1)
        original.write_bytes(b"original")
        itens.append({"caminho": str(original), "probe": {"fps": 29.97}})
    corrente.salvar_plano(str(caminho), {
        "destino": str(tmp_path),
        "etapas": {"fala": True},
        "fala": {"modo": "todos", "arquivos": []},
        "estado": {"fase": "proxies", "erro": None, "porArquivo": {}},
        "saidas": {},
    })
    maestro = corrente.Corrente(str(caminho))
    maestro._itens = itens
    return maestro


def test_a_fala_carimba_na_fila_antes_e_ok_depois(tmp_path, monkeypatch):
    py = tmp_path / "python.exe"
    py.write_bytes(b"exe")
    monkeypatch.setattr(corrente, "resolver_python_narrativa", lambda _r: str(py))
    maestro = _maestro_fala(tmp_path)
    vistos = {}

    def rodar(*_a):
        vistos.update({n: dict(v) for n, v
                       in maestro.plano["estado"]["porArquivo"].items()})
        return {"ok": True, "xmls": [], "resumo": {"takes": 2}, "motivo": ""}

    maestro._rodar_pipeline = rodar
    assert maestro._etapa_fala() is True
    assert vistos["F1.MOV"]["fala"] == "na_fila"
    por = maestro.plano["estado"]["porArquivo"]
    assert por["F1.MOV"]["fala"] == "ok" and por["F2.MOV"]["fala"] == "ok"


def test_a_fala_que_falhou_fica_dita_por_arquivo(tmp_path, monkeypatch):
    py = tmp_path / "python.exe"
    py.write_bytes(b"exe")
    monkeypatch.setattr(corrente, "resolver_python_narrativa", lambda _r: str(py))
    maestro = _maestro_fala(tmp_path)
    maestro._rodar_pipeline = lambda *_a: {
        "ok": False, "xmls": [], "resumo": None, "motivo": "o motor não respondeu"}

    assert maestro._etapa_fala() is True
    por = maestro.plano["estado"]["porArquivo"]
    # o pipeline da fala não diz QUEM falhou — então, se ele terminou com
    # erro, NENHUM arquivo do lote pode aparecer como «fala lida»
    assert por["F1.MOV"]["fala"] == "erro" and por["F2.MOV"]["fala"] == "erro"
    assert not [n for n, v in por.items() if v.get("fala") == "ok"]


def test_sem_o_componente_de_fala_ninguem_carimba_arquivo(tmp_path, monkeypatch):
    monkeypatch.setattr(corrente, "resolver_python_narrativa", lambda _r: "")
    maestro = _maestro_fala(tmp_path)
    assert maestro._etapa_fala() is True
    assert maestro.plano["estado"]["porArquivo"] == {}


# -------------------------------------------------------- duração por arquivo
def test_o_manifesto_grava_a_duracao_de_cada_arquivo(tmp_path, monkeypatch):
    """wp7e/E3: sem a duração POR ARQUIVO, a comparação «X de material
    analisados em Y» só saberia somar o lote inteiro — e contaria material
    que o elo nem tocou (proxy que já existia, arquivo pulado por ser fala)."""
    caminho, _origem, destino = _plano(tmp_path, modo="pasta")
    a = destino / "A.MOV"; a.write_bytes(b"a" * 500)
    b = destino / "B.MOV"; b.write_bytes(b"b" * 300)
    ruim = destino / "C.MOV"; ruim.write_bytes(b"c" * 100)
    _selecionar(caminho, [a, b, ruim])
    duracoes = {"A.MOV": 600.0, "B.MOV": 300.5}

    def classificar(cam, executar=None):
        nome = os.path.basename(cam)
        if nome not in duracoes:
            return "ilegivel", None
        return "ok", {"fps": 30.0, "fps_medio": 30.0, "duracao": duracoes[nome],
                      "largura": 1920, "altura": 1080, "frames": 150,
                      "audios": [], "timecode": "", "bytes": 10}

    monkeypatch.setattr(mod_manifesto, "classificar", classificar)

    assert corrente.Corrente(caminho).executar() == 0
    plano = corrente.carregar_plano(caminho)
    por = plano["estado"]["porArquivo"]
    assert por["A.MOV"]["duracaoSeg"] == 600.0
    assert por["B.MOV"]["duracaoSeg"] == 300.5
    # o ilegível não tem duração pra fingir
    assert "duracaoSeg" not in por.get("C.MOV", {})
    # e a soma do lote continua batendo com a das partes (wp7b/B1 intacto)
    assert plano["saidas"]["material"]["duracaoSeg"] == pytest.approx(900.5)
