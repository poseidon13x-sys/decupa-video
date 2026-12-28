"""R4/B3-B5 (confiabilidade 2026-07-17, rodada B): resíduo com validade.

Todo rascunho/pendência/falha tem dono e prazo de vida:
- fila: `interrompido` deixa de ser imortal — ganha expiraEm (48h), entra no
  teto do histórico e a poda o remove quando vence (mapa §5.5);
- falhas persistidas expiram e a recuperação é DERIVADA do dado persistido
  (ou a falha morre com a closure — nunca aviso sem botão, mapa §5.6/§5.7);
- rascunhos (gradeAssistente e parentes) têm carimbo {projetoId, criadoEm},
  oferta só no MESMO projeto e validade de 48h (mapa §5.3/§5.4).

Roda os módulos reais no node (padrão test_fila_js.py / test_portao_js.py).
"""

import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
FILA_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fila.js"
FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
ESTADO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "estado.js"
PORTAO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "portao.js"
GRADE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "grade.js"

HARNESS_FILA = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const caso = process.argv[1];
const H = 60 * 60 * 1000;
const agora = Date.now();
let memoria = {};

function interrompido(id, atualizadoEm, extra) {
  return Object.assign({
    id: id, tipo: "movimento", rotulo: "decupando " + id, origem: "corrente",
    estado: "interrompido", progresso: {feito: 1, total: 4},
    criadoEm: atualizadoEm - 1000, atualizadoEm: atualizadoEm, erro: null
  }, extra || {});
}

if (caso === "interrompido-ganha-validade") {
  memoria.fila = {versao: 1, pausada: false, trabalhos: [
    {id: "vivo", tipo: "movimento", rotulo: "decupando movimento", origem: "corrente",
     estado: "rodando", progresso: {feito: 2, total: 5}, criadoEm: agora - 1000,
     atualizadoEm: agora - 500, erro: null}
  ]};
} else if (caso === "interrompido-legado-ganha-prazo") {
  memoria.fila = {versao: 1, pausada: false, trabalhos: [interrompido("leg", agora - 1 * H)]};
} else if (caso === "interrompido-vencido-morre") {
  memoria.fila = {versao: 1, pausada: false, trabalhos: [
    interrompido("velho", agora - 49 * H),
    interrompido("novo", agora - 1 * H)
  ]};
} else if (caso === "teto-do-historico") {
  const lista = [];
  for (let i = 0; i < 35; i++) { lista.push(interrompido("t" + i, agora - (35 - i) * 60000)); }
  memoria.fila = {versao: 1, pausada: false, trabalhos: lista};
}

let gravacoes = 0;
const ponte = {
  lerMemoria: () => memoria,
  salvarMemoria: (patch) => {
    gravacoes++;
    memoria.fila = JSON.parse(JSON.stringify(patch.fila));
  }
};
const contexto = {
  window: {VIBE: {ponte}}, console,
  setTimeout: (fn) => { fn(); return 1; }, clearTimeout: () => {},
  Date, JSON, Array, Number, String, Error, isFinite, Object
};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), contexto, {filename: process.argv[2]});
const fila = contexto.window.VIBE.fila;

if (caso === "interrompido-ganha-validade") {
  // o painel reabriu com um trabalho "rodando" de outra sessão: ao virar
  // interrompido ele ganha prazo de vida (48h) — deixa de ser imortal
  fila.reidratar();
  const l = fila.listar();
  assert.strictEqual(l.length, 1);
  assert.strictEqual(l[0].estado, "interrompido");
  assert.ok(l[0].expiraEm >= agora + 47 * H && l[0].expiraEm <= agora + 49 * H,
    "interrompido precisa expirar em ~48h, veio " + l[0].expiraEm);
  // e o prazo fica PERSISTIDO na memória do projeto
  assert.ok(memoria.fila.trabalhos[0].expiraEm >= agora + 47 * H);
} else if (caso === "interrompido-legado-ganha-prazo") {
  // interrompido de sessões antigas (sem expiraEm) ganha prazo a partir do
  // atualizadoEm — e dentro da validade continua reabrível/manuseável
  const l = fila.listar();
  assert.strictEqual(l.length, 1);
  assert.ok(l[0].expiraEm >= agora + 46 * H && l[0].expiraEm <= agora + 48 * H,
    "prazo deriva do atualizadoEm, veio " + l[0].expiraEm);
  const r = fila.descartar("leg");
  assert.ok(r && r.estado === "cancelado", "dentro da validade o item ainda aceita ação");
} else if (caso === "interrompido-vencido-morre") {
  // vencido some da lista E da memória; o válido fica
  const l = fila.listar();
  assert.deepStrictEqual(l.map(t => t.id), ["novo"]);
  assert.deepStrictEqual(memoria.fila.trabalhos.map(t => t.id), ["novo"]);
} else if (caso === "teto-do-historico") {
  // interrompidos entram no teto dos 30 do histórico (não crescem pra sempre)
  const l = fila.listar();
  assert.strictEqual(l.length, 30);
  assert.deepStrictEqual(l.slice(0, 2).map(t => t.id), ["t5", "t6"],
    "os mais antigos caem primeiro");
} else {
  throw new Error("caso desconhecido: " + caso);
}
"""


def _rodar_fila(caso):
    subprocess.run(
        ["node", "-e", HARNESS_FILA, caso, str(FILA_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True, timeout=30,
    )


def test_interrompido_ganha_validade_de_48h_ao_nascer():
    _rodar_fila("interrompido-ganha-validade")


def test_interrompido_legado_ganha_prazo_e_segue_reabrivel_na_validade():
    _rodar_fila("interrompido-legado-ganha-prazo")


def test_interrompido_vencido_morre_na_poda():
    _rodar_fila("interrompido-vencido-morre")


def test_interrompidos_entram_no_teto_dos_30_do_historico():
    _rodar_fila("teto-do-historico")


HARNESS_PORTAO = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const contexto = {window: {VIBE: {}}, JSON, Array, Number, String, Math, Date,
  Promise, setTimeout, clearTimeout, console};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename: process.argv[1]});
const portao = contexto.window.VIBE.portao;
const H = 60 * 60 * 1000;
const agora = 1000 * H;

// residuoVencido: 48h a partir do carimbo; sem carimbo (legado) não mata
assert.strictEqual(portao.residuoVencido(agora - 49 * H, agora), true);
assert.strictEqual(portao.residuoVencido(agora - 47 * H, agora), false);
assert.strictEqual(portao.residuoVencido(0, agora), false);
assert.strictEqual(portao.residuoVencido(null, agora), false);
assert.strictEqual(portao.residuoVencido("lixo", agora), false);

// rascunhoAproveitavel: oferta só no MESMO projeto e dentro da validade
function ras(extra) {
  return Object.assign({passo: 2, musica: {path: "F:/m.wav"},
    projetoId: "DOCA", criadoEm: agora - 1 * H}, extra || {});
}
assert.strictEqual(portao.rascunhoAproveitavel(ras(), "DOCA", agora), true);
assert.strictEqual(portao.rascunhoAproveitavel(ras({projetoId: "DOCB"}), "DOCA", agora), false,
  "rascunho de OUTRO projeto nunca é oferecido");
assert.strictEqual(portao.rascunhoAproveitavel(ras({criadoEm: agora - 49 * H}), "DOCA", agora), false,
  "rascunho vencido (48h) morre");
assert.strictEqual(portao.rascunhoAproveitavel(ras({projetoId: null, criadoEm: null}), "DOCA", agora), true,
  "rascunho legado sem carimbo continua valendo no próprio arquivo do projeto");
assert.strictEqual(portao.rascunhoAproveitavel(ras({passo: 1}), "DOCA", agora), false);
assert.strictEqual(portao.rascunhoAproveitavel(ras({musica: {}}), "DOCA", agora), false);
assert.strictEqual(portao.rascunhoAproveitavel(null, "DOCA", agora), false);
process.exit(0);
"""


def test_residuo_vencido_e_rascunho_aproveitavel_sao_puros():
    subprocess.run(
        ["node", "-e", HARNESS_PORTAO, str(PORTAO_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True, timeout=30,
    )


def test_falha_persistida_nasce_com_carimbo_e_recuperacao_derivavel():
    src = ESTADO_JS.read_text(encoding="utf-8")
    corpo = src[src.index("falhar:"):src.index("iniciarFalha:")]
    # a falha carimba QUANDO nasceu (validade) e o dado que reconstrói o botão
    assert "quando: agora()" in corpo
    assert "rec: meta.rec" in corpo


def test_cartao_de_falha_nunca_fica_sem_botao_de_saida():
    src = FLUXO_JS.read_text(encoding="utf-8")
    corpo = src[src.index("function renderFalhaEstacao"):src.index("function mostrarFalhaEstacao")]
    # falha vencida (48h) não replanta o cartão — morre dispensada
    assert "residuoVencido" in corpo
    assert "dispensarFalha" in corpo
    # a recuperação vem da closure OU é DERIVADA da falha persistida; sem
    # nenhuma das duas a falha morre com a closure — o aviso parado morreu
    assert "derivarRecuperacaoFalha" in corpo
    assert "Volte a esta estação depois de corrigir o motivo acima." not in src
    # o dado de reconstrução viaja pro estado persistido
    mostrar = src[src.index("function mostrarFalhaEstacao"):src.index("VIBE.fluxoFalha")]
    assert "rec:" in mostrar


def test_importar_de_novo_e_derivado_do_dado_persistido():
    src = FLUXO_JS.read_text(encoding="utf-8")
    # a ação de reimportar se reconstrói do ponteiro na memória + XML no disco
    assert "function reimportacaoDerivada" in src
    corpo = src[src.index("function reimportacaoDerivada"):src.index("var CORES")]
    assert "decupagens" in corpo
    # o XML sai DERIVADO do ponteiro, não de literal: com acervos nomeados o
    # arquivo do acervo ativo muda de nome (ACERVO_<slug>.xml), e travar
    # "DECUPADO_OURO.xml" aqui exigiria de volta o nome fixo que apontava pro
    # arquivo de outro acervo. A intenção do teste (reconstruir do que está
    # persistido) fica travada pelo assert de "decupagens" acima + este.
    assert 'replace(/_manifest\\.json$/i, ".xml")' in corpo
    # a fila reconhece a falha de importação pelo texto-contrato persistido
    assert 'var FALHA_IMPORT_PENDENTE = "resultado pronto; falta importar"' in src
    pode = src[src.index("podeReimportar:"):src.index("podeTentarDeNovo:")]
    assert "reimportacaoDerivada" in pode
    assert "FALHA_IMPORT_PENDENTE" in pode
    # os pontos que gravam a falha usam o MESMO contrato (nada de string à deriva)
    assert src.count('"resultado pronto; falta importar"') == 1


def test_resultado_pendente_tem_validade():
    src = FLUXO_JS.read_text(encoding="utf-8")
    guardar = src[src.index("function guardarResultadoPendente"):src.index("function removerResultadoPendente")]
    assert "criadoEm" in guardar
    ler = src[src.index("function lerResultadosPendentes"):src.index("function salvarResultadosPendentes")]
    # a OFERTA expira (48h); o resultado no disco continua intocado
    assert "residuoVencido" in ler


def test_rascunho_da_grade_tem_dono_e_validade():
    src = GRADE_JS.read_text(encoding="utf-8")
    salvar = src[src.index("function salvarRascunho"):src.index("function limparRascunho")]
    # todo save carimba o dono e a hora (a validade conta do último toque)
    assert "projetoId" in salvar
    assert "criadoEm" in salvar
    ler = src[src.index("function lerRascunho"):src.index("function estadoDeCamada")]
    # a oferta de retomada passa pelo filtro puro (dono bate + dentro do prazo)
    assert "rascunhoAproveitavel" in ler
    # abrir: rascunho reprovado (vencido/outro dono) ou de música SUBSTITUÍDA
    # é LIMPO na hora — não fica assombrando o vibe_projeto.json (mapa §5.3)
    abrir = src[src.index("function abrir(host"):src.index("VIBE.grade =")]
    assert abrir.count("limparRascunho()") >= 2


def test_intencao_velha_da_corrente_expira():
    src = FLUXO_JS.read_text(encoding="utf-8")
    corpo = src[src.index("function checarRetomadaCorrente"):src.index("function perguntarReDecupar")]
    # intenção pendente de sessões velhas (48h) morre sozinha — sem modal fantasma
    assert "residuoVencido(pend.quando" in corpo
