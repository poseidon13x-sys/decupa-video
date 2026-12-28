# -*- coding: utf-8 -*-
"""Pipeline de fala — fontes de áudio (spec 2026-08-06)."""
import json
import os
import xml.etree.ElementTree as ET

from brain.narrativa import pipeline_narrativa as P


def test_tem_video_cai_para_extensao_sem_ffprobe(monkeypatch):
    def sem_ffprobe(*a, **k):
        raise OSError("sem ffprobe no PATH")
    monkeypatch.setattr(P.subprocess, "run", sem_ffprobe)
    assert P._tem_video("F:/x/C0001.MOV") is True
    assert P._tem_video("F:/x/NARRA.wav") is False


def test_tem_video_confia_no_ffprobe(monkeypatch):
    vistos = []
    class R:
        returncode = 0
        stdout = "video\n"
    monkeypatch.setattr(P, "resolver_ffprobe", lambda: "C:/DECUPA/ffprobe.exe", raising=False)
    monkeypatch.setattr(P.subprocess, "run", lambda cmd, **k: vistos.append(cmd) or R())
    assert P._tem_video("F:/x/estranho.bin") is True
    assert vistos[0][0] == "C:/DECUPA/ffprobe.exe"


def test_tem_video_sem_stream_de_video_e_falso(monkeypatch):
    # ffprobe terminou bem e nao achou stream de video: a extensao nao opina.
    class R:
        returncode = 0
        stdout = "\n"
    monkeypatch.setattr(P.subprocess, "run", lambda *a, **k: R())
    assert P._tem_video("F:/x/mentiroso.MOV") is False


def test_tem_video_com_ffprobe_falho_cai_para_extensao(monkeypatch):
    # HD desligado / arquivo ilegivel: ffprobe volta com erro e stdout vazio.
    # Sem checar o returncode isso viraria "sem video" e o .MOV offline seria
    # carimbado como audio (lei da casa: midia offline nao muda de classe).
    class R:
        returncode = 1
        stdout = ""
    monkeypatch.setattr(P.subprocess, "run", lambda *a, **k: R())
    assert P._tem_video("F:/x/C0001.MOV") is True
    assert P._tem_video("F:/x/NARRA.wav") is False


def test_midias_do_manifesto():
    fontes = [{"id": "a", "src": "a", "original": "F:/x/A.MOV"},
              {"id": "n__j1", "src": "n", "original": "F:/x/N.wav"},
              {"id": "n__j2", "src": "n", "original": "F:/x/N.wav"}]
    m = P._midias_das_fontes(fontes, tem_video=lambda p: p.endswith(".MOV"))
    assert m == {"a": "video", "n": "audio"}


def test_midias_sondam_uma_vez_por_fonte():
    # janelas da mesma fonte compartilham o src: sondar de novo seria ffprobe
    # repetido no mesmo arquivo (e o manifesto so guarda uma resposta por src).
    fontes = [{"id": "n__j1", "src": "n", "original": "F:/x/N.wav"},
              {"id": "n__j2", "src": "n", "original": "F:/x/N.wav"},
              {"id": "n__j3", "src": "n", "original": "F:/x/N.wav"}]
    sondados = []

    def espiao(caminho):
        sondados.append(caminho)
        return False

    assert P._midias_das_fontes(fontes, tem_video=espiao) == {"n": "audio"}
    assert sondados == ["F:/x/N.wav"]


def test_midias_resolvem_o_tem_video_na_chamada(monkeypatch):
    # padrao amarrado na assinatura viraria monkeypatch silenciosamente inutil.
    monkeypatch.setattr(P, "_tem_video", lambda caminho: True)
    fontes = [{"id": "n", "src": "n", "original": "F:/x/N.wav"}]
    assert P._midias_das_fontes(fontes) == {"n": "video"}


def test_pausas_do_take_filtra_classe_e_janela():
    vad = {"vaos": [
        {"start": 0.0, "end": 0.1, "dur": 0.1, "classe": "micro"},
        {"start": 2.0, "end": 2.6, "dur": 0.6, "classe": "respiro"},
        {"start": 9.0, "end": 11.0, "dur": 2.0, "classe": "pausa_longa"},
        {"start": 30.0, "end": 31.0, "dur": 1.0, "classe": "respiro"}]}
    # take local [1.0, 12.0], janela deslocada em 100s na fonte
    pausas = P._pausas_do_take(vad, 1.0, 12.0, 100.0)
    assert [p["classe"] for p in pausas] == ["respiro", "pausa_longa"]
    assert pausas[0]["start"] == 102.0 and pausas[0]["end"] == 102.6
    assert all(p.get("cortada") is False for p in pausas)


def test_marcar_vicios_por_timestamp():
    palavras = [{"word": "olá", "start": 1.0, "end": 1.3},
                {"word": "éé", "start": 1.5, "end": 1.7},
                {"word": "gente", "start": 2.0, "end": 2.4}]
    fillers = [{"word": "éé", "start": 1.5, "end": 1.7, "motivo": "lexico"}]
    P._marcar_vicios(palavras, fillers)
    assert palavras[1]["vicio"] is True
    assert "vicio" not in palavras[0] and "vicio" not in palavras[2]


def _projeto(tmp_path, arquivo):
    """Pasta com os caches prontos — roda `rodar()` sem WhisperX/VAD/ffmpeg.

    O nome do cache é `splitext(basename(original))`, espelhando como
    `pipeline_narrativa.rodar()` deriva id/src das fontes soltas; se um dos dois
    lados mudar, o cache não é achado e o pipeline sai chamando ffmpeg de verdade.
    """
    aud = tmp_path / "analise_fala" / "audio"
    trd = tmp_path / "analise_fala" / "transcripts"
    aud.mkdir(parents=True)
    trd.mkdir(parents=True)
    original = str(tmp_path / arquivo)
    src = os.path.splitext(arquivo)[0]
    (aud / (src + ".wav")).write_bytes(b"RIFFwav")
    filler = {"word": "éé", "start": 1.0, "end": 1.2, "score": 0.9}
    transcript = {"segmentos": [{
        "start": 0.0, "end": 1.8, "text": "Eu gosto éé muito",
        "words": [{"word": "Eu", "start": 0.0, "end": 0.3, "score": 0.9},
                  {"word": "gosto", "start": 0.4, "end": 0.8, "score": 0.9},
                  dict(filler),
                  {"word": "muito", "start": 1.4, "end": 1.8, "score": 0.9}]}]}
    (trd / (src + ".transcript.json")).write_text(
        json.dumps(transcript, ensure_ascii=False), encoding="utf-8")
    # vaos/fillers como o n1_vad_fillers entrega: um micro entre palavras coladas
    # e um respiro de verdade, os dois dentro do unico take.
    (trd / (src + ".vad.json")).write_text(json.dumps(
        {"dur_s": 1.8, "fala": [[0.0, 0.3], [0.4, 0.8], [1.0, 1.8]],
         "vaos": [{"start": 0.3, "end": 0.4, "dur": 0.1, "classe": "micro"},
                  {"start": 0.8, "end": 1.0, "dur": 0.2, "classe": "respiro"}],
         "fillers": [dict(filler, motivo="lexico")]}, ensure_ascii=False),
        encoding="utf-8")
    man_path = str(tmp_path / "manifest_in.json")
    with open(man_path, "w", encoding="utf-8") as fh:
        json.dump({"clipes": [{"original": original, "proxy": None}],
                   "projeto_id": "PID-1", "projeto_nome": "Proj Teste"}, fh)
    return man_path, original, src


def _rodar_com_fonte(tmp_path, monkeypatch, arquivo):
    """Devolve (manifesto de saída, original, src, sondados pelo ffprobe de resolução)."""
    sondados = []
    monkeypatch.setattr(P, "_key_openrouter", lambda: None)
    monkeypatch.setattr(P, "achar_token", lambda: None)

    def espiao_res(caminho):
        sondados.append(caminho)
        return [1920, 1080]

    monkeypatch.setattr(P, "_ffprobe_res", espiao_res)

    # sem ffprobe no PATH: `_tem_video` decide pela extensão (o arquivo de
    # trabalho é sintético, não há stream de verdade pra sondar)
    def sem_ffprobe(*a, **k):
        raise OSError("sem ffprobe no PATH")
    monkeypatch.setattr(P.subprocess, "run", sem_ffprobe)

    man_path, original, src = _projeto(tmp_path, arquivo)
    P.rodar(man_path, str(tmp_path), "cronologica", "small")
    saida = json.load(open(os.path.join(str(tmp_path),
                                        "DECUPADO_FALA_manifest.json"),
                           encoding="utf-8"))
    return saida, original, src, sondados


def test_manifesto_de_fonte_de_audio_carimba_midia_e_pula_a_sonda(
        tmp_path, monkeypatch):
    saida, original, src, sondados = _rodar_com_fonte(
        tmp_path, monkeypatch, "NARRACAO.wav")
    assert saida["midias"] == {src: "audio"}
    assert sondados == []                       # nada de sondar vídeo em .wav
    assert saida["resolucoes"][original] == [1920, 1080]
    assert saida["takes"], "a fala de uma fonte só-áudio tem que sair"


def test_manifesto_de_fonte_de_video_continua_sondando(tmp_path, monkeypatch):
    saida, original, src, sondados = _rodar_com_fonte(
        tmp_path, monkeypatch, "ENTREVISTA.mov")
    assert saida["midias"] == {src: "video"}
    assert sondados == [original]               # regressão: vídeo ainda sonda


def test_video_vertical_com_audio_entrega_canvas_upright_motion_e_audio(
        tmp_path, monkeypatch):
    """RED físico A13: displaymatrix -90 não pode virar take deitado e mudo."""
    monkeypatch.setattr(P, "_tem_audio", lambda _caminho: True, raising=False)

    def orientacoes(paths):
        assert len(paths) == 1
        return {paths[0]: {
            "codificada": [1920, 1080],
            "exibida": [1080, 1920],
            "rotacaoMetadado": -90,
            "rotacaoAplicar": 0,
            "proveniencia": "displaymatrix",
            "degradado": False,
        }}

    monkeypatch.setattr(P.D, "_orientacoes", orientacoes)
    saida, original, _src, _sondados = _rodar_com_fonte(
        tmp_path, monkeypatch, "P1054884_FALA_VERTICAL.mp4")

    assert saida["sequencia"]["w"] == 1080
    assert saida["sequencia"]["h"] == 1920
    assert saida["orientacoes"][original]["rotacaoMetadado"] == -90

    raiz = ET.parse(tmp_path / "DECUPADO_FALA.xml").getroot()
    formato = raiz.find("./sequence/media/video/format/samplecharacteristics")
    assert formato.findtext("width") == "1080"
    assert formato.findtext("height") == "1920"

    video = raiz.find("./sequence/media/video/track[4]/clipitem")
    assert video is not None
    parametros = {p.findtext("parameterid"): p.findtext("value")
                  for p in video.findall("./filter/effect/parameter")}
    # RED físico A16: o sinal do displaymatrix é a transformação do contêiner;
    # o parâmetro Motion do Premiere usa o sentido visual oposto no XMEML.
    assert parametros["rotation"] == "90"
    assert parametros["scale"] == "100"

    audio = raiz.find("./sequence/media/audio/track[4]/clipitem")
    assert audio is not None
    assert audio.findtext("./sourcetrack/mediatype") == "audio"
    assert audio.findtext("./sourcetrack/trackindex") == "1"


def test_manifesto_embute_pausas_e_vicios_do_take(tmp_path, monkeypatch):
    # helper certo e fio desligado passa nos unitarios: o take do manifesto e
    # quem prova que rodar() chama os dois.
    saida, _original, _src, _sondados = _rodar_com_fonte(
        tmp_path, monkeypatch, "NARRACAO.wav")
    take = saida["takes"][0]
    assert take["pausas"] == [{"start": 0.8, "end": 1.0, "dur": 0.2,
                               "classe": "respiro", "cortada": False}]
    assert [w["word"] for w in take["palavras"] if w.get("vicio")] == ["éé"]


# ---------------------------------------------------------------- thumbnail
# Achado da Rodada 1 de testes de usuário (17/ago): takes de fala apareciam
# na aba Takes sem NENHUMA prévia (blocos de cor lisa) porque o "caminho
# comum" de sprite (brain.visao.sprite via decupar_pipeline.py) só roda na
# decupagem de MOVIMENTO — a fala nunca gerava o campo "sprite" no manifesto.
# _sprite_do_take_fala() é o fallback: chama o mesmo brain.visao.sprite
# direto do arquivo de ORIGEM (nunca falha o take inteiro se o ffmpeg falhar).

def test_take_de_fonte_de_video_ganha_sprite_via_montar_tile(tmp_path, monkeypatch):
    chamadas = []

    def fake_montar_tile(src, in_s, dur_s, out_png, n=16, cols=4, cell_w=512):
        chamadas.append({"src": src, "in_s": in_s, "dur_s": dur_s,
                         "out_png": out_png, "n": n, "cols": cols})
        os.makedirs(os.path.dirname(out_png), exist_ok=True)
        with open(out_png, "wb") as fh:
            fh.write(b"jpg")
        return out_png

    monkeypatch.setattr(P, "montar_tile", fake_montar_tile)
    saida, original, src, _sondados = _rodar_com_fonte(
        tmp_path, monkeypatch, "ENTREVISTA.mov")

    assert len(chamadas) == 1, "vídeo tem que gerar exatamente 1 sprite por take"
    chamada = chamadas[0]
    assert chamada["src"] == original, "extrai do ARQUIVO DE ORIGEM, nunca do proxy"
    assert chamada["n"] == 12 and chamada["cols"] == 4, (
        "mesma forma 4x3=12 que o navegador de takes espera "
        "(background-size 400%/300%, takes.js:prepararFilmeSprite)"
    )
    take = saida["takes"][0]
    assert take["sprite"] is not None
    assert os.path.isfile(os.path.join(str(tmp_path), take["sprite"].replace("/", os.sep)))


def test_take_de_fonte_so_audio_nao_tenta_gerar_sprite(tmp_path, monkeypatch):
    chamadas = []
    monkeypatch.setattr(P, "montar_tile", lambda *a, **k: chamadas.append(a))
    saida, _original, _src, _sondados = _rodar_com_fonte(
        tmp_path, monkeypatch, "NARRACAO.wav")

    assert chamadas == [], "fonte só-áudio não tem frame nenhum pra extrair"
    assert saida["takes"][0]["sprite"] is None


def test_falha_do_ffmpeg_no_sprite_nao_derruba_o_take(tmp_path, monkeypatch):
    def sprite_quebrado(*a, **k):
        raise RuntimeError("ffmpeg sumiu")
    monkeypatch.setattr(P, "montar_tile", sprite_quebrado)

    saida, _original, _src, _sondados = _rodar_com_fonte(
        tmp_path, monkeypatch, "ENTREVISTA.mov")

    # sem sprite é o MESMO estado de antes desta correção -- nunca regressão,
    # o take (com transcrição, palavras, pausas) tem que sobreviver inteiro.
    take = saida["takes"][0]
    assert take["sprite"] is None
    assert take["texto"]
