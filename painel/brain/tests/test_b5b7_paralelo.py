"""Unit B5-B7: knobs, eventos e pools (sem video real, sem rede)."""
import json
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from brain import decupar_pipeline as dp


def _linhas(cap, tag):
    return [json.loads(l[len(tag) + 1:]) for l in cap.splitlines()
            if l.startswith(tag + " ")]


# ---------------- knobs ----------------
def test_conc_default_e_env(monkeypatch):
    monkeypatch.delenv("DECUPAR_VLM_CONC", raising=False)
    assert dp._conc("DECUPAR_VLM_CONC", 4) == 4
    monkeypatch.setenv("DECUPAR_VLM_CONC", "9")
    assert dp._conc("DECUPAR_VLM_CONC", 4) == 9
    monkeypatch.setenv("DECUPAR_VLM_CONC", "0")
    assert dp._conc("DECUPAR_VLM_CONC", 4) == 4
    monkeypatch.setenv("DECUPAR_VLM_CONC", "banana")
    assert dp._conc("DECUPAR_VLM_CONC", 4) == 4


def test_vlm_conc_padrao_real_medido_em_duas_fases():
    fonte = Path(dp.__file__).read_text(encoding="utf-8")
    assert fonte.count('_conc("DECUPAR_VLM_CONC", 12)') == 2


def test_ffmpeg_sem_limita_concorrencia(monkeypatch):
    monkeypatch.setenv("DECUPAR_FFMPEG_CONC", "2")
    monkeypatch.setitem(dp._FFMPEG_SEM, "s", None)   # reseta o lazy-init
    pico = {"agora": 0, "max": 0}
    lk = threading.Lock()

    def usa(_):
        with dp._ffmpeg_sem():
            with lk:
                pico["agora"] += 1
                pico["max"] = max(pico["max"], pico["agora"])
            time.sleep(0.05)
            with lk:
                pico["agora"] -= 1

    with ThreadPoolExecutor(max_workers=6) as tp:
        list(tp.map(usa, range(6)))
    assert pico["max"] <= 2


# ---------------- eventos ----------------
def test_cid_formato():
    assert dp._cid("A001", 3.04) == "A001@3.0"
    assert dp._cid("B002", 10.0) == "B002@10.0"


def test_evento_fonte_formato(capsys):
    dp._evento_fonte("A001", "movimento_ok", 1234)
    dp._evento_fonte("A002", "erro")
    evs = _linhas(capsys.readouterr().out, "FONTE")
    assert evs[0] == {"id": "A001", "estado": "movimento_ok", "dt_ms": 1234}
    assert evs[1] == {"id": "A002", "estado": "erro"}


def test_emitir_cand_com_e_sem_sprite(tmp_path, capsys):
    c = {"src": "A001", "in": 3.0, "out": 7.5}
    full = tmp_path / "sprites" / "takes" / "A001_3.0.jpg"
    full.parent.mkdir(parents=True)
    full.write_bytes(b"jpg")
    dp._emitir_cand(str(tmp_path), "A001@3.0", c,
                    {"local": "salao", "sujeito": "casal", "balde": "hero"})
    dp._emitir_cand(str(tmp_path), "B002@1.0",
                    {"src": "B002", "in": 1.0, "out": 2.0}, None)
    evs = _linhas(capsys.readouterr().out, "CAND")
    assert evs[0] == {"cid": "A001@3.0", "src": "A001", "in": 3.0, "out": 7.5,
                      "local": "salao", "sujeito": "casal", "balde": "hero",
                      "sprite": "sprites/takes/A001_3.0.jpg"}
    assert evs[1]["sprite"] is None and evs[1]["balde"] is None


# ---------------- onda 2: _etiquetar_paralelo ----------------
def test_etiquetar_paralelo(capsys):
    cands = [{"src": "A", "in": float(i), "out": float(i) + 2.0} for i in range(5)]

    def tag_fn(c):
        if c["in"] == 3.0:
            raise RuntimeError("boom")
        if c["in"] == 4.0:
            return None                      # modo degradado
        return {"local": "salao", "n": c["in"]}

    emitidos = []
    tags = dp._etiquetar_paralelo(cands, tag_fn,
                                  lambda cid, c, t: emitidos.append((cid, t)), 3)
    assert set(tags) == {"A@0.0", "A@1.0", "A@2.0"}
    assert len(emitidos) == 5                # 1 por candidato, mesmo falha/None
    out = capsys.readouterr().out
    ks = [int(l.split()[1].split("/")[0]) for l in out.splitlines()
          if l.startswith("PROGRESS ")]
    assert max(ks) == 5 and len(ks) == 6     # 0..5 de 5
    progresso = [l for l in out.splitlines() if l.startswith("PROGRESS ")]
    assert all(l.endswith("analisando takes com IA") for l in progresso)
    assert "AVISO tag A@3.0" in out


def test_etiquetar_paralelo_vazio(capsys):
    assert dp._etiquetar_paralelo([], lambda c: None, None, 4) == {}
    assert capsys.readouterr().out == "PROGRESS 0/0 analisando takes com IA\n"


# ---------------- onda 1: workers ----------------
def _fl_fake():
    return {"fps": 30.0,
            "frames": [{"frame_index": 0, "magnitude": 1.0, "mean_h": 0.1,
                        "mean_v": 0.2, "divergence": 0.3, "blur": 100.0,
                        "region_magnitudes": [1.0, 2.0, 3.0]}]}


def test_mov_worker_retorna_e_nao_grava(monkeypatch, tmp_path):
    monkeypatch.setattr(dp, "_dur_fps", lambda p: (10.0, 30.0))
    monkeypatch.setattr(dp, "analisar_fluxo",
                        lambda p, flow_scale, target_fps: _fl_fake())
    monkeypatch.setattr(dp, "detectar_shots", lambda p, **_kwargs: [5.0])
    monkeypatch.setattr(dp, "montar_takes", lambda fl, shots, preset: [
        {"in": 0.0, "out": 4.0, "motion_type": "pan", "confidence": 0.9}])
    fid, serie, ent, dt = dp._mov_worker(
        {"id": "A", "analise": str(tmp_path / "a.mp4")}, {"corte_min_seg": 0.5})
    assert fid == "A"
    assert serie["fps_video"] == 30.0 and serie["mag"] == [1.0]
    assert ent["dur"] == 10.0 and ent["coalescer"] == [[0.0, 4.0]]
    assert ent["coalescer_mov"][0]["motion_type"] == "pan"
    assert isinstance(dt, int)
    assert list(tmp_path.iterdir()) == []    # worker NAO grava nada


def test_ritmo_worker_visao_ok(monkeypatch, tmp_path):
    tile = str(tmp_path / "A.jpg")
    monkeypatch.setattr(dp, "montar_tile",
                        lambda src, i, d, out, n, cols, cell_w: open(out, "wb").write(b"x"))
    monkeypatch.setattr(dp, "_visao_json",
                        lambda png, prompt, campos: {"n_takes": 7, "dur_tipica_s": 3.5})
    fid, ent, dt = dp._ritmo_worker("A", "src.mp4", 30.0, tile, True)
    assert (fid, ent) == ("A", {"n_takes": 7, "dur_tipica_s": 3.5})
    assert os.path.exists(tile)


def test_ritmo_worker_vlm_falha_cai_no_default(monkeypatch, tmp_path, capsys):
    tile = str(tmp_path / "A.jpg")
    open(tile, "wb").write(b"x")             # tile ja existe: nao chama ffmpeg
    def _boom(png, prompt, campos):
        raise RuntimeError("HTTP 500")
    monkeypatch.setattr(dp, "_visao_json", _boom)
    fid, ent, dt = dp._ritmo_worker("A", "src.mp4", 20.0, tile, True)
    assert ent == {"n_takes": 5, "dur_tipica_s": 4.0}   # max(1, round(20/4))
    assert "AVISO ritmo A" in capsys.readouterr().out


def test_ritmo_worker_degradado(tmp_path):
    fid, ent, dt = dp._ritmo_worker("A", "src.mp4", 8.0, str(tmp_path / "A.jpg"), False)
    assert ent == {"n_takes": 2, "dur_tipica_s": 4.0}


# ---------------- onda 1: orquestrador ----------------
@pytest.fixture
def onda1_env(monkeypatch, tmp_path):
    an = tmp_path / "analise"
    fsd = an / "flow_series"
    spd = tmp_path / "sprites"
    (spd / "ritmo").mkdir(parents=True)
    fsd.mkdir(parents=True)
    # ProcessPool -> ThreadPool: os fakes monkeypatchados ficam visiveis
    # (spawn re-importaria o modulo e perderia o patch)
    monkeypatch.setattr(dp, "ProcessPoolExecutor", ThreadPoolExecutor)
    monkeypatch.setattr(dp, "_mov_worker", lambda f, preset: (
        f["id"], {"t": [0.0]}, {"dur": 10.0, "fps": 30.0, "shots": [],
                                "coalescer": [[0.0, 5.0]], "coalescer_mov": []}, 7))
    monkeypatch.setattr(dp, "_ritmo_worker", lambda fid, analise, dur, tile, tv, janelas=None: (
        fid, {"n_takes": 2, "dur_tipica_s": 4.0}, 3))
    return {"fsd": str(fsd), "spd": str(spd),
            "fron_path": str(an / "fronteiras.json"),
            "vr_path": str(an / "visao_ritmo.json")}


def _fontes(*ids):
    return [{"id": i, "analise": i + ".mp4", "original": i + ".mp4", "proxy": None}
            for i in ids]


def test_onda1_fluxo_completo(onda1_env, capsys):
    fron, vis = {}, {}
    dp._onda1(_fontes("A", "B"), fron, vis, onda1_env["fron_path"],
              onda1_env["vr_path"], onda1_env["fsd"], onda1_env["spd"], {}, False)
    out = capsys.readouterr().out
    # escritor unico: JSONs compartilhados completos no disco
    assert set(json.load(open(onda1_env["fron_path"]))) == {"A", "B"}
    assert set(json.load(open(onda1_env["vr_path"]))) == {"A", "B"}
    assert os.path.exists(os.path.join(onda1_env["fsd"], "A.json"))
    # eventos: movimento_ok precede ritmo_ok POR FONTE
    evs = _linhas(out, "FONTE")
    for fid in ("A", "B"):
        assert [e["estado"] for e in evs if e["id"] == fid] == \
            ["movimento_ok", "ritmo_ok"]
    # PROGRESS: n = 2*fontes, comeca em 0 e chega em 4/4
    ks = [l.split()[1] for l in out.splitlines() if l.startswith("PROGRESS ")]
    assert ks[0] == "0/4" and ks[-1] == "4/4"


def test_onda1_resume_parcial(onda1_env, capsys):
    # A completa em cache; B com movimento em cache (falta so o ritmo)
    fron = {"A": {"dur": 10.0}, "B": {"dur": 10.0}}
    vis = {"A": {"n_takes": 1, "dur_tipica_s": 4.0}}
    open(os.path.join(onda1_env["fsd"], "A.json"), "w").write("{}")
    open(os.path.join(onda1_env["fsd"], "B.json"), "w").write("{}")
    dp._onda1(_fontes("A", "B"), fron, vis, onda1_env["fron_path"],
              onda1_env["vr_path"], onda1_env["fsd"], onda1_env["spd"], {}, False)
    evs = _linhas(capsys.readouterr().out, "FONTE")
    assert [e["estado"] for e in evs if e["id"] == "A"] == ["cache"]
    assert [e["estado"] for e in evs if e["id"] == "B"] == ["ritmo_ok"]
    assert vis["B"] == {"n_takes": 2, "dur_tipica_s": 4.0}


def test_onda1_falha_de_fonte_cancela_e_propaga(onda1_env, monkeypatch, capsys):
    def mov(f, preset):
        if f["id"] == "B":
            raise RuntimeError("video corrompido")
        time.sleep(0.05)
        return (f["id"], {"t": []}, {"dur": 1.0, "fps": 30.0, "shots": [],
                                     "coalescer": [], "coalescer_mov": []}, 1)
    monkeypatch.setattr(dp, "_mov_worker", mov)
    with pytest.raises(RuntimeError, match="fonte B"):
        dp._onda1(_fontes("A", "B", "C", "D"), {}, {}, onda1_env["fron_path"],
                  onda1_env["vr_path"], onda1_env["fsd"], onda1_env["spd"], {}, False)
    out = capsys.readouterr().out
    assert "ERRO fonte B" in out
    assert any(e == {"id": "B", "estado": "erro"} for e in _linhas(out, "FONTE"))
