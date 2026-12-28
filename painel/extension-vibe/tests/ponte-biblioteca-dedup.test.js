"use strict";
// Correção A do bug de takes duplicados no acervo: listarBiblioteca() varre a
// raiz da biblioteca (~/Documents/DECUPA.VIDEO Acervos) e listava CADA
// subpasta como um item — pastas duplicadas pré-`26c2cf0` (mesmo evento salvo
// em NFC numa vez e NFD noutra, brain/biblioteca.py:pasta_segura) apareciam
// como DOIS acervos na aba Takes, e cada um trazia os mesmos takes.
// Ver diagnóstico em extension-vibe/js/v4/ponte.js:listarBiblioteca() (~1755).
var test = require("node:test");
var assert = require("node:assert/strict");
var H = require("./_carregar-vibe");

var RAIZ = "F:/biblioteca";
var PASTA_A = RAIZ + "/Formatura Monica";
var PASTA_B = RAIZ + "/Formatura Monica (2)";
var MAN_A = PASTA_A + "/ACERVO_formatura_manifest.json";
var MAN_B = PASTA_B + "/ACERVO_formatura_manifest.json";

var NOME_NFC = "Formatura Mônica".normalize("NFC");
var NOME_NFD = "Formatura Mônica".normalize("NFD");

function fakeFsDuplicado() {
  var conteudoA = JSON.stringify({ acervo_nome: NOME_NFC, takes: [{ src: "P1" }], lixo: [] });
  var conteudoB = JSON.stringify({ acervo_nome: NOME_NFD, takes: [{ src: "P1" }], lixo: [] });
  // B é a mais recente: tem que sobreviver como canônica.
  var mtimes = {};
  mtimes[MAN_A] = new Date(2026, 0, 1).getTime();
  mtimes[MAN_B] = new Date(2026, 0, 2).getTime();
  return {
    readdirSync: function (dir) {
      var d = String(dir).replace(/\\/g, "/");
      if (d === RAIZ) { return ["Formatura Monica", "Formatura Monica (2)"]; }
      if (d === PASTA_A || d === PASTA_B) { return ["ACERVO_formatura_manifest.json"]; }
      return [];
    },
    statSync: function (p) {
      var s = String(p).replace(/\\/g, "/");
      if (s === PASTA_A || s === PASTA_B) {
        return { isDirectory: function () { return true; }, mtime: new Date(0) };
      }
      return { isDirectory: function () { return false; }, mtime: new Date(mtimes[s] || 0) };
    },
    readFileSync: function (p) {
      var s = String(p).replace(/\\/g, "/");
      if (s === MAN_A) { return conteudoA; }
      if (s === MAN_B) { return conteudoB; }
      throw new Error("arquivo nao existe no fake: " + s);
    },
    existsSync: function () { return true; },
    mkdirSync: function () {}
  };
}

function carregarPonte(fakeFs, avisos) {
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
    },
    console: { warn: function (m) { avisos.push(String(m)); }, info: function () {}, log: function () {}, error: function () {} }
  });
  h.VIBE.ponte.definirBibliotecaRaiz(RAIZ);
  return h.VIBE.ponte;
}

test("listarBiblioteca: pastas duplicadas (NFC vs NFD do mesmo acervo) viram UM item", function () {
  var avisos = [];
  var ponte = carregarPonte(fakeFsDuplicado(), avisos);

  var lista = ponte.listarBiblioteca();

  assert.equal(lista.length, 1, "a biblioteca listou " + lista.length + " item(ns) em vez de 1");
  assert.equal(lista[0].manifesto.replace(/\\/g, "/"), MAN_B, "ficou a pasta ERRADA (não a mais recente)");
});

test("listarBiblioteca: acervos genuinamente diferentes continuam os dois", function () {
  var avisos = [];
  var fakeFs = fakeFsDuplicado();
  // Sobrescreve o conteúdo de B pra um acervo DIFERENTE de verdade.
  var original = fakeFs.readFileSync;
  fakeFs.readFileSync = function (p) {
    var s = String(p).replace(/\\/g, "/");
    if (s === MAN_B) {
      return JSON.stringify({ acervo_nome: "Casamento Outro Evento", takes: [{ src: "Q9" }], lixo: [] });
    }
    return original(p);
  };
  var ponte = carregarPonte(fakeFs, avisos);

  var lista = ponte.listarBiblioteca();

  assert.equal(lista.length, 2, "acervos diferentes foram indevidamente fundidos");
});

// `src` é um código CURTO por cartão ("P1", "C0001") e SE REPETE entre eventos
// genuinamente diferentes (câmeras diferentes, cartões formatados de novo).
// A assinatura de conteúdo só pode fundir por `src` cru quando ele resolve pro
// MESMO arquivo de verdade (via `originais`) — nunca por coincidência de texto.
test("listarBiblioteca: mesmo src curto sem originais resolvíveis NUNCA funde acervos diferentes", function () {
  var avisos = [];
  var fakeFs = fakeFsDuplicado();
  var original = fakeFs.readFileSync;
  fakeFs.readFileSync = function (p) {
    var s = String(p).replace(/\\/g, "/");
    // Dois acervos com nomes DIFERENTES, mesma contagem/`src` genérico "a",
    // SEM `originais` — não há como saber se é o mesmo arquivo.
    if (s === MAN_A) { return JSON.stringify({ acervo_nome: "Evento Um", takes: [{ src: "a" }], lixo: [] }); }
    if (s === MAN_B) { return JSON.stringify({ acervo_nome: "Evento Dois", takes: [{ src: "a" }], lixo: [] }); }
    return original(p);
  };
  var ponte = carregarPonte(fakeFs, avisos);

  var lista = ponte.listarBiblioteca();

  assert.equal(lista.length, 2, "acervos com src curto coincidente foram fundidos por engano");
});

test("listarBiblioteca: nomes diferentes mas MESMA mídia original resolvida ainda assim viram um item", function () {
  var avisos = [];
  var fakeFs = fakeFsDuplicado();
  var original = fakeFs.readFileSync;
  fakeFs.readFileSync = function (p) {
    var s = String(p).replace(/\\/g, "/");
    if (s === MAN_A) {
      return JSON.stringify({ acervo_nome: "Nome Antigo", originais: { P1: "F:/ev/P1.MOV" },
        takes: [{ src: "P1" }], lixo: [] });
    }
    if (s === MAN_B) {
      return JSON.stringify({ acervo_nome: "Nome Novo", originais: { Q1: "F:/ev/P1.MOV" },
        takes: [{ src: "Q1" }], lixo: [] });
    }
    return original(p);
  };
  var ponte = carregarPonte(fakeFs, avisos);

  var lista = ponte.listarBiblioteca();

  assert.equal(lista.length, 1, "a mesma mídia original com nomes diferentes não foi reconhecida como duplicata");
});
