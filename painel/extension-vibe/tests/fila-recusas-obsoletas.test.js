"use strict";
// fila.js — WP6: uma recusa antiga não é notícia para sempre. Gravação de
// 25/08: «O plano trouxe 48 cortes…» (Diretor recusado) ficou fixo no rodapé
// por dias, atravessando outras filas inteiras. Agora a tentativa nova do
// MESMO tipo substitui a falha anterior, e falha com mais de 48 h vence.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");
var raiz = require("./_carregar-vibe.js");

function ambiente(memoria) {
  var amb = raiz.carregarVibe([], {});
  var mem = memoria || {};
  amb.mem = mem;
  amb.VIBE.ponte = {
    lerMemoria: function () { return mem; },
    salvarMemoria: function (patch) { if (patch && patch.fila) { mem.fila = JSON.parse(JSON.stringify(patch.fila)); } return mem; },
    ocupado: function () { return false; }
  };
  // fila.js lê VIBE.ponte no carregamento — por isso entra depois da ponte
  var arquivo = path.join(raiz.V4, "fila.js");
  vm.runInContext(fs.readFileSync(arquivo, "utf8"), amb.contexto, { filename: arquivo });
  return amb;
}
function ids(lista) { return lista.map(function (t) { return t.id + ":" + t.estado; }); }

test("a tentativa nova do Diretor substitui a recusa anterior do mesmo tipo (outros tipos ficam)", function () {
  var amb = ambiente();
  var fila = amb.VIBE.fila;
  fila.registrar({ id: "dir-1", tipo: "diretor", origem: "voce", rotulo: "Diretor — Sequência 01" });
  fila.falhar("dir-1", "O plano trouxe 48 cortes, mas seus 21 markers abrem 20 espaços.");
  fila.registrar({ id: "prod-1", tipo: "producao", origem: "voce", rotulo: "FILA — 2" });
  fila.falhar("prod-1", "resumo falhou");
  assert.deepEqual(ids(fila.listar()), ["dir-1:falha", "prod-1:falha"]);

  fila.registrar({ id: "dir-2", tipo: "diretor", origem: "voce", rotulo: "Diretor — Sequência 01" });
  var depois = ids(fila.listar());
  assert.ok(depois.indexOf("dir-1:falha") < 0, "a recusa antiga do Diretor saiu: " + JSON.stringify(depois));
  assert.ok(depois.indexOf("prod-1:falha") >= 0, "a falha de OUTRO tipo continua");
  assert.ok(depois.some(function (x) { return x.indexOf("dir-2:") === 0; }));
});

test("falha com mais de 48 h vence na reidratação; a de 1 h continua", function () {
  var agora = Date.now();
  function falha(id, ha) {
    return { id: id, tipo: "diretor", origem: "voce", rotulo: id, estado: "falha",
      progresso: { feito: 0, total: 0 }, itens: [], criadoEm: agora - ha, atualizadoEm: agora - ha,
      iniciadoEm: 0, erro: "recusado" };
  }
  var amb = ambiente({ fila: { versao: 1, pausada: false,
    trabalhos: [falha("velha", 3 * 24 * 60 * 60 * 1000), falha("recente", 60 * 60 * 1000)] } });
  amb.VIBE.fila.reidratar(false, true, false);
  var lista = ids(amb.VIBE.fila.listar());
  assert.ok(lista.indexOf("velha:falha") < 0, "3 dias: venceu — " + JSON.stringify(lista));
  assert.ok(lista.indexOf("recente:falha") >= 0, "1 hora: continua — " + JSON.stringify(lista));
});
