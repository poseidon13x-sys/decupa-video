# -*- coding: utf-8 -*-
"""Honestidade da aba Fala: tela vazia tem que dizer POR QUE está vazia.

O editor nomeou este caso na triagem: a Fala só dizia "Nenhum arquivo marcado".
Nem o que fazer, nem por quê. E o vazio dos resultados repetia o defeito que o
bloco 2 achou na aba Takes: uma frase que culpava "estes filtros" servia
também para "não transcrevi ainda" e para "transcrevi e não tinha voz".

Módulo PURO: recebe o retrato da tela e devolve a frase certa, com o próximo
gesto — e só oferece limpar filtro quando limpar resolve.
"""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
MOD = RAIZ / "extension-vibe" / "js" / "v4" / "fala-vazio.js"
FALA_UI = RAIZ / "extension-vibe" / "js" / "v4" / "fala-ui.js"
INDEX = RAIZ / "extension-vibe" / "index4.html"

HARNESS = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
const VIBE = {}; const window = { VIBE: VIBE }; window.window = window; globalThis.window = window;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});
const O = VIBE.falaVazio;
const caso = process.argv[2];

if (caso === "lista-com-arquivo") {
  assert.strictEqual(O.decidirFontes({ fontes: 3, blocos: 0 }), null,
    "com arquivo na lista o painel nao explica nada");
  console.log("OK");
} else if (caso === "lista-vazia-do-zero") {
  const r = O.decidirFontes({ fontes: 0, blocos: 0 });
  assert.strictEqual(r.tipo, "sem-arquivo");
  assert.ok(r.texto.indexOf("+ Arquivos") >= 0, "ensina o gesto do disco");
  assert.ok(r.texto.indexOf("timeline") >= 0, "ensina o gesto da timeline");
  console.log("OK");
} else if (caso === "lista-vazia-com-transcricao") {
  const r = O.decidirFontes({ fontes: 0, blocos: 12 });
  assert.strictEqual(r.tipo, "sem-arquivo-com-transcricao");
  assert.ok(r.texto.indexOf("12") >= 0, "diz quanta transcricao continua valendo");
  assert.ok(r.texto.indexOf("continua") >= 0, "nao deixa o editor achar que perdeu");
  console.log("OK");
} else if (caso === "com-blocos-visiveis") {
  assert.strictEqual(O.decidirBlocos({ visiveis: 4, blocos: 30, fontes: 2,
    transcrito: true, filtros: ["busca: obra"] }), null);
  console.log("OK");
} else if (caso === "nada-marcado-nada-transcrito") {
  const r = O.decidirBlocos({ visiveis: 0, blocos: 0, fontes: 0,
    transcrito: false, filtros: [] });
  assert.strictEqual(r.tipo, "sem-arquivo");
  assert.strictEqual(r.limpar, false);
  assert.ok(r.texto.indexOf("filtro") < 0, "nao pode culpar filtro que nao existe");
  console.log("OK");
} else if (caso === "marcado-mas-nao-transcrito") {
  const r = O.decidirBlocos({ visiveis: 0, blocos: 0, fontes: 2,
    transcrito: false, filtros: [] });
  assert.strictEqual(r.tipo, "nao-transcrito");
  assert.strictEqual(r.limpar, false);
  assert.ok(r.texto.indexOf("2") >= 0, "conta os arquivos que estao esperando");
  assert.ok(r.texto.indexOf("Transcrever") >= 0, "aponta o botao que resolve");
  console.log("OK");
} else if (caso === "transcrito-sem-voz") {
  const r = O.decidirBlocos({ visiveis: 0, blocos: 0, fontes: 2,
    transcrito: true, filtros: [] });
  assert.strictEqual(r.tipo, "sem-fala");
  assert.strictEqual(r.limpar, false);
  assert.ok(r.texto.indexOf("filtro") < 0, "a causa e o audio, nao o filtro");
  assert.ok(r.texto.indexOf("voz") >= 0, "diz a causa provavel em lingua de gente");
  console.log("OK");
} else if (caso === "filtro-zerou") {
  const r = O.decidirBlocos({ visiveis: 0, blocos: 30, fontes: 2, transcrito: true,
    filtros: ["busca: obra", "Pessoa 1 · entrevista.mov", "Duração: até 10s"] });
  assert.strictEqual(r.tipo, "filtro");
  assert.strictEqual(r.limpar, true, "aqui limpar resolve em 1 clique");
  assert.ok(r.texto.indexOf("busca: obra") >= 0, "nomeia cada filtro ligado");
  assert.ok(r.texto.indexOf("Pessoa 1") >= 0);
  assert.ok(r.texto.indexOf("Duração: até 10s") >= 0);
  assert.ok(r.texto.indexOf("30") >= 0, "diz que os blocos continuam la");
  assert.strictEqual(r.filtros.length, 3);
  console.log("OK");
} else if (caso === "filtros-sujos") {
  const r = O.decidirBlocos({ visiveis: 0, blocos: 9, fontes: 1, transcrito: true,
    filtros: ["  ", null, "Sugestão IA: ligada", ""] });
  assert.strictEqual(r.tipo, "filtro");
  assert.deepStrictEqual(r.filtros, ["Sugestão IA: ligada"],
    "nome vazio nao vira filtro fantasma");
  console.log("OK");
} else if (caso === "biblioteca-sem-ouro") {
  const r = O.decidirBiblioteca({ visiveis: 0, total: 0, busca: "" });
  assert.strictEqual(r.tipo, "sem-ouro");
  assert.strictEqual(r.limpar, false, "sem busca ligada nao se oferece limpar busca");
  assert.ok(r.texto.indexOf("busca") < 0, "nao pode culpar a busca que nao existe");
  assert.ok(r.texto.indexOf("Decupar fala") >= 0, "aponta o gesto que cria fala ouro");
  console.log("OK");
} else if (caso === "biblioteca-busca-vazia") {
  const r = O.decidirBiblioteca({ visiveis: 0, total: 40, busca: "obra" });
  assert.strictEqual(r.tipo, "busca");
  assert.strictEqual(r.limpar, true, "apagar a busca resolve em 1 clique");
  assert.ok(r.texto.indexOf("obra") >= 0, "diz o que foi procurado");
  assert.ok(r.texto.indexOf("40") >= 0, "diz que os trechos continuam la");
  console.log("OK");
} else if (caso === "biblioteca-com-trecho") {
  assert.strictEqual(O.decidirBiblioteca({ visiveis: 3, total: 40, busca: "obra" }), null);
  console.log("OK");
} else if (caso === "vazio-sem-filtro") {
  const r = O.decidirBlocos({ visiveis: 0, blocos: 30, fontes: 2,
    transcrito: true, filtros: [] });
  assert.strictEqual(r.tipo, "sem-visiveis");
  assert.strictEqual(r.limpar, false);
  assert.ok(r.texto.indexOf("filtro") < 0, "sem filtro ligado ninguem culpa o filtro");
  console.log("OK");
}
"""


def _rodar(caso):
    out = subprocess.run(["node", "-e", HARNESS, "--", str(MOD), caso],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr
    assert "OK" in out.stdout


def test_lista_com_arquivo_nao_explica_nada():
    _rodar("lista-com-arquivo")


def test_lista_vazia_do_zero_ensina_os_dois_caminhos():
    _rodar("lista-vazia-do-zero")


def test_lista_vazia_com_transcricao_avisa_que_nada_se_perdeu():
    _rodar("lista-vazia-com-transcricao")


def test_com_bloco_na_tela_nao_ha_mensagem():
    _rodar("com-blocos-visiveis")


def test_sem_arquivo_e_sem_transcricao_nao_culpa_o_filtro():
    _rodar("nada-marcado-nada-transcrito")


def test_arquivo_marcado_esperando_aponta_o_transcrever():
    _rodar("marcado-mas-nao-transcrito")


def test_transcricao_sem_voz_e_causa_propria():
    _rodar("transcrito-sem-voz")


def test_filtro_que_zera_a_tela_se_nomeia_e_oferece_limpar():
    _rodar("filtro-zerou")


def test_nome_de_filtro_em_branco_nao_entra_na_lista():
    _rodar("filtros-sujos")


def test_vazio_sem_filtro_ligado_nao_inventa_filtro():
    _rodar("vazio-sem-filtro")


def test_biblioteca_do_diretor_sem_ouro_nao_culpa_a_busca():
    """Guarda, não bug de hoje: o Diretor só desenha a biblioteca quando existe
    fala ouro, então a busca é mesmo a única causa viva. Este ramo existe para
    o dia em que isso mudar — aí a frase certa já está escrita."""
    _rodar("biblioteca-sem-ouro")


def test_biblioteca_do_diretor_com_busca_diz_o_que_procurou():
    _rodar("biblioteca-busca-vazia")


def test_biblioteca_do_diretor_com_trecho_na_tela_fica_calada():
    _rodar("biblioteca-com-trecho")


def test_a_biblioteca_do_diretor_usa_a_mesma_decisao():
    src = (RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js").read_text(encoding="utf-8")
    assert "VIBE.falaVazio.decidirBiblioteca" in src
    # a frase antiga era um beco: certa, e sem próximo gesto nenhum
    assert '"Nenhum trecho ouro bate com a busca."' not in src
    assert '"Limpar a busca"' in src
    # e mostra o que o editor digitou, não o `termo` já rebaixado a minúsculas
    assert "busca: String((biblioBusca && biblioBusca.value)" in src


def test_index4_carrega_o_modulo_antes_do_fluxo():
    html = INDEX.read_text(encoding="utf-8")
    assert html.index("js/v4/fala-vazio.js") < html.index("js/v4/fluxo.js")


def test_modulo_novo_e_es5_estrito():
    src = MOD.read_text(encoding="utf-8")
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_o_modulo_antes_do_consumidor():
    html = INDEX.read_text(encoding="utf-8")
    assert html.index("js/v4/fala-vazio.js") < html.index("js/v4/fala-ui.js")


def test_a_aba_fala_liga_a_decisao_e_o_limpar_de_um_clique():
    src = FALA_UI.read_text(encoding="utf-8")
    assert "VIBE.falaVazio" in src
    assert "function rotulosFiltrosLigados()" in src
    assert "function limparFiltrosDaFala()" in src
    # as frases antigas (genéricas) não podem voltar
    assert '"Nenhum arquivo marcado."' not in src
    assert '"Nenhum bloco bate com estes filtros."' not in src
    assert '"Ainda não há transcrição. Marque os arquivos acima e transcreva."' not in src
    # o botão de limpar só aparece quando a decisão diz que limpar resolve
    assert "decisao.limpar" in src


def test_o_es5_da_tela_da_fala_continua_valendo():
    out = subprocess.run(["node", "--check", str(FALA_UI)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr
