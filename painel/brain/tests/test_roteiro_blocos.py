# -*- coding: utf-8 -*-
"""Blocos da proposta (fala 2.0, F3): brain/falas/roteiro_blocos.py sobre a fixture v2."""
from __future__ import annotations

import shutil
from pathlib import Path

import pytest

from brain.falas import livro
from brain.falas import roteiro_blocos as RB
from brain.falas import roteiro_candidatos as RC
from brain.falas import roteiro_solver as RS

FIX = Path(__file__).parent / "fixtures" / "falas"


def _trechos_v2(tmp_path):
    lote = tmp_path / "lotes" / "L2"
    (lote / "analise_fala" / "transcripts").mkdir(parents=True)
    shutil.copy(FIX / "manifesto_lote_v2.json", lote / "DECUPADO_FALA_manifest.json")
    livro.publicar(tmp_path, "lote", str(lote / "DECUPADO_FALA_manifest.json"), lote="L2", rotulo="v2")
    return livro.trechos(tmp_path)


def _escolha(c, ordem, parte="meio"):
    return {"ordem": ordem, "cid": c["cid"], "trecho_id": c["trecho_id"], "parte": parte,
            "rotulo": parte.capitalize(), "papel": parte, "in_s": c["in_s"], "out_s": c["out_s"]}


def _solucao(cands, escolhidos, alvo=10.0, tol=1.0):
    return {"alvo_s": alvo, "tolerancia_s": tol, "partes": RS.partes_padrao(alvo),
            "escolhas": [_escolha(c, n + 1, p) for n, (c, p) in enumerate(escolhidos)], "avisos": []}


def test_runs_respeitam_palavras_fora(tmp_path):
    ts = _trechos_v2(tmp_path)
    cands = RC.gerar(ts)
    lap = [c for c in cands if c["src"] == "LAPELA" and c["tipo"] == "take"][0]
    blocos = RB.montar_blocos(_solucao(cands, [(lap, "abertura")]), cands, ts)
    b = blocos[0]
    assert len(b["runs"]) == 2
    trecho = [t for t in ts if t["id"] == lap["trecho_id"]][0]
    hum = [w for w in trecho["palavras"] if w["word"] == "hum"][0]
    for r in b["runs"]:
        assert r["out_s"] <= hum["start"] + 1e-9 or r["in_s"] >= hum["end"] - 1e-9
    assert {"i": 1, "word": "hum", "start": hum["start"]} in b["palavras_fora"]
    assert "hum" not in b["texto"].split()
    assert b["in_s"] == b["runs"][0]["in_s"] and b["out_s"] == b["runs"][-1]["out_s"]
    assert b["dur_s"] == pytest.approx(sum(r["out_s"] - r["in_s"] for r in b["runs"]))


def test_duracao_e_mostrar_pessoa_e_ids(tmp_path):
    ts = _trechos_v2(tmp_path)
    cands = RC.gerar(ts)
    c0101 = [c for c in cands if c["src"] == "C0101" and c["tipo"] == "take"]
    lap = [c for c in cands if c["src"] == "LAPELA" and c["tipo"] == "sem_marcador"][0]
    assert len(c0101) == 2 and c0101[0]["pessoa_id"] == c0101[1]["pessoa_id"]
    sol = _solucao(cands, [(c0101[0], "abertura"), (lap, "meio"), (c0101[1], "fecho")])
    blocos = RB.montar_blocos(sol, cands, ts)
    assert [b["mostrar_pessoa"] for b in blocos] == [True, True, False]
    assert [b["ordem"] for b in blocos] == [1, 2, 3]
    assert [b["papel"] for b in blocos] == ["abertura", "meio", "fecho"]
    for b in blocos:
        assert b["trechoId"] == b["trecho_id"]
        assert b["runs"] and all(r["out_s"] > r["in_s"] for r in b["runs"])
        assert b["sprite"] == "" or b["sprite"].endswith(".jpg")
    prop = RB.topo(sol, blocos, n=2)
    assert prop["schema"] == 1 and prop["n"] == 2
    assert prop["duracao_s"] == pytest.approx(sum(r["out_s"] - r["in_s"] for b in blocos for r in b["runs"]),
                                              abs=1e-3)
    assert prop["origem_alvo"] == "falas" and prop["folga_s"] == 0.0 and prop["contexto_diretor"] is None
    assert prop["texto_md"].startswith("### ABERTURA")
    assert [p["id"] for p in prop["partes"]] == ["abertura", "meio", "fecho"]
    for chave in ("mudou", "fecho", "sugestoes", "dados_juiz", "emendas", "custo_usd", "custos",
                  "modelos_usados"):
        assert chave in prop


def test_topo_com_contexto_do_diretor_e_fora_da_tolerancia(tmp_path):
    ts = _trechos_v2(tmp_path)
    cands = RC.gerar(ts)
    ctx = {"musica_s": 30, "folga_s": 5, "batidas_s": [0.5, 1.0], "origem": "diretor",
           "blocos": [{"nome": "Entrada", "peso_pct": 60}, {"nome": "Saída", "peso_pct": 40}]}
    partes = RS.partes_do_diretor(ctx, 25)
    sol = RS.resolver(cands, partes, 25, 1)
    prop = RB.proposta(sol, cands, ts, n=1, origem_alvo="diretor", folga_s=5, contexto_diretor=ctx)
    assert prop["origem_alvo"] == "diretor" and prop["folga_s"] == 5.0
    assert prop["contexto_diretor"] == ctx and prop["contexto_diretor"] is not ctx
    assert prop["batidas_s"] == [0.5, 1.0]
    assert prop["dentro"] is False and prop["fora_da_tolerancia"] == "abaixo"   # a fixture tem ~15 s
    assert set(b["papel"] for b in prop["blocos"]) <= {"entrada", "saída"}
    assert [p["alvo_s"] for p in prop["partes"]] == [15.0, 10.0]


def test_trecho_sumido_do_livro_vira_aviso(tmp_path):
    ts = _trechos_v2(tmp_path)
    cands = RC.gerar(ts)
    sol = _solucao(cands, [(cands[0], "abertura"), (cands[1], "meio")])
    sem = [t for t in ts if t["id"] != cands[0]["trecho_id"]]
    blocos = RB.montar_blocos(sol, cands, sem)
    assert len(blocos) == 1 and blocos[0]["mostrar_pessoa"] is True
    assert any("não está no livro" in a for a in sol["avisos_blocos"])
    prop = RB.topo(sol, blocos)
    assert any("não está no livro" in a for a in prop["avisos"])
