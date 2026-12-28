# -*- coding: utf-8 -*-
"""brain/falas/narrativa_ia.py::juiz — Jev como camada de dados (dados_juiz +
emendas) em lote, instruções em inglês, state só com trecho/beat, cache,
reserva, custo em `narrativa_juiz`; erro → vazio + aviso, nunca levanta.
As respostas cruas seguem jev_respostas.json (formato publicado do /decisions)."""
import io
import json
import re
import threading
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from brain.falas import narrativa_ia as N
from brain.ia import jev as JEV
from brain.ia import openrouter as OR

RAIZ = Path(__file__).parent / "fixtures" / "falas"
JEV_FIX = json.loads((RAIZ / "jev_respostas.json").read_text(encoding="utf-8"))
CORPUS = json.loads((RAIZ / "narrativa" / "corpus_sintetico.json").read_text(encoding="utf-8"))
CANDS = dict((c["cid"], c) for c in CORPUS["candidatos"])
PARTES = [{"id": "p1", "rotulo": "ABERTURA", "pergunta_guia": "Quem fala?", "alvo_s": 10.0},
          {"id": "p2", "rotulo": "FECHO", "pergunta_guia": "Para onde vamos?", "alvo_s": 10.0}]
ESCOLHAS = [dict(CANDS["F1"], parte="p1", ref="F1"), dict(CANDS["F9"], parte="p2", ref="F9")]
JUIZ = "typesafe/jev-1.13"
T = JEV_FIX["tres_tipos"]["answers"]


def _resposta_beat():
    """As 5 perguntas do beat no formato cru do Jev (tipos do jev_respostas.json)."""
    return {"model": JEV_FIX["tres_tipos"]["model"],
            "answers": {"serve_ao_beat": T["serve_ao_beat"],
                        "autossuficiente": {"type": "noul", "noul": 0.91},
                        "forca": T["forca"],
                        "tom": {"type": "choice", "choice": "emocionado",
                                "probabilities": {"emocionado": 0.7, "neutro": 0.3},
                                "confidence": 0.66},
                        "precisa_de_contexto": {"type": "noul", "noul": 0.12}},
            "usage": JEV_FIX["tres_tipos"]["usage"]}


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
    """`jev` e `chat` são filas (ou funções do pedido) separadas."""
    estado = {"jev": [], "chat": [], "pedidos": [], "trava": threading.Lock()}

    def abrir(req, timeout=None):
        alvo = "jev" if req.full_url == JEV.URL else "chat"
        corpo = json.loads(req.data.decode("utf-8"))
        with estado["trava"]:
            estado["pedidos"].append((alvo, corpo))
            fila = estado[alvo]
            if callable(fila):
                item = fila(corpo)
            elif fila:
                item = fila.pop(0)
            else:
                raise AssertionError("chamada de rede inesperada (%s)" % alvo)
        if isinstance(item, BaseException):
            raise item
        return _Resposta(item)

    monkeypatch.setattr(urllib.request, "urlopen", abrir)
    monkeypatch.setattr(JEV.time, "sleep", lambda s: None)
    monkeypatch.setattr(OR.time, "sleep", lambda s: None)
    return estado


def _responde_jev(corpo):
    if "faz_sentido_depois" in corpo["questions"]:
        return {"model": JEV_FIX["tres_tipos"]["model"],
                "answers": {"faz_sentido_depois": {"type": "noul", "noul": 0.31}},
                "usage": {"input_tokens": 90, "output_tokens": 4, "cost": 0.000004}}
    return _resposta_beat()


def test_dados_do_juiz_e_emendas_em_lote(rede, tmp_path):
    rede["jev"] = _responde_jev
    linhas = []
    r = N.juiz(ESCOLHAS, PARTES, [("F1", "F9")], JUIZ, pasta_cache_jev=tmp_path / "jev",
               chave="k", sessao="s", narrativa="n1",
               registrar=lambda *a, **k: linhas.append((a, k)))
    assert r["fonte"] == "jev" and r["estado"] == "pronto" and r["falhas"] == 0
    assert r["dados_juiz"] == [
        {"trecho_id": "fa000001.aaaa0001.0", "ref": "F1", "cid": "F1", "parte": "p1",
         "serve_ao_beat": 0.83, "autossuficiente": 0.91, "forca": 2.6, "tom": "emocionado",
         "precisa_de_contexto": 0.12, "fonte": "jev"},
        {"trecho_id": "fa000003.cccc0002.0", "ref": "F9", "cid": "F9", "parte": "p2",
         "serve_ao_beat": 0.83, "autossuficiente": 0.91, "forca": 2.6, "tom": "emocionado",
         "precisa_de_contexto": 0.12, "fonte": "jev"}]
    assert r["emendas"] == [{"de": "fa000001.aaaa0001.0", "para": "fa000003.cccc0002.0",
                             "de_ref": "F1", "para_ref": "F9", "faz_sentido": 0.31, "fonte": "jev"}]
    assert r["pedidos"] == 3
    # custo: 2 beats + 1 emenda, ferramenta narrativa_juiz, detalhe da narrativa
    assert r["custo_usd"] == pytest.approx(2 * 0.000014994 + 0.000004)
    assert r["modelos_usados"] == {"juiz": JUIZ}
    assert all(a[0] == "narrativa_juiz" and a[1] == JUIZ for a, _ in linhas) and len(linhas) == 3
    assert {k["detalhe"]["etapa"] for _, k in linhas} == {"juiz", "juiz_emendas"}
    assert all(k["detalhe"]["narrativa"] == "n1" for _, k in linhas)
    # pedido: instruções em inglês; state só com o trecho/beat
    for alvo, corpo in rede["pedidos"]:
        assert alvo == "jev" and corpo["model"] == JUIZ
        assert set(corpo["state"]) in ({"beat", "excerpt", "duration_s"}, {"previous", "next"})
        for q in corpo["questions"].values():
            assert re.search(r"\b(the|Does|Can|How|What)\b", q["instructions"])
            assert not re.search(r"\b(trecho|fala|você|não)\b", q["instructions"])
        bruto = json.dumps(corpo, ensure_ascii=False)
        assert "fa000001" not in bruto and "fa000003" not in bruto       # nunca o trechoId
    beat = next(c for a, c in rede["pedidos"] if "beat" in c["state"])
    assert beat["state"]["beat"] in ("ABERTURA: Quem fala?", "FECHO: Para onde vamos?")
    assert set(beat["questions"]) == {"serve_ao_beat", "autossuficiente", "forca", "tom",
                                      "precisa_de_contexto"}


def test_cache_nao_pede_de_novo(rede, tmp_path):
    rede["jev"] = _responde_jev
    N.juiz(ESCOLHAS, PARTES, [], JUIZ, pasta_cache_jev=tmp_path / "jev", chave="k",
           registrar=lambda *a, **k: None)
    rede["jev"] = []                     # qualquer pedido agora quebraria o teste
    r = N.juiz(ESCOLHAS, PARTES, [], JUIZ, pasta_cache_jev=tmp_path / "jev", chave="k",
               registrar=lambda *a, **k: None)
    assert r["fonte"] == "cache" and len(r["dados_juiz"]) == 2 and r["custo_usd"] == 0


def test_jev_fora_usa_a_reserva_luna_sem_raciocinio(rede, tmp_path):
    rede["jev"] = lambda corpo: _http(500)
    rede["chat"] = lambda corpo: {"model": "openai/gpt-6-luna", "choices": [{"message": {
        "content": json.dumps({"serve_ao_beat": 0.6, "autossuficiente": 0.4, "forca": 3,
                               "tom": "neutro", "precisa_de_contexto": 0.7})},
        "finish_reason": "stop"}], "usage": {"cost": 0.00002}}
    r = N.juiz(ESCOLHAS[:1], PARTES, [], JUIZ, pasta_cache_jev=tmp_path / "jev", chave="k",
               registrar=lambda *a, **k: None)
    assert r["fonte"] == "reserva" and r["dados_juiz"][0]["forca"] == 3.0
    assert r["modelos_usados"]["juiz_reserva"] == JEV.MODELO_RESERVA
    chat = [c for a, c in rede["pedidos"] if a == "chat"][0]
    assert chat["reasoning"] == {"effort": "none"}
    assert chat["provider"]["data_collection"] == "deny"


def test_erro_em_tudo_devolve_vazio_e_aviso_sem_levantar(rede, tmp_path):
    rede["jev"] = lambda corpo: _http(500)
    rede["chat"] = lambda corpo: _http(500)
    r = N.juiz(ESCOLHAS, PARTES, [("F1", "F9")], JUIZ, pasta_cache_jev=tmp_path / "jev",
               chave="k", registrar=lambda *a, **k: None)
    assert r["ok"] is True and r["dados_juiz"] == [] and r["emendas"] == []
    assert r["falhas"] == 3 and any("juiz não respondeu" in a for a in r["avisos"])


def test_sem_chave_nao_chama_nada(rede, tmp_path, monkeypatch):
    vazio = tmp_path / "vazio.env"
    vazio.write_text("", encoding="utf-8")
    monkeypatch.setenv("DECUPAR_DOTENV", str(vazio))
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    r = N.juiz(ESCOLHAS, PARTES, [], JUIZ, pasta_cache_jev=tmp_path / "jev",
               registrar=lambda *a, **k: None)
    assert rede["pedidos"] == [] and r["dados_juiz"] == [] and r["estado"] == "sem_chave"


def test_juiz_desligado(rede):
    for modelo in ("off", None, ""):
        r = N.juiz(ESCOLHAS, PARTES, [("F1", "F9")], modelo, registrar=lambda *a, **k: None)
        assert r["fonte"] == "off" and r["dados_juiz"] == [] and r["emendas"] == []
        assert any("desligado" in a for a in r["avisos"])
    assert rede["pedidos"] == []


def test_opcao_inventada_pelo_jev_nao_passa(rede, tmp_path):
    def resp(corpo):
        dado = _resposta_beat()
        dado["answers"]["tom"] = {"type": "choice", "choice": "z", "probabilities": {"z": 1}}
        return dado
    rede["jev"] = resp
    r = N.juiz(ESCOLHAS[:1], PARTES, [], JUIZ, pasta_cache_jev=tmp_path / "jev", chave="k",
               registrar=lambda *a, **k: None)
    assert r["dados_juiz"][0]["tom"] is None and r["dados_juiz"][0]["forca"] == 2.6
