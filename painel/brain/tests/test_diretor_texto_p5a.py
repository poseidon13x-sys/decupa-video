"""Contratos P5-A: entender texto sem deixar argumento livre chegar ao Diretor."""
import json
import uuid

import pytest

from brain.editar import diretor_texto as DT


CARLOS = "11111111-1111-4111-8111-111111111111"
OUTRO_CARLOS = "22222222-2222-4222-8222-222222222222"
ERICA = "33333333-3333-4333-8333-333333333333"


def _manifesto(assuntos):
    return {"anotacoes": {"assuntos_nomeados": assuntos}}


def _assunto(nome, tipo="parecido", decisoes=("aprovado",)):
    return {"nome": nome, "tipo": tipo,
            "ocorrencias": [{"decisao": decisao} for decisao in decisoes]}


def _selecionados(*pares):
    return [{"id": evento, "man": manifesto} for evento, manifesto in pares]


def _receita(assuntos=None, **trocas):
    receita = {
        "corte": "formatura", "fala": "camada", "efeitos": ["flash"],
        "ousadia": "equilibrada", "cronologico": False,
        "assuntos": assuntos or [],
    }
    receita.update(trocas)
    return {"grupo": "entendi", "receita": receita}


def test_catalogo_fechado_tem_somente_as_opcoes_aprovadas():
    catalogo = DT.catalogo_fechado()

    assert catalogo == {
        "corte": ["regras", "festa_eletronica", "formatura", "emocional", "nicho"],
        "fala": ["off", "camada", "espinha"],
        "efeitos": ["flash", "bounce", "glitch", "flicker"],
        "ousadia": ["segura", "equilibrada", "ousada"],
        "cronologico": [False, True],
        "uso_assunto": ["priorizar", "somente"],
    }


def test_pedido_valido_recebe_catalogo_e_dicionario_e_devolve_so_ids():
    selecionados = _selecionados(("evento-1", _manifesto({
        CARLOS: _assunto("Carlos", decisoes=("aprovado", "aprovado", "rejeitado")),
    })))
    recebido = []

    def llm(prompt):
        recebido.append(json.loads(prompt))
        return json.dumps(_receita([{"id": CARLOS, "uso": "priorizar"}]))

    resultado = DT.interpretar_pedido("Quero uma formatura com Carlos", selecionados, llm)

    assert resultado == {"grupo": "entendi", "receita": {
        "corte": "formatura", "fala": "camada", "efeitos": ["flash"],
        "ousadia": "equilibrada", "cronologico": False,
        "assuntos": [{"id": CARLOS, "uso": "priorizar"}],
    }}
    assert recebido[0]["catalogo"]["efeitos"] == ["flash", "bounce", "glitch", "flicker"]
    assert recebido[0]["assuntos"] == [{"id": CARLOS, "nome": "Carlos", "tipo": "parecido",
                                          "evento": "evento-1", "qtd_aprovada": 2}]


def test_glow_para_antes_do_llm_com_resposta_honesta():
    resultado = DT.interpretar_pedido("Quero glow no clímax", [],
                                      lambda _prompt: pytest.fail("Glow não chama LLM"))

    assert resultado == {"grupo": "nao_consigo_ainda", "codigo": "efeito_nao_disponivel"}


@pytest.mark.parametrize("receita", [
    _receita(efeitos=["glow"]),
    _receita(corte="receita_inventada"),
])
def test_efeito_ou_receita_inventados_sao_recusados_antes_do_diretor(receita, monkeypatch):
    from brain.editar import diretor

    monkeypatch.setattr(diretor, "plano_generativo",
                        lambda *args, **kwargs: pytest.fail("planejador não pode ser chamado"))
    resultado = DT.interpretar_pedido("Pedido comum", [], lambda _prompt: json.dumps(receita))

    assert resultado == {"grupo": "nao_consigo_ainda", "codigo": "resposta_invalida"}


def test_uuid_inventado_e_duplicado_sao_recusados_deterministicamente():
    selecionados = _selecionados(("evento-1", _manifesto({CARLOS: _assunto("Carlos")})))
    inventado = str(uuid.uuid4())
    for assuntos in ([{"id": inventado, "uso": "somente"}],
                     [{"id": CARLOS, "uso": "somente"}, {"id": CARLOS, "uso": "priorizar"}]):
        resultado = DT.interpretar_pedido("Pedido", selecionados,
                                          lambda _prompt, assuntos=assuntos: json.dumps(_receita(assuntos)))
        assert resultado == {"grupo": "nao_consigo_ainda", "codigo": "resposta_invalida"}


def test_dicionario_usa_so_manifestos_selecionados_e_ocorrencias_aprovadas():
    selecionados = _selecionados(
        ("evento-1", _manifesto({CARLOS: _assunto("Carlos", decisoes=("aprovado", "rejeitado"))})),
    )

    assert DT.dicionario_assuntos(selecionados) == [
        {"id": CARLOS, "nome": "Carlos", "tipo": "parecido", "evento": "evento-1", "qtd_aprovada": 1}
    ]


def test_assunto_malformado_e_ignorado_com_aviso_sem_desligar_os_validos(capsys):
    selecionados = _selecionados(("evento-1", _manifesto({
        CARLOS: _assunto("Carlos"),
        "id-quebrado": _assunto("Dado antigo"),
    })))
    chamadas = []

    resultado = DT.interpretar_pedido(
        "Quero o Carlos", selecionados,
        lambda prompt: chamadas.append(json.loads(prompt)) or json.dumps(
            _receita([{"id": CARLOS, "uso": "priorizar"}]))
    )

    assert resultado["grupo"] == "entendi"
    assert [assunto["id"] for assunto in chamadas[0]["assuntos"]] == [CARLOS]
    aviso = capsys.readouterr().out
    assert "AVISO" in aviso and "1 assunto" in aviso and "demais" in aviso


def test_mesmo_uuid_em_dois_eventos_nao_vira_ambiguidade_nem_corrupcao():
    selecionados = _selecionados(
        ("evento-1", _manifesto({CARLOS: _assunto("Carlos")})),
        ("evento-2", _manifesto({CARLOS: _assunto("Carlos", decisoes=("aprovado", "aprovado"))})),
    )
    chamadas = []
    resultado = DT.interpretar_pedido(
        "Quero o Carlos", selecionados,
        lambda prompt: chamadas.append(prompt) or json.dumps(_receita([{"id": CARLOS, "uso": "priorizar"}]))
    )

    assert resultado["grupo"] == "entendi"
    assert len(chamadas) == 1
    assert DT.dicionario_assuntos(selecionados) == [
        {"id": CARLOS, "nome": "Carlos", "tipo": "parecido", "evento": "evento-1", "qtd_aprovada": 1},
        {"id": CARLOS, "nome": "Carlos", "tipo": "parecido", "evento": "evento-2", "qtd_aprovada": 2},
    ]


def test_nome_curto_nao_casa_dentro_de_outra_palavra():
    ana1 = "55555555-5555-4555-8555-555555555555"
    ana2 = "66666666-6666-4666-8666-666666666666"
    selecionados = _selecionados(
        ("evento-1", _manifesto({ana1: _assunto("Ana")})),
        ("evento-2", _manifesto({ana2: _assunto("ANA")})),
    )
    chamadas = []

    resultado = DT.interpretar_pedido(
        "Quero uma cabana emocional", selecionados,
        lambda prompt: chamadas.append(prompt) or json.dumps(_receita())
    )

    assert resultado["grupo"] == "entendi"
    assert len(chamadas) == 1


def test_dois_carlos_pedem_confirmacao_sem_escolha_silenciosa():
    selecionados = _selecionados(
        ("evento-1", _manifesto({CARLOS: _assunto("Carlos")})),
        ("evento-2", _manifesto({OUTRO_CARLOS: _assunto("cArLoS")})),
    )

    resultado = DT.interpretar_pedido("Quero o Carlos", selecionados,
                                      lambda _prompt: pytest.fail("ambiguidade não chama LLM"))

    assert resultado == {"grupo": "preciso_confirmar", "assuntos": [
        {"id": CARLOS, "nome": "Carlos", "tipo": "parecido", "evento": "evento-1", "qtd_aprovada": 1},
        {"id": OUTRO_CARLOS, "nome": "cArLoS", "tipo": "parecido", "evento": "evento-2", "qtd_aprovada": 1},
    ]}


def test_nome_unicode_casefold_ambigua_pede_confirmacao_sem_llm():
    outra_erica = "44444444-4444-4444-8444-444444444444"
    selecionados = _selecionados(
        ("evento-1", _manifesto({ERICA: _assunto("Érica")})),
        ("evento-2", _manifesto({outra_erica: _assunto("ÉRICA")})),
    )

    resultado = DT.interpretar_pedido("Quero a éRiCa", selecionados,
                                      lambda _prompt: pytest.fail("ambiguidade não chama LLM"))

    assert resultado["grupo"] == "preciso_confirmar"
    assert [assunto["id"] for assunto in resultado["assuntos"]] == [ERICA, outra_erica]


def test_resposta_llm_malformada_e_recusada():
    selecionados = _selecionados(("evento-1", _manifesto({ERICA: _assunto("Érica")})))
    chamada = []

    def llm(prompt):
        chamada.append(json.loads(prompt))
        return "{não é JSON"

    resultado = DT.interpretar_pedido("Quero a Érica", selecionados, llm)

    assert chamada[0]["assuntos"][0]["nome"] == "Érica"
    assert resultado == {"grupo": "nao_consigo_ainda", "codigo": "resposta_invalida"}
