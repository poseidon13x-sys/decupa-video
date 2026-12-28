# -*- coding: utf-8 -*-
"""Fatia 3A — recusa com ação: o mecanismo da Livre servindo o painel inteiro.

A aba Livre já não abandona o editor: quando barra um gesto, ela diz o motivo
E oferece o gesto que destrava. O resto do painel ainda dá o recado seco e some
em 3,2s. Estes testes travam o mecanismo extraído (recusa.js), provam que a
Livre continua lendo a recusa exatamente como sempre leu e que nenhum botão
novo é oferecido quando ele não resolve nada.
"""
import re
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
RECUSA_JS = V4 / "recusa.js"
LIVRE_JS = V4 / "livre.js"
UI_JS = V4 / "ui.js"
ICONS_JS = V4 / "icons.js"
FLUXO_JS = V4 / "fluxo.js"
TAKES_JS = V4 / "takes.js"
INDEX4 = RAIZ / "extension-vibe" / "index4.html"


def _node(script: str, *arquivos: Path) -> None:
    r = subprocess.run(
        ["node", "-e", script, *map(str, arquivos)],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert r.returncode == 0, r.stdout + r.stderr


SANDBOX = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
function carregar(indices, extras) {
  const VIBE = {};
  const sandbox = Object.assign({window:{VIBE}, VIBE, console, JSON, Object, Array, Number,
    String, Boolean, Math, Date, RegExp, Error, isFinite, isNaN,
    setTimeout:()=>0, clearTimeout:()=>{}}, extras || {});
  sandbox.window.VIBE = VIBE;
  vm.createContext(sandbox);
  indices.forEach(i => vm.runInContext(fs.readFileSync(process.argv[i], "utf8"),
    sandbox, {filename:process.argv[i]}));
  return sandbox;
}
"""


def test_o_modulo_le_a_recusa_exatamente_como_a_livre_sempre_leu():
    """A tabela de leitura é a da Livre, letra por letra. Ela é o padrão-ouro."""
    harness = SANDBOX + r"""
const S = carregar([1]);
const resolver = S.VIBE.recusa.resolver;
const casos = [
  ["Essa ferramenta corta na grade da batida e ainda não existe uma — crie a grade em Produzir ▸ Música e batida.",
   "produzir-musica", "Criar a grade da música", "Esta sequência ainda não tem grade."],
  ["Selecione exatamente 2 clipes de áudio: a fala e a música.",
   "reler-selecao", "Ler seleção", "A seleção ainda não serve para esta ferramenta."],
  ["não há outro take de fonte diferente na pool",
   "escolher-pool", "Escolher pool", "Falta um take que sirva para esta troca."],
  ["os originais pesados precisam de proxy",
   "produzir-proxies", "Criar proxies", "Faltam proxies para proteger os originais."],
  ["Abra uma sequência no Premiere primeiro.",
   "reler-selecao", "Ler seleção", "A seleção ainda não serve para esta ferramenta."],
  ["a mídia não encontrada no projeto",
   "localizar-arquivo", "Localizar arquivo",
   "O arquivo deste take não foi confirmado no caminho salvo."],
  ["Escolha um overlay primeiro.",
   "ajustes-ferramenta", "Escolher overlay",
   "Escolha um overlay para usar nas transições."],
  ["Traga o material do projeto em Produzir ▸ Brutos primeiro.",
   "produzir-brutos", "Abrir Produzir ▸ Brutos", "Falta trazer o material deste projeto."],
  // cutover F6: a frase mudou, mas recado de erro é texto solto (motor em
  // python, projeto velho, log de ontem). A leitura antiga continua de pé —
  // deixar de reconhecê-la só tiraria o botão de quem mais precisa dele.
  ["Configure o projeto no Preparar primeiro.",
   "produzir-brutos", "Abrir Produzir ▸ Brutos", "Falta trazer o material deste projeto."]
];
casos.forEach(([m, destino, rotulo, texto]) => {
  const r = resolver(m);
  assert.strictEqual(r.destino, destino, m);
  assert.strictEqual(r.rotulo, rotulo, m);
  assert.strictEqual(r.texto, texto, m);
});
const solto = resolver("falha inesperada do host");
assert.strictEqual(solto.destino, "tentar-de-novo");
assert.strictEqual(solto.texto, "falha inesperada do host", "a mensagem crua sobrevive");
assert.strictEqual(resolver("").texto, "Não deu para concluir.");
"""
    _node(harness, RECUSA_JS)


def test_a_livre_continua_lendo_pelo_mesmo_mecanismo_e_nao_guarda_copia():
    """Extrair não pode duplicar: a Livre passa a chamar o módulo, sem cópia local."""
    harness = SANDBOX + r"""
const S = carregar([1, 2], {document:{readyState:"loading", addEventListener:()=>{},
  getElementById:()=>null}, Promise, setInterval:()=>0, clearInterval:()=>{}});
const F = S.VIBE.livreFatia7;
assert.ok(F && F.resolverRecusa, "a Livre continua expondo resolverRecusa");
[["crie a grade", "produzir-musica"], ["playhead", "reler-selecao"],
 ["offline", "localizar-arquivo"], ["take compatível", "escolher-pool"],
 ["Escolha um overlay primeiro", "ajustes-ferramenta"],
 ["traga o material do projeto", "produzir-brutos"],
 ["no Preparar primeiro", "produzir-brutos"], ["qualquer outra coisa", "tentar-de-novo"]
].forEach(([m, destino]) => {
  assert.deepStrictEqual(F.resolverRecusa(m), S.VIBE.recusa.resolver(m), m);
  assert.strictEqual(F.resolverRecusa(m).destino, destino, m);
});
"""
    _node(harness, RECUSA_JS, LIVRE_JS)
    fonte = LIVRE_JS.read_text(encoding="utf-8")
    assert "Faltam proxies para proteger os originais." not in fonte, (
        "a tabela de leitura saiu da Livre; ficar com uma cópia é ter duas verdades")
    assert "VIBE.recusa.resolver" in fonte, "a Livre lê a recusa pelo módulo comum"
    assert 'regra.destino === "ajustes-ferramenta"' in fonte
    assert "VIBE.dock.abrirAjustes(id)" in fonte


def test_o_plano_so_oferece_botao_quando_o_botao_resolve():
    """Botão que não resolve é pior que nenhum botão (mesma lei da tela vazia)."""
    harness = SANDBOX + r"""
const S = carregar([1]);
const plano = S.VIBE.recusa.plano;

const semPista = plano("A faixa parece travada.");
assert.strictEqual(semPista.temAcao, false,
  "sem destino navegável e sem ação do chamador, o toast fica seco como hoje");
assert.strictEqual(semPista.texto, "A faixa parece travada.");
assert.strictEqual(semPista.tipo, "erro");

// os destinos de ontem continuam entrando (nenhuma das chamadas espalhadas
// pelo painel foi renomeada); quem traduz é o módulo, num lugar só
const naveg = plano("Traga o material do projeto em Produzir ▸ Brutos primeiro.",
  {destino:"preparar"});
assert.strictEqual(naveg.temAcao, true);
assert.strictEqual(naveg.rotulo, "Abrir Produzir ▸ Brutos");
assert.strictEqual(naveg.destino, "produzir-brutos");

// o `foco` legado é mais específico que o destino: ele sempre soube de qual
// dos dois blocos do antigo Preparar se tratava
const comFoco = plano("Decupe o movimento primeiro.",
  {tipo:"info", destino:"preparar", foco:".modulo-decupar"});
assert.strictEqual(comFoco.tipo, "info");
assert.strictEqual(comFoco.destino, "produzir-decupagem");
assert.strictEqual(comFoco.rotulo, "Abrir Produzir ▸ Decupagem");
assert.strictEqual(comFoco.foco, ".modulo-decupar");

const proprio = plano("nenhum take no filtro atual pra virar pool",
  {rotulo:"Limpar os filtros", aoAgir:()=>{}});
assert.strictEqual(proprio.temAcao, true);
assert.strictEqual(proprio.rotulo, "Limpar os filtros");

const semRotulo = plano("nenhum take no filtro atual pra virar pool", {aoAgir:()=>{}});
assert.strictEqual(semRotulo.temAcao, false, "ação sem nome não vira botão");

const inventado = plano("Selecione os clipes de voz na timeline pra limpar.",
  {destino:"reler-selecao"});
assert.strictEqual(inventado.temAcao, false,
  "'ler seleção' só existe dentro da Livre; fora dela o chamador precisa dar a ação");
"""
    _node(harness, RECUSA_JS)


def test_o_botao_leva_para_a_etapa_certa():
    """Cutover F6: as telas «Preparar» e «Montar» viraram ETAPAS da linha
    única. O botão da recusa entra pela porta da aba, que abre a etapa, navega
    e rola a tela até o bloco — sem passar por nenhuma aba que morreu."""
    harness = SANDBOX + r"""
const S = carregar([1]);
const passos = [], patches = [];
let focado = null;
S.VIBE.nav = {
  irAba:(a)=>passos.push("aba:"+a),
  irProduzir:(etapa, foco)=>{ passos.push("produzir:"+etapa+" "+foco); return true; }
};
S.VIBE.estado = {patch:(p)=>patches.push(JSON.stringify(p))};
S.document = {querySelector:(sel)=>(sel === ".cfg-chave" ?
  {scrollIntoView:()=>{ focado = sel; }} : null)};

assert.strictEqual(S.VIBE.recusa.ir("preparar"), true);
assert.deepStrictEqual(passos, ['produzir:brutos [data-etapa="brutos"]'],
  "«preparar» sem foco é o começo do material: a etapa 1");

passos.length = 0;
S.VIBE.recusa.ir("preparar", {foco:".modulo-decupar"});
assert.deepStrictEqual(passos, ['produzir:decup [data-etapa="decup"]'],
  "o foco legado dizia a sub-etapa: «.modulo-decupar» é a etapa 3");

passos.length = 0;
S.VIBE.recusa.ir("montar-som");
assert.deepStrictEqual(passos, ['produzir:musica [data-etapa="musica"]'],
  "a grade da batida mora na etapa 4");

passos.length = 0;
S.VIBE.recusa.ir("montar-fala");
assert.deepStrictEqual(passos, ['produzir:fala [data-etapa="fala"]']);

assert.deepStrictEqual(patches, [],
  "nenhuma recusa escreve no registro de uma aba que não existe mais");

// as telas que continuam sendo aba seguem pelo caminho de sempre, com foco
passos.length = 0;
S.VIBE.recusa.ir("config", {foco:".cfg-chave"});
assert.deepStrictEqual(passos, ["aba:config"]);
assert.strictEqual(focado, ".cfg-chave", "e o bloco pedido entra em cena");

passos.length = 0;
assert.strictEqual(S.VIBE.recusa.ir("tentar-de-novo"), false,
  "destino sem tela não navega nada");
assert.deepStrictEqual(passos, []);

// interruptor de emergência: com a aba Produzir ausente a porta diz NÃO, e a
// rede de migração do nav.js aterrissa o editor numa tela que existe
passos.length = 0;
S.VIBE.nav.irProduzir = () => false;
assert.strictEqual(S.VIBE.recusa.ir("preparar"), true);
assert.deepStrictEqual(passos, ["aba:produzir"]);
"""
    _node(harness, RECUSA_JS)


def test_o_toast_com_acao_espera_o_editor_e_o_toast_de_hoje_nao_muda():
    """Um botão que some em 3,2s não é ação. O toast seco continua igual."""
    harness = SANDBOX + r"""
const fs2 = require("fs");
const pendentes = [];
function elemento(tag) {
  return { tagName:String(tag).toUpperCase(), id:"", className:"", style:{}, filhos:[],
    ouvintes:{}, textContent:"", innerHTML:"", parentNode:null, title:"",
    setAttribute:function (k, v) { this[k] = v; },
    appendChild:function (c) { c.parentNode = this; this.filhos.push(c); return c; },
    removeChild:function (c) { this.filhos = this.filhos.filter(x => x !== c); c.parentNode = null; },
    addEventListener:function (n, f) { this.ouvintes[n] = f; },
    querySelector:function () { return null; },
    classList:{ _s:{}, add:function (c) { this._s[c] = true; },
      remove:function (c) { delete this._s[c]; },
      contains:function (c) { return !!this._s[c]; },
      toggle:function () {} } };
}
function achar(raiz, teste) {
  if (teste(raiz)) { return raiz; }
  for (const f of raiz.filhos || []) { const r = achar(f, teste); if (r) { return r; } }
  return null;
}
const corpo = elemento("body");
const doc = { body:corpo, createElement:elemento,
  getElementById:(id)=>achar(corpo, e => e.id === id) };
const VIBE = {};
const sandbox = {window:{VIBE}, VIBE, document:doc, console, JSON, Object, Array, Number,
  String, Boolean, Math, Date, RegExp, Error, isFinite, isNaN,
  setTimeout:(fn, ms)=>{ pendentes.push({fn, ms}); return pendentes.length; },
  clearTimeout:()=>{}};
vm.createContext(sandbox);
[1, 2, 3].forEach(i => vm.runInContext(fs2.readFileSync(process.argv[i], "utf8"),
  sandbox, {filename:process.argv[i]}));
function correr(ms) {
  pendentes.filter(p => p.ms <= ms).forEach(p => p.fn());
}

// 1) toast de hoje: nenhum botão, some sozinho
const seco = VIBE.ui.toast("Não consegui salvar a grade.", "erro");
assert.strictEqual(seco.filhos.filter(f => f.tagName === "BUTTON").length, 0);
assert.ok(pendentes.some(p => p.ms === 3200), "o toast seco continua sumindo em 3,2s");
assert.ok(!/toast-com-acao/.test(seco.className), seco.className);

// 2) toast com ação: botão de verdade e nada de sumiço automático
pendentes.length = 0;
let clicou = 0;
const vivo = VIBE.ui.toast("Traga o material do projeto em Produzir ▸ Brutos primeiro.", "info",
  { acao: { rotulo:"Abrir Produzir ▸ Brutos", aoClicar:function () { clicou++; } } });
assert.ok(/toast-com-acao/.test(vivo.className), vivo.className);
assert.ok(!pendentes.some(p => p.ms === 3200),
  "toast com ação não pode evaporar antes de o editor alcançar o botão");
const botoes = vivo.filhos.filter(f => f.tagName === "BUTTON");
assert.strictEqual(botoes.length, 2, "um botão que resolve e um para dispensar");
assert.strictEqual(botoes[0].textContent, "Abrir Produzir ▸ Brutos");
botoes[0].ouvintes.click({preventDefault(){}, stopPropagation(){}});
assert.strictEqual(clicou, 1);
correr(400);
assert.strictEqual(vivo.parentNode, null, "depois de agir, o aviso sai da tela");

// 3) só um aviso com ação de cada vez
const a = VIBE.ui.toast("primeira", "erro", {acao:{rotulo:"Abrir Produzir ▸ Brutos", aoClicar(){}}});
const b = VIBE.ui.toast("segunda", "erro", {acao:{rotulo:"Abrir Takes", aoClicar(){}}});
correr(400);
assert.strictEqual(a.parentNode, null, "a recusa velha some quando chega a nova");
assert.ok(b.parentNode, "a recusa nova fica");
"""
    _node(harness, ICONS_JS, UI_JS, RECUSA_JS)


def test_avisar_usa_o_toast_e_navega_no_clique():
    harness = SANDBOX + r"""
const S = carregar([1]);
let pedido = null;
const botao = {};
S.VIBE.ui = { toast:function (msg, tipo, opcoes) { pedido = {msg, tipo, opcoes}; return botao; } };
const passos = [];
S.VIBE.nav = {irAba:(a)=>passos.push("aba:"+a),
  irProduzir:(etapa)=>{ passos.push("produzir:"+etapa); return true; }};
S.VIBE.estado = {patch:()=>{}};
S.document = {querySelector:()=>null};

S.VIBE.recusa.avisar("Traga o material do projeto em Produzir ▸ Brutos primeiro.",
  {tipo:"info", destino:"preparar", foco:".modulo-comecar"});
assert.strictEqual(pedido.msg, "Traga o material do projeto em Produzir ▸ Brutos primeiro.");
assert.strictEqual(pedido.tipo, "info");
assert.strictEqual(pedido.opcoes.acao.rotulo, "Abrir Produzir ▸ Brutos");
pedido.opcoes.acao.aoClicar();
assert.deepStrictEqual(passos, ["produzir:brutos"]);

pedido = null;
S.VIBE.recusa.avisar("Não consegui salvar a grade.", {tipo:"erro"});
assert.strictEqual(pedido.opcoes, undefined,
  "sem ação real, avisar() é o toast de hoje e nada mais");
"""
    _node(harness, RECUSA_JS)


def test_index4_carrega_o_mecanismo_antes_de_quem_usa():
    html = INDEX4.read_text(encoding="utf-8")
    assert 'js/v4/recusa.js' in html
    ordem = [html.index('js/v4/recusa.js')]
    for depois in ("js/v4/fluxo.js", "js/v4/takes.js", "js/v4/livre.js"):
        assert ordem[0] < html.index(depois), f"recusa.js precisa carregar antes de {depois}"
