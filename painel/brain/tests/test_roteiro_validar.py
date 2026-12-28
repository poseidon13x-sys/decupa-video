# -*- coding: utf-8 -*-
"""Validador da proposta (fala 2.0, F3): brain/falas/roteiro_validar.py."""
from __future__ import annotations

import copy
import shutil
from pathlib import Path

import pytest

from brain.falas import livro
from brain.falas import roteiro_blocos as RB
from brain.falas import roteiro_candidatos as RC
from brain.falas import roteiro_solver as RS
from brain.falas import roteiro_validar as RV

FIX = Path(__file__).parent / "fixtures" / "falas"


def _trechos_v2(tmp_path):
    lote = tmp_path / "lotes" / "L2"
    (lote / "analise_fala" / "transcripts").mkdir(parents=True)
    shutil.copy(FIX / "manifesto_lote_v2.json", lote / "DECUPADO_FALA_manifest.json")
    livro.publicar(tmp_path, "lote", str(lote / "DECUPADO_FALA_manifest.json"), lote="L2", rotulo="v2")
    return livro.trechos(tmp_path)


@pytest.fixture()
def base(tmp_path):
    ts = _trechos_v2(tmp_path)
    cands = RC.gerar(ts)
    sol = RS.resolver(cands, RS.partes_padrao(10), 10, 1)
    prop = RB.proposta(sol, cands, ts, n=1)
    assert len(prop["blocos"]) >= 3
    return ts, cands, prop


def _erros(prop, ts):
    r = RV.validar(prop, ts)
    assert r["ok"] is False
    return " | ".join(r["erros"])


def test_proposta_do_solver_passa(base):
    ts, _, prop = base
    r = RV.validar(prop, ts)
    assert r == {"ok": True, "erros": [], "avisos": r["avisos"]}


def test_id_inventado_recusado(base):
    ts, _, prop = base
    p = copy.deepcopy(prop)
    p["blocos"][0]["trecho_id"] = p["blocos"][0]["trechoId"] = "zzzz.inventado.0"
    assert "não existe no livro" in _erros(p, ts)
    p = copy.deepcopy(prop)
    p["blocos"][1]["trechoId"] = "outro"
    assert "trecho_id ≠ trechoId" in _erros(p, ts)


def test_texto_alterado_recusado(base):
    ts, _, prop = base
    p = copy.deepcopy(prop)
    p["blocos"][0]["texto"] = p["blocos"][0]["texto"] + " e foi lindo"
    assert "texto diferente das palavras reais" in _erros(p, ts)


def test_run_fora_do_intervalo_recusado(base):
    ts, _, prop = base
    p = copy.deepcopy(prop)
    b = p["blocos"][0]
    b["runs"][-1]["out_s"] = round(b["out_s"] + 2.0, 3)
    assert "fora do intervalo" in _erros(p, ts)
    p = copy.deepcopy(prop)
    p["blocos"][0]["runs"] = []
    assert "sem runs" in _erros(p, ts)


def test_runs_que_nao_sao_das_palavras_recusados(base):
    ts, _, prop = base
    p = copy.deepcopy(prop)
    b = p["blocos"][0]
    meio = round((b["in_s"] + b["out_s"]) / 2, 3)
    b["runs"] = [{"in_s": b["in_s"], "out_s": meio}, {"in_s": meio + 0.2, "out_s": b["out_s"]}]
    b["dur_s"] = round(sum(r["out_s"] - r["in_s"] for r in b["runs"]), 3)
    p["duracao_s"] = round(sum(x["out_s"] - x["in_s"] for bb in p["blocos"] for x in bb["runs"]), 3)
    p["dentro"] = abs(p["duracao_s"] - p["alvo_s"]) <= p["tolerancia_s"]
    if not p["dentro"]:
        p["fora_da_tolerancia"] = "abaixo" if p["duracao_s"] < p["alvo_s"] else "acima"
    assert "runs não são os das palavras mantidas" in _erros(p, ts)


def test_duracao_e_tolerancia_coerentes(base):
    ts, _, prop = base
    p = copy.deepcopy(prop)
    p["duracao_s"] = p["duracao_s"] + 1.0
    assert "duracao_s" in _erros(p, ts)
    p = copy.deepcopy(prop)
    p["alvo_s"] = 30.0
    assert "fora_da_tolerancia" in _erros(p, ts)
    p["dentro"] = False
    p["fora_da_tolerancia"] = "abaixo"
    assert RV.validar(p, ts)["ok"] is True


def test_mostrar_pessoa_so_na_primeira(base):
    ts, _, prop = base
    p = copy.deepcopy(prop)
    p["blocos"][0]["mostrar_pessoa"] = False
    assert "mostrar_pessoa" in _erros(p, ts)


def test_sobreposicao_e_familia_de_retake_recusadas(base):
    ts, cands, prop = base
    p = copy.deepcopy(prop)
    dup = copy.deepcopy(p["blocos"][0])
    dup["ordem"] = len(p["blocos"]) + 1
    dup["mostrar_pessoa"] = False
    p["blocos"].append(dup)
    p["duracao_s"] = round(p["duracao_s"] + dup["dur_s"], 3)
    p["dentro"], p["fora_da_tolerancia"] = False, "acima"
    assert "sobrepõe" in _erros(p, ts)
    # vencedora + variação ★ (mesma família) no mesmo roteiro
    var = [t for t in ts if t["pilha"] == "variacao"][0]
    venc = [t for t in ts if t.get("motivoPilha") == "vencedora"][0]
    cs = RC.gerar(ts, {"estados": {var["id"]: "obrigatoria"}})
    a = [c for c in cs if c["trecho_id"] == var["id"]][0]
    b = [c for c in cs if c["trecho_id"] == venc["id"]][0]
    sol = {"alvo_s": 0, "tolerancia_s": 0, "partes": RS.partes_padrao(10), "avisos": [],
           "escolhas": [{"ordem": 1, "cid": a["cid"], "trecho_id": a["trecho_id"], "parte": "meio"},
                        {"ordem": 2, "cid": b["cid"], "trecho_id": b["trecho_id"], "parte": "meio"}]}
    p2 = RB.proposta(sol, cs, ts)
    assert "família de retake" in _erros(p2, ts)


def test_compativel_com_roteiro_fala(base):
    ts, _, prop = base
    from brain.editar import roteiro_fala
    for b in prop["blocos"]:
        t = [x for x in ts if x["id"] == b["trecho_id"]][0]
        proj = livro.aplicar_decisao(t, {"palavrasFora": b["palavras_fora"], "pausasCortadas": []})
        mantidas = [w for w in proj["palavras"] if not w.get("fora")]
        bloco = roteiro_fala.bloco_de_palavras(b["src"], mantidas)
        assert bloco["texto"] == b["texto"]
        roteiro_fala.validar({"blocos": [bloco], "teto_s": 999})
