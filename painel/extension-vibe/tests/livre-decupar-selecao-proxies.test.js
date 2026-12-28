"use strict";
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

function helperDaLivre() {
  var src = fs.readFileSync(path.join(__dirname, "..", "js", "v4", "livre.js"), "utf8");
  var inicio = src.indexOf("function _dsProxiesSelecao");
  var assinatura = "VIBE.prepararProxiesDecupSel = _dsProxiesSelecao;";
  var fim = src.indexOf(assinatura, inicio) + assinatura.length;
  return { src: src, trecho: src.slice(inicio, fim) };
}

function clip(original, itemId, t0, proxy) {
  var ticks = String(Math.round(t0 * 1000));
  return {
    orig: original, proxy: proxy || "", id: "projeto-" + original,
    itemId: itemId, track: 0, t0: t0, t1: t0 + 2,
    fingerprint: {
      track: 0, timelineInTicks: ticks, timelineOutTicks: ticks + "-fim",
      mediaInTicks: ticks + "-in", mediaOutTicks: ticks + "-out"
    }
  };
}

function foto(clips) { return { sequenceGuid: "seq-1", clips: clips }; }

test("D31: proxies ao lado usam os pares exatos do motor e o anexador de caminho pronto", function () {
  var src = helperDaLivre().src;
  var inicio = src.indexOf("function _dsProxiesSelecao");
  var fim = src.indexOf("VIBE.prepararProxiesDecupSel", inicio);
  var gate = src.slice(inicio, fim);
  assert.ok(gate.indexOf("r.pares") >= 0, "o retorno do motor não pode virar só uma contagem");
  assert.ok(gate.indexOf("anexarProxiesDePares") >= 0,
    "CLIP↔SUB precisa do anexador que recebe o caminho pronto");
  var antesDeGerar = gate.slice(0, gate.indexOf("/proxies/gerar.py"));
  assert.equal(antesDeGerar.indexOf('evalJsx("proxAnexarCaminhos"'), -1,
    "antes de gerar, não pode procurar novamente por nome/regex");
  assert.ok(gate.indexOf("anexei ") >= 0 && gate.indexOf("pasta ao lado") >= 0);
});

test("D31: anexo parcial conta pares, e gera somente o original que continuou sem proxy", async function () {
  var A = "F:/SONY/CLIP/C0001.MXF", B = "F:/SONY/CLIP/C0002.MXF";
  var PA = "F:/SONY/SUB/C0001S03.MXF", PB = "F:/SONY/SUB/C0002S03.MXF";
  var inicial = foto([clip(A, "take-a1", 1, ""), clip(A, "take-a2", 4, ""), clip(B, "take-b", 7, "")]);
  var depois = foto([clip(A, "take-a1", 1, PA), clip(A, "take-a2", 4, PA), clip(B, "take-b", 7, "")]);
  var final = foto([clip(A, "take-a1", 1, PA), clip(A, "take-a2", 4, PA), clip(B, "take-b", 7, PB)]);
  var anexados = [], textos = [], modal = null, listaGerada = "", leituras = 0;
  var VIBE = { ui: { modal: function (opcoes) { modal = opcoes; } }, ponte: {
    BRAIN: "C:/DECUPA/brain", JSX: "C:/DECUPA/jsx",
    corrente: { proxiesCamera: function () {
      return Promise.resolve({ pares: [
        { original: A, proxy: PA, via: "sony_sub" },
        { original: B, proxy: PB, via: "sony_sub" }
      ] });
    } },
    anexarProxiesDePares: function (pares) {
      anexados = pares; return Promise.resolve({ anexados: 1, falharam: 1 });
    },
    evalJsx: function (nome) {
      if (nome === "livreDecupSelPreparar") {
        leituras++;
        return Promise.resolve("OK " + JSON.stringify(leituras === 1 ? depois : final));
      }
      if (nome === "proxAnexarCaminhos") {
        return Promise.resolve('OK {"anexados":1,"falhou":0,"semArquivo":0}');
      }
      return Promise.reject(new Error("chamada inesperada: " + nome));
    },
    gravarTmp: function (_nome, conteudo) { listaGerada = String(conteudo); return "C:/tmp/lista.txt"; },
    removerTmp: function () {},
    rodarPython: function () { return Promise.resolve({ resumo: { falhas: [] } }); }
  } };
  var ctx = { VIBE: VIBE, window: { VIBE: VIBE }, ui: VIBE.ui,
    Promise: Promise, JSON: JSON,
    Object: Object, Array: Array, Number: Number, String: String, Error: Error,
    Math: Math, RegExp: RegExp, Date: Date, isFinite: isFinite,
    setTimeout: setTimeout, clearTimeout: clearTimeout };
  vm.createContext(ctx);
  vm.runInContext('var _dsParseOkJson = function (r) { return JSON.parse(String(r).replace(/^OK\\s*/, "")); };' +
    helperDaLivre().trecho, ctx);

  var pronto = VIBE.prepararProxiesDecupSel(inicial, function (_k, _n, texto) {
    textos.push(String(texto));
  });
  for (var i = 0; i < 4 && !modal; i++) { await new Promise(function (r) { setImmediate(r); }); }
  assert.ok(modal, "o par que falhou precisa cair no modal existente");
  assert.equal(anexados.length, 2, "os dois pares exatos foram tentados");
  assert.ok(textos.indexOf("anexei 1 proxy que já estava na pasta ao lado") >= 0,
    textos.join(" | "));
  assert.ok(modal.corpo.indexOf("1 clipe selecionado ainda não tem proxy") >= 0, modal.corpo);
  modal.aoOk();
  var resultado = await pronto;
  assert.equal(listaGerada, B, "somente o original que continuou sem proxy é gerado");
  assert.equal(resultado.clips[2].proxy, PB);
});
