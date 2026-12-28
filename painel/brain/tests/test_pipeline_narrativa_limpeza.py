# -*- coding: utf-8 -*-
"""F3.4 — passo 5 do pipeline: unidades + limpeza de vícios pelo perfil; e o
passo 6 com a IA recebendo o texto LIMPO.

- natural (padrão): hesitação é `vicio` (o «tirar vícios» risca), marcador
  («então», «né») fica `marcador`; limpo corta os dois; verbatim não corta.
- o bloco `limpeza{versao, perfil, lexico, jev, regionalismos}` vai no topo.
- `_grupos_ia` (padrão = GPT-6 Luna do catálogo) manda o texto sem as
  palavras `vicio`, com `dur_s` e `fecha`; o Qwen legado só com
  `--modelo-ia qwen/qwen3-235b-a22b-2507`.
- `--jev on` liga o juiz da limpeza; `auto`/`off` não chamam o Jev aqui."""
import json

import pytest

from brain.narrativa import pipeline_narrativa as P
from brain.tests.asr_fakes import (ler_manifesto, linha_resumo, palavras,
                                   preparar_pipeline, projeto_fala, transcript_de, vad_de)

FRASE = palavras("Então, éé a gente foi lá, né, e foi muito bom.", 0.0)
DE_NOVO = palavras("Então a gente foi lá e foi muito bom mesmo.", 8.0)


def _rodar(tmp_path, monkeypatch, capsys=None, blocos=(FRASE,), chave=None, **kw):
    preparar_pipeline(monkeypatch, P, chave_openrouter=chave)
    man, pasta, _src = projeto_fala(tmp_path, transcript=transcript_de(*blocos),
                                    vad=vad_de(*blocos))
    P.rodar(man, pasta, "cronologica", "small", **kw)
    resumo = linha_resumo(capsys.readouterr().out) if capsys is not None else None
    return ler_manifesto(pasta), resumo


def _marcas(take):
    return {w["word"]: ("vicio" if w.get("vicio") else "marcador")
            for w in take["palavras"] if w.get("vicio_tipo")}


@pytest.mark.parametrize(("perfil", "esperado"), [
    (None, {"Então,": "marcador", "éé": "vicio", "né,": "marcador"}),
    ("limpo", {"Então,": "vicio", "éé": "vicio", "né,": "vicio"}),
    ("verbatim", {"Então,": "marcador", "éé": "marcador", "né,": "marcador"}),
])
def test_perfil_decide_o_que_e_riscado(tmp_path, monkeypatch, capsys, perfil, esperado):
    kw = {"perfil": perfil} if perfil else {}
    saida, resumo = _rodar(tmp_path, monkeypatch, capsys, **kw)
    take = saida["takes"][0]
    assert _marcas(take) == esperado
    assert take["texto"] == " ".join(w["word"] for w in FRASE), "texto nunca muda"
    nome = perfil or "natural"
    assert saida["limpeza"]["perfil"] == nome and resumo["motor"]["perfil"] == nome
    assert resumo["motor"]["vicios"] == {
        "vicio": sum(1 for v in esperado.values() if v == "vicio"),
        "marcador": sum(1 for v in esperado.values() if v == "marcador")}


def test_bloco_limpeza_no_topo_e_unidades_por_take(tmp_path, monkeypatch):
    saida, _r = _rodar(tmp_path, monkeypatch)
    lim = saida["limpeza"]
    assert set(lim) == {"versao", "perfil", "lexico", "jev", "regionalismos"}
    assert lim["jev"] == "auto" and lim["regionalismos"] == "manter"
    us = saida["takes"][0]["unidades"]
    assert [u["i0"] for u in us][0] == 0 and us[-1]["i1"] == len(FRASE)
    for a, b in zip(us, us[1:]):
        assert a["i1"] == b["i0"]


def test_config_corta_regionalismo_quando_pedido(tmp_path, monkeypatch):
    projeto = tmp_path / "_decupar" / "p1"
    (projeto / "falas").mkdir(parents=True)
    (projeto / "falas" / "config.json").write_text(
        json.dumps({"cortar_regionalismos": True, "asr": "whisperx"}), encoding="utf-8")
    saida, _r = _rodar(tmp_path, monkeypatch, livro=str(projeto))
    assert saida["limpeza"]["regionalismos"] == "cortar"


def test_grupos_ia_recebe_texto_limpo_e_usa_o_modelo_do_catalogo(tmp_path, monkeypatch):
    from brain.ia import openrouter as OR
    pedidos = []

    def chat_json(modelo, esquema=None, **kw):
        pedidos.append(dict(kw, modelo=modelo, esquema=esquema))
        return {"dados": {"grupos": [[0, 1]], "incompletas": [], "bastidor": []},
                "texto": "", "custo": 0.001, "estimado": False, "tokens": None,
                "tentativas": 1, "modelo": modelo}

    monkeypatch.setattr(OR, "chat_json", chat_json)
    saida, _r = _rodar(tmp_path, monkeypatch, blocos=(FRASE, DE_NOVO), chave="k")
    assert len(pedidos) == 1
    pedido = pedidos[0]
    assert pedido["modelo"] == "openai/gpt-6-luna"
    assert set(pedido["esquema"]["required"]) == {"grupos", "incompletas", "bastidor"}
    assert pedido["ferramenta"] == "narrativa" and pedido["esforco"] == "low"
    assert "politica" not in pedido, "política da fala (padrão do cliente)"
    assert pedido["session_id"].startswith("decupa-fala-")
    itens = json.loads(pedido["dado"].split("\n", 1)[1])
    assert "éé" not in itens[0]["texto"], "texto LIMPO: sem as palavras vicio"
    assert itens[0]["texto"].startswith("Então,")
    assert set(itens[0]) == {"id", "fonte", "texto", "dur_s", "fecha"}
    assert itens[0]["fecha"] is True and itens[0]["dur_s"] > 0
    assert pedido["dado"].startswith("TAKES:\n"), "transcrição primeiro (cache)"
    assert saida["modelo_grupos"] == "openai/gpt-6-luna"
    assert [t["grupo"] for t in saida["takes"]] == [1, 1]
    assert [t["pilha"] for t in saida["takes"]] == ["variacao", "ouro"]


def test_modelo_ia_qwen_usa_a_rota_legada(tmp_path, monkeypatch):
    chamadas = []
    monkeypatch.setattr(P, "_qwen_grupos", lambda takes: chamadas.append(len(takes)))
    monkeypatch.setattr(P, "_grupos_ia", lambda *a, **k: pytest.fail("não é a rota nova"))
    saida, _r = _rodar(tmp_path, monkeypatch, chave="k", modelo_ia=P.MODELO_QWEN)
    assert chamadas == [1]
    assert saida["modelo_grupos"] == "local", "Qwen sem resposta cai no local"


def test_modelo_ia_da_flag_vai_para_a_rota_nova(tmp_path, monkeypatch):
    vistos = []
    monkeypatch.setattr(P, "_grupos_ia", lambda takes, modelo, **k: vistos.append(modelo) or {
        "grupos": [], "incompletas": set(), "bastidor": set()})
    saida, _r = _rodar(tmp_path, monkeypatch, chave="k", modelo_ia="google/gemini-3.8-flash")
    assert vistos == ["google/gemini-3.8-flash"]
    assert saida["modelo_grupos"] == "google/gemini-3.8-flash"


@pytest.mark.parametrize(("jev", "liga"), [("on", True), ("auto", False), ("off", False)])
def test_jev_so_liga_o_juiz_da_limpeza_com_on(tmp_path, monkeypatch, jev, liga):
    chamou = []
    monkeypatch.setattr(P, "_juiz_de_vicios", lambda pasta: chamou.append(pasta))
    saida, _r = _rodar(tmp_path, monkeypatch, jev=jev)
    assert saida["limpeza"]["jev"] == jev
    assert bool(chamou) is liga


def test_juiz_de_vicios_pergunta_ao_jev_e_soma_o_custo(tmp_path, monkeypatch):
    from brain.ia import jev as JEV
    vistos = {}

    def em_lotes(itens, perguntas, **kw):
        vistos["itens"], vistos["kw"] = itens, kw
        kw["registrar"]("falas_limpeza", JEV.MODELO, "usd", 0.002, detalhe="x",
                        estimado=False)
        return {"itens": {i["id"]: {"ok": True, "respostas": {"cortar": {"valor": 0.9}}}
                          for i in itens}}

    monkeypatch.setattr(JEV, "em_lotes", em_lotes)
    custos = []
    monkeypatch.setattr(P, "registrar_custo", lambda *a, **k: custos.append(a) or True)
    P._zerar_custos()
    juiz = P._juiz_de_vicios(str(tmp_path))
    assert juiz([{"id": 0, "unidade": "eu acho que é a gente", "trecho": "é",
                  "palavra": "é", "indice_na_unidade": 3, "tipo": "hesitacao"}]) == [0.9]
    assert vistos["itens"][0]["state"] == "eu acho que [[é]] a gente"
    assert vistos["kw"]["ferramenta"] == "falas_limpeza" and vistos["kw"]["log"] == str(tmp_path)
    assert custos and P._custo_da_rodada()["jev_usd"] == 0.002
