# -*- coding: utf-8 -*-
"""Testes do acabamento de áudio (ducking/nivelar/aparar).

Roda com:  py -3.12 -m pytest brain/editar/test_audio_acabamento.py -q
(o teste real de VAD é pesado — só roda com AUDIO_VAD_TEST=1 no ambiente).
"""
import json
import os
import pathlib
import subprocess

import pytest

from brain.editar.audio_acabamento import (
    mesclar_blocos, gerar_keyframes, ganho_para_alvo, cortes_de_vaos,
    calcular_ducking, calcular_nivelar, _cfg_ducking, _vad_wav,
    REDUCAO_DB, RAMPA_ANTES, OVERSHOOT, SUBIDA_S,
)

_ROOT = pathlib.Path(__file__).resolve().parents[2]


# ------------------------------------------------------------ helpers de mesa --

def _tempos(kfs):
    return [k["t"] for k in kfs]


def _dbs(kfs):
    return [k["db"] for k in kfs]


def _crescente(kfs):
    ts = _tempos(kfs)
    return all(b > a for a, b in zip(ts, ts[1:]))


def _fake_projeto(tmp, takes, clip_ini=100.0, clip_dur=200.0, src="S1",
                  cam_wav="C:/fake/musica.wav", mus_id="MUS"):
    """Monta manifest+vibe+timeline sintéticos com N takes de fala num clipe.

    takes = [(in, out), ...] em tempo de ORIGINAL; clipe começa em clip_ini na
    timeline com inPoint=0, então timeline_t = clip_ini + in."""
    path = "C:/fake/a.mov"
    manifest = {
        "originais": {src: path},
        "takes": [{"src": src, "in": a, "out": b, "pilha": "ouro"} for a, b in takes],
    }
    mpath = tmp / "DECUPADO_FALA_manifest.json"
    mpath.write_text(json.dumps(manifest), encoding="utf-8")
    vibe = {
        "camadas": [{"fonteAudio": cam_wav, "clipeMusicaNodeId": mus_id}],
        "decupagens": {"fala": str(mpath)},
        "config": {},
    }
    timeline = {
        "video": [{"track": 0, "nodeId": "V1", "path": path,
                   "start": clip_ini, "end": clip_ini + clip_dur, "inPoint": 0.0}],
        "audio": [{"track": 0, "nodeId": mus_id, "path": cam_wav,
                   "start": 0.0, "end": clip_ini + clip_dur + 100.0, "inPoint": 0.0}],
    }
    return vibe, timeline


# =============================================================== ASSINATURA ====

def test_mesclar_vao_curto_une():
    # vão de 1 s (< 2,0) => 1 platô só
    assert mesclar_blocos([(10, 12), (13, 15)], 2.0) == [(10.0, 15.0)]


def test_mesclar_vao_longo_separa():
    # vão de 4 s (>= 2,0) => 2 blocos
    assert mesclar_blocos([(10, 12), (16, 18)], 2.0) == [(10.0, 12.0), (16.0, 18.0)]


def test_mesclar_sobreposto_e_desordenado():
    assert mesclar_blocos([(16, 18), (10, 13), (12, 14)], 2.0) == [(10.0, 14.0), (16.0, 18.0)]


def test_quatro_keyframes_por_bloco_na_assinatura():
    kfs = gerar_keyframes([(10.0, 15.0)], REDUCAO_DB, RAMPA_ANTES, OVERSHOOT, SUBIDA_S)
    assert len(kfs) == 4
    assert _tempos(kfs) == [7.5, 10.3, 15.0, 16.5]     # -2,5 antes / +0,3 depois / fim / +1,5
    assert _dbs(kfs) == [0.0, REDUCAO_DB, REDUCAO_DB, 0.0]
    assert _crescente(kfs)                              # lineares, tempos crescentes


def test_vao_curto_um_plato_vao_longo_dois_platos():
    # 2 falas com vão 1 s => 1 platô (2 keyframes no fundo)
    b1 = mesclar_blocos([(10, 12), (13, 15)], 2.0)
    k1 = gerar_keyframes(b1, REDUCAO_DB, RAMPA_ANTES, OVERSHOOT, SUBIDA_S)
    assert sum(1 for d in _dbs(k1) if d == REDUCAO_DB) == 2
    # 2 falas com vão 4 s => 2 platôs (4 keyframes no fundo)
    b2 = mesclar_blocos([(10, 12), (16, 18)], 2.0)
    k2 = gerar_keyframes(b2, REDUCAO_DB, RAMPA_ANTES, OVERSHOOT, SUBIDA_S)
    assert sum(1 for d in _dbs(k2) if d == REDUCAO_DB) == 4
    assert _crescente(k2)


def test_clamp_blocos_proximos_nao_cruzam():
    # 2 blocos separados mas PERTO (vão 2,5 s): não pode cruzar; sobe só um pouco
    kfs = gerar_keyframes([(10.0, 12.0), (14.5, 16.5)],
                          REDUCAO_DB, RAMPA_ANTES, OVERSHOOT, SUBIDA_S)
    assert _crescente(kfs)                              # nenhum keyframe cruza
    assert sum(1 for d in _dbs(kfs) if d == REDUCAO_DB) == 4   # os 2 platôs ficam
    # existe um entalhe parcial entre os platôs (não volta a 0 no meio do vão)
    entre = [k for k in kfs if 12.0 < k["t"] < 14.5]
    assert entre and all(REDUCAO_DB < k["db"] < 0.0 for k in entre)


def test_clamp_nas_bordas_da_musica():
    # descida começaria em 1-2,5 = -1,5; prende em t_min=0
    kfs = gerar_keyframes([(1.0, 3.0)], REDUCAO_DB, RAMPA_ANTES, OVERSHOOT, SUBIDA_S,
                          t_min=0.0, t_max=10.0)
    assert kfs[0]["t"] == 0.0
    assert all(0.0 <= k["t"] <= 10.0 for k in kfs)


def test_config_da_memoria_sobrescreve_defaults():
    vibe = {"config": {"ducking": {"reducao_db": -8, "rampa_s": 1.0,
                                    "merge_gap_s": 3.0, "overshoot_s": 0.1,
                                    "subida_s": 0.5}}}
    c = _cfg_ducking(vibe)
    assert c == {"reducao_db": -8.0, "rampa_antes": 1.0, "overshoot": 0.1,
                 "subida": 0.5, "merge_gap": 3.0}
    kfs = gerar_keyframes([(10.0, 12.0)], c["reducao_db"], c["rampa_antes"],
                          c["overshoot"], c["subida"])
    assert _tempos(kfs) == [9.0, 10.1, 12.0, 12.5]
    assert _dbs(kfs) == [0.0, -8.0, -8.0, 0.0]


# ===================================================== nivelar / aparar (puros) ==

def test_ganho_para_alvo_com_clamp():
    assert ganho_para_alvo(-21.0, -16.0) == 5.0           # sobe 5 dB
    assert ganho_para_alvo(-3.0, -16.0) == -10.0          # -13 travado em -10
    assert ganho_para_alvo(-40.0, -16.0) == 10.0          # +24 travado em +10


def test_cortes_de_vaos_so_pausa_longa_em_tempo_de_timeline():
    vaos = [
        {"start": 0.0, "end": 0.5, "dur": 0.5, "classe": "respiro"},
        {"start": 3.0, "end": 5.0, "dur": 2.0, "classe": "pausa_longa"},
        {"start": 8.0, "end": 8.05, "dur": 0.05, "classe": "micro"},
    ]
    assert cortes_de_vaos(vaos, clip_start=100.0) == [(103.0, 105.0)]


# ============================================ E2E sintético (manifest -> timeline) ==

def test_ducking_e2e_manifest_vao_curto_um_bloco(tmp_path):
    # 2 takes com vão 1 s no mesmo clipe => 1 platô só
    vibe, timeline = _fake_projeto(tmp_path, [(10, 12), (13, 15)])
    res, resumo = calcular_ducking(vibe, timeline, str(tmp_path), forcar="manifest")
    assert res["alvoNodeId"] == "MUS"
    assert resumo["fonte"] == "manifest" and resumo["blocos"] == 1
    assert sum(1 for k in res["keyframes"] if k["db"] == REDUCAO_DB) == 2
    assert _crescente(res["keyframes"])
    # bloco mapeado: fala 10-15 no original -> 110-115 na timeline (clip começa em 100)
    assert res["keyframes"][0]["t"] == pytest.approx(110.0 - RAMPA_ANTES)


def test_ducking_e2e_manifest_vao_longo_dois_blocos(tmp_path):
    vibe, timeline = _fake_projeto(tmp_path, [(10, 12), (16, 18)])
    res, resumo = calcular_ducking(vibe, timeline, str(tmp_path), forcar="manifest")
    assert resumo["blocos"] == 2
    assert sum(1 for k in res["keyframes"] if k["db"] == REDUCAO_DB) == 4
    assert _crescente(res["keyframes"])


def test_ducking_alvo_preso_na_borda_do_clipe_de_musica(tmp_path):
    # fala logo no começo do clipe de música -> 1º keyframe não fica negativo
    vibe, timeline = _fake_projeto(tmp_path, [(1, 3)], clip_ini=0.0)
    res, _ = calcular_ducking(vibe, timeline, str(tmp_path), forcar="manifest")
    assert res["keyframes"][0]["t"] >= 0.0


# ============================================================ RMS/nivelar (ffmpeg) ==

@pytest.fixture
def sine_wav(tmp_path):
    """WAV de 1 s (senoide 1 kHz, RMS ~ -21 dBFS) gerado pelo ffmpeg."""
    p = tmp_path / "sine.wav"
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                    "-f", "lavfi", "-i", "sine=frequency=1000:duration=1",
                    "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(p)],
                   check=True, timeout=120)
    return p


def test_nivelar_e2e_mede_rms_e_clampa(tmp_path, sine_wav):
    # manifest aponta o WAV como take de fala -> nivelar mede RMS e calcula ganho
    manifest = {"originais": {"S": str(sine_wav)},
                "takes": [{"src": "S", "in": 0.0, "out": 1.0, "pilha": "ouro"}]}
    mpath = tmp_path / "man.json"
    mpath.write_text(json.dumps(manifest), encoding="utf-8")
    vibe = {"camadas": [{"fonteAudio": "C:/fake/song.wav", "clipeMusicaNodeId": "M"}],
            "decupagens": {"fala": str(mpath)}, "config": {"nivelar_alvo_db": -16}}
    timeline = {
        "video": [{"nodeId": "C1", "path": str(sine_wav),
                   "start": 0.0, "end": 1.0, "inPoint": 0.0}],
        "audio": [{"nodeId": "M", "path": "C:/fake/song.wav",
                   "start": 0.0, "end": 5.0, "inPoint": 0.0}],
    }
    res, resumo = calcular_nivelar(vibe, timeline, str(tmp_path), forcar="manifest")
    assert resumo["fonte"] == "manifest"
    assert len(res["ganhos"]) == 1
    g = res["ganhos"][0]
    assert g["nodeId"] == "C1"
    assert -10.0 <= g["db"] <= 10.0
    assert g["db"] == pytest.approx(5.0, abs=2.0)   # alvo -16 vs RMS ~ -21


# ================================================ smoke com o manifest REAL do repo ==

_MANIFEST_REAL = _ROOT / "narrativa_work" / "saida_teste" / "DECUPADO_FALA_manifest.json"


@pytest.mark.skipif(not _MANIFEST_REAL.exists(), reason="manifest real ausente")
def test_smoke_ducking_manifest_real(tmp_path):
    man = json.loads(_MANIFEST_REAL.read_text(encoding="utf-8"))
    orig = man["originais"]
    # maior 'out' por src pra dimensionar cada clipe de vídeo (cobre os takes)
    max_out = {}
    for t in man["takes"]:
        max_out[t["src"]] = max(max_out.get(t["src"], 0.0), t["out"])
    video, base = [], 0.0
    for i, (src, path) in enumerate(orig.items()):
        dur = max_out.get(src, 60.0) + 5.0
        video.append({"nodeId": f"V{i}", "path": path,
                      "start": base, "end": base + dur, "inPoint": 0.0})
        base += dur + 10.0
    timeline = {"video": video,
                "audio": [{"nodeId": "MUS", "path": "C:/fake/song.wav",
                           "start": 0.0, "end": base + 100.0, "inPoint": 0.0}]}
    vibe = {"camadas": [{"fonteAudio": "C:/fake/song.wav", "clipeMusicaNodeId": "MUS"}],
            "decupagens": {"fala": str(_MANIFEST_REAL)}, "config": {}}
    res, resumo = calcular_ducking(vibe, timeline, str(tmp_path), forcar="manifest")
    assert res["alvoNodeId"] == "MUS"
    assert resumo["fonte"] == "manifest"
    assert res["keyframes"], "manifest real deveria produzir keyframes de ducking"
    assert _crescente(res["keyframes"])
    # todo keyframe é 0, a redução, ou um entalhe entre eles
    for k in res["keyframes"]:
        assert REDUCAO_DB <= k["db"] <= 0.0


# ===================================================== VAD real (pesado, opt-in) ==

@pytest.mark.skipif(os.environ.get("AUDIO_VAD_TEST") != "1",
                    reason="VAD pesado — rode com AUDIO_VAD_TEST=1")
def test_vad_subprocess_estrutura(sine_wav):
    vad = _vad_wav(str(sine_wav))
    assert vad is not None
    assert set(vad) >= {"fala", "dur", "vaos"}
    assert isinstance(vad["fala"], list)
