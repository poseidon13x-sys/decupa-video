"""R3/B1-B2 (confiabilidade 2026-07-17, rodada B): identidade única da memória.

A memória pesada mora em <base>/<projetoId>/vibe_projeto.json (o nome do
arquivo é fixo porque o brain — intocável — grava nele por nome:
brain/decupar_pipeline.py:311). O que a rodada B garante aqui:
- janela de boot SEM id resolvido nunca lê nem escreve o flat da base
  (leituras seguras + escritas em fila até a identidade chegar);
- a adoção do flat legado é POR CÓPIA (semente somente-leitura, nunca
  apagada) — dois projetos na mesma pasta ficam independentes;
- flat com dono DIFERENTE nunca é adotado;
- TMP/registros de processo carimbados com a identidade;
- decupar.pastaCustom vira POR PROJETO (global legado = semente, lida 1x).

Roda o ponte.js real no node (padrão PONTE_HARNESS de test_portao_js.py +
fakeFs com dict de arquivos de test_ponte_fechamento_js.py).
"""

import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
PONTE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js"
AJUSTES_JS = RAIZ / "extension-vibe" / "js" / "v4" / "ajustes.js"

HARNESS = r"""
const assert = require("assert");
const fsReal = require("fs");
const vm = require("vm");
const caso = process.argv[1];
const pontePath = process.argv[2];

// ---- host fake: fila de respostas do evalScript (o BOOT consome a 1ª) ----
const respostas = [];
let chamadasHost = 0;
const fakeCep = {
  evalScript: function (script, cb) {
    chamadasHost++;
    const r = respostas.length ? respostas.shift() : "__lixo__";
    setTimeout(function () { cb(r); }, 1);
  }
};

// ---- fs fake com dict de arquivos (caminhos normalizados com /) ----
function norm(p) { return String(p).replace(/\\/g, "/"); }
const files = {};
const fakeFs = {
  mkdirSync: function () {},
  existsSync: function (p) { return Object.prototype.hasOwnProperty.call(files, norm(p)); },
  writeFileSync: function (p, data) { files[norm(p)] = String(data); },
  readFileSync: function (p) {
    p = norm(p);
    if (!Object.prototype.hasOwnProperty.call(files, p)) { throw new Error("ENOENT " + p); }
    return files[p];
  },
  copyFileSync: function (a, b) {
    a = norm(a); b = norm(b);
    if (!Object.prototype.hasOwnProperty.call(files, a)) { throw new Error("ENOENT " + a); }
    files[b] = files[a];
  },
  renameSync: function (a, b) {
    a = norm(a); b = norm(b);
    if (!Object.prototype.hasOwnProperty.call(files, a)) { throw new Error("ENOENT " + a); }
    files[b] = files[a]; delete files[a];
  },
  unlinkSync: function (p) { delete files[norm(p)]; },
  readdirSync: function () { return []; },
  rmSync: function () {},
  statSync: function (p) {
    p = norm(p);
    if (!Object.prototype.hasOwnProperty.call(files, p)) { throw new Error("ENOENT " + p); }
    return { isDirectory: function () { return false; },
      mtime: { getTime: function () { return Date.now(); } }, size: 1 };
  }
};

// ---- localStorage fake (guids + semente legada da pasta custom) ----
const lsStore = {};
const localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
  setItem: function (k, v) { lsStore[k] = String(v); },
  removeItem: function (k) { delete lsStore[k]; },
  key: function (i) { return Object.keys(lsStore)[i] || null; },
  get length() { return Object.keys(lsStore).length; }
};

// ---- estado fake POR PROJETO (patch mescla de verdade) ----
function mesclar(base, novo) {
  for (const k in novo) {
    if (!Object.prototype.hasOwnProperty.call(novo, k)) { continue; }
    const v = novo[k];
    if (v && typeof v === "object" && !Array.isArray(v) && base[k] && typeof base[k] === "object") {
      mesclar(base[k], v);
    } else { base[k] = v; }
  }
  return base;
}
const estadosPorProjeto = {};
let projetoEstadoAtual = "";
const patches = [];
function dadosDoProjeto() {
  const chave = projetoEstadoAtual || "__boot__";
  if (!estadosPorProjeto[chave]) { estadosPorProjeto[chave] = {}; }
  return estadosPorProjeto[chave];
}
const estadoFake = {
  dados: dadosDoProjeto,
  patch: function (obj) { patches.push(JSON.parse(JSON.stringify(obj))); mesclar(dadosDoProjeto(), obj); },
  definirProjeto: function (id) { projetoEstadoAtual = id || ""; }
};

function join() { return Array.prototype.slice.call(arguments).join("/").replace(/\/+/, "/"); }
const VIBE = {
  env: {fs: fakeFs, path: {}, isCEP: true, isMac: false, cep: fakeCep,
    join: join, dirname: function (p) { return norm(p).replace(/\/[^\/]+$/, ""); }},
  config: {TMP: "/tmp", JSX: "/jsx", BRAIN: "/brain", VENV_PY: "python",
    PY_MAIN: "py", PY_MAIN_ARGS: ["-3.12"]},
  estado: estadoFake
};
const window = {
  VIBE: VIBE,
  localStorage: localStorage,
  cep_node: {require: function () { return {execFileSync: function () { return "python\n"; },
    spawn: function () { throw new Error("sem spawn no teste"); },
    exec: function () {}, execSync: function () { return ""; }}; }},
  addEventListener: function () {}, confirm: function () { return true; }
};
window.window = window;
const contexto = {window: window, localStorage: localStorage, process: {env: {}},
  Promise, setTimeout, clearTimeout, console, JSON, Array, Number, String, Math, Date};
vm.createContext(contexto);

const OK_A = 'OK {"path":"C:/proj/a.prproj","documentID":"DOCA"}';
const OK_B = 'OK {"path":"C:/proj/b.prproj","documentID":"DOCB"}';
const FLAT = "C:/proj/_decupar/vibe_projeto.json";
const MEM_A = "C:/proj/_decupar/DOCA/vibe_projeto.json";
const MEM_B = "C:/proj/_decupar/DOCB/vibe_projeto.json";

function boot() {
  vm.runInContext(fsReal.readFileSync(pontePath, "utf8"), contexto, {filename: pontePath});
  // Simula o clique novo "Sincronizar com o projeto": ponte.js não consulta
  // mais o host por conta própria no carregamento.
  VIBE.ponte.projetoInfo().then(function () { return VIBE.ponte.migrarLegado(); });
  return VIBE.ponte;
}
function esperar(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
function fim(p) {
  p.then(() => process.exit(0), (e) => { console.error(e && e.stack || e); process.exit(1); });
}

if (caso === "dois-projetos-mesma-pasta") {
  // O cenário do mapa §6.4: dois .prproj na MESMA pasta, flat legado sem dono.
  const semente = JSON.stringify({briefing: {tipoEvento: "casamento"}});
  files[FLAT] = semente;
  respostas.push(OK_A);
  const ponte = boot();
  fim(esperar(60).then(function () {
    // A herda a semente por CÓPIA e escreve SÓ no arquivo dele
    const memA = ponte.lerMemoria();
    assert.strictEqual(memA.briefing && memA.briefing.tipoEvento, "casamento");
    ponte.salvarMemoria({setup: {concluido: true}});
    assert.strictEqual(JSON.parse(files[MEM_A]).setup.concluido, true);
    assert.strictEqual(JSON.parse(files[MEM_A]).identidade.id, "DOCA");
    // o flat continua EXATAMENTE como estava (semente somente-leitura)
    assert.strictEqual(files[FLAT], semente);
    // troca pro projeto B (mesma pasta): B semeia do flat, não herda nada de A
    respostas.push(OK_B);
    return ponte.projetoInfo();
  }).then(function () {
    return esperar(60);
  }).then(function () {
    const ponte = VIBE.ponte;
    const memB = ponte.lerMemoria();
    assert.strictEqual(memB.briefing && memB.briefing.tipoEvento, "casamento");
    assert.ok(!memB.setup, "B não pode herdar o setup gravado por A");
    ponte.salvarMemoria({pool: {nome: "pool do B"}});
    assert.strictEqual(JSON.parse(files[MEM_B]).pool.nome, "pool do B");
    assert.strictEqual(JSON.parse(files[MEM_B]).identidade.id, "DOCB");
    // A continua com o dele, sem a pool de B; o flat segue intacto
    const memAFinal = JSON.parse(files[MEM_A]);
    assert.strictEqual(memAFinal.setup.concluido, true);
    assert.ok(!memAFinal.pool, "A não pode ver a pool gravada por B");
    assert.strictEqual(files[FLAT], semente);
  }));
} else if (caso === "flat-de-outro-dono-nao-e-adotado") {
  const semente = JSON.stringify({setup: {concluido: true}, identidade: {id: "DOCX"}});
  files[FLAT] = semente;
  respostas.push(OK_A);
  const ponte = boot();
  fim(esperar(60).then(function () {
    // o flat pertence a OUTRO projeto: A não pode enxergar nada dele
    const memA = ponte.lerMemoria();
    assert.ok(!memA.setup, "flat com dono diferente não pode ser adotado");
    ponte.salvarMemoria({grade: {bpm: 93}});
    assert.strictEqual(JSON.parse(files[MEM_A]).grade.bpm, 93);
    assert.ok(!JSON.parse(files[MEM_A]).setup, "a semente alheia não entra");
    assert.strictEqual(files[FLAT], semente);
  }));
} else if (caso === "boot-sem-id-nao-toca-o-flat") {
  const semente = JSON.stringify({briefing: {tipoEvento: "festa"}});
  files[FLAT] = semente;
  // o BOOT engasga (host mudo): sem identidade resolvida
  respostas.push("__lixo__");
  const ponte = boot();
  fim(esperar(60).then(function () {
    // sem id: caminhos nulos, leitura NUNCA cai no flat
    assert.strictEqual(ponte.caminhoMemoria(), null);
    assert.strictEqual(ponte.pastaTrabalho(), null);
    const mem = ponte.lerMemoria();
    assert.ok(!mem.briefing, "a janela de boot não pode ler o flat compartilhado");
    // escrita entra em FILA (não lança, não escreve arquivo nenhum)
    ponte.salvarMemoria({grade: {bpm: 120}});
    assert.strictEqual(Object.keys(files).length, 1, "nada pode ser escrito sem identidade");
    assert.strictEqual(files[FLAT], semente);
    // a leitura enxerga o que está na fila (coerência da sessão)
    assert.strictEqual(ponte.lerMemoria().grade.bpm, 120);
    // identidade chega: a fila é despachada pro arquivo DO ID
    respostas.push(OK_A);
    return ponte.projetoInfo();
  }).then(function () {
    return esperar(60);
  }).then(function () {
    const memA = JSON.parse(files[MEM_A]);
    assert.strictEqual(memA.grade.bpm, 120);
    assert.strictEqual(memA.identidade.id, "DOCA");
    assert.strictEqual(files[FLAT], semente);
  }));
} else if (caso === "migracao-copia-artefatos") {
  const semente = JSON.stringify({falas_marcadas: {"a.mp4": true}});
  files[FLAT] = semente;
  files["C:/proj/_decupar/DECUPADO_OURO_manifest.json"] = JSON.stringify({takes: []});
  files["C:/proj/_decupar/DECUPADO_OURO.xml"] = "<xmeml/>";
  respostas.push(OK_A);
  respostas.push("OK:DECUPADO_OURO_01");   // importarXml da migração
  const ponte = boot();
  fim(esperar(80).then(function () {
    // artefatos COPIADOS pra subpasta do id…
    assert.ok(files["C:/proj/_decupar/DOCA/DECUPADO_OURO_manifest.json"]);
    assert.ok(files["C:/proj/_decupar/DOCA/DECUPADO_OURO.xml"]);
    const mem = JSON.parse(files[MEM_A]);
    assert.strictEqual(mem.decupagens.movimento, "DECUPADO_OURO_manifest.json");
    assert.strictEqual(mem.identidade.id, "DOCA");
    assert.ok(mem.migracoes && mem.migracoes.flatLegado, "a adoção fica marcada na memória do id");
    // …e o flat segue INTEIRO (o outro projeto da pasta continua são)
    assert.strictEqual(files[FLAT], semente);
    assert.ok(files["C:/proj/_decupar/DECUPADO_OURO_manifest.json"]);
    assert.ok(files["C:/proj/_decupar/DECUPADO_OURO.xml"]);
    // rodar de novo NÃO re-importa (marcador segura a repetição)
    const antes = chamadasHost;
    return ponte.migrarLegado().then(function (r) {
      assert.strictEqual(r, false);
      assert.strictEqual(chamadasHost, antes, "migração repetida não pode falar com o host");
    });
  }));
} else if (caso === "pasta-custom-por-projeto") {
  // global legado ligado: vale como SEMENTE do projeto (lida uma vez)…
  lsStore["decupar.usaCustom"] = "1";
  lsStore["decupar.pastaCustom"] = "D:/base-antiga";
  respostas.push(OK_A);
  const ponte = boot();
  fim(esperar(60).then(function () {
    assert.strictEqual(ponte.pastaTrabalho(), "D:/base-antiga/DOCA");
    // a semente ficou gravada no estado DO PROJETO
    const dec = estadoFake.dados().decupar;
    assert.ok(dec && dec.semeadoDoGlobal, "a semente do global precisa ficar no estado do projeto");
    assert.strictEqual(dec.usaCustom, true);
    assert.strictEqual(dec.pastaCustom, "D:/base-antiga");
    // …mas depois da semente, o PROJETO manda: desligar aqui ignora o global
    estadoFake.patch({decupar: {usaCustom: false, pastaCustom: "", semeadoDoGlobal: true}});
    assert.strictEqual(ponte.pastaTrabalho(), "C:/proj/_decupar/DOCA");
    assert.strictEqual(lsStore["decupar.usaCustom"], "1", "o global legado nunca é reescrito");
  }));
} else {
  throw new Error("caso desconhecido: " + caso);
}
"""


def _rodar(caso):
    subprocess.run(
        ["node", "-e", HARNESS, caso, str(PONTE_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True, timeout=30,
    )


def test_dois_projetos_na_mesma_pasta_ficam_independentes():
    _rodar("dois-projetos-mesma-pasta")


def test_flat_com_dono_diferente_nao_e_adotado():
    _rodar("flat-de-outro-dono-nao-e-adotado")


def test_boot_sem_id_nao_le_nem_escreve_no_flat_e_enfileira_escritas():
    _rodar("boot-sem-id-nao-toca-o-flat")


def test_migracao_do_flat_legado_e_por_copia_e_nao_repete():
    _rodar("migracao-copia-artefatos")


def test_migrar_legado_nao_move_nem_apaga_o_flat():
    src = PONTE_JS.read_text(encoding="utf-8")
    corpo = src[src.index("function migrarLegado"):src.index("function importarXml")]
    # a migração é POR CÓPIA: mover/apagar o flat roubaria a semente do outro
    # projeto da mesma pasta (regra sagrada: dados do usuário nunca somem)
    assert "renameSync" not in corpo
    assert "rmSync" not in corpo
    assert "unlinkSync" not in corpo
    assert "copiarArvore" in corpo


def test_pasta_custom_e_por_projeto_com_semente_do_global():
    _rodar("pasta-custom-por-projeto")


def test_ajustes_gravam_a_pasta_custom_no_estado_do_projeto():
    src = AJUSTES_JS.read_text(encoding="utf-8")
    # a configuração é POR PROJETO (estado v4.estado::<id>, seção decupar);
    # o global legado nunca mais é escrito — vale só como semente, lida 1x
    assert 'localStorage.setItem("decupar.' not in src
    assert "est.patch({ decupar:" in src


def test_tmp_e_registros_de_processo_carimbados_com_identidade():
    src = PONTE_JS.read_text(encoding="utf-8")
    # tmp sem identidade cai numa quarentena própria, nunca no raiz compartilhado
    tmp_fn = src[src.index("function tmp("):src.index("var LEGACY_RUN_STATE_PATH")]
    assert "_sem_projeto" in tmp_fn
    # o registro de processo leva o id do projeto junto
    reg = src[src.index("function registrarProcesso"):src.index("function pidVivo")]
    assert "projetoId" in reg
