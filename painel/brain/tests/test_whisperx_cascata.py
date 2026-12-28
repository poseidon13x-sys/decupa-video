# -*- coding: utf-8 -*-
"""F2.2 — WhisperX na produção: cascata cuda/float16 → cuda/int8_float16 →
cpu/int8, lote 8 → 4 sem memória (ou com < 6 GB livres), modelo de transcrição
LIBERADO antes do alinhamento. Tudo com dublês: nenhuma GPU é tocada."""
import json
import os

from brain.narrativa import asr as ASR
from brain.tests.asr_fakes import EmitirMemoria, TorchFalso, WhisperXFalso, wav

GB = 1024 ** 3


def _lote(tmp_path, n=1):
    aud, trd = tmp_path / "audio", tmp_path / "transcripts"
    aud.mkdir()
    trd.mkdir()
    fontes = []
    for i in range(n):
        fid = "F%d" % (i + 1)
        wav(aud / ("%s.wav" % fid), valor=i + 1)
        fontes.append({"id": fid, "src": fid, "original": "G:/x/%s.MOV" % fid})
    return fontes, str(aud), str(trd)


def _rodar(tmp_path, wx, torch, n=1):
    fontes, aud, trd = _lote(tmp_path, n)
    emitir = EmitirMemoria()
    rel = ASR.transcrever_lote(fontes, aud, trd, modo="whisperx", emitir=emitir,
                               cache_dir=str(tmp_path / "cache"), whisperx_mod=wx,
                               torch_mod=torch)
    return rel, emitir, trd


def _transcricoes(wx):
    return [e for e in wx.eventos if e[0] == "transcribe"]


def test_float16_falhando_cai_para_int8_float16(tmp_path):
    eventos = []
    wx, torch = WhisperXFalso(eventos), TorchFalso(eventos=eventos)
    wx.falhas_carregar[("cuda", "float16")] = RuntimeError("float16 não suportado")
    rel, emitir, trd = _rodar(tmp_path, wx, torch)
    assert [e for e in eventos if e[0] == "load_model"] == [
        ("load_model", "cuda", "float16"), ("load_model", "cuda", "int8_float16")]
    tr = json.load(open(os.path.join(trd, "F1.transcript.json"), encoding="utf-8"))
    assert (tr["device"], tr["compute"]) == ("cuda", "int8_float16")
    assert rel["por_audio"]["F1"]["compute"] == "int8_float16"
    assert any("tentando cuda/int8_float16" in l for l in emitir.com("AVISO "))


def test_toda_gpu_falhando_termina_na_cpu(tmp_path):
    eventos = []
    wx, torch = WhisperXFalso(eventos), TorchFalso(eventos=eventos)
    wx.falhas_carregar[("cuda", "float16")] = RuntimeError("CUDA driver")
    wx.falhas_carregar[("cuda", "int8_float16")] = RuntimeError("CUDA driver")
    rel, _e, trd = _rodar(tmp_path, wx, torch)
    tr = json.load(open(os.path.join(trd, "F1.transcript.json"), encoding="utf-8"))
    assert (tr["device"], tr["compute"]) == ("cpu", "int8")
    assert ("align", "cpu") in eventos


def test_sem_memoria_no_lote_8_tenta_lote_4_na_mesma_placa(tmp_path):
    eventos = []
    wx, torch = WhisperXFalso(eventos), TorchFalso(eventos=eventos)
    wx.falhas_transcrever[("cuda", "float16", 8)] = RuntimeError("CUDA out of memory")
    rel, _e, trd = _rodar(tmp_path, wx, torch)
    assert _transcricoes(wx) == [("transcribe", "cuda", "float16", 8),
                                 ("transcribe", "cuda", "float16", 4)]
    assert rel["por_audio"]["F1"]["compute"] == "float16"


def test_pouca_vram_livre_ja_comeca_no_lote_4(tmp_path):
    wx, torch = WhisperXFalso(), TorchFalso(livre=5 * GB)
    _rodar(tmp_path, wx, torch)
    assert _transcricoes(wx) == [("transcribe", "cuda", "float16", 4)]


def test_sem_cuda_vai_direto_para_cpu_int8(tmp_path):
    wx = WhisperXFalso()
    _rodar(tmp_path, wx, TorchFalso(cuda=False))
    assert [e for e in wx.eventos if e[0] == "load_model"] == [("load_model", "cpu", "int8")]
    # sem torch nenhum (runtime só CPU sem torch importável): a mesma coisa
    (tmp_path / "b").mkdir()
    wx2 = WhisperXFalso()
    _rodar(tmp_path / "b", wx2, None)
    assert [e for e in wx2.eventos if e[0] == "load_model"] == [("load_model", "cpu", "int8")]


def test_modelo_liberado_antes_do_alinhamento(tmp_path):
    eventos = []
    wx, torch = WhisperXFalso(eventos), TorchFalso(eventos=eventos)
    _rodar(tmp_path, wx, torch, n=2)
    ultimo_asr = max(i for i, e in enumerate(eventos) if e[0] == "transcribe")
    carga_alinhador = next(i for i, e in enumerate(eventos)
                           if isinstance(e, tuple) and e[0] == "load_align_model")
    assert "empty_cache" in eventos[ultimo_asr:carga_alinhador], eventos
    # modelo de transcrição carregado UMA vez para o lote inteiro
    assert len([e for e in eventos if isinstance(e, tuple) and e[0] == "load_model"]) == 1


def test_alinhamento_na_gpu_falhando_segue_na_cpu(tmp_path):
    eventos = []
    wx, torch = WhisperXFalso(eventos), TorchFalso(eventos=eventos)
    wx.falhas_alinhar["cuda"] = RuntimeError("CUDA out of memory")
    rel, emitir, trd = _rodar(tmp_path, wx, torch)
    assert ("align", "cpu") in eventos
    assert rel["contagem"]["whisperx"] == 1
    assert os.path.exists(os.path.join(trd, "F1.transcript.json"))


def test_cascata_esgotada_vira_erro(tmp_path):
    wx, torch = WhisperXFalso(), TorchFalso()
    for nivel in ASR.CASCATA:
        wx.falhas_carregar[nivel] = RuntimeError("quebrado")
    rel, emitir, trd = _rodar(tmp_path, wx, torch)
    assert rel["contagem"]["erro"] == 1
    assert emitir.fontes()[0]["estado"] == "erro"


def test_cascata_e_lote_inicial_puros():
    assert ASR.cascata(None) == [("cpu", "int8")]
    assert ASR.cascata(TorchFalso()) == list(ASR.CASCATA)
    assert ASR.lote_inicial(TorchFalso(livre=7 * GB), "cuda") == 8
    assert ASR.lote_inicial(TorchFalso(livre=5 * GB), "cuda") == 4
    assert ASR.lote_inicial(TorchFalso(livre=1 * GB), "cpu") == 8
