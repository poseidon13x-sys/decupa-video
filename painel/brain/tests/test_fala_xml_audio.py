# -*- coding: utf-8 -*-
"""XMEML da fala separa fontes de audio das trilhas de video."""
from brain import xml_acervo as X


def _pilhas_video():
    return {"lixo": [], "duvida": [],
            "variacao": [{"orig": "F:/x/A.MOV", "in": 1.0, "out": 2.0}],
            "ouro": [{"orig": "F:/x/A.MOV", "in": 3.0, "out": 5.0}]}


def test_sem_audio_o_xml_continua_deterministico_e_sem_bloco_audio(monkeypatch):
    monkeypatch.setattr(X, "dur_frames", lambda *a: 0)
    antes = X.gerar_xml(_pilhas_video(), {"F:/x/A.MOV": [1920, 1080]})
    assert "<audio>" not in antes.split("<media>", 1)[1]
    assert antes == X.gerar_xml(_pilhas_video(), {"F:/x/A.MOV": [1920, 1080]})


def test_fonte_de_audio_vai_apenas_para_trilha_de_audio(monkeypatch):
    monkeypatch.setattr(X, "dur_frames", lambda *a: 0)
    pilhas = _pilhas_video()
    pilhas["ouro"].append({"orig": "F:/n/NARRA.wav", "in": 0.0, "out": 4.0,
                           "midia": "audio", "nome": "NARRA.wav"})
    xml = X.gerar_xml(pilhas, {"F:/x/A.MOV": [1920, 1080]})
    assert "<audio>" in xml
    corpo_video, corpo_audio = xml.split("<audio>", 1)
    assert "NARRA.wav" not in corpo_video
    assert "NARRA.wav" in corpo_audio
    assert "samplerate" in corpo_audio
    assert corpo_video.count("<track>") == 4
