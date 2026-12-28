# -*- coding: utf-8 -*-
"""F2.1 — política de erros da Scribe v2: 401/403 sem nova tentativa, cota com
mensagem leiga, 422 por arquivo, 429 respeitando Retry-After, 5xx até 3 vezes,
rede, resposta ilegível — e a chave nunca aparece numa mensagem."""
import email.message
import email.utils
import io
import json
import time
import urllib.error
import wave

import pytest

from brain.narrativa import asr_eleven as A

CHAVE = "sk_teste_NAO_PODE_VAZAR_987654"
OK = {"language_code": "por", "language_probability": 0.9, "text": "oi",
      "words": [{"text": "oi", "type": "word", "start": 0.0, "end": 0.3,
                 "speaker_id": "speaker_0", "logprob": -0.1}],
      "transcription_id": "tx1", "audio_duration_secs": 0.5}


class _Resp:
    def __init__(self, corpo):
        self._c = corpo if isinstance(corpo, bytes) else json.dumps(corpo).encode()

    def read(self):
        return self._c


class _Abrir:
    def __init__(self, *respostas):
        self.respostas = list(respostas)
        self.chamadas = 0

    def __call__(self, req, timeout):
        self.chamadas += 1
        if req.data is not None and not isinstance(req.data, bytes):
            b"".join(req.data)  # consome o fluxo como o http.client faria
        r = self.respostas.pop(0)
        if isinstance(r, BaseException):
            raise r
        return _Resp(r)


def _http(code, corpo=None, retry_after=None):
    hdrs = email.message.Message()
    if retry_after is not None:
        hdrs["Retry-After"] = retry_after
    dados = json.dumps(corpo).encode() if isinstance(corpo, dict) else (corpo or b"")
    return urllib.error.HTTPError(A.URL_TRANSCREVER, code, "erro", hdrs, io.BytesIO(dados))


@pytest.fixture
def dormidas(monkeypatch):
    lista = []
    monkeypatch.setattr(A, "_dormir", lambda s: lista.append(s))
    monkeypatch.setattr(A, "_preparar_audio", lambda caminho, tmp: (caminho, "wav"))
    return lista


@pytest.fixture
def wav(tmp_path):
    p = tmp_path / "a.wav"
    with wave.open(str(p), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b"\x00\x00" * 1600)
    return str(p)


def _rodar(wav, abrir, tentativas=3):
    return A.transcrever_arquivo(wav, chave=CHAVE, params=A.parametros(), abrir=abrir,
                                 tentativas=tentativas)


def _erro(wav, abrir, tentativas=3):
    with pytest.raises(A.ErroEleven) as e:
        _rodar(wav, abrir, tentativas)
    assert CHAVE not in str(e.value) and CHAVE not in json.dumps(e.value.como_dict())
    return e.value


@pytest.mark.parametrize("code", [401, 403])
def test_chave_recusada_nao_tenta_de_novo(wav, dormidas, code):
    corpo = {"detail": {"code": "invalid_api_key", "message": "bad key " + CHAVE}}
    abrir = _Abrir(_http(code, corpo), OK)
    e = _erro(wav, abrir)
    assert e.tipo == "chave" and e.status == code and e.recuperavel is False
    assert abrir.chamadas == 1 and dormidas == []
    assert "Ajustes" in e.mensagem


@pytest.mark.parametrize("code,corpo", [
    (402, {"detail": {"code": "insufficient_credits", "message": "no credits"}}),
    (401, {"detail": {"status": "quota_exceeded", "message": "This request exceeds your quota"}}),
])
def test_cota_esgotada_mensagem_leiga(wav, dormidas, code, corpo):
    abrir = _Abrir(_http(code, corpo), OK)
    e = _erro(wav, abrir)
    assert e.tipo == "cota" and e.recuperavel is False and abrir.chamadas == 1
    assert "créditos" in e.mensagem and "quota" not in e.mensagem.lower()


def test_422_e_do_arquivo_sem_nova_tentativa(wav, dormidas):
    corpo = {"detail": [{"loc": ["body", "file"], "msg": "Audio too short"}]}
    abrir = _Abrir(_http(422, corpo), OK)
    e = _erro(wav, abrir)
    assert e.tipo == "arquivo" and e.status == 422 and e.recuperavel is True
    assert "Audio too short" in e.mensagem and abrir.chamadas == 1 and dormidas == []


def test_429_respeita_retry_after_em_segundos(wav, dormidas):
    corpo = {"detail": {"code": "concurrent_limit_exceeded", "message": "busy"}}
    abrir = _Abrir(_http(429, corpo, retry_after="7"), OK)
    bruto = _rodar(wav, abrir)
    assert dormidas == [7.0] and abrir.chamadas == 2
    assert bruto["_decupa"]["tentativas"] == 2


def test_429_retry_after_em_data_http(wav, dormidas):
    quando = email.utils.formatdate(time.time() + 30, usegmt=True)
    abrir = _Abrir(_http(429, {}, retry_after=quando), OK)
    _rodar(wav, abrir)
    assert len(dormidas) == 1 and 25 <= dormidas[0] <= 31


def test_429_retry_after_absurdo_tem_teto(wav, dormidas):
    abrir = _Abrir(_http(429, {}, retry_after="99999"), OK)
    _rodar(wav, abrir)
    assert dormidas == [A.ESPERA_MAX_S]


def test_429_esgota_as_tentativas(wav, dormidas):
    abrir = _Abrir(_http(429, {}), _http(429, {}), _http(429, {}))
    e = _erro(wav, abrir)
    assert e.tipo == "limite" and e.tentativas == 3 and abrir.chamadas == 3
    assert len(dormidas) == 2  # sem Retry-After: espera crescente


def test_5xx_tenta_tres_vezes(wav, dormidas):
    abrir = _Abrir(_http(500), _http(503), _http(502), OK)
    e = _erro(wav, abrir)
    assert e.tipo == "servidor" and e.status == 502 and e.recuperavel is True
    assert abrir.chamadas == 3 and dormidas == [2.0, 4.0]


def test_5xx_depois_ok(wav, dormidas):
    abrir = _Abrir(_http(503), OK)
    bruto = _rodar(wav, abrir)
    assert bruto["transcription_id"] == "tx1" and dormidas == [2.0]


def test_rede_tenta_de_novo(wav, dormidas):
    abrir = _Abrir(urllib.error.URLError("timed out"), TimeoutError(), OK)
    bruto = _rodar(wav, abrir)
    assert abrir.chamadas == 3 and bruto["_decupa"]["tentativas"] == 3
    abrir = _Abrir(urllib.error.URLError("x"), urllib.error.URLError("y"))
    e = _erro(wav, abrir, tentativas=2)
    assert e.tipo == "rede"


def test_resposta_ilegivel(wav, dormidas):
    e = _erro(wav, _Abrir(b"<html>gateway</html>"))
    assert e.tipo == "resposta"


def test_cada_tentativa_reenvia_o_corpo_inteiro(wav, dormidas):
    corpos = []

    def abrir(req, timeout):
        corpos.append(b"".join(req.data))
        if len(corpos) == 1:
            raise _http(500)
        return _Resp(OK)

    _rodar(wav, abrir)
    assert len(corpos) == 2 and corpos[0] and corpos[0] == corpos[1]
