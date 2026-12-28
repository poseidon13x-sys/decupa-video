"""P1 — particao contigua (sem gaps/sobreposicao) cobrindo o span."""
from brain.of.particao import particao_grade, particao_conteudo

CAD = {"mediana": 3.0, "piso_fusao": 1.0, "limiar_longo": 9.0}


def _contigua(p, ini, fim):
    assert abs(p[0]["in"] - ini) < 1e-6
    assert abs(p[-1]["out"] - fim) < 1e-6
    for a, b in zip(p, p[1:]):
        assert abs(a["out"] - b["in"]) < 1e-9
        assert a["out"] > a["in"]


def test_grade_contigua_cobre_span():
    p = particao_grade(0.0, 10.0, CAD)
    _contigua(p, 0.0, 10.0)
    assert len(p) == 4  # 3+3+3+1


def test_conteudo_corta_nas_fronteiras():
    # fronteiras em 4 e 7 dentro de [0,10]
    p = particao_conteudo([4.0, 7.0], 0.0, 10.0, CAD)
    _contigua(p, 0.0, 10.0)
    cortes = {round(x["in"], 3) for x in p} | {round(x["out"], 3) for x in p}
    assert 4.0 in cortes and 7.0 in cortes


def test_conteudo_subdivide_vao_longo():
    # um unico vao de 0..12 (>9) tem que ser subdividido
    p = particao_conteudo([], 0.0, 12.0, CAD)
    _contigua(p, 0.0, 12.0)
    assert len(p) > 1
    assert all((x["out"] - x["in"]) <= CAD["limiar_longo"] + 1e-6 for x in p)
