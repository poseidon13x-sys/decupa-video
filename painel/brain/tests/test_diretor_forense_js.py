# -*- coding: utf-8 -*-
"""1.5A — caixa-preta mínima do Diretor IA (diretor-forense.js).

O contrato da fase: fingerprints determinísticos do estado, JSONL rotativo com
operationId correlacionável, nenhum segredo gravado, falha do logger jamais
derruba o Diretor — e a caixa-preta provada PARA o evento que importa
(cenário sintético 23 espaços × 68 cortes).
"""

import json
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
FORENSE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "diretor-forense.js"
STORE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "project-store.js"
FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
INDEX4 = RAIZ / "extension-vibe" / "index4.html"


HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const os = require("os"), path = require("path");
const VIBE = {env: {so: "win"}};
const contexto = {window: {VIBE}, console, JSON, Object, Array, Number, String,
  Boolean, Math, Date, RegExp, Error, isFinite, parseInt, parseFloat};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto,
  {filename: process.argv[1]});
const F = contexto.window.VIBE.diretorForense;

function memBase() {
  return {
    camadas: [
      {id: "mk1", tipoGrade: "markers", cutTimes: [0, 2, 4.5, 7]},
      {id: "mus1", bpm: 124, path: "F:/MIDIA/musica.mp3", inicio: 10, fim: 90}
    ],
    decupagens: {movimento: "F:/proj/trabalho/pool_movimento.json"}
  };
}
"""


def _node(snippet: str) -> str:
    proc = subprocess.run(
        ["node", "-e", HARNESS + snippet, str(FORENSE_JS)],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=30,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    return proc.stdout.strip()


def test_fingerprints_deterministicos_e_independentes_da_ordem_das_chaves():
    _node("""
const a = F.fingerprints({takes: {b: 1, a: [2, 3]}, music: {bpm: 124}});
const b = F.fingerprints({music: {bpm: 124}, takes: {a: [2, 3], b: 1}});
assert.deepStrictEqual(a, b);
[a.sequenceFingerprint, a.takesFingerprint, a.markersFingerprint,
 a.musicFingerprint].forEach(function (fp) { assert.match(fp, /^[0-9a-f]{8}$/); });
""")


def test_mudanca_relevante_altera_somente_o_fingerprint_daquele_conceito():
    _node("""
const mem1 = memBase(), mem2 = memBase();
mem2.camadas[0].cutTimes.push(9.25);   // marker novo
const a = F.fingerprintsDoEstado({mem: mem1, sequenceId: "seq1", cutOrigin: "markers"});
const b = F.fingerprintsDoEstado({mem: mem2, sequenceId: "seq1", cutOrigin: "markers"});
assert.notStrictEqual(a.markersFingerprint, b.markersFingerprint);
assert.strictEqual(a.takesFingerprint, b.takesFingerprint);
assert.strictEqual(a.sequenceFingerprint, b.sequenceFingerprint);
const mem3 = memBase();
mem3.decupagens.movimento = "F:/proj/trabalho2/pool_movimento.json";  // redecupou
const c = F.fingerprintsDoEstado({mem: mem3, sequenceId: "seq1", cutOrigin: "markers"});
assert.notStrictEqual(a.takesFingerprint, c.takesFingerprint);
assert.strictEqual(a.markersFingerprint, c.markersFingerprint);
""")


def test_operacao_recebe_id_e_linhas_do_jsonl_se_correlacionam_por_ele():
    saida = _node("""
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forense-"));
const s = F.sessao({caminho: path.join(dir, "log.jsonl"), fs: fs});
assert.ok(s.operationId && s.operationId.indexOf("dir_") === 0);
assert.ok(s.registrar("pedido", {material: {takes: 23}}));
assert.ok(s.registrar("plano", {parsedCount: 68}));
const linhas = fs.readFileSync(path.join(dir, "log.jsonl"), "utf8")
  .trim().split("\\n").map(JSON.parse);
assert.strictEqual(linhas.length, 2);
assert.strictEqual(linhas[0].op, s.operationId);
assert.strictEqual(linhas[1].op, s.operationId);
assert.strictEqual(linhas[0].material.takes, 23);
assert.strictEqual(linhas[1].parsedCount, 68);
console.log("ok");
""")
    assert saida == "ok"


def test_segredo_nao_chega_ao_disco():
    saida = _node("""
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forense-"));
const arq = path.join(dir, "log.jsonl");
const s = F.sessao({caminho: arq, fs: fs});
s.registrar("pedido", {api_key: "sk-or-vazou", aninhado: {Authorization: "Bearer vazou"},
  senha: "vazou", ok: 1});
const texto = fs.readFileSync(arq, "utf8");
assert.ok(texto.indexOf("vazou") < 0, "segredo apareceu no log: " + texto);
assert.ok(texto.indexOf('"ok":1') >= 0);
console.log("ok");
""")
    assert saida == "ok"


def test_falha_do_logger_nao_lanca_e_devolve_false():
    saida = _node("""
const fsQuebrado = {
  existsSync: function () { throw new Error("disco"); },
  statSync: function () { throw new Error("disco"); },
  appendFileSync: function () { throw new Error("disco"); },
  mkdirSync: function () { throw new Error("disco"); },
  readFileSync: function () { throw new Error("disco"); },
  writeFileSync: function () { throw new Error("disco"); }
};
const s = F.sessao({caminho: "X:/nao/existe/log.jsonl", fs: fsQuebrado});
assert.strictEqual(s.registrar("pedido", {a: 1}), false);
const sd = F.sessaoDiretor({pasta: "X:/nao/existe", alvo: {id: "s"}, d: {},
  mem: memBase(), fs: fsQuebrado});
assert.ok(sd, "sessaoDiretor precisa sobreviver a fs quebrado");
assert.strictEqual(sd.resposta({}), false);
assert.strictEqual(sd.plano({}), false);
assert.strictEqual(sd.decisao({resultado: "falha"}), false);
console.log("ok");
""")
    assert saida == "ok"


def test_rotacao_limita_o_arquivo_e_preserva_as_linhas_mais_novas():
    saida = _node("""
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forense-"));
const arq = path.join(dir, "log.jsonl");
const s = F.sessao({caminho: arq, fs: fs, tetoBytes: 600});
for (let i = 0; i < 40; i++) { s.registrar("tick", {i: i, texto: "x".repeat(60)}); }
const tam = fs.statSync(arq).size;
assert.ok(tam < 1400, "rotacao nao segurou o teto: " + tam);
const linhas = fs.readFileSync(arq, "utf8").trim().split("\\n").map(JSON.parse);
assert.strictEqual(linhas[linhas.length - 1].i, 39, "a linha mais nova sumiu");
console.log("ok");
""")
    assert saida == "ok"


def test_cenario_sintetico_23x68_deixa_evidencia_completa_no_jsonl():
    saida = _node("""
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forense-")).replace(/\\\\/g, "/");
const cut = [];
for (let i = 0; i < 24; i++) { cut.push(i * 2); }   // 24 markers = 23 espaços
const mem = memBase();
mem.camadas[0].cutTimes = cut;
const s = F.sessaoDiretor({pasta: dir,
  alvo: {id: "seq1", nome: "DECUPA.VIDEO ▸ EDIÇÃO A"},
  d: {modo: "batida", fonte: "memoria", narrativa: "arco", cpm: 41,
      estilo: "padrao", cutOrigin: "markers"},
  mem: mem, camadas: mem.camadas, origem: "markers", fps: 30, fs: fs});
assert.ok(s && s.operationId);
const clips = {fps: 30, clips: []};
for (let i = 0; i < 68; i++) { clips.clips.push({track: 0, start: i, end: i + 0.5}); }
const cj = dir + "/RASCUNHO_A_clips.json";
fs.writeFileSync(cj, JSON.stringify(clips), "utf8");
assert.ok(s.resposta({resumo: {opcoes: [{motor: "classico", fallback: false}]}, avisos: []}));
assert.ok(s.plano({clipsPath: cj, validacao: {ok: false, marcadores: 24,
  esperados: 23, encontrados: 68, mensagem: "O plano trouxe 68 cortes..."}}));
assert.ok(s.decisao({resultado: "recusado_markers", mensagem: "O plano trouxe 68 cortes..."}));
const linhas = fs.readFileSync(dir + "/analise/diretor-forense.jsonl", "utf8")
  .trim().split("\\n").map(JSON.parse);
assert.strictEqual(linhas.length, 4);
linhas.forEach(function (l) { assert.strictEqual(l.op, s.operationId); });
const pedido = linhas[0], resposta = linhas[1], plano = linhas[2], decisao = linhas[3];
assert.strictEqual(pedido.evento, "pedido");
assert.strictEqual(pedido.material.cortesMarkers, 24);
assert.strictEqual(pedido.material.camadasMarkers, 1);
["sequenceFingerprint", "takesFingerprint", "markersFingerprint", "musicFingerprint"]
  .forEach(function (k) { assert.match(pedido.fingerprints[k], /^[0-9a-f]{8}$/); });
assert.strictEqual(resposta.evento, "resposta");
assert.strictEqual(resposta.motor, "classico");
assert.strictEqual(plano.evento, "plano");
assert.strictEqual(plano.parsedCount, 68);
assert.strictEqual(plano.validacao.esperados, 23);
assert.strictEqual(plano.validacao.encontrados, 68);
assert.strictEqual(plano.validacao.ok, false);
assert.strictEqual(decisao.evento, "decisao");
assert.strictEqual(decisao.resultado, "recusado_markers");
console.log("ok");
""")
    assert saida == "ok"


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
let memoria = {};
const ponte = {
  lerMemoria: function () { return copia(memoria); },
  salvarMemoria: function (patch) { memoria = merge(copia(memoria), patch); return copia(memoria); }
};
const window = {VIBE: {ponte: ponte}}; window.window = window;
const contexto = {window, console, JSON, Object, Array, Number, String, Math,
  Date, Error, RegExp, Boolean, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto,
  {filename: process.argv[1]});
const store = contexto.window.VIBE.projectStore;
"""


def _store(snippet: str) -> str:
    proc = subprocess.run(
        ["node", "-e", STORE_HARNESS + snippet, str(STORE_JS)],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=30,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    return proc.stdout.strip()


def test_draft_armazena_fingerprints_e_preserva_nas_gravacoes_sem_eles():
    saida = _store("""
const fp = {sequenceFingerprint: "aaaaaaaa", takesFingerprint: "bbbbbbbb",
  markersFingerprint: "cccccccc", musicFingerprint: "dddddddd"};
store.salvarRascunhoDiretor({request: "monte um clipe", fingerprints: fp});
let projeto = store.lerProjeto();
let draft = projeto.directorDrafts.byId[projeto.directorDrafts.activeId];
assert.deepStrictEqual(draft.fingerprints, fp);
store.salvarRascunhoDiretor({request: "monte outro"});   // sem fingerprints
projeto = store.lerProjeto();
draft = projeto.directorDrafts.byId[projeto.directorDrafts.activeId];
assert.deepStrictEqual(draft.fingerprints, fp, "gravar sem fingerprints apagou os anteriores");
console.log("ok");
""")
    assert saida == "ok"


def test_draft_antigo_sem_fingerprints_continua_valido_como_desconhecido():
    saida = _store("""
store.salvarRascunhoDiretor({request: "pedido antigo"});
const projeto = store.lerProjeto();
const draft = projeto.directorDrafts.byId[projeto.directorDrafts.activeId];
assert.strictEqual(draft.fingerprints, null, "sem fingerprints = null (desconhecido)");
assert.strictEqual(draft.request, "pedido antigo");
assert.ok(draft.revision >= 1, "draft sem fingerprints continua um draft normal");
console.log("ok");
""")
    assert saida == "ok"


def test_fluxo_chama_os_quatro_hooks_e_o_index_carrega_o_modulo_antes():
    codigo = FLUXO_JS.read_text(encoding="utf-8")
    assert "VIBE.diretorForense.sessaoDiretor({ pasta: pasta, alvo: alvo, d: d," in codigo
    assert "forense.resposta(execDiretor)" in codigo
    assert "forense.plano({ clipsPath: cj, validacao: validacaoMarkers })" in codigo
    assert 'forense.plano({ clipsPath: cj })' in codigo
    assert 'forense.decisao({ resultado: "recusado_markers"' in codigo
    assert 'forense.decisao({ resultado: "cancelado_previa" })' in codigo
    assert 'forense.decisao({ resultado: "aceito" })' in codigo
    assert 'resultado: e === CANCELADO ? "cancelado" : "falha"' in codigo
    assert "duravel.fingerprints = VIBE.diretorForense.fingerprintsDoEstado" in codigo

    html = INDEX4.read_text(encoding="utf-8")
    pos_forense = html.index('js/v4/diretor-forense.js')
    pos_fluxo = html.index('js/v4/fluxo.js')
    assert pos_forense < pos_fluxo, "diretor-forense.js precisa carregar antes do fluxo.js"
