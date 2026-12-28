# -*- coding: utf-8 -*-
"""Testes do Diretor IA (W3) — motor determinístico, XMEML, generativo (MOCK) e batch.

Roda: py -3.12 -m pytest brain/editar/test_diretor.py -q

Usa o manifest de movimento REAL (Downloads\\DECUPADO_OURO_manifest.json) — se não
existir, os testes que dependem dele são SKIPADOS (não falham). O generativo é
testado com plano MOCKADO: NENHUM teste chama a API do OpenRouter.
"""
import json
import os
import xml.etree.ElementTree as ET

import pytest

from brain.editar import diretor as D
from brain.editar import montador as M

MANIFEST_MOV = os.environ.get(
    "DECUPADO_OURO_MANIFEST",
    r"C:\Users\editor\Downloads\DECUPADO_OURO_manifest.json")
MANIFEST_FALA = os.environ.get(
    "DECUPADO_FALA_MANIFEST",
    os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))),
                 "narrativa_work", "saida_teste", "DECUPADO_FALA_manifest.json"))

BPM = 124.0
PRIM = 0.5
DUR = 60.0


def _vibe(pasta, mov=MANIFEST_MOV, fala=None, fonte_audio="F:/musica_teste.wav"):
    dec = {"movimento": mov}
    if fala:
        dec["fala"] = fala
    return {
        "versao": 1, "projeto": "C:/proj/x.prproj",
        "camadas": [{
            "id": "c1", "bpm": BPM, "primeiraBatida": PRIM, "passo": 1,
            "duracaoModo": "musica", "duracaoValor": 0, "corIdx": 0,
            "fonteAudio": fonte_audio, "clipeMusicaNodeId": "",
            "musica": {"dur_s": DUR, "drop_s": 8.0,
                       "secoes": {"pre_drop": [0, 8.0], "drop": [8.0, 50.0],
                                  "fade": [50.0, DUR]},
                       "fills": [{"compasso": 12, "t": 23.2, "intensidade": 1.8}]}
        }],
        "decupagens": dec, "styleDNA": {"ajustes": {"intensidade": 0}},
        "config": {"horizonteMin": 30},
    }


def _args(pasta, **kw):
    import argparse
    ns = argparse.Namespace(
        vibe="", pasta=pasta, modo="batida", fonte="memoria", timeline=None,
        multibpm="musica:c1", opcoes=1, estilo="padrao", generativo=0,
        smoke_llm=False)
    for k, v in kw.items():
        setattr(ns, k, v)
    return ns


def _tem_manifest():
    return os.path.exists(MANIFEST_MOV)


mov_needed = pytest.mark.skipif(not _tem_manifest(),
                                reason="manifest de movimento REAL ausente")


# ---------------------------------------------------------------------------
# Grade em BPM (independe de I/O)
# ---------------------------------------------------------------------------
def test_beat_dur_e_secao():
    assert abs(M.beat_dur(120) - 0.5) < 1e-9
    secoes = {"pre_drop": [0, 8], "drop": [8, 50], "fade": [50, 60]}
    assert M.secao_em(2, secoes) == "pre_drop"
    assert M.secao_em(20, secoes) == "drop"
    assert M.secao_em(55, secoes) == "fade"


def test_fill_dispara_rajada():
    import random
    perfil = M.carregar_perfil({"styleDNA": {"ajustes": {"intensidade": 0}}})
    cam = _vibe("")["camadas"][0]
    slots = M.planejar_slots(0.0, DUR, cam, perfil, random.Random(1), "padrao")
    # há pelo menos 1 slot burst perto do fill em t=23.2
    burst = [s for s in slots if s["burst"]]
    assert burst, "esperava rajada no fill"
    for s in burst:
        assert abs(s["beats"] - perfil["burst_beats"]) < 1e-6


def test_planejar_slots_cpm_converge_pro_alvo():
    """Onda 3: o fator de ritmo era calculado ANTES da quantização de meia-batida,
    do piso e das rajadas de fill -> ~+25% de cortes (52,8 cpm real vs 41 de alvo
    no RASCUNHO medido). O motor agora mede o cpm EFETIVO dos slots e re-escala
    UMA vez — o ritmo entregue fica a <=10% do alvo do styleDNA."""
    import random
    perfil = M.carregar_perfil({})                     # pilula: alvo 41 cpm
    alvo = float(perfil["cortes_por_min"])
    dur = 120.0
    fills = [{"compasso": k, "t": 10.0 + 12.0 * k, "intensidade": 1.8}
             for k in range(9)]                        # rajadas que o fator cru ignora
    cam = {"bpm": 123.0, "primeiraBatida": 0.0, "passo": 1,
           "musica": {"dur_s": dur, "drop_s": 20.0,
                      "secoes": {"pre_drop": [0, 20.0], "drop": [20.0, 100.0],
                                 "fade": [100.0, dur]},
                      "fills": fills}}
    slots = M.planejar_slots(0.0, dur, cam, perfil, random.Random(3), "padrao")
    cpm = len(slots) / dur * 60.0
    assert abs(cpm - alvo) / alvo <= 0.10, f"cpm {cpm:.1f} longe do alvo {alvo:.0f}"


def test_slots_cobrem_intervalo_sem_buraco():
    import random
    perfil = M.carregar_perfil({})
    cam = _vibe("")["camadas"][0]
    slots = M.planejar_slots(PRIM, DUR, cam, perfil, random.Random(7), "padrao")
    assert slots
    t = PRIM
    for s in slots:
        assert abs(s["t"] - t) < 1e-6      # contíguo (sem buraco)
        t = s["t"] + s["dur_s"]
    # cobre até o fim, menos um caco < 1/3 de batida que é dropado de propósito
    assert 0 <= DUR - t < M.beat_dur(BPM) * 0.5


# ---------------------------------------------------------------------------
# Motor determinístico -> XMEML (usa manifest real)
# ---------------------------------------------------------------------------
@mov_needed
def test_batida_xml_valido_formato_mae(tmp_path):
    args = _args(str(tmp_path))
    vibe = _vibe(str(tmp_path))
    ctx = D._construir_contexto(args, vibe)
    resumo = D.rodar_opcao("A", {"estilo": "padrao", "seed": 101,
                                 "estrategia": "tematica", "rotulo": "t"}, ctx)
    path = os.path.join(str(tmp_path), "RASCUNHO_A.xml")
    assert os.path.exists(path)
    xml = open(path, encoding="utf-8").read()
    # ElementTree: XML bem-formado
    root = ET.fromstring(xml)
    assert root.tag == "xmeml"
    seq = root.find("sequence")
    fmt = seq.find(".//video/format/samplecharacteristics")
    assert fmt.find("width").text == "5888"
    assert fmt.find("height").text == "3312"
    # originais linkados, nunca proxy
    assert "_Proxy" not in xml
    assert "file://localhost/F:/" in xml
    # pproTicks presentes (padrão decupar_ouro)
    assert "<pproTicksIn>" in xml
    # sem efeitos em lugar nenhum
    assert "<filter>" not in xml and "<filter " not in xml
    assert resumo["clips"] > 5


@mov_needed
def test_cortes_caem_na_batida(tmp_path):
    """Comportamento NOVO (coords de arquivo, regra D2): o 1º clipe termina no 1º
    beat da grade ANCORADA no drop; daí em diante cada corte cai nessa grade de
    meia-batida (±1 frame)."""
    args = _args(str(tmp_path))
    vibe = _vibe(str(tmp_path))
    ctx = D._construir_contexto(args, vibe)
    D.rodar_opcao("A", {"estilo": "padrao", "seed": 5,
                        "estrategia": "emocional", "rotulo": "e"}, ctx)
    xml = open(os.path.join(str(tmp_path), "RASCUNHO_A.xml"), encoding="utf-8").read()
    root = ET.fromstring(xml)
    fps = float(ctx["seq"]["fps"])
    beat = M.beat_dur(BPM)
    meia = beat / 2.0
    drop = ctx["camadas"][0]["musica"]["drop_s"]
    offset = drop - beat * (drop // beat)          # fase da grade (ancorada no drop)
    first_beat = offset if offset > 1e-6 else beat
    tol = 1.01 / fps
    v1 = root.findall(".//video/track")[0]
    starts = sorted(int(ci.find("start").text) for ci in v1.findall("clipitem"))
    assert len(starts) > 10
    # 1º corte (fim do 1º clipe) = 1º beat da grade do drop
    assert abs(starts[1] / fps - first_beat) <= tol, \
        f"1º corte {starts[1]/fps:.4f}s != 1º beat {first_beat:.4f}s"
    for sf in starts[1:]:                           # ignora o começo (0)
        st = sf / fps
        resto = abs((st - offset) - round((st - offset) / meia) * meia)
        assert resto <= tol, f"corte fora da grade do drop: {st:.4f}s resto={resto:.4f}"


@mov_needed
def test_anti_repeticao_de_fonte(tmp_path):
    args = _args(str(tmp_path))
    vibe = _vibe(str(tmp_path))
    ctx = D._construir_contexto(args, vibe)
    D.rodar_opcao("A", {"estilo": "padrao", "seed": 9,
                        "estrategia": "tematica", "rotulo": "t"}, ctx)
    xml = open(os.path.join(str(tmp_path), "RASCUNHO_A.xml"), encoding="utf-8").read()
    root = ET.fromstring(xml)
    v1 = root.findall(".//video/track")[0]
    # ordem de timeline -> sequência de fontes (via nome do <file>)
    itens = sorted(v1.findall("clipitem"), key=lambda ci: int(ci.find("start").text))
    fontes = []
    for ci in itens:
        f = ci.find("file")
        nome = f.find("name").text if f.find("name") is not None else f.get("id")
        fontes.append(nome)
    janela = ctx["perfil"]["janela_antirep"]
    viol = 0
    for i in range(len(fontes)):
        if fontes[i] in fontes[max(0, i - janela):i]:
            viol += 1
    assert viol == 0, f"{viol} repetições de fonte dentro da janela {janela}"


@mov_needed
def test_duracao_alvo(tmp_path):
    """Comportamento NOVO: o rascunho é sequência nova em coords de ARQUIVO — o vídeo
    começa em 0 e vai até a duração da música (dur_s), não `dur_s - primeiraBatida`."""
    args = _args(str(tmp_path))
    vibe = _vibe(str(tmp_path))
    ctx = D._construir_contexto(args, vibe)
    r = D.rodar_opcao("A", {"estilo": "padrao", "seed": 3,
                            "estrategia": "tematica", "rotulo": "t"}, ctx)
    alvo = DUR                                      # bloco = [0, dur_s] em coords de arquivo
    assert abs(r["dur_s"] - alvo) < 1.5, f"dur {r['dur_s']} longe do alvo {alvo}"
    assert r["musica"] is True


# --------------------------------------------------------------------------
# clamp do bloco (decisão 2026-07-10): rascunho NUNCA passa do fim da música
# na timeline nem da grade REAL (markers) — regressão do rascunho de 164s com
# música de 53s medido no feira.
# --------------------------------------------------------------------------
def test_dur_bloco_nao_passa_do_fim_da_musica_na_timeline():
    cam = {"primeiraBatida": 3.67, "duracaoModo": "musica",
           "musica": {"dur_s": 164.72, "fim_timeline": 56.72,
                      "offset_timeline": 3.67}}
    # dur do ARQUIVO é 164,72s, mas a música na timeline acaba em 56,72s
    assert D._dur_bloco(cam) == pytest.approx(56.72 - 3.67)


def test_dur_bloco_respeita_grade_efetiva_dos_markers():
    cam = {"primeiraBatida": 3.67, "duracaoModo": "digitada", "duracaoValor": 300,
           "grade_efetiva": {"n": 100, "inicio": 3.67, "fim": 63.67}}
    # o usuário digitou 300s mas os markers REAIS só vão até 63,67s
    assert D._dur_bloco(cam) == pytest.approx(60.0)


def test_dur_bloco_sem_teto_mantem_comportamento():
    assert D._dur_bloco({"duracaoModo": "digitada", "duracaoValor": 60}) == 60.0
    assert D._dur_bloco({"musica": {"dur_s": 120.0}}) == 120.0
    assert D._dur_bloco({}) == 60.0


def test_agrupar_cenas_usa_cena_uid_quando_presente():
    """Onda 2.3: takes com o MESMO cena_uid = mesma cena, mesmo que o sujeito
    fosse ruidoso demais pro Jaccard ('grupo brindando' vs 'grupo bebendo')."""
    takes = [
        {"src": "P1053962", "score": 5.0, "tema": "pessoas",
         "sujeito": "grupo brindando", "cena_uid": "bar-principal@1053962"},
        {"src": "P1053963", "score": 7.0, "tema": "pessoas",
         "sujeito": "grupo bebendo", "cena_uid": "bar-principal@1053962"},
        {"src": "P1053970", "score": 3.0, "tema": "pessoas",
         "sujeito": "mesa de doces", "cena_uid": "mesa-doces@1053970"},
    ]
    cenas = D.agrupar_cenas(takes)
    assert len(cenas) == 2
    bar = next(c for c in cenas if len(c) == 2)
    assert bar[0]["score"] == 7.0          # representante = maior score


def test_agrupar_cenas_fallback_sem_uid_continua_valendo():
    # manifests antigos (sem cena_uid): vale a regra tema+sujeito+vizinhanca
    takes = [
        {"src": "P100", "score": 2.0, "tema": "pessoas", "sujeito": "barman servindo drink"},
        {"src": "P101", "score": 4.0, "tema": "pessoas", "sujeito": "barman servindo drink"},
    ]
    cenas = D.agrupar_cenas(takes, gap_cena=2)
    assert len(cenas) == 1 and cenas[0][0]["score"] == 4.0


def test_pool_movimento_carrega_campos_visao_v2():
    man = {"originais_dir": "C:/x", "resolucoes": {},
           "takes": [{"src": "P1", "in": 0.0, "out": 3.0, "score": 1.0, "pilha": "ouro",
                      "cena_uid": "bar@1", "foco": "nitido", "camera": "pan"}]}
    pool, _ = D.pool_movimento(man)
    assert pool[0]["cena_uid"] == "bar@1"
    assert pool[0]["foco"] == "nitido" and pool[0]["camera"] == "pan"


def test_pool_movimento_sem_originais_cai_no_fallback_antigo():
    """Não-regressão: manifesto legado (sem 'originais') mantém o caminho de hoje."""
    man = {"originais_dir": "F:/DIA1", "resolucoes": {},
           "takes": [{"src": "A001", "in": 0.0, "out": 3.0, "score": 1.0, "pilha": "ouro"}]}
    pool, _ = D.pool_movimento(man)
    assert pool[0]["orig"] == "F:/DIA1/A001.MOV"


def test_pool_movimento_pasta_unica_mov_nao_muda():
    """Não-regressão do caso comum: com 'originais' apontando pro mesmo .MOV que o
    fallback montaria, o pool tem que sair IDÊNTICO ao de hoje."""
    man = {"originais_dir": "F:/DIA1", "resolucoes": {},
           "originais": {"A001": "F:/DIA1/A001.MOV"},
           "takes": [{"src": "A001", "in": 0.0, "out": 3.0, "score": 1.0, "pilha": "ouro"}]}
    pool, _ = D.pool_movimento(man)
    assert pool[0]["orig"] == "F:/DIA1/A001.MOV"


def test_pool_movimento_respeita_extensao_real_e_pasta_do_originais():
    """O `orig` vira <pathurl> no XMEML (montador._Arquivos.el). Chutar '.MOV' e a
    pasta do primeiro clipe deixava mídia OFFLINE no Premiere pra material .MP4 e
    pra take vindo de outra pasta (o caso do modo 'somar')."""
    man = {"originais_dir": "F:/DIA1", "resolucoes": {},
           "originais": {"C0001": "G:/DIA2/C0001.MP4"},
           "takes": [{"src": "C0001", "in": 0.0, "out": 3.0, "score": 1.0, "pilha": "ouro"}]}
    pool, _ = D.pool_movimento(man)
    assert pool[0]["orig"] == "G:/DIA2/C0001.MP4"


def test_fala_tem_track_de_audio_e_file_declara_audio():
    """BUG FIX (depoimento mudo): no institucional a fala (video em V1) precisa
    TOCAR. O motor manda a fala tambem numa track de AUDIO e o <file> do MOV declara
    <audio> pra o clipitem de audio linkar. Sem isso saia so' a musica."""
    mov = "C:/cliente/P1000_fala.MOV"
    wav = "C:/mus/trilha.wav"
    fala = {"orig": mov, "in_f": 10, "out_f": 400, "start_f": 0, "end_f": 390,
            "nome": "fala", "audio": "fala"}
    mus = {"orig": wav, "in_f": 0, "out_f": 1400, "start_f": 0, "end_f": 1400,
           "nome": "trilha"}
    seq = {"fps": 24, "w": 1920, "h": 1080}
    xml = M.montar_xmeml(seq, [[fala]], [[mus], [fala]], {mov: [1920, 1080]})
    root = ET.fromstring(xml)
    atracks = root.findall(".//audio/track")
    assert len(atracks) == 2                                  # musica (A1) + fala (A2)
    a2 = atracks[1]                                           # a track da fala
    cis = a2.findall("clipitem")
    assert len(cis) == 1 and a2.findtext(".//sourcetrack/mediatype") == "audio"
    # a fala referencia o <file> do MOV por id; a definicao completa (na track de
    # video) tem que declarar <audio>, senao o Premiere nao linka o som.
    fid = cis[0].find("file").get("id")
    full = next((f for f in root.findall(".//file")
                 if f.get("id") == fid and f.find("media") is not None), None)
    assert full is not None and full.findtext("name") == "P1000_fala.MOV"
    assert full.find("media/audio") is not None, "<file> do MOV sem <audio>"


@mov_needed
def test_trilha_musica_sem_efeitos(tmp_path):
    args = _args(str(tmp_path))
    vibe = _vibe(str(tmp_path))
    ctx = D._construir_contexto(args, vibe)
    D.rodar_opcao("A", {"estilo": "padrao", "seed": 1,
                        "estrategia": "tematica", "rotulo": "t"}, ctx)
    xml = open(os.path.join(str(tmp_path), "RASCUNHO_A.xml"), encoding="utf-8").read()
    root = ET.fromstring(xml)
    audio = root.find(".//media/audio")
    assert audio is not None, "faltou a trilha de música"
    clip = audio.find(".//clipitem")
    assert clip is not None
    assert clip.find("filter") is None          # SEM efeitos
    assert "musica_teste.wav" in xml


# ---------------------------------------------------------------------------
# Batch A/B/C
# ---------------------------------------------------------------------------
@mov_needed
def test_batch_tres_opcoes(tmp_path):
    args = _args(str(tmp_path), opcoes=3)
    vibe = _vibe(str(tmp_path))
    ctx = D._construir_contexto(args, vibe)
    resumos = [D.rodar_opcao(L, D.OPCOES[L], ctx) for L in ("A", "B", "C")]
    for L in ("A", "B", "C"):
        assert os.path.exists(os.path.join(str(tmp_path), f"RASCUNHO_{L}.xml"))
    rotulos = {r["opcao"]: r["rotulo"] for r in resumos}
    assert rotulos["A"] == "cronológico/calmo"
    assert rotulos["B"] == "temático/padrão"
    assert rotulos["C"] == "emocional/intenso"
    # o intenso corta mais que o calmo (mais clipes na mesma janela)
    dclips = {r["opcao"]: r["clips"] for r in resumos}
    assert dclips["C"] > dclips["A"], f"intenso deveria cortar mais: {dclips}"


# ---------------------------------------------------------------------------
# Multi-BPM região — N blocos concatenados (D5), sem manifest (pool sintético)
# ---------------------------------------------------------------------------
def _pool_sint(n=10):
    return [{"src": f"S{i}", "in": 0.0, "out": 8.0, "score": 1.0,
             "orig": f"F:/S{i}.MOV", "grupo": "g", "local": "l",
             "sujeito": "", "peak_frac": None, "nome": f"S{i}"} for i in range(n)]


def _cam_sint(cid, bpm, pb, dur, drop, fonte):
    return {"id": cid, "bpm": bpm, "primeiraBatida": pb, "duracaoModo": "musica",
            "duracaoValor": 0, "fonteAudio": fonte,
            "musica": {"dur_s": dur, "drop_s": drop,
                       "secoes": {"pre_drop": [0, drop], "drop": [drop, dur - 2.0],
                                  "fade": [dur - 2.0, dur]}, "fills": []}}


def test_multibpm_regiao_concatena_blocos():
    """2 camadas/2 músicas -> 2 blocos concatenados, 2 músicas EM SEQUÊNCIA na trilha,
    cada bloco em coords de arquivo (in 0), respiro na fronteira, RESUMO com blocos."""
    seq = {"fps": 30.0, "w": 1920, "h": 1080}
    perfil = M.carregar_perfil({})
    cam1 = _cam_sint("c1", 120, 0.5, 20.0, 4.0, "F:/m1.wav")
    cam2 = _cam_sint("c2", 128, 40.0, 16.0, 3.0, "F:/m2.wav")
    pool = D.ordenar_pool(_pool_sint(), "tematica")
    vtracks, atracks, meta = D.montar_batida([cam1, cam2], pool, perfil,
                                             "padrao", 1, seq)
    assert atracks and len(atracks[0]) == 2, "esperava 2 músicas na trilha"
    a0, a1 = atracks[0][0], atracks[0][1]
    assert a0["src"] == "m1.wav" and a1["src"] == "m2.wav"
    assert a0["in_f"] == 0 and a1["in_f"] == 0            # cada música entra do 0
    assert a1["start_f"] >= a0["end_f"], "músicas devem ser sequenciais (sem overlap)"
    assert meta.get("blocos") and len(meta["blocos"]) == 2
    assert meta["blocos"][0]["dur_s"] == 20.0 and meta["blocos"][1]["dur_s"] == 16.0
    # bloco 2 começa depois do bloco 1 (+ respiro)
    assert meta["blocos"][1]["inicio_s"] > meta["blocos"][0]["dur_s"]


def test_bloco_primeiro_corte_no_beat_do_drop():
    """1 bloco: 1º clipe de vídeo termina no 1º beat da grade ancorada no drop."""
    seq = {"fps": 30.0, "w": 1920, "h": 1080}
    perfil = M.carregar_perfil({})
    cam = _cam_sint("c1", 120, 0.5, 24.0, 5.3, "F:/m.wav")
    pool = D.ordenar_pool(_pool_sint(), "tematica")
    vtracks, _, _ = D.montar_batida([cam], pool, perfil, "padrao", 1, seq)
    beat = M.beat_dur(120)
    offset = 5.3 - beat * (5.3 // beat)
    first_beat = offset if offset > 1e-6 else beat
    clips = sorted(vtracks[0], key=lambda c: c["start_f"])
    assert clips[0]["start_f"] == 0
    assert abs(clips[0]["end_f"] / 30.0 - first_beat) <= 1.01 / 30.0


# ---------------------------------------------------------------------------
# Generativo — plano MOCKADO (NÃO chama a API)
# ---------------------------------------------------------------------------
def test_validar_plano_clampa_e_filtra():
    plano = {"ordem": [3, 3, 999, 1, "2", -5], "arco": "x" * 500,
             "lettering": [{"apos_id": 1, "texto": "oi"},
                           {"apos_id": 999, "texto": "nao"},
                           {"apos_id": 2}],
             "ritmo_por_bloco": [0.1, 1.0, 5.0, "z", 2.0]}
    v = D.validar_plano(plano, n=5)
    assert v["ordem"] == [3, 1, 2]                 # sem dup, sem fora do range
    assert len(v["arco"]) <= 200
    assert v["lettering"] == [{"apos_id": 1, "texto": "oi"}]
    assert v["ritmo_por_bloco"] == [0.5, 1.0, 2.0, 2.0]   # clamp 0.5..2.0


def test_validar_plano_vazio_vira_ordem_natural():
    v = D.validar_plano({}, n=4)
    assert v["ordem"] == [1, 2, 3, 4]


def test_aplicar_ordem_reordena_pool():
    pool = [{"src": f"s{i}"} for i in range(4)]
    plano = {"ordem": [3, 1]}
    novo = D.aplicar_ordem(pool, plano)
    assert [t["src"] for t in novo] == ["s2", "s0", "s1", "s3"]


def test_resolver_lettering_para_tempo_do_rascunho():
    """apos_id (1-based no pool original) -> t = fim (s) do 1º clipe com aquele src,
    no formato [{"t","texto"}] que texto.py --plano aceita."""
    fps = 30.0
    pool = [{"src": "A"}, {"src": "B"}, {"src": "C"}]
    vtracks = [[
        {"src": "A", "end_f": 30}, {"src": "B", "end_f": 75},
        {"src": "A", "end_f": 120},                      # 2ª aparição de A: ignorada
    ]]
    plano = {"lettering": [{"apos_id": 1, "texto": "abre"},
                           {"apos_id": 2, "texto": "vira"},
                           {"apos_id": 3, "texto": "sem clipe"},   # C não caiu: fora
                           {"apos_id": 99, "texto": "fora do pool"}]}
    letr = D.resolver_lettering(plano, pool, vtracks, fps)
    assert letr == [{"t": 1.0, "texto": "abre"}, {"t": 2.5, "texto": "vira"}]


@mov_needed
def test_generativo_com_plano_mockado(tmp_path, monkeypatch):
    """Motor executa um plano MOCKADO (ordem invertida) sem tocar a rede."""
    args = _args(str(tmp_path), generativo=1)
    vibe = _vibe(str(tmp_path))
    ctx = D._construir_contexto(args, vibe)
    n = len(ctx["pool"])
    # a seleção do montador é por tier/score (não linear) — nenhum take específico
    # tem queda garantida; ancorar o lettering em TODOS os ids garante que pelo
    # menos um resolve. Narrativa "livre" = único caminho onde a ordem do LLM vale.
    plano = {"ordem": list(range(n, 0, -1)), "arco": "clímax invertido",
             "lettering": [{"apos_id": i, "texto": "abertura"} for i in range(1, n + 1)],
             "ritmo_por_bloco": [1.5, 0.6]}
    ctx["plano_por_opcao"] = {"A": D.validar_plano(plano, n)}
    r = D.rodar_opcao("A", {"estilo": "padrao", "seed": 2,
                            "estrategia": "livre", "rotulo": "t"}, ctx)
    assert r.get("generativo") is True
    assert r["arco"] == "clímax invertido"
    xml = open(os.path.join(str(tmp_path), "RASCUNHO_A.xml"), encoding="utf-8").read()
    ET.fromstring(xml)                              # bem-formado
    # D3: o lettering resolvido é gravado em plano_A.json no formato do texto.py --plano
    pj = os.path.join(str(tmp_path), "plano_A.json")
    assert os.path.exists(pj), "esperava plano_A.json com o lettering resolvido"
    letr = json.load(open(pj, encoding="utf-8"))
    assert letr and all(set(x) == {"t", "texto"} for x in letr)
    assert letr[0]["texto"] == "abertura"


def test_smoke_llm_flag_existe():
    import argparse
    ap = argparse.ArgumentParser()
    # a flag precisa existir no CLI pro validador usar depois
    D_main_src = open(D.__file__, encoding="utf-8").read()
    assert "--smoke-llm" in D_main_src


# ---------------------------------------------------------------------------
# Institucional (usa manifest de fala se existir)
# ---------------------------------------------------------------------------
@pytest.mark.skipif(not (os.path.exists(MANIFEST_MOV) and os.path.exists(MANIFEST_FALA)),
                    reason="manifests (movimento+fala) ausentes")
def test_institucional_fala_esqueleto(tmp_path):
    args = _args(str(tmp_path), modo="institucional")
    vibe = _vibe(str(tmp_path), fala=MANIFEST_FALA)
    ctx = D._construir_contexto(args, vibe)
    if not ctx["falapool"]:
        pytest.skip("manifest de fala sem takes ouro")
    r = D.rodar_opcao("A", {"estilo": "padrao", "seed": 1,
                            "estrategia": "cronologica", "rotulo": "c"}, ctx)
    xml = open(os.path.join(str(tmp_path), "RASCUNHO_A.xml"), encoding="utf-8").read()
    root = ET.fromstring(xml)
    vtracks = root.findall(".//video/track")
    assert len(vtracks) >= 1
    assert r["falas"] >= 1
    # a 1ª fala ouro (esqueleto) aparece na montagem
    prim = ctx["falapool"][0]
    base = prim["orig"].replace("\\", "/").rsplit("/", 1)[-1]
    assert base in xml


# ---------------------------------------------------------------------------
# Diversidade do pool (bug "travou repetindo o mesmo take") — pool SINTÉTICO,
# roda sempre (não depende de manifest real)
# ---------------------------------------------------------------------------
def _pool_sintetico(n_srcs=20, takes_por_src=3, dur_take=6.0):
    """Pool tipo decupagem real: n_srcs arquivos, k takes por arquivo, scores variados."""
    pool = []
    for s in range(n_srcs):
        for k in range(takes_por_src):
            ini = 10.0 + k * 20.0
            pool.append({
                "src": f"P{s:03d}", "in": ini, "out": ini + dur_take,
                "score": ((s * 7 + k * 3) % 10) / 10.0,
                "orig": f"F:/brutos/P{s:03d}.MOV", "grupo": f"g{s % 4}",
                "local": f"l{s % 3}", "sujeito": "cena", "peak_frac": None,
                "nome": f"P{s:03d}_t{k}",
            })
    return pool


def _cam_sem_musica(dur=48.0):
    """Camada criada só por BPM/playhead (sem música anexada) — caso do bug real."""
    return {"id": "c1", "bpm": BPM, "primeiraBatida": 0.0, "passo": 1,
            "duracaoModo": "digitada", "duracaoValor": dur, "corIdx": 0,
            "fonteAudio": "", "clipeMusicaNodeId": "", "musica": None}


def _clips_de(vtracks):
    return sorted(vtracks[0], key=lambda c: c["start_f"])


def test_diversidade_pool_grande_sem_musica():
    """Com 60 takes de 20 fontes, a montagem NÃO pode ciclar 3-5 takes: precisa
    espalhar (≥10 fontes) e nunca repetir o MESMO subclipe mais de 2×."""
    import collections
    perfil = M.carregar_perfil({})
    pool = _pool_sintetico()
    seq = {"fps": 29.97, "w": 1920, "h": 1080}
    vtracks, _, meta = D.montar_batida(
        [_cam_sem_musica()], D.ordenar_pool(pool, "tematica"),
        perfil, "padrao", 202, seq)
    clips = _clips_de(vtracks)
    assert len(clips) >= 10, f"esperava montagem cheia, veio {len(clips)} clipes"
    fontes = {c["src"] for c in clips}
    assert len(fontes) >= 10, f"só {len(fontes)} fontes distintas — travou repetindo"
    io = collections.Counter((c["src"], c["in_f"], c["out_f"]) for c in clips)
    pior = io.most_common(1)[0]
    assert pior[1] <= 2, f"subclipe idêntico repetido {pior[1]}×: {pior[0]}"


def test_cap_por_arquivo_respeitado():
    """cap_por_arquivo do styleDNA (=2) limita usos por fonte enquanto há alternativa."""
    import collections
    perfil = M.carregar_perfil({})
    cap = int(perfil.get("cap_por_arquivo") or 2)
    n_srcs = 15
    pool = _pool_sintetico(n_srcs=n_srcs, takes_por_src=2)
    seq = {"fps": 29.97, "w": 1920, "h": 1080}
    vtracks, _, _ = D.montar_batida(
        [_cam_sem_musica(dur=12.0)], D.ordenar_pool(pool, "tematica"),
        perfil, "padrao", 7, seq)
    clips = _clips_de(vtracks)
    # capacidade folgada (15 fontes × cap ≥ nº de clipes) — ninguém estoura o cap
    assert len(clips) <= n_srcs * cap, "teste mal dimensionado: sem folga pro cap"
    usos = collections.Counter(c["src"] for c in clips)
    pior = usos.most_common(1)[0]
    assert pior[1] <= cap, f"fonte {pior[0]} usada {pior[1]}× (cap {cap})"


def test_ordem_do_llm_respeitada_na_montagem():
    """A ordem do plano generativo é o eixo da montagem: os primeiros clipes seguem
    o plano (hoje o sort por score na seção 'drop' descarta a ordem — bug)."""
    perfil = M.carregar_perfil({})
    pool = _pool_sintetico(n_srcs=10, takes_por_src=1)
    n = len(pool)
    plano = D.validar_plano({"ordem": list(range(n, 0, -1))}, n)   # invertida
    pool_ord = D.aplicar_ordem(pool, plano)
    seq = {"fps": 29.97, "w": 1920, "h": 1080}
    vtracks, _, _ = D.montar_batida(
        [_cam_sem_musica()], pool_ord, perfil, "padrao", 5, seq)
    clips = _clips_de(vtracks)
    esperado = [pool_ord[i]["src"] for i in range(3)]
    veio = [c["src"] for c in clips[:3]]
    assert veio == esperado, f"início não segue o plano: {veio} != {esperado}"


def test_arco_sintetico_sem_musica():
    """Sem música/seções, o bloco ganha arco sintético (calmo→intenso→calmo):
    os slots têm ≥2 seções distintas em vez de 'drop' do início ao fim."""
    import random
    perfil = M.carregar_perfil({})
    slots, dur = D._slots_bloco(_cam_sem_musica(), perfil, random.Random(3),
                                "padrao", False, None)
    assert abs(dur - 48.0) < 1e-6
    secoes = {s["secao"] for s in slots}
    assert len(secoes) >= 2, f"sem arco: tudo caiu em {secoes}"
    assert "pre_drop" in secoes and "drop" in secoes


# ---------------------------------------------------------------------------
# Diretor v2: piso de duração, alvo cortes/min, elenco, recorte no in,
# anti-repetição por TEMPO (decisões do brainstorm 2026-07-06)
# ---------------------------------------------------------------------------
def test_piso_de_duracao():
    """Nenhum slot não-burst pode ficar abaixo de min_corte_s (0,74s do styleDNA)."""
    import random
    perfil = M.carregar_perfil({})
    piso = float(perfil.get("min_corte_s") or 0.74)
    assert piso >= 0.7, f"styleDNA min_corte_s não chegou ao perfil: {perfil.get('min_corte_s')}"
    for cam in (_cam_sem_musica(dur=48.0), _vibe("")["camadas"][0]):
        slots = M.planejar_slots(0.0, 48.0, cam, perfil, random.Random(4), "intenso")
        curtos = [s for s in slots if not s["burst"] and s["dur_s"] < piso - 1e-6]
        assert not curtos, f"{len(curtos)} slots abaixo do piso {piso}s: {[round(s['dur_s'],2) for s in curtos[:5]]}"


def test_alvo_cortes_por_min():
    """Com cortes_por_min=41 no perfil, 60s geram ~41 cortes (±25%)."""
    import random
    perfil = M.carregar_perfil({})
    perfil["cortes_por_min"] = 41.0
    cam = _cam_sem_musica(dur=60.0)
    slots = M.planejar_slots(0.0, 60.0, cam, perfil, random.Random(11), "padrao")
    n = len(slots)
    assert 31 <= n <= 51, f"{n} cortes/min — longe do alvo 41±25%"


def test_elenco_um_por_arquivo():
    """Elenco: melhor take de cada arquivo, ranqueado por score, só o necessário."""
    perfil = M.carregar_perfil({})
    pool = _pool_sintetico(n_srcs=20, takes_por_src=3)
    elenco = D.montar_elenco(pool, 30.0, perfil, alvo_cpm=40.0)
    # 30s a 40cpm = ~20 cortes ×1.25 = 25 → mas só 20 arquivos: 20 reps + reservas
    srcs = [t["src"] for t in elenco]
    n_arq = len(set(srcs))
    assert n_arq >= 18, f"elenco cobriu só {n_arq} arquivos"
    # os representantes (1º de cada arquivo) são o MELHOR take do arquivo
    import collections
    melhor = {}
    for t in pool:
        if t["src"] not in melhor or t["score"] > melhor[t["src"]]["score"]:
            melhor[t["src"]] = t
    primeiros = {}
    for t in elenco:
        primeiros.setdefault(t["src"], t)
    errados = [s for s, t in primeiros.items() if t["score"] < melhor[s]["score"] - 1e-9]
    assert not errados, f"arquivos cujo representante não é o melhor take: {errados[:5]}"


def test_elenco_enxuto_com_pool_gigante():
    """Pool de 163 takes mas vídeo de 60s: o elenco NÃO leva todo mundo —
    só ~o necessário (curadoria), deixando os fracos de fora."""
    perfil = M.carregar_perfil({})
    pool = _pool_sintetico(n_srcs=60, takes_por_src=3)   # 180 takes
    elenco = D.montar_elenco(pool, 60.0, perfil, alvo_cpm=41.0)
    assert len(elenco) < len(pool) * 0.5, f"elenco {len(elenco)} de {len(pool)} — sem curadoria"
    # e os escolhidos têm score melhor que a média dos deixados de fora
    dentro = sum(t["score"] for t in elenco) / len(elenco)
    ids_in = {id(t) for t in elenco}
    fora = [t for t in pool if id(t) not in ids_in]
    media_fora = sum(t["score"] for t in fora) / len(fora)
    assert dentro > media_fora, "elenco não priorizou score"


def test_elenco_legado_nao_duplica_arquivo():
    """O caminho legado preserva a curadoria histórica de um take por arquivo."""
    perfil = M.carregar_perfil({})
    pool = _pool_sintetico(n_srcs=5, takes_por_src=3)
    elenco = D.montar_elenco(pool, 60.0, perfil)
    srcs = [t["src"] for t in elenco]
    assert len(srcs) == len(set(srcs)), "elenco duplicou arquivo (regressão da repetição)"
    assert len(elenco) == 5, f"esperava 1 por arquivo (5), veio {len(elenco)}"


def test_elenco_criativo_reusa_arquivo_sem_repetir_intervalo():
    """Receita explícita pode usar sub-takes distintos do mesmo bruto."""
    perfil = M.carregar_perfil({})
    pool = _pool_sintetico(n_srcs=5, takes_por_src=3)
    elenco = D.montar_elenco(pool, 60.0, perfil, alvo_cpm=30.0)
    intervalos = [(t["orig"], t["in"], t["out"]) for t in elenco]
    assert len(elenco) > 5
    assert len(intervalos) == len(set(intervalos))


def test_zero_repeticao_com_material_suficiente():
    """v3 (decisão do usuário): com pool >= slots, NENHUM take repete no vídeo."""
    import collections
    perfil = M.carregar_perfil({})
    pool = _pool_sintetico(n_srcs=40, takes_por_src=1, dur_take=8.0)  # 40 takes distintos
    seq = {"fps": 29.97, "w": 1920, "h": 1080}
    vtracks, _, meta = D.montar_batida(
        [_cam_sem_musica(dur=30.0)], D.ordenar_pool(pool, "arco"),
        perfil, "padrao", 13, seq)
    clips = _clips_de(vtracks)
    io = collections.Counter((c["src"], c["in_f"], c["out_f"]) for c in clips)
    assert io.most_common(1)[0][1] == 1, "repetiu take havendo material distinto"
    assert meta.get("repetiu", 0) == 0


def test_escassez_alonga_e_avisa():
    """Material escassíssimo (3 takes, timeline longa): usa os 3 distintos primeiro,
    alonga o que dá e só então repete — sinalizando meta['repetiu']>0."""
    perfil = M.carregar_perfil({})
    perfil["cortes_por_min"] = 15.0
    pool = _pool_sintetico(n_srcs=3, takes_por_src=1, dur_take=8.0)
    seq = {"fps": 29.97, "w": 1920, "h": 1080}
    vtracks, _, meta = D.montar_batida(
        [_cam_sem_musica(dur=30.0)], D.ordenar_pool(pool, "arco"),
        perfil, "padrao", 13, seq)
    clips = _clips_de(vtracks)
    srcs = [c["src"] for c in clips]
    assert len(set(srcs)) == 3, "não usou os 3 takes distintos antes de repetir"
    assert meta.get("repetiu", 0) > 0, "escassez real deveria sinalizar repetição"


def test_nao_adjacencia_por_tema_sujeito():
    """2 cortes seguidos nunca com o MESMO tema+sujeito quando há alternativa."""
    perfil = M.carregar_perfil({})
    # 12 takes: pares (tema,sujeito) repetidos, mas alternáveis
    pool = []
    temas = ["pessoas", "comida_bebida", "palco_apresentacao"]
    for i in range(12):
        pool.append({"src": f"P{i:03d}", "in": 0.0, "out": 8.0, "score": 1.0,
                     "orig": f"F:/P{i:03d}.MOV", "grupo": "g", "local": "l",
                     "sujeito": f"assunto{i % 3}", "tema": temas[i % 3],
                     "peak_frac": None, "tier": 0, "nome": f"P{i:03d}"})
    seq = {"fps": 29.97, "w": 1920, "h": 1080}
    vtracks, _, _ = D.montar_batida(
        [_cam_sem_musica(dur=30.0)], list(pool), perfil, "padrao", 5, seq)
    clips = _clips_de(vtracks)
    porsrc = {t["src"]: t for t in pool}
    viol = 0
    for a, b in zip(clips, clips[1:]):
        ta, tb = porsrc[a["src"]], porsrc[b["src"]]
        if (ta["tema"], ta["sujeito"]) == (tb["tema"], tb["sujeito"]):
            viol += 1
    assert viol == 0, f"{viol} pares seguidos com mesmo tema+sujeito"


def test_agrupar_cenas_funde_vizinhos_e_pega_o_melhor():
    """Arquivos de nº vizinho + mesmo tema/sujeito = 1 cena; representante = maior
    score. Parecido DISTANTE fica em cena separada (não é descartado)."""
    def tk(src, tema, suj, score):
        return {"src": src, "tema": tema, "sujeito": suj, "score": score,
                "in": 0.0, "out": 8.0}
    takes = [
        tk("P1053930", "pessoas", "mulher em vestido", 1.0),
        tk("P1053931", "pessoas", "mulher em vestido vermelho", 2.75),  # melhor da cena
        tk("P1053932", "pessoas", "mulher em vestido", 1.9),
        tk("P1053970", "pessoas", "mulher em vestido", 1.5),   # DISTANTE: outra cena
        tk("P1053940", "comida_bebida", "drinks", 0.8),        # tema difere: sozinho
    ]
    cenas = D.agrupar_cenas(takes, gap_cena=2)
    # a cena dos 3 vizinhos existe e seu representante é o de maior score
    trio = [c for c in cenas if any(t["src"] == "P1053931" for t in c)][0]
    assert len(trio) == 3 and trio[0]["src"] == "P1053931"
    # o distante e o de tema diferente ficaram em cenas próprias
    assert any(len(c) == 1 and c[0]["src"] == "P1053970" for c in cenas)
    assert any(len(c) == 1 and c[0]["src"] == "P1053940" for c in cenas)


def test_janelas_fala_expoe_e_cobre_emendas():
    """A pessoa aparece ~30-40% (resto coberto), cada emenda fica coberta e as
    bordas do B-roll caem na grade (offset/meia)."""
    beat = M.beat_dur(120)          # 0.5s
    meia = beat / 2.0
    f_ini, f_fim = 0.0, 30.0
    emendas = [10.0, 20.0]          # 2 jump cuts internos
    cobrir = D.janelas_fala(f_ini, f_fim, emendas, beat, alvo_expor=0.35,
                            offset=0.0, meia=meia)
    total = f_fim - f_ini
    coberto = D._tempo_coberto(cobrir, f_ini, f_fim)
    exposto = (total - coberto) / total
    assert 0.28 <= exposto <= 0.45, f"exposição {exposto:.2f} fora de 30-40%"
    # cada emenda está dentro de algum intervalo coberto (jump cut escondido)
    for e in emendas:
        assert any(a - 1e-6 <= e <= b + 1e-6 for a, b in cobrir), f"emenda {e} descoberta"
    # bordas na grade (múltiplos de meia a partir de offset=0)
    for a, b in cobrir:
        assert abs((a / meia) - round(a / meia)) < 1e-6, f"início {a} fora da grade"
        assert abs((b / meia) - round(b / meia)) < 1e-6, f"fim {b} fora da grade"
    # a abertura (estabelece quem fala) NUNCA é coberta
    assert D._tempo_coberto(cobrir, f_ini, f_ini + 1.0) < 1e-6


def test_validar_plano_expor_segmentos():
    """v3 institucional: o plano pode trazer expor_segmentos (ids por fala) — o
    validador sanitiza pra {idx_fala: [ids]}."""
    plano = {"ordem": [1, 2], "expor_segmentos": [
        {"fala": 0, "ids": [0, 2, "x"]}, {"fala": "y", "ids": [1]},
        {"fala": 1, "ids": [0]}]}
    v = D.validar_plano(plano, n=3)
    assert v["expor_segmentos"] == {0: [0, 2], 1: [0]}


def test_recorte_comeca_no_in():
    """Perfil default: o recorte parte do IN do take (a decupagem já escolheu o
    momento); com peak_frac, centra no pico."""
    perfil = M.carregar_perfil({})
    take = {"src": "X", "in": 10.0, "out": 16.0, "score": 1.0, "peak_frac": None}
    cin, cout = M._corte_centrado(take, 2.0, perfil)
    assert abs(cin - 10.0) < 1e-6, f"recorte não começou no in: {cin}"
    assert abs(cout - 12.0) < 1e-6
    take_pico = dict(take, peak_frac=0.5)           # pico no meio: 13.0
    cin2, cout2 = M._corte_centrado(take_pico, 2.0, perfil)
    assert abs((cin2 + cout2) / 2.0 - 13.0) < 1e-6, "não centrou no pico"


# ---------------------------------------------------------------------------
# Montar direto na edição: clips em coords da TIMELINE (âncora da camada)
# ---------------------------------------------------------------------------
def test_clips_para_timeline_ancora_na_camada():
    """Bloco cola na âncora: offset_timeline da música ou a 1ª batida digitada."""
    fps = 30.0
    vtracks = [[
        {"orig": "F:/a.MOV", "in_f": 60, "out_f": 90, "start_f": 0, "end_f": 30, "src": "a"},
        {"orig": "F:/b.MOV", "in_f": 0, "out_f": 45, "start_f": 30, "end_f": 75, "src": "b"},
    ]]
    cam = {"id": "c1", "primeiraBatida": 12.0, "musica": None}
    meta = {"blocos": [{"camada": "c1", "inicio_s": 0.0}]}
    clips = D.clips_para_timeline(vtracks, [cam], meta, fps)
    # frame-lock: segundos e metadados inteiros apontam para o MESMO frame.
    assert clips[0]["start"] == pytest.approx(12.0)            # âncora = 1ª batida
    assert clips[1]["start"] == pytest.approx(13.0)
    assert [c["_start_f"] for c in clips] == [360, 390]
    assert [c["_dur_f"] for c in clips] == [30, 45]
    # com música na timeline: âncora = offset_timeline
    cam2 = {"id": "c1", "primeiraBatida": 12.0,
            "musica": {"offset_timeline": 40.0, "dur_s": 60.0}}
    clips2 = D.clips_para_timeline(vtracks, [cam2], meta, fps)
    assert clips2[0]["start"] == pytest.approx(40.0)
    assert clips2[0]["_start_f"] == 1200


def test_gate_cobertura_recusa_assinatura_que_para_em_setenta_por_cento():
    cam = {"id": "assinatura", "primeiraBatida": 0.0,
           "duracaoModo": "digitada", "duracaoValor": 100.0}
    clips = [{"start": 0.0, "end": 70.0, "track": 0, "audio": "nenhum"}]
    with pytest.raises(D.CoberturaIncompleta) as exc:
        D.validar_cobertura_total(clips, [cam], 30.0)
    msg = str(exc.value)
    assert "assinatura" in msg
    assert "1:10" in msg and "1:40" in msg
    assert "30" in msg


def test_gate_cobertura_aceita_no_maximo_um_frame_de_tolerancia():
    fps = 30.0
    cam = {"id": "ideia", "primeiraBatida": 0.0,
           "duracaoModo": "digitada", "duracaoValor": 20.0}
    clips = [
        {"start": 0.0, "end": 10.0, "track": 0},
        {"start": 10.0 + 1.0 / fps, "end": 20.0, "track": 0},
    ]
    prova = D.validar_cobertura_total(clips, [cam], fps)
    assert prova["ok"] is True
    assert prova["faltas"] == []
    clips[1]["start"] = 10.0 + 2.0 / fps
    with pytest.raises(D.CoberturaIncompleta):
        D.validar_cobertura_total(clips, [cam], fps)


def test_cobertura_completa_cauda_com_take_ouro_ainda_nao_usado():
    fps = 30.0
    cam = {"id": "ideia", "primeiraBatida": 0.0,
           "duracaoModo": "digitada", "duracaoValor": 20.0}
    clips = [{"orig": "F:/ja-usado.mov", "in": 0.0, "out": 10.0,
              "start": 0.0, "end": 10.0, "dur_timeline_s": 10.0,
              "_start_f": 0, "_dur_f": 300, "track": 0, "audio": "nenhum"}]
    pool = [{"orig": "F:/reserva-ouro.mov", "src": "reserva", "in": 2.0,
             "out": 14.0, "peak_frac": 0.5}]
    completo = D.completar_cobertura_segura(
        clips, [cam], pool, M.carregar_perfil({}), fps)
    assert completo["adicionados"] == 1
    assert completo["clips"][-1]["orig"] == "F:/reserva-ouro.mov"
    assert completo["clips"][-1]["out"] <= 14.0
    assert D.validar_cobertura_total(completo["clips"], [cam], fps)["ok"] is True


def test_cobertura_completa_a_cabeca_esticando_o_proprio_primeiro_clipe():
    """Lacuna ANTES do primeiro clipe (achado ao vivo na Rodada 4: o motor
    criativo começa no 1º beat da grade, não na âncora 0.0 — sobra um buraco
    de ~0,16s no início que NUNCA tinha 'anterior' pra esticar pra frente).

    completar_cobertura_segura já sabia esticar o clipe ANTERIOR pra frente
    (test_cobertura_completa_cauda_...) usando o handle do próprio take —
    faltava o espelho: sem clipe antes, estica o PRÓXIMO clipe pra TRÁS,
    usando o handle que o take dele já tem, sem precisar de um take novo do
    pool nem repetir nada."""
    fps = 30.0
    cam = {"id": "ideia", "primeiraBatida": 0.0,
           "duracaoModo": "digitada", "duracaoValor": 20.0}
    # 1º clipe só começa em 1,0s (não em 0,0s) — buraco de cabeça de 1s. O take
    # por trás dele vai de 0,0 a 14,0 mas só está usando de 3,0 a 13,0: tem 3s
    # de folga ANTES do in atual, mais que suficiente pra cobrir o buraco.
    clips = [{"orig": "F:/primeiro.mov", "in": 3.0, "out": 13.0,
              "start": 1.0, "end": 11.0, "dur_timeline_s": 10.0,
              "_start_f": 30, "_dur_f": 300, "track": 0, "audio": "nenhum"},
             {"orig": "F:/segundo.mov", "in": 0.0, "out": 9.0,
              "start": 11.0, "end": 20.0, "dur_timeline_s": 9.0,
              "_start_f": 330, "_dur_f": 270, "track": 0, "audio": "nenhum"}]
    pool = [{"orig": "F:/primeiro.mov", "src": "primeiro", "in": 0.0, "out": 14.0, "peak_frac": 0.5},
            {"orig": "F:/segundo.mov", "src": "segundo", "in": 0.0, "out": 9.0, "peak_frac": 0.5}]
    completo = D.completar_cobertura_segura(
        clips, [cam], pool, M.carregar_perfil({}), fps)
    assert completo["clips"][0]["orig"] == "F:/primeiro.mov", \
        "cobre esticando o MESMO take do 1º clipe, não inserindo um novo"
    assert completo["clips"][0]["start"] == pytest.approx(0.0, abs=1e-6)
    assert completo["clips"][0]["in"] == pytest.approx(2.0, abs=1e-6)
    assert D.validar_cobertura_total(completo["clips"], [cam], fps)["ok"] is True


def test_regiao_armada_bate_com_a_1a_batida_nao_com_offset_timeline():
    """Achado ao vivo (Rodada 4): 'Montar por região' arma [primeiraBatida,
    fim] — regioes() do painel (fluxo.js) usa a 1ª batida como início da
    região, não o offset_timeline. main() comparava contra _anchor_tl
    (que prioriza offset_timeline): como a música quase nunca tem a 1ª
    batida bem em cima do offset_timeline, TODA região armada pelo botão
    oficial do painel ("Diretor só em <grade>") recusava com "a grade
    escolhida começa fora da região armada", sempre, mesmo sem nenhuma
    deriva real da grade."""
    cam = {"id": "c1", "primeiraBatida": 0.163, "musica": {"offset_timeline": 0.0}}
    regiao_como_o_botao_arma = (0.163, 25.163)   # regioes(): inicio = primeiraBatida
    assert D._regiao_bate_com_camada(regiao_como_o_botao_arma, cam) is True
    # _anchor_tl da MESMA camada é 0.0 (offset_timeline) — prova que o gate
    # antigo (comparando contra _anchor_tl) recusaria isso aqui:
    assert not (regiao_como_o_botao_arma[0] - 1e-6 <= D._anchor_tl(cam))


def test_regiao_armada_recusa_quando_a_grade_realmente_moveu():
    cam = {"id": "c1", "primeiraBatida": 40.0, "musica": {"offset_timeline": 0.0}}
    regiao_velha = (0.163, 25.163)
    assert D._regiao_bate_com_camada(regiao_velha, cam) is False


def test_gate_cobertura_recusa_antes_de_gravar_artefato(tmp_path, monkeypatch):
    cam = {"id": "ideia-20s", "primeiraBatida": 0.0,
           "duracaoModo": "digitada", "duracaoValor": 60.0}
    ctx = {"modo": "batida", "camadas": [cam], "perfil": M.carregar_perfil({}),
           "seq": {"fps": 30.0, "w": 1920, "h": 1080}, "pool": [],
           "falapool": [], "resolucoes": {}, "pasta": str(tmp_path),
           "generativo": False, "so_fills": False}

    def plano_curto(*_args, **_kwargs):
        clip = {"orig": "F:/curto.mov", "in_f": 0, "out_f": 600,
                "start_f": 0, "end_f": 600, "src": "curto"}
        return [[clip]], [], {"blocos": [{"camada": "ideia-20s", "inicio_s": 0.0}]}

    monkeypatch.setattr(D, "montar_batida", plano_curto)
    with pytest.raises(D.CoberturaIncompleta):
        D.rodar_opcao("A", {"estilo": "padrao", "seed": 1,
                             "estrategia": "arco", "rotulo": "t"}, ctx)
    assert list(tmp_path.iterdir()) == []


def test_cobertura_incompleta_no_cli_vira_recusa_leiga_sem_traceback_cru(tmp_path, monkeypatch):
    """Achado ao vivo (R4B, tarefa 2): as 4 receitas do motor criativo com
    pool pequeno reprovam por CoberturaIncompleta, mas main() não capturava
    essa exceção — ela subia crua até o painel como um traceback Python
    inteiro (arquivo, linha, "^^^^^^") na barra de status, em vez de uma
    recusa leiga e orientativa. _rodar_opcoes_ou_recusa_leigo é o ponto
    único que o main() usa pra rodar as opções; tem que converter
    CoberturaIncompleta em SystemExit (o único jeito de sair limpo, sem
    traceback, no contrato desta CLI) mantendo o número leigo já calculado
    e orientando a próxima ação."""
    cam = {"id": "ideia-20s", "primeiraBatida": 0.0,
           "duracaoModo": "digitada", "duracaoValor": 60.0}
    ctx = {"modo": "batida", "camadas": [cam], "perfil": M.carregar_perfil({}),
           "seq": {"fps": 30.0, "w": 1920, "h": 1080}, "pool": [],
           "falapool": [], "resolucoes": {}, "pasta": str(tmp_path),
           "generativo": False, "so_fills": False}

    def plano_curto(*_args, **_kwargs):
        clip = {"orig": "F:/curto.mov", "in_f": 0, "out_f": 600,
                "start_f": 0, "end_f": 600, "src": "curto"}
        return [[clip]], [], {"blocos": [{"camada": "ideia-20s", "inicio_s": 0.0}]}

    monkeypatch.setattr(D, "montar_batida", plano_curto)
    cfgs = {"A": {"estilo": "padrao", "seed": 1, "estrategia": "arco", "rotulo": "t"}}
    with pytest.raises(SystemExit) as exc:
        D._rodar_opcoes_ou_recusa_leigo(["A"], cfgs, ctx)
    msg = str(exc.value)
    assert msg.startswith("ERRO")
    assert "decupe mais material" in msg.lower()
    assert "reduza a duração" in msg.lower() or "reduza a duracao" in msg.lower()
    # o numero leigo (onde falta, quanto falta) do CoberturaIncompleta original
    # continua na mensagem -- so ganha a orientacao, nao perde o diagnostico.
    assert "Plano incompleto" in msg
    assert list(tmp_path.iterdir()) == []


def test_rodar_opcao_grava_clips_json(tmp_path):
    """rodar_opcao entrega RASCUNHO_<L>_clips.json junto do XML."""
    perfil = M.carregar_perfil({})
    pool = _pool_sintetico(n_srcs=12, takes_por_src=1)
    ctx = {"modo": "batida", "camadas": [_cam_sem_musica(dur=20.0)], "perfil": perfil,
           "seq": {"fps": 29.97, "w": 1920, "h": 1080}, "pool": pool, "falapool": [],
           "resolucoes": {}, "pasta": str(tmp_path), "generativo": False, "so_fills": False}
    D.rodar_opcao("A", {"estilo": "padrao", "seed": 1, "estrategia": "tematica",
                        "rotulo": "t"}, ctx)
    pj = os.path.join(str(tmp_path), "RASCUNHO_A_clips.json")
    assert os.path.exists(pj), "faltou o RASCUNHO_A_clips.json"
    dados = json.load(open(pj, encoding="utf-8"))
    assert dados["clips"], "clips vazios"
    c0 = dados["clips"][0]
    assert set(c0) == {"orig", "in", "out", "start", "end", "dur_timeline_s",
                       "_start_f", "_dur_f", "track", "audio"}
    assert c0["_dur_f"] > 0
    assert c0["start"] >= 0


def test_efeitos_default_off_grava_schema_v2_vazio_sem_mudar_clips(tmp_path):
    perfil = M.carregar_perfil({})
    pool = _pool_sintetico(n_srcs=12, takes_por_src=1)
    ctx = {"modo": "batida", "camadas": [_cam_sem_musica(dur=20.0)],
           "perfil": perfil, "seq": {"fps": 30.0, "w": 1920, "h": 1080},
           "pool": pool, "falapool": [], "resolucoes": {},
           "pasta": str(tmp_path), "generativo": False, "so_fills": False}
    D.rodar_opcao("A", {"estilo": "padrao", "seed": 1,
                           "estrategia": "tematica", "rotulo": "t"}, ctx)
    clips = json.load(open(os.path.join(str(tmp_path), "RASCUNHO_A_clips.json"),
                           encoding="utf-8"))
    efeitos = json.load(open(os.path.join(str(tmp_path), "RASCUNHO_A_efeitos.json"),
                             encoding="utf-8"))
    assert clips["clips"]
    assert set(clips["clips"][0]) == {
        "orig", "in", "out", "start", "end", "dur_timeline_s",
        "_start_f", "_dur_f", "track", "audio",
    }
    assert efeitos["schema_version"] == 2
    assert efeitos["meta"]["efeitos_on"] is False
    assert efeitos["eventos"] == []
    assert efeitos["efeitos"] == []


def test_planejar_efeitos_endereca_clips_reais_e_respeita_caps():
    fps = 30.0
    clips = [{"orig": "F:/c%02d.MOV" % i, "in": 0.0, "out": 1.0,
              "start": float(i * 2), "track": 0, "audio": "nenhum"}
             for i in range(24)]
    cam = {"id": "c1", "primeiraBatida": 0.0,
           "musica": {"offset_timeline": 0.0,
                       "drops": [20.0, {"t": 34.0}], "drop_s": 20.0}}
    plano = D.planejar_efeitos(
        clips, [cam], fps, "A", 101, "intenso", True,
        ["flash", "bounce", "glitch", "flicker", "nao_existe"])
    assert plano == D.planejar_efeitos(
        clips, [cam], fps, "A", 101, "intenso", True,
        ["flash", "bounce", "glitch", "flicker", "nao_existe"])
    assert plano["efeitos"]
    assert len(plano["efeitos"]) <= 6
    por_familia = {}
    starts = []
    for fx in plano["efeitos"]:
        assert fx["ativo"] is True
        assert fx["evento_id"].startswith("evt_A_v1_")
        assert fx["alvo"]["track"] == 0
        assert any(abs(fx["alvo"]["start"] - c["start"]) < 1e-6 for c in clips)
        for drop in (20.0, 34.0):
            assert not (fx["alvo"]["start"] - 0.75 <= drop <=
                        fx["alvo"]["end"] + 0.75)
        por_familia[fx["familia"]] = por_familia.get(fx["familia"], 0) + 1
        starts.append(fx["alvo"]["start"])
    assert por_familia.get("flash", 0) <= 2
    assert por_familia.get("bounce", 0) <= 2
    assert por_familia.get("glitch", 0) <= 1
    assert por_familia.get("flicker", 0) <= 1
    assert all(b - a >= 4.0 for a, b in zip(starts, starts[1:]))


def test_clarao_usa_miolo_do_trecho_ouro_e_nao_a_borda_de_entrada():
    fps = 30.0
    clips = [
        {"orig": f"F:/ouro-{i}.MOV", "in": 100.0, "out": 102.0,
         "start": float(i * 3), "track": 0, "audio": "nenhum"}
        for i in range(6)
    ]
    plano = D.planejar_efeitos(
        clips, [], fps, "A", 0, "padrao", True, ["flash"])
    assert plano["efeitos"]
    for efeito in plano["efeitos"]:
        assert efeito["familia"] == "flash"
        params = efeito["params"]
        alvo = efeito["alvo"]
        assert params["at"] == pytest.approx((alvo["start"] + alvo["end"]) / 2)
        assert params["source_at"] == pytest.approx(101.0)
        assert params["source_window_in"] > 100.0
        assert params["source_window_out"] < 102.0
        assert params["source_window_out"] - params["source_window_in"] == pytest.approx(
            efeito["dur_s"]
        )


# ---------------------------------------------------------------------------
# Institucional v2: preenche até a música, B-roll na grade, fala segmentada
# (respiros cortados), frame-lock e áudio rotulado (decisões 2026-07-06)
# ---------------------------------------------------------------------------
def _falapool_sint():
    return [{"src": "F001", "in": 0.7, "out": 16.9, "score": 0.0,
             "orig": "F:/brutos/F001.MOV", "grupo": 1,
             "texto": "Boa noite, eu sou a formanda", "nome": "F001_fala"}]


def _cam_musica(dur=59.0, bpm=123.0, prim=0.441):
    return {"id": "c1", "bpm": bpm, "primeiraBatida": prim, "passo": 1,
            "duracaoModo": "proxima", "duracaoValor": 0, "corIdx": 0,
            "fonteAudio": "F:/trilha.wav", "clipeMusicaNodeId": "",
            "musica": {"dur_s": dur, "drop_s": 8.0, "offset_timeline": 0.0,
                       "secoes": {"pre_drop": [0, 8.0], "drop": [8.0, 50.0],
                                  "fade": [50.0, dur]}, "fills": []}}


def test_institucional_preenche_ate_musica():
    """Depois do fecho da fala, batida pura até a duração da música."""
    perfil = M.carregar_perfil({}, modo="institucional")
    pool = _pool_sintetico(n_srcs=30, takes_por_src=2)
    seq = {"fps": 23.976, "w": 3840, "h": 2160}
    vtracks, _, meta = D.montar_institucional(
        [_cam_musica()], D.ordenar_pool(pool, "tematica"), _falapool_sint(),
        perfil, "padrao", 7, seq)
    assert meta["dur_s"] >= 59.0 - 2.0, \
        f"institucional parou em {meta['dur_s']}s (música tem 59s)"


def test_institucional_broll_na_batida():
    """Os cortes do B-roll (V2 e corpo) caem na grade de meia-batida ANCORADA
    no drop (mesma grade do modo batida), ±1 frame. O 1º clipe de cada janela
    vai da borda da janela até a grade (intro), então só os seguintes contam."""
    perfil = M.carregar_perfil({}, modo="institucional")
    pool = _pool_sintetico(n_srcs=30, takes_por_src=2)
    fps = 23.976
    seq = {"fps": fps, "w": 3840, "h": 2160}
    cam = _cam_musica()
    vtracks, _, _ = D.montar_institucional(
        [cam], D.ordenar_pool(pool, "tematica"), _falapool_sint(),
        perfil, "padrao", 7, seq)
    beat = M.beat_dur(cam["bpm"])
    meia = beat / 2.0
    drop = cam["musica"]["drop_s"]
    offset = drop - beat * (drop // beat)         # fase da grade (ancorada no drop)
    tol = 1.01 / fps
    na_grade, fora = 0, []
    for track in vtracks[1:]:                     # V2+ = B-roll na batida
        for c in track:
            st = c["start_f"] / fps - offset
            resto = abs(st - round(st / meia) * meia)
            if min(resto, meia - resto) > tol:
                fora.append(round(c["start_f"] / fps, 3))
            else:
                na_grade += 1
    total = na_grade + len(fora)
    assert total > 5, "montagem sem B-roll suficiente pra medir"
    # tolera as intros de janela (1 por janela); o grosso tem que estar na grade
    assert na_grade / total >= 0.75, \
        f"só {na_grade}/{total} cortes na grade; fora: {fora[:6]}"


def test_segmentar_fala_corta_pausas():
    """Pausa interna > 0,7s divide o take; segmentos emendam CONTÍGUOS."""
    take = {"src": "F001", "in": 0.7, "out": 16.9, "orig": "F:/f.MOV",
            "texto": "x", "nome": "f"}
    vad = {"fala": [[0.8, 6.0], [7.2, 16.2]],
           "vaos": [{"start": 6.0, "end": 7.2, "dur": 1.2, "classe": "respiro"}]}
    segs = D.segmentar_fala(take, vad, pausa_min=0.7)
    assert len(segs) == 2, f"esperava 2 segmentos, veio {len(segs)}"
    assert segs[0]["out"] <= 6.0 + 0.3       # corta perto do fim da fala 1
    assert segs[1]["in"] >= 7.2 - 0.3        # retoma perto do início da fala 2
    # pausa curta NÃO corta
    vad2 = {"fala": [[0.8, 16.2]], "vaos": [{"start": 5.0, "end": 5.4, "dur": 0.4,
                                             "classe": "respiro"}]}
    assert len(D.segmentar_fala(take, vad2, pausa_min=0.7)) == 1


def test_clips_para_timeline_emite_frames_exatos_e_contiguos():
    """Âncora fracionária vira boundary inteiro; ticks do host não abrem buraco."""
    fps = 23.976
    vtracks = [[
        {"orig": "F:/a.MOV", "in_f": 17, "out_f": 405, "start_f": 0, "end_f": 388, "src": "a"},
        {"orig": "F:/b.MOV", "in_f": 0, "out_f": 46, "start_f": 388, "end_f": 434, "src": "b"},
    ]]
    cam = {"id": "c1", "primeiraBatida": 0.441, "musica": None}
    meta = {"blocos": [{"camada": "c1", "inicio_s": 0.0}]}
    clips = D.clips_para_timeline(vtracks, [cam], meta, fps)
    anc_f = round(0.441 * fps)
    for c in clips:
        # Segundos são a representação legível; _start_f/_dur_f são o plantio.
        for campo in ("in", "out", "start"):
            v = c[campo] * fps
            assert v == pytest.approx(round(v), abs=1e-8), \
                f"{campo}={c[campo]} não aponta para frame inteiro (v={v})"
    assert [c["_start_f"] for c in clips] == [anc_f, anc_f + 388]
    assert clips[0]["_start_f"] + clips[0]["_dur_f"] == clips[1]["_start_f"]
    # A janela de fonte mantém overshoot +2 frames; a duração editorial não.
    d0_plan = 388 - 0                                  # end_f - start_f do 1º clip
    assert clips[0]["_dur_f"] == d0_plan
    d0_out = round((clips[0]["out"] - clips[0]["in"]) * fps)
    assert d0_out == d0_plan + 2, f"overshoot esperado +2fr, veio {d0_out - d0_plan}"


def test_formato_prioriza_fps_real_da_timeline_sobre_setup_antigo():
    """Regressao viva de 02/08: o setup dizia 29,97, mas a EDIÇÃO A real era
    23,976. O quadro 9 virou 0,375s no host em vez de 0,300s e o Diretor abortou.
    O formato do plano precisa aceitar a cadência medida na timeline como verdade."""
    seq = D._seq_formato(
        {"sequencia": {"fps": 29.97, "w": 5888, "h": 3312}},
        [{"fps": 29.97, "w": 3840, "h": 2160}],
        fps_timeline=23.976023976024,
    )
    assert seq["fps"] == pytest.approx(23.976023976024)
    assert seq["w"] == 5888 and seq["h"] == 3312


def test_clips_json_leva_audio_e_falas():
    """clips.json rotula audio ('fala' na V1 do institucional, 'nenhum' no resto)
    e o resumo leva falas_texto."""
    perfil = M.carregar_perfil({}, modo="institucional")
    pool = _pool_sintetico(n_srcs=10, takes_por_src=1)
    ctx = {"modo": "institucional", "camadas": [_cam_musica(dur=30.0)],
           "perfil": perfil, "seq": {"fps": 23.976, "w": 1920, "h": 1080},
           "pool": pool, "falapool": _falapool_sint(), "resolucoes": {},
           "pasta": None, "generativo": False, "so_fills": False}
    import tempfile
    with tempfile.TemporaryDirectory() as td:
        ctx["pasta"] = td
        resumo = D.rodar_opcao("A", {"estilo": "padrao", "seed": 1,
                                     "estrategia": "cronologica", "rotulo": "c"}, ctx)
        dados = json.load(open(os.path.join(td, "RASCUNHO_A_clips.json"),
                               encoding="utf-8"))
    audios = {c.get("audio") for c in dados["clips"]}
    assert "fala" in audios and "nenhum" in audios, f"audio labels: {audios}"
    assert resumo.get("falas_texto"), "faltou falas_texto no resumo"
    assert "Boa noite" in resumo["falas_texto"][0]


# ---------------------------------------------------------------------------
# Grade de MARKERS (pedido do editor, 2026-08-01)
#
# O editor marca na timeline do Premiere onde quer cada corte; o Diretor só
# preenche os vãos. Aqui se prova que o ONDE cortar vem literal dos markers e
# que a grade por BPM não mudou nada.
# ---------------------------------------------------------------------------
def _cam_markers(cortes, primeira=None):
    """Camada de procedência 'markers': sem BPM, com a lista literal de tempos."""
    cortes = list(cortes)
    ini = cortes[0] if primeira is None else primeira
    return {"id": "cm", "bpm": None, "primeiraBatida": ini, "passo": 1,
            "tipoGrade": "markers", "cutTimes": cortes,
            "duracaoModo": "digitada", "duracaoValor": cortes[-1] - cortes[0],
            "corIdx": 0, "fonteAudio": "", "clipeMusicaNodeId": "", "musica": None}


def test_cortes_da_camada_aceita_as_duas_chaves():
    """A camada chega crua do painel (cutTimes) e do brain (cut_times)."""
    assert M.cortes_da_camada({"cutTimes": [2.0, 0.5, 1.0]}) == [0.5, 1.0, 2.0]
    assert M.cortes_da_camada({"cut_times": ["0.5", 1, 2]}) == [0.5, 1.0, 2.0]
    # repetidos (dois markers no mesmo frame) e negativos não abrem vão
    assert M.cortes_da_camada({"cut_times": [1.0, 1.0, -3, 2.0]}) == [1.0, 2.0]
    assert M.cortes_da_camada({}) == []
    assert M.cortes_da_camada({"cut_times": "1,2"}) == []


def test_slots_de_cut_times_respeitam_os_vaos():
    """Slot i = [t_i, t_{i+1}) literal: nada de BPM, nada de arco, nada de cpm."""
    cortes = [3.0, 4.2, 7.0, 7.9, 12.5]
    slots, fundidos = M.planejar_slots_cortes(cortes, _cam_markers(cortes))
    assert fundidos == 0
    assert len(slots) == len(cortes) - 1
    # coords de BLOCO: o 1º marker é a origem
    assert [round(s["t"], 6) for s in slots] == [0.0, 1.2, 4.0, 4.9]
    assert [round(s["dur_s"], 6) for s in slots] == [1.2, 2.8, 0.9, 4.6]
    assert all(s["beats"] == 1.0 and s["burst"] is False for s in slots)
    assert all(s["secao"] == "drop" for s in slots)   # sem música = seção neutra
    # cobertura exata de [1º corte, último corte)
    assert abs(sum(s["dur_s"] for s in slots) - (cortes[-1] - cortes[0])) < 1e-9


def test_slots_de_cut_times_fundem_vao_curto():
    """Vão < 0,15s não é corte, é piscada: funde com o vizinho e vira AVISO."""
    cortes = [0.0, 2.0, 2.05, 4.0]        # o vão de 0,05s some
    slots, fundidos = M.planejar_slots_cortes(cortes)
    assert fundidos == 1
    assert [round(s["dur_s"], 6) for s in slots] == [2.0, 2.0]
    assert abs(sum(s["dur_s"] for s in slots) - 4.0) < 1e-9
    # caco NO FIM: não existe "próximo" pra engolir, então soma no slot anterior
    slots_fim, fundidos_fim = M.planejar_slots_cortes([0.0, 2.0, 4.0, 4.05])
    assert fundidos_fim == 1
    assert [round(s["dur_s"], 6) for s in slots_fim] == [2.0, 2.05]
    # markers todos grudados: sobra 1 slot só, nunca uma lista vazia
    slots_um, fundidos_um = M.planejar_slots_cortes([1.0, 1.05, 1.1])
    assert fundidos_um == 2 and len(slots_um) == 1
    assert abs(slots_um[0]["dur_s"] - 0.1) < 1e-9
    # menos de 2 markers não é grade nenhuma
    assert M.planejar_slots_cortes([1.0]) == ([], 0)


def test_slots_bloco_usa_os_markers_e_nao_o_bpm():
    """_slots_bloco troca de motor quando a camada tem cut_times — e o bloco vai
    do 1º ao último marker, nem um frame além."""
    import random
    perfil = M.carregar_perfil({})
    cortes = [5.0, 6.0, 9.5, 11.0, 20.0]
    slots, dur = D._slots_bloco(_cam_markers(cortes), perfil, random.Random(1),
                                "padrao", False, None)
    assert abs(dur - 15.0) < 1e-9
    assert [round(s["t"], 6) for s in slots] == [0.0, 1.0, 4.5, 6.0]
    assert [round(s["dur_s"], 6) for s in slots] == [1.0, 3.5, 1.5, 9.0]
    # nenhum slot "intro" extra e nenhum piso/cpm mexeu nas durações
    assert len(slots) == len(cortes) - 1


def test_montagem_com_markers_corta_nos_markers():
    """Ponta a ponta: os clipes do rascunho caem EXATAMENTE nos markers dele."""
    perfil = M.carregar_perfil({})
    pool = _pool_sintetico(n_srcs=12, takes_por_src=1)
    fps = 30.0
    seq = {"fps": fps, "w": 1920, "h": 1080}
    cortes = [0.0, 1.5, 4.0, 6.25, 10.0]
    vtracks, _, meta = D.montar_batida([_cam_markers(cortes)],
                                       D.ordenar_pool(pool, "tematica"),
                                       perfil, "padrao", 42, seq)
    clips = _clips_de(vtracks)
    assert len(clips) == len(cortes) - 1
    esperado = [int(round((c - cortes[0]) * fps)) for c in cortes[:-1]]
    assert [c["start_f"] for c in clips] == esperado
    assert clips[-1]["end_f"] == int(round((cortes[-1] - cortes[0]) * fps))
    assert abs(meta["dur_s"] - 10.0) < 0.05


def test_sem_cut_times_o_caminho_antigo_fica_intacto():
    """Regressão: camada normal (BPM) não passa nem perto do motor de markers."""
    import random
    perfil = M.carregar_perfil({})
    cam = _cam_sem_musica(dur=48.0)
    assert M.cortes_da_camada(cam) == []
    slots, dur = D._slots_bloco(cam, perfil, random.Random(3), "padrao", False, None)
    assert abs(dur - 48.0) < 1e-6
    # o arco sintético (só do caminho por BPM) continua lá
    assert len({s["secao"] for s in slots}) >= 2
    # 1 marker sozinho não liga o modo markers
    cam_um = dict(cam, cutTimes=[3.0])
    slots_um, dur_um = D._slots_bloco(cam_um, perfil, random.Random(3), "padrao",
                                      False, None)
    assert abs(dur_um - 48.0) < 1e-6
    assert [round(s["dur_s"], 6) for s in slots_um] == [round(s["dur_s"], 6) for s in slots]


def test_markers_sem_musica_nenhuma_montam_sem_estourar():
    """Caso REAL do editor (2026-08-01): a trilha da edição tem duas músicas
    cortadas na mão, então a camada não tem música, nem BPM, nem análise
    (seções/drop/fase). Os slots continuam saindo dos markers e a montagem
    inteira roda — sem trilha inserida (o áudio da edição é que fica)."""
    import random
    perfil = M.carregar_perfil({})
    cortes = [12.0, 13.25, 15.0, 18.5, 24.0]
    cam = {"id": "cm", "primeiraBatida": 12.0, "tipoGrade": "markers",
           "cutTimes": cortes, "duracaoModo": "digitada", "duracaoValor": 12.0}
    assert "musica" not in cam and "bpm" not in cam and "fonteAudio" not in cam

    slots, dur = D._slots_bloco(cam, perfil, random.Random(9), "padrao", False, None)
    assert abs(dur - 12.0) < 1e-9
    assert [round(s["dur_s"], 6) for s in slots] == [1.25, 1.75, 3.5, 5.5]
    assert all(s["secao"] == "drop" for s in slots)   # default neutro, sem análise

    fps = 30.0
    pool = _pool_sintetico(n_srcs=8, takes_por_src=1)
    vtracks, atracks, meta = D.montar_batida([cam], D.ordenar_pool(pool, "tematica"),
                                             perfil, "padrao", 3,
                                             {"fps": fps, "w": 1920, "h": 1080})
    assert atracks == [], "sem fonteAudio a montagem não pode inventar trilha"
    assert meta["musica"] is False
    clips = _clips_de(vtracks)
    assert len(clips) == len(cortes) - 1

    # e na TIMELINE os cortes caem exatamente nos markers dele (âncora = 1º marker)
    tl = D.clips_para_timeline(vtracks, [cam], meta, fps)
    assert [c["_start_f"] for c in tl] == [int(round(c * fps)) for c in cortes[:-1]]
