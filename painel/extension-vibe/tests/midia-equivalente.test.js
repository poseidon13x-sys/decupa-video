"use strict";
/* midia.jsx — identidade do bruto SEM importar (A4, 26/08): o caminho pedido
   (K:/wp7e-dest/P1054686.MOV, cópia do backup) não está no projeto, mas há
   item com o MESMO nome de arquivo e o MESMO tamanho em bytes → é ele; só se
   importa quando não há equivalente. Subclipes do mesmo master não quebram
   mais a unicidade do nome (contam um caminho só). */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var raiz = require("./_carregar-vibe.js");
var MIDIA_JSX = path.join(raiz.RAIZ, "jsx", "midia.jsx");

function projeto(arquivos, itens) {
  // arquivos: {caminho: bytes} (o «disco»); itens: [{name, path, filhos?}] no root
  var importados = [];
  function bin(nome, filhos) {
    var b = { name: nome, children: colecao(filhos || []) };
    b.createBin = function (n) { var nb = bin(n, []); b.children._itens.push(nb); return nb; };
    return b;
  }
  function colecao(lista) {
    var out = { _itens: lista };
    Object.defineProperty(out, "numItems", { get: function () { return lista.length; } });
    for (var i = 0; i < 64; i++) { (function (k) { Object.defineProperty(out, k, { get: function () { return lista[k]; } }); })(i); }
    return out;
  }
  function clipe(nome, caminho) {
    return { name: nome, nodeId: "n-" + nome + "-" + caminho, children: colecao([]), getMediaPath: function () { return caminho; } };
  }
  var root = bin("root", []);
  (itens || []).forEach(function (it) { root.children._itens.push(clipe(it.name, it.path)); });
  var ctx = {
    console: console, $: { global: {}, writeln: function () {} },
    File: function (p) { var c = String(p).replace(/\\/g, "/"); this.exists = Object.prototype.hasOwnProperty.call(arquivos, c); this.length = this.exists ? arquivos[c] : 0; },
    app: { project: { rootItem: root, importFiles: function (lista, sup, alvo) {
      lista.forEach(function (p) { importados.push(p); alvo.children._itens.push(clipe(p.split("/").pop(), p)); });
      return true;
    } } }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(MIDIA_JSX, "utf8"), ctx, { filename: MIDIA_JSX });
  return { ctx: ctx, importados: importados, root: root };
}
var G = "G:/evento exemplo/1/P1054686.MOV", K = "K:/wp7e-dest/P1054686.MOV";

test("mesmo nome e mesmo tamanho em outro drive → usa o item do projeto, sem importar", function () {
  var arquivos = {}; arquivos[G] = 123456789; arquivos[K] = 123456789;
  var p = projeto(arquivos, [{ name: "P1054686.MOV", path: G }]);
  var r = p.ctx.midiaAcharOuImportar(K, "DECUPAGEM/IMPORTADOS", p.ctx.midiaCriarSessao());
  assert.ok(r.item && r.item.getMediaPath() === G, "o item de G: é o mesmo bruto");
  assert.equal(r.final, G);
  assert.match(r.origem, /mesmo nome e tamanho/);
  assert.deepEqual(p.importados, [], "nada importado");
});

test("subclipes do master não quebram a unicidade do nome (antes cada subclipe forçava a importação em duplicata)", function () {
  var arquivos = {}; arquivos[G] = 5000; arquivos[K] = 5000;
  var p = projeto(arquivos, [{ name: "P1054686.MOV", path: G },
    { name: "P1054686 ▸ FALA 1 [DECUPA-FALA:x] V 1", path: G }, { name: "P1054686 ▸ FALA 1 [DECUPA-FALA:x] A 1", path: G }]);
  var idx = p.ctx._midiaIndexar();
  assert.equal(idx.baseContagem["p1054686.mov"], 1, "três itens, um caminho: conta 1");
  var r = p.ctx.midiaAcharOuImportar(K, "DECUPAGEM/IMPORTADOS", p.ctx.midiaCriarSessao());
  assert.equal(r.final, G); assert.deepEqual(p.importados, []);
  assert.equal(r.item.name, "P1054686.MOV", "o master, não um subclipe");
});

test("mesmo nome mas tamanho diferente (outro cartão) → importa o pedido, não confunde", function () {
  var arquivos = {}; arquivos[G] = 5000; arquivos[K] = 7777;
  var p = projeto(arquivos, [{ name: "P1054686.MOV", path: G }]);
  var r = p.ctx.midiaAcharOuImportar(K, "DECUPAGEM/IMPORTADOS", p.ctx.midiaCriarSessao());
  assert.deepEqual(p.importados, [K]);
  assert.equal(r.final, K); assert.ok(r.item && r.item.getMediaPath() === K);
});

test("dois itens com o mesmo nome e tamanhos diferentes → escolhe o do tamanho igual ao pedido", function () {
  var A = "F:/cartao1/C0001.MP4", B = "H:/cartao2/C0001.MP4", pedido = "K:/backup/C0001.MP4";
  var arquivos = {}; arquivos[A] = 100; arquivos[B] = 200; arquivos[pedido] = 200;
  var p = projeto(arquivos, [{ name: "C0001.MP4", path: A }, { name: "C0001.MP4", path: B }]);
  var r = p.ctx.midiaAcharOuImportar(pedido, "DECUPAGEM/IMPORTADOS", p.ctx.midiaCriarSessao());
  assert.equal(r.final, B); assert.deepEqual(p.importados, []);
});

test("pedido offline (HD desligado) → vale o único item com esse nome, como sempre («projeto religado»)", function () {
  var arquivos = {}; arquivos[G] = 5000;
  var p = projeto(arquivos, [{ name: "P1054686.MOV", path: G }]);
  var r = p.ctx.midiaAcharOuImportar(K, "DECUPAGEM/IMPORTADOS", p.ctx.midiaCriarSessao());
  assert.equal(r.final, G); assert.match(r.origem, /offline|religado/); assert.deepEqual(p.importados, []);
  // offline e dois nomes iguais: ambíguo → não adivinha, e o pedido não existe → não importa
  var arquivos2 = {}; arquivos2[G] = 5000; arquivos2["H:/outro/P1054686.MOV"] = 5000;
  var p2 = projeto(arquivos2, [{ name: "P1054686.MOV", path: G }, { name: "P1054686.MOV", path: "H:/outro/P1054686.MOV" }]);
  var r2 = p2.ctx.midiaAcharOuImportar(K, "DECUPAGEM/IMPORTADOS", p2.ctx.midiaCriarSessao());
  assert.equal(r2.item, null); assert.equal(r2.existe, false); assert.deepEqual(p2.importados, []);
});

test("caminho exato no projeto continua vencendo tudo", function () {
  var arquivos = {}; arquivos[G] = 5000; arquivos[K] = 5000;
  var p = projeto(arquivos, [{ name: "P1054686.MOV", path: G }, { name: "P1054686.MOV", path: K }]);
  var r = p.ctx.midiaAcharOuImportar(K, "DECUPAGEM/IMPORTADOS", p.ctx.midiaCriarSessao());
  assert.equal(r.final, K); assert.equal(r.origem, "projeto"); assert.deepEqual(p.importados, []);
});
