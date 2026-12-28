# -*- coding: utf-8 -*-
"""Compatibilidade: TUDO que o motor antigo marcava como vício
(`n1_vad_fillers.achar_fillers` → `pipeline_narrativa._marcar_vicios`, regra de
0,30 s) continua `vicio:true` nos perfis natural e limpo da limpeza nova.

Compara palavra a palavra com a função antiga de verdade (importada, não
copiada), em casos feitos à mão, em sequências aleatórias determinísticas e na
fixture do lote."""
import json
import random
from pathlib import Path

import pytest

from brain.falas import limpeza
from brain.narrativa import n1_vad_fillers as N1
from brain.tests.test_n1_limpeza_casos import palavras_de

FIX = Path(__file__).resolve().parent / "fixtures" / "falas"
TODOS = sorted(N1.FILLERS_SEMPRE | N1.FILLERS_SE_ISOLADO)


def _antigos(palavras):
    """Índices que a regra antiga marcaria (mesmo casamento por tempo do
    `_marcar_vicios`: |Δstart| e |Δend| ≤ 0,02 s)."""
    fillers = N1.achar_fillers({"segmentos": [{"words": [dict(w) for w in palavras]}]})
    out = set()
    for f in fillers:
        for i, w in enumerate(palavras):
            if abs(w["start"] - f["start"]) <= 0.02 and abs(w["end"] - f["end"]) <= 0.02:
                out.add(i)
    return out


def _confere(palavras, perfis=("natural", "limpo")):
    antigos = _antigos(palavras)
    for perfil in perfis:
        take = {"palavras": [dict(w) for w in palavras]}
        limpeza.marcar_take(take, perfil)
        faltou = [(i, take["palavras"][i]["word"]) for i in sorted(antigos)
                  if not take["palavras"][i].get("vicio")]
        assert not faltou, (perfil, faltou, [w["word"] for w in palavras])
    return antigos


@pytest.mark.parametrize("filler", TODOS)
@pytest.mark.parametrize("molde", [
    "eu acho |0.3 {f} |0.3 que foi lindo.",
    "eu acho |0.35 {f} |0.5 que foi lindo.",
    "{f} |0.31 a gente casou.",
    "a gente casou |0.4 {f}",
    "Foi lindo, |0.3 {f}, |0.3 muito lindo.",
    "o {f} |0.3 foi assim.",
    "eu {f} {f} |0.3 fui.",
])
def test_filler_em_cada_molde(filler, molde):
    for forma in (filler, filler.capitalize(), filler + ",", filler + "?", filler + "."):
        _confere(palavras_de(molde.format(f=forma)))


def test_sequencias_aleatorias():
    rnd = random.Random(20260925)
    vocab = ["a", "gente", "foi", "lá", "muito", "bom", "casa", "sonho", "que", "de", "o", "festa",
             "eu", "você", "casou", "lindo", "Maria", "dois", "pra"] + TODOS
    marcados = 0
    for _ in range(400):
        pal, t = [], 1.0
        for _k in range(rnd.randint(3, 25)):
            w = rnd.choice(vocab)
            if rnd.random() < 0.2:
                w += rnd.choice([",", ".", "?", "…"])
            dur = rnd.choice([0.08, 0.15, 0.25, 0.35, 0.5])
            pal.append({"word": w, "start": round(t, 3), "end": round(t + dur, 3)})
            t += dur + rnd.choice([0.0, 0.05, 0.12, 0.29, 0.3, 0.31, 0.45, 0.8, 1.3])
        marcados += len(_confere(pal))
    assert marcados > 200  # a amostra exercita a regra antiga de verdade


def test_fixture_do_lote_mantem_o_vicio_do_pipeline():
    man = json.loads((FIX / "manifesto_lote.json").read_text(encoding="utf-8"))
    for perfil in ("natural", "limpo"):
        novo, _rel = limpeza.aplicar_no_manifesto(man, perfil)
        for t_antigo, t_novo in zip(man["takes"], novo["takes"]):
            for w_a, w_n in zip(t_antigo.get("palavras") or [], t_novo.get("palavras") or []):
                if w_a.get("vicio"):
                    assert w_n.get("vicio") is True, (perfil, w_a["word"])
