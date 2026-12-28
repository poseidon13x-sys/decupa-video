# -*- coding: utf-8 -*-
"""N1 — perfis limpo/natural/verbatim, idempotência, opções, juiz e aplicação
no manifesto (sem tocar texto/in/out/ordem/tempos/pilha)."""
import copy
import json
from pathlib import Path

import pytest

from brain.falas import limpeza
from brain.tests.test_n1_limpeza_casos import palavras_de

FIX = Path(__file__).resolve().parent / "fixtures" / "falas"
MARCAS = limpeza.CAMPOS


def _man():
    return json.loads((FIX / "manifesto_lote.json").read_text(encoding="utf-8"))


def _estado(take):
    return [dict((k, w[k]) for k in MARCAS if k in w) for w in take["palavras"]]


def test_perfis_do_lexico():
    lim = limpeza.perfil_de("limpo")
    nat = limpeza.perfil_de("NATURAL")
    ver = limpeza.perfil_de("verbatim")
    assert lim["conf_min"] == 0.70 and lim["outra_voz_conf_min"] == 0.90
    assert set(lim["cortar"]) == {"hesitacao", "repeticao", "fragmento", "reinicio", "reparo",
                                  "pista", "marcador", "outra_voz"}
    assert nat["conf_min"] == 0.75 and "marcador" not in nat["cortar"]
    assert set(nat["cortar"]) == {"hesitacao", "repeticao", "fragmento", "reinicio", "reparo", "pista"}
    assert ver["cortar"] == [] and ver["conf_min"] > 1.0
    assert limpeza.perfil_de(None)["nome"] == "natural"
    with pytest.raises(ValueError):
        limpeza.perfil_de("agressivo")
    custom = limpeza.perfil_de({"cortar": ["hesitacao"], "conf_min": 0.9})
    assert custom["nome"] == "custom" and custom["outra_voz_conf_min"] == 0.9


def test_idempotente_e_troca_de_perfil_volta_ao_mesmo():
    base = {"palavras": palavras_de("Então, eu eu fui, tipo, |0.3 éé |0.3 na festa, né?")}
    fresco = {}
    for perfil in ("limpo", "natural", "verbatim"):
        t = copy.deepcopy(base)
        limpeza.marcar_take(t, perfil)
        fresco[perfil] = _estado(t)
        limpeza.marcar_take(t, perfil)
        assert _estado(t) == fresco[perfil]
    t = copy.deepcopy(base)
    for perfil in ("limpo", "verbatim", "natural", "limpo", "natural"):
        limpeza.marcar_take(t, perfil)
        assert _estado(t) == fresco[perfil]


def test_limpa_marca_velha_e_nao_toca_o_resto():
    pal = palavras_de("a casa foi linda")
    pal[1]["vicio"] = True          # marca velha errada (motor antigo/edição)
    pal[2]["marcador"] = True
    pal[3]["fora"] = True           # decisão do editor: NUNCA mexer
    pal[3]["score"] = 0.42
    take = {"texto": "a casa foi linda", "in": 1.0, "out": 3.0, "pilha": "ouro", "palavras": pal}
    antes = copy.deepcopy(take)
    rel = limpeza.marcar_take(take, "limpo")
    assert rel["vicios"] == 0 and rel["marcadores"] == 0
    assert not any(k in w for w in take["palavras"] for k in MARCAS)
    assert take["palavras"][3]["fora"] is True and take["palavras"][3]["score"] == 0.42
    for k in ("texto", "in", "out", "pilha"):
        assert take[k] == antes[k]
    for w, w0 in zip(take["palavras"], antes["palavras"]):
        assert (w["word"], w["start"], w["end"]) == (w0["word"], w0["start"], w0["end"])


def test_exatamente_um_de_vicio_ou_marcador():
    man = _man()
    for perfil in ("limpo", "natural", "verbatim"):
        novo, _rel = limpeza.aplicar_no_manifesto(man, perfil)
        for t in novo["takes"]:
            for w in t.get("palavras") or []:
                if "vicio_tipo" in w:
                    assert bool(w.get("vicio")) ^ bool(w.get("marcador"))
                    assert 0.0 <= w["vicio_conf"] <= 1.0 and w["vicio_regra"]
                else:
                    assert "vicio" not in w and "marcador" not in w


def test_regionalismo_so_corta_com_opcao():
    fala = "Uai, |0.2 eu achei ótimo demais."
    for perfil, opc, esperado in (("limpo", None, False), ("natural", None, False),
                                  ("limpo", {"cortar_regionalismos": True}, True),
                                  ("natural", {"cortar_regionalismos": True}, True),
                                  ("verbatim", {"cortar_regionalismos": True}, False)):
        t = {"palavras": palavras_de(fala)}
        limpeza.marcar_take(t, perfil, opcoes=opc)
        w = t["palavras"][0]
        assert w["vicio_tipo"] == "regionalismo"
        assert bool(w.get("vicio")) is esperado, (perfil, opc)
        assert bool(w.get("marcador")) is not esperado


def test_outra_voz_com_entrevistador_confirmado():
    fala = "Como@B foi?@B |0.5 Foi@A na@A faculdade,@A a@A gente@A estudava@A junto.@A"
    t = {"palavras": palavras_de(fala)}
    limpeza.marcar_take(t, "limpo")
    assert [w.get("vicio") for w in t["palavras"][:2]] == [None, None]
    for opc in ({"ha_entrevistador": True}, {"diretor": "B"}):
        t = {"palavras": palavras_de(fala)}
        limpeza.marcar_take(t, "limpo", opcoes=opc)
        assert [w.get("vicio") for w in t["palavras"][:2]] == [True, True]
        assert t["palavras"][0]["vicio_conf"] == 0.92
        t = {"palavras": palavras_de(fala)}
        limpeza.marcar_take(t, "natural", opcoes=opc)
        assert all(w.get("marcador") for w in t["palavras"][:2])


def test_trava_50_por_cento_e_relatorio():
    t = {"palavras": palavras_de("Então, tipo, assim, lindo.")}
    rel = limpeza.marcar_take(t, "limpo")
    assert rel["travados"] == 1
    assert [bool(w.get("vicio")) for w in t["palavras"]] == [True, True, False, False]
    assert t["palavras"][2]["marcador"] is True
    assert rel["unidades"] == 1 and rel["palavras"] == 4
    assert rel["vicios"] == 2 and rel["marcadores"] == 1
    assert rel["por_tipo"] == {"marcador": 2}
    assert rel["por_regra"]["mrc.abertura"] == 3


def test_protegidos_nunca_viram_vicio():
    for fala in ("a gente a gente foi.", "Foram 2 2 anos.", "O Pedro Pedro chegou.",
                 "Foram dois dois anos."):
        for perfil in ("limpo", "natural"):
            t = {"palavras": palavras_de(fala)}
            limpeza.marcar_take(t, perfil)
            assert not any(w.get("vicio") for w in t["palavras"]), (fala, perfil)


def test_juiz_so_nos_ambiguos_e_nunca_derruba():
    fala = "fomos pra |0.2 a~0.4 |0.3 uma praia linda."
    pedidos_vistos = []

    def juiz(pedidos):
        pedidos_vistos.extend(pedidos)
        return [0.93 for _ in pedidos]

    t = {"palavras": palavras_de(fala)}
    rel = limpeza.marcar_take(t, "natural", jev=juiz)
    assert len(pedidos_vistos) == 1
    p = pedidos_vistos[0]
    assert p["palavra"] == "a" and p["tipo"] == "hesitacao" and p["conf"] == 0.72
    assert p["unidade"] == "fomos pra a uma praia linda." and p["indice_na_unidade"] == 2
    w = t["palavras"][2]
    assert w["vicio"] is True and w["vicio_conf"] == 0.93 and w["vicio_regra"].endswith("+jev")
    assert rel["jev"] == {"consultas": 1, "respondidas": 1}

    # juiz que diz «não é vício»: fica marcador com a confiança dele
    t = {"palavras": palavras_de(fala)}
    limpeza.marcar_take(t, "natural", jev=lambda ps: [0.1 for _ in ps])
    assert t["palavras"][2]["marcador"] is True and t["palavras"][2]["vicio_conf"] == 0.1

    # juiz quebrado: aviso, limpeza segue
    def quebrado(_ps):
        raise RuntimeError("sem rede")
    t = {"palavras": palavras_de(fala)}
    rel = limpeza.marcar_take(t, "natural", jev=quebrado)
    assert t["palavras"][2]["marcador"] is True and rel["avisos"]

    # verbatim não corta nada → não pergunta nada
    chamado = []
    limpeza.marcar_take({"palavras": palavras_de(fala)}, "verbatim", jev=lambda ps: chamado.append(ps))
    assert chamado == []


def test_aplicar_no_manifesto_nao_toca_estrutura():
    man = _man()
    original = copy.deepcopy(man)
    novo, rel = limpeza.aplicar_no_manifesto(man, "limpo")
    assert man == original  # entrada intocada
    assert len(novo["takes"]) == len(man["takes"])
    for t0, t1 in zip(man["takes"], novo["takes"]):
        for k in ("src", "in", "out", "texto", "pilha", "grupo", "falante", "pausas",
                  "preview_in", "preview_out"):
            assert t1.get(k) == t0.get(k), k
        p0, p1 = t0.get("palavras") or [], t1.get("palavras") or []
        assert [(w["word"], w["start"], w["end"], w.get("score")) for w in p0] == \
            [(w["word"], w["start"], w["end"], w.get("score")) for w in p1]
    for k in man:
        if k != "takes":
            assert novo[k] == man[k]
    assert novo["limpeza"]["perfil"] == "limpo" and novo["limpeza"]["versao"] == limpeza.VERSAO
    assert novo["limpeza"]["regionalismos"] == "manter" and novo["limpeza"]["jev"] is False
    assert novo["limpeza"]["lexico"].startswith(limpeza.carregar_lexico()["versao"] + ".")
    assert rel["vicios"]["antes"] == limpeza.contar_vicios(man) == 1
    assert rel["vicios"]["depois"] == limpeza.contar_vicios(novo) >= 1
    assert rel["takes"] == 6 and rel["perfil"] == "limpo"
    # verbatim zera os vícios mas mantém os destaques
    nv, rv = limpeza.aplicar_no_manifesto(novo, "verbatim")
    assert rv["vicios"]["depois"] == 0 and rv["marcadores"] >= rel["vicios"]["depois"]
    assert limpeza.contar_vicios(nv) == 0
