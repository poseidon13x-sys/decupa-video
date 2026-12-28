"""Portao 0 — sanidade da regua A*+C nos degenerados (sem footage, so geometria).

A metrica so pode ser aceita se:
  - a particao EXATA do editor (T=G) marca A*=100% e Esforco=0;
  - o take-GIGANTE (1 take cobrindo a fonte) NAO falseia 100% (bloat + 1:1 o matam);
  - PICOTAR (takes minusculos) marca A*~0 (a contencao >=0.70 mata sozinha).
"""
from brain.regua_cobertura import (
    contido, cobertura_creditada, cortes_particao, casar_cortes, avaliar,
)


# ---- contido: direcional (denominador = dur do take do GABARITO) ----
def test_contido_direcional():
    assert contido((0.0, 3.0), (0.0, 9.0)) == 1.0          # g inteiro dentro de t
    assert abs(contido((0.0, 9.0), (0.0, 3.0)) - 1 / 3) < 1e-9  # so 1/3 de g em t
    assert contido((0.0, 3.0), (10.0, 12.0)) == 0.0        # disjunto


# ---- degenerado EXATO: T = G ----
def test_exato_100_e_esforco_zero():
    gab = {"S1": [(0.0, 3.0), (3.0, 6.0), (6.0, 9.0)]}
    r = avaliar(gab, gab)
    assert r["A_estrela"] == 1.0
    assert r["reproduzidos"] == 3 and r["total"] == 3
    assert r["splits"] == 0 and r["merges"] == 0
    assert r["trim_seconds"] == 0.0
    assert r["boundary_recall"] == 1.0 and r["boundary_precision"] == 1.0


# ---- degenerado GIGANTE: uniforme -> bloat mata TODOS ----
def test_gigante_uniforme_zerado_pelo_bloat():
    gab = {"S1": [(0.0, 3.0), (3.0, 6.0), (6.0, 9.0)]}   # 3 takes dur 3, span 9
    tool = {"S1": [(0.0, 9.0)]}                          # 1 take dur 9 > 2*3
    r = avaliar(gab, tool)
    assert r["A_estrela"] == 0.0        # nenhum par sobrevive ao bloat
    assert r["boundary_recall"] == 0.0  # nao cortou 3 nem 6
    assert r["splits"] == 2             # os 2 cortes interiores do editor faltam


# ---- GIGANTE credita SO o take grande o bastante (bloat de um lado) ----
def test_gigante_credita_so_o_grande():
    gab = {"S1": [(0.0, 1.0), (1.0, 2.0), (2.0, 10.0)]}  # dur 8 domina, span 10
    tool = {"S1": [(0.0, 10.0)]}                         # giant dur 10 <= 2*8
    r = avaliar(gab, tool)
    assert r["reproduzidos"] == 1 and r["total"] == 3
    assert abs(r["A_estrela"] - 1 / 3) < 1e-9


# ---- casamento 1:1 (anti-fusao): 1 take da ferramenta credita <=1 do gabarito ----
def test_matching_1a1_cap():
    gab = {"S1": [(0.0, 4.0), (4.0, 8.0)]}   # 2 takes dur 4
    tool = {"S1": [(0.0, 8.0)]}              # giant dur 8 == 2*4 (bloat inclusivo, passa)
    r = avaliar(gab, tool)
    # ambos passariam bloat+contencao, mas 1 take so credita 1 -> 1/2
    assert r["reproduzidos"] == 1 and abs(r["A_estrela"] - 0.5) < 1e-9


# ---- degenerado PICOTAR: contencao mata sozinha; merges explodem ----
def test_picotar_zerado_pela_contencao():
    gab = {"S1": [(0.0, 3.0), (3.0, 6.0)]}
    tool = {"S1": [(round(i * 0.3, 3), round((i + 1) * 0.3, 3)) for i in range(20)]}
    r = avaliar(gab, tool)
    assert r["A_estrela"] == 0.0          # 0.3/3 = 0.1 < 0.70
    assert r["merges"] >= 15              # dezenas de cortes que o editor nao fez
    assert r["boundary_precision"] < 0.2


# ---- Esforco: trim = overhang do take da ferramenta alem do gabarito ----
def test_trim_seconds_overhang():
    gab = {"S1": [(2.0, 5.0)]}     # dur 3
    tool = {"S1": [(1.0, 6.0)]}    # dur 5 <= 2*3; contem g; sobra 1s cada lado
    r = avaliar(gab, tool)
    assert r["reproduzidos"] == 1
    assert abs(r["trim_seconds"] - 2.0) < 1e-9   # (2-1) + (6-5)


# ---- cortes/particao e casar_cortes isolados ----
def test_cortes_particao_uniao_dedup():
    assert cortes_particao([(0.0, 3.0), (3.0, 6.0), (6.0, 9.0)]) == [0.0, 3.0, 6.0, 9.0]


def test_casar_cortes_tolerancia():
    # editor corta em 3 e 6; ferramenta em 3.4 (dentro de 0.5) e 6.9 (fora)
    C = [3.0, 6.0]
    D = [3.4, 6.9]
    matches, splits, merges = casar_cortes(C, D, tau=0.5)
    assert matches == 1        # so o 3<->3.4 casa
    assert splits == 1         # 6 do editor sem par
    assert merges == 1         # 6.9 da ferramenta sobrando


# ---- avaliar reporta quebra por bucket de duracao ----
def test_avaliar_por_bucket():
    gab = {"S1": [(0.0, 1.5), (1.5, 5.0), (5.0, 20.0)]}  # <2s, 2-4? (3.5s), >10s
    tool = {"S1": [(0.0, 1.5), (1.5, 5.0), (5.0, 20.0)]}
    r = avaliar(gab, tool)
    assert "buckets" in r
    b = r["buckets"]
    # cada bucket presente tem (reproduzidos, total)
    assert b["<2"]["total"] == 1
    assert b[">10"]["total"] == 1
    assert all(v["reproduzidos"] == v["total"] for v in b.values() if v["total"])
