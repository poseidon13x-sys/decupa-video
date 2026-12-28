# -*- coding: utf-8 -*-
"""brain/ia/chaves.py — ambiente → .env da raiz, DECUPAR_DOTENV, nunca o valor."""
import pytest

from brain.ia import chaves


@pytest.fixture(autouse=True)
def _limpo(monkeypatch):
    for nome in ("OPENROUTER_API_KEY", "CHAVE_TESTE", "DECUPAR_DOTENV"):
        monkeypatch.delenv(nome, raising=False)


def test_ambiente_ganha_do_env(monkeypatch, tmp_path):
    (tmp_path / ".env").write_text("CHAVE_TESTE=do-arquivo\n", encoding="utf-8")
    monkeypatch.setenv("CHAVE_TESTE", "  do-ambiente  ")
    assert chaves.ler("CHAVE_TESTE", raiz=tmp_path) == "do-ambiente"


def test_le_do_env_da_raiz_com_comentario_aspas_e_bom(tmp_path):
    (tmp_path / ".env").write_text(
        "﻿# comentário\nOUTRA=x\nexport CHAVE_TESTE = \"com-aspas\" \n",
        encoding="utf-8")
    assert chaves.ler("CHAVE_TESTE", raiz=tmp_path) == "com-aspas"
    assert chaves.ler("OUTRA", raiz=tmp_path) == "x"
    assert chaves.ler("NAO_EXISTE", raiz=tmp_path) is None


def test_decupar_dotenv_substitui_a_raiz(monkeypatch, tmp_path):
    (tmp_path / ".env").write_text("CHAVE_TESTE=da-raiz\n", encoding="utf-8")
    alternativo = tmp_path / "alt.env"
    alternativo.write_text("CHAVE_TESTE=do-alternativo\n", encoding="utf-8")
    monkeypatch.setenv("DECUPAR_DOTENV", str(alternativo))
    assert chaves.ler("CHAVE_TESTE", raiz=tmp_path) == "do-alternativo"
    monkeypatch.setenv("DECUPAR_DOTENV", str(tmp_path / "nao-existe.env"))
    assert chaves.ler("CHAVE_TESTE", raiz=tmp_path) is None


def test_valor_vazio_conta_como_ausente(tmp_path):
    (tmp_path / ".env").write_text("CHAVE_TESTE=\n", encoding="utf-8")
    assert chaves.ler("CHAVE_TESTE", raiz=tmp_path) is None
    assert chaves.tem("CHAVE_TESTE", raiz=tmp_path) is False


def test_exigir_levanta_sem_chave_so_com_o_nome(monkeypatch, tmp_path):
    monkeypatch.setenv("DECUPAR_DOTENV", str(tmp_path / "vazio.env"))
    with pytest.raises(chaves.SemChave) as erro:
        chaves.openrouter(raiz=tmp_path)
    assert "OPENROUTER_API_KEY" in str(erro.value)


def test_nunca_imprime_o_valor(monkeypatch, tmp_path, capsys):
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-segredo-123")
    assert chaves.openrouter(raiz=tmp_path) == "sk-segredo-123"
    assert chaves.tem("OPENROUTER_API_KEY") is True
    saida = capsys.readouterr()
    assert "sk-segredo" not in saida.out + saida.err
