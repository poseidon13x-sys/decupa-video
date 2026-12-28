# -*- coding: utf-8 -*-
"""brain/falas/narrativa_ia.py::partes — esqueleto de 3–6 partes com Σ alvo_s =
alvo × 0,95 e parte ≥ 3 s; reserva estruturas_pt.json; blocos do Diretor.
Transporte falso (urlopen trocado por atributo)."""
import io
import json
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from brain.falas import narrativa_ia as N
from brain.ia import openrouter as OR

FIX = Path(__file__).parent / "fixtures" / "falas" / "narrativa" / "corpus_sintetico.json"
CORPUS = json.loads(FIX.read_text(encoding="utf-8"))
OPUS = "anthropic/claude-opus-5.5"


class _Resposta(object):
    def __init__(self, dado):
        self._bytes = json.dumps(dado).encode("utf-8")

    def read(self):
        return self._bytes

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _ok(dados, custo=0.011):
    return {"id": "gen-3", "model": OPUS,
            "choices": [{"message": {"content": json.dumps(dados, ensure_ascii=False)},
                         "finish_reason": "stop"}],
            "usage": {"cost": custo, "prompt_tokens": 1500, "completion_tokens": 200,
                      "completion_tokens_details": {"reasoning_tokens": 600}}}


def _http(codigo):
    return urllib.error.HTTPError("https://x", codigo, "erro", {}, io.BytesIO(b"falhou"))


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
    return N.ficha_local(N.montar_digesto(CORPUS["trechos"]))


def _registrar(*a, **k):
    return None


def _confere(partes, alvo):
    total = round(alvo * N.FATOR_ALVO, 1)
    assert sum(p["alvo_s"] for p in partes) == pytest.approx(total, abs=1e-6)
    assert all(p["alvo_s"] >= N.PARTE_MIN_S - 1e-9 for p in partes)
    assert [p["id"] for p in partes] == ["p%d" % (i + 1) for i in range(len(partes))]
    for p in partes:
        assert p["alvo_s"] == round(p["alvo_s"], 1)        # décimos de segundo


# ---------------------------------------------------------------- distribuir
@pytest.mark.parametrize("pesos,total", [
    ([20, 35, 30, 15], 57.0), ([1, 1, 1], 9.0), ([90, 5, 5], 28.5), ([10, 80, 5, 5, 0.1], 15.3),
    ([15, 25, 25, 20, 15], 285.0), ([33, 33, 34], 10.0)])
def test_distribuir_soma_exata_e_minimo_de_3_s(pesos, total):
    segs = N.distribuir(pesos, total)
    assert len(segs) == len(pesos)
    assert sum(segs) == pytest.approx(total, abs=1e-9)
    assert min(segs) >= 3.0


@pytest.mark.parametrize("tipo", ["testemunho", "casamento", "institucional"])
@pytest.mark.parametrize("alvo", [15, 30, 45, 60, 90, 120, 300])
def test_estruturas_de_reserva_fecham_a_conta(tipo, alvo):
    _confere(N.partes_reserva(tipo, round(alvo * N.FATOR_ALVO, 1)), alvo)


def test_estruturas_json_somam_100_e_rotulos_em_maiusculas():
    est = N.estruturas()
    assert set(est["estruturas"]) == set(N.TIPOS)
    for e in est["estruturas"].values():
        assert N.PARTES_MIN <= len(e["partes"]) <= N.PARTES_MAX
        assert sum(p["peso_pct"] for p in e["partes"]) == 100
        for p in e["partes"]:
            assert p["rotulo"] == p["rotulo"].upper() and len(p["rotulo"]) <= N.ROTULO_PARTE_MAX


# ---------------------------------------------------------------- com a IA
IA = {"partes": [
    {"rotulo": "Abertura", "pergunta_guia": "Quem somos?", "peso_pct": 17},
    {"rotulo": "O começo na garagem", "pergunta_guia": "Como começou?", "peso_pct": 31},
    {"rotulo": "o que emociona", "pergunta_guia": "O que emociona?", "peso_pct": 33},
    {"rotulo": "FECHO", "pergunta_guia": "Para onde vamos?", "peso_pct": 9}]}


def test_partes_da_ia_normalizadas(rede, ficha):
    rede["fila"].append(_ok(IA))
    r = N.partes(ficha, {"linhas": ["«Quanto tempo?» → 1 min"]}, 60, OPUS, chave="k",
                 sessao="s", narrativa="n1", registrar=_registrar)
    assert r["fonte"] == "ia" and r["estado"] == "pronto"
    _confere(r["partes"], 60)
    assert [p["rotulo"] for p in r["partes"]] == ["ABERTURA", "O COMEÇO NA GARAGEM",
                                                  "O QUE EMOCIONA", "FECHO"]
    assert [p["papel"] for p in r["partes"]] == ["abertura", "meio", "meio", "fecho"]
    assert r["partes"][3]["alvo_s"] >= 3.0                 # 9 % de 57 s = 5,1 s
    assert r["total_s"] == 57.0 and r["alvo_s"] == 60
    assert r["custo_usd"] == pytest.approx(0.011) and r["modelos_usados"] == {"forte": OPUS}
    corpo = rede["pedidos"][0]
    # Opus: dado em parte com cache_control, raciocínio do catálogo, sem seed/temperature
    conteudo = corpo["messages"][1]["content"]
    assert conteudo[0]["cache_control"] == {"type": "ephemeral"}
    assert conteudo[0]["text"].startswith("MATERIAL COMPLETO")
    assert "«Quanto tempo?» → 1 min" in conteudo[1]["text"]
    assert corpo["reasoning"] == {"effort": "medium"}
    assert "seed" not in corpo and "temperature" not in corpo


def test_menos_de_3_partes_usa_a_estrutura_do_tipo(rede, ficha):
    rede["fila"].append(_ok({"partes": IA["partes"][:2]}))
    r = N.partes(ficha, {}, 45, OPUS, tipo="casamento", chave="k", registrar=_registrar)
    assert r["fonte"] == "reserva"
    assert [p["rotulo"] for p in r["partes"]] == [
        p["rotulo"] for p in N.estruturas()["estruturas"]["casamento"]["partes"]]
    _confere(r["partes"], 45)


def test_ia_fora_do_ar_usa_a_estrutura(rede, ficha):
    rede["fila"].append(_http(404))
    r = N.partes(ficha, [], 30, OPUS, chave="k", registrar=_registrar)
    assert r["fonte"] == "reserva" and r["estado"] == "modelo_indisponivel"
    _confere(r["partes"], 30)


def test_alvo_curto_tira_partes_do_meio(rede, ficha):
    rede["fila"].append(_ok(IA))
    r = N.partes(ficha, {}, 10, OPUS, chave="k", registrar=_registrar)
    _confere(r["partes"], 10)                             # 9,5 s → 3 partes de ≥ 3 s
    assert len(r["partes"]) == 3
    assert r["partes"][0]["rotulo"] == "ABERTURA" and r["partes"][-1]["rotulo"] == "FECHO"


def test_alvo_curtissimo_avisa(rede, ficha):
    rede["fila"].append(_ok(IA))
    r = N.partes(ficha, {}, 7, OPUS, chave="k", registrar=_registrar)
    assert len(r["partes"]) == 2 and any("menos de 3 partes" in a for a in r["avisos"])
    _confere(r["partes"], 7)


def test_blocos_do_diretor_viram_as_partes_sem_ia(rede, ficha):
    ctx = {"musica_s": 89, "folga_s": 7, "batidas_s": [0.5, 12.0],
           "blocos": [{"nome": "Abertura", "peso_pct": 25}, {"nome": "Virada", "peso_pct": 50},
                      {"nome": "Fecho", "peso_pct": 25}], "origem": "diretor"}
    r = N.partes(ficha, {}, 82, OPUS, contexto_diretor=ctx, chave="k", registrar=_registrar)
    assert rede["pedidos"] == [] and r["fonte"] == "diretor"
    assert [(p["rotulo"], p["alvo_s"]) for p in r["partes"]] == [
        ("Abertura", 20.5), ("Virada", 41.0), ("Fecho", 20.5)]
    assert [p["papel"] for p in r["partes"]] == ["abertura", "virada", "fecho"]
