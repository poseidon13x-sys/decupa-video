"""F9: contrato duravel do Diretor e do plano de edicao.

O modulo real roda no Node para provar que o rascunho guarda toda a intencao,
o plano leva apenas referencias e o contexto de execucao fica recuperavel.
"""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
STORE = RAIZ / "extension-vibe" / "js" / "v4" / "project-store.js"
FLUXO = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"


HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const storePath = process.argv[1];

function copiar(v) { return JSON.parse(JSON.stringify(v)); }
function mesclar(base, patch) {
  Object.keys(patch || {}).forEach(function (k) {
    const v = patch[k];
    if (v && typeof v === "object" && !Array.isArray(v) &&
        base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) {
      mesclar(base[k], v);
    } else { base[k] = copiar(v); }
  });
  return base;
}

let memoria = {
  sourceSelections: {byId: {
    sourceSelection_A: {id: "sourceSelection_A", revision: 2,
      provenance: "takes", sourceRefs: [
        {kind: "manifest", sourceId: "evento-ouro", name: "OURO",
          path: "D:/job/ACERVO_ouro_manifest.json"}
      ]},
    sourceSelection_B: {id: "sourceSelection_B", revision: 1,
      provenance: "takes", sourceRefs: [
        {kind: "manifest", sourceId: "evento-festa", name: "FESTA",
          path: "D:/job/ACERVO_festa_manifest.json"}
      ]}
  }, activeId: "sourceSelection_A"},
  soundtracks: {byId: {soundtrack_1: {id: "soundtrack_1", revision: 3,
    sourcePath: "D:/job/musica.wav"}}, activeId: "soundtrack_1"},
  beatGrids: {byId: {beatGrid_1: {id: "beatGrid_1", revision: 4,
    soundtrackId: "soundtrack_1", state: "saved"}}, activeIds: ["beatGrid_1"]}
};
const ponte = {
  lerMemoria: function () { return copiar(memoria); },
  salvarMemoria: function (patch) {
    memoria = mesclar(copiar(memoria), patch || {}); return copiar(memoria);
  },
  transacionarMemoria: function (fn) { return this.salvarMemoria(fn(copiar(memoria))); }
};
const window = {VIBE: {ponte: ponte}};
window.window = window;
const contexto = {window: window, console: console, JSON: JSON, Object: Object,
  Array: Array, Number: Number, String: String, Math: Math, Date: Date,
  Error: Error, isFinite: isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(storePath, "utf8"), contexto, {filename: storePath});
const store = window.VIBE.projectStore;

let projeto = store.salvarRascunhoDiretor({
  request: "Por regras, monte um arco da festa.",
  cutOrigin: "markers", mode: "regras", source: "selecionados", narrative: "arco", cpm: 41,
  rhythm: "automatico", cutPosition: "padrao", sourceSelectionId: "sourceSelection_A",
  confirmedInterpretation: {kind: "rules", requestHash: "abc"},
  effects: {enabled: true, selected: ["flash", "glow"]},
  recipe: {recipeKey: "padrao", boldness: 2, density: "normal"},
  speech: {enabled: true, role: "guide", mode: "selected"}
});
const draftId = projeto.directorDrafts.activeId;
const draft = projeto.directorDrafts.byId[draftId];
assert.strictEqual(draft.request, "Por regras, monte um arco da festa.");
assert.strictEqual(draft.cutOrigin, "markers");
assert.strictEqual(draft.mode, "regras");
assert.strictEqual(draft.source, "selecionados");
assert.strictEqual(draft.narrative, "arco");
assert.strictEqual(draft.cpm, 41);
assert.strictEqual(draft.rhythm, "automatico");
assert.strictEqual(draft.cutPosition, "padrao");
assert.strictEqual(draft.sourceSelectionId, "sourceSelection_A");
assert.deepStrictEqual(copiar(draft.effects), {enabled: true, selected: ["flash", "glow"]});
assert.ok(draft.recipeId && projeto.recipes.byId[draft.recipeId]);
assert.ok(draft.speechLayerId && projeto.speechLayers.byId[draft.speechLayerId]);

projeto = store.criarEditPlan({targetVersionId: "version_B"});
const planId = projeto.editPlans.activeId;
const plano = projeto.editPlans.byId[planId];
assert.strictEqual(plano.directorDraftId, draftId);
assert.strictEqual(plano.directorDraftRevision, draft.revision);
assert.strictEqual(plano.sourceSelectionId, "sourceSelection_A");
assert.strictEqual(plano.soundtrackId, "soundtrack_1");
assert.deepStrictEqual(copiar(plano.beatGridIds), ["beatGrid_1"]);
assert.strictEqual(plano.recipeId, draft.recipeId);
assert.strictEqual(plano.speechLayerId, draft.speechLayerId);
assert.strictEqual(plano.targetVersionId, "version_B");
assert.strictEqual(plano.projectRevision, projeto.revision);
["directorDraft", "sourceSelection", "soundtrack", "beatGrid", "recipe",
 "speechLayer"].forEach(function (campo) {
  assert.strictEqual(Object.prototype.hasOwnProperty.call(plano, campo), false,
    "o plano nao pode copiar entidade: " + campo);
});

projeto = store.vincularEditPlanAoHost(planId, {
  targetSequenceId: "seq-B", targetSequenceName: "RASCUNHO B"
});
let execucao = store.contextoEditPlanAtivo();
assert.strictEqual(execucao.editPlanId, planId);
assert.strictEqual(execucao.projectRevision, projeto.editPlans.byId[planId].projectRevision);
assert.strictEqual(execucao.targetVersionId, "version_B");
assert.strictEqual(execucao.targetSequenceId, "seq-B");

// Trocar o pool invalida somente a interpretacao. O texto e o resto sobrevivem.
projeto = store.salvarRascunhoDiretor({sourceSelectionId: "sourceSelection_B"});
const trocado = projeto.directorDrafts.byId[projeto.directorDrafts.activeId];
assert.strictEqual(trocado.request, "Por regras, monte um arco da festa.");
assert.strictEqual(trocado.sourceSelectionId, "sourceSelection_B");
assert.strictEqual(trocado.confirmedInterpretation, null);
assert.strictEqual(trocado.cpm, 41);
assert.strictEqual(trocado.cutOrigin, "markers");
"""


def test_rascunho_completo_plano_referencial_e_contexto_estavel():
    proc = subprocess.run(
        ["node", "-e", HARNESS, str(STORE)],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=30,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr


def test_fluxo_exige_contrato_referencial_no_job_e_reusa_contexto():
    fonte = FLUXO.read_text(encoding="utf-8")
    for trecho in (
        "editPlanId:",
        "projectRevision:",
        "targetSequenceId:",
        "idempotencyKey:",
        "contextoEditPlanAtivo",
    ):
        assert trecho in fonte
