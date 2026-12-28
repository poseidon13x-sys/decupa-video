# -*- coding: utf-8 -*-
"""Import de mídia nunca cai na RAIZ do projeto do cliente.

Três rotas despejavam arquivos direto em `app.project.rootItem` — o projeto do
editor virava uma lista solta de mídia misturada com o trabalho dele. A casa já
tinha a convenção de bin (`VIBE ▸ ...`, `DECUPAGEM`) em todas as rotas vizinhas;
essas três só não a seguiam.

Este teste é o que impede a regressão voltar: qualquer `importFiles` novo que
aponte pra raiz derruba a suíte. Caso legítimo (se um dia existir) se libera
UM A UM com o marcador `import-na-raiz-ok:` e o motivo — nunca afrouxando a
varredura inteira.
"""

from __future__ import annotations

import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]

# raízes varridas. `helper-uxp/fonte/` fica de fora de propósito: são sondas de spike da
# migração UXP, não código que roda no painel do cliente.
ALVOS = sorted(RAIZ.glob("jsx/*.jsx")) + sorted((RAIZ / "extension-vibe" / "js").rglob("*.js"))

MARCADOR_EXCECAO = "import-na-raiz-ok:"

# 3º argumento de importFiles(paths, suppressUI, targetBin, asNumberedStills)
_RAIZ_LITERAL = re.compile(r"\brootItem\b")
_RAIZ_APELIDO = {"root", "raiz", "rootI", "raizProjeto"}


def _args_de_chamadas(texto, nome="importFiles"):
    """[(offset, [arg, ...])] de cada chamada, com parênteses balanceados."""
    saida = []
    for m in re.finditer(re.escape(nome) + r"\s*\(", texto):
        i, prof, arg, args = m.end(), 1, [], []
        while i < len(texto) and prof > 0:
            ch = texto[i]
            if ch in "([{":
                prof += 1
            elif ch in ")]}":
                prof -= 1
                if prof == 0:
                    break
            if prof == 1 and ch == ",":
                args.append("".join(arg).strip())
                arg = []
            else:
                arg.append(ch)
            i += 1
        args.append("".join(arg).strip())
        saida.append((m.start(), args))
    return saida


def _linha_de(texto, offset):
    return texto.count("\n", 0, offset) + 1


def _ofensas(texto, nome_arquivo=""):
    achados = []
    linhas = texto.split("\n")
    for offset, args in _args_de_chamadas(texto):
        if len(args) < 3:
            continue
        destino = args[2]
        if not (_RAIZ_LITERAL.search(destino) or destino in _RAIZ_APELIDO):
            continue
        n = _linha_de(texto, offset)
        # exceção explícita: marcador na própria linha ou nas 3 acima
        janela = "\n".join(linhas[max(0, n - 4):n])
        if MARCADOR_EXCECAO in janela:
            continue
        achados.append("%slinha %d: importFiles(..., %s, ...)"
                       % (nome_arquivo + " " if nome_arquivo else "", n, destino))
    return achados


def test_o_teste_realmente_pega_o_caso_que_aconteceu():
    """Sem esta prova, um scanner quebrado passaria por scanner em dia."""
    ruim = "app.project.importFiles(arqs, 1, app.project.rootItem, 0);"
    assert len(_ofensas(ruim)) == 1

    ruim2 = "if (!app.project.importFiles([String(xmlPath)], true, root, false)) {"
    assert len(_ofensas(ruim2)) == 1, "apelido `root` tem que contar como raiz"

    bom = "app.project.importFiles(arqs, 1, bin, 0);"
    assert _ofensas(bom) == []

    bom2 = 'app.project.importFiles([String(f.fsName)], 1, _prBin("DECUPAGEM"), 0);'
    assert _ofensas(bom2) == [], "vírgula dentro de parênteses aninhados confundiu o parser"

    liberado = ("// import-na-raiz-ok: motivo de verdade\n"
                "app.project.importFiles(a, 1, app.project.rootItem, 0);")
    assert _ofensas(liberado) == [], "o marcador de exceção não liberou a linha"


def test_nenhuma_rota_importa_na_raiz_do_projeto():
    problemas = []
    for arq in ALVOS:
        texto = arq.read_text(encoding="utf-8", errors="replace")
        if "importFiles" not in texto:
            continue
        problemas += _ofensas(texto, arq.relative_to(RAIZ).as_posix())
    assert not problemas, (
        "importFiles apontando pra RAIZ do projeto do cliente — a mídia tem que "
        "cair numa bin (use importarOrganizado):\n  " + "\n  ".join(problemas)
    )


# ---------------- helper único ----------------
INICIO = "/* ---8<--- importarOrganizado (copia canonica; nao edite so uma) ---8<--- */"
FIM = "/* ---8<--- fim importarOrganizado ---8<--- */"

CONSUMIDORES = ["jsx/criar_sequencia.jsx", "jsx/preparar.jsx", "jsx/livre.jsx"]


def _bloco(arq: Path):
    texto = arq.read_text(encoding="utf-8", errors="replace")
    if INICIO not in texto or FIM not in texto:
        return None
    return texto.split(INICIO, 1)[1].split(FIM, 1)[0]


def test_as_tres_rotas_carregam_o_helper():
    faltando = [c for c in CONSUMIDORES if _bloco(RAIZ / c) is None]
    assert not faltando, (
        "sem o bloco canônico de importarOrganizado em: " + ", ".join(faltando)
    )


def test_o_helper_e_um_so_texto_nas_tres_copias():
    """Cada `$.evalFile` carrega SÓ um arquivo (regra da casa registrada no
    cabeçalho do livre.jsx), então o helper vive copiado. Este teste é o que faz
    as cópias serem UMA — se alguém corrigir um bug em só uma, a suíte acusa."""
    blocos = {c: _bloco(RAIZ / c) for c in CONSUMIDORES}
    if any(b is None for b in blocos.values()):
        return   # o teste acima já acusa
    distintos = set(blocos.values())
    assert len(distintos) == 1, (
        "as cópias de importarOrganizado divergiram entre: "
        + ", ".join(CONSUMIDORES)
    )


def test_o_helper_nunca_desiste_pra_raiz():
    """Se a bin não puder ser criada, o helper FALHA — não cai na raiz calado
    (regra da casa: nada de sucesso falso)."""
    bloco = _bloco(RAIZ / "jsx" / "preparar.jsx") or ""
    for chamada in _args_de_chamadas(bloco):
        args = chamada[1]
        if len(args) >= 3:
            assert not _RAIZ_LITERAL.search(args[2]) and args[2] not in _RAIZ_APELIDO, (
                "o próprio helper importa na raiz: %r" % args[2]
            )
    assert "return false" in bloco, (
        "o helper não tem saída de falha explícita quando a bin não sai"
    )
