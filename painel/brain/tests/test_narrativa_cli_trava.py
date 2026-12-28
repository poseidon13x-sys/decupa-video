# -*- coding: utf-8 -*-
"""narrativa_cli — gravação: a MESMA trava do livro/painel (`acervos.com_trava`,
`.lock` com O_EXCL) sobre o próprio arquivo, escrita atômica com `.bak`, `--saida`
só no fim, o plano.json (do painel) nunca é reescrito e o livro nunca é decidido
pela CLI. Lote sintético (manifesto_lote_v2)."""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import threading
import time
import urllib.request
from pathlib import Path

import pytest

from brain import acervos
from brain.falas import livro as LIVRO

FIX = Path(__file__).parent / "fixtures" / "falas" / "narrativa"
_spec = importlib.util.spec_from_file_location("narrativa_fix_gerar_t", FIX / "_gerar.py")
G = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(G)


@pytest.fixture(autouse=True)
def sem_rede(monkeypatch):
    def abrir(*a, **k):
        raise AssertionError("chamada de rede inesperada")
    monkeypatch.setattr(urllib.request, "urlopen", abrir)


def _novo(tmp_path):
    pasta = tmp_path / "proj"
    pasta.mkdir()
    G.montar_pasta(str(pasta))
    pasta_n = pasta / "falas" / "narrativas" / "t1"
    pasta_n.mkdir(parents=True)
    G.gravar_plano(str(pasta_n / "plano.json"), dict(G.plano_inicial(), id="t1", alvo_s=10.0))
    return str(pasta), str(pasta_n / "plano.json")


def _base(pasta, plano):
    return ["--pasta", pasta, "--plano", plano, "--seco"]


def _sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def test_grava_pela_trava_do_proprio_arquivo(tmp_path, monkeypatch):
    pasta, plano = _novo(tmp_path)
    chamadas = []
    original = acervos.com_trava

    def espiao(caminho, fn):
        chamadas.append(os.path.basename(caminho))
        return original(caminho, fn)

    monkeypatch.setattr(acervos, "com_trava", espiao)
    G.rodar("analisar", *_base(pasta, plano))
    G.rodar("perguntar", *_base(pasta, plano))
    G.rodar("montar", *_base(pasta, plano))
    for nome in ("analise.json", "perguntas-r1.json", "proposta-1.json"):
        assert nome in chamadas


def test_espera_a_trava_de_outro_processo(tmp_path):
    pasta, plano = _novo(tmp_path)
    alvo = os.path.join(os.path.dirname(plano), "proposta-1.json")
    lock = alvo + ".lock"
    fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_RDWR)      # «outro processo» segura
    soltou = []

    def soltar():
        time.sleep(0.6)
        os.close(fd)
        os.remove(lock)
        soltou.append(time.time())

    t = threading.Thread(target=soltar)
    t.start()
    inicio = time.time()
    r = G.rodar("montar", *_base(pasta, plano))
    t.join()
    assert r["ok"] and r["saida"] == os.path.abspath(alvo)
    assert os.path.exists(alvo) and not os.path.exists(lock)
    # a gravação só aconteceu depois que o outro soltou
    assert os.path.getmtime(alvo) >= soltou[0] - 0.05 and time.time() - inicio >= 0.5


def test_atomico_com_bak_e_sem_tmp(tmp_path):
    pasta, plano = _novo(tmp_path)
    r1 = G.rodar("montar", *(_base(pasta, plano) + ["--versao", "1"]))
    antes = Path(r1["saida"]).read_bytes()
    G.rodar("montar", *(_base(pasta, plano) + ["--versao", "1", "--seed", "3"]))
    pasta_n = os.path.dirname(plano)
    assert Path(r1["saida"] + ".bak").read_bytes() == antes
    assert not [n for n in os.listdir(pasta_n) if ".tmp" in n or n.endswith(".lock")]
    json.loads(Path(r1["saida"]).read_text(encoding="utf-8"))


def test_saida_so_no_fim(tmp_path):
    pasta, plano = _novo(tmp_path)
    fora = tmp_path / "outra" / "minha.json"
    r = G.rodar("montar", *(_base(pasta, plano) + ["--saida", str(fora)]))
    assert r["ok"] and r["saida"] == str(fora.resolve()) and fora.exists()
    assert not os.path.exists(os.path.join(os.path.dirname(plano), "proposta-1.json"))
    # com falha no meio (cancelado), o --saida não nasce
    open(os.path.join(os.path.dirname(plano), "cancelar"), "w").close()
    fora2 = tmp_path / "outra" / "nunca.json"
    r = G.rodar("montar", *(_base(pasta, plano) + ["--saida", str(fora2)]))
    assert r["estado"] == "cancelado" and r["saida"] == "" and not fora2.exists()


def test_plano_do_painel_nunca_e_reescrito(tmp_path):
    pasta, plano = _novo(tmp_path)
    antes = _sha(plano)
    for sub in ("analisar", "perguntar", "montar", "estimar", "listar"):
        G.rodar(sub, *_base(pasta, plano))
    G.rodar("montar", *(_base(pasta, plano) + ["--pedido", "tira o Bruno"]))
    assert _sha(plano) == antes
    assert not os.path.exists(plano + ".bak")


def test_cli_nunca_decide_fala_no_livro(tmp_path, monkeypatch):
    pasta, plano = _novo(tmp_path)
    decisoes_antes = json.dumps(LIVRO.ler(pasta)["decisoes"], sort_keys=True)

    def proibido(*a, **k):
        raise AssertionError("a CLI da narrativa não pode decidir fala")

    monkeypatch.setattr(LIVRO, "decidir", proibido)
    monkeypatch.setattr(LIVRO, "decidir_lote", proibido)
    monkeypatch.setattr(LIVRO, "reordenar", proibido)
    for sub in ("analisar", "perguntar", "montar"):
        r = G.rodar(sub, *_base(pasta, plano))
        assert r["ok"], r
    G.rodar("montar", *(_base(pasta, plano) + ["--pedido", "tira o Bruno"]))
    assert json.dumps(LIVRO.ler(pasta)["decisoes"], sort_keys=True) == decisoes_antes
    assert not any(t["escolhido"] for t in LIVRO.trechos(pasta))
