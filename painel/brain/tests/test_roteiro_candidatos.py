# -*- coding: utf-8 -*-
"""Candidatos da narrativa (fala 2.0, F3): brain/falas/roteiro_candidatos.py.

Fixture sintética `falas/manifesto_lote_v2.json` publicada num livro em
tmp_path (nada de dado de cliente) + trechos sintéticos montados aqui.
"""
from __future__ import annotations

import shutil
from pathlib import Path

from brain.falas import livro
from brain.falas import roteiro_candidatos as RC

FIX = Path(__file__).parent / "fixtures" / "falas"


def _trechos_v2(tmp_path):
    lote = tmp_path / "lotes" / "L2"
    (lote / "analise_fala" / "transcripts").mkdir(parents=True)
    shutil.copy(FIX / "manifesto_lote_v2.json", lote / "DECUPADO_FALA_manifest.json")
    livro.publicar(tmp_path, "lote", str(lote / "DECUPADO_FALA_manifest.json"), lote="L2", rotulo="v2")
    return livro.trechos(tmp_path)


def _por_texto(ts, pedaco):
    return [t for t in ts if pedaco in t["texto"]]


def _trecho(tid, frases, gap_frase=0.6, gap_palavra=0.1, dur_palavra=0.3, inicio=1.0, **extra):
    """Trecho sintético: `frases` = lista de listas de palavras (a última de
    cada frase ganha ponto final). `gap_palavra` pode ser um dict
    {índice_global: vão_antes}."""
    palavras, t, k = [], inicio, 0
    for f, frase in enumerate(frases):
        for j, w in enumerate(frase):
            if palavras:
                vao = gap_frase if j == 0 else (gap_palavra.get(k, 0.1) if isinstance(gap_palavra, dict)
                                                else gap_palavra)
                t += vao
            texto = w + ("." if j == len(frase) - 1 else "")
            palavras.append({"word": texto, "start": round(t, 3), "end": round(t + dur_palavra, 3),
                             "score": 0.95})
            t += dur_palavra
            k += 1
    base = {"id": tid, "src": "S1", "fonteId": "f1", "entradaId": "lote:X", "pessoa": "Pessoa 1",
            "pessoaId": "f1::SPEAKER_00", "falante": "SPEAKER_00", "pilha": "ouro",
            "in": inicio - 0.3, "out": round(t + 0.3, 3), "palavras": palavras, "pausas": [],
            "texto": " ".join(w["word"] for w in palavras)}
    base.update(extra)
    return base


# --------------------------------------------------------------- fixture
def test_fixture_sem_variacao_sem_fora_e_campos_do_contrato(tmp_path):
    ts = _trechos_v2(tmp_path)
    var = [t for t in ts if t["pilha"] == "variacao"]
    assert var, "a fixture tem um take de variação"
    fora = _por_texto(ts, "nunca vi")[0]
    r = RC.gerar_detalhado(ts, {"estados": {fora["id"]: "fora"}})
    cands = r["candidatos"]
    assert cands
    ids = set(c["trecho_id"] for c in cands)
    assert var[0]["id"] not in ids
    assert fora["id"] not in ids
    assert {"trecho_id": fora["id"], "motivo": "fora"} in r["excluidos"]
    assert {"trecho_id": var[0]["id"], "motivo": "variacao"} in r["excluidos"]
    assert [c["cid"] for c in cands] == ["F%d" % (n + 1) for n in range(len(cands))]
    chaves = ("cid", "trecho_id", "unidade_ids", "i0", "i1", "in_s", "out_s", "dur_s", "texto", "eco",
              "pessoa", "pessoa_id", "sprite", "grupo_variante", "flags", "score_h", "pilha", "estado")
    por_id = dict((t["id"], t) for t in ts)
    for c in cands:
        for k in chaves:
            assert k in c, k
        assert c["trechoId"] == c["trecho_id"]
        assert set(c["flags"]) == set(RC.FLAGS)
        assert 1 <= c["n_unidades"] <= RC.MAX_UNIDADES
        assert RC.MIN_DUR_S <= c["dur_s"] <= RC.MAX_DUR_S
        assert abs(sum(r_["out_s"] - r_["in_s"] for r_ in c["runs"]) - c["dur_s"]) < 1e-6
        assert c["in_s"] == c["runs"][0]["in_s"] and c["out_s"] == c["runs"][-1]["out_s"]
        # texto = palavras reais que ficam com as marcas do candidato
        t = por_id[c["trecho_id"]]
        proj = livro.aplicar_decisao(t, {"palavrasFora": c["palavras_fora"], "pausasCortadas": []})
        assert c["texto"] == livro.texto_efetivo(proj)
        assert len(c["eco"].split()) <= RC.ECO_PALAVRAS
        assert 0 <= c["score_h"] <= 100


def test_vicio_do_perfil_fica_de_fora_e_variante_sem_marcador(tmp_path):
    ts = _trechos_v2(tmp_path)
    t = _por_texto(ts, "decidida")[0]
    cands = [c for c in RC.gerar(ts) if c["trecho_id"] == t["id"]]
    textos = [c["texto"] for c in cands]
    assert all(not x.startswith("Tipo") for x in textos)          # vício cortado
    assert "assim, ela sempre foi muito decidida." in textos
    sem = [c for c in cands if c["tipo"] == "sem_marcador"]
    assert sem and sem[0]["texto"] == "ela sempre foi muito decidida."
    assert sem[0]["dur_s"] < max(c["dur_s"] for c in cands)
    # vício no meio do take: o run quebra em volta do «hum»
    lap = [c for c in RC.gerar(ts) if c["src"] == "LAPELA" and c["tipo"] != "sem_marcador"][0]
    assert "hum" not in lap["texto"].split()
    assert len(lap["runs"]) == 2 and lap["runs"][0]["out_s"] <= 1.22 < 1.54 <= lap["runs"][1]["in_s"]


def test_obrigatoria_recupera_variacao_e_divide_a_familia(tmp_path):
    ts = _trechos_v2(tmp_path)
    var = [t for t in ts if t["pilha"] == "variacao"][0]
    venc = [t for t in ts if t.get("motivoPilha") == "vencedora"][0]
    cands = RC.gerar(ts, {"estados": {var["id"]: "obrigatoria"}})
    dela = [c for c in cands if c["trecho_id"] == var["id"]]
    assert dela and all(c["estado"] == "obrigatoria" for c in dela)
    assert all(c["recuperada"] for c in dela)
    g_venc = set(g for c in cands if c["trecho_id"] == venc["id"] for g in c["grupos_variante"])
    assert all(set(c["grupos_variante"]) & g_venc for c in dela)


def test_deterministico(tmp_path):
    ts = _trechos_v2(tmp_path)
    assert RC.gerar(ts) == RC.gerar(ts)


# --------------------------------------------------------------- sintéticos
def test_spans_de_ate_3_unidades_contiguas():
    frases = [["frase", "numero", "um", "aqui", "agora"], ["segunda", "frase", "bem", "clara", "hoje"],
              ["terceira", "frase", "com", "calma", "total"], ["quarta", "frase", "vem", "depois", "sim"],
              ["quinta", "frase", "fecha", "tudo", "enfim"]]
    t = _trecho("t1", frases)
    cands = RC.gerar([t], {"subunidades": False})
    assert max(c["n_unidades"] for c in cands) == 3
    # contíguas: i0..i1 cobre só palavras das unidades listadas, sem buraco
    for c in cands:
        idx = [i for i in range(len(t["palavras"])) if not any(m["i"] == i for m in c["palavras_fora"])]
        assert idx == list(range(idx[0], idx[-1] + 1))
    # 3 + 3 + 3 + 2 + 1 spans (sem duplicar)
    assert len([c for c in cands if c["tipo"] in ("unidades", "take")]) == 5 + 4 + 3


def test_teto_de_25_s():
    longas = [["palavra"] * 30, ["outra"] * 30, ["mais"] * 30]      # ~12 s por frase
    t = _trecho("t2", longas)
    cands = RC.gerar([t])
    assert cands
    assert all(c["dur_s"] <= 25.0 + 1e-9 for c in cands)
    assert max(c["n_unidades"] for c in cands) == 2


def test_subunidades_em_pausa_de_03_s():
    # uma frase só (vão 0,35 s < 0,45 s não fecha a frase) com pausa no meio
    frase = ["a", "gente", "chegou", "cedo", "e", "ficou", "até", "o", "fim"]
    t = _trecho("t3", [frase], gap_palavra={4: 0.35})
    cands = RC.gerar([t])
    subs = [c for c in cands if c["tipo"] == "subunidade"]
    textos = sorted(c["texto"] for c in subs)
    assert textos == sorted(["a gente chegou cedo", "e ficou até o fim."])
    comeco = [c for c in subs if c["texto"] == "a gente chegou cedo"][0]
    assert comeco["flags"]["incompleta"] is False
    fim = [c for c in subs if c["texto"].startswith("e ficou")][0]
    assert fim["flags"]["inicia_conectivo"] is True


def test_outra_voz_nao_vira_candidato():
    t = _trecho("t4", [["e", "como", "foi", "o", "dia"], ["foi", "lindo", "demais", "para", "todos"]])
    for w in t["palavras"][:5]:
        w["marcador"] = True
        w["vicio_tipo"] = "outra_voz"
    cands = RC.gerar([t])
    assert cands
    for c in cands:
        assert "como" not in c["texto"].split()
        assert c["flags"]["outra_voz"] is False
    # unidade marcada outra_voz (motor 2.0) também sai e quebra a sequência
    t2 = _trecho("t5", [["primeira", "fala", "boa", "aqui", "sim"], ["pergunta", "do", "diretor", "aqui", "ok"],
                        ["resposta", "boa", "vem", "agora", "sim"]])
    from brain.falas import unidades as UNID
    us = UNID.segmentar(t2["palavras"], [])
    us[1]["flags"] = sorted(set(us[1]["flags"]) | {"outra_voz"})
    t2["unidades"] = us
    cs = RC.gerar([t2])
    assert all("diretor" not in c["texto"] for c in cs)
    assert all(c["n_unidades"] == 1 for c in cs if c["tipo"] != "sem_marcador")


def test_unidade_de_variacao_fica_de_fora():
    t = _trecho("t6", [["eu", "queria", "dizer", "que", "amo"], ["eu", "queria", "dizer", "que", "te", "amo"]])
    from brain.falas import unidades as UNID
    us = UNID.segmentar(t["palavras"], [])
    us[0].update({"grupo_variante": "v1", "papel": "variacao"})
    us[1].update({"grupo_variante": "v1", "papel": "escolhida"})
    t["unidades"] = us
    cs = RC.gerar([t])
    assert cs and all(c["unidade_ids"] == [us[1]["id"]] for c in cs)
    assert all(c["grupo_variante"] == "lote:X#v1" for c in cs)


def test_limite_de_400_guarda_o_melhor_de_cada_trecho_e_loga():
    frases = [["fala", "numero", "um", "aqui", "agora"], ["segunda", "fala", "bem", "clara", "hoje"],
              ["terceira", "fala", "com", "calma", "total"], ["quarta", "fala", "vem", "depois", "sim"],
              ["quinta", "fala", "fecha", "tudo", "enfim"]]
    ts = [_trecho("t%02d" % n, frases, src="S%d" % n) for n in range(40)]
    log = []
    r = RC.gerar_detalhado(ts, {"log": log})
    assert r["total_gerado"] > RC.MAX_CANDIDATOS
    assert len(r["candidatos"]) == RC.MAX_CANDIDATOS
    assert len(r["caidos"]) == r["total_gerado"] - RC.MAX_CANDIDATOS
    assert all(c["motivo"] == "limite" for c in r["caidos"])
    assert set(c["trecho_id"] for c in r["candidatos"]) == set(t["id"] for t in ts)
    assert log and "limite" in log[0]
    # os que ficaram não são mais fracos que os que caíram
    assert max(c["score_h"] for c in r["caidos"]) <= max(c["score_h"] for c in r["candidatos"])


def test_traduzir_rotulos_da_ia(tmp_path):
    cands = RC.gerar(_trechos_v2(tmp_path))
    ok, ruins = RC.traduzir(["F1", "f2", "[F1]", "F999", "trecho-inventado"], cands)
    assert [c["cid"] for c in ok] == ["F1", "F2"]
    assert ruins == ["F999", "trecho-inventado"]
