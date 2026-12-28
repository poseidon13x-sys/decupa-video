# -*- coding: utf-8 -*-
"""Trilha virtual — ponta JSX (pedido do editor, 02/08/2026).

`editarLerTrilhaTimeline` é o único jeito de o painel ouvir a trilha sem exportar
nada: ele RELATA os clipes de áudio da sequência (quem julga o que é música é o
brain). `editarPlantarMarkers` planta as sugestões com nome próprio — nunca
`grid*`, que é da grade do painel — e não encosta nos marcadores do editor.

Rodar: py -3.12 -m pytest brain/tests/test_trilha_timeline_js.py -q
"""
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
EDITAR_JSX = RAIZ / "jsx" / "editar.jsx"


HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
function lista(itens, chave) {
  const c = {_itens: itens.slice()};
  c.sync = function () {
    Object.keys(c).filter(k => /^\d+$/.test(k)).forEach(k => delete c[k]);
    c._itens.forEach((x, i) => c[i] = x);
    c[chave] = c._itens.length;
  };
  c.sync(); return c;
}
function clipe(path, a, b, si, so, extra) {
  return Object.assign({
    name: path.split("/").pop(), nodeId: path + "@" + a,
    projectItem: {nodeId: "pi:" + path, getMediaPath: () => path},
    start: {seconds: a}, end: {seconds: b},
    inPoint: {seconds: si}, outPoint: {seconds: so}
  }, extra || {});
}
function faixa(clipes, muda) {
  return {clips: lista(clipes, "numItems"), isMuted: () => !!muda};
}
// medido ao vivo (02/08): um clipe de áudio pode chegar SEM projectItem — a
// mídia dele é procurada no projeto pelo NOME do clipe
function semProjectItem(nome, a, b) {
  return {name: nome, nodeId: nome, start: {seconds: a}, end: {seconds: b},
          inPoint: {seconds: 0}, outPoint: {seconds: b - a},
          get projectItem() { throw new Error("sem projectItem"); }};
}
const itemSolto = {name: "dopamina.mp3", children: {numItems: 0},
                   getMediaPath: () => "C:/Downloads/dopamina.mp3"};
const rootItem = {name: "raiz", children: {numItems: 1, 0: itemSolto},
                  getMediaPath: () => ""};
const markers = [{name: "corte do editor", start: {seconds: 3.0}},
                 {name: "grid_c1", start: {seconds: 1.0}}];
const plantados = [];
const seq = {
  sequenceID: "seq-A", name: "VIBE ▸ EDIÇÃO A", timebase: String(254016000000 / 25),
  audioTracks: lista([
    faixa([clipe("G:/ev/audio/drop.mp3", 0, 32.4, 10, 42.4),
           clipe("G:/ev/audio/hino.wav", 32.4, 70.0, 0, 37.6)]),
    faixa([clipe("G:/ev/1/P1050001.MOV", 0, 12, 0, 12),
           clipe("G:/ev/audio/drop.mp3", 12, 18, 0, 6, {disabled: true})]),
    faixa([clipe("G:/ev/audio/hino.wav", 0, 5, 0, 5)], true),
    faixa([semProjectItem("dopamina.mp3", 20, 50)])
  ], "numTracks"),
  markers: {
    getFirstMarker: () => markers[0] || null,
    getNextMarker: (m) => markers[markers.indexOf(m) + 1] || null,
    deleteMarker: (m) => { markers.splice(markers.indexOf(m), 1); },
    createMarker: function (t) {
      const m = {name: "", start: {seconds: t}, setColorByIndex: function (i) { m.cor = i; }};
      markers.push(m); plantados.push(m); return m;
    }
  }
};
const contexto = {app: {project: {activeSequence: seq, rootItem: rootItem,
  sequences: lista([seq], "numSequences")}},
  Time: function () { this.seconds = 0; }, console, $: {global: {}}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8").replace(/^#.*$/mg, ""),
                contexto, {filename: process.argv[1]});

// 1) LEITURA: relata TUDO (inclusive o que o brain vai descartar) com a marca
// de por que descartar — o host não julga o que é música.
let r = contexto.editarLerTrilhaTimeline();
assert.ok(/^OK /.test(r), r);
const t = JSON.parse(r.replace(/^OK\s+/, ""));
assert.strictEqual(t.sequenceId, "seq-A");
assert.strictEqual(t.sequenceName, "VIBE ▸ EDIÇÃO A");
assert.strictEqual(Math.round(t.fps), 25, "fps: " + t.fps);
assert.strictEqual(t.fim_s, 70.0);
assert.strictEqual(t.clipes.length, 6, "clipes: " + JSON.stringify(t.clipes));
// o clipe sem projectItem foi resgatado pelo NOME — e a resposta ADMITE isso
const resgatado = t.clipes.filter(c => c.nome === "dopamina.mp3")[0];
assert.ok(resgatado, "o clipe sem projectItem sumiu da leitura (o bug de 02/08)");
assert.strictEqual(resgatado.path, "C:/Downloads/dopamina.mp3");
assert.strictEqual(resgatado.achadoPorNome, true);
assert.strictEqual(t.clipes[0].achadoPorNome, false, "achou por nome quem tinha caminho");
const drop = t.clipes[0];
assert.strictEqual(drop.path, "G:/ev/audio/drop.mp3");
assert.strictEqual(drop.startSeq, 0); assert.strictEqual(drop.endSeq, 32.4);
assert.strictEqual(drop.sourceIn, 10); assert.strictEqual(drop.sourceOut, 42.4);
assert.strictEqual(drop.track, 0);
assert.strictEqual(drop.desabilitado, false);
assert.strictEqual(drop.trilhaMuda, false);
assert.ok(t.clipes.some(c => c.desabilitado === true), "não marcou o clipe desabilitado");
assert.ok(t.clipes.some(c => c.trilhaMuda === true), "não marcou a faixa muda");
assert.ok(t.clipes.some(c => /\.MOV$/i.test(c.path)), "escondeu o áudio de câmera do brain");

// 2) PLANTIO: nome próprio, cor própria, aditivo, sem tocar no do editor
r = contexto.editarPlantarMarkers("12.4,44.2,44.2005,-3", "trilha", "3");
assert.strictEqual(r, "OK 2", r);
assert.strictEqual(plantados.length, 2);
assert.ok(plantados.every(m => m.name === "trilha" && m.cor === 3));
assert.ok(markers.some(m => m.name === "corte do editor"), "apagou marcador do editor");
assert.ok(markers.some(m => m.name === "grid_c1"), "apagou a grade do painel");
// aceitar outro lote mantém as sugestões já confirmadas e não duplica 12.4
r = contexto.editarPlantarMarkers("12.4,88.0", "trilha", "3");
assert.strictEqual(r, "OK 1", r);
assert.strictEqual(markers.filter(m => m.name === "trilha").length, 3);
// as sugestões CONTAM como corte na leitura de markers (é esse o ponto delas)
const lidos = contexto.editarLerMarkers("").replace(/^OK\s+/, "").split("|");
assert.strictEqual(lidos[0], "5", "markers lidos: " + lidos.join("|"));
assert.strictEqual(lidos[1], "1.000,3.000,12.400,44.200,88.000");
// nome de grade é recusado: essa porta não planta grade
assert.ok(/^ERRO /.test(contexto.editarPlantarMarkers("1,2", "grid_c9", "0")));
assert.ok(/^ERRO /.test(contexto.editarPlantarMarkers("", "trilha", "0")));
// limpar as sugestões usa o lote de sempre e não leva nada junto
r = contexto.editarLimparGridLote("trilha", "400");
assert.ok(/^OK /.test(r), r);
assert.strictEqual(markers.filter(m => m.name === "trilha").length, 0);
assert.ok(markers.some(m => m.name === "corte do editor"));

// 3) sem sequência ativa, resposta leiga — nunca exceção
contexto.app.project.activeSequence = null;
assert.ok(/^ERRO /.test(contexto.editarLerTrilhaTimeline()));
assert.ok(/^ERRO /.test(contexto.editarPlantarMarkers("1,2", "trilha", "0")));
console.log("OK");
"""


FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
PONTE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js"


def test_host_relata_a_trilha_e_planta_so_as_sugestoes():
    subprocess.run(["node", "-e", HARNESS, str(EDITAR_JSX)], cwd=RAIZ, check=True,
                   capture_output=True, text=True, timeout=30)


def test_o_painel_liga_o_botao_da_trilha_ate_o_diretor():
    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    ponte = PONTE_JS.read_text(encoding="utf-8")
    assert 'case "editarLerTrilhaTimeline"' in ponte, "faltou o mock do modo dev"
    assert 'case "editarPlantarMarkers"' in ponte

    caixa = fluxo[fluxo.index("function renderAddGrade"):
                  fluxo.index("function trilhaDaMemoria")]
    assert "lerTrilhaDaTimeline(trilhaBtn)" in caixa
    assert "rotuloTrilha()" in caixa, "o botão precisa dizer o estado da leitura"
    assert "Remover os marcadores que eu sugeri" in caixa

    ler = fluxo[fluxo.index("async function lerTrilhaDaTimeline"):
                fluxo.index("function mostrarTrilhaLida")]
    assert '"editarLerTrilhaTimeline"' in ler
    assert '"/editar/trilha_timeline.py"' in ler
    assert '"--cortes"' in ler, "sem os markers dele, sugeriria o que já está marcado"
    assert "trilhasPorSequencia" in ler
    assert "trilhasPorSequencia: mont.mem.trilhasPorSequencia" in ler
    assert "marcaDaTrilhaHost(host)" in ler
    # a leitura não pode mexer em nada da timeline
    assert "editarPlantarMarkers" not in ler and "editarLimparGrid" not in ler

    plantio = fluxo[fluxo.index("async function plantarSugestoesDaTrilha"):
                    fluxo.index("async function removerSugestoesDaTrilha")]
    assert '"editarPlantarMarkers"' in plantio
    assert '[tempos, "trilha", "3", String(mont.sequenceId || "")]' in plantio
    modal = fluxo[fluxo.index("function mostrarTrilhaLida"):
                  fluxo.index("async function plantarSugestoesDaTrilha")]
    assert "ui.modal" in modal, "plantar marcador na timeline dele pede consentimento"

    # antes de montar, o editor é avisado se recortou a trilha depois da leitura
    prevoo = fluxo[fluxo.index("var avisoTrilha = \"\";"):
                   fluxo.index("var preVooLinhas = [];")]
    assert "marcaDaTrilhaHost(trilhaAgora)" in prevoo
    assert "trilhaMem.marcaHost" in prevoo
    assert "avisoTraducao + avisoTrilha" in fluxo, "o aviso tem que chegar na prévia"
