# -*- coding: utf-8 -*-
"""N1 — limpeza de vícios contra `casos_vicios_pt.json` (cada caso × 3 perfis).

Cada caso descreve a fala com tempos («|x» = vão, «~d» = duração, «@F» =
falante) e as listas EXATAS de palavras com `vicio:true` e com `marcador:true`
por perfil. Frases inventadas: nenhum dado de cliente."""
import json
from pathlib import Path

import pytest

from brain.falas import limpeza

CASOS = Path(__file__).resolve().parent / "casos_vicios_pt.json"
PERFIS = ("limpo", "natural", "verbatim")
DUR, VAO = 0.25, 0.08


def palavras_de(fala, inicio=1.0):
    """«Eu |0.3 é~0.4 fui@B» → palavras com start/end (e falante)."""
    out, t, vao = [], float(inicio), 0.0
    for tok in str(fala).split():
        if tok.startswith("|"):
            vao = float(tok[1:])
            continue
        falante = None
        if "@" in tok[1:]:
            tok, falante = tok.rsplit("@", 1)
        dur = DUR
        if "~" in tok[1:]:
            tok, d = tok.rsplit("~", 1)
            dur = float(d)
        if out:
            t += vao
        w = {"word": tok, "start": round(t, 3), "end": round(t + dur, 3), "score": 0.9}
        if falante:
            w["falante"] = falante
        out.append(w)
        t += dur
        vao = VAO
    return out


def _casos():
    return json.loads(CASOS.read_text(encoding="utf-8"))["casos"]


def _marcas(palavras, campo):
    return ["%d:%s" % (i, w["word"]) for i, w in enumerate(palavras) if w.get(campo)]


def test_corpus_tem_pelo_menos_40_casos_e_ids_unicos():
    casos = _casos()
    assert len(casos) >= 40
    ids = [c["id"] for c in casos]
    assert len(ids) == len(set(ids))
    for c in casos:
        for p in PERFIS:
            assert set(c[p]) == {"vicio", "marcador"}, (c["id"], p)
        # os índices esperados apontam para a palavra que o caso diz
        pal = palavras_de(c["fala"])
        for p in PERFIS:
            for marca in c[p]["vicio"] + c[p]["marcador"]:
                i, w = marca.split(":", 1)
                assert pal[int(i)]["word"] == w, (c["id"], marca)


@pytest.mark.parametrize("perfil", PERFIS)
@pytest.mark.parametrize("caso", _casos(), ids=lambda c: c["id"])
def test_caso(caso, perfil):
    take = {"palavras": palavras_de(caso["fala"])}
    rel = limpeza.marcar_take(take, perfil, opcoes=caso.get("opcoes"))
    pal = take["palavras"]
    esperado = caso[perfil]
    assert (_marcas(pal, "vicio"), _marcas(pal, "marcador")) == \
        (esperado["vicio"], esperado["marcador"]), rel["deteccoes"]
    # contrato por palavra: exatamente um de vicio/marcador quando detectada
    for w in pal:
        if "vicio_tipo" in w:
            assert bool(w.get("vicio")) != bool(w.get("marcador"))
            assert isinstance(w["vicio_conf"], float) and w["vicio_regra"]
        else:
            assert not w.get("vicio") and not w.get("marcador")
    if perfil == "verbatim":
        assert not any(w.get("vicio") for w in pal)
