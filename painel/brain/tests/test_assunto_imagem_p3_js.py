# -*- coding: utf-8 -*-
"""P3: busca por imagem na Takes, exercitada no runtime Node real."""
import json
import os
import re
import subprocess
import sys
import textwrap
import time
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
TAKES = RAIZ / "extension-vibe" / "js" / "v4" / "takes.js"
PONTE = RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js"


HARNESS = r'''
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const src = fs.readFileSync(process.argv[1], "utf8");
const document = {getElementById:function(){return null;},createElement:function(){return {
  style:{},appendChild:function(){},setAttribute:function(){},addEventListener:function(){},
  classList:{add:function(){},remove:function(){},toggle:function(){}},querySelectorAll:function(){return []}
};},head:{appendChild:function(){}}};
const VIBE = {views:{},ui:{h:function(){return document.createElement();}},icons:{},estado:{},
 env:{fs:{},join:function(){return Array.prototype.join.call(arguments,"/");}},config:{}};
const window = {VIBE:VIBE,document:document}; window.window = window;
const ctx = {window:window,document:document,Promise:Promise,Array:Array,Object:Object,Number:Number,
 String:String,Math:Math,Date:Date,setTimeout:setTimeout,clearTimeout:clearTimeout};
vm.createContext(ctx); vm.runInContext(src,ctx,{filename:"takes.js"});
const P = VIBE.assuntoImagemP3;
assert.ok(P, "P3 precisa expor seu contrato testavel");
const candidatos = [
 {pilhaEfetiva:"descartado",score:.99,movimentoScore:99},
 {pilhaEfetiva:"duvida",score:.2,movimentoScore:1},
 {pilhaEfetiva:"variacao",score:.1,movimentoScore:9},
 {pilhaEfetiva:"ouro",score:.1,movimentoScore:1},
 {pilhaEfetiva:"ouro",score:.8,movimentoScore:0}
];
assert.deepStrictEqual(P.ordenar(candidatos).map(function(x){return x.pilhaEfetiva + ":" + x.score;}),
 ["ouro:0.8","ouro:0.1","variacao:0.1","duvida:0.2","descartado:0.99"]);
const jun = P.juntar([{eventoId:"E",orig:"F:/A.MOV",in:1,out:2,pilha:"ouro",score:4}], [{
 assunto_uuid:"u1",nome:"Carlos",ocorrencias:[{eventoIdOrigem:"e",orig:"f:\\a.mov",inFrame:30,decisao:"aprovado"}] }], 30);
assert.strictEqual(Array.prototype.join.call(jun.takes[0].assuntos, ","),"u1");
assert.strictEqual(jun.orfas.length,0);
assert.strictEqual(P.passaAssunto({assuntos:["u1"],pilha:"ouro"},{assunto:["u1"],pilha:["ouro"]}),true);
assert.strictEqual(P.passaAssunto({assuntos:["u1"],pilha:"lixo"},{assunto:["u1"],pilha:["ouro"]}),false);
assert.strictEqual(JSON.stringify(P.rotulos([{uuid:"1",nome:"Carlos"},{uuid:"2",nome:"Carlos"}])),
 JSON.stringify([{uuid:"1",rotulo:"Carlos"},{uuid:"2",rotulo:"Carlos (2)"}]));
const selecionados = [{id:"E1",manifesto:"A.json"}];
assert.deepStrictEqual(P.eventosParaBusca({selecionados:selecionados,todos:[{id:"NAO"}]}),selecionados);
const cruz=P.cruzar([{eventoId:"E",origAbs:"F:/A.MOV",in:1,eventoFps:30,score:7}],
 [{eventoId:"E",orig:"F:/A.MOV",inFrame:30,score:.8},{eventoId:"E",orig:"F:/SUMIU.MOV",inFrame:30,score:.9}]);
assert.strictEqual(cruz.candidatos.length,1,"aprovar todos só pode alcançar cards realmente mostrados");
assert.strictEqual(cruz.orfaos,1);
const ordem=[];
P.serializar(function(){ordem.push("inicio-1");return new Promise(function(resolve){setTimeout(function(){ordem.push("fim-1");resolve();},15);});});
P.serializar(function(){ordem.push("inicio-2");ordem.push("fim-2");return Promise.resolve();}).then(function(){
 assert.deepStrictEqual(ordem,["inicio-1","fim-1","inicio-2","fim-2"],"decisões rápidas precisam gravar em fila");
 process.stdout.write("ok");
});
'''


def test_p3_runtime_node_reune_ordem_join_filtro_e_identidade():
    r = subprocess.run(["node", "-e", HARNESS, str(TAKES)], cwd=RAIZ,
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr


def test_p3_painel_tem_acao_real_sem_leitura_paralela_de_acervos():
    src = TAKES.read_text(encoding="utf-8")
    assert '"Buscar por imagem"' in src
    inicio = src.index("function abrirBuscaPorImagem")
    fim = src.index("function revisarAssuntoPendenteP4", inicio)
    trecho_busca = src[inicio:fim]
    assert "var selecionados = (V.eventosDescritores || []).slice()" in trecho_busca
    assert "eventos:eventosParaBusca({selecionados:selecionados})" in trecho_busca
    assert "eventosSelecionados" not in trecho_busca
    assert "assunto_imagem_p3_cli.py" in src
    assert "Usar este acervo agora" in src
    assert "pessoa" in src and "Aprovar todos" in src
    assert "assuntoPendente" in src and "Revisar “" in src
    sem_comentarios = re.sub(r"/\*.*?\*/|//[^\n]*", "", src, flags=re.S)
    assert not re.search(r"=>|\b(?:const|let)\b|`", sem_comentarios)
    r = subprocess.run(["node", "--check", str(TAKES)], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr


def test_busca_por_pessoa_saiu_da_tela_e_o_motor_continua_alcancavel():
    """Triagem item 6: o controle que só recusava não fica mais na tela.

    O comparador de pessoa continua no disco e continua barrado por falta de
    pesos/licença/calibração — o que sai é o botão que ensinava o editor a
    desconfiar do painel.
    """
    src = TAKES.read_text(encoding="utf-8")
    inicio = src.index("function abrirBuscaPorImagem")
    fim = src.index("function revisarAssuntoPendenteP4", inicio)
    trecho = src[inicio:fim]
    assert "exatamente esta pessoa" not in trecho
    assert "p3-modo" not in trecho
    assert 'value = "pessoa"' not in trecho
    assert "coisa parecida" not in trecho, "sem dois modos, escolher deixa de existir"
    assert 'modo = "parecido"' in trecho
    assert "pesos" in trecho, "quem lê o código precisa saber por que a pessoa saiu"
    assert "assunto_imagem_pessoa" in trecho, "o comentário aponta onde o motor ficou"

    # a capacidade não foi apagada, só está fora da tela
    from brain import assunto_imagem_pessoa as PESSOA
    assert callable(PESSOA.buscar_pessoa)
    from brain import assunto_imagem_p3_cli as CLI
    try:
        CLI.buscar({"modo": "pessoa", "eventos": [], "fotos": [], "nome": "Carlos"})
    except CLI.ErroP3 as e:
        assert "pesos" in str(e)
    else:
        raise AssertionError("o motor de pessoa precisa continuar barrado, não apagado")

    # revisar um assunto de pessoa já gravado antes continua possível
    assert 'p.tipo === "pessoa"' in src


def test_p3_cli_absoluto_guarda_decisao_fora_da_raiz_como_no_premiere(tmp_path):
    from brain import assunto_imagem_p3_cli as CLI
    entrada = tmp_path / "decisao.json"
    entrada.write_text(json.dumps({
        "pastaProjeto": str(tmp_path), "nome": "Carlos", "tipo": "parecido",
        "candidatos": [], "decisoes": [],
    }), encoding="utf-8")

    processo = subprocess.run(
        [sys.executable, str(Path(CLI.__file__).resolve()), "decidir", "--entrada", str(entrada)],
        cwd=tmp_path, capture_output=True, text=True, check=False,
    )

    assert processo.returncode == 0, processo.stderr
    assert json.loads(processo.stdout.removeprefix("RESUMO "))["acervo"] is None


def test_p3_cli_persiste_origem_e_registra_derivado_sem_ativar(tmp_path):
    from brain import assunto_imagem_p3_cli as CLI

    origem = tmp_path / "origem.json"
    origem.write_text(json.dumps({"sequencia":{"fps":30}, "originais":{"A":"F:/A.MOV"},
        "takes":[{"src":"A","in":1,"out":2,"pilha":"ouro"}], "lixo":[]}), encoding="utf-8")
    pedido = {"pastaProjeto":str(tmp_path), "nome":"Carlos", "tipo":"parecido",
        "referencias_sha256":["a" * 64], "candidatos":[{"eventoId":"E", "manifesto":str(origem),
        "orig":"F:/A.MOV", "inFrame":30, "outFrame":60, "score":.9,
        "quadroJustificativa":{"indice":2,"hash":"q"}}],
        "decisoes":[{"eventoIdOrigem":"E","orig":"F:/A.MOV","inFrame":30,"decisao":"aprovado"}]}
    resultado = CLI.decidir(pedido)
    salvo = json.loads(origem.read_text(encoding="utf-8"))
    uid = resultado["assunto_uuid"]
    ocorrencia = salvo["anotacoes"]["assuntos_nomeados"][uid]["ocorrencias"][0]
    assert ocorrencia["decisao"] == "aprovado"
    assert resultado["acervo"] and resultado["ativado"] is False
    derivado = json.loads(Path(resultado["acervo"]["manifesto"]).read_text(encoding="utf-8"))
    assert derivado["referencias"][0] == {"eventoIdOrigem":"E", "orig":"F:/A.MOV", "inFrame":30,
                                           "manifestoOrigem":str(origem)}
    mem = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert mem["acervos"][resultado["acervo"]["nome"]]
    assert "movimento" not in mem.get("decupagens", {})


def test_p3_dois_processos_preservam_os_dois_assuntos_na_mesma_origem(tmp_path):
    origem = tmp_path / "origem.json"
    origem.write_text(json.dumps({
        "sequencia": {"fps": 30}, "originais": {"A": "F:/A.MOV"},
        "takes": [{"src": "A", "in": 1, "out": 2, "pilha": "ouro"}],
        "lixo": [],
    }), encoding="utf-8")
    pronto_a = tmp_path / "a.pronto"
    b_na_escrita = tmp_path / "b.na_escrita"
    codigo = textwrap.dedent(r"""
        import json, os, pathlib, sys, time
        from brain import assunto_imagem_p3_cli as CLI

        papel, origem, pasta, nome, pronto_a, b_na_escrita = sys.argv[1:]
        escrever_real = CLI.AI._atomico_json
        alvo = os.path.normcase(os.path.abspath(origem))

        def escrever_sincronizado(caminho, dado):
            if os.path.normcase(os.path.abspath(caminho)) == alvo:
                if papel == "A":
                    pathlib.Path(pronto_a).write_text("pronto", encoding="utf-8")
                    limite = time.time() + 1.0
                    while not pathlib.Path(b_na_escrita).exists() and time.time() < limite:
                        time.sleep(0.01)
                else:
                    pathlib.Path(b_na_escrita).write_text("pronto", encoding="utf-8")
            escrever_real(caminho, dado)

        CLI.AI._atomico_json = escrever_sincronizado
        candidato = {"eventoId": "E", "manifesto": origem, "orig": "F:/A.MOV",
                     "inFrame": 30, "outFrame": 60, "score": .9}
        CLI.decidir({
            "pastaProjeto": pasta, "nome": nome, "tipo": "parecido",
            "referencias_sha256": ["a" * 64], "candidatos": [candidato],
            "decisoes": [{"eventoIdOrigem": "E", "orig": "F:/A.MOV",
                           "inFrame": 30, "decisao": "aprovado"}],
        })
    """)
    base = [str(origem), str(tmp_path), "", str(pronto_a), str(b_na_escrita)]
    a = subprocess.Popen(
        [sys.executable, "-c", codigo, "A", base[0], base[1], "Carlos", base[3], base[4]],
        cwd=RAIZ, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
    )
    limite = time.time() + 10
    while not pronto_a.exists() and time.time() < limite:
        time.sleep(0.01)
    assert pronto_a.exists(), "o primeiro processo não chegou à escrita da origem"
    b = subprocess.Popen(
        [sys.executable, "-c", codigo, "B", base[0], base[1], "Bolo", base[3], base[4]],
        cwd=RAIZ, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
    )
    saida_a, erro_a = a.communicate(timeout=20)
    saida_b, erro_b = b.communicate(timeout=20)
    assert a.returncode == 0, saida_a + erro_a
    assert b.returncode == 0, saida_b + erro_b

    manifesto = json.loads(origem.read_text(encoding="utf-8"))
    assuntos = manifesto["anotacoes"]["assuntos_nomeados"].values()
    assert {assunto["nome"] for assunto in assuntos} == {"Carlos", "Bolo"}


def test_p3_cli_zero_aprovados_nao_cria_acervo_e_pessoa_bloqueia(tmp_path):
    from brain import assunto_imagem_p3_cli as CLI
    pedido = {"pastaProjeto":str(tmp_path), "nome":"Carlos", "tipo":"pessoa",
              "referencias_sha256":["a" * 64], "candidatos":[], "decisoes":[]}
    assert CLI.decidir(pedido)["acervo"] is None
    try:
        CLI.buscar({"modo":"pessoa", "eventos":[{"eventoId":"E","manifesto":"x"}],
                    "fotos":["f.jpg"],"nome":"Carlos","cache_dir":str(tmp_path)})
    except CLI.ErroP3 as e:
        assert "pesos" in str(e) and "calibra" in str(e)
    else:
        raise AssertionError("pessoa nao pode cair em outro comparador")


def test_p3_refazer_reusa_uuid_e_nao_reexibe_rejeitado(tmp_path, monkeypatch):
    from brain import assunto_imagem_p3_cli as CLI
    origem = tmp_path / "origem.json"
    origem.write_text(json.dumps({"sequencia":{"fps":30}, "originais":{"A":"F:/A.MOV"},
        "takes":[{"src":"A","in":1,"out":3,"pilha":"ouro"}], "lixo":[]}), encoding="utf-8")
    candidato = {"eventoId":"E", "manifesto":str(origem), "orig":"F:/A.MOV",
                 "inFrame":30, "outFrame":60, "score":.9}
    primeiro = CLI.decidir({"pastaProjeto":str(tmp_path), "nome":"Bolo", "tipo":"parecido",
        "referencias_sha256":["a" * 64], "candidatos":[candidato], "decisoes":[{"eventoIdOrigem":"E","orig":"F:/A.MOV",
        "inFrame":30,"decisao":"rejeitado"}]})
    novo = dict(candidato, inFrame=60, outFrame=90)
    monkeypatch.setattr(CLI.AI, "buscar_parecido", lambda *a, **k: [candidato, novo])
    foto = tmp_path / "ref.jpg"
    foto.write_bytes(b"imagem falsa suficiente para o hash")
    resultado = CLI.buscar({"modo":"parecido", "eventos":[{"id":"E","manifesto":str(origem)}],
                            "fotos":[str(foto)], "nome":"Bolo", "cache_dir":str(tmp_path / "cache")})
    assert resultado["assunto_uuid"] == primeiro["assunto_uuid"]
    assert [c["inFrame"] for c in resultado["candidatos"]] == [60]


def test_p3_cli_dois_carlos_mantem_uuids_e_ativa_so_por_pedido(tmp_path):
    from brain import assunto_imagem_p3_cli as CLI
    origem = tmp_path / "origem.json"
    origem.write_text(json.dumps({"sequencia":{"fps":30}, "originais":{"A":"F:/A.MOV"},
        "takes":[{"src":"A","in":1,"out":2,"pilha":"ouro"}], "lixo":[]}), encoding="utf-8")
    base = {"pastaProjeto":str(tmp_path), "nome":"Carlos", "tipo":"parecido",
        "referencias_sha256":["a" * 64], "candidatos":[{"eventoId":"E", "manifesto":str(origem),
        "orig":"F:/A.MOV", "inFrame":30, "outFrame":60, "score":.9}],
        "decisoes":[{"eventoIdOrigem":"E","orig":"F:/A.MOV","inFrame":30,"decisao":"aprovado"}]}
    primeiro = CLI.decidir(base)
    segundo = CLI.decidir(base)
    assert primeiro["assunto_uuid"] != segundo["assunto_uuid"]
    assert primeiro["acervo"]["nome"] == "Carlos"
    assert segundo["acervo"]["nome"] == "Carlos (2)"
    assert CLI.ativar({"pastaProjeto":str(tmp_path), "acervo":segundo["acervo"]})["ativado"] is True
    mem = json.loads((tmp_path / "vibe_projeto.json").read_text(encoding="utf-8"))
    assert (tmp_path / mem["decupagens"]["movimento"]).resolve() == Path(segundo["acervo"]["manifesto"]).resolve()


DERIVADO_HARNESS = r'''
const assert=require("assert"),real=require("fs"),vm=require("vm");
const arquivos={}; function norm(p){return String(p).replace(/\\/g,"/").toLowerCase();}
function guarda(p,d){arquivos[norm(p)]=JSON.stringify(d);}
const fs={existsSync:function(p){return arquivos.hasOwnProperty(norm(p));},
 readFileSync:function(p){if(!this.existsSync(p)){throw new Error("sumiu "+p);}return arquivos[norm(p)];},
 writeFileSync:function(){},mkdirSync:function(){},renameSync:function(){},unlinkSync:function(){},
 readdirSync:function(){return[];},statSync:function(){return{isDirectory:function(){return false;}};}};
function join(){return Array.prototype.join.call(arguments,"/").replace(/\\/g,"/").replace(/([^:])\/{2,}/g,"$1/");}
const VIBE={env:{fs:fs,isCEP:true,isMac:false,join:join,dirname:function(p){return String(p).replace(/\\/g,"/").replace(/\/[^\/]+$/,"");},cep:{evalScript:function(s,cb){cb("");}}},
 config:{TMP:"C:/tmp",JSX:"C:/jsx",BRAIN:"C:/brain",PY_MAIN:"py",PY_MAIN_ARGS:[]},
 estado:{dados:function(){return{};},patch:function(){},definirProjeto:function(){}},ui:{toast:function(){}}};
const window={VIBE:VIBE,localStorage:{getItem:function(){return null;},setItem:function(){},removeItem:function(){}},
 cep_node:{require:function(){return{execFileSync:function(){return"py";},spawn:function(){}};}},addEventListener:function(){}};
window.window=window; globalThis.window=window; globalThis.localStorage=window.localStorage;
vm.runInThisContext(real.readFileSync(process.argv[1],"utf8"));
guarda("D:/fonte/origem.json",{sequencia:{fps:30},originais:{A:"F:/A.MOV"},proxies:{A:"P:/A_PROXY.MOV"},
 takes:[{src:"A",in:1,out:2,pilha:"ouro",sprite:"sprites/a.jpg"}],lixo:[],anotacoes:{assuntos_nomeados:{u1:{nome:"Carlos",tipo:"parecido",ocorrencias:[{eventoIdOrigem:"evento-a",orig:"F:/A.MOV",inFrame:30,decisao:"aprovado"}]}}}});
guarda("C:/work/carlos.json",{acervo_nome:"Carlos",derivado_assunto:true,assunto_uuid:"u1",takes:[],lixo:[],
 referencias:[{eventoIdOrigem:"evento-a",orig:"F:/A.MOV",inFrame:30,manifestoOrigem:"D:/fonte/origem.json"}]});
const mem={decupagens:{movimento:"C:/work/carlos.json"},acervos:{Carlos:"C:/work/carlos.json"}};
const r=VIBE.ponte.eventosSelecionados(mem,"C:/work"),d=r.ativo;
assert.strictEqual(d.status,"ok"); assert.strictEqual(d.contagem,1);
assert.strictEqual(d.man.takes.length,1); assert.strictEqual(d.man.takes[0]._eventoIdOrigem,"evento-a");
assert.strictEqual(d.man.takes[0]._manifestoOrigem,"D:/fonte/origem.json");
assert.strictEqual(d.man.takes[0]._vibeDirOrigem,"D:/fonte");
assert.strictEqual(JSON.parse(arquivos[norm("C:/work/carlos.json")]).takes.length,0,"a visão guardada continua só com referências");
process.stdout.write("ok");
'''


def test_p3_acervo_derivado_materializa_referencias_so_na_leitura():
    r = subprocess.run(["node", "-e", DERIVADO_HARNESS, str(PONTE)], cwd=RAIZ,
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
