# -*- coding: utf-8 -*-
"""wp7d — Narrativa: diagnóstico honesto + instalação idempotente.

O que estes testes travam, em português:

1. O instalador do Windows deixou de ser "instala no worktree e reza": tem
   destino único (%LOCALAPPDATA%\\DECUPA.VIDEO\\current\\.venv-narrativa, o
   candidato `instalado-local` do contrato), procura o wheelhouse em três
   lugares e DIZ os três quando não acha, e — antes de qualquer pip —
   pergunta ao mesmo resolvedor que o painel usa se a Narrativa já está lá.
   Rodar duas vezes não reinstala vários GB.
2. `brain/narrativa/diagnostico.py` roda dentro da venv da Narrativa e
   imprime UMA linha de JSON puro, saindo 0 sempre — mesmo sem torch. É o
   que faz o painel e o doctor pararem de dizer só "instalada / não
   instalada" e passarem a dizer a verdade: qual torch, CPU ou GPU.
3. CUDA fica pro WP8: a wheel do lock é CPU-only. Aqui só se relata o que
   `torch.cuda.is_available()` responde — nada de promessa.

Os testes do .ps1 são de LEITURA ESTÁTICA de propósito: rodar o instalador
de verdade baixaria vários GB e mexeria no ambiente da máquina.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import types
from pathlib import Path

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__)))))

from brain import doctor                            # noqa: E402
from brain.narrativa import diagnostico             # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
PS1 = ROOT / "instalar-narrativa-windows.ps1"
BAT = ROOT / "instalar-narrativa-windows.bat"


def _ps1() -> str:
    return PS1.read_text(encoding="utf-8-sig")


def _codigo_ps1() -> str:
    """Só o que o PowerShell executa: sem o bloco <# ... #> e sem comentário."""
    sem_bloco = re.sub(r"<#.*?#>", "", _ps1(), flags=re.DOTALL)
    return "\n".join(l for l in sem_bloco.splitlines()
                     if l.strip() and not l.strip().startswith("#"))


# ===================================================================
#  D2 — instalador: destino único, wheelhouse em 3 lugares, idempotência
# ===================================================================

















# ===================================================================
#  D1 — diagnostico.py: uma linha de JSON, saída 0 sempre
# ===================================================================

CHAVES = ("ok", "python", "interpretador", "torch", "cuda", "device",
          "whisperx", "ffmpeg", "motivo")


def test_diagnostico_imprime_uma_linha_de_json_puro_e_sai_zero(tmp_path) -> None:
    """Roda de verdade, com o Python 3.12 desta máquina, de um cwd qualquer.

    O painel chama isto com o interpretador da venv e sem cwd garantido: o
    script tem que achar o repo sozinho (a partir do __file__) e nunca sujar
    o stdout, senão o JSON deixa de ser parseável."""
    script = ROOT / "brain" / "narrativa" / "diagnostico.py"
    saida = subprocess.run([sys.executable, str(script)], capture_output=True,
                           text=True, cwd=str(tmp_path), timeout=180)
    assert saida.returncode == 0, "diagnóstico que sai != 0 vira erro no painel"
    linhas = [l for l in saida.stdout.splitlines() if l.strip()]
    assert len(linhas) == 1, "stdout tem que ser SÓ o JSON: %r" % saida.stdout
    dados = json.loads(linhas[0])
    assert set(dados) == set(CHAVES)
    assert isinstance(dados["ok"], bool) and isinstance(dados["cuda"], bool)
    assert isinstance(dados["ffmpeg"], bool)
    assert dados["python"].startswith("3.")
    assert dados["interpretador"]

    import importlib.util
    if importlib.util.find_spec("torch") is None:
        # é o caso do Python do cérebro: torch mora só na venv da Narrativa
        assert dados["ok"] is False
        assert dados["torch"] is None
        assert dados["cuda"] is False
        assert dados["device"] == "CPU"
        assert "torch" in dados["motivo"], "o motivo tem que dizer o que falta"


def _torch_falso(cuda: bool, nome: str = "NVIDIA GeForce RTX 3070"):
    modulo = types.ModuleType("torch")
    modulo.__version__ = "2.13.0+cpu"
    modulo.cuda = types.SimpleNamespace(
        is_available=lambda: cuda,
        get_device_name=lambda indice: nome,
    )
    return modulo


def _whisperx_falso():
    modulo = types.ModuleType("whisperx")
    modulo.__version__ = "3.8.6"
    return modulo


@pytest.fixture
def sem_ffmpeg_real(monkeypatch):
    """O ffmpeg da máquina não pode decidir o resultado do teste."""
    monkeypatch.setattr(diagnostico, "_tem_ffmpeg", lambda: True)


def test_diagnosticar_relata_cpu_quando_a_build_nao_tem_cuda(monkeypatch, sem_ffmpeg_real) -> None:
    """É o caso REAL do lock: torch 2.13.0 CPU-only. Nada de promessa de GPU."""
    monkeypatch.setitem(sys.modules, "torch", _torch_falso(cuda=False))
    monkeypatch.setitem(sys.modules, "whisperx", _whisperx_falso())
    dados = diagnostico.diagnosticar()
    assert dados["ok"] is True
    assert dados["torch"] == "2.13.0", "o sufixo +cpu é build, não versão"
    assert dados["cuda"] is False
    assert dados["device"] == "CPU"
    assert dados["whisperx"] == "3.8.6"
    assert dados["motivo"] == ""


def test_diagnosticar_nomeia_a_placa_quando_ha_cuda(monkeypatch, sem_ffmpeg_real) -> None:
    monkeypatch.setitem(sys.modules, "torch", _torch_falso(cuda=True))
    monkeypatch.setitem(sys.modules, "whisperx", _whisperx_falso())
    dados = diagnostico.diagnosticar()
    assert dados["cuda"] is True
    assert dados["device"] == "NVIDIA GeForce RTX 3070"
    assert dados["ok"] is True


def test_diagnosticar_nao_quebra_se_get_device_name_estourar(monkeypatch, sem_ffmpeg_real) -> None:
    torch = _torch_falso(cuda=True)

    def explode(indice):
        raise RuntimeError("driver antigo")

    torch.cuda.get_device_name = explode
    monkeypatch.setitem(sys.modules, "torch", torch)
    monkeypatch.setitem(sys.modules, "whisperx", _whisperx_falso())
    dados = diagnostico.diagnosticar()
    assert dados["cuda"] is True
    assert dados["device"] == "GPU", "sem o nome da placa, ainda assim é GPU"


def test_diagnosticar_explica_em_portugues_quando_o_whisperx_nao_carrega(
        monkeypatch, sem_ffmpeg_real) -> None:
    monkeypatch.setitem(sys.modules, "torch", _torch_falso(cuda=False))
    # sys.modules[x] = None faz `import x` levantar ImportError — é o jeito
    # determinístico de simular "não está instalado" mesmo numa máquina que
    # tenha o pacote de verdade.
    monkeypatch.setitem(sys.modules, "whisperx", None)
    dados = diagnostico.diagnosticar()
    assert dados["ok"] is False
    assert dados["whisperx"] is None
    assert dados["torch"] == "2.13.0", "torch carregou: isso é informação, não some"
    assert dados["motivo"].startswith("a Narrativa está instalada, mas o motor de fala")
    assert "stack" not in dados["motivo"].lower() and "\n" not in dados["motivo"]


def test_diagnosticar_avisa_quando_falta_ffmpeg(monkeypatch) -> None:
    monkeypatch.setitem(sys.modules, "torch", _torch_falso(cuda=False))
    monkeypatch.setitem(sys.modules, "whisperx", _whisperx_falso())
    monkeypatch.setattr(diagnostico, "_tem_ffmpeg", lambda: False)
    dados = diagnostico.diagnosticar()
    assert dados["ffmpeg"] is False
    assert "ffmpeg" in dados["motivo"]


def test_main_sai_zero_mesmo_se_o_diagnostico_explodir(monkeypatch, capsys) -> None:
    def explode():
        raise RuntimeError("disco sumiu")

    monkeypatch.setattr(diagnostico, "diagnosticar", explode)
    assert diagnostico.main([]) == 0
    capturado = capsys.readouterr()
    linhas = [l for l in capturado.out.splitlines() if l.strip()]
    assert len(linhas) == 1
    dados = json.loads(linhas[0])
    assert dados["ok"] is False and "disco sumiu" in dados["motivo"]




# ===================================================================
#  D1 — o doctor reaproveita o diagnóstico
# ===================================================================

class _Saida:
    def __init__(self, stdout: str) -> None:
        self.stdout = stdout
        self.stderr = ""
        self.returncode = 0


def test_doctor_roda_o_diagnostico_na_venv_resolvida_com_limite(monkeypatch, tmp_path) -> None:
    script = tmp_path / "brain" / "narrativa" / "diagnostico.py"
    script.parent.mkdir(parents=True)
    script.write_text("# só precisa existir", encoding="utf-8")
    visto = {}

    def falso_run(cmd, **kwargs):
        visto["cmd"] = list(cmd)
        visto["timeout"] = kwargs.get("timeout")
        return _Saida('{"ok": true, "torch": "2.13.0", "cuda": false, "device": "CPU"}\n')

    monkeypatch.setattr(doctor.subprocess, "run", falso_run)
    dados = doctor._diagnostico_do_motor(str(tmp_path), r"C:\venv\Scripts\python.exe")
    assert dados["torch"] == "2.13.0"
    assert visto["cmd"][0] == r"C:\venv\Scripts\python.exe", (
        "tem que rodar no interpretador da Narrativa, não no do cérebro"
    )
    assert visto["cmd"][1] == str(script)
    assert visto["timeout"] == doctor.SEGUNDOS_DIAGNOSTICO_NARRATIVA == 20


def test_doctor_nao_trava_se_o_diagnostico_demorar(monkeypatch, tmp_path) -> None:
    script = tmp_path / "brain" / "narrativa" / "diagnostico.py"
    script.parent.mkdir(parents=True)
    script.write_text("# só precisa existir", encoding="utf-8")

    def demora(cmd, **kwargs):
        raise subprocess.TimeoutExpired(cmd, kwargs.get("timeout") or 20)

    monkeypatch.setattr(doctor.subprocess, "run", demora)
    assert doctor._diagnostico_do_motor(str(tmp_path), "python.exe") is None


def test_doctor_ignora_saida_que_nao_e_json(monkeypatch, tmp_path) -> None:
    script = tmp_path / "brain" / "narrativa" / "diagnostico.py"
    script.parent.mkdir(parents=True)
    script.write_text("# só precisa existir", encoding="utf-8")
    monkeypatch.setattr(doctor.subprocess, "run",
                        lambda cmd, **k: _Saida("Traceback (most recent call last)\n"))
    assert doctor._diagnostico_do_motor(str(tmp_path), "python.exe") is None


def test_doctor_diz_torch_e_cpu_quando_o_motor_responde() -> None:
    linha = doctor.julgar_narrativa({
        "existe": True,
        "caminho": r"C:\Users\x\AppData\Local\DECUPA.VIDEO\current\.venv-narrativa\Scripts\python.exe",
        "motor": {"ok": True, "torch": "2.13.0", "cuda": False, "device": "CPU"},
    })
    assert linha["estado"] == doctor.OK
    assert "instalada em" in linha["achado"]
    assert "torch 2.13.0" in linha["achado"]
    assert linha["achado"].endswith("CPU")


def test_doctor_diz_gpu_quando_ha_cuda() -> None:
    linha = doctor.julgar_narrativa({
        "existe": True, "caminho": "X",
        "motor": {"ok": True, "torch": "2.13.0", "cuda": True,
                  "device": "NVIDIA GeForce RTX 3070"},
    })
    assert linha["achado"].endswith("GPU")


def test_doctor_mantem_o_texto_de_antes_sem_diagnostico() -> None:
    linha = doctor.julgar_narrativa({"existe": True, "caminho": "X"})
    assert linha["estado"] == doctor.OK
    assert linha["achado"] == "instalada em X"


def test_doctor_conta_quando_o_motor_esta_instalado_mas_nao_carrega() -> None:
    linha = doctor.julgar_narrativa({
        "existe": True, "caminho": "X",
        "motor": {"ok": False, "torch": "2.13.0", "cuda": False, "device": "CPU",
                  "motivo": "a Narrativa está instalada, mas o motor de fala "
                            "(whisperx) não carregou: ImportError: DLL"},
    })
    assert "whisperx" in linha["achado"], (
        "python.exe existir não é a mesma coisa que o motor funcionar"
    )
