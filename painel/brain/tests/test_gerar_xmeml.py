import json
import os
from brain.gerar_xmeml import gerar

_FX = os.path.join(os.path.dirname(__file__), "fixtures", "results_exemplo.json")


def _res():
    with open(_FX, encoding="utf-8") as f:
        return json.load(f)


def test_gera_xmeml_valido():
    xml = gerar(_res(), fps=24, seq_nome="DECUPADO")
    assert '<xmeml version="4">' in xml
    assert "254016000000" in xml
    assert "file://localhost/C:/mid/A.mov" in xml
    assert "_Proxy" not in xml
    assert xml.count("<track>") >= 2
    assert "Forest" in xml and "Rose" in xml


def test_sem_speed():
    xml = gerar(_res(), fps=24, seq_nome="DECUPADO")
    assert "<speed>" not in xml


def test_pproticks_corretos():
    # in=1.0s @24fps -> frame 24 -> pproTicksIn = 24/24 * TICKS = 254016000000
    xml = gerar(_res(), fps=24, seq_nome="DECUPADO")
    assert "<pproTicksIn>254016000000</pproTicksIn>" in xml


def test_sem_sequencia_nao_emite_format():
    # fallback: sem settings da mãe, o Premiere infere (comportamento antigo)
    xml = gerar(_res(), fps=24)
    assert "<format>" not in xml


def test_formato_e_resolucao_da_mae():
    res = _res()
    res["sequencia"] = {"w": 3840, "h": 2160, "par": 1.0, "fps": 24, "fields": 0}
    res["resolucoes"] = {"C:/mid/A.mov": [3840, 2160]}
    xml = gerar(res, fps=24)
    assert "<format><samplecharacteristics>" in xml
    # a mãe é 4K -> aparece na sequência E no <file> (não mais 1920x1080 cravado)
    assert "<width>3840</width><height>2160</height>" in xml
    assert "<width>1920" not in xml


def test_fps_da_mae_manda():
    res = _res()
    res["sequencia"] = {"w": 1920, "h": 1080, "par": 1.0, "fps": 30, "fields": 0}
    # passa 24, mas a mãe é 30 -> a timeline tem que sair 30
    xml = gerar(res, fps=24)
    assert "<timebase>30</timebase>" in xml
