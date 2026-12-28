# -*- coding: utf-8 -*-
"""brain/falas/narrativa_ia.py::candidatos_por_parte — rótulos F<n>.<k>, eco
conferido (≥ 4/5 palavras), rótulo inventado descartado e contado, saída no
formato do solver (notas_ia), reserva heurística. Transporte falso."""
import json
import urllib.request
from pathlib import Path

import pytest

from brain.falas import narrativa_ia as N
from brain.ia import openrouter as OR

FIX = Path(__file__).parent / "fixtures" / "falas" / "narrativa" / "corpus_sintetico.json"
CORPUS = json.loads(FIX.read_text(encoding="utf-8"))
CANDS = CORPUS["candidatos"]
LUNA = "openai/gpt-6-luna"
PARTES = [{"id": "p1", "rotulo": "ABERTURA", "pergunta_guia": "Quem fala?", "alvo_s": 10.0},
          {"id": "p2", "rotulo": "A HISTÓRIA", "pergunta_guia": "Como começou?", "alvo_s": 20.0},
          {"id": "p3", "rotulo": "FECHO", "pergunta_guia": "Para onde vamos?", "alvo_s": 10.0}]


class _Resposta(object):
    def __init__(self, dado):
        self._bytes = json.dumps(dado).encode("utf-8")

    def read(self):
        return self._bytes

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _ok(dados, custo=0.0015):
    return {"id": "gen-4", "model": LUNA,
            "choices": [{"message": {"content": json.dumps(dados, ensure_ascii=False)},
                         "finish_reason": "stop"}],
            "usage": {"cost": custo, "prompt_tokens": 2000, "completion_tokens": 300}}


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
def dig():
    return N.montar_digesto(CORPUS["trechos"])


def _registrar(*a, **k):
    return None


def _e(parte, ref, eco, nota=8, papel="meio", precisa=None):
    return {"parte": parte, "ref": ref, "eco": eco, "nota": nota, "papel": papel,
            "precisa_de": precisa or []}


def test_rotulos_ligam_o_recorte_a_fala_do_digesto(dig):
    mapa, fora = N.rotular_candidatos(CANDS, dig["rotulos"])
    assert fora == 0
    assert mapa["F1.1"]["cid"] == "F1"
    assert mapa["F3.1"]["cid"] == "F3" and mapa["F3.2"]["cid"] == "F4"   # dois recortes do F3
    assert mapa["F5.1"]["cid"] == "F6" and mapa["F9.1"]["cid"] == "F9"
    extra = dict(CANDS[0], cid="F99", trecho_id="nao.existe.0")
    _, fora = N.rotular_candidatos(CANDS + [extra], dig["rotulos"])
    assert fora == 1


def test_eco_confere_com_4_de_5_palavras():
    real = "O que mais me emociona é ver os produtores"
    assert N.eco_confere("O que mais me emociona", real)
    assert N.eco_confere("o que mais me EMOCIONOU", real)          # 4/5
    assert N.eco_confere("que O mais me emociona", real)            # ordem não importa
    assert not N.eco_confere("O que me marcou muito", real)         # 3/5
    assert not N.eco_confere("", real)
    assert N.eco_confere("Então isso mudou", "então isso mudou.")  # recorte curto: tudo


def test_escolhas_validadas_traduzidas_e_contadas(rede, dig):
    rede["fila"].append(_ok({"escolhas": [
        _e("p1", "F1.1", "Oi, eu sou a Marina", 9, "abertura"),
        _e("p1", "F8.1", "Aqui é a Beatriz, eu", 7.5, "abertura"),
        _e("p2", "F2.1", "No começo a gente não", 8),
        _e("p2", "F3.2", "isso mudou quando a cooperativa", 6, "meio", ["F2.1", "F77.1"]),
        _e("p2", "F77.3", "palavras que não existem aqui", 9),          # rótulo inventado
        _e("p2", "F5", "O que mais me emociona", 9),                    # rótulo de fala, não de recorte
        _e("p2", "F5.1", "Uma frase que a IA inventou", 9),            # eco não bate
        _e("p9", "F9.1", "O futuro da cooperativa é", 9),               # parte inexistente
        _e("p3", "F9.1", "O futuro da cooperativa é", 10, "fecho"),
        _e("p3", "F9.1", "O futuro da cooperativa é", 10, "fecho"),     # repetido
    ]}))
    r = N.candidatos_por_parte({"partes": PARTES}, CANDS, dig, "abre com a Marina", LUNA,
                               chave="k", sessao="s", narrativa="n1", registrar=_registrar)
    assert r["fonte"] == "ia" and r["estado"] == "pronto"
    assert [(e["parte"], e["ref"], e["nota"]) for e in r["escolhas"]] == [
        ("p1", "F1", 9.0), ("p1", "F8", 7.5), ("p2", "F2", 8.0), ("p2", "F4", 6.0),
        ("p3", "F9", 10.0)]
    d = r["descartados"]
    assert d["ref_invalido"] == 2 and d["eco_invalido"] == 1 and d["parte_invalida"] == 1
    assert d["repetidos"] == 1 and d["precisa_de_invalido"] == 1 and d["fora_do_digesto"] == 0
    e4 = r["escolhas"][3]
    assert e4["trecho_id"] == "fa000001.aaaa0003.0" and e4["precisa_de"] == ["F2"]
    assert e4["rotulo_ia"] == "F3.2" and e4["eco"] == "isso mudou quando a cooperativa"
    assert r["notas_ia"] == {"p1": {"F1": {"nota": 9.0, "precisa_de": []},
                                    "F8": {"nota": 7.5, "precisa_de": []}},
                             "p2": {"F2": {"nota": 8.0, "precisa_de": []},
                                    "F4": {"nota": 6.0, "precisa_de": ["F2"]}},
                             "p3": {"F9": {"nota": 10.0, "precisa_de": []}}}
    assert [e["ref"] for e in r["por_parte"]["p2"]] == ["F2", "F4"]
    assert any("não existem" in a for a in r["avisos"])
    assert any("não batiam" in a for a in r["avisos"])
    # o pedido: digesto primeiro, recortes com rótulo F<n>.<k>, nenhum trechoId
    usuario = rede["pedidos"][0]["messages"][1]["content"]
    assert usuario.startswith("MATERIAL COMPLETO")
    assert 'F3.1 | 5,5 s | Pessoa 1 | começa com conectivo; depende do que veio antes |' in usuario
    assert "abre com a Marina" in usuario
    bruto = json.dumps(rede["pedidos"][0], ensure_ascii=False)
    for c in CANDS:
        assert c["trecho_id"] not in bruto


def test_limite_por_parte_fica_com_as_maiores_notas(dig):
    mapa, _ = N.rotular_candidatos(CANDS, dig["rotulos"])
    dados = {"escolhas": [_e("p2", r, " ".join(mapa[r]["texto"].split()[:5]), n)
                          for r, n in (("F1.1", 3), ("F2.1", 9), ("F5.1", 7), ("F8.1", 5))]}
    escolhas, cont = N.validar_escolhas(dados, PARTES, mapa, max_por_parte=2)
    assert [e["ref"] for e in escolhas] == ["F2", "F6"] and cont["acima_do_limite"] == 2
    dados = {"escolhas": [dict(_e("p2", "F2.1", "No começo a gente não"), nota=11)]}
    escolhas, cont = N.validar_escolhas(dados, PARTES, mapa)
    assert escolhas == [] and cont["nota_fora"] == 1


def test_ia_fora_do_ar_usa_a_heuristica_e_abertura_limpa(rede, dig):
    rede["fila"].append(RuntimeError("sem rede"))
    estados = {"fa000001.aaaa0003.0": "obrigatoria"}
    r = N.candidatos_por_parte(PARTES, CANDS, dig, "", LUNA, estados=estados, max_por_parte=3,
                               chave="k", registrar=_registrar)
    assert r["fonte"] == "reserva" and r["estado"] == "falhou"
    abertura = [e for e in r["escolhas"] if e["parte"] == "p1"]
    assert abertura and len(abertura) <= 3
    # a ★ entra; recorte com conectivo/anáfora não abre (salvo a própria ★)
    assert "fa000001.aaaa0003.0" in [e["trecho_id"] for e in r["escolhas"]]
    for e in abertura:
        c = next(x for x in CANDS if x["cid"] == e["cid"])
        assert not c["flags"]["inicia_conectivo"] or c["trecho_id"] in estados
    assert r["obrigatorias_sem_parte"] == []


def test_estrela_sem_parte_e_avisada(rede, dig):
    rede["fila"].append(_ok({"escolhas": [_e("p1", "F1.1", "Oi, eu sou a Marina", 9)]}))
    r = N.candidatos_por_parte(PARTES, CANDS, dig, "", LUNA,
                               estados={"fa000003.cccc0002.0": "obrigatoria"},
                               chave="k", registrar=_registrar)
    assert r["obrigatorias_sem_parte"] == ["fa000003.cccc0002.0"]
    usuario = rede["pedidos"][0]["messages"][1]["content"]
    assert "F9.1 ★ |" in usuario


def test_nada_passou_na_conferencia_cai_na_heuristica(rede, dig):
    rede["fila"].append(_ok({"escolhas": [_e("p1", "F50.1", "nada disso existe aqui", 9)]}))
    r = N.candidatos_por_parte(PARTES, CANDS, dig, "", LUNA, chave="k", registrar=_registrar)
    assert r["fonte"] == "reserva" and r["escolhas"]
    assert r["descartados"]["ref_invalido"] == 1


def test_sem_candidatos_nao_chama_a_ia(rede, dig):
    r = N.candidatos_por_parte(PARTES, [], dig, "", LUNA, chave="k", registrar=_registrar)
    assert r["estado"] == "sem_trechos" and r["escolhas"] == [] and rede["pedidos"] == []
