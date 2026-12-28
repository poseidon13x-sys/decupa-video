"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");
var H = require("./_carregar-vibe");

var hostSource = fs.readFileSync(path.join(H.RAIZ, "jsx", "gen.jsx"), "utf8");
var ponteSource = fs.readFileSync(path.join(H.V4, "ponte.js"), "utf8");

function respostaOk(bruto) {
  assert.match(String(bruto), /^OK\s+/);
  return JSON.parse(String(bruto).replace(/^OK\s+/, ""));
}
function respostaErro(bruto) {
  assert.match(String(bruto), /^ERRO\s+/);
  return String(bruto).replace(/^ERRO\s+/, "");
}

function carregarHost(opcoes) {
  opcoes = opcoes || {};
  var proxiesAtivos = opcoes.proxiesAtivos === undefined ? 1 : opcoes.proxiesAtivos;
  var falharExport = opcoes.falharExport === true;
  var sistema = opcoes.sistema === undefined ? "Windows 10 Pro" : opcoes.sistema;
  var eventos = [];
  var caminhosExportados = [];
  var estadoProxies = proxiesAtivos;

  var sequence = {
    timebase: "8467200000",
    setPlayerPosition: function (ticks) { eventos.push("posicao:" + ticks); }
  };
  var qeSequence = {
    CTI: { timecode: "00:00:01:00" },
    exportFramePNG: function (timecode, caminho) {
      eventos.push("exportar:" + timecode + ":" + caminho);
      caminhosExportados.push(caminho);
      if (falharExport) { throw new Error("export falhou"); }
    }
  };

  function FileFake(caminho) {
    this.caminho = caminho;
    this.exists = true;
  }

  var sandbox = {
    app: {
      project: { activeSequence: sequence },
      enableQE: function () { eventos.push("qe"); return true; },
      getEnableProxies: function () { eventos.push("ler-proxies:" + estadoProxies); return estadoProxies; },
      setEnableProxies: function (valor) {
        eventos.push("definir-proxies:" + valor);
        estadoProxies = valor;
        return 1;
      }
    },
    qe: { project: { getActiveSequence: function () { return qeSequence; } } },
    File: FileFake,
    $: { sleep: function (ms) { eventos.push("esperar:" + ms); }, os: sistema }
  };

  vm.runInNewContext(hostSource, sandbox, { filename: "gen.jsx" });
  return {
    capturar: sandbox.genCapturar,
    eventos: eventos,
    caminhosExportados: caminhosExportados,
    proxiesAtivos: function () { return estadoProxies; }
  };
}

function carregarCorte(opcoes) {
  opcoes = opcoes || {};
  var duracaoA = opcoes.duracaoA === undefined ? 2000 : opcoes.duracaoA;
  var duracaoB = opcoes.duracaoB === undefined ? 3000 : opcoes.duracaoB;
  var timebase = opcoes.timebase === undefined ? 100 : opcoes.timebase;
  function clip(nome, inicio, fim) {
    return {
      name: nome,
      start: { ticks: String(inicio) },
      end: { ticks: String(fim) },
      isSelected: function () { return true; }
    };
  }
  var clips = [clip("A", 0, duracaoA), clip("B", duracaoA, duracaoA + duracaoB)];
  clips.numItems = clips.length;
  var tracks = [{ clips: clips }];
  tracks.numTracks = tracks.length;
  var sequence = { timebase: String(timebase), videoTracks: tracks };
  var sandbox = { app: { project: { activeSequence: sequence } } };
  vm.runInNewContext(hostSource, sandbox, { filename: "gen.jsx" });
  return { pegarCorte: sandbox.genPegarCorte, amostras: sandbox.genAmostrasTicks };
}

test("captura usa a mídia original e restaura proxies que estavam ativos", function () {
  var host = carregarHost({ proxiesAtivos: 1 });

  respostaOk(host.capturar("254016000000", "C:/frames/in.png"));

  var desligou = host.eventos.indexOf("definir-proxies:0");
  var exportou = host.eventos.findIndex(function (evento) { return evento.indexOf("exportar:") === 0; });
  var religou = host.eventos.lastIndexOf("definir-proxies:1");
  assert.ok(desligou >= 0 && desligou < exportou, "deve desligar proxies antes do export");
  assert.ok(religou > exportou, "deve restaurar proxies depois do export");
  assert.equal(host.proxiesAtivos(), 1);
  assert.match(ponteSource, /fn\.indexOf\("gen"\) === 0[\s\S]*?\/gen\.jsx/);
});

test("captura não altera a preferência quando proxies já estavam desligados", function () {
  var host = carregarHost({ proxiesAtivos: 0 });

  respostaOk(host.capturar("0", "C:/frames/out.png"));

  assert.equal(host.eventos.some(function (evento) { return evento.indexOf("definir-proxies:") === 0; }), false);
  assert.equal(host.proxiesAtivos(), 0);
});

test("captura restaura proxies mesmo quando o export falha", function () {
  var host = carregarHost({ proxiesAtivos: 1, falharExport: true });

  var erro = respostaErro(host.capturar("0", "C:/frames/out.png"));

  assert.match(erro, /export falhou/);
  assert.equal(host.proxiesAtivos(), 1);
  assert.equal(host.eventos[host.eventos.length - 1], "definir-proxies:1");
});

// O QE do Windows só aceita caminho com barra invertida (validado ao vivo 01/08),
// mas no Mac barra invertida não é separador: o export cai fora do lugar.
var BARRA_INVERTIDA = String.fromCharCode(92);

test("no Windows o QE recebe o caminho com barra invertida", function () {
  var host = carregarHost({ sistema: "Windows 10 Pro" });

  var resposta = respostaOk(host.capturar("0", "C:/frames/in.png"));

  assert.equal(host.caminhosExportados[0],
    "C:" + BARRA_INVERTIDA + "frames" + BARRA_INVERTIDA + "in");
  assert.equal(resposta.arquivo, "C:/frames/in.png");
});

test("no Mac o QE recebe o caminho com barra normal", function () {
  var host = carregarHost({ sistema: "Macintosh OS X" });

  var resposta = respostaOk(host.capturar("0", "/Users/edicao/frames/in.png"));

  assert.equal(host.caminhosExportados[0], "/Users/edicao/frames/in");
  assert.equal(host.caminhosExportados[0].indexOf(BARRA_INVERTIDA), -1,
    "barra invertida do Windows não pode vazar para o Mac");
  assert.equal(resposta.arquivo, "/Users/edicao/frames/in.png");
});

test("cut returns three temporal samples per take plus endpoints", function () {
  var host = carregarCorte();
  var resposta = respostaOk(host.pegarCorte());
  assert.deepEqual(resposta.clipA.amostras, ["800", "1400", "1900"]);
  assert.deepEqual(resposta.clipB.amostras, ["2000", "2600", "3200"]);
  assert.equal(resposta.clipA.ticks, "1900");
  assert.equal(resposta.clipB.ticks, "2000");
});

test("cut with 1 frame per side returns only the frames adjacent to the cut", function () {
  var host = carregarCorte();
  var resposta = respostaOk(host.pegarCorte(1));
  assert.deepEqual(resposta.clipA.amostras, ["1900"]);
  assert.deepEqual(resposta.clipB.amostras, ["2000"]);
  assert.equal(resposta.clipA.ticks, "1900");
  assert.equal(resposta.clipB.ticks, "2000");
});

test("cut with 2 frames per side keeps the cut-adjacent frame in the expected position", function () {
  var host = carregarCorte();
  var resposta = respostaOk(host.pegarCorte(2));
  assert.deepEqual(resposta.clipA.amostras, ["1400", "1900"]);
  assert.deepEqual(resposta.clipB.amostras, ["2000", "2600"]);
});

test("invalid frame counts fall back to the default of 3", function () {
  var host = carregarCorte();
  [undefined, 0, -1, 99, "abc"].forEach(function (quantos) {
    var resposta = respostaOk(host.pegarCorte(quantos));
    assert.equal(resposta.clipA.amostras.length, 3, "quantos=" + quantos);
    assert.equal(resposta.clipB.amostras.length, 3, "quantos=" + quantos);
  });
});

test("short-clip samples stay inside clip and do not duplicate ticks", function () {
  var host = carregarCorte({ duracaoA: 500, duracaoB: 500, timebase: 100 });
  var a = Array.from(host.amostras({ start: { ticks: "0" }, end: { ticks: "500" } }, "in", 100));
  var b = Array.from(host.amostras({ start: { ticks: "500" }, end: { ticks: "1000" } }, "out", 100));
  assert.ok(a.every(function (ticks) { return Number(ticks) >= 0 && Number(ticks) < 500; }));
  assert.ok(b.every(function (ticks) { return Number(ticks) >= 500 && Number(ticks) < 1000; }));
  assert.equal(new Set(a).size, a.length);
  assert.equal(new Set(b).size, b.length);
});
