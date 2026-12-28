# -*- coding: utf-8 -*-
"""Fio do modo cronológico no CLI de montagem: a flag --cronologico leva o toggle do
motor NOVO (partitura.gerar_partitura) até o Criativo, SEM acender o fallback legado
(ajustes_legado_ativos); sem a flag, tudo idêntico. O motor cronológico em si é provado
por brain/diretor_criativo/tests/test_cronologico.py (oráculo)."""
from __future__ import annotations

import json
import os
import subprocess
import sys

from brain.diretor_criativo import esquema
from brain.editar import diretor as D


def _receita():
    """Receita criativa sintética válida (mesmo molde do teste de integração)."""
    fonte = "sintetico cronologico cli"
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


def _escrever_manifest(tmp_path, n=12, com_ts=True):
    takes = []
    for i in range(n):
        t = {
            "src": f"P{i:03d}", "in": 0.0, "out": 6.0, "score": (i % 10) / 10.0,
            "pilha": "ouro", "mov": {"mag_media": 0.8}, "motion_type": "pan",
            "direcao": "direita", "mov_intensidade": "media", "framing": "medio",
            "tema": "pessoas", "ocupacao": "media", "pos_sujeito": [0.4, 0.5],
            "fps_origem": 60, "peak_frac": 0.5, "gente": 1,
            "cena_uid": f"cena-cronologica-{i}",
        }
        if com_ts:
            t["timestamp_gravacao"] = float(i * 10)
            t["ts_origem"] = "rtc"
        takes.append(t)
    man = {"originais_dir": "F:/", "resolucoes": {}, "sequencia": None, "takes": takes}
    p = os.path.join(str(tmp_path), "man.json")
    with open(p, "w", encoding="utf-8") as f:
        json.dump(man, f)
    return p


def _escrever_receita(tmp_path):
    p = os.path.join(str(tmp_path), "receita.json")
    with open(p, "w", encoding="utf-8") as f:
        json.dump(_receita(), f)
    return p


def _vibe(mpath, fonte_audio="F:/m.wav"):
    return {
        "versao": 1, "projeto": "C:/proj/x.prproj",
        "camadas": [{
            "id": "c1", "bpm": 120, "primeiraBatida": 0.5, "passo": 1,
            "duracaoModo": "musica", "duracaoValor": 0, "corIdx": 0,
            "fonteAudio": fonte_audio, "clipeMusicaNodeId": "",
            # R2-08: esta fixture prova apenas o fio cronológico. Mantém a peça
            # dentro da cobertura única disponível; escassez/repetição têm suíte própria.
            "musica": {"dur_s": 4.5, "drop_s": 2.0,
                       "secoes": {"pre_drop": [0, 2.0], "drop": [2.0, 3.8],
                                  "fade": [3.8, 4.5]}, "fills": []},
        }],
        "decupagens": {"movimento": mpath},
        "styleDNA": {"ajustes": {"intensidade": 0}}, "config": {"horizonteMin": 30},
    }


def _args(tmp_path, mpath, **kw):
    import argparse
    ns = argparse.Namespace(
        vibe="", pasta=str(tmp_path), modo="batida", fonte="memoria", timeline=None,
        multibpm="musica:c1", opcoes=1, estilo="padrao", narrativa="arco", cpm=0,
        corte="", generativo=0, motor_criativo=0, receita_criativa="",
        ousadia_criativa=0.5, efeitos=0, efeitos_permitidos="", roteiro_fala="",
        smoke_llm=False, cronologico=False)
    for k, v in kw.items():
        setattr(ns, k, v)
    return ns


# --------------------------- flag no CLI ---------------------------
def test_cli_expoe_flag_cronologico_no_help():
    proc = subprocess.run(
        [sys.executable, D.__file__, "--help"], capture_output=True,
        text=True, encoding="utf-8", errors="replace", check=True)
    assert "--cronologico" in proc.stdout


# --------------------------- ctx liga sem acender legado ---------------------------
def test_construir_contexto_liga_cronologico_sem_acender_legado(tmp_path):
    mpath = _escrever_manifest(tmp_path)
    args = _args(tmp_path, mpath, cronologico=True)
    ctx = D._construir_contexto(args, _vibe(mpath))
    assert ctx["cronologico"] is True
    assert ctx["ajustes_legado_ativos"] is False        # cronológico NÃO é config legada


def test_construir_contexto_default_cronologico_off(tmp_path):
    mpath = _escrever_manifest(tmp_path)
    args = _args(tmp_path, mpath)                        # sem a flag
    ctx = D._construir_contexto(args, _vibe(mpath))
    assert ctx["cronologico"] is False
    assert ctx["ajustes_legado_ativos"] is False


def test_narrativa_legada_ainda_acende_ajustes(tmp_path):
    """Regressão: a lógica de ajustes_legado_ativos continua reagindo à narrativa."""
    mpath = _escrever_manifest(tmp_path)
    args = _args(tmp_path, mpath, narrativa="livre", cronologico=True)
    ctx = D._construir_contexto(args, _vibe(mpath))
    assert ctx["ajustes_legado_ativos"] is True          # narrativa != arco liga o legado


# --------------------------- fio CLI -> executar ---------------------------
def test_rodar_opcao_criativo_repassa_cronologico(tmp_path, monkeypatch):
    """O fio CLI->executar: _rodar_opcao_criativo passa cronologico=ctx['cronologico']."""
    mpath = _escrever_manifest(tmp_path)
    rpath = _escrever_receita(tmp_path)
    args = _args(tmp_path, mpath, motor_criativo=1, receita_criativa=rpath,
                 cronologico=True)
    ctx = D._construir_contexto(args, _vibe(mpath))

    caps = {}
    real = D.DC.executar

    def spy(contexto, rec, **kw):
        caps["cronologico"] = kw.get("cronologico")
        return real(contexto, rec, **kw)

    monkeypatch.setattr(D.DC, "executar", spy)
    D.rodar_opcao("A", {"estilo": "padrao", "seed": 101, "narrativa": "arco",
                        "estrategia": "arco", "rotulo": "t"}, ctx)
    assert caps["cronologico"] is True


def test_fio_ponta_a_ponta_avisa_quando_sem_timestamp(tmp_path):
    """Com --cronologico e material SEM hora de gravação, o pipeline Criativo sai
    (nunca falha) e o aviso de degradação surface no RESUMO e na partitura."""
    mpath = _escrever_manifest(tmp_path, com_ts=False)   # nenhum take tem timestamp
    rpath = _escrever_receita(tmp_path)
    args = _args(tmp_path, mpath, motor_criativo=1, receita_criativa=rpath,
                 cronologico=True)
    ctx = D._construir_contexto(args, _vibe(mpath))
    resumo = D.rodar_opcao("A", {"estilo": "padrao", "seed": 101, "narrativa": "arco",
                                 "estrategia": "arco", "rotulo": "t"}, ctx)
    assert resumo["motor"] == "diretor_criativo" and resumo["fallback"] is False
    assert resumo["cronologico"]["degradado"] is True and resumo["cronologico"]["aviso"]
    part = json.load(open(os.path.join(str(tmp_path), "RASCUNHO_A_partitura.json"),
                          encoding="utf-8"))
    assert part["meta"]["cronologico"] is True


# --------------------------- regressão: sem a flag, idêntico ---------------------------
def test_sem_flag_saida_do_criativo_e_identica(tmp_path):
    """Regressão dura: com motor criativo ligado e cronologico OFF, o RASCUNHO_A e o
    resumo saem IGUAIS a rodar sem tocar em cronológico (default None -> OFF)."""
    mpath = _escrever_manifest(tmp_path)
    rpath = _escrever_receita(tmp_path)

    def _rodar(pasta):
        os.makedirs(pasta, exist_ok=True)
        args = _args(tmp_path, mpath, motor_criativo=1, receita_criativa=rpath)
        ctx = D._construir_contexto(args, _vibe(mpath))
        ctx["pasta"] = pasta
        r = D.rodar_opcao("A", {"estilo": "padrao", "seed": 101, "narrativa": "arco",
                                "estrategia": "arco", "rotulo": "t"}, ctx)
        xml = open(os.path.join(pasta, "RASCUNHO_A.xml"), encoding="utf-8").read()
        return r, xml

    r1, xml1 = _rodar(os.path.join(str(tmp_path), "a"))
    r2, xml2 = _rodar(os.path.join(str(tmp_path), "b"))
    assert xml1 == xml2                      # determinístico e sem efeito colateral
    assert "cronologico" not in r1           # OFF não adiciona a chave no resumo
    assert r1 == r2
