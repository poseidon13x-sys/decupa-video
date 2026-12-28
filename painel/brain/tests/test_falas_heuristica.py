# -*- coding: utf-8 -*-
"""`brain/falas/heuristica.py` — nota heurística do trecho (fala 2.0, F5).

Pesos nomeados (teto 100): pilha 30/12/5/0 · duração 4–25 s 15 · completa 15 ·
fluência 12 · ASR 8 · abre bem 5 · pessoa 5 · variante 5 · sem risco manual 5.
As frases são inventadas (nenhum dado de cliente)."""
import shutil
from pathlib import Path

import pytest

from brain.falas import heuristica as H
from brain.falas import livro

FIX = Path(__file__).resolve().parent / "fixtures" / "falas"


def _pal(texto, t0=0.0, passo=0.4, score=0.95, **extra):
    out = []
    for i, w in enumerate(texto.split()):
        d = {"word": w, "start": round(t0 + i * passo, 3), "end": round(t0 + i * passo + 0.3, 3),
             "score": score}
        d.update(extra)
        out.append(d)
    return out


def _trecho(texto="A festa foi linda e todo mundo se divertiu muito com a família.", dur=10.0,
            pilha="ouro", falante="SPEAKER_00", **extra):
    t = {"id": "f.h.0", "pilha": pilha, "falante": falante, "pessoaId": "f::" + (falante or "nao-identificada"),
         "duracaoAposCortes": dur, "duracao": dur, "palavras": _pal(texto),
         "textoEfetivo": texto, "texto": texto, "pausas": []}
    t.update(extra)
    return t


def test_pesos_somam_cem_e_estao_num_so_lugar():
    assert sum(H.PESOS.values()) == 100
    assert tuple(H.PESOS) == H.ORDEM
    assert H.PILHA == {"ouro": 30.0, "variacao": 12.0, "duvida": 5.0, "lixo": 0.0}
    assert H.PESOS_VERSAO


def test_trecho_perfeito_tira_cem_com_motivo_das_tres_maiores():
    r = H.pontuar_heuristico(_trecho())
    assert r["score"] == 100
    assert set(r["partes"]) == set(H.ORDEM)
    assert r["partes"]["pilha"] == 30 and r["partes"]["duracao"] == 15 and r["partes"]["completa"] == 15
    assert r["motivo"] == "ouro, duração boa, frase inteira"
    assert isinstance(r["score"], int)


@pytest.mark.parametrize("pilha,pontos", [("ouro", 30), ("variacao", 12), ("duvida", 5), ("lixo", 0),
                                          ("", 5), ("xyz", 5)])
def test_pilha(pilha, pontos):
    assert H.pontuar_heuristico(_trecho(pilha=pilha))["partes"]["pilha"] == pontos


@pytest.mark.parametrize("dur,pontos", [(2.0, 7.5), (4.0, 15), (12.0, 15), (25.0, 15), (50.0, 7.5), (0.0, 0)])
def test_duracao_efetiva_proporcional_fora_da_faixa(dur, pontos):
    assert H.pontuar_heuristico(_trecho(dur=dur))["partes"]["duracao"] == pontos


def test_duracao_usa_a_apos_cortes():
    t = _trecho(dur=30.0)
    t["duracaoAposCortes"] = 10.0
    assert H.pontuar_heuristico(t)["partes"]["duracao"] == 15


def test_completa_pela_ultima_unidade_ou_pela_qualidade_do_motor():
    aberta = _trecho("A comida estava maravilhosa e o ambiente de")
    assert H.pontuar_heuristico(aberta)["partes"]["completa"] == 0
    sem_ponto = _trecho("A comida estava maravilhosa e o ambiente também")
    assert H.pontuar_heuristico(sem_ponto)["partes"]["completa"] == 0
    sem_ponto["qualidade"] = {"completa": True}
    assert H.pontuar_heuristico(sem_ponto)["partes"]["completa"] == 15
    fechada = _trecho()
    fechada["qualidade"] = {"completa": False}
    assert H.pontuar_heuristico(fechada)["partes"]["completa"] == 0


def test_fluencia_conta_so_o_vicio_que_ficou():
    t = _trecho(dur=30.0)
    t["palavras"][3]["vicio"] = True           # 1 vício em 30 s = 2/min
    assert H.pontuar_heuristico(t)["partes"]["fluencia"] == pytest.approx(9.6)
    t["palavras"][3]["fora"] = True            # «tirar vícios» marcou fora: não conta
    r = H.pontuar_heuristico(t)
    assert r["partes"]["fluencia"] == 12
    assert r["partes"]["sem_risco"] == 5       # risco de vício não é risco manual
    muitos = _trecho(dur=6.0)
    for w in muitos["palavras"]:
        w["vicio"] = True
    assert H.pontuar_heuristico(muitos)["partes"]["fluencia"] == 0


@pytest.mark.parametrize("score,pontos", [(0.95, 8), (1.0, 8), (0.70, 0), (0.5, 0), (0.825, 4)])
def test_asr_pela_media_das_palavras_mantidas(score, pontos):
    t = _trecho()
    t["palavras"] = _pal(t["textoEfetivo"], score=score)
    assert H.pontuar_heuristico(t)["partes"]["asr"] == pytest.approx(pontos)


def test_asr_sem_score_usa_qualidade_ou_meio_peso():
    t = _trecho()
    for w in t["palavras"]:
        del w["score"]
    assert H.pontuar_heuristico(t)["partes"]["asr"] == 4
    t["qualidade"] = {"asr_media": 0.95}
    assert H.pontuar_heuristico(t)["partes"]["asr"] == 8


@pytest.mark.parametrize("texto", ["Mas a festa foi linda.", "Isso foi muito bom para todos nós.",
                                   "Sim, com certeza."])
def test_abre_mal_com_conectivo_anafora_ou_resposta(texto):
    assert H.pontuar_heuristico(_trecho(texto))["partes"]["abre_bem"] == 0


def test_abre_mal_com_vicio_ou_marcador_na_primeira_palavra():
    t = _trecho()
    t["palavras"][0]["marcador"] = True
    assert H.pontuar_heuristico(t)["partes"]["abre_bem"] == 0
    t["palavras"][0]["fora"] = True            # riscada: o começo passa a ser a 2ª palavra
    assert H.pontuar_heuristico(t)["partes"]["abre_bem"] == 5


def test_pessoa_identificada():
    assert H.pontuar_heuristico(_trecho())["partes"]["pessoa"] == 5
    sem = _trecho(falante="")
    assert H.pontuar_heuristico(sem)["partes"]["pessoa"] == 0
    sem["pessoaId"] = "f::SPEAKER_03"
    assert H.pontuar_heuristico(sem)["partes"]["pessoa"] == 5


def test_variante_unica_ou_escolhida():
    assert H.pontuar_heuristico(_trecho())["partes"]["variante"] == 5
    t = _trecho(variante={"grupo": 1, "escolhida": False})
    assert H.pontuar_heuristico(t)["partes"]["variante"] == 0
    t = _trecho(pilha="variacao")
    assert H.pontuar_heuristico(t)["partes"]["variante"] == 0
    t = _trecho(variante={"grupo": 1, "escolhida": True}, dur=2.0)
    r = H.pontuar_heuristico(t)
    assert r["partes"]["variante"] == 5
    t = _trecho(motivo_pilha="vencedora", pilha="duvida", dur=1.0)
    assert H.pontuar_heuristico(t)["partes"]["variante"] == 5


def test_risco_manual_tira_os_cinco():
    t = _trecho()
    t["palavras"][2]["fora"] = True
    assert H.pontuar_heuristico(t)["partes"]["sem_risco"] == 0


def test_tudo_riscado_vale_zero():
    t = _trecho()
    for w in t["palavras"]:
        w["fora"] = True
    r = H.pontuar_heuristico(t)
    assert r["score"] == 0 and r["motivo"] == "trecho vazio"


def test_sem_palavras_usa_o_texto():
    t = _trecho()
    t["palavras"] = []
    r = H.pontuar_heuristico(t)
    assert r["partes"]["completa"] == 15 and r["partes"]["abre_bem"] == 5
    assert r["partes"]["asr"] == 4


@pytest.mark.parametrize("lixo", [None, {}, {"palavras": [None, 3, "x"]}, {"duracao": "abc", "pilha": None}])
def test_nunca_levanta(lixo):
    r = H.pontuar_heuristico(lixo)
    assert 0 <= r["score"] <= 100 and isinstance(r["motivo"], str)


def test_motivo_tem_no_maximo_tres_partes_e_e_leigo():
    t = _trecho(pilha="duvida", dur=2.0, falante="")
    t["palavras"][0]["vicio"] = True
    r = H.pontuar_heuristico(t)
    assert 1 <= len(r["motivo"].split(", ")) <= 3
    assert "_" not in r["motivo"]


def test_impressao_muda_com_o_texto_efetivo_e_nao_com_a_ordem():
    a, b = _trecho(), dict(_trecho(), id="f.x.0")
    assert H.impressao_textos([a, b]) == H.impressao_textos([b, a])
    b2 = dict(b, textoEfetivo="outro texto")
    assert H.impressao_textos([a, b]) != H.impressao_textos([a, b2])
    assert H.hash_texto(a) != H.hash_texto(b2)


def test_trechos_reais_do_livro(tmp_path):
    lote = tmp_path / "lotes" / "L1"
    lote.mkdir(parents=True)
    man = lote / "DECUPADO_FALA_manifest.json"
    shutil.copy(FIX / "manifesto_lote.json", man)
    livro.publicar(tmp_path, "lote", str(man), lote="L1")
    notas = {t["texto"]: H.pontuar_heuristico(t) for t in livro.trechos(tmp_path)}
    assert len(notas) >= 5
    ouro = [n["score"] for tx, n in notas.items() if "comida" in tx][0]
    duvida = [n["score"] for tx, n in notas.items() if tx == "obrigado"][0]
    assert ouro > duvida


def test_motivo_pilha_da_projecao_em_camel_case():
    t = _trecho(pilha="duvida", motivoPilha="vencedora", variante=None)
    assert H.pontuar_heuristico(t)["partes"]["variante"] == 5
    t = _trecho(motivoPilha="variacao", variante=None)
    assert H.pontuar_heuristico(t)["partes"]["variante"] == 0
