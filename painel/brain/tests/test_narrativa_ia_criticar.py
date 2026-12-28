# -*- coding: utf-8 -*-
"""brain/falas/narrativa_ia.py::criticar — checklist pt-BR em código, ≤ 2
iterações da IA forte, trocas só entre candidatos validados, fecho sem citação
inventada, sugestões; reserva sem IA. Transporte falso."""
import json
import urllib.request
from pathlib import Path

import pytest

from brain.falas import narrativa_ia as N
from brain.ia import openrouter as OR

FIX = Path(__file__).parent / "fixtures" / "falas" / "narrativa" / "corpus_sintetico.json"
CORPUS = json.loads(FIX.read_text(encoding="utf-8"))
CANDS = CORPUS["candidatos"]
POR_CID = dict((c["cid"], c) for c in CANDS)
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


def _ok(dados, custo=0.02):
    return {"id": "gen-6", "model": OPUS,
            "choices": [{"message": {"content": json.dumps(dados, ensure_ascii=False)},
                         "finish_reason": "stop"}],
            "usage": {"cost": custo, "prompt_tokens": 3000, "completion_tokens": 250,
                      "completion_tokens_details": {"reasoning_tokens": 900}}}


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


def _bloco(cid, ordem, parte):
    """Bloco no formato proposta-<n>.json (SEM cid: o código liga pelo trecho+tempos)."""
    c = POR_CID[cid]
    return {"ordem": ordem, "parte": parte, "trecho_id": c["trecho_id"], "trechoId": c["trecho_id"],
            "in_s": c["in_s"], "out_s": c["out_s"], "dur_s": c["dur_s"], "texto": c["texto"],
            "pessoa": c["pessoa"], "pessoa_id": c["pessoa_id"]}


def _proposta():
    return {"alvo_s": 20, "blocos": [_bloco("F3", 1, "p1"), _bloco("F6", 2, "p2"),
                                     _bloco("F7", 3, "p3")]}


def _registrar(*a, **k):
    return None


def test_checklist_em_codigo():
    blocos = _proposta()["blocos"]
    N._ligar_blocos(blocos, CANDS)
    assert [b["cid"] for b in blocos] == ["F3", "F6", "F7"]
    regras = [(p["ordem"], p["regra"]) for p in N.checklist(blocos, POR_CID)]
    assert regras == [(1, "abre_com_conectivo"), (1, "anafora_solta"), (3, "fecha_com_muleta")]
    ok = [_bloco("F1", 1, "p1"), _bloco("F9", 2, "p2")]
    N._ligar_blocos(ok, CANDS)
    assert N.checklist(ok, POR_CID) == []
    for inicio in ("E aí", "Então", "Mas", "Tipo", "Né", "Olha", "Enfim", "É"):
        assert N._abre_mal(inicio + " a gente fez tudo.")
    for fim in ("né?", "sabe?", "entendeu?", "tá?"):
        assert N._fecha_mal("Foi lindo, " + fim)
    assert not N._fecha_mal("Foi lindo.")


def test_duas_iteracoes_trocas_validadas_e_fecho_conferido(rede):
    dig = N.montar_digesto(CORPUS["trechos"])
    # rótulos: F3.1 = cand F3, F5.1 = F6, F6.1 = F7, F1.1 = F1, F9.1 = F9
    rede["fila"].append(_ok({
        "trocas": [{"sai": "F3.1", "entra": "F1.1", "motivo": "abre com apresentação"},
                   {"sai": "F77.1", "entra": "F2.1", "motivo": "inventado"},
                   {"sai": "F5.1", "entra": "F6.1", "motivo": "entra já está na proposta"}],
        "fecho": "Abre com «Oi, eu sou a Marina» e termina na cooperativa.",
        "sugestoes": [{"rotulo": "Versão de 40 s", "pedido": "faça uma versão de 40 segundos"}]}))
    rede["fila"].append(_ok({
        "trocas": [{"sai": "F6.1", "entra": "F9.1", "motivo": "fecha sem muleta"}],
        "fecho": "Fecha dizendo «a gente venceu tudo».",
        "sugestoes": []}))
    r = N.criticar(_proposta(), CANDS, OPUS, digesto=dig, chave="k", sessao="s", narrativa="n1",
                   registrar=_registrar)
    assert len(rede["pedidos"]) == 2 and r["iteracoes"] == 2 and r["fonte"] == "ia"
    assert [(t["iteracao"], t["sai"], t["entra"]) for t in r["trocas"]] == [(1, "F3", "F1"), (2, "F7", "F9")]
    assert [b["trecho_id"] for b in r["blocos"]] == ["fa000001.aaaa0001.0", "fa000002.bbbb0002.0",
                                                     "fa000003.cccc0002.0"]
    assert [b["ordem"] for b in r["blocos"]] == [1, 2, 3] and r["blocos"][0]["parte"] == "p1"
    assert r["blocos"][0]["trechoId"] == r["blocos"][0]["trecho_id"]
    assert r["duracao_s"] == pytest.approx(4.6 + 7.4 + 6.0)
    assert [p["regra"] for p in r["problemas_antes"]] == ["abre_com_conectivo", "anafora_solta",
                                                          "fecha_com_muleta"]
    assert r["problemas"] == []
    assert r["descartados"]["sai_invalido"] == 1 and r["descartados"]["entra_invalido"] == 1
    # 2º fecho cita fala que não existe → recusado; fica o 1º (citação real da proposta)
    assert r["fecho"] == "Abre com «Oi, eu sou a Marina» e termina na cooperativa."
    assert r["descartados"]["fecho_recusado"] == 1
    assert r["sugestoes"] == [{"rotulo": "Versão de 40 s", "pedido": "faça uma versão de 40 segundos"}]
    assert r["custo_usd"] == pytest.approx(0.04) and r["modelos_usados"] == {"forte": OPUS}
    usuario = rede["pedidos"][0]["messages"][1]["content"]
    assert usuario[0]["text"].startswith("MATERIAL COMPLETO")       # digesto primeiro (cache)
    assert "a proposta abre com «então»" in usuario[1]["text"]
    assert 'F3.1 | p1 | 5,5 s |' in usuario[1]["text"]
    for c in CANDS:
        assert c["trecho_id"] not in json.dumps(rede["pedidos"], ensure_ascii=False)


def test_nunca_passa_de_duas_iteracoes(rede):
    dig = N.montar_digesto(CORPUS["trechos"])
    troca_ruim = {"trocas": [{"sai": "F3.1", "entra": "F3.2", "motivo": "x"}], "fecho": "",
                  "sugestoes": []}
    volta = {"trocas": [{"sai": "F3.2", "entra": "F3.1", "motivo": "x"}], "fecho": "", "sugestoes": []}
    rede["fila"] += [_ok(troca_ruim), _ok(volta), _ok(troca_ruim)]
    r = N.criticar(_proposta(), CANDS, OPUS, digesto=dig, chave="k", registrar=_registrar)
    assert len(rede["pedidos"]) == 2 and r["iteracoes"] == 2
    assert r["problemas"]                      # sobrou problema: vira aviso
    assert any("abre com" in a for a in r["avisos"])
    assert r["fecho"].startswith("Proposta com 3 fala(s)")
    assert r["sugestoes"] == N.sugestoes_padrao(20)


def test_ia_fora_so_checklist(rede):
    rede["fila"].append(RuntimeError("sem rede"))
    r = N.criticar(_proposta(), CANDS, OPUS, chave="k", registrar=_registrar)
    assert r["fonte"] == "reserva" and r["estado"] == "falhou" and r["trocas"] == []
    assert [p["regra"] for p in r["problemas"]] == ["abre_com_conectivo", "anafora_solta",
                                                    "fecha_com_muleta"]
    assert r["blocos"][0]["trecho_id"] == "fa000001.aaaa0003.0"


def test_proposta_limpa_uma_chamada_so(rede):
    rede["fila"].append(_ok({"trocas": [], "fecho": "Proposta equilibrada.", "sugestoes": []}))
    prop = {"alvo_s": 12, "blocos": [_bloco("F1", 1, "p1"), _bloco("F9", 2, "p2")]}
    r = N.criticar(prop, CANDS, OPUS, chave="k", registrar=_registrar)
    assert len(rede["pedidos"]) == 1 and r["fecho"] == "Proposta equilibrada."
    assert r["problemas"] == [] and r["trocas"] == []
