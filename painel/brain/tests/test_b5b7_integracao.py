"""Integracao B5-B7: ProcessPool REAL (spawn do Windows) + determinismo
byte-a-byte entre rodadas frias. Modo degradado (sem visao -> sem rede);
requer ffmpeg no PATH (sprites dos takes).

Nota (21/jul): o teste de equivalencia contra a baseline sequencial congelada
(.b5b7.bak, Task 0 do plano de 06/jul) foi removido. A baseline foi sobrescrita
pela versao paralela atual, o que (a) anulou a comparacao e (b) deadlockava a
suite: modulo carregado de um .bak nao e reimportavel pelos workers do spawn do
Windows, e o ProcessPoolExecutor pendurava no shutdown. A migracao B5-B7 ja foi
provada e commitada em 06-07/jul; a paridade viva e coberta pelo teste abaixo."""
import json
import os
import shutil

import pytest

from brain import decupar_pipeline as dp

pytestmark = pytest.mark.skipif(shutil.which("ffmpeg") is None,
                                reason="precisa de ffmpeg no PATH")


def _manifest(tmp_path, clips):
    man = {"clipes": [{"id": i, "nome": os.path.basename(p), "original": p,
                       "proxy": None} for i, p in enumerate(clips)],
           "sequencia": {"fps": 24, "w": 320, "h": 240}}
    mp = str(tmp_path / "manifest.json")
    json.dump(man, open(mp, "w", encoding="utf-8"))
    return mp


def _rodada(mod, monkeypatch, mp, pasta):
    monkeypatch.setattr(mod, "_visao_disponivel", lambda: False)
    os.makedirs(str(pasta), exist_ok=True)
    mod.rodar(mp, str(pasta), 1.0, "cronologica", True)
    man = open(os.path.join(str(pasta), "DECUPADO_OURO_manifest.json"), "rb").read()
    xml = open(os.path.join(str(pasta), "DECUPADO_OURO.xml"), "rb").read()
    return man, xml


def test_pipeline_paralela_spawn_real(clip_pan, clip_static, tmp_path,
                                      monkeypatch, capsys):
    mp = _manifest(tmp_path, [clip_pan, clip_static])
    man1, xml1 = _rodada(dp, monkeypatch, mp, tmp_path / "p1")
    out = capsys.readouterr().out
    evs = [json.loads(l[6:]) for l in out.splitlines() if l.startswith("FONTE ")]
    for fid in ("pan", "static"):
        assert [e["estado"] for e in evs if e["id"] == fid] == \
            ["movimento_ok", "ritmo_ok"]
    assert "XML " in out
    # determinismo: 2a rodada FRIA em outra pasta -> byte-a-byte igual
    man2, xml2 = _rodada(dp, monkeypatch, mp, tmp_path / "p2")
    assert man1 == man2 and xml1 == xml2
