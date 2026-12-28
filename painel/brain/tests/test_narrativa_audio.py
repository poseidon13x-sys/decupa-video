"""Regressoes da extracao atomica de audio da decupagem de fala."""

import json
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace

from brain.narrativa import pipeline_narrativa as narrativa


def test_wav_informa_formato_antes_do_temporario_part(monkeypatch, tmp_path):
    fonte = tmp_path / "P1054194.mp4"
    destino = tmp_path / "P1054194.wav"
    fonte.write_bytes(b"video")
    chamada = {}
    monkeypatch.setattr(
        narrativa, "resolver_ffmpeg", lambda: "C:/DECUPA/ffmpeg.exe", raising=False
    )

    def ffmpeg_falso(cmd, **kwargs):
        chamada["cmd"] = cmd
        Path(cmd[-1]).write_bytes(b"wav")

    monkeypatch.setattr(narrativa.subprocess, "run", ffmpeg_falso)

    narrativa._wav(str(fonte), str(destino))

    assert chamada["cmd"][0] == "C:/DECUPA/ffmpeg.exe"
    assert chamada["cmd"][-3:] == ["-f", "wav", str(destino) + ".part"]
    assert destino.read_bytes() == b"wav"
    assert not Path(str(destino) + ".part").exists()


def test_wav_normaliza_so_a_copia_temporaria_antes_de_transcrever(
        monkeypatch, tmp_path):
    fonte = tmp_path / "captacao-distante.mov"
    destino = tmp_path / "fala.wav"
    fonte.write_bytes(b"original-intocado")
    chamada = {}

    def ffmpeg_falso(cmd, **kwargs):
        chamada["cmd"] = cmd
        Path(cmd[-1]).write_bytes(b"copia-normalizada")

    monkeypatch.setattr(narrativa.subprocess, "run", ffmpeg_falso)

    narrativa._wav(str(fonte), str(destino))

    comando = chamada["cmd"]
    assert comando[comando.index("-af") + 1] == "loudnorm=I=-16:TP=-1.5:LRA=11"
    assert comando[comando.index("-i") + 1] == str(fonte)
    assert comando[-1] == str(destino) + ".part"
    assert fonte.read_bytes() == b"original-intocado"
    assert destino.read_bytes() == b"copia-normalizada"


def test_diarizacao_entrega_waveform_e_nao_caminho_ao_pyannote(
        monkeypatch, tmp_path):
    """Pyannote 4 nao pode tentar decodificar o WAV via TorchCodec no Windows."""
    aud = tmp_path / "audio"
    trd = tmp_path / "transcripts"
    aud.mkdir()
    trd.mkdir()
    wav = aud / "entrevista.wav"
    wav.write_bytes(b"RIFF-wav-sintetico")

    class MatrizFalsa:
        @property
        def T(self):
            return "canais-por-amostras"

    tensor = SimpleNamespace(contiguous=lambda: "tensor-contiguo")
    torch_falso = SimpleNamespace(
        cuda=SimpleNamespace(is_available=lambda: False),
        from_numpy=lambda dados: tensor if dados == "canais-por-amostras" else None,
    )
    monkeypatch.setattr(narrativa, "torch", torch_falso, raising=False)

    lidos = []
    soundfile_falso = ModuleType("soundfile")

    def ler_audio(path, **kwargs):
        lidos.append((path, kwargs))
        return MatrizFalsa(), 16000

    soundfile_falso.read = ler_audio
    monkeypatch.setitem(sys.modules, "soundfile", soundfile_falso)

    recebido = {}

    class DiarizacaoFalsa:
        def itertracks(self, yield_label=False):
            assert yield_label is True
            return []

    class PipelineFalso:
        @classmethod
        def from_pretrained(cls, *args, **kwargs):
            return cls()

        def __call__(self, entrada):
            recebido["entrada"] = entrada
            return DiarizacaoFalsa()

    pyannote = ModuleType("pyannote")
    pyannote.__path__ = []
    pyannote_audio = ModuleType("pyannote.audio")
    pyannote_audio.Pipeline = PipelineFalso
    monkeypatch.setitem(sys.modules, "pyannote", pyannote)
    monkeypatch.setitem(sys.modules, "pyannote.audio", pyannote_audio)

    narrativa._diarizar_lote(
        [{"id": "entrevista"}], str(aud), str(trd), "token-teste")

    assert lidos == [(str(wav), {"dtype": "float32", "always_2d": True})]
    assert recebido["entrada"] == {
        "waveform": "tensor-contiguo",
        "sample_rate": 16000,
    }
    assert json.loads((trd / "entrevista.diarizacao.json").read_text()) == {
        "turnos": [],
    }
