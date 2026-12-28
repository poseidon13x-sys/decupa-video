# -*- coding: utf-8 -*-
"""FALAS — reconciliação após re-transcrição (§4.2 / D2): decisão sobrevive
quando o texto é o mesmo, migra quando o texto mudou pouco (sobreposição ≥ 50 %
e Jaccard ≥ 0,6) e vira órfã visível quando o trecho sumiu. Nada some sozinho."""
import json
import shutil
from pathlib import Path

from brain.falas import ids, livro

RAIZ = Path(__file__).resolve().parents[2]
FIX = RAIZ / "brain" / "tests" / "fixtures" / "falas"


def _lote(tmp_path, nome):
    lote = tmp_path / "lotes" / "L1"
    (lote / "analise_fala" / "transcripts").mkdir(parents=True, exist_ok=True)
    shutil.copy(FIX / nome, lote / "DECUPADO_FALA_manifest.json")
    shutil.copy(FIX / "C0001.vad.json", lote / "analise_fala" / "transcripts" / "C0001.vad.json")
    return lote / "DECUPADO_FALA_manifest.json"


def _cenario(tmp_path):
    man = _lote(tmp_path, "manifesto_lote.json")
    livro.publicar(tmp_path, "lote", str(man), lote="L1")
    lista = livro.trechos(tmp_path)
    t0, t1, t2, t3, t4 = lista[0], lista[1], lista[2], lista[3], lista[4]
    livro.decidir(tmp_path, t0["id"], {"palavrasFora": [{"i": 5, "word": "éé", "start": t0["palavras"][5]["start"]}],
                                       "escolhido": True, "ordem": 0})
    livro.decidir(tmp_path, t1["id"], {"palavrasFora": [{"i": 2, "word": "todos", "start": t1["palavras"][2]["start"]}],
                                       "favorito": True})
    livro.decidir(tmp_path, t2["id"], {"escolhido": True, "ordem": 1, "nota": "melhor frase"})
    livro.decidir(tmp_path, t3["id"], {"escolhido": True, "ordem": 2})
    livro.decidir(tmp_path, t4["id"], {"favorito": True})
    impressao = livro.ler(tmp_path)["entradas"]["lote:L1"]["impressao"]
    shutil.copy(FIX / "retranscrito.json", man)
    return {"t0": t0, "t1": t1, "t2": t2, "t3": t3, "t4": t4, "impressao": impressao, "man": man}


def test_mesmo_texto_mantem_a_decisao_mesmo_com_tempos_deslocados(tmp_path):
    c = _cenario(tmp_path)
    lista = livro.trechos(tmp_path)
    ent = livro.ler(tmp_path)["entradas"]["lote:L1"]
    assert ent["impressao"] != c["impressao"], "a impressão nova foi persistida"
    novo0 = [t for t in lista if t["id"] == c["t0"]["id"]][0]
    assert abs(novo0["in"] - c["t0"]["in"] - 0.2) < 1e-6
    assert novo0["escolhido"] and novo0["ordem"] == 0
    assert novo0["palavras"][5]["fora"] is True and "éé" not in novo0["textoEfetivo"]


def test_indices_deslocados_reaplicam_a_palavra_por_word_e_delta_start(tmp_path):
    c = _cenario(tmp_path)
    novo1 = [t for t in livro.trechos(tmp_path) if t["id"] == c["t1"]["id"]][0]
    assert novo1["palavras"][0]["word"] == "—", "o token novo deslocou os índices"
    fora = [w["word"] for w in novo1["palavras"] if w.get("fora")]
    assert fora == ["todos"]
    assert novo1["favorito"] is True


def test_texto_alterado_migra_com_migradaDe(tmp_path):
    c = _cenario(tmp_path)
    lista = livro.trechos(tmp_path)
    novo2 = [t for t in lista if "maravilhosa mesmo" in t["texto"]][0]
    assert novo2["id"] != c["t2"]["id"]
    assert novo2["escolhido"] and novo2["ordem"] == 1 and novo2["nota"] == "melhor frase"
    assert novo2["decisao"]["migradaDe"] == c["t2"]["id"]
    assert c["t2"]["id"] not in livro.ler(tmp_path)["decisoes"]["trechos"]


def test_trecho_sumido_vira_orfa_com_texto_antigo(tmp_path):
    c = _cenario(tmp_path)
    livro.trechos(tmp_path)
    orfas = livro.orfas(tmp_path)
    assert len(orfas) == 1
    o = orfas[0]
    assert o["trechoId"] == c["t3"]["id"] and o["textoAntigo"] == "obrigado"
    assert o["decisao"]["escolhido"] is True and o["desde"] and o["entradaId"] == "lote:L1"
    assert o["fonteId"] == ids.fonte_id("G:/evento exemplo/1/C0001.MP4")
    # segunda leitura não duplica a órfã nem refaz nada
    livro.trechos(tmp_path)
    assert len(livro.orfas(tmp_path)) == 1
    assert livro.esquecer_orfa(tmp_path, 0) is True
    assert livro.orfas(tmp_path) == []
    assert livro.esquecer_orfa(tmp_path, 7) is False


def test_ordinal_que_andou_nao_pendura_a_decisao_no_trecho_errado(tmp_path):
    # T3 «obrigado» (.0, 60–63) sumiu; T4 «obrigado» (.1, 70–75) virou .0. A decisão
    # de T4 tem de seguir T4 (migrada), e a de T3 tem de virar órfã — não o contrário.
    c = _cenario(tmp_path)
    lista = livro.trechos(tmp_path)
    obrigados = [t for t in lista if t["texto"] == "obrigado"]
    assert len(obrigados) == 1
    t = obrigados[0]
    assert t["id"].endswith(".0") and t["in"] == 70.0
    assert t["favorito"] is True and not t["escolhido"]
    assert t["decisao"]["migradaDe"] == c["t4"]["id"]
    assert livro.orfas(tmp_path)[0]["trechoId"] == c["t3"]["id"]


def test_take_novo_nasce_sem_decisao(tmp_path):
    _cenario(tmp_path)
    novo = [t for t in livro.trechos(tmp_path) if t["texto"] == "E até a próxima"]
    assert len(novo) == 1 and novo[0]["decisao"] == {} and not novo[0]["escolhido"]


def test_reconciliar_e_puro_sobre_o_livro_em_memoria():
    fid = "aaaa"
    livro_mem = livro.vazio()
    livro_mem["entradas"]["lote:X"] = {"fontes": {fid: {}}}
    livro_mem["decisoes"]["trechos"] = {
        "aaaa.h1.0": {"escolhido": True, "ref": {"in": 10, "out": 20, "texto": "a comida estava boa"}},
        "aaaa.h2.0": {"favorito": True, "ref": {"in": 50, "out": 55, "texto": "tchau"}},
        "aaaa.h3.0": {"nota": "sem ref"},
        "bbbb.h9.0": {"escolhido": True, "ref": {"in": 0, "out": 1, "texto": "outra fonte"}},
    }
    novos = [{"id": "aaaa.h1x.0", "fonteId": fid, "in": 10.5, "out": 20.2, "texto": "a comida estava muito boa"},
             {"id": "aaaa.h3.0", "fonteId": fid, "in": 0, "out": 1, "texto": "x"}]
    r = livro.reconciliar(livro_mem, "lote:X", novos)
    assert r["migradas"] == [("aaaa.h1.0", "aaaa.h1x.0")] and r["orfas"] == 1
    dec = livro_mem["decisoes"]["trechos"]
    assert dec["aaaa.h1x.0"]["escolhido"] and dec["aaaa.h1x.0"]["migradaDe"] == "aaaa.h1.0"
    assert "aaaa.h3.0" in dec, "id que ainda existe e não tem ref fica"
    assert "bbbb.h9.0" in dec, "outra fonte não é desta entrada"
    assert livro_mem["decisoes"]["orfas"][0]["trechoId"] == "aaaa.h2.0"
