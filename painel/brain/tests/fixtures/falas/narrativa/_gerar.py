# -*- coding: utf-8 -*-
"""Gera a fixture da narrativa pela CLI REAL (`brain/falas/narrativa_cli.py`) em
`--seco` (IA falsa determinística, sem rede, sem custo), sobre o lote SINTÉTICO
`../manifesto_lote_v2.json` — nada de cliente.

`py -3.12 brain/tests/fixtures/falas/narrativa/_gerar.py` reescreve, nesta pasta:
  plano.json             o plano como o PAINEL o deixa depois da conversa (estados ★/✕,
                         histórico, respostas da rodada 1, propostaAtual)
  analise.json           `analisar`
  perguntas-r1.json      `perguntar --rodada 1`
  proposta-1.json        `montar --versao 1`
  proposta-2.json        `montar --versao 2 --pedido "tira o Bruno"` (com `mudou`)
  proposta-diretor.json  `montar --versao 1 --contexto-diretor {...}` (blocos 50/30/20,
                         música 14 s − folga 2 s)

Roteiro da conversa (o que o painel faria): o livro nasce do manifesto v2, o
editor dá nome às 3 pessoas (Ana, Bruno, Carla — fictícios), cria o plano, a IA
lê, pergunta, o editor responde a rodada 1 (duração = a 1ª opção; o resto «decida
por mim»), a IA monta a v1, o editor marca ✕ uma fala e pede «tira o Bruno», a IA
monta a v2. O caminho da pasta temporária vira `C:/PROJETO_EXEMPLO` nos arquivos
(`PASTA_EXEMPLO`); os campos `criadoEm` ficam como a CLI gravou (os testes que
comparam ignoram-nos).
"""
from __future__ import annotations

import contextlib
import io
import json
import os
import shutil
import sys
import tempfile

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.abspath(os.path.join(AQUI, "..", "..", "..", "..", ".."))
if RAIZ not in sys.path:
    sys.path.insert(0, RAIZ)

from brain.falas import livro as LIVRO  # noqa: E402
from brain.falas import narrativa_cli as CLI  # noqa: E402

MANIFESTO = os.path.join(AQUI, "..", "manifesto_lote_v2.json")
PASTA_EXEMPLO = "C:/PROJETO_EXEMPLO"
NID = "narrativa-exemplo"
NOMES = ("Ana", "Bruno", "Carla")
ARQUIVOS = ("plano.json", "analise.json", "perguntas-r1.json", "proposta-1.json",
            "proposta-2.json", "proposta-diretor.json")
CONTEXTO_DIRETOR = {"musica_s": 14.0, "folga_s": 2.0, "batidas_s": [0.0, 3.5, 7.0, 10.5],
                    "blocos": [{"nome": "Abertura", "peso_pct": 50},
                               {"nome": "Meio", "peso_pct": 30},
                               {"nome": "Fecho", "peso_pct": 20}],
                    "origem": "diretor"}
PEDIDO_V2 = "tira o Bruno"


def montar_pasta(pasta):
    """Livro de falas do lote v2 + nomes das pessoas (gesto do editor)."""
    lote = os.path.join(pasta, "lotes", "L2")
    os.makedirs(os.path.join(lote, "analise_fala", "transcripts"))
    shutil.copy(MANIFESTO, os.path.join(lote, "DECUPADO_FALA_manifest.json"))
    LIVRO.publicar(pasta, "lote", os.path.join(lote, "DECUPADO_FALA_manifest.json"), lote="L2",
                   rotulo="v2")
    pessoas = []
    for t in LIVRO.trechos(pasta):
        if t["pessoaId"] not in pessoas:
            pessoas.append(t["pessoaId"])
    for pid, nome in zip(pessoas, NOMES):
        LIVRO.renomear_pessoa(pasta, pid, nome)
    return LIVRO.trechos(pasta)


def plano_inicial():
    return {"schema": 1, "id": NID, "criadoEm": "2026-09-25T10:00:00", "acervo": "",
            "entradaId": "", "alvo_s": None, "tolerancia_s": 1.0, "uso": None,
            "perfil": "natural",
            "modelos": {"grosso": "openai/gpt-6-luna", "forte": "anthropic/claude-opus-5.5",
                        "juiz": "typesafe/jev-1.13"},
            "estados": {}, "historico": [], "respostas": [], "propostaAtual": None}


def gravar_plano(caminho, plano):
    with open(caminho, "w", encoding="utf-8") as fh:
        json.dump(plano, fh, ensure_ascii=False, indent=1)


def rodar_com_linhas(*args):
    """A CLI real, em processo -> (RESUMO da última linha como dict, linhas do stdout)."""
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        codigo = CLI.main([str(x) for x in args])
    linhas = buf.getvalue().strip().splitlines()
    assert codigo == 0 and linhas and linhas[-1].startswith("RESUMO "), linhas[-1:]
    return json.loads(linhas[-1][len("RESUMO "):]), linhas


def rodar(*args):
    """A CLI real, em processo; devolve o RESUMO (última linha) como dict."""
    return rodar_com_linhas(*args)[0]


def conversa(pasta):
    """Roda a conversa inteira em `pasta`; devolve {arquivo: caminho} e os RESUMOs."""
    trechos = montar_pasta(pasta)
    pasta_n = os.path.join(pasta, "falas", "narrativas", NID)
    os.makedirs(pasta_n)
    plano_p = os.path.join(pasta_n, "plano.json")
    plano = plano_inicial()
    gravar_plano(plano_p, plano)
    base = ["--pasta", pasta, "--plano", plano_p, "--seco"]
    resumos = {}
    resumos["analisar"] = rodar("analisar", *base)
    plano["historico"].append({"papel": "ia", "tipo": "leu", "rodada": 0, "ref": "analise.json"})
    resumos["perguntar"] = rodar("perguntar", *(base + ["--rodada", "1"]))
    plano["historico"].append({"papel": "ia", "tipo": "perguntas", "rodada": 1,
                               "ref": "perguntas-r1.json"})
    with open(os.path.join(pasta_n, "perguntas-r1.json"), encoding="utf-8") as fh:
        perg = json.load(fh)
    resp = []
    for q in perg["questions"]:
        if q["id"] == "duracao":
            resp.append({"id": q["id"], "escolhas": [q["options"][0]["label"]]})
        else:
            resp.append({"id": q["id"], "escolhas": [], "decidaPorMim": True})
    plano["respostas"].append({"rodada": 1, "respostas": resp})
    plano["historico"].append({"papel": "eu", "tipo": "resposta", "rodada": 1})
    gravar_plano(plano_p, plano)
    resumos["montar1"] = rodar("montar", *(base + ["--versao", "1"]))
    plano["historico"].append({"papel": "ia", "tipo": "proposta", "rodada": 1,
                               "ref": "proposta-1.json"})
    plano["propostaAtual"] = 1
    # ✕ numa fala que ficou de fora da v1 não muda nada; ✕ na versão com hesitação
    variacao = [t["id"] for t in trechos if t.get("pilha") == "variacao"]
    if variacao:
        plano["estados"][variacao[0]] = "fora"
    plano["historico"].append({"papel": "eu", "tipo": "texto", "rodada": 1, "texto": PEDIDO_V2})
    gravar_plano(plano_p, plano)
    resumos["montar2"] = rodar("montar", *(base + ["--versao", "2", "--pedido", PEDIDO_V2]))
    plano["historico"].append({"papel": "ia", "tipo": "proposta", "rodada": 1,
                               "ref": "proposta-2.json"})
    plano["propostaAtual"] = 2
    gravar_plano(plano_p, plano)
    diretor = os.path.join(pasta_n, "proposta-diretor.json")
    resumos["diretor"] = rodar("montar", *(base + [
        "--versao", "1", "--contexto-diretor", json.dumps(CONTEXTO_DIRETOR), "--saida", diretor]))
    return dict((nome, os.path.join(pasta_n, nome)) for nome in ARQUIVOS), resumos


def anonimizar_caminho(texto, pasta):
    """Troca o caminho da pasta temporária por PASTA_EXEMPLO (as três grafias)."""
    absol = os.path.abspath(pasta)
    for grafia in (absol.replace("\\", "/"), absol, absol.replace("\\", "\\\\")):
        texto = texto.replace(grafia, PASTA_EXEMPLO)
    return texto


def gerar(destino=AQUI, base_tmp=None):
    pasta = tempfile.mkdtemp(prefix="narrativa_fix_", dir=base_tmp)
    try:
        arquivos, resumos = conversa(pasta)
        for nome, caminho in arquivos.items():
            with open(caminho, encoding="utf-8") as fh:
                dado = json.load(fh)
            texto = json.dumps(dado, ensure_ascii=False, indent=1)
            texto = anonimizar_caminho(texto, pasta)
            with open(os.path.join(destino, nome), "w", encoding="utf-8", newline="\n") as fh:
                fh.write(texto + "\n")
        return resumos
    finally:
        shutil.rmtree(pasta, ignore_errors=True)


if __name__ == "__main__":
    r = gerar()
    for k, v in r.items():
        print(k, v.get("estado"), v.get("saida", "")[-40:], v.get("mudou", ""))
