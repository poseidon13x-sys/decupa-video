# -*- coding: utf-8 -*-
"""F4.2–F4.5 — passo 7 do pipeline: pilhas pela NOTA (`variantes.escolher`),
não mais «a última vence».

- a última tentativa incompleta perde para a completa anterior;
- empate (Δ < 0,05) → a ÚLTIMA; com juiz (Jev), ele desempata — em «auto»
  o juiz só desempata, e sem chave nada é pago;
- bastidor / diretor → lixo como hoje; take só com pista de retake → lixo
  (`motivo_pilha` «pista»); < 3 palavras → dúvida; «incompleta» da IA (25/09)
  → dúvida se a frase não fecha, segue normal se fecha, lixo só < 3 palavras;
- vencedora de 1 palavra proibida quando há alternativa;
- a variação fica visível: `variante{grupo, rank, de, score, escolhida,
  criterio, motivo}`, `motivo_pilha`, `qualidade{...}` e, dentro do take,
  unidades com grupo_variante/papel/rank + palavras `reinicio`;
- `analise_fala/decisoes_motor.jsonl` guarda o que foi decidido (sem texto)."""
import json
from pathlib import Path

import pytest

from brain.narrativa import pipeline_narrativa as P
from brain.tests.asr_fakes import (ler_manifesto, linha_resumo, palavras,
                                   preparar_pipeline, projeto_fala, transcript_de, vad_de)

COMPLETA = "A gente começou a empresa em dois mil e dez."
INCOMPLETA = "A gente começou a empresa em dois mil e"


def _bloco(frase, inicio, score=None):
    ws = palavras(frase, inicio)
    if score is not None:
        for w in ws:
            w["score"] = score
    return ws


def _ia_fixa(monkeypatch, grupos, incompletas=(), bastidor=()):
    """`_grupos_ia` falso: a «IA» devolve exatamente estes grupos."""
    vistos = []

    def falso(takes, modelo, session_id=None, esforco="low"):
        vistos.append({"n": len(takes), "modelo": modelo,
                       "textos": [P._texto_limpo(t) for t in takes]})
        return {"grupos": [list(g) for g in grupos], "incompletas": set(incompletas),
                "bastidor": set(bastidor)}

    monkeypatch.setattr(P, "_grupos_ia", falso)
    return vistos


def _rodar(tmp_path, monkeypatch, blocos, capsys=None, chave="k", **kw):
    preparar_pipeline(monkeypatch, P, chave_openrouter=chave)
    man, pasta, _src = projeto_fala(tmp_path, transcript=transcript_de(*blocos),
                                    vad=vad_de(*blocos))
    P.rodar(man, pasta, "cronologica", "small", **kw)
    resumo = linha_resumo(capsys.readouterr().out) if capsys is not None else None
    return ler_manifesto(pasta), resumo, pasta


def _decisoes(pasta):
    caminho = Path(pasta) / "analise_fala" / "decisoes_motor.jsonl"
    return [json.loads(l) for l in caminho.read_text(encoding="utf-8").splitlines() if l.strip()]


# --------------------------------------------------------------- nota decide
def test_a_ultima_incompleta_perde_para_a_completa_anterior(tmp_path, monkeypatch, capsys):
    _ia_fixa(monkeypatch, [[0, 1]])
    saida, resumo, _p = _rodar(tmp_path, monkeypatch,
                               (_bloco(COMPLETA, 0.0), _bloco(INCOMPLETA, 8.0)), capsys)
    t0, t1 = saida["takes"]
    assert [t0["pilha"], t1["pilha"]] == ["ouro", "variacao"], "a última NÃO vence mais sozinha"
    assert [t0["motivo_pilha"], t1["motivo_pilha"]] == ["vencedora", "variacao"]
    assert t0["variante"]["escolhida"] is True and t0["variante"]["rank"] == 1
    assert t1["variante"]["escolhida"] is False and t1["variante"]["rank"] == 2
    assert t1["variante"]["motivo"] == "vetada: frase incompleta"
    assert t0["qualidade"]["completa"] is True and t1["qualidade"]["completa"] is False
    assert [t0["grupo"], t1["grupo"]] == [1, 1]
    assert resumo["motor"]["retakes"]["grupos"] == 1
    assert resumo["motor"]["retakes"]["variacoes"] == 1


def test_empate_fica_a_ultima_mesmo_com_nota_um_pouco_menor(tmp_path, monkeypatch):
    # take0: ASR 1,0 → 0,900; take1: ASR 0,3 + posição → 0,895 — Δ 0,005 < 0,05
    _ia_fixa(monkeypatch, [[0, 1]])
    saida, _r, _p = _rodar(tmp_path, monkeypatch,
                           (_bloco(COMPLETA, 0.0, 1.0), _bloco(COMPLETA, 8.0, 0.3)), chave=None)
    t0, t1 = saida["takes"]
    assert t0["variante"]["score"] > t1["variante"]["score"]
    assert [t0["pilha"], t1["pilha"]] == ["variacao", "ouro"]
    assert t1["variante"]["criterio"] == "ultima"
    assert "a última" in t1["variante"]["motivo"]


def test_nota_clara_vence_mesmo_sendo_a_primeira(tmp_path, monkeypatch):
    _ia_fixa(monkeypatch, [[0, 1]])
    ruim = _bloco("Então éé a gente éé começou éé a empresa em dois mil e dez.", 8.0, 0.5)
    saida, _r, _p = _rodar(tmp_path, monkeypatch, (_bloco(COMPLETA, 0.0, 0.95), ruim), chave=None)
    t0, t1 = saida["takes"]
    assert [t0["pilha"], t1["pilha"]] == ["ouro", "variacao"]
    assert t0["variante"]["criterio"] == "score"
    assert t0["variante"]["motivo"].startswith("maior nota")


@pytest.mark.parametrize("jev", ["auto", "on"])
def test_juiz_desempata_com_chave(tmp_path, monkeypatch, jev):
    from brain.ia import jev as JEV
    perguntas = []

    def decidir(state, pergs, **kw):
        perguntas.append([p["type"] for p in pergs.values()])
        assert kw["ferramenta"] == "falas_variantes" and kw["etapa"] == "variantes"
        assert kw["chave"] == "k" and kw["log"]
        return {"ok": True, "respostas": {"melhor": {"valor": "a", "confianca": 0.9}},
                "custo": 0.001, "fonte": "jev"}

    monkeypatch.setattr(JEV, "decidir", decidir)
    _ia_fixa(monkeypatch, [[0, 1]])
    saida, _r, _p = _rodar(tmp_path, monkeypatch,
                           (_bloco(COMPLETA, 0.0, 1.0), _bloco(COMPLETA, 8.0, 0.3)), jev=jev)
    t0, t1 = saida["takes"]
    assert [t0["pilha"], t1["pilha"]] == ["ouro", "variacao"], "o juiz escolheu a versão «a»"
    assert t0["variante"]["criterio"] == "jev"
    assert perguntas and all(tipos == ["choice"] for tipos in perguntas)


def test_sem_chave_ou_com_jev_off_o_juiz_nao_e_chamado(tmp_path, monkeypatch):
    from brain.ia import jev as JEV
    monkeypatch.setattr(JEV, "decidir", lambda *a, **k: pytest.fail("juiz não devia ser chamado"))
    _ia_fixa(monkeypatch, [[0, 1]])
    saida, _r, _p = _rodar(tmp_path, monkeypatch,
                           (_bloco(COMPLETA, 0.0, 1.0), _bloco(COMPLETA, 8.0, 0.3)), jev="off")
    assert saida["takes"][1]["variante"]["criterio"] == "ultima"


# ------------------------------------------------------------ lixo como hoje
def test_bastidor_vai_para_o_lixo_e_incompleta_fechada_concorre(tmp_path, monkeypatch):
    # 25/09 (bancada DEPOIMENTOS): «incompleta» da IA não manda mais para o lixo;
    # a frase do take 1 fecha (ponto final) → concorre como qualquer outro
    _ia_fixa(monkeypatch, [[0, 1, 2]], incompletas=[1], bastidor=[0])
    # o bastidor tem pista lexical («peraí», «tá gravando»): a IA está corroborada
    blocos = (_bloco("Peraí, tá gravando já? Pode começar.", 0.0, 1.0), _bloco(COMPLETA, 8.0, 1.0),
              _bloco("A gente começou a empresa em dois mil e dez com três pessoas.", 16.0, 0.5))
    saida, _r, _p = _rodar(tmp_path, monkeypatch, blocos, chave=None)
    tks = saida["takes"]
    assert tks[0]["pilha"] == "lixo" and tks[0]["motivo_pilha"] == "bastidor"
    assert tks[0]["variante"]["motivo"] == "descartada: conversa de bastidor"
    assert tks[1]["pilha"] in ("ouro", "variacao") and tks[1]["motivo_pilha"] != "incompleta"
    assert sorted(t["pilha"] for t in tks[1:]) == ["ouro", "variacao"]
    assert tks[1]["qualidade"]["completa"] is True, "fechou a frase: a IA não derruba"


def test_incompleta_aberta_no_fim_do_audio_vai_para_a_duvida(tmp_path, monkeypatch):
    # a gravação corta a frase: sem pontuação e só 0,1 s de áudio depois
    _ia_fixa(monkeypatch, [], incompletas=[1])
    b0, b1 = _bloco(COMPLETA, 0.0), _bloco(INCOMPLETA, 8.0)
    preparar_pipeline(monkeypatch, P, chave_openrouter=None)
    man, pasta, _src = projeto_fala(tmp_path, transcript=transcript_de(b0, b1),
                                    vad=vad_de(b0, b1, dur=b1[-1]["end"] + 0.1))
    P.rodar(man, pasta, "cronologica", "small")
    t0, t1 = ler_manifesto(pasta)["takes"]
    assert t0["pilha"] == "ouro", "a emenda liga os dois; a completa fica"
    assert (t1["pilha"], t1["motivo_pilha"]) == ("duvida", "incompleta → dúvida")
    assert t1["qualidade"]["completa"] is False


def test_diretor_vai_para_o_lixo_dentro_e_fora_de_grupo():
    def take(frase, inicio, frac=0.0):
        ws = palavras(frase, inicio)
        from brain.falas import unidades as U
        return {"src": "A", "in": ws[0]["start"], "out": ws[-1]["end"], "texto": frase,
                "palavras": ws, "pausas": [], "frac_diretor": frac,
                "unidades": U.segmentar(ws, [])}

    takes = [take(COMPLETA, 0.0, frac=0.9), take(COMPLETA, 8.0),
             take("E como foi o começo de tudo?", 16.0, frac=1.0)]
    res = {"grupos": [[0, 1]], "incompletas": set(), "bastidor": set()}
    pilha, motivo, variante, decisoes, _j = P._pilhas_por_score(takes, [[0, 1]], res, None)
    assert pilha == {0: "lixo", 1: "ouro", 2: "lixo"}
    assert motivo == {0: "diretor", 1: "vencedora", 2: "diretor"}
    assert variante[0]["escolhida"] is False and variante[0]["rank"] == 2
    assert 2 not in variante, "fora de grupo não tem variante"
    assert decisoes[0]["descartados"] == {0: "diretor"} and decisoes[0]["escolhida"] == 1


def test_take_so_com_pista_de_retake_vai_para_o_lixo(tmp_path, monkeypatch):
    _ia_fixa(monkeypatch, [])
    blocos = (_bloco(COMPLETA, 0.0), _bloco("Desculpa, vou de novo.", 8.0))
    saida, _r, _p = _rodar(tmp_path, monkeypatch, blocos, chave=None)
    t0, t1 = saida["takes"]
    assert t0["pilha"] == "ouro" and t0["motivo_pilha"] == "unica" and t0["variante"] is None
    assert t1["pilha"] == "lixo" and t1["motivo_pilha"] == "pista"


def test_curta_fora_de_grupo_continua_duvida(tmp_path, monkeypatch):
    _ia_fixa(monkeypatch, [])
    saida, _r, _p = _rodar(tmp_path, monkeypatch,
                           (_bloco(COMPLETA, 0.0), _bloco("Muito bom.", 8.0)), chave=None)
    assert [t["pilha"] for t in saida["takes"]] == ["ouro", "duvida"]
    assert saida["takes"][1]["motivo_pilha"] == "curta"


def test_uma_palavra_nao_vence_quando_ha_alternativa(tmp_path, monkeypatch):
    _ia_fixa(monkeypatch, [[0, 1]])
    blocos = (_bloco("Obrigado a todos vocês.", 0.0, 0.6), _bloco("Obrigado.", 8.0, 1.0))
    saida, _r, _p = _rodar(tmp_path, monkeypatch, blocos, chave=None)
    t0, t1 = saida["takes"]
    assert [t0["pilha"], t1["pilha"]] == ["ouro", "variacao"]
    assert t1["variante"]["motivo"] == "vetada: uma palavra só"


# ---------------------------------------------------------- variação visível
def test_variacao_visivel_no_take_e_nas_unidades(tmp_path, monkeypatch):
    _ia_fixa(monkeypatch, [])
    frase = "A gente começou em... A gente começou em dois mil e dez."
    saida, resumo, pasta = _rodar(tmp_path, monkeypatch, (_bloco(frase, 0.0),), chave=None)
    tk = saida["takes"][0]
    assert tk["texto"] == frase, "texto nunca muda"
    u0, u1 = tk["unidades"]
    assert u0["grupo_variante"] == u1["grupo_variante"] == "v1"
    assert (u0["papel"], u1["papel"]) == ("variacao", "escolhida")
    assert (u0["rank"], u1["rank"]) == (2, 1)
    tentativa = tk["palavras"][u0["i0"]:u0["i1"]]
    assert all(w["vicio_tipo"] == "reinicio" and w["vicio"] for w in tentativa)
    assert not any(w.get("vicio") for w in tk["palavras"][u1["i0"]:u1["i1"]])
    assert set(tk["qualidade"]) == {"asr_media", "vicios_por_min", "palavras_por_s",
                                    "pausas_longas", "completa"}
    assert tk["qualidade"]["vicios_por_min"] > 0 and tk["qualidade"]["asr_media"] == 0.9
    assert saida["variantes"]["versao"] == 1 and saida["variantes"]["grupos"] == 1
    etapas = [d["etapa"] for d in _decisoes(pasta)]
    assert etapas[:1] == ["rodada"] and "variantes_no_take" in etapas and "grupos" in etapas


def test_verbatim_marca_a_tentativa_como_marcador(tmp_path, monkeypatch):
    _ia_fixa(monkeypatch, [])
    frase = "A gente começou em... A gente começou em dois mil e dez."
    saida, _r, _p = _rodar(tmp_path, monkeypatch, (_bloco(frase, 0.0),), chave=None,
                           perfil="verbatim")
    tk = saida["takes"][0]
    tentativa = tk["palavras"][tk["unidades"][0]["i0"]:tk["unidades"][0]["i1"]]
    assert all(w.get("marcador") and not w.get("vicio") for w in tentativa)


def test_decisoes_motor_registra_pilhas_sem_texto(tmp_path, monkeypatch):
    _ia_fixa(monkeypatch, [[0, 1]])
    _s, _r, pasta = _rodar(tmp_path, monkeypatch,
                           (_bloco(COMPLETA, 0.0), _bloco(INCOMPLETA, 8.0)), chave=None)
    regs = _decisoes(pasta)
    pilhas = [r for r in regs if r["etapa"] == "pilhas"][0]["decisoes"][0]
    assert pilhas["membros"] == [0, 1] and pilhas["escolhida"] == 0
    assert pilhas["criterio"] == "score" and [x[0] for x in pilhas["ranking"]] == [0, 1]
    grupos = [r for r in regs if r["etapa"] == "grupos"][0]
    assert grupos["fonte"] == "ia" and grupos["aplicado"] == [[0, 1]]
    bruto = (Path(pasta) / "analise_fala" / "decisoes_motor.jsonl").read_text(encoding="utf-8")
    assert "empresa" not in bruto, "nada de texto de fala no registro"


def test_rodar_duas_vezes_da_o_mesmo_manifesto(tmp_path, monkeypatch):
    _ia_fixa(monkeypatch, [[0, 1]])
    frase = "A gente começou em... A gente começou em dois mil e dez."
    blocos = (_bloco(frase, 0.0), _bloco(INCOMPLETA, 10.0))
    a, _r, pasta = _rodar(tmp_path, monkeypatch, blocos, chave=None, sem_sprites=True)
    man = str(Path(tmp_path) / "manifest_in.json")
    P.rodar(man, pasta, "cronologica", "small", sem_sprites=True)
    b = ler_manifesto(pasta)
    for x in (a, b):
        x.pop("custo", None)
    assert [t["pilha"] for t in a["takes"]] == [t["pilha"] for t in b["takes"]]
    assert a["takes"] == b["takes"]


# ------------------------------------ «incompleta» da IA (bancada DEPOIMENTOS, 25/09)
def _take_sintetico(frase, inicio, frac=0.0, pausa_fim=None):
    from brain.falas import unidades as U
    ws = palavras(frase, inicio)
    return {"src": "A", "in": ws[0]["start"], "out": ws[-1]["end"], "texto": frase,
            "palavras": ws, "pausas": [], "frac_diretor": frac, "pausa_fim": pausa_fim,
            "unidades": U.segmentar(ws, [])}


def _res(incompletas=(), bastidor=(), grupos=()):
    return {"grupos": [list(g) for g in grupos], "incompletas": set(incompletas),
            "bastidor": set(bastidor)}


@pytest.mark.parametrize("frase,pausa_fim,pilha,motivo", [
    # aberta (sem pontuação, emendada) → dúvida, nunca lixo
    ("a gente trabalha muito com o", 0.1, "duvida", "incompleta → dúvida"),
    ("a gente trabalha muito com o", None, "duvida", "incompleta → dúvida"),
    # fecha por pontuação final (>= 4 palavras) → segue normal
    ("A gente trabalha muito aqui.", 0.1, "ouro", "unica"),
    # fecha por pausa >= 0,45 s no fim (>= 4 palavras) → segue normal
    ("a gente trabalha muito aqui", 0.45, "ouro", "unica"),
    ("a gente trabalha muito aqui", 0.8, "ouro", "unica"),
    # pausa longa mas só 3 palavras: não conta como fechada → dúvida
    ("a gente trabalha", 2.0, "duvida", "incompleta → dúvida"),
    # < 3 palavras: aí sim lixo
    ("a gente", 2.0, "lixo", "incompleta"),
])
def test_incompleta_da_ia_fora_de_grupo(frase, pausa_fim, pilha, motivo):
    takes = [_take_sintetico(frase, 0.0, pausa_fim=pausa_fim)]
    pilhas, motivos, _v, _d, _j = P._pilhas_por_score(takes, [], _res(incompletas=[0]), None)
    assert (pilhas[0], motivos[0]) == (pilha, motivo)


def test_incompleta_so_vai_ao_lixo_com_bastidor_ou_diretor():
    takes = [_take_sintetico("peraí a gente trabalha muito com o", 0.0, pausa_fim=0.1),
             _take_sintetico("a gente trabalha muito com o", 8.0, frac=0.7, pausa_fim=0.1),
             _take_sintetico("a gente trabalha muito com o", 16.0, pausa_fim=0.1)]
    pilhas, motivos, _v, _d, _j = P._pilhas_por_score(
        takes, [], _res(incompletas=[0, 1, 2], bastidor=[0]), None)
    assert [pilhas[i] for i in range(3)] == ["lixo", "lixo", "duvida"]
    assert [motivos[i] for i in range(3)] == ["bastidor", "diretor", "incompleta → dúvida"]


def test_incompleta_aberta_no_grupo_vai_para_a_duvida_e_nao_concorre():
    takes = [_take_sintetico(COMPLETA, 0.0, pausa_fim=2.0),
             _take_sintetico("a gente começou a empresa em dois mil e", 8.0, pausa_fim=0.2)]
    pilhas, motivos, variante, decisoes, _j = P._pilhas_por_score(
        takes, [[0, 1]], _res(incompletas=[1], grupos=[[0, 1]]), None)
    assert (pilhas[0], motivos[0]) == ("ouro", "vencedora")
    assert (pilhas[1], motivos[1]) == ("duvida", "incompleta → dúvida")
    assert variante[0]["motivo"] == "a única versão válida do grupo"
    assert variante[1]["escolhida"] is False and variante[1]["rank"] == 2
    assert variante[1]["motivo"].startswith("na dúvida")
    assert decisoes[0]["validos"] == [0] and decisoes[0]["duvida"] == [1]
    assert decisoes[0]["descartados"] == {}


def test_incompleta_fechada_no_grupo_concorre_pela_nota():
    takes = [_take_sintetico(COMPLETA, 0.0, pausa_fim=2.0),
             _take_sintetico(COMPLETA, 8.0, pausa_fim=2.0)]
    pilhas, motivos, _v, decisoes, _j = P._pilhas_por_score(
        takes, [[0, 1]], _res(incompletas=[0], grupos=[[0, 1]]), None)
    assert sorted(pilhas.values()) == ["ouro", "variacao"]
    assert "lixo" not in pilhas.values() and decisoes[0]["validos"] == [0, 1]


# ------------------------------- pedaço de outro trecho do grupo (25/09)
LONGA = ("Este evento representa muito para a gente porque junta todo mundo da empresa "
         "num lugar só e mostra o cuidado com cada pessoa.")


@pytest.mark.parametrize("pedaco,inicio", [
    ("junta todo mundo da empresa num lugar só.", 30.0),       # texto contido no maior
    ("A festa foi linda.", 30.0),                               # <= 6 palavras × 23 (>= 3×)
    ("A festa foi linda demais para todos nós.", 30.0),  # 8 palavras, dur 34 % da do maior
])
def test_pedaco_de_outro_trecho_do_grupo_nunca_fica_ouro(pedaco, inicio):
    takes = [_take_sintetico(LONGA, 0.0, pausa_fim=2.0),
             _take_sintetico(pedaco, inicio, pausa_fim=2.0)]
    for w in takes[1]["palavras"]:
        w["score"] = 1.0                     # o pedaço até tem nota melhor
    for w in takes[0]["palavras"]:
        w["score"] = 0.5
    pilhas, motivos, variante, decisoes, _j = P._pilhas_por_score(
        takes, [[0, 1]], _res(grupos=[[0, 1]]), None)
    assert (pilhas[0], motivos[0]) == ("ouro", "vencedora")
    assert (pilhas[1], motivos[1]) == ("variacao", "pedaço de 0")
    assert variante[1]["motivo"] == "pedaço de 0" and variante[1]["escolhida"] is False
    assert variante[0]["escolhida"] is True
    assert decisoes[0]["escolhida"] == 0 and decisoes[0]["pedacos"] == {1: 0}


def test_versoes_do_mesmo_tamanho_nao_sao_pedaco():
    takes = [_take_sintetico(COMPLETA, 0.0, pausa_fim=2.0),
             _take_sintetico("A gente abriu a empresa em dois mil e dez.", 8.0, pausa_fim=2.0)]
    pilhas, motivos, _v, decisoes, _j = P._pilhas_por_score(
        takes, [[0, 1]], _res(grupos=[[0, 1]]), None)
    assert decisoes[0]["pedacos"] == {}
    assert sorted(motivos.values()) == ["variacao", "vencedora"]


def test_pedaco_nao_conta_contra_maior_no_lixo():
    # o maior é bastidor (voz do diretor): o pedaço é a única versão válida e continua ouro
    takes = [_take_sintetico(LONGA, 0.0, frac=0.7, pausa_fim=2.0),
             _take_sintetico("A festa foi linda.", 30.0, pausa_fim=2.0)]
    pilhas, motivos, _v, _d, _j = P._pilhas_por_score(
        takes, [[0, 1]], _res(bastidor=[0], grupos=[[0, 1]]), None)
    assert (pilhas[0], pilhas[1]) == ("lixo", "ouro")


# ------------------------- «bastidor» só da IA precisa de corroboração (25/09)
TESTEMUNHO = "O evento foi muito bom e a equipe cuidou de tudo com carinho."


def test_bastidor_so_da_ia_sem_corroboracao_vai_para_a_duvida():
    takes = [_take_sintetico(TESTEMUNHO, 0.0, pausa_fim=2.0)]
    pilhas, motivos, _v, _d, _j = P._pilhas_por_score(takes, [], _res(bastidor=[0]), None)
    assert (pilhas[0], motivos[0]) == ("duvida", "bastidor (IA) → dúvida")


@pytest.mark.parametrize("frase,frac,jev,pilha", [
    (TESTEMUNHO, 0.7, None, "lixo"),                                    # voz do diretor
    ("Desculpa, deixa eu ver se tá gravando aqui.", 0.0, None, "lixo"),  # pista lexical
    ("Beleza, pode começar quando quiser, tudo certo.", 0.0, None, "lixo"),
    (TESTEMUNHO, 0.0, 0.85, "lixo"),                                    # Jev >= 0,7
    (TESTEMUNHO, 0.0, 0.7, "lixo"),
    (TESTEMUNHO, 0.0, 0.6, "duvida"),                                   # Jev inseguro
])
def test_bastidor_da_ia_com_corroboracao_vai_para_o_lixo(frase, frac, jev, pilha):
    takes = [_take_sintetico(frase, 0.0, frac=frac, pausa_fim=2.0)]
    res = _res(bastidor=[0])
    if jev is not None:
        res["bastidor_jev"] = {0: jev}
    pilhas, motivos, _v, _d, _j = P._pilhas_por_score(takes, [], res, None)
    assert pilhas[0] == pilha
    assert motivos[0] == ("bastidor" if pilha == "lixo" else "bastidor (IA) → dúvida")


def test_bastidor_em_duvida_no_grupo_nao_concorre():
    takes = [_take_sintetico(TESTEMUNHO, 0.0, pausa_fim=2.0),
             _take_sintetico(TESTEMUNHO, 8.0, pausa_fim=2.0)]
    pilhas, motivos, variante, decisoes, _j = P._pilhas_por_score(
        takes, [[0, 1]], _res(bastidor=[1], grupos=[[0, 1]]), None)
    assert (pilhas[0], motivos[0]) == ("ouro", "vencedora")
    assert (pilhas[1], motivos[1]) == ("duvida", "bastidor (IA) → dúvida")
    assert variante[1]["motivo"] == "na dúvida: a IA achou que é bastidor"
    assert decisoes[0]["validos"] == [0] and decisoes[0]["duvida"] == [1]


def test_jev_do_bastidor_so_pergunta_o_que_nao_tem_corroboracao(tmp_path, monkeypatch):
    from brain.ia import jev as JEV
    chamadas = []

    def decidir(state, pergs, **kw):
        chamadas.append((state, pergs, kw))
        return {"ok": True, "fonte": "jev", "custo": 0.0001,
                "respostas": {k: {"tipo": "noul", "valor": 0.9} for k in pergs}}

    monkeypatch.setattr(JEV, "decidir", decidir)
    takes = [_take_sintetico(TESTEMUNHO, 0.0), _take_sintetico(TESTEMUNHO, 8.0, frac=0.8),
             _take_sintetico("Peraí, vou de novo.", 16.0), _take_sintetico(TESTEMUNHO, 24.0)]
    juiz = {"chave": "k", "registrar": None, "session_id": "s"}
    notas = P._jev_bastidor(takes, _res(bastidor=[0, 1, 2]), juiz, str(tmp_path))
    assert notas == {0: 0.9}, "só o take 0 não tinha corroboração local (o 3 nem é bastidor)"
    assert len(chamadas) == 1
    _state, pergs, kw = chamadas[0]
    (q,) = pergs.values()
    assert q["type"] == "noul" and isinstance(q["criteria"], dict)
    assert "backstage" in q["instructions"] and kw["etapa"] == "bastidor"
    assert P._jev_bastidor(takes, _res(bastidor=[0]), None, str(tmp_path)) == {}, "sem juiz"
