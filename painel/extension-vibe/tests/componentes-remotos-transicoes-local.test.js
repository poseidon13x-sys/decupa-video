"use strict";
// Bateria rápida R5-R8, item 3 da fila de correções (R7-02, 17/08):
// "Ajustes > Componentes remotos > Transições" mostrava "não instalada"
// mesmo com J:\DECUPA AI RELEASE\transicoes (== projectRoot do config.json)
// completo no disco (catalogo_transicoes.json + lib/overlays/*.mp4 reais).
// Causa: componentes-remotos-estado.js só confia em
// remote-assets-progress.json, um ledger que o motor TRANSACIONAL do
// instalador comercial escreve (installer/commercial.py) numa pasta IRMÃ de
// projectRoot — contrato que só existe em produto INSTALADO (product_root/
// current). Num checkout de desenvolvimento (cfg.PROJECT já é o
// projectRoot), esse ledger nunca existe: status cai sempre em "ausente",
// mesmo com a biblioteca de verdade, válida, no lugar certo.
// Fix: quando o ledger não confirma, cai pro MESMO validador que portas.js
// usa pra carregar o catálogo de verdade (VIBE.portas.catalogoTransicoesLocal,
// que é jsx/../portas.js:lerCatalogo) — um contrato só do que é "válido".
var test = require("node:test");
var assert = require("node:assert/strict");
var H = require("./_carregar-vibe");

function carregar(extras) {
  var amb = H.carregarVibe(["componentes-remotos-estado.js"], Object.assign({
    document: { createElement: function () { return { setAttribute: function () {}, appendChild: function () {} }; },
      getElementById: function () { return null; }, head: { appendChild: function () {} } }
  }, extras || {}));
  return amb.VIBE;
}

test("sem ledger E sem VIBE.portas: Transições continua 'ausente' (não afirma instalada à toa)", function () {
  var VIBE = carregar({
    VIBE: { env: { isCEP: true, fs: { existsSync: function () { return false; } }, dirname: function (p) { return p; }, join: function (a, b) { return a + "/" + b; } },
      config: { PROJECT: "J:/DECUPA AI RELEASE" } }
  });
  var est = VIBE.componentesRemotos.estado(VIBE.componentesRemotos.ID_TRANSICOES);
  assert.equal(est.instalada, false);
  assert.equal(est.status, "ausente");
});

test("sem ledger, MAS catalogoTransicoesLocal().ok=true (biblioteca real no disco): Transições vira instalada", function () {
  var chamadas = [];
  var VIBE = carregar({
    VIBE: {
      env: { isCEP: true, fs: { existsSync: function () { return false; } }, dirname: function (p) { return p; }, join: function (a, b) { return a + "/" + b; } },
      config: { PROJECT: "J:/DECUPA AI RELEASE" },
      portas: { catalogoTransicoesLocal: function () { chamadas.push(1); return { ok: true, caminho: "J:/DECUPA AI RELEASE/transicoes/catalogo_transicoes.json" }; } }
    }
  });
  var est = VIBE.componentesRemotos.estado(VIBE.componentesRemotos.ID_TRANSICOES);
  assert.equal(est.instalada, true, "com o catálogo local válido, o painel tem que mostrar instalada");
  assert.equal(est.status, "already_placed");
  assert.ok(chamadas.length >= 1, "o fallback local precisa ter sido consultado");
  assert.equal(VIBE.componentesRemotos.instalado(VIBE.componentesRemotos.ID_TRANSICOES), true);
  assert.equal(VIBE.componentesRemotos.exigirTransicoes(), true,
    "o gate que bloqueia 'aplicar transição' também precisa liberar");
});

test("sem ledger e catalogoTransicoesLocal().ok=false (pasta existe mas inválida/incompleta): continua 'ausente'", function () {
  var VIBE = carregar({
    VIBE: {
      env: { isCEP: true, fs: { existsSync: function () { return false; } }, dirname: function (p) { return p; }, join: function (a, b) { return a + "/" + b; } },
      config: { PROJECT: "J:/DECUPA AI RELEASE" },
      portas: { catalogoTransicoesLocal: function () { return { ok: false, caminho: "x", erro: "faltou sfx" }; } }
    }
  });
  var est = VIBE.componentesRemotos.estado(VIBE.componentesRemotos.ID_TRANSICOES);
  assert.equal(est.instalada, false);
});

test("ledger stale 'placed' sem catálogo real não declara Transições instalada", function () {
  var chamadas = [];
  var VIBE = carregar({
    VIBE: {
      env: {
        isCEP: true,
        fs: {
          existsSync: function () { return true; },
          readFileSync: function () { return JSON.stringify({ assets: { "proprietary-transitions": { status: "placed" } } }); }
        },
        dirname: function (p) { return p; }, join: function (a, b) { return a + "/" + b; }
      },
      config: { PROJECT: "J:/DECUPA AI RELEASE" },
      portas: { catalogoTransicoesLocal: function () { chamadas.push(1); return { ok: false, erro: "faltou mídia" }; } }
    }
  });
  var est = VIBE.componentesRemotos.estado(VIBE.componentesRemotos.ID_TRANSICOES);
  assert.equal(est.instalada, false, "o ledger não substitui os arquivos reais");
  assert.equal(est.status, "ausente");
  assert.equal(chamadas.length, 1, "placed também precisa conferir o catálogo real");
});

test("ledger 'placed' com catálogo real válido continua instalada", function () {
  var chamadas = [];
  var VIBE = carregar({
    VIBE: {
      env: {
        isCEP: true,
        fs: {
          existsSync: function () { return true; },
          readFileSync: function () { return JSON.stringify({ assets: { "proprietary-transitions": { status: "placed" } } }); }
        },
        dirname: function (p) { return p; }, join: function (a, b) { return a + "/" + b; }
      },
      config: { PROJECT: "J:/DECUPA AI RELEASE" },
      portas: { catalogoTransicoesLocal: function () { chamadas.push(1); return { ok: true }; } }
    }
  });
  var est = VIBE.componentesRemotos.estado(VIBE.componentesRemotos.ID_TRANSICOES);
  assert.equal(est.instalada, true);
  assert.equal(est.status, "already_placed");
  assert.equal(chamadas.length, 1);
});

test("o catálogo de transições NUNCA vaza pra Narrativa (cada uma tem a sua verdade)", function () {
  var VIBE = carregar({
    VIBE: {
      env: { isCEP: true, fs: { existsSync: function () { return false; } }, dirname: function (p) { return p; }, join: function (a, b) { return a + "/" + b; } },
      config: { PROJECT: "J:/DECUPA AI RELEASE" },
      portas: { catalogoTransicoesLocal: function () { return { ok: true }; } }
    }
  });
  var est = VIBE.componentesRemotos.estado(VIBE.componentesRemotos.ID_NARRATIVA);
  assert.equal(est.instalada, false, "biblioteca de transições no disco não diz nada sobre a Narrativa");
});

// ---------------------------------------------------------------------------
// Correção Mac 2026-08-20 (B3 em docs/mac/BUGS-MAC.md): a Narrativa sofria do
// mesmo mal das Transições — sem ledger, "não instalada" para sempre — só que
// SEM fallback nenhum, e aí a decupagem de fala ficava barrada mesmo com o
// ambiente da fala pronto no disco. A verdade dela é config.js::VENV_PY, o
// MESMO interpretador que o painel dispararia pra rodar a transcrição (cobre
// os dois layouts: componente remoto e .venv-narrativa do instalador leve).

test("sem ledger, MAS o interpretador da fala existe no disco: Narrativa vira instalada", function () {
  var VENV = "J:/DECUPA AI RELEASE/.venv-narrativa/Scripts/python.exe";
  var VIBE = carregar({
    VIBE: {
      env: { isCEP: true, fs: { existsSync: function (p) { return p === VENV; } },
        dirname: function (p) { return p; }, join: function (a, b) { return a + "/" + b; } },
      config: { PROJECT: "J:/DECUPA AI RELEASE", VENV_PY: VENV }
    }
  });
  var est = VIBE.componentesRemotos.estado(VIBE.componentesRemotos.ID_NARRATIVA);
  assert.equal(est.instalada, true, "com o ambiente da fala no disco, o painel não pode dizer 'não instalada'");
  assert.equal(est.status, "already_placed");
  assert.equal(VIBE.componentesRemotos.exigirNarrativa(), true,
    "o gate que bloqueia a decupagem de fala também precisa liberar");
});

test("sem ledger e sem interpretador da fala: Narrativa continua 'ausente' (bloqueia de verdade)", function () {
  var VIBE = carregar({
    VIBE: {
      env: { isCEP: true, fs: { existsSync: function () { return false; } },
        dirname: function (p) { return p; }, join: function (a, b) { return a + "/" + b; } },
      config: { PROJECT: "J:/DECUPA AI RELEASE", VENV_PY: "J:/DECUPA AI RELEASE/.venv-narrativa/Scripts/python.exe" }
    }
  });
  var est = VIBE.componentesRemotos.estado(VIBE.componentesRemotos.ID_NARRATIVA);
  assert.equal(est.instalada, false);
  assert.equal(est.status, "ausente");
});

test("ledger placed sem interpretador no disco NUNCA declara Narrativa instalada", function () {
  var LEDGER = "J:/DECUPA AI RELEASE/remote-assets-progress.json";
  var VENV = "J:/DECUPA AI RELEASE/.venv-narrativa/Scripts/python.exe";
  var VIBE = carregar({
    VIBE: {
      env: {
        isCEP: true,
        fs: {
          existsSync: function (p) { return String(p) === LEDGER; },
          readFileSync: function () {
            return JSON.stringify({ assets: { "narrativa-runtime": { status: "placed" } } });
          }
        },
        dirname: function (p) { return String(p).replace(/\/[^\/]*$/, ""); },
        join: function (a, b) { return a + "/" + b; }
      },
      config: { PROJECT: "J:/DECUPA AI RELEASE/current", VENV_PY: VENV }
    }
  });
  var est = VIBE.componentesRemotos.estado(VIBE.componentesRemotos.ID_NARRATIVA);
  assert.equal(est.instalada, false, "o registro nao substitui o interpretador real");
  assert.equal(est.status, "ausente");
  assert.equal(est.cta, "Como instalar");
});
