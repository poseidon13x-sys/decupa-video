"use strict";
// 03/09 — o mesmo toast de 02/09 voltou depois do conserto do addTracks:
// «Não deu: Sem track de vídeo livre acima do corte e não consegui criar uma.
// Adiciona uma track vazia e tenta de novo.»
//
// MEDIDO AO VIVO (CDP 8088, projeto INSTITUCIONAL SF 2, "Sequência 01", 9 tracks
// de vídeo, V7/V8/V9 livres no trecho do corte, jobs dg-1788419527891-kfeevo e
// dg-1788419619905-oqfrbo com trackTopo 5, corte 41,79 s, duração 5):
//
//   ponte.evalJsx monta a chamada como  $.global.genInserir('…','10615773168000','5','5','00d7…')
//   — escArg põe aspas em TODO argumento, então no host `trackMinima` é a STRING "5"
//   e `duracaoSeg` é a STRING "5". Em ES3:
//     "5" + 1            = "51"      → for (t = "51"; t < 9; …) nunca roda → -1
//     39.29 + "5"        = "39.295"  → a janela da transição colapsa num ponto
//   Resultado medido com o gen.jsx instalado: genTrackLivre(seq, "5"+1, …) = -1;
//   genTrackLivre(seq, parseInt("5")+1, …) = 6 (a V7, livre). A track de socorro
//   nasce no topo (índice 9, medido) e a busca continua começando em "51".
//
// O teste de 02/09 (gen-corte-e-track-nova.test.js) passava porque chamava
// genInserir com NÚMEROS — o contrato da ponte não estava no mundo de teste.
// Este arquivo chama do jeito que a ponte chama.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");
var H = require("./_carregar-vibe");

var hostSource = fs.readFileSync(path.join(H.RAIZ, "jsx", "gen.jsx"), "utf8");

// Cópia fiel de ponte.js::escArg — é ela que transforma número em texto.
function escArg(x) {
  return "'" + String(x).replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
}

function respostaOk(bruto) {
  assert.match(String(bruto), /^OK\s+/, "esperava OK, veio: " + bruto);
  return JSON.parse(String(bruto).replace(/^OK\s+/, ""));
}

// Mundo com o QE como MEDIDO em 02/09 (addTracks(1, indice, 0, …) cria 1 vídeo no
// índice pedido e zero áudio). `tracks` = lista de tracks, cada uma = lista de
// intervalos [ini, fim] em segundos.
function mundo(tracks, fimSequenciaSeg) {
  var eventos = [];
  function fazerTrack(clipes) {
    var lista = (clipes || []).map(function (iv) {
      return { start: { seconds: iv[0] }, end: { seconds: iv[1] } };
    });
    lista.numItems = lista.length;
    return {
      clips: lista,
      overwriteClip: function (item, inicioSeg) {
        var ocupada = lista.some(function (c) {
          return c.start.seconds < inicioSeg + 5 && c.end.seconds > inicioSeg;
        });
        eventos.push({ tipo: "overwrite", inicioSeg: inicioSeg, ocupada: ocupada });
        lista.push({ start: { seconds: inicioSeg }, end: { seconds: inicioSeg + 5 } });
        lista.numItems = lista.length;
      }
    };
  }
  var videoTracks = (tracks || []).map(fazerTrack);
  videoTracks.numTracks = videoTracks.length;
  var audioTracks = [fazerTrack([])];
  audioTracks.numTracks = 1;
  var raizFilhos = []; raizFilhos.numItems = 0;
  var sandbox = {
    app: {
      project: {
        activeSequence: { sequenceID: "seq-ponte", timebase: "10594584000",
          // Sequence.end no Premiere é ticks em texto (como start/end dos clipes).
          end: String((fimSequenciaSeg || 600) * 254016000000),
          videoTracks: videoTracks, audioTracks: audioTracks },
        rootItem: { children: raizFilhos, createBin: function (nome) {
          var f = []; f.numItems = 0;
          var bin = { name: nome, type: 2, children: f };
          raizFilhos.push(bin); raizFilhos.numItems = raizFilhos.length; return bin;
        } },
        importFiles: function (caminhos, sup, bin) {
          caminhos.forEach(function (c) {
            bin.children.push({ name: c.split("/").pop(), type: 1 });
            bin.children.numItems = bin.children.length;
          });
          return true;
        }
      },
      enableQE: function () { return true; }
    },
    qe: { project: { getActiveSequence: function () {
      return {
        numVideoTracks: videoTracks.numTracks,
        addTracks: function (numV, indiceV, numA) {
          var nV = numV === undefined ? 1 : Number(numV);
          var nA = numA === undefined ? 1 : Number(numA);
          var onde = indiceV === undefined ? 0 : Number(indiceV);
          eventos.push({ tipo: "addTracks", nV: nV, nA: nA, onde: onde });
          for (var i = 0; i < nV; i++) { videoTracks.splice(onde, 0, fazerTrack([])); }
          videoTracks.numTracks = videoTracks.length;
          for (var j = 0; j < nA; j++) { audioTracks.push(fazerTrack([])); }
          audioTracks.numTracks = audioTracks.length;
        }
      };
    } } }
  };
  vm.runInNewContext(hostSource, sandbox, { filename: "gen.jsx" });
  // No ExtendScript as funções do arquivo moram em $.global; a ponte chama por lá.
  sandbox.$ = { global: sandbox };
  return {
    // EXATAMENTE o que ponte.evalJsx manda pro host: cada argumento vira literal
    // de string, inclusive os numéricos que o painel mandou como Number.
    inserirComoPonte: function (args) {
      var chamada = "$.global.genInserir(" + args.map(escArg).join(",") + ");";
      return vm.runInContext(chamada, sandbox, { filename: "ponte.evalScript" });
    },
    eventos: eventos,
    videoTracks: videoTracks,
    adds: function () { return eventos.filter(function (e) { return e.tipo === "addTracks"; }); },
    overwrites: function () { return eventos.filter(function (e) { return e.tipo === "overwrite"; }); }
  };
}

var CORTE_41S = String(41.79 * 254016000000);   // corte real dos jobs de 03/09
var MP4 = "C:/saida/dg-1788419619905-oqfrbo.mp4";
var SEQ = "seq-ponte";

// Layout que imita a sequência do editor em 03/09: V1..V6 ocupadas no trecho
// do corte (o corte está na V6 = índice 5), V7 livre. gen.js manda trackTopo 5.
function layoutDoEditor() {
  return [
    [[0, 100]], [[30, 50]], [[30, 50]], [[30, 50]], [[30, 50]], [[35, 41.79], [41.79, 50]],
    [[58, 81]]
  ];
}

test("a ponte manda trackTopo como TEXTO: '5' + 1 não pode virar '51' — a V7 livre tem que ser achada", function () {
  var m = mundo(layoutDoEditor());
  var r = respostaOk(m.inserirComoPonte([MP4, CORTE_41S, 5, 5, SEQ]));
  assert.equal(r.track, 6, "V7 (índice 6) estava livre no trecho e é a primeira acima do corte");
  assert.equal(m.adds().length, 0, "havendo track livre, nada de track nova");
  assert.equal(m.overwrites().length, 1);
  assert.equal(m.overwrites()[0].ocupada, false);
});

test("a ponte manda duração como TEXTO: a janela é início + duração, não início + '5'", function () {
  // Corte em 10 s, duração 5 → janela [7,5 ; 12,5]. A V2 tem um clipe em [11, 20]:
  // com a janela certa ela está OCUPADA e a transição vai pra V3. Com a janela
  // colapsada (fim = "7.55") a V2 pareceria livre e a transição cairia por cima.
  var m = mundo([[[0, 10], [10, 20]], [[11, 20]], []]);
  var r = respostaOk(m.inserirComoPonte([MP4, String(10 * 254016000000), 5, 0, SEQ]));
  assert.equal(r.track, 2, "V2 está ocupada dentro da janela real da transição");
  assert.equal(m.overwrites()[0].ocupada, false, "nunca por cima de conteúdo do editor");
  assert.equal(Math.abs(m.overwrites()[0].inicioSeg - 7.5) < 1e-6, true, "início = corte − duração/2");
});

test("sem track livre acima, a track de socorro nasce no topo E é achada mesmo com argumentos de texto", function () {
  var m = mundo([[[0, 100]], [[30, 50]], [[35, 41.79], [41.79, 50]], [[30, 50]]]);
  var r = respostaOk(m.inserirComoPonte([MP4, CORTE_41S, 5, 2, SEQ]));
  assert.equal(m.adds().length, 1);
  assert.equal(m.adds()[0].onde, 4, "a track de socorro nasce no topo (índice = numTracks de antes)");
  assert.equal(m.adds()[0].nA, 0, "sem track de áudio de carona");
  assert.equal(r.track, 4, "a track nova é a usada");
});

test("geração anterior ao conserto da média de ticks (corte em 1e23) é recusada, não inserida a bilhões de segundos", function () {
  // dg-1788402479726-5nnaz5 ainda está no histórico do editor com corteTicks
  // "1.32432300000175e+23" e mp4 pronto: um clique nela não pode virar um clipe
  // a 521 bilhões de segundos.
  var m = mundo([[[0, 10], [10, 20]], []], 600);
  var r = String(m.inserirComoPonte([MP4, "1.32432300000175e+23", 5, 0, SEQ]));
  assert.match(r, /^ERRO .*fora da sequência/);
  assert.equal(m.overwrites().length, 0);
  assert.equal(m.adds().length, 0);
});

test("trackTopo fotografado acima do que a sequência tem hoje não trava: entra numa track nova no topo", function () {
  // O job guarda o trackTopo da hora da geração; se o editor apagou tracks
  // desde então, o índice aponta pra fora da sequência. Antes: erro pro editor.
  var m = mundo([[[0, 100]], [[30, 50]]]);
  var r = respostaOk(m.inserirComoPonte([MP4, CORTE_41S, 5, 7, SEQ]));
  assert.equal(m.adds().length, 1);
  assert.equal(r.track, 2, "track nova no topo, acima de tudo que existe hoje");
  assert.equal(m.overwrites()[0].ocupada, false);
});
