# -*- coding: utf-8 -*-
"""ProRes por hardware no Mac: prova real, queda por arquivo e resumo aditivo."""
import json
import os

import pytest

from brain.proxies import gerar, receita


def _probe(w=1920, h=1080):
    return {
        "codec": "h264", "pixel_format": "yuv420p", "profile": "High",
        "largura": w, "altura": h, "field_order": "progressive",
        "fps": 29.97, "fps_medio": 29.97, "duracao": 10.0, "frames": 300,
        "audios": [{"canais": 2, "taxa": 48000}], "timecode": "01:00:00:00",
        "sar": "1:1", "dar": "16:9", "rotacao": 0,
        "color_range": "tv", "color_space": "bt709",
        "color_transfer": "bt709", "color_primaries": "bt709",
    }


@pytest.fixture(autouse=True)
def _cache_limpo():
    receita._cache_via.clear()
    yield
    receita._cache_via.clear()


def test_sem_prova_continua_prores_ks(monkeypatch):
    monkeypatch.setenv("DECUPAR_PRORES_HW", "off")
    monkeypatch.setattr(receita, "_eh_macos", lambda: True, raising=False)

    def nao_provar(*_args, **_kwargs):
        pytest.fail("a flag off deve impedir a prova")

    monkeypatch.setattr(receita, "_provar", nao_provar)
    via = receita.detectar_via(probe=_probe(), codec="prores")
    cmd = receita.montar_comando("in.mov", "out.mov", _probe(),
                                 "metade", via, codec="prores")

    assert via == "cpu"
    assert "prores_ks" in cmd
    assert "prores_videotoolbox" not in cmd


def test_prova_positiva_usa_prores_videotoolbox(tmp_path, monkeypatch):
    origem = tmp_path / "P1.MOV"
    origem.write_bytes(b"take")
    chamadas = []
    monkeypatch.setenv("DECUPAR_PRORES_HW", "auto")
    monkeypatch.setattr(receita, "_eh_macos", lambda: True, raising=False)

    def provar(via, amostra, pasta, executar, probe=None, limite_s=None,
               codec="h264"):
        chamadas.append((via, amostra, probe, limite_s, codec))
        return True

    monkeypatch.setattr(receita, "_provar", provar)
    via = receita.detectar_via(
        str(origem), _probe(), executar=lambda *_a, **_k: None, codec="prores")
    cmd = receita.montar_comando(
        str(origem), "out.mov", _probe(), "metade", via, codec="prores")

    assert via == "prores_videotoolbox"
    assert chamadas == [
        ("prores_videotoolbox", str(origem), _probe(), 0.4, "prores")]
    assert cmd[cmd.index("-c:v") + 1] == "prores_videotoolbox"
    assert cmd[cmd.index("-pix_fmt") + 1] == "yuv422p10le"
    assert cmd[cmd.index("-fps_mode") + 1] == "passthrough"
    assert cmd[cmd.index("-c:a") + 1] == "pcm_s16le"


def test_prova_negativa_cai_pro_prores_ks(tmp_path, monkeypatch):
    origem = tmp_path / "P1.MOV"
    origem.write_bytes(b"take")
    candidatos = []
    monkeypatch.setenv("DECUPAR_PRORES_HW", "auto")
    monkeypatch.setattr(receita, "_eh_macos", lambda: True, raising=False)

    def reprovar(via, *_args, **kwargs):
        candidatos.append((via, kwargs.get("codec")))
        return False

    monkeypatch.setattr(receita, "_provar", reprovar)
    via = receita.detectar_via(
        str(origem), _probe(), executar=lambda *_a, **_k: None, codec="prores")
    cmd = receita.montar_comando(
        str(origem), "out.mov", _probe(), "metade", via, codec="prores")

    assert candidatos == [("prores_videotoolbox", "prores")]
    assert via == "cpu"
    assert "prores_ks" in cmd


def test_conferir_aprova_o_proxy_prores(tmp_path):
    origem = tmp_path / "P1.MOV"
    origem.write_bytes(b"take")
    comandos = []

    class Resultado:
        returncode = 0
        stderr = ""

    def executar(cmd, timeout=None):
        comandos.append(cmd)
        with open(cmd[-1], "wb") as arquivo:
            arquivo.write(b"proxy-prores")
        return Resultado()

    r = gerar.gerar_um(
        str(origem), _probe(), "metade", "prores_videotoolbox",
        executar=executar, sondar=lambda _c: _probe(960, 540), codec="prores")

    assert r["status"] == "ok"
    assert r["via"] == "prores_videotoolbox"
    assert comandos[0][comandos[0].index("-c:v") + 1] == "prores_videotoolbox"
    assert os.path.exists(r["proxy"])


def test_resumo_informa_o_tamanho_gerado(tmp_path, monkeypatch, capsys):
    origem = tmp_path / "P1.MOV"
    origem.write_bytes(b"take")
    proxy = tmp_path / "Proxies" / "P1_Proxy.mov"
    proxy.parent.mkdir()
    proxy.write_bytes(b"p" * (2 * 1024 * 1024))
    lista = tmp_path / "lista.txt"
    lista.write_text(str(origem) + "\n", encoding="utf-8")

    monkeypatch.setattr(gerar.manifesto, "classificar", lambda _c: ("ok", _probe()))
    monkeypatch.setattr(
        gerar.receita, "detectar_via", lambda *_a, **_k: "prores_videotoolbox")
    monkeypatch.setattr(gerar, "gerar_um", lambda *_a, **_k: {
        "status": "ok", "proxy": str(proxy), "via": "cpu", "motivos": [],
        "caiu_para_cpu": "motor ProRes recusou este arquivo",
    })

    assert gerar.main(["--lista", str(lista), "--codec", "prores"]) == 0
    out = capsys.readouterr().out
    resumo = json.loads([
        linha for linha in out.splitlines() if linha.startswith("RESUMO ")
    ][-1][len("RESUMO "):])

    assert resumo["mb_gerados"] == 2.0
    assert resumo["total"] == 1 and resumo["ok"] == 1
    assert "AVISO " in out


def test_windows_nao_tenta_videotoolbox(tmp_path, monkeypatch):
    origem = tmp_path / "P1.MOV"
    origem.write_bytes(b"take")
    chamadas = []
    monkeypatch.setenv("DECUPAR_PRORES_HW", "auto")
    monkeypatch.setattr(receita, "_eh_macos", lambda: False, raising=False)

    def provar(*args, **kwargs):
        chamadas.append((args, kwargs))
        return True

    monkeypatch.setattr(receita, "_provar", provar)
    via = receita.detectar_via(
        str(origem), _probe(), executar=lambda *_a, **_k: None, codec="prores")

    assert via == "cpu"
    assert chamadas == []


def test_falha_de_execucao_cai_por_arquivo_para_prores_ks(tmp_path):
    origem = tmp_path / "P1.MOV"
    origem.write_bytes(b"take")
    encoders = []

    class Resultado:
        def __init__(self, returncode, stderr=""):
            self.returncode = returncode
            self.stderr = stderr

    def executar(cmd, timeout=None):
        encoder = cmd[cmd.index("-c:v") + 1]
        encoders.append(encoder)
        if encoder == "prores_videotoolbox":
            return Resultado(1, "o motor recusou este formato")
        with open(cmd[-1], "wb") as arquivo:
            arquivo.write(b"proxy-prores-software")
        return Resultado(0)

    r = gerar.gerar_um(
        str(origem), _probe(), "metade", "prores_videotoolbox",
        executar=executar, sondar=lambda _c: _probe(960, 540), codec="prores")

    assert encoders == ["prores_videotoolbox", "prores_ks"]
    assert r["status"] == "ok"
    assert r["via"] == "cpu"
    assert "motor recusou" in r["caiu_para_cpu"]
