# -*- coding: utf-8 -*-
"""F8: trilha canonica, recorte nao destrutivo e Grade reconciliada.

Os harnesses executam os modulos reais do painel em Node. O contrato fixa a
fatia vertical antes da implementacao: musica escolhida uma vez, janela que
sobrevive no ProjectStore, grade por referencia, pedido inicial so com fatos e
realizacao confirmada por sequenceId + markers + clipe relido do Premiere.
"""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
STORE_JS = V4 / "project-store.js"
BRIEFING_JS = V4 / "briefing.js"
GRADE_JS = V4 / "grade.js"
PORTAO_JS = V4 / "portao.js"
WAVEFORM_JS = V4 / "waveform.js"
FLUXO_JS = V4 / "fluxo.js"
PONTE_JS = V4 / "ponte.js"
EDITAR_JSX = RAIZ / "jsx" / "editar.jsx"


STORE_HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
function copia(v) { return JSON.parse(JSON.stringify(v)); }
function merge(base, patch) {
  Object.keys(patch || {}).forEach(function (k) {
    const v = patch[k];
    if (v && typeof v === "object" && !Array.isArray(v) && base[k] &&
        typeof base[k] === "object" && !Array.isArray(base[k])) merge(base[k], v);
    else base[k] = copia(v);
  });
  return base;
}
let memoria = {
  briefing: {
    tipoEvento: "casamento", receita: "emocional",
    musica: {path: "F:/MIDIA/musica.mp3", origem: "briefing"},
    falasMarcadas: {referencia: "projeto_sem_falas"}
  },
  setup: {orientacao: "vertical", w: 1080, h: 1920, fps: 24},
  sourceSelections: {byId: {sel_1: {id: "sel_1", sourceRefs: [
    {kind: "legacyEvent", legacyKey: "CERIMONIA"},
    {kind: "legacyEvent", legacyKey: "FESTA"}
  ]}}, activeId: "sel_1"},
  recipes: {byId: {recipe_editor: {id: "recipe_editor", revision: 7,
    recipeKey: "emocional", provenance: "user"}}, activeId: "recipe_editor"},
  camadas: [{id: "legada", bpm: 90}]
};
const ponte = {
  lerMemoria: function () { return copia(memoria); },
  salvarMemoria: function (patch) { memoria = merge(copia(memoria), patch); return copia(memoria); },
  transacionarMemoria: function (fn) { return this.salvarMemoria(fn(copia(memoria))); }
};
const window = {VIBE: {ponte: ponte}}; window.window = window;
const contexto = {window, console, JSON, Object, Array, Number, String, Math, Date,
  Error, RegExp, Boolean, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename: process.argv[1]});
const store = window.VIBE.projectStore;

let projeto = store.salvarTrilha({
  sourcePath: "F:/MIDIA/musica.mp3", sourceIn: 10, sourceOut: 70,
  analise: {bpm: 128, duracao: 60}, origem: "grade",
  legacyDraft: {passo: 2, musica: {path: "F:/MIDIA/musica.mp3"},
    sourceIn: 10, sourceOut: 70, bpm: 128}
});
const trilhaId = projeto.soundtracks.activeId;
const trilha = projeto.soundtracks.byId[trilhaId];
assert.ok(/^soundtrack_/.test(trilhaId));
assert.strictEqual(trilha.sourcePath, "F:/MIDIA/musica.mp3");
assert.strictEqual(trilha.sourceIn, 10);
assert.strictEqual(trilha.sourceOut, 70);
assert.strictEqual(trilha.analise.bpm, 128);
assert.strictEqual(trilha.revision, 1);
assert.strictEqual(memoria.briefing.musica.path, "F:/MIDIA/musica.mp3",
  "briefing.musica continua recebendo o espelho por dois ciclos");
assert.strictEqual(memoria.briefing.musica.sourceIn, 10);
assert.strictEqual(memoria.gradeAssistente.sourceOut, 70,
  "gradeAssistente continua sendo o rascunho legado");
assert.strictEqual(memoria.briefing.consumidas.musica, true,
  "a resposta sai do onboarding somente depois de ser absorvida pela Grade");
const pedidoAoEscolher = projeto.directorDrafts.byId[projeto.directorDrafts.activeId].request;
assert.ok(/musica\.mp3/i.test(pedidoAoEscolher) && /128 BPM/.test(pedidoAoEscolher),
  "escolher a musica ja semeia o pedido com os fatos disponiveis");

projeto = store.salvarGrade({
  legacyLayerId: "c1", soundtrackId: trilhaId, bpm: 128,
  sequenceId: "seq-A", sequenceName: "VIBE ▸ EDIÇÃO A",
  firstBeat: 10.25, dropTimes: [30], step: 1,
  durationMode: "musica", durationValue: 0
});
const gradeId = projeto.beatGrids.activeIds[0];
const grade = projeto.beatGrids.byId[gradeId];
assert.strictEqual(grade.soundtrackId, trilhaId);
assert.strictEqual(grade.legacyLayerId, "c1");
assert.strictEqual(grade.state, "saved");
assert.strictEqual(Object.prototype.hasOwnProperty.call(grade, "soundtrack"), false);
assert.strictEqual(memoria.camadas.length, 1,
  "ProjectStore nao apaga nem substitui o writer legado de camadas");
const draft = projeto.directorDrafts.byId[projeto.directorDrafts.activeId];
assert.ok(/casamento/i.test(draft.request));
assert.ok(/128 BPM/.test(draft.request));
assert.ok(/musica\.mp3/i.test(draft.request));
assert.ok(/1 min/.test(draft.request), "o pedido usa a duracao conhecida do recorte");
assert.ok(/vertical/i.test(draft.request));
assert.ok(/2 acervos/i.test(draft.request));
assert.strictEqual(memoria.briefing.consumidas.tipoEvento, true);
assert.strictEqual(memoria.briefing.consumidas.musica, true);
assert.strictEqual(memoria.briefing.consumidas.falasMarcadas, true);

// Mudar somente a janela conserva as decisoes vizinhas e invalida apenas o
// que dependia daquele recorte.
const recipeAntes = JSON.stringify(memoria.recipes);
const selecaoAntes = JSON.stringify(memoria.sourceSelections);
projeto = store.salvarTrilha({
  sourcePath: "F:/MIDIA/musica.mp3", sourceIn: 12, sourceOut: 62,
  analise: {bpm: 128, duracao: 60}, origem: "grade"
});
assert.strictEqual(projeto.soundtracks.activeId, trilhaId, "mesmo arquivo atualiza a mesma entidade");
assert.strictEqual(projeto.soundtracks.byId[trilhaId].revision, 2);
assert.strictEqual(projeto.soundtracks.byId[trilhaId].analise, null,
  "analise velha nao pode sobreviver a outra janela");
assert.strictEqual(projeto.beatGrids.byId[gradeId].state, "needs_analysis");
assert.strictEqual(JSON.stringify(memoria.recipes), recipeAntes);
assert.strictEqual(JSON.stringify(memoria.sourceSelections), selecaoAntes);
const draftSemAnalise = projeto.directorDrafts.byId[projeto.directorDrafts.activeId];
assert.ok(!/BPM/.test(draftSemAnalise.request),
  "o pedido do Diretor não pode continuar anunciando o BPM da janela anterior");
assert.ok(/50 s/.test(draftSemAnalise.request),
  "o pedido automático precisa refletir a duração do recorte novo");

// Reanalisar/salvar a grade e so entao reconciliar o que o host realmente tem.
projeto = store.salvarTrilha({
  sourcePath: "F:/MIDIA/musica.mp3", sourceIn: 12, sourceOut: 62,
  analise: {bpm: 130, duracao: 50}, origem: "grade"
});
projeto = store.salvarGrade({
  legacyLayerId: "c1", soundtrackId: trilhaId, bpm: 130,
  sequenceId: "seq-A", sequenceName: "VIBE ▸ EDIÇÃO A",
  firstBeat: 12.2, dropTimes: [31], step: 1,
  durationMode: "musica", durationValue: 0
});
const revisaoAntes = projeto.revision;
const host = {
  legacyLayerId: "c1", sequenceId: "seq-A", sequenceName: "VIBE ▸ EDIÇÃO A",
  state: "realized",
  markers: {name: "grid_c1", count: 101, start: 4.2, end: 54.2},
  trackItem: {trackItemId: "clip-7", mediaNodeId: "media-3", trackIndex: 1,
    startSeq: 4, endSeq: 54, sourceIn: 12, sourceOut: 62,
    sourcePath: "F:/MIDIA/musica.mp3"}
};
projeto = store.reconciliarGradeHost(host);
assert.strictEqual(projeto.hostBindings.grids[gradeId].state, "realized");
assert.strictEqual(projeto.hostBindings.grids[gradeId].sequenceId, "seq-A");
assert.strictEqual(projeto.hostBindings.grids[gradeId].markerCount, 101);
assert.strictEqual(projeto.hostBindings.trackItems[trilhaId].trackItemId, "clip-7");
assert.strictEqual(projeto.hostBindings.trackItems[trilhaId].sourceIn, 12);
assert.strictEqual(store.resolverCapacidade("beatGrid.realized", {sequenceId: "seq-A"}).ok, true);
assert.strictEqual(store.resolverCapacidade("beatGrid.realized", {sequenceId: "seq-B"}).ok, false);
const aposPrimeira = projeto.revision;
projeto = store.reconciliarGradeHost(host);
assert.strictEqual(projeto.revision, aposPrimeira,
  "a mesma releitura do host nao deve gravar nem subir a revisao de novo");
assert.ok(aposPrimeira > revisaoAntes);

const semMarkers = Object.assign({}, host, {state: "needs_replant",
  markers: {name: "grid_c1", count: 0, start: 0, end: 0}, trackItem: null});
projeto = store.reconciliarGradeHost(semMarkers);
assert.strictEqual(store.resolverCapacidade("beatGrid.realized", {sequenceId: "seq-A"}).ok, false,
  "sumir o marker real invalida a realizacao sem apagar a receita");
const revisaoSemMarkers = projeto.revision;
projeto = store.reconciliarGradeHost(semMarkers);
assert.strictEqual(projeto.revision, revisaoSemMarkers,
  "a releitura negativa tambem precisa ser idempotente");
console.log("OK");
"""


GRADE_HARNESS = r"""
const assert = require("assert");
global.window = {};
require(process.argv[1]);
require(process.argv[2]);
const G = window.VIBE.grade;
let st = G._novoEstado({musicaProjeto: {
  id: "soundtrack_1", sourcePath: "F:/MIDIA/musica.wav",
  sourceIn: 10, sourceOut: 70, analise: null
}});
assert.strictEqual(st.musica.path, "F:/MIDIA/musica.wav");
assert.strictEqual(st.soundtrackId, "soundtrack_1");
assert.strictEqual(st.sourceIn, 10);
assert.strictEqual(st.sourceOut, 70);

st = G._aoAnalisar(st, {sugestao: 120, bpm_bruto: 120, fase_s: 0.25,
  batida_confiavel: true, confianca_batida: 0.9,
  dur_s: 100, drops: [5, 30, 90],
  secoes: {intro: [0, 20], drop: [30, 80]},
  fills: [{t: 8}, {t: 31}, {t: 91}]});
assert.strictEqual(st.analiseValida, true);
assert(Math.abs(st.primeira - 10.25) < 1e-9,
  "a primeira batida vira a primeira que existe dentro do recorte");
assert.deepStrictEqual(st.drops, [30]);
assert.strictEqual(st.durS, 100, "a waveform continua mostrando o arquivo original");

st = G._aoMexerJanela(st, 11.13, 68.91, true);
assert(Math.abs(st.sourceIn - 11.25) < 1e-9);
assert(Math.abs(st.sourceOut - 68.75) < 1e-9);
assert.strictEqual(st.analiseValida, false);
assert.strictEqual(st.gradeValida, false);
assert.deepStrictEqual(st.drops, []);
assert.strictEqual(st.bpm, 120, "o BPM fica visivel para o snap, mas a grade fica invalida");

st = G._aoAnalisar(st, {sugestao: 120, fase_s: 0.25, dur_s: 100,
  batida_confiavel: true, confianca_batida: 0.9,
  drops: [30], secoes: {}, fills: []});
const cam = G._paraCamada(st, {path: "F:/MIDIA/musica.wav", nodeId: "media-3",
  trackItemId: "clip-7", sequenceId: "seq-A", track: 1,
  startSeq: 4, inPoint: st.sourceIn, dur: st.sourceOut - st.sourceIn,
  origemMusica: "timeline"});
assert(Math.abs(cam.primeiraBatida - 4.0) < 0.51,
  "a batida absoluta da fonte e convertida para a posicao da timeline");
assert.strictEqual(cam.musica.sourceIn, st.sourceIn);
assert.strictEqual(cam.musica.sourceOut, st.sourceOut);
assert(Math.abs(cam.musica.fim_timeline - (4 + st.sourceOut - st.sourceIn)) < 1e-9);
assert.strictEqual(cam.musica.dur_s, st.sourceOut - st.sourceIn);
assert.strictEqual(cam.clipeMusicaTrackItemId, "clip-7");
assert.strictEqual(cam.clipeMusicaSequenceId, "seq-A");
assert.strictEqual(cam.clipeMusicaTrack, 1);
console.log("OK");
"""


BRIEFING_HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let memoria = {briefing: {tipoEvento: "festa"}}, recebeu = null;
const ponte = {lerMemoria: function () { return memoria; }, salvarMemoria: function (p) {
  memoria.briefing = Object.assign(memoria.briefing || {}, p.briefing || {}); return memoria;
}};
const store = {absorverBriefing: function (fatos) { recebeu = fatos; return {ok: true}; }};
const contexto = {window: {VIBE: {ponte: ponte, projectStore: store}}, console,
  JSON, Object, Array, Number, String, Error, Math, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
const briefing = contexto.window.VIBE.briefing;
const r = briefing.absorver({bpm: 128, legacyLayerId: "c1"});
assert.strictEqual(r.ok, true);
assert.strictEqual(recebeu.bpm, 128);
assert.strictEqual(briefing.ler("tipoEvento"), "festa",
  "o importador nao remove o leitor nem o writer legado");
console.log("OK");
"""


WAVEFORM_HARNESS = r"""
const assert = require("assert");
global.window = {};
global.document = {createElement: function () { return {style: {}, classList: {
  add: function () {}, remove: function () {}}, getContext: function () { return null; },
  addEventListener: function () {}, appendChild: function () {}, parentNode: null}; },
  addEventListener: function () {}, removeEventListener: function () {}};
require(process.argv[1]);
const W = window.VIBE.waveform;
const host = {appendChild: function () {}, getBoundingClientRect: function () { return {width: 400}; }};
const wv = W.criar(host, {durS: 100});
["setJanela", "aoMexerJanela"].forEach(function (nome) {
  assert.strictEqual(typeof wv[nome], "function", "falta API da janela: " + nome);
});
wv.setJanela(10, 70);
wv.aoMexerJanela(function () {});
assert.deepStrictEqual(W._normalizarJanela(90, 20, 100), {sourceIn: 20, sourceOut: 90});
assert.deepStrictEqual(W._normalizarJanela(-5, 120, 100), {sourceIn: 0, sourceOut: 100});
wv.destruir();
console.log("OK");
"""


JSX_HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
function Tempo() { this.seconds = 0; }
const clip = {
  isSelected: function () { return true; },
  projectItem: {nodeId: "media-3", getMediaPath: function () { return "F:\\MIDIA\\musica.wav"; }},
  nodeId: "clip-7", start: {seconds: 4}, end: {seconds: 64},
  inPoint: {seconds: 10}, outPoint: {seconds: 70}
};
const seq = {sequenceID: "seq-A", audioTracks: {numTracks: 1, 0: null}};
seq.audioTracks[0] = {clips: {numItems: 1, 0: clip}, isLocked: function () { return false; }};
const contexto = {app: {project: {activeSequence: seq, sequences: {numSequences: 1, 0: seq}}},
  Time: Tempo, $: {global: {}}, JSON, Object, Array, Number, String, Math, Date,
  Error, RegExp, Boolean, parseFloat, parseInt, isNaN};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename: process.argv[1]});
let r = JSON.parse(contexto.editarTrilhaSelecionada().replace(/^OK\s+/, ""));
assert.strictEqual(r.path, "F:/MIDIA/musica.wav");
assert.strictEqual(r.sequenceId, "seq-A");
assert.strictEqual(r.trackItemId, "clip-7");
assert.strictEqual(r.mediaNodeId, "media-3");
assert.strictEqual(r.sourceIn, 10);
assert.strictEqual(r.sourceOut, 70);
r = JSON.parse(contexto.editarAplicarJanelaTrilha(
  "seq-A", "clip-7", "media-3", "F:/MIDIA/musica.wav", "0", "4", "12", "62"
).replace(/^OK\s+/, ""));
assert.strictEqual(r.sourceIn, 12);
assert.strictEqual(r.sourceOut, 62);
assert.strictEqual(r.startSeq, 4);
assert.strictEqual(r.endSeq, 54);
assert.strictEqual(r.dur, 50);
console.log("OK");
"""


def _node(script: str, *paths: Path) -> None:
    result = subprocess.run(
        ["node", "-e", script, *map(str, paths)],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr
    assert "OK" in result.stdout


def test_store_f8_preserva_recorte_absorve_briefing_e_reconcilia_host():
    _node(STORE_HARNESS, STORE_JS)


def test_grade_f8_recorta_analise_snap_e_converte_fonte_para_timeline():
    _node(GRADE_HARNESS, PORTAO_JS, GRADE_JS)


def test_briefing_vira_importador_sem_remover_contrato_legado():
    _node(BRIEFING_HARNESS, BRIEFING_JS)


def test_waveform_expoe_janela_editavel_sem_reescrever_audio():
    _node(WAVEFORM_HARNESS, WAVEFORM_JS)


def test_adocao_e_aparagem_releem_o_clipe_e_normalizam_o_caminho():
    _node(JSX_HARNESS, EDITAR_JSX)


def test_fluxo_f8_pluga_store_reconciliacao_e_pedido_no_diretor():
    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    grade = GRADE_JS.read_text(encoding="utf-8")
    ponte = PONTE_JS.read_text(encoding="utf-8")

    reconciliar = fluxo[
        fluxo.index("async function reconciliarGradesNaTimeline"):
        fluxo.index("function renderCamadas", fluxo.index("async function reconciliarGradesNaTimeline"))
    ]
    aplicar = fluxo[
        fluxo.index("async function plantarCamada"):
        fluxo.index("// ================================================================\n  //  MODO MANUAL", fluxo.index("async function plantarCamada"))
    ]
    abrir = fluxo[
        fluxo.index("function abrirAssistenteGrade"):
        fluxo.index("function analisarTrilha", fluxo.index("function abrirAssistenteGrade"))
    ]
    diretor = fluxo[
        fluxo.index("function diretorConfigAtual"):
        fluxo.index("// renderMontarEdicao", fluxo.index("function diretorConfigAtual"))
    ]

    assert "reconciliarGradeHost" in reconciliar
    assert "salvarGrade" in aplicar
    assert "projectStore" in abrir and "soundtracks" in abrir
    assert "directorDrafts" in diretor and "textoPedido" in diretor
    assert "editarAplicarJanelaTrilha" in grade
    assert '.replace(/\\\\/g, "/")' in grade
    assert 'case "editarAplicarJanelaTrilha"' in ponte


def test_ui_do_editor_de_trilha_e_enxuta_e_nao_promete_acabamento():
    grade = GRADE_JS.read_text(encoding="utf-8")
    assert "recorte" in grade.lower()
    assert "snap na batida" in grade.lower()
    assert "re-analisar este recorte" in grade.lower()
    assert "fade" not in grade.lower()
    assert "reverb" not in grade.lower()
    assert "sourceIn" in grade and "sourceOut" in grade
