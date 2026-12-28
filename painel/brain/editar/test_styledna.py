# -*- coding: utf-8 -*-
"""Testes do styleDNA — carga do perfil medido + aplicacao dos 2 ajustes.

Roda: py -3.12 -m pytest brain/editar/test_styledna.py -q
"""
import json
import os
import subprocess
import sys

import pytest

AQUI = os.path.dirname(os.path.abspath(__file__))
if AQUI not in sys.path:
    sys.path.insert(0, AQUI)

import styledna as sd  # noqa: E402

MODOS = ("pilula", "institucional")
# campos numericos que o diretor.py vai consumir — todos precisam de FONTE no JSON.
CAMPOS_COM_FONTE = [
    "cortes_beats.pre_drop", "cortes_beats.drop", "cortes_beats.fade",
    "accel_05_bars", "energia_beats", "limiar_fill", "posicao_corte",
    "janela_anti_repeticao", "cap_por_arquivo", "pct_corte_no_beat",
    "plano_mediano_s", "min_corte_s", "cortes_por_min", "bpm_tipico",
    "compressao_alvo", "pref_dur_take_s", "mediana_particao_s",
]


@pytest.fixture(scope="module")
def dna():
    return sd.carregar_default()


# --------------------------------------------------------------------- carga

def test_default_tem_os_dois_modos(dna):
    for m in MODOS:
        assert m in dna, u"faltou o modo %s no default" % m


def test_cada_numero_tem_fonte(dna):
    """A missao exige a FONTE de cada numero. Cada campo-chave tem entrada em 'fontes'."""
    for m in MODOS:
        fontes = dna[m].get("fontes", {})
        for campo in CAMPOS_COM_FONTE:
            assert campo in fontes, u"modo %s: campo %s sem fonte declarada" % (m, campo)
            assert fontes[campo].strip(), u"modo %s: fonte de %s vazia" % (m, campo)


def test_declarados_estao_marcados(dna):
    """Numeros sem medida direta tem que dizer DECLARADO na fonte (transparencia)."""
    assert "DECLARADO" in dna["pilula"]["fontes"]["compressao_alvo"]
    assert dna["institucional"]["fontes"]["compressao_alvo"].strip()  # esse e medido (2.7)


def test_valores_ancora_do_default(dna):
    # numeros verbatim das fontes — travas de regressao
    assert dna["pilula"]["cortes_beats"]["pre_drop"] == [2, 1, 0.5]
    assert dna["pilula"]["limiar_fill"] == 1.6
    assert dna["pilula"]["posicao_corte_frac"] == 0.50
    assert dna["pilula"]["pct_corte_no_beat"] == 0.57
    assert dna["institucional"]["compressao_alvo"] == 2.7
    assert dna["institucional"]["pct_corte_no_beat"] == 0.47
    assert dna["institucional"]["mediana_particao_s"] == 3.57


# ----------------------------------------------------------- ajuste neutro

def test_ajuste_zero_preserva_numeros(dna):
    for m in MODOS:
        base = dna[m]
        eff = sd.perfil_efetivo(dna, m, {"intensidade": 0, "duracao": 0})
        assert eff["pct_corte_no_beat"] == base["pct_corte_no_beat"]
        assert eff["min_corte_s"] == base["min_corte_s"]
        assert eff["limiar_fill"] == base["limiar_fill"]
        assert eff["cortes_por_min"] == base["cortes_por_min"]
        assert eff["cortes_beats"]["pre_drop"] == base["cortes_beats"]["pre_drop"]
        assert eff["ajustes_aplicados"] == {"intensidade": 0.0, "duracao": 0.0}


def test_nao_muta_o_default(dna):
    antes = json.dumps(dna, sort_keys=True)
    sd.perfil_efetivo(dna, "pilula", {"intensidade": 1, "duracao": 1})
    sd.perfil_efetivo(dna, "institucional", {"intensidade": -1, "duracao": -1})
    assert json.dumps(dna, sort_keys=True) == antes, u"perfil_efetivo alterou o default em memoria"


# ------------------------------------------------------ intensidade (energia)

def test_intensidade_mais_gruda_no_beat_e_acelera(dna):
    base = sd.perfil_efetivo(dna, "pilula", {})
    intenso = sd.perfil_efetivo(dna, "pilula", {"intensidade": 1})
    calmo = sd.perfil_efetivo(dna, "pilula", {"intensidade": -1})
    # gruda mais na batida
    assert intenso["pct_corte_no_beat"] > base["pct_corte_no_beat"] > calmo["pct_corte_no_beat"]
    # fill dispara mais facil (limiar menor)
    assert intenso["limiar_fill"] < base["limiar_fill"] < calmo["limiar_fill"]
    # rajada de 0.5b comeca mais cedo (accel_05_bars maior)
    assert intenso["accel_05_bars"] >= base["accel_05_bars"]
    # mais cortes por minuto
    assert intenso["cortes_por_min"] > base["cortes_por_min"]


def test_intensidade_alta_pilula_corta_no_pico(dna):
    p = sd.perfil_efetivo(dna, "pilula", {"intensidade": 1})
    assert p["posicao_corte"] == "pico"
    # institucional nunca vira pico so pela intensidade
    inst = sd.perfil_efetivo(dna, "institucional", {"intensidade": 1})
    assert inst["posicao_corte"] == "mid"


def test_intensidade_moderada_continua_no_meio(dna):
    p = sd.perfil_efetivo(dna, "pilula", {"intensidade": 0.3})
    assert p["posicao_corte"] == "mid"
    assert p["posicao_corte_frac"] == 0.50


# --------------------------------------------------------- duracao (comprimento)

def test_duracao_estica_e_encolhe_planos(dna):
    curto = sd.perfil_efetivo(dna, "pilula", {"duracao": -1})
    base = sd.perfil_efetivo(dna, "pilula", {})
    longo = sd.perfil_efetivo(dna, "pilula", {"duracao": 1})
    assert curto["min_corte_s"] < base["min_corte_s"] < longo["min_corte_s"]
    assert curto["plano_mediano_s"] < base["plano_mediano_s"] < longo["plano_mediano_s"]
    # faixa de take preferida desloca junto
    assert longo["pref_dur_take_s"]["alvo"][1] > base["pref_dur_take_s"]["alvo"][1]


def test_duracao_estica_beats_por_secao(dna):
    base = sd.perfil_efetivo(dna, "institucional", {})
    longo = sd.perfil_efetivo(dna, "institucional", {"duracao": 1})
    assert longo["cortes_beats"]["fade"] >= base["cortes_beats"]["fade"]
    assert longo["energia_beats"]["baixa"] >= base["energia_beats"]["baixa"]


def test_beats_nunca_abaixo_de_meio(dna):
    p = sd.perfil_efetivo(dna, "pilula", {"duracao": -1})
    for x in p["cortes_beats"]["pre_drop"]:
        assert x >= 0.5
    assert p["cortes_beats"]["drop"] >= 0.5
    for v in p["energia_beats"].values():
        assert v >= 0.5


# -------------------------------------------------- separacao dos 2 botoes

def test_botoes_sao_independentes(dna):
    base = sd.perfil_efetivo(dna, "pilula", {})
    so_dur = sd.perfil_efetivo(dna, "pilula", {"duracao": 1})
    so_int = sd.perfil_efetivo(dna, "pilula", {"intensidade": 1})
    # duracao NAO mexe na sincronia com a batida
    assert so_dur["pct_corte_no_beat"] == base["pct_corte_no_beat"]
    assert so_dur["limiar_fill"] == base["limiar_fill"]
    # intensidade NAO mexe no piso de duracao do corte
    assert so_int["min_corte_s"] == base["min_corte_s"]


# ---------------------------------------------------------- clamp / robustez

def test_ajuste_fora_da_faixa_e_clampado(dna):
    p_hi = sd.perfil_efetivo(dna, "pilula", {"intensidade": 9, "duracao": 9})
    p_lo = sd.perfil_efetivo(dna, "pilula", {"intensidade": -9, "duracao": -9})
    assert p_hi["ajustes_aplicados"] == {"intensidade": 1.0, "duracao": 1.0}
    assert p_lo["ajustes_aplicados"] == {"intensidade": -1.0, "duracao": -1.0}


def test_ajuste_lixo_vira_zero(dna):
    p = sd.perfil_efetivo(dna, "pilula", {"intensidade": None, "duracao": "abc"})
    assert p["ajustes_aplicados"] == {"intensidade": 0.0, "duracao": 0.0}


def test_modo_desconhecido_erra(dna):
    with pytest.raises(KeyError):
        sd.perfil_efetivo(dna, "documentario", {})


# ----------------------------------------------------- memoria vibe_projeto

def test_ajustes_da_memoria(tmp_path):
    vibe = {"styleDNA": {"ajustes": {"intensidade": 0.5, "duracao": -0.2}}}
    p = tmp_path / "vibe_projeto.json"
    p.write_text(json.dumps(vibe), encoding="utf-8")
    aj = sd.ajustes_da_memoria(str(p))
    assert aj == {"intensidade": 0.5, "duracao": -0.2}


def test_ajustes_da_memoria_faltando(tmp_path):
    p = tmp_path / "vibe_projeto.json"
    p.write_text(json.dumps({"projeto": "x"}), encoding="utf-8")
    assert sd.ajustes_da_memoria(str(p)) == {"intensidade": 0.0, "duracao": 0.0}


def test_perfil_completo_tem_os_dois_modos(dna):
    comp = sd.perfil_completo(dna, {"intensidade": 0.5})
    assert set(("pilula", "institucional")) <= set(comp.keys())
    assert comp["ajustes"]["intensidade"] == 0.5


# ------------------------------------------------------------- CLI --dump

def test_cli_dump_emite_json_valido():
    r = subprocess.run(
        [sys.executable, os.path.join(AQUI, "styledna.py"), "--dump",
         "--modo", "pilula", "--intensidade", "0.5", "--duracao", "-0.3"],
        capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    ultima = [l for l in r.stdout.splitlines() if l.strip()][-1]
    obj = json.loads(ultima)
    assert obj["modo_diretor"] == "batida"
    assert obj["ajustes_aplicados"]["intensidade"] == 0.5


def test_cli_dump_default_tem_os_dois_modos():
    r = subprocess.run(
        [sys.executable, os.path.join(AQUI, "styledna.py"), "--dump"],
        capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    obj = json.loads([l for l in r.stdout.splitlines() if l.strip()][-1])
    assert "pilula" in obj and "institucional" in obj
