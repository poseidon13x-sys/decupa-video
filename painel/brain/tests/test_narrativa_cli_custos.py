# -*- coding: utf-8 -*-
"""narrativa_cli — custos: cada chamada registra em custos.jsonl com ferramenta
`falas_narrativa` (ou `narrativa_juiz` no Jev), detalhe {narrativa, etapa} e
tokens {entrada, saida, raciocinio}; o RESUMO e a proposta somam o mesmo valor;
`--seco` não registra nada; cada chamada à OpenRouter com timeout ≤ 90 s.

Sem rede de verdade: `urllib.request.urlopen` é trocado por atributo e responde
por esquema (o cliente comum o busca na hora), Jev pelo formato publicado
(jev_respostas.json). Lote sintético (manifesto_lote_v2)."""
from __future__ import annotations

import importlib.util
import json
import threading
import urllib.request
from pathlib import Path

import pytest

from brain.ia import jev as JEV
from brain.ia import openrouter as OR
from brain.util import custos as CUSTOS

RAIZ = Path(__file__).parent / "fixtures" / "falas"
FIX = RAIZ / "narrativa"
_spec = importlib.util.spec_from_file_location("narrativa_fix_gerar_c", FIX / "_gerar.py")
G = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(G)
JEV_FIX = json.loads((RAIZ / "jev_respostas.json").read_text(encoding="utf-8"))["tres_tipos"]
CUSTO_CHAT = 0.0012
USO = {"cost": CUSTO_CHAT, "prompt_tokens": 900, "completion_tokens": 100,
       "completion_tokens_details": {"reasoning_tokens": 40}}
RESPOSTAS = {
    "ficha": {"pessoas": [{"ref": "P1", "nome": ""}], "temas": [], "fortes": ["F1"],
              "tom": "neutro", "tipo_sugerido": "casamento"},
    "perguntas": {"fim": True, "questions": []},
    "pedido": {"obrigatorias": [], "fora": [], "alvo_s": None, "tom": None, "pessoa_abre": None,
               "pessoa_fecha": None, "pessoas_fora": []},
    "partes": {"partes": [{"rotulo": "ABERTURA", "pergunta_guia": "Quem abre?", "peso_pct": 30},
                          {"rotulo": "MEIO", "pergunta_guia": "O que se viveu?", "peso_pct": 40},
                          {"rotulo": "FECHO", "pergunta_guia": "Como termina?", "peso_pct": 30}]},
    "escolhas": {"escolhas": []},
    "critica": {"trocas": [], "fecho": "Proposta curta e direta.", "sugestoes": []},
}


class _Resposta(object):
    def __init__(self, dado):
        self._bytes = json.dumps(dado).encode("utf-8")

    def read(self):
        return self._bytes

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _jev(corpo):
    if "faz_sentido_depois" in corpo["questions"]:
        return {"model": JEV_FIX["model"],
                "answers": {"faz_sentido_depois": {"type": "noul", "noul": 0.7}},
                "usage": {"input_tokens": 90, "output_tokens": 4, "cost": 0.000004}}
    return {"model": JEV_FIX["model"],
            "answers": {"serve_ao_beat": JEV_FIX["answers"]["serve_ao_beat"],
                        "autossuficiente": {"type": "noul", "noul": 0.9},
                        "forca": JEV_FIX["answers"]["forca"],
                        "tom": {"type": "choice", "choice": "neutro",
                                "probabilities": {"neutro": 1.0}, "confidence": 0.9},
                        "precisa_de_contexto": {"type": "noul", "noul": 0.1}},
            "usage": JEV_FIX["usage"]}


@pytest.fixture
def rede(monkeypatch, tmp_path):
    estado = {"chat": [], "jev": 0, "timeouts": [], "trava": threading.Lock()}

    def abrir(req, timeout=None):
        corpo = json.loads(req.data.decode("utf-8"))
        with estado["trava"]:
            if req.full_url == JEV.URL:
                estado["jev"] += 1
                return _Resposta(_jev(corpo))
            nome = corpo["response_format"]["json_schema"]["name"]
            estado["chat"].append((nome, corpo))
            estado["timeouts"].append(timeout)
        dado = RESPOSTAS[nome]
        return _Resposta({"id": "gen", "model": corpo["model"],
                          "choices": [{"message": {"content": json.dumps(dado)},
                                       "finish_reason": "stop"}], "usage": USO})

    monkeypatch.setattr(urllib.request, "urlopen", abrir)
    monkeypatch.setattr(OR.time, "sleep", lambda s: None)
    monkeypatch.setattr(JEV.time, "sleep", lambda s: None)
    monkeypatch.setenv("OPENROUTER_API_KEY", "chave-de-teste")
    return estado


@pytest.fixture
def registro(monkeypatch):
    linhas = []
    monkeypatch.setattr(CUSTOS, "registrar", lambda *a, **k: linhas.append((a, k)))
    return linhas


def _novo(tmp_path, **extra):
    pasta = tmp_path / "proj"
    pasta.mkdir()
    G.montar_pasta(str(pasta))
    pasta_n = pasta / "falas" / "narrativas" / "c1"
    pasta_n.mkdir(parents=True)
    G.gravar_plano(str(pasta_n / "plano.json"), dict(G.plano_inicial(), id="c1", **extra))
    return str(pasta), str(pasta_n / "plano.json")


def _conferir_linhas(linhas):
    for a, k in linhas:
        assert a[0] in ("falas_narrativa", "narrativa_juiz") and a[2] == "usd"
        assert k["detalhe"]["narrativa"] == "c1" and k["detalhe"]["etapa"]
        if a[0] == "falas_narrativa":
            assert set(k["tokens"]) >= {"entrada", "saida", "raciocinio"}
            assert k["tokens"]["raciocinio"] == 40


def test_analisar_e_perguntar_registram_com_narrativa_e_etapa(tmp_path, rede, registro):
    pasta, plano = _novo(tmp_path, alvo_s=10.0, uso="redes")
    r = G.rodar("analisar", "--pasta", pasta, "--plano", plano)
    assert r["ok"] and r["estado"] == "pronto"
    assert r["custo_usd"] == pytest.approx(CUSTO_CHAT)
    assert r["tokens"] == {"entrada": 900, "saida": 100, "raciocinio": 40}
    assert [k["detalhe"] for _, k in registro] == [{"narrativa": "c1", "etapa": "analisar"}]
    p = json.loads(Path(plano).read_text(encoding="utf-8"))
    p["estados"] = {"x": "fora"}            # com ★/✕ a rodada 1 não pergunta «quem escolhe»
    G.gravar_plano(plano, p)
    r = G.rodar("perguntar", "--pasta", pasta, "--plano", plano)
    assert r["ok"] and r["custo_usd"] == pytest.approx(CUSTO_CHAT)
    assert registro[-1][1]["detalhe"] == {"narrativa": "c1", "etapa": "perguntar"}
    _conferir_linhas(registro)
    assert all(corpo["session_id"] == "decupa-narrativa-c1" for _, corpo in rede["chat"])


def test_montar_registra_cada_etapa_e_soma_igual(tmp_path, rede, registro):
    pasta, plano = _novo(tmp_path, alvo_s=10.0)
    r = G.rodar("montar", "--pasta", pasta, "--plano", plano, "--pedido", "mais emoção",
                "--sessao", "sessao-x")
    assert r["ok"], r
    etapas = set(k["detalhe"]["etapa"] for _, k in registro)
    assert {"pedido", "partes", "candidatos", "criticar"} <= etapas
    assert {"juiz", "juiz_emendas"} & etapas
    assert any(a[0] == "narrativa_juiz" and a[1] == "typesafe/jev-1.13" for a, _ in registro)
    _conferir_linhas(registro)
    total = sum(a[3] for a, _ in registro)
    assert r["custo_usd"] == pytest.approx(total)
    n_chat = len(rede["chat"])
    assert r["tokens"]["raciocinio"] == 40 * n_chat and r["tokens"]["entrada"] == 900 * n_chat
    prop = json.loads(Path(r["saida"]).read_text(encoding="utf-8"))
    assert prop["custo_usd"] == pytest.approx(total)
    assert all(set(c) >= {"ferramenta", "modelo", "usd", "tokens", "etapa"} for c in prop["custos"])
    assert set(c["etapa"] for c in prop["custos"]) >= {"pedido", "partes", "candidatos", "criticar",
                                                         "juiz"}
    assert all(corpo["session_id"] == "sessao-x" for _, corpo in rede["chat"])
    assert rede["jev"] > 0


def test_juiz_off_nao_chama_o_jev(tmp_path, rede, registro):
    pasta, plano = _novo(tmp_path, alvo_s=10.0)
    r = G.rodar("montar", "--pasta", pasta, "--plano", plano, "--juiz", "off")
    assert r["ok"] and rede["jev"] == 0
    assert not any(a[0] == "narrativa_juiz" for a, _ in registro)
    assert "juiz" not in r["modelos_usados"]
    assert any("juiz desligado" in x for x in r["avisos"])


def test_seco_nao_registra(tmp_path, rede, registro):
    pasta, plano = _novo(tmp_path, alvo_s=10.0)
    for sub in ("analisar", "perguntar", "montar"):
        r = G.rodar(sub, "--pasta", pasta, "--plano", plano, "--seco")
        assert r["ok"] and r["custo_usd"] == 0.0
    assert registro == [] and rede["chat"] == [] and rede["jev"] == 0


def test_timeout_de_cada_chamada_no_maximo_90s(tmp_path, rede, registro):
    pasta, plano = _novo(tmp_path, alvo_s=10.0)
    original = OR.chat
    G.rodar("montar", "--pasta", pasta, "--plano", plano, "--juiz", "off")
    assert rede["timeouts"] and all(t is not None and t <= 90 for t in rede["timeouts"])
    assert OR.chat is original          # o teto vale só durante a CLI
