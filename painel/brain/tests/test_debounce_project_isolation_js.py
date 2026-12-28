# -*- coding: utf-8 -*-
"""Salvamentos atrasados nunca podem atravessar a troca de projeto."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
AJUSTES = ROOT / "extension-vibe" / "js" / "v4" / "ajustes.js"
GRADE = ROOT / "extension-vibe" / "js" / "v4" / "grade.js"


def _node(script: str, source: Path) -> None:
    result = subprocess.run(
        ["node", "-e", script, str(source)],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_ajustes_pendentes_de_a_nao_entram_na_memoria_de_b() -> None:
    _node(
        r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const source = fs.readFileSync(process.argv[1], "utf8");
const block = source.split("var _avisouSalvarConfig", 2)[1].split("// ---------------------------------------------------------------- .env", 1)[0];
let projeto = "projeto-a", proximoTimer = 1, timers = {}, salvos = [];
const VIBE = {ponte:{
  projetoAtual:function(){return {id:projeto};},
  salvarMemoria:function(patch){salvos.push({projeto:projeto, patch:patch});}
}};
const context = {
  VIBE:VIBE, ponte:function(){return VIBE.ponte;}, ui:{toast:function(){}},
  setTimeout:function(fn, ms){const id=proximoTimer++;timers[id]={fn:fn,ms:ms};return id;},
  clearTimeout:function(id){delete timers[id];}, console:console, String:String, Object:Object
};
vm.createContext(context);
vm.runInContext("var _avisouSalvarConfig" + block, context, {filename:process.argv[1]});
context.salvarConfigDeb({ducking:{reducao_db:-12,rampa_s:0.4}});
projeto = "projeto-b";
Object.keys(timers).forEach(function(id){const item=timers[id];delete timers[id];assert.strictEqual(item.ms,300);item.fn();});
assert.deepStrictEqual(salvos, [], "ajuste feito em A foi gravado na memória de B");
''',
        AJUSTES,
    )


def test_rascunho_de_grade_agendado_em_a_nao_entra_em_b() -> None:
    _node(
        r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const source = fs.readFileSync(process.argv[1], "utf8");
const block = source.split("function idProjetoAtual()", 2)[1].split("function lerRascunho(", 1)[0];
let projeto = "projeto-a", proximoTimer = 1, timers = {}, salvos = [];
const VIBE = {ponte:{
  projetoAtual:function(){return {id:projeto};},
  salvarMemoria:function(patch){salvos.push({projeto:projeto, patch:patch});}
}};
const context = {
  VIBE:VIBE, sessao:{st:{passo:2,bpm:120},ctx:{sequenceId:"seq-a"}}, rascunhoTimer:null,
  clonar:function(value){return JSON.parse(JSON.stringify(value));},
  caminhoNormalizado:function(value){return String(value||"");},
  setTimeout:function(fn, ms){const id=proximoTimer++;timers[id]={fn:fn,ms:ms};return id;},
  clearTimeout:function(id){delete timers[id];}, Date:Date, JSON:JSON, String:String,
  Number:Number, Object:Object, console:console
};
vm.createContext(context);
vm.runInContext("function idProjetoAtual()" + block, context, {filename:process.argv[1]});
context.salvarRascunho();
projeto = "projeto-b";
Object.keys(timers).forEach(function(id){const item=timers[id];delete timers[id];assert.strictEqual(item.ms,400);item.fn();});
assert.deepStrictEqual(salvos, [], "rascunho da grade de A foi gravado na memória de B");
''',
        GRADE,
    )
