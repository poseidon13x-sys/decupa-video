# -*- coding: utf-8 -*-
"""F11: transcricao da fala existente preserva fonte e timeline."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from brain import acervo_selecao
from brain.narrativa import pipeline_narrativa as narrativa


def _camada(tmp_path: Path) -> dict:
    fonte = str(tmp_path / "ENTREVISTA.mov")
    return {
        "schema": 1,
        "mode": "existingTimeline",
        "status": "captured",
        "sequenceId": "seq-A",
        "sequenceName": "VIBE ▸ EDIÇÃO A",
        "fps": 24,
        "cuts": [
            {
                "id": "fala-1", "sourcePath": fonte,
                "sourceIn": 8.0, "sourceOut": 10.0,
                "timelineStart": 20.0, "timelineEnd": 22.0,
                "audioTrack": 0, "videoTrack": 0,
            },
            {
                "id": "fala-2", "sourcePath": fonte,
                "sourceIn": 13.0, "sourceOut": 15.5,
                "timelineStart": 22.0, "timelineEnd": 24.5,
                "audioTrack": 0, "videoTrack": 0,
            },
        ],
        "seams": [{
            "id": "seam-1", "at": 22.0, "fromCutId": "fala-1",
            "toCutId": "fala-2", "required": True,
        }],
    }


def test_normalizacao_entrega_cada_recorte_com_mapa_fonte_timeline(tmp_path):
    camada = _camada(tmp_path)

    fontes = acervo_selecao.fontes_para_fala(camada)

    assert len(fontes) == 1
    assert fontes[0]["original"].endswith("ENTREVISTA.mov")
    assert fontes[0]["janelas"] == [
        {
            "in": 8.0, "out": 10.0, "cutId": "fala-1",
            "timelineStart": 20.0, "timelineEnd": 22.0,
            "audioTrack": 0, "videoTrack": 0, "sequenceId": "seq-A",
        },
        {
            "in": 13.0, "out": 15.5, "cutId": "fala-2",
            "timelineStart": 22.0, "timelineEnd": 24.5,
            "audioTrack": 0, "videoTrack": 0, "sequenceId": "seq-A",
        },
    ]


def test_pipeline_existente_mapeia_palavras_sem_deslocar_recortes(
        tmp_path, monkeypatch):
    camada = _camada(tmp_path)
    entrada = tmp_path / "fala_timeline.json"
    saida = tmp_path / "speech_layer_pronta.json"
    entrada.write_text(json.dumps(camada, ensure_ascii=False), encoding="utf-8")

    fontes = narrativa._fontes_limitadas(camada)
    assert len(fontes) == 2
    aud = tmp_path / "analise_fala" / "audio"
    trd = tmp_path / "analise_fala" / "transcripts"
    aud.mkdir(parents=True)
    trd.mkdir(parents=True)
    for indice, fonte in enumerate(fontes):
        (aud / f"{fonte['id']}.wav").write_bytes(b"RIFFwav")
        texto = "primeiro trecho" if indice == 0 else "segundo trecho"
        transcript = {"segmentos": [{
            "start": 0.2, "end": 1.8, "text": texto,
            "words": [
                {"word": texto.split()[0], "start": 0.2, "end": 0.8,
                 "score": 0.99},
                {"word": "trecho", "start": 1.0, "end": 1.8,
                 "score": 0.98},
            ],
        }]}
        (trd / f"{fonte['id']}.transcript.json").write_text(
            json.dumps(transcript, ensure_ascii=False), encoding="utf-8")
        (trd / f"{fonte['id']}.vad.json").write_text(json.dumps({
            "dur_s": 2.0, "fala": [[0.2, 1.8]], "vaos": [], "fillers": [],
        }), encoding="utf-8")

    monkeypatch.setattr(narrativa, "achar_token", lambda: None)
    monkeypatch.setattr(narrativa, "_key_openrouter", lambda: None)

    retorno = narrativa.rodar(
        str(entrada), str(tmp_path), "cronologica", "small",
        speech_layer_out=str(saida),
    )

    assert retorno == str(saida)
    pronta = json.loads(saida.read_text(encoding="utf-8"))
    assert pronta["mode"] == "existingTimeline"
    assert pronta["status"] == "ready"
    assert pronta["sequenceId"] == "seq-A"
    assert pronta["cuts"] == camada["cuts"]
    assert pronta["seams"] == camada["seams"]
    segmentos = pronta["transcript"]["segments"]
    assert [s["cutId"] for s in segmentos] == ["fala-1", "fala-2"]
    assert [(s["sourceStart"], s["sourceEnd"]) for s in segmentos] == pytest.approx([
        (8.08, 10.0), (13.08, 15.05),
    ])
    assert [(s["timelineStart"], s["timelineEnd"]) for s in segmentos] == pytest.approx([
        (20.08, 22.0), (22.08, 24.05),
    ])
    assert all(s["sourceEnd"] <= corte["sourceOut"]
               for s, corte in zip(segmentos, camada["cuts"])), (
        "a folga do transcritor nunca pode ler alem do recorte manual")
    primeira = segmentos[0]["words"][0]
    segunda = segmentos[1]["words"][0]
    assert (primeira["sourceStart"], primeira["timelineStart"]) == pytest.approx(
        (8.2, 20.2))
    assert (segunda["sourceStart"], segunda["timelineStart"]) == pytest.approx(
        (13.2, 22.2))
    assert pronta["transcript"]["text"] == "primeiro trecho segundo trecho"
    assert not (tmp_path / "DECUPADO_FALA.xml").exists(), (
        "adotar fala existente nao pode fabricar uma nova timeline de fala")
