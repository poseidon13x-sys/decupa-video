# -*- coding: utf-8 -*-
"""Item 1.6 do QA de 20/jul: adotar decupagem em projeto que JÁ TEM acervo.

"Recuperar decupagem já feita…" num projeto que já tem acervos erra três vezes,
e as três saem da mesma causa: `adotarDecupagem` lista a pasta de destino
DEPOIS de copiar (`ponte.js:1797`) e trata a varredura inteira como "o que
acabou de chegar".

  A. o acervo que vira o ATIVO pode ser um que já estava lá — a lista é ordenada
     por nome e o código pega o último, então adotar "ACERVO_aaa" num projeto
     que já tinha "ACERVO_zzz" deixa o zzz ativo;
  B. o resumo ("recuperei X ouro") conta takes que já eram do projeto;
  C. manifesto com o mesmo nome de arquivo é sobrescrito calado — `copiarArvore`
     usa copyFileSync sem guarda nenhuma, e `registrarAcervosAdotados` compara
     por VALOR (nome do arquivo), acha que já conhece aquele nome e sai quieta.
     O mapa continua apontando pro mesmo arquivo, agora com conteúdo de outro
     projeto.

O conserto é comparar antes/depois em vez de varrer a pasta inteira — e, no caso
C, não sobrescrever: quem chega com nome ocupado fica de fora e é reportado.

HARNESS PRÓPRIO, de propósito: o de test_memoria_projeto_js.py tem
`readdirSync: function () { return []; }` e um statSync que nunca diz
"diretório". Todo o 1.6 é sobre varrer a pasta de destino, então precisa de um
fs falso que saiba diretórios. Mexer no harness compartilhado mudaria o chão de
~20 testes que não têm nada a ver com isto.
"""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
PONTE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js"

HARNESS = r"""
const assert = require("assert");
const fsReal = require("fs");
const vm = require("vm");
const pontePath = process.argv[2];
const caso = process.argv[1];

// ---- host fake: fila de respostas do evalScript (o BOOT consome a 1ª) ----
const respostas = [];
const fakeCep = {
  evalScript: function (s, cb) {
    const r = respostas.length ? respostas.shift() : "__lixo__";
    setTimeout(function () { cb(r); }, 1);
  }
};

// ---- fs fake QUE SABE DIRETÓRIOS (files + dirs) ----
function norm(p) { return String(p).replace(/\\/g, "/").replace(/\/+$/, ""); }
const files = {};
const dirs = {};
function garantirDir(p) {
  p = norm(p);
  if (!dirs[p]) { dirs[p] = []; }
}
function registrarNoPai(p) {
  p = norm(p);
  const pai = p.replace(/\/[^\/]+$/, ""), base = p.split("/").pop();
  if (pai === p) { return; }
  garantirDir(pai);
  if (dirs[pai].indexOf(base) < 0) { dirs[pai].push(base); }
}
function por(p, conteudo) {          // cria arquivo E costura na árvore
  p = norm(p);
  files[p] = conteudo;
  registrarNoPai(p);
}
const fakeFs = {
  mkdirSync: function (p) { garantirDir(p); registrarNoPai(p); },
  existsSync: function (p) { p = norm(p);
    return files.hasOwnProperty(p) || dirs.hasOwnProperty(p); },
  writeFileSync: function (p, d) { por(p, String(d)); },
  readFileSync: function (p) { p = norm(p);
    if (!files.hasOwnProperty(p)) { throw new Error("ENOENT " + p); }
    return files[p]; },
  copyFileSync: function (a, b) { a = norm(a);
    if (!files.hasOwnProperty(a)) { throw new Error("ENOENT " + a); }
    por(b, files[a]); },
  renameSync: function (a, b) { a = norm(a);
    if (!files.hasOwnProperty(a)) { throw new Error("ENOENT " + a); }
    por(b, files[a]); delete files[a]; },
  unlinkSync: function (p) { delete files[norm(p)]; },
  rmSync: function () {},
  readdirSync: function (p) { p = norm(p);
    if (!dirs.hasOwnProperty(p)) { throw new Error("ENOENT " + p); }
    return dirs[p].slice(); },
  statSync: function (p) { p = norm(p);
    const ehDir = dirs.hasOwnProperty(p);
    if (!ehDir && !files.hasOwnProperty(p)) { throw new Error("ENOENT " + p); }
    return { isDirectory: function () { return ehDir; },
      mtime: { getTime: function () { return 1700000000000; } }, size: 1 }; }
};

const lsStore = {};
const localStorage = {
  getItem: function (k) { return lsStore.hasOwnProperty(k) ? lsStore[k] : null; },
  setItem: function (k, v) { lsStore[k] = String(v); },
  removeItem: function (k) { delete lsStore[k]; },
  key: function (i) { return Object.keys(lsStore)[i] || null; },
  get length() { return Object.keys(lsStore).length; }
};
const estadoFake = { dados: function () { return {}; }, patch: function () {},
  definirProjeto: function () {} };
function join() { return Array.prototype.slice.call(arguments).join("/").replace(/\/+/g, "/"); }
const VIBE = {
  env: {fs: fakeFs, path: {}, isCEP: true, isMac: false, cep: fakeCep, join: join,
    os: {homedir: function () { return "C:/Users/dev"; }},
    dirname: function (p) { return norm(p).replace(/\/[^\/]+$/, ""); }},
  config: {TMP: "/tmp", JSX: "/jsx", BRAIN: "/brain", VENV_PY: "python",
    PY_MAIN: "py", PY_MAIN_ARGS: ["-3.12"]},
  estado: estadoFake
};
const window = {
  VIBE: VIBE, localStorage: localStorage,
  cep_node: {require: function () { return {execFileSync: function () { return "python\n"; },
    spawn: function () { throw new Error("sem spawn no teste"); }, exec: function () {},
    execSync: function () { return ""; }}; }},
  addEventListener: function () {}, confirm: function () { return true; }
};
window.window = window;
globalThis.window = window;
globalThis.localStorage = localStorage;

const OK_A = 'OK {"path":"C:/proj/a.prproj","documentID":"DOCA"}';
const DEST = "C:/proj/_decupar/DOCA";
const ORIG = "C:/outro/_decupar/DOCX";

// manifesto sintético: `n` takes de ouro, etiquetados com `tag` pra dar pra
// provar DE QUAL projeto veio o conteúdo que sobrou
function manifesto(tag, n) {
  const takes = [];
  for (let i = 0; i < n; i++) { takes.push({src: tag + i, pilha: "ouro"}); }
  return JSON.stringify({acervo_nome: tag, takes: takes, lixo: []});
}

function boot() {
  respostas.push(OK_A);
  respostas.push(OK_A);
  vm.runInThisContext(fsReal.readFileSync(pontePath, "utf8"), {filename: pontePath});
  return VIBE.ponte;
}
function fim(p) {
  p.then(function () { process.exit(0); },
         function (e) { console.error(e && e.stack || e); process.exit(1); });
}
"""

CASOS = r"""
const ponte = boot();

if (caso === "ativo-tem-que-ser-o-adotado") {
  // o projeto JA TEM um acervo cujo nome vem DEPOIS em ordem alfabetica
  por(DEST + "/ACERVO_zzz-que-ja-estava_manifest.json", manifesto("JAERA", 4));
  por(ORIG + "/ACERVO_aaa-adotado_manifest.json", manifesto("VEIO", 2));

  fim(ponte.projetoInfo().then(function () {
    return ponte.adotarDecupagem(ORIG, {importar: false});
  }).then(function (r) {
    const mem = JSON.parse(files[DEST + "/vibe_projeto.json"]);
    assert.strictEqual(mem.decupagens.movimento, "ACERVO_aaa-adotado_manifest.json",
      "o ativo virou um acervo que JA ESTAVA no projeto: " + mem.decupagens.movimento);
  }));

} else if (caso === "resumo-so-conta-o-que-chegou") {
  por(DEST + "/ACERVO_ja-estava_manifest.json", manifesto("JAERA", 5));
  por(ORIG + "/ACERVO_adotado_manifest.json", manifesto("VEIO", 2));

  fim(ponte.projetoInfo().then(function () {
    return ponte.adotarDecupagem(ORIG, {importar: false});
  }).then(function (r) {
    assert.strictEqual(r.resumo.ouro, 2,
      "o resumo somou takes que ja eram do projeto: disse " + r.resumo.ouro + " em vez de 2");
  }));

} else if (caso === "colisao-nao-pode-sobrescrever-calada") {
  // o MESMO nome de arquivo dos dois lados: e' o caso que apaga curadoria
  por(DEST + "/ACERVO_feira_manifest.json", manifesto("MEU", 5));
  por(ORIG + "/ACERVO_feira_manifest.json", manifesto("ALHEIO", 2));

  fim(ponte.projetoInfo().then(function () {
    return ponte.adotarDecupagem(ORIG, {importar: false});
  }).then(function (r) {
    const meu = JSON.parse(files[DEST + "/ACERVO_feira_manifest.json"]);
    assert.strictEqual(meu.acervo_nome, "MEU",
      "o acervo do projeto foi SOBRESCRITO pelo adotado, sem aviso");
    assert.ok(r.colidiram && r.colidiram.length === 1,
      "a colisao nao foi reportada pra quem chamou: " + JSON.stringify(r.colidiram));
  }));

} else if (caso === "adocao-normal-continua-funcionando") {
  // sonda de regressao: projeto VAZIO adotando um acervo — o caminho de sempre
  por(ORIG + "/ACERVO_feira_manifest.json", manifesto("VEIO", 3));

  fim(ponte.projetoInfo().then(function () {
    return ponte.adotarDecupagem(ORIG, {importar: false});
  }).then(function (r) {
    const mem = JSON.parse(files[DEST + "/vibe_projeto.json"]);
    assert.strictEqual(mem.decupagens.movimento, "ACERVO_feira_manifest.json");
    assert.strictEqual(r.resumo.ouro, 3);
    assert.strictEqual(mem.acervos["VEIO"], "ACERVO_feira_manifest.json",
      "o acervo adotado nao entrou no mapa: " + JSON.stringify(mem.acervos));
    assert.ok(!r.colidiram || !r.colidiram.length, "inventou colisao onde nao ha");
  }));

} else { console.error("caso desconhecido: " + caso); process.exit(2); }
"""


def _rodar(caso):
    r = subprocess.run(["node", "-e", HARNESS + CASOS, caso, str(PONTE_JS)],
                       cwd=str(RAIZ), capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == 0, r.stdout + r.stderr
    return r.stdout


def test_o_acervo_adotado_e_que_vira_o_ativo():
    """Defeito A. `manifestosDeMovimento` ordena por nome e o código pega o
    último da pasta INTEIRA — então quem decide o ativo é o alfabeto, não o que
    o editor acabou de adotar."""
    _rodar("ativo-tem-que-ser-o-adotado")


def test_o_resumo_conta_so_o_que_chegou():
    """Defeito B. "Recuperei 7 ouro" quando vieram 2 e 5 já eram dele: o número
    cresce a cada adoção, e some a informação que ele foi buscar."""
    _rodar("resumo-so-conta-o-que-chegou")


def test_manifesto_com_nome_ocupado_nao_sobrescreve_o_do_projeto():
    """Defeito C, o que destrói dado. `copiarArvore` faz copyFileSync sem guarda
    (`ponte.js:1718`) e `registrarAcervosAdotados` compara por VALOR, acha que já
    conhece o nome do arquivo e sai calada — o mapa segue apontando pro mesmo
    arquivo, agora com o conteúdo de outro projeto."""
    _rodar("colisao-nao-pode-sobrescrever-calada")


def test_a_colisao_chega_ao_editor_e_nao_morre_na_ponte():
    """`colidiram` sem leitor é campo morto — o mesmo padrão do `semXml` e do
    `substituiu`, que já custaram dois defeitos nesta mesma leva. Um acervo que
    não entrou, com toast de sucesso na tela, é indistinguível de sucesso."""
    takes = (RAIZ / "extension-vibe" / "js" / "v4" / "takes.js").read_text(encoding="utf-8")
    assert "colidiram" in takes, "a porta única não lê o que a ponte devolve sobre colisão"
    assert "não entraram" in takes, "a colisão não vira aviso em português pro editor"


def test_adocao_em_projeto_vazio_continua_igual():
    """Sonda de regressão: o caminho comum (projeto sem acervo nenhum) não pode
    mudar de comportamento por causa do conserto."""
    _rodar("adocao-normal-continua-funcionando")
