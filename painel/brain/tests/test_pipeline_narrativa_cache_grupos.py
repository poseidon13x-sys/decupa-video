# -*- coding: utf-8 -*-
"""Cache em disco da IA de grupos (25/09, bancada DEPOIMENTOS): a mesma entrada deu
respostas diferentes em duas rodadas. Mesma entrada → mesma resposta, sem
custo; `--sem-cache-grupos` força a chamada e regrava."""
import os

from brain.narrativa import pipeline_narrativa as P
from brain.tests.asr_fakes import (ler_manifesto, palavras, preparar_pipeline, projeto_fala,
                                   transcript_de, vad_de)


def _takes(*frases):
    out = []
    for k, f in enumerate(frases):
        ws = palavras(f, 10.0 * k)
        out.append({"src": "A", "in": ws[0]["start"], "out": ws[-1]["end"], "texto": f,
                    "palavras": ws, "unidades": []})
    return out


def _ia_contada(monkeypatch, respostas):
    chamadas = []

    def falso(takes, modelo, session_id=None, esforco="low"):
        chamadas.append(len(takes))
        return respostas[min(len(chamadas), len(respostas)) - 1]

    monkeypatch.setattr(P, "_grupos_ia", falso)
    return chamadas


R1 = {"grupos": [[0, 1]], "incompletas": {1}, "bastidor": set()}
R2 = {"grupos": [], "incompletas": set(), "bastidor": {0}}


def test_mesma_entrada_vem_do_cache_sem_chamar_a_ia(tmp_path, monkeypatch):
    chamadas = _ia_contada(monkeypatch, [R1, R2])
    takes = _takes("A gente começou em dois mil e dez.", "A gente começou em dois mil.")
    pasta = str(tmp_path / ".ia_cache" / "grupos")
    a, fa = P._grupos_ia_com_cache(takes, "m", pasta_cache=pasta)
    b, fb = P._grupos_ia_com_cache(takes, "m", pasta_cache=pasta)
    assert (fa, fb) == ("ia", "cache") and chamadas == [2]
    assert b == {"grupos": [[0, 1]], "incompletas": {1}, "bastidor": set()} == a
    assert len(os.listdir(pasta)) == 1


def test_sem_cache_forca_a_chamada_e_regrava(tmp_path, monkeypatch):
    chamadas = _ia_contada(monkeypatch, [R1, R2])
    takes = _takes("A gente começou em dois mil e dez.", "A gente começou em dois mil.")
    pasta = str(tmp_path / "g")
    P._grupos_ia_com_cache(takes, "m", pasta_cache=pasta)
    b, fb = P._grupos_ia_com_cache(takes, "m", pasta_cache=pasta, sem_cache=True)
    assert fb == "ia" and len(chamadas) == 2 and b["bastidor"] == {0}
    c, fc = P._grupos_ia_com_cache(takes, "m", pasta_cache=pasta)
    assert fc == "cache" and c["bastidor"] == {0}, "o cache ficou com a resposta nova"


def test_entrada_diferente_ou_outro_modelo_muda_a_chave():
    t1 = _takes("A gente começou em dois mil e dez.")
    t2 = _takes("A gente começou em dois mil e onze.")
    assert P.chave_cache_grupos(t1, "m") == P.chave_cache_grupos(_takes("A gente começou em dois mil e dez."), "m")
    assert P.chave_cache_grupos(t1, "m") != P.chave_cache_grupos(t2, "m")
    assert P.chave_cache_grupos(t1, "m") != P.chave_cache_grupos(t1, "outro")


def test_ia_fora_do_ar_nao_grava_cache(tmp_path, monkeypatch):
    monkeypatch.setattr(P, "_grupos_ia", lambda *a, **k: None)
    pasta = str(tmp_path / "g")
    assert P._grupos_ia_com_cache(_takes("Oi gente tudo bem."), "m", pasta_cache=pasta) == (None, None)
    assert not os.path.exists(pasta)


def test_onde_fica_o_cache():
    assert P.pasta_cache_grupos(livro="L").replace("\\", "/") == "L/.ia_cache/grupos"
    bancada = P.pasta_cache_grupos(cache_asr="J:/BENCH/depoimentos/cache-asr/").replace("\\", "/")
    assert bancada == "J:/BENCH/depoimentos/.ia_cache/grupos"
    assert P.pasta_cache_grupos() is None


def test_pipeline_com_livro_reusa_a_resposta_da_ia(tmp_path, monkeypatch):
    b0 = palavras("A gente começou a empresa em dois mil e dez.", 0.0)
    b1 = palavras("A gente começou a empresa em dois mil e dez.", 8.0)
    preparar_pipeline(monkeypatch, P, chave_openrouter=None)
    chamadas = _ia_contada(monkeypatch, [{"grupos": [[0, 1]], "incompletas": set(), "bastidor": set()},
                                         {"grupos": [], "incompletas": set(), "bastidor": set()}])
    man, pasta, _src = projeto_fala(tmp_path, transcript=transcript_de(b0, b1), vad=vad_de(b0, b1))
    livro = tmp_path / "projeto"
    livro.mkdir()
    P.rodar(man, pasta, "cronologica", "small", sem_sprites=True, livro=str(livro))
    a = ler_manifesto(pasta)
    P.rodar(man, pasta, "cronologica", "small", sem_sprites=True, livro=str(livro))
    b = ler_manifesto(pasta)
    assert chamadas == [2], "a 2ª rodada não perguntou de novo"
    assert [t["grupo"] for t in a["takes"]] == [t["grupo"] for t in b["takes"]] == [1, 1]
    assert (livro / ".ia_cache" / "grupos").is_dir()
    P.rodar(man, pasta, "cronologica", "small", sem_sprites=True, livro=str(livro),
            sem_cache_grupos=True)
    assert len(chamadas) == 2, "--sem-cache-grupos perguntou de novo"
    import json
    arqs = list((livro / ".ia_cache" / "grupos").iterdir())
    assert len(arqs) == 1, [x.name for x in arqs]
    arq = arqs[0]
    assert json.loads(arq.read_text(encoding="utf-8"))["resposta"]["grupos"] == [], "regravou"
