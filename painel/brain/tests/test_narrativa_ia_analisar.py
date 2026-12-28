# -*- coding: utf-8 -*-
"""brain/falas/narrativa_ia.py — digesto (rótulos F<n>/P<n>, nunca trechoId) e
rodada 0 (`analisar`): ficha do corpus, nome por autoapresentação conferido nas
falas, rótulo inventado descartado, custo registrado, reserva sem IA.

Nenhum teste fala com a rede: `urllib.request.urlopen` é trocado por atributo
(o cliente comum o busca na hora), como em test_ia_openrouter.py."""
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
TRECHOS = CORPUS["trechos"]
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


def _ok(dados, custo=0.0021, modelo=None):
    return {"id": "gen-1", "model": modelo or LUNA,
            "choices": [{"message": {"content": json.dumps(dados, ensure_ascii=False)},
                         "finish_reason": "stop"}],
            "usage": {"cost": custo, "prompt_tokens": 900, "completion_tokens": 120,
                      "completion_tokens_details": {"reasoning_tokens": 40}}}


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
def custos():
    linhas = []
    return linhas, (lambda *a, **k: linhas.append((a, k)))


def _dig():
    return N.montar_digesto(TRECHOS)


# ------------------------------------------------------------------ digesto
def test_digesto_tem_rotulos_e_nunca_o_trecho_id():
    dig = _dig()
    assert list(dig["rotulos"]) == ["F%d" % i for i in range(1, len(TRECHOS) + 1)]
    assert dig["rotulos"]["F1"] == TRECHOS[0]["id"]
    for t in TRECHOS:
        assert t["id"] not in dig["texto"]
        assert t["pessoaId"] not in dig["texto"]
    assert dig["texto"].startswith("MATERIAL COMPLETO")
    assert 'F7 | P3 | 2,0 s | voz de fora | "E como foi o primeiro ano?"' in dig["texto"]
    assert "outra versão (retake)" in dig["texto"]
    assert list(dig["pessoas"]) == ["P1", "P2", "P3", "P4"]
    assert N.montar_digesto(TRECHOS)["texto"] == dig["texto"]      # determinístico (cache)


def test_ficha_local_mede_sem_ia():
    f = N.ficha_local(_dig())
    assert f["fora_n"] == 1
    # fala útil = tudo menos a voz de fora (lixo/diretor)
    esperado = round(sum(t["duracaoAposCortes"] for t in TRECHOS if t["motivoPilha"] != "diretor"), 1)
    assert f["minutagem_util_s"] == esperado
    assert f["fortes"][0] == "fa000002.bbbb0002.0"                 # maior nota (88)
    assert "fa000003.cccc0003.0" not in f["fortes"]                # variação não é forte
    p1 = f["pessoas"][0]
    assert p1["pessoaId"] == "fa000001::SPEAKER_00" and p1["n_trechos"] == 3
    assert p1["sprite"].endswith("CAM_A_001_1_0.jpg")             # miniatura da melhor fala
    assert f["pessoas"][2]["voz_fora"] is True


# ------------------------------------------------------------------ analisar
RESPOSTA = {
    "pessoas": [{"ref": "P1", "nome": "Marina"}, {"ref": "P2", "nome": "Rafael"},
                {"ref": "P4", "nome": "Fernanda"}, {"ref": "P9", "nome": "Zé"}],
    "temas": [{"tema": "A história da cooperativa", "refs": ["F2", "F3", "F99"]},
              {"tema": "Futuro", "refs": ["F9"]}, {"tema": "Sem prova", "refs": ["F42"]}],
    "fortes": ["F5", "F9", "F77"], "tom": "emocionado", "tipo_sugerido": "institucional"}


def test_analisar_traduz_rotulos_confere_nomes_e_registra_custo(rede, custos):
    linhas, registrar = custos
    rede["fila"].append(_ok(RESPOSTA))
    f = N.analisar(_dig(), LUNA, chave="k", sessao="proj-1", narrativa="n1", registrar=registrar)
    assert f["ok"] and f["estado"] == "pronto" and f["fonte"] == "ia"
    nomes = dict((p["ref"], (p["nome"], p["nome_fonte"])) for p in f["pessoas"])
    assert nomes["P1"] == ("Marina", "autoapresentacao")
    assert nomes["P2"] == ("Rafael", "autoapresentacao")
    assert nomes["P4"] == ("Pessoa 1", "livro")         # «Fernanda» não aparece na fala dela
    assert f["descartados"]["nomes_sem_prova"] == 1
    assert f["descartados"]["pessoas_inventadas"] == 1
    assert f["temas"] == [
        {"tema": "A história da cooperativa", "trechoIds": ["fa000001.aaaa0002.0", "fa000001.aaaa0003.0"]},
        {"tema": "Futuro", "trechoIds": ["fa000003.cccc0002.0"]}]
    assert f["fortes_ia"] == ["fa000002.bbbb0002.0", "fa000003.cccc0002.0"]
    assert f["descartados"]["inventados"] == 3
    assert f["tom"] == "emocionado" and f["tipo_sugerido"] == "institucional"
    assert any("não existem" in a for a in f["avisos"])
    # custo: resultado + custos.jsonl (ferramenta, detalhe, tokens com raciocínio)
    assert f["custo_usd"] == pytest.approx(0.0021)
    assert f["tokens"] == {"entrada": 900, "saida": 120, "raciocinio": 40}
    assert f["modelos_usados"] == {"grosso": LUNA}
    (args, kw), = linhas
    assert args == ("falas_narrativa", LUNA, "usd", 0.0021)
    assert kw["detalhe"] == {"narrativa": "n1", "etapa": "analisar"}
    assert kw["tokens"]["raciocinio"] == 40 and kw["estimado"] is False


def test_pedido_leva_o_digesto_primeiro_e_a_politica_da_fala(rede, custos):
    rede["fila"].append(_ok(RESPOSTA))
    N.analisar(_dig(), LUNA, chave="k", sessao="proj-1", narrativa="n1", registrar=custos[1])
    corpo = rede["pedidos"][0]
    assert corpo["model"] == LUNA and "temperature" not in corpo
    assert corpo["reasoning"] == {"effort": "low"}
    assert corpo["provider"] == {"require_parameters": True, "data_collection": "deny"}
    assert corpo["session_id"] == "proj-1" and corpo["usage"] == {"include": True}
    assert corpo["response_format"]["type"] == "json_schema"
    assert corpo["response_format"]["json_schema"]["strict"] is True
    assert corpo["messages"][0] == {"role": "system", "content": N.SISTEMA}
    usuario = corpo["messages"][1]["content"]
    assert usuario.startswith(_dig()["texto"])            # transcrição PRIMEIRO (cache)
    bruto = json.dumps(corpo, ensure_ascii=False)
    for t in TRECHOS:
        assert t["id"] not in bruto                        # o LLM nunca vê trechoId


def test_sem_credito_vira_reserva_com_a_ficha_medida(rede, custos):
    rede["fila"].append(_http(402))
    f = N.analisar(_dig(), LUNA, chave="k", registrar=custos[1])
    assert f["ok"] and f["estado"] == "sem_credito" and f["fonte"] == "reserva"
    assert f["fortes"] and f["temas"] == [] and f["minutagem_util_s"] > 0
    assert any("crédito" in a for a in f["avisos"])


def test_sem_chave(rede, custos, monkeypatch, tmp_path):
    vazio = tmp_path / "vazio.env"
    vazio.write_text("", encoding="utf-8")
    monkeypatch.setenv("DECUPAR_DOTENV", str(vazio))
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    f = N.analisar(_dig(), LUNA, registrar=custos[1])
    assert f["estado"] == "sem_chave" and f["fonte"] == "reserva" and rede["pedidos"] == []


def test_resposta_fora_do_esquema_repete_uma_vez_e_cai_na_reserva(rede, custos):
    rede["fila"] += [_ok({"pessoas": "x"}), _ok({"temas": []})]
    f = N.analisar(_dig(), LUNA, chave="k", registrar=custos[1])
    assert len(rede["pedidos"]) == 2
    assert f["estado"] == "json_invalido" and f["fonte"] == "reserva"


def test_sem_trechos_nao_chama_a_ia(rede, custos):
    f = N.analisar(N.montar_digesto([]), LUNA, chave="k", registrar=custos[1])
    assert f["estado"] == "sem_trechos" and rede["pedidos"] == []
