'use strict';
// WP5f — previa.js (vão vazio declarado conta como conferido) e diretor-forense.js
// (o pedido leva ordem/pilhas/refs; o plano leva o balanço).
var test = require("node:test");
var assert = require("node:assert/strict");
var raiz = require("./_carregar-vibe.js");

function carregarPrevia() {
  var amb = raiz.carregarVibe(["previa.js"], { document: { createElement: function () { return {}; } } });
  return amb.VIBE.previaDiretor;
}
function clipsDe(n, fps, comBalanco) {
  var clips = [], i;
  for (i = 0; i < n; i++) {
    clips.push({ track: 0, start: i * 1.5, end: i * 1.5 + 1.5, "in": 1, out: 2.5, orig: "F:/P" + i + ".MOV" });
  }
  var json = { fps: fps, clips: clips };
  if (comBalanco) { json.balanco = comBalanco; }
  return json;
}

test("WP5f (F12): validarPlanoMarkers aceita vãos declarados vazios — sem balanço a régua é a de sempre",
  function () {
    var P = carregarPrevia();
    var sem = JSON.parse(JSON.stringify(P.validarPlanoMarkers(clipsDe(2, 30, null), 5)));
    assert.equal(sem.ok, false, "5 markers = 4 espaços; 2 cortes sem explicação = recusa (pino do WP1)");
    assert.equal(sem.esperados, 4);
    assert.equal(sem.encontrados, 2);
    assert.deepEqual(Object.keys(sem).sort(), ["encontrados", "esperados", "marcadores", "mensagem", "ok"],
      "o shape do WP1 fica igual — o pino do f9d continua");
    var com = JSON.parse(JSON.stringify(P.validarPlanoMarkers(
      clipsDe(2, 30, { vaos_vazios: [3, 4], vaos_total: 4 }), 5)));
    assert.equal(com.ok, true, "2 cortes + 2 vãos declarados vazios = os 4 espaços conferidos");
    assert.equal(com.mensagem, "");
    var demais = JSON.parse(JSON.stringify(P.validarPlanoMarkers(
      clipsDe(4, 30, { vaos_vazios: [3] }), 5)));
    assert.equal(demais.ok, false, "vazio declarado + corte a mais continua sendo plano torto");
  });

function fsFake() {
  var arquivos = {};
  return {
    linhas: function (c) { return String(arquivos[c] || "").split("\n").filter(Boolean).map(function (l) { return JSON.parse(l); }); },
    existsSync: function (c) { return Object.prototype.hasOwnProperty.call(arquivos, c) || /analise$/.test(String(c)); },
    mkdirSync: function () {},
    statSync: function (c) { return { size: String(arquivos[c] || "").length }; },
    readFileSync: function (c) {
      if (!Object.prototype.hasOwnProperty.call(arquivos, c)) { throw new Error("sem " + c); }
      return arquivos[c];
    },
    writeFileSync: function (c, t) { arquivos[c] = String(t); },
    appendFileSync: function (c, t) { arquivos[c] = String(arquivos[c] || "") + String(t); },
    gravar: function (c, t) { arquivos[c] = String(t); }
  };
}

test("WP5f (F11): o forense registra ordem/pilhas/refs no pedido e o balanço no plano",
  function () {
    var amb = raiz.carregarVibe(["diretor-forense.js"]);
    var F = amb.VIBE.diretorForense;
    var fs = fsFake();
    var clips = { fps: 30, clips: [{ start: 0, end: 1, orig: "F:/P1.MOV", pilha: "ouro" }],
      balanco: { ordem: "minha", fonte: { tipo: "selecao", pilhas: [] }, elenco: 5, usados: 3, sobra: 2,
        vaos_total: 4, vaos_vazios: [4], fora: ["X.MP4"], repetidos: 0,
        completar_com: ["duvida"], pilhas_usadas: { ouro: 3 } } };
    fs.gravar("C:/p/RASCUNHO_A_clips.json", JSON.stringify(clips));
    var s = F.sessaoDiretor({ pasta: "C:/p", alvo: { id: "s1", nome: "Seq" },
      d: { modo: "batida", fonte: "selecao", criativo: { ligado: true, ordem: "minha" } },
      mem: {}, sequenceId: "s1", origem: "markers", camadas: [], fps: 30, fs: fs,
      extra: { ordem: "minha", pilhas: ["ouro"], refs: 0, completarCom: ["duvida"], resumir: false, repetir: true } });
    assert.ok(s, "a sessão nasce com o fs falso");
    assert.ok(s.plano({ clipsPath: "C:/p/RASCUNHO_A_clips.json" }));
    var linhas = fs.linhas("C:/p/analise/diretor-forense.jsonl");
    var pedido = linhas[0], plano = linhas[1];
    assert.equal(pedido.evento, "pedido");
    assert.equal(pedido.pedido.ordem, "minha");
    assert.deepEqual(pedido.pedido.pilhas, ["ouro"]);
    assert.equal(pedido.pedido.refs, 0);
    assert.deepEqual(pedido.pedido.completarCom, ["duvida"]);
    assert.equal(pedido.pedido.repetir, true);
    assert.equal(plano.evento, "plano");
    assert.deepEqual(plano.balanco, { ordem: "minha", fonte: "selecao", pilhas: [], elenco: 5, usados: 3,
      sobra: 2, vaosTotal: 4, vaosVazios: [4], fora: 1, repetidos: 0, completarCom: ["duvida"],
      pilhasUsadas: { ouro: 3 } });
  });
