# -*- coding: utf-8 -*-
"""Fim das "duas verdades" do acervo (decisão do editor, 31/07): o acervo nasce
no projeto, mas cada linha de "Eventos usados" mostra se ele já está guardado
na biblioteca (✓) ou só neste projeto (↥ — um clique guarda). Guardar REAPONTA
a referência do projeto pra cópia da biblioteca; a partir daí só existe uma
verdade. E "Trazer acervo…" é UM botão que SEMPRE abre a biblioteca."""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
PONTE = (RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js").read_text(encoding="utf-8")
TAKES = (RAIZ / "extension-vibe" / "js" / "v4" / "takes.js").read_text(encoding="utf-8")


def _fn(src, nome):
    ini = src.index("function " + nome)
    fim = src.index("\n  function ", ini + 10)
    return src[ini:fim]


def test_caminho_dentro_de_e_canonico():
    """A pergunta "esse manifesto mora na biblioteca?" compara caminho canônico
    (barra normal + minúsculo — NTFS não liga pra caixa). Prefixo de NOME não é
    prefixo de PASTA: "VIBE AcervosOutro" não pode contar como dentro."""
    corpo = _fn(PONTE, "caminhoDentroDe")
    harness = corpo + r"""
const assert = require("assert");
assert.ok(caminhoDentroDe("C:\\Users\\u\\Documents\\VIBE Acervos\\X\\m.json",
  "c:/users/u/documents/vibe acervos"), "caixa e barra invertida nao importam");
assert.ok(!caminhoDentroDe("C:/proj/_decupar/x/m.json", "C:/Users/u/Documents/VIBE Acervos"));
assert.ok(!caminhoDentroDe("C:/Users/u/Documents/VIBE AcervosOutro/m.json",
  "C:/Users/u/Documents/VIBE Acervos"), "prefixo de NOME nao e prefixo de PASTA");
assert.ok(caminhoDentroDe("C:/A/b", "C:/A/"), "raiz com barra final");
assert.ok(!caminhoDentroDe("", "C:/A"));
assert.ok(!caminhoDentroDe("C:/A/b", ""));
console.log("OK");
"""
    out = subprocess.run(["node", "-e", harness], capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr
    assert "OK" in out.stdout


def test_guardar_do_projeto_reaponta_a_referencia():
    """Guardar sem reapontar deixaria as duas verdades vivas (o projeto seguiria
    lendo a cópia da pasta de trabalho). O reaponte vem DEPOIS da cópia (falha
    na cópia não pode deixar a referência apontando pro que não existe), leva o
    acervo ativo junto (decupagens.movimento) e, quando o editor escolheu outro
    nome, o alias antigo reaponta também — senão vira linha órfã pro caminho
    velho."""
    corpo = _fn(PONTE, "guardarAcervoDoProjeto")
    assert "guardarNaBiblioteca(" in corpo
    assert "salvarMemoria" in corpo
    assert corpo.index("guardarNaBiblioteca(") < corpo.index("salvarMemoria")
    assert "r.manifesto" in corpo
    assert "movimento: r.manifesto" in corpo
    assert "nomeOriginal" in corpo


def test_botao_por_acervo_mostra_salvo_ou_nao():
    """Pedido literal do editor (31/07): "um botão de ícone pequeno simples com
    info ao passar o mouse" junto ao nome do acervo em Eventos usados."""
    assert "tk-ev-bib" in TAKES
    assert "acervoNaBiblioteca" in TAKES
    assert "botaoBibDoEvento(view, d)" in TAKES
    corpo = _fn(TAKES, "botaoBibDoEvento")
    # dentro do <label>: sem os dois o clique tambem marca/desmarca o evento
    assert "preventDefault" in corpo and "stopPropagation" in corpo
    assert "title" in corpo
    # os dois estados sao visiveis e distintos
    assert '"✓"' in corpo and '"↥"' in corpo


def test_guardar_da_lista_pergunta_antes_de_substituir():
    """Mesma regra do item 1.1 do QA de 20/jul: nome que já existe na biblioteca
    NUNCA substitui sem perguntar (e `incerto` também pergunta)."""
    corpo = _fn(TAKES, "guardarAcervoDaLista")
    assert "conferirNaBiblioteca" in corpo
    assert "perguntarAcervoExistente" in corpo
    assert 'info.existe !== true && info.incerto !== true' in corpo
    exec_corpo = _fn(TAKES, "executarGuardarEvento")
    assert "guardarAcervoDoProjeto" in exec_corpo
    assert "ehAtivo" in exec_corpo and "nomeOriginal" in exec_corpo
    # depois de guardar, a aba relê tudo (o ✓ acende sozinho)
    assert "VIBE.views.takes(view._container, view._ctx)" in exec_corpo


def test_ponte_exporta_o_trio():
    assert "caminhoDentroDe: caminhoDentroDe" in PONTE
    assert "acervoNaBiblioteca: acervoNaBiblioteca" in PONTE
    assert "guardarAcervoDoProjeto: guardarAcervoDoProjeto" in PONTE
