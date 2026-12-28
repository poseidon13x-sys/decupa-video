# -*- coding: utf-8 -*-
"""FALAS — sanidade das fixtures de `brain/tests/fixtures/falas/`.

Todas carregam, têm takes, e nenhum caminho aponta para mídia que exista nesta
máquina (os testes nunca abrem mídia — spec 2026-08-26, plano Task 1.2)."""
import json
import os
from pathlib import Path

FIX = Path(__file__).resolve().parent / "fixtures" / "falas"
ARQUIVOS = ("manifesto_lote.json", "retranscrito.json", "acervo_com_fala.json",
            "vibe_projeto_legado.json", "C0001.vad.json")


def _ler(nome):
    return json.loads((FIX / nome).read_text(encoding="utf-8"))


def test_todas_carregam():
    for nome in ARQUIVOS:
        assert isinstance(_ler(nome), dict), nome


def test_manifesto_do_lote_tem_o_shape_do_pipeline():
    m = _ler("manifesto_lote.json")
    for chave in ("sequencia", "originais", "resolucoes", "orientacoes", "midias", "audios", "takes"):
        assert chave in m, chave
    assert len(m["takes"]) == 6
    assert len(m["originais"]) == 2
    assert sorted(set(m["midias"].values())) == ["audio", "video"]
    sem_pausas = [t for t in m["takes"] if "pausas" not in t]
    sem_palavras = [t for t in m["takes"] if not t.get("palavras")]
    assert len(sem_pausas) == 1 and sem_pausas[0]["src"] == "C0001"
    assert len(sem_palavras) == 1
    vicios = [w for t in m["takes"] for w in t.get("palavras") or [] if w.get("vicio")]
    assert vicios, "um take precisa carregar um vício para «tirar vícios»"
    # dois «obrigado» na mesma fonte: o ordinal .0/.1 nasce aqui
    assert sum(1 for t in m["takes"] if t["texto"].lower().strip(".") == "obrigado") == 2


def test_vad_do_take_sem_pausas():
    v = _ler("C0001.vad.json")
    classes = [x["classe"] for x in v["vaos"]]
    assert "micro" in classes and "respiro" in classes and "pausa_longa" in classes


def test_retranscrito_e_derivado_do_lote():
    a, b = _ler("manifesto_lote.json"), _ler("retranscrito.json")
    assert a["originais"] == b["originais"]
    textos_a = [t["texto"] for t in a["takes"]]
    textos_b = [t["texto"] for t in b["takes"]]
    assert "E até a próxima" in textos_b and "E até a próxima" not in textos_a   # novo
    assert textos_b.count("obrigado") == 1 and textos_a.count("obrigado") == 2  # um sumiu
    assert abs(b["takes"][0]["in"] - a["takes"][0]["in"] - 0.2) < 1e-6           # ±0,2 s


def test_acervo_com_fala_e_memoria_legada():
    ac = _ler("acervo_com_fala.json")
    assert isinstance(ac["anotacoes"]["fala"], dict)
    assert len(ac["anotacoes"]["fala"]["takes"]) == 2
    mem = _ler("vibe_projeto_legado.json")
    assert mem["decupagens"]["fala"] and mem["acervos"]


def test_nenhum_caminho_aponta_para_midia_existente():
    for nome in ARQUIVOS:
        dado = _ler(nome)
        for caminho in _caminhos(dado):
            if caminho.startswith("analise_fala/"):
                continue
            assert not os.path.exists(caminho), caminho


def _caminhos(dado):
    if isinstance(dado, dict):
        for k, v in dado.items():
            if k in ("originais", "resolucoes", "orientacoes"):
                for kk, vv in v.items():
                    if isinstance(vv, str):
                        yield vv
                    if isinstance(kk, str) and ("/" in kk or "\\" in kk):
                        yield kk
            else:
                for c in _caminhos(v):
                    yield c
    elif isinstance(dado, list):
        for x in dado:
            for c in _caminhos(x):
                yield c
