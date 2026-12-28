# -*- coding: utf-8 -*-
"""N2 — juiz Jev no motor de variantes (fala 2.0, F4): desempate `choice`,
zona cinzenta `noul`, falhas e custo. Tudo com Jev falso ou com o `_post` do
cliente trocado: nenhuma chamada de rede, nada pago."""
import json

import pytest

from brain.falas import unidades as U
from brain.falas import variantes as V
from brain.ia import jev as JEV


def _palavras(texto, inicio=1.0, score=0.9):
    out, t = [], float(inicio)
    for tok in texto.split():
        out.append({"word": tok, "start": round(t, 3), "end": round(t + 0.25, 3), "score": score})
        t += 0.33
    return out


def _membro(texto, t, inicio, score):
    pal = _palavras(texto, inicio, score)
    take = {"src": "C0001", "in": pal[0]["start"], "out": pal[-1]["end"], "palavras": pal}
    return V.membro(take, 0, t, U.segmentar(pal))


def _empate():
    """Duas versões iguais; a 1ª com ASR melhor: Δ < 0,05 (empate)."""
    a = _membro("O evento foi um sucesso absoluto.", 0, 1.0, 0.99)
    b = _membro("O evento foi um sucesso absoluto.", 1, 10.0, 0.62)
    return [a, b]


class JevFalso(object):
    """Faz o papel de `brain.ia.jev.decidir`."""

    def __init__(self, respostas=None, ok=True, erro=None, custo=0.001, levanta=None):
        self.respostas, self.ok, self.erro, self.custo, self.levanta = respostas, ok, erro, custo, levanta
        self.chamadas = []

    def __call__(self, state, perguntas, **kw):
        self.chamadas.append({"state": state, "perguntas": perguntas, "kw": kw})
        if self.levanta:
            raise self.levanta
        return {"ok": self.ok, "fonte": "jev" if self.ok else "nenhuma", "modelo": JEV.MODELO,
                "respostas": self.respostas or {}, "custo": self.custo, "estimado": False,
                "erro": self.erro}


def _choice(valor, conf):
    return {"melhor": {"tipo": "choice", "valor": valor, "probabilidades": {valor: conf},
                       "confianca": conf}}


def test_empate_de_verdade_no_grupo_de_teste():
    g = _empate()
    s = [V.score(m, g) for m in g]
    assert abs(s[0] - s[1]) < V.DELTA_EMPATE
    assert V.escolher(g)["criterio"] == "ultima"


def test_jev_aceito_decide_o_empate():
    jev = JevFalso(_choice("a", 0.9))
    r = V.escolher(_empate(), jev=jev)
    assert r["escolhida"] == "0:0" and r["criterio"] == "jev"
    assert "juiz escolheu" in r["motivo"]
    assert len(jev.chamadas) == 1
    ch = jev.chamadas[0]
    # state = só as versões do grupo, na ordem em que foram faladas
    assert ch["state"] == {"versions": {"a": "O evento foi um sucesso absoluto.",
                                        "b": "O evento foi um sucesso absoluto."}}
    q = ch["perguntas"]["melhor"]
    assert q["type"] == "choice" and set(q["criteria"]) == {"a", "b"}
    assert q["instructions"].isascii()           # instruções em inglês
    assert ch["kw"]["ferramenta"] == V.FERRAMENTA_JEV == "falas_variantes"
    assert ch["kw"]["etapa"] == "variantes"
    assert r["jev"] == {"consultas": 1, "respondidas": 1, "custo": 0.001}


def test_jev_com_confianca_baixa_fica_a_ultima():
    r = V.escolher(_empate(), jev=JevFalso(_choice("a", 0.4)))
    assert r["escolhida"] == "1:0" and r["criterio"] == "ultima"
    assert "inseguro" in r["motivo"]


@pytest.mark.parametrize("jev", [
    JevFalso(ok=False, erro="o Jev não respondeu (HTTP 500)"),
    JevFalso(levanta=RuntimeError("rede caiu")),
], ids=["erro", "excecao"])
def test_jev_com_erro_fica_a_ultima_e_avisa(jev):
    r = V.escolher(_empate(), jev=jev)
    assert r["escolhida"] == "1:0" and r["criterio"] == "ultima"
    assert r["avisos"] and "juiz" in r["avisos"][0]
    assert "falhou" in r["motivo"]


def test_jev_sem_escolha_legivel_fica_a_ultima():
    r = V.escolher(_empate(), jev=JevFalso({}))
    assert r["escolhida"] == "1:0" and r["criterio"] == "ultima"
    assert r["avisos"]


def test_sem_empate_ou_desligado_nao_pergunta():
    a = _membro("O evento foi um sucesso absoluto.", 0, 1.0, 0.9)
    b = _membro("O evento foi um sucesso absoluto.", 1, 10.0, 0.9)
    jev = JevFalso(_choice("a", 0.99))
    r = V.escolher([a, b], jev=jev)        # Δ = 0,10 (posição): decide a nota
    assert r["criterio"] == "score" and r["escolhida"] == "1:0" and not jev.chamadas
    for desligado in (None, "off", False, {"modo": "off", "decidir": jev}):
        assert V.escolher(_empate(), jev=desligado)["criterio"] == "ultima"
    assert not jev.chamadas


# ------------------------------------------------------- zona cinzenta
def _take_cinzento():
    pal = _palavras("Pra mim, o que marcou foi a emoção dos formandos.")
    pal += _palavras("O que mais marcou foi a emoção dos formandos.", pal[-1]["end"] + 0.9)
    return pal, U.segmentar(pal)


def _noul(v):
    return {"retake": {"tipo": "noul", "valor": v, "sim": v >= 0.5, "probabilidades": {}, "confianca": None}}


def test_cinzenta_sem_juiz_vira_talvez():
    pal, us = _take_cinzento()
    g = V.grupos_no_take(us, palavras=pal)
    assert g["grupos"] == [] and [(z["a"], z["b"]) for z in g["talvez"]] == [(0, 1)]
    assert V.SIM_CINZA_MIN <= g["talvez"][0]["sim"] < V.SIM_FORTE


def test_cinzenta_jev_diz_sim_agrupa():
    pal, us = _take_cinzento()
    jev = JevFalso(_noul(0.86))
    g = V.grupos_no_take(us, jev=jev, palavras=pal)
    assert g["grupos"] == [[0, 1]] and g["pares"][0]["motivo"] == "jev" and g["talvez"] == []
    ch = jev.chamadas[0]
    assert ch["state"] == {"A": "Pra mim, o que marcou foi a emoção dos formandos.",
                           "B": "O que mais marcou foi a emoção dos formandos."}
    q = ch["perguntas"]["retake"]
    assert q["type"] == "noul" and q["instructions"].isascii()
    # o Jev exige `criteria` do noul como OBJETO {"true", "false"} (string = HTTP 400)
    assert isinstance(q["criteria"], dict) and set(q["criteria"]) == {"true", "false"}
    assert all(v.isascii() and v for v in q["criteria"].values())


def test_cinzenta_jev_diz_nao_nem_talvez():
    pal, us = _take_cinzento()
    g = V.grupos_no_take(us, jev=JevFalso(_noul(0.2)), palavras=pal)
    assert g["grupos"] == [] and g["talvez"] == []


def test_cinzenta_jev_com_erro_vira_talvez_e_avisa():
    pal, us = _take_cinzento()
    g = V.grupos_no_take(us, jev=JevFalso(ok=False, erro="sem chave da OpenRouter"), palavras=pal)
    assert g["grupos"] == [] and len(g["talvez"]) == 1 and g["avisos"]


def test_lista_nunca_vai_ao_juiz():
    pal = _palavras("A gente teve muito apoio da família.")
    pal += _palavras("A gente teve muito apoio dos amigos.", pal[-1]["end"] + 0.8)
    jev = JevFalso(_noul(0.99))
    g = V.grupos_no_take(U.segmentar(pal), jev=jev, palavras=pal)
    assert g["grupos"] == [] and len(g["listas"]) == 1 and not jev.chamadas


# -------------------------------------------------------- no manifesto
def test_manifesto_com_juiz_por_dict_e_relatorio():
    pal, us = _take_cinzento()
    man = {"takes": [{"src": "C0001", "in": pal[0]["start"], "out": pal[-1]["end"],
                      "palavras": pal, "unidades": us}]}
    jev = JevFalso(_noul(0.9), custo=0.0004)
    novo, rel = V.aplicar_no_manifesto(man, {"jev": {"modo": "on", "decidir": jev, "log": "x.jsonl"}})
    u0, u1 = novo["takes"][0]["unidades"]
    assert (u0["papel"], u1["papel"]) == ("variacao", "escolhida")
    assert rel["jev"]["consultas"] >= 1 and rel["jev"]["custo"] > 0
    assert novo["variantes"]["jev"] is True
    assert jev.chamadas[0]["kw"]["log"] == "x.jsonl"      # opções do dict chegam ao decidir


def test_on_usa_o_cliente_do_jev_com_registrar_de_custos(monkeypatch):
    from brain.util import custos
    jev = JevFalso(_choice("a", 0.95))
    monkeypatch.setattr(V, "_decidir_real", jev)
    r = V.escolher(_empate(), jev="on")
    assert r["criterio"] == "jev"
    assert jev.chamadas[0]["kw"]["registrar"] is custos.registrar


# -------------------------------------------------------------- custo
def test_custo_registrado_pelo_cliente_real_do_jev(monkeypatch, tmp_path):
    """`decidir` de verdade, só o POST trocado: o custo vai para o registrar
    com a ferramenta `falas_variantes` e a decisão para o jsonl, sem o texto."""
    pedidos = []

    def post(pedido, chave, url, timeout, retries, espera):
        pedidos.append(pedido)
        return {"model": JEV.MODELO,
                "answers": {"melhor": {"type": "choice", "choice": "a",
                                       "probabilities": {"a": 0.92, "b": 0.08}, "confidence": 0.92}},
                "usage": {"cost": 0.0013, "input_tokens": 120, "output_tokens": 3}}

    monkeypatch.setattr(JEV, "_post", post)
    gastos = []

    def registrar(*a, **kw):
        gastos.append((a, kw))

    log = tmp_path / "decisoes_motor.jsonl"
    jev = {"modo": "on", "chave": "sk-teste", "registrar": registrar,
           "pasta_cache_jev": str(tmp_path / "cache"), "log": str(log), "reserva": False}
    r = V.escolher(_empate(), jev=jev)
    assert r["criterio"] == "jev" and r["escolhida"] == "0:0"
    assert r["jev"]["custo"] == pytest.approx(0.0013)
    assert len(gastos) == 1
    (ferramenta, modelo, unidade, valor), kw = gastos[0]
    assert (ferramenta, modelo, unidade, valor) == ("falas_variantes", JEV.MODELO, "usd", 0.0013)
    assert kw["detalhe"] == "desempate de variantes" and kw["estimado"] is False
    assert kw["tokens"] == {"entrada": 120, "saida": 3}
    assert pedidos[0]["model"] == JEV.MODELO and "provider" not in pedidos[0]
    linha = json.loads(log.read_text(encoding="utf-8").strip().splitlines()[-1])
    assert linha["etapa"] == "variantes" and linha["custo"] == pytest.approx(0.0013)
    assert "sucesso" not in json.dumps(linha, ensure_ascii=False)     # sem o texto do state
    # segunda vez: cache, sem novo POST nem novo custo
    r2 = V.escolher(_empate(), jev=jev)
    assert r2["criterio"] == "jev" and len(pedidos) == 1 and len(gastos) == 1


def test_perguntas_do_jev_saem_dos_construtores_de_brain_ia_jev():
    from brain.ia import jev as JEV
    q = V._pergunta_noul()
    assert q == JEV.noul(V.INSTR_NOUL, {"true": V.CRIT_NOUL, "false": V.CRIT_NOUL_NAO})
    assert isinstance(q["criteria"], dict)
    c = V._pergunta_choice(["a", "b", "c"])
    assert c == JEV.escolha(V.INSTR_CHOICE, {"a": "version a", "b": "version b", "c": "version c"})
