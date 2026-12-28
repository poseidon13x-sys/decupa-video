"use strict";
/* Regra do dono (26/08): «a fala que entrar entra em tracks de áudio e vídeo
   LIVRES, e nunca cortando o que já estava lá antes». Dublê do host: trilhas com
   overwriteClip (sem ripple), QE addTracks, TrackItem.remove, linkSelection.
   Cobre: V1/A1 ocupados → V2/A2; nenhuma livre → cria trilha; áudio falha →
   vídeo removido (sem órfão); reenvio com metade → completa; blocos colam no
   fim REAL (quantizado a frame); nunca insertClip. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var raiz = require("./_carregar-vibe.js");
var EDITAR_JSX = path.join(raiz.RAIZ, "jsx", "editar.jsx");
var FPS = 25;

function colecao(itens) {
  var out = {};
  Object.defineProperty(out, "numItems", { get: function () { return itens.length; } });
  Object.defineProperty(out, "_itens", { get: function () { return itens; } });
  out.sincronizar = function () {
    var k;
    for (k in out) { if (Object.prototype.hasOwnProperty.call(out, k) && /^\d+$/.test(k)) { delete out[k]; } }
    for (k = 0; k < itens.length; k++) { out[k] = itens[k]; }
  };
  out.sincronizar();
  return out;
}
function quantizar(s) { return Math.round(s * FPS) / FPS; }
function trilha(nome, iniciais, opts) {
  opts = opts || {};
  var itens = [], clips = colecao(itens), tr;
  function item(pi, ini, fim) {
    var it = { projectItem: pi, start: { seconds: ini }, end: { seconds: fim }, selecionado: false, nome: nome };
    it.setSelected = function (v) { it.selecionado = !!v; };
    it.remove = function () { itens.splice(itens.indexOf(it), 1); clips.sincronizar(); tr.removidos.push(pi.name); };
    return it;
  }
  (iniciais || []).forEach(function (c) { itens.push(item({ name: c.name, nodeId: c.name }, c.ini, c.fim)); });
  clips.sincronizar();
  tr = {
    nome: nome, clips: clips, removidos: [], overwrites: [],
    isLocked: function () { return !!opts.locked; },
    overwriteClip: function (sub, pos) {
      var t = quantizar(Number(pos && pos.seconds != null ? pos.seconds : pos) || 0);
      if (opts.falhar && opts.falhar(sub)) { return; }   // o host «engole» a escrita
      var dur = quantizar(Number(sub._dur) || 0);
      tr.overwrites.push({ nome: sub.name, t: t });
      // overwrite de verdade nunca desloca: só recorta o que estiver embaixo
      itens.push(item(sub, t, t + dur));
      clips.sincronizar();
    }
  };
  return tr;
}
function tracks(lista) {
  var out = {};
  Object.defineProperty(out, "numTracks", { get: function () { return lista.length; } });
  out._lista = lista;
  out.sincronizar = function () { lista.forEach(function (t, i) { out[i] = t; }); };
  out.sincronizar();
  return out;
}
function host(cfg) {
  cfg = cfg || {};
  var vTracks = tracks(cfg.video || [trilha("V1")]), aTracks = tracks(cfg.audio || [trilha("A1")]);
  var subs = 0, adds = [], links = [];
  var seq = { sequenceID: "st-1", name: "DECUPADO_OURO_06 [IDEIA B]", videoTracks: vTracks, audioTracks: aTracks,
    timebase: String(254016000000 / FPS),
    getSettings: function () { return { videoFrameRate: { ticks: String(254016000000 / FPS) } }; },
    linkSelection: cfg.semLink ? undefined : function () {
      var sel = [];
      [vTracks, aTracks].forEach(function (ts) { ts._lista.forEach(function (t) { t.clips._itens.forEach(function (it) { if (it.selecionado) { sel.push(it.projectItem.name); } }); }); });
      links.push(sel);
    } };
  var masters = {};
  function master(p) {
    if (!masters[p]) {
      masters[p] = { name: p.split("/").pop(), nodeId: "m-" + p, createSubClip: function (nome, t0, t1, hb, tv, ta) {
        subs++;
        return { name: nome, nodeId: "sub-" + subs, _dur: t1.seconds - t0.seconds, _tv: tv, _ta: ta };
      } };
    }
    return masters[p];
  }
  var ctx = {
    console: console,
    Time: function () { this.seconds = 0; },
    $: { global: {}, os: "Windows" },
    app: { enableQE: function () {}, project: { activeSequence: seq, sequences: { numSequences: 1, 0: seq }, rootItem: {},
      openSequence: function () {} } },
    qe: { project: { getActiveSequence: function () { return { addTracks: function (nv, vi, na, ct, ai) {
      adds.push({ nv: nv, na: na });
      if (cfg.semAddTracks) { throw new Error("sem QE"); }
      if (nv > 0) { vTracks._lista.push(trilha("V" + (vTracks._lista.length + 1))); vTracks.sincronizar(); }
      if (na > 0) { aTracks._lista.push(trilha("A" + (aTracks._lista.length + 1))); aTracks.sincronizar(); }
    } }; } } },
    midiaCriarSessao: function () { return {}; },
    midiaAcharOuImportar: function (p) { return { item: master(p), "final": p, existe: true }; }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(EDITAR_JSX, "utf8"), ctx, { filename: EDITAR_JSX });
  return { ctx: ctx, seq: seq, v: vTracks, a: aTracks, adds: adds, links: links, subs: function () { return subs; } };
}
function bloco(id, t, ini, fim, midia) {
  return { id: id, t: t, path: "K:/x/" + id.split("::")[0] + ".MOV", "in": ini, out: fim, midia: midia || "video", texto: id };
}
function ok(raw) {
  assert.match(String(raw), /^OK\s+\{/, "resposta estruturada: " + raw);
  return JSON.parse(String(raw).replace(/^OK\s+/, ""));
}
function dump(tr) { return tr.clips._itens.map(function (it) { return [it.projectItem.name.split(" ")[0], it.start.seconds, it.end.seconds]; }); }

test("V1/A1 ocupados no intervalo → o bloco vai para V2/A2 livres, sem tocar na música nem no vídeo de baixo", function () {
  var h = host({ video: [trilha("V1", [{ name: "take", ini: 5, fim: 40 }]), trilha("V2")],
    audio: [trilha("A1", [{ name: "musica", ini: 0, fim: 325 }]), trilha("A2")] });
  var antesA1 = JSON.stringify(dump(h.a[0])), antesV1 = JSON.stringify(dump(h.v[0]));
  var r = ok(h.ctx.editarInserirFalas(JSON.stringify([bloco("P1::run0", 10.5105, 15.8, 16.5)]), "st-1"));
  assert.deepEqual({ total: r.total, inseridos: r.inseridos, jaInseridos: r.jaInseridos, falharam: r.falharam }, { total: 1, inseridos: 1, jaInseridos: 0, falharam: 0 });
  assert.equal(JSON.stringify(dump(h.a[0])), antesA1, "a música de A1 não foi partida nem deslocada");
  assert.equal(JSON.stringify(dump(h.v[0])), antesV1, "V1 intacta");
  assert.equal(h.v[1].clips.numItems, 1); assert.equal(h.a[1].clips.numItems, 1);
  assert.deepEqual(r.trilhas.map(function (t) { return [t.v, t.a, t.vinculado]; }), [[2, 2, true]]);
  assert.equal(r.trilhas[0].t, quantizar(10.5105), "posição alinhada ao frame da sequência");
  assert.equal(h.links.length, 1); assert.equal(h.links[0].length, 2, "vídeo e áudio do bloco vinculados");
  assert.equal(h.adds.length, 0, "não criou trilha: V2/A2 já estavam livres");
});

test("nenhuma trilha livre → cria trilha (QE addTracks) e usa a nova; sem QE, pula o bloco explicando", function () {
  var h = host({ video: [trilha("V1", [{ name: "take", ini: 0, fim: 100 }])], audio: [trilha("A1", [{ name: "musica", ini: 0, fim: 325 }])] });
  var r = ok(h.ctx.editarInserirFalas(JSON.stringify([bloco("P1::run0", 12, 20, 25)]), "st-1"));
  assert.equal(r.inseridos, 1);
  assert.deepEqual(h.adds, [{ nv: 1, na: 0 }, { nv: 0, na: 1 }], "uma trilha de vídeo e uma de áudio novas");
  assert.deepEqual(r.trilhas.map(function (t) { return [t.v, t.a]; }), [[2, 2]]);
  assert.equal(h.a[0].clips.numItems, 1, "a música continua inteira em A1");
  var h2 = host({ semAddTracks: true, video: [trilha("V1", [{ name: "take", ini: 0, fim: 100 }])], audio: [trilha("A1", [{ name: "musica", ini: 0, fim: 325 }])] });
  var r2 = ok(h2.ctx.editarInserirFalas(JSON.stringify([bloco("P1::run0", 12, 20, 25)]), "st-1"));
  assert.deepEqual({ inseridos: r2.inseridos, falharam: r2.falharam }, { inseridos: 0, falharam: 1 });
  assert.match(r2.falhas[0].motivo, /não coube sem cortar o que já estava lá/);
  assert.equal(h2.v[0].clips.numItems, 1); assert.equal(h2.a[0].clips.numItems, 1, "nada foi cortado");
});

test("blocos consecutivos colam no fim REAL do anterior (quantizado a frame), a partir do playhead", function () {
  var h = host({ video: [trilha("V1")], audio: [trilha("A1", [{ name: "musica", ini: 0, fim: 325 }])] });
  var plano = [bloco("P1::run0", 10.5105, 15.80, 16.14), bloco("P2::run0", 10.8505, 100, 121.189), bloco("P3::run0", 32.0395, 200, 280)];
  var r = ok(h.ctx.editarInserirFalas(JSON.stringify(plano), "st-1"));
  assert.equal(r.inseridos, 3);
  var v = dump(h.v[0]);
  assert.equal(v[0][1], quantizar(10.5105));
  assert.equal(v[1][1], v[0][2], "o 2.º começa exatamente onde o 1.º acaba");
  assert.equal(v[2][1], v[1][2], "o 3.º idem — sem sobra de 0,04 s");
  assert.ok(v.every(function (c) { return Math.abs(c[1] * FPS - Math.round(c[1] * FPS)) < 1e-6; }), "todos alinhados ao frame");
  assert.deepEqual(r.trilhas.map(function (t) { return t.a; }), [2, 2, 2], "áudio em A2 (A1 é a música)");
  assert.equal(h.a[0].clips.numItems, 1, "a música de A1 nunca foi partida");
});

test("órfão: o áudio não confirma → o vídeo que entrou é removido na hora e a falha é explicada", function () {
  var h = host({ video: [trilha("V1")], audio: [trilha("A1", [], { falhar: function (sub) { return /\bA\b/.test(sub.name); } })] });
  var r = ok(h.ctx.editarInserirFalas(JSON.stringify([bloco("P1::run0", 5, 10, 12)]), "st-1"));
  assert.deepEqual({ inseridos: r.inseridos, falharam: r.falharam }, { inseridos: 0, falharam: 1 });
  assert.match(r.falhas[0].motivo, /removi o vídeo para não deixar o bloco pela metade/);
  assert.equal(h.v[0].clips.numItems, 0, "nenhum vídeo órfão ficou em V1");
  assert.equal(h.v[0].removidos.length, 1);
});

test("reenvio com o bloco pela metade (só vídeo) → COMPLETA o áudio no mesmo início, em trilha livre", function () {
  var h = host({ video: [trilha("V1")], audio: [trilha("A1", [{ name: "musica", ini: 0, fim: 325 }])] });
  var plano = [bloco("P1::run0", 5, 10, 12)];
  // 1ª vez: o áudio falha (host engole) → vídeo removido; simula um host que
  // NÃO conseguiu remover (remove lança) para deixar a metade e testar o conserto
  var ctxItem = null;
  h.a[1] = undefined;
  h.a._lista.length = 1; h.a.sincronizar();
  var a2 = trilha("A2", [], { falhar: function (sub) { return h.primeira && /\bA\b/.test(sub.name); } });
  h.primeira = true;
  h.a._lista.push(a2); h.a.sincronizar();
  var removeOriginal = null;
  h.v[0].overwriteClip = (function (orig) { return function (sub, pos) { orig(sub, pos); var it = h.v[0].clips._itens[h.v[0].clips._itens.length - 1]; removeOriginal = it.remove; it.remove = function () { throw new Error("host recusou remover"); }; ctxItem = it; }; })(h.v[0].overwriteClip);
  var r1 = ok(h.ctx.editarInserirFalas(JSON.stringify(plano), "st-1"));
  assert.equal(r1.falharam, 1);
  assert.match(r1.falhas[0].motivo, /remova à mão/);
  assert.equal(h.v[0].clips.numItems, 1, "a metade ficou (host não removeu)");
  h.primeira = false;
  var r2 = ok(h.ctx.editarInserirFalas(JSON.stringify(plano), "st-1"));
  assert.deepEqual({ inseridos: r2.inseridos, consertados: r2.consertados, jaInseridos: r2.jaInseridos, falharam: r2.falharam }, { inseridos: 1, consertados: 1, jaInseridos: 0, falharam: 0 });
  assert.equal(h.v[0].clips.numItems, 1, "o vídeo não foi duplicado");
  assert.equal(a2.clips.numItems, 1, "o áudio entrou em A2");
  assert.equal(a2.clips._itens[0].start.seconds, ctxItem.start.seconds, "no mesmo início do vídeo");
  assert.equal(r2.trilhas[0].consertado, true);
  var r3 = ok(h.ctx.editarInserirFalas(JSON.stringify(plano), "st-1"));
  assert.deepEqual({ jaInseridos: r3.jaInseridos, inseridos: r3.inseridos }, { jaInseridos: 1, inseridos: 0 }, "3.º envio: já está inteiro");
});

test("bloco só de áudio (narração) vai para a 1.ª trilha de áudio livre, sem tocar em vídeo", function () {
  var h = host({ video: [trilha("V1", [{ name: "take", ini: 0, fim: 100 }])], audio: [trilha("A1", [{ name: "musica", ini: 0, fim: 325 }]), trilha("A2")] });
  var r = ok(h.ctx.editarInserirFalas(JSON.stringify([bloco("N1::run0", 3, 0, 4, "audio")]), "st-1"));
  assert.equal(r.inseridos, 1);
  assert.deepEqual(r.trilhas.map(function (t) { return [t.v, t.a]; }), [[0, 2]]);
  assert.equal(h.v[0].clips.numItems, 1); assert.equal(h.adds.length, 0);
});

test("sem linkSelection no host, os clipes entram alinhados e a resposta diz vinculado:false", function () {
  var h = host({ semLink: true, video: [trilha("V1")], audio: [trilha("A1")] });
  var r = ok(h.ctx.editarInserirFalas(JSON.stringify([bloco("P1::run0", 0, 10, 12)]), "st-1"));
  assert.equal(r.inseridos, 1); assert.equal(r.vinculados, 0); assert.equal(r.trilhas[0].vinculado, false);
  assert.equal(h.v[0].clips._itens[0].start.seconds, h.a[0].clips._itens[0].start.seconds);
});

test("o JSX da fala nunca usa insertClip (ripple)", function () {
  var src = fs.readFileSync(EDITAR_JSX, "utf8");
  var corpo = src.split("function editarInserirFalas")[1].split("\nfunction ")[0];
  assert.ok(corpo.indexOf("insertClip") < 0);
  assert.ok(src.indexOf("insertClip(") < 0, "nenhum outro plantio do jsx usa insertClip");
});

function contextoMidiaD28(itens, arquivos, mestres) {
  function item(d) {
    var out = { name: d.name, nodeId: d.id, children: colecao([]), chamadas: 0,
      getMediaPath: function () { return d.path; },
      isOffline: function () { return d.offline === true; },
      createSubClip: function (nome, t0, t1) {
        out.chamadas++;
        if (d.explodir) { throw new Error(d.explodir); }
        return { name: nome, _master: d.id, _dur: t1.seconds - t0.seconds };
      } };
    return out;
  }
  var lista = itens.map(item), listaMestres = (mestres || itens).map(item), porCaminho = {}, importados = [];
  listaMestres.forEach(function (it) {
    var chave = String(it.getMediaPath()).replace(/\\/g, "/").toLowerCase();
    if (!porCaminho[chave]) { porCaminho[chave] = []; }
    porCaminho[chave].push(it);
  });
  var root = { name: "root", children: colecao(lista),
    findItemsMatchingMediaPath: function (p) {
      return porCaminho[String(p).replace(/\\/g, "/").toLowerCase()] || [];
    } };
  var ctx = { console: console, Time: function () { this.seconds = 0; },
    $: { global: {}, os: "Windows", sleep: function () {} },
    File: function (p) { var n = String(p).replace(/\\/g, "/"); this.exists = arquivos[n] != null; this.length = arquivos[n] || 0; },
    app: { project: { rootItem: root } },
    midiaAcharOuImportar: function (p) { importados.push(p); return { item: null, "final": p, existe: true }; } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(EDITAR_JSX, "utf8"), ctx, { filename: EDITAR_JSX });
  return { ctx: ctx, itens: lista, mestres: listaMestres, importados: importados };
}

test("D28-bis: FALAS resolve caminho exato antes de homônimos; equivalente precisa estar online e existir", function () {
  var K = "K:/wp7e-dest/P1054686.MOV", A = "K:/wp7a-cancel/P1054686.MOV", B = "K:/wp7b-dest/P1054686.MOV";
  var h = contextoMidiaD28([
    { id: "a", name: "P1054686.MOV", path: A, offline: true },
    { id: "b", name: "P1054686.MOV", path: B },
    { id: "exato", name: "P1054686.MOV", path: K }
  ], (function () { var f = {}; f[A] = 700; f[B] = 700; f[K] = 700; return f; })());
  var exato = h.ctx._edAcharOuImportarFala(K, {});
  assert.equal(exato.nodeId, "exato", "o item do caminho pedido vence os homônimos");

  var C = "K:/backup/P1054686.MOV";
  var h2 = contextoMidiaD28([
    { id: "offline", name: "P1054686.MOV", path: A, offline: true },
    { id: "vivo", name: "P1054686.MOV", path: B }
  ], (function () { var f = {}; f[A] = 700; f[B] = 700; f[C] = 700; return f; })());
  assert.equal(h2.ctx._edAcharOuImportarFala(C, {}).nodeId, "vivo",
    "o equivalente offline é recusado mesmo tendo nome e tamanho iguais");
});

test("D28-bis: vídeo e áudio do bloco reutilizam o mesmo item e a recusa informa seu caminho", function () {
  var chamadas = 0, audioTentativas = 0;
  function master(id, caminho) {
    return { name: "P1054686.MOV", nodeId: id, getMediaPath: function () { return caminho; },
      createSubClip: function (nome, t0, t1, hb, tv, ta) {
        if (ta === 1 && audioTentativas++ === 0) { throw new Error("Unknown error"); }
        return { name: nome, _master: caminho, _dur: t1.seconds - t0.seconds };
      } };
  }
  var exato = master("exato", "K:/wp7e-dest/P1054686.MOV");
  var errado = master("errado", "K:/wp7a-cancel/P1054686.MOV");
  var ctx = { console: console, Time: function () { this.seconds = 0; },
    $: { global: {}, os: "Windows", sleep: function () {} },
    midiaAcharOuImportar: function () { chamadas++; return { item: errado, "final": errado.getMediaPath(), existe: true }; } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(EDITAR_JSX, "utf8"), ctx, { filename: EDITAR_JSX });
  var prep = ctx._edPrepararBloco({ id: "fala", path: exato.getMediaPath(), "in": 15.69, out: 16.4 }, 0, {}, exato);
  assert.equal(prep.subV._master, exato.getMediaPath());
  assert.equal(prep.subA._master, exato.getMediaPath(), "o retry do áudio não troca de master");
  assert.equal(prep.pit, exato); assert.equal(chamadas, 0, "o item resolvido é guardado e reutilizado");

  exato.createSubClip = function () { throw new Error("Unknown error"); };
  var diag = {};
  assert.equal(ctx._edSubclipeFala(exato, { path: exato.getMediaPath(), "in": 15.69, out: 16.4 }, 0, "A", diag), null);
  assert.ok(diag.motivo.indexOf(exato.getMediaPath()) >= 0, diag.motivo);
});

test("D28-ter: findItemsMatchingMediaPath vence o homônimo da árvore e o plantio usa o master", function () {
  var K = "K:/wp7e-dest/P1054686.MOV";
  var h = contextoMidiaD28([
    { id: "homonimo", name: "P1054686.MOV", path: K, explodir: "Unknown error" }
  ], (function () { var f = {}; f[K] = 700; return f; })(), [
    { id: "master", name: "P1054686.MOV", path: K }
  ]);
  var pit = h.ctx._edAcharOuImportarFala(K, {});
  var prep = h.ctx._edPrepararBloco({ id: "fala", path: K, "in": 15.69, out: 16.4 }, 0, {}, pit);
  assert.equal(pit.nodeId, "master");
  assert.equal(prep.motivo, ""); assert.equal(prep.subV._master, "master"); assert.equal(prep.subA._master, "master");
  assert.equal(h.itens[0].chamadas, 0, "o homônimo encontrado na caminhada nunca cria subclipe");
});

test("D28-ter: sem master devolvido, o caminho exato cai na caminhada", function () {
  var K = "K:/wp7e-dest/P1054686.MOV";
  var h = contextoMidiaD28([
    { id: "arvore", name: "P1054686.MOV", path: K }
  ], (function () { var f = {}; f[K] = 700; return f; })(), []);
  var pit = h.ctx._edAcharOuImportarFala(K, {});
  assert.equal(pit.nodeId, "arvore");
  assert.equal(h.ctx._editarUltimaMidia.candidatos.length, 1);
});

test("D28-ter: equivalente é só caminho coletado; o item usado é o master desse candidato", function () {
  var K = "K:/wp7e-dest/P1054686.MOV", A = "K:/wp7a-cancel/P1054686.MOV";
  var arquivos = {}; arquivos[K] = 700; arquivos[A] = 700;
  var h = contextoMidiaD28([
    { id: "coletor", name: "P1054686.MOV", path: A, explodir: "Unknown error" }
  ], arquivos, [
    { id: "master-equivalente", name: "P1054686.MOV", path: A }
  ]);
  var pit = h.ctx._edAcharOuImportarFala(K, {});
  var prep = h.ctx._edPrepararBloco({ id: "fala", path: K, "in": 15.69, out: 16.4 }, 0, {}, pit);
  assert.equal(pit.nodeId, "master-equivalente"); assert.equal(prep.motivo, "");
  assert.equal(h.itens[0].chamadas, 0, "o item caminhado serve apenas para coletar o caminho");
});

test("D28-ter: se um master lança, vídeo e áudio são refeitos juntos no próximo candidato", function () {
  var K = "K:/wp7e-dest/P1054686.MOV", A = "K:/wp7a-cancel/P1054686.MOV", chamadasRuim = 0;
  function master(id, caminho, ruim) {
    return { name: "P1054686.MOV", nodeId: id, getMediaPath: function () { return caminho; }, isOffline: function () { return false; },
      createSubClip: function (nome, t0, t1, hb, tv, ta) {
        if (ruim) { chamadasRuim++; if (ta === 1) { throw new Error("Unknown error"); } }
        return { name: nome, _master: id, _dur: t1.seconds - t0.seconds };
      } };
  }
  var ruim = master("exato-ruim", K, true), bom = master("equivalente-bom", A, false);
  var ctx = { console: console, Time: function () { this.seconds = 0; }, $: { global: {}, os: "Windows", sleep: function () {} } };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(EDITAR_JSX, "utf8"), ctx, { filename: EDITAR_JSX });
  ctx._editarUltimaMidia = { item: ruim, candidatos: [ruim, bom] };
  var prep = ctx._edPrepararBloco({ id: "fala", path: K, "in": 15.69, out: 16.4 }, 0, {}, ruim);
  assert.equal(chamadasRuim, 2, "tentou V e A no primeiro master");
  assert.equal(prep.pit, bom); assert.equal(prep.subV._master, "equivalente-bom"); assert.equal(prep.subA._master, "equivalente-bom");
});
