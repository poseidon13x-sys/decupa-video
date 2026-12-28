"use strict";
// diretor-args.js — UM gerador de argumentos para o Diretor (WP1, gravação de
// 25/08/2026). O Manual e a Fila montam o mesmo `pedido` e recebem o mesmo
// argv; markers do editor viram `--multibpm regiao` + as camadas de markers;
// cronológico/efeitos/ousadia atravessam em qualquer origem.
var test = require("node:test");
var assert = require("node:assert/strict");
var raiz = require("./_carregar-vibe.js");

function carregar() { return raiz.carregarVibe(["diretor-args.js"]).VIBE.diretorArgs; }
// os módulos rodam num vm (outro realm): copia o argv pro realm do teste
function m(A, p) { return Array.prototype.slice.call(A.montar(p)); }

function pedidoBase(extra) {
  var p = {
    memoria: "C:/p/vibe_projeto.json", pasta: "C:/p",
    modo: "batida", fonte: "memoria", fps: 23.976,
    origem: "musica", camadaMusicaId: "c1", camadas: ["c1"],
    estilo: "padrao", narrativa: "arco", cpm: 41,
    criativo: { ligado: true, receitaCaminho: "C:/r/festa.json", ousadia: 0.2, cronologico: true },
    efeitos: { ligado: true, permitidos: ["flash", "glitch"] }
  };
  Object.keys(extra || {}).forEach(function (k) { p[k] = extra[k]; });
  return p;
}

test("batida + receita: o argv leva tudo que a tela mostra (cronológico, efeitos, ousadia)", function () {
  var A = carregar();
  assert.deepEqual(m(A, pedidoBase()), [
    "C:/p/vibe_projeto.json", "C:/p", "--modo", "batida", "--fonte", "memoria",
    "--fps-timeline", "23.976",
    "--multibpm", "musica:c1", "--camadas", "c1",
    "--opcoes", "1", "--estilo", "padrao", "--narrativa", "arco", "--cpm", "0",
    "--generativo", "0", "--motor-criativo", "1",
    "--receita-criativa", "C:/r/festa.json", "--ousadia-criativa", "0.2",
    "--cronologico",
    "--ordem", "cronologica",
    "--efeitos", "1", "--efeitos-permitidos", "flash,glitch"
  ]);
});

test("markers do editor: --multibpm regiao com as camadas de markers, cpm 0, ousadia do editor", function () {
  var A = carregar();
  var args = m(A, pedidoBase({ origem: "markers", camadas: ["c3"], camadaMusicaId: "" }));
  assert.equal(args[args.indexOf("--multibpm") + 1], "regiao");
  assert.equal(args[args.indexOf("--camadas") + 1], "c3");
  assert.equal(args[args.indexOf("--cpm") + 1], "0");
  assert.equal(args[args.indexOf("--ousadia-criativa") + 1], "0.2",
    "a ousadia é a do editor também nos markers (antes travava em 0.5)");
  assert.ok(args.indexOf("--cronologico") >= 0);
  assert.equal(args[args.indexOf("--efeitos") + 1], "1");
});

test("motor clássico (sem receita): narrativa/cpm/corte do editor, sem --cronologico", function () {
  var A = carregar();
  var args = m(A, pedidoBase({
    criativo: { ligado: false }, narrativa: "capitulos", cpm: 55, corte: "inicio",
    efeitos: { ligado: false, permitidos: [] }
  }));
  assert.equal(args[args.indexOf("--narrativa") + 1], "capitulos");
  assert.equal(args[args.indexOf("--cpm") + 1], "55");
  assert.equal(args[args.indexOf("--motor-criativo") + 1], "0");
  assert.equal(args[args.indexOf("--receita-criativa") + 1], "");
  assert.equal(args[args.indexOf("--corte") + 1], "inicio");
  assert.equal(args.indexOf("--cronologico"), -1);
  assert.equal(args[args.indexOf("--efeitos") + 1], "0");
  assert.equal(args[args.indexOf("--efeitos-permitidos") + 1], "");
  // clássico + markers: cpm 0 (a quantidade é dos markers)
  var mk = m(A, pedidoBase({ criativo: { ligado: false }, origem: "markers", cpm: 55 }));
  assert.equal(mk[mk.indexOf("--cpm") + 1], "0");
});

test("narrativa livre sem receita liga --generativo; com receita nunca", function () {
  var A = carregar();
  var gen = m(A, pedidoBase({ criativo: { ligado: false }, narrativa: "livre" }));
  assert.equal(gen[gen.indexOf("--generativo") + 1], "1");
  var rec = m(A, pedidoBase({ narrativa: "livre" }));
  assert.equal(rec[rec.indexOf("--generativo") + 1], "0");
  assert.equal(rec[rec.indexOf("--narrativa") + 1], "arco");
});

test("região armada e entradas do host só entram quando o chamador as produz", function () {
  var A = carregar();
  var semHost = m(A, pedidoBase());
  A.FLAGS_HOST.forEach(function (f) { assert.equal(semHost.indexOf(f), -1, f); });
  var comHost = m(A, pedidoBase({
    regiao: { camadaId: "c1", inicio: 10, fim: 20, excluirUsadosPath: "C:/t/usados.json" },
    falaExistentePath: "C:/t/fala.json", receitaTextoPath: "C:/t/receita.json",
    timelinePath: "C:/t/timeline.json", acervos: ["Cerimônia", "Festa"],
    blocos: ["Cerimônia", "Festa"], ancoraPath: "C:/t/ancoras.json", fonte: "selecao"
  }));
  assert.equal(comHost[comHost.indexOf("--multibpm") + 1], "musica:c1");
  assert.equal(comHost[comHost.indexOf("--regiao") + 1], "10:20");
  assert.equal(comHost[comHost.indexOf("--excluir-usados") + 1], "C:/t/usados.json");
  assert.equal(comHost[comHost.indexOf("--fala-existente") + 1], "C:/t/fala.json");
  assert.equal(comHost[comHost.indexOf("--receita-texto") + 1], "C:/t/receita.json");
  assert.equal(comHost[comHost.indexOf("--timeline") + 1], "C:/t/timeline.json");
  assert.deepEqual(comHost.filter(function (x, i) { return comHost[i - 1] === "--acervo"; }),
    ["Cerimônia", "Festa"]);
  assert.equal(comHost[comHost.indexOf("--blocos") + 1], JSON.stringify(["Cerimônia", "Festa"]));
  assert.equal(comHost[comHost.indexOf("--ancora") + 1], "C:/t/ancoras.json");
});

test("flagsDe lista as flags de um argv e os contratos não se sobrepõem", function () {
  var A = carregar();
  var args = m(A, pedidoBase());
  var flags = Array.prototype.slice.call(A.flagsDe(args));
  flags.forEach(function (f) {
    assert.ok(A.FLAGS_HOST_FREE.indexOf(f) >= 0 || A.FLAGS_LIVRE.indexOf(f) >= 0, f);
  });
  A.FLAGS_HOST.forEach(function (f) { assert.equal(A.FLAGS_HOST_FREE.indexOf(f), -1, f); });
  // WP5f: as escolhas novas moram em FLAGS_LIVRE — fora do contrato congelado da
  // Fila (FLAGS_HOST_FREE == largada.FLAGS_IDEIA) e fora das flags do host
  A.FLAGS_LIVRE.forEach(function (f) {
    assert.equal(A.FLAGS_HOST_FREE.indexOf(f), -1, f);
    assert.equal(A.FLAGS_HOST.indexOf(f), -1, f);
  });
  assert.ok(A.FLAGS_HOST.indexOf("--refs") >= 0, "a foto da pool é arquivo do host");
});

// ==================================================== WP5f — três ordens e a pool fechada
test("WP5f ordem: «a IA decide» é o padrão e não escreve flag — o argv da Fila " +
  "continua byte a byte; cronologica e minha escrevem --ordem", function () {
    var A = carregar();
    var ia = m(A, pedidoBase({ criativo: { ligado: true, receitaCaminho: "C:/r/f.json", ousadia: 0.5 } }));
    assert.equal(ia.indexOf("--ordem"), -1, "ia é o padrão implícito");
    assert.equal(ia.indexOf("--cronologico"), -1);
    var cro = m(A, pedidoBase({ ordem: "cronologica", criativo: { ligado: true, receitaCaminho: "C:/r/f.json", ousadia: 0.5 } }));
    assert.equal(cro[cro.indexOf("--ordem") + 1], "cronologica");
    assert.ok(cro.indexOf("--cronologico") >= 0,
      "o sinônimo continua saindo no motor criativo (planos congelados o entendem)");
    var minha = m(A, pedidoBase({ ordem: "minha", fonte: "selecao", timelinePath: "C:/t/tl.json" }));
    assert.equal(minha[minha.indexOf("--ordem") + 1], "minha");
    assert.equal(minha.indexOf("--cronologico"), -1, "minha NUNCA é cronológico");
    // motor clássico: a ordem também atravessa (o motor traduz para a narrativa)
    var classico = m(A, pedidoBase({ ordem: "cronologica", criativo: { ligado: false } }));
    assert.equal(classico[classico.indexOf("--ordem") + 1], "cronologica");
    assert.equal(classico.indexOf("--cronologico"), -1);
  });

test("WP5f migração: projeto antigo (criativo.cronologico: true, sem ordem) vira " +
  "--ordem cronologica; normalizarOrdem é a régua única", function () {
    var A = carregar();
    var args = m(A, pedidoBase());          // pedidoBase tem cronologico: true e nenhum ordem
    assert.equal(args[args.indexOf("--ordem") + 1], "cronologica");
    assert.equal(A.normalizarOrdem({ criativo: { cronologico: true } }), "cronologica");
    assert.equal(A.normalizarOrdem({ criativo: { cronologico: false } }), "ia");
    assert.equal(A.normalizarOrdem({ ordem: "minha", criativo: { cronologico: true } }), "minha",
      "a ordem explícita vence o booleano antigo");
    assert.equal(A.normalizarOrdem({ ordem: "qualquer" }), "ia");
    assert.deepEqual(Array.prototype.slice.call(A.ORDENS), ["ia", "cronologica", "minha"]);
  });

test("WP5f pool fechada: pilhas, foto (refs), reserva e gestos consentidos", function () {
  var A = carregar();
  var args = m(A, pedidoBase({
    pilhas: ["ouro"], refsPath: "C:/t/refs.json", completarCom: ["duvida", "variacao"],
    resumir: true, repetir: true
  }));
  assert.equal(args[args.indexOf("--pilhas") + 1], "ouro");
  assert.equal(args[args.indexOf("--refs") + 1], "C:/t/refs.json");
  assert.equal(args[args.indexOf("--completar-com") + 1], "duvida,variacao");
  assert.equal(args[args.indexOf("--resumir") + 1], "1");
  assert.equal(args[args.indexOf("--repetir") + 1], "1");
  var sem = m(A, pedidoBase({ pilhas: [], completarCom: [], resumir: false, repetir: false }));
  ["--pilhas", "--refs", "--completar-com", "--resumir", "--repetir"].forEach(function (f) {
    assert.equal(sem.indexOf(f), -1, f + " só entra quando pedido");
  });
});

test("D13: alias antigo lixo vira o id canônico descartado antes do argv", function () {
  var A = carregar();
  var args = m(A, pedidoBase({ pilhas: ["lixo"] }));
  assert.equal(args[args.indexOf("--pilhas") + 1], "descartado");
  assert.equal(args.indexOf("lixo"), -1, args.join(" "));
});
