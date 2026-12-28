# -*- coding: utf-8 -*-
"""Testes do gerador de texto: roteiro a partir da fala/plano e tts sem key
(AVISO + sai 0). A tarefa de títulos saiu do release (feature futura)."""
import json
import os
import subprocess
import sys

from brain.editar import texto

_SCRIPT = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__)))), "brain", "editar", "texto.py")


def _fala_fake():
    return {"takes": [
        {"src": "P1", "in": 12.0, "out": 30.0, "pilha": "ouro",
         "falante": "Joao", "texto": "Bom dia a todos. Sejam bem-vindos."},
        {"src": "P2", "in": 40.0, "out": 42.0, "pilha": "lixo",
         "texto": "1 2 3 testando o microfone"},
        {"src": "P3", "in": 50.0, "out": 60.0, "pilha": "ouro",
         "texto": "A empresa cresceu muito neste ano de trabalho duro."}]}


def test_roteiro_prioriza_plano():
    plano = {"roteiro": [{"t": 0.0, "dur": 4.0, "texto": "Narracao de abertura."}]}
    out = texto.roteiro_blocos(_fala_fake(), plano)
    assert len(out) == 1 and out[0]["texto"] == "Narracao de abertura."


def test_roteiro_cai_pro_transcript_sem_plano():
    out = texto.roteiro_blocos(_fala_fake(), None)
    assert len(out) == 2                              # lixo fora, texto integral
    assert out[0]["tipo"] == "roteiro"
    assert out[0]["texto"].startswith("Bom dia")


def test_tarefa_titulos_nao_existe_mais():
    import pytest
    with pytest.raises(SystemExit):
        texto.main(["vibe_projeto.json", "saida", "--tarefa", "titulos"])


# ------------------------------------------------------------ CLI (subprocess)
def _monta_projeto(tmp_path):
    fala = tmp_path / "DECUPADO_FALA_manifest.json"
    fala.write_text(json.dumps(_fala_fake()), encoding="utf-8")
    vibe = tmp_path / "vibe_projeto.json"
    vibe.write_text(json.dumps(
        {"decupagens": {"fala": "DECUPADO_FALA_manifest.json"}}), encoding="utf-8")
    return vibe


def test_cli_texto_prefere_fala_embutida_do_acervo_ativo_ao_legado(tmp_path):
    legado = tmp_path / "DECUPADO_FALA_manifest.json"
    legado.write_text(json.dumps({"takes": [{
        "src": "V", "in": 1, "out": 2, "pilha": "ouro", "texto": "fala velha"
    }]}), encoding="utf-8")
    movimento = tmp_path / "ACERVO_cerimonia_manifest.json"
    movimento.write_text(json.dumps({
        "takes": [], "lixo": [],
        "anotacoes": {"fala": {"takes": [{
            "src": "N", "in": 3, "out": 4, "pilha": "ouro",
            "texto": "fala deste acervo"
        }]}}
    }), encoding="utf-8")
    vibe = tmp_path / "vibe_projeto.json"
    vibe.write_text(json.dumps({"decupagens": {
        "movimento": movimento.name, "fala": legado.name
    }}), encoding="utf-8")
    pasta = tmp_path / "saida"

    r = subprocess.run(
        [sys.executable, _SCRIPT, str(vibe), str(pasta), "--tarefa", "roteiro"],
        capture_output=True, text=True, cwd=str(tmp_path))

    assert r.returncode == 0, r.stderr
    dados = json.loads((pasta / "textos.json").read_text(encoding="utf-8"))
    assert [d["texto"] for d in dados] == ["fala deste acervo"]


def test_cli_tts_sem_key_avisa_e_sai_zero(tmp_path):
    vibe = _monta_projeto(tmp_path)
    pasta = tmp_path / "saida"
    # isolamento do ambiente em 2 camadas (cwd=tmp_path NAO basta: o CLI acha o
    # .env da raiz pelo caminho do proprio modulo, seja qual for o cwd): sem a
    # variavel E com DECUPAR_DOTENV apontando um .env que nao existe. Sem chave
    # por nenhum caminho -> AVISO; a API real nunca e chamada (nao gasta credito).
    env = dict(os.environ)
    env.pop("ELEVENLABS_API_KEY", None)
    env["DECUPAR_DOTENV"] = str(tmp_path / "sem_chave.env")
    r = subprocess.run(
        [sys.executable, _SCRIPT, str(vibe), str(pasta), "--tarefa", "tts"],
        capture_output=True, text=True, cwd=str(tmp_path), env=env)
    assert r.returncode == 0, r.stderr
    assert "AVISO" in r.stdout and "ELEVENLABS_API_KEY" in r.stdout
    assert (pasta / "textos.json").exists()          # roteiro gravado mesmo sem audio


def test_cli_roteiro_escreve_txt(tmp_path):
    vibe = _monta_projeto(tmp_path)
    pasta = tmp_path / "saida"
    r = subprocess.run(
        [sys.executable, _SCRIPT, str(vibe), str(pasta), "--tarefa", "roteiro"],
        capture_output=True, text=True, cwd=str(tmp_path))
    assert r.returncode == 0, r.stderr
    txt = (pasta / "roteiro.txt").read_text(encoding="utf-8")
    assert "[00:" in txt and "Bom dia" in txt
