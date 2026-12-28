"use strict";
// PORTA NOVA da fatia F4.4b (SPEC-PRODUZIR §2.4-d, §8 ação 11, resposta Q1 do
// orquestrador): «limpar só as sugestões». O motor NÃO é novo — quem apaga é o
// editarLimparGridLote (jsx/editar.jsx:864), que filtra por NOME do marker; o
// precedente vivo é o removerSugestoesDaTrilha (fluxo.js:6474), com o mesmo
// laço e o mesmo toast honesto. O que faltava era uma porta de painel que
// qualquer tela pudesse chamar sem passar pela estação Montar: é ela que a
// etapa 4 da aba «Produzir» usa.
//
// A promessa do rótulo, palavra por palavra: «tiro os marcadores que EU
// sugeri; os SEUS ficam». Todas as sugestões do painel nascem com o nome
// «trilha» (som.js:298-299 e fluxo.js:6467) — os markers do editor não têm
// nome nenhum ou têm o nome que ele deu. Por isso o filtro por nome basta, e
// por isso este arquivo prova a MISTURA: régua com markers do editor + markers
// «trilha» juntos, e só os «trilha» saem.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var raiz = require("./_carregar-vibe.js");
var carregarVibe = raiz.carregarVibe;

// a régua misturada: 3 markers do editor + 2 sugestões nossas («trilha»)
function reguaMisturada() {
  return [
    { guid: "u1", t: 1.0, nome: "", cor: 0 },
    { guid: "s1", t: 1.5, nome: "trilha", cor: 3 },
    { guid: "u2", t: 2.0, nome: "entrada da noiva", cor: 1 },
    { guid: "s2", t: 2.5, nome: "trilha", cor: 3 },
    { guid: "u3", t: 3.0, nome: "", cor: 0 }
  ];
}

function ambienteSom(opts) {
  opts = opts || {};
  var amb = carregarVibe(["som.js"], {});
  var VIBE = amb.VIBE;
  var registro = { evalJsx: [], toasts: [], modais: [] };
  // a régua VIVA do host: o editarLimparGridLote de verdade filtra por nome
  // (jsx/editar.jsx:871), então o fake faz a mesma coisa — é isso que permite
  // provar que os markers do editor sobrevivem
  var regua = opts.markers != null ? opts.markers.slice() : reguaMisturada();
  var maxPorLote = opts.maxPorLote || 400;
  VIBE.sequenceContext = {
    capturar: function () {
      return Promise.resolve({ sequenceID: opts.sequencia || "seq-A", projectId: "p1" });
    },
    resolverAcao: function () {
      return Promise.resolve({ sequenceID: opts.sequencia || "seq-A", projectId: "p1" });
    },
    encerrarAcao: function () {}
  };
  VIBE.ui = {
    modal: function (cfg) { registro.modais.push(cfg); if (cfg.aoOk) { cfg.aoOk(); } },
    toast: function (msg, tipo) { registro.toasts.push({ msg: msg, tipo: tipo }); }
  };
  VIBE.ponte = {
    jsonDe: function (raw) { return JSON.parse(String(raw).replace(/^OK\s+/, "")); },
    parseOk: function (raw) { return String(raw).replace(/^OK\s+/, ""); },
    evalJsx: function (fn, args) {
      registro.evalJsx.push({ fn: fn, args: args });
      if (fn === "editarLerMarkersDetalhados") {
        return Promise.resolve("OK " + JSON.stringify(
          { sequenceId: args[0], markers: regua }));
      }
      if (fn === "editarLimparGridLote") {
        var nome = String(args[0]);
        var alvos = regua.filter(function (m) { return String(m.nome) === nome; });
        var apagar = alvos.slice(0, maxPorLote);
        regua = regua.filter(function (m) { return apagar.indexOf(m) < 0; });
        return Promise.resolve("OK " + JSON.stringify(
          { apagados: apagar.length, restam: alvos.length - apagar.length }));
      }
      return Promise.resolve("OK {}");
    }
  };
  return { amb: amb, VIBE: VIBE, registro: registro,
    regua: function () { return regua; } };
}

test("limparSugestoes tira só os markers «trilha» — os do editor ficam", async function () {
  var env = ambienteSom({});
  await env.VIBE.som.limparSugestoes();
  var chamadas = env.registro.evalJsx.filter(function (c) {
    return c.fn === "editarLimparGridLote";
  });
  assert.equal(chamadas.length, 1, "um lote basta pra 2 sugestões");
  assert.equal(String(chamadas[0].args[0]), "trilha",
    "o filtro é o NOME com que o painel planta as sugestões (som.js:298-299)");
  assert.equal(String(chamadas[0].args[1]), "400", "lote de 400, padrão do host");
  assert.equal(String(chamadas[0].args[2]), "seq-A",
    "apaga na sequência capturada no clique, nunca «a que estiver ativa»");
  var nomes = env.regua().map(function (m) { return m.guid; });
  assert.deepEqual(nomes, ["u1", "u2", "u3"],
    "os markers do editor continuam na régua: " + JSON.stringify(env.regua()));
});

test("limparSugestoes nunca chama o apagar-tudo", async function () {
  var env = ambienteSom({});
  await env.VIBE.som.limparSugestoes();
  var destrutivo = env.registro.evalJsx.filter(function (c) {
    return c.fn === "editarApagarMarkersLote";
  });
  assert.equal(destrutivo.length, 0,
    "«limpar só as sugestões» e «apagar todos os markers» são ações diferentes");
});

test("o laço repete até restar zero (o host apaga em lotes)", async function () {
  // 900 sugestões + 2 markers do editor: 3 voltas de 400/400/100
  var muitos = [{ guid: "u1", t: 0.1, nome: "" }];
  for (var i = 0; i < 900; i++) {
    muitos.push({ guid: "s" + i, t: 1 + i * 0.01, nome: "trilha" });
  }
  muitos.push({ guid: "u2", t: 99, nome: "capa" });
  var env = ambienteSom({ markers: muitos });
  await env.VIBE.som.limparSugestoes();
  var chamadas = env.registro.evalJsx.filter(function (c) {
    return c.fn === "editarLimparGridLote";
  });
  assert.equal(chamadas.length, 3, "400 + 400 + 100, no padrão do fluxo.js:6476-6481");
  assert.equal(env.regua().length, 2, "sobraram só os 2 markers do editor");
});

test("o toast é o do precedente honesto (fluxo.js:6482)", async function () {
  var env = ambienteSom({});
  await env.VIBE.som.limparSugestoes();
  var textos = env.registro.toasts.map(function (t) { return t.msg; }).join(" | ");
  assert.ok(textos.indexOf("Tirei os marcadores que eu tinha sugerido; os seus ficaram.") >= 0,
    textos);
});

test("régua sem sugestão nenhuma não é erro — avisa e não estraga nada", async function () {
  var env = ambienteSom({ markers: [{ guid: "u1", t: 1, nome: "" }] });
  var st = await env.VIBE.som.limparSugestoes();
  assert.equal(st.erro, "", "não é falha: simplesmente não havia o que tirar");
  assert.equal(env.regua().length, 1, "o marker do editor continua lá");
});

test("promoverDrop publica o tempo cru do drop (é o que a etapa converte)",
  async function () {
    // sem o número, quem quiser escrever o drop na grade teria que adivinhar a
    // partir do texto «(1:12)» — meio segundo de erro é audível
    var amb = carregarVibe(["som.js"], {});
    var VIBE = amb.VIBE;
    VIBE.sequenceContext = {
      capturar: function () { return Promise.resolve({ sequenceID: "seq-A" }); },
      resolverAcao: function () { return Promise.resolve({ sequenceID: "seq-A" }); },
      encerrarAcao: function () {}
    };
    VIBE.ui = { toast: function () {}, modal: function () {} };
    var mem = {};
    VIBE.ponte = {
      jsonDe: function (raw) { return JSON.parse(String(raw).replace(/^OK\s+/, "")); },
      parseOk: function (raw) { return String(raw).replace(/^OK\s+/, ""); },
      lerMemoria: function () { return mem; },
      salvarMemoria: function (p) {
        Object.keys(p || {}).forEach(function (k) { mem[k] = p[k]; });
        return mem;
      },
      evalJsx: function (fn) {
        if (fn === "editarPromoverMarkerDrop") {
          return Promise.resolve("OK " + JSON.stringify(
            { guid: "g9", t: 45.375, cor: 2, totalDrops: 1 }));
        }
        if (fn === "editarLerMarkersDetalhados") {
          return Promise.resolve("OK " + JSON.stringify(
            { markers: [{ guid: "g9", t: 45.375, cor: 2 }] }));
        }
        if (fn === "editarLerTrilhaTimeline") {
          return Promise.resolve("OK " + JSON.stringify(
            { sequenceId: "seq-A", fim_s: 200, clipes: [], markers: [] }));
        }
        return Promise.resolve("OK {}");
      }
    };
    VIBE.fluxoGrade = { aplicarMarkers: function () { return Promise.resolve({ ok: true }); } };
    // promoverDrop exige leitura prévia; o contexto é o que ele guarda dela
    await VIBE.som.lerMeusCortes().catch(function () {});
    var st = await VIBE.som.promoverDrop();
    assert.ok(st.ultimoDrop, "o drop promovido tem que sair no estado público");
    assert.equal(st.ultimoDrop.t, 45.375, "o tempo é o CRU do host, não o arredondado do texto");
    assert.equal(String(st.ultimoDrop.sequenceID), "seq-A",
      "e vem carimbado com a timeline, senão a etapa escreveria na grade de outra");
  });

test("a porta está exportada e o host que ela usa continua vivo", function () {
  var som = fs.readFileSync(path.join(raiz.V4, "som.js"), "utf8");
  assert.ok(som.indexOf("limparSugestoes: limparSugestoes") >= 0,
    "porta pública (é o que a etapa 4 da Produzir chama)");
  var jsx = fs.readFileSync(path.join(raiz.RAIZ, "jsx", "editar.jsx"), "utf8");
  assert.ok(jsx.indexOf("function editarLimparGridLote") >= 0,
    "o host que apaga por NOME continua no editar.jsx");
  // o mesmo host que o precedente vivo do Montar já chama (fluxo.js:6478) —
  // se aquele deixasse de existir, esta porta viraria promessa vazia
  var fluxo = fs.readFileSync(path.join(raiz.V4, "fluxo.js"), "utf8");
  assert.ok(fluxo.indexOf('evalJsx("editarLimparGridLote"') >= 0,
    "o precedente honesto (removerSugestoesDaTrilha) continua usando a mesma rota");
});
