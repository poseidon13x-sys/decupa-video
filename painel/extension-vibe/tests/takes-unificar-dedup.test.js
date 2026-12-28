"use strict";
// Rede de segurança de LEITURA (correção B do bug de takes duplicados no
// acervo): duas pastas de biblioteca pré-`26c2cf0` guardam o MESMO take em
// NFC numa e NFD noutra — unificar() não pode empilhar a mesma mídia 2x só
// porque vieram de fontes/eventos diferentes. Ver diagnóstico em
// extension-vibe/js/v4/takes.js:unificar()/addManifest() (~700-852).
var test = require("node:test");
var assert = require("node:assert/strict");
var H = require("./_carregar-vibe");

function carregarTakes() {
  var h = H.carregarVibe(["takes.js"], {
    env: {}, config: {}, ui: {}, icons: {}, estado: {}
  });
  return h.VIBE.takesDebug.unificar;
}

function fonte(opts) {
  return {
    man: {
      originais: opts.originais, proxies: {}, resolucoes: {},
      sequencia: { fps: 30 }, takes: opts.takes || [], lixo: opts.lixo || []
    },
    dir: opts.dir, evento: opts.evento || "Evento",
    manifesto: opts.manifesto, memPath: opts.memPath || (opts.dir + "/vibe_projeto.json"),
    eventoId: opts.eventoId, seqNome: opts.seqNome || "SEQ",
    procedencia: { tipo: "local", rotulo: "deste projeto", detalhe: opts.dir }
  };
}

test("unificar: duas fontes com o MESMO take (mesma mídia, mesmo in/out) entram uma vez só", function () {
  var unificar = carregarTakes();
  var f1 = fonte({
    dir: "F:/biblioteca/Formatura Monica", evento: "Formatura",
    manifesto: "F:/biblioteca/Formatura Monica/ACERVO_formatura_manifest.json",
    eventoId: "evt1",
    originais: { P1: "F:/ev/P1.MOV" },
    takes: [{ src: "P1", in: 0, out: 2, pilha: "ouro" }]
  });
  // pasta DUPLICADA da biblioteca (NFC vs NFD pré-26c2cf0): src e eventoId
  // diferentes, mas a MESMA mídia original e o MESMO trecho.
  var f2 = fonte({
    dir: "F:/biblioteca/Formatura Monica (2)", evento: "Formatura",
    manifesto: "F:/biblioteca/Formatura Monica (2)/ACERVO_formatura_manifest.json",
    eventoId: "evt2",
    originais: { Q1: "F:/ev/P1.MOV" },
    takes: [{ src: "Q1", in: 0, out: 2, pilha: "ouro" }]
  });

  var juntos = unificar([f1, f2], null, null);

  assert.equal(juntos.length, 1, "o mesmo take entrou " + juntos.length + " vez(es)");
});

test("unificar: takes distintos legítimos (mesma mídia, in/out diferentes) NUNCA se perdem", function () {
  var unificar = carregarTakes();
  var f1 = fonte({
    dir: "F:/biblioteca/A", evento: "Evento", eventoId: "evt1",
    manifesto: "F:/biblioteca/A/ACERVO_x_manifest.json",
    originais: { P1: "F:/ev/P1.MOV" },
    takes: [{ src: "P1", in: 0, out: 2, pilha: "ouro" }]
  });
  var f2 = fonte({
    dir: "F:/biblioteca/B", evento: "Evento", eventoId: "evt2",
    manifesto: "F:/biblioteca/B/ACERVO_y_manifest.json",
    originais: { Q1: "F:/ev/P1.MOV" },
    takes: [{ src: "Q1", in: 5, out: 8, pilha: "ouro" }]
  });

  var juntos = unificar([f1, f2], null, null);

  assert.equal(juntos.length, 2, "take distinto legítimo foi perdido na dedup");
});

test("unificar: a MESMA fonte repetida (dois eventos apontando pro mesmo manifesto) não duplica", function () {
  var unificar = carregarTakes();
  var man = {
    dir: "F:/biblioteca/A", evento: "Evento", eventoId: "evt1",
    manifesto: "F:/biblioteca/A/ACERVO_x_manifest.json",
    originais: { P1: "F:/ev/P1.MOV", P2: "F:/ev/P2.MOV" },
    takes: [{ src: "P1", in: 0, out: 2, pilha: "ouro" },
            { src: "P2", in: 0, out: 3, pilha: "variacao" }]
  };
  var f1 = fonte(man);
  var f2 = fonte(man);

  var juntos = unificar([f1, f2], null, null);

  assert.equal(juntos.length, 2, "fonte idêntica duplicou os takes em vez de ignorar a repetição");
});
