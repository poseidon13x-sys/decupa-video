# -*- coding: utf-8 -*-
"""F12/R13.2-3: orientação canônica no manifesto, Diretor e Enquadrar."""
import json
import subprocess
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

from brain import acervo_derivado
from brain import acervos
from brain import xml_acervo
from brain.editar import diretor


RAIZ = Path(__file__).resolve().parents[2]
FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "f12_orientacao.json")
                     .read_text(encoding="utf-8"))
ENQUADRAR_JSX = RAIZ / "jsx" / "enquadrar.jsx"
CRIAR_JSX = RAIZ / "jsx" / "criar_sequencia.jsx"
PORTAS_JS = RAIZ / "extension-vibe" / "js" / "v4" / "portas.js"
PIPELINE = RAIZ / "brain" / "decupar_pipeline.py"


def _rodar_stream(stream):
    def rodar(args, **_kwargs):
        return subprocess.CompletedProcess(
            args, 0, json.dumps({"streams": [stream]}), "")
    return rodar


@pytest.mark.parametrize("caso", FIXTURE["origens"], ids=lambda c: c["id"])
def test_ffprobe_resolve_orientacao_canonica_sem_rotacao_dupla(caso):
    meta = xml_acervo._orientacao_ffprobe(
        caso["path"], override=caso.get("override"),
        _run=_rodar_stream(caso["stream"]),
    )
    esperado = caso["esperado"]
    for campo in ("codificada", "exibida", "rotacaoMetadado",
                  "rotacaoAplicar", "proveniencia", "degradado"):
        assert meta[campo] == esperado[campo]


@pytest.mark.parametrize(
    "entrada,normalizada,motion,exibida",
    [(0, 0, 0, [3840, 2160]),
     (90, 90, -90, [2160, 3840]),
     (180, 180, 180, [3840, 2160]),
     (270, -90, 90, [2160, 3840])],
)
def test_contrato_interno_cobre_quatro_orientacoes_e_mapeia_motion(
        entrada, normalizada, motion, exibida):
    meta = xml_acervo._orientacao_ffprobe(
        "/fixture/CAMERA.MOV",
        _run=_rodar_stream({
            "width": 3840, "height": 2160,
            "side_data_list": [{
                "side_data_type": "Display Matrix", "rotation": entrada,
            }],
        }),
    )
    assert xml_acervo._normalizar_rotacao(entrada) == normalizada
    assert meta["rotacaoMetadado"] == normalizada
    assert meta["rotacaoAplicar"] == 0
    assert xml_acervo._rotacao_para_motion(meta) == motion
    assert meta["exibida"] == exibida
    assert meta["proveniencia"] == "displaymatrix"
    assert meta["degradado"] is False


def test_resolucoes_legadas_derivam_do_mesmo_cache_sem_segundo_probe():
    orientacoes = {
        caso["path"]: {k: v for k, v in caso["esperado"].items() if k != "escala"}
        for caso in FIXTURE["origens"]
    }

    def nao_rodar(*_args, **_kwargs):
        raise AssertionError("o cache já resolvido não pode chamar ffprobe de novo")

    assert xml_acervo._resolucoes(
        list(orientacoes), orientacoes=orientacoes, _run=nao_rodar,
    ) == {path: meta["exibida"] for path, meta in orientacoes.items()}


def test_manifesto_novo_e_fusao_preservam_orientacao_aditiva():
    codigo = PIPELINE.read_text(encoding="utf-8")
    assert "orientacoes = D._orientacoes" in codigo
    assert '"orientacoes": orientacoes' in codigo

    velho = {
        "originais": {"A": "C:/cartao-a/A.MP4"},
        "proxies": {}, "resolucoes": {"C:/cartao-a/A.MP4": [1080, 1920]},
        "orientacoes": {"C:/cartao-a/A.MP4": {"exibida": [1080, 1920]}},
        "takes": [{"src": "A", "in": 0, "out": 1}], "lixo": [],
    }
    novo = {
        "originais": {"B": "C:/cartao-b/B.MOV"},
        "proxies": {}, "resolucoes": {"C:/cartao-b/B.MOV": [2160, 3840]},
        "orientacoes": {"C:/cartao-b/B.MOV": {"exibida": [2160, 3840]}},
        "takes": [{"src": "B", "in": 0, "out": 1}], "lixo": [],
    }
    fundido, _ = acervos.fundir(velho, novo)
    assert set(fundido["orientacoes"]) == {
        "C:/cartao-a/A.MP4", "C:/cartao-b/B.MOV",
    }


def test_acervo_derivado_leva_orientacao_do_original_ate_pool(tmp_path):
    origem = tmp_path / "origem_manifest.json"
    path = "C:/cartao/C001.MOV"
    origem.write_text(json.dumps({
        "sequencia": {"fps": 30},
        "originais": {"C001": path}, "proxies": {},
        "resolucoes": {path: [2160, 3840]},
        "orientacoes": {path: {
            "codificada": [3840, 2160], "exibida": [2160, 3840],
            "rotacaoMetadado": -90, "rotacaoAplicar": 0,
            "proveniencia": "displaymatrix", "degradado": False,
        }},
        "takes": [{"src": "C001", "in": 0, "out": 2, "pilha": "ouro"}],
        "lixo": [],
    }), encoding="utf-8")
    derivado_path = tmp_path / "derivado.json"
    derivado = {
        "derivado_assunto": True, "assunto_uuid": "assunto",
        "referencias": [{
            "manifestoOrigem": str(origem), "orig": path,
            "inFrame": 0, "eventoIdOrigem": "evento-a",
        }],
    }
    materializado = acervo_derivado.materializar(derivado, derivado_path)
    pool, _ = diretor.pool_movimento(materializado)
    assert pool[0]["orientacao"]["proveniencia"] == "displaymatrix"
    assert pool[0]["orientacao"]["exibida"] == [2160, 3840]


def test_diretor_carimba_todo_clip_misto_com_cover_e_rotacao_normalizada():
    clips = [{"orig": caso["path"], "start": i, "end": i + 1}
             for i, caso in enumerate(FIXTURE["origens"])]
    orientacoes = {
        caso["path"]: {k: v for k, v in caso["esperado"].items() if k != "escala"}
        for caso in FIXTURE["origens"]
    }
    diretor.enquadrar_clips(clips, FIXTURE["sequencia_vertical"], orientacoes)

    for clip, caso in zip(clips, FIXTURE["origens"]):
        plano = clip["enquadramento"]
        assert plano["politica"] == "preencher"
        assert plano["rotacao"] == caso["esperado"]["rotacaoAplicar"]
        assert plano["escala"] == pytest.approx(caso["esperado"]["escala"], abs=1e-4)
        assert plano["proveniencia"] == caso["esperado"]["proveniencia"]

    assert clips[0]["enquadramento"]["rotacao"] == 0  # Sony já vertical
    assert clips[1]["enquadramento"]["rotacao"] == 0  # displaymatrix já é do host


JSX_HARNESS = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const codigo=fs.readFileSync(process.argv[1],"utf8").replace(/^#target[^\n]*\n/m,"");
const ctx={$:{global:{}}}; vm.createContext(ctx); vm.runInContext(codigo,ctx,{filename:process.argv[1]});
assert.strictEqual(typeof ctx._eqPlanoEnquadramento,"function");
assert.strictEqual(typeof ctx._eqIndexarCache,"function");
assert.strictEqual(typeof ctx._eqAplicarEnquadramento,"function");
const sony={codificada:[1080,1920],exibida:[1080,1920],rotacaoAplicar:0,
  proveniencia:"dimensions",degradado:true};
const canon={codificada:[3840,2160],exibida:[2160,3840],rotacaoAplicar:0,
  proveniencia:"displaymatrix",degradado:false};
const horizontal={codificada:[1920,1080],exibida:[1920,1080],rotacaoAplicar:0,
  proveniencia:"dimensions",degradado:true};
assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx._eqPlanoEnquadramento(1080,1920,sony))),
  {politica:"preencher",escala:100,rotacao:0,proveniencia:"dimensions",degradado:true});
assert.strictEqual(ctx._eqPlanoEnquadramento(1080,1920,canon).escala,50);
assert.strictEqual(ctx._eqPlanoEnquadramento(1080,1920,canon).rotacao,0);
assert.ok(Math.abs(ctx._eqPlanoEnquadramento(1080,1920,horizontal).escala-177.7777777778)<1e-6);
const idx=ctx._eqIndexarCache({orientacoes:{
  "C:/cartao-a/C001.MP4":sony,"D:/cartao-b/C001.MP4":canon,
  "C:/cartao-a/UNICO.MP4":horizontal
}});
assert.ok(idx.full["c:/cartao-a/c001.mp4"]);assert.ok(idx.full["d:/cartao-b/c001.mp4"]);
assert.strictEqual(idx.base["c001.mp4"],undefined,"basename colidente nunca pode decidir");
assert.ok(idx.base["unico.mp4"]);
let escritas=0;
function prop(nome,valor,keyed){return {displayName:nome,getValue:()=>valor,
  isTimeVarying:()=>!!keyed,setValue:v=>{escritas++;valor=v;}};}
function lista(itens){itens.numItems=itens.length;return itens;}
const escala=prop("Escala",100,false),rotacao=prop("Rotação",0,false),pos=prop("Posição",[.5,.5],true);
const clip={components:lista([{matchName:"AE.ADBE Motion",displayName:"Movimento",
  properties:lista([escala,rotacao,pos])}])};
const recusado=ctx._eqAplicarEnquadramento(clip,{escala:50,rotacao:0});
assert.strictEqual(recusado.motivo,"keyframes");assert.strictEqual(escritas,0,
  "precisa recusar o Motion inteiro antes da primeira mutação");
const escalaOk=prop("Escala",100,false),rotacaoOk=prop("Rotação",0,false),posOk=prop("Posição",[.5,.5],false);
const clipOk={components:lista([{matchName:"AE.ADBE Motion",displayName:"Movimento",
  properties:lista([escalaOk,rotacaoOk,posOk])}])};
const aplicado=ctx._eqAplicarEnquadramento(clipOk,{escala:50,rotacao:90});
assert.strictEqual(aplicado.ok,true);assert.strictEqual(escalaOk.getValue(),50);
assert.strictEqual(rotacaoOk.getValue(),90);
let escalaFalhaValor=100,rotacaoReversivel=0;
const escalaFalha={displayName:"Escala",getValue:()=>escalaFalhaValor,isTimeVarying:()=>false,
  setValue:v=>{if(v===50)throw new Error("recusou");escalaFalhaValor=v;}};
const rotacaoReversivelProp={displayName:"Rotação",getValue:()=>rotacaoReversivel,
  isTimeVarying:()=>false,setValue:v=>{rotacaoReversivel=v;}};
const clipFalha={components:lista([{matchName:"AE.ADBE Motion",displayName:"Movimento",
  properties:lista([escalaFalha,rotacaoReversivelProp])}])};
const desfeito=ctx._eqAplicarEnquadramento(clipFalha,{escala:50,rotacao:90});
assert.strictEqual(desfeito.ok,false);assert.strictEqual(rotacaoReversivel,0,
  "falha na escala precisa restaurar a rotação anterior");
"""


def test_ferramenta_enquadrar_usa_o_mesmo_plano_e_protege_motion():
    proc = subprocess.run(
        ["node", "-e", JSX_HARNESS, str(ENQUADRAR_JSX)], cwd=RAIZ,
        capture_output=True, text=True,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr


# 2C-fix (18/08): depois de mosaico/pan, o Enquadrar mexia só em escala+rotação e
# deixava o clipe deslocado (o dono via como "somando valores").
RECENTRALIZA_HARNESS = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const codigo=fs.readFileSync(process.argv[1],"utf8").replace(/^#target[^\n]*\n/m,"");
const ctx={$:{global:{}}}; vm.createContext(ctx); vm.runInContext(codigo,ctx,{filename:process.argv[1]});
let escritas=0;
function prop(nome,valor,keyed){return {displayName:nome,getValue:()=>valor,
  isTimeVarying:()=>!!keyed,setValue:v=>{escritas++;valor=v;}};}
function lista(itens){itens.numItems=itens.length;return itens;}
function motion(props){return {components:lista([{matchName:"AE.ADBE Motion",
  displayName:"Movimento",properties:lista(props)}])};}
// o .jsx roda em outro realm do vm: copia o par antes de comparar
function par(p){const v=p.getValue();return [Number(v[0]),Number(v[1])];}
// (a) clipe vindo do mosaico: escala já é a de tela cheia, mas a posição ficou na faixa de cima
const escalaM=prop("Escala",100,false),rotacaoM=prop("Rotação",0,false),posM=prop("Posição",[.5,.25],false);
const recentrado=ctx._eqAplicarEnquadramento(motion([escalaM,rotacaoM,posM]),
  {escala:100,rotacao:0,centro:[.5,.5]});
assert.strictEqual(recentrado.ok,true);
assert.deepStrictEqual(par(posM),[.5,.5],"Enquadrar precisa devolver o clipe pro centro do quadro");
assert.strictEqual(recentrado.mudouPos,true);
assert.strictEqual(recentrado.jaOk,false,"clipe deslocado não pode contar como 'já estava certo'");
// (b) rollback: a posição aceita, mas a escala recusa -> a posição antiga volta
let escalaFalhaValor=100;
const escalaFalha={displayName:"Escala",getValue:()=>escalaFalhaValor,isTimeVarying:()=>false,
  setValue:v=>{if(v===50)throw new Error("recusou");escalaFalhaValor=v;}};
const posReversivel=prop("Posição",[.5,.25],false);
const desfeito=ctx._eqAplicarEnquadramento(motion([escalaFalha,posReversivel]),
  {escala:50,rotacao:0,centro:[.5,.5]});
assert.strictEqual(desfeito.ok,false);
assert.deepStrictEqual(par(posReversivel),[.5,.25],
  "falha na escala precisa restaurar a posição anterior");
// (c) nada a fazer: escala, rotação e centro já corretos -> jaOk sem escrever no Motion
const escalaJa=prop("Escala",50,false),rotacaoJa=prop("Rotação",0,false),posJa=prop("Posição",[.5,.5],false);
escritas=0;
const ja=ctx._eqAplicarEnquadramento(motion([escalaJa,rotacaoJa,posJa]),
  {escala:50,rotacao:0,centro:[.5,.5]});
assert.strictEqual(ja.ok,true);assert.strictEqual(ja.jaOk,true);
assert.strictEqual(ja.mudouPos,false);
assert.strictEqual(escritas,0,"sem mudança nenhuma não pode haver setValue");
// (d) plano SEM centro (outros chamadores): a posição não é tocada
const escalaS=prop("Escala",100,false),rotacaoS=prop("Rotação",0,false),posS=prop("Posição",[.5,.25],false);
const semCentro=ctx._eqAplicarEnquadramento(motion([escalaS,rotacaoS,posS]),{escala:50,rotacao:0});
assert.strictEqual(semCentro.ok,true);assert.strictEqual(semCentro.mudouPos,false);
assert.deepStrictEqual(par(posS),[.5,.25],"sem centro no plano a posição fica como estava");
// (e) Motion sem a propriedade Posição: enquadra assim mesmo, sem derrubar o clipe
const escalaSP=prop("Escala",100,false);
const semProp=ctx._eqAplicarEnquadramento(motion([escalaSP]),{escala:50,rotacao:0,centro:[.5,.5]});
assert.strictEqual(semProp.ok,true);assert.strictEqual(semProp.mudouPos,false);
assert.strictEqual(escalaSP.getValue(),50);
"""


def test_enquadrar_altura_recentraliza_o_clipe_deslocado_pelo_mosaico():
    codigo = ENQUADRAR_JSX.read_text(encoding="utf-8")
    altura = codigo[codigo.index("$.global.enqAltura"):codigo.index("$.global.enqMosaico")]
    assert "plano.centro" in altura, "enqAltura precisa pedir o centro do quadro no plano"
    assert "EQ_COORD_NORM" in altura, "o centro segue a mesma convenção do mosaico"
    proc = subprocess.run(
        ["node", "-e", RECENTRALIZA_HARNESS, str(ENQUADRAR_JSX)], cwd=RAIZ,
        capture_output=True, text=True,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr


APLICADOR_HARNESS = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const codigo=fs.readFileSync(process.argv[1],"utf8").replace(/^#target[^\n]*\n/m,"");
const ctx={$:{global:{}}}; vm.createContext(ctx); vm.runInContext(codigo,ctx,{filename:process.argv[1]});
assert.strictEqual(typeof ctx._csAplicarEnquadramento,"function");
let escritas=0;
function prop(nome,valor,keyed){return {displayName:nome,getValue:()=>valor,
  isTimeVarying:()=>!!keyed,setValue:v=>{escritas++;valor=v;}};}
function lista(itens){itens.numItems=itens.length;return itens;}
const escala=prop("Scale",100,false),rotacao=prop("Rotation",0,false),pos=prop("Position",[.5,.5],true);
const clip={components:lista([{matchName:"AE.ADBE Motion",displayName:"Motion",
  properties:lista([escala,rotacao,pos])}])};
assert.strictEqual(ctx._csValidarPlanoEnquadramento(
  {politica:"ajustar",escala:50,rotacao:-90}),true);
const r=ctx._csAplicarEnquadramento(clip,{politica:"ajustar",escala:50,rotacao:0});
assert.strictEqual(r.ok,false);assert.strictEqual(r.motivo,"keyframes");assert.strictEqual(escritas,0);
const escalaOk=prop("Scale",100,false),rotacaoOk=prop("Rotation",0,false),posOk=prop("Position",[.5,.5],false);
const clipOk={components:lista([{matchName:"AE.ADBE Motion",displayName:"Motion",
  properties:lista([escalaOk,rotacaoOk,posOk])}])};
const aplicado=ctx._csAplicarEnquadramento(clipOk,
  {politica:"ajustar",escala:50,rotacao:90,degradado:true});
assert.strictEqual(aplicado.ok,true);assert.strictEqual(aplicado.degradado,true);
assert.strictEqual(escalaOk.getValue(),50);assert.strictEqual(rotacaoOk.getValue(),90);
"""


def test_aplicador_enquadra_dentro_da_transacao_e_recusa_keyframes_antes_de_escrever():
    codigo = CRIAR_JSX.read_text(encoding="utf-8")
    trecho = codigo[codigo.index("function criarAplicarClips"):
                    codigo.index("function criarRitmoRestaurar")]
    assert "_csValidarPlanoEnquadramento(c.enquadramento)" in trecho
    assert "_csAplicarEnquadramento(plantado, c.enquadramento)" in trecho
    assert trecho.index("_csValidarPlanoEnquadramento(c.enquadramento)") < trecho.index("tr.overwriteClip")
    proc = subprocess.run(
        ["node", "-e", APLICADOR_HARNESS, str(CRIAR_JSX)], cwd=RAIZ,
        capture_output=True, text=True,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr


def test_porta_prioriza_memoria_do_projeto_e_informa_degradacao():
    codigo = PORTAS_JS.read_text(encoding="utf-8")
    inicio = codigo.index("function enqCacheArg")
    fim = codigo.index("function enqErroLeigo", inicio)
    trecho = codigo[inicio:fim]
    assert 'env.join(pasta, "vibe_projeto.json")' in trecho
    assert trecho.index("vibe_projeto.json") < trecho.index("enquadrar.filedefs")
    inicio_resumo = codigo.index("function enqResumo")
    resumo = codigo[inicio_resumo:codigo.index("VIBE.acoes.enquadrar =", inicio_resumo)]
    assert "sem_metadado" in resumo
    assert "usei as dimensões do arquivo" in resumo


def test_js_alterados_continuam_es5_sintaticamente_validos():
    subprocess.run(["node", "--check", str(PORTAS_JS)], cwd=RAIZ, check=True,
                   capture_output=True, text=True)
    for jsx in (ENQUADRAR_JSX, CRIAR_JSX):
        codigo = jsx.read_text(encoding="utf-8").replace("#target premierepro\n", "", 1)
        proc = subprocess.run(["node", "--check"], cwd=RAIZ, input=codigo,
                              capture_output=True, text=True, encoding="utf-8")
        assert proc.returncode == 0, proc.stdout + proc.stderr


def test_xml_decupado_carimba_fit_sem_stretch_e_rotaciona_pixels():
    """O XMEML preserva 100% da imagem e materializa a rotação no Motion."""
    original = "/midia/C2414.MOV"
    pilhas = {k: [] for k in xml_acervo.ORDEM_TRACKS}
    pilhas["ouro"] = [{"orig": original, "in": 0.0, "out": 2.0}]
    orientacoes = {original: {
        "codificada": [3840, 2160], "exibida": [2160, 3840],
        "rotacaoMetadado": 90, "rotacaoAplicar": 0,
        "proveniencia": "displaymatrix", "degradado": False,
    }}
    anterior = dict(xml_acervo.SEQ)
    try:
        xml_acervo.SEQ.update({"fps": 29.97, "w": 3840, "h": 2160})
        texto = xml_acervo.gerar_xml(
            pilhas, {original: [2160, 3840]},
            orientacoes=orientacoes, seq_nome="DECUPADO_FALA",
        )
    finally:
        xml_acervo.SEQ.clear()
        xml_acervo.SEQ.update(anterior)

    raiz = ET.fromstring(texto)
    sample = raiz.find(".//clipitem/file/media/video/samplecharacteristics")
    assert sample.findtext("width") == "3840"
    assert sample.findtext("height") == "2160"
    efeito = raiz.find(".//clipitem/filter/effect[effectid='basic']")
    assert efeito is not None
    parametros = {
        p.findtext("parameterid"): p.findtext("value")
        for p in efeito.findall("parameter")
    }
    assert float(parametros["scale"]) == pytest.approx(56.25, abs=1e-6)
    assert float(parametros["rotation"]) == -90
    assert "distort" not in parametros
    assert "aspect" not in parametros
    assert efeito.find("parameter[parameterid='center']") is None
    assert "authoringApp" not in texto


def test_regra_unica_distingue_xmeml_de_importacao_nativa():
    original = "/midia/vertical.MOV"
    orientacoes = {original: {
        "codificada": [3840, 2160], "exibida": [2160, 3840],
        "rotacaoMetadado": 90, "rotacaoAplicar": 0,
        "proveniencia": "displaymatrix", "degradado": False,
    }}
    plano = xml_acervo._plano_enquadramento(
        original, orientacoes, seq={"w": 3840, "h": 2160})

    assert plano["politica"] == "ajustar"
    assert plano["escala"] == pytest.approx(56.25, abs=1e-6)
    assert plano["rotacao"] == -90
    clips = [{"orig": original, "start": 0, "end": 1}]
    diretor.enquadrar_clips(clips, {"w": 3840, "h": 2160}, orientacoes)
    assert clips[0]["enquadramento"]["politica"] == "preencher"
    assert clips[0]["enquadramento"]["escala"] == pytest.approx(
        177.777778, abs=1e-6)
    assert clips[0]["enquadramento"]["rotacao"] == 0


def test_xml_sem_cache_de_orientacao_preserva_saida_legada_sem_motion():
    original = "/midia/legado.MOV"
    pilhas = {k: [] for k in xml_acervo.ORDEM_TRACKS}
    pilhas["ouro"] = [{"orig": original, "in": 0.0, "out": 1.0}]
    texto = xml_acervo.gerar_xml(pilhas, {original: [1920, 1080]})
    assert "<effectid>basic</effectid>" not in texto
