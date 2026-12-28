"""F7/R1: contrato comportamental do ProjectStore fino do painel CEP.

Roda os módulos JavaScript reais no Node. A fatia protege leitura sem mutação,
migração determinística na primeira ação, Save-As, merge concorrente aditivo,
capacidades com resolução inline e jobs referenciais/idempotentes.
"""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
PROJECT_STORE_JS = V4 / "project-store.js"
PONTE_JS = V4 / "ponte.js"
FILA_JS = V4 / "fila.js"
ESTADO_JS = V4 / "estado.js"
PORTAO_JS = V4 / "portao.js"
INDEX4 = RAIZ / "extension-vibe" / "index4.html"


HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const caso = process.argv[1];
const storePath = process.argv[2];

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
function legado() {
  return {
    versao: 1,
    briefing: {
      tipoEvento: "casamento",
      musica: {path: "F:/MIDIA/musica.mp3", origem: "briefing"}
    },
    gradeAssistente: {
      passo: 3,
      musica: {path: "F:/MIDIA/musica.mp3", origem: "briefing"},
      bpm: 128,
      primeiraBatida: 1.25
    },
    camadas: [{
      id: "grade-casamento",
      bpm: 128,
      primeiraBatida: 1.25,
      fonteAudio: "F:/MIDIA/musica.mp3",
      musica: {drops: [{t: 30}], clipeNodeId: "audio-9"}
    }],
    eventos_marcados: ["CERIMONIA", "FESTA"],
    diretorCriativo: {ligado: true, receita: "festa_eletronica", ousadia: 2},
    diretorEfeitos: {ligado: false, marcados: []},
    fila: {versao: 1, pausada: false, trabalhos: []}
  };
}

let memoria = legado();
let leituras = 0;
let gravacoes = 0;
let transacoes = 0;
let simularPython = false;
const ponte = {
  lerMemoria: function () { leituras++; return copiar(memoria); },
  salvarMemoria: function (patch) {
    gravacoes++;
    memoria = mesclar(copiar(memoria), patch || {});
    return copiar(memoria);
  },
  transacionarMemoria: function (mutador) {
    transacoes++;
    const patch = mutador(copiar(memoria));
    if (simularPython) {
      memoria.acervos = memoria.acervos || {};
      memoria.acervos.PYTHON = "ACERVO_python_manifest.json";
      memoria.decupagens = {movimento: "ACERVO_python_manifest.json"};
    }
    return this.salvarMemoria(patch);
  }
};
const window = {VIBE: {ponte: ponte}};
window.window = window;
const contexto = {window: window, console: console, JSON: JSON, Object: Object,
  Array: Array, Number: Number, String: String, Math: Math, Date: Date, Error: Error,
  isFinite: isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(storePath, "utf8"), contexto, {filename: storePath});
const store = window.VIBE.projectStore;

if (caso === "legado-sem-mutacao") {
  const antes = JSON.stringify(memoria);
  const projeto = store.lerProjeto();
  assert.strictEqual(gravacoes, 0, "abrir projeto legado não pode escrever");
  assert.strictEqual(JSON.stringify(memoria), antes, "normalização não pode mutar a memória crua");
  assert.strictEqual(projeto.schemaVersion, 2);
  assert.strictEqual(projeto.revision, 0);
  ["soundtracks", "beatGrids", "sourceSelections", "recipes", "directorDrafts",
   "speechLayers", "editPlans", "hostBindings", "fila"].forEach(function (secao) {
    assert.ok(projeto[secao], "seção normalizada ausente: " + secao);
  });
  const trilhaId = projeto.soundtracks.activeId;
  assert.ok(/^soundtrack_/.test(trilhaId));
  assert.strictEqual(projeto.soundtracks.byId[trilhaId].sourcePath, "F:/MIDIA/musica.mp3");
  const gradeId = projeto.beatGrids.activeIds[0];
  assert.strictEqual(projeto.beatGrids.byId[gradeId].soundtrackId, trilhaId,
    "grade deve referenciar a trilha, nunca copiá-la");
  assert.strictEqual(Object.prototype.hasOwnProperty.call(
    projeto.beatGrids.byId[gradeId], "soundtrack"), false);
  assert.strictEqual(projeto.sourceSelections.byId[
    projeto.sourceSelections.activeId].sourceRefs.length, 2);
  assert.ok(Object.isFrozen(projeto), "snapshot público deve ser imutável quando o runtime suporta freeze");
} else if (caso === "migracao-deterministica") {
  const original = copiar(memoria);
  const um = store.migrarLegado(copiar(memoria));
  const dois = store.migrarLegado(copiar(memoria));
  assert.strictEqual(JSON.stringify(um), JSON.stringify(dois),
    "o mesmo legado precisa gerar os mesmos IDs");
  assert.strictEqual(JSON.stringify(memoria), JSON.stringify(original));
  const trilhaId = um.soundtracks.activeId;
  assert.ok(trilhaId && um.soundtracks.byId[trilhaId]);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(um, "briefing"), false,
    "migração é patch aditivo; não deve regravar cópias dos campos legados");

  const resultado = store.transacionar(function () {
    return {recipes: {byId: {recipe_manual: {
      id: "recipe_manual", revision: 1, provenance: "user"
    }}, activeId: "recipe_manual"}};
  });
  assert.strictEqual(transacoes, 1);
  assert.strictEqual(resultado.revision, 1);
  assert.strictEqual(memoria.schemaVersion, 2);
  assert.strictEqual(memoria.revision, 1);
  assert.strictEqual(memoria.briefing.tipoEvento, "casamento",
    "writer antigo continua legível depois da migração");
  assert.ok(memoria.soundtracks.byId[trilhaId]);
  assert.strictEqual(memoria.recipes.activeId, "recipe_manual");
} else if (caso === "save-as") {
  store.transacionar(function () {
    return {hostBindings: {
      sequences: {plan_A: {sequenceId: "seq-A"}},
      grids: {grid_A: {sequenceId: "seq-A", state: "realized"}},
      trackItems: {soundtrack_A: {sequenceId: "seq-A", trackItemIds: ["audio-9"]}},
      editingTarget: {sequenceId: "seq-A", sequenceName: "Filme", provenance: "user"}
    }};
  });
  const origem = copiar(memoria);

  // "copiar": o diretório de trabalho é copiado; intenções e referências sobrevivem.
  memoria = copiar(origem);
  const copia = store.lerProjeto();
  assert.strictEqual(copia.soundtracks.activeId, origem.soundtracks.activeId);
  assert.strictEqual(copia.hostBindings.sequences.plan_A.sequenceId, "seq-A");
  assert.strictEqual(copia.hostBindings.editingTarget.sequenceId, "seq-A");

  // "novo": fork de identidade aponta para memória inexistente/limpa.
  memoria = {};
  const novo = store.lerProjeto();
  assert.strictEqual(novo.soundtracks.activeId, null);
  assert.deepStrictEqual(Object.keys(novo.hostBindings.sequences), []);
  assert.strictEqual(novo.hostBindings.editingTarget, null);

  // "ignorar": nada é copiado para o novo diretório; binding do host antigo não vaza.
  memoria = {identidade: {id: "destino", donoPath: "D:/novo/projeto.prproj"}};
  const ignorado = store.lerProjeto();
  assert.strictEqual(ignorado.soundtracks.activeId, null);
  assert.deepStrictEqual(Object.keys(ignorado.hostBindings.grids), []);
  assert.deepStrictEqual(Object.keys(ignorado.hostBindings.trackItems), []);
} else if (caso === "lost-update") {
  simularPython = true;
  const resultado = store.transacionar(function () {
    return {recipes: {byId: {recipe_F7: {
      id: "recipe_F7", revision: 1, provenance: "user"
    }}, activeId: "recipe_F7"}};
  });
  assert.strictEqual(transacoes, 1, "ProjectStore deve usar uma transação da ponte");
  assert.strictEqual(memoria.acervos.PYTHON, "ACERVO_python_manifest.json",
    "patch JS não pode apagar a atualização concorrente do Python");
  assert.strictEqual(memoria.decupagens.movimento, "ACERVO_python_manifest.json");
  assert.strictEqual(memoria.recipes.activeId, "recipe_F7");
  assert.strictEqual(resultado.revision, 1);
} else if (caso === "alvo-montagem") {
  assert.strictEqual(store.alvoMontagemAtual(), null);
  let projeto = store.salvarAlvoMontagem({
    sequenceId: "seq-cliente", sequenceName: "Filme final", provenance: "user"
  });
  assert.strictEqual(projeto.hostBindings.editingTarget.sequenceId, "seq-cliente");
  assert.strictEqual(store.alvoMontagemAtual().sequenceName, "Filme final");

  // O ID é a identidade. Renomear a sequência atualiza apenas o rótulo salvo.
  projeto = store.salvarAlvoMontagem({
    sequenceId: "seq-cliente", sequenceName: "Filme final RENOMEADO", provenance: "user"
  });
  assert.strictEqual(projeto.hostBindings.editingTarget.sequenceId, "seq-cliente");
  assert.strictEqual(store.alvoMontagemAtual().sequenceName, "Filme final RENOMEADO");

  projeto = store.limparAlvoMontagem();
  assert.strictEqual(projeto.hostBindings.editingTarget, null);
  assert.strictEqual(store.alvoMontagemAtual(), null);
} else if (caso === "grades-por-sequencia") {
  memoria = {};
  let projeto = store.salvarTrilha({
    sourcePath: "F:/MIDIA/musica.mp3", sourceIn: 0, sourceOut: 60,
    analise: {bpm: 99}, origem: "grade"
  });
  const trilhaId = projeto.soundtracks.activeId;
  projeto = store.salvarGrade({legacyLayerId: "grade-1", soundtrackId: trilhaId,
    sequenceId: "seq-A", sequenceName: "AUD A9", bpm: 99, firstBeat: 0.5});
  projeto = store.salvarGrade({legacyLayerId: "grade-1", soundtrackId: trilhaId,
    sequenceId: "seq-B", sequenceName: "AUD C7", bpm: 120, firstBeat: 1.0});
  const grades = projeto.beatGrids.activeIds.map(id => projeto.beatGrids.byId[id]);
  const gradeA = grades.find(g => g.sequenceId === "seq-A");
  const gradeB = grades.find(g => g.sequenceId === "seq-B");
  assert.ok(gradeA && gradeB, "cada sequência precisa da própria entidade de grade");
  assert.notStrictEqual(gradeA.id, gradeB.id);
  store.reconciliarGradeHost({legacyLayerId: "grade-1", sequenceId: "seq-A",
    sequenceName: "AUD A9", state: "realized",
    markers: {name: "grid-A", count: 20, start: 0.5, end: 10}});
  assert.strictEqual(store.resolverCapacidade("beatGrid.realized", {sequenceId: "seq-A"}).ok, true);
  assert.strictEqual(store.resolverCapacidade("beatGrid.realized", {sequenceId: "seq-B"}).ok, false,
    "realizar a grade de A não pode habilitar a ferramenta em B");
} else if (caso === "capacidades") {
  store.transacionar(function (projeto) {
    const gradeId = projeto.beatGrids.activeIds[0];
    return {hostBindings: {grids: {}}};
  });
  let projeto = store.lerProjeto();
  const gradeId = projeto.beatGrids.activeIds[0];
  const patch = {hostBindings: {grids: {}}};
  patch.hostBindings.grids[gradeId] = {sequenceId: "seq-A", state: "realized"};
  store.transacionar(function () { return patch; });

  const ok = store.resolverCapacidade("beatGrid.realized", {sequenceId: "seq-A"});
  assert.strictEqual(ok.capacidade, "beatGrid.realized");
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.acaoInline, null);

  const falta = store.resolverCapacidade("beatGrid.realized", {sequenceId: "seq-B"});
  assert.strictEqual(falta.ok, false);
  assert.ok(falta.faltando.length > 0);
  assert.strictEqual(typeof falta.acaoInline.rotulo, "string");
  assert.ok(falta.acaoInline.rotulo.length > 0);

  memoria = {};
  const semTrilha = store.resolverCapacidade("soundtrack.selected", {});
  assert.strictEqual(semTrilha.ok, false);
  assert.strictEqual(semTrilha.acaoInline.destino, "grade");
} else {
  throw new Error("caso desconhecido: " + caso);
}
"""


FILA_HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const storePath = process.argv[1];
const filaPath = process.argv[2];
function copiar(v) { return JSON.parse(JSON.stringify(v)); }
function mesclar(base, patch) {
  Object.keys(patch || {}).forEach(function (k) {
    const v = patch[k];
    if (v && typeof v === "object" && !Array.isArray(v) && base[k] &&
        typeof base[k] === "object" && !Array.isArray(base[k])) { mesclar(base[k], v); }
    else { base[k] = copiar(v); }
  });
  return base;
}
let memoria = {};
const ponte = {
  lerMemoria: function () { return copiar(memoria); },
  salvarMemoria: function (patch) { memoria = mesclar(copiar(memoria), patch); return copiar(memoria); },
  transacionarMemoria: function (fn) { return this.salvarMemoria(fn(copiar(memoria))); }
};
let timers = {}, proximoTimer = 1;
function setTimeoutFalso(fn) { const id = proximoTimer++; timers[id] = fn; return id; }
function clearTimeoutFalso(id) { delete timers[id]; }
const window = {VIBE: {ponte: ponte}};
window.window = window;
const contexto = {window: window, console: console, JSON: JSON, Object: Object,
  Array: Array, Number: Number, String: String, Math: Math, Date: Date, Error: Error,
  Promise: Promise, isFinite: isFinite, setTimeout: setTimeoutFalso,
  clearTimeout: clearTimeoutFalso};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(storePath, "utf8"), contexto, {filename: storePath});
vm.runInContext(fs.readFileSync(filaPath, "utf8"), contexto, {filename: filaPath});
const fila = window.VIBE.fila;

const primeiro = fila.registrar({
  id: "job-1", tipo: "diretor", rotulo: "montando com o Diretor", origem: "voce",
  progresso: {feito: 0, total: 1}, editPlanId: "plan_1", projectRevision: 7,
  targetSequenceId: "seq-A", idempotencyKey: "director:plan_1:7:seq-A"
});
const repetido = fila.registrar({
  id: "job-2", tipo: "diretor", rotulo: "montando com o Diretor", origem: "voce",
  progresso: {feito: 0, total: 1}, editPlanId: "plan_1", projectRevision: 7,
  targetSequenceId: "seq-A", idempotencyKey: "director:plan_1:7:seq-A"
});
assert.strictEqual(primeiro.id, "job-1");
assert.strictEqual(repetido.id, "job-1", "mesma chave não pode criar um segundo job");
assert.strictEqual(fila.listar().length, 1);
const salvo = memoria.fila.trabalhos[0];
assert.strictEqual(salvo.editPlanId, "plan_1");
assert.strictEqual(salvo.projectRevision, 7);
assert.strictEqual(salvo.targetSequenceId, "seq-A");
assert.strictEqual(salvo.idempotencyKey, "director:plan_1:7:seq-A");
const vinculado = fila.vincularPlano("job-1", {targetSequenceId: "seq-B"});
assert.strictEqual(vinculado.editPlanId, "plan_1");
assert.strictEqual(vinculado.projectRevision, 7);
assert.strictEqual(vinculado.targetSequenceId, "seq-B",
  "a irma deve atualizar o destino sem criar outro job/plano");
assert.strictEqual(fila.listar().length, 1);

assert.throws(function () {
  fila.registrar({tipo: "diretor", rotulo: "incompleto", origem: "voce",
    editPlanId: "plan_sem_revisao", idempotencyKey: "incompleta"});
}, /plano|revis|sequência|idempot/i);

const legado = fila.registrar({
  id: "job-legado", tipo: "proxies", rotulo: "criando proxies", origem: "corrente"
});
assert.strictEqual(Object.prototype.hasOwnProperty.call(legado, "editPlanId"), false,
  "jobs legados continuam com o contrato antigo");
"""


ADAPTER_HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const estadoPath = process.argv[1];
const portaoPath = process.argv[2];
const dadosLs = {};
const localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(dadosLs, k) ? dadosLs[k] : null; },
  setItem: function (k, v) { dadosLs[k] = String(v); },
  removeItem: function (k) { delete dadosLs[k]; },
  key: function (i) { return Object.keys(dadosLs)[i] || null; },
  get length() { return Object.keys(dadosLs).length; }
};
let recebido = null;
const resposta = {capacidade: "soundtrack.selected", ok: false,
  faltando: ["música escolhida"], acaoInline: {rotulo: "Escolher música", destino: "grade"}};
const window = {VIBE: {projectStore: {
  resolverCapacidade: function (nome, contexto) { recebido = {nome, contexto}; return resposta; }
}}, setTimeout: function (fn) { fn(); }};
window.window = window;
const contexto = {window: window, localStorage: localStorage, console: console,
  JSON: JSON, Object: Object, Array: Array, Number: Number, String: String,
  Math: Math, Date: Date, Error: Error, Promise: Promise, isFinite: isFinite,
  setTimeout: function (fn) { fn(); }};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(estadoPath, "utf8"), contexto, {filename: estadoPath});
vm.runInContext(fs.readFileSync(portaoPath, "utf8"), contexto, {filename: portaoPath});

window.VIBE.estado.patch({
  nav: {aba: "takes", estacao: "montar", livreScroll: 123},
  gruposLivre: {corrigir: true},
  pool: {nome: "NÃO É PREFERÊNCIA"}, grade: {bpm: 128}, pools: ["legado"],
  setup: {concluido: true}, diretorFala: {ligado: true}
});
const prefs = window.VIBE.estado.preferenciasCosmeticas();
assert.strictEqual(prefs.nav.aba, "takes");
assert.strictEqual(prefs.nav.estacao, "montar");
assert.strictEqual(prefs.nav.livreScroll, 123);
assert.strictEqual(prefs.gruposLivre.corrigir, true);
["pool", "grade", "pools", "setup", "diretorFala"].forEach(function (campo) {
  assert.strictEqual(Object.prototype.hasOwnProperty.call(prefs, campo), false,
    campo + " é domínio legado, não preferência oficial");
});

const resolvido = window.VIBE.portao.resolverCapacidade(
  "soundtrack.selected", {sequenceId: "seq-A"});
assert.strictEqual(resolvido, resposta);
assert.strictEqual(recebido.nome, "soundtrack.selected");
assert.strictEqual(recebido.contexto.sequenceId, "seq-A");
"""


PONTE_TRANSACAO_HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const pontePath = process.argv[1];
const dadosLs = {
  "v4.memoria.projeto": JSON.stringify({versao: 1, briefing: {tipoEvento: "festa"}})
};
const localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(dadosLs, k) ? dadosLs[k] : null; },
  setItem: function (k, v) { dadosLs[k] = String(v); },
  removeItem: function (k) { delete dadosLs[k]; },
  key: function (i) { return Object.keys(dadosLs)[i] || null; },
  get length() { return Object.keys(dadosLs).length; }
};
function join() { return Array.prototype.slice.call(arguments).join("/").replace(/\/+/, "/"); }
const VIBE = {
  env: {fs: null, path: {}, isCEP: false, isMac: false, cep: null,
    join: join, dirname: function (p) { return String(p).replace(/\/[^\/]+$/, ""); }},
  config: {TMP: "C:/tmp", JSX: "C:/jsx", BRAIN: "C:/brain", VENV_PY: "python",
    PY_MAIN: "python", PY_MAIN_ARGS: []},
  estado: {dados: function () { return {}; }, patch: function () {},
    definirProjeto: function () {}}
};
const window = {VIBE: VIBE, addEventListener: function () {}, confirm: function () { return true; }};
window.window = window;
const contexto = {window: window, localStorage: localStorage, console: console,
  JSON: JSON, Object: Object, Array: Array, Number: Number, String: String,
  Math: Math, Date: Date, Error: Error, Promise: Promise, isFinite: isFinite,
  setTimeout: setTimeout, clearTimeout: clearTimeout, process: {env: {}}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(pontePath, "utf8"), contexto, {filename: pontePath});

const salvo = window.VIBE.ponte.transacionarMemoria(function (foto) {
  assert.strictEqual(foto.briefing.tipoEvento, "festa");
  // Representa o Python escrevendo depois da primeira leitura do painel.
  localStorage.setItem("v4.memoria.projeto", JSON.stringify({
    versao: 1, briefing: {tipoEvento: "festa"},
    acervos: {PYTHON: "ACERVO_python_manifest.json"}
  }));
  return {recipes: {activeId: "recipe_F7"}};
});
assert.strictEqual(salvo.acervos.PYTHON, "ACERVO_python_manifest.json");
assert.strictEqual(salvo.recipes.activeId, "recipe_F7");
assert.strictEqual(salvo.briefing.tipoEvento, "festa");
"""


def _rodar(caso):
    subprocess.run(
        ["node", "-e", HARNESS, caso, str(PROJECT_STORE_JS)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
        timeout=30,
    )


def test_projeto_legado_abre_normalizado_sem_escrever():
    _rodar("legado-sem-mutacao")


def test_migracao_tem_ids_deterministicos_e_so_persiste_na_primeira_transacao():
    _rodar("migracao-deterministica")


def test_save_as_copiar_novo_e_ignorar_respeitam_intencao_e_bindings():
    _rodar("save-as")


def test_transacao_aditiva_preserva_update_concorrente_do_python():
    _rodar("lost-update")


def test_alvo_da_montagem_persiste_por_id_e_pode_voltar_ao_fallback():
    _rodar("alvo-montagem")


def test_mesma_musica_tem_grade_e_realizacao_independentes_por_sequencia():
    _rodar("grades-por-sequencia")


def test_capacidades_devolvem_resolucao_inline_sem_default_silencioso():
    _rodar("capacidades")


def test_jobs_referenciam_plano_revisao_alvo_e_chave_idempotente():
    subprocess.run(
        ["node", "-e", FILA_HARNESS, str(PROJECT_STORE_JS), str(FILA_JS)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
        timeout=30,
    )


def test_estado_oficializa_apenas_preferencias_cosmeticas_e_portao_delega_capacidade():
    subprocess.run(
        ["node", "-e", ADAPTER_HARNESS, str(ESTADO_JS), str(PORTAO_JS)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
        timeout=30,
    )


def test_adaptador_real_da_ponte_rele_antes_do_patch_e_preserva_o_python():
    subprocess.run(
        ["node", "-e", PONTE_TRANSACAO_HARNESS, str(PONTE_JS)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
        timeout=30,
    )


def test_project_store_carrega_depois_da_ponte_e_antes_dos_consumidores():
    html = INDEX4.read_text(encoding="utf-8")
    tag = '<script src="js/v4/project-store.js"></script>'
    assert tag in html
    assert html.index("js/v4/ponte.js") < html.index("js/v4/project-store.js")
    for consumidor in ("fila.js", "briefing.js", "grade.js", "fluxo.js", "takes.js", "livre.js"):
        assert html.index("js/v4/project-store.js") < html.index("js/v4/" + consumidor)


def test_project_store_e_es5_estrito_e_a_ponte_expoe_transacao_minima():
    subprocess.run(["node", "--check", str(PROJECT_STORE_JS)], cwd=RAIZ, check=True)
    src = PROJECT_STORE_JS.read_text(encoding="utf-8")
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src
    ponte = (V4 / "ponte.js").read_text(encoding="utf-8")
    assert "function transacionarMemoria" in ponte
    assert "transacionarMemoria: transacionarMemoria" in ponte
