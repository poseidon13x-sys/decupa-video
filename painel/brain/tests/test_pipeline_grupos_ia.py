# -*- coding: utf-8 -*-
"""F4.2/F4.4 — passo 6 do pipeline: grupos de retake = IA (texto limpo) ∪
emenda local entre takes (`variantes.grupos_entre_takes`), com o antigo
`_grupos_local` como piso quando a IA não responde.

- a emenda local acha o recomeço que a IA deixou passar;
- a emenda NÃO junta dois takes longos só porque a frase da ponta se parece;
- sem chave: `_grupos_local` (piso) ∪ emenda, `modelo_grupos` = "local";
- ids fora da faixa na resposta da IA são ignorados;
- a IA recebe o texto sem a tentativa abandonada dentro do take;
- `modelo_grupos` = o modelo que respondeu de fato."""
import json
from pathlib import Path

from brain.narrativa import pipeline_narrativa as P
from brain.tests.asr_fakes import (ler_manifesto, palavras, preparar_pipeline,
                                   projeto_fala, transcript_de, vad_de)


def _chat_json_fixo(monkeypatch, dados):
    from brain.ia import openrouter as OR
    pedidos = []

    def chat_json(modelo, esquema=None, **kw):
        pedidos.append(dict(kw, modelo=modelo))
        return {"dados": dados, "texto": "", "custo": 0.0, "estimado": False,
                "tokens": None, "tentativas": 1, "modelo": modelo}

    monkeypatch.setattr(OR, "chat_json", chat_json)
    return pedidos


def _rodar(tmp_path, monkeypatch, blocos, chave="k", **kw):
    preparar_pipeline(monkeypatch, P, chave_openrouter=chave)
    man, pasta, _src = projeto_fala(tmp_path, transcript=transcript_de(*blocos),
                                    vad=vad_de(*blocos))
    P.rodar(man, pasta, "cronologica", "small", **kw)
    return ler_manifesto(pasta), pasta


def _registro(pasta, etapa):
    linhas = (Path(pasta) / "analise_fala" / "decisoes_motor.jsonl").read_text(
        encoding="utf-8").splitlines()
    return [json.loads(l) for l in linhas if json.loads(l)["etapa"] == etapa][-1]


def test_emenda_local_junta_o_recomeco_que_a_ia_nao_viu(tmp_path, monkeypatch):
    _chat_json_fixo(monkeypatch, {"grupos": [], "incompletas": [], "bastidor": []})
    blocos = (palavras("O que você acha", 0.0), palavras("O que você acha do espaço?", 6.0))
    saida, pasta = _rodar(tmp_path, monkeypatch, blocos)
    t0, t1 = saida["takes"]
    assert [t0["grupo"], t1["grupo"]] == [1, 1]
    assert [t0["pilha"], t1["pilha"]] == ["variacao", "ouro"]
    assert saida["modelo_grupos"] == "openai/gpt-6-luna", "o modelo que respondeu"
    reg = _registro(pasta, "grupos")
    assert reg["resposta"]["grupos"] == [] and reg["emenda"] == [[0, 1]]
    assert reg["aplicado"] == [[0, 1]] and reg["piso"] == []


def test_emenda_nao_junta_dois_takes_longos_pela_frase_da_ponta(tmp_path, monkeypatch):
    _chat_json_fixo(monkeypatch, {"grupos": [], "incompletas": [], "bastidor": []})
    a = palavras("A empresa nasceu de um sonho antigo da família inteira. "
                 "A gente trabalhou muito para chegar até aqui. Foi muito bom estar aqui.", 0.0)
    b = palavras("Foi muito bom estar aqui hoje. Agora eu quero falar de outra coisa "
                 "bem diferente que aconteceu no ano passado com a equipe toda.", 14.0)
    saida, pasta = _rodar(tmp_path, monkeypatch, (a, b))
    assert [t["grupo"] for t in saida["takes"]] == [None, None]
    assert [t["pilha"] for t in saida["takes"]] == ["ouro", "ouro"]
    assert _registro(pasta, "grupos")["emenda"] == []


def test_ia_une_takes_de_longe_e_a_uniao_e_transitiva(tmp_path, monkeypatch):
    _chat_json_fixo(monkeypatch, {"grupos": [[1, 2]], "incompletas": [], "bastidor": []})
    blocos = (palavras("O que você acha", 0.0), palavras("O que você acha do espaço?", 6.0),
              palavras("Qual é a sua opinião sobre o espaço?", 40.0))
    saida, pasta = _rodar(tmp_path, monkeypatch, blocos)
    assert [t["grupo"] for t in saida["takes"]] == [1, 1, 1]
    assert [t["variante"]["de"] for t in saida["takes"]] == [3, 3, 3]
    assert sum(1 for t in saida["takes"] if t["pilha"] == "ouro") == 1


def test_sem_chave_usa_o_piso_local_e_marca_local(tmp_path, monkeypatch, capsys):
    blocos = (palavras("Eu gosto muito desse lugar aqui.", 0.0),
              palavras("Eu gosto muito deste lugar aqui.", 30.0))
    saida, pasta = _rodar(tmp_path, monkeypatch, blocos, chave=None)
    assert saida["modelo_grupos"] == "local"
    assert [t["grupo"] for t in saida["takes"]] == [1, 1]
    assert "agrupamento local" in capsys.readouterr().out
    reg = _registro(pasta, "grupos")
    assert reg["fonte"] == "local" and reg["resposta"] is None and reg["piso"] == [[0, 1]]


def test_ids_fora_da_faixa_na_resposta_sao_ignorados(tmp_path, monkeypatch):
    monkeypatch.setattr(P, "_grupos_ia", lambda *a, **k: {
        "grupos": [[0, 7], [-1, 1]], "incompletas": {9, "x"}, "bastidor": {5}})
    blocos = (palavras("Eu gosto muito desse lugar aqui.", 0.0),
              palavras("A equipe fez um trabalho lindo.", 30.0))
    saida, _p = _rodar(tmp_path, monkeypatch, blocos)
    assert [t["grupo"] for t in saida["takes"]] == [None, None]
    assert [t["pilha"] for t in saida["takes"]] == ["ouro", "ouro"]


def test_ia_recebe_o_texto_sem_a_tentativa_abandonada(tmp_path, monkeypatch):
    pedidos = _chat_json_fixo(monkeypatch, {"grupos": [], "incompletas": [], "bastidor": []})
    frase = "A gente começou em... A gente começou em dois mil e dez."
    _rodar(tmp_path, monkeypatch, (palavras(frase, 0.0),))
    itens = json.loads(pedidos[0]["dado"].split("\n", 1)[1])
    assert itens[0]["texto"] == "A gente começou em dois mil e dez."
    assert pedidos[0]["ferramenta"] == "narrativa"
    assert pedidos[0]["detalhe"] == "agrupamento de falas"


def test_qwen_legado_continua_com_a_mesma_rota(tmp_path, monkeypatch):
    chamadas = []
    monkeypatch.setattr(P, "_qwen_grupos", lambda takes: chamadas.append(len(takes)) or {
        "grupos": [[0, 1]], "incompletas": set(), "bastidor": set()})
    blocos = (palavras("Eu gosto muito desse lugar aqui.", 0.0),
              palavras("Eu gosto demais desse lugar aqui, viu.", 30.0))
    saida, _p = _rodar(tmp_path, monkeypatch, blocos, modelo_ia=P.MODELO_QWEN)
    assert chamadas == [2]
    assert saida["modelo_grupos"] == P.MODELO_QWEN
    assert [t["grupo"] for t in saida["takes"]] == [1, 1]
