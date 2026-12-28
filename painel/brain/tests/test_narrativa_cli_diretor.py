# -*- coding: utf-8 -*-
"""narrativa_cli × Diretor (contrato aditivo de 25/09): --alvo-s e
--contexto-diretor {musica_s, folga_s, batidas_s, blocos[{nome, peso_pct}], origem}.
Partes = blocos do Diretor, origem_alvo = diretor, folga_s ecoada, alvo = música −
folga quando --alvo-s falta, perguntar não pergunta duração; cada bloco com
trechoId, runs, papel e mostrar_pessoa. Lote sintético (manifesto_lote_v2)."""
from __future__ import annotations

import importlib.util
import json
import os
import urllib.request
from pathlib import Path

import pytest

from brain.falas import livro as LIVRO
from brain.falas import roteiro_candidatos as RC
from brain.falas import roteiro_validar as RV

FIX = Path(__file__).parent / "fixtures" / "falas" / "narrativa"
_spec = importlib.util.spec_from_file_location("narrativa_fix_gerar_d", FIX / "_gerar.py")
G = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(G)

CTX = {"musica_s": 14.0, "folga_s": 2.0, "batidas_s": [0.0, 3.5, 7.0, 10.5],
       "blocos": [{"nome": "Abertura", "peso_pct": 50}, {"nome": "Meio", "peso_pct": 30},
                  {"nome": "Fecho", "peso_pct": 20}], "origem": "diretor"}


@pytest.fixture(autouse=True)
def sem_rede(monkeypatch):
    def abrir(*a, **k):
        raise AssertionError("chamada de rede inesperada")
    monkeypatch.setattr(urllib.request, "urlopen", abrir)


def _novo(tmp_path, **extra):
    pasta = tmp_path / "proj"
    pasta.mkdir()
    G.montar_pasta(str(pasta))
    pasta_n = pasta / "falas" / "narrativas" / "d1"
    pasta_n.mkdir(parents=True)
    plano = dict(G.plano_inicial(), id="d1", **extra)
    G.gravar_plano(str(pasta_n / "plano.json"), plano)
    return str(pasta), str(pasta_n / "plano.json")


def _montar(pasta, plano, *extra):
    return G.rodar("montar", "--pasta", pasta, "--plano", plano, "--seco", *extra)


def _ler(p):
    with open(p, encoding="utf-8") as fh:
        return json.load(fh)


def test_partes_sao_os_blocos_e_alvo_e_musica_menos_folga(tmp_path):
    pasta, plano = _novo(tmp_path, alvo_s=40.0)          # o alvo do plano perde
    r = _montar(pasta, plano, "--contexto-diretor", json.dumps(CTX))
    assert r["ok"] and r["estado"] == "pronto" and r["origem_alvo"] == "diretor"
    prop = _ler(r["saida"])
    assert prop["alvo_s"] == 12.0 and prop["origem_alvo"] == "diretor" and prop["folga_s"] == 2.0
    assert prop["contexto_diretor"] == CTX and prop["batidas_s"] == CTX["batidas_s"]
    assert [p["rotulo"] for p in prop["partes"]] == ["Abertura", "Meio", "Fecho"]
    assert [p["alvo_s"] for p in prop["partes"]] == [6.0, 3.6, 2.4]
    assert prop["fonte_partes"] == "diretor"
    assert any("batidas_s" in x for x in prop["pendencias"])
    assert prop["dentro"] is True and abs(prop["duracao_s"] - 12.0) <= prop["tolerancia_s"]


def test_cada_bloco_tem_trecho_runs_papel_e_mostrar_pessoa(tmp_path):
    pasta, plano = _novo(tmp_path)
    prop = _ler(_montar(pasta, plano, "--contexto-diretor", json.dumps(CTX))["saida"])
    trechos = LIVRO.trechos(pasta)
    por_id = dict((t["id"], t) for t in trechos)
    vistos = set()
    papeis = set(p["papel"] for p in prop["partes"])
    for b in prop["blocos"]:
        assert b["trechoId"] == b["trecho_id"] and b["trechoId"] in por_id
        assert b["papel"] in papeis and b["papel"] == b["papel"].lower()
        assert b["mostrar_pessoa"] is (b["pessoa_id"] not in vistos)
        vistos.add(b["pessoa_id"])
        assert b["runs"] and all(x["out_s"] > x["in_s"] for x in b["runs"])
        assert b["dur_s"] == pytest.approx(sum(x["out_s"] - x["in_s"] for x in b["runs"]), abs=0.01)
        ef = RC.efetivo(por_id[b["trechoId"]], b["palavras_fora"], b["pausas_cortadas"])
        assert [(x["in_s"], x["out_s"]) for x in b["runs"]] == \
            [(x["in_s"], x["out_s"]) for x in ef["runs"]]
    assert RV.validar(prop, trechos)["ok"]


def test_alvo_s_de_fora_vence_e_respiros(tmp_path):
    pasta, plano = _novo(tmp_path)
    prop = _ler(_montar(pasta, plano, "--alvo-s", "9", "--contexto-diretor", json.dumps(CTX))["saida"])
    assert prop["alvo_s"] == 9.0 and [p["alvo_s"] for p in prop["partes"]] == [4.5, 2.7, 1.8]
    assert prop["origem_alvo"] == "diretor" and prop["folga_s"] == 2.0
    # «regerar com respiros» = --alvo-s alvo × 0,92 e o mesmo contexto
    r = _montar(pasta, plano, "--alvo-s", str(12.0 * 0.92), "--contexto-diretor", json.dumps(CTX))
    assert r["alvo_s"] == pytest.approx(11.04) and r["origem_alvo"] == "diretor"


def test_contexto_por_arquivo(tmp_path):
    pasta, plano = _novo(tmp_path)
    arq = tmp_path / "ctx.json"
    arq.write_text(json.dumps(CTX), encoding="utf-8")
    r = _montar(pasta, plano, "--contexto-diretor", "@" + str(arq))
    assert r["ok"] and _ler(r["saida"])["contexto_diretor"] == CTX


def test_alvo_s_sem_diretor_fica_origem_falas(tmp_path):
    pasta, plano = _novo(tmp_path, alvo_s=40.0)
    prop = _ler(_montar(pasta, plano, "--alvo-s", "10")["saida"])
    assert prop["alvo_s"] == 10.0 and prop["origem_alvo"] == "falas"
    assert prop["folga_s"] == 0.0 and prop["contexto_diretor"] is None


def test_pesos_que_nao_somam_100_sao_normalizados(tmp_path):
    pasta, plano = _novo(tmp_path)
    ctx = dict(CTX, blocos=[{"nome": "Um", "peso_pct": 1}, {"nome": "Dois", "peso_pct": 1}])
    prop = _ler(_montar(pasta, plano, "--contexto-diretor", json.dumps(ctx))["saida"])
    assert [p["alvo_s"] for p in prop["partes"]] == [6.0, 6.0]
    assert [p["papel"] for p in prop["partes"]] == ["um", "dois"]


def test_perguntar_com_alvo_de_fora_nao_pergunta_duracao(tmp_path):
    pasta, plano = _novo(tmp_path)
    base = ["--pasta", pasta, "--plano", plano, "--seco"]
    sem = _ler(G.rodar("perguntar", *(base + ["--rodada", "1"]))["saida"])
    assert "duracao" in [q["id"] for q in sem["questions"]]
    for extra in (["--contexto-diretor", json.dumps(CTX)], ["--alvo-s", "30"]):
        r = G.rodar("perguntar", *(base + ["--rodada", "1"] + extra))
        perg = _ler(r["saida"])
        assert perg["alvo_externo"] is True
        assert "duracao" not in [q["id"] for q in perg["questions"]]


def test_contexto_ilegivel_ou_sem_musica(tmp_path):
    pasta, plano = _novo(tmp_path)
    r = _montar(pasta, plano, "--contexto-diretor", "{isso não é json")
    assert (r["ok"], r["estado"]) == (False, "falhou") and "Diretor" in r["motivo"]
    r = _montar(pasta, plano, "--contexto-diretor", json.dumps({"blocos": CTX["blocos"]}))
    assert (r["ok"], r["estado"]) == (False, "falhou") and "música" in r["motivo"]
    assert not any(n.startswith("proposta-") for n in os.listdir(os.path.dirname(plano)))


def test_fixture_diretor(tmp_path):
    prop = _ler(FIX / "proposta-diretor.json")
    assert prop["origem_alvo"] == "diretor" and prop["folga_s"] == 2.0 and prop["alvo_s"] == 12.0
    assert [p["rotulo"] for p in prop["partes"]] == ["Abertura", "Meio", "Fecho"]
    for b in prop["blocos"]:
        for k in ("trechoId", "runs", "papel", "mostrar_pessoa"):
            assert k in b
