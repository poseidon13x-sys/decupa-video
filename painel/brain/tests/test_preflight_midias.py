# -*- coding: utf-8 -*-
"""Preflight da montagem: mídia fora do projeto (conserto de 02/08/2026).

Bug real: o editor montou com a grade de markers e recebeu
`preflight da montagem falhou {"falhas":1,"semMedia":1,"total":73}` — quando eram
**17** mídias que nunca tinham sido importadas (o evento veio de outro PC). O
preflight parava no 1º clipe, então o número mentia e mandava procurar o problema
errado. Aqui se protege:

  • a varredura conta e NOMEIA todas as mídias que faltam, antes de abortar;
  • o casamento é por caminho COMPLETO (dois cartões com o mesmo nome de arquivo
    não podem casar a mídia errada calados);
  • a importação oferecida pelo painel delega ao resolvedor único de midia.jsx,
    que confere e importa o mesmo caminho no lado do Premiere;
  • o painel oferece importar e montar (fluxo.js/ponte.js ligados).
"""

import json
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
CRIAR_JSX = RAIZ / "jsx" / "criar_sequencia.jsx"
FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
PONTE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js"


HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const jsx = process.argv[1];
function lista(itens, chave) {
  const c = {_itens: itens.slice()};
  c.sync = function () {
    Object.keys(c).filter(k => /^\d+$/.test(k)).forEach(k => delete c[k]);
    c._itens.forEach((x, i) => c[i] = x);
    c[chave] = c._itens.length;
  };
  c.sync(); return c;
}
function Time() { this.seconds = 0; this.ticks = "0"; }

// no disco: as 4 mídias do plano existem, MENOS a DJI_9999.MOV (offline de verdade)
const NO_DISCO = {
  "G:/evento/1/P1054891.MOV": true,
  "G:/evento/3/P1054891.MOV": true,
  "G:/evento/5/C0021.MP4": true,
  "G:/evento/drone/DJI_9999.MOV": false
};
function projetoItem(nome, path, id) {
  return {name: nome, nodeId: id, children: lista([], "numItems"),
          getMediaPath: () => path, createSubClip: () => null,
          moveBin: () => {}, deleteBin: () => {}};
}
// o projeto começa só com a mídia da pasta 1
const pi1 = projetoItem("P1054891.MOV", "G:/evento/1/P1054891.MOV", "pi1");
const bins = [];
const root = {children: lista([pi1], "numItems"), createBin(nome) {
  const b = {name: nome, type: 2, children: lista([], "numItems"),
             createBin: root.createBin};
  bins.push(b); this.children._itens.push(b); this.children.sync(); return b;
}};
const importados = [];
const project = {rootItem: root, sequences: lista([], "numSequences"),
  importFiles(caminhos, sobrepor, bin, numerar) {
    caminhos.forEach(function (p) {
      importados.push({path: p, bin: bin && bin.name});
      const it = projetoItem(p.split("/").pop(), p, "imp-" + importados.length);
      bin.children._itens.push(it); bin.children.sync();
    });
    return true;
  }};
const plano = {clips: [
  {orig: "G:/evento/1/P1054891.MOV", in: 0, out: 2, start: 0, dur_timeline_s: 2, track: 0},
  {orig: "G:/evento/3/P1054891.MOV", in: 0, out: 2, start: 2, dur_timeline_s: 2, track: 0},
  {orig: "G:/evento/5/C0021.MP4", in: 0, out: 2, start: 4, dur_timeline_s: 2, track: 0},
  {orig: "G:/evento/drone/DJI_9999.MOV", in: 0, out: 2, start: 6, dur_timeline_s: 2, track: 0}
]};
function File(p) {
  const chave = String(p).replace(/\\/g, "/");
  this.exists = chave === "clips.json" ? true : !!NO_DISCO[chave];
  this.open = () => true; this.read = () => JSON.stringify(plano); this.close = () => {};
}
// Os intrínsecos (Array, JSON, Math…) ficam por conta do vm: injetar os do Node
// aqui faria `[] instanceof Array` dar FALSE dentro do realm e o _csJson
// serializaria todo array como objeto.
const contexto = {app: {project, enableQE: () => {}}, qe: {}, Time, File,
  Folder: function () {}, console, $: {global: {}}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(jsx, "utf8").replace(/^#.*$/mg, ""), contexto,
                {filename: jsx});

// 1) VARREDURA: conta e nomeia TODAS as que faltam, não só a primeira. O
// homônimo da pasta 3 casa pelo NOME (rede de segurança de sempre) mas entra na
// conta de "casados só pelo nome" — o painel avisa em vez de plantar calado.
const varredura = contexto._csMidiasFaltantes(plano.clips, contexto._indexarMidiasProjeto());
assert.strictEqual(varredura.faltantes.length, 2,
  "contou " + varredura.faltantes.length + " faltantes; eram 2");
assert.strictEqual(varredura.faltantes.map(p => p.split("/").pop()).join(","),
  "C0021.MP4,DJI_9999.MOV");
assert.strictEqual(varredura.porBasename, 1, "o casamento por nome não foi contado");

// 2) HOMÔNIMO: com o caminho completo no projeto, casa certo e sem aviso
const idx = contexto._indexarMidiasProjeto();
const exato = contexto._itemPorMediaDetalhe("G:/evento/1/P1054891.MOV", idx);
assert.strictEqual(exato.pi, pi1);
assert.strictEqual(exato.porBase, false, "caminho completo não pode contar como aproximação");
const porNome = contexto._itemPorMediaDetalhe("G:/evento/9/P1054891.MOV", idx);
assert.strictEqual(porNome.pi, pi1, "o fallback por nome sumiu");
assert.strictEqual(porNome.porBase, true, "casou por nome sem avisar");

console.log("OK");
"""


FOTO_HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const jsx = process.argv[1];
function lista(itens, chave) {
  const c = {_itens: itens.slice()};
  c.sync = function () {
    Object.keys(c).filter(k => /^\d+$/.test(k)).forEach(k => delete c[k]);
    c._itens.forEach((x, i) => c[i] = x);
    c[chave] = c._itens.length;
  };
  c.sync(); return c;
}
function Time() {
  this.seconds = 0;
  let ticks = "0";
  Object.defineProperty(this, "ticks", {
    get() { return ticks; },
    set(v) {
      ticks = String(v || "0");
      this.seconds = Number(BigInt(ticks)) / Number(TPF) / TARGET_FPS;
    }
  });
}
const modo = process.argv[2] || "sem-pi";
const TARGET_FPS = modo === "fps-divergente" ? 24000 / 1001 : 25;
const TPF = BigInt(modo === "fps-divergente" ? "10594584000" : "10160640000");
let subN = 0;
function projetoItem(nome, path, id) {
  return {name: nome, nodeId: id, children: lista([], "numItems"),
    getMediaPath: () => path,
    createSubClip() { subN++; return projetoItem(nome + " sub", path, id + "-s" + subN); },
    moveBin: () => {}, deleteBin: () => {}};
}
function item(nome, pi, a, b, si, so) {
  const o = {name: nome, nodeId: nome, start: {seconds: a}, end: {seconds: b},
             inPoint: {seconds: si}, outPoint: {seconds: so}, remove: () => {}};
  if (pi) { o.projectItem = pi; }
  // o caso real: o host NÃO expõe projectItem deste TrackItem
  else { Object.defineProperty(o, "projectItem", {get() { throw new Error("sem pi"); }}); }
  return o;
}
const piBroll = projetoItem("BROLL.MOV", "G:/ev/5/BROLL.MOV", "broll");
const piMusica = projetoItem("trilha.wav", "G:/ev/audio/trilha.wav", "wav");
const musica = item("trilha.wav", piMusica, 0, 1.0, 0, 1.0);
// a 2ª música começa DENTRO da região que a montagem vai mexer — é ela que
// derrubava a fotografia inteira (bug de 02/08)
const semPi = item("dopamina.mp3", null, 1.0, 60.0, 0, 59.0);
function track(itens) {
  const tr = {clips: lista(itens, "numItems"), isLocked: () => false};
  tr.overwriteClip = function (pi, pos) {
    const ticks = typeof pos === "string" ? BigInt(pos) : BigInt(pos.ticks || "0");
    const start = Number(ticks / TPF) / TARGET_FPS;
    tr.clips._itens.push(item("plantado", pi, start, start + 2, 0, 2));
    tr.clips.sync();
  };
  return tr;
}
const v0 = track([]), a0 = track([musica, semPi]);
const sequences = lista([], "numSequences");
const seq = {sequenceID: "seq-A", name: "EDIT", timebase: String(TPF),
  videoTracks: lista([v0], "numTracks"), audioTracks: lista([a0], "numTracks"),
  getSettings: () => ({videoFrameRate: {ticks: String(TPF)}}),
  projectItem: {name: "EDIT"},
  clone() {
    // o clone do Premiere reproduz os TrackItems — inclusive o que não tem
    // projectItem (é essa cópia que o código confere antes de mutar a timeline)
    function copiar(tracks, chave) {
      const out = [];
      for (let i = 0; i < tracks[chave]; i++) {
        out.push(track(tracks[i].clips._itens.map(c => {
          let pi = null;
          try { pi = c.projectItem; } catch (e) { pi = null; }
          return item(c.name, pi, c.start.seconds, c.end.seconds,
                      c.inPoint.seconds, c.outPoint.seconds);
        })));
      }
      return lista(out, chave);
    }
    const b = {sequenceID: "backup", name: "EDIT Copy", projectItem: {name: "EDIT Copy"},
      videoTracks: copiar(seq.videoTracks, "numTracks"),
      audioTracks: copiar(seq.audioTracks, "numTracks"), close: () => {}};
    sequences._itens.push(b); sequences.sync();
  }};
sequences._itens.push(seq); sequences.sync();
const bin = {name: "VIBE ▸ MONTAGEM (auto)", type: 2, children: lista([], "numItems")};
const root = {children: lista([piBroll, piMusica, bin], "numItems"), createBin: () => bin};
const project = {sequences, rootItem: root, activeSequence: seq, openSequence: () => {},
  deleteSequence(s) { const i = sequences._itens.indexOf(s);
    if (i >= 0) { sequences._itens.splice(i, 1); sequences.sync(); } }};
const payload = modo === "fps-divergente" ? {fps: 29.97, clips: [
  {orig: "G:/ev/5/BROLL.MOV", in: 0, out: 0.4, start: 0, end: 9 / 29.97,
   _start_f: 0, _dur_f: 9, dur_timeline_s: 9 / 29.97, track: 0, audio: "nenhum"},
  {orig: "G:/ev/5/BROLL.MOV", in: 1, out: 2.2, start: 9 / 29.97, end: 42 / 29.97,
   _start_f: 9, _dur_f: 33, dur_timeline_s: 33 / 29.97, track: 0, audio: "nenhum"}
]} : {fps: 25, clips: [
  {orig: "G:/ev/5/BROLL.MOV", in: 0, out: 2, start: 0, end: 2,
   _start_f: 0, _dur_f: 50, dur_timeline_s: 2, track: 0, audio: "nenhum"}
]};
function File() { this.exists = true; this.open = () => true;
  this.read = () => JSON.stringify(payload); this.close = () => {}; }
const contexto = {app: {project, enableQE: () => {}}, qe: {project:
  {undoStackIndex: () => 0, undo: () => {}}}, Time, File, Folder: function () {},
  console, $: {global: {}}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(jsx, "utf8").replace(/^#.*$/mg, ""), contexto, {filename: jsx});

const r = contexto.criarAplicarClips("seq-A", "EDIT", "clips.json");
assert.ok(!/nao consegui fotografar/.test(r),
  "a montagem morreu por causa do clipe sem projectItem (bug de 02/08): " + r);
assert.ok(/^OK /.test(r), r);
const out = JSON.parse(r.replace(/^OK\s+/, ""));
assert.strictEqual(out.ok, modo === "fps-divergente" ? 2 : 1, JSON.stringify(out));
assert.strictEqual(out.falhas, 0, JSON.stringify(out));
// e a música sem projectItem continua exatamente onde estava
assert.ok(a0.clips._itens.indexOf(semPi) >= 0, "o clipe sem projectItem sumiu da timeline");
assert.strictEqual(semPi.start.seconds, 1.0);
assert.strictEqual(semPi.end.seconds, 60.0);
console.log("OK");
"""


def test_montagem_sobrevive_a_clipe_de_audio_sem_project_item():
    """Erro real de 02/08: «nao consegui fotografar a regiao inteira». A 2ª música
    da edição é um TrackItem que não expõe `projectItem`; `_fotografarItem`
    devolvia null e derrubava a montagem inteira, sem dizer o porquê."""
    subprocess.run(["node", "-e", FOTO_HARNESS, str(CRIAR_JSX)], cwd=RAIZ, check=True,
                   capture_output=True, text=True, timeout=30)


def test_plano_2997_e_rebaseado_para_timeline_23976_sem_deslocar_corte():
    """Reproduz o abort real: quadro 9 do plano 29,97 precisa cair no quadro 7
    da EDIÇÃO A 23,976, e não no quadro 9 (que chega 0,075s atrasado)."""
    subprocess.run(
        ["node", "-e", FOTO_HARNESS, str(CRIAR_JSX), "fps-divergente"],
        cwd=RAIZ, check=True, capture_output=True, text=True, timeout=30,
    )


def test_a_fotografia_identifica_pelo_nome_quem_nao_tem_project_item():
    """Erro real de 02/08: «nao consegui fotografar a regiao inteira». A causa era
    um TrackItem de áudio (a 2ª música da edição) que não expõe `projectItem` —
    `_fotografarItem` devolvia null e derrubava a montagem inteira."""
    jsx = CRIAR_JSX.read_text(encoding="utf-8")
    foto = jsx[jsx.index("function _fotografarItem"):jsx.index("function _fotosEquivalentes")]
    # sem projectItem o item AINDA é fotografado (identidade por nome)
    assert "semPi: !pi" in foto
    assert "if (!pi && !nome) { return null; }" in foto, "sem pi E sem nome não dá pra reconhecer"
    assert "if (!pi || !(isFinite(inicio)" not in foto, "voltou a recusar clipe sem projectItem"
    # geometria inválida continua reprovando (a garantia não foi afrouxada)
    assert "saida > entrada" in foto and "fim > inicio" in foto

    equiv = jsx[jsx.index("function _fotosEquivalentes"):jsx.index("function _mesmoProjeto")]
    assert "!!x.semPi && !!y.semPi && !!x.nome && x.nome === y.nome" in equiv
    assert "(!!x.pi && x.pi === y.pi)" in equiv, "dois nulls não podem contar como 'mesma mídia'"
    # e a comparação continua exigindo posição, duração e janela idênticas
    assert "Math.abs(x.start - y.start) <= 0.001" in equiv
    assert "Math.abs(x.entrada - y.entrada) <= 0.001" in equiv

    mesmo = jsx[jsx.index("function _mesmoProjeto"):jsx.index("function _atingeFoto")]
    assert "item.semPi" in mesmo, "a verificação por track ignorava o clipe sem projectItem"
    # o replantio por ProjectItem (código de última linha) se protege
    snap = jsx[jsx.index("function _plantarSnapshot"):jsx.index("function _restaurarFoto")]
    assert "if (!item.pi) { return false; }" in snap


def test_varredura_nomeia_todas_as_midias_que_faltam():
    subprocess.run(["node", "-e", HARNESS, str(CRIAR_JSX)], cwd=RAIZ, check=True,
                   capture_output=True, text=True, timeout=30)


def test_aplicar_clips_recusa_em_bloco_com_a_lista_das_midias_que_faltam():
    jsx = CRIAR_JSX.read_text(encoding="utf-8")
    inicio = jsx.index("function criarAplicarClips")
    trecho = jsx[inicio:jsx.index("/* Fail-safe do pos-aplicador", inicio)]
    varredura = trecho[trecho.index("var varreduraMidia ="):
                       trecho.index("// Preflight transacional")]
    assert '"midias_fora_do_projeto"' in varredura, "sem motivo, o painel não sabe o que oferecer"
    assert "nomes: nomesFaltantes" in varredura, "a lista precisa vir com NOME"
    assert "semMedia: varreduraMidia.faltantes.length" in varredura
    # a varredura tem que vir ANTES do preflight que cria subclips
    assert trecho.index("var varreduraMidia =") < trecho.index("_preflight(clips[p0])")
    # o abort do preflight que sobra diz onde parou e por quê (nunca só "1 falha")
    abort = trecho[trecho.index("preflight da montagem falhou"):]
    assert "parouNoCorte" in abort and "motivo: motivoPreflight" in abort


def test_painel_oferece_importar_e_montar():
    ponte = PONTE_JS.read_text(encoding="utf-8")
    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    criar = CRIAR_JSX.read_text(encoding="utf-8")
    aplicar = ponte[ponte.index("function aplicarClips("):
                    ponte.index("function importarMidiasDoPlano(")]
    assert "erro.detalhe = JSON.parse" in aplicar, "o detalhe do host tem que chegar no painel"
    assert "importarMidiasDoPlano: importarMidiasDoPlano," in ponte
    assert 'evalJsx("midiaPrepararCaminhos"' in ponte
    assert "function criarImportarMidiasDoPlano" not in criar

    helper = fluxo[fluxo.index("function aplicarClipsResolvendoMidias"):
                   fluxo.index("function aplicarRecortePendenteDaGrade")]
    assert 'det.motivo !== "midias_fora_do_projeto"' in helper
    assert "ui.modal" in helper, "importar mídia no projeto do editor pede consentimento"
    assert "em uma pasta técnica do DECUPA.VIDEO" in helper
    assert "ponte.importarMidiasDoPlano(clipsPath)" in helper
    assert helper.count("ponte.aplicarClips") == 2, "uma tentativa antes e uma depois de importar"
    # os dois caminhos que montam passam pelo helper
    assert "aplicarClipsResolvendoMidias(alvo.id, alvo.nome, d.clipsPath)" in fluxo
    assert "aplicarClipsResolvendoMidias(alvoMont.id, alvoMont.nome, cj)" in fluxo
