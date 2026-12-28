# -*- coding: utf-8 -*-
"""Portão ES3 dos arquivos jsx/: o Premiere recusa o ARQUIVO INTEIRO.

Incidente de 05/08/2026 que originou este teste: `jsx/midia.jsx` (Fatia 9C) usava
`final` como nome de variável e como chave de objeto literal sem aspas. `final` é
FutureReservedWord no ES3, que é a linguagem do ExtendScript — o host recusou o
arquivo inteiro com um lacônico "EvalScript error.". Como a ponte carrega
`midia.jsx` ANTES de `takes.jsx` em toda função que mexe com mídia, clicar num take
de acervo parou de abrir no Source Monitor. Provado ao vivo no host:
`var final = 1` → EvalScript error; `var caminhoFinal = 1` → ok;
`{final: 1}` → EvalScript error; `{"final": 1}` → ok (chave com aspas passa, e
`obj.final` como ACESSO também passa — só o literal e o identificador quebram).

Os testes de jsx desta suíte rodam em Node (ES6, onde `final` é um nome comum),
então nenhum deles podia pegar isso. Este portão pega.
"""

from __future__ import annotations

import re
from pathlib import Path

# ES3 §7.5.3 FutureReservedWord + palavras que só viraram usáveis no ES5.
RESERVADAS_ES3 = (
    "abstract boolean byte char class const debugger double enum export extends "
    "final float goto implements import int interface long native package private "
    "protected public short static super synchronized throws transient volatile"
).split()

RAIZ_JSX = Path(__file__).resolve().parents[2] / "jsx"


def _sem_comentarios_nem_strings(texto: str) -> list[tuple[int, str]]:
    """Devolve [(linha, conteúdo)] sem comentários e sem literais de string —
    palavra reservada DENTRO de texto ou comentário não quebra nada."""
    sem_bloco = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"),
                       texto, flags=re.S)
    saida = []
    for numero, linha in enumerate(sem_bloco.split("\n"), 1):
        limpa = re.sub(r"//[^\n]*", "", linha)
        limpa = re.sub(r'"(?:[^"\\]|\\.)*"', '""', limpa)
        limpa = re.sub(r"'(?:[^'\\]|\\.)*'", "''", limpa)
        saida.append((numero, limpa))
    return saida


def _ofensas(texto: str) -> list[str]:
    achados = []
    for numero, linha in _sem_comentarios_nem_strings(texto):
        for palavra in RESERVADAS_ES3:
            declara = re.search(r"\b(?:var|function)\s+%s\b" % palavra, linha)
            atribui = re.search(r"\b%s\s*=[^=]" % palavra, linha)
            chave = re.search(r"[{,]\s*%s\s*:" % palavra, linha)
            if declara or atribui or chave:
                como = "declaração" if declara else ("atribuição" if atribui
                                                     else "chave de objeto literal")
                achados.append("linha %d: `%s` como %s — %s"
                               % (numero, palavra, como, linha.strip()[:70]))
    return achados


def _indexof_em_array(texto: str) -> list[str]:
    """Encontra o ``Array.indexOf`` que o ExtendScript ES3 não implementa.

    ``String.indexOf`` é ES3 e aparece legitimamente em muitos JSX. A varredura
    portanto só acusa receptores que o próprio arquivo inicializa como array,
    tanto em ``var itens = []`` quanto em ``estado = {aplicados: []}``.
    """
    linhas = _sem_comentarios_nem_strings(texto)
    limpo = "\n".join(linha for _, linha in linhas)

    # Separa funções para não confundir dois ``var p`` de funções diferentes.
    funcoes = []
    for inicio in re.finditer(r"\bfunction\b[^{}]*\{", limpo):
        abre = inicio.end() - 1
        nivel = 1
        pos = abre + 1
        while pos < len(limpo) and nivel:
            if limpo[pos] == "{":
                nivel += 1
            elif limpo[pos] == "}":
                nivel -= 1
            pos += 1
        if nivel == 0:
            funcoes.append((inicio.start(), pos))

    def escopo(posicao: int) -> int:
        candidatos = [inicio for inicio, fim in funcoes
                       if inicio <= posicao < fim]
        return max(candidatos) if candidatos else -1

    arrays = set()
    for declaracao in re.finditer(
            r"\bvar\s+([A-Za-z_$][\w$]*)\s*=\s*\[", limpo):
        arrays.add((escopo(declaracao.start()), declaracao.group(1)))
    for objeto in re.finditer(
            r"\b(?:var\s+)?([A-Za-z_$][\w$]*)\s*=\s*\{([^{}]*)\}",
            limpo, flags=re.S):
        for propriedade in re.findall(
                r"\b([A-Za-z_$][\w$]*)\s*:\s*\[", objeto.group(2)):
            arrays.add((escopo(objeto.start()),
                        objeto.group(1) + "." + propriedade))

    achados = []
    for match in re.finditer(
            r"\b([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?)\.indexOf\s*\(",
            limpo):
        receptor = match.group(1)
        if (escopo(match.start()), receptor) in arrays:
            numero = limpo.count("\n", 0, match.start()) + 1
            linha = linhas[numero - 1][1]
            achados.append(
                "linha %d: `%s.indexOf` em array — %s"
                % (numero, receptor, linha.strip()[:70])
            )
    return achados


def test_nenhum_jsx_usa_palavra_reservada_do_es3():
    """Uma só ofensa derruba o arquivo inteiro no Premiere, não só a função."""
    problemas = {}
    for arquivo in sorted(RAIZ_JSX.glob("*.jsx")):
        ofensas = _ofensas(arquivo.read_text(encoding="utf-8", errors="replace"))
        if ofensas:
            problemas[arquivo.name] = ofensas
    assert not problemas, (
        "palavra reservada do ES3 em jsx/ — o ExtendScript recusa o arquivo INTEIRO "
        "com 'EvalScript error.' e todas as funções dele somem:\n"
        + "\n".join("  %s: %s" % (nome, "; ".join(lista))
                    for nome, lista in problemas.items())
        + "\n(chave de objeto pode ficar se levar aspas: {\"final\": x}; acesso obj.final é legal)"
    )


def test_o_portao_realmente_pega_o_caso_que_aconteceu():
    """Sem esta prova, um portão quebrado passaria por portão em dia."""
    como_estava = 'var final = pedido;\nreturn reg({ pedido: p, final: caminho });'
    assert len(_ofensas(como_estava)) == 2

    como_ficou = 'var caminhoFinal = pedido;\nreturn reg({ pedido: p, "final": caminho });'
    assert _ofensas(como_ficou) == []

    # acesso a propriedade é legal no ES3 e não pode ser acusado
    assert _ofensas("if (!r.final) { return r.final; }") == []
    # palavra dentro de string ou comentário também não é ofensa
    assert _ofensas('var msta = "final: " + x; // final aqui é texto') == []


def test_nenhum_jsx_usa_array_indexof_ausente_no_es3():
    problemas = {}
    for arquivo in sorted(RAIZ_JSX.glob("*.jsx")):
        ofensas = _indexof_em_array(
            arquivo.read_text(encoding="utf-8", errors="replace")
        )
        if ofensas:
            problemas[arquivo.name] = ofensas
    assert not problemas, (
        "Array.indexOf não existe no ExtendScript ES3 e vira 'EvalScript error.' "
        "depois que a função começa a executar:\n"
        + "\n".join("  %s: %s" % (nome, "; ".join(lista))
                    for nome, lista in problemas.items())
        + "\n(use um laço ES3 ou um helper explícito)"
    )


def test_portao_distingue_array_indexof_de_string_indexof():
    quebrado = (
        'var estado = { aplicados: [] };\n'
        'if (estado.aplicados.indexOf("look") < 0) { estado.aplicados.push("look"); }'
    )
    assert len(_indexof_em_array(quebrado)) == 1
    assert _indexof_em_array(
        'var nome = "grading"; if (nome.indexOf("grad") === 0) { nome = "ok"; }'
    ) == []
