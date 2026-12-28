# -*- coding: utf-8 -*-
"""Fatia 7A / item 1: pílula × institucional alcançável no painel.

O motor sempre aceitou `--perfil-orcamento` (institucional 2,7:1 · pílula 6,0:1),
mas nenhum caminho do painel passava o argumento — a escolha não existia pro
editor. Estes testes cravam as duas metades da LEI 3 da triagem:

  * SEM escolha, a linha de comando da decupagem é IDÊNTICA à de sempre
    (nenhum `--perfil-orcamento`; quem decide continua sendo o default do
    Python). Nada muda pra quem não escolher nada.
  * COM escolha, o valor chega ao motor exatamente como escolhido.

O briefing (que já pergunta o tipo de evento) só SUGERE — sugestão nunca vira
escolha por conta própria.
"""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
AJUSTES_JS = RAIZ / "extension-vibe" / "js" / "v4" / "ajustes.js"

HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {
  estacoes: {}, views: {}, config: {PROJECT: "C:/proj"},
  ui: {}, icons: {}, estado: {}, fila: {}, proxyVigia: {}, briefing: {},
  env: {}, ponte: {CANCELADO: {}}
};
const context = {
  window: {VIBE}, document: {}, console, Promise, JSON, Object, Array, Number,
  String, Boolean, Math, Date, RegExp, Error, isFinite, parseInt, parseFloat,
  Set: Set,
  setTimeout: function () { return 0; }, clearTimeout: function () {},
  setInterval: function () { return 0; }, clearInterval: function () {}
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context, {filename: "fluxo.js"});
const perfil = context.window.VIBE.decupagemPerfil;
assert.ok(perfil, "VIBE.decupagemPerfil precisa existir (contrato do painel)");
// memoria e briefing controlados pelo teste
function comMemoria(mem) { VIBE.ponte.lerMemoria = function () { return mem; }; }
function comBriefing(tipo) { VIBE.briefing.ler = function () { return tipo; }; }
comMemoria({});
comBriefing(null);
// arrays nascidas DENTRO do vm têm outro prototype; comparamos o conteúdo
function args(perfilEscolhido) { return JSON.stringify(perfil.argumentos(perfilEscolhido)); }
"""


def _rodar(corpo):
    r = subprocess.run(["node", "-e", HARNESS + corpo, str(FLUXO_JS)],
                       cwd=str(RAIZ), capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    assert r.returncode == 0, (r.stdout or "") + (r.stderr or "")
    return r.stdout


def test_sem_escolha_nenhum_argumento_vai_pro_motor():
    """LEI 3: sem escolha, a linha de comando é a de sempre."""
    _rodar(r"""
assert.strictEqual(args(""), "[]");
assert.strictEqual(args(null), "[]");
assert.strictEqual(args("qualquer-coisa"), "[]");
comMemoria({config: {ordem: "tema"}});
assert.strictEqual(perfil.escolhido(), "");
assert.strictEqual(args(perfil.escolhido()), "[]");
""")


def test_com_escolha_o_valor_chega_ao_motor():
    _rodar(r"""
assert.strictEqual(args("pilula"), '["--perfil-orcamento","pilula"]');
assert.strictEqual(args("institucional"), '["--perfil-orcamento","institucional"]');
comMemoria({config: {perfilOrcamento: "pilula"}});
assert.strictEqual(perfil.escolhido(), "pilula");
assert.strictEqual(args(perfil.escolhido()), '["--perfil-orcamento","pilula"]');
comMemoria({config: {perfilOrcamento: "PILULA"}});
assert.strictEqual(perfil.escolhido(), "pilula");
""")


def test_memoria_ilegivel_nao_inventa_escolha():
    """Sem memória (ou com lixo no lugar dela) o painel segue no comportamento
    de sempre em vez de escolher por conta própria."""
    _rodar(r"""
VIBE.ponte.lerMemoria = function () { throw new Error("sem projeto salvo"); };
assert.strictEqual(perfil.escolhido(), "");
comMemoria({config: {perfilOrcamento: {errado: true}}});
assert.strictEqual(perfil.escolhido(), "");
""")


def test_briefing_sugere_mas_nunca_escolhe():
    """O briefing já sabe o tipo de evento: institucional sugere institucional,
    festa/casamento/formatura sugerem pílula. Sugerir != escolher."""
    _rodar(r"""
comBriefing("institucional");
assert.strictEqual(perfil.sugerido(), "institucional");
comBriefing("festa");
assert.strictEqual(perfil.sugerido(), "pilula");
comBriefing("casamento");
assert.strictEqual(perfil.sugerido(), "pilula");
comBriefing("formatura");
assert.strictEqual(perfil.sugerido(), "pilula");
comBriefing(null);
assert.strictEqual(perfil.sugerido(), "");
// a sugestão também diz de onde veio, pro texto da tela nomear o evento
comBriefing("casamento");
assert.strictEqual(perfil.sugestao().tipo, "casamento");
assert.strictEqual(perfil.sugestao().perfil, "pilula");
comBriefing(null);
assert.strictEqual(perfil.sugestao().tipo, "");
// a sugestão NÃO escolhe e NÃO manda argumento
comBriefing("festa");
comMemoria({});
assert.strictEqual(perfil.escolhido(), "");
assert.strictEqual(args(perfil.escolhido()), "[]");
""")


def test_briefing_ausente_ou_quebrado_nao_derruba_a_sugestao():
    _rodar(r"""
VIBE.briefing.ler = function () { throw new Error("briefing quebrado"); };
assert.strictEqual(perfil.sugerido(), "");
""")


def test_rodar_decupagem_usa_a_escolha_do_editor():
    """A montagem da linha de comando da decupagem tem que consumir a escolha —
    o contrato puro sozinho não prova que o argumento sai."""
    js = FLUXO_JS.read_text(encoding="utf-8")
    corpo = js[js.index("function rodarDecupagem("):js.index("function transcreverFalaCompleta(")]
    assert "argsPerfilOrcamento" in corpo
    assert corpo.index("--orc-ouro-min") < corpo.index("argsPerfilOrcamento")


def test_ajustes_oferece_a_escolha_em_lingua_leiga():
    """A escolha precisa estar alcançável no ⚙, com os nomes do editor e sem
    padrão novo: a primeira opção é continuar como sempre."""
    ajustes = AJUSTES_JS.read_text(encoding="utf-8")
    assert "perfilOrcamento" in ajustes
    trecho = ajustes[ajustes.index("selPerfilOrc"):]
    trecho = trecho[:trecho.index("ORDEM NA TIMELINE")]
    assert '{ v: "", t:' in trecho                       # sem escolha = 1ª opção
    assert 'v: "pilula"' in trecho and 'v: "institucional"' in trecho
    assert "Pílula" in trecho and "Institucional" in trecho
    # número cru é proibido: se aparece minuto, tem que vir explicado
    assert "cada hora de material bruto" in trecho


def test_pilula_e_institucional_dao_orcamentos_diferentes():
    """A escolha muda o resultado de verdade (senão a UI seria enfeite)."""
    from brain import decupar_pipeline as P
    assert P._compressao_alvo("pilula") > P._compressao_alvo("institucional")
