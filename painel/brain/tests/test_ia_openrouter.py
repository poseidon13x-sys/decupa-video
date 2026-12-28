# -*- coding: utf-8 -*-
"""brain/ia/openrouter.py — forma do corpo por modelo, política, repetições,
custo e os chamadores legados (Resumo do evento, costura) byte a byte.

Nenhum teste fala com a rede: `urllib.request.urlopen` é trocado por atributo
(o cliente o busca na hora da chamada) e `time.sleep` não dorme."""
import io
import json
import urllib.error
import urllib.request

import pytest

from brain.ia import catalogo as CAT
from brain.ia import grupos_fala
from brain.ia import openrouter as OR

SEMENTE = CAT.semente()


class _Resposta(object):
    def __init__(self, dado):
        self._bytes = json.dumps(dado).encode("utf-8")

    def read(self):
        return self._bytes

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _ok(texto='{"a": 1}', usage=None, modelo=None):
    dado = {"id": "gen-1", "choices": [{"message": {"content": texto},
                                        "finish_reason": "stop"}],
            "usage": {"cost": 0.0125} if usage is None else usage}
    if modelo:
        dado["model"] = modelo
    return dado


def _http(codigo, corpo=b"erro do provedor"):
    return urllib.error.HTTPError("https://x", codigo, "erro", {}, io.BytesIO(corpo))


@pytest.fixture
def rede(monkeypatch):
    """Fila de respostas: dict = 200 com JSON; Exception = levanta."""
    estado = {"fila": [], "pedidos": [], "esperas": []}

    def abrir(req, timeout=None):
        estado["pedidos"].append({"url": req.full_url, "corpo": req.data,
                                  "headers": dict(req.header_items()),
                                  "timeout": timeout})
        item = estado["fila"].pop(0)
        if isinstance(item, BaseException):
            raise item
        return _Resposta(item)

    monkeypatch.setattr(urllib.request, "urlopen", abrir)
    monkeypatch.setattr(OR.time, "sleep", lambda s: estado["esperas"].append(s))
    return estado


# ------------------------------------------------------------ corpo por modelo
def test_luna_sem_temperature_com_seed_esforco_xhigh_e_politica():
    # sem `esforco` vale o padrão do catálogo: xhigh na Luna (dono, 25/09)
    pedido = OR.corpo("openai/gpt-6-luna", sistema="S", usuario="tarefa",
                      dado="TRANSCRICAO", temperatura=0.2, seed=7,
                      max_tokens=1000, esquema={"type": "object"},
                      session_id="proj-1", catalogo=SEMENTE)
    assert "temperature" not in pedido
    assert pedido["seed"] == 7
    assert pedido["reasoning"] == {"effort": "xhigh"}
    assert pedido["max_tokens"] == 1000 + OR.ORCAMENTO_RACIOCINIO["xhigh"]
    assert pedido["provider"] == {"require_parameters": True, "data_collection": "deny"}
    assert pedido["session_id"] == "proj-1"
    assert pedido["usage"] == {"include": True}
    assert pedido["response_format"] == {
        "type": "json_schema",
        "json_schema": {"name": "resposta", "strict": True, "schema": {"type": "object"}}}
    # OpenAI: cache automático → dado PRIMEIRO em texto corrido, sem cache_control
    assert pedido["messages"] == [
        {"role": "system", "content": "S"},
        {"role": "user", "content": "TRANSCRICAO\n\ntarefa"}]
    assert list(pedido) == ["model", "messages", "seed", "max_tokens", "reasoning",
                            "response_format", "provider", "session_id", "usage"]


def test_luna_esforco_none_nao_soma_raciocinio():
    pedido = OR.corpo("openai/gpt-6-luna", usuario="u", esforco="none",
                      max_tokens=300, catalogo=SEMENTE)
    assert pedido["reasoning"] == {"effort": "none"}
    assert pedido["max_tokens"] == 300


def test_opus_sem_seed_sem_temperature_com_cache_control_e_raciocinio_minimo():
    pedido = OR.corpo("anthropic/claude-opus-5.5", sistema="S", usuario="tarefa",
                      dado="TRANSCRICAO", temperatura=0.5, seed=3, esforco="none",
                      max_tokens=4000, catalogo=SEMENTE)
    assert "seed" not in pedido and "temperature" not in pedido
    assert pedido["reasoning"] == {"effort": "low"}      # obrigatório: none → low
    assert pedido["max_tokens"] == 4000 + OR.ORCAMENTO_RACIOCINIO["low"]
    assert pedido["messages"][1]["content"] == [
        {"type": "text", "text": "TRANSCRICAO", "cache_control": {"type": "ephemeral"}},
        {"type": "text", "text": "tarefa"}]


def test_opus_sem_esforco_usa_o_padrao_do_catalogo():
    pedido = OR.corpo("anthropic/claude-opus-5.5", usuario="u", catalogo=SEMENTE)
    assert pedido["reasoning"] == {"effort": "medium"}
    assert pedido["max_tokens"] == OR.MAX_TOKENS_PADRAO + OR.ORCAMENTO_RACIOCINIO["medium"]


def test_modelo_fora_do_catalogo_manda_o_que_foi_pedido():
    pedido = OR.corpo("alguem/modelo-novo", usuario="u", temperatura=0, seed=1,
                      esquema={"type": "object"}, catalogo=SEMENTE)
    assert pedido["temperature"] == 0 and pedido["seed"] == 1
    assert "reasoning" not in pedido
    assert pedido["response_format"]["type"] == "json_schema"


def test_modelo_sem_schema_cai_para_json_object():
    cat = {"modelos": [{"id": "x/sem-schema", "estruturado": False,
                        "aceita_temperatura": True, "aceita_seed": False,
                        "raciocinio": {"obrigatorio": False, "esforcos": [],
                                       "padrao_decupa": None}}]}
    pedido = OR.corpo("x/sem-schema", usuario="u", esquema={"type": "object"},
                      esforco="low", catalogo=cat)
    assert pedido["response_format"] == {"type": "json_object"}
    assert "reasoning" not in pedido       # modelo sem raciocínio


def test_legado_resumo_byte_a_byte():
    """O corpo que o `_chamar_llm` do Resumo sempre mandou."""
    antigo = json.dumps({
        "model": "deepseek/deepseek-v4-flash",
        "messages": [{"role": "system", "content": "SIS"},
                     {"role": "user", "content": "USU"}],
        "temperature": 0.3, "max_tokens": 3000,
        "response_format": {"type": "json_object"},
        "usage": {"include": True},
    }).encode()
    novo = json.dumps(OR.corpo(
        "deepseek/deepseek-v4-flash",
        [{"role": "system", "content": "SIS"}, {"role": "user", "content": "USU"}],
        politica=None, temperatura=0.3, max_tokens=3000, json_objeto=True,
        catalogo=SEMENTE)).encode()
    assert novo == antigo


def test_legado_qwen_grupos_byte_a_byte():
    """O corpo do `_qwen_grupos` (para o agente que migrar a narrativa)."""
    antigo = json.dumps({"model": "qwen/qwen3-235b-a22b-2507",
                         "messages": [{"role": "user", "content": "P"}],
                         "temperature": 0, "max_tokens": 2000,
                         "response_format": {"type": "json_object"},
                         "usage": {"include": True}}).encode()
    novo = json.dumps(OR.corpo("qwen/qwen3-235b-a22b-2507",
                               [{"role": "user", "content": "P"}], politica=None,
                               temperatura=0, max_tokens=2000, json_objeto=True,
                               catalogo=SEMENTE)).encode()
    assert novo == antigo


# ------------------------------------------------------------------- chat
def test_chat_le_texto_custo_tokens_e_registra_exato(rede):
    usage = {"cost": 0.0125, "prompt_tokens": 900, "completion_tokens": 120,
             "prompt_tokens_details": {"cached_tokens": 800},
             "completion_tokens_details": {"reasoning_tokens": 60}}
    rede["fila"].append(_ok("oi", usage=usage, modelo="openai/gpt-6-luna-20260922"))
    chamadas = []
    resposta = OR.chat("openai/gpt-6-luna", usuario="u", chave="k", titulo="Teste",
                       registrar=lambda *a, **kw: chamadas.append((a, kw)),
                       ferramenta="falas_narrativa", detalhe={"etapa": "x"},
                       catalogo=SEMENTE)
    tokens = {"entrada": 900, "saida": 120, "raciocinio": 60, "cache_lida": 800}
    assert resposta["texto"] == "oi"
    assert resposta["custo"] == 0.0125 and resposta["estimado"] is False
    assert resposta["tokens"] == tokens
    assert resposta["modelo"] == "openai/gpt-6-luna-20260922"
    assert chamadas == [(("falas_narrativa", "openai/gpt-6-luna", "usd", 0.0125),
                         {"detalhe": {"etapa": "x"}, "estimado": False,
                          "tokens": tokens})]
    pedido = rede["pedidos"][0]
    assert pedido["url"] == OR.API_URL
    assert pedido["headers"]["Authorization"] == "Bearer k"
    assert pedido["headers"]["X-title"] == "Teste"
    assert pedido["timeout"] == 120


def test_chat_sem_usage_registra_estimado_sem_tokens(rede):
    rede["fila"].append(_ok("oi", usage={}))
    chamadas = []
    resposta = OR.chat("x/y", usuario="u", chave="k",
                       registrar=lambda *a, **kw: chamadas.append((a, kw)),
                       ferramenta="narrativa", detalhe="d", catalogo=SEMENTE)
    assert resposta["custo"] == 0.0 and resposta["estimado"] is True
    assert chamadas == [(("narrativa", "x/y", "usd", 0.0),
                         {"detalhe": "d", "estimado": True})]


def test_chat_registrar_que_explode_nao_derruba(rede):
    rede["fila"].append(_ok("oi"))

    def explode(*a, **kw):
        raise OSError("disco cheio")

    assert OR.chat("x/y", usuario="u", chave="k", registrar=explode,
                   ferramenta="f", catalogo=SEMENTE)["texto"] == "oi"


def test_chat_repete_em_503_e_rede_e_para_em_400(rede):
    rede["fila"] += [_http(503), urllib.error.URLError("caiu"), _ok("fim")]
    assert OR.chat("x/y", usuario="u", chave="k", catalogo=SEMENTE)["texto"] == "fim"
    assert rede["esperas"] == [2, 4]

    rede["fila"] += [_http(400, b"parametro invalido")]
    with pytest.raises(OR.ErroHTTP) as erro:
        OR.chat("x/y", usuario="u", chave="k", catalogo=SEMENTE)
    assert erro.value.codigo == 400
    assert str(erro.value) == "HTTP 400: b'parametro invalido'"
    assert rede["esperas"] == [2, 4]


def test_chat_retries_configuravel_esgota(rede):
    rede["fila"] += [_http(429), _http(429)]
    with pytest.raises(OR.ErroHTTP):
        OR.chat("x/y", usuario="u", chave="k", retries=2,
                espera=lambda i: 0.5, catalogo=SEMENTE)
    assert rede["esperas"] == [0.5]
    rede["fila"] += [urllib.error.URLError("x")]
    with pytest.raises(urllib.error.URLError):
        OR.chat("x/y", usuario="u", chave="k", retries=1, catalogo=SEMENTE)


def test_chat_erro_no_corpo_200_vira_recado(rede):
    rede["fila"].append({"error": {"message": "No endpoints found"}})
    with pytest.raises(RuntimeError) as erro:
        OR.chat("x/y", usuario="u", chave="k", catalogo=SEMENTE)
    assert "No endpoints found" in str(erro.value)


def test_endereco_lido_na_hora(rede, monkeypatch):
    monkeypatch.setenv(OR.ENV_URL, "http://gateway.local/v1/chat")
    rede["fila"].append(_ok())
    OR.chat("x/y", usuario="u", chave="k", catalogo=SEMENTE)
    assert rede["pedidos"][0]["url"] == "http://gateway.local/v1/chat"


def test_chat_sem_chave_levanta_sem_chave(monkeypatch, tmp_path):
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.setenv("DECUPAR_DOTENV", str(tmp_path / "vazio.env"))
    with pytest.raises(OR.SemChave):
        OR.chat("x/y", usuario="u", catalogo=SEMENTE)


# -------------------------------------------------------------- chat_json
ESQ = {"type": "object", "properties": {"n": {"type": "integer"}},
       "required": ["n"], "additionalProperties": False}


def test_chat_json_repete_uma_vez_mandando_o_erro(rede):
    rede["fila"] += [_ok('{"n": "dois"}', usage={"cost": 0.01}),
                     _ok('{"n": 2}', usage={"cost": 0.02})]
    chamadas, avisos = [], []
    r = OR.chat_json("openai/gpt-6-luna", ESQ, usuario="conte", dado="DADO",
                     chave="k", registrar=lambda *a, **kw: chamadas.append(a),
                     ferramenta="f", aviso=avisos.append, catalogo=SEMENTE)
    assert r["dados"] == {"n": 2}
    assert r["tentativas"] == 2 and r["custo"] == pytest.approx(0.03)
    assert len(chamadas) == 2 and avisos
    segundo = json.loads(rede["pedidos"][1]["corpo"])
    primeiro = json.loads(rede["pedidos"][0]["corpo"])
    assert segundo["messages"][:len(primeiro["messages"])] == primeiro["messages"]
    assert segundo["messages"][-2] == {"role": "assistant", "content": '{"n": "dois"}'}
    assert "$.n: esperava integer" in segundo["messages"][-1]["content"]


def test_chat_json_duas_falhas_levanta_com_custo(rede):
    rede["fila"] += [_ok("nada"), _ok('{"x": 1}')]
    with pytest.raises(OR.RespostaIlegivel) as erro:
        OR.chat_json("x/y", ESQ, usuario="u", chave="k", catalogo=SEMENTE)
    assert erro.value.tentativas == 2
    assert erro.value.custo == pytest.approx(0.025)
    assert any("falta o campo 'n'" in e for e in erro.value.erros)


def test_chat_json_sem_esquema_pede_json_object(rede):
    rede["fila"].append(_ok('{"qualquer": true}'))
    r = OR.chat_json("x/y", usuario="u", chave="k", politica=None, catalogo=SEMENTE)
    assert r["dados"] == {"qualquer": True}
    assert json.loads(rede["pedidos"][0]["corpo"])["response_format"] == {
        "type": "json_object"}


# -------------------------------------------------- chamadores legados
def test_resumo_chamar_llm_manda_o_corpo_de_sempre(rede, monkeypatch):
    from brain import resumo_evento_cli as CLI
    monkeypatch.setattr(CLI, "_chave_openrouter", lambda: "chave-resumo")
    monkeypatch.delenv(CLI.ENV_URL, raising=False)
    rede["fila"].append(_ok("{}", usage={"cost": 0.004}))
    r = CLI._chamar_llm(sistema="SIS", usuario="USU", modelo="deepseek/deepseek-v4-flash",
                        max_tokens=3000)
    assert r == {"texto": "{}", "custo": 0.004, "estimado": False}
    pedido = rede["pedidos"][0]
    assert pedido["corpo"] == json.dumps({
        "model": "deepseek/deepseek-v4-flash",
        "messages": [{"role": "system", "content": "SIS"},
                     {"role": "user", "content": "USU"}],
        "temperature": 0.3, "max_tokens": 3000,
        "response_format": {"type": "json_object"},
        "usage": {"include": True},
    }).encode()
    assert pedido["headers"]["Authorization"] == "Bearer chave-resumo"
    assert pedido["headers"]["Http-referer"] == "https://decupa.video"
    assert pedido["headers"]["X-title"] == "DECUPA.VIDEO - Resumo do evento"
    assert pedido["url"] == OR.API_URL and pedido["timeout"] == 120


def test_resumo_sem_chave_vira_sem_chave(monkeypatch):
    from brain import resumo_evento_cli as CLI

    def sem():
        raise RuntimeError("OPENROUTER_API_KEY nao encontrada")

    monkeypatch.setattr(CLI, "_chave_openrouter", sem)
    with pytest.raises(CLI.SemChave):
        CLI._chamar_llm(sistema="s", usuario="u")


def test_costura_usa_o_cliente_comum_e_registra_custo(rede, monkeypatch):
    from brain.editar import fala_costura
    from brain.narrativa import pipeline_narrativa as narrativa
    from brain.util import custos

    chamadas = []
    monkeypatch.setattr(narrativa, "_key_openrouter", lambda: "chave-costura")
    monkeypatch.setattr(custos, "registrar",
                        lambda *a, **kw: chamadas.append((a, kw)) or True)
    rede["fila"].append(_ok('ok {"ordem": ["b", "a"]}', usage={"cost": 0.003}))
    saida = fala_costura.ClienteQwenOpenRouter().selecionar_ordenar(
        [{"id": "a"}, {"id": "b"}], seed=5)
    assert saida == {"ordem": ["b", "a"]}
    corpo = json.loads(rede["pedidos"][0]["corpo"])
    assert list(corpo) == ["model", "messages", "temperature", "seed", "max_tokens",
                           "response_format", "usage"]
    assert corpo["model"] == narrativa.MODELO_QWEN
    assert corpo["temperature"] == 0 and corpo["seed"] == 5
    assert corpo["max_tokens"] == 1000
    assert rede["pedidos"][0]["url"] == narrativa.API_URL
    assert rede["pedidos"][0]["timeout"] == 180
    assert chamadas == [(("narrativa", narrativa.MODELO_QWEN, "usd", 0.003),
                         {"detalhe": "costura automática", "estimado": False})]


def test_costura_mantem_tres_tentativas_com_espera_4_8(rede, monkeypatch):
    from brain.editar import fala_costura
    from brain.narrativa import pipeline_narrativa as narrativa
    from brain.util import custos

    esperas = []
    monkeypatch.setattr(narrativa, "_key_openrouter", lambda: "k")
    monkeypatch.setattr(custos, "registrar", lambda *a, **kw: True)
    monkeypatch.setattr(fala_costura.time, "sleep", esperas.append)
    rede["fila"] += [_http(503), _ok("sem json"), _ok('{"ordem": []}')]
    assert fala_costura.ClienteQwenOpenRouter().selecionar_ordenar([], seed=1) == {
        "ordem": []}
    assert esperas == [4, 8]
    assert rede["esperas"] == []        # o cliente comum não repete (retries=1)


# ----------------------------------------------------------- grupos_fala
def test_agrupar_com_luna_schema_e_ids_saneados(rede):
    rede["fila"].append(_ok(json.dumps(
        {"grupos": [[0, 1], [1, 2], [5, 9]], "incompletas": [0, 42], "bastidor": [3]}),
        usage={"cost": 0.002}))
    chamadas = []
    takes = [{"src": "C1", "texto": "fala um"}, {"src": "C1", "texto": "fala um de novo"},
             {"src": "C2", "texto": "outra"}, {"src": "C2", "texto": "corta aí"}]
    saida = grupos_fala.agrupar(takes, registrar=lambda *a, **kw: chamadas.append((a, kw)),
                                chave="k", session_id="proj", catalogo=SEMENTE)
    assert saida == {"grupos": [[0, 1]], "incompletas": {0}, "bastidor": {3}}
    corpo = json.loads(rede["pedidos"][0]["corpo"])
    assert corpo["model"] == "openai/gpt-6-luna" and "temperature" not in corpo
    assert corpo["response_format"]["json_schema"]["schema"] == grupos_fala.ESQUEMA_GRUPOS
    assert corpo["messages"][0]["content"].startswith("TAKES:\n[")
    assert corpo["provider"]["data_collection"] == "deny"
    assert chamadas == [(("falas_grupos", "openai/gpt-6-luna", "usd", 0.002),
                         {"detalhe": "agrupar retakes", "estimado": False})]


def test_agrupar_sem_chave_ou_falha_devolve_none(rede, monkeypatch, tmp_path):
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.setenv("DECUPAR_DOTENV", str(tmp_path / "vazio.env"))
    assert grupos_fala.agrupar([{"src": "a", "texto": "x"}]) is None
    rede["fila"] += [_http(400)]
    assert grupos_fala.agrupar([{"src": "a", "texto": "x"}], chave="k",
                               aviso=lambda t: None, catalogo=SEMENTE) is None
