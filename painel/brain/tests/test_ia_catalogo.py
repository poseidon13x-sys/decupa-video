# -*- coding: utf-8 -*-
"""brain/ia/catalogo.py + catalogo_cli.py — semente (decisão do dono), conversão
da API /models (preço ×1e6), filtros por papel, atualização e modo sem rede."""
import json
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path

import pytest

from brain.ia import catalogo as CAT
from brain.ia import catalogo_cli

FIXTURE = Path(__file__).parent / "fixtures" / "falas" / "openrouter_modelos.json"
API = json.loads(FIXTURE.read_text(encoding="utf-8"))
HOJE = date(2026, 9, 25)


class _Resposta(object):
    def __init__(self, dado):
        self._bytes = json.dumps(dado).encode("utf-8")

    def read(self):
        return self._bytes

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


@pytest.fixture
def api(monkeypatch):
    pedidos = []

    def abrir(req, timeout=None):
        pedidos.append((req.full_url, dict(req.header_items())))
        if "output_modalities=decisions" in req.full_url:
            return _Resposta(API["decisoes"])
        return _Resposta(API["estruturados"])

    monkeypatch.setattr(urllib.request, "urlopen", abrir)
    return pedidos


def _por_id(catalogo):
    return {m["id"]: m for m in catalogo["modelos"]}


# ----------------------------------------------------------------- semente
def test_semente_e_objeto_com_recomendados_do_dono():
    sem = CAT.semente()
    assert sem["schema"] == 1 and sem["atualizadoEm"] == "2026-09-25" and sem["fonte"]
    assert sem["recomendados"] == {
        "grosso": "openai/gpt-6-luna", "forte": "anthropic/claude-opus-5.5",
        "juiz": "typesafe/jev-1.13", "forte_alternativa": "openai/gpt-6-sol",
        "juiz_reserva": "openai/gpt-6-luna"}
    ids = _por_id(sem)
    assert len(ids) == 10
    for papel, ident in sem["recomendados"].items():
        assert ident in ids, papel


def test_semente_campos_e_precos_numericos():
    ids = _por_id(CAT.semente())
    for item in ids.values():
        for campo in ("preco_in", "preco_out", "contexto"):
            assert isinstance(item[campo], (int, float)), (item["id"], campo)
        for campo in ("estruturado", "aceita_temperatura", "aceita_seed"):
            assert isinstance(item[campo], bool), (item["id"], campo)
        rac = item["raciocinio"]
        assert set(rac) == {"obrigatorio", "esforcos", "padrao_decupa"}
        assert rac["padrao_decupa"] is None or rac["padrao_decupa"] in rac["esforcos"]
        assert "nota_pt" in item and "indice_inteligencia" in item
    assert (ids["openai/gpt-6-luna"]["preco_in"], ids["openai/gpt-6-luna"]["preco_out"]) == (0.10, 0.50)
    assert (ids["anthropic/claude-opus-5.5"]["preco_in"],
            ids["anthropic/claude-opus-5.5"]["preco_out"]) == (4.0, 20.0)
    assert ids["typesafe/jev-1.13"]["preco_in"] == 0.042
    assert ids["openai/gpt-6-luna"]["aceita_temperatura"] is False
    assert ids["anthropic/claude-opus-5.5"]["aceita_seed"] is False
    assert ids["anthropic/claude-opus-5.5"]["raciocinio"]["obrigatorio"] is True


def test_capacidades_por_id():
    sem = CAT.semente()
    assert CAT.aceita("openai/gpt-6-luna", "temperature", sem) is False
    assert CAT.aceita("openai/gpt-6-luna", "seed", sem) is True
    assert CAT.aceita("openai/gpt-6-sol:floor", "seed", sem) is True     # sufixo
    assert CAT.aceita("alguem/desconhecido", "temperature", sem) is True
    assert CAT.cache_explicito("anthropic/claude-opus-5.5", sem) is True
    assert CAT.cache_explicito("anthropic/claude-novo", sem) is True
    assert CAT.cache_explicito("openai/gpt-6-luna", sem) is False
    assert CAT.esforco_efetivo("anthropic/claude-opus-5.5", "none", sem) == "low"
    assert CAT.esforco_efetivo("anthropic/claude-opus-5.5", None, sem) == "medium"
    assert CAT.esforco_efetivo("openai/gpt-6-luna", None, sem) == "xhigh"   # dono 25/09: «em extra alto fica bem bom»
    assert CAT.esforco_efetivo("deepseek/deepseek-v4.1-flash", "minimal", sem) == "low"
    assert CAT.esforco_efetivo("typesafe/jev-1.13", "low", sem) is None
    assert CAT.esforco_efetivo("alguem/desconhecido", "high", sem) == "high"
    assert CAT.estimar_usd("openai/gpt-6-luna", 1_000_000, 100_000, sem) == pytest.approx(0.15)
    assert CAT.estimar_usd("alguem/desconhecido", 1, 1, sem) is None


# -------------------------------------------------------------- filtros
def test_filtros_por_papel():
    sem = CAT.semente()
    grosso = [m["id"] for m in CAT.filtrar(sem, papel="grosso")]
    forte = [m["id"] for m in CAT.filtrar(sem, papel="forte")]
    juiz = [m["id"] for m in CAT.filtrar(sem, papel="juiz")]
    assert "openai/gpt-6-luna" in grosso
    assert "anthropic/claude-opus-5.5" not in grosso and "typesafe/jev-1.13" not in grosso
    assert forte[0] == "anthropic/claude-opus-5.5"          # ordem por inteligência
    assert "openai/gpt-6-sol" in forte and "openai/gpt-6-luna" not in forte
    assert "typesafe/jev-1.13" in juiz and "openai/gpt-6-luna" in juiz
    assert "anthropic/claude-opus-5.5" not in juiz
    baratos = [m["id"] for m in CAT.filtrar(sem, papel="grosso", ordem="custo")]
    assert baratos[0] == "deepseek/deepseek-v4-flash-0731"
    assert CAT.filtrar(sem, max_preco_out=0.3)[0]["id"] == "deepseek/deepseek-v4-flash-0731"


def test_recomendado_e_reserva_quando_some():
    sem = CAT.semente()
    assert CAT.recomendado("forte", sem) == ("anthropic/claude-opus-5.5", None)
    sem["modelos"] = [m for m in sem["modelos"] if m["id"] != "anthropic/claude-opus-5.5"]
    escolhido, aviso = CAT.recomendado("forte", sem)
    assert escolhido == "openai/gpt-6-sol" and "claude-opus-5.5" in aviso


# ------------------------------------------------------------- API /models
def test_conversao_da_api_preco_vezes_um_milhao_e_curadoria_por_cima():
    curado = _por_id(CAT.semente())["openai/gpt-6-luna"]
    luna = CAT.de_openrouter(API["estruturados"]["data"][0], curado, HOJE)
    assert luna["preco_in"] == 0.1 and luna["preco_out"] == 0.5
    assert luna["estruturado"] is True and luna["aceita_temperatura"] is False
    assert luna["aceita_seed"] is True and luna["indice_inteligencia"] == 37.3
    assert luna["raciocinio"]["padrao_decupa"] == "xhigh"   # curado > default da API
    assert luna["papel"] == ["grosso", "juiz"] and luna["nota_pt"]
    assert luna["atualizadoEm"] == "2026-09-25"
    opus = CAT.de_openrouter(API["estruturados"]["data"][1], None, HOJE)
    assert opus["cache_explicito"] is True                   # input_cache_write
    assert opus["raciocinio"]["obrigatorio"] is True
    assert opus["raciocinio"]["padrao_decupa"] == "low"      # mínimo do obrigatório


def test_montar_descarta_free_roteador_e_expirando():
    cat = CAT.montar(API["estruturados"]["data"] + API["decisoes"]["data"], hoje=HOJE)
    ids = _por_id(cat)
    assert "novo/modelo-barato" in ids
    assert "novo/modelo-barato:free" not in ids
    assert "openrouter/auto" not in ids
    assert "velho/modelo-que-sai" not in ids
    assert ids["typesafe/jev-1.13"]["saida"] == "decisions"
    assert ids["typesafe/jev-1.13"]["preco_in"] == pytest.approx(0.042)
    assert ids["openai/gpt-6-sol"]["na_api"] is False        # só na semente
    assert cat["recomendados"] == CAT.semente()["recomendados"]
    assert "novo/modelo-barato" in [m["id"] for m in CAT.filtrar(cat, papel="grosso")]


def test_atualizar_grava_cache_e_saida(api, tmp_path):
    saida = tmp_path / "PROJECT" / "ia" / "catalogo_modelos.json"
    cat = CAT.atualizar(chave="k", raiz=tmp_path, saida=str(saida))
    assert not cat.get("offline")
    urls = [u for u, _h in api]
    assert urls == [CAT.URL_MODELOS + "?supported_parameters=structured_outputs",
                    CAT.URL_MODELOS + "?output_modalities=decisions"]
    for _u, headers in api:
        assert headers["Authorization"] == "Bearer k"
        assert not any(h.lower() == "anthropic-version" for h in headers)
    gravado = json.loads(CAT.arquivo_cache(tmp_path).read_text(encoding="utf-8"))
    assert json.loads(saida.read_text(encoding="utf-8")) == gravado
    assert "novo/modelo-barato" in _por_id(gravado)
    vivo = CAT.carregar(raiz=tmp_path)
    assert "novo/modelo-barato" in _por_id(vivo)
    assert vivo["recomendados"]["forte"] == "anthropic/claude-opus-5.5"


def test_atualizar_sem_rede_usa_a_semente(monkeypatch, tmp_path):
    def sem_rede(req, timeout=None):
        raise urllib.error.URLError("sem internet")

    monkeypatch.setattr(urllib.request, "urlopen", sem_rede)
    cat = CAT.atualizar(chave="k", raiz=tmp_path)
    assert cat["offline"] is True and "URLError" in cat["erro"]
    assert len(cat["modelos"]) == 10
    assert not CAT.arquivo_cache(tmp_path).exists()


def test_carregar_ignora_cache_quebrado(tmp_path):
    CAT.arquivo_cache(tmp_path).parent.mkdir(parents=True)
    CAT.arquivo_cache(tmp_path).write_text("{quebrado", encoding="utf-8")
    assert CAT.carregar(raiz=tmp_path) == CAT.semente()


# ------------------------------------------------------------------- CLI
def test_cli_lista_por_papel_com_resumo_na_ultima_linha(capsys, monkeypatch):
    monkeypatch.setattr(CAT, "carregar", lambda *a, **kw: CAT.semente())
    assert catalogo_cli.main(["--papel", "juiz"]) == 0
    linhas = capsys.readouterr().out.strip().splitlines()
    assert linhas[-1].startswith("RESUMO ")
    resumo = json.loads(linhas[-1][len("RESUMO "):])
    assert resumo["estado"] == "ok" and resumo["papel"] == "juiz"
    assert "typesafe/jev-1.13" in resumo["modelos"]
    assert resumo["recomendados"]["juiz"] == "typesafe/jev-1.13"


def test_cli_atualizar_sem_rede_sai_zero(capsys, monkeypatch, tmp_path):
    monkeypatch.setattr(CAT, "atualizar", lambda **kw: dict(
        CAT.semente(), offline=True, erro="não consegui ler o catálogo"))
    assert catalogo_cli.main(["atualizar", "--saida", str(tmp_path / "c.json")]) == 0
    resumo = json.loads(capsys.readouterr().out.strip().splitlines()[-1][7:])
    assert resumo["offline"] is True and resumo["estado"] == "offline"
