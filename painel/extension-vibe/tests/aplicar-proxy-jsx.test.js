"use strict";

// RED focal do Premiere Windows 2070, 23/08/2026.
// O mapa real traz caminhos com "/", mas attachProxy precisa receber o caminho
// nativo que o ExtendScript expõe em File.fsName. No host, os dois ProjectItems
// abaixo tinham canProxy=true; mesmo assim, o caminho cru não anexou o proxy.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var JSX = path.join(__dirname, "..", "..", "jsx", "aplicar_proxy.jsx");
var MAPA = "C:\\Users\\bnt\\AppData\\Local\\Temp\\decupar_work\\" +
  "cf7f18f3-6aaf-469a-91ff-30b136fbdf73\\proxymap_plano.json";
var ORIGINAL_MAPA = "E:/DECUPA-WINDOWS-2070-FIXTURE/e29f780/lote-01/P1054581.MOV";
var PROXY_MAPA = "E:/DECUPA-WINDOWS-2070-FIXTURE/e29f780/lote-01/Proxies/P1054581_Proxy.mov";
var ORIGINAL_HOST = "E:\\DECUPA-WINDOWS-2070-FIXTURE\\e29f780\\lote-01\\P1054581.MOV";
var PROXY_HOST = "E:\\DECUPA-WINDOWS-2070-FIXTURE\\e29f780\\lote-01\\Proxies\\P1054581_Proxy.mov";

function filhos(itens) {
  var lista = itens.slice();
  lista.numItems = lista.length;
  return lista;
}

function projectItem(nodeId, chamadas) {
  var proxyAtual = "";
  return {
    nodeId: nodeId,
    children: filhos([]),
    getMediaPath: function () { return ORIGINAL_HOST; },
    canProxy: function () { return true; },
    hasProxy: function () { return proxyAtual !== ""; },
    getProxyPath: function () { return proxyAtual; },
    attachProxy: function (caminho, isHiRes) {
      chamadas.push({ nodeId: nodeId, caminho: caminho, isHiRes: isHiRes });
      // Contrato focal do comportamento observado no Premiere/Windows:
      // a chamada não lança, mas só materializa o vínculo com path nativo.
      if (caminho === PROXY_HOST && isHiRes === 0) { proxyAtual = caminho; }
    }
  };
}

function carregar() {
  var chamadas = [];
  var itens = [projectItem("000f4251", chamadas), projectItem("000f4253", chamadas)];
  var textoMapa = JSON.stringify([{ original: ORIGINAL_MAPA, proxy: PROXY_MAPA }]);

  function File(caminho) {
    this.caminho = String(caminho);
    this.exists = this.caminho === MAPA || this.caminho === PROXY_MAPA;
    this.fsName = this.caminho === PROXY_MAPA ? PROXY_HOST : this.caminho;
    this.open = function () { return true; };
    this.read = function () { return this.caminho === MAPA ? textoMapa : ""; };
    this.close = function () {};
  }

  var glob = {};
  var ctx = {
    $: { global: glob },
    app: { project: { rootItem: { children: filhos(itens) } } },
    File: File
  };
  vm.createContext(ctx);
  var fonte = fs.readFileSync(JSX, "utf8")
    .replace(/^[ \t]*#(target|include|includepath|script|strict|engine)\b[^\n]*/gm, "");
  vm.runInContext(fonte, ctx, { filename: JSX });
  return { anexar: glob.anexarProxies, chamadas: chamadas, itens: itens };
}

test("Windows 2070: anexa o proxy existente aos 2 ProjectItems pelo File.fsName", function () {
  var amb = carregar();
  var resposta = amb.anexar(MAPA);

  assert.equal(resposta,
    "OK: proxies anexados=2 de 2 tentativas; ja_tinha=0; falharam=0");
  assert.deepEqual(amb.chamadas, [
    { nodeId: "000f4251", caminho: PROXY_HOST, isHiRes: 0 },
    { nodeId: "000f4253", caminho: PROXY_HOST, isHiRes: 0 }
  ]);
  assert.equal(amb.itens[0].hasProxy(), true);
  assert.equal(amb.itens[1].hasProxy(), true);
});
