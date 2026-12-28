"use strict";
// Correção C do bug de takes duplicados no acervo: registrarAcervosAdotados()
// (ponte.js ~1685) comparava caminhos com string EXATA, sensível a
// caixa/normalização — o mesmo padrão que _norm_caminho() (brain/acervos.py:273)
// já resolve do lado Python. Um arquivo já registrado que chega de novo em
// outra forma Unicode (NFC vs NFD) virava um SEGUNDO acervo no mapa em vez de
// ser reconhecido como o mesmo.
var test = require("node:test");
var assert = require("node:assert/strict");
var H = require("./_carregar-vibe");

function carregarPonte() {
  var fakeFs = {
    mkdirSync: function () {},
    readdirSync: function () { return []; },
    statSync: function () { throw new Error("nao existe"); },
    readFileSync: function () { throw new Error("nao existe"); },   // sem nome de exibição no manifesto: cai no fallback do slug
    existsSync: function () { return false; }
  };
  var h = H.carregarVibe(["ponte.js"], {
    VIBE: {
      env: {
        isCEP: false, cep: null, fs: fakeFs, path: null,
        os: { homedir: function () { return "C:/Users/teste"; }, tmpdir: function () { return "C:/tmp"; } },
        join: function () {
          var parts = Array.prototype.slice.call(arguments).filter(Boolean);
          return parts.join("/").replace(/\/{2,}/g, "/");
        },
        dirname: function (p) { return String(p).replace(/[\\/][^\\/]*$/, ""); },
        isMac: false, modo: "dev"
      },
      config: { PROJECT: "C:/proj", BRAIN: "C:/proj/brain", JSX: "C:/proj/jsx",
        VENV_PY: "C:/proj/venv", TMP: "C:/tmp/work", PY_MAIN: "py", PY_MAIN_ARGS: ["-3.12"] }
    }
  });
  return h.VIBE.ponte;
}

test("registrarAcervosAdotados: NFC vs NFD do MESMO manifesto não vira 2 entradas", function () {
  var ponte = carregarPonte();
  var nfc = "ACERVO_formatura-mônica_manifest.json".normalize("NFC");
  var nfd = "ACERVO_formatura-mônica_manifest.json".normalize("NFD");
  assert.notEqual(nfc, nfd, "o fixture precisa ter bytes diferentes pro teste valer algo");

  var mem = ponte._registrarAcervosAdotados({}, "F:/pasta", [nfc]);
  mem = ponte._registrarAcervosAdotados(mem, "F:/pasta", [nfd]);

  assert.equal(Object.keys(mem.acervos).length, 1,
    "o mesmo manifesto (NFC/NFD) virou " + Object.keys(mem.acervos).length + " entrada(s)");
});

test("registrarAcervosAdotados: manifestos DIFERENTES continuam registrados os dois", function () {
  var ponte = carregarPonte();
  var mem = ponte._registrarAcervosAdotados({}, "F:/pasta",
    ["ACERVO_evento-a_manifest.json", "ACERVO_evento-b_manifest.json"]);

  assert.equal(Object.keys(mem.acervos).length, 2);
});
