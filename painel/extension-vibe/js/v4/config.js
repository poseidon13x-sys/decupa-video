/* DECUPA.VIDEO v4 — config.js
   Resolve o caminho do projeto SEM hardcode e detecta o ambiente.

   Ordem de resolução do PROJECT (para no primeiro que der certo):
     1) via extensão: __adobe_cep__.getSystemPath("extension")  (equivalente a
        CSInterface.getSystemPath(SystemPath.EXTENSION), sem depender da lib externa)
        → sobe pastas até achar uma que contenha  brain\
     2) config.json ao lado do index4.html:  { "projectRoot": "C:/..." }
     3) no harness: deriva da URL file:// do index4.html aberto
     4) fallback neutro: diretório atual

   Publica:
     VIBE.env    = { isCEP, cep, fs, path, os, join, dirname, modo }
     VIBE.config = { PROJECT, BRAIN, JSX, VENV_PY, VENV_PY_ID, TMP, source }

   Padrão da casa: sem módulos, sem build, sem CDN — IIFE que pendura tudo em window.VIBE. */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  // Nunca amarra o produto a um checkout pessoal antigo.
  var FALLBACK = ".";

  // ---------- ambiente ----------
  var cep = (typeof window.__adobe_cep__ !== "undefined") ? window.__adobe_cep__ : null;
  var hasNode = !!(window.cep_node && window.cep_node.require);
  var fs = null, path = null, os = null;
  if (hasNode) {
    try { fs = window.cep_node.require("fs"); } catch (e) {}
    try { path = window.cep_node.require("path"); } catch (e) {}
    try { os = window.cep_node.require("os"); } catch (e) {}
  }
  var isCEP = !!(cep && hasNode);

  // helpers de caminho que funcionam mesmo sem o módulo 'path' (navegador dev)
  function join() {
    var parts = Array.prototype.slice.call(arguments).filter(Boolean);
    if (path && path.join) { return path.join.apply(path, parts); }
    return parts.join("/").replace(/\/{2,}/g, "/");
  }
  function dirname(p) {
    if (path && path.dirname) { return path.dirname(p); }
    return String(p).replace(/[\/\\][^\/\\]*$/, "");
  }
  function existeDir(p) {
    if (fs && fs.existsSync) { try { return fs.existsSync(p); } catch (e) { return false; } }
    return false;
  }
  function caminhoDaExtensao() {
    if (!cep || !cep.getSystemPath) { return null; }
    var raw;
    try { raw = cep.getSystemPath("extension"); } catch (e) { return null; }
    if (!raw) { return null; }
    // pode vir como file:///C:/.../extension-vibe — normaliza pra caminho puro.
    // ATENÇÃO: repõe UMA barra depois do file: (senão o caminho POSIX do Mac
    // perde a raiz — "/var/..." virava "var/..." e o python da Narrativa nunca
    // era encontrado); no Windows a barra sobressalente de "/C:/" é removida
    // logo em seguida, mesmo padrão do viaDocumento() abaixo.
    var limpo = decodeURIComponent(String(raw)).replace(/^file:\/+/i, "/").replace(/\\/g, "/");
    return limpo.replace(/^\/([A-Za-z]:\/)/, "$1");
  }

  // ---------- 1) via extensão: sobe até achar brain\ ----------
  function viaExtensao() {
    var ext = caminhoDaExtensao();
    if (!ext) { return null; }
    var dir = ext;
    for (var i = 0; i < 8; i++) {
      if (existeDir(join(dir, "brain"))) { return dir; }
      var up = dirname(dir);
      if (!up || up === dir) { break; }
      dir = up;
    }
    // não achou brain\ (fs indisponível?): assume o pai da pasta da extensão
    return dirname(ext);
  }

  // ---------- 2) config.json ao lado do index4.html (lido 1x) ----------
  var _cfgJson = null, _cfgLido = false;
  function lerCfgJson() {
    if (_cfgLido) { return _cfgJson; }
    _cfgLido = true;
    if (!fs) { return null; }
    var ext = caminhoDaExtensao();
    if (!ext) { return null; }
    try {
      var cfg = join(ext, "config.json");
      if (fs.existsSync(cfg)) {
        var txt = fs.readFileSync(cfg, "utf8");
        if (txt && txt.charCodeAt(0) === 0xFEFF) { txt = txt.slice(1); }  // tira BOM (Set-Content -Encoding UTF8 do PowerShell)
        _cfgJson = JSON.parse(txt);
      }
    } catch (e) {}
    return _cfgJson;
  }
  function viaConfigJson() {
    var o = lerCfgJson();
    if (o && o.projectRoot) { return String(o.projectRoot).replace(/\\/g, "/"); }
    return null;
  }

  // ---------- 3) harness local: a raiz é o pai de extension-vibe/ ----------
  function viaDocumento() {
    var href = window.location && window.location.href;
    if (!href || !/^file:\/\//i.test(href)) { return null; }
    var raw;
    try { raw = decodeURIComponent(String(href)); } catch (e) { return null; }
    raw = raw.replace(/[?#].*$/, "").replace(/^file:\/+/i, "/").replace(/\\/g, "/");
    raw = raw.replace(/^\/([A-Za-z]:\/)/, "$1");
    var extensionDir = dirname(raw);
    if (!/(^|\/)extension-vibe$/i.test(extensionDir)) { return null; }
    return dirname(extensionDir);
  }

  // ---------- decide ----------
  var source = "fallback", PROJECT = FALLBACK;
  var cfg = viaConfigJson();
  var ext = cfg ? null : viaExtensao();
  var doc = (cfg || ext) ? null : viaDocumento();
  if (cfg) { PROJECT = cfg; source = "config.json"; }
  else if (ext) { PROJECT = ext; source = "extension"; }
  else if (doc) { PROJECT = doc; source = "document.location"; }
  PROJECT = PROJECT.replace(/\\/g, "/").replace(/\/+$/, "");

  var TMP = (os && os.tmpdir) ? join(os.tmpdir(), "decupar_work") : "/tmp/decupar_work";

  // ---------- SO: Windows fica INTOCADO (backup); Mac ganha ramo separado ----------
  // Detecta a plataforma; se o módulo os do Node não existir (dev no navegador),
  // deriva de navigator.platform. Windows = win32; Mac = darwin.
  var plat;
  try { plat = (os && os.platform) ? os.platform() : ""; } catch (e) { plat = ""; }
  if (!plat) {
    var np = (typeof navigator !== "undefined" && navigator.platform) ? navigator.platform : "";
    plat = /mac/i.test(np) ? "darwin" : (/win/i.test(np) ? "win32" : (/linux/i.test(np) ? "linux" : "win32"));
  }
  var IS_MAC = (plat === "darwin");

  function atalhoDesfazer() { return IS_MAC ? "Cmd+Z" : "Ctrl+Z"; }

  // Python — no Windows é EXATAMENTE como sempre foi (py -3.12 + venv Scripts);
  // no Mac aponta pra "outra dependência": venvs próprias com bin/python.
  //
  // Uma fonte de verdade para painel, motor e instalador. A ordem e os dois
  // layouts ficam no contrato empacotado junto do cérebro; este arquivo não
  // inventa mais um terceiro caminho. Se nenhum candidato existe ainda,
  // conserva o destino "local" para a tela dizer honestamente que falta.
  function caminhosPythonNarrativa() {
    if (!fs || !fs.readFileSync) { return []; }
    try {
      var arquivo = join(PROJECT, "brain", "narrativa", "runtime-paths.json");
      var contrato = JSON.parse(fs.readFileSync(arquivo, "utf8"));
      if (!contrato || contrato.schema !== "decupa.video/narrativa-runtime-paths/v1" ||
          !contrato.platforms) { return []; }
      var chave = IS_MAC ? "darwin" : (plat === "win32" ? "win32" : "linux");
      var itens = contrato.platforms[chave];
      if (!Array.isArray(itens)) { return []; }
      return itens.map(function (item) {
        var relativo = item && item.relative ? String(item.relative) : "";
        if (!relativo || /^(?:[A-Za-z]:[\\\/]|[\\\/])/.test(relativo)) { return null; }
        // "base" opcional: candidato FORA do projectRoot (dev-install: o painel
        // roda do worktree, a Narrativa instalada vive em %LOCALAPPDATA%\DECUPA.VIDEO).
        // Espelha brain/narrativa/runtime.py: os dois lados têm que concordar.
        var base = PROJECT;
        if (item && item.base) {
          base = baseForaDoProjeto(String(item.base), chave);
          if (!base) { return null; }
        }
        var absoluto = (path && path.resolve) ? path.resolve(base, relativo) : join(base, relativo);
        return { id: String(item.id || ""), caminho: String(absoluto).replace(/\\/g, "/") };
      }).filter(Boolean);
    } catch (e) { return []; }
  }
  // Pastas-base fora do projectRoot aceitas pelo contrato runtime-paths.json.
  // Só "localappdata" (Windows) e "home". Sem os.homedir (harness sem Node)
  // o candidato é descartado: nunca chuta caminho.
  //
  // wp7d/D3: %LOCALAPPDATA% é uma variável de ambiente, não uma fórmula --
  // quem redireciona a pasta (perfil móvel, disco separado, definida à mão)
  // faz homedir()/AppData/Local apontar pro lugar ERRADO. O brain já lia a
  // env (brain/narrativa/runtime.py); o painel derivava a fórmula, e os dois
  // lados procuravam a Narrativa em pastas diferentes. Mesma ordem agora:
  // a env manda, o homedir é só rede de segurança.
  function localAppDataDaEnv() {
    try {
      if (typeof process === "undefined" || !process || !process.env) { return ""; }
      return String(process.env.LOCALAPPDATA || "");
    } catch (e) { return ""; }
  }
  function baseForaDoProjeto(tipo, chave) {
    var t = String(tipo || "").toLowerCase();
    if (t === "localappdata" && chave === "win32") {
      var daEnv = localAppDataDaEnv();
      if (daEnv) { return daEnv; }
    }
    var home = "";
    try { home = (os && os.homedir) ? String(os.homedir() || "") : ""; } catch (e) { home = ""; }
    if (!home) { return ""; }
    if (t === "home") { return home; }
    if (t === "localappdata" && chave === "win32") { return join(home, "AppData", "Local"); }
    return "";
  }
  var NARRATIVA_PY_CANDIDATES = caminhosPythonNarrativa();
  var VENV_PY = "";
  // wp7d/D1: o card da Narrativa em Ajustes mostra "em <caminho> (<id>)". Sem
  // guardar QUAL candidato ganhou, o painel teria que adivinhar o id depois --
  // e com dois layouts possíveis (componente remoto e venv instalada) a
  // adivinhação é justamente o que confunde o editor.
  var VENV_PY_ID = "";
  for (var ni = 0; ni < NARRATIVA_PY_CANDIDATES.length; ni++) {
    if (existeDir(NARRATIVA_PY_CANDIDATES[ni].caminho)) {
      VENV_PY = NARRATIVA_PY_CANDIDATES[ni].caminho;
      VENV_PY_ID = NARRATIVA_PY_CANDIDATES[ni].id;
      break;
    }
  }
  if (!VENV_PY && NARRATIVA_PY_CANDIDATES.length) {
    VENV_PY = NARRATIVA_PY_CANDIDATES[NARRATIVA_PY_CANDIDATES.length - 1].caminho;
    VENV_PY_ID = NARRATIVA_PY_CANDIDATES[NARRATIVA_PY_CANDIDATES.length - 1].id;
  }
  var PY_MAIN      = IS_MAC ? (PROJECT + "/.venv/bin/python") : "py";
  var PY_MAIN_ARGS = IS_MAC ? [] : ["-3.12"];

  // Runtime Python PRIVADO (instalador novo): se o config.json trouxer um
  // pythonPath absoluto, ele MANDA — no Windows e no Mac. Larga o launcher
  // fragil `py -3.12`, que nao enxerga Python gerenciado por uv/Astral/Store
  // (a raiz do "instala e depois falha" no PC do amigo). Aponta direto pro
  // interpretador embarcado do DECUPA.VIDEO. Sem pythonPath, cai no padrao antigo.
  var _cjPy = lerCfgJson();
  if (_cjPy && _cjPy.pythonPath) {
    var _pp = String(_cjPy.pythonPath).replace(/\\/g, "/");
    if (!fs || !fs.existsSync || fs.existsSync(_pp)) {
      PY_MAIN = _pp;
      PY_MAIN_ARGS = [];
    }
  }

  // PATH extra pro Python achar o ffmpeg quando disparado de dentro do Premiere.
  // No macOS, apps de GUI NÃO herdam o PATH do terminal — recebem um mínimo do
  // sistema — então o ffmpeg do Homebrew (/opt/homebrew/bin no chip M,
  // /usr/local/bin no Intel) some. O instalador grava o diretório real em
  // config.json (extraPath); aqui garantimos os dois padrões como rede.
  // No Windows fica vazio (o PATH do usuário já é herdado — nada muda).
  var EXTRA_PATH = "";
  var _cj = lerCfgJson();
  var _sep = IS_MAC ? ":" : ";";
  var FFMPEG_DIR = "";
  var FFMPEG_STRICT = false;
  // ffmpeg PRIVADO: o instalador grava a pasta bin do ffmpeg embarcado. Entra no
  // INICIO do EXTRA_PATH pra vencer qualquer ffmpeg global ou extraPath legado.
  // Assim o painel e o brain compartilham a mesma prioridade nos dois SOs.
  if (_cj && _cj.ffmpegDir) {
    var _ff = String(_cj.ffmpegDir).replace(/\\/g, "/").replace(/\/+$/, "");
    FFMPEG_DIR = _ff;
    FFMPEG_STRICT = !!_ff;
    EXTRA_PATH = _ff;
  }
  if (_cj && _cj.extraPath) {
    var _extra = String(_cj.extraPath);
    EXTRA_PATH = EXTRA_PATH ? (EXTRA_PATH + _sep + _extra) : _extra;
  }
  if (IS_MAC) {
    var padrao = "/opt/homebrew/bin:/usr/local/bin";
    EXTRA_PATH = EXTRA_PATH ? (EXTRA_PATH + ":" + padrao) : padrao;
  }

  // FONTE LOCAL dos componentes remotos (correção Mac 2026-08-20, B2).
  // O baixador (installer/commercial.py, ação fetch-remote-assets) aceita
  // três fontes: pasta local, ZIP offline e URL. Quando o config.json traz
  // "componentesLocais", essa pasta é passada ao motor como
  // --offline-assets-dir e vence a rede — é o kit que o editor já tem no
  // disco (na bancada Mac, os 5,6 GB de modelos da Narrativa). Sem a chave,
  // nada muda: o motor segue direto para o ZIP/URL de sempre.
  var COMPONENTES_LOCAIS = "";
  var _cjLocais = lerCfgJson();
  if (_cjLocais && _cjLocais.componentesLocais) {
    COMPONENTES_LOCAIS = String(_cjLocais.componentesLocais).replace(/\\/g, "/");
  }

  VIBE.env = {
    isCEP: isCEP,
    cep: cep,
    fs: fs, path: path, os: os,
    join: join, dirname: dirname,
    platform: plat, isMac: IS_MAC,
    atalhoDesfazer: atalhoDesfazer,
    modo: isCEP ? "premiere" : "dev"
  };
  VIBE.config = {
    PROJECT: PROJECT,
    BRAIN: PROJECT + "/brain",
    JSX: PROJECT + "/jsx",
    VENV_PY: VENV_PY,
    VENV_PY_ID: VENV_PY_ID,     // id do candidato que venceu (o card mostra junto do caminho)
    NARRATIVA_PY_CANDIDATES: NARRATIVA_PY_CANDIDATES,
    PY_MAIN: PY_MAIN,           // exe do python principal (Win: "py")
    PY_MAIN_ARGS: PY_MAIN_ARGS, // args fixos antes do script (Win: ["-3.12"])
    EXTRA_PATH: EXTRA_PATH,     // prepend no PATH ao disparar Python (Mac: brew; Win: "")
    FFMPEG_DIR: FFMPEG_DIR,     // raiz explícita do par privado ffmpeg/ffprobe
    FFMPEG_STRICT: FFMPEG_STRICT, // produto empacotado não pode cair no ffmpeg global
    COMPONENTES_LOCAIS: COMPONENTES_LOCAIS, // pasta com o kit local dos componentes remotos ("" = só rede)
    TMP: TMP,
    source: source
  };
})();
