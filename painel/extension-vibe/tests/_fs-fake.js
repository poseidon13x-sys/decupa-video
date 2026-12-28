"use strict";
/* fs em memória para os testes do livro de falas: mapa caminho → conteúdo,
   com openSync("wx") (a trava), statSync (mtime que anda a cada escrita),
   copy/rename/unlink e um registro de eventos para os pinos de atomicidade. */
var path = require("node:path");

function criarFs(inicial) {
  var arquivos = {}, mtimes = {}, relogio = 1, eventos = [], k;
  for (k in (inicial || {})) {
    if (Object.prototype.hasOwnProperty.call(inicial, k)) {
      arquivos[norm(k)] = typeof inicial[k] === "string" ? inicial[k] : JSON.stringify(inicial[k]);
      mtimes[norm(k)] = relogio++;
    }
  }
  function norm(p) { return String(p).replace(/\\/g, "/"); }
  function erro(code, msg) { var e = new Error(msg || code); e.code = code; return e; }
  var fs = {
    falhar: "",            // "write" | "rename" | "" — simula falha no passo
    existsSync: function (p) { return Object.prototype.hasOwnProperty.call(arquivos, norm(p)); },
    readFileSync: function (p) {
      if (!fs.existsSync(p)) { throw erro("ENOENT", "sem " + p); }
      return arquivos[norm(p)];
    },
    writeFileSync: function (p, c) {
      eventos.push(["write", norm(p)]);
      if (fs.falhar === "write") { throw erro("EIO", "write"); }
      arquivos[norm(p)] = String(c); mtimes[norm(p)] = relogio++;
    },
    copyFileSync: function (a, b) {
      eventos.push(["copy", norm(a), norm(b)]);
      arquivos[norm(b)] = arquivos[norm(a)]; mtimes[norm(b)] = relogio++;
    },
    renameSync: function (a, b) {
      eventos.push(["rename", norm(a), norm(b)]);
      if (fs.falhar === "rename") { throw erro("EIO", "rename"); }
      arquivos[norm(b)] = arquivos[norm(a)]; mtimes[norm(b)] = relogio++;
      delete arquivos[norm(a)];
    },
    unlinkSync: function (p) {
      eventos.push(["unlink", norm(p)]);
      if (!fs.existsSync(p)) { throw erro("ENOENT"); }
      delete arquivos[norm(p)];
    },
    openSync: function (p, flag) {
      if (flag === "wx" && fs.existsSync(p)) { throw erro("EEXIST", "lock preso"); }
      arquivos[norm(p)] = ""; mtimes[norm(p)] = relogio++;
      eventos.push(["open", norm(p), flag]);
      return 7;
    },
    closeSync: function () {},
    mkdirSync: function () {},
    statSync: function (p) {
      if (!fs.existsSync(p)) { throw erro("ENOENT"); }
      return { mtimeMs: mtimes[norm(p)] || 0 };
    },
    // ajuda dos testes
    _arquivos: arquivos, _eventos: eventos,
    _json: function (p) { return JSON.parse(arquivos[norm(p)]); },
    _por: function (p, dado) { arquivos[norm(p)] = typeof dado === "string" ? dado : JSON.stringify(dado); mtimes[norm(p)] = relogio++; }
  };
  return fs;
}

function join() {
  var partes = [], i;
  for (i = 0; i < arguments.length; i++) { if (arguments[i]) { partes.push(String(arguments[i]).replace(/\\/g, "/").replace(/\/+$/, "")); } }
  return partes.join("/");
}
function dirname(p) { return String(p).replace(/\\/g, "/").replace(/\/[^\/]*$/, ""); }

module.exports = { criarFs: criarFs, join: join, dirname: dirname, path: path };
