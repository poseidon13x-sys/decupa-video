# -*- coding: utf-8 -*-
"""Testes do MODO CRONOLÓGICO (toggle estrutural, default OFF): ordena o vídeo pela
linha do tempo do evento; casamento global drops×momentos; cede só com gap gritante;
degrada honesto sem timestamp. + o avaliador reprova gêmeos / drop fora do grid /
cronologia violada sem aviso.
"""
from __future__ import annotations

import random

from brain.diretor_criativo import avaliar, cronologico, partitura
from brain.diretor_criativo.gramatica import Take


def _takes_com_ts(n=60):
    """Takes com hora de gravação CRESCENTE (rtc) — material 'do evento em ordem'."""
    rng = random.Random(11)
    out = []
    for i in range(n):
        out.append(Take(
            id=f"C{i}", dur_s=round(rng.uniform(0.8, 5.0), 2),
            fps_origem=rng.choice([30, 50, 60]),
            mag_media=round(rng.uniform(0.1, 1.0), 2),
            peak_frac=round(rng.uniform(0.2, 0.9), 2),
            nota_juiz=round(rng.uniform(0.0, 1.0), 2),
            tema=rng.choice(["palco", "plateia", "dj"]), gente=rng.choice([True, False]),
            janela_in_s=round(rng.uniform(0.0, 5.0), 2),
            timestamp_gravacao=float(i * 10), ts_origem="rtc"))
    return out


def _musica_2_drops(base):
    m = dict(base)
    m["drops"] = [{"t": 30.0, "intensidade": 1.0}, {"t": 66.0, "intensidade": 0.6}]
    m["secoes"] = {"pre_drop": [0.0, 30.0], "drop": [30.0, 80.0], "fade": [80.0, 100.0]}
    return m


# --------------------------- 1) ordenação por gravação ---------------------------
def _pearson(xs, ys):
    n = len(xs)
    mx, my = sum(xs) / n, sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    dx = sum((x - mx) ** 2 for x in xs) ** 0.5
    dy = sum((y - my) ** 2 for y in ys) ** 0.5
    return num / (dx * dy) if dx > 0 and dy > 0 else 0.0


def test_ordena_pela_linha_do_tempo(receita, musica):
    """Toggle ligado: o vídeo AVANÇA pela linha do tempo do evento — tendência forte de
    ordem crescente de gravação. Não é monotonicidade por-milissegundo (o seletor tem
    folga local pela janela, sem desperdiçar material), então medimos a TENDÊNCIA:
    correlação alta + primeira metade mais cedo que a segunda + nenhum salto pra trás
    maior que a janela de seleção."""
    takes = _takes_com_ts(60)
    mapa = {t.id: t for t in takes}
    m = _musica_2_drops(musica)
    p = partitura.gerar_partitura(receita, m, takes, seed=3, ousadia=0.6, cronologico=True)
    assert p["meta"]["cronologico"] is True
    ts_seq = [mapa[e["take_id"]].timestamp_gravacao for e in p["eventos"]
              if e["ancora"] != "drop" and not e.get("quebra_cronologia")]
    assert len(ts_seq) > 20, "poucos cortes pra medir tendência"

    # (1) correlação forte entre ORDEM na timeline e HORA de gravação
    corr = _pearson(list(range(len(ts_seq))), ts_seq)
    assert corr >= 0.9, f"a ordem do vídeo não segue o evento (corr {corr:.2f})"
    # (2) coarse-monotonic: 1º terço acontece ANTES do último terço
    t = len(ts_seq) // 3
    assert sum(ts_seq[:t]) / t < sum(ts_seq[-t:]) / t
    # (3) nenhum mergulho pra trás maior que a janela de seleção (folga local limitada)
    janela_ts = max(1, int(round(0.15 * len(takes)))) * 10   # lookahead_frac * espaçamento
    pico = ts_seq[0]
    for x in ts_seq:
        pico = max(pico, x)
        assert pico - x <= janela_ts + 1e-6, f"salto pra trás grande demais: {pico - x}"


def test_toggle_default_off(receita, musica):
    """Sem ligar nada, o modo cronológico fica OFF (decisão do editor)."""
    takes = _takes_com_ts(40)
    p = partitura.gerar_partitura(receita, _musica_2_drops(musica), takes, seed=1)
    assert p["meta"]["cronologico"] is False
    assert p["meta"]["cronologico_ordem"] is None


def test_ordenar_por_gravacao_confiavel_e_degradado():
    """ordenar_por_gravacao: com timestamp em todos -> confiável; faltando -> degrada por
    nome de arquivo COM aviso leigo (nunca inventa ordem)."""
    todos = _takes_com_ts(5)
    ordenados, meta = cronologico.ordenar_por_gravacao(todos)
    assert meta["confiavel"] and not meta["degradado"]
    assert [t.timestamp_gravacao for t in ordenados] == [0.0, 10.0, 20.0, 30.0, 40.0]

    # tira o timestamp de um -> degrada por nome de arquivo, com aviso
    mistos = _takes_com_ts(5)
    mistos[2].timestamp_gravacao = None
    for i, t in enumerate(mistos):
        t.src = f"CAM_{i:03d}.MOV"
    ordenados, meta = cronologico.ordenar_por_gravacao(mistos)
    assert meta["degradado"] and not meta["confiavel"]
    assert meta["ordenado_por"] == "nome_arquivo"
    assert meta["aviso"] and "não inventei" in meta["aviso"]


def test_degrada_sem_timestamp(receita, musica, takes_pobres):
    """Material SEM hora de gravação + toggle ligado: degrada com aviso leigo no meta,
    mas a partitura ainda SAI (nunca falha, nunca inventa ordem)."""
    m = _musica_2_drops(musica)
    p = partitura.gerar_partitura(receita, m, takes_pobres, seed=2, cronologico=True)
    assert p["eventos"], "degradação não pode zerar a partitura"
    ordem = p["meta"]["cronologico_ordem"]
    assert ordem is not None and ordem["degradado"] is True
    assert ordem["ordenado_por"] == "nome_arquivo"
    assert ordem["aviso"]


# --------------------------- 2) casamento global + gap gritante ---------------------------
def test_cede_so_com_gap_gritante():
    """A cronologia CEDE só quando o melhor momento global supera o cronológico por mais
    que o limiar (gap gritante). Diferença pequena NÃO quebra."""
    drops = [{"intensidade": 1.0}, {"intensidade": 0.5}]

    # gap PEQUENO: melhores momentos quase iguais -> respeita a ordem, sem quebra
    momentos_pequeno = [{"forca": 0.90, "rank_crono": 0}, {"forca": 0.85, "rank_crono": 1},
                        {"forca": 0.80, "rank_crono": 2}]
    aloc = cronologico.alocar_drops_momentos(drops, momentos_pequeno, limiar_gap=0.35)
    assert not any(a["quebra"] for a in aloc), f"não devia quebrar (gap pequeno): {aloc}"

    # gap GRANDE: o momento MUITO mais forte está no fim -> o drop 1 cede a ordem, avisado
    momentos_grande = [{"forca": 0.20, "rank_crono": 0}, {"forca": 0.25, "rank_crono": 1},
                       {"forca": 0.95, "rank_crono": 2}]
    aloc = cronologico.alocar_drops_momentos(drops, momentos_grande, limiar_gap=0.35)
    assert any(a["quebra"] for a in aloc), f"gap gritante devia quebrar a cronologia: {aloc}"
    quebra = next(a for a in aloc if a["quebra"])
    assert quebra["motivo"] and "fora da ordem" in quebra["motivo"]


def test_alocar_sem_momentos_degrada():
    aloc = cronologico.alocar_drops_momentos([{"intensidade": 1.0}], [], limiar_gap=0.3)
    assert aloc[0]["momento_idx"] is None and "sem momento" in aloc[0]["motivo"]


def test_quebra_dupla_nao_duplica_momento():
    """Correção da validação Fable (defeito 1): quando 2 drops disparariam a quebra pro
    MESMO momento forte, a política por-decisão garante UNICIDADE — o drop mais intenso
    leva o momento; o outro é realocado (avisado). Nenhum momento_idx duplicado."""
    drops = [{"intensidade": 1.0}, {"intensidade": 0.9}]
    momentos = [{"forca": 0.10, "rank_crono": 0}, {"forca": 0.15, "rank_crono": 1},
                {"forca": 0.95, "rank_crono": 2}]
    aloc = cronologico.alocar_drops_momentos(drops, momentos, limiar_gap=0.3)
    idxs = [a["momento_idx"] for a in aloc if a["momento_idx"] is not None]
    assert len(idxs) == 2 and len(set(idxs)) == 2, f"momento duplicado: {aloc}"
    # o drop MAIS intenso (0) fica com o momento mais forte (2), via quebra avisada
    assert aloc[0]["momento_idx"] == 2 and aloc[0]["quebra"]
    assert "fora da ordem" in aloc[0]["motivo"]
    # o outro drop NÃO recebe o mesmo momento: é realocado, também avisado
    assert aloc[1]["momento_idx"] != 2 and aloc[1]["quebra"]
    assert aloc[1]["motivo"] and "drop mais forte" in aloc[1]["motivo"]


def test_insuficiente_forte_com_forte():
    """Correção da validação Fable (defeito 2): D>M usa casamento por DP de verdade —
    o drop mais INTENSO leva o momento mais FORTE que a ordem permite; os excedentes
    degradam sem momento; índices de momento crescem na ordem de tempo dos drops."""
    drops = [{"intensidade": 0.2}, {"intensidade": 1.0}, {"intensidade": 0.3}]
    momentos = [{"forca": 0.9, "rank_crono": 0}, {"forca": 0.8, "rank_crono": 1}]
    aloc = cronologico.alocar_drops_momentos(drops, momentos, limiar_gap=0.35)
    # o mais intenso (drop 1) pega o mais forte (m0); drop 2 pega m1; drop 0 fica sem
    assert aloc[1]["momento_idx"] == 0 and aloc[1]["forca"] == 0.9
    assert aloc[2]["momento_idx"] == 1
    assert aloc[0]["momento_idx"] is None and "sem momento" in aloc[0]["motivo"]
    # unicidade + cronologia preservada (índices crescentes na ordem dos drops alocados)
    idxs = [a["momento_idx"] for a in aloc if a["momento_idx"] is not None]
    assert len(idxs) == len(set(idxs))
    assert idxs == sorted(idxs)
    assert not any(a["quebra"] for a in aloc)   # escassez não gera quebra


# --------------------------- 3) avaliador reprova ---------------------------
def _plano_2_drops(receita, musica, takes, seed=0, cro=None):
    m = _musica_2_drops(musica)
    return partitura.gerar_partitura(receita, m, takes, seed=seed, ousadia=0.6,
                                     cronologico=cro), m


def test_avaliador_reprova_drops_gemeos(receita, musica, takes_ricos):
    """Drops vizinhos com o MESMO tratamento (gêmeos) são punidos com crítica leiga."""
    plano, _ = _plano_2_drops(receita, musica, takes_ricos, seed=1)
    # força gêmeos: iguala o tratamento dos 2 drops
    for e in plano["eventos"]:
        if e["ancora"] == "drop":
            e["tratamento"] = "hero"
    mapa = {t.id: t for t in takes_ricos}
    av = avaliar.avaliar(plano, receita, takes=mapa)
    assert "drops_contraste" in av["metricas"] and av["metricas"]["drops_contraste"] < 1.0
    assert any("mesmo tratamento" in c.lower() or "contraste" in c.lower()
               for c in av["criticas"])


def test_avaliador_reprova_drop_fora_do_grid(receita, musica, takes_ricos):
    """Drop cravado FORA da batida do drop -> crítica de snap (regra dura)."""
    plano, _ = _plano_2_drops(receita, musica, takes_ricos, seed=1)
    for e in plano["eventos"]:
        if e["ancora"] == "drop" and e["drop_idx"] == 1:
            e["t_timeline_s"] = e["t_timeline_s"] + 0.5   # tira do grid do drop
    mapa = {t.id: t for t in takes_ricos}
    av = avaliar.avaliar(plano, receita, takes=mapa)
    assert av["metricas"]["drops_snap_exato"] < 1.0
    assert any("exato" in c.lower() or "grid" in c.lower() for c in av["criticas"])


def test_avaliador_reprova_cronologia_violada(receita):
    """Modo cronológico ligado + cortes que voltam no tempo SEM aviso -> punido."""
    takes = {
        "A": Take(id="A", dur_s=2.0, nota_juiz=0.5, timestamp_gravacao=100.0),
        "B": Take(id="B", dur_s=2.0, nota_juiz=0.5, timestamp_gravacao=50.0),   # volta!
        "C": Take(id="C", dur_s=2.0, nota_juiz=0.5, timestamp_gravacao=200.0),
    }
    plano = {
        "meta": {"cronologico": True, "n_drops": 0, "drops": []},
        "eventos": [
            {"t_timeline_s": 1.0, "movimento": "corte", "take_id": "A", "in_s": 0.0,
             "out_s": 1.0, "dur_timeline_s": 1.0, "ancora": "beat", "motivo_leigo": ""},
            {"t_timeline_s": 2.0, "movimento": "corte", "take_id": "B", "in_s": 0.0,
             "out_s": 1.0, "dur_timeline_s": 1.2, "ancora": "beat", "motivo_leigo": ""},
            {"t_timeline_s": 3.0, "movimento": "corte", "take_id": "C", "in_s": 0.0,
             "out_s": 1.0, "dur_timeline_s": 0.8, "ancora": "beat", "motivo_leigo": ""},
        ],
    }
    av = avaliar.avaliar(plano, receita, takes=takes)
    assert av["metricas"]["cronologia_violacoes"] >= 1
    assert any("volta" in c.lower() and "tempo" in c.lower() for c in av["criticas"])


def test_quebra_avisada_nao_e_violacao(receita):
    """Uma quebra AVISADA (gap gritante, quebra_cronologia=True) NÃO conta como violação."""
    takes = {
        "A": Take(id="A", dur_s=2.0, nota_juiz=0.5, timestamp_gravacao=100.0),
        "B": Take(id="B", dur_s=2.0, nota_juiz=0.9, timestamp_gravacao=50.0),
    }
    plano = {
        "meta": {"cronologico": True, "n_drops": 0, "drops": []},
        "eventos": [
            {"t_timeline_s": 1.0, "movimento": "corte", "take_id": "A", "in_s": 0.0,
             "out_s": 1.0, "dur_timeline_s": 1.0, "ancora": "beat", "motivo_leigo": ""},
            {"t_timeline_s": 2.0, "movimento": "hero", "take_id": "B", "in_s": 0.0,
             "out_s": 1.0, "dur_timeline_s": 1.5, "ancora": "drop", "motivo_leigo": "",
             "quebra_cronologia": True},
        ],
    }
    av = avaliar.avaliar(plano, receita, takes=takes)
    assert av["metricas"]["cronologia_violacoes"] == 0
