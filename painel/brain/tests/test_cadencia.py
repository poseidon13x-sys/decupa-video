"""P0 — cadencia aprendida da distribuicao (nada de numero cravado)."""
from brain.of.cadencia import aprender_cadencia, deltas_preset


def test_mediana_e_percentis():
    # uma fonte com takes contiguos de duracao 1..11 -> mediana 6
    reg, t = {"S": []}, 0.0
    for d in range(1, 12):
        reg["S"].append((t, t + d))
        t += d
    cad = aprender_cadencia(reg)
    assert cad["mediana"] == 6.0
    assert cad["piso_fusao"] <= 2.0
    assert cad["limiar_longo"] >= 9.0


def test_aceita_estrutura_por_balde():
    reg = {"S": {"hero": [(0.0, 3.0)], "cobertura": [(3.0, 9.0)]}}
    cad = aprender_cadencia(reg)
    assert cad["mediana"] == 4.5  # mediana de {3,6}


def test_deltas_preset_mapeia_slicer():
    d = deltas_preset({"mediana": 3.5, "piso_fusao": 1.0, "limiar_longo": 9.0})
    assert d["target_segment"] == 3.5
    assert d["min_segment"] == 1.0 and d["min_take"] == 1.0
    assert d["max_segment"] == 9.0
