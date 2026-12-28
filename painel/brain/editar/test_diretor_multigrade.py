# -*- coding: utf-8 -*-
"""Costuras multi-grade do Diretor (spec 2026-08-06)."""
import numpy as np

from brain.editar import trilha_timeline as T


def _rms_com_picos(dur=120.0, passo=0.05, picos=((12.0, 1.0), (80.0, 0.9))):
    n = int(dur / passo)
    v = np.full(n, 0.15)
    for t, alt in picos:
        i = int(t / passo)
        v[max(0, i - 4):i] = 0.3       # rampa
        v[i:i + 40] = alt              # platô do drop
    return v


def test_mascara_de_janelas_zera_fora():
    v = np.ones(100)
    m = T._mascara_janelas(v, 0.05, [{"inicio": 1.0, "fim": 2.0}])
    assert m[:20].max() == 0.0
    assert m[20:40].min() == 1.0
    assert m[40:].max() == 0.0


def test_estrutura_por_musica_da_drop_proprio():
    dur, passo = 120.0, 0.05
    rms = _rms_com_picos(dur, passo)
    onset = rms.copy()
    musicas = [
        {"nome": "A", "trechos": [{"inicio": 0.0, "fim": 60.0}]},
        {"nome": "B", "trechos": [{"inicio": 60.0, "fim": 120.0}]},
    ]
    T._anexar_estrutura_por_musica(musicas, rms, onset, dur, passo)
    estA = musicas[0]["estrutura"]
    estB = musicas[1]["estrutura"]
    # cada música enxerga SÓ o próprio drop, na posição da OBRA
    assert abs(estA["drop_s"] - 12.0) < 1.5
    assert abs(estB["drop_s"] - 80.0) < 1.5
    assert all(0.0 <= d <= 60.0 for d in estA["drops"])
    assert all(60.0 <= d <= 120.0 for d in estB["drops"])


def test_fatia_da_segunda_musica_usa_pre_drop_desde_o_inicio_dela():
    dur, passo = 120.0, 0.05
    rms = _rms_com_picos(dur, passo)
    onset = rms.copy()
    musicas = [
        {"nome": "A", "trechos": [{"inicio": 0.0, "fim": 60.0}]},
        {"nome": "B", "trechos": [{"inicio": 60.0, "fim": 120.0}]},
    ]

    T._anexar_estrutura_por_musica(musicas, rms, onset, dur, passo)
    trilha = {"coords": "timeline", "dur_s": dur, "musicas": musicas}
    fatia = T.fatia_da_trilha(trilha, 60.0, 120.0)

    assert [m["nome"] for m in fatia["musicas"]] == ["B"]
    assert fatia["secoes"]["pre_drop"][0] == 60.0
    assert abs(fatia["secoes"]["pre_drop"][1] - 80.0) < 1.5


def _trilha_2_musicas():
    return {"coords": "timeline", "dur_s": 120.0,
            "drops": [12.0, 80.0], "secoes": {"pre_drop": [0.0, 12.0],
                                              "drop": [12.0, 110.0],
                                              "fade": [110.0, 120.0]},
            "musicas": [
                {"nome": "A", "path": "G:/a.wav", "bpm_sugerido": 140,
                 "confianca_batida": 0.9,
                 "trechos": [{"inicio": 0.0, "fim": 60.0}],
                 "estrutura": {"drop_s": 12.0, "drops": [12.0],
                               "secoes": {"pre_drop": [0.0, 12.0],
                                          "drop": [12.0, 55.0],
                                          "fade": [55.0, 60.0]}}},
                {"nome": "B", "path": "G:/b.wav", "bpm_sugerido": 100,
                 "confianca_batida": 0.8,
                 "trechos": [{"inicio": 60.0, "fim": 120.0}],
                 "estrutura": {"drop_s": 80.0, "drops": [80.0],
                               "secoes": {"pre_drop": [60.0, 80.0],
                                          "drop": [80.0, 115.0],
                                          "fade": [115.0, 120.0]}}}]}


def test_musica_da_janela_escolhe_por_cobertura():
    t = _trilha_2_musicas()
    assert T.musica_da_janela(t, 0.0, 50.0)["nome"] == "A"
    assert T.musica_da_janela(t, 61.0, 119.0)["nome"] == "B"
    # janela atravessando a fronteira: vence quem cobre MAIS tempo dela
    assert T.musica_da_janela(t, 50.0, 75.0)["nome"] == "B"
    assert T.musica_da_janela(t, 200.0, 210.0) is None


def test_fatia_da_trilha_leva_estrutura_da_musica():
    t = _trilha_2_musicas()
    f = T.fatia_da_trilha(t, 60.0, 120.0)
    assert [m["nome"] for m in f["musicas"]] == ["B"]
    assert f["secoes"] == t["musicas"][1]["estrutura"]["secoes"]
    assert f["drops"] == [80.0]
    # sem estrutura por música (trilha antiga), cai no global — regressão
    t2 = _trilha_2_musicas()
    del t2["musicas"][1]["estrutura"]
    f2 = T.fatia_da_trilha(t2, 60.0, 120.0)
    assert f2["secoes"] == t2["secoes"]


def test_janelas_das_camadas_ladrilham_por_primeira_batida():
    from brain.editar.diretor import _janelas_das_camadas
    cams = [{"primeiraBatida": 60.0}, {"primeiraBatida": 0.0}]
    js = _janelas_das_camadas(cams, 120.0)
    assert js[0] == (60.0, 120.0)
    assert js[1] == (0.0, 60.0)


def test_escolher_camadas_avisa_quando_default_ignora_grades(capsys):
    from brain.editar.diretor import escolher_camadas
    cams = [{"id": "a"}, {"id": "b"}]
    assert escolher_camadas({"camadas": cams}, "") == [cams[0]]
    saida = capsys.readouterr().out
    assert "AVISO existem 2 grades" in saida
    assert "--multibpm regiao" in saida


def test_ritmo_do_bloco_resolve_lista_e_dict():
    from brain.editar.diretor import _ritmo_do_bloco
    # legado: lista única vale só pro bloco 0 (regressão byte-igual)
    assert _ritmo_do_bloco([1.0, 2.0], 0) == [1.0, 2.0]
    assert _ritmo_do_bloco([1.0, 2.0], 1) is None
    # novo: dict por bloco (plano com "blocos")
    ritmo = {0: [1.0], 1: [0.5, 2.0]}
    assert _ritmo_do_bloco(ritmo, 1) == [0.5, 2.0]
    assert _ritmo_do_bloco(ritmo, 2) is None
    assert _ritmo_do_bloco(None, 0) is None


def _camadas_para_prompt():
    return [
        {"id": "c1", "bpm": 140, "primeiraBatida": 0.0,
         "musica": {"dur_s": 60.0, "drop_s": 12.0, "drops": [12.0],
                    "offset_timeline": 0.0}},
        {"id": "c2", "bpm": 100, "primeiraBatida": 60.0,
         "musica": {"dur_s": 60.0, "drop_s": 20.0, "drops": [20.0],
                    "offset_timeline": 60.0}},
    ]


def test_regioes_do_prompt_sem_timecode_absoluto():
    from brain.editar.diretor import _regioes_do_prompt
    regs = _regioes_do_prompt(_camadas_para_prompt(), dur_total=120.0)
    assert [r["bloco"] for r in regs] == [0, 1]
    assert regs[0]["bpm"] == 140 and regs[1]["bpm"] == 100
    assert abs(regs[0]["dur_s"] - 60.0) < 0.01
    # drops RELATIVOS ao início do bloco (estrutura, não relógio)
    assert abs(regs[1]["drops_rel"][0] - 20.0) < 0.01


def test_numerar_takes_so_muda_payload_quando_ha_varias_regioes():
    from brain.editar.diretor import _instr_generativa, numerar_takes
    pool = [{"src": "A"}, {"src": "B"}]
    cams = _camadas_para_prompt()
    mono = numerar_takes(pool, camadas=cams[:1], dur_total=120.0)
    multi = numerar_takes(pool, camadas=cams, dur_total=120.0)
    assert isinstance(mono, list)
    assert isinstance(multi, dict)
    assert set(multi) == {"regioes", "takes"}
    assert '"blocos"' in _instr_generativa("batida", com_regioes=True)


def test_validar_plano_com_blocos_recusa_take_repetido():
    from brain.editar.diretor import validar_plano
    plano = {"blocos": [
        {"bloco": 0, "ordem": [1, 2], "ritmo_por_bloco": [1.0, 1.0]},
        {"bloco": 1, "ordem": [2, 3], "ritmo_por_bloco": [2.0]},
    ]}
    validado = validar_plano(plano, n=4, n_blocos=2)
    assert validado["blocos"][0]["ordem"] == [1, 2]
    assert validado["blocos"][1]["ordem"] == [3]


def test_validar_plano_com_blocos_aceita_e_normaliza():
    from brain.editar.diretor import plano_para_execucao, validar_plano
    plano = {"blocos": [
        {"bloco": 1, "ordem": [3, 4], "ritmo_por_bloco": [9.0]},
        {"bloco": 0, "ordem": [1], "ritmo_por_bloco": [0.1]},
    ]}
    validado = validar_plano(plano, n=4, n_blocos=2)
    execucao = plano_para_execucao(validado)
    # ordem global = concatenação NA ORDEM DOS BLOCOS (consumo único preservado)
    assert execucao["ordem"] == [1, 3, 4]
    assert execucao["ritmo"] == {0: [0.5], 1: [2.0]}


def test_plano_sem_blocos_segue_o_caminho_de_hoje():
    from brain.editar.diretor import plano_para_execucao
    execucao = plano_para_execucao(
        {"ordem": [2, 1], "ritmo_por_bloco": [1.5]})
    assert execucao["ordem"] == [2, 1]
    assert execucao["ritmo"] == [1.5]


def test_beat_em_escolhe_a_janela_certa():
    from brain.editar.fala_camada import _beat_em
    janelas = [{"inicio": 0.0, "fim": 60.0, "beat": 60.0 / 140},
               {"inicio": 60.0, "fim": 120.0, "beat": 60.0 / 100}]
    assert abs(_beat_em(10.0, janelas, 0.5) - 60.0 / 140) < 1e-9
    assert abs(_beat_em(90.0, janelas, 0.5) - 60.0 / 100) < 1e-9
    assert _beat_em(300.0, janelas, 0.5) == 0.5
    assert _beat_em(10.0, None, 0.5) == 0.5


def _fala_existente_duas_zonas():
    return {
        "mode": "existingTimeline",
        "status": "ready",
        "transcript": {},
        "cuts": [
            {"timelineStart": 50.0, "timelineEnd": 58.0, "videoTrack": 0},
            {"timelineStart": 62.0, "timelineEnd": 90.0, "videoTrack": 0},
        ],
        "fps": 25.0,
    }


def _receita_continua():
    return [{
        "orig": "G:/receita.mov",
        "in": 0.0,
        "out": 120.0,
        "start": 0.0,
        "end": 120.0,
    }]


def _cobertura_na_zona(cobertura, inicio, fim):
    return [[max(a, inicio), min(b, fim)] for a, b in cobertura
            if b > inicio and a < fim]


def test_fala_existente_resolve_beat_por_inicio_de_cada_zona():
    from brain.editar.fala_camada import planejar_fala_existente

    beat_a = 60.0 / 140
    janelas = [
        {"inicio": 0.0, "fim": 60.0, "beat": beat_a},
        {"inicio": 60.0, "fim": 120.0, "beat": 60.0 / 100},
    ]
    multigrade = planejar_fala_existente(
        _receita_continua(), _fala_existente_duas_zonas(), beat=beat_a,
        janelas_grade=janelas)
    mono = planejar_fala_existente(
        _receita_continua(), _fala_existente_duas_zonas(), beat=beat_a)

    assert _cobertura_na_zona(multigrade["zonas_cobertura"], 50.0, 58.0) == \
        _cobertura_na_zona(mono["zonas_cobertura"], 50.0, 58.0)
    assert _cobertura_na_zona(multigrade["zonas_cobertura"], 62.0, 90.0) != \
        _cobertura_na_zona(mono["zonas_cobertura"], 62.0, 90.0)


def test_fala_existente_sem_janelas_preserva_resultado_legado():
    from brain.editar.fala_camada import planejar_fala_existente

    argumentos = (_receita_continua(), _fala_existente_duas_zonas())
    implicito = planejar_fala_existente(*argumentos, beat=0.5)
    explicito = planejar_fala_existente(
        *argumentos, beat=0.5, janelas_grade=None)

    assert explicito == implicito


def test_excluir_takes_usados_por_sobreposicao():
    from brain.editar.diretor import _excluir_takes_usados
    pool = [{"id": 1, "orig": "F:/a.MOV", "in": 10.0, "out": 14.0},
            {"id": 2, "orig": "F:/a.MOV", "in": 30.0, "out": 34.0},
            {"id": 3, "orig": "F:/b.MOV", "in": 10.0, "out": 14.0}]
    usados = [{"orig": "F:/a.MOV", "in": 12.0, "out": 20.0}]
    vivos = _excluir_takes_usados(pool, usados)
    assert [t["id"] for t in vivos] == [2, 3]
    # caminho é canônico (barra e caixa não separam o mesmo arquivo)
    usados2 = [{"orig": "f:\\A.mov", "in": 29.0, "out": 40.0}]
    assert [t["id"] for t in _excluir_takes_usados(pool, usados2)] == [1, 3]


def test_regiao_parseada_e_carimbada_no_resumo():
    from brain.editar.diretor import _parse_regiao
    assert _parse_regiao("72.5:150") == (72.5, 150.0)
    assert _parse_regiao("") is None
    try:
        _parse_regiao("150:72")
        assert False, "região invertida tinha que falhar"
    except ValueError:
        pass


def test_escolher_camadas_regiao_filtra_pelas_grades_ativas_da_sequencia():
    # Regressão do 28→81 (e do 23→68): o modo "regiao" ladrilhava as grades de
    # TODAS as sequências do projeto; o painel valida só as da sequência-alvo.
    from brain.editar.diretor import escolher_camadas
    cams = [{"id": "c1", "primeiraBatida": 0.0},
            {"id": "c2", "primeiraBatida": 1.0},
            {"id": "c3", "primeiraBatida": 2.0}]
    # sem lista do painel: comportamento antigo preservado (todas, ordenadas)
    assert escolher_camadas({"camadas": cams}, "regiao") == cams
    # com a lista do painel: só as grades da sequência que está sendo montada
    assert escolher_camadas({"camadas": cams}, "regiao", ativas=["c3"]) == [cams[2]]
    assert escolher_camadas({"camadas": cams}, "regiao",
                            ativas=["c2", "c3"]) == [cams[1], cams[2]]


def test_escolher_camadas_recusa_leiga_quando_as_ativas_sumiram():
    import pytest
    from brain.editar.diretor import escolher_camadas
    cams = [{"id": "c1"}]
    with pytest.raises(SystemExit, match="grades desta montagem"):
        escolher_camadas({"camadas": cams}, "regiao", ativas=["sumiu"])
