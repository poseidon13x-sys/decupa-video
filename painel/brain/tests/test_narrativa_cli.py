# -*- coding: utf-8 -*-
"""brain/falas/narrativa_cli.py — cada subcomando em --seco (IA falsa, sem rede),
código 0 sempre com RESUMO na última linha, RESUMO por estado, id inventado nunca
chega ao arquivo, proposta dentro do alvo, «mudou» na v2, aceitar não existe.

Tudo sobre o lote SINTÉTICO manifesto_lote_v2.json (pessoas Ana/Bruno/Carla,
fictícias, pelo gerador da fixture)."""
from __future__ import annotations

import importlib.util
import io
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from brain.falas import livro as LIVRO
from brain.falas import narrativa_cli as CLI
from brain.falas import narrativa_ia as N
from brain.falas import roteiro_validar as RV
from brain.ia import catalogo as CAT
from brain.ia import openrouter as OR

RAIZ = Path(__file__).resolve().parents[2]
FIX = Path(__file__).parent / "fixtures" / "falas" / "narrativa"
_spec = importlib.util.spec_from_file_location("narrativa_fix_gerar", FIX / "_gerar.py")
G = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(G)


@pytest.fixture(autouse=True)
def sem_rede(monkeypatch):
    def abrir(*a, **k):
        raise AssertionError("chamada de rede inesperada")
    monkeypatch.setattr(urllib.request, "urlopen", abrir)


def _novo(tmp_path, **extra):
    pasta = tmp_path / "proj"
    pasta.mkdir()
    trechos = G.montar_pasta(str(pasta))
    pasta_n = pasta / "falas" / "narrativas" / "n1"
    pasta_n.mkdir(parents=True)
    plano = G.plano_inicial()
    plano["id"] = "n1"
    plano.update(extra)
    G.gravar_plano(str(pasta_n / "plano.json"), plano)
    return str(pasta), str(pasta_n / "plano.json"), trechos


def _base(pasta, plano):
    return ["--pasta", pasta, "--plano", plano, "--seco"]


def _ler(p):
    with open(p, encoding="utf-8") as fh:
        return json.load(fh)


def _campos_resumo(r):
    for k in ("ok", "estado", "motivo", "saida", "custo_usd", "tokens", "modelos_usados", "avisos"):
        assert k in r, k
    assert set(r["tokens"]) == {"entrada", "saida", "raciocinio"}
    assert r["estado"] in CLI.ESTADOS


# ------------------------------------------------------------------ analisar
def test_analisar_grava_a_ficha_inteira(tmp_path):
    pasta, plano, trechos = _novo(tmp_path)
    r, linhas = G.rodar_com_linhas("analisar", *_base(pasta, plano))
    _campos_resumo(r)
    assert r["ok"] and r["estado"] == "pronto" and r["narrativa"] == "n1"
    assert "PROGRESS 1/3 lendo as falas" in linhas and linhas[-1].startswith("RESUMO ")
    ficha = _ler(r["saida"])
    assert os.path.basename(r["saida"]) == "analise.json"
    assert ficha["schema"] == 1 and ficha["n_trechos"] == len(trechos) == 6
    assert set(ficha["rotulos"].values()) == set(t["id"] for t in trechos)
    assert "F1 |" in ficha["digesto"] and all(t["id"] not in ficha["digesto"] for t in trechos)
    assert [p["nome"] for p in ficha["pessoas"]] == ["Ana", "Bruno", "Carla"]
    for k in ("minutagem_util_s", "temas", "fortes", "fora_n", "custo_usd", "itens", "impressao"):
        assert k in ficha
    assert r["pessoas"] == 3 and r["trechos"] == 6 and r["custo_usd"] == 0.0


# ------------------------------------------------------------------ perguntar
def test_perguntar_ate_3_com_decida_por_mim_e_rodada_seguinte(tmp_path):
    pasta, plano, _ = _novo(tmp_path)
    G.rodar("analisar", *_base(pasta, plano))
    r, linhas = G.rodar_com_linhas("perguntar", *_base(pasta, plano))
    assert r["ok"] and r["rodada"] == 1 and any(x.endswith(" perguntando") for x in linhas)
    perg = _ler(r["saida"])
    assert os.path.basename(r["saida"]) == "perguntas-r1.json"
    assert 1 <= len(perg["questions"]) <= 3 and perg["fim"] is False
    for q in perg["questions"]:
        assert len(q["header"]) <= 12 and q["decida_por_mim"] is True
        assert 2 <= len(q["options"]) <= 4 and all(len(o["label"]) <= 60 for o in q["options"])
    assert "duracao" in [q["id"] for q in perg["questions"]]
    # o painel grava a resposta da duração; a rodada 2 não pergunta de novo
    p = _ler(plano)
    dur = [q for q in perg["questions"] if q["id"] == "duracao"][0]
    p["respostas"] = [{"rodada": 1, "respostas": [{"id": "duracao",
                                                   "escolhas": [dur["options"][0]["label"]]}]}]
    G.gravar_plano(plano, p)
    r2 = G.rodar("perguntar", *_base(pasta, plano))
    assert r2["rodada"] == 2
    ids2 = [q["id"] for q in _ler(r2["saida"])["questions"]]
    assert "duracao" not in ids2


def test_perguntar_sem_analise_usa_a_ficha_do_codigo(tmp_path):
    pasta, plano, _ = _novo(tmp_path)
    r = G.rodar("perguntar", *_base(pasta, plano))
    assert r["ok"] and r["estado"] == "pronto"
    assert any("ainda não foram lidas" in a for a in r["avisos"])


# ------------------------------------------------------------------ montar
def test_montar_dentro_do_alvo_e_validado(tmp_path):
    pasta, plano, trechos = _novo(tmp_path, alvo_s=10.0, tolerancia_s=1.0)
    G.rodar("analisar", *_base(pasta, plano))
    r, linhas = G.rodar_com_linhas("montar", *(_base(pasta, plano) + ["--versao", "1"]))
    _campos_resumo(r)
    assert r["ok"] and r["estado"] == "pronto" and r["n"] == 1
    assert "PROGRESS 3/6 montando a proposta 1" in linhas
    assert any(x.endswith("conferindo com o juiz") for x in linhas)
    prop = _ler(r["saida"])
    assert os.path.basename(r["saida"]) == "proposta-1.json"
    assert prop["dentro"] is True and abs(prop["duracao_s"] - 10.0) <= 1.0
    assert "fora_da_tolerancia" not in prop
    assert RV.validar(prop, LIVRO.trechos(pasta))["ok"]
    ids = set(t["id"] for t in trechos)
    for b in prop["blocos"]:
        assert b["trechoId"] == b["trecho_id"] and b["trecho_id"] in ids
        assert b["runs"] and b["papel"] in ("abertura", "meio", "fecho")
        assert "(fala:%s)" % b["trechoId"] in prop["texto_md"]
    for k in ("mudou", "fecho", "sugestoes", "dados_juiz", "emendas", "custo_usd", "custos",
              "modelos_usados", "texto_md", "partes", "origem_alvo", "folga_s", "contexto_diretor"):
        assert k in prop, k
    assert prop["mudou"] == [] and prop["origem_alvo"] == "falas" and prop["folga_s"] == 0.0
    assert prop["contexto_diretor"] is None and prop["dados_juiz"] and prop["sugestoes"]
    assert set(prop["modelos_usados"]) >= {"grosso", "forte", "juiz"}


def test_v2_com_pedido_preenche_o_mudou(tmp_path):
    pasta, plano, _ = _novo(tmp_path, alvo_s=10.0)
    G.rodar("analisar", *_base(pasta, plano))
    G.rodar("montar", *(_base(pasta, plano) + ["--versao", "1"]))
    r = G.rodar("montar", *(_base(pasta, plano) + ["--versao", "2", "--pedido", "tira o Bruno"]))
    assert r["ok"] and r["n"] == 2 and r["mudou"]
    prop = _ler(r["saida"])
    assert prop["mudou"] == r["mudou"] and "Bruno saiu" in prop["mudou"]
    assert all(b["pessoa"] != "Bruno" for b in prop["blocos"])
    assert prop["pedido"] == "tira o Bruno" and prop["pedido_aplicado"]["pessoas_fora"]


def test_versao_automatica_e_partes_reaproveitadas(tmp_path):
    pasta, plano, _ = _novo(tmp_path, alvo_s=10.0)
    r1 = G.rodar("montar", *_base(pasta, plano))
    r2 = G.rodar("montar", *_base(pasta, plano))
    assert (r1["n"], r2["n"]) == (1, 2)
    assert _ler(r2["saida"])["fonte_partes"] == "anterior"


def test_estrela_obrigatoria_entra(tmp_path):
    pasta, plano, trechos = _novo(tmp_path, alvo_s=10.0)
    lapela = [t["id"] for t in trechos if t["src"] == "LAPELA"][0]
    p = _ler(plano)
    p["estados"] = {lapela: "obrigatoria"}
    G.gravar_plano(plano, p)
    prop = _ler(G.rodar("montar", *_base(pasta, plano))["saida"])
    assert lapela in [b["trechoId"] for b in prop["blocos"]]
    assert lapela in prop["obrigatorios_dentro"]


def test_x_fora_nunca_entra(tmp_path):
    pasta, plano, trechos = _novo(tmp_path, alvo_s=10.0)
    prop1 = _ler(G.rodar("montar", *_base(pasta, plano))["saida"])
    tirar = prop1["blocos"][0]["trechoId"]
    p = _ler(plano)
    p["estados"] = {tirar: "fora"}
    G.gravar_plano(plano, p)
    prop2 = _ler(G.rodar("montar", *_base(pasta, plano))["saida"])
    assert tirar not in [b["trechoId"] for b in prop2["blocos"]] and prop2["mudou"]


# ------------------------------------------------------------------ id inventado
class _Inventora(N.IAFalsa):
    """IA falsa que tenta passar rótulo, fala e citação que não existem."""

    def _analisar(self, ctx):
        d = N.IAFalsa._analisar(self, ctx)
        d["fortes"] = list(d["fortes"]) + ["F55"]
        d["temas"] = list(d["temas"]) + [{"tema": "inventado", "refs": ["F66"]}]
        return d

    def _candidatos(self, ctx):
        d = N.IAFalsa._candidatos(self, ctx)
        pid = ctx["partes"][0]["id"]
        d["escolhas"].append({"parte": pid, "ref": "F99.1", "eco": "frase que ninguém disse",
                              "nota": 10, "papel": "abertura", "precisa_de": []})
        return d

    def _criticar(self, ctx):
        d = N.IAFalsa._criticar(self, ctx)
        d["trocas"] = list(d["trocas"]) + [{"sai": "F1.1", "entra": "F88.2", "motivo": "x"}]
        d["fecho"] = "Fecha com «uma frase inventada que ninguém disse»."
        return d

    def _pedido(self, ctx):
        d = N.IAFalsa._pedido(self, ctx)
        d["obrigatorias"] = ["F77"]
        d["pessoa_abre"] = "P9"
        return d


def test_id_inventado_nunca_chega_ao_arquivo(tmp_path, monkeypatch):
    monkeypatch.setattr(N, "IA_FALSA", _Inventora())
    pasta, plano, trechos = _novo(tmp_path, alvo_s=10.0)
    ra = G.rodar("analisar", *_base(pasta, plano))
    r = G.rodar("montar", *(_base(pasta, plano) + ["--pedido", "mais emoção"]))
    assert r["ok"] and r["ids_descartados"] >= 3 and ra["ids_descartados"] >= 2
    texto = Path(r["saida"]).read_text(encoding="utf-8")
    assert "F99" not in texto and "F88" not in texto and "ninguém disse" not in texto
    prop = json.loads(texto)
    ids = set(t["id"] for t in trechos)
    assert all(b["trechoId"] in ids for b in prop["blocos"])
    assert RV.validar(prop, LIVRO.trechos(pasta))["ok"]
    ficha = _ler(ra["saida"])
    assert all(t in ids for t in ficha["fortes_ia"])
    assert all(x in ids for tema in ficha["temas"] for x in tema["trechoIds"])


# ------------------------------------------------------------------ estados do RESUMO
def test_sem_trechos(tmp_path):
    pasta = tmp_path / "vazio"
    (pasta / "falas" / "narrativas" / "n1").mkdir(parents=True)
    plano = pasta / "falas" / "narrativas" / "n1" / "plano.json"
    G.gravar_plano(str(plano), dict(G.plano_inicial(), id="n1"))
    for sub in ("analisar", "perguntar", "montar", "estimar"):
        r = G.rodar(sub, "--pasta", str(pasta), "--plano", str(plano), "--seco")
        _campos_resumo(r)
        assert (r["ok"], r["estado"], r["subcomando"]) == (False, "sem_trechos", sub)
        assert r["motivo"] and r["saida"] == ""


def test_sem_chave_sem_seco(tmp_path, monkeypatch):
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.setenv("DECUPAR_DOTENV", str(tmp_path / "nao-existe.env"))
    pasta, plano, _ = _novo(tmp_path)
    for sub in ("analisar", "perguntar", "montar"):
        r = G.rodar(sub, "--pasta", pasta, "--plano", plano)
        assert (r["ok"], r["estado"]) == (False, "sem_chave") and "Chaves" in r["motivo"]
    assert sorted(os.listdir(os.path.dirname(plano))) == ["plano.json"]


def test_modelo_indisponivel(tmp_path):
    pasta, plano, _ = _novo(tmp_path)
    r = G.rodar("montar", *(_base(pasta, plano) + ["--modelo-forte", "fabricante/nao-existe"]))
    assert (r["ok"], r["estado"]) == (False, "modelo_indisponivel")
    assert "fabricante/nao-existe" in r["motivo"]


def test_contexto_excedido(tmp_path, monkeypatch):
    cat = CAT.carregar()
    cat = json.loads(json.dumps(cat))
    for m in cat["modelos"]:
        m["contexto"] = 50
    monkeypatch.setattr(CAT, "carregar", lambda *a, **k: cat)
    pasta, plano, _ = _novo(tmp_path)
    r = G.rodar("analisar", *_base(pasta, plano))
    assert (r["ok"], r["estado"]) == (False, "contexto_excedido")


def test_cancelado_nao_grava(tmp_path):
    pasta, plano, _ = _novo(tmp_path, alvo_s=10.0)
    flag = os.path.join(os.path.dirname(plano), "cancelar")
    open(flag, "w").close()
    r = G.rodar("montar", *_base(pasta, plano))
    assert (r["ok"], r["estado"]) == (False, "cancelado")
    assert not os.path.exists(flag)
    assert not any(n.startswith("proposta-") for n in os.listdir(os.path.dirname(plano)))


class _Torta(N.IAFalsa):
    def _analisar(self, ctx):
        return {"coisa": "fora do formato"}


def test_json_invalido_grava_a_reserva(tmp_path, monkeypatch):
    monkeypatch.setattr(N, "IA_FALSA", _Torta())
    pasta, plano, _ = _novo(tmp_path)
    r = G.rodar("analisar", *_base(pasta, plano))
    assert (r["ok"], r["estado"]) == (True, "json_invalido") and r["motivo"]
    assert _ler(r["saida"])["fonte"] == "reserva"


def test_sem_credito_402(tmp_path, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "chave-de-teste")

    def abrir(req, timeout=None):
        raise urllib.error.HTTPError("https://x", 402, "sem crédito", {}, io.BytesIO(b"402"))

    monkeypatch.setattr(urllib.request, "urlopen", abrir)
    monkeypatch.setattr(OR.time, "sleep", lambda s: None)
    pasta, plano, _ = _novo(tmp_path)
    r = G.rodar("analisar", "--pasta", pasta, "--plano", plano)
    assert (r["ok"], r["estado"]) == (True, "sem_credito") and "crédito" in r["motivo"]


def test_plano_ilegivel_e_argumentos(tmp_path):
    r = G.rodar("montar", "--pasta", str(tmp_path), "--plano", str(tmp_path / "nao.json"), "--seco")
    assert (r["ok"], r["estado"]) == (False, "falhou") and "plano" in r["motivo"]
    r = G.rodar("montar", "--pasta", str(tmp_path), "--seco")
    assert (r["ok"], r["estado"]) == (False, "falhou") and "--plano" in r["motivo"]
    r = G.rodar("montar", "--pasta", str(tmp_path), "--plano", "x", "--versao", "abc")
    assert (r["ok"], r["estado"], r["motivo"]) == (False, "falhou", "argumentos inválidos")


# ------------------------------------------------------------------ aceitar não existe
def test_aceitar_nao_existe_na_cli(tmp_path):
    pasta, plano, _ = _novo(tmp_path)
    r = G.rodar("aceitar", "--pasta", pasta, "--plano", plano)
    assert (r["ok"], r["estado"]) == (False, "falhou") and "desconhecido" in r["motivo"]
    assert "aceitar" not in CLI.SUBCOMANDOS and "aceitar" not in CLI.CMDS
    src = (RAIZ / "brain" / "falas" / "narrativa_cli.py").read_text(encoding="utf-8")
    assert "LIVRO.decidir" not in src and "decidir_lote(" not in src and ".decidir(" not in src


def test_codigo_zero_e_resumo_na_ultima_linha_no_processo_real(tmp_path):
    pasta, plano, _ = _novo(tmp_path, alvo_s=10.0)
    script = str(RAIZ / "brain" / "falas" / "narrativa_cli.py")
    env = dict(os.environ, PYTHONUTF8="1")
    for args in (["montar", "--pasta", pasta, "--plano", plano, "--seco"], ["aceitar"], []):
        p = subprocess.run([sys.executable, script] + args, capture_output=True, text=True,
                           encoding="utf-8", env=env, timeout=120)
        assert p.returncode == 0
        ultima = p.stdout.strip().splitlines()[-1]
        assert ultima.startswith("RESUMO ")
        json.loads(ultima[len("RESUMO "):])
    assert "PROGRESS 1/" in subprocess.run(
        [sys.executable, script, "listar", "--pasta", pasta], capture_output=True, text=True,
        encoding="utf-8", env=env, timeout=60).stdout


# ------------------------------------------------------------------ estimar / listar
def test_estimar_por_etapa_sem_rede_e_sem_gravar(tmp_path):
    pasta, plano, _ = _novo(tmp_path, alvo_s=10.0)
    r = G.rodar("estimar", "--pasta", pasta, "--plano", plano)
    assert r["ok"] and r["estado"] == "pronto" and r["custo_usd"] == 0.0
    etapas = r["custo_estimado_usd"]
    assert set(etapas) == {"analisar", "perguntar", "partes", "candidatos", "juiz", "criticar",
                           "pedido"}
    for e in etapas.values():
        assert 0 <= e["min"] <= e["max"]
    assert r["custo_estimado_total"]["max"] >= r["custo_estimado_total"]["min"] > 0
    assert sorted(os.listdir(os.path.dirname(plano))) == ["plano.json"]
    r = G.rodar("estimar", "--pasta", pasta, "--plano", plano, "--juiz", "off")
    assert r["custo_estimado_usd"]["juiz"]["max"] == 0.0


def test_listar(tmp_path):
    pasta, plano, _ = _novo(tmp_path, alvo_s=10.0)
    G.rodar("analisar", *_base(pasta, plano))
    G.rodar("perguntar", *_base(pasta, plano))
    G.rodar("montar", *_base(pasta, plano))
    G.rodar("montar", *_base(pasta, plano))
    r = G.rodar("listar", "--pasta", pasta)
    assert r["ok"] and r["estado"] == "pronto" and len(r["narrativas"]) == 1
    n = r["narrativas"][0]
    assert (n["id"], n["analise"], n["perguntas"], n["propostas"]) == ("n1", True, [1], [1, 2])
    assert n["ultima"]["n"] == 2 and n["aprovada"] is False
    assert G.rodar("listar", "--pasta", str(tmp_path / "nada"))["narrativas"] == []


# ------------------------------------------------------------------ fixture do painel
def _sem_hora(v):
    if isinstance(v, dict):
        return dict((k, _sem_hora(x)) for k, x in v.items() if k != "criadoEm")
    if isinstance(v, list):
        return [_sem_hora(x) for x in v]
    return v


def test_fixture_do_painel_e_a_saida_da_cli_real(tmp_path):
    destino = tmp_path / "fix"
    destino.mkdir()
    resumos = G.gerar(str(destino), base_tmp=str(tmp_path))
    assert all(r["ok"] and r["estado"] == "pronto" for r in resumos.values())
    for nome in G.ARQUIVOS:
        novo = _sem_hora(_ler(destino / nome))
        guardado = _sem_hora(_ler(FIX / nome))
        assert novo == guardado, "fixture desatualizada: rode _gerar.py (%s)" % nome
        assert "AppData" not in (FIX / nome).read_text(encoding="utf-8")
    p2 = _ler(FIX / "proposta-2.json")
    assert p2["mudou"] and p2["n"] == 2
    assert _ler(FIX / "proposta-diretor.json")["origem_alvo"] == "diretor"
