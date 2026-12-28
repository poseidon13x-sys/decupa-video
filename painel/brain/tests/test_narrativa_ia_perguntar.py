# -*- coding: utf-8 -*-
"""brain/falas/narrativa_ia.py::perguntar — ≤ 3 perguntas por rodada no formato
do contrato, «decida por mim» posto pelo código, opções com trecho_ids reais,
rodada 1 com duração/destino, fim, banco fixo de reserva. Transporte falso."""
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
IDS = set(t["id"] for t in CORPUS["trechos"])
LUNA = "openai/gpt-6-luna"


class _Resposta(object):
    def __init__(self, dado):
        self._bytes = json.dumps(dado).encode("utf-8")

    def read(self):
        return self._bytes

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _ok(dados, custo=0.0008):
    return {"id": "gen-2", "model": LUNA,
            "choices": [{"message": {"content": json.dumps(dados, ensure_ascii=False)},
                         "finish_reason": "stop"}],
            "usage": {"cost": custo, "prompt_tokens": 800, "completion_tokens": 90,
                      "completion_tokens_details": {"reasoning_tokens": 30}}}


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


def _formato_ok(q):
    assert set(["id", "header", "question", "multi_select", "options", "decida_por_mim"]) <= set(q)
    assert q["decida_por_mim"] is True
    assert len(q["header"]) <= N.HEADER_MAX
    assert N.MIN_OPCOES <= len(q["options"]) <= N.MAX_OPCOES
    for o in q["options"]:
        assert 0 < len(o["label"]) <= N.LABEL_MAX
        assert len(o.get("description", "")) <= N.DESCRICAO_MAX
        assert not N._RE_DECIDA.search(o["label"])
        assert set(o.get("trecho_ids") or []) <= IDS


def test_rodada_1_sem_alvo_pergunta_duracao_destino_e_quem_escolhe_sem_ia(rede, ficha):
    r = N.perguntar(ficha, [], {}, "", 1, LUNA, chave="k", registrar=_registrar)
    assert rede["pedidos"] == []                       # as 3 vagas são do código
    assert [q["id"] for q in r["questions"]] == ["duracao", "uso", "quem_escolhe"]
    assert r["fim"] is False and r["schema"] == 1 and r["rodada"] == 1
    for q in r["questions"]:
        _formato_ok(q)
    dur = r["questions"][0]
    util = ficha["minutagem_util_s"]
    assert all(o["valor_s"] <= util * N.FATOR_ALVO for o in dur["options"])
    assert "fala útil" in dur["options"][-1]["description"]
    assert r["questions"][2]["options"][0]["label"] == "Proponha com as %d fortes" % len(ficha["fortes"])
    assert r["custo_usd"] == 0 and r["fonte"] == "codigo"


def test_alvo_de_fora_nao_pergunta_duracao(rede, ficha):
    rede["fila"].append(_ok({"fim": True, "questions": []}))
    r = N.perguntar(ficha, [], {"fa000002.bbbb0002.0": "obrigatoria"}, "", 1, LUNA,
                    alvo_externo=True, chave="k", registrar=_registrar)
    assert "duracao" not in [q["id"] for q in r["questions"]]
    assert [q["id"] for q in r["questions"]] == ["uso"]


IA_RODADA_2 = {"fim": False, "questions": [
    {"id": "quem_abre", "header": "Quem abre o vídeo", "question": "Quem abre o vídeo?",
     "multi_select": False, "options": [
         {"label": "Com a Marina se apresentando", "description": "", "refs": ["F1"]},
         {"label": "Com o Rafael emocionado", "description": "fala mais forte", "refs": ["F5"]},
         {"label": "Com uma fala inventada", "description": "", "refs": ["F99"]},
         {"label": "Decida por mim", "description": "", "refs": []}]},
    {"id": "duracao", "header": "Duração", "question": "Quanto tempo?", "multi_select": False,
     "options": [{"label": "30 s", "description": "", "refs": []},
                 {"label": "60 s", "description": "", "refs": []}]},
    {"id": "fecho", "header": "Fecho", "question": "Com que fala termina?", "multi_select": False,
     "options": [{"label": "Com o futuro", "description": "", "refs": ["F9"]}]}]}


def _historico_r1():
    r1 = N.perguntar(N.ficha_local(N.montar_digesto(CORPUS["trechos"])), [], {}, "", 1, LUNA,
                     chave="k", registrar=_registrar)
    return [{"rodada": 1, "questions": r1["questions"],
             "respostas": [{"id": "duracao", "escolhas": [1]}, {"id": "uso", "escolhas": [1]},
                           {"id": "quem_escolhe", "decidaPorMim": True}]}]


def test_rodada_2_perguntas_da_ia_ancoradas_em_falas_reais(rede, ficha):
    hist = _historico_r1()
    rede["fila"].append(_ok(IA_RODADA_2))
    r = N.perguntar(ficha, hist, {}, "quero algo emocionante", 2, LUNA, alvo_s=30, uso="redes",
                    chave="k", sessao="s1", narrativa="n1", registrar=_registrar)
    assert len(r["questions"]) == 1 and r["fim"] is False and r["fonte"] == "ia"
    q = r["questions"][0]
    _formato_ok(q)
    assert q["id"] == "quem_abre" and q["header"] == "Quem abre o"[:12].strip()
    assert [o["trecho_ids"] for o in q["options"]] == [["fa000001.aaaa0001.0"], ["fa000002.bbbb0002.0"]]
    assert q["options"][0]["label"] == "Com a Marina se apresentando · 4,6 s"   # duração real
    assert "description" not in q["options"][0]
    # descartes contados: F99 (rótulo inventado), «duracao» (repetida), «fecho» (1 opção só)
    assert r["descartados"]["inventados"] == 1
    assert r["descartados"]["repetidas"] == 1 and r["descartados"]["sem_opcoes"] == 1
    # o pedido leva a conversa, os estados e o texto livre DEPOIS do digesto
    usuario = rede["pedidos"][0]["messages"][1]["content"]
    assert usuario.startswith("MATERIAL COMPLETO")
    assert "«Quanto tempo de fala você quer?» → 30 s" in usuario
    assert "quero algo emocionante" in usuario
    for t in IDS:
        assert t not in json.dumps(rede["pedidos"][0], ensure_ascii=False)


def test_estados_vao_como_rotulos(rede, ficha):
    rede["fila"].append(_ok({"fim": True, "questions": []}))
    N.perguntar(ficha, [], {"fa000003.cccc0002.0": "obrigatoria", "fa000001.aaaa0003.0": "fora"},
                "", 2, LUNA, alvo_s=30, uso="redes", chave="k", registrar=_registrar)
    usuario = rede["pedidos"][0]["messages"][1]["content"]
    assert "Obrigatórias (★): F9" in usuario and "Fora (✕): F3" in usuario


def test_fim_quando_o_material_ja_responde(rede, ficha):
    rede["fila"].append(_ok({"fim": True, "questions": []}))
    r = N.perguntar(ficha, _historico_r1(), {}, "", 2, LUNA, alvo_s=30, uso="redes",
                    chave="k", registrar=_registrar)
    assert r["fim"] is True and r["questions"] == []


def test_ia_fora_do_ar_usa_o_banco_fixo_do_tipo(rede, ficha):
    rede["fila"] += [_http(500), _http(500), _http(500)]
    r = N.perguntar(ficha, _historico_r1(), {}, "", 2, LUNA, alvo_s=30, uso="redes",
                    chave="k", registrar=_registrar)
    assert r["fonte"] == "reserva" and r["estado"] == "falhou"
    banco = N.banco_perguntas()["por_tipo"][ficha["tipo_sugerido"]]
    assert [q["id"] for q in r["questions"]] == [q["id"] for q in banco][:3]
    for q in r["questions"]:
        _formato_ok(q)
        assert q["origem"] == "reserva"


def test_ia_sem_pergunta_aproveitavel_cai_na_reserva_e_nunca_repete(rede, ficha):
    hist = _historico_r1() + [{"rodada": 2, "questions": [{"id": "reserva_abertura",
                                                         "question": "Como o vídeo começa?"}],
                               "respostas": [{"id": "reserva_abertura", "escolhas": [0]}]}]
    rede["fila"].append(_ok({"fim": False, "questions": []}))
    r = N.perguntar(ficha, hist, {}, "", 3, LUNA, alvo_s=30, uso="redes", chave="k",
                    registrar=_registrar)
    assert "reserva_abertura" not in [q["id"] for q in r["questions"]]
    assert r["questions"] and r["fonte"] == "reserva"


def test_resumir_respostas_le_alvo_uso_e_trechos(ficha):
    hist = _historico_r1()
    hist.append({"rodada": 2, "questions": [N._pergunta("abre", "Abertura", "Quem abre?", [
        N._opcao("Com a Marina", "", ["fa000001.aaaa0001.0"]),
        N._opcao("Com o Rafael", "", ["fa000002.bbbb0002.0"])])],
        "respostas": [{"id": "abre", "escolhas": ["Com o Rafael"]}]})
    res = N.resumir_respostas(hist)
    assert res["alvo_s"] == 30.0 and res["uso"] == "redes"
    assert res["decida_por_mim"] == ["quem_escolhe"]
    assert res["trecho_ids"] == ["fa000002.bbbb0002.0"]
    assert len(res["linhas"]) == 4
