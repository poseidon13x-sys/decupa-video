# -*- coding: utf-8 -*-
"""brain/falas/narrativa_ia.py — modo --seco (`IA_FALSA`): todas as etapas sem
rede, determinísticas, com a resposta falsa passando pela MESMA validação da IA
de verdade; fluxo inteiro na fixture sintética e, quando o M1 já entregou
`roteiro_candidatos.gerar`, com os candidatos dele sobre a projeção do livro."""
import json
import shutil
import urllib.request
from pathlib import Path

import pytest

from brain.falas import livro
from brain.falas import narrativa_ia as N
from brain.ia import jev as JEV

RAIZ = Path(__file__).parent / "fixtures" / "falas"
CORPUS = json.loads((RAIZ / "narrativa" / "corpus_sintetico.json").read_text(encoding="utf-8"))
IDS = set(t["id"] for t in CORPUS["trechos"])
LUNA, OPUS, JUIZ = "openai/gpt-6-luna", "anthropic/claude-opus-5.5", "typesafe/jev-1.13"


@pytest.fixture(autouse=True)
def sem_rede(monkeypatch):
    def proibido(*a, **k):
        raise AssertionError("o modo seco não pode falar com a rede")
    monkeypatch.setattr(urllib.request, "urlopen", proibido)


@pytest.fixture
def registrar():
    linhas = []
    return linhas, (lambda *a, **k: linhas.append((a, k)))


def _fluxo(trechos, candidatos, registrar):
    ia = N.IA_FALSA
    dig = N.montar_digesto(trechos)
    ficha = N.analisar(dig, LUNA, ia=ia, narrativa="n1", registrar=registrar)
    r1 = N.perguntar(ficha, [], {}, "", 1, LUNA, ia=ia, registrar=registrar)
    hist = [{"rodada": 1, "questions": r1["questions"],
             "respostas": [{"id": q["id"], "escolhas": [len(q["options"]) - 1]}
                           for q in r1["questions"]]}]
    resp = N.resumir_respostas(hist)
    r2 = N.perguntar(ficha, hist, {}, "", 2, LUNA, alvo_s=resp["alvo_s"], uso=resp["uso"],
                     ia=ia, registrar=registrar)
    partes = N.partes(ficha, resp, resp["alvo_s"], OPUS, ia=ia, registrar=registrar)
    cands = N.candidatos_por_parte(partes, candidatos, dig, "", LUNA, ia=ia, registrar=registrar)
    escolhas = cands["escolhas"]
    pares = [(escolhas[i]["cid"], escolhas[i + 1]["cid"]) for i in range(min(2, len(escolhas) - 1))]
    juiz = N.juiz(escolhas, partes, pares, JUIZ, ia=ia, registrar=registrar)
    blocos = []
    for k, p in enumerate(partes["partes"]):
        e = next((x for x in escolhas if x["parte"] == p["id"]), None)
        if e:
            c = next(x for x in candidatos if x["cid"] == e["cid"])
            blocos.append(dict(c, ordem=len(blocos) + 1, parte=p["id"]))
    critica = N.criticar({"blocos": blocos, "alvo_s": resp["alvo_s"]}, candidatos, OPUS,
                         digesto=dig, dados_juiz=juiz["dados_juiz"], ia=ia, registrar=registrar)
    pedido = N.interpretar_pedido("tira a Marina e fecha com a Beatriz, 30 s", ficha, candidatos,
                                  LUNA, ia=ia, registrar=registrar)
    return {"ficha": ficha, "r1": r1, "r2": r2, "resp": resp, "partes": partes, "cands": cands,
            "juiz": juiz, "critica": critica, "pedido": pedido}


def test_fluxo_inteiro_seco_sem_rede_sem_custo(registrar):
    linhas, reg = registrar
    f = _fluxo(CORPUS["trechos"], CORPUS["candidatos"], reg)
    assert linhas == []                                   # nada vai para custos.jsonl
    for nome, etapa in f.items():
        if nome == "resp":
            continue
        assert etapa["ok"] is True and etapa["custo_usd"] == 0, nome
        assert etapa["fonte"] in ("seco", "codigo"), (nome, etapa["fonte"])
    ficha = f["ficha"]
    assert [p["nome"] for p in ficha["pessoas"]] == ["Marina", "Rafael", "Pessoa 2", "Beatriz"]
    assert ficha["tom"] == "emocionado" and ficha["temas"]
    assert all(set(t["trechoIds"]) <= IDS for t in ficha["temas"])
    assert [q["id"] for q in f["r1"]["questions"]] == ["duracao", "uso", "quem_escolhe"]
    assert f["r2"]["questions"] and f["r2"]["fonte"] == "seco"
    for q in f["r2"]["questions"]:
        assert q["decida_por_mim"] is True and 2 <= len(q["options"]) <= 4
        for o in q["options"]:
            assert o["trecho_ids"] and set(o["trecho_ids"]) <= IDS
    alvo = f["resp"]["alvo_s"]
    assert sum(p["alvo_s"] for p in f["partes"]["partes"]) == pytest.approx(round(alvo * 0.95, 1))
    assert f["cands"]["escolhas"] and f["cands"]["descartados"]["ref_invalido"] == 0
    assert f["juiz"]["dados_juiz"] and f["juiz"]["emendas"]
    assert f["critica"]["fecho"] and f["critica"]["sugestoes"]
    assert f["pedido"]["pessoas_fora"] == ["fa000001::SPEAKER_00"]
    assert f["pedido"]["pessoa_fecha"] == "fa000003::SPEAKER_00" and f["pedido"]["alvo_s"] == 30.0


def test_seco_e_deterministico(registrar):
    a = _fluxo(CORPUS["trechos"], CORPUS["candidatos"], registrar[1])
    b = _fluxo(CORPUS["trechos"], CORPUS["candidatos"], registrar[1])
    assert json.dumps(a, sort_keys=True, ensure_ascii=False) == \
        json.dumps(b, sort_keys=True, ensure_ascii=False)


def test_critica_seca_troca_a_abertura_com_conectivo(registrar):
    por = dict((c["cid"], c) for c in CORPUS["candidatos"])
    blocos = [dict(por["F3"], ordem=1, parte="p1"), dict(por["F6"], ordem=2, parte="p2")]
    r = N.criticar({"blocos": blocos, "alvo_s": 15}, CORPUS["candidatos"], OPUS,
                   digesto=N.montar_digesto(CORPUS["trechos"]), ia=N.IA_FALSA,
                   registrar=registrar[1])
    assert r["trocas"] and r["trocas"][0]["sai"] == "F3"
    assert not N._abre_mal(r["blocos"][0]["texto"])
    assert r["problemas"] == [] and r["fecho"] == "Proposta montada com 2 falas."


class _IAMentirosa(N.IAFalsa):
    """IA falsa que inventa rótulo: a validação é a mesma da IA de verdade."""

    def _candidatos(self, ctx):
        dados = N.IAFalsa._candidatos(self, ctx)
        dados["escolhas"].append({"parte": "p1", "ref": "F404.1", "eco": "nada", "nota": 10,
                                  "papel": "abertura", "precisa_de": []})
        return dados

    def _analisar(self, ctx):
        return {"pessoas": "isto não é lista"}      # fora do esquema


def test_resposta_falsa_passa_pela_mesma_validacao(registrar):
    dig = N.montar_digesto(CORPUS["trechos"])
    partes = N.partes_reserva("institucional", 28.5)
    r = N.candidatos_por_parte(partes, CORPUS["candidatos"], dig, "", LUNA, ia=_IAMentirosa(),
                               registrar=registrar[1])
    assert r["descartados"]["ref_invalido"] == 1
    assert all(e["trecho_id"] in IDS for e in r["escolhas"])
    f = N.analisar(dig, LUNA, ia=_IAMentirosa(), registrar=registrar[1])
    assert f["estado"] == "json_invalido" and f["fonte"] == "reserva"


def test_etapa_desconhecida():
    with pytest.raises(ValueError):
        N.IA_FALSA.responder("inventada", {})


def test_juiz_seco_nao_chama_o_jev(monkeypatch, registrar):
    monkeypatch.setattr(JEV, "em_lotes", lambda *a, **k: (_ for _ in ()).throw(AssertionError()))
    esc = [dict(CORPUS["candidatos"][0], parte="p1")]
    r = N.juiz(esc, [{"id": "p1", "rotulo": "ABERTURA", "pergunta_guia": "?"}], [], JUIZ,
               ia=N.IA_FALSA, registrar=registrar[1])
    assert r["fonte"] == "seco" and r["dados_juiz"][0]["autossuficiente"] == 0.85


def test_fluxo_seco_com_os_candidatos_do_m1_na_projecao_do_livro(tmp_path, registrar):
    from brain.falas import roteiro_candidatos as RC
    if not hasattr(RC, "gerar"):
        pytest.skip("roteiro_candidatos.gerar ainda não existe")
    lote = tmp_path / "lotes" / "L1"
    lote.mkdir(parents=True)
    shutil.copy(RAIZ / "manifesto_lote_v2.json", lote / "DECUPADO_FALA_manifest.json")
    livro.publicar(tmp_path, "lote", str(lote / "DECUPADO_FALA_manifest.json"), lote="L1",
                   rotulo="teste")
    trechos = livro.trechos(tmp_path)
    cands = RC.gerar(trechos, {})
    assert cands
    f = _fluxo(trechos, cands, registrar[1])
    ids = set(t["id"] for t in trechos)
    cids = set(c["cid"] for c in cands)
    assert f["cands"]["descartados"]["fora_do_digesto"] == 0
    for e in f["cands"]["escolhas"]:
        assert e["trecho_id"] in ids and e["cid"] in cids
    for d in f["juiz"]["dados_juiz"]:
        assert d["trecho_id"] in ids
    for b in f["critica"]["blocos"]:
        assert b["trecho_id"] in ids


def test_estimar_custos_sem_rede_por_etapa():
    dig = N.montar_digesto(CORPUS["trechos"])
    e = N.estimar_custos(dig, n_candidatos=len(CORPUS["candidatos"]), n_partes=4, n_blocos=6)
    assert set(e["etapas"]) == {"analisar", "perguntar", "partes", "candidatos", "juiz",
                                "criticar", "pedido"}
    assert e["etapas"]["partes"]["modelo"] == OPUS and e["etapas"]["juiz"]["modelo"] == JUIZ
    for etapa in e["etapas"].values():
        assert 0 <= etapa["usd_min"] <= etapa["usd_max"]
    assert e["usd_min"] <= e["usd_max"] and e["sem_preco"] == []
    desligado = N.estimar_custos(dig, {"juiz": "off"})
    assert desligado["etapas"]["juiz"]["usd_max"] == 0.0
    assert N.estimar_custos(dig, {"grosso": "x/desconhecido"})["sem_preco"] == ["x/desconhecido"]
