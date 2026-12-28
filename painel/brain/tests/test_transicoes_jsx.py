import json
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
TRANSICOES_JSX = RAIZ / "jsx" / "transicoes.jsx"
PORTAS_JS = RAIZ / "extension-vibe" / "js" / "v4" / "portas.js"


HARNESS = r"""
const fs = require("fs");
const vm = require("vm");
const codigo = fs.readFileSync(process.argv[1], "utf8")
  .replace(/^#target[^\n]*\n/m, "");
const ctx = {
  $: {global: {}},
  app: {project: {activeSequence: {}}, enableQE: function () {}}
};
vm.createContext(ctx);
vm.runInContext(codigo, ctx, {filename: process.argv[1]});

ctx._trTpf = function () { return 1; };
ctx._trColetarSel = function () { return []; };
ctx._trPontos = function () { return {pontos: [1, 2], maxTrack: 0}; };
ctx._trImportar = function (path) { return {path: path}; };
ctx._trAparOverlay = function () { return 8; };
ctx._trColocarAudio = function () { return {}; };
ctx._trColocarVideo = function (seq, item, ponto) {
  return ponto === 1 ? {clip: null} : {erro: "sem faixa livre"};
};

const parcialRaw = ctx.$.global.trAplicar(
  "overlay.mov", "", "Screen", 8, false, 1.5, 1, 1920, 1080, 0, 100
);
ctx._trColocarVideo = function () { return {erro: "sem faixa livre"}; };
const falhaRaw = ctx.$.global.trAplicar(
  "overlay.mov", "", "Screen", 8, false, 1.5, 1, 1920, 1080, 0, 100
);
ctx._trColocarVideo = function () { return {clip: {}}; };
ctx._trCoverScale = function () { throw new Error("acabamento indisponivel"); };
const acabamentoRaw = ctx.$.global.trAplicar(
  "overlay.mov", "", "Screen", 8, false, 1.5, 1, 1920, 1080, 0, 100
);
let importados = [], videos = 0, audios = 0;
ctx._trImportar = function (path) { importados.push(path); return {path:path}; };
ctx._trColocarVideo = function () { videos++; return {clip:{}}; };
ctx._trColocarAudio = function () { audios++; return {}; };
const soAudioRaw = ctx.$.global.trAplicar(
  "", "som.wav", "Screen", 8, false, 1.5, 1, 1920, 1080, 0, 100, "audio"
);
const provaAudio = {raw:soAudioRaw, importados:importados.slice(), videos:videos, audios:audios};
importados = []; videos = 0; audios = 0;
const soVideoRaw = ctx.$.global.trAplicar(
  "overlay.mov", "", "Screen", 8, false, 1.5, 1, 1920, 1080, 0, 100, "video"
);
const provaVideo = {raw:soVideoRaw, importados:importados.slice(), videos:videos, audios:audios};

process.stdout.write(JSON.stringify({
  parcialRaw: parcialRaw,
  parcial: JSON.parse(parcialRaw.replace(/^OK\s+/, "")),
  falhaRaw: falhaRaw,
  acabamento: JSON.parse(acabamentoRaw.replace(/^OK\s+/, "")),
  provaAudio: provaAudio, provaVideo: provaVideo
}));
"""


def test_transicoes_retorna_sucesso_parcial_sem_descartar_pontos_aplicados():
    proc = subprocess.run(
        ["node", "-e", HARNESS, str(TRANSICOES_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    resultado = json.loads(proc.stdout)
    parcial = resultado["parcial"]

    assert resultado["parcialRaw"].startswith("OK ")
    assert parcial == {
        "ok": False,
        "parcial": True,
        "pontos": 1,
        "falhas": 1,
        "total": 2,
        "avisos": [
            "1 overlay colocado sem acabamento (blend/escala)",
            "corte 2: sem faixa livre",
        ],
    }
    assert resultado["falhaRaw"].startswith("ERRO [overlay] corte 1:")
    assert resultado["acabamento"]["pontos"] == 2
    assert resultado["acabamento"]["falhas"] == 0
    assert resultado["acabamento"]["ok"] is True
    assert all("acabamento indisponivel" in aviso for aviso in resultado["acabamento"]["avisos"])
    assert resultado["provaAudio"]["raw"].startswith("OK ")
    assert resultado["provaAudio"]["importados"] == ["som.wav"]
    assert resultado["provaAudio"]["videos"] == 0
    assert resultado["provaAudio"]["audios"] == 2
    assert resultado["provaVideo"]["raw"].startswith("OK ")
    assert resultado["provaVideo"]["importados"] == ["overlay.mov"]
    assert resultado["provaVideo"]["videos"] == 2
    assert resultado["provaVideo"]["audios"] == 0


def test_modo_escolhido_tem_destaque_visual():
    portas = PORTAS_JS.read_text(encoding="utf-8")
    assert ".pt-blend .btn-mini.ativo" in portas


def test_bin_publico_de_transicoes_usa_marca_decupa_video():
    codigo = TRANSICOES_JSX.read_text(encoding="utf-8")
    assert 'var TR_BIN = "DECUPA.VIDEO ▸ TRANSIÇÕES";' in codigo
    assert "Transicoes CLIENTE" not in codigo


RECUPERAR_OVERLAY_HARNESS = r"""
const fs = require("fs");
const vm = require("vm");
const codigo = fs.readFileSync(process.argv[1], "utf8")
  .replace(/^#target[^\n]*\n/m, "");
const item = {nodeId:"overlay-1"};
const colocado = {
  nodeId:"track-overlay-1", projectItem:item,
  start:{ticks:String(Math.round(10.1768 * 254016000000))},
  end:{ticks:String(Math.round(10.5105 * 254016000000))},
  move:function (delta) {
    this.start.ticks = String(Math.round(Number(this.start.ticks) + delta * 254016000000));
    this.end.ticks = String(Math.round(Number(this.end.ticks) + delta * 254016000000));
  },
  remove:function () { this.removed = true; }, removed:false
};
const clips = {numItems:0};
const faixa = {
  clips:clips,
  overwriteClip:function () { clips[0] = colocado; clips.numItems = 1; }
};
const seq = {sequenceID:"seq-a", videoTracks:{numTracks:2, 1:faixa}};
const ctx = {$:{global:{}}, app:{project:{activeSequence:seq}, enableQE:function () {}}};
vm.createContext(ctx);
vm.runInContext(codigo, ctx, {filename:process.argv[1]});
ctx._trSequenciaEsperada = function () { return seq; };
ctx._trVideoLivreAcima = function () { return 1; };
const resposta = ctx._trColocarVideo(seq, item, 10.01,
  Math.round(0.3337 * 254016000000), 0, Math.round(254016000000 / 29.97), "seq-a");
process.stdout.write(JSON.stringify({achou:resposta.clip === colocado, erro:resposta.erro || null,
  recuperado:resposta.recuperado === true, removido:colocado.removed,
  centro:(Number(colocado.start.ticks)+Number(colocado.end.ticks))/2}));
"""


def test_recupera_overlay_que_o_premiere_deslocou_depois_do_corte():
    """O dump S6 provou start 10.1768 para um corte em 10.01."""
    proc = subprocess.run(
        ["node", "-e", RECUPERAR_OVERLAY_HARNESS, str(TRANSICOES_JSX)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    resultado = json.loads(proc.stdout)
    assert resultado["achou"] is True
    assert resultado["erro"] is None
    assert resultado["recuperado"] is True
    assert resultado["removido"] is False
    assert abs(resultado["centro"] - round(10.01 * 254016000000)) <= round(254016000000 / 29.97)




ORACLE_EXTERNO_HARNESS = r"""
const fs = require("fs"), vm = require("vm");
const codigo = fs.readFileSync(process.argv[1], "utf8").replace(/^#target[^\n]*\n/m, "");
function colecao(itens) { const c = {numItems:itens.length}; itens.forEach((x, i) => { c[i] = x; }); return c; }
function clip(ticks, path) { return {start:{ticks:String(ticks)}, projectItem:{getMediaPath:function () { return path; }}}; }
function faixas(n, mapa) { const c = {numTracks:n}; Object.keys(mapa).forEach((k) => { c[k] = {clips:colecao(mapa[k])}; }); return c; }
const seq = {sequenceID:"seq-a",
  videoTracks:faixas(5, {4:[clip("889945056000", "C:/media/overlay.mov")]}),
  audioTracks:faixas(3, {
    1:[clip("796712716800", "C:/media/overlay.mov")],
    2:[clip("796712716800", "C:/media/click.wav")]
  })};
const stale = {sequenceID:"seq-a",
  videoTracks:faixas(5, {4:[]}),
  audioTracks:faixas(3, {
    1:[clip("796712716800", "C:/media/overlay.mov")],
    2:[clip("796712716800", "C:/media/click.wav")]
  })};
const projeto = {_active:stale, sequences:{numSequences:1, 0:seq}, openCalls:0,
  openSequence:function (id) {
    if (String(id) !== "seq-a") { throw new Error("sequência inesperada"); }
    this.openCalls++;
  }};
Object.defineProperty(projeto, "activeSequence", {get:function () { return this._active; }});
const ctx = {$:{global:{}}, app:{project:projeto}, console:console,
  Math:Math, Number:Number, String:String, Boolean:Boolean, RegExp:RegExp, Error:Error,
  Object:Object, Date:Date, parseFloat:parseFloat, isNaN:isNaN};
vm.createContext(ctx); vm.runInContext(codigo, ctx, {filename:process.argv[1]});
const planos = "video,overlay,4,889945056000;audio,overlay,1,796712716800;audio,sfx,2,796712716800";
function chamar() {
  const raw = ctx.$.global.trSnapshotAplicacao("seq-a", "transicao123", planos,
    "C:/media/overlay.mov", "C:/media/click.wav");
  return JSON.parse(String(raw).replace(/^OK\s+/, ""));
}
const exato = chamar();
seq.videoTracks[4].clips[1] = clip("889945056000", "C:/media/overlay.mov");
seq.videoTracks[4].clips.numItems = 2;
projeto._active = stale;
const duplicado = chamar();
const ausente = ctx.$.global.trSnapshotAplicacao("seq-ausente", "transicao123", planos,
  "C:/media/overlay.mov", "C:/media/click.wav");
projeto._active = {sequenceID:"seq-outra"};
const trocada = ctx.$.global.trSnapshotAplicacao("seq-a", "transicao123", planos,
  "C:/media/overlay.mov", "C:/media/click.wav");
process.stdout.write(JSON.stringify({exato:exato, duplicado:duplicado,
  ausente:String(ausente), trocada:String(trocada), openCalls:projeto.openCalls}));
"""


def test_snapshot_externo_conta_equivalentes_por_track_inicio_e_origem():
    proc = subprocess.run(
        ["node", "-e", ORACLE_EXTERNO_HARNESS, str(TRANSICOES_JSX)], cwd=RAIZ,
        check=True, capture_output=True, text=True,
    )
    prova = json.loads(proc.stdout)
    assert prova["exato"]["ok"] is True
    assert prova["exato"]["requestId"] == "transicao123"
    assert [g["encontrados"] for g in prova["exato"]["grupos"]] == [1, 1, 1]
    assert prova["duplicado"]["grupos"][0]["encontrados"] == 2
    assert prova["openCalls"] == 2
    assert prova["ausente"].startswith("ERRO ")
    assert "oracle" in prova["ausente"]
    assert prova["trocada"].startswith("ERRO ")
    assert "ativa mudou" in prova["trocada"]


def test_porta_escolhe_helper_no_mac_e_cep_direto_no_windows():
    codigo = PORTAS_JS.read_text(encoding="utf-8")
    inicio = codigo.index('executarNoContextoDaPorta("Aplicar transições"')
    fim = codigo.index("}).then(function (r)", inicio)
    rota = codigo[inicio:fim]

    assert "if (env && env.isMac)" in rota
    assert "trAplicarAtomica(args, sequenceID)" in rota
    assert 'chamarTr("trAplicar", args.concat([sequenceID]))' in rota
    assert "transicao_commit" in codigo
    assert "rampHelperSaudavel" in codigo


PREPARO_ATOMICO_HARNESS = r"""
const fs = require("fs");
const vm = require("vm");
const codigo = fs.readFileSync(process.argv[1], "utf8").replace(/^#target[^\n]*\n/m, "");
function colecao(itens) { const c = {numItems:itens.length}; itens.forEach((x, i) => { c[i] = x; }); return c; }
function fonte(id, path) {
  const item = {nodeId:id, type:"CLIP", _in:"111", _out:"999",
    getMediaPath:function () { return path; }};
  item.getInPoint = function () { return {ticks:item._in}; };
  item.getOutPoint = function () { return {ticks:item._out}; };
  item.setInPoint = function (ticks) { item._in=String(ticks); };
  item.setOutPoint = function (ticks) { item._out=String(ticks); };
  return item;
}
const ovItem = fonte("ov", "/overlay.mov"), sfxItem = fonte("sfx", "/som.wav");
const video = {nodeId:"dv", projectItem:ovItem, start:{ticks:"100"}, end:{ticks:"190"}};
const ovAudio = {nodeId:"da", projectItem:ovItem, start:{ticks:"0"}, end:{ticks:"90"}};
const sfxAudio = {nodeId:"ds", projectItem:sfxItem, start:{ticks:"40"}, end:{ticks:"80"}};
const donor = {name:"tmp", sequenceID:"donor", videoTracks:{numTracks:1, 0:{clips:colecao([video])}},
  audioTracks:{numTracks:2, 0:{clips:colecao([ovAudio])}, 1:{clips:colecao([])}}};
const target = {sequenceID:"target", videoTracks:{numTracks:2}, audioTracks:{numTracks:2}};
const acabamento = [];
const ctx = {$:{global:{}}, app:{project:{activeSequence:target,
  rootItem:{children:colecao([ovItem, sfxItem])}, sequences:{numSequences:1, 0:target},
  openSequence:function () {}}, enableQE:function () {}}};
vm.createContext(ctx); vm.runInContext(codigo, ctx, {filename:process.argv[1]});
ctx._trSequenciaEsperada = function (id) { return id === "donor" ? donor : target; };
ctx._trTpf = function () { return 10; };
ctx._trColetarSel = function () { return []; };
ctx._trPontos = function () { return {pontos:[10.01], maxTrack:0}; };
ctx._trImportar = function (path) { return /som/.test(path) ? sfxItem : ovItem; };
ctx._trAparOverlay = function () { return 90; };
ctx._trCriarSequenciaTecnica = function () { return donor; };
ctx._trCoverScale = function () { acabamento.push("escala"); return true; };
ctx._trSetBlend = function () { acabamento.push("blend"); return true; };
ctx._trSetOpacity = function () { acabamento.push("opacidade"); return true; };
ctx._trSetGanho = function () { acabamento.push("ganho"); return true; };
ctx._trColocarAudio = function () {
  donor.audioTracks[1].clips = colecao([sfxAudio]); return {clip:sfxAudio, erro:null};
};
const raw = ctx.$.global.trPrepararAplicacao("overlay.mov", "som.wav", "Screen", 8, false,
  1.5, 1, 1920, 1080, 0, 80, "ambos", "target", "transicao123");
process.stdout.write(JSON.stringify({preparo:JSON.parse(raw.replace(/^OK\s+/, "")), acabamento:acabamento}));
"""


def test_preparo_emite_overlay_acabado_e_todos_os_doadores_sem_mutar_o_alvo():
    proc = subprocess.run(
        ["node", "-e", PREPARO_ATOMICO_HARNESS, str(TRANSICOES_JSX)], cwd=RAIZ,
        check=True, capture_output=True, text=True,
    )
    prova = json.loads(proc.stdout)
    assert prova["acabamento"] == ["escala", "blend", "opacidade", "ganho"]
    preparo = prova["preparo"]
    assert preparo["targetSequenceGuid"] == "target"
    assert preparo["donorSequenceGuid"] == "donor"
    assert preparo["pontos"] == 1
    assert [(c["media"], c["papel"], c["targetTrack"]) for c in preparo["clones"]] == [
        ("video", "overlay", 2), ("audio", "overlay", 2), ("audio", "sfx", 3),
    ]
    assert [(c["donorProjectItemId"], c["donorPath"]) for c in preparo["clones"]] == [
        ("ov", "/overlay.mov"), ("ov", "/overlay.mov"), ("sfx", "/som.wav"),
    ]


def test_preparo_alinha_overlay_impar_ao_quadro_e_normaliza_origem_do_doador():
    proc = subprocess.run(
        ["node", "-e", PREPARO_ATOMICO_HARNESS, str(TRANSICOES_JSX)], cwd=RAIZ,
        check=True, capture_output=True, text=True,
    )
    preparo = json.loads(proc.stdout)["preparo"]
    corte = round(10.01 * 254016000000)
    clones = {(item["media"], item["papel"]): int(item["targetStartTicks"])
              for item in preparo["clones"]}

    assert clones[("video", "overlay")] == corte - 50
    assert clones[("audio", "overlay")] == corte - 50
    assert clones[("audio", "sfx")] == corte - 10
    assert clones[("video", "overlay")] % 10 == 0


LIMPEZA_TIMEOUT_HARNESS = r"""
const fs = require("fs");
const vm = require("vm");
const codigo = fs.readFileSync(process.argv[1], "utf8").replace(/^#target[^\n]*\n/m, "");
function sequencias(lista) {
  const out = {numSequences:lista.length};
  lista.forEach(function (item, index) { out[index] = item; });
  return out;
}
const target = {name:"alvo", sequenceID:"target",
  videoTracks:{numTracks:0}, audioTracks:{numTracks:0}};
const donor = {name:"DECUPA_TR_TMP_transicao123", sequenceID:"donor", close:function () { this.closed = true; }};
let seqs = sequencias([target, donor]);
const bin = {nodeId:"bin", name:"DECUPA.VIDEO ▸ TRANSIÇÕES", children:{numItems:0},
  deleteBin:function () { presentes.bin = false; return true; }};
const itens = {ov:{nodeId:"ov"}, sfx:{nodeId:"sfx"}, bin:bin};
const presentes = {ov:true, sfx:true, bin:true};
const project = {
  activeSequence:target,
  rootItem:{children:{numItems:0}},
  get sequences() { return seqs; },
  deleteSequence:function (seq) {
    if (seq !== donor) return false;
    seqs = sequencias([target]); return true;
  },
  openSequence:function () {}
};
const ctx = {$:{global:{}, sleep:function () {}}, app:{project:project, enableQE:function () {}}};
vm.createContext(ctx); vm.runInContext(codigo, ctx, {filename:process.argv[1]});
ctx._trSequenciaEsperada = function (id) { if (id !== "target") throw new Error("alvo errado"); return target; };
ctx._trAlvoReferenciaItens = function () { return []; };
ctx._trItemPorNodeId = function (id) {
  return {item:presentes[id] ? itens[id] : null, inconclusiva:false};
};
ctx._trDescartarItemImportado = function (_item, id) { presentes[id] = false; return true; };
const raw = ctx.$.global.trDescartarPreparacao(
  "target", "transicao123", "ov|sfx", "1", "bin", "donor", "1"
);
process.stdout.write(raw);
"""


def test_timeout_descarta_sequencia_imports_e_bin_por_recibo_exato():
    proc = subprocess.run(
        ["node", "-e", LIMPEZA_TIMEOUT_HARNESS, str(TRANSICOES_JSX)], cwd=RAIZ,
        check=True, capture_output=True, text=True,
    )
    prova = json.loads(proc.stdout.replace("OK ", "", 1))
    assert prova == {
        "ok": True,
        "limpo": True,
        "sequenciasRemovidas": 1,
        "itensRemovidos": 2,
        "binRemovido": True,
        "timelinePossivelmenteAlterada": False,
        "residuos": [],
    }


PREPARO_ABORT_HARNESS = r"""
const fs = require("fs");
const vm = require("vm");
const scenario = process.argv[2];
const codigo = fs.readFileSync(process.argv[1], "utf8").replace(/^#target[^\n]*\n/m, "");
let nextId = 1;
function collection(items) {
  const out = {numItems:items.length};
  items.forEach(function (item, index) { out[index] = item; });
  return out;
}
function syncChildren(bin) { bin.children = collection(bin._children); }
function detach(item) {
  if (!item._parent) return;
  item._parent._children = item._parent._children.filter(function (child) { return child !== item; });
  syncChildren(item._parent); item._parent = null;
}
function attach(bin, item) { detach(item); item._parent = bin; bin._children.push(item); syncChildren(bin); }
function makeBin(name, parent) {
  const bin = {name:name, nodeId:"bin-" + nextId++, type:"BIN", _children:[], _parent:null};
  syncChildren(bin);
  bin.createBin = function (childName) { const child = makeBin(childName, bin); return child; };
  bin.deleteBin = function () {
    if (scenario === "inconclusive" && name === "DECUPA.VIDEO ▸ TRANSIÇÕES") return false;
    bin._children.slice().forEach(function (item) { detach(item); item._deleted = true; });
    detach(bin); bin._deleted = true; return true;
  };
  if (parent) attach(parent, bin);
  return bin;
}
function makeMedia(name, mediaPath, parent, existing) {
  const item = {name:name, nodeId:(existing ? "keep-" : "new-") + nextId++, type:"CLIP",
    _parent:null, _deleted:false, _in:"111", _out:"999",
    getMediaPath:function () { return mediaPath; },
    getInPoint:function () { return {ticks:item._in}; },
    getOutPoint:function () { return {ticks:item._out}; },
    clearInPoint:function () { item._in="0"; }, clearOutPoint:function () { item._out="1000"; },
    setInPoint:function (ticks) { item._in=String(ticks); },
    setOutPoint:function (ticks) { item._out=String(ticks); }};
  item.moveBin = function (destino) {
    if (scenario === "inconclusive" && !existing) return false;
    attach(destino, item); return true;
  };
  attach(parent, item); return item;
}
const root = makeBin("ROOT", null);
let transitionBin = null, keep = null, reused = null;
if (scenario === "after_sequence" || scenario === "effect" || scenario === "inconclusive") {
  transitionBin = root.createBin("DECUPA.VIDEO ▸ TRANSIÇÕES");
  keep = makeMedia("keep.mov", "/keep.mov", transitionBin, true);
  if (scenario === "after_sequence") {
    reused = makeMedia("overlay.mov", "/overlay.mov", transitionBin, true);
  }
}
function sequenceCollection(items) {
  const out = {numSequences:items.length};
  items.forEach(function (item, index) { out[index] = item; });
  return out;
}
const target = {name:"alvo", sequenceID:"target",
  videoTracks:{numTracks:0}, audioTracks:{numTracks:0}};
let sequences = [target];
if (scenario === "unrelated_abort" || scenario === "unrelated_success") {
  sequences.push({name:"DECUPA_TR_TMP_outro_pedido", sequenceID:"foreign-seq", close:function () {}});
}
if (scenario === "collision") {
  sequences.push({name:"DECUPA_TR_TMP_transacao123", sequenceID:"collision-original", close:function () {}});
}
const project = {
  activeSequence:target, rootItem:root,
  get sequences() { return sequenceCollection(sequences); },
  importFiles:function (paths, _quiet, bin) {
    makeMedia(String(paths[0]).split("/").pop(), String(paths[0]), bin, false); return true;
  },
  deleteSequence:function (seq) {
    if (scenario === "inconclusive") return false;
    sequences = sequences.filter(function (item) { return item !== seq; }); return true;
  },
  openSequence:function (id) {
    const found = sequences.find(function (item) { return String(item.sequenceID) === String(id); });
    if (found) project.activeSequence = found;
  }
};
function snapshot() {
  let bins = 0, media = 0, tempSequences = 0, technicalSequenceIds = [];
  function walk(bin) {
    bin._children.forEach(function (item) {
      if (item.type === "BIN") { if (item.name === "DECUPA.VIDEO ▸ TRANSIÇÕES") bins++; walk(item); }
      else if (!item._deleted && String(item.nodeId).indexOf("new-") === 0) media++;
    });
  }
  walk(root);
  sequences.forEach(function (seq) {
    if (/^DECUPA_TR_TMP_/.test(seq.name || "")) {
      tempSequences++; technicalSequenceIds.push(String(seq.sequenceID || ""));
    }
  });
  technicalSequenceIds.sort();
  return {newMedia:media, transitionBins:bins, tempSequences:tempSequences,
    technicalSequenceIds:technicalSequenceIds,
    keepPresent:!!(keep && !keep._deleted && keep._parent),
    reusedPresent:!!(reused && !reused._deleted && reused._parent),
    reusedIn:reused ? reused._in : null, reusedOut:reused ? reused._out : null};
}
const before = snapshot();
const ctx = {$:{global:{}, sleep:function () {}}, File:function (value) { this.fsName=String(value); },
  app:{project:project, enableQE:function () {}}};
vm.createContext(ctx); vm.runInContext(codigo, ctx, {filename:process.argv[1]});
ctx._trTpf = function () { return 1; };
ctx._trColetarSel = function () { return []; };
ctx._trPontos = function () { return {pontos:[1], maxTrack:0}; };
ctx._trCriarSequenciaTecnica = function (name, item) {
  if (scenario === "after_import") return null;
  const clip = {nodeId:"track-video", projectItem:item, start:{ticks:"0"}, end:{ticks:"8"}};
  const clips = scenario === "after_sequence" || scenario === "unrelated_abort" ?
    collection([]) : collection([clip]);
  const donor = {name:name, sequenceID:"donor-" + nextId++, close:function () {},
    videoTracks:{numTracks:1, 0:{clips:clips}}, audioTracks:{numTracks:1, 0:{clips:collection([])}}};
  sequences.push(donor); return donor;
};
ctx._trCoverScale = function () { return scenario !== "effect" && scenario !== "inconclusive"; };
ctx._trSetBlend = function () { return true; };
ctx._trSetOpacity = function () { return true; };
ctx._trSetGanho = function () { return true; };
ctx._trColocarAudio = function () { return {clip:null, erro:"falha de áudio controlada"}; };
const mode = scenario === "audio" ? "ambos" : "video";
const sound = scenario === "audio" ? "/sound.wav" : "";
const raw = ctx.$.global.trPrepararAplicacao("/overlay.mov", sound, "Screen", 8, false,
  1.5, 1, 1920, 1080, 0, 100, mode, "target", "transacao123");
let payload = null;
if (/^OK\s+\{/.test(raw)) payload = JSON.parse(raw.replace(/^OK\s+/, ""));
process.stdout.write(JSON.stringify({scenario:scenario, raw:raw, payload:payload,
  before:before, after:snapshot()}));
"""


def _run_preparo_abort(scenario: str) -> dict:
    proc = subprocess.run(
        ["node", "-e", PREPARO_ABORT_HARNESS, str(TRANSICOES_JSX), scenario],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
    return json.loads(proc.stdout)


def test_rota_cep_sem_preparo_externo_preserva_erro_honesto_do_jsx():
    portas = PORTAS_JS.read_text(encoding="utf-8")
    assert 'chamarTr("trCancelarPreparacao"' not in portas
    assert 'chamarTr("trAplicar", args.concat([sequenceID]))' in portas

    harness = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const codigo = fs.readFileSync(process.argv[1], "utf8").replace(/^#target[^\n]*\n/m, "");
const alvo = {sequenceID:"seq-a"};
const ctx = {$:{global:{}}, app:{project:{activeSequence:alvo}, enableQE:function () {}}};
vm.createContext(ctx); vm.runInContext(codigo, ctx, {filename:process.argv[1]});
ctx._trSequenciaEsperada = function () { return alvo; };
ctx._trTpf = function () { return 1; };
ctx._trColetarSel = function () { return []; };
ctx._trPontos = function () { return {pontos:[1], maxTrack:0}; };
ctx._trImportar = function () { return {nodeId:"overlay"}; };
ctx._trAparOverlay = function () { return 8; };
ctx._trColocarVideo = function () { return {erro:"sem faixa livre"}; };
const raw = ctx.$.global.trAplicar(
  "overlay.mov", "", "Screen", 8, false, 1.5, 1, 1920, 1080, 0, 100, "video", "seq-a"
);
assert.ok(/^ERRO \[overlay\] corte 1: sem faixa livre/.test(raw),
  "a rota direta deve relatar a causa do JSX sem fingir sucesso");
"""
    proc = subprocess.run(
        ["node", "-e", harness, str(TRANSICOES_JSX)], cwd=RAIZ,
        check=True, capture_output=True, text=True,
    )
    assert proc.returncode == 0


def test_selecao_exige_exatamente_dois_takes_adjacentes_na_mesma_faixa_e_overlay_no_corte():
    harness = r'''const fs=require("fs"),vm=require("vm");
const codigo=fs.readFileSync(process.argv[1],"utf8").replace(/^#target[^\n]*\n/m,"");
const ctx={$:{global:{}},app:{project:{activeSequence:{}},enableQE:function(){}}};
vm.createContext(ctx);vm.runInContext(codigo,ctx);
function pontos(a){return ctx._trPontos(a);}
const ok=pontos([{track:1,startSec:10,endSec:20},{track:1,startSec:20+1/254016000000,endSec:30}]);
const tres=pontos([{track:1,startSec:0,endSec:1},{track:1,startSec:1,endSec:2},{track:1,startSec:2,endSec:3}]);
const faixa=pontos([{track:1,startSec:0,endSec:1},{track:2,startSec:1,endSec:2}]);
const gap=pontos([{track:1,startSec:0,endSec:1},{track:1,startSec:1.1,endSec:2}]);
process.stdout.write(JSON.stringify({ok:ok,tres:tres,faixa:faixa,gap:gap}));'''
    proc = subprocess.run(["node", "-e", harness, str(TRANSICOES_JSX)], cwd=RAIZ,
                          check=True, capture_output=True, text=True)
    prova = json.loads(proc.stdout)
    assert len(prova["ok"]["pontos"]) == 1
    assert "exatamente 2" in prova["tres"]["motivo"]
    assert "mesma faixa" in prova["faixa"]["motivo"]
    assert "adjacentes" in prova["gap"]["motivo"]


def test_sfx_deslocado_com_rollback_falhando_nunca_finge_sucesso():
    harness = r'''const fs=require("fs"),vm=require("vm");
const codigo=fs.readFileSync(process.argv[1],"utf8").replace(/^#target[^\n]*\n/m,"");
const item={nodeId:"sfx"}; const clip={nodeId:"novo",projectItem:item,start:{ticks:"1000"},end:{ticks:"2000"},remove:function(){throw Error("locked")}};
const track={clips:{numItems:1,0:clip},overwriteClip:function(){}};
const seq={sequenceID:"s",audioTracks:{numTracks:1,0:track}};
const ctx={$:{global:{}},app:{project:{activeSequence:seq},enableQE:function(){}}};
vm.createContext(ctx);vm.runInContext(codigo,ctx);ctx._trSequenciaEsperada=function(){return seq;};
ctx._trAudioLivre=function(){return 0;};
const r=ctx._trColocarAudio(seq,item,0,1,0,10,"s"); process.stdout.write(JSON.stringify(r));'''
    proc = subprocess.run(["node", "-e", harness, str(TRANSICOES_JSX)], cwd=RAIZ,
                          check=True, capture_output=True, text=True)
    resultado = json.loads(proc.stdout)
    assert resultado["clip"] is None
    assert "alinhado" in resultado["erro"]


def test_ambos_falha_sfx_remove_overlay_e_nao_retorna_ok():
    harness = r'''const fs=require("fs"),vm=require("vm");
const c=fs.readFileSync(process.argv[1],"utf8").replace(/^#target[^\n]*\n/m,"");
const clip={remove:function(){clip.removed=true;},removed:false}; const seq={sequenceID:"s"};
const x={$:{global:{}},app:{project:{activeSequence:seq},enableQE:function(){}}};vm.createContext(x);vm.runInContext(c,x);
x._trSequenciaEsperada=function(){return seq;};x._trTpf=function(){return 1;};x._trColetarSel=function(){return[];};x._trPontos=function(){return{pontos:[1],maxTrack:0};};x._trImportar=function(){return{};};x._trAparOverlay=function(){return 8;};x._trColocarVideo=function(){return{clip:clip};};x._trColocarAudio=function(){return{erro:"sfx falhou"};};
x._trCoverScale=function(){return true;};x._trSetBlend=function(){return true;};
process.stdout.write(x.$.global.trAplicar("o","s","Screen",8,false,1,1,0,0,0,100,"ambos","s"));'''
    p = subprocess.run(["node", "-e", harness, str(TRANSICOES_JSX)], cwd=RAIZ, check=True, capture_output=True, text=True)
    assert p.stdout.startswith("ERRO ")


AUDIO_DESLOCADO_HARNESS = r"""
const fs = require("fs");
const vm = require("vm");
const codigo = fs.readFileSync(process.argv[1], "utf8").replace(/^#target[^\n]*\n/m, "");
function colecao(itens) { const c = {numItems:itens.length}; itens.forEach((x, i) => { c[i] = x; }); return c; }
const sfxItem = {nodeId:"sfxItem", getMediaPath:function () { return "/sfx.wav"; }};
const outroItem = {nodeId:"outroItem", getMediaPath:function () { return "/outro.wav"; }};
function clip(id, pi, start, end) { return {nodeId:id, projectItem:pi, start:{ticks:String(start)}, end:{ticks:String(end)}}; }
let clips = [clip("audioAntigo", outroItem, 0, 1000)];
const faixa = {clips:colecao(clips), overwriteClip:function (item, ticks) {
  const inicioPedido = Number(ticks);
  clips.push(clip("sfxNovoDeslocado", item, inicioPedido + 42, inicioPedido + 42042));
  this.clips = colecao(clips);
}};
const seq = {sequenceID:"donor", audioTracks:{numTracks:1, 0:faixa}, videoTracks:{numTracks:0}};
const ctx = {$:{global:{}}, app:{project:{activeSequence:seq}, enableQE:function () {}}};
vm.createContext(ctx); vm.runInContext(codigo, ctx, {filename:process.argv[1]});
ctx._trSequenciaEsperada = function () { return seq; };
ctx._trAudioLivre = function () { return 0; };
ctx._trAddAudioTrack = function () { return -1; };
const r = ctx._trColocarAudio(seq, sfxItem, 1, 1, 0, 100, "donor");
process.stdout.write(JSON.stringify({erro:r.erro || "", nodeId:r.clip && r.clip.nodeId || ""}));
"""


def test_colocar_audio_localiza_sfx_novo_por_project_item_quando_premiere_desloca_inicio():
    proc = subprocess.run(
        ["node", "-e", AUDIO_DESLOCADO_HARNESS, str(TRANSICOES_JSX)], cwd=RAIZ,
        check=True, capture_output=True, text=True,
    )
    prova = json.loads(proc.stdout)
    assert prova["erro"] == ""
    assert prova["nodeId"] == "sfxNovoDeslocado"


QE_AUDIO_TRACK_HARNESS = r"""
const fs = require("fs");
const vm = require("vm");
const codigo = fs.readFileSync(process.argv[1], "utf8").replace(/^#target[^\n]*\n/m, "");
const cenario = process.argv[2];
function colecao(itens) {
  const c = {numItems:itens.length};
  itens.forEach(function (x, i) { c[i] = x; });
  return c;
}
function trackOcupada(item) {
  return {clips:colecao([{nodeId:"ocupado", projectItem:item,
    start:{ticks:"0"}, end:{ticks:"999999999999"}}])};
}
function trackNova() {
  const track = {clips:colecao([])};
  track.overwriteClip = function (item, ticks) {
    const inicio = Number(ticks);
    this.clips = colecao([{nodeId:"sfx-materializado", projectItem:item,
      start:{ticks:String(inicio)}, end:{ticks:String(inicio + 254016000000)}}]);
  };
  return track;
}
const outroItem = {nodeId:"outro", getMediaPath:function () { return "/outro.wav"; }};
const sfxItem = {nodeId:"sfx", getMediaPath:function () { return "/sfx.wav"; }};
const donorTracks = {numTracks:1, 0:trackOcupada(outroItem)};
const targetTracks = {numTracks:1, 0:trackOcupada(outroItem)};
const donor = {sequenceID:"donor", audioTracks:donorTracks, videoTracks:{numTracks:0}};
const target = {sequenceID:"target", audioTracks:targetTracks, videoTracks:{numTracks:0}};
const chamadas = [];
const qseq = {guid:cenario === "stale" ? "target" : "donor", addTracks:function () {
  const args = Array.prototype.slice.call(arguments);
  chamadas.push(args);
  if (cenario === "stale") {
    targetTracks[targetTracks.numTracks] = trackNova();
    targetTracks.numTracks++;
    return;
  }
  const esperado = [0, 0, 1, 1, 1, 0, 1, 0];
  if (JSON.stringify(args) !== JSON.stringify(esperado)) {
    throw new Error("assinatura QE invalida");
  }
  donorTracks[donorTracks.numTracks] = trackNova();
  donorTracks.numTracks++;
}};
const ctx = {$:{global:{}}, app:{project:{activeSequence:donor}, enableQE:function () {}},
  qe:{project:{getActiveSequence:function () { return qseq; }}}};
vm.createContext(ctx); vm.runInContext(codigo, ctx, {filename:process.argv[1]});
const r = ctx._trColocarAudio(donor, sfxItem, 1, 1, 0, 10, "donor");
process.stdout.write(JSON.stringify({erro:r.erro || "", clip:r.clip && r.clip.nodeId || "",
  chamadas:chamadas, donorTracks:donorTracks.numTracks, targetTracks:targetTracks.numTracks}));
"""


def _rodar_qe_audio_track(cenario):
    proc = subprocess.run(
        ["node", "-e", QE_AUDIO_TRACK_HARNESS, str(TRANSICOES_JSX), cenario], cwd=RAIZ,
        check=True, capture_output=True, text=True,
    )
    return json.loads(proc.stdout)


def _assert_abort_limpo(prova: dict) -> None:
    assert prova["payload"] is not None, prova["raw"]
    assert prova["payload"]["ok"] is False
    assert prova["payload"]["limpo"] is True
    assert prova["payload"]["residuos"] == []
    assert prova["after"] == prova["before"]


def test_preparo_falha_apos_import_e_remove_item_bin_criados():
    _assert_abort_limpo(_run_preparo_abort("after_import"))


def test_preparo_falha_apos_sequencia_tecnica_e_preserva_item_preexistente():
    prova = _run_preparo_abort("after_sequence")
    _assert_abort_limpo(prova)
    assert prova["after"]["keepPresent"] is True


def test_preparo_falha_durante_audio_ou_efeito_sem_deixar_artefatos():
    _assert_abort_limpo(_run_preparo_abort("audio"))
    _assert_abort_limpo(_run_preparo_abort("effect"))


def test_preparo_com_limpeza_inconclusiva_falha_fechado_e_nomeia_acao():
    prova = _run_preparo_abort("inconclusive")
    assert prova["payload"] is not None, prova["raw"]
    assert prova["payload"]["ok"] is False
    assert prova["payload"]["limpo"] is False
    assert prova["payload"]["residuos"]
    assert "sem salvar" in prova["payload"]["acao"].lower()
    assert prova["after"]["newMedia"] > prova["before"]["newMedia"]
    assert prova["after"]["tempSequences"] > prova["before"]["tempSequences"]


def test_sequencia_tecnica_preexistente_nao_relacionada_sobrevive_abort_e_success():
    abortado = _run_preparo_abort("unrelated_abort")
    _assert_abort_limpo(abortado)
    assert abortado["after"]["technicalSequenceIds"] == ["foreign-seq"]

    sucesso = _run_preparo_abort("unrelated_success")
    assert sucesso["payload"] is not None, sucesso["raw"]
    assert sucesso["payload"]["ok"] is True
    assert "foreign-seq" in sucesso["after"]["technicalSequenceIds"]
    assert sucesso["payload"]["donorSequenceGuid"] in sucesso["after"]["technicalSequenceIds"]


def test_colisao_com_id_tecnico_exato_aborta_antes_de_mutar():
    prova = _run_preparo_abort("collision")
    assert prova["raw"].startswith("ERRO ")
    assert "existe" in prova["raw"].lower()
    assert "nada foi alterado" in prova["raw"].lower()
    assert prova["payload"] is None
    assert prova["after"] == prova["before"]


def test_add_audio_track_recusa_qe_stale_antes_de_mutar_qualquer_sequencia():
    prova = _rodar_qe_audio_track("stale")
    assert prova["chamadas"] == []
    assert prova["targetTracks"] == 1
    assert prova["donorTracks"] == 1
    assert "outra sequ" in prova["erro"].lower()


def test_add_audio_track_pp2026_materializa_sfx_na_doadora_com_oito_argumentos():
    prova = _rodar_qe_audio_track("donor")
    assert prova["erro"] == ""
    assert prova["clip"] == "sfx-materializado"
    assert prova["donorTracks"] == 2
    assert prova["targetTracks"] == 1
    assert prova["chamadas"] == [[0, 0, 1, 1, 1, 0, 1, 0]]


PREPARO_PRESERVA_CAUSA_SFX_HARNESS = r"""
const fs = require("fs");
const vm = require("vm");
const codigo = fs.readFileSync(process.argv[1], "utf8").replace(/^#target[^\n]*\n/m, "");
function colecao(itens) { const c = {numItems:itens.length}; itens.forEach(function (x, i) { c[i] = x; }); return c; }
const ovItem = {nodeId:"ov", getMediaPath:function () { return "/overlay.mov"; }};
const sfxItem = {nodeId:"sfx", getMediaPath:function () { return "/som.wav"; }};
const video = {nodeId:"dv", projectItem:ovItem, start:{ticks:"0"}, end:{ticks:"1000"}};
const ovAudio = {nodeId:"da", projectItem:ovItem, start:{ticks:"0"}, end:{ticks:"1000"}};
const donor = {name:"tmp", sequenceID:"donor", videoTracks:{numTracks:1, 0:{clips:colecao([video])}},
  audioTracks:{numTracks:1, 0:{clips:colecao([ovAudio])}}};
const target = {sequenceID:"target", videoTracks:{numTracks:2}, audioTracks:{numTracks:2}};
const ctx = {$:{global:{}}, app:{project:{activeSequence:target, openSequence:function () {}}, enableQE:function () {}}};
vm.createContext(ctx); vm.runInContext(codigo, ctx, {filename:process.argv[1]});
ctx._trLimparSequenciasTecnicas = function () {};
ctx._trLimparPreparacaoRecibo = function () { return {ok:true}; };
ctx._trSequenciaEsperada = function (id) { return id === "donor" ? donor : target; };
ctx._trSequenciaTecnicaExata = function () { return {ok:true, existe:false}; };
ctx._trCapturarEstadoFonte = function () { return true; };
ctx._trRestaurarEstadosFonte = function () { return {ok:true}; };
ctx._trAbortarPreparacao = function (_etapa, motivo) { return "ERRO " + motivo; };
ctx._trTpf = function () { return 10; };
ctx._trColetarSel = function () { return []; };
ctx._trPontos = function () { return {pontos:[10.01], maxTrack:0}; };
ctx._trImportar = function (path) { return /som/.test(path) ? sfxItem : ovItem; };
ctx._trAparOverlay = function () { return 1000; };
ctx._trCriarSequenciaTecnica = function () { return donor; };
ctx._trCoverScale = function () { return true; };
ctx._trSetBlend = function () { return true; };
ctx._trSetOpacity = function () { return true; };
ctx._trColocarAudio = function () { return {clip:null, erro:"causa-qe-doadora-stale"}; };
const raw = ctx.$.global.trPrepararAplicacao("overlay.mov", "som.wav", "Screen", 8, false,
  1.5, 1, 1920, 1080, 0, 100, "ambos", "target", "transicao123");
process.stdout.write(String(raw));
"""


def test_preparo_fail_closed_preserva_causa_exata_do_sfx():
    proc = subprocess.run(
        ["node", "-e", PREPARO_PRESERVA_CAUSA_SFX_HARNESS, str(TRANSICOES_JSX)], cwd=RAIZ,
        check=True, capture_output=True, text=True,
    )
    assert proc.stdout.startswith("ERRO [preparo]")
    assert "causa-qe-doadora-stale" in proc.stdout
