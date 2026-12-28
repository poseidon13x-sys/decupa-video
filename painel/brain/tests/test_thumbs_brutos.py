# -*- coding: utf-8 -*-
"""Modo 1 frame do thumbs_brutos (fix 2026-07-11: thumbnail do passo 1
'marque o que e FALA' — projeto virgem, antes dos proxies/decupagem)."""
import json

from brain.visao import thumbs_brutos


def _manifest(tmp_path, dur):
    src = tmp_path / "C0001.MP4"
    src.write_bytes(b"x")                      # so precisa existir no disco
    man = {"clipes": [{"id": 0, "nome": "C0001", "original": str(src),
                       "proxy": None, "in_origem": 0, "out_origem": dur}]}
    mp = tmp_path / "man.json"
    mp.write_text(json.dumps(man), encoding="utf-8")
    return mp


def _fake_frame(chamadas):
    def fake(src, t, png, w=320):
        chamadas.append({"src": src, "t": t, "png": png, "w": w})
        open(png, "wb").write(b"jpg")
    return fake


def test_frames_1_nao_pula_duracao_zerada(tmp_path, monkeypatch, capsys):
    """out_origem=0 (bin recem-importada) ganhava skip silencioso — no modo
    1f a thumb sai mesmo assim (frame em ~1s) e o THUMB e emitido."""
    chamadas = []
    monkeypatch.setattr(thumbs_brutos, "frame_unico", _fake_frame(chamadas))
    thumbs_brutos.rodar(str(_manifest(tmp_path, 0)), str(tmp_path), 1, 4, 320)
    assert len(chamadas) == 1
    assert chamadas[0]["t"] == 1.0
    assert chamadas[0]["png"].endswith("_1f.jpg")   # cache proprio, nao conflita
    out = capsys.readouterr().out
    assert 'THUMB {"id": 0' in out and '"frames": 1' in out


def test_frames_1_frame_em_1s_ou_10pct(tmp_path, monkeypatch):
    chamadas = []
    monkeypatch.setattr(thumbs_brutos, "frame_unico", _fake_frame(chamadas))
    thumbs_brutos.rodar(str(_manifest(tmp_path, 30)), str(tmp_path), 1, 4, 320)
    assert chamadas[0]["t"] == 3.0               # 10% de 30s (>1s), longe da borda


def test_frames_1_cache_reusa_sem_regerar(tmp_path, monkeypatch, capsys):
    chamadas = []
    monkeypatch.setattr(thumbs_brutos, "frame_unico", _fake_frame(chamadas))
    mp = _manifest(tmp_path, 30)
    thumbs_brutos.rodar(str(mp), str(tmp_path), 1, 4, 320)
    thumbs_brutos.rodar(str(mp), str(tmp_path), 1, 4, 320)   # 2a abertura
    assert len(chamadas) == 1                     # cache: 1 geracao so
    assert capsys.readouterr().out.count("THUMB ") == 2      # mas 2 emissoes


def test_modo_sprite_continua_pulando_dur_zero(tmp_path, monkeypatch, capsys):
    """o sprite 4x3 do pool de fala segue como era (dur<=0 pula)."""
    monkeypatch.setattr(thumbs_brutos, "montar_tile",
                        lambda *a, **k: (_ for _ in ()).throw(AssertionError("nao devia rodar")))
    thumbs_brutos.rodar(str(_manifest(tmp_path, 0)), str(tmp_path), 12, 4, 240)
    assert "THUMB" not in capsys.readouterr().out
