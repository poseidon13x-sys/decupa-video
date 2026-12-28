# -*- coding: utf-8 -*-
"""Runs de fala — paridade JS <-> Python sobre os MESMOS casos."""
import json
import subprocess
from pathlib import Path

from brain.editar.roteiro_fala import duracao_bloco, runs_mantidos

RAIZ = Path(__file__).resolve().parents[2]
FALA = RAIZ / "extension-vibe" / "js" / "v4" / "fala.js"
CASOS = RAIZ / "brain" / "tests" / "casos_runs_fala.json"

HARNESS_RUNS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const contexto = {window:{VIBE:{}}, console, JSON, Object, Array, Number, String,
  Math, Date, Error, RegExp, Boolean, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
const F = contexto.window.VIBE.falaCompleta;
const casos = JSON.parse(fs.readFileSync(process.argv[2], "utf8")).casos;
// arrays/objetos nascidos dentro do vm têm outro Array/Object.prototype e o
// deepStrictEqual reprova listas idênticas; achata antes de comparar (mesma
// receita do test_briefing_js.py).
const plano = (v) => JSON.parse(JSON.stringify(v));
for (const c of casos) {
  // O contrato pina BORDAS + TEXTO; o payload `palavras` fica de fora de
  // propósito — os dois espelhos podem representar a palavra de jeitos
  // diferentes sem que a REGRA dos runs deixe de ser a mesma.
  const runs = plano(F.runsDoBloco(c.take)).map(r => ({in: r["in"], out: r.out, texto: r.texto}));
  assert.deepStrictEqual(runs, c.runs, c.nome + ": " + JSON.stringify(runs));
  // Sem corte, o take continua inteiro (inclusive handles antes/depois das
  // palavras). Quando existe corte pedido, a duração vira a soma dos runs.
  const soma = c.runs.reduce((s, r) => s + (r.out - r["in"]), 0);
  const temCorte = (c.take.palavras || []).some(w => w.fora) ||
    (c.take.pausas || []).some(p => p.cortada);
  const esperada = temCorte ? soma : c.take.out - c.take["in"];
  assert.ok(Math.abs(F.duracaoAposCortes(c.take) - esperada) < 1e-9, c.nome);
}
console.log("OK");
"""

HARNESS_T7 = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const contexto = {window:{VIBE:{}}, console, JSON, Object, Array, Number, String,
  Math, Date, Error, RegExp, Boolean, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
const F = contexto.window.VIBE.falaCompleta;
const plano = v => JSON.parse(JSON.stringify(v));

const entrada = {originais:{A:"F:/voz.wav",B:"F:/cam.mov"},midias:{A:"audio",B:"video"},takes:[
  {src:"A",in:0,out:3,texto:"um dois",palavras:[
    {word:"um",start:0,end:.4},{word:"dois",start:.6,end:1,vicio:true}],
   pausas:[{start:.4,end:.6,classe:"pausa_longa",cortada:false}]},
  {src:"B",in:10,out:12,texto:"tres",palavras:[{word:"tres",start:10,end:11}]}
]};
const antes = JSON.stringify(entrada), estado = F.criarEstado(entrada);
assert.strictEqual(estado.blocos[0].iTake,0,"iTake original");
assert.strictEqual(estado.blocos[1].iTake,1,"iTake não é o índice filtrado");
assert.strictEqual(F.filtrar(Object.assign(estado,{filtro:{busca:"tres",pessoa:"todas",duracao:"qualquer",ia:false}}))[0].iTake,1);
assert.strictEqual(estado.blocos[0].midia,"audio");
assert.deepStrictEqual(plano(estado.blocos[0].pausas),entrada.takes[0].pausas);
estado.blocos[0].palavras[0].word="mudou";
estado.blocos[0].pausas[0].cortada=true;
estado.manifesto.takes[0].texto="mudou";
assert.strictEqual(JSON.stringify(entrada),antes,"criarEstado não pode compartilhar manifesto/palavras/pausas");

const man = plano(entrada);
let m = F.alternarPalavraFora(man,0,1);
assert.strictEqual(m.takes[0].palavras[1].fora,true);
m = F.alternarPalavraFora(m,0,1);
assert.strictEqual(m.takes[0].palavras[1].fora,undefined);
m = F.alternarPausaCortada(man,0,0);
assert.strictEqual(m.takes[0].pausas[0].cortada,true);
m = F.alternarPausaCortada(m,0,0);
assert.strictEqual(m.takes[0].pausas[0].cortada,false);
m = F.riscarVicios(man,0,true);
assert.strictEqual(m.takes[0].palavras[1].fora,true);
assert.strictEqual(m.takes[0].palavras[0].fora,undefined);
m = F.riscarVicios(m,0,false);
assert.strictEqual(m.takes[0].palavras[1].fora,undefined);
m = F.cortarRespiros(man,0,true);
assert.strictEqual(m.takes[0].pausas[0].cortada,true,"pausa_longa entra na massa");
m = F.cortarRespiros(m,0,false);
assert.strictEqual(m.takes[0].pausas[0].cortada,false);
assert.strictEqual(JSON.stringify(man),JSON.stringify(entrada),"mutações são puras");

const eventos = plano(F.eventosDoTake({palavras:[
  {start:1},{start:1},{start:0}],pausas:[{start:1},{start:1}]}));
assert.deepStrictEqual(eventos,[
  {t:0,tipo:"w",i:2},{t:1,tipo:"w",i:0},{t:1,tipo:"w",i:1},
  {t:1,tipo:"p",i:0},{t:1,tipo:"p",i:1}
],"comparador total: tempo, tipo e índice");

let st = F.criarEstado(entrada), id = st.blocos[0].id;
st = F.alternarEscolhido(st,id);
st.filtro = {busca:"dois",pessoa:"A::nao-identificada",duracao:"curta",ia:true};
let parcial = F.alternarPalavraFora(entrada,0,0);
let preservado = F.reconciliarEstado(st,parcial);
assert.deepStrictEqual(plano(preservado.escolhidos),[id],"escolha válida sobrevive à edição");
assert.deepStrictEqual(plano(preservado.filtro),st.filtro,"busca e filtros sobrevivem à edição");
let tudoFora = F.alternarPalavraFora(entrada,0,0);
tudoFora = F.alternarPalavraFora(tudoFora,0,1);
st = F.reconciliarEstado(st,tudoFora);
assert.deepStrictEqual(plano(st.escolhidos),[],"take com zero runs sai da seleção");
assert.deepStrictEqual(plano(st.filtro),{busca:"dois",pessoa:"A::nao-identificada",duracao:"curta",ia:true});
st = F.alternarEscolhido(st,st.blocos[0].id);
assert.deepStrictEqual(plano(st.escolhidos),[],"take com zero runs não pode ser escolhido");

assert.strictEqual(F.duracaoAposCortes(entrada.takes[0]),3,"sem corte preserva out-in");
assert.ok(Math.abs(F.duracaoAposCortes(tudoFora)-0)<1e-9,"com cortes soma os runs");

const antigo = {takes:[
  {src:"A",audio_id:"audio-A",in:101,out:112,preview_in:1,preview_out:12},
  {src:"fallback",audio_id:"quebrado",in:20,out:22,preview_in:0,preview_out:2},
  {src:"vazio",in:0,out:1,pausas:[]},
  {src:"cortado",in:0,out:1,pausas:[{start:0,end:1,cortada:true}]},
  {src:"invalido",in:0,out:1},
  {src:"ausente",in:0,out:1},
  {src:"depois",in:30,out:32,preview_in:0,preview_out:2}
]};
const chamadas=[];
function lerVad(id) {
  chamadas.push(id);
  if (id === "audio-A") return {vaos:[
    {start:.999,end:2,classe:"respiro"},
    {start:3,end:4,classe:"micro"},
    {start:10,end:12.001,classe:"pausa_longa"},
    {start:.9989,end:1.5,classe:"respiro"}]};
  if (id === "quebrado") throw new Error("ilegível");
  if (id === "fallback") return {vaos:[{start:0,end:1,classe:"respiro"}]};
  if (id === "invalido") return {vaos:"não é lista"};
  if (id === "depois") return {vaos:[{start:1,end:2,classe:"respiro"}]};
  return null;
}
const enriquecido = F.enriquecerComVad(antigo,lerVad);
assert.strictEqual(Object.prototype.hasOwnProperty.call(antigo.takes[0],"pausas"),false,"entrada imutável");
assert.deepStrictEqual(plano(enriquecido.takes[0].pausas),[
  {start:100.999,end:102,dur:1.001,classe:"respiro",cortada:false},
  {start:110,end:112.001,dur:2.001,classe:"pausa_longa",cortada:false}
],"VAD local vira coordenada da fonte com tolerância e round 3");
assert.deepStrictEqual(plano(enriquecido.takes[1].pausas),[
  {start:20,end:21,dur:1,classe:"respiro",cortada:false}
],"audio_id ilegível cai para src sem abortar");
assert.deepStrictEqual(plano(enriquecido.takes[2].pausas),[],"pausas vazias são dado válido");
assert.strictEqual(enriquecido.takes[3].pausas[0].cortada,true,"cortes existentes sobrevivem");
assert.strictEqual(Object.prototype.hasOwnProperty.call(enriquecido.takes[4],"pausas"),false,"VAD inválido não materializa pausas");
assert.strictEqual(Object.prototype.hasOwnProperty.call(enriquecido.takes[5],"pausas"),false,"VAD ausente não materializa pausas");
assert.deepStrictEqual(plano(enriquecido.takes[6].pausas),[
  {start:31,end:32,dur:1,classe:"respiro",cortada:false}
],"erro anterior não aborta o lote");
assert.strictEqual(chamadas.indexOf("vazio"),-1,"pausas:[] não relê VAD");
assert.strictEqual(chamadas.indexOf("cortado"),-1,"pausas/cortes existentes não são sobrescritos");
console.log("OK");
"""


def test_runs_js_cobrem_todos_os_casos():
    r = subprocess.run(["node", "-e", HARNESS_RUNS, str(FALA), str(CASOS)],
                       cwd=RAIZ, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout


def test_runs_python_cobrem_os_mesmos_casos():
    casos = json.loads(CASOS.read_text(encoding="utf-8"))["casos"]
    for c in casos:
        # O roteiro fala `in_s`/`out_s`; o caso fala `in`/`out`. Só o NOME muda
        # de lado — a regra dos runs é a mesma dos dois espelhos.
        bloco = dict(c["take"])
        bloco.setdefault("in_s", bloco.pop("in"))
        bloco.setdefault("out_s", bloco.pop("out"))
        runs = [{"in": r["in_s"], "out": r["out_s"], "texto": r["texto"]}
                for r in runs_mantidos(bloco)]
        assert runs == c["runs"], c["nome"]
        # Onde há corte, a duração honesta é a soma dos runs: o vão cortado
        # sai da timeline e não pode continuar contando.
        if any(p.get("cortada") for p in (bloco.get("pausas") or [])):
            soma = sum(r["out"] - r["in"] for r in c["runs"])
            assert abs(duracao_bloco(bloco) - soma) < 1e-9, c["nome"]


def test_t7_mutacoes_estado_vad_selecao_e_duracao():
    r = subprocess.run(["node", "-e", HARNESS_T7, str(FALA)], cwd=RAIZ,
                       capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout
