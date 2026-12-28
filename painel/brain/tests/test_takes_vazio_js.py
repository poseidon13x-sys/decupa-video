# -*- coding: utf-8 -*-
"""Honestidade da aba Takes: tela vazia tem que dizer POR QUE está vazia.

Antes, qualquer vazio caía na mesma frase ("Nenhum take bate com esses
filtros"), inclusive quando não havia filtro nenhum ligado — o editor lia
"perdi meu material" onde a verdade era "não tem take ainda" ou "é só o
filtro". Agora a decisão é pura: nomeia os filtros ligados e só oferece
limpar quando limpar resolve."""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
MOD = RAIZ / "extension-vibe" / "js" / "v4" / "takes-vazio.js"
TAKES_JS = RAIZ / "extension-vibe" / "js" / "v4" / "takes.js"
INDEX = RAIZ / "extension-vibe" / "index4.html"
CSS = RAIZ / "extension-vibe" / "css" / "v4.css"

HARNESS = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
const VIBE = {}; const window = { VIBE: VIBE }; window.window = window; globalThis.window = window;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});
const O = VIBE.takesVazio;
const caso = process.argv[2];

if (caso === "com-takes-visiveis") {
  assert.strictEqual(O.decidir({ visiveis: 12, totalNoAcervo: 300,
    acervosDisponiveis: 1, acervosMarcados: 1, filtros: ["close"] }), null,
    "com take na tela o painel nao explica nada");
  console.log("OK");
} else if (caso === "sem-takes") {
  const r = O.decidir({ visiveis: 0, totalNoAcervo: 0,
    acervosDisponiveis: 0, acervosMarcados: 0, filtros: [] });
  assert.strictEqual(r.tipo, "sem-takes");
  assert.strictEqual(r.limpar, false, "sem take nenhum, limpar filtro nao resolve");
  assert.ok(r.texto.indexOf("filtro") < 0, "nao pode culpar o filtro que nao existe");
  assert.ok(r.texto.indexOf("acervo") >= 0);
  console.log("OK");
} else if (caso === "filtro-zerou") {
  const r = O.decidir({ visiveis: 0, totalNoAcervo: 300,
    acervosDisponiveis: 1, acervosMarcados: 1,
    filtros: ["close", "descartados", "esconder os já usados"] });
  assert.strictEqual(r.tipo, "filtro");
  assert.strictEqual(r.limpar, true, "aqui limpar resolve em 1 clique");
  assert.ok(r.texto.indexOf("close") >= 0, "nomeia o filtro ligado");
  assert.ok(r.texto.indexOf("descartados") >= 0);
  assert.ok(r.texto.indexOf("esconder os já usados") >= 0);
  assert.ok(r.texto.indexOf("300") >= 0, "diz que o material continua la");
  assert.deepStrictEqual(r.filtros, ["close", "descartados", "esconder os já usados"]);
  console.log("OK");
} else if (caso === "sem-lote-marcado") {
  const r = O.decidir({ visiveis: 0, totalNoAcervo: 0,
    acervosDisponiveis: 3, acervosMarcados: 0, filtros: ["close"] });
  assert.strictEqual(r.tipo, "sem-lote");
  assert.strictEqual(r.limpar, false, "o problema nao e o filtro, e o lote desmarcado");
  assert.ok(r.texto.indexOf("Lotes usados") >= 0);
  console.log("OK");
} else if (caso === "busca-por-imagem") {
  const r = O.decidir({ visiveis: 0, totalNoAcervo: 300,
    acervosDisponiveis: 1, acervosMarcados: 1, filtros: [], buscaImagem: true });
  assert.strictEqual(r.tipo, "busca-imagem");
  assert.strictEqual(r.limpar, false, "limpar filtro nao sai da revisao por imagem");
  assert.ok(r.texto.indexOf("continuam") >= 0);
  console.log("OK");
} else if (caso === "vazio-sem-filtro") {
  const r = O.decidir({ visiveis: 0, totalNoAcervo: 300,
    acervosDisponiveis: 1, acervosMarcados: 1, filtros: [] });
  assert.strictEqual(r.tipo, "sem-visiveis");
  assert.strictEqual(r.limpar, false);
  assert.ok(r.texto.indexOf("filtro") < 0, "sem filtro ligado ninguem culpa o filtro");
  console.log("OK");
} else if (caso === "filtros-sujos") {
  const r = O.decidir({ visiveis: 0, totalNoAcervo: 5,
    acervosDisponiveis: 1, acervosMarcados: 1, filtros: ["  ", null, "close", ""] });
  assert.strictEqual(r.tipo, "filtro");
  assert.deepStrictEqual(r.filtros, ["close"], "nome vazio nao vira filtro fantasma");
  console.log("OK");
}
"""


def _rodar(caso):
    out = subprocess.run(["node", "-e", HARNESS, "--", str(MOD), caso],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr
    assert "OK" in out.stdout


def test_com_take_na_tela_nao_ha_mensagem():
    _rodar("com-takes-visiveis")


def test_acervo_sem_take_nenhum_nao_culpa_o_filtro():
    _rodar("sem-takes")


def test_filtro_que_zera_a_tela_se_nomeia_e_oferece_limpar():
    _rodar("filtro-zerou")


def test_lote_desmarcado_pede_o_lote_e_nao_o_limpar():
    _rodar("sem-lote-marcado")


def test_busca_por_imagem_vazia_nao_oferece_limpar_filtros():
    _rodar("busca-por-imagem")


def test_vazio_sem_filtro_ligado_nao_inventa_filtro():
    _rodar("vazio-sem-filtro")


def test_nome_de_filtro_em_branco_nao_entra_na_lista():
    _rodar("filtros-sujos")


def test_modulo_novo_e_es5_estrito():
    src = MOD.read_text(encoding="utf-8")
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_o_modulo_antes_do_consumidor():
    html = INDEX.read_text(encoding="utf-8")
    assert html.index("js/v4/takes-vazio.js") < html.index("js/v4/takes.js")


def test_aba_takes_liga_a_decisao_e_o_limpar_de_um_clique():
    src = TAKES_JS.read_text(encoding="utf-8")
    assert "VIBE.takesVazio" in src
    assert "function ctxVazio()" in src
    assert "function blocoVazio(" in src
    # a frase antiga (que culpava o filtro em TODO vazio) não pode voltar
    assert "Nenhum take bate com esses filtros" not in src
    # o mesmo gesto de limpar serve o botão do topo e o botão do vazio
    assert "function limparFiltros()" in src
    assert src.count("limparFiltros()") >= 3
    # limpar tem que apagar TAMBÉM o filtro de usados, senão o botão mente
    assert 'V.usadosFiltro = "todos"' in src
    # a explicação aparece mesmo quando existem cabeçalhos de evento na tela
    assert 'linhas.push({tipo:"vazio"' in src
    # o estilo da aba Takes mora no próprio takes.js (padrão da casa .tk-*),
    # não no v4.css
    assert ".tk-empty-limpar{" in src
    assert ".tk-grid .tk-empty{grid-column:1 / -1;}" in src
