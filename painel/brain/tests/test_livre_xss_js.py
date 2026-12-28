# -*- coding: utf-8 -*-
"""Regressões XSS das prévias da aba LIVRE, executadas no JS real do CEP."""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
LIVRE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "livre.js"


def test_previas_da_livre_tratam_dados_do_host_como_texto_inerte():
    """CEP tem Node ligado: nome de mídia nunca pode virar HTML executável."""
    harness = r'''
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
let htmlDangeroso = false, requireExecutado = 0;
function no(tag) {
  const e = {tagName:String(tag).toUpperCase(), children:[], className:"", textContent:"",
    style:{}, listeners:{}, attributes:{}, appendChild:function(f){this.children.push(f);return f;},
    addEventListener:function(n,fn){this.listeners[n]=fn;}, click:function(){if(this.listeners.click){this.listeners.click();}},
    setAttribute:function(n,v){this.attributes[n]=String(v);},
    querySelector:function(sel){
      const classe = String(sel).replace(/^\./,"");
      for (let i=0;i<this.children.length;i++) { if (this.children[i].className === classe) { return this.children[i]; } }
      return null;
    }};
  Object.defineProperty(e, "innerHTML", {get:function(){return this._html || "";}, set:function(v){
    this._html=String(v); if (/<script|onerror\s*=|require\s*\(/i.test(this._html)) { htmlDangeroso=true; }
  }});
  return e;
}
const VIBE = {env:{isCEP:false}, ui:{h:function(t,c,html){const e=no(t);e.className=c||"";if(html!=null){e.innerHTML=html;}return e;}},
  icons:{}, estado:{dados:function(){return {};}}};
const contexto = {window:{VIBE:VIBE}, document:{createElement:no}, Promise, JSON, Object, Array,
  Number, String, Error, Math, isFinite, require:function(){requireExecutado++;throw new Error("RCE");}};
contexto.window.window = contexto.window;
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
const payload = '<img src=x onerror="require(\'child_process\').exec(\'calc\')"><script>require("fs")</script>';
function texto(e) { return String(e.textContent || "") + e.children.map(texto).join(""); }

assert.strictEqual(typeof VIBE.renderPreviaTroca, "function");
let host = no("div");
let limpou = 0;
const automatico = VIBE.renderPreviaTroca(host, {gesto:payload, atual:payload, candidato:payload, ciclo:0, n_candidatos:1,
  substituir:{dur:2}}, {nome:payload}, function(){limpou++;});
assert.ok(texto(host).indexOf(payload) >= 0, "o texto do host continua visível, mas inerte");
assert.strictEqual(htmlDangeroso, false, "troca não envia atual, candidato ou nome escolhido a innerHTML");
assert.strictEqual(automatico.tagName, "BUTTON", "interativo é botão real, não span com role");
assert.strictEqual(automatico.attributes.type, "button");
automatico.click(); assert.strictEqual(limpou, 1, "clique do botão preserva a ação");

host = no("div");
let abriuTakes = 0;
const escolher = VIBE.renderPreviaTroca(host, {gesto:"no corte", atual:payload, candidato:payload, ciclo:0, n_candidatos:1,
  substituir:{dur:2}}, null, null, function(){abriuTakes++;});
assert.strictEqual(escolher.tagName, "BUTTON");
assert.strictEqual(escolher.attributes.type, "button");
escolher.click(); assert.strictEqual(abriuTakes, 1, "clique do botão de escolha preserva a ação");
assert.strictEqual(htmlDangeroso, false, "candidato host não vira HTML nem atributo");

host = no("div");
VIBE.renderPreviaJanela(host, {base:payload, gesto:payload,
  alvo:{start:1,end:3,inPoint:1}, take:{"in":0,out:5,pilha:payload}});
assert.ok(texto(host).indexOf(payload) >= 0);
assert.strictEqual(htmlDangeroso, false, "janela não envia nome/base do host a innerHTML");

host = no("div");
const nomeDeClipe = '<img src=x onerror=require("fs")>';
VIBE.renderPreviaColaBatida(host, {clip:{path:"C:/" + nomeDeClipe + ".mov",start:3,track:0}, alvo:4,
  delta:1, cam:{bpm:120}, motivo:null});
assert.ok(texto(host).indexOf(nomeDeClipe) >= 0, "nome do clipe continua texto mesmo quando o caminho é normalizado");
assert.strictEqual(htmlDangeroso, false, "colar na batida não envia nome do clipe a innerHTML");
assert.strictEqual(requireExecutado, 0, "payload não ganha acesso ao require do CEP");
'''
    result = subprocess.run(
        ["node", "-e", harness, str(LIVRE_JS)],
        cwd=RAIZ,
        check=False,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stdout + result.stderr
