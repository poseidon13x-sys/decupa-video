"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var H = require("./_carregar-vibe");
var E = H.carregarVibe(["gen-estado.js"]).VIBE.gen.estado;
var temporarios = [];

function foraDoVm(valor) {
  return JSON.parse(JSON.stringify(valor));
}

function dirTemp() {
  var dir = fs.mkdtempSync(path.join(H.RAIZ, ".tmp-gen-jobs-"));
  temporarios.push(dir);
  return dir;
}

test.after(function () {
  temporarios.forEach(function (dir) {
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

function criarStoreFs(dir) { return E.criarStore(dir, fs); }

test("upsert grava e outro store rele", function () {
  var dir = dirTemp();
  var a = criarStoreFs(dir);
  a.upsert({ id: "dg-1", status: "pending", createdAt: 10, modelo: "x" });
  var b = criarStoreFs(dir);
  assert.equal(b.listar().length, 1);
  assert.equal(b.listar()[0].modelo, "x");
});

test("pendentes filtra pending e in_progress", function () {
  var s = criarStoreFs(dirTemp());
  s.upsert({ id: "a", status: "pending", createdAt: 1 });
  s.upsert({ id: "b", status: "in_progress", createdAt: 2 });
  s.upsert({ id: "c", status: "completed", createdAt: 3 });
  s.upsert({ id: "d", status: "failed", createdAt: 4 });
  assert.deepEqual(foraDoVm(s.pendentes().map(function (j) { return j.id; }).sort()), ["a", "b"]);
});

test("marcar mescla extras e muda status", function () {
  var s = criarStoreFs(dirTemp());
  s.upsert({ id: "a", status: "pending", createdAt: 1 });
  s.marcar("a", "completed", { custo: 0.25, mp4: "x.mp4" });
  var j = s.listar()[0];
  assert.equal(j.status, "completed");
  assert.equal(j.custo, 0.25);
  assert.equal(j.mp4, "x.mp4");
});

test("listar ordena por createdAt desc", function () {
  var s = criarStoreFs(dirTemp());
  s.upsert({ id: "velho", status: "completed", createdAt: 1 });
  s.upsert({ id: "novo", status: "completed", createdAt: 9 });
  assert.equal(s.listar()[0].id, "novo");
});

test("arquivo corrompido => comeca vazio sem lancar", function () {
  var dir = dirTemp();
  fs.writeFileSync(path.join(dir, "jobs.json"), "{lixo!!!");
  var s = criarStoreFs(dir);
  assert.deepEqual(foraDoVm(s.listar()), []);
});

test("novoId gera ids unicos com prefixo dg-", function () {
  var s = criarStoreFs(dirTemp());
  var a = s.novoId();
  var b = s.novoId();
  assert.ok(a.startsWith("dg-") && b.startsWith("dg-") && a !== b);
});

test("caminhos do GEN ficam nas pastas contratadas", function () {
  var c = E.caminhos("C:/trabalho/proj-1", "C:/Temp/decupar_work");
  assert.equal(c.raiz, "C:/trabalho/proj-1/gen");
  assert.equal(c.jobs, "C:/trabalho/proj-1/gen/jobs.json");
  assert.equal(c.geracoes, "C:/trabalho/proj-1/gen/geracoes");
  assert.equal(c.frames, "C:/trabalho/proj-1/gen/frames");
  assert.equal(c.cacheModelos, "C:/Temp/decupar_work/gen-cache-modelos.json");
});

test("cache de modelos vale por uma hora", function () {
  assert.equal(E.cacheValido({ quando: 1000 }, 1000 + 3600000 - 1), true);
  assert.equal(E.cacheValido({ quando: 1000 }, 1000 + 3600000), false);
  assert.equal(E.cacheValido(null, 1000), false);
});

test("job em erro nunca volta para a fila de polling", function () {
  var s = E.criarStore(dirTemp(), fs);
  s.upsert({ id: "falhou", status: "erro", createdAt: 1 });
  s.upsert({ id: "segue", status: "pending", createdAt: 2 });
  assert.deepEqual(foraDoVm(s.pendentes().map(function (j) { return j.id; })), ["segue"]);
});
