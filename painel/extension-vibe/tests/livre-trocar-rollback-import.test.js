"use strict";

// BUG real Windows 2070, 2026-08-23:
// payload Trocar P1054581 [8, 10.5] sobre V1@0 fez o Premiere plantar outra
// janela. A timeline voltou byte-a-byte ao inventario anterior, mas sobraram
// DECUPAGEM/IMPORTADOS + o master importado nessa mesma tentativa.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var JSX = path.join(__dirname, "..", "..", "jsx", "livre.jsx");
var MIDIA = path.join(__dirname, "..", "..", "jsx", "midia.jsx");

function colecao(itens) {
  var out = {};
  Object.defineProperty(out, "numItems", { get: function () { return itens.length; } });
  out.sincronizar = function () {
    Object.keys(out).forEach(function (k) { if (/^\d+$/.test(k)) { delete out[k]; } });
    itens.forEach(function (item, i) { out[i] = item; });
  };
  out.sincronizar();
  return out;
}

function ambiente(importadoNestaOperacao) {
  var proximo = 0, root;

  function remover(item, pai) {
    var filhos = pai._filhos || [];
    for (var i = 0; i < filhos.length; i++) {
      if (filhos[i] === item) {
        filhos.splice(i, 1); pai.children.sincronizar(); return true;
      }
      if (filhos[i]._filhos && remover(item, filhos[i])) { return true; }
    }
    return false;
  }

  function item(nome, tipo) {
    var filhos = [];
    var it = { name: nome, type: tipo, nodeId: "pi-" + (++proximo), _filhos: filhos };
    it.children = colecao(filhos);
    it.createBin = function (nomeBin) {
      var bin = item(nomeBin, 2); filhos.push(bin); it.children.sincronizar(); return bin;
    };
    it.moveBin = function (destino) {
      remover(it, root); destino._filhos.push(it); destino.children.sincronizar();
    };
    it.deleteBin = function () { remover(it, root); };
    return it;
  }

  root = item("ROOT", 2);
  var decupagem = root.createBin("DECUPAGEM");
  var importados = decupagem.createBin("IMPORTADOS");
  var master = item("P1054581.MOV", 1);
  master.getMediaPath = function () {
    return "E:/DECUPA-WINDOWS-2070-FIXTURE/e29f780/lote-01/P1054581.MOV";
  };
  importados._filhos.push(master); importados.children.sincronizar();
  var sub = item("P1054581 take 4 [DECUPA.VIDEO VIDEO]", 1);
  root._filhos.push(sub); root.children.sincronizar();

  var contexto = {
    console: console,
    Time: function () { this.seconds = 0; },
    ProjectItemType: { BIN: 2 },
    $: { sleep: function () {} },
    app: { project: { rootItem: root } }
  };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(JSX, "utf8"), contexto, { filename: JSX });
  contexto._lvDesfazerAteOriginal = function () { return true; };
  contexto._livreUltimaMidia = {
    item: master,
    importadoNestaOperacao: importadoNestaOperacao,
    binImportadosCriadoNestaOperacao: importadoNestaOperacao,
    binDecupagemCriadoNestaOperacao: false
  };
  return { contexto: contexto, root: root, decupagem: decupagem,
    importados: importados, master: master, sub: sub };
}

function ids(item, out) {
  out = out || [];
  out.push(item.nodeId);
  for (var i = 0; i < item.children.numItems; i++) { ids(item.children[i], out); }
  return out;
}

function instalarBuscaPorPath(root) {
  root.findItemsMatchingMediaPath = function (pedido) {
    var canon = String(pedido || "").replace(/\\/g, "/").toLowerCase(), achados = [];
    function walk(pai) {
      for (var i = 0; i < pai.children.numItems; i++) {
        var child = pai.children[i], real = "";
        try { real = String(child.getMediaPath() || "").replace(/\\/g, "/").toLowerCase(); }
        catch (e) {}
        if (real === canon) { achados.push(child); }
        if (child.children) { walk(child); }
      }
    }
    walk(root);
    return achados;
  };
}

test("AcharOuImportar marca pelo nodeId que master e bin nasceram nesta operacao", function () {
  var h = ambiente(false), binNovo = null;
  h.importados.deleteBin();
  instalarBuscaPorPath(h.root);
  h.contexto.midiaAcharOuImportar = function () {
    binNovo = h.decupagem.createBin("IMPORTADOS");
    binNovo._filhos.push(h.master); binNovo.children.sincronizar();
    return { pedido: h.master.getMediaPath(), "final": h.master.getMediaPath(),
      existe: true, origem: "projeto", item: h.master };
  };

  var achado = h.contexto._lvAcharOuImportar(h.master.getMediaPath());

  assert.equal(achado, h.master);
  assert.equal(h.contexto._livreUltimaMidia.importadoNestaOperacao, true);
  assert.equal(h.contexto._livreUltimaMidia.binImportadosCriadoNestaOperacao, true);
  assert.equal(h.contexto._livreUltimaMidia.binDecupagemCriadoNestaOperacao, false);
  assert.equal(binNovo.children[0], h.master);
});

test("Trocar falho remove subclip, master importado na tentativa e bin IMPORTADOS criado na tentativa", function () {
  var h = ambiente(true);

  var resposta = h.contexto._lvErroComDesfazer({}, 0, 0, {}, h.sub, h.master, 1,
    "o Premiere plantou outro trecho da fonte", "Ctrl+Z");

  var restantes = ids(h.root);
  assert.ok(!restantes.includes(h.sub.nodeId), "o subclip tecnico precisa sair");
  assert.ok(!restantes.includes(h.master.nodeId), "o master importado por esta tentativa precisa sair");
  assert.ok(!restantes.includes(h.importados.nodeId), "o bin IMPORTADOS criado pela tentativa precisa sair vazio");
  assert.ok(restantes.includes(h.decupagem.nodeId), "DECUPAGEM preexistente deve ser preservada");
  assert.match(resposta, /sem item t[eé]cnico [oó]rf[aã]o/);
});

test("Trocar falho preserva master e bin que ja existiam antes da tentativa", function () {
  var h = ambiente(false);

  h.contexto._lvErroComDesfazer({}, 0, 0, {}, h.sub, h.master, 1,
    "o Premiere plantou outro trecho da fonte", "Ctrl+Z");

  var restantes = ids(h.root);
  assert.ok(!restantes.includes(h.sub.nodeId), "o subclip tecnico precisa sair");
  assert.ok(restantes.includes(h.master.nodeId), "master preexistente nao pode ser removido");
  assert.ok(restantes.includes(h.importados.nodeId), "bin preexistente nao pode ser removido");
});

test("Trocar escolhido mais curto nao escapa da janela do take", function () {
  var h = ambiente(false);

  // Payload fisico Windows 2070: take 4 [8, 10.5] sobre um corte de 3.269933s.
  // O rabo do corte deve ficar intacto; ampliar para fora do take troca por
  // outro trecho da fonte e foi exatamente o erro observado no Premiere real.
  var janela = h.contexto._lvJanelaTroca(8, 10.5, 3.26993333333333,
    { ini: 0, fim: 60 });

  assert.equal(janela.ini, 8);
  assert.equal(janela.fim, 10.5);
  assert.equal(janela.dur, 2.5);
});

test("readback do subclip usa MediaStart do master e tolera snap de frame", function () {
  var h = ambiente(false), ticks = 254016000000;
  var masterStart = (21 * 3600 + 19 * 60 + 5 + 18 / 29.97) * ticks;
  function metadata(entries) {
    return JSON.stringify(entries.map(function (entry) {
      return { ColumnID: entry[0], ColumnValue: String(entry[1]) };
    }));
  }
  h.master.getProjectColumnsMetadata = function () {
    return metadata([
      ["Column.Intrinsic.MediaStart", masterStart],
      ["Column.Intrinsic.MediaEnd", masterStart + 60 * ticks]
    ]);
  };
  /* No Premiere real, MediaStart/MediaEnd do ProjectItem subclip acompanham a
     faixa do próprio subclip. SubclipStart/End continuam no relógio absoluto
     do master. Subtrair o MediaStart do subclip produz [0,duração] e gera um
     falso "outro trecho" mesmo quando o TrackItem relativo está correto. */
  h.sub.getProjectColumnsMetadata = function () {
    return metadata([
      ["Column.Intrinsic.MediaStart", masterStart + 8.008 * ticks],
      ["Column.Intrinsic.MediaEnd", masterStart + 10.5105 * ticks],
      ["Column.Intrinsic.SubclipStart", masterStart + 8.008 * ticks],
      ["Column.Intrinsic.SubclipEnd", masterStart + 10.5105 * ticks]
    ]);
  };

  var readback = h.contexto._lvJanelaSubclipMetadados(h.sub, h.master);
  var ok = h.contexto._lvFonteConfereJanelaSubclip(
    { entrada: 0, saida: 2.5025 },
    { ini: 8, fim: 10.5, dur: 2.5 },
    0.02,
    readback
  );

  assert.ok(Math.abs(readback.ini - 8.008) < 0.000001);
  assert.ok(Math.abs(readback.fim - 10.5105) < 0.000001);
  assert.equal(ok, true, "snap menor que um frame nao pode virar outro trecho");
});

test("readback fisico 29.97 tolera quantizacao de quase um frame, mas nao dois", function () {
  var h = ambiente(false), ticks = 254016000000;
  var tolerancia = h.contexto._lvToleranciaFonte({ timebase: ticks / 29.97 });
  var janela = { ini: 8, fim: 10.5, dur: 2.5 };
  var metadados = { ini: 8, fim: 10.5, base: "master" };

  assert.ok(tolerancia > 0.030866, "precisa cobrir os 0.925 frame medidos na 2070");
  assert.equal(h.contexto._lvFonteConfereJanelaSubclip(
    { entrada: 0, saida: 2.46913333333333 }, janela, tolerancia, metadados
  ), true, "o TrackItem quantizado da evidencia 245 e o mesmo take");
  assert.equal(h.contexto._lvFonteConfereJanelaSubclip(
    { entrada: 0, saida: 2.43 }, janela, tolerancia, metadados
  ), false, "quase dois frames a menos continuam falhando fechado");
});

test("undo que ja removeu o subclip nao vira falso residuo tecnico", function () {
  var h = ambiente(true);
  h.contexto._lvDesfazerAteOriginal = function () {
    h.sub.deleteBin();
    h.sub.moveBin = function () { throw new Error("ProjectItem ja saiu pelo undo"); };
    return true;
  };

  var resposta = h.contexto._lvErroComDesfazer({}, 0, 0, {}, h.sub, h.master, 1,
    "trace da janela", "Ctrl+Z");

  assert.match(resposta, /sem item t[eé]cnico [oó]rf[aã]o/);
  assert.ok(!ids(h.root).includes(h.master.nodeId));
});

test("master importado pelo preparo transfere ownership exato ao rollback JSX", function () {
  var h = ambiente(false);
  h.contexto._livreUltimaMidia = { item: h.master, origem: "master do projeto" };

  h.contexto._lvAdotarMidiaPreparo(h.master, "1", "1", "0");
  var resposta = h.contexto._lvErroComDesfazer({}, 0, 0, {}, h.sub, h.master, 1,
    "falha depois do preparo", "Ctrl+Z");

  var restantes = ids(h.root);
  assert.ok(!restantes.includes(h.master.nodeId), "master do preparo desta tentativa precisa sair");
  assert.ok(!restantes.includes(h.importados.nodeId), "bin criado no preparo precisa sair vazio");
  assert.ok(restantes.includes(h.decupagem.nodeId), "bin DECUPAGEM preexistente fica");
  assert.match(resposta, /sem item t[eé]cnico [oó]rf[aã]o/);
});

test("preparo de midia informa ownership exato dos bins que criou", function () {
  function collection(items) {
    var out = {};
    Object.defineProperty(out, "numItems", { get: function () { return items.length; } });
    out.sync = function () {
      Object.keys(out).forEach(function (k) { if (/^\d+$/.test(k)) { delete out[k]; } });
      items.forEach(function (item, i) { out[i] = item; });
    };
    out.sync();
    return out;
  }
  function projectItem(nome, mediaPath) {
    var filhos = [];
    var item = { name: nome, children: collection(filhos), _filhos: filhos };
    item.getMediaPath = function () { return mediaPath || ""; };
    item.createBin = function (nomeBin) {
      var novo = projectItem(nomeBin, ""); filhos.push(novo); item.children.sync(); return novo;
    };
    return item;
  }
  var root = projectItem("ROOT", ""), caminho = "E:/fixture/P1054581.MOV";
  var sandbox = {
    app: { project: { rootItem: root, importFiles: function (paths, _, alvo) {
      var novo = projectItem("P1054581.MOV", paths[0]);
      alvo._filhos.push(novo); alvo.children.sync();
    } } },
    File: function () { this.exists = true; },
    $: { global: {}, writeln: function () {} },
    JSON: JSON, String: String, Number: Number, Object: Object, Array: Array,
    decodeURI: decodeURI
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(MIDIA, "utf8"), sandbox, { filename: MIDIA });

  var primeiro = JSON.parse(sandbox.midiaPrepararCaminhos(JSON.stringify([caminho])).replace(/^OK\s+/, ""));
  var segundo = JSON.parse(sandbox.midiaPrepararCaminhos(JSON.stringify([caminho])).replace(/^OK\s+/, ""));

  assert.equal(primeiro.importados, 1);
  assert.equal(primeiro.binImportadosCriado, true);
  assert.equal(primeiro.binDecupagemCriado, true);
  assert.equal(segundo.importados, 0);
  assert.equal(segundo.binImportadosCriado, false);
  assert.equal(segundo.binDecupagemCriado, false);
});

test("subclip de Trocar nasce com limites duros e somente video", function () {
  var h = ambiente(false), chamada = null;
  h.master.createSubClip = function (nome, inicio, fim, hard, takeVideo, takeAudio) {
    chamada = { nome: nome, inicio: inicio.seconds, fim: fim.seconds,
      hard: hard, takeVideo: takeVideo, takeAudio: takeAudio };
    return h.sub;
  };

  var criado = h.contexto._lvCriarSubclipVideo(h.master, 8, 10.5, "take4");

  assert.equal(criado, h.sub);
  assert.deepEqual(chamada, {
    nome: "take4", inicio: 8, fim: 10.5, hard: 1, takeVideo: 1, takeAudio: 0
  });
});

function reciboUndoTrocar(h, midiaCriada) {
  h.contexto._lvSeq = function () { return { sequenceID: "seq-trocar" }; };
  h.contexto._lvUndoIndice = function () { return 12; };
  h.contexto._lvDesfazerAteIndice = function () { return true; };
  h.contexto._lvClipeEm = function () { return {}; };
  h.contexto._lvEhAlvoOriginal = function () { return true; };
  return {
    schema: 1,
    tipo: "trocar",
    sequenceID: "seq-trocar",
    antes: 10,
    depois: 12,
    limite: 4,
    track: 3,
    start: 3.2365666667,
    original: { nodeId: "timeline-original", projectNodeId: "master-original" },
    criados: [{ nodeId: h.sub.nodeId, nome: h.sub.name }],
    midiaCriada: midiaCriada
  };
}

test("recibo de sucesso transfere ownership exato do master e bins para Desfazer tudo", function () {
  var h = ambiente(false);
  h.contexto._lvAdotarMidiaPreparo(h.master, "1", "1", "0");

  var ownership = h.contexto._lvMidiaCriadaRecibo(h.master);
  assert.deepEqual(JSON.parse(JSON.stringify(ownership)), {
    nodeId: h.master.nodeId,
    nome: h.master.name,
    caminho: h.master.getMediaPath(),
    binImportadosCriado: true,
    binImportadosNodeId: h.importados.nodeId,
    binDecupagemCriado: false,
    binDecupagemNodeId: ""
  });
  assert.match(fs.readFileSync(JSX, "utf8"),
    /midiaCriada\s*:\s*_lvMidiaCriadaRecibo\(pit\)/,
    "o recibo retornado pelo Trocar precisa carregar o ownership para a chamada JSX seguinte");

  var resposta = h.contexto.livreDesfazerOperacao(
    JSON.stringify(reciboUndoTrocar(h, ownership))
  );
  var restantes = ids(h.root);

  assert.match(resposta, /^OK /);
  assert.ok(!restantes.includes(h.sub.nodeId), "subclip tecnico criado pela troca precisa sair");
  assert.ok(!restantes.includes(h.master.nodeId), "master importado por esta troca precisa sair");
  assert.ok(!restantes.includes(h.importados.nodeId), "IMPORTADOS criado por esta troca precisa sair vazio");
  assert.ok(restantes.includes(h.decupagem.nodeId), "DECUPAGEM preexistente deve ser preservada");
});

test("Desfazer tudo preserva master e bins preexistentes", function () {
  var h = ambiente(false);
  var resposta = h.contexto.livreDesfazerOperacao(
    JSON.stringify(reciboUndoTrocar(h, null))
  );
  var restantes = ids(h.root);

  assert.match(resposta, /^OK /);
  assert.ok(!restantes.includes(h.sub.nodeId), "subclip tecnico desta troca precisa sair");
  assert.ok(restantes.includes(h.master.nodeId), "master preexistente nao pertence ao rollback");
  assert.ok(restantes.includes(h.importados.nodeId), "bin preexistente nao pertence ao rollback");
});

test("Desfazer tudo remove master novo sem apagar bin IMPORTADOS preexistente", function () {
  var h = ambiente(false);
  h.contexto._lvAdotarMidiaPreparo(h.master, "1", "0", "0");
  var ownership = h.contexto._lvMidiaCriadaRecibo(h.master);
  var resposta = h.contexto.livreDesfazerOperacao(
    JSON.stringify(reciboUndoTrocar(h, ownership))
  );
  var restantes = ids(h.root);

  assert.match(resposta, /^OK /);
  assert.ok(!restantes.includes(h.master.nodeId), "master criado nesta troca precisa sair");
  assert.ok(restantes.includes(h.importados.nodeId), "IMPORTADOS preexistente deve ser preservado");
  assert.ok(restantes.includes(h.decupagem.nodeId), "DECUPAGEM preexistente deve ser preservada");
});

test("Desfazer tudo falha fechado se identidade exata do master mudou", function () {
  var h = ambiente(false);
  var ownership = {
    nodeId: h.master.nodeId,
    nome: h.master.name,
    caminho: "E:/outra-fonte/P1054581.MOV",
    binImportadosCriado: true,
    binImportadosNodeId: h.importados.nodeId,
    binDecupagemCriado: false
  };
  var resposta = h.contexto.livreDesfazerOperacao(
    JSON.stringify(reciboUndoTrocar(h, ownership))
  );
  var restantes = ids(h.root);

  assert.match(resposta, /^ERRO /);
  assert.ok(restantes.includes(h.master.nodeId), "mismatch de caminho nunca pode apagar o master");
  assert.ok(restantes.includes(h.importados.nodeId), "bin nao pode sair se o master exato nao saiu");
});

test("Desfazer tudo nao apaga bin homonimo que nao pertence ao recibo", function () {
  var h = ambiente(false);
  h.contexto._lvAdotarMidiaPreparo(h.master, "1", "1", "0");
  var ownership = h.contexto._lvMidiaCriadaRecibo(h.master);
  ownership.binImportadosNodeId = "pi-de-outro-bin";
  var resposta = h.contexto.livreDesfazerOperacao(
    JSON.stringify(reciboUndoTrocar(h, ownership))
  );
  var restantes = ids(h.root);

  assert.match(resposta, /^ERRO /);
  assert.ok(!restantes.includes(h.master.nodeId), "master exato desta troca pode ser removido");
  assert.ok(restantes.includes(h.importados.nodeId), "bin homonimo sem nodeId do recibo deve ficar");
});
