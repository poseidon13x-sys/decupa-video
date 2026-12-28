# -*- coding: utf-8 -*-
"""F2.2 — cache da transcrição por sha256 do WAV (`asr.transcrever_lote`).

A 2ª rodada (outro lote, mesma pasta de cache) NÃO pode falar com a internet:
`urllib.request.urlopen` fica proibido e a transcrição sai do cache. Sem rede
real, sem GPU: Eleven = fixture gravada; WhisperX = dublê."""
import json
import os
import urllib.request

import pytest

from brain.narrativa import asr as ASR
from brain.narrativa import asr_eleven as ELEVEN
from brain.tests.asr_fakes import (AbrirEleven, EmitirMemoria, RegistrarMemoria,
                                   WhisperXFalso, wav)


@pytest.fixture(autouse=True)
def _sem_ffmpeg(monkeypatch):
    monkeypatch.setattr(ELEVEN, "_preparar_audio", lambda caminho, tmp: (caminho, "wav"))
    monkeypatch.setattr(ELEVEN, "_dormir", lambda s: None)


def _lote(tmp_path, nome, fontes=("A",)):
    aud = tmp_path / nome / "audio"
    trd = tmp_path / nome / "transcripts"
    aud.mkdir(parents=True)
    trd.mkdir(parents=True)
    lista = []
    for i, fid in enumerate(fontes):
        wav(aud / ("%s.wav" % fid), valor=i + 1)
        lista.append({"id": fid, "src": fid, "original": "G:/evento/%s.MOV" % fid})
    return lista, str(aud), str(trd)


def _proibir_rede(monkeypatch):
    def proibido(*a, **k):
        raise AssertionError("a 2ª rodada não pode usar a rede")
    monkeypatch.setattr(urllib.request, "urlopen", proibido)


def test_eleven_segunda_rodada_sai_do_cache_sem_rede(tmp_path, monkeypatch):
    cache = str(tmp_path / "cache")
    fontes, aud, trd = _lote(tmp_path, "lote1")
    abrir, emitir, registrar = AbrirEleven(), EmitirMemoria(), RegistrarMemoria()
    params = ELEVEN.parametros(["Empresa Exemplo"])
    rel = ASR.transcrever_lote(fontes, aud, trd, modo="eleven", cache_dir=cache,
                               params=params, emitir=emitir, chave_eleven="k",
                               abrir=abrir, registrar=registrar)
    assert rel["modo"] == "eleven" and rel["contagem"]["eleven"] == 1
    tr = json.load(open(os.path.join(trd, "A.transcript.json"), encoding="utf-8"))
    assert tr["fonte"] == "eleven" and tr["segmentos"]
    dia = json.load(open(os.path.join(trd, "A.diarizacao.json"), encoding="utf-8"))
    assert dia["fonte"] == "eleven" and dia["turnos"]
    # bruto guardado (reconverte quando o conversor evoluir) e apagado lá
    arquivos = os.listdir(cache)
    assert len(arquivos) == 1 and ".eleven.scribe_v2." in arquivos[0]
    assert len(abrir.posts()) == 1 and len(abrir.deletes()) == 1
    assert len(registrar.chamadas) == 1
    args, kw = registrar.chamadas[0]
    assert args[:3] == ("transcricao_fala", "elevenlabs/scribe_v2", "usd")
    assert args[3] == ELEVEN.custo_usd(tr["dur_s"], ["Empresa Exemplo"]) and kw["estimado"] is True

    # 2ª rodada: outro lote, mesmo WAV, mesma pasta de cache, rede proibida
    fontes2, aud2, trd2 = _lote(tmp_path, "lote2")
    _proibir_rede(monkeypatch)
    emitir2, registrar2 = EmitirMemoria(), RegistrarMemoria()
    rel2 = ASR.transcrever_lote(fontes2, aud2, trd2, modo="eleven", cache_dir=cache,
                                params=params, emitir=emitir2, chave_eleven="k",
                                registrar=registrar2)
    assert rel2["contagem"] == {"eleven": 0, "whisperx": 0, "cache": 1, "erro": 0}
    assert [f["estado"] for f in emitir2.fontes()] == ["cache"]
    assert emitir2.fontes()[0]["fonte_asr"] == "eleven"
    assert registrar2.chamadas == [], "cache não paga de novo"
    tr2 = json.load(open(os.path.join(trd2, "A.transcript.json"), encoding="utf-8"))
    assert tr2["segmentos"] == tr["segmentos"]
    assert os.path.exists(os.path.join(trd2, "A.diarizacao.json"))


def test_keyterms_diferentes_nao_reaproveitam_o_cache(tmp_path):
    cache = str(tmp_path / "cache")
    for i, termos in enumerate((["Empresa Exemplo"], ["CLIENTE"])):
        fontes, aud, trd = _lote(tmp_path, "lote%d" % i)
        ASR.transcrever_lote(fontes, aud, trd, modo="eleven", cache_dir=cache,
                             params=ELEVEN.parametros(termos), emitir=EmitirMemoria(),
                             chave_eleven="k", abrir=AbrirEleven(),
                             registrar=RegistrarMemoria())
    assert len(os.listdir(cache)) == 2


def test_manter_na_eleven_nao_apaga(tmp_path):
    fontes, aud, trd = _lote(tmp_path, "lote")
    abrir = AbrirEleven()
    rel = ASR.transcrever_lote(fontes, aud, trd, modo="eleven", cache_dir=str(tmp_path / "c"),
                               emitir=EmitirMemoria(), chave_eleven="k", abrir=abrir,
                               manter_na_eleven=True, registrar=RegistrarMemoria())
    assert abrir.deletes() == []
    assert rel["por_audio"]["A"]["apagada_na_eleven"] is None


def test_whisperx_segunda_rodada_sai_do_cache(tmp_path):
    cache = str(tmp_path / "cache")
    fontes, aud, trd = _lote(tmp_path, "lote1")
    wx = WhisperXFalso()
    ASR.transcrever_lote(fontes, aud, trd, modo="whisperx", modelo_whisper="large-v3",
                         cache_dir=cache, emitir=EmitirMemoria(), whisperx_mod=wx,
                         torch_mod=None)
    assert os.listdir(cache) == [os.path.basename(
        ASR.arquivo_cache_whisperx(cache, ELEVEN.sha256_arquivo(os.path.join(aud, "A.wav")),
                                   "large-v3"))]
    fontes2, aud2, trd2 = _lote(tmp_path, "lote2")
    emitir = EmitirMemoria()
    rel = ASR.transcrever_lote(fontes2, aud2, trd2, modo="whisperx", modelo_whisper="large-v3",
                               cache_dir=cache, emitir=emitir,
                               whisperx_mod=WhisperXFalso(proibido=True), torch_mod=None)
    assert rel["contagem"]["cache"] == 1
    tr = json.load(open(os.path.join(trd2, "A.transcript.json"), encoding="utf-8"))
    assert tr["fonte"] == "whisperx" and tr["segmentos"][0]["words"]


def test_transcricao_ja_no_lote_nem_procura_a_chave(tmp_path, monkeypatch):
    fontes, aud, trd = _lote(tmp_path, "lote")
    with open(os.path.join(trd, "A.transcript.json"), "w", encoding="utf-8") as fh:
        json.dump({"segmentos": []}, fh)
    monkeypatch.setattr(ELEVEN, "obter_chave",
                        lambda: (_ for _ in ()).throw(AssertionError("não precisa de chave")))
    _proibir_rede(monkeypatch)
    emitir = EmitirMemoria()
    rel = ASR.transcrever_lote(fontes, aud, trd, modo="auto", emitir=emitir)
    assert rel["modo"] == "cache"
    assert emitir.fontes() == [{"id": "A", "nome": "A.MOV", "elo": "fala",
                                "estado": "cache", "fonte_asr": "whisperx"}]


def test_pasta_de_cache_padrao_e_do_livro():
    assert ASR.pasta_cache(pasta="L", livro=None).replace("\\", "/") == \
        "L/analise_fala/cache/asr"
    assert ASR.pasta_cache(pasta="L", livro="P").replace("\\", "/") == "P/falas/cache/asr"
    assert ASR.pasta_cache(pasta="L", livro="P", cache_dir="X") == "X"
