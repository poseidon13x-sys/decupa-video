"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");
var H = require("./_carregar-vibe");

var hostSource = fs.readFileSync(path.join(H.RAIZ, "jsx", "gen.jsx"), "utf8");
var TICKS_SEG = 254016000000;

function respostaOk(bruto) {
  assert.match(String(bruto), /^OK\s+/);
  return JSON.parse(String(bruto).replace(/^OK\s+/, ""));
}
function respostaErro(bruto) {
  assert.match(String(bruto), /^ERRO\s+/);
  return String(bruto).replace(/^ERRO\s+/, "");
}

// Sequência fake com tracks reais: overwriteClip ocupa a track de verdade,
// então a próxima inserção enxerga o estado novo (como no Premiere).
function montarMundo(opcoes) {
  opcoes = opcoes || {};
  var tracks = opcoes.tracks || [];
  var addTracksPosicao = opcoes.addTracksPosicao || "topo";
  var eventos = [];

  function fazerTrack(clipes) {
    var lista = clipes.map(function (intervalo) {
      return {
        start: { seconds: intervalo[0] },
        end: { seconds: intervalo[1] }
      };
    });
    lista.numItems = lista.length;
    var track = {
      clips: lista,
      overwriteClip: function (item, inicioSeg) {
        var ocupada = lista.some(function (clip) {
          return clip.start.seconds < inicioSeg + 4 && clip.end.seconds > inicioSeg;
        });
        eventos.push({ tipo: "overwrite", nome: item.name, inicioSeg: inicioSeg, ocupada: ocupada });
        lista.push({ start: { seconds: inicioSeg }, end: { seconds: inicioSeg + 4 } });
        lista.numItems = lista.length;
      }
    };
    return track;
  }

  var videoTracks = tracks.map(fazerTrack);
  videoTracks.numTracks = videoTracks.length;

  var raizFilhos = [];
  raizFilhos.numItems = 0;
  var sandbox = {
    app: {
      project: {
        activeSequence: { sequenceID: "seq-gen-teste", timebase: "8467200000", videoTracks: videoTracks },
        rootItem: {
          children: raizFilhos,
          createBin: function (nome) {
            var filhos = [];
            filhos.numItems = 0;
            var bin = { name: nome, type: 2, children: filhos };
            raizFilhos.push(bin);
            raizFilhos.numItems = raizFilhos.length;
            return bin;
          }
        },
        importFiles: function (caminhos, suprimir, bin, numerado) {
          eventos.push({ tipo: "import", caminho: caminhos[0] });
          caminhos.forEach(function (caminho) {
            bin.children.push({ name: caminho.split("/").pop(), type: 1 });
            bin.children.numItems = bin.children.length;
          });
          return true;
        }
      },
      enableQE: function () { return true; }
    },
    qe: {
      project: {
        getActiveSequence: function () {
          return {
            addTracks: function () {
              eventos.push({ tipo: "addTracks", posicao: addTracksPosicao });
              var nova = fazerTrack([]);
              if (addTracksPosicao === "topo") { videoTracks.push(nova); }
              else { videoTracks.unshift(nova); }
              videoTracks.numTracks = videoTracks.length;
            }
          };
        }
      }
    }
  };

  vm.runInNewContext(hostSource, sandbox, { filename: "gen.jsx" });
  return {
    inserir: function (arquivo, corteSeg, duracao, trackMinima) {
      return sandbox.genInserir(arquivo, String(corteSeg * TICKS_SEG), duracao, trackMinima,
        "seq-gen-teste");
    },
    eventos: eventos,
    raizFilhos: raizFilhos,
    imports: function () { return eventos.filter(function (evento) { return evento.tipo === "import"; }).length; },
    overwrites: function () { return eventos.filter(function (evento) { return evento.tipo === "overwrite"; }); }
  };
}

// Corte em 10s, clipes fonte na V0 (0–10 e 10–20), duração 4s → intervalo 8–12.
var FONTES_V0 = [[0, 10], [10, 20]];

test("inserir de novo o mesmo MP4 não duplica o import e sobe pra próxima track livre", function () {
  var mundo = montarMundo({ tracks: [FONTES_V0, [], []] });

  var primeira = respostaOk(mundo.inserir("C:/saida/dg-1.mp4", 10, 4, 0));
  var segunda = respostaOk(mundo.inserir("C:/saida/dg-1.mp4", 10, 4, 0));
  var raizFilhos = mundo.raizFilhos;

  assert.equal(primeira.track, 1);
  assert.equal(segunda.track, 2, "a 2ª inserção deve cair na track livre seguinte");
  assert.equal(mundo.imports(), 1, "o mesmo arquivo não pode ser importado duas vezes");
  assert.equal(raizFilhos[0].name, "DECUPA.VIDEO ▸ TRANSIÇÕES IA");
});

test("fallback de addTracks usa a track recém-criada quando ela nasce no topo", function () {
  var mundo = montarMundo({ tracks: [FONTES_V0, [[7, 13]]], addTracksPosicao: "topo" });

  var resposta = respostaOk(mundo.inserir("C:/saida/dg-2.mp4", 10, 4, 0));

  assert.equal(resposta.track, 2);
  assert.equal(mundo.overwrites().every(function (overwrite) { return !overwrite.ocupada; }), true);
});

test("fallback de addTracks nunca sobrescreve track ocupada quando a nova nasce embaixo", function () {
  var mundo = montarMundo({ tracks: [FONTES_V0, [[7, 13]]], addTracksPosicao: "fundo" });

  var bruto = mundo.inserir("C:/saida/dg-3.mp4", 10, 4, 0);

  // Ou acha uma track realmente livre, ou falha com instrução clara — nunca
  // pode despejar a transição em cima de conteúdo do editor.
  if (/^OK\s+/.test(String(bruto))) {
    respostaOk(bruto);
    assert.equal(mundo.overwrites().every(function (overwrite) { return !overwrite.ocupada; }), true);
  } else {
    var erro = respostaErro(bruto);
    assert.match(erro, /track/i);
    assert.equal(mundo.overwrites().length, 0);
  }
});
