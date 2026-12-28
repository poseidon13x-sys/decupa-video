# -*- coding: utf-8 -*-
"""Extração de creation_time (hora de gravação) do ORIGINAL — sem ffprobe real."""
from __future__ import annotations

import datetime
import types

from brain.diretor_criativo import tempo_gravacao as T


def _epoch(y, mo, d, h, mi, s):
    return datetime.datetime(y, mo, d, h, mi, s,
                             tzinfo=datetime.timezone.utc).timestamp()


class _FakeRun:
    """ffprobe fake: responde `creation_time` só no format_tags; conta chamadas."""

    def __init__(self, mapa):
        self.mapa = mapa            # path -> iso string (ou None)
        self.chamadas = []

    def __call__(self, args, **kw):
        path = args[-1]
        entrada = args[args.index("-show_entries") + 1]
        self.chamadas.append((path, entrada))
        iso = self.mapa.get(path)
        out = iso + "\n" if (iso and entrada.startswith("format_tags")) else ""
        return types.SimpleNamespace(stdout=out)


def test_iso_para_epoch():
    assert abs(T._iso_para_epoch("2026-07-10T08:22:16.000000Z")
               - _epoch(2026, 7, 10, 8, 22, 16)) < 1e-6
    # sem microssegundos e sem Z também
    assert T._iso_para_epoch("2026-07-10T09:07:12Z") is not None
    assert T._iso_para_epoch("") is None
    assert T._iso_para_epoch("nao é data") is None
    # crescente = ordem do evento
    assert (T._iso_para_epoch("2026-07-10T08:22:16Z")
            < T._iso_para_epoch("2026-07-10T09:07:12Z"))


def test_ler_e_epoch_do_original():
    run = _FakeRun({"F:/1/P1054194.MOV": "2026-07-10T08:22:16.000000Z"})
    assert T.ler_creation_time("F:/1/P1054194.MOV", _run=run) == "2026-07-10T08:22:16.000000Z"
    assert abs(T.epoch_de("F:/1/P1054194.MOV", _run=run)
               - _epoch(2026, 7, 10, 8, 22, 16)) < 1e-6
    # arquivo sem tag -> None (não levanta)
    assert T.epoch_de("F:/1/sem_tag.MOV", _run=run) is None


def test_enriquecer_takes_carimba_do_original_e_cacheia():
    # 3 takes, 2 arquivos: P194 (dois takes) e P200 (um)
    run = _FakeRun({
        "F:/1/P1054194.MOV": "2026-07-10T08:22:16Z",
        "F:/1/P1054200.MOV": "2026-07-10T08:34:02Z",
    })
    takes = [
        {"src": "a", "in": 0, "out": 2},
        {"src": "a", "in": 5, "out": 7},
        {"src": "b", "in": 0, "out": 3},
    ]
    originais = {"a": "F:/1/P1054194.MOV", "b": "F:/1/P1054200.MOV"}
    resumo = T.enriquecer_takes(takes, originais, _run=run)
    assert resumo["com_hora"] == 3
    assert resumo["sem_hora"] == 0
    # campo canônico que os leitores do motor consomem + origem carimbada
    assert takes[0]["ts_origem"] == "media_created"
    assert takes[0]["timestamp_gravacao"] == takes[1]["timestamp_gravacao"]   # mesmo arquivo
    assert takes[2]["timestamp_gravacao"] > takes[0]["timestamp_gravacao"]    # ordem do evento
    # cache: um probe por arquivo único (não por take)
    arquivos = {c[0] for c in run.chamadas}
    assert arquivos == {"F:/1/P1054194.MOV", "F:/1/P1054200.MOV"}


def test_enriquecer_nunca_le_do_proxy():
    # se `originais` apontar pro proxy, NÃO probamos (hora do transcode = errada)
    run = _FakeRun({"F:/1/Proxies/P1054194_Proxy.mov": "2026-07-12T04:28:21Z"})
    takes = [{"src": "a", "in": 0, "out": 2}]
    resumo = T.enriquecer_takes(takes, {"a": "F:/1/Proxies/P1054194_Proxy.mov"}, _run=run)
    assert "timestamp_gravacao" not in takes[0]
    assert resumo["proxies_evitados"] == 1
    assert run.chamadas == []          # nem chamou o ffprobe no proxy


def test_enriquecer_nao_sobrescreve_o_que_ja_existe():
    run = _FakeRun({"F:/1/P.MOV": "2026-07-10T08:22:16Z"})
    takes = [{"src": "a", "in": 0, "out": 2, "timestamp_gravacao": 123.0}]
    T.enriquecer_takes(takes, {"a": "F:/1/P.MOV"}, _run=run)
    assert takes[0]["timestamp_gravacao"] == 123.0
    assert run.chamadas == []
