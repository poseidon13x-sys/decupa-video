"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var DOCK = path.join(__dirname, "..", "js", "v4", "dock.js");

test("popupDireto abre antes do runner e permite chrome 100% custom", function () {
  var fonte = fs.readFileSync(DOCK, "utf8");
  var direto = fonte.indexOf("def.popupDireto && def.popup");
  var ocupa = fonte.indexOf("rodando[id] = true");
  assert.ok(direto >= 0, "falta a exceção popupDireto");
  assert.ok(ocupa >= 0 && direto < ocupa,
    "o formulário precisa abrir antes de marcar a ferramenta como rodando");
  assert.match(fonte, /def\.semCabecalhoPopup/);
  assert.match(fonte, /def\.semRodapePopup/);
});

var vm = require("node:vm");
var NARRACAO = path.join(__dirname, "..", "js", "v4", "narracao.js");

function carregarNarracao() {
  var chamadas = { eval: [], toasts: [], custos: [], writes: 0 };
  var VIBE = {
    env: {
      isCEP: false,
      fs: {
        existsSync: function () { return false; },
        mkdirSync: function () {},
        writeFileSync: function () { chamadas.writes++; }
      },
      join: function () {
        return Array.prototype.join.call(arguments, "/").replace(/\/+/g, "/")
          .replace("C:/", "C:/");
      }
    },
    config: { TMP: "C:/tmp" },
    ui: {
      h: function () { return {}; },
      sliderVivo: function () {},
      toast: function (msg, tipo) { chamadas.toasts.push([msg, tipo]); }
    },
    icons: { svg: function () { return ""; } },
    ponte: {
      pastaTrabalho: function () { return "C:/mock"; },
      evalJsx: function (fn, args) {
        chamadas.eval.push([fn, args]);
        return Promise.resolve('OK {"track":1,"inicio":12.48}');
      }
    },
    eleven: {
      formatoInfo: function (id) {
        return { id: id, ext: "wav", pcm: true, sampleRate: 44100 };
      },
      gerar: function () {
        return Promise.resolve({ mock: true, buffer: null, pcm: true,
          sampleRate: 44100, ext: "wav" });
      },
      pcmParaWav: function () { throw new Error("mock não empacota nem escreve"); },
      listarVozes: function () { return Promise.resolve([]); },
      listarModelos: function () { return Promise.resolve([]); },
      aceitaLanguageCode: function (m) {
        return String((m && m.model_id) || m) === "eleven_turbo_v2_5";
      },
      erroLeigo: function (e) { return String(e.message || e); }
    },
    custos: {
      registrar: function (entrada) { chamadas.custos.push(entrada); }
    },
    acoes: {}
  };
  var storage = {};
  var contexto = {
    window: { VIBE: VIBE },
    document: {},
    localStorage: {
      getItem: function (k) { return storage[k] || null; },
      setItem: function (k, v) { storage[k] = String(v); }
    },
    Promise: Promise,
    JSON: JSON,
    Object: Object,
    Array: Array,
    Number: Number,
    String: String,
    Math: Math,
    Date: Date,
    Error: Error,
    RegExp: RegExp,
    Boolean: Boolean,
    isFinite: isFinite,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout
  };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(NARRACAO, "utf8"), contexto, { filename: NARRACAO });
  return { VIBE: VIBE, chamadas: chamadas };
}

test("ação fixa voz/modelo/formato e declara a exceção popupDireto", function () {
  var c = carregarNarracao();
  var acao = c.VIBE.acoes.narracao;
  assert.equal(acao.popupDireto, true);
  assert.equal(acao.semCabecalhoPopup, true);
  assert.equal(acao.semRodapePopup, true);
  assert.equal(acao.padrao.voiceId, "ZhvtNfP4fmeLOJnPNYAk");
  assert.equal(acao.padrao.modelId, "eleven_multilingual_v2");
  assert.equal(acao.padrao.formato, "pcm_44100");
  assert.equal(acao.padrao.languageCode, "pt");
  assert.equal(acao.padrao.stability, 0.5);
  assert.equal(acao.padrao.similarity_boost, 0.75);
  assert.equal(acao.padrao.style, 0);
});

test("voz de fábrica fica no topo e favoritas adicionais vêm logo depois", function () {
  var c = carregarNarracao();
  var ordenadas = c.VIBE.narracao.ordenarVozes([
    { voice_id: "b", name: "Beta" },
    { voice_id: "a", name: "Alfa" }
  ], ["b"]);
  assert.equal(ordenadas[0].voice_id, "ZhvtNfP4fmeLOJnPNYAk");
  assert.equal(ordenadas[1].voice_id, "b");
  assert.equal(ordenadas[2].voice_id, "a");
});

test("mock não escreve arquivo, simula inserção, confirma e registra caracteres", async function () {
  var c = carregarNarracao();
  var resultado = await c.VIBE.narracao.executar({
    voiceId: "ZhvtNfP4fmeLOJnPNYAk",
    modelId: "eleven_multilingual_v2",
    formato: "pcm_44100",
    languageCode: "pt",
    stability: 0.5,
    similarity_boost: 0.75,
    style: 0
  }, "Ola");
  assert.equal(c.chamadas.writes, 0);
  assert.equal(resultado.caminho, "C:/mock/narracao/narr_001.wav");
  assert.equal(c.chamadas.eval[0][0], "editarInserirNarracao");
  assert.equal(c.chamadas.eval[0][1][0], "C:/mock/narracao/narr_001.wav");
  assert.deepEqual(c.chamadas.toasts[0],
    ["Narração no cursor — Ctrl+Z desfaz", "ok"]);
  assert.equal(c.chamadas.custos[0].ferramenta, "narracao");
  assert.equal(c.chamadas.custos[0].unidade, "chars");
  assert.equal(c.chamadas.custos[0].valor, 3);
  assert.equal(c.chamadas.custos[0].estimado, false);
});

test("catálogo, grupo, ícone e scripts ligam Narração antes do nav", function () {
  var raiz = path.join(__dirname, "..");
  var index = fs.readFileSync(path.join(raiz, "index4.html"), "utf8");
  var nav = fs.readFileSync(path.join(raiz, "js", "v4", "nav.js"), "utf8");
  var livre = fs.readFileSync(path.join(raiz, "js", "v4", "livre.js"), "utf8");
  var icons = fs.readFileSync(path.join(raiz, "js", "v4", "icons.js"), "utf8");
  assert.match(nav, /id: "narracao".*nome: "Narração"/);
  assert.match(livre, /acabamento[\s\S]*"narracao"/);
  assert.match(icons, /narracao:\s*'<path/);
  var ajustes = index.indexOf('src="js/v4/ajustes.js"');
  var eleven = index.indexOf('src="js/v4/eleven.js"');
  var narracao = index.indexOf('src="js/v4/narracao.js"');
  var navScript = index.indexOf('src="js/v4/nav.js"');
  assert.ok(ajustes >= 0 && ajustes < eleven && eleven < narracao && narracao < navScript);
});

test("contagem da tela é a mesma do envio e da cobrança", async function () {
  var fonte = fs.readFileSync(NARRACAO, "utf8");
  assert.doesNotMatch(fonte, /texto\.value\.length/,
    "o contador da tela ainda conta o texto cru");
  assert.match(fonte, /contagem\.textContent = rotuloContagem\(texto\.value\)/,
    "o contador da tela precisa usar a regra única de cobrança");
  assert.match(fonte, /var textoFinal = textoCobravel\(texto\.value\)/,
    "o envio precisa usar a mesma regra única de cobrança");

  var c = carregarNarracao();
  var nar = c.VIBE.narracao;
  var cru = "  Boa noite, pessoal.\n\n  ";
  var aparado = cru.trim();

  assert.equal(nar.textoCobravel(cru), aparado);
  assert.equal(nar.contarCobraveis(cru), aparado.length);
  assert.notEqual(nar.contarCobraveis(cru), cru.length);

  var rotulo = nar.rotuloContagem(cru);
  assert.equal(rotulo, aparado.length + " caracteres ≈ " + aparado.length + " créditos");
  assert.notEqual(rotulo, nar.rotuloContagem(aparado + "   x  "));
  assert.equal(nar.rotuloContagem("a"), "1 caractere ≈ 1 crédito");
  assert.equal(nar.rotuloContagem(""), "0 caracteres ≈ 0 créditos");
  assert.equal(nar.rotuloContagem("Ola"), nar.rotuloContagem("  Ola  "));

  await nar.executar({
    voiceId: "ZhvtNfP4fmeLOJnPNYAk",
    modelId: "eleven_multilingual_v2",
    formato: "pcm_44100",
    languageCode: "pt",
    stability: 0.5,
    similarity_boost: 0.75,
    style: 0
  }, nar.textoCobravel(cru));
  assert.equal(c.chamadas.custos[0].valor, nar.contarCobraveis(cru));

  var fonte = fs.readFileSync(NARRACAO, "utf8");
  assert.doesNotMatch(fonte, /texto\.value\.length/,
    "o contador da tela ainda conta o texto cru");
  assert.match(fonte, /contagem\.textContent = rotuloContagem\(texto\.value\)/,
    "o contador da tela precisa usar a regra única de cobrança");
  assert.match(fonte, /var textoFinal = textoCobravel\(texto\.value\)/,
    "o envio precisa usar a mesma regra única de cobrança");
});

test("falha de chave oferece botão real para abrir Configurações", function () {
  var fonte = fs.readFileSync(NARRACAO, "utf8");
  assert.match(fonte, /Abrir Configurações/);
  assert.match(fonte, /VIBE\.nav\.irAba\("config"\)/);
});
