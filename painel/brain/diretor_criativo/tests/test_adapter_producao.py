# -*- coding: utf-8 -*-
from __future__ import annotations

import pytest

from brain.diretor_criativo import gramatica
from brain.editar import diretor_criativo_adapter as adapter


def _pool():
    return [
        {
            "src": f"P{i}", "orig": f"F:/P{i}.MOV", "in": 1.0, "out": 5.0,
            "score": float(i), "peak_frac": 0.5, "mag_media": 0.8,
            "fps_origem": 60, "direcao": "direita", "movimento": "pan",
            "mov_intensidade": "media", "enquadramento": "medio",
            "conteudo": f"pessoa-{i % 2}", "ocupacao": "media",
            "pos_sujeito": [0.2 + i * 0.1, 0.5],
        }
        for i in range(6)
    ]


def _contexto(modo="batida"):
    return {
        "modo": modo,
        "seq": {"fps": 30, "w": 1920, "h": 1080},
        "camadas": [{
            "id": "c1", "bpm": 120, "primeiraBatida": 2.0,
            "musica": {"dur_s": 4.0, "drop_s": 2.5,
                        "secoes": {"pre_drop": [0, 2.5], "drop": [2.5, 3.5],
                                   "fade": [3.5, 4.0]}, "fills": []},
        }],
        "pool": _pool(),
        "resolucoes": {f"F:/P{i}.MOV": [3840, 2160] for i in range(6)},
    }


def test_adapta_pool_com_sinais_e_resolucao():
    takes, info = adapter.takes_do_pool_atual(_pool(), {"F:/P0.MOV": [3840, 2160]})
    assert len(takes) == 6 and info["n_descartados"] == 0
    assert takes[0].src == "F:/P0.MOV"
    assert takes[0].src_w == 3840 and takes[0].src_h == 2160
    assert takes[0].direcao == "direita" and takes[0].enq == "medio"
    assert takes[0].pos_sujeito == (0.2, 0.5)


def test_contrato_video_only_e_eventos_de_ritmo():
    takes, _ = adapter.takes_do_pool_atual(_pool())
    slow = gramatica.evento_ritmo(
        gramatica.Movimento("slowmo", velocidade=0.5), gramatica.limiares_padrao())
    ramp_in = gramatica.evento_ritmo(
        gramatica.Movimento("ramp", velocidade=1, vel_fim=4),
        gramatica.limiares_padrao(), 0)
    ramp_out = gramatica.evento_ritmo(
        gramatica.Movimento("ramp", velocidade=1, vel_fim=4),
        gramatica.limiares_padrao(), 1)
    plano = {"eventos": [
        {"take_id": takes[0].id, "t_timeline_s": 0, "dur_timeline_s": 1,
         "in_s": 1, "out_s": 1.5, "movimento": "slowmo", "ritmo": slow},
        {"take_id": takes[1].id, "t_timeline_s": 1, "dur_timeline_s": 1,
         "in_s": 1, "out_s": 2, "movimento": "ramp", "ritmo": ramp_in},
        {"take_id": takes[2].id, "t_timeline_s": 2, "dur_timeline_s": 1,
         "in_s": 1, "out_s": 2, "movimento": "ramp", "ritmo": ramp_out},
    ]}
    contrato = adapter.partitura_para_contrato_atual(
        plano, takes, _contexto()["camadas"][0], fps=30)
    assert all(c["audio"] == "nenhum" for c in contrato["clips"])
    assert contrato["clips"][0]["start"] == pytest.approx(2.0)
    assert contrato["clips"][0]["end"] - contrato["clips"][0]["start"] == pytest.approx(1.0)
    assert contrato["clips"][0]["dur_timeline_s"] == pytest.approx(1.0)
    assert contrato["clips"][0]["_start_f"] == 60
    assert contrato["clips"][0]["_dur_f"] == 30
    assert contrato["eventos_ritmo"][0]["alvo"]["in"] == contrato["clips"][0]["in"]
    assert contrato["eventos_ritmo"][0]["alvo"]["out"] == contrato["clips"][0]["out"]
    params = [e["params"] for e in contrato["eventos_ritmo"]]
    assert [p["tipo"] for p in params] == [
        "slowmo_constante", "speed_ramp_linear", "speed_ramp_linear"]
    assert [p.get("ponta") for p in params[1:]] == ["in", "out"]
    assert all(p["reverso"] is False and p["boomerang"] is False for p in params)


def test_partitura_para_contrato_atual_constroi_boundaries_contiguos_sem_gap_no_host():
    """Reproduz o caso em que round(start)+round(dur) diverge do próximo start."""
    import math

    fps = 30.0
    takes, _ = adapter.takes_do_pool_atual(_pool())
    ancora_s = 0.4 / fps
    dur_0_s = 30.4 / fps
    plano = {"eventos": [
        {"take_id": takes[0].id, "t_timeline_s": 0.0,
         "dur_timeline_s": dur_0_s, "in_s": 1.0, "out_s": 3.0,
         "movimento": "corte"},
        {"take_id": takes[1].id, "t_timeline_s": dur_0_s,
         "dur_timeline_s": 1.0, "in_s": 1.0, "out_s": 3.0,
         "movimento": "corte"},
    ]}
    camada = {"primeiraBatida": ancora_s}

    # O contrato antigo criava 1 frame de gap por arredondar duração isolada.
    old_start_f = round(ancora_s * fps)
    old_end_f = old_start_f + round(dur_0_s * fps)
    next_boundary_f = round((ancora_s + dur_0_s) * fps)
    assert old_end_f == 30 and next_boundary_f == 31

    clips = adapter.partitura_para_contrato_atual(
        plano, takes, camada, fps=fps)["clips"]

    assert all(c["_dur_f"] > 0 for c in clips)
    assert clips[0]["_start_f"] + clips[0]["_dur_f"] == clips[1]["_start_f"]
    host_start_f = [math.floor(c["start"] * fps + 0.5) for c in clips]
    host_dur_f = [math.floor(c["dur_timeline_s"] * fps + 0.5) for c in clips]
    assert host_start_f[0] + host_dur_f[0] == host_start_f[1]


def test_executar_motor_avancado_sem_sfx(receita):
    resultado = adapter.executar(_contexto(), receita, seed=3, ousadia=0.4)
    assert resultado["motor"] == "diretor_criativo" and resultado["clips"]
    assert all(c["audio"] == "nenhum" for c in resultado["clips"])
    assert resultado["meta"]["sfx"] is False
    assert "sfx" not in resultado["partitura"]


def _contexto_eventos():
    contexto = _contexto()
    contexto["camadas"][0]["musica"] = {
        "bpm": 120, "fase_s": 0.0, "dur_s": 8.0,
        "drops": [{"t": 4.0, "intensidade": 1.0}],
        "drop_s": 4.0,
        "secoes": {"pre_drop": [0.0, 4.0], "drop": [4.0, 7.0],
                    "fade": [7.0, 8.0]},
        "fills": [],
    }
    contexto["pool"] = []
    for evento in ("A", "B"):
        for indice in range(8):
            contexto["pool"].append({
                "_evento": evento,
                "src": f"{evento}{indice}",
                "orig": f"F:/{evento}/{evento}{indice}.MOV",
                "in": 0.0, "out": 3.0, "score": float(indice),
                "fps_origem": 60, "mag_media": 0.8,
            })
    contexto["blocos_evento"] = ["B", "A"]
    return contexto


def test_motor_criativo_respeita_fronteira_dura_e_ordem_dos_eventos(receita):
    saida = adapter.executar(_contexto_eventos(), receita, seed=3)

    antes = [c for c in saida["clips"] if c["start"] < 6.0 - 1e-6]
    depois = [c for c in saida["clips"] if c["start"] >= 6.0 - 1e-6]
    # ancora da camada = 2s; fronteira musical relativa = 4s -> timeline = 6s
    assert antes and depois
    assert all("/B/" in c["orig"] for c in antes)
    assert all("/A/" in c["orig"] for c in depois)
    assert [b["evento"] for b in saida["meta"]["blocos_evento"]] == ["B", "A"]


def test_motor_criativo_propaga_aviso_quando_bloco_pobre_encolhe(receita):
    contexto = _contexto_eventos()
    contexto["pool"] = [
        {**contexto["pool"][8], "_evento": "B", "out": 2.0},
        {**contexto["pool"][0], "_evento": "A", "out": 6.0},
    ]

    saida = adapter.executar(contexto, receita, seed=3)

    assert any("B" in aviso and "encolheu" in aviso
               for aviso in saida["meta"]["avisos_blocos"])


def test_motor_criativo_ancora_editor_no_drop_sem_cronologico(receita):
    contexto = _contexto_eventos()
    fixado = next(t for t in contexto["pool"] if t["orig"].endswith("/A/A0.MOV"))
    contexto["ancoras_editor"] = [{
        "drop": 0, "acervo": "A", "orig": fixado["orig"], "in": fixado["in"],
    }]

    saida = adapter.executar(contexto, receita, seed=3, cronologico=False)
    no_drop = [e for e in saida["partitura"]["eventos"]
               if e.get("ancora") == "drop"]

    assert len(no_drop) == 1
    take = next(c for c in saida["clips"] if c["take_id"] == no_drop[0]["take_id"])
    assert take["orig"] == fixado["orig"]
    assert take["start"] == pytest.approx(6.0)


def test_fronteira_nao_chama_legado_quando_adaptacao_e_inviavel(receita):
    chamadas = []
    with pytest.raises(adapter.AdaptacaoInviavel):
        adapter.executar_com_fallback(
            _contexto("institucional"), receita,
            lambda: chamadas.append("legado") or {"ok": True})
    assert chamadas == []


def test_fronteira_rejeita_reverso_e_boomerang():
    evento = {"tipo": "speed_ramp_linear", "params": {
        "tipo": "speed_ramp_linear", "ponta": "in", "interpolacao": "linear",
        "reverso": True, "boomerang": False,
    }}
    with pytest.raises(adapter.AdaptacaoInviavel, match="reverso/boomerang"):
        adapter.validar_eventos_ritmo([evento])


def test_musica_avancada_herda_clamp_do_contrato_atual():
    camada = {"bpm": 120, "primeiraBatida": 3.0,
              "musica": {"dur_s": 100, "offset_timeline": 3.0,
                          "fim_timeline": 10.0}}
    musica = adapter.musica_da_camada(camada, {"fps": 30, "w": 1920, "h": 1080})
    assert musica["dur_s"] == 7.0


def test_musica_avancada_converte_relogio_do_arquivo_para_janela_local():
    source_in = 66.43446341463415
    camada = {
        "bpm": 123,
        "primeiraBatida": 0.0,
        "clipeMusicaStartSeq": 0.0,
        "musica": {
            "dur_s": 25.853658536585357,
            "sourceIn": source_in,
            "sourceOut": 92.28812195121951,
            "offset_timeline": -source_in,
            "fim_timeline": 25.853658536585357,
            "fase_s": source_in,
            "drop_s": 77.624,
            "drops": [77.624],
            "secoes": {
                "pre_drop": [source_in, 77.624],
                "drop": [77.624, 92.28812195121951],
            },
            "fills": [{"t": 78.0, "intensidade": 2.0}],
        },
    }

    musica = adapter.musica_da_camada(
        camada, {"fps": 23.976023976024, "w": 1920, "h": 1080})

    assert adapter._ancora_timeline(camada) == pytest.approx(0.0)
    assert musica["fase_s"] == pytest.approx(0.0)
    assert musica["drop_s"] == pytest.approx(77.624 - source_in)
    assert musica["drops"] == pytest.approx([77.624 - source_in])
    assert musica["secoes"]["pre_drop"] == pytest.approx(
        [0.0, 77.624 - source_in])
    assert musica["secoes"]["drop"] == pytest.approx(
        [77.624 - source_in, 25.853658536585357])
    assert musica["fills"][0]["t"] == pytest.approx(78.0 - source_in)


def test_musica_avancada_converte_relogio_absoluto_mesmo_antes_da_duracao():
    """O painel atual grava source-clock mesmo quando nenhum evento excede dur_s."""
    camada = {
        "bpm": 120,
        "primeiraBatida": 0.0,
        "musica": {
            "dur_s": 50.0,
            "sourceIn": 12.0,
            "sourceOut": 62.0,
            "offset_timeline": -12.0,
            "fase_s": 12.0,
            "drop_s": 20.0,
            "drops": [20.0],
            "secoes": {"pre_drop": [12.0, 20.0], "drop": [20.0, 40.0]},
            "fills": [{"t": 25.0, "intensidade": 1.0}],
        },
    }

    musica = adapter.musica_da_camada(
        camada, {"fps": 30.0, "w": 1920, "h": 1080})

    assert musica["fase_s"] == pytest.approx(0.0)
    assert musica["drop_s"] == pytest.approx(8.0)
    assert musica["drops"] == pytest.approx([8.0])
    assert musica["secoes"]["pre_drop"] == pytest.approx([0.0, 8.0])
    assert musica["secoes"]["drop"] == pytest.approx([8.0, 28.0])
    assert musica["fills"][0]["t"] == pytest.approx(13.0)


def test_musica_avancada_preserva_eventos_declarados_na_janela_local():
    camada = {
        "bpm": 120,
        "musica": {
            "dur_s": 50.0,
            "sourceIn": 12.0,
            "sourceOut": 62.0,
            "offset_timeline": -12.0,
            "coords": "janela",
            "fase_s": 0.0,
            "drop_s": 8.0,
            "secoes": {"pre_drop": [0.0, 8.0], "drop": [8.0, 28.0]},
        },
    }

    musica = adapter.musica_da_camada(
        camada, {"fps": 30.0, "w": 1920, "h": 1080})

    assert musica["fase_s"] == pytest.approx(0.0)
    assert musica["drop_s"] == pytest.approx(8.0)
    assert musica["secoes"] == camada["musica"]["secoes"]


def test_adaptar_multi_camada_produz_blocos_ordenados(receita):
    contexto = _contexto()
    cam1 = dict(contexto["camadas"][0])
    cam2 = dict(cam1, id="c2", bpm=124,
                musica=dict(cam1.get("musica") or {},
                            offset_timeline=90.0, dur_s=40.0,
                            fim_timeline=130.0))
    contexto["camadas"] = [cam2, cam1]          # fora de ordem de propósito
    adaptado = adapter.adaptar_contexto_atual(contexto, receita)
    blocos = adaptado["blocos"]
    assert len(blocos) == 2
    assert blocos[0]["ancora"] <= blocos[1]["ancora"]
    assert adaptado["camada"] is blocos[0]["camada"]   # retrocompat


def test_executar_multi_bloco_nao_repete_take_entre_regioes(receita):
    contexto = _contexto()
    # acervo dobrado: o bloco 1 nao pode esgotar o pool antes do bloco 2
    contexto["pool"] = contexto["pool"] + [
        dict(t, src=f"X{i}", orig=f"F:/X{i}.MOV")
        for i, t in enumerate(_pool())
    ]
    contexto["resolucoes"].update(
        {f"F:/X{i}.MOV": [3840, 2160] for i in range(6)})
    cam1 = dict(contexto["camadas"][0])
    dur1 = float((cam1.get("musica") or {}).get("dur_s") or 30.0)
    cam2 = dict(cam1, id="c2",
                musica=dict(cam1.get("musica") or {},
                            offset_timeline=dur1 + 10.0,
                            fim_timeline=dur1 + 10.0 + dur1))
    contexto["camadas"] = [cam1, cam2]
    saida = adapter.executar(contexto, receita, seed=3)
    ids = [c["take_id"] for c in saida["clips"]]
    assert len(ids) == len(set(ids)), "take repetiu entre regiões"
    anc2 = dur1 + 10.0
    starts_b2 = [c["start"] for c in saida["clips"] if c["start"] >= anc2 - 0.5]
    assert starts_b2, "bloco 2 não produziu clipes"
    metas = saida["partitura"]["meta"]
    assert metas.get("multibpm") is True and len(metas["blocos"]) == 2


def test_executar_multi_bloco_honra_ancora_global_na_segunda_grade(receita):
    contexto = _contexto()
    contexto["pool"] = [
        dict(t, src=f"M{i}", orig=f"F:/M{i}.MOV")
        for i in range(30) for t in [_pool()[i % len(_pool())]]
    ]
    contexto["resolucoes"] = {
        f"F:/M{i}.MOV": [3840, 2160] for i in range(30)
    }
    cam1 = dict(contexto["camadas"][0], id="c1")
    cam1["musica"] = dict(cam1["musica"], offset_timeline=2.0,
                           fim_timeline=6.0)
    cam2 = dict(contexto["camadas"][0], id="c2")
    cam2["musica"] = dict(cam2["musica"], offset_timeline=20.0,
                           fim_timeline=24.0)
    contexto["camadas"] = [cam1, cam2]
    fixado = contexto["pool"][-1]
    contexto["ancoras_editor"] = [{
        "drop": 1, "acervo": "", "orig": fixado["orig"], "in": fixado["in"],
    }]

    saida = adapter.executar(contexto, receita, seed=3, cronologico=False)

    usos = [clip for clip in saida["clips"] if clip["orig"] == fixado["orig"]]
    assert len(usos) == 1
    assert usos[0]["start"] == pytest.approx(22.5)


def test_xmeml_multi_bloco_uma_musica_por_regiao(receita):
    contexto = _contexto()
    contexto["pool"] = contexto["pool"] + [
        dict(t, src=f"X{i}", orig=f"F:/X{i}.MOV")
        for i, t in enumerate(_pool())
    ]
    contexto["resolucoes"].update(
        {f"F:/X{i}.MOV": [3840, 2160] for i in range(6)})
    cam1 = dict(contexto["camadas"][0], fonteAudio="C:/tmp/a.mp3")
    dur1 = float((cam1.get("musica") or {}).get("dur_s") or 30.0)
    cam2 = dict(cam1, id="c2", fonteAudio="C:/tmp/b.mp3",
                musica=dict(cam1.get("musica") or {},
                            offset_timeline=dur1 + 10.0,
                            fim_timeline=dur1 + 10.0 + dur1))
    contexto["camadas"] = [cam1, cam2]
    saida = adapter.executar(contexto, receita, seed=3)
    xml, _, tem_musica = adapter._xmeml_da_saida(saida, contexto, "A")
    assert tem_musica
    assert xml.count("a.mp3") >= 1 and xml.count("b.mp3") >= 1


def test_adaptar_recusa_grades_sobrepostas(receita):
    contexto = _contexto()
    cam1 = dict(contexto["camadas"][0])
    cam2 = dict(cam1, id="c2")   # mesma âncora e duração = sobrepõe
    contexto["camadas"] = [cam1, cam2]
    with pytest.raises(adapter.AdaptacaoInviavel):
        adapter.adaptar_contexto_atual(contexto, receita)


def test_janela_fracionaria_nao_derruba_o_motor_criativo(receita):
    """Regressao real: P1054311 4.104-4.905 em uma timeline 23.976 fps."""
    fps = 23.976023976024
    contexto = _contexto()
    contexto["seq"]["fps"] = fps
    contexto["pool"] = [{
        "src": "P1054311", "orig": "F:/P1054311.MOV",
        "in": 4.104, "out": 4.905, "score": 1.0,
    }]

    adaptado = adapter.adaptar_contexto_atual(contexto, receita)
    take = adaptado["takes"][0]
    plano = {"eventos": [{
        "take_id": take.id,
        "t_timeline_s": 0.0,
        "dur_timeline_s": take.dur_s,
        "in_s": take.janela_in_s,
        "out_s": take.janela_out_s,
        "movimento": "corte",
    }]}

    contrato = adapter.partitura_para_contrato_atual(
        plano, [take], contexto["camadas"][0], fps=fps)

    assert len(contrato["clips"]) == 1
    assert round(take.dur_s * fps) == 18


# --------------------------- MODO CRONOLÓGICO (o fio) ---------------------------
def _pool_com_ts(n=6):
    return [dict(t, timestamp_gravacao=float(i * 10), ts_origem="rtc")
            for i, t in enumerate(_pool()[:n])]


def _ctx_dois_blocos(contexto):
    """Duas regiões não sobrepostas + pool dobrado (não esgota no bloco 1)."""
    contexto["pool"] = contexto["pool"] + [
        dict(t, src=f"X{i}", orig=f"F:/X{i}.MOV") for i, t in enumerate(_pool())]
    contexto["resolucoes"].update({f"F:/X{i}.MOV": [3840, 2160] for i in range(6)})
    cam1 = dict(contexto["camadas"][0])
    dur1 = float((cam1.get("musica") or {}).get("dur_s") or 30.0)
    cam2 = dict(cam1, id="c2",
                musica=dict(cam1.get("musica") or {}, offset_timeline=dur1 + 10.0,
                            fim_timeline=dur1 + 10.0 + dur1))
    contexto["camadas"] = [cam1, cam2]
    return contexto


def _spy_gerar(monkeypatch):
    caps = []
    real = adapter.partitura.gerar_partitura

    def spy(*a, **kw):
        caps.append(kw.get("cronologico"))
        return real(*a, **kw)

    monkeypatch.setattr(adapter.partitura, "gerar_partitura", spy)
    return caps


def test_executar_repassa_cronologico_true_em_todos_os_blocos(receita, monkeypatch):
    caps = _spy_gerar(monkeypatch)
    ctx = _ctx_dois_blocos(_contexto())
    adapter.executar(ctx, receita, seed=3, cronologico=True)
    assert len(caps) == 2 and all(c is True for c in caps), caps


def test_executar_nao_forca_cronologico_por_default(receita, monkeypatch):
    caps = _spy_gerar(monkeypatch)
    ctx = _ctx_dois_blocos(_contexto())
    adapter.executar(ctx, receita, seed=3)          # sem passar cronologico
    assert len(caps) == 2 and all(c is None for c in caps), caps


def test_executar_off_deixa_meta_cronologico_none(receita):
    saida = adapter.executar(_contexto(), receita, seed=3)
    assert saida["meta"]["cronologico"] is None


def test_executar_on_com_timestamps_consolida_confiavel(receita):
    ctx = _contexto()
    ctx["pool"] = _pool_com_ts()
    saida = adapter.executar(ctx, receita, seed=3, cronologico=True)
    cro = saida["meta"]["cronologico"]
    assert cro and cro["ativo"] is True
    assert cro["degradado"] is False and cro["aviso"] is None
    assert cro["ordenado_por"] == "gravacao"


def test_executar_on_sem_timestamps_consolida_aviso_de_degradacao(receita):
    # o _pool() padrão NÃO tem timestamp_gravacao -> degrada honesto
    saida = adapter.executar(_contexto(), receita, seed=3, cronologico=True)
    cro = saida["meta"]["cronologico"]
    assert cro and cro["ativo"] is True and cro["degradado"] is True
    assert cro["ordenado_por"] == "nome_arquivo"
    assert cro["aviso"] and "hora de gravação" in cro["aviso"]


def test_gravar_saida_leva_aviso_cronologico_ao_resumo(receita, tmp_path):
    from brain.editar import diretor as D
    ctx = _contexto()
    ctx["pasta"] = str(tmp_path)
    ctx["camadas"][0]["fonteAudio"] = "C:/tmp/a.mp3"
    saida = adapter.executar(ctx, receita, seed=3, cronologico=True)
    resumo = adapter.gravar_saida_atual(
        saida, ctx, "A", {"estilo": "padrao", "seed": 3, "rotulo": "t"},
        planejar_efeitos=D.planejar_efeitos)
    assert resumo["cronologico"]["ativo"] is True
    assert resumo["cronologico"]["degradado"] is True   # _pool() sem timestamp
    assert resumo["cronologico"]["aviso"]


def test_gravar_saida_sem_cronologico_nao_adiciona_chave(receita, tmp_path):
    from brain.editar import diretor as D
    ctx = _contexto()
    ctx["pasta"] = str(tmp_path)
    ctx["camadas"][0]["fonteAudio"] = "C:/tmp/a.mp3"
    saida = adapter.executar(ctx, receita, seed=3)       # OFF
    resumo = adapter.gravar_saida_atual(
        saida, ctx, "A", {"estilo": "padrao", "seed": 3, "rotulo": "t"},
        planejar_efeitos=D.planejar_efeitos)
    assert "cronologico" not in resumo                   # saída idêntica à de hoje


# ---------------------------------------------------------------------------
# WP1 (gravação de 25/08): camada de MARKERS + motor criativo. Antes, o adapter
# exigia BPM, ignorava cutTimes e devolvia 48 cortes para 21 markers (o guard
# do painel recusou e nada foi montado). Agora ONDE cortar é dos markers e a
# receita só escolhe o que entra em cada vão.
def _cortes_reais_absolutos():
    import json
    import pathlib
    fx = (pathlib.Path(__file__).resolve().parents[3] / "brain" / "tests" / "fixtures"
          / "markers-21.json")
    vp = json.loads(fx.read_text(encoding="utf-8-sig"))
    cam = next(c for c in vp["camadas"] if c.get("id") == "c3")
    return sorted(float(t) for t in cam["cutTimes"])


def _pool_grande(n=30):
    return [
        {
            "src": f"P{i}", "orig": f"F:/P{i}.MOV", "in": 1.0, "out": 5.0,
            "score": float(i % 7), "peak_frac": 0.5, "mag_media": 0.8,
            "fps_origem": 60, "direcao": "direita", "movimento": "pan",
            "mov_intensidade": "media", "enquadramento": "medio",
            "conteudo": f"pessoa-{i % 2}", "ocupacao": "media",
            "pos_sujeito": [0.2 + (i % 5) * 0.1, 0.5],
        }
        for i in range(n)
    ]


def _camada_markers(cortes):
    # exatamente como fluxo.js::aplicarMarkersDaFatiaSom grava a camada
    return {"id": "c3", "tipoGrade": "markers", "cutTimes": list(cortes),
            "bpm": None, "primeiraBatida": cortes[0], "passo": 1,
            "duracaoModo": "digitada", "duracaoValor": cortes[-1] - cortes[0]}


def _contexto_markers(cortes, **extra):
    ctx = {
        "modo": "batida",
        "seq": {"fps": 23.976, "w": 1920, "h": 1080},
        "camadas": [_camada_markers(cortes)],
        "pool": _pool_grande(),
        "resolucoes": {f"F:/P{i}.MOV": [3840, 2160] for i in range(30)},
    }
    ctx.update(extra)
    return ctx


def test_camada_de_markers_gera_exatamente_n_menos_1_clipes_nos_markers(receita):
    cortes = _cortes_reais_absolutos()
    entrega = adapter.executar(_contexto_markers(cortes), receita, seed=0, ousadia=0.5)
    clips = entrega["clips"]
    assert entrega["motor"] == "diretor_criativo" and entrega["fallback"] is False
    assert len(clips) == len(cortes) - 1 == 20
    fps = 23.976
    for clip, ini, fim in zip(clips, cortes, cortes[1:]):
        assert clip["start"] == pytest.approx(ini, abs=1.0 / fps)
        assert clip["end"] == pytest.approx(fim, abs=1.0 / fps)
        assert clip["audio"] == "nenhum"
    # bordas compartilhadas: nenhum buraco, nenhuma sobreposição
    for a, b in zip(clips, clips[1:]):
        assert a["_start_f"] + a["_dur_f"] == b["_start_f"]
    meta = entrega["partitura"]["meta"]
    assert meta["cortes_fixos"] is True and meta["n_vaos"] == 20


def test_camada_de_markers_com_bpm_copiado_continua_cortando_nos_markers(receita):
    """A camada c3 real trazia bpm=122 herdado da música: era isso que fazia o
    adapter «aceitar» e andar pela batida (48 cortes). Com cutTimes, o BPM só
    serve de compasso para seções/fills — nunca decide onde cortar."""
    cortes = _cortes_reais_absolutos()
    cam = _camada_markers(cortes)
    cam["bpm"] = 122
    cam["musica"] = {"analise": {"bpm": 122}}
    entrega = adapter.executar(_contexto_markers(cortes, camadas=[cam]), receita, seed=0)
    assert len(entrega["clips"]) == 20
    assert entrega["clips"][0]["start"] == pytest.approx(cortes[0], abs=0.05)


def test_camada_de_markers_respeita_cronologico(receita):
    cortes = [10.0 + i for i in range(11)]       # 10 vãos de 1s a partir de 10s
    pool = _pool_grande(20)
    for i, take in enumerate(pool):
        take["ts_gravacao"] = 1000.0 + i * 30.0
        take["ts_origem"] = "rtc"
    entrega = adapter.executar(_contexto_markers(cortes, pool=pool), receita,
                               seed=0, cronologico=True)
    assert len(entrega["clips"]) == 10
    assert entrega["meta"]["cronologico"] and entrega["meta"]["cronologico"]["ativo"]


def test_vao_sem_material_e_erro_leigo_com_o_numero_do_vao(receita):
    """WP5f (F4, decisão do dono 26/08): o vão sem material NÃO recusa mais a
    montagem — é entregue VAZIO e declarado no meta com o número do vão em
    leigo; o painel lista e oferece completar com outra pilha."""
    cortes = [0.0, 0.5, 30.0, 30.5]                # vão 2 de 29,5s: nenhum take de 4s cobre
    entrega = adapter.executar(_contexto_markers(cortes), receita, seed=0)
    assert len(entrega["clips"]) == 2, "entrega o que dá (vãos 1 e 3)"
    assert entrega["meta"]["vaos_vazios"]["indices"] == [2]
    assert "vão 2" in entrega["meta"]["vaos_vazios"]["texto"]
    assert entrega["meta"]["vaos_total"] == 3
    # o clipe antes do buraco termina no PRÓPRIO fim (não vira esticada por cima)
    primeiro = sorted(entrega["clips"], key=lambda c: c["start"])[0]
    assert primeiro["end"] == pytest.approx(0.5, abs=1.0 / 23.976)


def test_camada_de_musica_continua_como_antes(receita):
    entrega = adapter.executar(_contexto(), receita, seed=0)
    assert entrega["clips"]
    assert not entrega["partitura"]["meta"].get("cortes_fixos")
