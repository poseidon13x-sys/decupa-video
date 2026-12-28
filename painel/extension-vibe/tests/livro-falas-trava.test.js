"use strict";
/* FALAS — escrita do livro sob trava (spec 2026-08-26 D10 / §4.10): .lock com
   "wx", teto de 10 s, reler-dentro-da-trava, tmp → .bak → rename, debounce de
   150 ms agrupando cliques, decidirLote = uma transação, assinar(fn). */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var raiz = require("./_carregar-vibe.js");
var fake = require("./_fs-fake.js");
var FIX = path.join(raiz.RAIZ, "brain", "tests", "fixtures", "falas");
var PASTA = "C:/proj/_decupar/p1";
var LIVRO = PASTA + "/falas/livro.json";
var MAN = PASTA + "/lotes/L1/DECUPADO_FALA_manifest.json";

function ambiente(opts) {
  opts = opts || {};
  var arquivos = {};
  arquivos[MAN] = fs.readFileSync(path.join(FIX, "manifesto_lote.json"), "utf8");
  var fsf = fake.criarFs(arquivos);
  var timers = [], extras = {
    VIBE: { env: { fs: fsf, join: fake.join, dirname: fake.dirname },
      ponte: { pastaTrabalho: function () { return PASTA; }, lerMemoria: function () { return {}; } } },
    setTimeout: function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; },
    clearTimeout: function (id) { if (timers[id - 1]) { timers[id - 1].cancelado = true; } }
  };
  if (opts.Date) { extras.Date = opts.Date; }
  var amb = raiz.carregarVibe(["fala.js", "livro-falas.js"], extras);
  amb.fs = fsf; amb.L = amb.VIBE.livroFalas; amb.timers = timers;
  amb.dispararTimers = function () {
    var pendentes = timers.filter(function (t) { return !t.cancelado && !t.rodou; });
    pendentes.forEach(function (t) { t.rodou = true; t.fn(); });
    return pendentes.length;
  };
  return amb;
}

test("_comTrava cria o .lock com wx, roda fn e solta", function () {
  var amb = ambiente(), dentro = null;
  var r = amb.L._comTrava(function () { dentro = amb.fs.existsSync(LIVRO + ".lock"); return 42; });
  assert.equal(r, 42);
  assert.equal(dentro, true, "o lock existe enquanto fn roda");
  assert.equal(amb.fs.existsSync(LIVRO + ".lock"), false, "e some depois");
  var abriu = amb.fs._eventos.filter(function (e) { return e[0] === "open"; })[0];
  assert.deepEqual(abriu, ["open", LIVRO + ".lock", "wx"]);
});

test("lock preso: relógio fake passa do teto (300 ms) → segue sem trava e avisa", function () {
  var agora = 1000000, DateFake = function () { return new Date(agora); };
  DateFake.now = function () { agora += 500; return agora; };
  var amb = ambiente({ Date: DateFake });
  amb.fs._por(LIVRO + ".lock", "");
  var rodou = false, avisos = [];
  amb.L.assinar(function (m) { avisos.push(m); });
  amb.L._comTrava(function () { rodou = true; });
  assert.equal(rodou, true);
  assert.equal(amb.fs.existsSync(LIVRO + ".lock"), true, "lock alheio não é apagado");
  assert.equal(amb.L.TRAVA_TETO_MS, 300, "no thread do CEP a espera é ocupada: teto curto");
  assert.ok(agora - 1000000 >= amb.L.TRAVA_TETO_MS, "esperou até o teto");
  assert.ok(agora - 1000000 < 5000, "e não muito além dele");
  assert.deepEqual(avisos.slice(0), ["trava-presa"], "desistência honesta: avisa quem assina");
  assert.equal(amb.L._travaPresa(), 1);
});

test("decidir relê dentro da trava: a mudança externa entre ler e gravar sobrevive", function () {
  var amb = ambiente();
  amb.L.publicar({ tipo: "lote", manifesto: MAN, lote: "L1" });
  var t = amb.L.trechos()[0];
  // outro processo grava uma decisão em outro trecho ANTES do flush
  var externo = amb.fs._json(LIVRO);
  externo.decisoes.trechos["x.y.0"] = { escolhido: true };
  amb.fs._por(LIVRO, externo);
  amb.L.decidir(t.id, { escolhido: true }, { "in": t["in"], out: t.out, texto: t.texto });
  assert.equal(amb.dispararTimers(), 1, "o debounce agendou um flush");
  var livro = amb.fs._json(LIVRO);
  assert.equal(livro.decisoes.trechos["x.y.0"].escolhido, true, "a mudança externa sobreviveu");
  assert.equal(livro.decisoes.trechos[t.id].escolhido, true);
  assert.deepEqual(livro.decisoes.trechos[t.id].ref, { "in": t["in"], out: t.out, texto: t.texto });
});

test("gravação atômica: tmp → .bak → rename; falha limpa o tmp", function () {
  var amb = ambiente();
  amb.L.publicar({ tipo: "lote", manifesto: MAN, lote: "L1" });
  amb.fs._eventos.length = 0;
  amb.L.publicar({ tipo: "lote", manifesto: MAN, lote: "L2" });
  var tipos = amb.fs._eventos.filter(function (e) { return e[0] !== "open" && e[0] !== "unlink"; }).map(function (e) { return e[0]; });
  assert.deepEqual(tipos, ["write", "copy", "rename"]);
  assert.ok(amb.fs.existsSync(LIVRO + ".bak"));
  assert.ok(!Object.keys(amb.fs._arquivos).some(function (k) { return k.indexOf(".tmp.") >= 0; }), "sem tmp sobrando");
  amb.fs.falhar = "rename";
  var v = amb.fs._json(LIVRO).versao;
  amb.L.publicar({ tipo: "lote", manifesto: MAN, lote: "L3" });
  amb.fs.falhar = "";
  assert.equal(amb.fs._json(LIVRO).versao, v, "falha não corrompe o arquivo");
  assert.ok(!Object.keys(amb.fs._arquivos).some(function (k) { return k.indexOf(".tmp.") >= 0; }), "tmp limpo após a falha");
});

test("debounce de 150 ms agrupa dois decidir no mesmo trecho num patch só", function () {
  var amb = ambiente();
  amb.L.publicar({ tipo: "lote", manifesto: MAN, lote: "L1" });
  var t = amb.L.trechos()[0], v = amb.fs._json(LIVRO).versao;
  amb.L.decidir(t.id, { palavrasFora: [{ i: 5, word: "éé", start: 1 }] });
  amb.L.decidir(t.id, { escolhido: true });
  assert.equal(amb.fs._json(LIVRO).versao, v, "nada gravado ainda");
  // a projeção em RAM já mostra o pendente
  var vivo = amb.L.trechos()[0];
  assert.equal(vivo.escolhido, true);
  assert.equal(vivo.palavras[5].fora, true);
  assert.equal(amb.timers.filter(function (x) { return !x.cancelado; }).length, 1);
  assert.equal(amb.timers[amb.timers.length - 1].ms, amb.L.DEBOUNCE_MS);
  amb.dispararTimers();
  var d = amb.fs._json(LIVRO).decisoes.trechos[t.id];
  assert.equal(d.escolhido, true); assert.equal(d.palavrasFora.length, 1);
  assert.equal(amb.fs._json(LIVRO).versao, v + 1, "uma gravação só");
});

test("decidirLote é uma transação e descarrega os pendentes antes", function () {
  var amb = ambiente();
  amb.L.publicar({ tipo: "lote", manifesto: MAN, lote: "L1" });
  var lista = amb.L.trechos(), v = amb.fs._json(LIVRO).versao;
  amb.L.decidir(lista[0].id, { favorito: true });
  amb.L.decidirLote([{ id: lista[1].id, patch: { escolhido: true, ordem: 0 } }, { id: lista[2].id, patch: { escolhido: true, ordem: 1 } }]);
  var livro = amb.fs._json(LIVRO);
  assert.equal(livro.versao, v + 2, "flush dos pendentes + o lote = 2 gravações");
  assert.equal(livro.decisoes.trechos[lista[0].id].favorito, true);
  assert.equal(livro.decisoes.trechos[lista[1].id].ordem, 0);
  assert.equal(livro.decisoes.trechos[lista[2].id].ordem, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(amb.L._pendentes())), {});
});

test("assinar(fn) é avisado a cada gravação (e a cada pendente) e solta com o retorno", function () {
  var amb = ambiente(), motivos = [];
  var soltar = amb.L.assinar(function (m) { motivos.push(m); });
  amb.L.publicar({ tipo: "lote", manifesto: MAN, lote: "L1" });
  var t = amb.L.trechos()[0];
  amb.L.decidir(t.id, { escolhido: true });
  amb.dispararTimers();
  assert.deepEqual(motivos.slice(0), ["gravou", "pendente", "gravou"]);
  soltar();
  amb.L.renomearPessoa(t.pessoaId, "Noiva");
  assert.equal(motivos.length, 3, "assinatura solta não é mais avisada");
  amb.L.assinar(function () { throw new Error("quebrado"); });
  assert.doesNotThrow(function () { amb.L.esquecerOrfa(0); amb.L.reordenar([t.id]); }, "ouvinte quebrado não derruba");
});

test("o livro NÃO passa por ponte.salvarMemoria", function () {
  var src = fs.readFileSync(path.join(raiz.V4, "livro-falas.js"), "utf8");
  assert.ok(!/\.salvarMemoria\s*\(/.test(src), "nenhuma chamada a ponte.salvarMemoria");
});
