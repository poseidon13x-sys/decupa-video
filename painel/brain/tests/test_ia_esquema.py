# -*- coding: utf-8 -*-
"""brain/ia/esquema.py — subconjunto de JSON Schema que o motor usa."""
import pytest

from brain.ia import esquema

GRUPOS = {
    "type": "object",
    "properties": {
        "grupos": {"type": "array", "maxItems": 3,
                   "items": {"type": "array", "minItems": 2,
                             "items": {"type": "integer", "minimum": 0, "maximum": 9}}},
        "tom": {"type": "string", "enum": ["neutro", "emocionado"]},
        "nota": {"type": "number", "minimum": 0, "maximum": 10},
        "titulo": {"type": "string", "maxLength": 5},
        "opcional": {"type": ["string", "null"]},
    },
    "required": ["grupos", "tom"],
    "additionalProperties": False,
}


def test_dado_valido_passa():
    dado = {"grupos": [[0, 1], [3, 4, 5]], "tom": "neutro", "nota": 7.5,
            "titulo": "abc", "opcional": None}
    assert esquema.erros(dado, GRUPOS) == []
    assert esquema.valido(dado, GRUPOS)
    assert esquema.exigir(dado, GRUPOS) is dado


@pytest.mark.parametrize(("dado", "pedaco"), [
    ({"tom": "neutro"}, "falta o campo 'grupos'"),
    ({"grupos": [], "tom": "bravo"}, "fora de"),
    ({"grupos": [[0]], "tom": "neutro"}, "mínimo 2"),
    ({"grupos": [[0, 1]] * 4, "tom": "neutro"}, "máximo 3"),
    ({"grupos": [[0, 12]], "tom": "neutro"}, "acima do máximo"),
    ({"grupos": [[-1, 2]], "tom": "neutro"}, "abaixo do mínimo"),
    ({"grupos": [], "tom": "neutro", "extra": 1}, "campo não previsto"),
    ({"grupos": [], "tom": "neutro", "titulo": "longo demais"}, "máximo 5"),
    ({"grupos": "x", "tom": "neutro"}, "esperava array"),
    ({"grupos": [["1", 2]], "tom": "neutro"}, "esperava integer"),
])
def test_cada_regra_reprova_com_caminho(dado, pedaco):
    lista = esquema.erros(dado, GRUPOS)
    assert lista and any(pedaco in e for e in lista), lista
    assert all(e.startswith("$") for e in lista)


def test_bool_nao_e_numero_nem_inteiro():
    assert esquema.erros(True, {"type": "integer"})
    assert esquema.erros(False, {"type": "number"})
    assert esquema.erros(3, {"type": "integer"}) == []
    assert esquema.erros(3.0, {"type": "integer"}) == []
    assert esquema.erros(3.5, {"type": "integer"})


def test_additional_properties_com_esquema():
    esq = {"type": "object", "additionalProperties": {"type": "number"}}
    assert esquema.erros({"a": 1, "b": 2.5}, esq) == []
    assert esquema.erros({"a": "x"}, esq)


def test_exigir_levanta_erro_com_lista():
    with pytest.raises(esquema.ErroEsquema) as erro:
        esquema.exigir({}, GRUPOS)
    assert len(erro.value.erros) == 2
    assert "grupos" in str(erro.value)
