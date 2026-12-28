# -*- coding: utf-8 -*-
"""Preparação automática — ingestão (listar, copiar verificado, manifesto)."""
import json
import os
import subprocess

import pytest

from brain.ingest import copiar, listar, manifesto


# ------------------------------------------------------------------ listar
def test_listar_origem_filtra_nao_video_mas_preserva_lote_nomeado_proxy(tmp_path):
    (tmp_path / "DCIM").mkdir()
    (tmp_path / "DCIM" / "P1054502.MOV").write_bytes(b"b")
    (tmp_path / "DCIM" / "P1054501.MP4").write_bytes(b"a")
    (tmp_path / "DCIM" / "foto.jpg").write_bytes(b"x")
    (tmp_path / "DCIM" / "P1054501_Proxy.mov").write_bytes(b"p")
    (tmp_path / "DCIM" / "P1054501_Proxy_1.mov").write_bytes(b"p")
    (tmp_path / "Proxies").mkdir()
    (tmp_path / "Proxies" / "escondido.mov").write_bytes(b"p")
    achados = listar.listar_origem(str(tmp_path))
    nomes = [a["nome"] for a in achados]
    # Antes da 9C este teste exigia descartar *_Proxy e protegia o defeito real:
    # cartao-B, composto só por esses MP4, virava uma pasta vazia.
    assert nomes == [
        "P1054501.MP4", "P1054501_Proxy.mov",
        "P1054501_Proxy_1.mov", "P1054502.MOV",
    ]
    assert achados[0]["bytes"] == 1
    assert "T" in achados[0]["mtime"]  # ISO-8601


def test_listar_marca_raw_de_cinema_como_contingencia():
    assert listar.so_contingencia("A001_C001.braw") is True
    assert listar.so_contingencia("take.R3D") is True
    assert listar.so_contingencia("normal.mov") is False


# ------------------------------------------------------------------ copiar
def test_copiar_verificado_copia_e_confere(tmp_path):
    origem = tmp_path / "src" / "a.mov"
    origem.parent.mkdir()
    origem.write_bytes(b"conteudo real do take" * 1000)
    destino = tmp_path / "dst" / "a.mov"
    r = copiar.copiar_verificado(str(origem), str(destino))
    assert r["status"] == "ok"
    assert destino.read_bytes() == origem.read_bytes()
    assert not os.path.exists(str(destino) + ".part")


def test_copiar_verificado_informa_bytes_da_copia_e_da_releitura(tmp_path):
    origem = tmp_path / "src" / "a.mov"
    origem.parent.mkdir()
    origem.write_bytes(b"conteudo real do take" * 1000)
    destino = tmp_path / "dst" / "a.mov"
    eventos = []

    def progresso(feitos, total):
        eventos.append(("copiando", feitos, total))

    def verificacao(feitos, total):
        eventos.append(("verificando", feitos, total))

    progresso.verificacao = verificacao
    r = copiar.copiar_verificado(str(origem), str(destino), progresso)

    assert r["status"] == "ok"
    assert ("copiando", origem.stat().st_size, origem.stat().st_size) in eventos
    assert ("verificando", 0, origem.stat().st_size) in eventos
    assert eventos[-1] == ("verificando", origem.stat().st_size, origem.stat().st_size)


def test_copiar_retomada_nao_recopia_identico(tmp_path):
    origem = tmp_path / "a.mov"
    origem.write_bytes(b"x" * 100)
    destino = tmp_path / "d" / "a.mov"
    assert copiar.copiar_verificado(str(origem), str(destino))["status"] == "ok"
    assert copiar.copiar_verificado(str(origem), str(destino))["status"] == "ja_existia"


def test_copiar_destino_diferente_vira_conflito_e_preserva(tmp_path):
    """Este teste JÁ afirmou o contrário — que um destino de tamanho diferente
    era sobrescrito. Com material de evento isso é perda de trabalho: o arquivo
    que está lá pode ser o take de outro cartão, não um resto corrompido. Agora
    o que existe fica, e o novo entra com nome livre."""
    origem = tmp_path / "a.mov"
    origem.write_bytes(b"x" * 100)
    destino = tmp_path / "d" / "a.mov"
    destino.parent.mkdir()
    destino.write_bytes(b"y" * 99)  # conteúdo e tamanho diferentes
    r = copiar.copiar_verificado(str(origem), str(destino))
    assert r["status"] == "conflito"
    assert destino.read_bytes() == b"y" * 99          # intacto
    assert open(r["destino"], "rb").read() == origem.read_bytes()


def test_copiar_origem_inacessivel_e_falha_honesta(tmp_path):
    r = copiar.copiar_verificado(str(tmp_path / "nao-existe.mov"), str(tmp_path / "d.mov"))
    assert r["status"] == "falha"
    assert "origem" in r["motivo"]


def test_copiar_nunca_modifica_origem(tmp_path):
    origem = tmp_path / "a.mov"
    origem.write_bytes(b"imutavel")
    antes = origem.stat().st_mtime_ns
    copiar.copiar_verificado(str(origem), str(tmp_path / "d" / "a.mov"))
    assert origem.stat().st_mtime_ns == antes
    assert origem.read_bytes() == b"imutavel"


# ------------------------------------------------------------------ manifesto
def _probe_ffprobe_ok(fps="30000/1001", dur="12.5", canais=2):
    return json.dumps({
        "format": {"duration": dur, "size": "1000", "tags": {"timecode": "01:02:03:04"}},
        "streams": [
            {"codec_type": "video", "r_frame_rate": fps, "avg_frame_rate": fps,
             "width": 3840, "height": 2160, "codec_name": "hevc", "nb_frames": "375"},
            {"codec_type": "audio", "channels": canais, "sample_rate": "48000"},
        ]})


class _Ret:
    def __init__(self, rc, out=""):
        self.returncode = rc
        self.stdout = out
        self.stderr = ""


def test_sondar_extrai_campos_do_ffprobe():
    def fake(cmd, timeout):
        return _Ret(0, _probe_ffprobe_ok())
    p = manifesto.sondar("x.mov", executar=fake)
    assert abs(p["fps"] - 29.97) < 0.01
    assert p["duracao"] == 12.5
    assert p["audios"] == [{"canais": 2, "taxa": 48000}]
    assert p["timecode"] == "01:02:03:04"
    assert p["frames"] == 375


def test_classificar_escala_ate_decode_teste(monkeypatch):
    chamadas = []

    def fake(cmd, timeout):
        chamadas.append(cmd[0])
        nome = os.path.splitext(os.path.basename(cmd[0]))[0].casefold()
        if nome == "ffprobe":
            return _Ret(1)          # ffprobe falha 2x
        return _Ret(0)              # decode-teste passa
    situacao, probe = manifesto.classificar("x.mov", executar=fake)
    assert situacao == "ok"         # legível, sem metadados
    assert probe is None
    nomes = [os.path.splitext(os.path.basename(c))[0].casefold() for c in chamadas]
    assert nomes.count("ffprobe") == 2
    assert nomes.count("ffmpeg") == 1


def test_classificar_ilegivel_so_quando_tudo_falha():
    def fake(cmd, timeout):
        return _Ret(1)
    situacao, probe = manifesto.classificar("x.mov", executar=fake)
    assert situacao == "ilegivel"


def test_trava_de_sanidade_20_por_cento():
    assert manifesto.checar_sanidade(10, 2) == ""          # 20% exato passa
    assert "ambiente" in manifesto.checar_sanidade(10, 3)  # 30% para
    assert manifesto.checar_sanidade(2, 2) == ""           # lote pequeno não trava


def test_manifest_pasta_no_schema_v2(tmp_path):
    orig = tmp_path / "P1054501.MOV"
    orig.write_bytes(b"v")
    probe = {"fps": 29.97, "duracao": 10.0, "bytes": 123}
    man = manifesto.gerar_manifest_pasta(
        [{"caminho": str(orig), "probe": probe}], str(tmp_path))
    assert man["versao"] == 2
    assert man["sequencia"] is None
    c = man["clipes"][0]
    assert c["nome"] == "P1054501.MOV"
    assert c["in_origem"] == 0.0 and c["out_origem"] == 10.0
    assert c["proxy"] is None          # sem proxy no disco
    assert c["original_seguro"] is True


def test_manifest_pasta_acha_proxy_existente(tmp_path):
    orig = tmp_path / "P1054501.MOV"
    orig.write_bytes(b"v")
    (tmp_path / "Proxies").mkdir()
    (tmp_path / "Proxies" / "P1054501_Proxy.mov").write_bytes(b"p")
    man = manifesto.gerar_manifest_pasta(
        [{"caminho": str(orig), "probe": {}}], str(tmp_path))
    assert man["clipes"][0]["proxy"].endswith("Proxies/P1054501_Proxy.mov")
