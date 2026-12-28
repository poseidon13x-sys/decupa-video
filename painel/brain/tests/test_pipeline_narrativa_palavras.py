# -*- coding: utf-8 -*-
"""Parte 1 do conserto GERAL da fala: o manifesto de PRODUCAO grava word-level.

O take interno ja tem `palavras` (WhisperX). O bug era o dict do manifesto omitir
esse campo, deixando TODO DECUPADO_FALA_manifest.json sem word-level -> o painel
nao consegue riscar palavra por palavra. Aqui rodamos `rodar(...)` com transcripts
sinteticos (sem WhisperX/rede/ffmpeg) e conferimos que cada take sai com `palavras`
correspondente ao `texto`, SEM regredir o resto do manifesto.
"""
import json
import os
import xml.etree.ElementTree as ET

from brain.narrativa import pipeline_narrativa as narrativa


def _montar_projeto(tmp_path):
    """Monta uma pasta de trabalho com os caches que pulam WhisperX/VAD/ffmpeg."""
    pasta = tmp_path
    aud = pasta / "analise_fala" / "audio"
    trd = pasta / "analise_fala" / "transcripts"
    aud.mkdir(parents=True)
    trd.mkdir(parents=True)

    original = str(pasta / "ENTREVISTA.mov")
    src = "ENTREVISTA"

    # WAV pre-existente -> _wav retorna cedo (sem ffmpeg)
    (aud / (src + ".wav")).write_bytes(b"RIFFwav")

    # transcript WhisperX sintetico: 5 palavras em 2 blocos separados por vao > 1,2s
    transcript = {"segmentos": [{
        "start": 0.0, "end": 3.9, "text": "Eu gosto muito disso aqui",
        "words": [
            {"word": "Eu", "start": 0.0, "end": 0.3, "score": 0.9},
            {"word": "gosto", "start": 0.4, "end": 0.8, "score": 0.9},
            {"word": "muito", "start": 0.9, "end": 1.3, "score": 0.9},
            {"word": "disso", "start": 3.0, "end": 3.4, "score": 0.9},
            {"word": "aqui", "start": 3.5, "end": 3.9, "score": 0.9},
        ],
    }]}
    (trd / (src + ".transcript.json")).write_text(
        json.dumps(transcript, ensure_ascii=False), encoding="utf-8")

    # VAD pre-existente -> pula Silero; 2 trechos de fala com vao de 1,7s
    vad = {"dur_s": 3.9, "fala": [[0.0, 1.3], [3.0, 3.9]], "vaos": [], "fillers": []}
    (trd / (src + ".vad.json")).write_text(
        json.dumps(vad, ensure_ascii=False), encoding="utf-8")

    manifest = {"clipes": [{"original": original, "proxy": None}],
                "projeto_id": "PID-1", "projeto_nome": "Proj Teste"}
    man_path = str(pasta / "manifest_in.json")
    with open(man_path, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False)
    return man_path, str(pasta), src


def _rodar(tmp_path, monkeypatch):
    monkeypatch.setattr(narrativa, "_key_openrouter", lambda: None)
    monkeypatch.setattr(narrativa, "achar_token", lambda: None)
    monkeypatch.setattr(narrativa, "_ffprobe_res", lambda _p: [1920, 1080])
    man_path, pasta, src = _montar_projeto(tmp_path)
    narrativa.rodar(man_path, pasta, "cronologica", "small")
    saida = json.load(open(os.path.join(pasta, "DECUPADO_FALA_manifest.json"),
                           encoding="utf-8"))
    return saida, src


def _texto_das_palavras(palavras):
    return " ".join(str(w["word"]).strip() for w in palavras)


def test_manifesto_de_producao_grava_word_level_por_take(tmp_path, monkeypatch):
    saida, src = _rodar(tmp_path, monkeypatch)
    takes = saida["takes"]
    assert len(takes) == 2

    for take in takes:
        assert take.get("palavras"), "take sem word-level: " + repr(take.get("texto"))
        # o texto do take e' reconstruido EXATAMENTE das palavras word-level
        assert _texto_das_palavras(take["palavras"]) == take["texto"]
        # forma de cada palavra: word/start/end presentes
        for w in take["palavras"]:
            assert "word" in w and "start" in w and "end" in w
            assert take["in"] - 0.5 <= w["start"] <= take["out"] + 0.5


def test_word_level_bate_com_o_conteudo_e_nao_regride_o_resto(tmp_path, monkeypatch):
    saida, src = _rodar(tmp_path, monkeypatch)
    takes = saida["takes"]

    t0, t1 = takes[0], takes[1]
    assert [w["word"] for w in t0["palavras"]] == ["Eu", "gosto", "muito"]
    assert [w["word"] for w in t1["palavras"]] == ["disso", "aqui"]
    assert t0["texto"] == "Eu gosto muito"
    assert t1["texto"] == "disso aqui"
    # tempos preservados do transcript (nada de recalculo)
    assert t0["palavras"][0]["start"] == 0.0 and t0["palavras"][2]["end"] == 1.3

    # resto do manifesto intacto: campos antigos e classificacao continuam iguais
    for take in takes:
        for chave in ("src", "in", "out", "pilha", "grupo", "texto", "frac_diretor"):
            assert chave in take
        assert take["src"] == src
        assert take["grupo"] is None
        assert take["frac_diretor"] == 0.0
    assert t0["pilha"] == "ouro"        # 3 palavras -> ouro
    assert t1["pilha"] == "duvida"      # 2 palavras (< CURTO_PALAVRAS) -> duvida
    # cabecalho do manifesto preservado
    for chave in ("sequencia", "originais", "resolucoes", "takes", "modelo_grupos"):
        assert chave in saida


def test_xml_de_fala_mantem_nome_real_do_arquivo_no_premiere(tmp_path, monkeypatch):
    """O texto transcrito pertence ao manifesto/painel. Usá-lo no <clipitem>
    faz o Premiere criar um master renomeado, por exemplo
    ENTREVISTA_eu-gosto-muito, embora o arquivo seja ENTREVISTA.mov."""
    _rodar(tmp_path, monkeypatch)
    raiz = ET.parse(tmp_path / "DECUPADO_FALA.xml").getroot()
    assert {c.findtext("name") for c in raiz.iter("clipitem")} == {
        "ENTREVISTA.mov"}
    assert raiz.findtext(".//clipitem/file/name") == "ENTREVISTA.mov"
