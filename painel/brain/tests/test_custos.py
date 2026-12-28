# -*- coding: utf-8 -*-
"""Livro-razão de custos: escrita best-effort e instrumentação OpenRouter."""
import builtins
from datetime import datetime
import io
import json

import pytest

from brain.util import custos


def _usar_raiz(monkeypatch, tmp_path):
    monkeypatch.setattr(custos, "_PROJECT_ROOT", tmp_path)
    return tmp_path / "custos.jsonl"


def test_registrar_append_e_formato_da_linha(monkeypatch, tmp_path):
    arquivo = _usar_raiz(monkeypatch, tmp_path)
    assert custos.registrar("diretor", "modelo-x", "usd", 0.125,
                            detalhe="planejamento", estimado=False,
                            projeto="evento") is True
    linhas = arquivo.read_text(encoding="utf-8").splitlines()
    assert len(linhas) == 1
    registro = json.loads(linhas[0])
    datetime.fromisoformat(registro["ts"])
    assert registro == {
        "ts": registro["ts"], "projeto": "evento",
        "ferramenta": "diretor", "modelo": "modelo-x",
        "unidade": "usd", "valor": 0.125,
        "estimado": False, "detalhe": "planejamento",
    }


def test_registrar_acrescenta_depois_de_linha_corrompida(monkeypatch, tmp_path):
    arquivo = _usar_raiz(monkeypatch, tmp_path)
    monkeypatch.delenv("VIBE_PROJETO_NOME", raising=False)
    arquivo.write_text("{quebrado\n", encoding="utf-8")
    assert custos.registrar("narrativa", "qwen", "usd", 0,
                            estimado=True) is True
    linhas = arquivo.read_text(encoding="utf-8").splitlines()
    assert linhas[0] == "{quebrado"
    assert json.loads(linhas[1])["ferramenta"] == "narrativa"
    assert json.loads(linhas[1])["projeto"] == "?"


def test_registrar_usa_projeto_recebido_da_ponte(monkeypatch, tmp_path):
    arquivo = _usar_raiz(monkeypatch, tmp_path)
    monkeypatch.setenv("VIBE_PROJETO_NOME", "casamento")
    assert custos.registrar("visao", "gemini", "usd", 0.01) is True
    assert json.loads(arquivo.read_text(encoding="utf-8"))["projeto"] == "casamento"


def test_registrar_arquivo_travado_avisa_e_nao_propaga(monkeypatch, tmp_path, capsys):
    _usar_raiz(monkeypatch, tmp_path)

    def travado(*args, **kwargs):
        raise PermissionError("arquivo travado")

    monkeypatch.setattr(builtins, "open", travado)
    assert custos.registrar("visao", "m", "usd", 1) is False
    assert "AVISO custos" in capsys.readouterr().err


def test_registrar_qualquer_excecao_nunca_propaga(monkeypatch, tmp_path):
    _usar_raiz(monkeypatch, tmp_path)
    assert custos.registrar("visao", "m", "usd", 1,
                            detalhe=object()) is False


def _resposta_http(payload):
    return io.BytesIO(json.dumps(payload).encode("utf-8"))


@pytest.mark.parametrize(
    ("usage", "valor", "estimado"),
    [({"cost": 0.37}, 0.37, False), (None, 0.0, True)],
)
def test_diretor_registra_custo_real_ou_zero_estimado(
        monkeypatch, usage, valor, estimado):
    from brain.editar import diretor

    chamadas, corpos = [], []
    monkeypatch.setattr(diretor, "_key", lambda: "segredo-de-teste")
    monkeypatch.setattr(
        diretor, "registrar_custo",
        lambda *args, **kwargs: chamadas.append((args, kwargs)) or True,
    )

    def abrir(req, timeout=None):
        corpos.append(json.loads(req.data.decode("utf-8")))
        return _resposta_http({
            "choices": [{"message": {"content": '{"ordem":[]}'}}],
            "usage": usage,
        })

    monkeypatch.setattr(diretor.urllib.request, "urlopen", abrir)
    assert diretor._chamar_llm("planeje", retries=1) == '{"ordem":[]}'
    assert corpos[0]["usage"] == {"include": True}
    assert chamadas == [(("diretor", diretor.MODELO_DIRETOR, "usd", valor), {
        "detalhe": "planejamento generativo", "estimado": estimado,
    })]


@pytest.mark.parametrize(
    ("usage", "valor", "estimado"),
    [({"cost": 0.009}, 0.009, False), ({"prompt_tokens": 10}, 0.0, True)],
)
def test_visao_registra_uma_vez_por_resposta_real(
        monkeypatch, usage, valor, estimado):
    from brain.visao import juiz_openrouter as juiz

    chamadas = []
    monkeypatch.setattr(juiz, "_key", lambda: "segredo-de-teste")
    monkeypatch.setattr(juiz, "_esperar_hold", lambda: None)
    monkeypatch.setattr(juiz, "TELEMETRIA", None)
    monkeypatch.setattr(
        juiz, "registrar_custo",
        lambda *args, **kwargs: chamadas.append((args, kwargs)) or True,
    )
    monkeypatch.setattr(
        juiz.urllib.request, "urlopen",
        lambda req, timeout=None: _resposta_http({"choices": [], "usage": usage}),
    )
    resposta = juiz._post("google/gemini-flash", [], retries=1)
    assert resposta["usage"] == usage
    assert chamadas == [(("visao", "google/gemini-flash", "usd", valor), {
        "detalhe": "juiz / triagem visual", "estimado": estimado,
    })]


@pytest.mark.parametrize(
    ("usage", "valor", "estimado"),
    [({"cost": 0.021}, 0.021, False), ({}, 0.0, True)],
)
def test_narrativa_registra_custo_sem_mudar_o_resultado(
        monkeypatch, usage, valor, estimado):
    from brain.narrativa import pipeline_narrativa as narrativa

    chamadas, corpos = [], []
    monkeypatch.setattr(narrativa, "_key_openrouter", lambda: "segredo-de-teste")
    monkeypatch.setattr(
        narrativa, "registrar_custo",
        lambda *args, **kwargs: chamadas.append((args, kwargs)) or True,
    )

    def abrir(req, timeout=None):
        corpos.append(json.loads(req.data.decode("utf-8")))
        return _resposta_http({
            "choices": [{"message": {"content":
                '{"grupos":[[0,1]],"incompletas":[],"bastidor":[]}'}}],
            "usage": usage,
        })

    monkeypatch.setattr(narrativa.urllib.request, "urlopen", abrir)
    resultado = narrativa._qwen_grupos([
        {"src": "a", "texto": "fala um"}, {"src": "b", "texto": "fala dois"},
    ])
    assert resultado == {"grupos": [[0, 1]], "incompletas": set(), "bastidor": set()}
    assert corpos[0]["usage"] == {"include": True}
    assert chamadas == [(("narrativa", narrativa.MODELO_QWEN, "usd", valor), {
        "detalhe": "agrupamento de falas", "estimado": estimado,
    })]
