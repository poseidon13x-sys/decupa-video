# -*- coding: utf-8 -*-
"""Validador mínimo de JSON Schema (subconjunto usado pelo motor).

O pacote `jsonschema` NÃO está nos locks do runtime, então o motor valida as
respostas estruturadas da IA com este subconjunto:

  type (string ou lista; "integer" e "number" recusam bool), properties,
  required, additionalProperties (bool ou esquema), enum, const, items,
  minItems, maxItems, minimum, maximum, minLength, maxLength.

Palavras que não estão na lista são ignoradas (não reprovam). O mesmo esquema
vai para a API em `response_format.json_schema` — por isso fique no subconjunto
que o modo `strict` da OpenAI aceita: todo campo em `required` e
`additionalProperties: false`.
"""

_TIPOS = {
    "object": lambda v: isinstance(v, dict),
    "array": lambda v: isinstance(v, list),
    "string": lambda v: isinstance(v, str),
    "boolean": lambda v: isinstance(v, bool),
    "null": lambda v: v is None,
    "integer": lambda v: (isinstance(v, int) and not isinstance(v, bool)) or (
        isinstance(v, float) and not isinstance(v, bool) and v.is_integer()),
    "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
}


class ErroEsquema(ValueError):
    """O dado não bate com o esquema. `erros` traz a lista legível."""

    def __init__(self, erros):
        self.erros = list(erros)
        super().__init__("; ".join(self.erros[:8]) or "dado fora do esquema")


def _tipo_ok(valor, tipo):
    tipos = tipo if isinstance(tipo, list) else [tipo]
    for nome in tipos:
        teste = _TIPOS.get(nome)
        if teste is None or teste(valor):
            return True
    return False


def _nome_tipo(valor):
    if valor is None:
        return "null"
    if isinstance(valor, bool):
        return "boolean"
    if isinstance(valor, dict):
        return "object"
    if isinstance(valor, list):
        return "array"
    if isinstance(valor, str):
        return "string"
    if isinstance(valor, (int, float)):
        return "number"
    return type(valor).__name__


def _validar(valor, esq, caminho, erros):
    if not isinstance(esq, dict):
        return
    if "type" in esq and not _tipo_ok(valor, esq["type"]):
        erros.append("%s: esperava %s, veio %s" % (caminho, esq["type"], _nome_tipo(valor)))
        return
    if "const" in esq and valor != esq["const"]:
        erros.append("%s: esperava %r" % (caminho, esq["const"]))
    if "enum" in esq and valor not in esq["enum"]:
        erros.append("%s: %r fora de %r" % (caminho, valor, esq["enum"]))
    numero = isinstance(valor, (int, float)) and not isinstance(valor, bool)
    if numero and "minimum" in esq and valor < esq["minimum"]:
        erros.append("%s: %r abaixo do mínimo %r" % (caminho, valor, esq["minimum"]))
    if numero and "maximum" in esq and valor > esq["maximum"]:
        erros.append("%s: %r acima do máximo %r" % (caminho, valor, esq["maximum"]))
    if isinstance(valor, str):
        if "maxLength" in esq and len(valor) > esq["maxLength"]:
            erros.append("%s: texto com %d caracteres (máximo %d)"
                         % (caminho, len(valor), esq["maxLength"]))
        if "minLength" in esq and len(valor) < esq["minLength"]:
            erros.append("%s: texto com %d caracteres (mínimo %d)"
                         % (caminho, len(valor), esq["minLength"]))
    if isinstance(valor, list):
        if "minItems" in esq and len(valor) < esq["minItems"]:
            erros.append("%s: %d itens (mínimo %d)" % (caminho, len(valor), esq["minItems"]))
        if "maxItems" in esq and len(valor) > esq["maxItems"]:
            erros.append("%s: %d itens (máximo %d)" % (caminho, len(valor), esq["maxItems"]))
        itens = esq.get("items")
        if isinstance(itens, dict):
            for i, item in enumerate(valor):
                _validar(item, itens, "%s[%d]" % (caminho, i), erros)
    if isinstance(valor, dict):
        props = esq.get("properties") or {}
        for nome in esq.get("required") or []:
            if nome not in valor:
                erros.append("%s: falta o campo %r" % (caminho, nome))
        extra = esq.get("additionalProperties", True)
        for nome, sub in valor.items():
            filho = "%s.%s" % (caminho, nome)
            if nome in props:
                _validar(sub, props[nome], filho, erros)
            elif extra is False:
                erros.append("%s: campo não previsto %r" % (caminho, nome))
            elif isinstance(extra, dict):
                _validar(sub, extra, filho, erros)


def erros(dado, esquema):
    """Lista de erros legíveis (vazia = válido)."""
    saida = []
    _validar(dado, esquema, "$", saida)
    return saida


def valido(dado, esquema):
    return not erros(dado, esquema)


def exigir(dado, esquema):
    """Devolve o dado ou levanta `ErroEsquema`."""
    lista = erros(dado, esquema)
    if lista:
        raise ErroEsquema(lista)
    return dado
