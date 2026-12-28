# -*- coding: utf-8 -*-
"""brain/falas/narrativa_ia.py::interpretar_pedido — pedido livre → estados extras,
alvo, tom, quem abre/fecha, pessoas fora; rótulos F<n>/P<n> traduzidos e
inventados descartados; leitura local (sem IA) como reserva. Transporte falso."""
import json
import urllib.request
from pathlib import Path

import pytest

from brain.falas import narrativa_ia as N
from brain.ia import openrouter as OR

FIX = Path(__file__).parent / "fixtures" / "falas" / "narrativa" / "corpus_sintetico.json"
CORPUS = json.loads(FIX.read_text(encoding="utf-8"))
LUNA = "openai/gpt-6-luna"
MARINA, RAFAEL, BEATRIZ = ("fa000001::SPEAKER_00", "fa000002::SPEAKER_00", "fa000003::SPEAKER_00")


class _Resposta(object):
    def __init__(self, dado):
        self._bytes = json.dumps(dado).encode("utf-8")

    def read(self):
        return self._bytes

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _ok(dados):
    return {"id": "gen-5", "model": LUNA,
            "choices": [{"message": {"content": json.dumps(dados, ensure_ascii=False)},
                         "finish_reason": "stop"}],
            "usage": {"cost": 0.0004, "prompt_tokens": 700, "completion_tokens": 40}}


@pytest.fixture
def rede(monkeypatch):
    estado = {"fila": [], "pedidos": []}

    def abrir(req, timeout=None):
        estado["pedidos"].append(json.loads(req.data.decode("utf-8")))
        if not estado["fila"]:
            raise AssertionError("chamada de rede inesperada")
        item = estado["fila"].pop(0)
        if isinstance(item, BaseException):
            raise item
        return _Resposta(item)

    monkeypatch.setattr(urllib.request, "urlopen", abrir)
    monkeypatch.setattr(OR.time, "sleep", lambda s: None)
    return estado


@pytest.fixture
def ficha():
    """Ficha com os nomes por autoapresentação (IA falsa lê «eu sou a …»)."""
    f = N.analisar(N.montar_digesto(CORPUS["trechos"]), LUNA, ia=N.IA_FALSA)
    assert [p["nome"] for p in f["pessoas"]] == ["Marina", "Rafael", "Pessoa 2", "Beatriz"]
    return f


def _registrar(*a, **k):
    return None


def test_pedido_traduzido_e_validado(rede, ficha):
    rede["fila"].append(_ok({"obrigatorias": ["F9", "F77"], "fora": ["F3"], "alvo_s": 40,
                             "tom": "emocionado", "pessoa_abre": "P1", "pessoa_fecha": "P4",
                             "pessoas_fora": ["P2", "P8"]}))
    r = N.interpretar_pedido("abre com a Marina, tira o Rafael, fecha com a Beatriz, 40 s",
                             ficha, CORPUS["candidatos"], LUNA, chave="k", narrativa="n1",
                             registrar=_registrar)
    assert r["fonte"] == "ia" and r["estado"] == "pronto"
    assert r["estados_extra"] == {"fa000003.cccc0002.0": "obrigatoria",
                                  "fa000001.aaaa0003.0": "fora"}
    assert r["alvo_s"] == 40.0 and r["tom"] == "emocionado"
    assert r["pessoa_abre"] == MARINA and r["pessoa_fecha"] == BEATRIZ
    assert r["pessoas_fora"] == [RAFAEL]
    assert r["descartados"] == {"inventados": 1, "pessoas_inventadas": 1}
    usuario = rede["pedidos"][0]["messages"][1]["content"]
    assert usuario.startswith("MATERIAL COMPLETO") and "tira o Rafael" in usuario
    assert "P1 = Marina" in usuario


def test_fala_sem_recorte_nao_vira_estado(rede, ficha):
    # F10 é a variação (sem candidato na lista): não vira ★
    rede["fila"].append(_ok({"obrigatorias": ["F10"], "fora": [], "alvo_s": None, "tom": None,
                             "pessoa_abre": None, "pessoa_fecha": None, "pessoas_fora": []}))
    r = N.interpretar_pedido("usa a última da Beatriz", ficha, CORPUS["candidatos"], LUNA,
                             chave="k", registrar=_registrar)
    assert r["estados_extra"] == {} and r["descartados"]["sem_recorte"] == 1
    assert r["alvo_s"] is None and r["pessoa_abre"] is None


def test_leitura_local_sem_ia(ficha):
    r = N.pedido_local("tira a Marina e fecha só com a Beatriz", ficha)
    assert r["pessoas_fora"] == [MARINA] and r["pessoa_fecha"] == BEATRIZ
    assert r["pessoa_abre"] is None and r["alvo_s"] is None
    assert N.pedido_local("versão de 1 min, mais emoção", ficha)["alvo_s"] == 60.0
    assert N.pedido_local("versão de 1 min, mais emoção", ficha)["tom"] == "emocionado"
    assert N.pedido_local("quero 45 segundos", ficha)["alvo_s"] == 45.0
    assert N.pedido_local("deixa mais curto", ficha, alvo_atual=60)["alvo_s"] == 45.0
    assert N.pedido_local("começa com o Rafael", ficha)["pessoa_abre"] == RAFAEL
    assert N.pedido_local("abre com a Pessoa 2", ficha)["pessoa_abre"] is None   # nome genérico


def test_ia_fora_do_ar_le_o_pedido_localmente(rede, ficha):
    rede["fila"].append(RuntimeError("sem rede"))
    r = N.interpretar_pedido("tira a Marina e faz 30 s", ficha, CORPUS["candidatos"], LUNA,
                             chave="k", registrar=_registrar)
    assert r["fonte"] == "reserva" and r["estado"] == "falhou"
    assert r["pessoas_fora"] == [MARINA] and r["alvo_s"] == 30.0


def test_pedido_vazio_nao_chama_a_ia(rede, ficha):
    r = N.interpretar_pedido("   ", ficha, [], LUNA, chave="k", registrar=_registrar)
    assert rede["pedidos"] == [] and r["estados_extra"] == {} and r["fonte"] == "codigo"
