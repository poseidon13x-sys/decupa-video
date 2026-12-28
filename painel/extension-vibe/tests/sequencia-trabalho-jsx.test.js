"use strict";
/* Sequência de trabalho — lado ExtendScript (jsx/criar_sequencia.jsx e
   jsx/editar.jsx) rodando num host dublê (mesma receita de
   aterrissagem-sequencia-ativa.test.js). Prova, sem Premiere:
   - criarSequenciaDeTrabalho: clone da origem ESVAZIADO de vídeo (e do áudio de
     câmera dos mesmos takes), música fica, markers ficam, renomeia, aplica
     formato por setSettings e abre na Timeline; a origem não muda;
   - fps: cadeia de variantes conferida por leitura de volta (fpsVia), recibo
     honesto quando o host ignora (aviso «o Premiere manteve o fps em …»);
   - rota «vazia» (sequência nova + música/markers copiados) e «auto»;
   - criarProbeFps: relatório por variante, temporárias apagadas, origem intacta;
   - recusa nome de decupagem, nome repetido e origem inexistente;
   - criarInspecionarSequencia devolve formato + contagens + flag decupagem;
   - criarAplicarClips recusa aterrissar numa DECUPADO_*;
   - editar.jsx: editarInserirMusica/editarGerarGrid/… recusam DECUPADO_* e
     aceitam a cópia «[IDEIA A]»; editarInserirMusica aceita sequenceId. */

var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var JSX_CRIAR = path.join(__dirname, "..", "..", "jsx", "criar_sequencia.jsx");
var JSX_EDITAR = path.join(__dirname, "..", "..", "jsx", "editar.jsx");
var TICKS = 254016000000;
var CUSTOM = "9678af98-a7b7-4bdb-b477-7ac9c8df4a4e";

function fonteJsx(p) {
  return fs.readFileSync(p, "utf8")
    .replace(/^[ \t]*#(target|include|includepath|script|strict|engine)\b[^\n]*/gm, "");
}
// Time do host: ticks como string; seconds converte
function TimeFake() {
  var ticks = "0";
  this.__time = true;
  Object.defineProperty(this, "ticks", { get: function () { return ticks; }, set: function (v) { ticks = String(v); }, enumerable: true });
  Object.defineProperty(this, "seconds", { get: function () { return Number(ticks) / TICKS; },
    set: function (v) { ticks = String(Math.round(Number(v) * TICKS)); }, enumerable: true });
}

// ---- host dublê ----
function clipe(nodeId, nome) {
  var c = { projectItem: { nodeId: nodeId, name: nome || nodeId,
      setInPoint: function () {}, setOutPoint: function () {}, clearInPoint: function () {}, clearOutPoint: function () {} },
    removido: false, start: { seconds: 0 }, inPoint: { seconds: 0 }, outPoint: { seconds: 10 } };
  c.remove = function () { c.removido = true; c._trilha.tirar(c); };
  return c;
}
function trilha(clipes) {
  var t = { clips: [] };
  t.clips.numItems = 0;
  t.por = function (c) { c._trilha = t; t.clips.push(c); t.clips.numItems = t.clips.length; };
  t.tirar = function (c) { var i = t.clips.indexOf(c); if (i >= 0) { t.clips.splice(i, 1); } t.clips.numItems = t.clips.length; };
  t.overwriteClip = function (pi, tempo) { var c = clipe(pi.nodeId, pi.name); c.start = { seconds: Number(tempo && tempo.seconds) || 0 }; t.por(c); };
  (clipes || []).forEach(t.por);
  return t;
}
function trilhas(lista) { lista.numTracks = lista.length; return lista; }
function marker(nome, t) {
  return { name: nome, comments: "", start: { seconds: t || 0 }, end: { seconds: t || 0 }, cor: 0,
    getColorByIndex: function () { return this.cor; }, setColorByIndex: function (i) { this.cor = i; } };
}
function settings(w, h, ticks) {
  return { videoFrameWidth: w, videoFrameHeight: h, videoFrameRate: { ticks: String(ticks) }, videoPixelAspectRatio: 1, editingMode: "preset-x" };
}
// fpsModo: "objeto" (aceita qualquer videoFrameRate) · "time" (só new Time()) ·
// "custom" (só com editingMode Custom) · "nenhum" (ignora o fps sempre)
function sequencia(opts) {
  var st = settings(opts.w || 1920, opts.h || 1080, opts.ticks || 8475667200);
  var fpsModo = opts.fpsModo || "objeto";
  var seq = {
    name: opts.nome, sequenceID: opts.id, projectItem: { nodeId: "node-" + opts.id, name: opts.nome },
    videoTracks: trilhas(opts.video || []), audioTracks: trilhas(opts.audio || []),
    markers: { lista: opts.markers || [],
      getFirstMarker: function () { return seq.markers.lista[0] || null; },
      getNextMarker: function (m) { var i = seq.markers.lista.indexOf(m); return seq.markers.lista[i + 1] || null; },
      createMarker: function (t) { var m = marker("", t); seq.markers.lista.push(m); return m; } },
    getSettings: function () { return { videoFrameWidth: st.videoFrameWidth, videoFrameHeight: st.videoFrameHeight,
      videoFrameRate: { ticks: st.videoFrameRate.ticks }, videoPixelAspectRatio: st.videoPixelAspectRatio, editingMode: st.editingMode }; },
    setSettings: function (novo) {
      seq.settingsGravadas = (seq.settingsGravadas || 0) + 1;
      var fr = novo.videoFrameRate, aceita = false;
      if (fpsModo === "objeto") { aceita = true; }
      else if (fpsModo === "time") { aceita = !!(fr && fr.__time); }
      else if (fpsModo === "custom") { aceita = !!(fr && fr.__time && novo.editingMode === CUSTOM); }
      st = { videoFrameWidth: novo.videoFrameWidth, videoFrameHeight: novo.videoFrameHeight,
        videoFrameRate: { ticks: aceita ? String(fr.ticks) : st.videoFrameRate.ticks },
        videoPixelAspectRatio: novo.videoPixelAspectRatio, editingMode: novo.editingMode };
    },
    clone: function () {
      var copia = sequencia({ nome: seq.name + " Copy", id: opts.id + "-copy" + (seq._projeto.clones = (seq._projeto.clones || 0) + 1),
        w: st.videoFrameWidth, h: st.videoFrameHeight, ticks: Number(st.videoFrameRate.ticks), fpsModo: fpsModo,
        video: seq.videoTracks.map(function (t) { return trilha(t.clips.map(function (c) { return clipe(c.projectItem.nodeId, c.projectItem.name); })); }),
        audio: seq.audioTracks.map(function (t) { return trilha(t.clips.map(function (c) { return clipe(c.projectItem.nodeId, c.projectItem.name); })); }),
        markers: seq.markers.lista.map(function (m) { return marker(m.name, m.start.seconds); }) });
      seq._projeto.sequences.push(copia); seq._projeto.sequences.numSequences = seq._projeto.sequences.length;
      copia._projeto = seq._projeto;
      return copia;
    },
    close: function () {}
  };
  return seq;
}
function nClips(tr) { return tr.reduce(function (n, t) { return n + t.clips.numItems; }, 0); }

function hostCriar(seqs, opts) {
  opts = opts || {};
  var lista = seqs.slice(); lista.numSequences = lista.length;
  var aberturas = [], novas = 0;
  var projeto = { sequences: lista, activeSequence: null,
    openSequence: function (id) {
      aberturas.push(String(id));
      for (var i = 0; i < lista.length; i++) { if (String(lista[i].sequenceID) === String(id)) { projeto.activeSequence = lista[i]; break; } }
    },
    // app.project.createNewSequence NÃO existe no dublê de propósito: no Premiere real ele abre o
    // diálogo nativo «Nova sequência» (visto ao vivo em 26/08). O caminho silencioso é o QE abaixo.
    _novaSilenciosa: function (nome) {
      var sq = sequencia({ nome: nome, id: "nova-" + (++novas), fpsModo: opts.fpsModo || "objeto", ticks: 8475667200,
        video: [trilha([])], audio: [trilha([]), trilha([])] });
      sq._projeto = projeto; lista.push(sq); lista.numSequences = lista.length; projeto.activeSequence = sq;
    },
    deleteSequence: function (sq) { var i = lista.indexOf(sq); if (i >= 0) { lista.splice(i, 1); lista.numSequences = lista.length; } } };
  seqs.forEach(function (s) { s._projeto = projeto; });
  // Array/Object ficam os do próprio vm: _csJson reconhece [] só do realm dele
  var ctx = { $: { global: {} }, app: { project: projeto, enableQE: function () {} },
    qe: { project: { newSequence: function (nome) { projeto._novaSilenciosa(nome); } } },
    Number: Number, String: String, Math: Math, Date: Date, Error: Error,
    RegExp: RegExp, Boolean: Boolean, parseFloat: parseFloat, parseInt: parseInt, isNaN: isNaN, isFinite: isFinite,
    Time: TimeFake };
  vm.createContext(ctx);
  vm.runInContext(fonteJsx(JSX_CRIAR), ctx, { filename: JSX_CRIAR });
  return { ctx: ctx, projeto: projeto, aberturas: aberturas };
}
function okJson(cru) {
  assert.match(String(cru), /^OK\s/, String(cru));
  return JSON.parse(String(cru).replace(/^OK\s/, ""));
}

function origemDecupada(fpsModo) {
  // 3 takes de vídeo (V1..V3), áudio de câmera dos takes em A2/A3, música em A1
  return sequencia({ nome: "DECUPADO_OURO_05", id: "seq-dec", w: 3840, h: 2160, ticks: 10160640000, fpsModo: fpsModo,
    video: [trilha([clipe("take1"), clipe("take2")]), trilha([clipe("take3")]), trilha([])],
    audio: [trilha([clipe("musica", "The Weeknd - Take My Breath.wav")]), trilha([clipe("take1"), clipe("take2")]), trilha([clipe("take3")])],
    markers: [marker("grid_c1", 1), marker("grid_c1", 2)] });
}

test("criarSequenciaDeTrabalho: clone da origem esvaziado de vídeo (e do áudio de câmera), música e markers ficam, abre na Timeline, origem intacta", function () {
  var origem = origemDecupada();
  var amb = hostCriar([origem]);
  var r = okJson(amb.ctx.criarSequenciaDeTrabalho("seq-dec", "DECUPADO_OURO_05 [IDEIA A]", "", "", ""));
  assert.equal(r.nome, "DECUPADO_OURO_05 [IDEIA A]");
  assert.equal(r.id, "seq-dec-copy1");
  assert.equal(r.rota, "clone");
  assert.equal(r.origemId, "seq-dec");
  assert.equal(r.origemNome, "DECUPADO_OURO_05");
  assert.equal(r.videoRemovidos, 3);
  assert.equal(r.audioRemovido, 3, "o áudio de câmera dos MESMOS takes sai junto");
  assert.equal(r.aberta, true);
  assert.deepEqual(amb.aberturas, ["seq-dec-copy1"]);
  assert.equal(r.ativaId, "seq-dec-copy1");
  var copia = amb.projeto.sequences[1];
  assert.equal(nClips(copia.videoTracks), 0);
  assert.equal(copia.videoTracks.numTracks, 3, "as trilhas de vídeo continuam (vazias)");
  assert.equal(nClips(copia.audioTracks), 1);
  assert.equal(copia.audioTracks[0].clips[0].projectItem.name, "The Weeknd - Take My Breath.wav");
  assert.equal(copia.markers.lista.length, 2, "markers da origem viajam com o clone");
  assert.deepEqual([r.formato.antes.w, r.formato.antes.h, r.formato.antes.fps], [3840, 2160, 25]);
  assert.equal(r.formato.mudou, false, "sem formato pedido, setSettings não é chamado");
  assert.equal(r.formato.fpsAplicado, true, "fps não pedido = nada a aplicar");
  assert.equal(copia.settingsGravadas || 0, 0);
  // a origem não mudou
  assert.equal(nClips(origem.videoTracks), 3);
  assert.equal(nClips(origem.audioTracks), 4);
  assert.equal(origem.name, "DECUPADO_OURO_05");
});

test("formato: largura/altura num setSettings, fps pela 1ª variante que pega (ticks no objeto), recibo diz por qual", function () {
  var amb = hostCriar([origemDecupada()]);
  var r = okJson(amb.ctx.criarSequenciaDeTrabalho("seq-dec", "Reels", "1080", "1920", "29.97"));
  assert.equal(r.formato.mudou, true);
  assert.deepEqual(r.formato.pedido, { w: 1080, h: 1920, fps: 29.97 });
  assert.deepEqual(r.formato.depois, { w: 1080, h: 1920, fps: 29.97 });
  assert.equal(r.formato.aviso, "");
  assert.equal(r.formato.fpsAplicado, true);
  assert.equal(r.formato.fpsVia, "ticks-no-objeto");
  assert.equal(r.formato.fpsTentativas.length, 1);
  var copia = amb.projeto.sequences[1];
  assert.equal(copia.settingsGravadas, 2, "um setSettings pro w/h + um pro fps");
  assert.equal(copia.getSettings().videoFrameRate.ticks, "8475667200", "29,97 usa os ticks exatos NTSC");
});

test("fps: host que só aceita new Time() → cai na 2ª variante; host que só aceita Custom → 4ª; host que ignora → recibo honesto", function () {
  var amb = hostCriar([origemDecupada("time")]);
  var r = okJson(amb.ctx.criarSequenciaDeTrabalho("seq-dec", "A", "", "", "29.97"));
  assert.equal(r.formato.fpsVia, "time-ticks");
  assert.deepEqual(r.formato.fpsTentativas.map(function (t) { return t.ok; }), [false, true]);
  assert.equal(r.formato.depois.fps, 29.97);

  var amb2 = hostCriar([origemDecupada("custom")]);
  var r2 = okJson(amb2.ctx.criarSequenciaDeTrabalho("seq-dec", "B", "", "", "29.97"));
  assert.equal(r2.formato.fpsVia, "custom+time-ticks");
  assert.equal(r2.formato.fpsTentativas.length, 4);
  assert.equal(amb2.projeto.sequences[1].getSettings().editingMode, CUSTOM);

  var amb3 = hostCriar([origemDecupada("nenhum")]);
  var r3 = okJson(amb3.ctx.criarSequenciaDeTrabalho("seq-dec", "C", "1080", "1920", "29.97"));
  assert.equal(r3.formato.fpsAplicado, false);
  assert.equal(r3.formato.fpsVia, "");
  assert.equal(r3.formato.fpsTentativas.length, 4, "tentou as 4 e nenhuma pegou");
  assert.deepEqual(r3.formato.depois, { w: 1080, h: 1920, fps: 25 }, "w/h pegaram, fps ficou o da origem");
  assert.equal(r3.formato.aviso, "o Premiere manteve o fps em 25 (pedido: 29,97)");
});

test("rota «vazia»: sequência nova com o formato + música e markers copiados da origem (áudio de câmera não vai)", function () {
  var origem = origemDecupada();
  var amb = hostCriar([origem]);
  var r = okJson(amb.ctx.criarSequenciaDeTrabalho("seq-dec", "Reels", "1080", "1920", "29.97", "vazia"));
  assert.equal(r.rota, "vazia");
  assert.equal(r.id, "nova-1");
  assert.equal(r.nome, "Reels");
  assert.deepEqual(r.formato.depois, { w: 1080, h: 1920, fps: 29.97 });
  assert.deepEqual(r.copiado, { audio: 1, audioFalhas: 0, markers: 2, markersFalhas: 0 });
  var nova = amb.projeto.sequences[1];
  assert.equal(nClips(nova.videoTracks), 0);
  assert.equal(nClips(nova.audioTracks), 1);
  assert.equal(nova.audioTracks[0].clips[0].projectItem.name, "The Weeknd - Take My Breath.wav");
  assert.equal(nova.markers.lista.length, 2);
  assert.equal(nova.markers.lista[1].name, "grid_c1");
  assert.equal(nova.markers.lista[1].start.seconds, 2);
  assert.equal(r.aberta, true);
  assert.equal(nClips(origem.videoTracks), 3, "origem intacta");
  assert.equal(amb.projeto.sequences.length, 2, "nenhum clone sobrou");
});

test("rota «auto»: clone que não aceita fps é descartado e a ST nasce pela rota vazia", function () {
  var amb = hostCriar([origemDecupada("nenhum")], { fpsModo: "objeto" });
  var r = okJson(amb.ctx.criarSequenciaDeTrabalho("seq-dec", "Reels", "", "", "29.97", "auto"));
  assert.equal(r.rota, "vazia");
  assert.equal(r.formato.fpsAplicado, true);
  assert.equal(r.formato.depois.fps, 29.97);
  assert.equal(amb.projeto.sequences.length, 2, "o clone descartado não ficou no projeto");
  assert.equal(amb.projeto.sequences[1].sequenceID, "nova-1");
  // e com o clone aceitando, «auto» fica no clone
  var amb2 = hostCriar([origemDecupada()]);
  var r2 = okJson(amb2.ctx.criarSequenciaDeTrabalho("seq-dec", "Reels", "", "", "29.97", "auto"));
  assert.equal(r2.rota, "clone");
});

test("criarProbeFps: tenta as variantes no clone e na vazia, apaga as temporárias, devolve a recomendação; origem intacta", function () {
  var origem = origemDecupada("time");
  var amb = hostCriar([origem], { fpsModo: "time" });
  var rel = okJson(amb.ctx.criarProbeFps("seq-dec", "29.97"));
  assert.equal(rel.origem.nome, "DECUPADO_OURO_05");
  assert.equal(rel.origem.fps, 25);
  assert.equal(rel.origem.editingMode, "preset-x");
  assert.equal(rel.fpsPedido, 29.97);
  assert.equal(rel.ticksPedido, 8475667200);
  assert.deepEqual(rel.clone.map(function (t) { return t.nome + ":" + t.ok; }),
    ["ticks-no-objeto:false", "time-ticks:true", "time-seconds:true", "custom+time-ticks:true"]);
  assert.deepEqual(rel.vazia.map(function (t) { return t.ok; }), [false, true, true, true]);
  assert.equal(rel.recomendacao, "clone:time-ticks");
  assert.match(rel.qe.erro, /enableQE|not a function|undefined/, "sem QE no dublê o relatório diz, não explode");
  assert.equal(amb.projeto.sequences.length, 1, "todas as temporárias foram apagadas");
  assert.equal(nClips(origem.videoTracks), 3);
  // pedindo o MESMO fps da origem, o probe troca pra 25/30 pra medir de verdade
  var rel2 = okJson(amb.ctx.criarProbeFps("seq-dec", "25"));
  assert.equal(rel2.fpsPedido, 30);
  // host que ignora tudo → «nao»
  var amb3 = hostCriar([origemDecupada("nenhum")], { fpsModo: "nenhum" });
  assert.equal(okJson(amb3.ctx.criarProbeFps("seq-dec", "29.97")).recomendacao, "nao");
});

test("criarSequenciaDeTrabalho recusa: origem inexistente, nome vazio, nome de decupagem, nome repetido", function () {
  var amb = hostCriar([origemDecupada()]);
  assert.match(String(amb.ctx.criarSequenciaDeTrabalho("nada", "X", "", "", "")), /^ERRO não achei a sequência de origem/);
  assert.match(String(amb.ctx.criarSequenciaDeTrabalho("seq-dec", "", "", "", "")), /^ERRO .*precisa de um nome/);
  assert.match(String(amb.ctx.criarSequenciaDeTrabalho("seq-dec", "DECUPADO_OURO_06", "", "", "")), /^ERRO .*decupagem/);
  assert.equal(amb.projeto.sequences.length, 1, "nenhuma cópia nasceu");
  assert.match(String(amb.ctx.criarSequenciaDeTrabalho("seq-dec", "Reels", "", "", "")), /^OK\s/);
  assert.match(String(amb.ctx.criarSequenciaDeTrabalho("seq-dec", "Reels", "", "", "")), /^ERRO já existe/);
  assert.equal(amb.projeto.sequences.length, 2, "a segunda «Reels» não nasceu");
});

test("criarInspecionarSequencia: formato, contagens e a flag de decupagem", function () {
  var st = sequencia({ nome: "DECUPADO_OURO_05 [IDEIA A]", id: "st", video: [trilha([])], audio: [trilha([clipe("m")])], markers: [marker("x", 0)] });
  var amb = hostCriar([origemDecupada(), st]);
  var dec = okJson(amb.ctx.criarInspecionarSequencia("seq-dec"));
  assert.deepEqual([dec.w, dec.h, dec.fps, dec.clipsVideo, dec.clipsAudio, dec.markers, dec.decupagem], [3840, 2160, 25, 3, 4, 2, true]);
  var s2 = okJson(amb.ctx.criarInspecionarSequencia("st"));
  assert.deepEqual([s2.clipsVideo, s2.clipsAudio, s2.markers, s2.decupagem], [0, 1, 1, false]);
  assert.match(String(amb.ctx.criarInspecionarSequencia("nada")), /^ERRO/);
});

test("criarAplicarClips recusa aterrissar a ideia numa sequência de decupagem (antes de ler o plano)", function () {
  var amb = hostCriar([origemDecupada()]);
  var r = String(amb.ctx.criarAplicarClips("seq-dec", "DECUPADO_OURO_05", "C:/nao/existe_clips.json"));
  assert.match(r, /^ERRO esta é uma sequência de decupagem \(«DECUPADO_OURO_05»\)/);
  assert.match(r, /nada foi alterado/);
});

// ---- editar.jsx ----
function hostEditar(ativa, outras) {
  var lista = [ativa].concat(outras || []); lista.numSequences = lista.length;
  var projeto = { sequences: lista, activeSequence: ativa };
  var ctx = { $: { global: {} }, app: { project: projeto, enableQE: function () {} },
    qe: { project: { newSequence: function (nome) { projeto._novaSilenciosa(nome); } } },
    Object: Object, Array: Array, Number: Number, String: String, Math: Math, Date: Date, Error: Error,
    RegExp: RegExp, Boolean: Boolean, parseFloat: parseFloat, parseInt: parseInt, isNaN: isNaN, isFinite: isFinite,
    eval: eval };
  vm.createContext(ctx);
  vm.runInContext(fonteJsx(JSX_EDITAR), ctx, { filename: JSX_EDITAR });
  return ctx;
}
function seqEditar(nome, id) {
  var lista = [];
  return { name: nome, sequenceID: id, end: 0, audioTracks: trilhas([trilha([])]), videoTracks: trilhas([trilha([])]),
    markers: { getFirstMarker: function () { return lista[0] || null; }, getNextMarker: function () { return null; },
      deleteMarker: function () {}, createMarker: function () { var m = { setColorByIndex: function () {} }; lista.push(m); return m; } } };
}

test("editar.jsx recusa escrever numa DECUPADO_*: música, grade, limpar/plantar/quantizar/apagar/promover markers", function () {
  var dec = seqEditar("DECUPADO_OURO_05", "seq-dec");
  var st = seqEditar("DECUPADO_OURO_05 [IDEIA A]", "seq-st");
  var ctx = hostEditar(dec, [st]);
  var recusa = /^ERRO esta é uma sequência de decupagem \(«DECUPADO_OURO_05»\).*nada foi alterado$/;
  assert.match(String(ctx.editarInserirMusica("C:/m.wav", "0", "", "Ctrl+Z")), recusa, "ativa = decupagem");
  assert.match(String(ctx.editarInserirMusica("C:/m.wav", "0", "", "Ctrl+Z", "seq-dec")), recusa, "por id");
  assert.match(String(ctx.editarGerarGrid("120", "0", "10", "1", "grid_c1", "0", "4000", "seq-dec")), recusa);
  assert.match(String(ctx.editarGerarGrid("120", "0", "10", "1", "grid_c1", "0", "4000", "")), recusa, "ativa");
  assert.match(String(ctx.editarLimparGrid("grid_c1", "seq-dec")), recusa);
  assert.match(String(ctx.editarLimparGridLote("grid_c1", "400", "seq-dec")), recusa);
  assert.match(String(ctx.editarPlantarMarkers("1,2", "trilha", "3", "seq-dec")), recusa);
  assert.match(String(ctx.editarQuantizarMarkers("[]", "seq-dec")), recusa);
  assert.match(String(ctx.editarApagarMarkersLote("400", "seq-dec")), recusa);
  assert.match(String(ctx.editarApagarMarkersPorGuid("a,b", "400", "seq-dec")), recusa);
  assert.match(String(ctx.editarPromoverMarkerDrop("seq-dec")), recusa);
  // a cópia de trabalho passa pela guarda (a régua dela pode ser escrita)
  assert.match(String(ctx.editarLimparGrid("grid_c1", "seq-st")), /^OK 0 markers removidos/);
  assert.match(String(ctx.editarGerarGrid("120", "0", "1", "1", "grid_c1", "0", "4000", "seq-st")), /^OK 3 markers/);
  assert.match(String(ctx.editarPlantarMarkers("1,2", "trilha", "3", "seq-st")), /^OK/);
});

test("editarInserirMusica aceita o sequenceId da ST mesmo com a decupagem ainda ativa no host", function () {
  var dec = seqEditar("DECUPADO_OURO_05", "seq-dec");
  var st = seqEditar("DECUPADO_OURO_05 [IDEIA A]", "seq-st");
  var ctx = hostEditar(dec, [st]);
  // sem caminho a função devolve o erro do caminho — prova que passou da guarda e resolveu a ST
  assert.equal(String(ctx.editarInserirMusica("", "0", "", "Ctrl+Z", "seq-st")), "ERRO sem caminho de música");
  assert.equal(String(ctx.editarInserirMusica("", "0", "", "Ctrl+Z", "nao-existe")), "ERRO sem sequência ativa");
});
