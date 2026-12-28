"""Contrato R11: toda insercao da aba Livre planta somente video."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
EDITAR_JSX = ROOT / "jsx" / "editar.jsx"
MIDIA_JSX = ROOT / "jsx" / "midia.jsx"
LIVRE_JS = ROOT / "extension-vibe" / "js" / "v4" / "livre.js"


def _run_node(harness: str, *paths: Path) -> None:
    subprocess.run(
        ["node", "-e", harness, *(str(path) for path in paths)],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )


def test_insercoes_livre_usam_subclip_video_only_e_preflight_transacional():
    harness = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

function Time(){ this.seconds = 0; this.ticks = "0"; }
const clips = {numItems: 0};
let chamadasSub = [], sobrescritas = [], falharNaCriacao = 0, criados = [], undo = [];
let rootItens = [], proximoBin = 0;
function colecao(itens) {
  const out = {numItems:0};
  out.sincronizar = function() {
    Object.keys(out).forEach(k => { if (/^\d+$/.test(k)) delete out[k]; });
    itens.forEach((item,i) => { out[i] = item; });
    out.numItems = itens.length;
  };
  out.sincronizar(); return out;
}
let root;
function remover(item, pai) {
  const i = pai._itens.indexOf(item);
  if (i < 0) return false;
  pai._itens.splice(i,1); pai.children.sincronizar(); return true;
}
function bin(nome) {
  const itens = [];
  const pasta = {name:nome,type:2,nodeId:"bin"+(++proximoBin),_itens:itens,
    children:colecao(itens)};
  pasta.deleteBin = function() {
    pasta._itens.forEach(item => { item.apagado = true; });
    pasta._itens.splice(0); pasta.children.sincronizar(); remover(pasta,root);
  };
  return pasta;
}
const master = {
  name:"take.mov",type:1,nodeId: "master", children: {numItems: 0},
  getMediaPath: () => "F:/take.mov",
  setInPoint: () => { throw new Error("nao pode alterar IN do master"); },
  setOutPoint: () => { throw new Error("nao pode alterar OUT do master"); },
  createSubClip: function(nome, t0, t1, hard, takeVideo, takeAudio) {
    chamadasSub.push([nome, t0.seconds, t1.seconds, hard, takeVideo, takeAudio]);
    if (falharNaCriacao && chamadasSub.length === falharNaCriacao) return null;
    const sub = {name:nome,type:1,nodeId: "sub" + chamadasSub.length, _dur: t1.seconds - t0.seconds,
      movido: false, apagado: false,
      moveBin: function(destino){
        remover(this,root); destino._itens.push(this); destino.children.sincronizar();
        this.movido = true;
      },
      deleteBin: function(){ this.apagado = true; }};
    criados.push(sub); rootItens.push(sub); root.children.sincronizar();
    return sub;
  }
};
rootItens.push(master);
root = {name:"ROOT",type:2,nodeId:"root",_itens:rootItens,children:colecao(rootItens),
  getMediaPath: () => "",createBin:function(nome){
    const pasta=bin(nome); rootItens.push(pasta); root.children.sincronizar(); return pasta;
  }};
const track = {clips: clips, overwriteClip: function(item, at) {
  const pos = typeof at === "number" ? at : at.seconds;
  sobrescritas.push({item, pos});
  const plantado = {projectItem: item, start: {seconds: pos}, end: {seconds: pos + item._dur}};
  const indice = clips.numItems;
  clips[indice] = plantado;
  clips.numItems += 1;
  undo.push(function(){ delete clips[clips.numItems-1]; clips.numItems -= 1; });
}};
const seq = {sequenceID: "seq1", videoTracks: {numTracks: 1, 0: track}};
const sandbox = {
  $: {global: {}},
  app: {project: {activeSequence: seq, sequences: {numSequences: 1, 0: seq}, rootItem: root,
    importFiles: () => {}}, enableQE: () => {}},
  qe: {project: {getActiveSequence: () => ({addTracks: () => {}}),
    undoStackIndex:()=>undo.length,undo:()=>{ const passo=undo.pop(); if(passo) passo(); }}},
  File: function(){ this.exists = true; }, Time, JSON, Math, Number, String, Date,
  parseFloat, parseInt, isNaN, isFinite, Error
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), sandbox, {filename: process.argv[1]});
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), sandbox, {filename: process.argv[2]});

function limpar() {
  chamadasSub = []; sobrescritas = []; falharNaCriacao = 0; criados = []; undo = [];
  for (let i = 0; i < clips.numItems; i++) delete clips[i];
  clips.numItems = 0;
  rootItens.splice(0,rootItens.length,master); root.children.sincronizar();
}
function item(t, inicio, fim) {
  return {t, path: "F:/take.mov", in: inicio, out: fim, track: 0};
}

let resposta = sandbox.editarInserirClipes(JSON.stringify([item(10, 1, 3)]), "seq1");
assert.match(resposta, /^OK /);
assert.deepStrictEqual(chamadasSub[0].slice(1), [1, 3, 0, 1, 0]);
assert.strictEqual(sobrescritas.length, 1);
assert.strictEqual(sobrescritas[0].item, criados[0]);
assert.notStrictEqual(sobrescritas[0].item, master);

limpar();
resposta = sandbox.editarInserirClipesNaTrack(JSON.stringify([item(20, 2, 4)]), "seq1");
assert.match(resposta, /^OK /);
assert.deepStrictEqual(chamadasSub[0].slice(1), [2, 4, 0, 1, 0]);
assert.strictEqual(sobrescritas.length, 1);
assert.strictEqual(sobrescritas[0].item, criados[0]);

["editarInserirClipes", "editarInserirClipesNaTrack"].forEach((nome) => {
  limpar();
  falharNaCriacao = 2;
  const itens = [item(30, 0, 1), item(32, 1, 2)];
  const falha = sandbox[nome](JSON.stringify(itens), "seq1");
  assert.match(falha, /^ERRO .*só de vídeo.*(timeline.*preservad|itens técnicos preservados)/i, nome);
  assert.strictEqual(sobrescritas.length, 0, nome + " alterou a timeline antes de terminar o preflight");
  assert.strictEqual(criados[0].apagado, true, nome + " deixou subclipe órfão no projeto");
});
"""
    _run_node(harness, MIDIA_JSX, EDITAR_JSX)


def test_ui_explica_video_only_nas_ferramentas_que_inserem_takes():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {ui:{}, icons:{}, estado:{}, ponte:{CANCELADO:{}}, env:{isCEP:false}};
const contexto = {window:{VIBE}, document:{}, console, Promise, JSON, Object, Array,
  Number, String, Error, Math, Date, RegExp, isFinite, setTimeout:()=>0, clearTimeout:()=>{}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
["burst", "surpresa", "trocar", "janela", "tapaburaco", "minidiretor"].forEach((id) => {
  assert.ok(VIBE.acoes[id], "acao ausente: " + id);
  assert.match(String(VIBE.acoes[id].obs || ""), /só vídeo — seu áudio não é tocado/i, id);
});
"""
    _run_node(harness, LIVRE_JS)
