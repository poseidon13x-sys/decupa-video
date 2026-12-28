"use strict";
/* GAP 2 (pos-revisao): config.js::VENV_PY ainda resolvia sempre
   product_root/.venv-narrativa/... -- pos-dieta do instalador a Narrativa
   baixada pelo fluxo remoto (fetch-remote-assets) vive em narrativa_root,
   diretorio IRMAO de product_root (installer/commercial.py::InstallLayout,
   narrativa_root = product_parent/"narrativa"/"current"). Dentro dele o ZIP
   publico extrai preservando o prefixo interno "narrativa/" (ver
   scripts/build_remote_asset_narrativa.py + brain/tests/
   test_build_remote_asset_narrativa.py, que afirma
   "narrativa/Scripts/python.exe" como caminho do ZIP) -- entao o
   interpretador real fica em narrativa_root/narrativa/Scripts/python.exe
   (Windows) ou narrativa_root/narrativa/bin/python3 (Mac). Este teste carrega
   config.js de verdade (fs/path reais, os fake p/ controlar a plataforma) e
   afirma que VENV_PY resolve nessa ordem: caminho novo primeiro, caindo pro
   legado .venv-narrativa só quando o novo não existe em disco. */

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var os = require("node:os");
var vm = require("node:vm");

var V4 = path.join(__dirname, "..", "js", "v4");
var CONTRATO = path.join(__dirname, "..", "..", "brain", "narrativa", "runtime-paths.json");

function paraPosix(p) {
  return String(p).replace(/\\/g, "/");
}

// Monta uma raiz de produto fake: <root>/AppData/Local/DECUPA.VIDEO/current
// contendo brain/ (pra viaExtensao() achar o topo) e extension-vibe/ (de
// onde getSystemPath("extension") "responde"). narrativa_root, quando
// criado, fica em <root>/AppData/Local/DECUPA.VIDEO/narrativa/current --
// irmão de current/, exatamente como InstallLayout monta de verdade.
function montarProdutoFake(raiz) {
  var productParent = path.join(raiz, "AppData", "Local", "DECUPA.VIDEO");
  var productRoot = path.join(productParent, "current");
  var extensionDir = path.join(productRoot, "extension-vibe");
  fs.mkdirSync(path.join(productRoot, "brain"), { recursive: true });
  fs.mkdirSync(path.join(productRoot, "brain", "narrativa"), { recursive: true });
  fs.copyFileSync(CONTRATO, path.join(productRoot, "brain", "narrativa", "runtime-paths.json"));
  fs.mkdirSync(extensionDir, { recursive: true });
  return { productParent: productParent, productRoot: productRoot, extensionDir: extensionDir };
}

function carregarConfig(extensionDir, plataforma, opts) {
  var janela = {};
  janela.window = janela;
  var fakeOs = {
    platform: function () { return plataforma; },
    tmpdir: function () { return os.tmpdir(); }
  };
  // homedir só quando o teste pede: sem ele, config.js NÃO pode enxergar a
  // Narrativa instalada de verdade nesta máquina (testes herméticos).
  if (opts && opts.homedir) { fakeOs.homedir = function () { return opts.homedir; }; }
  janela.__adobe_cep__ = {
    getSystemPath: function (kind) {
      if (kind !== "extension") { return null; }
      return "file:///" + paraPosix(extensionDir).replace(/^\/+/, "");
    }
  };
  janela.cep_node = {
    require: function (nome) {
      if (nome === "fs") { return fs; }
      if (nome === "path") { return path; }
      if (nome === "os") { return fakeOs; }
      throw new Error("módulo não mockado: " + nome);
    }
  };
  var contexto = { window: janela, console: console, JSON: JSON };
  // wp7d/D3: o painel passa a ler process.env.LOCALAPPDATA antes de derivar
  // homedir()/AppData/Local (mesma ordem de brain/narrativa/runtime.py). O
  // harness só injeta `process` quando o teste pede -- sem isso os testes
  // continuam herméticos (a env REAL desta máquina nunca vaza pra dentro).
  if (opts && opts.hasOwnProperty("localappdata")) {
    contexto.process = { env: opts.localappdata === null ? {} : { LOCALAPPDATA: opts.localappdata } };
  }
  Object.keys(janela).forEach(function (k) { contexto[k] = janela[k]; });
  vm.createContext(contexto);
  var arquivo = path.join(V4, "config.js");
  vm.runInContext(fs.readFileSync(arquivo, "utf8"), contexto, { filename: arquivo });
  return janela.VIBE;
}

test("Windows: usa narrativa_root/narrativa/Scripts/python.exe quando o ZIP remoto já foi colocado", function () {
  var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "decupa-cfg-win-novo-"));
  var fake = montarProdutoFake(raiz);
  var engineDir = path.join(fake.productParent, "narrativa", "current", "narrativa", "Scripts");
  fs.mkdirSync(engineDir, { recursive: true });
  fs.writeFileSync(path.join(engineDir, "python.exe"), "stub-python-narrativa\n");

  var VIBE = carregarConfig(fake.extensionDir, "win32");
  var esperado = paraPosix(fake.productParent) + "/narrativa/current/narrativa/Scripts/python.exe";
  assert.equal(paraPosix(VIBE.config.PROJECT), paraPosix(fake.productRoot));
  assert.equal(paraPosix(VIBE.config.VENV_PY), esperado);
});

test("Windows: cai pra venv legada quando narrativa_root ainda não existe (instalação antiga/dev)", function () {
  var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "decupa-cfg-win-legado-"));
  var fake = montarProdutoFake(raiz);
  // nenhum narrativa_root criado -- só o produto local.

  var VIBE = carregarConfig(fake.extensionDir, "win32");
  var esperado = paraPosix(fake.productRoot) + "/.venv-narrativa/Scripts/python.exe";
  assert.equal(paraPosix(VIBE.config.VENV_PY), esperado);
});

test("Mac: usa narrativa_root/narrativa/bin/python3 quando o ZIP remoto já foi colocado", function () {
  var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "decupa-cfg-mac-novo-"));
  var fake = montarProdutoFake(raiz);
  var engineDir = path.join(fake.productParent, "narrativa", "current", "narrativa", "bin");
  fs.mkdirSync(engineDir, { recursive: true });
  fs.writeFileSync(path.join(engineDir, "python3"), "#!/bin/sh\n");

  var VIBE = carregarConfig(fake.extensionDir, "darwin");
  var esperado = paraPosix(fake.productParent) + "/narrativa/current/narrativa/bin/python3";
  assert.equal(paraPosix(VIBE.config.VENV_PY), esperado);
});

test("Mac: cai pra venv legada (bin/python) quando narrativa_root ainda não existe", function () {
  var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "decupa-cfg-mac-legado-"));
  var fake = montarProdutoFake(raiz);

  var VIBE = carregarConfig(fake.extensionDir, "darwin");
  var esperado = paraPosix(fake.productRoot) + "/.venv-narrativa/bin/python";
  assert.equal(paraPosix(VIBE.config.VENV_PY), esperado);
});

test("Windows: ffmpeg privado vem antes do extraPath preservado", function () {
  var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "decupa-cfg-ffmpeg-priority-"));
  try {
    var fake = montarProdutoFake(raiz);
    var privado = path.join(fake.productRoot, "runtime", "ffmpeg");
    fs.writeFileSync(
      path.join(fake.extensionDir, "config.json"),
      JSON.stringify({
        projectRoot: fake.productRoot,
        extraPath: "C:/ferramentas-globais",
        ffmpegDir: privado
      })
    );

    var VIBE = carregarConfig(fake.extensionDir, "win32");

    assert.equal(
      paraPosix(VIBE.config.EXTRA_PATH),
      paraPosix(privado) + ";C:/ferramentas-globais"
    );
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true });
  }
});

test("Windows (dev-install): projectRoot sem venv usa a Narrativa instalada em %LOCALAPPDATA%/DECUPA.VIDEO", function () {
  var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "decupa-cfg-win-devinstall-"));
  try {
    // projectRoot = worktree de dev: sem .venv-narrativa e sem narrativa_root irmão.
    var worktree = path.join(raiz, "worktree");
    fs.mkdirSync(path.join(worktree, "brain", "narrativa"), { recursive: true });
    fs.copyFileSync(CONTRATO, path.join(worktree, "brain", "narrativa", "runtime-paths.json"));
    var extensionDir = path.join(worktree, "extension-vibe");
    fs.mkdirSync(extensionDir, { recursive: true });
    var home = path.join(raiz, "home");
    var instalado = path.join(home, "AppData", "Local", "DECUPA.VIDEO", "current", ".venv-narrativa", "Scripts");
    fs.mkdirSync(instalado, { recursive: true });
    fs.writeFileSync(path.join(instalado, "python.exe"), "stub-python-instalado\n");

    var VIBE = carregarConfig(extensionDir, "win32", { homedir: home });
    assert.equal(paraPosix(VIBE.config.PROJECT), paraPosix(worktree));
    assert.equal(paraPosix(VIBE.config.VENV_PY), paraPosix(path.join(instalado, "python.exe")));
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true });
  }
});

test("Windows (dev-install): sem homedir disponível o candidato instalado é ignorado e cai no local", function () {
  var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "decupa-cfg-win-devinstall-semhome-"));
  try {
    var worktree = path.join(raiz, "worktree");
    fs.mkdirSync(path.join(worktree, "brain", "narrativa"), { recursive: true });
    fs.copyFileSync(CONTRATO, path.join(worktree, "brain", "narrativa", "runtime-paths.json"));
    var extensionDir = path.join(worktree, "extension-vibe");
    fs.mkdirSync(extensionDir, { recursive: true });

    var VIBE = carregarConfig(extensionDir, "win32");
    assert.equal(paraPosix(VIBE.config.VENV_PY), paraPosix(worktree) + "/.venv-narrativa/Scripts/python.exe");
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true });
  }
});


// ---------------------------------------------------------------------------
// wp7d / D3 (spec 2026-08-26-wp7...): "%LOCALAPPDATA% igual nos dois lados".
// O Python (brain/narrativa/runtime.py) lê os.environ["LOCALAPPDATA"]; o painel
// derivava homedir()/AppData/Local. Numa máquina com a pasta redirecionada
// (perfil móvel, disco separado, LOCALAPPDATA apontado à mão) os dois lados
// procuravam a Narrativa em lugares DIFERENTES -- e a fala "sumia" para o
// painel enquanto o brain a enxergava. A ordem agora é a mesma: env primeiro,
// homedir só como rede de segurança.

test("Windows (dev-install): process.env.LOCALAPPDATA manda no candidato instalado", function () {
  var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "decupa-cfg-win-env-localappdata-"));
  try {
    var worktree = path.join(raiz, "worktree");
    fs.mkdirSync(path.join(worktree, "brain", "narrativa"), { recursive: true });
    fs.copyFileSync(CONTRATO, path.join(worktree, "brain", "narrativa", "runtime-paths.json"));
    var extensionDir = path.join(worktree, "extension-vibe");
    fs.mkdirSync(extensionDir, { recursive: true });

    // A env aponta pra um lugar que NÃO é homedir/AppData/Local -- e é lá que
    // a Narrativa está instalada de verdade.
    var localRedirecionado = path.join(raiz, "outro-disco", "Local");
    var instalado = path.join(localRedirecionado, "DECUPA.VIDEO", "current", ".venv-narrativa", "Scripts");
    fs.mkdirSync(instalado, { recursive: true });
    fs.writeFileSync(path.join(instalado, "python.exe"), "stub-python-env\n");

    // O homedir também existe e tem uma cópia velha: se o painel preferisse o
    // homedir, ele acharia ESTA -- o teste é justamente que não acha.
    var home = path.join(raiz, "home");
    var velho = path.join(home, "AppData", "Local", "DECUPA.VIDEO", "current", ".venv-narrativa", "Scripts");
    fs.mkdirSync(velho, { recursive: true });
    fs.writeFileSync(path.join(velho, "python.exe"), "stub-python-homedir\n");

    var VIBE = carregarConfig(extensionDir, "win32", { homedir: home, localappdata: localRedirecionado });
    assert.equal(paraPosix(VIBE.config.VENV_PY), paraPosix(path.join(instalado, "python.exe")),
      "com LOCALAPPDATA definido, o painel tem que procurar onde o Python procura");
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true });
  }
});

test("Windows (dev-install): sem LOCALAPPDATA na env, cai em homedir()/AppData/Local", function () {
  var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "decupa-cfg-win-sem-env-localappdata-"));
  try {
    var worktree = path.join(raiz, "worktree");
    fs.mkdirSync(path.join(worktree, "brain", "narrativa"), { recursive: true });
    fs.copyFileSync(CONTRATO, path.join(worktree, "brain", "narrativa", "runtime-paths.json"));
    var extensionDir = path.join(worktree, "extension-vibe");
    fs.mkdirSync(extensionDir, { recursive: true });

    var home = path.join(raiz, "home");
    var instalado = path.join(home, "AppData", "Local", "DECUPA.VIDEO", "current", ".venv-narrativa", "Scripts");
    fs.mkdirSync(instalado, { recursive: true });
    fs.writeFileSync(path.join(instalado, "python.exe"), "stub-python-homedir\n");

    // process existe, mas SEM LOCALAPPDATA (o que acontece fora do Windows ou
    // num ambiente enxuto): o fallback antigo continua valendo.
    var VIBE = carregarConfig(extensionDir, "win32", { homedir: home, localappdata: null });
    assert.equal(paraPosix(VIBE.config.VENV_PY), paraPosix(path.join(instalado, "python.exe")));
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true });
  }
});

// wp7d / D1: o card da Narrativa mostra "em <caminho> (<id do candidato>)" --
// para isso o config precisa dizer QUAL candidato ganhou, não só o caminho.
test("VENV_PY_ID nomeia o candidato que venceu (o card mostra caminho + id)", function () {
  var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "decupa-cfg-venv-id-"));
  try {
    var fake = montarProdutoFake(raiz);
    var engineDir = path.join(fake.productParent, "narrativa", "current", "narrativa", "Scripts");
    fs.mkdirSync(engineDir, { recursive: true });
    fs.writeFileSync(path.join(engineDir, "python.exe"), "stub-python-narrativa\n");

    var VIBE = carregarConfig(fake.extensionDir, "win32");
    var candidatos = VIBE.config.NARRATIVA_PY_CANDIDATES || [];
    var vencedor = candidatos.filter(function (c) {
      return paraPosix(c.caminho) === paraPosix(VIBE.config.VENV_PY);
    })[0];
    assert.ok(vencedor, "o VENV_PY escolhido tem que sair da lista de candidatos");
    assert.equal(VIBE.config.VENV_PY_ID, vencedor.id);
    assert.ok(VIBE.config.VENV_PY_ID, "o id do candidato não pode vir vazio");
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true });
  }
});
