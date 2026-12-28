"""Contratos P1-C: acervo nomeado da selecao sem trocar o acervo ativo."""
import json
import sys

import pytest

from brain import acervos as ACV
from brain import decupar_pipeline as P


def test_registrar_sem_ativar_adiciona_acervo_sem_tocar_movimento_ou_outras_chaves(tmp_path):
    memoria_antes = {
        "versao": 7,
        "identidade": {"id": "projeto-1"},
        "camadas": [{"nome": "musica"}],
        "acervos": {"Ativo": "ACERVO_ativo_manifest.json"},
        "decupagens": {"movimento": "ACERVO_ativo_manifest.json", "fala": "FALA.json"},
    }
    (tmp_path / "vibe_projeto.json").write_text(json.dumps(memoria_antes), encoding="utf-8")

    ACV.registrar(str(tmp_path), "Selecao da cerimonia",
                  str(tmp_path / "ACERVO_selecao-da-cerimonia_manifest.json"), ativar=False)

    memoria_depois = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert memoria_depois["acervos"] == {
        "Ativo": "ACERVO_ativo_manifest.json",
        "Selecao da cerimonia": "ACERVO_selecao-da-cerimonia_manifest.json",
    }
    assert memoria_depois["decupagens"] == memoria_antes["decupagens"]
    assert memoria_depois["identidade"] == memoria_antes["identidade"]
    assert memoria_depois["camadas"] == memoria_antes["camadas"]


def test_registrar_sem_ativar_nao_inventa_acervo_ativo_quando_nao_existe(tmp_path):
    (tmp_path / "vibe_projeto.json").write_text(
        json.dumps({"versao": 1, "grade": {"bpm": 120}}), encoding="utf-8")

    ACV.registrar(str(tmp_path), "Selecao",
                  str(tmp_path / "ACERVO_selecao_manifest.json"), ativar=False)

    memoria = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert memoria["acervos"] == {"Selecao": "ACERVO_selecao_manifest.json"}
    assert "decupagens" not in memoria
    assert memoria["grade"] == {"bpm": 120}


def test_manifesto_da_selecao_declara_entrada_e_movimento_concluido_inclusive_vazio():
    cheio = P._metadados_manifesto_selecao({"takes": [{"src": "A"}], "lixo": []}, True)
    vazio = P._metadados_manifesto_selecao({"takes": [], "lixo": []}, True)
    legado = P._metadados_manifesto_selecao({"takes": [], "lixo": []}, False)

    assert cheio["entrada"] == {"schema": 1, "tipo": "selecao_timeline"}
    assert cheio["movimento"] == {"schema": 1, "estado": "concluido", "vazio": False}
    assert vazio["movimento"] == {"schema": 1, "estado": "concluido", "vazio": True}
    assert "entrada" not in legado
    assert "movimento" not in legado


def test_somar_selecao_preserva_entrada_e_recalcula_movimento_vazio():
    velho = {
        "entrada": {"schema": 1, "tipo": "selecao_timeline"},
        "movimento": {"schema": 1, "estado": "concluido", "vazio": True},
        "originais": {"Z": "F:/evento/Z.mov"}, "takes": [], "lixo": [],
    }
    novo = {
        "entrada": {"schema": 1, "tipo": "selecao_timeline"},
        "movimento": {"schema": 1, "estado": "concluido", "vazio": False},
        "originais": {"A": "F:/evento/A.mov"},
        "takes": [{"src": "A", "in": 0, "out": 1}], "lixo": [],
    }

    fundido, _ = ACV.fundir(velho, novo)

    assert fundido["entrada"] == {"schema": 1, "tipo": "selecao_timeline"}
    assert fundido["movimento"] == {"schema": 1, "estado": "concluido", "vazio": False}


def test_cli_recusa_rota_de_selecao_que_possa_ativar_ou_nao_tenha_nome(monkeypatch, tmp_path):
    manifest = tmp_path / "entrada.json"
    manifest.write_text(json.dumps({"clipes": []}), encoding="utf-8")

    for extras in (["--entrada-selecao"], ["--entrada-selecao", "--acervo", "Cerimonia"]):
        monkeypatch.setattr(sys, "argv", [
            "decupar_pipeline.py", str(manifest), str(tmp_path), "--orc-ouro-min", "1", *extras,
        ])
        with pytest.raises(SystemExit) as erro:
            P.main()
        assert erro.value.code == 2


def test_registro_da_entrega_repassa_sem_ativar_ao_unico_cadastro(monkeypatch):
    chamadas = []
    monkeypatch.setattr(P.ACV, "registrar", lambda *args, **kwargs: chamadas.append((args, kwargs)))

    P._registrar_acervo_entrega("C:/work", "Cerimonia", "C:/work/ACERVO_cerimonia_manifest.json", True)

    assert chamadas == [(
        ("C:/work", "Cerimonia", "C:/work/ACERVO_cerimonia_manifest.json"), {"ativar": False}
    )]


def test_cli_da_selecao_nomeada_repassa_registro_sem_ativar_e_metadados(monkeypatch, tmp_path):
    manifest = tmp_path / "entrada.json"
    manifest.write_text(json.dumps({"clipes": []}), encoding="utf-8")
    chamadas = []
    monkeypatch.setattr(P, "rodar", lambda *args, **kwargs: chamadas.append((args, kwargs)))
    monkeypatch.setattr(sys, "argv", [
        "decupar_pipeline.py", str(manifest), str(tmp_path), "--orc-ouro-min", "1",
        "--acervo", "Cerimonia", "--entrada-selecao", "--registrar-sem-ativar",
    ])

    P.main()

    _args, kwargs = chamadas[0]
    assert kwargs["acervo_nome"] == "Cerimonia"
    assert kwargs["entrada_selecao"] is True
    assert kwargs["registrar_sem_ativar"] is True
