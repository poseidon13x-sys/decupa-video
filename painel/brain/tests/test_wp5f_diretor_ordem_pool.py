# -*- coding: utf-8 -*-
"""WP5f — Diretor: três ordens, seleção na esteira comum e pool como lista fechada.

Spec: docs/superpowers/specs/2026-08-26-wp5f-diretor-ordem-e-pool-design.md (F1–F7).
Tudo aqui roda sem ffprobe e sem disco de mídia: os originais são caminhos
inexistentes (o resolver de orientação pula o que não existe) e os takes já
trazem `timestamp_gravacao` (o carimbo de hora não sobrescreve o que existe).
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys

import pytest

from brain.diretor_criativo import esquema
from brain.diretor_criativo import partitura
from brain.diretor_criativo.gramatica import Take
from brain.editar import diretor as D
from brain.editar import diretor_criativo_adapter as adapter


# ----------------------------------------------------------------- fixtures
def _receita():
    fonte = "sintetico wp5f"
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


def _take(idx, pilha, ts):
    src = f"P{idx:03d}"
    return {
        "src": src, "in": 1.0, "out": 7.0, "score": 0.5 + (idx % 5) / 10.0,
        "pilha": pilha, "timestamp_gravacao": float(ts), "ts_origem": "rtc",
        "tema": "pessoas", "framing": "medio", "mov": {"mag_media": 0.8},
        "motion_type": "pan", "direcao": "direita", "mov_intensidade": "media",
        "ocupacao": "media", "pos_sujeito": [0.4, 0.5], "fps_origem": 30,
        "peak_frac": 0.5, "gente": 1, "cena_uid": f"cena-{idx}",
    }


def _manifest(tmp_path, ouro=6, variacao=3, duvida=2, lixo=1, nome="man.json"):
    takes, originais, proxies, resolucoes = [], {}, {}, {}
    idx = 0
    for pilha, n in (("ouro", ouro), ("variacao", variacao), ("duvida", duvida)):
        for _ in range(n):
            t = _take(idx, pilha, 1000.0 + idx * 30.0)
            originais[t["src"]] = f"F:/brutos/{t['src']}.MOV"
            proxies[t["src"]] = f"F:/brutos/Proxies/{t['src']}_Proxy.mov"
            resolucoes[originais[t["src"]]] = [1920, 1080]
            takes.append(t)
            idx += 1
    descartados = []
    for _ in range(lixo):
        t = _take(idx, "lixo", 1000.0 + idx * 30.0)
        del t["pilha"]
        originais[t["src"]] = f"F:/brutos/{t['src']}.MOV"
        resolucoes[originais[t["src"]]] = [1920, 1080]
        descartados.append(t)
        idx += 1
    man = {"originais_dir": "F:/brutos", "originais": originais, "proxies": proxies,
           "resolucoes": resolucoes, "sequencia": {"fps": 30, "w": 1920, "h": 1080},
           "takes": takes, "lixo": descartados}
    p = os.path.join(str(tmp_path), nome)
    with open(p, "w", encoding="utf-8") as f:
        json.dump(man, f)
    return p, man


def _vibe(mpath, cortes):
    return {
        "versao": 1, "projeto": "C:/proj/x.prproj",
        "camadas": [{
            "id": "mk", "tipoGrade": "markers", "cutTimes": list(cortes), "bpm": None,
            "primeiraBatida": cortes[0], "passo": 1,
            "duracaoModo": "digitada", "duracaoValor": cortes[-1] - cortes[0],
        }],
        "decupagens": {"movimento": mpath},
        "styleDNA": {"ajustes": {"intensidade": 0}}, "config": {"horizonteMin": 30},
    }


def _args(tmp_path, **kw):
    ns = argparse.Namespace(
        vibe="", pasta=str(tmp_path), modo="batida", fonte="memoria", timeline=None,
        multibpm="regiao", camadas="mk", opcoes=1, estilo="padrao", narrativa="arco",
        cpm=0, corte="", generativo=0, motor_criativo=0, receita_criativa="",
        ousadia_criativa=0.5, efeitos=0, efeitos_permitidos="", roteiro_fala="",
        fala_existente="", receita_texto="", smoke_llm=False, cronologico=False,
        fps_timeline=30, acervo=None, blocos="", ancora="", regiao="",
        excluir_usados="",
        # wp5f
        ordem=None, pilhas="", refs="", completar_com="", resumir=0, repetir=0)
    for k, v in kw.items():
        setattr(ns, k, v)
    return ns


def _receita_no_disco(tmp_path):
    p = os.path.join(str(tmp_path), "receita.json")
    with open(p, "w", encoding="utf-8") as f:
        json.dump(_receita(), f)
    return p


def _timeline(tmp_path, man, srcs, sem_par=()):
    """Clipes selecionados na timeline, na ORDEM dada (start crescente)."""
    video = []
    t0 = 0.0
    for src in srcs:
        video.append({"path": man["originais"][src], "inPoint": 2.0, "start": t0,
                      "end": t0 + 2.0, "selecionado": True, "track": 0,
                      "nome": src + ".MOV"})
        t0 += 2.0
    for nome in sem_par:
        video.append({"path": f"F:/outros/{nome}", "inPoint": 0.0, "start": t0,
                      "end": t0 + 2.0, "selecionado": True, "track": 0, "nome": nome})
        t0 += 2.0
    tl = {"seq": {"fps": 30, "sequenceID": "seq-1", "w": 1920, "h": 1080},
          "video": video, "audio": []}
    p = os.path.join(str(tmp_path), "timeline.json")
    with open(p, "w", encoding="utf-8") as f:
        json.dump(tl, f)
    return p


CORTES_3 = [10.0, 11.5, 13.0, 14.5]          # 3 vãos de 1,5 s
CORTES_4 = [10.0, 11.5, 13.0, 14.5, 16.0]    # 4 vãos


def _cfg():
    return {"estilo": "padrao", "seed": 101, "narrativa": "arco",
            "estrategia": "arco", "rotulo": "t"}


def _clips_json(tmp_path):
    with open(os.path.join(str(tmp_path), "RASCUNHO_A_clips.json"), encoding="utf-8") as f:
        return json.load(f)


# ----------------------------------------------------------------- CLI
def test_help_expoe_as_flags_novas():
    proc = subprocess.run(
        [sys.executable, D.__file__, "--help"], capture_output=True,
        text=True, encoding="utf-8", errors="replace", check=True)
    for flag in ("--ordem", "--pilhas", "--refs", "--completar-com", "--resumir",
                 "--repetir", "--cronologico"):
        assert flag in proc.stdout, flag


# ----------------------------------------------------------------- F3 pilhas
def test_pilhas_ouro_so_devolve_ouro_e_o_padrao_continua_o_trio(tmp_path):
    mpath, man = _manifest(tmp_path)
    ctx = D._construir_contexto(_args(tmp_path, pilhas="ouro"), _vibe(mpath, CORTES_3))
    assert ctx["pool"] and all(t["pilha"] == "ouro" for t in ctx["pool"])
    assert len(ctx["pool"]) == 6
    assert ctx["fonte_fechada"]["pilhas"] == ["ouro"]
    padrao = D._construir_contexto(_args(tmp_path), _vibe(mpath, CORTES_3))
    assert {t["pilha"] for t in padrao["pool"]} == {"ouro", "variacao", "duvida"}


def test_pilhas_aceita_varias_e_descartado_le_a_lista_lixo(tmp_path):
    mpath, man = _manifest(tmp_path, lixo=2)
    ctx = D._construir_contexto(_args(tmp_path, pilhas="duvida,descartado"),
                                _vibe(mpath, CORTES_3))
    pilhas = sorted({t["pilha"] for t in ctx["pool"]})
    assert pilhas == ["descartado", "duvida"]
    assert sum(1 for t in ctx["pool"] if t["pilha"] == "descartado") == 2


def test_pilhas_invalida_recusa_em_leigo(tmp_path):
    mpath, _ = _manifest(tmp_path)
    with pytest.raises(SystemExit) as erro:
        D._construir_contexto(_args(tmp_path, pilhas="ouro,platina"), _vibe(mpath, CORTES_3))
    assert "platina" in str(erro.value)


def test_alias_lixo_eh_recusado_com_opcoes_em_linguagem_do_editor(tmp_path):
    mpath, _ = _manifest(tmp_path)
    with pytest.raises(SystemExit) as erro:
        D._construir_contexto(_args(tmp_path, pilhas="lixo"), _vibe(mpath, CORTES_3))
    mensagem = str(erro.value)
    assert "Descartados" in mensagem
    assert "ouro, variacao, duvida, descartado" not in mensagem


# ----------------------------------------------------------------- F3 refs
def test_refs_respeita_a_foto_na_ordem_e_anuncia_o_que_nao_achou(tmp_path):
    mpath, man = _manifest(tmp_path)
    foto = [{"src": "P004", "in": 1.0}, {"src": "P007", "in": 1.0},
            {"src": "P001", "in": 1.0}, {"src": "P999", "in": 1.0}]
    rp = os.path.join(str(tmp_path), "refs.json")
    with open(rp, "w", encoding="utf-8") as f:
        json.dump(foto, f)
    ctx = D._construir_contexto(_args(tmp_path, refs=rp), _vibe(mpath, CORTES_3))
    # a foto fecha o CONJUNTO; a ordem é da curadoria («a IA decide») — só a
    # seleção da timeline tem «a minha» ordem. A posição na foto fica registrada.
    assert sorted(t["src"] for t in ctx["pool"]) == ["P001", "P004", "P007"]
    assert {t["src"]: t["_ordem_editor"] for t in ctx["pool"]} == {
        "P004": 0, "P007": 1, "P001": 2}
    assert ctx["fonte_fechada"]["tipo"] == "refs"
    assert ctx["fonte_fechada"]["fora"] == ["P999"]
    # a foto atravessa as pilhas: P007 é variação e entrou porque estava na foto
    assert {t["pilha"] for t in ctx["pool"]} == {"ouro", "variacao"}


# ----------------------------------------------------------------- F2 seleção
def test_selecao_casa_os_clipes_com_os_takes_da_decupagem(tmp_path, capsys):
    mpath, man = _manifest(tmp_path)
    tl = _timeline(tmp_path, man, ["P005", "P002", "P000"], sem_par=["ESTRANHO.MP4"])
    ctx = D._construir_contexto(_args(tmp_path, fonte="selecao", timeline=tl, ordem="minha"),
                                _vibe(mpath, CORTES_3))
    pool = ctx["pool"]
    assert [t["src"] for t in pool] == ["P005", "P002", "P000"], "a ordem é a da timeline"
    assert all(t.get("tema") == "pessoas" for t in pool), "é o take da decupagem, com as tags"
    assert all(t.get("timestamp_gravacao") for t in pool)
    assert [t["_ordem_editor"] for t in pool] == [0, 1, 2]
    assert ctx["fonte_fechada"]["tipo"] == "selecao"
    assert ctx["fonte_fechada"]["fora"] == ["ESTRANHO.MP4"]
    assert ctx["ordem"] == "minha" and ctx["ordem_fixa"] is True
    saida = capsys.readouterr().out
    assert "AVISO" in saida and "ESTRANHO.MP4" in saida


def test_selecao_pelo_proxy_tambem_casa(tmp_path):
    mpath, man = _manifest(tmp_path)
    tl = _timeline(tmp_path, man, ["P003"])
    with open(tl, encoding="utf-8") as f:
        dump = json.load(f)
    dump["video"][0]["path"] = man["proxies"]["P003"]
    with open(tl, "w", encoding="utf-8") as f:
        json.dump(dump, f)
    ctx = D._construir_contexto(_args(tmp_path, fonte="selecao", timeline=tl),
                                _vibe(mpath, CORTES_3))
    assert [t["src"] for t in ctx["pool"]] == ["P003"]
    assert ctx["pool"][0]["orig"] == man["originais"]["P003"], "o XML aponta pro ORIGINAL"


def test_selecao_sem_nenhum_par_usa_os_clipes_como_estao_e_avisa(tmp_path, capsys):
    mpath, man = _manifest(tmp_path)
    tl = _timeline(tmp_path, man, [], sem_par=["A.MP4", "B.MP4"])
    ctx = D._construir_contexto(_args(tmp_path, fonte="selecao", timeline=tl),
                                _vibe(mpath, CORTES_3))
    assert [t["src"] for t in ctx["pool"]] == ["A", "B"]
    assert ctx["fonte_fechada"]["sem_decupagem"] is True
    assert "AVISO" in capsys.readouterr().out


def test_selecao_passa_pela_curadoria_e_pela_receita_por_texto(tmp_path, monkeypatch):
    mpath, man = _manifest(tmp_path, ouro=6)
    tl = _timeline(tmp_path, man, ["P000", "P001", "P002", "P003", "P004", "P005"])
    chamadas = []
    real = D.montar_elenco

    def espiao(pool, *a, **kw):
        chamadas.append(len(pool))
        return real(pool, *a, **kw)
    monkeypatch.setattr(D, "montar_elenco", espiao)
    D._construir_contexto(_args(tmp_path, fonte="selecao", timeline=tl, ordem="ia"),
                          _vibe(mpath, CORTES_3))
    assert chamadas == [6], "a seleção entra na MESMA curadoria do modo memória"
    # receita por texto (assuntos) também vale sobre a seleção: 'somente' filtra
    receita_txt = os.path.join(str(tmp_path), "receita_texto.json")
    with open(receita_txt, "w", encoding="utf-8") as f:
        json.dump({"assuntos": [{"id": "x", "uso": "priorizar"}]}, f)
    ctx = D._construir_contexto(_args(tmp_path, fonte="selecao", timeline=tl, ordem="ia",
                                      receita_texto=receita_txt), _vibe(mpath, CORTES_3))
    assert ctx["pool"], "receita por texto não derruba a seleção"


def test_ordem_minha_nao_passa_pela_curadoria_ate_o_editor_pedir_resumir(tmp_path, monkeypatch):
    mpath, man = _manifest(tmp_path, ouro=6)
    tl = _timeline(tmp_path, man, ["P005", "P004", "P003", "P002", "P001", "P000"])
    chamadas = []
    monkeypatch.setattr(D, "montar_elenco", lambda pool, *a, **kw: chamadas.append(1) or list(pool))
    ctx = D._construir_contexto(_args(tmp_path, fonte="selecao", timeline=tl, ordem="minha"),
                                _vibe(mpath, CORTES_3))
    assert chamadas == [] and len(ctx["pool"]) == 6
    assert [t["src"] for t in ctx["pool"]] == ["P005", "P004", "P003", "P002", "P001", "P000"]
    # «resumir para caber nos cortes»: 3 vãos -> exatamente 3 takes, na MINHA ordem
    ctx2 = D._construir_contexto(_args(tmp_path, fonte="selecao", timeline=tl, ordem="minha",
                                       resumir=1), _vibe(mpath, CORTES_3))
    assert len(ctx2["pool"]) == 3
    ordem = [t["_ordem_editor"] for t in ctx2["pool"]]
    assert ordem == sorted(ordem), "resumir escolhe QUAIS; a ordem continua a minha"
    assert ctx2["fonte_fechada"]["resumido"] is True


def test_blocos_e_ancoras_com_selecao_nao_recusam_mais(tmp_path):
    mpath, man = _manifest(tmp_path)
    tl = _timeline(tmp_path, man, ["P000", "P001"])
    ap = os.path.join(str(tmp_path), "ancoras.json")
    with open(ap, "w", encoding="utf-8") as f:
        json.dump([{"orig": man["originais"]["P000"], "in": 1.0, "drop": 0}], f)
    ctx = D._construir_contexto(_args(tmp_path, fonte="selecao", timeline=tl, ancora=ap),
                                _vibe(mpath, CORTES_3))
    assert ctx["ancoras_editor"], "âncoras atravessam com a seleção"


# ----------------------------------------------------------------- F1 ordem
def test_cronologico_e_sinonimo_de_ordem_cronologica(tmp_path):
    mpath, _ = _manifest(tmp_path)
    ctx = D._construir_contexto(_args(tmp_path, cronologico=True), _vibe(mpath, CORTES_3))
    assert ctx["ordem"] == "cronologica" and ctx["cronologico"] is True
    ctx2 = D._construir_contexto(_args(tmp_path, ordem="cronologica"), _vibe(mpath, CORTES_3))
    assert ctx2["cronologico"] is True and ctx2["ordem_fixa"] is False
    ctx3 = D._construir_contexto(_args(tmp_path), _vibe(mpath, CORTES_3))
    assert ctx3["ordem"] == "ia" and ctx3["cronologico"] is False


def test_ordem_minha_fora_da_selecao_avisa_e_monta_com_a_ia(tmp_path, capsys):
    mpath, _ = _manifest(tmp_path)
    ctx = D._construir_contexto(_args(tmp_path, ordem="minha"), _vibe(mpath, CORTES_3))
    assert ctx["ordem"] == "ia" and ctx["ordem_fixa"] is False
    assert "AVISO" in capsys.readouterr().out


def _rodar_criativo(tmp_path, mpath, cortes, **kw):
    rp = _receita_no_disco(tmp_path)
    args = _args(tmp_path, motor_criativo=1, receita_criativa=rp, **kw)
    ctx = D._construir_contexto(args, _vibe(mpath, cortes))
    resumo = D.rodar_opcao("A", _cfg(), ctx)
    return ctx, resumo, _clips_json(tmp_path)


def _ordem_dos_clips(clips):
    return [os.path.basename(c["orig"]).split(".")[0] for c in sorted(clips, key=lambda c: c["start"])]


def test_ordem_minha_mantem_a_ordem_da_timeline_nos_vaos(tmp_path):
    mpath, man = _manifest(tmp_path)
    # timeline em ordem INVERTIDA à de gravação (P005 foi gravado por último)
    tl = _timeline(tmp_path, man, ["P005", "P003", "P001"])
    ctx, resumo, clips = _rodar_criativo(tmp_path, mpath, CORTES_3, fonte="selecao",
                                         timeline=tl, ordem="minha")
    assert resumo["motor"] == "diretor_criativo"
    assert _ordem_dos_clips(clips["clips"]) == ["P005", "P003", "P001"]
    assert resumo["balanco"]["ordem"] == "minha"
    assert resumo["balanco"]["vaos_total"] == 3 and resumo["balanco"]["vaos_vazios"] == []


def test_ordem_cronologica_ordena_pela_hora_do_original(tmp_path):
    mpath, man = _manifest(tmp_path)
    tl = _timeline(tmp_path, man, ["P005", "P003", "P001"])
    ctx, resumo, clips = _rodar_criativo(tmp_path, mpath, CORTES_3, fonte="selecao",
                                         timeline=tl, ordem="cronologica")
    assert _ordem_dos_clips(clips["clips"]) == ["P001", "P003", "P005"]
    assert resumo["cronologico"]["ativo"] is True and resumo["cronologico"]["degradado"] is False
    assert resumo["balanco"]["ordem"] == "cronologica"


def test_ordem_ia_passa_pela_receita_sobre_a_selecao(tmp_path):
    mpath, man = _manifest(tmp_path)
    tl = _timeline(tmp_path, man, ["P005", "P003", "P001"])
    ctx, resumo, clips = _rodar_criativo(tmp_path, mpath, CORTES_3, fonte="selecao",
                                         timeline=tl, ordem="ia")
    assert resumo["motor"] == "diretor_criativo" and resumo["fallback"] is False
    assert len(clips["clips"]) == 3
    assert resumo["balanco"]["ordem"] == "ia" and resumo["balanco"]["fonte"]["tipo"] == "selecao"
    assert "cronologico" not in resumo


# ----------------------------------------------------------------- F4/F5/F6 vãos
def test_vaos_vazios_sao_listados_em_vez_de_recusa(tmp_path, capsys):
    mpath, man = _manifest(tmp_path, ouro=6, variacao=3, duvida=2)
    ctx, resumo, clips = _rodar_criativo(tmp_path, mpath, CORTES_4, pilhas="duvida")
    assert len(clips["clips"]) == 2, "entrega o que dá"
    b = resumo["balanco"]
    assert b["vaos_total"] == 4 and b["vaos_vazios"] == [3, 4]
    assert b["repetidos"] == 0
    assert b["pilhas_usadas"] == {"duvida": 2}
    assert clips["balanco"]["vaos_vazios"] == [3, 4], "o painel lê do JSON dos clipes"
    assert all(c.get("pilha") == "duvida" for c in clips["clips"])
    assert "vão" in b["vaos_vazios_texto"]
    assert "AVISO" in capsys.readouterr().out


def test_completar_com_outras_pilhas_fecha_os_vaos(tmp_path):
    mpath, man = _manifest(tmp_path, ouro=6, variacao=3, duvida=2)
    ctx, resumo, clips = _rodar_criativo(tmp_path, mpath, CORTES_4, pilhas="duvida",
                                         completar_com="variacao")
    b = resumo["balanco"]
    assert b["vaos_vazios"] == []
    assert set(b["pilhas_usadas"]) <= {"duvida", "variacao"}
    assert b["pilhas_usadas"].get("duvida", 0) >= 1, "a lista fechada continua no elenco"
    assert b["pilhas_usadas"].get("variacao", 0) >= 1, "a reserva fechou os vãos"
    assert b["completar_com"] == ["variacao"]
    # a reserva entra ATRÁS da lista fechada (tier maior que qualquer pilha base)
    reservas = [t for t in ctx["pool"] if t["pilha"] == "variacao"]
    assert reservas and all(t["tier"] >= 10 for t in reservas)


def test_repetir_so_com_consentimento(tmp_path):
    mpath, man = _manifest(tmp_path, ouro=6, variacao=3, duvida=2)
    ctx, resumo, clips = _rodar_criativo(tmp_path, mpath, CORTES_4, pilhas="duvida", repetir=1)
    assert resumo["balanco"]["vaos_vazios"] == []
    assert resumo["balanco"]["repetidos"] > 0
    assert len(clips["clips"]) == 4


def test_balanco_conta_sobra_e_fora(tmp_path):
    mpath, man = _manifest(tmp_path)
    tl = _timeline(tmp_path, man, ["P005", "P004", "P003", "P002", "P001"], sem_par=["X.MP4"])
    ctx, resumo, clips = _rodar_criativo(tmp_path, mpath, CORTES_3, fonte="selecao",
                                         timeline=tl, ordem="minha")
    b = resumo["balanco"]
    assert b["elenco"] == 5 and b["usados"] == 3 and b["sobra"] == 2
    assert b["fora"] == ["X.MP4"]
    assert _ordem_dos_clips(clips["clips"]) == ["P005", "P004", "P003"]


# ----------------------------------------------------------------- motor puro
def _takes_puros(n):
    return [Take(id=f"t{i}", dur_s=6.0, fps_origem=30, mag_media=0.8, peak_frac=0.5,
                 nota_juiz=0.5, janela_in_s=1.0, src=f"F:/T{i}.MOV",
                 timestamp_gravacao=1000.0 - i * 10) for i in range(n)]


def test_partitura_ordem_fixa_serve_na_ordem_dada_e_sem_repetir_deixa_vao_vazio():
    takes = _takes_puros(2)
    musica = {"bpm": 120, "dur_s": 6.0, "fps": 30, "seq_w": 1920, "seq_h": 1080}
    p = partitura.gerar_partitura_cortes_fixos(
        _receita(), musica, takes, [0.0, 1.5, 3.0, 4.5, 6.0], seed=0,
        ordem_fixa=True, permitir_repeticao=False)
    ids = [e["take_id"] for e in p["eventos"]]
    assert ids == ["t0", "t1"], "a ordem é a dada (t0 gravado DEPOIS de t1, e mesmo assim primeiro)"
    assert p["meta"]["vaos_vazios"] == [2, 3]
    assert p["meta"]["cronologico_ordem"]["ordenado_por"] == "editor"


def test_adapter_devolve_os_vaos_vazios_no_meta_sem_recusar():
    cortes = [0.0, 0.5, 30.0, 30.5]      # vão 2 de 29,5 s: nenhum take cobre
    pool = [{"src": f"P{i}", "orig": f"F:/P{i}.MOV", "in": 1.0, "out": 5.0,
             "score": 0.5, "peak_frac": 0.5, "mag_media": 0.8, "fps_origem": 60}
            for i in range(4)]
    ctx = {"modo": "batida", "seq": {"fps": 30, "w": 1920, "h": 1080},
           "camadas": [{"id": "c3", "tipoGrade": "markers", "cutTimes": cortes, "bpm": None,
                        "primeiraBatida": 0.0, "passo": 1, "duracaoModo": "digitada",
                        "duracaoValor": 30.5}],
           "pool": pool, "resolucoes": {f"F:/P{i}.MOV": [1920, 1080] for i in range(4)}}
    entrega = adapter.executar(ctx, _receita(), seed=0)
    assert len(entrega["clips"]) == 2
    assert entrega["meta"]["vaos_vazios"]["indices"] == [2]
    assert "vão 2" in entrega["meta"]["vaos_vazios"]["texto"]


def test_cobertura_de_markers_mede_do_primeiro_ao_ultimo_marker():
    """Aceite vivo 26/08: a camada de markers guardava `musica.offset_timeline = 0`
    (herança do WP1) e o validador de cobertura media a região a partir do zero
    — «faltam 0,71 s entre 0:00 e 0:00,71» com o 1º marker em 0,709 s."""
    cortes = [0.709, 1.793, 2.67, 3.67]
    cam = {"id": "c3", "tipoGrade": "markers", "cutTimes": cortes, "bpm": None,
           "primeiraBatida": cortes[0], "passo": 1, "duracaoModo": "digitada",
           "duracaoValor": cortes[-1] - cortes[0],
           "musica": {"dur_s": 19.18, "offset_timeline": 0.0, "sourceIn": 0.0}}
    clips = [{"start": a, "end": b, "track": 0} for a, b in zip(cortes, cortes[1:])]
    faltas, alvo, _ = D._faltas_de_cobertura(clips, [cam], 23.976)
    assert faltas == []
    assert alvo == pytest.approx(cortes[-1] - cortes[0])
    # e um buraco DENTRO da grade continua sendo acusado
    faltas2, _, _ = D._faltas_de_cobertura(clips[:1] + clips[2:], [cam], 23.976)
    assert len(faltas2) == 1 and faltas2[0]["inicio"] == pytest.approx(1.793)
