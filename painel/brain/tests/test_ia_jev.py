# -*- coding: utf-8 -*-
"""brain/ia/jev.py — juiz Jev (/api/alpha/decisions): perguntas, normalização,
cache, reserva Luna, registro de custo e de decisões, lotes em paralelo.
Nenhum teste fala com a rede."""
import io
import json
import threading
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from brain.ia import jev
from brain.ia import openrouter as OR

FIXTURE = Path(__file__).parent / "fixtures" / "falas" / "jev_respostas.json"
RESPOSTAS = json.loads(FIXTURE.read_text(encoding="utf-8"))

PERGUNTAS = {
    "serve_ao_beat": jev.noul("Does this excerpt serve the beat described in the state?"),
    "melhor_versao": jev.escolha("Which take is best delivered?",
                                 {"a": "take A", "b": "take B", "c": "take C"}),
    "forca": jev.nota("How strong is this excerpt on its own?",
                      ["unusable", "weak", "ok", "strong", "excellent"]),
}
STATE = {"beat": "abertura", "trecho_id": "C001#3", "trecho": "a gente começou do zero"}


class _Resposta(object):
    def __init__(self, dado):
        self._bytes = json.dumps(dado).encode("utf-8")

    def read(self):
        return self._bytes

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _http(codigo):
    return urllib.error.HTTPError("https://x", codigo, "erro", {}, io.BytesIO(b"falhou"))


@pytest.fixture
def rede(monkeypatch):
    """`jev` e `chat` são filas separadas; pedidos anotados por endpoint."""
    estado = {"jev": [], "chat": [], "pedidos": [], "trava": threading.Lock()}

    def abrir(req, timeout=None):
        alvo = "jev" if req.full_url == jev.URL else "chat"
        with estado["trava"]:
            estado["pedidos"].append((alvo, json.loads(req.data.decode("utf-8")),
                                      dict(req.header_items())))
            fila = estado[alvo]
            item = fila(json.loads(req.data.decode("utf-8"))) if callable(fila) else fila.pop(0)
        if isinstance(item, BaseException):
            raise item
        return _Resposta(item)

    monkeypatch.setattr(urllib.request, "urlopen", abrir)
    monkeypatch.setattr(jev.time, "sleep", lambda s: None)
    monkeypatch.setattr(OR.time, "sleep", lambda s: None)
    return estado


@pytest.fixture
def cache(tmp_path):
    return tmp_path / "cache-jev"


# --------------------------------------------------------------- perguntas
def test_construtores_de_pergunta():
    assert jev.noul("Is it?") == {"type": "noul", "instructions": "Is it?"}
    # a API exige criteria de noul como objeto {"true","false"} (string dá HTTP 400)
    assert jev.noul("Is it?", "yes if X")["criteria"] == {"true": "yes if X", "false": "Otherwise."}
    assert jev.noul("Is it?", {"true": "cut it", "false": "keep it"})["criteria"] == \
        {"true": "cut it", "false": "keep it"}
    assert jev.noul("Is it?", {"true": "cut it"})["criteria"] == {"true": "cut it", "false": "Otherwise."}
    assert "YES when cut it NO when keep it" in jev.pedido_reserva(
        {"q": jev.noul("Is it?", {"true": "cut it", "false": "keep it"})})
    assert jev.escolha("Which?", ["a", "b"])["criteria"] == {"a": "a", "b": "b"}
    assert jev.nota("How?", ["bad", "good"])["criteria"] == ["bad", "good"]
    with pytest.raises(ValueError):
        jev.escolha("Which?", ["só uma"])
    with pytest.raises(ValueError):
        jev.nota("How?", [str(i) for i in range(11)])


def test_normalizar_os_tres_tipos():
    cru = RESPOSTAS["tres_tipos"]["answers"]
    n = jev.normalizar(cru["serve_ao_beat"], PERGUNTAS["serve_ao_beat"])
    assert n == {"tipo": "noul", "valor": 0.83, "sim": True, "probabilidades": {},
                 "confianca": None}
    c = jev.normalizar(cru["melhor_versao"], PERGUNTAS["melhor_versao"])
    assert c["valor"] == "b" and c["confianca"] == 0.74
    s = jev.normalizar(cru["forca"], PERGUNTAS["forca"])
    assert s["valor"] == 2.6 and s["nivel"] == 3 and s["probabilidades"]["3"] == 0.55
    assert jev.normalizar({"type": "choice", "choice": "z"},
                          PERGUNTAS["melhor_versao"]) is None
    assert jev.normalizar({"type": "noul", "noul": True}, None)["valor"] == 1.0
    assert jev.normalizar("lixo", None) is None


# ------------------------------------------------------------------ decidir
def test_decidir_pede_no_formato_certo_registra_e_guarda_cache(rede, cache):
    rede["jev"].append(RESPOSTAS["tres_tipos"])
    chamadas = []
    saida = jev.decidir(STATE, PERGUNTAS, chave="k", pasta_cache_jev=cache,
                        registrar=lambda *a, **kw: chamadas.append((a, kw)),
                        detalhe={"etapa": "beat"})
    assert saida["ok"] and saida["fonte"] == "jev" and saida["erro"] is None
    assert saida["modelo"] == "typesafe/jev-1.13-20260917"
    assert saida["respostas"]["melhor_versao"]["valor"] == "b"
    assert saida["custo"] == pytest.approx(0.000014994)
    alvo, corpo, headers = rede["pedidos"][0]
    assert alvo == "jev"
    assert corpo == {"model": "typesafe/jev-1.13", "state": STATE, "questions": PERGUNTAS}
    assert headers["Authorization"] == "Bearer k"
    assert chamadas == [(("falas_narrativa", "typesafe/jev-1.13", "usd", 0.000014994),
                         {"detalhe": {"etapa": "beat"}, "estimado": False,
                          "tokens": {"entrada": 357, "saida": 38}})]
    assert len(list(cache.glob("*.json"))) == 1

    # mesma pergunta de novo: cache, sem rede e sem custo
    de_novo = jev.decidir(STATE, PERGUNTAS, chave="k", pasta_cache_jev=cache)
    assert de_novo["fonte"] == "cache" and de_novo["custo"] == 0.0
    assert de_novo["respostas"] == saida["respostas"]
    assert len(rede["pedidos"]) == 1


def test_cache_funciona_sem_chave(rede, cache, monkeypatch, tmp_path):
    rede["jev"].append(RESPOSTAS["tres_tipos"])
    jev.decidir(STATE, PERGUNTAS, chave="k", pasta_cache_jev=cache)
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.setenv("DECUPAR_DOTENV", str(tmp_path / "vazio.env"))
    assert jev.decidir(STATE, PERGUNTAS, pasta_cache_jev=cache)["fonte"] == "cache"


def test_sem_custo_marca_estimado(rede, cache):
    rede["jev"].append(RESPOSTAS["sem_custo"])
    saida = jev.decidir(STATE, {"serve_ao_beat": PERGUNTAS["serve_ao_beat"]},
                        chave="k", cache=False)
    assert saida["ok"] and saida["estimado"] is True and saida["custo"] == 0.0
    assert saida["respostas"]["serve_ao_beat"]["sim"] is False


def test_opcao_inventada_cai_e_resposta_parcial_nao_vai_pro_cache(rede, cache):
    rede["jev"].append(RESPOSTAS["opcao_inventada"])
    perguntas = {k: PERGUNTAS[k] for k in ("serve_ao_beat", "melhor_versao")}
    saida = jev.decidir(STATE, perguntas, chave="k", pasta_cache_jev=cache)
    assert saida["ok"] and list(saida["respostas"]) == ["serve_ao_beat"]
    assert not list(cache.glob("*.json"))


def test_jev_fora_do_ar_usa_reserva_luna_sem_raciocinio(rede, cache):
    rede["jev"] += [_http(503), _http(503)]
    rede["chat"].append({"choices": [{"message": {"content": json.dumps(
        {"serve_ao_beat": 0.7, "melhor_versao": "c", "forca": 1})}}],
        "usage": {"cost": 0.0003}})
    chamadas = []
    saida = jev.decidir(STATE, PERGUNTAS, chave="k", pasta_cache_jev=cache,
                        registrar=lambda *a, **kw: chamadas.append(a))
    assert saida["ok"] and saida["fonte"] == "reserva"
    assert saida["modelo"] == "openai/gpt-6-luna"
    assert saida["respostas"]["melhor_versao"]["valor"] == "c"
    assert saida["respostas"]["forca"]["valor"] == 1.0
    assert "503" in saida["erro"]
    corpo = [c for a, c, _h in rede["pedidos"] if a == "chat"][0]
    assert corpo["model"] == "openai/gpt-6-luna"
    assert corpo["reasoning"] == {"effort": "none"}
    assert "temperature" not in corpo
    assert corpo["provider"] == {"require_parameters": True, "data_collection": "deny"}
    esquema = corpo["response_format"]["json_schema"]["schema"]
    assert esquema["properties"]["melhor_versao"]["enum"] == ["a", "b", "c"]
    assert esquema["properties"]["forca"] == {"type": "integer", "minimum": 0, "maximum": 4}
    assert corpo["messages"][1]["content"].startswith("STATE:\n")
    assert chamadas == [("falas_narrativa", "openai/gpt-6-luna", "usd", 0.0003)]
    assert not list(cache.glob("*.json"))       # reserva não entra no cache do Jev


def test_tudo_fora_do_ar_nao_derruba(rede, cache):
    rede["jev"] += [_http(500), _http(500)]
    rede["chat"] += [_http(400)]
    saida = jev.decidir(STATE, PERGUNTAS, chave="k", pasta_cache_jev=cache)
    assert saida["ok"] is False and saida["fonte"] == "nenhuma"
    assert "reserva falhou" in saida["erro"]


def test_sem_chave_nao_derruba(monkeypatch, tmp_path, cache):
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.setenv("DECUPAR_DOTENV", str(tmp_path / "vazio.env"))
    saida = jev.decidir(STATE, PERGUNTAS, pasta_cache_jev=cache)
    assert saida["ok"] is False and "chave" in saida["erro"]
    assert jev.decidir(STATE, {}, chave="k")["erro"] == "nenhuma pergunta"


def test_state_grande_demais_vai_direto_pra_reserva(rede, cache):
    rede["chat"].append({"choices": [{"message": {"content": '{"serve_ao_beat": 0.1}'}}],
                         "usage": {"cost": 0.001}})
    saida = jev.decidir("x" * 200, {"serve_ao_beat": PERGUNTAS["serve_ao_beat"]},
                        chave="k", cache=False, teto_tokens=10)
    assert saida["fonte"] == "reserva"
    assert all(alvo == "chat" for alvo, _c, _h in rede["pedidos"])


def test_sem_reserva_so_relata(rede, cache):
    rede["jev"] += [_http(400)]
    saida = jev.decidir(STATE, PERGUNTAS, chave="k", cache=False, reserva=False)
    assert saida["ok"] is False and "HTTP 400" in saida["erro"]


def test_registro_de_decisoes_sem_o_texto_do_state(rede, cache, tmp_path):
    rede["jev"].append(RESPOSTAS["tres_tipos"])
    pasta = tmp_path / "trabalho"
    jev.decidir(STATE, PERGUNTAS, chave="k", pasta_cache_jev=cache, log=pasta,
                etapa="melhor_versao", contexto={"grupo": "g1"})
    linhas = (pasta / "analise_fala" / "decisoes_motor.jsonl").read_text(
        encoding="utf-8").splitlines()
    assert len(linhas) == 1
    registro = json.loads(linhas[0])
    assert registro["etapa"] == "melhor_versao" and registro["fonte"] == "jev"
    assert registro["respostas"] == {"serve_ao_beat": 0.83, "melhor_versao": "b",
                                     "forca": 2.6}
    assert registro["contexto"] == {"grupo": "g1"}
    assert "começou do zero" not in linhas[0]
    assert len(registro["state_sha1"]) == 40


# ------------------------------------------------------------------ em lotes
def test_em_lotes_um_por_pedido_em_paralelo(rede, cache):
    def responder(corpo):
        sim = 0.9 if "forte" in corpo["state"] else 0.1
        return {"answers": {"serve_ao_beat": {"type": "noul", "noul": sim}},
                "usage": {"cost": 0.00001}}

    rede["jev"] = responder
    itens = [{"id": "t%d" % i, "state": ("fala forte %d" if i % 2 else "fala fraca %d") % i}
             for i in range(6)]
    saida = jev.em_lotes(itens, {"serve_ao_beat": PERGUNTAS["serve_ao_beat"]},
                         chave="k", pasta_cache_jev=cache)
    assert saida["pedidos"] == 6 and saida["falhas"] == 0
    assert saida["custo"] == pytest.approx(0.00006)
    assert saida["itens"]["t1"]["respostas"]["serve_ao_beat"]["sim"] is True
    assert saida["itens"]["t2"]["respostas"]["serve_ao_beat"]["sim"] is False
    assert all(c["state"].startswith("fala") for _a, c, _h in rede["pedidos"])


def test_em_lotes_empacotado_devolve_por_item(rede, cache):
    rede["jev"].append(RESPOSTAS["em_pacote"])
    itens = [{"id": "a", "state": "um"}, {"id": "b", "state": "dois"}]
    saida = jev.em_lotes(itens, {"serve_ao_beat": PERGUNTAS["serve_ao_beat"]},
                         max_itens_por_pedido=2, chave="k", pasta_cache_jev=cache)
    assert saida["pedidos"] == 1
    assert saida["itens"]["a"]["respostas"]["serve_ao_beat"]["valor"] == 0.9
    assert saida["itens"]["b"]["respostas"]["serve_ao_beat"]["valor"] == 0.1
    corpo = rede["pedidos"][0][1]
    assert corpo["state"] == {"items": [{"id": "a", "content": "um"},
                                        {"id": "b", "content": "dois"}]}
    assert set(corpo["questions"]) == {"i0__serve_ao_beat", "i1__serve_ao_beat"}
    assert '"b"' in corpo["questions"]["i1__serve_ao_beat"]["instructions"]


def test_empacotar_respeita_teto_de_tokens():
    itens = [{"id": i, "state": "x" * 35} for i in range(5)]      # 10 tokens cada
    pacotes = jev._empacotar(itens, None, max_itens=10, teto=25)
    assert [len(p) for p in pacotes] == [2, 2, 1]
