"""Contrato da UI CEP para o opt-in do Diretor Criativo."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
FLUXO = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"


def test_contrato_puro_do_motor_criativo_no_javascript_real():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm"), path = require("path");
const project = process.argv[2].replace(/\\/g, "/");
const VIBE = {
  estacoes: {}, views: {}, config: {PROJECT: project},
  ui: {}, icons: {}, estado: {}, fila: {}, proxyVigia: {}, briefing: {},
  env: {}, ponte: {CANCELADO: {}}
};
const context = {
  window: {VIBE}, document: {}, console, Promise, JSON, Object, Array, Number,
  String, Boolean, Math, Date, RegExp, Error, isFinite, parseInt, parseFloat,
  setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0,
  clearInterval: () => {}
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context, {filename: process.argv[1]});
const dc = context.window.VIBE.diretorCriativoUI;

assert.strictEqual(dc.receitas.length, 5);
dc.receitas.forEach((receita) => {
  const full = path.join(project, "brain", "diretor_criativo", "receitas", receita.arquivo);
  assert.strictEqual(fs.existsSync(full), true, "receita ausente: " + receita.arquivo);
});
assert.strictEqual(dc.receitaPadrao("formatura"), "formatura");
assert.strictEqual(dc.receitaPadrao("nao-existe"), "nicho");
assert.strictEqual(dc.caminhoReceita("emocional").endsWith(
  "/brain/diretor_criativo/receitas/styledna_assinatura_emocional.json"), true);

assert.strictEqual(dc.normalizarOusadia(-2), 0);
assert.strictEqual(dc.normalizarOusadia(2), 1);
assert.strictEqual(dc.normalizarOusadia("x"), 0.5);
assert.strictEqual(dc.rotuloOusadia(0.1), "segura");
assert.strictEqual(dc.rotuloOusadia(0.5), "equilibrada");
assert.strictEqual(dc.rotuloOusadia(0.9), "mais ousada");

let r = dc.resumoMotor({resumo:{opcoes:[{
  motor:"diretor_criativo", fallback:false, ritmo_planejado:2, ritmo_aplicado:0,
  normalizacoes_planejadas:1, normalizacoes_aplicadas:0
}]}}, true);
assert.strictEqual(r.novo, true);
assert.strictEqual(r.fallback, false);
let suffix = dc.sufixoAplicacao(r.opcao);
assert.strictEqual(suffix.includes("ritmo planejado, ainda não aplicado"), true);
assert.strictEqual(suffix.includes("enquadramentos planejados, ainda não aplicados"), true);
assert.strictEqual(/ritmo aplicado/.test(suffix), false);

r = dc.resumoMotor({resumo:{opcoes:[{
  motor:"legado", fallback:true,
  motivo_fallback:"motor avancado ainda nao concatena camadas multi-BPM; use o legado"
}]}}, true);
assert.strictEqual(r.novo, false);
assert.strictEqual(r.fallback, true);
assert.strictEqual(r.motivo, "esta versão trabalha com uma grade de música por vez");

r = dc.resumoMotor({resumo:{opcoes:[{}]}}, false);
assert.strictEqual(r.texto, "motor clássico");
assert.strictEqual(r.fallback, false);

const eventos = [
  {id:"esq", tipo:"slowmo_constante", alvo:{track:0,start:1,end:2,orig:"F:/A.mov",take_id:"A"},
   params:{velocidade:0.5,reverso:false,boomerang:false}, resultado:{status:"aplicado"}},
  {id:"dir-v1", tipo:"speed_ramp_linear", alvo:{track:0,start:5,end:6,orig:"F:/B.mov",take_id:"B"},
   params:{ponta:"out",interpolacao:"linear",reverso:false,boomerang:false},
   resultado:{status:"aplicado",limitado:true}},
  {id:"dir-v2", tipo:"speed_ramp_linear", alvo:{track:1,start:5,end:6,orig:"F:/C.mov",take_id:"C"},
   params:{ponta:"in",interpolacao:"linear",reverso:false,boomerang:false},
   resultado:{status:"pulado",motivo:"gate"}}
];
assert.deepStrictEqual(Array.from(dc.ordenarRitmo(eventos), x => x.ev.id), ["dir-v2","dir-v1","esq"]);
assert.strictEqual(dc.validarRitmo(eventos[0]), "");
assert.strictEqual(dc.validarRitmo({id:"invalido-reverso", tipo:"speed_ramp_linear", alvo:eventos[0].alvo,
  params:{ponta:"in",interpolacao:"linear",reverso:true}}).includes("reverso"), true);
const rr = dc.resumirRitmo(eventos);
assert.strictEqual(rr.planejados, 3);
assert.strictEqual(rr.aplicados, 2);
assert.strictEqual(rr.pulados, 1);
assert.strictEqual(rr.limitados, 1);

const fxr = {aplicados:0,falhas:0,parcial:false,residuos:0,avisos:[]};
dc.resumirEfeito(fxr, {aplicados:1,pulados:1,parcial:true,residuos:2,
  avisos:["componente ficou no clipe","segundo aviso"]});
dc.resumirEfeito(fxr, {aplicados:1,pulados:0,avisos:["componente ficou no clipe"]});
assert.strictEqual(fxr.aplicados, 2);
assert.strictEqual(fxr.falhas, 1);
assert.strictEqual(fxr.parcial, true);
assert.strictEqual(fxr.residuos, 2);
assert.deepStrictEqual(Array.from(fxr.avisos), ["componente ficou no clipe","segundo aviso"]);
const alertaFx = dc.alertaEfeitos(fxr);
assert.strictEqual(alertaFx.includes("2 resíduo(s)"), true);
assert.strictEqual(alertaFx.includes("aviso: componente ficou no clipe (+1)"), true);
assert.strictEqual(dc.alertaEfeitos({parcial:true,falhas:0,residuos:0,avisos:[]})
  .includes("terminou parcialmente"), true);
assert.strictEqual(dc.alertaEfeitos({parcial:false,falhas:0,residuos:0,avisos:[]}), "");
"""
    subprocess.run(
        ["node", "-e", harness, str(FLUXO), str(ROOT)],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )


def test_argv_e_defaults_do_opt_in_preservam_o_legado():
    js = FLUXO.read_text(encoding="utf-8")
    gerador = (FLUXO.parent / "diretor-args.js").read_text(encoding="utf-8")
    snapshot_js = (FLUXO.parent / "diretor-snapshot.js").read_text(encoding="utf-8")
    assert 'ligado: salvoCriativo.ligado === true' in js
    assert 'dialInput.step = "0.05"' in js
    assert 'dialInput.value = String(d.criativo.ousadia)' in js
    # o pedido do Manual leva o que a tela mostra; o argv nasce no gerador único
    assert 'criativo: { ligado: usarCriativo,' in js
    assert 'ousadia: normalizarOusadia(d.criativo && d.criativo.ousadia)' in js
    assert 'var args = VIBE.diretorSnapshot.args(snapshotDiretor, pedido);' in js
    assert 'VIBE.diretorArgs.montar(pedido)' in snapshot_js
    assert '"--motor-criativo", usarCriativo ? "1" : "0"' in gerador
    assert '"--receita-criativa", usarCriativo ? str(criativo.receitaCaminho) : ""' in gerador
    # a ousadia é a do editor em qualquer origem (o 0.5 fixo nos markers morreu)
    assert '"0.5" :' not in gerador
    assert '"--cpm", (usarCriativo || origem === "markers") ? "0"' in gerador
    assert 'if (!usarCriativo && p.corte)' in gerador
    assert 'var gen = !usarCriativo && str(p.narrativa) === "livre"' in gerador


def test_toggle_cronologico_no_diretor_criativo():
    """O toggle cronológico do motor Criativo: estado, persistência, flag e aviso."""
    js = FLUXO.read_text(encoding="utf-8")
    # estado + persistência (default OFF por `=== true`)
    assert 'cronologico: salvoCriativo.cronologico === true' in js
    assert 'cronologico: d.criativo.cronologico === true' in js
    # toggle no bloco Criativo (embaixo da Ousadia)
    assert 'Seguir a ordem do evento (cronológico)' in js
    assert "Não anula sua receita" in js
    assert 'd.criativo.cronologico = toggleCrono.valor()' in js
    # some no institucional (não tem efeito lá)
    assert 'cronoField.style.display = d.modo === "institucional" ? "none" : ""' in js
    # envia --cronologico só no motor novo, sem tocar no legado
    assert 'cronologico: !!(d.criativo && d.criativo.cronologico) }' in js
    gerador = (FLUXO.parent / "diretor-args.js").read_text(encoding="utf-8")
    # WP5f (F1/F8): a ordem é UMA escolha com três valores; «cronologica» ainda
    # emite --cronologico (sinônimo que os planos congelados entendem) e --ordem
    assert 'var ordem = normalizarOrdem(p);' in gerador
    assert 'if (usarCriativo && ordem === "cronologica") { args.push("--cronologico"); }' in gerador
    assert 'if (ordem !== "ia") { args.push("--ordem", ordem); }' in gerador
    # o snapshot grava a ordem (recipe.order + legado.ordem) e migra o booleano
    assert 'function ordemCriativa(c) {' in js
    assert 'order: ordemCriativa(d.criativo),' in js
    assert 'd.criativo.cronologico = d.criativo.ordem === "cronologica";' in js
    # aviso de degradação chega do RESUMO ao painel
    assert 'opCrono.cronologico.degradado' in js
    assert 'opCrono.cronologico.aviso' in js


def test_acervo_existente_valido_libera_o_diretor_sem_exigir_o_ativo():
    js = FLUXO.read_text(encoding="utf-8")
    assert 'var poolDiretor = d.fonte === "memoria" ? _ouroMultiEvento() : null;' in js
    assert 'd.fonte === "memoria" && (!poolDiretor || !poolDiretor.takes.length)' in js


def test_papel_da_fala_e_o_unico_mestre_do_estado_ligado():
    js = FLUXO.read_text(encoding="utf-8")
    editor = js.split("function renderFalaDiretor(d)", 1)[1].split(
        "function renderDiretor()", 1
    )[0]
    assert 'ui.toggle("Fala"' not in editor
    assert 'mestre.querySelector("input")' not in editor
    assert 'd.fala.ligado = true' in editor
    assert 'if (d.falaPapel !== "off")' in js


def test_dropdown_substitui_o_toggle_do_diretor_criativo():
    """Reorg 2026-07-19: o opt-in virou o dropdown 'Como cortar?'; o toggle
    escondido 'Usar o Diretor Criativo' e o 'Estilo de montagem' morreram."""
    js = FLUXO.read_text(encoding="utf-8")
    # o toggle/motor antigo morreu (o dropdown agrupado o substitui)
    assert "Usar o Diretor Criativo neste rascunho" not in js
    assert "Motor de montagem" not in js
    assert "Estilo de montagem" not in js
    # dropdown agrupado: regras -> clássico; assinatura -> criativo + receita
    assert 'campoMontar("Como cortar?"' in js
    assert '["festa_eletronica", "formatura", "emocional"]' in js
    assert 'if (dropCerebro.value === "regras") { d.criativo.ligado = false; }' in js
    assert 'd.criativo.receita = dropCerebro.value' in js
    # a Ousadia (slider criativo) segue viva na aba Cortar da assinatura
    assert 'dialInput.step = "0.05"' in js
    assert 'dialInput.value = String(d.criativo.ousadia)' in js
    # contrato puro exposto para UXP/testes do painel
    assert "VIBE.montagemUI" in js
