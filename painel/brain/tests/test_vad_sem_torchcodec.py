# -*- coding: utf-8 -*-
"""n1_vad_fillers.rodar_vad() não pode depender de decodificação POR CAMINHO
via torchaudio/TorchCodec.

Achado na Rodada 1 de testes de usuário (17/ago): disparar Decupar fala pelo
painel (P1054602.MOV) travava em "mapeando silêncios (Silero)" com
RuntimeError: torchaudio version 2.11.0+cpu requires torchcodec for audio
I/O. TorchCodec foi excluído do lock DE PROPÓSITO pelo time de release (ver
docs/release/NARRATIVA-RUNTIME-WINDOWS-X64-2026-08-13.md: "TorchCodec
confirmado ausente" é critério de PASS do smoke test) porque o FFmpeg do
WinGet nesta e em outras máquinas é estático, e TorchCodec quebraria de
qualquer jeito (comentário em n1_diarizar.py:66-67: "DecoderNotFoundError").
O padrão certo (decodificar com soundfile, entregar o tensor, pular o
decode-por-caminho) já existe em n1_diarizar.py e
pipeline_narrativa.py:_diarizar_lote — só n1_vad_fillers.rodar_vad() ainda
chamava silero_vad.read_audio(caminho), que por baixo usa torchaudio.load().

Este teste sobe subprocess no .venv-narrativa real (torch/soundfile/
silero-vad de verdade instalados) -- é o único jeito honesto de provar que
o caminho sem-TorchCodec funciona, e teria pegado o bug original ao vivo
(gap de cobertura do smoke test do runtime, que nunca exercitou o VAD).
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
VENV_PY = ROOT / ".venv-narrativa" / "Scripts" / "python.exe"

pytestmark = pytest.mark.skipif(
    not VENV_PY.is_file(),
    reason="requer .venv-narrativa instalado (instalar-narrativa-windows.ps1)",
)

_SCRIPT = r"""
import sys, json
sys.path.insert(0, r"{root}")
import numpy as np
import soundfile as sf

# WAV sintético: 1s de silêncio + 1s de tom (fala simulada) + 1s de silêncio,
# mono, 16kHz PCM -- o mesmo formato que o ffmpeg do pipeline entrega
# (pipeline_narrativa.py: -ac 1 -ar 16000).
sr = 16000
silencio = np.zeros(sr, dtype="float32")
t = np.linspace(0, 1, sr, endpoint=False)
tom = (0.5 * np.sin(2 * np.pi * 220 * t)).astype("float32")
audio = np.concatenate([silencio, tom, silencio])
sf.write(r"{wav}", audio, sr, subtype="PCM_16")

from brain.narrativa.n1_vad_fillers import rodar_vad
fala, dur_total = rodar_vad(r"{wav}")
print("RESULT " + json.dumps({{"dur_total": round(dur_total, 1), "n_fala": len(fala)}}))
"""


def _rodar_vad_real(tmp_path: Path) -> dict:
    wav = tmp_path / "teste.wav"
    script = _SCRIPT.format(root=str(ROOT).replace("\\", "\\\\"),
                             wav=str(wav).replace("\\", "\\\\"))
    resultado = subprocess.run(
        [str(VENV_PY), "-c", script],
        cwd=str(ROOT), capture_output=True, text=True, timeout=180,
    )
    linhas = [l for l in resultado.stdout.splitlines() if l.startswith("RESULT ")]
    if not linhas:
        raise AssertionError(
            "rodar_vad não terminou; saída:\n" + resultado.stdout + "\n" + resultado.stderr
        )
    return json.loads(linhas[-1][len("RESULT "):])


def test_rodar_vad_nao_precisa_de_torchcodec_pra_decodificar_por_caminho(tmp_path):
    saida = _rodar_vad_real(tmp_path)
    # 3s de áudio (1s silêncio + 1s tom + 1s silêncio) -- se o VAD leu
    # errado (tensor vazio, shape errado) a duração não bate.
    assert saida["dur_total"] == pytest.approx(3.0, abs=0.05), saida
