# -*- coding: utf-8 -*-
"""Orientação real dos takes no manifesto e na grade da aba Takes (R13.1)."""
import json
import os
import subprocess

from brain import decupar_pipeline
from brain import xml_acervo
from brain.editar import diretor


RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TAKES_JS = os.path.join(RAIZ, "extension-vibe", "js", "v4", "takes.js")


def test_ffprobe_aplica_rotation_do_displaymatrix_na_dimensao_de_exibicao():
    chamadas = []

    def rodar(args, **kwargs):
        chamadas.append(args)
        saida = {"streams": [{
            "width": 3840,
            "height": 2160,
            "side_data_list": [{
                "side_data_type": "Display Matrix",
                "displaymatrix": "rotation of -90.00 degrees",
                "rotation": -90,
            }],
        }]}
        return subprocess.CompletedProcess(args, 0, json.dumps(saida), "")

    assert xml_acervo._dimensao_exibicao_ffprobe("F:/brutos/C001.MP4", _run=rodar) == [2160, 3840]
    assert chamadas
    assert "stream_side_data=rotation,displaymatrix" in " ".join(chamadas[0])


def test_ffprobe_preserva_video_que_ja_foi_gravado_em_pe():
    def rodar(args, **kwargs):
        saida = {"streams": [{"width": 1080, "height": 1920}]}
        return subprocess.CompletedProcess(args, 0, json.dumps(saida), "")

    assert xml_acervo._dimensao_exibicao_ffprobe("F:/brutos/SONY.MP4", _run=rodar) == [1080, 1920]


def test_pipeline_de_producao_reusa_resolucoes_enriquecidas_sem_schema_novo():
    assert decupar_pipeline.D._resolucoes is xml_acervo._resolucoes
    original = "F:/brutos/VERTICAL.MP4"
    man = {
        "originais": {"VERTICAL": original},
        "resolucoes": {original: [1080, 1920]},
        "takes": [{"src": "VERTICAL", "in": 0, "out": 1, "pilha": "ouro"}],
    }
    _pool, resolucoes = diretor.pool_movimento(man)
    assert resolucoes[original] == [1080, 1920]


ORIENTACAO_HARNESS = r"""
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
const api=VIBE.takesOrientacaoUI;
assert.ok(api,"takes.js precisa expor a geometria de midia da grade");
const man={
  originais:{VERTICAL:"F:/brutos/VERTICAL.MP4",HORIZONTAL:"F:/brutos/HORIZONTAL.MP4"},
  resolucoes:{"F:/brutos/VERTICAL.MP4":[1080,1920],"F:/brutos/HORIZONTAL.MP4":[1920,1080]}
};
const vertical=api.dimensoes(man,{src:"VERTICAL"});
const horizontal=api.dimensoes(man,{src:"HORIZONTAL"});
assert.deepStrictEqual(JSON.parse(JSON.stringify(vertical)),{largura:1080,altura:1920,vertical:true});
assert.deepStrictEqual(JSON.parse(JSON.stringify(horizontal)),{largura:1920,altura:1080,vertical:false});
// wp11 (26/08): take em pé fica INTEIRO na caixa («inteira»); deitado segue preenchendo («preencher»)
assert.deepStrictEqual(JSON.parse(JSON.stringify(api.geometria(vertical))),{largura:45,altura:80,vertical:true,ajuste:"inteira"});
assert.deepStrictEqual(JSON.parse(JSON.stringify(api.geometria(horizontal))),{largura:142,altura:80,vertical:false,ajuste:"preencher"});
const spriteVertical=api.dimensoesSprite({naturalWidth:1680,naturalHeight:2240});
const spriteHorizontal=api.dimensoesSprite({naturalWidth:1920,naturalHeight:810});
assert.deepStrictEqual(JSON.parse(JSON.stringify(api.geometria(spriteVertical))),{largura:45,altura:80,vertical:true,ajuste:"inteira"});
assert.deepStrictEqual(JSON.parse(JSON.stringify(api.geometria(spriteHorizontal))),{largura:142,altura:80,vertical:false,ajuste:"preencher"});
assert.deepStrictEqual(JSON.parse(JSON.stringify(api.geometria(vertical,200,100))),{largura:56,altura:100,vertical:true,ajuste:"inteira"});
assert.deepStrictEqual(JSON.parse(JSON.stringify(api.geometria(horizontal,120,100))),{largura:178,altura:100,vertical:false,ajuste:"preencher"});
"""


def test_grade_calcula_geometrias_independentes_para_orientacoes_mistas():
    r = subprocess.run(
        ["node", "-e", ORIENTACAO_HARNESS, TAKES_JS],
        cwd=RAIZ, capture_output=True, text=True,
    )
    assert r.returncode == 0, r.stdout + r.stderr


def test_sprite_reidrata_orientacao_de_manifesto_antigo_ao_carregar():
    src = open(TAKES_JS, encoding="utf-8").read()
    assert "sprite.onload = function" in src
    assert "dimensoesDoSprite(sprite)" in src
