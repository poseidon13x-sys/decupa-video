"use strict";
// 02/09 — "não consigo inserir a geração da Transição IA na timeline; ele fica
// criando novas tracks de áudio e vídeo e não insere o take", com o toast
// «Sem track de vídeo livre acima do corte e não consegui criar uma».
//
// Dois defeitos MEDIDOS AO VIVO no Premiere (CDP 8088, projeto INSTITUCIONAL SF,
// sequência "Sequência 01", 02/09/2026):
//
// A) genPegarCorte fazia CONCATENAÇÃO de texto em vez de média. `clip.start.ticks`
//    e `clip.end.ticks` são STRING no ExtendScript (medido: `typeof === "string"`)
//    e genAmostrasTicks devolve String(tick) — então
//    `(parseFloat(a.clip.end.ticks) + outTicks) / 2` vira ("264864600000" +
//    "350000000000")/2 = 1.32432300000175e+23. Esse número saiu do job real
//    dg-1788402479726-5nnaz5 lido no painel vivo. O certo é 307432300000
//    (~1,21 s); o errado põe a transição a 521 bilhões de segundos.
//
// B) O socorro `qe.addTracks(1)` nasce EMBAIXO e traz áudio junto. Medido ao vivo
//    pelo fingerprint de clipes por track: [0,0,3,2,14,…] virou [0,0,0,3,2,14,…]
//    (track nova no índice 0) e o áudio foi de 13 pra 14. Como a busca começa
//    ACIMA do corte, a track nova nunca era vista: erro na cara do editor e mais
//    uma track de vídeo + uma de áudio empilhadas a cada tentativa. Pior: nascer
//    embaixo EMPURRA todos os índices, então o trackTopo fotografado passa a
//    apontar pra outra track.
//    Medido também o conserto: `addTracks(1, numVideoTracks, 0, 0, 0, 0)` cria 1
//    track de vídeo NO TOPO e ZERO de áudio (áudio ficou em 13).
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");
var H = require("./_carregar-vibe");

var hostSource = fs.readFileSync(path.join(H.RAIZ, "jsx", "gen.jsx"), "utf8");

function respostaOk(bruto) {
  assert.match(String(bruto), /^OK\s+/, "esperava OK, veio: " + bruto);
  return JSON.parse(String(bruto).replace(/^OK\s+/, ""));
}

// ---------------------------------------------------------------- A) o corte
// Números REAIS lidos na timeline do editor em 02/09 (probe CDP): 23,976 fps,
// clipe A termina no frame 25 e clipe B começa no frame 33.
var TIMEBASE = "10594584000";
var A_FIM = "264864600000";
var B_INICIO = "350000000000";

function mundoDeCorte() {
  function clipe(nome, iniTicks, fimTicks, selecionado) {
    return {
      name: nome,
      start: { ticks: iniTicks, seconds: Number(iniTicks) / 254016000000 },
      end: { ticks: fimTicks, seconds: Number(fimTicks) / 254016000000 },
      isSelected: function () { return !!selecionado; }
    };
  }
  var clipes = [clipe("A.MOV", "0", A_FIM, true), clipe("B.MOV", B_INICIO, "600000000000", true)];
  clipes.numItems = clipes.length;
  var videoTracks = [{ clips: clipes }];
  videoTracks.numTracks = 1;
  var sandbox = {
    app: { project: { activeSequence: { sequenceID: "s1", timebase: TIMEBASE, videoTracks: videoTracks } } }
  };
  vm.runInNewContext(hostSource, sandbox, { filename: "gen.jsx" });
  return sandbox;
}

test("genPegarCorte tira a MÉDIA dos ticks — ticks são string e não podem concatenar", function () {
  var s = mundoDeCorte();
  var r = respostaOk(s.genPegarCorte(3));
  var esperado = (Number(A_FIM) + Number(B_INICIO)) / 2;   // 307432300000
  assert.equal(Number(r.corteTicks), esperado);
  assert.equal(Number(r.corteTicks) < Number("600000000000"), true,
    "o corte tem que cair DENTRO da sequência, não em 1.3e23 ticks");
  assert.equal(/e\+/i.test(String(r.corteTicks)), false,
    "notação científica aqui é o sintoma da concatenação");
});

// ------------------------------------------------------- B) a track de socorro
// Mundo que imita o QE MEDIDO: sem argumentos, addTracks põe a track nova
// EMBAIXO e cria uma de áudio junto; com (numV, indice, numA, ...) obedece.
function mundoDeTracks(tracks) {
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
          return c.start.seconds < inicioSeg + 4 && c.end.seconds > inicioSeg;
        });
        eventos.push({ tipo: "overwrite", inicioSeg: inicioSeg, ocupada: ocupada });
        lista.push({ start: { seconds: inicioSeg }, end: { seconds: inicioSeg + 4 } });
        lista.numItems = lista.length;
      }
    };
  }
  var videoTracks = (tracks || []).map(fazerTrack);
  videoTracks.numTracks = videoTracks.length;
  var audioTracks = [fazerTrack([]), fazerTrack([])];
  audioTracks.numTracks = audioTracks.length;
  var marcas = videoTracks.map(function (t) { return t; });   // identidade de cada track original

  var raizFilhos = []; raizFilhos.numItems = 0;
  var sandbox = {
    app: {
      project: {
        activeSequence: { sequenceID: "seq-gen-teste", timebase: "8467200000",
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
        numAudioTracks: audioTracks.numTracks,
        // assinatura do QE, como medida: (numV, indiceV, numA, indiceA, numSub, indiceSub).
        // Sem argumentos → 1 vídeo no índice 0 (embaixo) + 1 áudio.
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
  return {
    inserir: function (arq, corteSeg, dur, trackMinima) {
      return sandbox.genInserir(arq, String(corteSeg * 254016000000), dur, trackMinima, "seq-gen-teste");
    },
    eventos: eventos,
    videoTracks: videoTracks,
    audioTracks: audioTracks,
    marcas: marcas,
    overwrites: function () { return eventos.filter(function (e) { return e.tipo === "overwrite"; }); }
  };
}

// V0 = clipes fonte (o corte mora aqui), V1 ocupada no mesmo tempo. Não há
// track livre acima do corte: é EXATAMENTE o caso que o editor viveu.
test("sem track livre acima do corte, a transição entra numa track NOVA no topo", function () {
  var m = mundoDeTracks([[[0, 10], [10, 20]], [[7, 13]]]);
  var r = respostaOk(m.inserir("C:/saida/dg.mp4", 10, 4, 0));
  assert.equal(r.track, 2, "a track nova tem que nascer ACIMA e ser a usada");
  assert.equal(m.overwrites().length, 1);
  assert.equal(m.overwrites()[0].ocupada, false, "nunca por cima de conteúdo do editor");
});

test("a track de socorro não arrasta track de áudio junto", function () {
  var m = mundoDeTracks([[[0, 10], [10, 20]], [[7, 13]]]);
  var audioAntes = m.audioTracks.numTracks;
  respostaOk(m.inserir("C:/saida/dg.mp4", 10, 4, 0));
  assert.equal(m.audioTracks.numTracks, audioAntes,
    "criar track de áudio no meio da edição dele é efeito colateral, não conserto");
});

test("a track de socorro não empurra os índices das tracks que já existiam", function () {
  var m = mundoDeTracks([[[0, 10], [10, 20]], [[7, 13]]]);
  respostaOk(m.inserir("C:/saida/dg.mp4", 10, 4, 0));
  assert.equal(m.videoTracks[0], m.marcas[0], "a V1 do editor continua sendo a V1");
  assert.equal(m.videoTracks[1], m.marcas[1], "a V2 do editor continua sendo a V2");
});

test("uma tentativa cria no máximo UMA track — nada de empilhar a cada clique", function () {
  var m = mundoDeTracks([[[0, 10], [10, 20]], [[7, 13]]]);
  respostaOk(m.inserir("C:/saida/dg.mp4", 10, 4, 0));
  var adds = m.eventos.filter(function (e) { return e.tipo === "addTracks"; });
  assert.equal(adds.length, 1);
  assert.equal(adds[0].nV, 1);
  assert.equal(adds[0].nA, 0);
});

test("havendo track livre acima, nada de track nova", function () {
  var m = mundoDeTracks([[[0, 10], [10, 20]], []]);
  var r = respostaOk(m.inserir("C:/saida/dg.mp4", 10, 4, 0));
  assert.equal(r.track, 1);
  assert.equal(m.eventos.filter(function (e) { return e.tipo === "addTracks"; }).length, 0);
});
