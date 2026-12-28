# -*- coding: utf-8 -*-
"""F2.1 — contrato HTTP da ElevenLabs Scribe v2 (sem rede: respostas gravadas).

Campos do formulário, cabeçalho ``xi-api-key``, multipart em fluxo com
Content-Length exato, keyterms repetido, DELETE, custo e a chave nunca impressa."""
import email.parser
import email.policy
import io
import json
import wave
from pathlib import Path

import pytest

from brain.narrativa import asr_eleven as A

FIX = Path(__file__).resolve().parent / "fixtures" / "falas" / "eleven_scribe_v2_pt.json"
CHAVE = "sk_teste_NAO_PODE_VAZAR_123456"


class _Resp:
    def __init__(self, corpo):
        self._corpo = corpo if isinstance(corpo, bytes) else json.dumps(corpo).encode("utf-8")

    def read(self):
        return self._corpo

    def close(self):
        pass


class _Abrir:
    """Registra os pedidos e devolve respostas em fila."""

    def __init__(self, *respostas):
        self.respostas = list(respostas)
        self.pedidos = []

    def __call__(self, req, timeout):
        dados = req.data
        corpo = b"".join(dados) if dados is not None and not isinstance(dados, bytes) else dados
        self.pedidos.append({"req": req, "corpo": corpo, "timeout": timeout})
        r = self.respostas.pop(0)
        if isinstance(r, Exception):
            raise r
        return _Resp(r)


def _wav(caminho, segundos=0.2):
    with wave.open(str(caminho), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(b"\x01\x00" * int(16000 * segundos))
    return str(caminho)


def _bruto():
    return json.loads(FIX.read_text(encoding="utf-8"))


@pytest.fixture
def sem_ffmpeg(monkeypatch):
    """Envia o próprio WAV (o teste nunca depende do ffmpeg da máquina)."""
    monkeypatch.setattr(A, "_preparar_audio", lambda caminho, tmp: (caminho, "wav"))


def _partes(pedido):
    req = pedido["req"]
    ctype = req.get_header("Content-type")
    msg = email.parser.BytesParser(policy=email.policy.HTTP).parsebytes(
        b"Content-Type: " + ctype.encode() + b"\r\n\r\n" + pedido["corpo"])
    assert msg.is_multipart()
    campos = []
    for parte in msg.iter_parts():
        nome = parte.get_param("name", header="content-disposition")
        campos.append((nome, parte.get_payload(decode=True), parte))
    return campos


def test_parametros_padrao_sao_os_do_contrato():
    p = A.parametros()
    assert p == {
        "model_id": "scribe_v2",
        "language_code": "pt",
        "diarize": "true",
        "timestamps_granularity": "word",
        "tag_audio_events": "true",
        "no_verbatim": "false",
        "temperature": "0",
        "seed": str(A.SEED),
    }


def test_keyterms_filtrados_e_num_speakers():
    termos = ["Cidade", "  Cidade ", "", "x" * 50, "Salao  Central", "Empresa Exemplo"]
    p = A.parametros(termos, falantes=40)
    assert p["keyterms"] == ["Cidade", "Salao Central", "Empresa Exemplo"]
    assert p["num_speakers"] == "32"
    assert "keyterms" not in A.parametros([])


def test_pedido_tem_url_metodo_cabecalho_e_campos(tmp_path, sem_ffmpeg):
    wav = _wav(tmp_path / "C0001.wav")
    abrir = _Abrir(_bruto())
    bruto = A.transcrever_arquivo(wav, chave=CHAVE, params=A.parametros(["Empresa Exemplo", "Cidade"]),
                                  abrir=abrir, timeout=33)
    assert len(abrir.pedidos) == 1
    ped = abrir.pedidos[0]
    req = ped["req"]
    assert req.full_url == "https://api.elevenlabs.io/v1/speech-to-text"
    assert req.get_method() == "POST"
    assert req.get_header("Xi-api-key") == CHAVE
    assert ped["timeout"] == 33
    # corpo em fluxo (não é bytes montados na memória) com tamanho exato
    assert not isinstance(req.data, (bytes, bytearray))
    assert int(req.get_header("Content-length")) == len(ped["corpo"])

    campos = _partes(ped)
    nomes = [c[0] for c in campos]
    assert nomes.count("keyterms") == 2
    valores = {n: v.decode() for n, v, _ in campos if n not in ("file", "keyterms")}
    assert valores["model_id"] == "scribe_v2"
    assert valores["language_code"] == "pt"
    assert valores["diarize"] == "true"
    assert valores["timestamps_granularity"] == "word"
    assert valores["tag_audio_events"] == "true"
    assert valores["no_verbatim"] == "false"
    assert valores["temperature"] == "0"
    assert valores["seed"] == str(A.SEED)
    assert [v.decode() for n, v, _ in campos if n == "keyterms"] == ["Empresa Exemplo", "Cidade"]
    arq = [c for c in campos if c[0] == "file"]
    assert len(arq) == 1 and nomes[-1] == "file"
    assert arq[0][2].get_filename() == "C0001.wav"
    assert arq[0][1] == Path(wav).read_bytes()

    meta = bruto["_decupa"]
    assert meta["sha256_audio"] == A.sha256_arquivo(wav)
    assert meta["formato_envio"] == "wav" and meta["tentativas"] == 1
    assert meta["bytes_enviados"] == len(ped["corpo"])


def test_multipart_flac_declara_mime(tmp_path):
    f = tmp_path / "a.flac"
    f.write_bytes(b"fLaC" + b"\x00" * 10)
    fronteira, prefixo, sufixo, total = A.montar_multipart({"model_id": "scribe_v2"}, str(f),
                                                           fronteira="XYZ")
    assert b"Content-Type: audio/flac" in prefixo
    assert sufixo == b"\r\n--XYZ--\r\n"
    assert total == len(prefixo) + 14 + len(sufixo)


def test_sem_ffmpeg_cai_para_o_proprio_wav(tmp_path, monkeypatch):
    monkeypatch.setattr(A, "resolver_ffmpeg", lambda: str(tmp_path / "nao_existe.exe"))
    wav = _wav(tmp_path / "x.wav")
    assert A._preparar_audio(wav, str(tmp_path)) == (wav, "wav")
    mp4 = tmp_path / "x.mp4"
    mp4.write_bytes(b"\x00" * 10)
    with pytest.raises(A.ErroEleven) as e:
        A._preparar_audio(str(mp4), str(tmp_path))
    assert e.value.tipo == "audio"


def test_sem_chave_nao_chama_a_api(tmp_path, sem_ffmpeg):
    abrir = _Abrir()
    with pytest.raises(A.ErroEleven) as e:
        A.transcrever_arquivo(_wav(tmp_path / "a.wav"), chave="", params=A.parametros(),
                              abrir=abrir)
    assert e.value.tipo == "sem_chave" and not abrir.pedidos


def test_apagar_usa_delete_e_tolera_404():
    import urllib.error
    abrir = _Abrir(b"")
    assert A.apagar("tx 1/2", chave=CHAVE, abrir=abrir) is True
    req = abrir.pedidos[0]["req"]
    assert req.get_method() == "DELETE"
    assert req.full_url == "https://api.elevenlabs.io/v1/speech-to-text/transcripts/tx%201%2F2"
    assert req.get_header("Xi-api-key") == CHAVE
    e404 = urllib.error.HTTPError("u", 404, "nf", {}, io.BytesIO(b"{}"))
    e500 = urllib.error.HTTPError("u", 500, "x", {}, io.BytesIO(b"{}"))
    assert A.apagar("tx", chave=CHAVE, abrir=_Abrir(e404)) is True
    assert A.apagar("tx", chave=CHAVE, abrir=_Abrir(e500)) is False
    assert A.apagar(None, chave=CHAVE, abrir=_Abrir()) is False


def test_custo_usd():
    assert A.custo_usd(3600) == pytest.approx(0.22)
    assert A.custo_usd(3600, ["Empresa Exemplo"]) == pytest.approx(0.27)
    assert A.custo_usd(1.0) == pytest.approx(0.22 / 3600, abs=1e-6)
    assert A.custo_usd(None) == 0.0


def test_obter_chave_do_ambiente_e_do_env(tmp_path, monkeypatch):
    env = tmp_path / ".env"
    env.write_text('# x\nOUTRA=1\nELEVENLABS_API_KEY="abc"\n', encoding="utf-8")
    monkeypatch.setenv("DECUPAR_DOTENV", str(env))  # nunca lê o .env real
    monkeypatch.setenv(A.ENV_CHAVE, "  " + CHAVE + " ")
    assert A.obter_chave() == CHAVE
    monkeypatch.delenv(A.ENV_CHAVE)
    assert A.obter_chave() == "abc"
    env.write_text("OUTRA=1\n", encoding="utf-8")
    assert A.obter_chave() is None


def test_obter_chave_sem_o_modulo_comum(tmp_path, monkeypatch):
    import builtins
    original = builtins.__import__

    def _sem_ia(nome, *a, **k):
        if nome.startswith("brain.ia"):
            raise ImportError(nome)
        return original(nome, *a, **k)

    env = tmp_path / ".env"
    env.write_text(chr(0xFEFF) + "ELEVENLABS_API_KEY=def\n", encoding="utf-8")
    monkeypatch.setenv("DECUPAR_DOTENV", str(env))
    monkeypatch.delenv(A.ENV_CHAVE, raising=False)
    monkeypatch.setattr(builtins, "__import__", _sem_ia)
    assert A.obter_chave() == "def"


def _cli(monkeypatch, capsys, tmp_path, abrir, argv=("--testar",)):
    monkeypatch.setattr(A, "obter_chave", lambda: CHAVE)
    monkeypatch.setattr(A, "_wav_de_teste", lambda pasta: _wav(Path(pasta) / "t.wav", 1.0))
    monkeypatch.setattr(A, "_preparar_audio", lambda caminho, tmp: (caminho, "wav"))
    custos = []
    monkeypatch.setattr(A, "_registrar_custo", lambda *a: custos.append(a))
    assert A.main(list(argv), abrir=abrir) == 0
    cap = capsys.readouterr()
    assert CHAVE not in cap.out and CHAVE not in cap.err
    ultima = cap.out.strip().splitlines()[-1]
    assert ultima.startswith("RESUMO ")
    return json.loads(ultima[len("RESUMO "):]), custos


def test_cli_testar_ok_apaga_e_nao_imprime_a_chave(monkeypatch, capsys, tmp_path):
    resp = {"language_code": "por", "language_probability": 0.5, "text": "",
            "words": [], "transcription_id": "tx_teste", "audio_duration_secs": 1.0}
    abrir = _Abrir(resp, b"")
    resumo, custos = _cli(monkeypatch, capsys, tmp_path, abrir)
    assert resumo["ok"] is True and resumo["modelo"] == "scribe_v2"
    assert isinstance(resumo["latencia_ms"], int) and resumo["motivo"] == ""
    assert [p["req"].get_method() for p in abrir.pedidos] == ["POST", "DELETE"]
    assert len(custos) == 1
    # o teste da chave não pede diarização nem eventos (mais barato e rápido)
    campos = dict((n, v) for n, v, _ in _partes(abrir.pedidos[0]) if n != "file")
    assert campos["diarize"] == b"false"


def test_cli_testar_chave_recusada_e_leiga(monkeypatch, capsys, tmp_path):
    import urllib.error
    corpo = json.dumps({"detail": {"code": "invalid_api_key",
                                   "message": "Invalid API key: " + CHAVE}}).encode()
    e401 = urllib.error.HTTPError("u", 401, "no", {}, io.BytesIO(corpo))
    resumo, custos = _cli(monkeypatch, capsys, tmp_path, _Abrir(e401))
    assert resumo["ok"] is False and resumo["tipo"] == "chave"
    assert "Ajustes" in resumo["motivo"] and not custos


def test_cli_testar_sem_chave(monkeypatch, capsys):
    monkeypatch.setattr(A, "obter_chave", lambda: None)
    assert A.main(["--testar"], abrir=_Abrir()) == 0
    resumo = json.loads(capsys.readouterr().out.strip().splitlines()[-1][7:])
    assert resumo["ok"] is False and "chave" in resumo["motivo"].lower()
