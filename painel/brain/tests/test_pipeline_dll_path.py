# -*- coding: utf-8 -*-
"""F2.2 — `torch\\lib` no INÍCIO do PATH junto do `os.add_dll_directory`.

O ctranslate2 (WhisperX) traz o cuDNN mas não o cuBLAS; o cuBLAS vem das DLLs
do torch e é carregado por nome — só `add_dll_directory` não basta. O pipeline
de produção e o `n1_transcrever.py` usam o MESMO `asr.preparar_dlls_torch`."""
import os
import sys
import types
from pathlib import Path

import pytest

from brain.narrativa import asr as ASR

RAIZ = Path(__file__).resolve().parents[2]


def _torch_falso(tmp_path):
    pacote = tmp_path / "site" / "torch"
    (pacote / "lib").mkdir(parents=True)
    (pacote / "__init__.py").write_text("", encoding="utf-8")
    return types.SimpleNamespace(__file__=str(pacote / "__init__.py")), str(pacote / "lib")


def test_lib_do_torch_vai_para_o_inicio_do_path_sem_duplicar(tmp_path, monkeypatch):
    torch, lib = _torch_falso(tmp_path)
    adicionados = []
    monkeypatch.setattr(os, "add_dll_directory", adicionados.append, raising=False)
    monkeypatch.setenv("PATH", os.pathsep.join([r"C:\Windows", lib, r"C:\outro"]))
    assert ASR.preparar_dlls_torch(torch) == str(Path(lib).resolve())
    partes = os.environ["PATH"].split(os.pathsep)
    assert os.path.normcase(partes[0]) == os.path.normcase(str(Path(lib).resolve()))
    normal = [os.path.normcase(os.path.normpath(p)) for p in partes]
    assert normal.count(os.path.normcase(os.path.normpath(lib))) == 1
    ASR.preparar_dlls_torch(torch)
    assert os.environ["PATH"].split(os.pathsep).__len__() == len(partes)
    assert adicionados and os.path.normcase(adicionados[0]) == os.path.normcase(
        str(Path(lib).resolve()))


def test_sem_torch_nao_mexe_no_path(tmp_path, monkeypatch):
    monkeypatch.setenv("PATH", "X")
    sem_lib = types.SimpleNamespace(__file__=str(tmp_path / "torch" / "__init__.py"))
    assert ASR.preparar_dlls_torch(sem_lib) is None
    assert os.environ["PATH"] == "X"


@pytest.mark.skipif(os.name != "nt", reason="add_dll_directory só existe no Windows")
def test_add_dll_directory_de_verdade_aceita_a_pasta(tmp_path, monkeypatch):
    torch, lib = _torch_falso(tmp_path)
    monkeypatch.setenv("PATH", os.environ.get("PATH", ""))
    assert ASR.preparar_dlls_torch(torch)


@pytest.mark.parametrize("arquivo", ["brain/narrativa/pipeline_narrativa.py",
                                     "brain/narrativa/n1_transcrever.py"])
def test_os_dois_transcritores_usam_o_mesmo_preparo(arquivo):
    fonte = (RAIZ / arquivo).read_text(encoding="utf-8")
    assert "preparar_dlls_torch(torch)" in fonte
    # o add_dll_directory solto (sem PATH) não pode voltar
    assert "os.add_dll_directory(" not in fonte
