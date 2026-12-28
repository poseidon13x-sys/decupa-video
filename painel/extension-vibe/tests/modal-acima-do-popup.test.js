"use strict";
// 26/08/2026 - aceite vivo do dono: "Guardar a grade" abriu a pergunta "Essa grade
// comeca mais cedo" (modalbg, z-index 80) DEBAIXO do popup do Diretor IA
// (.dk-pop, z-index 81). O botao ficou desabilitado esperando uma resposta que
// ninguem via: "travou". Este pin garante que toda caixa modal fica acima de
// qualquer popup do dock e do veu dele.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const raiz = path.join(__dirname, "..");
const css = fs.readFileSync(path.join(raiz, "css", "v4.css"), "utf8");
const dock = fs.readFileSync(path.join(raiz, "js", "v4", "dock.js"), "utf8");

const RE = {
  modalbg: /\.modalbg\s*\{[^}]*?z-index:\s*(\d+)/,
  "dk-pop": /\.dk-pop\s*\{[^}]*?z-index:\s*(\d+)/,
  "dk-veu": /\.dk-veu\s*\{[^}]*?z-index:\s*(\d+)/
};

function zDe(fonte, classe) {
  const m = fonte.match(RE[classe]);
  assert.ok(m, "nao achei z-index de ." + classe);
  return Number(m[1]);
}

test("modal (.modalbg) fica acima do popup do dock (.dk-pop) e do veu (.dk-veu)", () => {
  const modal = zDe(css, "modalbg");
  const pop = zDe(dock, "dk-pop");
  const veu = zDe(dock, "dk-veu");
  assert.ok(modal > pop, "modalbg z=" + modal + " precisa ser > dk-pop z=" + pop);
  assert.ok(modal > veu, "modalbg z=" + modal + " precisa ser > dk-veu z=" + veu);
});
