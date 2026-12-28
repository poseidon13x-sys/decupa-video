# -*- coding: utf-8 -*-
"""Grade pelos MARKERS do editor (pedido 2026-08-01).

Ele marca na timeline do Premiere onde quer cada corte; o painel lê esses
markers, vira uma grade de procedência "markers" (lista literal de tempos, sem
BPM) e o Diretor só preenche os vãos. Aqui se protege a ponta JS/JSX:

  • editarLerMarkers conta TODOS os markers, sem filtro por nome/cor/autoria;
  • salvarGrade guarda cutTimes/provenance e deixa o bpm chegar NULL;
  • o caminho no fluxo.js (botão, plantio vacuoso, pré-voo do Diretor) existe.
"""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
EDITAR_JSX = RAIZ / "jsx" / "editar.jsx"
PROJECT_STORE_JS = V4 / "project-store.js"
FLUXO_JS = V4 / "fluxo.js"
PONTE_JS = V4 / "ponte.js"


JSX_HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
// Todos contam — inclusive grid/trilha e um par quase no mesmo frame.
const brutos = [
  {name: "grid_c1", start: {seconds: 1.0}},
  {name: "", start: {seconds: 9.25}},
  {name: "corte forte", start: {seconds: 2.1}},
  {name: "grid", start: {seconds: 3.0}},
  {name: "", start: {seconds: 0.5}},
  {name: null, start: {seconds: 5.4}},
  {name: "", start: {seconds: 5.4004}},
  {name: "grid_c2", start: {seconds: 7.0}}
];
const seq = {
  sequenceID: "seq-A",
  markers: {
    getFirstMarker: function () { return brutos[0]; },
    getNextMarker: function (m) { return brutos[brutos.indexOf(m) + 1] || null; }
  }
};
const brutosB = [{name: "corte B", start: {seconds: 4.0}},
                 {name: "", start: {seconds: 8.0}}];
const seqB = {sequenceID: "seq-B", markers: {
  getFirstMarker: function () { return brutosB[0]; },
  getNextMarker: function (m) { return brutosB[brutosB.indexOf(m) + 1] || null; }
}};
const contexto = {app: {project: {activeSequence: seq,
  sequences: {numSequences: 2, 0: seq, 1: seqB}}},
  Time: function () { this.seconds = 0; }, $: {global: {}}, JSON, Object, Array,
  Number, String, Math, Date, Error, RegExp, Boolean, parseFloat, parseInt,
  isNaN, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename: process.argv[1]});

let r = contexto.editarLerMarkers("");
assert.ok(/^OK /.test(r), "resposta fora do contrato OK/ERRO: " + r);
let corpo = r.replace(/^OK\s+/, "").split("|");
assert.strictEqual(corpo[0], "8", "algum marker sumiu: " + r);
assert.strictEqual(corpo[1], "0.500,1.000,2.100,3.000,5.400,5.400,7.000,9.250", "ordem/formato errados: " + r);

// o argumento legado não filtra mais nada
r = contexto.editarLerMarkers("corte forte");
corpo = r.replace(/^OK\s+/, "").split("|");
assert.strictEqual(corpo[0], "8");
assert.strictEqual(corpo[1], "0.500,1.000,2.100,3.000,5.400,5.400,7.000,9.250");

// O ID crava outra sequência mesmo com a A ainda ativa.
r = contexto.editarLerMarkers("", "seq-B");
corpo = r.replace(/^OK\s+/, "").split("|");
assert.strictEqual(corpo[0], "2");
assert.strictEqual(corpo[1], "4.000,8.000");

// sem sequência ativa a resposta é ERRO leigo, nunca uma exceção
contexto.app.project.activeSequence = null;
assert.ok(/^ERRO /.test(contexto.editarLerMarkers("")));
assert.ok(/^OK /.test(contexto.editarLerMarkers("", "seq-B")));
console.log("OK");
"""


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
let memoria = {versao: 1};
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

function gradeDe(legacyLayerId) {
  const projeto = store.lerProjeto(), ids = projeto.beatGrids.activeIds;
  let achada = null;
  for (let i = 0; i < ids.length; i++) {
    if (projeto.beatGrids.byId[ids[i]].legacyLayerId === legacyLayerId) {
      achada = projeto.beatGrids.byId[ids[i]];
    }
  }
  return achada;
}

// 1) PROJETO SEM MÚSICA NENHUMA: a grade de markers tem que passar. O editor
// corta na mão sobre uma trilha com DUAS músicas — não existe "a música".
store.salvarGrade({legacyLayerId: "cm", provenance: "markers", bpm: null,
  sequenceId: "seq-A", sequenceName: "VIBE ▸ EDIÇÃO A", firstBeat: 3.0,
  cutTimes: [3.0, 4.2, "7.0", -1, 12.5], step: 1,
  durationMode: "digitada", durationValue: 9.5});
let grade = gradeDe("cm");
assert.ok(grade, "grade de markers sem música não foi persistida");
assert.strictEqual(grade.provenance, "markers");
assert.strictEqual(grade.bpm, null, "bpm null virou " + grade.bpm + " (numeroOuNulo derrubou)");
assert.deepStrictEqual(grade.cutTimes, [3.0, 4.2, 7.0, 12.5], "cutTimes: " + JSON.stringify(grade.cutTimes));
assert.strictEqual(grade.soundtrackId, null, "markers não podem inventar trilha");
assert.strictEqual(grade.sequenceId, "seq-A");
assert.strictEqual(grade.sequenceName, "VIBE ▸ EDIÇÃO A");
const idMarkers = grade.id;

// re-salvar a MESMA camada na MESMA sequência é a mesma entidade (id estável)
store.salvarGrade({legacyLayerId: "cm", provenance: "markers", bpm: null,
  sequenceId: "seq-A", cutTimes: [3.0, 5.0, 12.5], step: 1});
assert.strictEqual(gradeDe("cm").id, idMarkers, "idDeterministico dos markers instável");
assert.strictEqual(gradeDe("cm").revision, 2);

// 2) grade por BATIDA sem música continua sendo ERRO (nada foi afrouxado)
assert.throws(function () {
  store.salvarGrade({legacyLayerId: "c1", sequenceId: "seq-A",
    bpm: 124, firstBeat: 0.5, step: 1});
}, /música salva no projeto/);

// markers sem sequência E sem trilha também não passa (não há onde ancorar)
assert.throws(function () {
  store.salvarGrade({legacyLayerId: "cx", provenance: "markers", bpm: null,
    cutTimes: [1, 2], step: 1});
}, /sequência ativa/);

// 3) com música salva, o caminho por BATIDA fica IGUAL ao de sempre
store.salvarTrilha({sourcePath: "F:/MIDIA/musica.mp3", sourceIn: 0, sourceOut: 60,
  analise: {bpm: 128}, origem: "grade"});
const trilhaId = store.lerProjeto().soundtracks.activeId;
store.salvarGrade({legacyLayerId: "c1", soundtrackId: trilhaId, bpm: 124,
  sequenceId: "seq-A", sequenceName: "VIBE ▸ EDIÇÃO A",
  firstBeat: 0.5, dropTimes: [8.0], step: 1, durationMode: "musica", durationValue: 0});
grade = gradeDe("c1");
assert.strictEqual(grade.provenance, "grade");
assert.strictEqual(grade.bpm, 124);
assert.strictEqual(grade.soundtrackId, trilhaId);
assert.deepStrictEqual(grade.cutTimes, []);
assert.deepStrictEqual(grade.dropTimes, [8.0]);
console.log("OK");
"""


def _node(harness: str, *args: Path) -> None:
    subprocess.run(["node", "-e", harness, *[str(a) for a in args]], cwd=RAIZ,
                   check=True, capture_output=True, text=True, timeout=30)


def test_editar_ler_markers_conta_todos_sem_filtro():
    _node(JSX_HARNESS, EDITAR_JSX)


def test_salvar_grade_transporta_cut_times_e_deixa_o_bpm_nulo():
    _node(STORE_HARNESS, PROJECT_STORE_JS)


def test_fluxo_liga_o_botao_dos_markers_ate_o_diretor():
    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    ponte = PONTE_JS.read_text(encoding="utf-8")
    assert 'case "editarLerMarkers"' in ponte, "faltou o mock do modo dev"

    add = fluxo[fluxo.index("function renderAddGrade"):
                fluxo.index("async function usarMarkersDaTimeline")]
    assert "Usar meus markers da timeline" in add
    assert "usarMarkersDaTimeline" in add

    handler = fluxo[fluxo.index("async function usarMarkersDaTimeline"):
                    fluxo.index("function fmtVaoSeg")]
    # WP2: a leitura é dos markers do EDITOR (lerCortesDoEditor lê a régua
    # detalhada e tira as guias grid_*), nunca a régua inteira
    assert "lerCortesDoEditor(" in handler
    leitor = fluxo[fluxo.index("async function lerCortesDoEditor"):
                   fluxo.index("async function usarMarkersDaTimeline")]
    assert 'evalJsx("editarLerMarkersDetalhados"' in leitor
    assert "ui.modal" in handler, "a prévia dos vãos tem que ser confirmada"
    assert 'tipoGrade: "markers"' in handler and "cutTimes:" in handler
    assert "aplicarCamada" in handler, "markers têm que passar pelo caminho de sempre"
    # o editor corta na mão numa trilha com 2 músicas: NADA de exigir soundtrack
    assert "soundtrack" not in handler.lower(), "voltou a pré-condição de música"

    # plantio VACUOSO: markers não plantam nem apagam marker nenhum, mas contam
    # como sucesso pra camada entrar na memória (rollback A5 intacto)
    reconstruir = fluxo[fluxo.index("async function reconstruirTudo"):
                        fluxo.index("function rotuloCamada")]
    assert "if (regs[i].markers)" in reconstruir
    assert "porCam[regs[i].cam.id] = true;" in reconstruir
    plantio = reconstruir[reconstruir.index("if (regs[i].markers)"):
                          reconstruir.index("try {")]
    assert "gerarGrid" not in plantio and "limparGrid" not in plantio

    # o Diretor recebe a grade_efetiva vinda dos markers, sem ler grid na régua
    prevoo = fluxo[fluxo.index("var preVooLinhas = [];"):
                   fluxo.index("try { ponte.salvarMemoria({ camadas: mont.mem.camadas }); }",
                               fluxo.index("var preVooLinhas = [];"))]
    assert "ehCamadaMarkers(camG)" in prevoo
    assert "grade_efetiva" in prevoo

    # a camada de markers vira beatGrid ancorado na SEQUÊNCIA, com a lista de tempos
    canonica = fluxo[fluxo.index("function salvarGradeCanonica"):
                     fluxo.index("async function garantirEdicaoAtiva")]
    assert 'provenance: "markers"' in canonica
    assert "cutTimes: cortesDaCamada(cam)" in canonica
    assert "sequenceId: seqIdMk" in canonica
    # o ramo dos markers sai ANTES do gate que exige trilha/fonteAudio
    assert (canonica.index("ehCamadaMarkers(cam)") <
            canonica.index("if (!cam.soundtrackId && !cam.fonteAudio)"))
