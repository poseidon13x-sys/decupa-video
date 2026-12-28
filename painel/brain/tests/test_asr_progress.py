# -*- coding: utf-8 -*-
"""F2.2 — o que a transcrição diz enquanto trabalha (protocolo do painel/corrente).

Batimento `PROGRESS` a cada 15 s na nuvem (aqui 0,1 s) para o vigia de silêncio
da corrente não achar que travou; `PROGRESS k/N transcrito <nome> (ElevenLabs ·
N s)` por arquivo; `FONTE {id, nome, elo:"fala", estado, fonte_asr}`; no máximo
3 envios ao mesmo tempo; o WhisperX diz o nome do arquivo."""
import json
import re

import pytest

from brain.narrativa import asr as ASR
from brain.narrativa import asr_eleven as ELEVEN
from brain.tests.asr_fakes import (EmitirMemoria, RegistrarMemoria, WhisperXFalso,
                                   transcrever_lento, wav)


@pytest.fixture(autouse=True)
def _sem_apagar(monkeypatch):
    monkeypatch.setattr(ELEVEN, "apagar", lambda *a, **k: True)


def _lote(tmp_path, n):
    aud, trd = tmp_path / "audio", tmp_path / "transcripts"
    aud.mkdir()
    trd.mkdir()
    fontes = []
    for i in range(n):
        fid = "C%04d" % (i + 1)
        wav(aud / ("%s.wav" % fid), valor=i + 1)
        fontes.append({"id": fid, "src": fid, "original": "G:/evento/%s.MP4" % fid})
    return fontes, str(aud), str(trd)


def test_batimento_e_progresso_por_arquivo_na_nuvem(tmp_path, monkeypatch):
    fontes, aud, trd = _lote(tmp_path, 2)
    lento, _contador = transcrever_lento(0.45)
    monkeypatch.setattr(ELEVEN, "transcrever_arquivo", lento)
    emitir = EmitirMemoria()
    ASR.transcrever_lote(fontes, aud, trd, modo="eleven", chave_eleven="k", paralelo=2,
                         cache_dir=str(tmp_path / "cache"), emitir=emitir,
                         registrar=RegistrarMemoria(), heartbeat_s=0.1)
    batimentos = [l for l in emitir.com("PROGRESS ") if "em andamento" in l]
    assert batimentos, emitir.linhas
    assert re.match(r"^PROGRESS 0/2 transcrevendo na nuvem \(ElevenLabs\) · 2 em andamento"
                    r" · \d+ s$", batimentos[0]), batimentos[0]
    feitos = [l for l in emitir.com("PROGRESS ") if " transcrito " in l]
    assert len(feitos) == 2
    assert re.match(r"^PROGRESS [12]/2 transcrito C000[12]\.MP4 \(ElevenLabs · \d+ s\)$",
                    feitos[0]), feitos[0]
    assert feitos[-1].startswith("PROGRESS 2/2 ")


def test_linha_fonte_tem_o_contrato_da_corrente(tmp_path, monkeypatch):
    fontes, aud, trd = _lote(tmp_path, 1)
    lento, _c = transcrever_lento(0.0)
    monkeypatch.setattr(ELEVEN, "transcrever_arquivo", lento)
    emitir = EmitirMemoria()
    ASR.transcrever_lote(fontes, aud, trd, modo="eleven", chave_eleven="k",
                         cache_dir=str(tmp_path / "cache"), emitir=emitir,
                         registrar=RegistrarMemoria())
    linhas = emitir.com("FONTE ")
    assert len(linhas) == 1
    assert json.loads(linhas[0][len("FONTE "):]) == {
        "id": "C0001", "nome": "C0001.MP4", "elo": "fala", "estado": "transcrito",
        "fonte_asr": "eleven"}


def test_no_maximo_tres_envios_ao_mesmo_tempo(tmp_path, monkeypatch):
    fontes, aud, trd = _lote(tmp_path, 7)
    lento, contador = transcrever_lento(0.15)
    monkeypatch.setattr(ELEVEN, "transcrever_arquivo", lento)
    rel = ASR.transcrever_lote(fontes, aud, trd, modo="eleven", chave_eleven="k",
                               cache_dir=str(tmp_path / "cache"), emitir=EmitirMemoria(),
                               registrar=RegistrarMemoria())
    assert contador["pico"] == 3
    assert rel["contagem"]["eleven"] == 7


def test_whisperx_diz_o_nome_do_arquivo_e_o_aparelho(tmp_path):
    fontes, aud, trd = _lote(tmp_path, 2)
    emitir = EmitirMemoria()
    ASR.transcrever_lote(fontes, aud, trd, modo="whisperx", emitir=emitir,
                         cache_dir=str(tmp_path / "cache"), whisperx_mod=WhisperXFalso(),
                         torch_mod=None)
    progresso = emitir.com("PROGRESS ")
    assert "PROGRESS 0/2 transcrevendo C0001.MP4 (WhisperX · CPU)" in progresso
    assert "PROGRESS 0/2 transcrevendo C0002.MP4 (WhisperX · CPU)" in progresso
    assert any(re.match(r"^PROGRESS 2/2 transcrito C0002\.MP4 \(WhisperX · \d+ s\)$", l)
               for l in progresso), progresso
    assert [f["estado"] for f in emitir.fontes()] == ["transcrito", "transcrito"]
