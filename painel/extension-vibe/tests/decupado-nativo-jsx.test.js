"use strict";

/* O decupado entra reaproveitando o master que JA' esta no projeto.
 *
 * Rota velha (`importarDecupado`): `importFiles(XMEML)` + `consolidateDuplicates()`.
 * O Premiere SEMPRE re-importa a midia citada no XML, entao cada decupagem
 * duplicava TODOS os masters do projeto do editor e a limpeza vinha depois —
 * medido ao vivo 327 -> 302 itens. Sujar e depois limpar, e a limpeza e' aproximada
 * (o proprio repo registra XMEML em que `consolidateDuplicates()` nao fundiu nada:
 * docs/premiere-api-conhecimento.md:417).
 *
 * Rota nativa (`decupadoMontarNativo`): acha o master pela midia (a logica que a
 * MONTAGEM ja usava e que mora em jsx/midia.jsx), cria subclipe em cima dele e
 * planta na track da pilha. Nenhum master novo quando a midia ja' existe.
 *
 * Estes testes RODAM o .jsx num vm com um Premiere de mentira e conferem
 * COMPORTAMENTO: quantos masters existem antes e depois, quantas vezes o
 * `importFiles` foi chamado, e se rodar duas vezes duplica. Nao conferem a
 * existencia da funcao.
 *
 * O que eles NAO podem provar (precisa de host): se `setColorLabel` pinta o rotulo
 * certo, se `createSubClip` aceita os ticks como string, o custo real de centenas
 * de subclipes e se o formato da sequencia sai igual ao do XMEML.
 */

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var os = require("node:os");
var path = require("node:path");
var vm = require("node:vm");

var COLETAR = path.join(__dirname, "..", "..", "jsx", "coletar.jsx");
var MIDIA = path.join(__dirname, "..", "..", "jsx", "midia.jsx");
var PONTE = path.join(__dirname, "..", "js", "v4", "ponte.js");

// --------------------------------------------------------------- Premiere falso
// Um ProjectItem: `media` != "" e' um master/subclipe; type 2 e' bin.
// `children` precisa aceitar INDICE (midia.jsx anda a arvore com children[i]) e
// `numItems` — como no host.
function item(proj, nome, media, ehBin) {
  var it = {
    _proj: proj,
    name: nome,
    type: ehBin ? 2 : 1,
    media: media || "",
    corLabel: null,
    subclipeDe: null,
    _filhos: [],
    getMediaPath: function () { return it.media; },
    createBin: function (n) {
      var b = item(proj, n, "", true);
      it._filhos.push(b);
      proj.bins.push(b);
      return b;
    },
    createSubClip: function (n, t0, t1, hard, takeVideo, takeAudio) {
      var sub = item(proj, n, it.media, false);
      sub.subclipeDe = it;
      sub.marcaIn = t0;
      sub.marcaOut = t1;
      sub.takeVideo = takeVideo;
      sub.takeAudio = takeAudio;
      proj.subclipes.push(sub);
      proj.raiz._filhos.push(sub);          // createSubClip larga no root
      return sub;
    },
    setColorLabel: function (n) { it.corLabel = n; proj.pintados.push({ item: it, cor: n }); },
    moveBin: function (destino) {
      function tirar(de) {
        for (var i = 0; i < de._filhos.length; i++) {
          if (de._filhos[i] === it) { de._filhos.splice(i, 1); return true; }
          if (tirar(de._filhos[i])) { return true; }
        }
        return false;
      }
      tirar(proj.raiz);
      destino._filhos.push(it);
    }
  };
  Object.defineProperty(it, "children", {
    get: function () {
      var arr = it._filhos.slice();
      arr.numItems = arr.length;
      return arr;
    }
  });
  return it;
}

function projeto(midiasExistentes) {
  var proj = {
    subclipes: [], bins: [], importados: [], importChamadas: 0,
    consolidou: 0, sequenciasCriadas: [], plantios: [], pintados: [],
    recusarSettings: false
  };
  var raiz = item(proj, "root", "", true);
  proj.raiz = raiz;

  // masters que o projeto do editor JA' tem
  (midiasExistentes || []).forEach(function (m, i) {
    raiz._filhos.push(item(proj, "MASTER_" + i, m, false));
  });

  var seqs = [];
  seqs.numSequences = 0;
  var app = {
    project: {
      rootItem: raiz,
      sequences: seqs,
      activeSequence: null,
      importFiles: function (arqs, supUI, alvo, num) {
        proj.importChamadas++;
        for (var i = 0; i < arqs.length; i++) {
          proj.importados.push(arqs[i]);
          (alvo || raiz)._filhos.push(
            item(proj, String(arqs[i]).split("/").pop(), arqs[i], false));
        }
        return true;
      },
      consolidateDuplicates: function () { proj.consolidou++; },
      createNewSequence: function (nome) {
        var seq = sequencia(nome, proj);
        seqs.push(seq);
        seqs.numSequences = seqs.length;
        app.project.activeSequence = seq;
        proj.sequenciasCriadas.push(nome);
        return seq;
      }
    }
  };
  proj.app = app;
  return proj;
}

function propMotion(nome, valor) {
  return {
    displayName: nome,
    isTimeVarying: function () { return false; },
    getValue: function () { return valor; },
    setValue: function (novo) { valor = novo; }
  };
}

function clipePlantado(pi, s) {
  var escala = propMotion("Scale", 100);
  var rotacao = propMotion("Rotation", 0);
  var posicao = propMotion("Position", [0.5, 0.5]);
  var propriedades = [escala, rotacao, posicao];
  propriedades.numItems = propriedades.length;
  var componentes = [{ matchName: "AE.ADBE Motion", displayName: "Motion",
                        properties: propriedades }];
  componentes.numItems = componentes.length;
  return { projectItem: pi, start: { seconds: s }, components: componentes,
           _motion: { escala: escala, rotacao: rotacao, posicao: posicao } };
}

function faixa(proj, idx) {
  var clips = [];
  clips.numItems = 0;
  return {
    clips: clips,
    isLocked: function () { return false; },
    overwriteClip: function (pi, quando) {
      var s = typeof quando === "number" ? quando : quando.seconds;
      var plantado = clipePlantado(pi, s);
      clips.push(plantado);
      clips.numItems = clips.length;
      proj.plantios.push({ track: idx, pos: s, item: pi, clip: plantado });
    }
  };
}

function sequencia(nome, proj) {
  var tracks = [];
  for (var t = 0; t < 8; t++) { tracks.push(faixa(proj, t)); }
  tracks.numTracks = tracks.length;
  var audio = [];
  for (var a = 0; a < 8; a++) { audio.push(faixa(proj, 100 + a)); }
  audio.numTracks = audio.length;
  var settings = {
    videoFrameWidth: 1920,
    videoFrameHeight: 1080,
    videoPixelAspectRatio: 1,
    videoFrameRate: { ticks: String(Math.round(254016000000 / 23.976)) }
  };
  return {
    name: nome,
    sequenceID: "seq-" + (proj.sequenciasCriadas.length + 1),
    videoTracks: tracks,
    audioTracks: audio,
    projectItem: item(proj, nome, "", false),
    getSettings: function () {
      return {
        videoFrameWidth: settings.videoFrameWidth,
        videoFrameHeight: settings.videoFrameHeight,
        videoPixelAspectRatio: settings.videoPixelAspectRatio,
        videoFrameRate: { ticks: settings.videoFrameRate.ticks }
      };
    },
    setSettings: function (novos) {
      if (!proj.recusarSettings) { settings = novos; }
    }
  };
}

// conta masters: item com midia que NAO e' subclipe
function masters(proj) {
  var vistos = {}, n = 0;
  function andar(it) {
    if (it.media && !it.subclipeDe) {
      if (!vistos[it.media]) { vistos[it.media] = 0; }
      vistos[it.media]++; n++;
    }
    for (var i = 0; i < it._filhos.length; i++) { andar(it._filhos[i]); }
  }
  andar(proj.raiz);
  return { total: n, porMidia: vistos };
}

function totalItens(proj) {
  var n = 0;
  function andar(it) {
    for (var i = 0; i < it._filhos.length; i++) { n++; andar(it._filhos[i]); }
  }
  andar(proj.raiz);
  return n;
}

// ------------------------------------------------------------------ carregar jsx
// `#target premierepro` e `#include` sao diretivas do PRE-PROCESSADOR do
// ExtendScript, consumidas antes do parse. Node ve `#target` como campo privado de
// classe e recusa o arquivo, entao o harness faz o mesmo que o host: tira as
// diretivas antes de avaliar.
function fonteJsx(arquivo) {
  return fs.readFileSync(arquivo, "utf8")
    .replace(/^[ \t]*#(target|include|includepath|script|strict|engine)\b[^\n]*/gm, "");
}

function carregar(proj) {
  var glob = {};
  var ctx = {
    $: { global: glob, writeln: function () {} },
    app: proj.app,
    File: function (p) {
      this.exists = fs.existsSync(String(p));
      var self = this;
      this.open = function () { self._txt = fs.readFileSync(String(p), "utf8"); return true; };
      this.read = function () { return self._txt; };
      this.close = function () {};
    },
    // Time do host: `ticks` e' String e manda em `seconds` (o plano posiciona por
    // frame, entao a conversao precisa ser de verdade pro teste medir posicao).
    Time: function () {
      var self = this;
      self.seconds = 0;
      Object.defineProperty(self, "ticks", {
        get: function () { return String(Math.round(self.seconds * 254016000000)); },
        set: function (v) { self.seconds = Number(v) / 254016000000; }
      });
    },
    ProjectItemType: { BIN: 2 },
    qe: null,
    Object: Object, Array: Array, Number: Number, String: String, Math: Math,
    Date: Date, Error: Error, RegExp: RegExp, Boolean: Boolean, JSON: undefined,
    parseFloat: parseFloat, parseInt: parseInt, isNaN: isNaN, isFinite: isFinite,
    eval: eval
  };
  ctx.$.global = glob;
  vm.createContext(ctx);
  // a ponte carrega midia.jsx antes; o teste faz o mesmo
  vm.runInContext(fonteJsx(MIDIA), ctx, { filename: MIDIA });
  vm.runInContext(fonteJsx(COLETAR), ctx, { filename: COLETAR });
  proj._glob = glob;
  return ctx.$.global.decupadoMontarNativo;
}

var tmpN = 0;
function gravarPlano(plano) {
  var p = path.join(os.tmpdir(), "vibe-plano-" + process.pid + "-" + (++tmpN) + ".json");
  fs.writeFileSync(p, JSON.stringify(plano), "utf8");
  return p;
}

// midia.jsx só aceita o ProjectItem quando o caminho que o Premiere devolveu
// EXISTE no disco (proteção real: item continua cadastrado depois que o HD muda).
// Então a mídia do teste é arquivo de verdade, e o resolvedor roda inteiro.
var MIDIA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-midia-"));
function midiaReal(nome) {
  var p = path.join(MIDIA_DIR, nome);
  fs.writeFileSync(p, "x", "utf8");
  return p.replace(/\\/g, "/");
}
function midiaFantasma(nome) {
  return path.join(MIDIA_DIR, "nao-existe", nome).replace(/\\/g, "/");
}

function plano(midias, itensPorPilha, nome) {
  var pilhas = ["lixo", "duvida", "variacao", "ouro"];
  var labels = { lixo: "Rose", duvida: "Cerulean", variacao: "Magenta", ouro: "Lavender" };
  return {
    versao: 1,
    seq: { nome: nome || "DECUPADO_OURO", fps: 29.97, w: 1920, h: 1080 },
    midias: midias,
    video: pilhas.map(function (p) {
      var itens = (itensPorPilha[p] || []);
      return { pilha: p, label: labels[p], dur_f: 0, itens: itens };
    }),
    audio: []
  };
}

function take(orig, inS, outS, startF, durF, nome) {
  return { orig: orig, nome: nome || orig.split("/").pop(), "in": inS, out: outS,
           in_f: Math.round(inS * 29.97), out_f: Math.round(outS * 29.97),
           start_f: startF, dur_f: durF };
}

// =========================================================================== //
test("midia JA' no projeto: nenhum master novo, nenhum importFiles, subclipe no master existente", function () {
  var a = midiaReal("A.MOV"), b = midiaReal("B.MOV");
  var proj = projeto([a, b]);
  var antes = masters(proj);
  var fn = carregar(proj);
  assert.equal(typeof fn, "function", "decupadoMontarNativo nao existe em coletar.jsx");

  var p = gravarPlano(plano([a, b], {
    ouro: [take(a, 1, 3, 0, 60), take(b, 0.5, 2.5, 60, 60)],
    lixo: [take(a, 10, 11, 0, 30)]
  }));
  var r = fn(p, "1", "");

  assert.match(r, /^OK/, "montagem nativa falhou: " + r);
  var depois = masters(proj);
  assert.equal(depois.total, antes.total, "criou master novo com a midia ja' no projeto");
  assert.equal(proj.importChamadas, 0, "chamou importFiles com a midia ja' no projeto");
  assert.equal(proj.consolidou, 0, "chamou consolidateDuplicates: ainda limpa depois de sujar");
  // 3 takes -> 3 subclipes, todos apontando pro master que ja' existia
  assert.equal(proj.subclipes.length, 3);
  proj.subclipes.forEach(function (s) {
    assert.ok(s.subclipeDe, "o que entrou nao e' subclipe");
    assert.ok(s.subclipeDe.name.indexOf("MASTER_") === 0,
      "o subclipe nasceu de um master novo, nao do que o projeto tinha");
  });
});

test("cada pilha entra na SUA track, na posicao em frames que o plano manda", function () {
  var a = midiaReal("pilhas.MOV");
  var proj = projeto([a]);
  var fn = carregar(proj);
  var p = gravarPlano(plano([a], {
    lixo: [take(a, 0, 1, 0, 30)],
    ouro: [take(a, 5, 6, 0, 30), take(a, 7, 8, 30, 30)]
  }));
  assert.match(fn(p, "0", ""), /^OK/);
  var porTrack = {};
  proj.plantios.forEach(function (x) {
    porTrack[x.track] = (porTrack[x.track] || []).concat([x.pos]);
  });
  assert.equal(porTrack[0].length, 1, "lixo nao caiu em V1");
  assert.equal(porTrack[3].length, 2, "ouro nao caiu em V4");
  assert.equal(porTrack[1], undefined);
  assert.equal(porTrack[2], undefined);
  // start_f 0 e 30 a 29.97 fps
  assert.ok(Math.abs(porTrack[3][0] - 0) < 1e-6);
  assert.ok(Math.abs(porTrack[3][1] - 30 / 29.97) < 1e-6, "2o take do ouro fora do frame 30");
});

test("plano com enquadramento cai no XMEML antes de criar qualquer artefato", function () {
  var a = midiaReal("vertical.MOV");
  var proj = projeto([a]);
  var fn = carregar(proj);
  var antes = totalItens(proj);
  var itemPlano = take(a, 0, 1, 0, 30);
  itemPlano.enquadramento = {
    politica: "ajustar", aplicar: true,
    escala: 56.25, rotacao: -90,
    larguraExibida: 2160, alturaExibida: 3840,
    proveniencia: "manual", degradado: false
  };
  var p = gravarPlano(plano([a], { ouro: [itemPlano] }));
  var r = fn(p, "0", "");

  assert.match(r, /^ERRO.*XMEML/i, r);
  assert.equal(proj.sequenciasCriadas.length, 0, "criou sequência antes do fallback");
  assert.equal(proj.subclipes.length, 0, "criou subclipe antes do fallback");
  assert.equal(proj.plantios.length, 0, "plantou TrackItem antes do fallback");
  assert.equal(proj.importChamadas, 0, "importou mídia antes do fallback");
  assert.equal(totalItens(proj), antes, "o fallback deixou resíduo no projeto");
});

test("sequencia que recusa geometria ou fps nao recebe takes nem finge sucesso", function () {
  var a = midiaReal("formato.MOV");
  var proj = projeto([a]);
  proj.recusarSettings = true; // simula o Mac mantendo o preset 1920x1080 @ 23,976
  var fn = carregar(proj);
  var p = gravarPlano(plano([a], {
    ouro: [take(a, 0, 1, 0, 30)]
  }));
  var dados = JSON.parse(fs.readFileSync(p, "utf8"));
  dados.seq = { nome: "DECUPADO_OURO", fps: 29.97, w: 3840, h: 2160 };
  fs.writeFileSync(p, JSON.stringify(dados), "utf8");

  var r = fn(p, "1", "");
  assert.match(r, /^ERRO/, "aceitou o preset errado: " + r);
  assert.equal(proj.plantios.length, 0, "plantou takes na cadencia errada");
  assert.match(String(proj.app.project.sequences[0].name), /\[DECUPA\.VIDEO FALHOU\]/,
    "a sequencia fora do formato continua parecendo uma entrega valida");
});

test("midia FORA do projeto mas NO DISCO: importa o arquivo UMA vez, nao uma por take", function () {
  var a = midiaReal("importar.MOV");
  var proj = projeto([]);                       // projeto vazio
  var fn = carregar(proj);
  var p = gravarPlano(plano([a], {
    ouro: [take(a, 1, 2, 0, 30), take(a, 3, 4, 30, 30), take(a, 5, 6, 60, 30)]
  }));
  var r = fn(p, "0", "");
  assert.match(r, /^OK/, r);
  assert.equal(proj.importChamadas, 1,
    "importou " + proj.importChamadas + " vezes o mesmo arquivo (3 takes, 1 arquivo)");
  assert.equal(masters(proj).total, 1, "o arquivo entrou mais de uma vez");
  assert.equal(proj.subclipes.length, 3);
  assert.equal(proj.consolidou, 0);
});

test("midia que nao esta em lugar nenhum: relata a falta e nao deixa meio decupado", function () {
  var fantasma = midiaFantasma("sumiu.MOV");
  var proj = projeto([]);
  var fn = carregar(proj);
  var antes = totalItens(proj);
  var p = gravarPlano(plano([fantasma], { ouro: [take(fantasma, 1, 2, 0, 30)] }));
  var r = fn(p, "0", "");
  assert.match(r, /^ERRO/, "aceitou plano com midia que nao existe: " + r);
  assert.match(r, /m[ií]dias/i);
  assert.equal(proj.sequenciasCriadas.length, 0, "criou sequencia antes de conferir a midia");
  assert.equal(proj.subclipes.length, 0);
  assert.equal(totalItens(proj), antes, "deixou lixo no projeto do editor");
});

test("rodar DUAS vezes com a midia no projeto nao cria master nenhum nas duas", function () {
  var a = midiaReal("idem.MOV");
  var proj = projeto([a]);
  var fn = carregar(proj);
  var antes = masters(proj).total;
  var mk = function () {
    return gravarPlano(plano([a], { ouro: [take(a, 1, 2, 0, 30)] }));
  };
  assert.match(fn(mk(), "0", ""), /^OK/);
  var meio = masters(proj).total;
  assert.match(fn(mk(), "0", ""), /^OK/);
  var fim = masters(proj).total;
  assert.equal(meio, antes, "1a rodada criou master");
  assert.equal(fim, antes, "2a rodada criou master");
  assert.equal(proj.importChamadas, 0);
  assert.equal(proj.consolidou, 0);
  // e as duas rodadas viram sequencias DIFERENTES (slot unico), nada sobrescrito
  assert.equal(proj.sequenciasCriadas.length, 2);
  assert.notEqual(proj.sequenciasCriadas[0], proj.sequenciasCriadas[1]);
});

test("a contagem de masters ja' NASCE certa: nunca infla pra depois desinflar (caso 327->302)", function () {
  // 25 masters ja' no projeto (o delta medido ao vivo) + 277 outros itens = 302.
  var midias = [];
  for (var i = 0; i < 25; i++) { midias.push(midiaReal("C" + i + ".MOV")); }
  var proj = projeto(midias);
  for (var j = 0; j < 277; j++) {
    proj.raiz._filhos.push(item(proj, "outro-" + j, "", false));
  }
  assert.equal(totalItens(proj), 302, "cenario base nao tem os 302 itens medidos");
  assert.equal(masters(proj).total, 25);

  var itens = midias.map(function (m, k) { return take(m, 1, 2, k * 30, 30); });
  var fn = carregar(proj);
  var r = fn(gravarPlano(plano(midias, { ouro: itens })), "0", "");
  assert.match(r, /^OK/, r);

  var mastersDepois = masters(proj);
  assert.equal(mastersDepois.total, 25,
    "os 25 masters viraram " + mastersDepois.total + " — a rota nativa duplicou");
  Object.keys(mastersDepois.porMidia).forEach(function (m) {
    assert.equal(mastersDepois.porMidia[m], 1, "master duplicado: " + m);
  });
  assert.equal(proj.importChamadas, 0, "re-importou midia que o projeto ja' tinha");
  assert.equal(proj.consolidou, 0,
    "chamou consolidateDuplicates — a contagem inflou e desinflou de novo");
  // a rota XMEML punha 327 e voltava pra 302 (25 masters a mais); a nativa poe 25
  // subclipes NOVOS e nenhum master — nada a consolidar.
  assert.equal(proj.subclipes.length, 25);
});

test("o plano diz o nome da sequencia e a rota nativa cria UMA sequencia por rodada", function () {
  var a = midiaReal("nome.MOV");
  var proj = projeto([a]);
  var fn = carregar(proj);
  var p = gravarPlano(plano([a], { ouro: [take(a, 1, 2, 0, 30)] }, "DECUPADO_OURO"));
  var r = fn(p, "1", "");
  assert.match(r, /^OK/);
  assert.equal(proj.sequenciasCriadas.length, 1);
  // nome com slot unico, igual a rota XMEML (DECUPADO_OURO_01)
  assert.match(proj.sequenciasCriadas[0], /^DECUPADO_OURO_\d\d$/);
  assert.match(r, /DECUPADO_OURO_\d\d/);
});

test("a cor do rotulo vai pro SUBCLIPE (trackItem nao tem API de label)", function () {
  var a = midiaReal("cor.MOV");
  var proj = projeto([a]);
  var fn = carregar(proj);
  var p = gravarPlano(plano([a], {
    lixo: [take(a, 0, 1, 0, 30)], ouro: [take(a, 5, 6, 0, 30)]
  }));
  assert.match(fn(p, "0", ""), /^OK/);
  assert.equal(proj.pintados.length, 2, "nao pintou os subclipes");
  proj.pintados.forEach(function (x) {
    assert.ok(x.item.subclipeDe, "pintou algo que nao e' subclipe");
    assert.equal(typeof x.cor, "number");
  });
  // pilhas diferentes -> rotulos diferentes
  assert.notEqual(proj.pintados[0].cor, proj.pintados[1].cor);
});

test("host que recusa createSubClip: ERRO e a casca vazia fica MARCADA, nao virando decupado", function () {
  // e' o cenario mais provavel no primeiro aceite ao vivo: a rota nativa depende de
  // createSubClip e a ponte cai no XMEML. A sequencia vazia nao pode ficar com cara
  // de decupado — o painel acha sequencia por PADRAO DE NOME.
  var a = midiaReal("recusa.MOV");
  var proj = projeto([a]);
  var fn = carregar(proj);
  // o master existe, mas o host nao cria subclipe
  proj.raiz._filhos[0].createSubClip = function () { return null; };
  var p = gravarPlano(plano([a], { ouro: [take(a, 1, 2, 0, 30)] }));
  var r = fn(p, "0", "");
  assert.match(r, /^ERRO/, "aceitou um decupado sem take nenhum: " + r);
  assert.equal(proj.subclipes.length, 0);
  assert.equal(proj.plantios.length, 0);
  assert.equal(proj.sequenciasCriadas.length, 1);
  // a sequencia viva foi marcada, entao nao se confunde com o decupado do fallback
  var viva = proj.app.project.sequences[0];
  assert.match(String(viva.name), /\[DECUPA\.VIDEO FALHOU\]/,
    "a casca vazia continua chamada de decupado: " + viva.name);
});

test("plano ausente ou ilegivel devolve ERRO, sem tocar no projeto", function () {
  var proj = projeto([midiaReal("intacto.MOV")]);
  var fn = carregar(proj);
  var antes = totalItens(proj);
  assert.match(fn(path.join(os.tmpdir(), "nao-existe-" + process.pid + ".json"), "0", ""), /^ERRO/);
  var ruim = path.join(os.tmpdir(), "vibe-plano-ruim-" + process.pid + ".json");
  fs.writeFileSync(ruim, "{isto nao e json", "utf8");
  assert.match(fn(ruim, "0", ""), /^ERRO/);
  assert.equal(totalItens(proj), antes);
  assert.equal(proj.sequenciasCriadas.length, 0);
});

test("leitura do plano rejeita JavaScript sem executar o conteúdo", function () {
  var proj = projeto([midiaReal("seguro.MOV")]);
  var fn = carregar(proj);
  var antes = totalItens(proj);
  delete Object.__decupPlanoExecutou;
  var malicioso = path.join(os.tmpdir(), "vibe-plano-js-" + process.pid + ".json");
  fs.writeFileSync(malicioso,
    '{"versao":1,"seq":{"nome":"X","fps":29.97,"w":1920,"h":1080},' +
    '"midias":[],"video":[],"audio":[],' +
    '"efeito":(Object.__decupPlanoExecutou=1)}', "utf8");

  var r = fn(malicioso, "0", "");
  var executou = Object.__decupPlanoExecutou;
  delete Object.__decupPlanoExecutou;

  assert.match(r, /^ERRO/, r);
  assert.equal(executou, undefined,
    "o leitor executou JavaScript embutido no _plano.json");
  assert.equal(totalItens(proj), antes);
  assert.equal(proj.sequenciasCriadas.length, 0);
});

test("a ponte prefere o plano nativo e cai no XMEML quando ele nao existe", function () {
  var fonte = fs.readFileSync(PONTE, "utf8");
  assert.match(fonte, /decupadoMontarNativo/,
    "a ponte nao chama a rota nativa — o painel continuaria re-importando XMEML");
  assert.match(fonte, /_plano\.json/, "a ponte nao procura o plano ao lado do XML");
  assert.match(fonte, /importarDecupado/, "a ponte perdeu o fallback XMEML");
});

test("consolidateDuplicates continua na rota XMEML, que segue sendo o fallback", function () {
  var fonte = fs.readFileSync(COLETAR, "utf8");
  // do CORPO da rota nativa pra frente (o cabecalho dela explica o consolidate da
  // rota velha, e o comentario da rota velha cita a nativa: fatiar pelo nome cru
  // pegaria os dois).
  var nativa = fonte.slice(fonte.indexOf("$.global.decupadoMontarNativo ="));
  assert.ok(fonte.indexOf("importarDecupado") >= 0, "a rota XMEML foi removida");
  assert.ok(/consolidateDuplicates/.test(fonte),
    "consolidateDuplicates saiu do arquivo: a rota XMEML ficou sem rede");
  assert.ok(!/consolidateDuplicates/.test(nativa),
    "a rota nativa chama consolidateDuplicates — nao deveria precisar");
});
