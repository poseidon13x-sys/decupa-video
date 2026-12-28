# -*- coding: utf-8 -*-
"""Subtipo drone visivel e filtravel no Acervo real do painel."""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
TAKES_JS = RAIZ / "extension-vibe" / "js" / "v4" / "takes.js"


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
const api=VIBE.takesSubtipos;
assert.ok(api,"takes.js precisa expor o subtipo usado pelo Acervo");
assert.strictEqual(api.detectar({subtipo:"drone"}),"drone");
assert.strictEqual(api.detectar({origAbs:"G:/evento/drone/DJI_0001.MP4"}),"drone");
assert.strictEqual(api.detectar({src:"DJI_0002",origAbs:"G:/evento/aereas/DJI_0002.MP4"}),"drone");
assert.strictEqual(api.detectar({local:"externo",src:"P1054686",origAbs:"G:/evento/camera/P1054686.MOV"}),null,
  "externo terrestre nao pode ser confundido com drone");
// Decisao do editor 05/08/2026: arquivo com NOME de drone e drone, mesmo que a
// pasta nao se chame drone. Caso real: K:/CLIENTE/drone aereo (pasta composta nao
// casa por igualdade) deixava 70 takes DJI fora do filtro.
assert.strictEqual(api.detectar({src:"DJI_0167",origAbs:"K:/CLIENTE/drone aereo/DJI_0167.MOV"}),"drone",
  "DJI_* e drone pelo NOME, mesmo em pasta de nome composto");
assert.strictEqual(api.detectar({src:"DJI_0176",origAbs:"K:/CLIENTE/CENAS CLIENTE VAZIO/DJI_0176.MP4"}),"drone",
  "DJI_* e drone mesmo em pasta sem nenhuma pista");
assert.strictEqual(api.detectar({src:"DJI_20260801130044_0001_D"}),"drone",
  "sem caminho nenhum, o src DJI_* basta");
assert.strictEqual(api.detectar({src:"P1051773",origAbs:"K:/CLIENTE/show/P1051773.MOV"}),null,
  "P-alguma-coisa nao vira drone");
assert.strictEqual(api.detectar({src:"ADJINHO",origAbs:"G:/evento/ADJINHO.MP4"}),null,
  "dji no MEIO do nome nao conta - so prefixo de arquivo de drone");
"""


def test_detector_de_drone_roda_no_modulo_real_do_painel():
    r = subprocess.run(
        ["node", "-e", HARNESS, str(TAKES_JS)],
        cwd=RAIZ, capture_output=True, text=True,
    )
    assert r.returncode == 0, r.stdout + r.stderr


def test_acervo_oferece_filtro_e_selo_visivel_de_drone():
    src = TAKES_JS.read_text(encoding="utf-8")
    assert 'id: "subtipo"' in src
    assert 'lbl: "Tipo de imagem"' in src
    assert '"tk-subtipo"' in src
