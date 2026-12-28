# -*- coding: utf-8 -*-
"""`brain/falas/config.py` — `falas/config.json` (painel grava, motor lê).

Padrões, validação, patch sob a trava com `.bak`, chaves desconhecidas
preservadas, aliases camelCase, precedência flag → config → env → padrão e
`asr_efetivo` («auto» só vira Eleven com chave E consentimento)."""
import json

import pytest

from brain.falas import config as C


def _rodar(capsys, *args):
    assert C.main(list(args)) == 0
    ultima = capsys.readouterr().out.strip().splitlines()[-1]
    assert ultima.startswith("RESUMO ")
    return json.loads(ultima[len("RESUMO "):])


def test_padrao_sem_arquivo(tmp_path):
    cfg = C.ler(str(tmp_path))
    assert cfg == {"schema": 1, "perfil": "natural", "asr": "auto", "nuvemConsentida": False,
                   "jev": "auto", "keyterms": [], "cortar_regionalismos": False,
                   "ha_entrevistador": "auto",
                   "modelos": {"grosso": "openai/gpt-6-luna", "forte": "anthropic/claude-opus-5.5",
                               "juiz": "typesafe/jev-1.13"}}
    assert not (tmp_path / "falas" / "config.json").exists()


def test_gravar_mescla_valida_e_preserva(tmp_path):
    p = tmp_path / "falas" / "config.json"
    p.parent.mkdir()
    p.write_text(json.dumps({"perfil": "limpo", "painel": {"aba": "roteiro"},
                             "modelos": {"grosso": "x/y"}}), encoding="utf-8")
    cfg = C.gravar(str(tmp_path), {"asr": "whisperx", "keyterms": " Empresa Exemplo , Evento  Exemplo,empresa exemplo,",
                                   "modelos": {"juiz": "openai/gpt-6-luna"}})
    assert cfg["perfil"] == "limpo" and cfg["asr"] == "whisperx"
    assert cfg["keyterms"] == ["Empresa Exemplo", "Evento Exemplo"]
    assert cfg["modelos"] == {"grosso": "x/y", "forte": "anthropic/claude-opus-5.5",
                              "juiz": "openai/gpt-6-luna"}
    doc = json.loads(p.read_text(encoding="utf-8"))
    assert doc["painel"] == {"aba": "roteiro"} and doc["schema"] == 1
    assert (tmp_path / "falas" / "config.json.bak").exists()
    assert not (tmp_path / "falas" / "config.json.lock").exists()
    with pytest.raises(ValueError):
        C.gravar(str(tmp_path), {"perfil": "agressivo"})
    with pytest.raises(ValueError):
        C.gravar(str(tmp_path), {"asr": "google"})
    with pytest.raises(ValueError):
        C.gravar(str(tmp_path), {"nuvemConsentida": "talvez"})
    assert C.ler(str(tmp_path))["perfil"] == "limpo"  # nada gravado pelos inválidos


def test_aliases_camelcase_e_bak(tmp_path):
    p = tmp_path / "falas" / "config.json"
    p.parent.mkdir()
    p.write_text(json.dumps({"cortarRegionalismos": True, "haEntrevistador": False, "jev": True}),
                 encoding="utf-8")
    cfg = C.ler(str(tmp_path))
    assert cfg["cortar_regionalismos"] is True and cfg["ha_entrevistador"] is False
    assert cfg["jev"] == "on"
    # principal corrompido → vale o .bak
    (tmp_path / "falas" / "config.json.bak").write_text(json.dumps({"perfil": "verbatim"}), encoding="utf-8")
    p.write_text("{", encoding="utf-8")
    assert C.ler(str(tmp_path))["perfil"] == "verbatim"


def test_precedencia_flag_config_env_padrao(tmp_path):
    pasta = str(tmp_path)
    r = C.resolver(pasta, env={})
    assert r["nuvemConsentida"] is False and r["origem"]["nuvemConsentida"] == "padrao"
    r = C.resolver(pasta, env={"DECUPA_FALA_NUVEM": "1"})
    assert r["nuvemConsentida"] is True and r["origem"]["nuvemConsentida"] == "env"
    C.gravar(pasta, {"nuvemConsentida": False, "perfil": "limpo"})
    r = C.resolver(pasta, env={"DECUPA_FALA_NUVEM": "1"})
    assert r["nuvemConsentida"] is False and r["origem"]["nuvemConsentida"] == "config"
    r = C.resolver(pasta, {"nuvemConsentida": True, "perfil": None}, env={})
    assert r["nuvemConsentida"] is True and r["origem"]["nuvemConsentida"] == "flag"
    assert r["perfil"] == "limpo" and r["origem"]["perfil"] == "config"  # flag None não vale
    r = C.resolver(pasta, {"perfil": "verbatim"}, env={})
    assert r["perfil"] == "verbatim" and r["origem"]["perfil"] == "flag"


def test_asr_efetivo():
    assert C.asr_efetivo({"asr": "auto", "nuvemConsentida": True}, True) == "eleven"
    assert C.asr_efetivo({"asr": "auto", "nuvemConsentida": True}, False) == "whisperx"
    assert C.asr_efetivo({"asr": "auto", "nuvemConsentida": False}, True) == "whisperx"
    assert C.asr_efetivo({"asr": "eleven"}, False) == "eleven"
    assert C.asr_efetivo({"asr": "whisperx", "nuvemConsentida": True}, True) == "whisperx"


def test_cli_definir_e_ler(tmp_path, capsys):
    res = _rodar(capsys, "definir", "--pasta", str(tmp_path), "--perfil", "limpo",
                 "--nuvem-consentida", "on", "--ha-entrevistador", "off", "--keyterms", "Empresa Exemplo,Joca",
                 "--modelo-forte", "openai/gpt-6-sol", "--jev", "off", "--cortar-regionalismos", "on")
    assert res["estado"] == "ok"
    cfg = res["config"]
    assert (cfg["perfil"], cfg["nuvemConsentida"], cfg["ha_entrevistador"], cfg["jev"]) == \
        ("limpo", True, False, "off")
    assert cfg["keyterms"] == ["Empresa Exemplo", "Joca"] and cfg["cortar_regionalismos"] is True
    assert cfg["modelos"]["forte"] == "openai/gpt-6-sol" and cfg["modelos"]["grosso"] == "openai/gpt-6-luna"
    assert _rodar(capsys, "ler", "--pasta", str(tmp_path))["config"] == cfg
    assert _rodar(capsys, "definir", "--pasta", str(tmp_path))["estado"] == "erro"
    assert _rodar(capsys, "definir", "--pasta", str(tmp_path), "--perfil", "xx")["estado"] == "erro"
