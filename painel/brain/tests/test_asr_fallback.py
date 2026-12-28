# -*- coding: utf-8 -*-
"""F2.2 — quando a nuvem não dá, a fala continua no computador (WhisperX).

Sem chave, chave recusada (401), internet fora e falha parcial: o que falhou
cai UMA vez no WhisperX, com UM aviso leigo; o disjuntor para de mandar depois
de 2 falhas de rede (ou na 1ª chave recusada). Sem consentimento, «auto»
nunca manda nada para fora, mesmo com chave."""
import io
import json
import os
import urllib.error

import pytest

from brain.narrativa import asr as ASR
from brain.narrativa import asr_eleven as ELEVEN
from brain.tests.asr_fakes import (AbrirEleven, EmitirMemoria, RegistrarMemoria,
                                   WhisperXFalso, wav)


@pytest.fixture(autouse=True)
def _sem_ffmpeg_nem_espera(monkeypatch):
    monkeypatch.setattr(ELEVEN, "_preparar_audio", lambda caminho, tmp: (caminho, "wav"))
    monkeypatch.setattr(ELEVEN, "_dormir", lambda s: None)


def _lote(tmp_path, ids=("A", "B", "C")):
    aud, trd = tmp_path / "audio", tmp_path / "transcripts"
    aud.mkdir()
    trd.mkdir()
    fontes = []
    for i, fid in enumerate(ids):
        wav(aud / ("%s.wav" % fid), valor=i + 1)
        fontes.append({"id": fid, "src": fid, "original": "G:/evento/%s.MOV" % fid})
    return fontes, str(aud), str(trd)


def _http(codigo, corpo=b"{}"):
    return urllib.error.HTTPError("https://api.elevenlabs.io/v1/speech-to-text", codigo,
                                  "erro", {}, io.BytesIO(corpo))


def _rodar(tmp_path, fontes, aud, trd, **kw):
    emitir, wx = EmitirMemoria(), WhisperXFalso()
    kw.setdefault("chave_eleven", "k")
    kw.setdefault("paralelo", 1)
    rel = ASR.transcrever_lote(fontes, aud, trd, cache_dir=str(tmp_path / "cache"),
                               emitir=emitir, whisperx_mod=wx, torch_mod=None,
                               registrar=RegistrarMemoria(), **kw)
    return rel, emitir, wx


def _avisos_nuvem(emitir):
    return [l for l in emitir.com("AVISO ") if "nuvem (ElevenLabs)" in l]


def test_sem_chave_pedindo_eleven_vai_para_o_whisperx_com_aviso(tmp_path, monkeypatch):
    fontes, aud, trd = _lote(tmp_path, ("A",))
    monkeypatch.setattr(ELEVEN, "obter_chave", lambda: None)
    rel, emitir, wx = _rodar(tmp_path, fontes, aud, trd, modo="eleven", chave_eleven=None)
    assert rel["modo"] == "whisperx"
    assert rel["contagem"]["whisperx"] == 1
    assert any("chave da ElevenLabs" in l for l in emitir.com("AVISO "))
    assert emitir.fontes()[0]["fonte_asr"] == "whisperx"


def test_auto_sem_consentimento_nunca_manda_para_fora(tmp_path):
    fontes, aud, trd = _lote(tmp_path, ("A",))
    abrir = AbrirEleven()
    rel, emitir, _wx = _rodar(tmp_path, fontes, aud, trd, modo="auto",
                              nuvem_consentida=False, abrir=abrir)
    assert rel["modo"] == "whisperx" and abrir.pedidos == []
    assert emitir.com("AVISO ") == [], "auto sem consentimento é silencioso"


def test_auto_com_consentimento_do_ambiente_vai_para_a_nuvem(tmp_path, monkeypatch):
    fontes, aud, trd = _lote(tmp_path, ("A",))
    monkeypatch.setenv("DECUPA_FALA_NUVEM", "1")
    abrir = AbrirEleven()
    rel, _e, _wx = _rodar(tmp_path, fontes, aud, trd, modo="auto", abrir=abrir)
    assert rel["modo"] == "eleven" and rel["consentimento_nuvem"] is True
    assert len(abrir.posts()) == 1


def test_chave_recusada_abre_o_disjuntor_e_tudo_cai_no_whisperx(tmp_path):
    fontes, aud, trd = _lote(tmp_path)
    abrir = AbrirEleven([_http(401)])
    rel, emitir, wx = _rodar(tmp_path, fontes, aud, trd, modo="eleven", abrir=abrir,
                             chave_eleven="sk_SEGREDO_123")
    assert len(abrir.posts()) == 1, "chave recusada: não insiste nos outros arquivos"
    assert rel["contagem"] == {"eleven": 0, "whisperx": 3, "cache": 0, "erro": 0}
    avisos = _avisos_nuvem(emitir)
    assert len(avisos) == 1, "um aviso só, leigo"
    assert "recusou a chave" in avisos[0] and "WhisperX" in avisos[0]
    assert not any("SEGREDO" in l for l in emitir.linhas), "a chave nunca aparece"


def test_sem_internet_duas_falhas_param_os_envios(tmp_path):
    fontes, aud, trd = _lote(tmp_path)
    rede = urllib.error.URLError("sem rede")
    abrir = AbrirEleven([rede] * 20)
    rel, emitir, wx = _rodar(tmp_path, fontes, aud, trd, modo="eleven", abrir=abrir)
    # 2 arquivos × 3 tentativas cada; o 3º nem sai
    assert len(abrir.posts()) == 6
    assert rel["contagem"]["whisperx"] == 3 and rel["contagem"]["eleven"] == 0
    assert len(_avisos_nuvem(emitir)) == 1
    assert rel["por_audio"]["C"]["motivo_nuvem"].startswith("não enviado")


def test_falha_parcial_so_o_que_falhou_vai_para_o_whisperx(tmp_path):
    fontes, aud, trd = _lote(tmp_path, ("A", "B"))
    abrir = AbrirEleven([None, _http(422, b'{"detail": {"message": "bad audio"}}')])
    abrir.respostas[0] = json.loads(open(os.path.join(
        os.path.dirname(__file__), "fixtures", "falas", "eleven_scribe_v2_pt.json"),
        encoding="utf-8").read())
    rel, emitir, wx = _rodar(tmp_path, fontes, aud, trd, modo="eleven", abrir=abrir)
    assert rel["por_audio"]["A"]["fonte_asr"] == "eleven"
    assert rel["por_audio"]["B"]["fonte_asr"] == "whisperx"
    assert rel["contagem"]["eleven"] == 1 and rel["contagem"]["whisperx"] == 1
    assert [l for l in wx.eventos if l[0] == "load_model"] == [("load_model", "cpu", "int8")]
    assert json.load(open(os.path.join(trd, "B.transcript.json"),
                          encoding="utf-8"))["fonte"] == "whisperx"


def test_whisperx_tambem_falhando_vira_erro_sem_derrubar_o_lote(tmp_path):
    fontes, aud, trd = _lote(tmp_path, ("A", "B"))
    emitir = EmitirMemoria()
    wx = WhisperXFalso()
    wx.falhas_audio["B.wav"] = RuntimeError("wav corrompido")
    rel = ASR.transcrever_lote(fontes, aud, trd, modo="whisperx", emitir=emitir,
                               cache_dir=str(tmp_path / "cache"), whisperx_mod=wx,
                               torch_mod=None)
    estados = {f["id"]: f["estado"] for f in emitir.fontes()}
    assert estados == {"A": "transcrito", "B": "erro"}
    assert rel["contagem"]["erro"] == 1
    assert not os.path.exists(os.path.join(trd, "B.transcript.json"))


def test_sem_whisperx_instalado_vira_erro_leigo(tmp_path, monkeypatch):
    fontes, aud, trd = _lote(tmp_path, ("A",))
    import importlib

    def sem_modulo(nome):
        raise ImportError(nome)

    monkeypatch.setattr(importlib, "import_module", sem_modulo)
    emitir = EmitirMemoria()
    rel = ASR.transcrever_lote(fontes, aud, trd, modo="whisperx", emitir=emitir,
                               cache_dir=str(tmp_path / "cache"), torch_mod=None)
    assert rel["contagem"]["erro"] == 1
    assert any("não está instalado" in l for l in emitir.com("AVISO "))


def test_resolver_modo():
    assert ASR.resolver_modo("auto", True, True) == ("eleven", "")
    assert ASR.resolver_modo("auto", True, False) == ("whisperx", "")
    assert ASR.resolver_modo("auto", False, True) == ("whisperx", "")
    assert ASR.resolver_modo("whisperx", True, True) == ("whisperx", "")
    modo, motivo = ASR.resolver_modo("eleven", False, True)
    assert modo == "whisperx" and "chave" in motivo
    assert ASR.resolver_modo("eleven", True, False) == ("eleven", "")
