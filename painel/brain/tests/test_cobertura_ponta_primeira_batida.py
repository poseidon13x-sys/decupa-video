# -*- coding: utf-8 -*-
"""Aceite vivo S4 (26/08 21:33): a fila com «Gerar ideia» sobre a grade c9
(122 BPM, 1ª batida em 0,234 s, música inteira em A1 a partir do zero) caiu
com «Plano incompleto: na região c9 faltam 0,16 s entre 0:00 e 0:00,16» —
224 s cobertos e um vão MENOR QUE UMA BATIDA antes da 1ª guia derrubava o
plano inteiro. Quase toda música tem a 1ª batida depois do zero: o vão da
fase nunca é falta de material.

Contrato desta suíte:
  • vão < 1 batida entre o começo da região e a 1ª guia (ou entre a última guia
    e o fim) é absorvido pelo take vizinho, dentro do trecho aprovado (folga da
    cabeça primeiro, depois a da cauda), sem corte novo;
  • sem folga nenhuma, o vão é tolerado (a região efetiva começa na 1ª guia) e
    NUNCA vira um take-relâmpago de outro arquivo nem recusa;
  • vão de uma batida ou mais continua «Plano incompleto», agora dizendo quantos
    segundos e quantos takes faltam.
"""

import json
import math
import os

import pytest

from brain.diretor_criativo import esquema
from brain.editar import diretor as D
from brain.editar import montador as M


FPS = 25.0
BPM = 122.0
BATIDA = 60.0 / BPM
PRIMEIRA = 0.234


def _cam_c9(dur=10.0, primeira=PRIMEIRA, bpm=BPM):
    # cópia fiel da c9 gravada no vibe_projeto.json do aceite (sem a análise)
    return {
        "id": "c9", "bpm": bpm, "primeiraBatida": primeira, "passo": 1,
        "duracaoModo": "musica", "duracaoValor": 0,
        "clipeMusicaStartSeq": 0,
        "musica": {"dur_s": dur, "drops": [], "drop_s": None, "secoes": {},
                   "fills": [], "fase_s": primeira, "sourceIn": 0,
                   "sourceOut": dur, "offset_timeline": 0, "fim_timeline": dur},
    }


def _guias_f(dur=10.0, primeira=PRIMEIRA, bpm=BPM):
    """Frames das guias da batida na régua, do jeito que o painel planta."""
    out = []
    i = 0
    while True:
        t = primeira + i * (60.0 / bpm)
        if t > dur - 1e-9:
            break
        out.append(int(round(t * FPS)))
        i += 1
    return out


def _take(nome, in_s, out_s):
    return {"orig": f"F:/{nome}.MOV", "src": nome, "nome": nome,
            "in": in_s, "out": out_s, "tier": 0, "score": 0.8}


def _plano_na_batida(dur=10.0, folga_cabeca=1.0, folga_cauda=1.0,
                     pular_guias=0, ate_ultima_guia=False):
    """Clips de guia em guia começando na 1ª guia (o que o motor criativo faz),
    cada um de um take distinto com a folga pedida em cada lado."""
    guias = _guias_f(dur)
    fim_f = guias[-1] if ate_ultima_guia else int(round(dur * FPS))
    bordas = guias[pular_guias:] + [fim_f]
    clips, pool = [], []
    for i, (a, b) in enumerate(zip(bordas, bordas[1:])):
        if b <= a:
            continue
        dur_f = b - a
        in_s = folga_cabeca
        take = _take(f"T{i}", in_s - folga_cabeca, in_s + dur_f / FPS + folga_cauda)
        pool.append(take)
        clips.append({
            "orig": take["orig"], "in": in_s, "out": in_s + dur_f / FPS,
            "start": a / FPS, "end": b / FPS, "dur_timeline_s": dur_f / FPS,
            "_start_f": a, "_dur_f": dur_f, "track": 0, "audio": "nenhum",
        })
    return clips, pool


def _perfil(**extra):
    perfil = M.carregar_perfil({})
    perfil.update({"permitir_repeticao": False})
    perfil.update(extra)
    return perfil


def test_regiao_da_grade_comeca_no_zero_e_a_primeira_guia_depois():
    # a raiz do bug: o validador mede a região desde o clipe da música (0 s),
    # a 1ª guia cai em 0,234 s — os dois estão certos, o vão entre eles não é falta
    cam = _cam_c9()
    assert D._inicio_janela_tl(cam) == 0.0
    assert D._anchor_tl(cam) == 0.0
    assert cam["primeiraBatida"] == pytest.approx(0.234)
    clips, _ = _plano_na_batida()
    faltas, alvo, _ = D._faltas_de_cobertura(clips, [cam], FPS)
    assert alvo == pytest.approx(10.0)
    assert len(faltas) == 1
    assert faltas[0]["ponta"] == "inicio"
    assert faltas[0]["inicio"] == 0.0
    assert faltas[0]["fim"] == pytest.approx(round(PRIMEIRA * FPS) / FPS)


def test_vao_antes_da_primeira_batida_vira_comeco_do_primeiro_take():
    cam = _cam_c9()
    clips, pool = _plano_na_batida()
    primeiro_antes = dict(clips[0])
    n = len(clips)

    cobertura = D.completar_cobertura_segura(clips, [cam], pool, _perfil(), FPS)

    saida = sorted(cobertura["clips"], key=lambda c: c["start"])
    assert cobertura["adicionados"] == 0
    assert len(saida) == n
    primeiro = saida[0]
    assert primeiro["start"] == 0.0
    assert primeiro["_start_f"] == 0
    # o corte na 2ª guia não mudou de frame: só a cabeça cresceu, dentro do take
    assert primeiro["end"] == pytest.approx(primeiro_antes["end"])
    assert primeiro["out"] == pytest.approx(primeiro_antes["out"])
    frames = int(round(primeiro_antes["start"] * FPS))
    assert primeiro["in"] == pytest.approx(primeiro_antes["in"] - frames / FPS)
    assert primeiro["in"] >= pool[0]["in"] - 1e-9
    assert primeiro["_dur_f"] == int(round(primeiro["end"] * FPS))
    laudo = D.validar_cobertura_total(saida, [cam], FPS)
    assert laudo["ok"] and laudo["pontas_toleradas"] == []


def test_sem_folga_na_cabeca_o_primeiro_take_desliza_pela_cauda():
    cam = _cam_c9()
    clips, pool = _plano_na_batida(folga_cabeca=0.0, folga_cauda=1.0)
    antes = dict(clips[0])

    cobertura = D.completar_cobertura_segura(clips, [cam], pool, _perfil(), FPS)

    primeiro = min(cobertura["clips"], key=lambda c: c["start"])
    frames = int(round(antes["start"] * FPS))
    assert primeiro["start"] == 0.0
    assert primeiro["end"] == pytest.approx(antes["end"])
    assert primeiro["in"] == pytest.approx(antes["in"])
    assert primeiro["out"] == pytest.approx(antes["out"] + frames / FPS)
    assert primeiro["out"] <= pool[0]["out"] + 1e-9
    assert D.validar_cobertura_total(cobertura["clips"], [cam], FPS)["ok"]


def test_sem_folga_nenhuma_o_vao_da_fase_e_tolerado_sem_take_relampago():
    cam = _cam_c9()
    clips, pool = _plano_na_batida(folga_cabeca=0.0, folga_cauda=0.0)
    sobrando = _take("SOBRA", 0.0, 5.0)     # take inédito à disposição
    antes = [dict(c) for c in clips]

    cobertura = D.completar_cobertura_segura(
        clips, [cam], pool + [sobrando], _perfil(permitir_repeticao=True), FPS)

    assert cobertura["adicionados"] == 0
    assert sorted(cobertura["clips"], key=lambda c: c["start"]) == antes
    laudo = D.validar_cobertura_total(cobertura["clips"], [cam], FPS)
    assert laudo["ok"]
    assert len(laudo["pontas_toleradas"]) == 1
    assert laudo["pontas_toleradas"][0]["ponta"] == "inicio"
    assert laudo["pontas_toleradas"][0]["fim"] < BATIDA


def test_vao_depois_da_ultima_guia_vira_fim_do_ultimo_take():
    cam = _cam_c9()
    clips, pool = _plano_na_batida(folga_cabeca=0.0, folga_cauda=1.0,
                                   ate_ultima_guia=True)
    ultimo_antes = max(clips, key=lambda c: c["start"])
    assert ultimo_antes["end"] < 10.0

    cobertura = D.completar_cobertura_segura(clips, [cam], pool, _perfil(), FPS)

    ultimo = max(cobertura["clips"], key=lambda c: c["start"])
    assert ultimo["end"] == pytest.approx(10.0)
    assert ultimo["start"] == pytest.approx(ultimo_antes["start"])
    assert ultimo["in"] == pytest.approx(ultimo_antes["in"])
    assert ultimo["out"] <= pool[-1]["out"] + 1e-9
    assert D.validar_cobertura_total(cobertura["clips"], [cam], FPS)["ok"]


def test_vao_de_uma_batida_ou_mais_continua_plano_incompleto_e_conta_takes():
    cam = _cam_c9()
    clips, pool = _plano_na_batida(pular_guias=3)   # 3 guias sem imagem no começo

    with pytest.raises(D.CoberturaIncompleta) as exc:
        D.validar_cobertura_total(clips, [cam], FPS)
    msg = str(exc.value)
    fim = _guias_f()[3] / FPS
    assert msg.startswith("Plano incompleto: na região c9 faltam ")
    assert ("faltam %s s" % f"{fim:.2f}".replace(".", ",")) in msg
    assert "entre 0:00 e %s" % D._tempo_leigo(fim) in msg
    assert "3 takes" in msg
    assert "Nada foi gravado" in msg
    assert "frame" not in msg.lower()

    # e a escada de cobertura (sem repetição, takes todos usados) não disfarça
    # a falta real: continua recusando, sem inventar frame
    cobertura = D.completar_cobertura_segura(clips, [cam], pool, _perfil(), FPS)
    with pytest.raises(D.CoberturaIncompleta, match=r"entre 0:00 e "):
        D.validar_cobertura_total(cobertura["clips"], [cam], FPS)
    assert cobertura["adicionados"] == 0


def test_varios_trechos_sem_imagem_somam_segundos_e_takes():
    cam = _cam_c9()
    clips, _ = _plano_na_batida(folga_cabeca=0.0, folga_cauda=0.0)
    # tira 2 clips no meio e 4 mais adiante (2 trechos reais) — o vão da fase
    # no começo continua tolerado e NÃO entra na conta
    del clips[10:14]
    del clips[4:6]
    with pytest.raises(D.CoberturaIncompleta) as exc:
        D.validar_cobertura_total(clips, [cam], FPS)
    msg = str(exc.value)
    assert "em 2 trechos" in msg
    assert "6 takes" in msg
    assert "entre 0:00 e" not in msg


# --- o mesmo cenário de ponta a ponta, pelo planejador de verdade ---------

def _receita():
    fonte = "sintetico ponta"
    return {
        "tipo": "teste", "fonte": fonte,
        "duracoes": esquema.bloco(
            fonte, mediana_s=0.6, p10_s=0.2, p90_s=1.5,
            mediana_beats=1.0, p10_beats=0.5, p90_beats=2.0, cv=0.8),
        "repeticao": esquema.bloco(
            fonte, run_max=2, taxa_pares_similares=0.2, tolerancia_frac=0.15),
        "bursts": esquema.bloco(
            fonte, n=1, taxa_por_min=1, frac_em_fill=0.4, limiar_run=3),
        "heroes": esquema.bloco(
            fonte, n=1, taxa_por_min=1, frac_no_drop=0.3),
        "arco": esquema.bloco(
            fonte, densidade_por_terco_cpm=[30, 40, 30],
            densidade_por_secao_cpm={"pre_drop": 30, "drop": 40, "fade": 25}),
        "microtiming": esquema.bloco(
            fonte, frac_no_grid=1.0, frac_antecipado=0.0, frac_atrasado=0.0,
            offset_ms_p50=0, offset_ms_abs_p50=0, offset_ms_p10=0,
            offset_ms_p90=0, limiar_grid_ms=40),
        "respiros": esquema.bloco(
            fonte, n_pos_burst=1, frac_burst_seguido=0.5,
            dur_mediana_s=1.2, limiar_dur_rel=1.5),
        "slowmo": {"status": "nao_medido", "fonte": fonte},
    }


def _pool_ouro(n=12):
    # como na seleção da timeline do aceite: takes começando no frame 0 do
    # arquivo (sem folga na cabeça do 1º take)
    return [{
        "src": f"P{i}", "orig": f"F:/P{i}.MOV", "in": 0.0, "out": 6.0,
        "score": float(i), "nome": f"P{i}", "tier": 0, "pilha": "ouro",
        "fps_origem": 25, "mag_media": 0.8, "peak_frac": 0.5,
        "direcao": "direita" if i % 3 else "esquerda",
        "movimento": "pan", "mov_intensidade": "media",
        "enq": "medio" if i % 2 else "aberto", "conteudo": f"tema-{i % 3}",
        "ocupacao": "media", "pos_sujeito": [0.25 + 0.04 * (i % 8), 0.5],
        "tema": f"tema-{i % 3}", "sujeito": f"pessoa {i}", "gente": True,
    } for i in range(n)]


def test_gerar_ideia_com_primeira_batida_fora_do_zero_grava_plano_completo(tmp_path):
    cam = _cam_c9(dur=12.0)
    cam["musica"].update({"drop_s": 4.0, "drops": [4.0],
                          "secoes": {"pre_drop": [0, 4], "drop": [4, 8],
                                     "fade": [8, 12]}})
    pool = _pool_ouro(40)      # material de sobra: a única «falta» é a fase
    ctx = {
        "modo": "batida", "camadas": [cam], "perfil": M.carregar_perfil({}),
        "seq": {"fps": FPS, "w": 1080, "h": 1920},
        "pool": pool, "falapool": [], "vads_fala": {},
        "resolucoes": {t["orig"]: [1920, 1080] for t in pool},
        "pasta": str(tmp_path), "generativo": False,
        "efeitos_on": False, "efeitos_permitidos": [], "so_fills": False,
        "motor_criativo": True, "receita_criativa": _receita(),
        "receita_criativa_erro": None, "ousadia_criativa": 0.2,
        "ajustes_legado_ativos": False,
    }
    cfg = {"estilo": "padrao", "seed": 7, "narrativa": "arco",
           "estrategia": "arco", "rotulo": "ideia"}

    D.rodar_opcao("A", cfg, ctx)

    pclips = os.path.join(str(tmp_path), "RASCUNHO_A_clips.json")
    assert os.path.exists(pclips), "o plano não foi gravado"
    clips = json.load(open(pclips, encoding="utf-8"))["clips"]
    assert clips
    primeiro = min(clips, key=lambda c: float(c["start"]))
    assert float(primeiro["start"]) == 0.0, "o 1º corte tem que cobrir 0:00"
    assert float(primeiro["in"]) >= 0.0
    assert D.validar_cobertura_total(clips, [cam], FPS)["ok"]
    # o 1º take atravessa a 1ª batida (não é um corte-relâmpago antes dela)
    assert float(primeiro["end"]) > PRIMEIRA
    assert len([c for c in clips if float(c["start"]) < PRIMEIRA]) == 1
