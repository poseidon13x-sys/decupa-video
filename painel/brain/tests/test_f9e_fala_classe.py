# -*- coding: utf-8 -*-
"""Fatia 9E: Fala aparece no acervo, mas nunca vira B-roll por acidente."""
import argparse
import json
from pathlib import Path
import subprocess

import pytest

from brain import acervo_selecao, biblioteca, decupar_pipeline
from brain.editar import diretor, livre


RAIZ = Path(__file__).resolve().parents[2]
TAKES_JS = RAIZ / "extension-vibe" / "js" / "v4" / "takes.js"
LARGADA_JS = RAIZ / "extension-vibe" / "js" / "v4" / "largada.js"
LIVRE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "livre.js"
FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
PONTE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js"


def _manifesto_misto():
    return {
        "sequencia": {"fps": 30},
        "originais": {
            "IMAGEM": "F:/evento/IMAGEM.MOV",
            "DEPOIMENTO": "F:/evento/DEPOIMENTO.MOV",
        },
        "takes": [
            {"src": "IMAGEM", "in": 0, "out": 3, "pilha": "ouro"},
            {"src": "DEPOIMENTO", "in": 1, "out": 4, "pilha": "ouro"},
        ],
        "lixo": [],
        "anotacoes": {"fala": {
            "originais": {"DEPOIMENTO": "F:/evento/DEPOIMENTO.MOV"},
            "takes": [{"src": "DEPOIMENTO", "in": 1, "out": 4,
                       "pilha": "ouro", "texto": "Minha fala"}],
            "lixo": [],
        }},
    }


def test_origem_embutida_identifica_fala_mesmo_no_movimento_legado():
    man = _manifesto_misto()
    fontes = acervo_selecao.fontes_de_fala(man)

    assert fontes == {"f:/evento/depoimento.mov"}
    assert acervo_selecao.take_e_fala(man, man["takes"][1]) is True
    assert acervo_selecao.take_e_fala(man, man["takes"][0]) is False


def test_pool_do_diretor_e_montagem_na_batida_so_recebem_imagem():
    pool, _ = diretor.pool_movimento(_manifesto_misto(),
                                     pilhas=("ouro", "variacao", "duvida"))

    assert [take["src"] for take in pool] == ["IMAGEM"]


@pytest.mark.parametrize("tipo", ["pilha", "aleatorio", "refs"])
def test_pool_da_livre_exclui_fala_em_burst_surpresa_tapa_buraco_e_minidiretor(tipo):
    man = _manifesto_misto()
    if tipo == "pilha":
        spec = {"tipo": "pilha", "pilhas": ["ouro"]}
    elif tipo == "refs":
        spec = {"tipo": "refs", "takes": [
            {"src": "IMAGEM", "in": 0}, {"src": "DEPOIMENTO", "in": 1}]}
    else:
        spec = {"tipo": "aleatorio"}

    pool = livre.pool_de_job({"pool": spec}, manifest=man)

    assert [take["src"] for take in pool] == ["IMAGEM"]


def test_selecao_da_timeline_recusa_fala_com_saida_para_a_ponte():
    timeline = {"video": [
        {"selecionado": True, "path": "F:/evento/DEPOIMENTO.MOV",
         "inPoint": 0, "start": 0, "end": 3},
    ]}

    with pytest.raises(ValueError, match="Montar .* Fala"):
        diretor.pool_da_selecao(timeline, {"f:/evento/depoimento.mov"})
    with pytest.raises(ValueError, match="Montar .* Fala"):
        livre.pool_de_job({"pool": {"tipo": "selecao",
                                    "clips": timeline["video"]}},
                          manifest=_manifesto_misto())


def test_manifesto_de_movimento_opt_in_continua_classificado_como_fala():
    dados = {"takes": [{"src": "DEPOIMENTO", "in": 0, "out": 2}],
             "lixo": [{"src": "DEPOIMENTO", "in": 2, "out": 3}]}

    marcado = decupar_pipeline.marcar_origem_dos_takes(
        dados, {"origem_takes": "fala"})

    assert marcado["origem_takes"] == "fala"
    assert all(take["origem"] == "fala"
               for chave in ("takes", "lixo") for take in marcado[chave])


def test_biblioteca_preserva_origem_e_fala_continua_fora_do_pool(tmp_path):
    origem = tmp_path / "origem"
    origem.mkdir()
    manifesto = origem / "ACERVO_evento_manifest.json"
    manifesto.write_text(json.dumps(_manifesto_misto()), encoding="utf-8")

    salvo = biblioteca.exportar(str(origem), manifesto.name, "Evento",
                                 str(tmp_path / "biblioteca"))
    importado = json.loads(Path(salvo["manifesto"]).read_text(encoding="utf-8"))
    pool, _ = diretor.pool_movimento(importado,
                                     pilhas=("ouro", "variacao", "duvida"))

    assert importado["anotacoes"]["fala"]["originais"] == {
        "DEPOIMENTO": "F:/evento/DEPOIMENTO.MOV"}
    assert [take["src"] for take in pool] == ["IMAGEM"]


def test_institucional_so_abre_falapool_quando_a_ponte_de_fala_foi_pedida(
        tmp_path, monkeypatch):
    caminho = tmp_path / "mov.json"
    caminho.write_text(json.dumps(_manifesto_misto()), encoding="utf-8")
    vibe = {
        "camadas": [{"id": "c1", "bpm": 120, "primeiraBatida": 0,
                     "duracaoModo": "digitada", "duracaoValor": 2,
                     "musica": {"dur_s": 2}}],
        "decupagens": {"movimento": str(caminho)},
    }
    args = argparse.Namespace(
        vibe=str(tmp_path / "vibe_projeto.json"), modo="institucional",
        fonte="memoria", timeline=None, acervo=None, multibpm=None, cpm=0,
        corte="", motor_criativo=0, receita_criativa="", receita_texto=None,
        generativo=0, efeitos=0, efeitos_permitidos="", roteiro_fala="",
        fala_existente="", ousadia_criativa=0.5, narrativa="arco",
        cronologico=False, pasta=str(tmp_path),
    )
    monkeypatch.setattr(diretor, "_enriquecer_hora_gravacao", lambda _man: None)

    sem_ponte = diretor._construir_contexto(args, vibe)
    args.roteiro_fala = str(tmp_path / "blocos_adotados.json")
    com_ponte = diretor._construir_contexto(args, vibe)

    assert sem_ponte["falapool"] == []
    assert [take["src"] for take in com_ponte["falapool"]] == ["DEPOIMENTO"]


def test_takes_tem_eixo_origem_persistivel_e_nao_lava_fala_em_acervo_derivado():
    script = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
function el(){return {style:{},appendChild:function(){},setAttribute:function(){},
 addEventListener:function(){},querySelectorAll:function(){return[];},
 classList:{add:function(){},remove:function(){},toggle:function(){}}};}
const document={getElementById:function(){return null;},createElement:el,
 createTextNode:el,head:{appendChild:function(){}},body:{appendChild:function(){}}};
const VIBE={views:{},ui:{h:el},icons:{},config:{},env:{isCEP:false,fs:null},
 estado:{dados:function(){return{};},patch:function(){},acao:function(){}}};
const contexto={window:{VIBE:VIBE,document:document},document:document,console:console,
 JSON:JSON,Object:Object,Array:Array,Number:Number,String:String,Math:Math,Date:Date,
 Error:Error,Promise:Promise,isFinite:isFinite,setTimeout:setTimeout,clearTimeout:clearTimeout};
contexto.window.window=contexto.window;vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
const T=contexto.window.VIBE.takesDebug;
const origem=T.eixos.filter(function(e){return e.id==="origem";})[0];
assert.ok(origem,"Origem precisa ser um eixo próprio");
assert.deepStrictEqual(JSON.parse(JSON.stringify(origem.vals({origem:"movimento"}))),["movimento"]);
assert.strictEqual(origem.rot("movimento"),"Imagem");
assert.strictEqual(origem.rot("fala"),"Fala");
const man={sequencia:{fps:30},originais:{I:"F:/I.MOV",F:"F:/F.MOV"},
 takes:[{src:"I",in:0,out:1,pilha:"ouro"},{src:"F",in:0,out:1,pilha:"ouro"}],lixo:[],
 anotacoes:{fala:{originais:{F:"F:/F.MOV"},takes:[{src:"F",in:0,out:1,pilha:"ouro"}],lixo:[]}}};
const lista=T.unificar([{evento:"Evento",manifesto:"C:/m.json",memPath:"",man:man,dir:"C:/",eventoId:"e"}],"",null);
assert.strictEqual(lista.filter(function(t){return t.src==="I";})[0].origem,"movimento");
assert.ok(lista.filter(function(t){return t.src==="F";}).every(function(t){return t.origem==="fala";}));
assert.strictEqual(T.podeArmarTroca({origem:"fala"}),false);
const refs=contexto.window.VIBE.takesAcervoSelecao.referencias(lista);
assert.ok(refs.every(function(r){return r.orig!=="F:/F.MOV";}),"Fala não pode virar imagem num acervo derivado");
'''
    r = subprocess.run(["node", "-e", script, str(TAKES_JS)], cwd=RAIZ,
                       capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr


def test_opt_in_cria_plano_separado_so_com_as_falas_e_avisa_o_acervo():
    script = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const contexto={window:{VIBE:{}},JSON:JSON,Object:Object,Array:Array,Number:Number,
 String:String,Math:Math,Date:Date,isFinite:isFinite};vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto);
const L=contexto.window.VIBE.largada;
const novo=L.planoMovimentoNasFalas({destino:"F:/evento",nomeLote:"Cartão A",
 saidas:{movimento_fala_pulados:["F:/evento/F1.MOV","F:/evento/F2.MOV"]}},1234);
assert.deepStrictEqual(JSON.parse(JSON.stringify(novo.selecao)),["F:/evento/F1.MOV","F:/evento/F2.MOV"]);
assert.strictEqual(novo.movimento_nas_falas,true);
assert.deepStrictEqual(JSON.parse(JSON.stringify(novo.etapas)),
 {backup:false,proxies:false,movimento:true,fala:false});
assert.ok(novo.nomeLote.includes("fala"));
assert.ok(novo.avisoConsequencia.includes("vão para o acervo"));
'''
    r = subprocess.run(["node", "-e", script, str(LARGADA_JS)], cwd=RAIZ,
                       capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr


def test_livre_reconhece_fala_embutida_e_proxy_antes_das_portas_de_imagem():
    script = r'''
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const VIBE={ui:{},icons:{},estado:{},ponte:{CANCELADO:{}},env:{isMac:false}};
const contexto={window:{VIBE:VIBE},document:{},console:console,Promise:Promise,
 JSON:JSON,Object:Object,Array:Array,Number:Number,String:String,Error:Error,
 Math:Math,Date:Date,isFinite:isFinite,setTimeout:function(){return 0;},clearTimeout:function(){}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
const F=contexto.window.VIBE.livre.falaDebug;
const man={originais:{I:"F:/I.MOV",F:"F:/F.MOV"},proxies:{F:"P:/F_PROXY.MOV"},
 takes:[{src:"I",in:0,out:1},{src:"F",in:0,out:1}],lixo:[],
 anotacoes:{fala:{originais:{F:"F:/F.MOV"},takes:[{src:"F",in:0,out:1}]}}};
const fontes=F.fontesDoManifesto(man);
assert.strictEqual(fontes["f:/f.mov"],1);
assert.strictEqual(fontes["p:/f_proxy.mov"],1);
assert.strictEqual(F.takeEhFala(man,man.takes[1],"F:/F.MOV"),true);
const separados=F.separarClipes([
 {path:"F:/I.MOV"},{path:"P:/F_PROXY.MOV"}],fontes);
assert.deepStrictEqual(JSON.parse(JSON.stringify(separados.imagem)),[{path:"F:/I.MOV"}]);
assert.strictEqual(separados.fala.length,1);
'''
    r = subprocess.run(["node", "-e", script, str(LIVRE_JS)], cwd=RAIZ,
                       capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr


def test_opt_in_tem_botao_real_e_nao_substitui_acervo_de_imagem_ativo():
    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    ponte = PONTE_JS.read_text(encoding="utf-8")

    assert 'ui.botao("Analisar movimento neles também"' in fluxo
    assert "ponte.corrente.movimentoNasFalas(plano)" in fluxo
    assert '/^MOVIMENTO_FALA_manifest\\.json$/i' in fluxo
    assert "dec.movimento_fala = man" in fluxo
    assert "patch.acervos[" in fluxo
    assert "movimentoNasFalas: correnteMovimentoNasFalas" in ponte
