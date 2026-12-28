"""Testes da lógica pura da fila v4, executada no mesmo JavaScript do painel."""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
FILA_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fila.js"
FILA_UI_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fila-ui.js"
FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
PONTE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js"

HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const caso = process.argv[1];
let memoria = {};
if (caso === "reidratar") {
  memoria.fila = {versao: 1, pausada: false, trabalhos: [
    {id:"a", tipo:"proxies", rotulo:"criando proxies", origem:"corrente", estado:"rodando",
     progresso:{feito:2,total:5}, criadoEm:1, atualizadoEm:2, erro:null},
    {id:"b", tipo:"movimento", rotulo:"decupando movimento", origem:"corrente", estado:"rodando",
     progresso:{feito:0,total:4}, criadoEm:3, atualizadoEm:3, erro:null},
    {id:"ruim", tipo:"outro", rotulo:"inválido", origem:"corrente", estado:"rodando",
     progresso:{feito:0,total:0}, criadoEm:4, atualizadoEm:4, erro:null}
  ]};
} else if (caso === "etapa-reidratar") {
  memoria.fila = {versao: 1, pausada: false, trabalhos: [
    {id:"m", tipo:"movimento", rotulo:"decupando movimento", origem:"voce", estado:"rodando",
     etapa:"analisando takes com IA", progresso:{feito:1455,total:2000},
     itens:[{id:"A001", nome:"A001.MOV", estado:"ritmo_ok"}],
     criadoEm:1, atualizadoEm:2, erro:null}
  ]};
} else if (caso === "diretor-na-fila-pausada") {
  memoria.fila = {versao: 1, pausada: true, trabalhos: [
    {id:"d1", tipo:"diretor", rotulo:"montando com o Diretor", origem:"voce", estado:"na_fila",
     progresso:{feito:0,total:1}, criadoEm:5, atualizadoEm:6, erro:null}
  ]};
} else if (caso === "producao-sobrevive") {
  memoria.fila = {versao: 1, pausada: false, trabalhos: [
    {id:"producao-lote-1", tipo:"producao", rotulo:"FILA — CARTÃO A", origem:"corrente",
     estado:"rodando", progresso:{feito:2,total:6}, criadoEm:1, atualizadoEm:2, erro:null}
  ]};
}
let gravacoes = 0, timers = {}, proxTimer = 1;
const ponte = {
  lerMemoria: () => memoria,
  salvarMemoria: (patch) => {
    gravacoes++;
    memoria.fila = JSON.parse(JSON.stringify(patch.fila));
  }
};
function setTimeoutFalso(fn) { const id = proxTimer++; timers[id] = fn; return id; }
function clearTimeoutFalso(id) { delete timers[id]; }
function descarregarTimers() {
  const atuais = Object.keys(timers);
  atuais.forEach((id) => { const fn = timers[id]; delete timers[id]; fn(); });
}
const contexto = {
  window: {VIBE: {ponte}}, console,
  setTimeout: setTimeoutFalso, clearTimeout: clearTimeoutFalso,
  Date, JSON, Array, Number, String, Error, isFinite
};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), contexto, {filename: process.argv[2]});
const fila = contexto.window.VIBE.fila;
const novo = (id, tipo="proxies", origem="voce", itens) =>
  fila.registrar({id, tipo, origem, rotulo:"trabalho " + id,
    progresso:{feito:0,total:10}, itens});

if (caso === "serial") {
  novo("p"); novo("t", "transcricao", "corrente");
  const l = fila.listar();
  assert.deepStrictEqual(l.map(x => x.estado), ["rodando", "na_fila"]);
  assert.strictEqual(l.filter(x => x.estado === "rodando").length, 1);
  assert.deepStrictEqual(Object.keys(l[0]).sort(), [
    "atualizadoEm","criadoEm","erro","estado","id","iniciadoEm","itens","origem","progresso","rotulo","tipo"
  ]);
  assert.ok(l[0].iniciadoEm > 0, "o tempo restante precisa partir do início real da execução");
  assert.strictEqual(memoria.fila.trabalhos.length, 2);
} else if (caso === "progresso") {
  novo("p"); const antes = gravacoes;
  fila.atualizar("p", {feito:2,total:10,rotulo:"criando proxies (2/10)"});
  fila.atualizar("p", {feito:3,total:10,rotulo:"criando proxies (3/10)"});
  assert.strictEqual(gravacoes, antes);
  assert.strictEqual(Object.keys(timers).length, 1);
  assert.strictEqual(fila.listar()[0].progresso.feito, 3);
  descarregarTimers();
  assert.strictEqual(gravacoes, antes + 1);
  assert.strictEqual(memoria.fila.trabalhos[0].progresso.feito, 3);
} else if (caso === "itens") {
  novo("m", "movimento", "voce", [
    {id:"A001", nome:"A001.MOV", estado:"aguardando"},
    {id:"A002", nome:"A002.MOV", estado:"aguardando"},
    {id:"A003", nome:"A003.MOV", estado:"aguardando"}
  ]);
  let m = fila.listar()[0];
  assert.deepStrictEqual(m.progresso, {feito:0,total:3});
  fila.atualizarItem("m", {id:"A001", estado:"movimento_ok"});
  assert.deepStrictEqual(fila.listar()[0].progresso, {feito:0,total:3});
  fila.atualizarItem("m", {id:"A001", estado:"ritmo_ok"});
  fila.atualizarItem("m", {id:"A002", estado:"cache"});
  fila.atualizarItem("m", {id:"A003", estado:"erro"});
  m = fila.listar()[0];
  assert.deepStrictEqual(m.progresso, {feito:3,total:3});
  assert.deepStrictEqual(m.itens.map(x => x.estado), ["ritmo_ok", "cache", "erro"]);
  assert.strictEqual(Object.keys(timers).length, 1);
  descarregarTimers();
  assert.deepStrictEqual(memoria.fila.trabalhos[0].itens, m.itens);
} else if (caso === "etapa") {
  novo("m", "movimento", "voce", [
    {id:"A001", nome:"A001.MOV", estado:"aguardando"},
    {id:"A002", nome:"A002.MOV", estado:"aguardando"}
  ]);
  fila.atualizar("m", {feito:1455, total:2000, etapa:"analisando takes com IA",
    rotulo:"decupando movimento"});
  fila.atualizarItem("m", {id:"A001", estado:"ritmo_ok"});
  let m = fila.listar()[0];
  assert.strictEqual(m.etapa, "analisando takes com IA");
  assert.strictEqual(m.etapaIndice, 4);
  assert.strictEqual(m.etapaTotal, 6);
  assert.deepStrictEqual(m.progresso, {feito:1455,total:2000});
  fila.atualizar("m", {etapa:"importando timeline no Premiere"});
  m = fila.listar()[0];
  assert.strictEqual(m.etapa, "importando timeline no Premiere");
  assert.strictEqual(Object.prototype.hasOwnProperty.call(m, "etapaIndice"), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(m, "etapaTotal"), false);
  descarregarTimers();
  assert.strictEqual(memoria.fila.trabalhos[0].etapa, "importando timeline no Premiere");
} else if (caso === "etapa-reidratar") {
  const m = fila.listar()[0];
  assert.strictEqual(m.etapa, "analisando takes com IA");
  assert.strictEqual(m.etapaIndice, 4);
  assert.strictEqual(m.etapaTotal, 6);
  assert.deepStrictEqual(m.progresso, {feito:1455,total:2000});
} else if (caso === "transicoes") {
  novo("p"); novo("f", "transcricao", "corrente"); novo("m", "movimento", "corrente");
  fila.concluir("p");
  assert.strictEqual(fila.listar()[1].estado, "rodando");
  fila.falhar("f", "Não consegui transcrever este arquivo.");
  const l = fila.listar();
  assert.strictEqual(l[1].estado, "falha");
  assert.strictEqual(l[1].erro, "Não consegui transcrever este arquivo.");
  assert.strictEqual(l[2].estado, "rodando");
} else if (caso === "resolver-importacao") {
  novo("m", "movimento");
  fila.falhar("m", "resultado pronto; falta importar");
  fila.resolverFalha("m");
  const resolvido = fila.listar()[0];
  assert.strictEqual(resolvido.estado, "concluido");
  assert.strictEqual(resolvido.erro, null);
  assert.deepStrictEqual(resolvido.progresso, {feito:10,total:10});
} else if (caso === "cancelar") {
  novo("p"); novo("m", "movimento", "corrente");
  assert.strictEqual(fila.cancelar("m"), null);
  fila.cancelar("p");
  assert.strictEqual(fila.pausada(), true);
  assert.deepStrictEqual(fila.listar().map(x => x.estado), ["cancelado", "na_fila"]);
  fila.continuar();
  assert.strictEqual(fila.pausada(), false);
  assert.strictEqual(fila.listar()[1].estado, "rodando");
} else if (caso === "reidratar") {
  let l = fila.listar();
  assert.deepStrictEqual(l.map(x => x.estado), ["interrompido", "interrompido"]);
  assert.strictEqual(l.length, 2);
  assert.deepStrictEqual(memoria.fila.trabalhos.map(x => x.estado), ["interrompido", "interrompido"]);
  memoria.fila = {versao:1, pausada:false, trabalhos:[{
    id:"c", tipo:"thumbs", rotulo:"criando miniaturas", origem:"voce", estado:"na_fila",
    progresso:{feito:1,total:8}, criadoEm:8, atualizadoEm:9, erro:null
  }]};
  fila.reidratar(); l = fila.listar();
  assert.strictEqual(l[0].estado, "interrompido",
    "o retrato na fila nao tem mais a closure que criava miniaturas");
  assert.strictEqual(l[0].progresso.feito, 1);
} else if (caso === "diretor-reload") {
  // o Diretor rodando quando o Premiere fechou: no reload o executor morreu.
  memoria.fila = {versao:1, pausada:false, trabalhos:[{
    id:"d1", tipo:"diretor", rotulo:"montando com o Diretor", origem:"voce", estado:"rodando",
    progresso:{feito:0,total:1}, criadoEm:5, atualizadoEm:6, erro:null
  }]};
  fila.reidratar();
  let l = fila.listar();
  // nao pode voltar como "rodando" fantasma travando o unico slot
  assert.strictEqual(l.length, 1);
  assert.strictEqual(l[0].estado, "interrompido");
  assert.ok(l[0].expiraEm > 0);
  // e nao bloqueia um Diretor novo: registrar agora tem que rodar na hora
  novo("d2", "diretor");
  const d2 = fila.listar().filter(x => x.id === "d2")[0];
  assert.strictEqual(d2.estado, "rodando");
  // o interrompido pode ser tirado da fila (vira terminal e some da barra)
  fila.descartar("d1");
  assert.strictEqual(fila.listar().filter(x => x.id === "d1")[0].estado, "cancelado");
} else if (caso === "diretor-na-fila-reload") {
  // o Diretor esperando na fila quando fechou tambem nao tem executor no reload
  memoria.fila = {versao:1, pausada:false, trabalhos:[{
    id:"d1", tipo:"diretor", rotulo:"montando com o Diretor", origem:"voce", estado:"na_fila",
    progresso:{feito:0,total:1}, criadoEm:5, atualizadoEm:6, erro:null
  }]};
  fila.reidratar();
  const l = fila.listar();
  assert.strictEqual(l[0].estado, "interrompido");
  assert.ok(l[0].expiraEm > 0);
} else if (caso === "diretor-na-fila-pausada") {
  fila.reidratar();
  let l = fila.listar();
  assert.strictEqual(l[0].estado, "interrompido");
  assert.strictEqual(fila.pausada(), false, "a pausa sem trabalho retomavel nao pode sobreviver ao reload");
  novo("d2", "diretor");
  l = fila.listar();
  assert.strictEqual(l.filter(x => x.id === "d2")[0].estado, "rodando");
} else if (caso === "iniciar-serial") {
  const iniciados = [];
  fila.registrarComInicio({id:"primeiro", tipo:"diretor", origem:"voce",
    rotulo:"primeiro", progresso:{feito:0,total:1}},
    (id) => iniciados.push(id));
  fila.registrarComInicio({id:"segundo", tipo:"correcao", origem:"voce",
    rotulo:"segundo", progresso:{feito:0,total:1}},
    (id) => iniciados.push(id));
  descarregarTimers();
  assert.deepStrictEqual(iniciados, ["primeiro"]);
  assert.deepStrictEqual(fila.listar().map(x => x.estado), ["rodando", "na_fila"]);
  fila.concluir("primeiro");
  descarregarTimers();
  assert.deepStrictEqual(iniciados, ["primeiro", "segundo"]);
  assert.deepStrictEqual(fila.listar().map(x => x.estado), ["concluido", "rodando"]);
} else if (caso === "producao-contrato") {
  // F5b: a FILA AUTOMATIZADA registra um trabalho por lote, tipo "producao"
  novo("producao-lote-1", "producao", "corrente");
  const p = fila.listar()[0];
  assert.strictEqual(p.tipo, "producao");
  assert.strictEqual(p.estado, "rodando");
} else if (caso === "producao-sobrevive") {
  // o executor mora FORA da página (corrente destacada): reload não interrompe.
  // A reconciliação do producao é do painel Produzir, pelo heartbeat do plano —
  // nunca do reconciliador da preparacao.
  let l = fila.listar();
  assert.strictEqual(l.length, 1);
  assert.strictEqual(l[0].estado, "rodando",
    "producao rodando não pode virar interrompido fantasma no reload");
  fila.reidratar();
  l = fila.listar();
  assert.strictEqual(l[0].estado, "rodando");
} else if (caso === "contrato") {
  ["proxies","transcricao","movimento","thumbs"].forEach((tipo, i) => novo("x"+i, tipo));
  fila.registrar({id:"x0", tipo:"proxies", origem:"voce", rotulo:"proxies atualizados",
    progresso:{feito:1,total:10}});
  assert.strictEqual(fila.listar().length, 4);
  assert.throws(() => fila.registrar({tipo:"render", origem:"voce", rotulo:"x"}));
  assert.throws(() => fila.registrar({tipo:"proxies", origem:"sistema", rotulo:"x"}));
  assert.throws(() => fila.registrar({tipo:"proxies", origem:"voce", rotulo:""}));
} else if (caso === "narrativa-contrato") {
  // Fala 2.0 (25/09): a conversa da FALAS registra o narrativa_cli no rodapé
  novo("narrativa-abc-montar-1", "narrativa", "voce");
  const n = fila.listar()[0];
  assert.strictEqual(n.tipo, "narrativa");
  assert.strictEqual(n.estado, "rodando");
} else {
  throw new Error("caso desconhecido: " + caso);
}
"""


def _rodar(caso):
    subprocess.run(
        ["node", "-e", HARNESS, caso, str(FILA_JS)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
    )


def test_fila_mantem_execucao_serial():
    _rodar("serial")


def test_fila_so_inicia_executor_quando_o_cartao_vira_rodando():
    _rodar("iniciar-serial")


def test_fila_limita_gravacoes_de_progresso():
    _rodar("progresso")


def test_fila_mostra_e_persiste_progresso_real_de_cada_arquivo():
    _rodar("itens")


def test_fila_separa_progresso_da_etapa_do_progresso_por_arquivo():
    _rodar("etapa")


def test_fila_reidrata_etapa_sem_voltar_para_100_por_arquivo():
    _rodar("etapa-reidratar")


def test_fila_persiste_conclusao_e_falha():
    _rodar("transicoes")


def test_fila_resolve_falha_quando_o_xml_e_importado_depois():
    _rodar("resolver-importacao")


def test_cancelar_para_o_atual_e_continuar_retoma():
    _rodar("cancelar")


def test_fila_reidrata_e_corrige_execucao_duplicada():
    _rodar("reidratar")


def test_diretor_interrompido_nao_vira_zumbi_rodando_no_reload():
    _rodar("diretor-reload")


def test_diretor_esperando_na_fila_vira_interrompido_no_reload():
    _rodar("diretor-na-fila-reload")


def test_diretor_na_fila_pausada_nao_prende():
    _rodar("diretor-na-fila-pausada")


def test_fila_aceita_so_o_contrato_aprovado():
    _rodar("contrato")


def test_fila_aceita_o_tipo_producao_da_fila_automatizada():
    _rodar("producao-contrato")


def test_producao_sobrevive_ao_reload_do_painel():
    _rodar("producao-sobrevive")


def test_fila_aceita_o_tipo_narrativa_da_conversa_da_falas():
    _rodar("narrativa-contrato")


def test_ui_da_fila_diz_montando_narrativa_e_abre_a_falas():
    harness = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const contexto = {window:{VIBE:{}}, JSON, Array, Number, String, Math, Date};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
const ui = contexto.window.VIBE.filaUI;
const t = {id:"narrativa-abc-montar-1", tipo:"narrativa", estado:"rodando", origem:"voce",
  rotulo:"Montando a proposta", progresso:{feito:2,total:6}, criadoEm:1, atualizadoEm:1};
assert.strictEqual(ui.nome(t), "Montando narrativa");
t.etapa = "montando a proposta 1";
assert.strictEqual(ui.nome(t), "Montando narrativa: montando a proposta 1");
"""
    subprocess.run(["node", "-e", harness, str(FILA_UI_JS)], cwd=RAIZ, check=True,
                   capture_output=True, text=True)
    src = FILA_UI_JS.read_text(encoding="utf-8")
    # «abrir a etapa» de um trabalho da narrativa leva a Takes › FALAS
    assert 'trab.tipo === "narrativa") { return { etapa: "falas", nome: "Takes › FALAS", falas: true }; }' in src
    assert "VIBE.takesFalas.abrirEm({});" in src and 'nav.irAba("takes");' in src


def test_ui_da_fila_decide_estado_cor_e_vazio():
    harness = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const contexto = {window:{VIBE:{}}, JSON, Array, Number, String, Math, Date};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
const ui = contexto.window.VIBE.filaUI;
const trab = (id, estado, atualizadoEm=1) => ({
  id, tipo:id === "t" ? "transcricao" : "movimento", estado, origem:"corrente",
  rotulo:"x", progresso:{feito:2,total:10}, criadoEm:1, atualizadoEm, erro:"2 ficaram de fora"
});
assert.strictEqual(ui.modelo([], false, {}).estado, "vazia");
let m = ui.modelo([trab("f", "falha", 3), trab("t", "rodando"), trab("m", "na_fila")], false, {});
assert.strictEqual(m.estado, "rodando");
assert.strictEqual(m.atual.id, "t");
assert.deepStrictEqual(m.proximos.map(x => x.id), ["m"]);
m = ui.modelo([trab("f", "falha", 3), trab("m", "na_fila")], true, {});
assert.strictEqual(m.estado, "pausada");
m = ui.modelo([trab("f1", "falha", 2), trab("f2", "falha", 4)], false, {});
assert.strictEqual(m.estado, "falha");
assert.strictEqual(m.atual.id, "f2");
assert.strictEqual(ui.modelo([trab("f2", "falha")], false, {f2:true}).estado, "vazia");
assert.strictEqual(ui.nome(trab("t", "rodando")), "transcrevendo fala");
const espera = trab("t", "na_fila"); espera.rotulo = "fala esperando os proxies";
assert.strictEqual(ui.nome(espera), "fala esperando os proxies");
assert.strictEqual(ui.pct(trab("t", "rodando")), 20);
const comTempo = trab("t", "rodando"); comTempo.iniciadoEm = 1;
assert.strictEqual(ui.tempoRestante(comTempo, 60001), "cerca de 4 min restantes");
comTempo.progresso = {feito:0,total:10};
assert.strictEqual(ui.tempoRestante(comTempo, 60001), "calculando tempo…");
const comItens = trab("m", "rodando");
comItens.itens = [
  {id:"a", nome:"A.MOV", estado:"ritmo_ok"},
  {id:"b", nome:"B.MOV", estado:"movimento_ok"},
  {id:"c", nome:"C.MOV", estado:"cache"},
  {id:"d", nome:"D.MOV", estado:"erro"}
];
const resumo = ui.resumoItens(comItens);
assert.strictEqual(resumo.feitos, 3);
assert.strictEqual(resumo.total, 4);
assert.strictEqual(resumo.erros, 1);
const porArquivo = trab("m", "rodando"); porArquivo.etapa = "analisando fontes";
porArquivo.itens = comItens.itens;
porArquivo.progresso = {feito: 2, total: 4};
assert.strictEqual(ui.mostraArquivos(porArquivo), true);
assert.strictEqual(ui.contagem(porArquivo, true), "2 de 4");
const porEtapa = trab("m", "rodando"); porEtapa.etapa = "analisando takes com IA";
porEtapa.itens = comItens.itens;
porEtapa.progresso = {feito: 1455, total: 2000};
assert.strictEqual(ui.nome(porEtapa), "decupando: analisando takes com IA");
assert.strictEqual(ui.contagem(porEtapa, true), "1455 de 2000");
assert.strictEqual(ui.mostraArquivos(porEtapa), false);
assert.strictEqual(ui.pct(porEtapa), 73);
porEtapa.etapaIndice = 4; porEtapa.etapaTotal = 6;
assert.strictEqual(ui.textoProgresso(porEtapa), "etapa 4/6 \u2014 analisando takes com IA \u00b7 73%");
porEtapa.progresso = {feito: 2000, total: 2000};
assert.strictEqual(ui.pct(porEtapa), 99, "etapa concluida ainda nao pode parecer trabalho encerrado");
assert.strictEqual(ui.contagem(porEtapa, true), "finalizando\u2026");
const noPremiere = trab("m", "rodando"); noPremiere.etapa = "importando timeline no Premiere";
noPremiere.progresso = {feito: 6, total: 6};
assert.strictEqual(ui.textoProgresso(noPremiere), "importando timeline no Premiere \u00b7 99%");
"""
    subprocess.run(
        ["node", "-e", harness, str(FILA_UI_JS)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
    )


def test_faixa_interrompida_pode_ser_tirada_da_fila():
    src = FILA_UI_JS.read_text(encoding="utf-8")
    # a barra "interrompido" ganhou saida: tirar da fila (descartar) em vez de
    # so poder esperar as 48h da validade
    assert 'if (m.estado === "interrompido")' in src
    assert "fila.descartar(m.atual.id)" in src
    assert "tirar da fila" in src


def test_continuar_diretor_nao_diz_abra_decupar():
    harness = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const toasts = [];
function elemento(tag) {
  return {
    tagName: String(tag || "").toUpperCase(), className: "", textContent: "", title: "",
    type: "", disabled: false, style: {}, children: [], listeners: {}, innerHTML: "",
    appendChild: function (filho) { this.children.push(filho); return filho; },
    setAttribute: function (nome, valor) { this[nome] = valor; },
    addEventListener: function (nome, fn) { this.listeners[nome] = fn; }
  };
}
function acharBotao(no, texto) {
  if (no.tagName === "BUTTON" && no.textContent.indexOf(texto) >= 0) { return no; }
  for (let i = 0; i < no.children.length; i++) {
    const achado = acharBotao(no.children[i], texto);
    if (achado) { return achado; }
  }
  return null;
}
const diretor = {
  id:"d1", tipo:"diretor", estado:"na_fila", origem:"voce", rotulo:"montando com o Diretor",
  progresso:{feito:0,total:1}, criadoEm:1, atualizadoEm:1, erro:null
};
const fila = {
  listar: function () { return [diretor]; }, pausada: function () { return true; },
  assinar: function () {}
};
const contexto = {
  window:{VIBE:{
    fila:fila,
    ponte:{lerMemoria:function () { return {}; }},
    filaFluxos:{continuar:function () { return false; }},
    ui:{toast:function (msg, tipo) { toasts.push({msg:msg, tipo:tipo}); }}
  }},
  document:{createElement:elemento}, Promise, JSON, Array, Number, String, Math, Date
};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
const host = contexto.window.VIBE.filaUI.el();
const continuar = acharBotao(host, "continuar");
assert.ok(continuar, "a faixa pausada precisa mostrar o botao continuar");
continuar.listeners.click();
assert.strictEqual(toasts.length, 1);
assert.strictEqual(toasts[0].msg.indexOf("Abra Decupar"), -1);
// cutover F6: a montagem do Diretor virou a etapa 8 da linha da aba Produzir.
// O recado continua tendo que dizer ONDE refazer o trabalho.
assert.ok(toasts[0].msg.indexOf("Produzir ▸ Gerar ideia") >= 0, toasts[0].msg);
"""
    subprocess.run(
        ["node", "-e", harness, str(FILA_UI_JS)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
    )


def test_movimento_liga_eventos_de_arquivo_a_fila_manual_e_automatica():
    src = FLUXO_JS.read_text(encoding="utf-8")
    assert "fila.atualizarItem(idFilaManual, o)" in src
    assert "fila.atualizarItem(idFila, o)" in src
    assert 'itens: tipo === "movimento" ? itensFilaMovimento(manifest) : []' in src
    assert "function progressoDecupagem(tipo, idFila, progLocal)" in src
    assert "var progManual = progressoDecupagem(tipo, idFilaManual, prog);" in src
    # a vírgula final é de propósito: a chamada manual ganhou `acervoNome,
    # acervoModo` no fim (acervos nomeados). O que esta guarda protege continua
    # o mesmo — progManual e hooks são o 5º/6º argumento, nessa ordem, senão os
    # eventos por arquivo não chegam na fila.
    assert "rodarDecupagem(tipo, manifest, advOuro.value, advSprites.checked, progManual, hooks," in src
    assert "var progFaixa = progressoDecupagem(tipo, idFila, null);" in src
    assert 'rodarDecupagem(tipo, manifest, "", false, progFaixa, hooksFila)' in src
    assert "dados.feito = k; dados.total = n; dados.etapa = r" in src


def test_fila_mapeia_as_seis_etapas_conhecidas():
    src = FILA_JS.read_text(encoding="utf-8")
    etapas = {
        "analisando fontes": 1,
        "pontuando candidatos": 2,
        "classificando takes": 3,
        "analisando takes com IA": 4,
        "gerando miniaturas": 4,
        "montando entrega": 5,
        "gravando resultado": 6,
    }
    for rotulo, indice in etapas.items():
        assert f'"{rotulo}": {indice}' in src
    assert "trab.etapaIndice" in src
    assert "trab.etapaTotal" in src


def test_fluxo_marca_importacao_do_xml_como_etapa_do_host():
    src = FLUXO_JS.read_text(encoding="utf-8")
    marca = 'fila.atualizar(idFilaManual, { etapa: "importando timeline no Premiere" });'
    importar = "ponte.importarXml(resumo.xml, true)"
    assert marca in src
    assert src.index(marca) < src.index(importar, src.index(marca))


def test_ponte_espelha_progresso_avisos_e_stderr_no_log_persistente():
    src = PONTE_JS.read_text(encoding="utf-8")
    assert "function espelharPainelLog(script, linha)" in src
    assert 'join(pasta, "analise")' in src
    assert 'join(pastaAnalise, "painel.log")' in src
    assert 'painel.log.1' in src
    assert "1024 * 1024" in src
    assert "fs.appendFileSync" in src
    assert "/^(PROGRESS|AVISO)\\b/.test(line)" in src
    assert 'espelharPainelLog(script, "STDERR " + err.trim())' in src
