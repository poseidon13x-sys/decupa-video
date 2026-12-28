# -*- coding: utf-8 -*-
"""Famílias de cena na aba Takes — MODO DE VISUALIZAÇÃO OPCIONAL.

O campo `grupo` já vinha no manifesto (decupar_pipeline grava o cena_uid) e o
painel jogava fora. Aqui ele vira um agrupamento visível — e só quando o editor
liga. O padrão continua sendo a grade de hoje: quem não liga não vê diferença.

Medido nos 13 acervos reais do editor (Documentos › VIBE Acervos, 8.023 takes de
ouro): 4.456 takes (56%) têm família; 670 famílias reúnem 2+ takes e cobrem
2.646 takes; a maior tem 85. Em 87% dos casos o id traz um nome legível da
análise de imagem ("palco-banda@1054892"); em 12% é só um número antigo e em
0,8% é um id de solitário. Daí as duas regras do rótulo: numeração honesta
("Cena 1", "Cena 2") sempre, e o nome do dado só quando o dado tem nome.

Um acervo inteiro (ACERVO LEGADO, 1.289 takes) não tem família nenhuma — é
decupagem anterior à análise de cena. Por isso o modo ligado numa tela sem
família nenhuma tem que ENSINAR, não ficar mudo.
"""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
MOD = RAIZ / "extension-vibe" / "js" / "v4" / "takes-familias.js"
TAKES_JS = RAIZ / "extension-vibe" / "js" / "v4" / "takes.js"
INDEX = RAIZ / "extension-vibe" / "index4.html"

HARNESS = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
const VIBE = {}; const window = { VIBE: VIBE }; window.window = window; globalThis.window = window;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});
const O = VIBE.takesFamilias;
const caso = process.argv[2];
function t(src, grupo) { return { src: src, "in": 0, grupo: grupo }; }

if (caso === "agrupa-e-conta") {
  // ordem de chegada preservada; famílias na ordem em que aparecem
  const r = O.agrupar([
    t("A", "palco-banda@1054892"), t("B", "salao-evento@1054763"),
    t("C", "palco-banda@1054892"), t("D", "palco-banda@1054892")
  ]);
  assert.strictEqual(r.secoes.length, 2, "duas famílias distintas");
  assert.strictEqual(r.secoes[0].id, "palco-banda@1054892");
  assert.strictEqual(r.secoes[0].itens.length, 3);
  assert.strictEqual(r.secoes[1].itens.length, 1);
  assert.deepStrictEqual(r.secoes[0].itens.map(function (x) { return x.src; }), ["A", "C", "D"],
    "dentro da família a ordem que chegou continua valendo");
  assert.strictEqual(r.comFamilia, 4);
  assert.strictEqual(r.semFamilia, 0);
  assert.strictEqual(r.aviso, null, "com família na tela o painel não explica nada");
  console.log("OK");
} else if (caso === "rotulo-honesto") {
  const r = O.agrupar([
    t("A", "palco-banda@1054892"), t("B", "131"),
    t("C", "solo-P1053893-3.2@1053893"), t("D", "salao-mesa-decorada@1054177")
  ]);
  const rot = r.secoes.map(function (s) { return s.rotulo; });
  assert.strictEqual(rot[0], "Cena 1 · palco banda", "id com nome do dado mostra o nome");
  assert.strictEqual(rot[1], "Cena 2", "número opaco não vira nome inventado");
  assert.strictEqual(rot[2], "Cena 3", "id de solitário não vira nome inventado");
  assert.strictEqual(rot[3], "Cena 4 · salao mesa decorada");
  console.log("OK");
} else if (caso === "sem-familia-vai-pro-fim") {
  const r = O.agrupar([
    t("A", null), t("B", "palco-dj@2"), t("C", ""), t("D", "palco-dj@2")
  ]);
  assert.strictEqual(r.secoes.length, 2);
  assert.strictEqual(r.secoes[0].id, "palco-dj@2", "quem tem família vem primeiro");
  const ultima = r.secoes[1];
  assert.strictEqual(ultima.id, "__sem__");
  assert.ok(ultima.rotulo.toLowerCase().indexOf("sem família") >= 0, ultima.rotulo);
  assert.deepStrictEqual(ultima.itens.map(function (x) { return x.src; }), ["A", "C"]);
  assert.strictEqual(r.comFamilia, 2);
  assert.strictEqual(r.semFamilia, 2);
  assert.strictEqual(r.aviso, null, "tem família em parte da tela: não é o caso de ensinar");
  console.log("OK");
} else if (caso === "nenhum-take-tem-familia") {
  const r = O.agrupar([t("A", null), t("B", null), t("C", "")]);
  assert.ok(r.aviso, "modo ligado e nenhuma família: a tela tem que ensinar");
  assert.ok(r.aviso.indexOf("família") >= 0);
  assert.ok(r.aviso.indexOf("Produzir ▸ Decupagem") >= 0, "diz o que fazer, não só o que falta");
  assert.strictEqual(r.secoes.length, 1, "só o balde de quem não tem família");
  assert.strictEqual(r.secoes[0].id, "__sem__");
  assert.strictEqual(r.secoes[0].itens.length, 3, "nenhum take some da tela");
  console.log("OK");
} else if (caso === "nenhum-take") {
  const r = O.agrupar([]);
  assert.deepStrictEqual(r.secoes, [], "sem take não há família nem balde");
  assert.strictEqual(r.aviso, null, "a tela vazia já é explicada por takes-vazio");
  console.log("OK");
} else if (caso === "linhas-do-grid-nao-perdem-take") {
  const itens = [t("A", "palco-dj@2"), t("B", null), t("C", "palco-dj@2"), t("D", "salao-palco@9")];
  const linhas = O.linhas(itens);
  const takes = linhas.filter(function (l) { return l.tipo === "take"; });
  assert.strictEqual(takes.length, itens.length, "todo take entra no grid");
  assert.deepStrictEqual(takes.map(function (l) { return l.take.src; }), ["A", "C", "D", "B"]);
  assert.strictEqual(linhas[0].tipo, "familia", "cada família abre com seu cabeçalho");
  assert.strictEqual(linhas[0].familia.n, 2, "o cabeçalho sabe quantos takes tem");
  const cabecalhos = linhas.filter(function (l) { return l.tipo === "familia"; });
  assert.strictEqual(cabecalhos.length, 3);
  console.log("OK");
} else if (caso === "linhas-com-aviso") {
  const linhas = O.linhas([t("A", null)]);
  assert.strictEqual(linhas[0].tipo, "aviso-familias", "o ensino vem antes do material");
  assert.ok(linhas[0].texto.indexOf("Produzir ▸ Decupagem") >= 0);
  assert.strictEqual(linhas.filter(function (l) { return l.tipo === "take"; }).length, 1);
  console.log("OK");
} else if (caso === "grupo-nao-e-string") {
  const r = O.agrupar([t("A", 131), t("B", "131"), t("C", 7)]);
  assert.strictEqual(r.secoes.length, 2, "int e string do mesmo id são a MESMA família");
  assert.strictEqual(r.secoes[0].itens.length, 2);
  console.log("OK");
}
"""

ESTADO = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
const VIBE = { views:{}, ui:{}, icons:{}, config:{}, env:{isCEP:false, fs:null},
  estado:{dados:function(){return {};}, patch:function(){}, acao:function(){}} };
const window = { VIBE: VIBE }; window.window = window;
const ctx = { window: window, console: console, JSON: JSON, Array: Array, Number: Number,
  String: String, Math: Math, Date: Date, Promise: Promise, setTimeout: setTimeout,
  clearTimeout: clearTimeout };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), ctx, {filename: process.argv[1]});
const E = VIBE.takesEstadoUI;
assert.strictEqual(E.normalizar({}).familias, false,
  "o modo NAO e o padrao: quem nunca ligou abre a aba igual a hoje");
assert.strictEqual(E.normalizar({familias: true}).familias, true, "ligado volta ligado");
assert.strictEqual(E.normalizar({familias: "sim"}).familias, false, "lixo salvo nao liga o modo");
assert.strictEqual(E.serializar({familiasModo: true}).familias, true, "o modo e persistido");
assert.strictEqual(E.serializar({}).familias, false);
console.log("OK");
"""


def _rodar(caso):
    out = subprocess.run(["node", "-e", HARNESS, "--", str(MOD), caso],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr
    assert "OK" in out.stdout


def test_familia_agrupa_preservando_a_ordem_que_chegou():
    _rodar("agrupa-e-conta")


def test_rotulo_usa_o_nome_do_dado_e_nunca_inventa_um():
    _rodar("rotulo-honesto")


def test_take_sem_familia_vai_pro_fim_e_nao_some():
    _rodar("sem-familia-vai-pro-fim")


def test_modo_ligado_sem_familia_nenhuma_ensina_o_que_fazer():
    _rodar("nenhum-take-tem-familia")


def test_lista_vazia_nao_inventa_balde_nem_aviso():
    _rodar("nenhum-take")


def test_linhas_do_grid_nao_perdem_take():
    _rodar("linhas-do-grid-nao-perdem-take")


def test_linhas_do_grid_trazem_o_aviso_antes_do_material():
    _rodar("linhas-com-aviso")


def test_id_numerico_antigo_casa_como_string_e_como_numero():
    _rodar("grupo-nao-e-string")


def test_modo_desligado_por_padrao_e_persistido_como_os_outros():
    out = subprocess.run(["node", "-e", ESTADO, "--", str(TAKES_JS)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr
    assert "OK" in out.stdout


def test_modulo_novo_e_es5_estrito():
    src = MOD.read_text(encoding="utf-8")
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_o_modulo_antes_do_consumidor():
    html = INDEX.read_text(encoding="utf-8")
    assert html.index("js/v4/takes-familias.js") < html.index("js/v4/takes.js")


def test_aba_takes_liga_o_modo_pelo_mesmo_lugar_dos_filtros():
    src = TAKES_JS.read_text(encoding="utf-8")
    assert "VIBE.takesFamilias" in src
    # o seletor entra junto dos filtros, na mesma gramática do grupo "Uso"
    assert "function construirFiltros()" in src
    assert '"tk-cenas-grupo"' in src
    assert ".tk-cenas-grupo{" in src
    # cabeçalho de família é uma linha do MESMO grid virtual (nada de tela nova)
    assert "function cabecalhoFamilia(" in src
    assert '.tipo === "familia"' in src
    assert '.tipo === "aviso-familias"' in src
    assert ".tk-familia-head{" in src
    # o layout de hoje continua o padrão: sem o modo, o grid é o de sempre
    assert "V.familiasModo" in src


def test_o_modo_nao_mexe_no_cartao_nem_na_secao_de_evento():
    src = TAKES_JS.read_text(encoding="utf-8")
    # a seção por evento continua sendo a chave primária do grid
    assert "var secoes = eventosSecoes(V.eventosDescritores, V.lista)" in src
    assert 'linhas.push({tipo:"cabecalho",secao:secoes[s]});' in src
