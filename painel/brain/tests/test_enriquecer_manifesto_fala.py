# -*- coding: utf-8 -*-
"""Parte 2: enriquecer manifestos ANTIGOS de fala com word-level, sem re-decupar.

Le DECUPADO_FALA_manifest.json + os transcripts e ADICIONA `palavras` a cada take,
verificando que o texto reconstruido bate com take.texto. Cobre: casamento por tempo,
casamento por texto (quando a janela temporal puxa vizinho), texto que NAO bate (nao
corrompe), idempotencia, backup, e take sem transcript.
"""
import json
import os

from brain.narrativa import enriquecer_manifesto_fala as enr


def _escrever(caminho, dado):
    with open(caminho, "w", encoding="utf-8") as fh:
        json.dump(dado, fh, ensure_ascii=False)


def _montar(tmp_path):
    trd = tmp_path / "analise_fala" / "transcripts"
    trd.mkdir(parents=True)

    def transcript(words):
        return {"segmentos": [{"start": words[0]["start"], "end": words[-1]["end"],
                               "text": " ".join(w["word"] for w in words),
                               "words": words}]}

    _escrever(str(trd / "SRC_TEMPO.transcript.json"), transcript([
        {"word": "ola", "start": 0.0, "end": 0.4, "score": 0.9},
        {"word": "mundo", "start": 0.5, "end": 0.9, "score": 0.9}]))
    _escrever(str(trd / "SRC_TEXTO.transcript.json"), transcript([
        {"word": "um", "start": 0.0, "end": 0.3, "score": 0.9},
        {"word": "dois", "start": 0.4, "end": 0.7, "score": 0.9},
        {"word": "tres", "start": 0.8, "end": 1.1, "score": 0.9},
        {"word": "quatro", "start": 1.2, "end": 1.5, "score": 0.9}]))
    _escrever(str(trd / "SRC_ERRO.transcript.json"), transcript([
        {"word": "aa", "start": 0.0, "end": 0.3, "score": 0.9},
        {"word": "bb", "start": 0.4, "end": 0.7, "score": 0.9}]))
    _escrever(str(trd / "SRC_JATEM.transcript.json"), transcript([
        {"word": "x", "start": 0.0, "end": 0.5, "score": 0.9}]))

    manifest = {"sequencia": {"fps": 30}, "originais": {}, "resolucoes": {},
                "takes": [
        {"src": "SRC_TEMPO", "in": 0.0, "out": 0.9, "pilha": "ouro",
         "grupo": None, "texto": "ola mundo", "frac_diretor": 0.0},
        # a janela temporal [0,1.5] puxaria "um" e "quatro" -> so o texto casa
        {"src": "SRC_TEXTO", "in": 0.0, "out": 1.5, "pilha": "ouro",
         "grupo": None, "texto": "dois tres", "frac_diretor": 0.0},
        {"src": "SRC_ERRO", "in": 0.0, "out": 0.7, "pilha": "ouro",
         "grupo": None, "texto": "palavra inexistente", "frac_diretor": 0.0},
        {"src": "SRC_JATEM", "in": 0.0, "out": 0.5, "pilha": "ouro",
         "grupo": None, "texto": "x", "frac_diretor": 0.0,
         "palavras": [{"word": "x", "start": 0.0, "end": 0.5, "score": 0.9}]},
        {"src": "SEM_ARQUIVO", "in": 0.0, "out": 1.0, "pilha": "ouro",
         "grupo": None, "texto": "nada", "frac_diretor": 0.0},
    ]}
    man_path = str(tmp_path / enr.MANIFEST_NOME)
    _escrever(man_path, manifest)
    return man_path


def _por_src(man_path):
    saida = json.load(open(man_path, encoding="utf-8"))
    return {t["src"]: t for t in saida["takes"]}, saida


def test_casar_palavras_por_tempo_e_por_texto_e_recusa_quando_nao_bate():
    words = [
        {"word": "um", "start": 0.0, "end": 0.3},
        {"word": "dois", "start": 0.4, "end": 0.7},
        {"word": "tres", "start": 0.8, "end": 1.1},
    ]
    # tempo: janela exata bate
    got = enr.casar_palavras(words, {"in": 0.0, "out": 0.7, "texto": "um dois"})
    assert [w["word"] for w in got] == ["um", "dois"]
    # texto: janela larga puxa vizinho -> so o sub-run contiguo por texto casa
    got = enr.casar_palavras(words, {"in": 0.0, "out": 1.1, "texto": "dois tres"})
    assert [w["word"] for w in got] == ["dois", "tres"]
    # nao bate: texto ausente
    assert enr.casar_palavras(words, {"in": 0.0, "out": 1.1, "texto": "zzz"}) is None


def test_enriquecer_adiciona_word_level_conta_casos_e_faz_backup(tmp_path):
    man_path = _montar(tmp_path)
    original = json.load(open(man_path, encoding="utf-8"))

    rel = enr.enriquecer(str(tmp_path))

    assert rel["total"] == 5
    assert rel["enriquecidos"] == 2          # SRC_TEMPO (tempo) + SRC_TEXTO (texto)
    assert rel["ja_tinham"] == 1             # SRC_JATEM
    assert rel["sem_transcript"] == ["SEM_ARQUIVO"]
    assert len(rel["nao_bateram"]) == 1
    assert rel["nao_bateram"][0]["src"] == "SRC_ERRO"

    # backup preserva o original EXATO antes do enriquecimento
    assert rel["backup"] and os.path.exists(rel["backup"])
    assert json.load(open(rel["backup"], encoding="utf-8")) == original

    takes, _ = _por_src(man_path)
    assert [w["word"] for w in takes["SRC_TEMPO"]["palavras"]] == ["ola", "mundo"]
    assert [w["word"] for w in takes["SRC_TEXTO"]["palavras"]] == ["dois", "tres"]
    # o texto reconstruido bate com o texto do take
    for src in ("SRC_TEMPO", "SRC_TEXTO"):
        recon = " ".join(w["word"].strip() for w in takes[src]["palavras"])
        assert recon == takes[src]["texto"]
    # nao corrompe: erro e sem-transcript ficam SEM palavras
    assert "palavras" not in takes["SRC_ERRO"]
    assert "palavras" not in takes["SEM_ARQUIVO"]
    # ja tinha: intacto
    assert takes["SRC_JATEM"]["palavras"] == [
        {"word": "x", "start": 0.0, "end": 0.5, "score": 0.9}]


def test_enriquecer_e_idempotente(tmp_path):
    man_path = _montar(tmp_path)
    enr.enriquecer(str(tmp_path))
    depois_1 = json.load(open(man_path, encoding="utf-8"))

    rel2 = enr.enriquecer(str(tmp_path))
    depois_2 = json.load(open(man_path, encoding="utf-8"))

    assert rel2["enriquecidos"] == 0
    assert rel2["ja_tinham"] == 3            # TEMPO + TEXTO + JATEM
    assert rel2["backup"] is None            # nada mudou -> nao reescreve
    assert depois_2 == depois_1
