# -*- coding: utf-8 -*-
"""O Diretor OUVINDO a trilha da timeline (pedido do editor, 02/08/2026).

A leitura da trilha entra como `camada["trilha"]` (coords de TIMELINE, separada
de `camada["musica"]`, que é coords de ARQUIVO). O que se protege aqui:

  • cada vão dos markers ganha seção/energia/acento — e a DURAÇÃO não muda
    (onde cortar é decisão do editor, não do Diretor);
  • a escolha de take casa a energia da música com a energia do take, sem
    atropelar a ordem-eixo (narrativa/plano);
  • sem trilha, tudo se comporta exatamente como antes (regressão);
  • trilha ausente/estragada nunca impede a montagem.

Rodar: py -3.12 -m pytest brain/editar/test_trilha_consumo.py -q
"""
import json
import random

import pytest

from brain.editar import diretor as D
from brain.editar import montador as M


PASSO = 0.05


def _trilha(energia_por_faixa, drops=(6.0,), fills=(), dur=20.0):
    """Trilha sintética: `energia_por_faixa` = [(t0, t1, valor)]."""
    n = int(round(dur / PASSO))
    v = [0.0] * n
    for t0, t1, val in energia_por_faixa:
        for k in range(int(t0 / PASSO), min(n, int(t1 / PASSO))):
            v[k] = val
    primeiro = float(drops[0]) if drops else 0.0
    return {
        "versao": 1, "fonte": "timeline", "coords": "timeline",
        "sequenceId": "seq-A", "dur_s": dur, "assinatura": "abc",
        "musicas": [{"path": "G:/a.wav", "nome": "a.wav",
                     "trechos": [{"inicio": 0.0, "fim": dur,
                                  "fonte_in": 0.0, "fonte_out": dur}]}],
        "drop_s": primeiro, "drops": list(drops),
        "secoes": {"pre_drop": [0.0, primeiro], "drop": [primeiro, dur - 2.0],
                   "fade": [dur - 2.0, dur]},
        "fills": [{"t": t, "intensidade": i} for t, i in fills],
        "silencios": [], "energia": {"passo_s": PASSO, "v": v}, "avisos": [],
    }


def _take(src, energia=None, dur=6.0, score=0.5):
    take = {"src": src, "orig": f"G:/{src}.MOV", "in": 0.0, "out": dur,
            "score": score, "tier": 0, "nome": src}
    if energia is not None:
        take["mov"] = {"mag_media": energia * 12.0}
    return take


# ---------------------------------------------------------------------------
# vãos dos markers
# ---------------------------------------------------------------------------
def test_o_vao_sabe_a_secao_a_energia_e_o_acento_sem_mudar_de_duracao():
    cortes = [2.0, 5.0, 9.0, 12.0]
    trilha = _trilha([(0.0, 6.0, 0.1), (6.0, 20.0, 0.9)],
                     drops=(6.0,), fills=[(9.5, 2.1), (3.0, 1.2)])
    camada = {"id": "cm", "cutTimes": cortes, "primeiraBatida": cortes[0],
              "trilha": trilha}
    slots, fundidos = M.planejar_slots_cortes(cortes, camada, t_ref=cortes[0])
    assert fundidos == 0
    assert [round(s["dur_s"], 3) for s in slots] == [3.0, 4.0, 3.0]
    assert [round(s["t"], 3) for s in slots] == [0.0, 3.0, 7.0]
    # a seção sai do tempo ABSOLUTO da timeline e do INÍCIO do vão (o instante do
    # corte), igual ao resto do motor: o vão que começa em 5,0s ainda é pre_drop
    assert [s["secao"] for s in slots] == ["pre_drop", "pre_drop", "drop"]
    assert slots[0]["energia"] == pytest.approx(0.1, abs=0.02)
    # ...mas a ENERGIA é a média do vão inteiro, então o vão que atravessa a
    # virada já chega forte pro Diretor (é ela que escolhe o take)
    assert slots[1]["energia"] > slots[0]["energia"]
    assert slots[2]["energia"] == pytest.approx(0.9, abs=0.02)
    # acento forte (2.1) cai no 3º vão; o fraquinho (1.2) não conta
    assert [s["acento"] for s in slots] == [False, False, True]

    # sem trilha: mesmas durações, mesmos t, e nenhuma leitura inventada
    sem = M.planejar_slots_cortes(cortes, {"id": "cm", "cutTimes": cortes},
                                  t_ref=cortes[0])[0]
    assert [round(s["dur_s"], 3) for s in sem] == [round(s["dur_s"], 3) for s in slots]
    assert all("energia" not in s and "acento" not in s for s in sem)
    assert all(s["secao"] == "drop" for s in sem)   # default de sempre


def test_vao_curto_continua_fundindo_com_a_trilha_ligada():
    cortes = [0.0, 0.05, 4.0]          # o 1º vão é uma piscada
    camada = {"cutTimes": cortes, "trilha": _trilha([(0.0, 20.0, 0.5)])}
    slots, fundidos = M.planejar_slots_cortes(cortes, camada, t_ref=0.0)
    assert fundidos == 1
    assert len(slots) == 1 and slots[0]["dur_s"] == pytest.approx(4.0)


# ---------------------------------------------------------------------------
# escolha de take pela energia
# ---------------------------------------------------------------------------
def test_energia_do_take_sai_do_movimento_ou_das_tags_e_some_quando_nao_da():
    assert M.energia_do_take(_take("a", energia=0.9)) == pytest.approx(0.9, abs=0.01)
    assert M.energia_do_take({"mov_tags": ["intenso"]}) == 0.85
    assert M.energia_do_take({"mov_tags": ["estatico"]}) == 0.15
    assert M.energia_do_take({"src": "sem dados"}) is None
    # mag_media absurda não vira energia > 1
    assert M.energia_do_take({"mov": {"mag_media": 90}}) == 1.0


def test_vao_forte_puxa_take_intenso_e_vao_calmo_puxa_take_parado():
    pool = [_take("parado", energia=0.1), _take("medio", energia=0.5),
            _take("intenso", energia=0.95)]
    perfil = {"reuso": "nunca", "janela_antirep": 3, "corte": "inicio"}
    rng = random.Random(1)

    def escolha(energia):
        slot = {"t": 0.0, "dur_s": 2.0, "beats": 1.0, "secao": "drop",
                "burst": False, "energia": energia}
        clips, _ = M.atribuir_takes([slot], pool, perfil, rng, 25.0)
        return clips[0]["src"]

    assert escolha(0.95) == "intenso"
    assert escolha(0.1) == "parado"
    assert escolha(0.5) == "medio"


def test_sem_energia_no_vao_a_regra_de_sempre_continua_valendo():
    # no clímax sem trilha, quem ganha é o melhor SCORE da cabeça da fila
    pool = [_take("a", energia=0.9, score=0.2), _take("b", energia=0.1, score=0.9)]
    slot = {"t": 0.0, "dur_s": 2.0, "beats": 1.0, "secao": "drop", "burst": False}
    clips, _ = M.atribuir_takes([slot], pool, {"reuso": "nunca"}, random.Random(1), 25.0)
    assert clips[0]["src"] == "b"


def test_o_casamento_nao_atropela_a_ordem_eixo():
    """Só a CABEÇA da fila é considerada — o take perfeito lá no fim da ordem
    narrativa não pode furar a estratégia que o editor escolheu."""
    pool = [_take(f"t{i}", energia=0.5) for i in range(20)]
    pool.append(_take("perfeito_mas_ultimo", energia=1.0))
    slot = {"t": 0.0, "dur_s": 2.0, "beats": 1.0, "secao": "drop",
            "burst": False, "energia": 1.0}
    clips, _ = M.atribuir_takes([slot], pool, {"reuso": "nunca", "janela_antirep": 3},
                                random.Random(1), 25.0)
    assert clips[0]["src"] != "perfeito_mas_ultimo"


# ---------------------------------------------------------------------------
# carga da trilha pelo diretor
# ---------------------------------------------------------------------------
def test_carregar_trilha_aceita_caminho_relativo_e_recusa_o_resto(tmp_path, capsys):
    trilha = _trilha([(0.0, 20.0, 0.4)])
    (tmp_path / "trilha_obra.json").write_text(json.dumps(trilha), encoding="utf-8")

    lida = D.carregar_trilha({"trilha": {"path": "trilha_obra.json"}}, str(tmp_path))
    assert lida and lida["coords"] == "timeline"
    absoluto = D.carregar_trilha(
        {"trilha": {"path": str(tmp_path / "trilha_obra.json")}}, str(tmp_path))
    assert absoluto is not None

    assert D.carregar_trilha({}, str(tmp_path)) is None
    assert D.carregar_trilha({"trilha": {"path": "sumiu.json"}}, str(tmp_path)) is None
    assert "AVISO" in capsys.readouterr().out

    (tmp_path / "arquivo.json").write_text(json.dumps({"coords": "arquivo"}),
                                           encoding="utf-8")
    assert D.carregar_trilha({"trilha": {"path": "arquivo.json"}}, str(tmp_path)) is None
    (tmp_path / "quebrado.json").write_text("{", encoding="utf-8")
    assert D.carregar_trilha({"trilha": {"path": "quebrado.json"}}, str(tmp_path)) is None


def test_secoes_deslocadas_leva_a_trilha_pras_coordenadas_do_bloco():
    secoes = {"pre_drop": [0.0, 6.0], "drop": [6.0, 18.0], "fade": [18.0, 20.0]}
    movidas = M.secoes_deslocadas(secoes, 6.0)
    assert movidas == {"pre_drop": [-6.0, 0.0], "drop": [0.0, 12.0],
                       "fade": [12.0, 14.0]}
    assert M.secoes_deslocadas({}, 3.0) == {}


def test_grade_por_bpm_sem_musica_usa_a_estrutura_real_no_lugar_do_arco_sintetico():
    """Camada nascida de playhead+BPM não tem `musica.secoes`; hoje isso vira um
    arco inventado. Com a trilha lida, a estrutura é a de verdade."""
    trilha = _trilha([(0.0, 20.0, 0.5)], drops=(6.0,), dur=20.0)
    cam = {"id": "c1", "bpm": 120, "primeiraBatida": 2.0, "passo": 1,
           "duracaoModo": "digitada", "duracaoValor": 12.0, "trilha": trilha}
    perfil = M.carregar_perfil({}, modo="batida")
    slots, dur = D._slots_bloco(cam, perfil, random.Random(3), "padrao", False, None)
    assert dur == pytest.approx(12.0)
    # a virada está em 6,0s da TIMELINE e a camada começa em 2,0s -> 4,0s do bloco
    assert [s["secao"] for s in slots if s["t"] < 3.9] and \
           all(s["secao"] == "pre_drop" for s in slots if s["t"] < 3.9)
    assert any(s["secao"] == "drop" for s in slots if s["t"] > 4.1)
    # sem trilha, o arco sintético de sempre (pre_drop até 20% do bloco)
    sem = D._slots_bloco({k: v for k, v in cam.items() if k != "trilha"},
                         perfil, random.Random(3), "padrao", False, None)[0]
    assert any(s["secao"] == "pre_drop" for s in sem)
    assert [s["secao"] for s in sem] != [s["secao"] for s in slots]
