"use strict";
// Bateria rápida R5-R8, item 2 da fila de correções (R6-02, 17/08):
// rebranding VIBE -> DECUPA.VIDEO trocou o nome da pasta PADRÃO da
// biblioteca de "Documents/VIBE Acervos" pra "Documents/DECUPA.VIDEO
// Acervos" (ponte.js:bibliotecaRaizPadrao) — mas quem instalou ANTES do
// rebranding tem a biblioteca DE VERDADE (acervos reais dentro) na pasta
// antiga; o nome novo nunca existiu na máquina dele. Reproduzido ao vivo:
// "Trazer acervo…" (Takes) dava "Não consegui abrir a sua biblioteca
// (C:\Users\editor\Documents\DECUPA.VIDEO Acervos) — se ela mora num HD
// externo, confira se está ligado.", mesmo com "Documents\VIBE Acervos"
// presente e com o acervo "Apadrinhamento medicina" carregado no projeto.
// Fix: compatibilidade, não migração física — bibliotecaRaiz() só usa a
// pasta antiga como FALLBACK DE LEITURA quando a nova não existe (nunca
// escreve nela, nunca move/renomeia nada no disco do usuário).
var test = require("node:test");
var assert = require("node:assert/strict");
var H = require("./_carregar-vibe");

var HOME = "C:/Users/teste";
var RAIZ_NOVA = HOME + "/Documents/DECUPA.VIDEO Acervos";
var RAIZ_LEGADA = HOME + "/Documents/VIBE Acervos";
var PASTA_ACERVO = RAIZ_LEGADA + "/Apadrinhamento medicina";
var MANIFESTO = PASTA_ACERVO + "/ACERVO_apadrinhamento_manifest.json";

function fakeFs(pastasExistentes) {
  function ehPasta(p) { return pastasExistentes.indexOf(p) !== -1; }
  return {
    existsSync: function (p) {
      var s = String(p).replace(/\\/g, "/");
      return ehPasta(s) || s === MANIFESTO;
    },
    statSync: function (p) {
      var s = String(p).replace(/\\/g, "/");
      return { isDirectory: function () { return ehPasta(s); }, mtime: new Date(0) };
    },
    readdirSync: function (dir) {
      var d = String(dir).replace(/\\/g, "/");
      if (d === RAIZ_LEGADA || d === RAIZ_NOVA) { return ehPasta(PASTA_ACERVO) && d === RAIZ_LEGADA ? ["Apadrinhamento medicina"] : []; }
      if (d === PASTA_ACERVO) { return ["ACERVO_apadrinhamento_manifest.json"]; }
      return [];
    },
    readFileSync: function (p) {
      var s = String(p).replace(/\\/g, "/");
      if (s === MANIFESTO) {
        return JSON.stringify({ acervo_nome: "Apadrinhamento medicina", takes: [{ src: "P1" }], lixo: [] });
      }
      throw new Error("arquivo não existe no fake: " + s);
    },
    mkdirSync: function () {}
  };
}

function carregarPonte(pastasExistentes) {
  var h = H.carregarVibe(["ponte.js"], {
    VIBE: {
      env: {
        isCEP: true, cep: null, fs: fakeFs(pastasExistentes), path: null,
        os: { homedir: function () { return HOME; }, tmpdir: function () { return "C:/tmp"; } },
        join: function () {
          var parts = Array.prototype.slice.call(arguments).filter(Boolean);
          return parts.join("/").replace(/\/{2,}/g, "/");
        },
        dirname: function (p) { return String(p).replace(/[\\/][^\\/]*$/, ""); },
        isMac: false, modo: "producao"
      },
      config: { PROJECT: "C:/proj", BRAIN: "C:/proj/brain", JSX: "C:/proj/jsx",
        VENV_PY: "C:/proj/venv", TMP: "C:/tmp/work", PY_MAIN: "py", PY_MAIN_ARGS: ["-3.12"] }
    },
    console: { warn: function () {}, info: function () {}, log: function () {}, error: function () {} }
  });
  return h.VIBE.ponte;
}

test("bibliotecaRaiz: pasta nova não existe, pasta antiga (VIBE Acervos) existe — usa a antiga", function () {
  var ponte = carregarPonte([RAIZ_LEGADA, PASTA_ACERVO]);
  assert.equal(ponte.bibliotecaRaiz().replace(/\\/g, "/"), RAIZ_LEGADA);
});

test("bibliotecaRaiz: pasta nova existe — usa a nova, mesmo com a antiga também presente (nunca escreve na antiga)", function () {
  var ponte = carregarPonte([RAIZ_NOVA, RAIZ_LEGADA, PASTA_ACERVO]);
  assert.equal(ponte.bibliotecaRaiz().replace(/\\/g, "/"), RAIZ_NOVA);
});

test("bibliotecaRaiz: NENHUMA das duas existe (1ª instalação) — continua devolvendo a nova (padrão)", function () {
  var ponte = carregarPonte([]);
  assert.equal(ponte.bibliotecaRaiz().replace(/\\/g, "/"), RAIZ_NOVA);
});

test("bibliotecaEstado: acessível + legado=true quando só a pasta antiga existe — 'Trazer acervo' lista de verdade", function () {
  var ponte = carregarPonte([RAIZ_LEGADA, PASTA_ACERVO]);
  var est = ponte.bibliotecaEstado();
  assert.equal(est.acessivel, true, "biblioteca antiga tem que contar como acessível");
  assert.equal(est.legado, true);
  assert.equal(est.acervos.length, 1, "o acervo real da pasta antiga tem que aparecer na lista");
  assert.equal(est.acervos[0].nome, "Apadrinhamento medicina");
});

test("bibliotecaEstado: legado=false quando a pasta nova existe (comportamento normal, sem aviso)", function () {
  var ponte = carregarPonte([RAIZ_NOVA]);
  var est = ponte.bibliotecaEstado();
  assert.equal(est.acessivel, true);
  assert.equal(est.legado, false);
});
