# -*- coding: utf-8 -*-
"""G0 — «montando entrega» não fica mais minutos calado nas prévias.

Cada take de vídeo diz `PROGRESS i/N montando entrega · prévias`; cada prévia
tem prazo de 30 s (o ffmpeg de `brain.visao.sprite` ganha `timeout` SEM editar
aquele módulo: o `_run` dele é trocado só enquanto dura a prévia); a prévia lê
do PROXY quando ele existe; estourou ou falhou = take sem prévia, nunca take
perdido; `--sem-sprites` pula tudo."""
import os
import subprocess

from brain.narrativa import pipeline_narrativa as P
from brain.tests.asr_fakes import (ler_manifesto, palavras, preparar_pipeline,
                                   projeto_fala, transcript_de, vad_de)
from brain.visao import sprite as SPRITE

B1 = palavras("Eu gosto muito disso aqui.", 0.0)
B2 = palavras("E a festa foi linda demais.", 5.0)


def _projeto(tmp_path, proxy=None):
    return projeto_fala(tmp_path, "ENTREVISTA.mov", transcript=transcript_de(B1, B2),
                        vad=vad_de(B1, B2), proxy=proxy)


def _tile_que_grava(chamadas):
    def montar(src, in_s, dur_s, out_png, n=16, cols=4, cell_w=512):
        chamadas.append(src)
        os.makedirs(os.path.dirname(out_png), exist_ok=True)
        with open(out_png, "wb") as fh:
            fh.write(b"jpg")
        return out_png
    return montar


def test_progresso_por_take_de_video(tmp_path, monkeypatch, capsys):
    preparar_pipeline(monkeypatch, P)
    chamadas = []
    monkeypatch.setattr(P, "montar_tile", _tile_que_grava(chamadas))
    man, pasta, _src = _projeto(tmp_path)
    P.rodar(man, pasta, "cronologica", "small")
    out = capsys.readouterr().out
    previas = [l for l in out.splitlines() if l.endswith("montando entrega · prévias")]
    assert previas == ["PROGRESS 0/2 montando entrega · prévias",
                       "PROGRESS 1/2 montando entrega · prévias"]
    assert len(chamadas) == 2
    assert all(t["sprite"] for t in ler_manifesto(pasta)["takes"])


def test_ffmpeg_da_previa_ganha_prazo_de_30s_e_volta_ao_normal(tmp_path, monkeypatch):
    preparar_pipeline(monkeypatch, P)
    original_run = SPRITE._run
    prazos = []

    def run_espiao(cmd, **kw):
        if cmd == ["ffmpeg-da-previa"]:
            prazos.append(kw.get("timeout"))
            return None
        raise OSError("sem ffprobe no PATH")

    monkeypatch.setattr(P.subprocess, "run", run_espiao)

    def montar(src, in_s, dur_s, out_png, **kw):
        SPRITE._run(["ffmpeg-da-previa"])      # o que o montar_tile de verdade faz
        with open(out_png, "wb") as fh:
            fh.write(b"jpg")

    monkeypatch.setattr(P, "montar_tile", montar)
    os.makedirs(os.path.join(str(tmp_path), "sprites", "fala"))
    assert P._sprite_do_take_fala(str(tmp_path), "X.mov", "video", "X", 1.0, 3.0) \
        == "sprites/fala/X_1_0.jpg"
    assert P.PRAZO_PREVIA_S == 30 and prazos == [30]
    assert SPRITE._run is original_run, "o sprite.py volta a ser o de sempre"


def test_previa_que_estoura_o_prazo_vira_take_sem_previa(tmp_path, monkeypatch, capsys):
    preparar_pipeline(monkeypatch, P)

    def montar(src, in_s, dur_s, out_png, **kw):
        os.makedirs(os.path.dirname(out_png), exist_ok=True)
        with open(out_png, "wb") as fh:
            fh.write(b"meio-jpg")
        raise subprocess.TimeoutExpired(["ffmpeg"], 30)

    monkeypatch.setattr(P, "montar_tile", montar)
    man, pasta, _src = _projeto(tmp_path)
    P.rodar(man, pasta, "cronologica", "small")
    out = capsys.readouterr().out
    assert "passou de 30 s" in out
    takes = ler_manifesto(pasta)["takes"]
    assert len(takes) == 2 and all(t["sprite"] is None and t["texto"] for t in takes)
    assert os.listdir(os.path.join(pasta, "sprites", "fala")) == [], "meia prévia apagada"


def test_previa_le_do_proxy_quando_ele_existe(tmp_path, monkeypatch):
    preparar_pipeline(monkeypatch, P)
    proxy = tmp_path / "Proxy" / "ENTREVISTA_Proxy.mov"
    proxy.parent.mkdir()
    proxy.write_bytes(b"proxy")
    chamadas = []
    monkeypatch.setattr(P, "montar_tile", _tile_que_grava(chamadas))
    man, pasta, _src = _projeto(tmp_path, proxy=str(proxy))
    P.rodar(man, pasta, "cronologica", "small")
    assert chamadas == [str(proxy), str(proxy)]
    saida = ler_manifesto(pasta)
    assert list(saida["originais"].values()) == [str(tmp_path / "ENTREVISTA.mov")], \
        "o XML/manifesto continuam apontando o ORIGINAL"


def test_proxy_que_sumiu_volta_ao_original(tmp_path, monkeypatch):
    preparar_pipeline(monkeypatch, P)
    chamadas = []
    monkeypatch.setattr(P, "montar_tile", _tile_que_grava(chamadas))
    man, pasta, _src = _projeto(tmp_path, proxy=str(tmp_path / "nao-existe.mov"))
    P.rodar(man, pasta, "cronologica", "small")
    assert chamadas == [str(tmp_path / "ENTREVISTA.mov")] * 2


def test_sem_sprites_nao_gera_previa_nenhuma(tmp_path, monkeypatch, capsys):
    preparar_pipeline(monkeypatch, P)
    monkeypatch.setattr(P, "montar_tile", lambda *a, **k: (_ for _ in ()).throw(
        AssertionError("--sem-sprites não gera prévia")))
    man, pasta, _src = _projeto(tmp_path)
    P.rodar(man, pasta, "cronologica", "small", sem_sprites=True)
    assert "prévias" not in capsys.readouterr().out
    assert all(t["sprite"] is None for t in ler_manifesto(pasta)["takes"])
