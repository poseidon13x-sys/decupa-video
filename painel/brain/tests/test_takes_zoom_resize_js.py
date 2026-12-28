# -*- coding: utf-8 -*-
"""Z1: zoom e resize responsivo das miniaturas da aba Takes."""
import os
import subprocess


RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TAKES_JS = os.path.join(RAIZ, "extension-vibe", "js", "v4", "takes.js")


HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const takesPath = process.argv[1];
const VIBE = {
  views:{}, ui:{}, icons:{}, config:{}, env:{isCEP:false,fs:null},
  estado:{dados:function(){return {};},patch:function(){},acao:function(){}}
};
const window={VIBE:VIBE}; window.window=window;
const contexto={window:window,console:console,JSON:JSON,Array:Array,Number:Number,String:String,
  Math:Math,Date:Date,Promise:Promise,setTimeout:setTimeout,clearTimeout:clearTimeout};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(takesPath,"utf8"),contexto,{filename:takesPath});
const api=VIBE.takesZoomUI;
assert.ok(api,"takes.js precisa expor o controle responsivo das miniaturas");

const propriedades={};
const grid={
  style:{setProperty:function(nome,valor){propriedades[nome]=valor;}},
  querySelectorAll:function(){return [];}
};
api.aplicar(grid,240);
assert.strictEqual(propriedades["--tk-card-min"],"240px");
assert.strictEqual(propriedades["--tk-thumb-h"],"135px");

let callbackResize=null, observado=null, desconectou=0, chamadas=0;
function RO(cb){callbackResize=cb;this.observe=function(alvo){observado=alvo;};this.disconnect=function(){desconectou++;};}
const janela={ResizeObserver:RO,addEventListener:function(){throw new Error("não deve usar fallback");},
  removeEventListener:function(){}};
const dispose=api.observar(grid,function(){chamadas++;},janela,5);
assert.strictEqual(observado,grid);
callbackResize(); callbackResize();
setTimeout(function(){
  assert.strictEqual(chamadas,1,"resize em rajada precisa recalcular uma vez");
  dispose();
  assert.strictEqual(desconectou,1,"observer precisa morrer ao sair da aba");

  let evento=null, removido=null, fallbackChamadas=0;
  const fallback={
    addEventListener:function(nome,fn){assert.strictEqual(nome,"resize");evento=fn;},
    removeEventListener:function(nome,fn){removido={nome:nome,fn:fn};}
  };
  const disposeFallback=api.observar(grid,function(){fallbackChamadas++;},fallback,5);
  evento();
  setTimeout(function(){
    assert.strictEqual(fallbackChamadas,1);
    disposeFallback();
    assert.strictEqual(removido.nome,"resize");
    assert.strictEqual(removido.fn,evento);
  },15);
},15);
"""


def test_zoom_aplica_tamanho_e_resize_tem_observer_com_fallback_e_debounce():
    r = subprocess.run(
        ["node", "-e", HARNESS, TAKES_JS],
        cwd=RAIZ, capture_output=True, text=True, timeout=30,
    )
    assert r.returncode == 0, r.stdout + r.stderr
