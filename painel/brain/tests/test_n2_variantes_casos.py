# -*- coding: utf-8 -*-
"""N2 — variantes/retakes contra `casos_retakes.json` (fala 2.0, F4).

Cada caso descreve takes com tempos (mesma sintaxe de casos_vicios_pt.json,
mais «%s» = score do ASR) e o que o motor de variantes tem de decidir: grupos,
escolhida, critério, vetos, «talvez» e marcas de reinício. A limpeza (perfil
natural) roda antes, como no pipeline. Frases inventadas: nenhum dado de
cliente."""
import copy
import json
from pathlib import Path

import pytest

from brain.falas import limpeza
from brain.falas import unidades as U
from brain.falas import variantes as V

CASOS = Path(__file__).resolve().parent / "casos_retakes.json"
DUR, VAO, ASR = 0.25, 0.08, 0.9


def palavras_de(fala, inicio=1.0, falante=None):
    """«Eu |0.3 é~0.4 fui@B foi%0.5» → palavras com start/end/score (e falante)."""
    out, t, vao = [], float(inicio), 0.0
    for tok in str(fala).split():
        if tok.startswith("|"):
            vao = float(tok[1:])
            continue
        score = ASR
        if "%" in tok[1:]:
            tok, s = tok.rsplit("%", 1)
            score = float(s)
        quem = falante
        if "@" in tok[1:]:
            tok, quem = tok.rsplit("@", 1)
        dur = DUR
        if "~" in tok[1:]:
            tok, d = tok.rsplit("~", 1)
            dur = float(d)
        if out:
            t += vao
        w = {"word": tok, "start": round(t, 3), "end": round(t + dur, 3), "score": score}
        if quem:
            w["falante"] = quem
        out.append(w)
        t += dur
        vao = VAO
    return out


def take_de(spec, limpar=True):
    pal = palavras_de(spec["fala"], spec.get("inicio", 1.0), spec.get("falante"))
    tk = {"src": spec["src"], "in": pal[0]["start"], "out": pal[-1]["end"],
          "texto": " ".join(w["word"] for w in pal), "palavras": pal, "pausas": [],
          "pilha": "ouro"}
    tk["unidades"] = U.segmentar(tk["palavras"], tk["pausas"])
    if limpar:
        limpeza.marcar_take(tk, "natural")
    return tk


def manifesto_de(caso):
    limpar = caso.get("limpeza", True)
    return {"takes": [take_de(s, limpar) for s in caso["takes"]]}


def _casos():
    return json.loads(CASOS.read_text(encoding="utf-8"))["casos"]


def _ref(ref):
    t, k = ref.split(":")
    return int(t), int(k)


def _unid(man, ref):
    t, k = _ref(ref)
    return man["takes"][t]["unidades"][k]


def _pal_da(man, ref):
    t, k = _ref(ref)
    u = _unid(man, ref)
    return man["takes"][t]["palavras"][u["i0"]:u["i1"]]


def _grupos_do_manifesto(man):
    por = {}
    for t, tk in enumerate(man["takes"]):
        for k, u in enumerate(tk["unidades"]):
            if u.get("grupo_variante"):
                por.setdefault(u["grupo_variante"], []).append("%d:%d" % (t, k))
    return sorted(sorted(g) for g in por.values())


def test_corpus_tem_pelo_menos_15_casos_e_ids_unicos():
    casos = _casos()
    assert len(casos) >= 15
    ids = [c["id"] for c in casos]
    assert len(ids) == len(set(ids))
    obrigatorios = {"prefixo_abandonado", "lista_apoio_nao_e_retake", "dois_completos_mais_fluente",
                    "empate_vence_ultima", "pista_desculpa", "callback_3min_nao_agrupa",
                    "pau_uma_palavra_nunca_vence", "retake_entre_arquivos"}
    assert obrigatorios <= set(ids)


@pytest.mark.parametrize("caso", [c for c in _casos() if c["tipo"] == "manifesto"], ids=lambda c: c["id"])
def test_caso_manifesto(caso):
    man = manifesto_de(caso)
    esp = caso["espera"]
    if "unidades" in esp:
        assert [len(t["unidades"]) for t in man["takes"]] == esp["unidades"], "segmentação mudou"
    novo, rel = V.aplicar_no_manifesto(man, caso.get("opcoes") or {})
    assert _grupos_do_manifesto(novo) == sorted(sorted(g) for g in esp.get("grupos", []))
    for ref in esp.get("escolhidas", []):
        u = _unid(novo, ref)
        assert u["papel"] == "escolhida" and u["rank"] == 1, (ref, u)
        # os outros membros do grupo são variação
        for t, tk in enumerate(novo["takes"]):
            for k, o in enumerate(tk["unidades"]):
                if o.get("grupo_variante") == u["grupo_variante"] and "%d:%d" % (t, k) != ref:
                    assert o["papel"] == "variacao" and o["rank"] > 1
    for ref, crit in (esp.get("criterios") or {}).items():
        assert _unid(novo, ref)["criterio"] == crit
    for ref, papel in (esp.get("papeis") or {}).items():
        assert _unid(novo, ref)["papel"] == papel
    for ref, veto in (esp.get("vetos") or {}).items():
        assert _unid(novo, ref)["motivo"] == "vetada: %s" % veto
    for ref in esp.get("reinicio", []):
        pal = _pal_da(novo, ref)
        # a tentativa descartada sai inteira (perfil natural corta reinício);
        # palavra que a limpeza já tinha cortado fica com o tipo dela
        assert pal and all(w.get("vicio") for w in pal), (ref, pal)
        assert all(w["vicio_tipo"] == "reinicio" for w in pal if w.get("vicio_regra") == V.REGRA_REINICIO)
        assert any(w.get("vicio_tipo") == "reinicio" for w in pal), (ref, pal)
    for ref in esp.get("sem_reinicio", []):
        assert not any(w.get("vicio_regra") == V.REGRA_REINICIO for w in _pal_da(novo, ref)), ref
    if "talvez" in esp:
        achados = {}
        for t, tk in enumerate(novo["takes"]):
            for k, u in enumerate(tk["unidades"]):
                if u.get("talvez_variante_de"):
                    achados["%d:%d" % (t, k)] = u["talvez_variante_de"]
        assert achados == {b: _unid(novo, a)["id"] for b, a in esp["talvez"].items()}
    for par, motivo in (esp.get("motivos") or {}).items():
        a, b = par.split("|")
        t = _ref(a)[0]
        g = V.grupos_no_take(novo["takes"][t]["unidades"], palavras=novo["takes"][t]["palavras"])
        achado = [p["motivo"] for p in g["pares"] if (p["a"], p["b"]) == (_ref(a)[1], _ref(b)[1])]
        assert achado == [motivo], (par, g["pares"])
    # nada fora do escopo mudou: texto, tempos, pilha, ordem
    for t0, t1 in zip(man["takes"], novo["takes"]):
        assert (t0["src"], t0["in"], t0["out"], t0["texto"], t0["pilha"]) == \
            (t1["src"], t1["in"], t1["out"], t1["texto"], t1["pilha"])
        assert [(w["word"], w["start"], w["end"], w["score"]) for w in t0["palavras"]] == \
            [(w["word"], w["start"], w["end"], w["score"]) for w in t1["palavras"]]
    assert novo["variantes"]["versao"] == V.VERSAO
    assert rel["jev"]["consultas"] == 0     # sem juiz ligado nada é perguntado


@pytest.mark.parametrize("caso", [c for c in _casos() if c["tipo"] == "escolher"], ids=lambda c: c["id"])
def test_caso_escolher(caso):
    man = manifesto_de(caso)
    grupo = []
    for ref in caso["grupo"]:
        t, k = _ref(ref)
        grupo.append(V.membro(man["takes"][t], k, t))
    r = V.escolher(grupo)
    esp = caso["espera"]
    assert r["escolhida"] == esp["escolhida"], r
    if "criterio" in esp:
        assert r["criterio"] == esp["criterio"]
    vetos = {x["id"]: x["veto"] for x in r["ranking"] if x["veto"]}
    for ref, veto in (esp.get("vetos") or {}).items():
        assert vetos.get(ref) == veto


@pytest.mark.parametrize("caso", [c for c in _casos() if c["tipo"] == "manifesto"], ids=lambda c: c["id"])
def test_idempotente_e_nao_muta_a_entrada(caso):
    man = manifesto_de(caso)
    antes = copy.deepcopy(man)
    um, _ = V.aplicar_no_manifesto(man, caso.get("opcoes") or {})
    assert man == antes
    dois, _ = V.aplicar_no_manifesto(um, caso.get("opcoes") or {})
    assert json.dumps(um, sort_keys=True, ensure_ascii=False) == json.dumps(dois, sort_keys=True, ensure_ascii=False)


def test_desfaz_marcas_e_devolve_o_carimbo_anterior():
    """Troca de variante: limpar_marcas volta a palavra ao que a limpeza deixou."""
    caso = next(c for c in _casos() if c["id"] == "dois_completos_mais_fluente")
    man = manifesto_de(caso)
    novo, _ = V.aplicar_no_manifesto(man)
    for t0, t1 in zip(man["takes"], novo["takes"]):
        pal = copy.deepcopy(t1["palavras"])
        V.limpar_marcas(pal)
        assert pal == t0["palavras"]


def test_perfil_verbatim_marca_reinicio_como_marcador():
    caso = next(c for c in _casos() if c["id"] == "prefixo_abandonado")
    man = {"takes": [take_de(s, limpar=False) for s in caso["takes"]]}
    novo, rel = V.aplicar_no_manifesto(man, {"perfil": "verbatim"})
    pal = _pal_da(novo, "0:0")
    assert all(w.get("marcador") and not w.get("vicio") and w["vicio_tipo"] == "reinicio" for w in pal)
    assert rel["reinicio_palavras"] == len(pal)


def test_unidades_faltando_sao_segmentadas():
    caso = next(c for c in _casos() if c["id"] == "tres_tentativas")
    man = manifesto_de(caso)
    for tk in man["takes"]:
        tk.pop("unidades")
    novo, rel = V.aplicar_no_manifesto(man)
    assert _grupos_do_manifesto(novo) == [["0:0", "0:1", "0:2"]]
    assert rel["grupos"] == 1 and rel["no_take"] == 1


def test_grupos_entre_takes_por_fonte():
    caso = next(c for c in _casos() if c["id"] == "retake_entre_takes_mesma_fonte")
    man = manifesto_de(caso)
    g = V.grupos_entre_takes(man["takes"])
    assert g["grupos"] == [[(0, 1), (1, 0)]]
    assert V.grupos_entre_takes(man["takes"], fonte="OUTRA")["grupos"] == []
