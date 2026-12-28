# -*- coding: utf-8 -*-
"""Pool da fila de proxies: concorrência só depois da triagem e contrato CLI."""
import json
import os
import threading
import time

import pytest

from brain.ingest import listar
from brain.proxies import concorrencia, gerar


def _probe(**extras):
    base = {
        "largura": 1920,
        "altura": 1080,
        "fps": 29.97,
        "duracao": 10.0,
        "codec": "h264",
        "pixel_format": "yuv420p",
        "field_order": "progressive",
    }
    base.update(extras)
    return base


def _lista(tmp_path, nomes):
    caminhos = []
    for nome in nomes:
        caminho = tmp_path / nome
        caminho.write_bytes(b"original")
        caminhos.append(caminho)
    arquivo = tmp_path / "lista.txt"
    arquivo.write_text("\n".join(map(str, caminhos)), encoding="utf-8")
    return arquivo, caminhos


def _resumo(texto):
    linha = [ln for ln in texto.splitlines() if ln.startswith("RESUMO ")][-1]
    return json.loads(linha[len("RESUMO "):])


def _armar_pool(monkeypatch, n=3):
    monkeypatch.setenv("DECUPAR_PROXY_CONC", str(n))
    monkeypatch.setattr(
        concorrencia, "resolver_n", lambda trabalhos, *_a, **_k: min(n, len(trabalhos)))
    monkeypatch.setattr(
        gerar.manifesto, "classificar", lambda _c: ("ok", _probe()))
    monkeypatch.setattr(
        gerar.receita, "detectar_via", lambda *_a, **_k: "cuda")


def test_progresso_monotonico_com_conclusao_fora_de_ordem(
        tmp_path, monkeypatch, capsys):
    lista, _ = _lista(tmp_path, ["A.MOV", "B.MOV", "C.MOV"])
    _armar_pool(monkeypatch, 3)
    monkeypatch.setattr(gerar, "preparar_um", lambda *_a, **_k: None)
    atrasos = {"A.MOV": 0.06, "B.MOV": 0.01, "C.MOV": 0.03}

    def gerar_fake(caminho, _probe, _escala, _via, _codec,
                   adiar_falha_memoria=False):
        time.sleep(atrasos[os.path.basename(caminho)])
        return {"status": "ok", "proxy": None, "via": "cuda", "motivos": []}

    monkeypatch.setattr(gerar, "_gerar_preparado", gerar_fake)

    assert gerar.main(["--lista", str(lista)]) == 0
    progresso = [
        linha for linha in capsys.readouterr().out.splitlines()
        if linha.startswith("PROGRESS ")
    ]

    assert progresso == [
        "PROGRESS 1/3 B.MOV",
        "PROGRESS 2/3 C.MOV",
        "PROGRESS 3/3 A.MOV",
    ]


def test_resumo_identico_ao_serial(tmp_path, monkeypatch, capsys):
    lista, caminhos = _lista(tmp_path, ["A.MOV", "B.MOV", "C.MOV", "D.MOV"])
    proxies = {}
    for indice, caminho in enumerate(caminhos, 1):
        proxy = tmp_path / ("proxy-%d.mov" % indice)
        proxy.write_bytes(b"p" * (indice * 1024))
        proxies[str(caminho)] = str(proxy)
    respostas = {
        str(caminhos[0]): {"status": "ok", "proxy": proxies[str(caminhos[0])],
                           "via": "cuda", "motivos": []},
        str(caminhos[1]): {"status": "ja_existia", "proxy": proxies[str(caminhos[1])],
                           "via": "cpu", "motivos": [], "avisos": ["cor diferente"]},
        str(caminhos[2]): {"status": "contingencia", "proxy": None,
                           "via": "cpu", "motivos": ["VFR"]},
        str(caminhos[3]): {"status": "falha", "proxy": None,
                           "via": "cpu", "motivos": ["arquivo podre"]},
    }
    monkeypatch.setattr(
        gerar.manifesto, "classificar", lambda _c: ("ok", _probe()))
    monkeypatch.setattr(
        gerar.receita, "detectar_via", lambda *_a, **_k: "cuda")
    monkeypatch.setattr(
        gerar, "gerar_um", lambda caminho, *_a, **_k: respostas[caminho])

    monkeypatch.setenv("DECUPAR_PROXY_CONC", "1")
    assert gerar.main(["--lista", str(lista)]) == 0
    serial = _resumo(capsys.readouterr().out)

    monkeypatch.setenv("DECUPAR_PROXY_CONC", "3")
    monkeypatch.setattr(
        concorrencia, "resolver_n", lambda trabalhos, *_a, **_k: min(3, len(trabalhos)))
    monkeypatch.setattr(
        gerar, "preparar_um",
        lambda caminho, *_a, **_k: respostas[caminho]
        if respostas[caminho]["status"] in ("ja_existia", "contingencia") else None)
    monkeypatch.setattr(
        gerar, "_gerar_preparado",
        lambda caminho, *_a, **_k: respostas[caminho])

    assert gerar.main(["--lista", str(lista)]) == 0
    paralelo = _resumo(capsys.readouterr().out)

    assert paralelo == serial
    assert paralelo["mb_gerados"] == serial["mb_gerados"]


def test_um_arquivo_podre_nao_derruba_o_lote(
        tmp_path, monkeypatch, capsys):
    lista, _ = _lista(tmp_path, ["A.MOV", "PODRE.MOV", "C.MOV"])
    _armar_pool(monkeypatch, 3)
    monkeypatch.setattr(gerar, "preparar_um", lambda *_a, **_k: None)

    def gerar_fake(caminho, *_a, **_k):
        if caminho.endswith("PODRE.MOV"):
            raise RuntimeError("não abriu")
        return {"status": "ok", "proxy": None, "via": "cuda", "motivos": []}

    monkeypatch.setattr(gerar, "_gerar_preparado", gerar_fake)

    assert gerar.main(["--lista", str(lista)]) == 0
    resumo = _resumo(capsys.readouterr().out)
    assert resumo["ok"] == 2
    assert resumo["falhas"] == [
        {"arquivo": "PODRE.MOV", "motivos": ["não abriu"]},
    ]


def test_n_vem_da_prova_nao_do_cpu_count(monkeypatch):
    monkeypatch.setenv("DECUPAR_PROXY_CONC", "auto")
    monkeypatch.setattr(concorrencia.os, "cpu_count", lambda: 24)
    concorrencia.limpar_cache()
    chamadas = []

    def medir(n):
        chamadas.append(n)
        segundos = {1: 1.0, 2: 1.1, 3: 1.8}[n]
        return {"ok": True, "itens": n, "segundos": segundos,
                "falha_memoria": False}

    trabalhos = [
        {"caminho": "take-%d.mov" % i, "probe": _probe(), "via": "cuda"}
        for i in range(24)
    ]
    assert concorrencia.resolver_n(trabalhos, medir=medir) == 2
    assert chamadas == [1, 2, 3]
    assert 24 not in chamadas


def test_falha_de_memoria_reduz_n_e_refaz_o_arquivo(
        tmp_path, monkeypatch, capsys):
    lista, _ = _lista(tmp_path, ["A.MOV", "B.MOV", "C.MOV"])
    _armar_pool(monkeypatch, 3)
    monkeypatch.setattr(gerar, "preparar_um", lambda *_a, **_k: None)
    tentativas = {}

    def transcodificar_fake(caminho, _probe, _escala, via, *_a, **_k):
        chave = (os.path.basename(caminho), via)
        tentativas[chave] = tentativas.get(chave, 0) + 1
        if chave[0] == "B.MOV" and via == "cuda":
            return {"status": "falha", "proxy": None, "via": "cuda",
                    "motivos": ["CUDA error: out of memory"]}
        return {"status": "ok", "proxy": None, "via": via, "motivos": []}

    monkeypatch.setattr(gerar, "_transcodificar", transcodificar_fake)

    assert gerar.main(["--lista", str(lista)]) == 0
    out = capsys.readouterr().out
    resumo = _resumo(out)
    progresso = [ln for ln in out.splitlines() if ln.startswith("PROGRESS ")]
    assert tentativas[("B.MOV", "cuda")] >= 2
    assert tentativas[("B.MOV", "cpu")] == 1
    assert resumo["ok"] == 3 and resumo["falhas"] == []
    assert [ln.split()[1] for ln in progresso] == ["1/3", "2/3", "3/3"]
    assert "reduzi" in out and "refazer" in out


def test_cancelamento_mata_todos_os_ffmpegs(
        tmp_path, monkeypatch):
    lista, _ = _lista(tmp_path, ["A.MOV", "B.MOV"])
    _armar_pool(monkeypatch, 2)
    monkeypatch.setattr(gerar, "preparar_um", lambda *_a, **_k: None)
    barreira = threading.Barrier(2)

    class ProcessoFake:
        def __init__(self):
            self.pid = id(self)
            self.morto = False
            self.evento = threading.Event()

        def poll(self):
            return 0 if self.morto else None

        def kill(self):
            self.morto = True
            self.evento.set()

        def wait(self, timeout=None):
            return 0

    processos = []

    def gerar_fake(caminho, *_a, **_k):
        processo = ProcessoFake()
        processos.append(processo)
        gerar._registrar_ffmpeg(processo)
        barreira.wait(timeout=2)
        if caminho.endswith("A.MOV"):
            raise KeyboardInterrupt()
        processo.evento.wait(timeout=2)
        return {"status": "ok", "proxy": None, "via": "cuda", "motivos": []}

    monkeypatch.setattr(gerar, "_gerar_preparado", gerar_fake)

    with pytest.raises(KeyboardInterrupt):
        gerar.main(["--lista", str(lista)])

    assert len(processos) == 2
    assert all(processo.morto for processo in processos)
    assert gerar._ffmpegs_ativos() == []


def test_contingencia_vfr_e_cinema_continua_antes_do_pool(
        tmp_path, monkeypatch, capsys):
    lista, caminhos = _lista(tmp_path, ["CINEMA.R3D", "VFR.MP4", "NORMAL.MOV"])
    _armar_pool(monkeypatch, 3)
    monkeypatch.setattr(
        listar, "so_contingencia", lambda caminho: caminho.endswith("CINEMA.R3D"))
    monkeypatch.setattr(
        gerar._conf, "eh_vfr", lambda probe: bool(probe.get("vfr")))
    monkeypatch.setattr(
        gerar.manifesto, "classificar",
        lambda caminho: ("ok", _probe(vfr=caminho.endswith("VFR.MP4"))))
    chamados = []

    def gerar_fake(caminho, *_a, **_k):
        chamados.append(caminho)
        return {"status": "ok", "proxy": None, "via": "cuda", "motivos": []}

    monkeypatch.setattr(gerar, "_gerar_preparado", gerar_fake)

    assert gerar.main(["--lista", str(lista)]) == 0
    resumo = _resumo(capsys.readouterr().out)
    assert chamados == [str(caminhos[2])]
    assert resumo["contingencia"] == 2 and resumo["ok"] == 1


def test_adocao_de_proxy_existente_nao_entra_no_pool(
        tmp_path, monkeypatch, capsys):
    lista, caminhos = _lista(tmp_path, ["JA_TEM.MOV", "NOVO.MOV"])
    existente = tmp_path / "JA_TEM_Proxy.mov"
    existente.write_bytes(b"proxy")
    _armar_pool(monkeypatch, 2)
    monkeypatch.setattr(
        gerar, "candidatos_existentes",
        lambda caminho: [str(existente)] if caminho == str(caminhos[0]) else [])
    monkeypatch.setattr(gerar._conf, "eh_vfr", lambda _probe: False)
    monkeypatch.setattr(
        gerar._conf, "conferir",
        lambda _original, _proxy: {"veredito": "ok", "motivos": [], "avisos": []})
    monkeypatch.setattr(gerar.manifesto, "sondar", lambda _c: _probe())
    chamados = []

    def gerar_fake(caminho, *_a, **_k):
        chamados.append(caminho)
        return {"status": "ok", "proxy": None, "via": "cuda", "motivos": []}

    monkeypatch.setattr(gerar, "_gerar_preparado", gerar_fake)

    assert gerar.main(["--lista", str(lista)]) == 0
    resumo = _resumo(capsys.readouterr().out)
    assert chamados == [str(caminhos[1])]
    assert resumo["ja_existia"] == 1 and resumo["ok"] == 1
