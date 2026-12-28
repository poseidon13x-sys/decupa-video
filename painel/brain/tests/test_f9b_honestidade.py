# -*- coding: utf-8 -*-
"""Fatia 9B: toda frase final nasce do resultado que realmente existe."""
import subprocess
from pathlib import Path

from brain import corrente


RAIZ = Path(__file__).resolve().parents[2]
PORTAO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "portao.js"
GRADE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "grade.js"
SOM_JS = RAIZ / "extension-vibe" / "js" / "v4" / "som.js"
LARGADA_JS = RAIZ / "extension-vibe" / "js" / "v4" / "largada.js"
LIVRE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "livre.js"
DOCK_JS = RAIZ / "extension-vibe" / "js" / "v4" / "dock.js"
FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
FILA_UI_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fila-ui.js"
FILA_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fila.js"


def _node(script: str, *arquivos: Path) -> None:
    r = subprocess.run(
        ["node", "-e", script, *map(str, arquivos)],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert r.returncode == 0, r.stderr


def test_movimento_pula_todo_lote_de_fala_mesmo_com_os_proxies_prontos(
        tmp_path, monkeypatch):
    """Decisão do dono na F9E: Fala só entra no Movimento por opt-in explícito."""
    itens = []
    for i in range(4):
        original = tmp_path / f"P{i + 1}.MOV"
        original.write_bytes(b"original")
        proxies = tmp_path / "Proxies"
        proxies.mkdir(exist_ok=True)
        (proxies / f"P{i + 1}_Proxy.mov").write_bytes(b"proxy")
        itens.append({"caminho": str(original), "probe": {"fps": 29.97}})

    caminho = tmp_path / "corrente.json"
    plano = {
        "destino": str(tmp_path),
        "etapas": {"proxies": True, "movimento": True, "fala": True},
        "fala": {"modo": "todos", "arquivos": []},
        "estado": {"fase": "proxies", "erro": None, "porArquivo": {}},
        "saidas": {},
    }
    corrente.salvar_plano(str(caminho), plano)
    maestro = corrente.Corrente(str(caminho))
    maestro._itens = itens
    maestro._rodar_pipeline = lambda *_args: (_ for _ in ()).throw(
        AssertionError("Fala não pode entrar no Movimento sem opt-in"))

    assert maestro._etapa_movimento() is True
    assert maestro.plano["saidas"]["movimento_fala_pulados"] == [
        item["caminho"] for item in itens]
    assert maestro.plano["saidas"]["movimento_sem_proxy"] == []
    motivo = maestro.plano["saidas"]["resumo_movimento"]["pulado"]
    assert motivo == ("4 arquivos pulados — são fala. Analisá-los encheria o acervo "
                      "de takes de gente falando.")


def test_movimento_tem_tres_terminais_literais_e_pulado_traz_saida():
    script = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const contexto = {window:{VIBE:{}}, JSON, Object, Array, Number, String, Math, Date, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
const L = contexto.window.VIBE.largada;
function plano(resumo) {
  return {estado:{fase:"concluida"}, etapas:{movimento:true}, selecao:["a","b","c","d"],
    relatorio:{proxies:4}, saidas:{resumo_movimento:resumo, movimento_sem_proxy:[]}};
}
let e = L.estadoEtapa(plano({ouro:{takes:4}}), "movimento");
assert.strictEqual(e.estado, "concluído");
e = L.estadoEtapa(plano({pulado:"nenhum arquivo com proxy disponível para análise"}), "movimento");
assert.strictEqual(e.estado, "pulado");
assert.ok(e.causa.includes("nenhum arquivo com proxy"), e.causa);
assert.ok(e.detalhe.includes("Os 4 proxies estão aqui"), e.detalhe);
assert.strictEqual(e.acao, "Analisar movimento agora");
e = L.estadoEtapa(plano({erro:"motor indisponível"}), "movimento");
assert.strictEqual(e.estado, "falhou");
e = L.estadoEtapa(plano({}), "movimento");
assert.strictEqual(e.estado, "falhou", "encerrar o plano sem resultado não é concluir a etapa");
const cancelado = plano({}); cancelado.estado.fase = "cancelada";
e = L.estadoEtapa(cancelado, "movimento");
assert.strictEqual(e.estado, "falhou", "cancelamento sem resultado também é terminal");
const linha = L.linhasRelatorio(plano({pulado:"nenhum arquivo com proxy disponível para análise"}))
  .filter(x => x.texto.indexOf("Movimento:") === 0)[0];
assert.strictEqual(linha.tom, "aviso");
assert.ok(linha.texto.includes("Movimento: pulado"), linha.texto);
const fala = plano({pulado:"4 arquivos pulados — são fala. Analisá-los encheria o acervo de takes de gente falando."});
fala.saidas.movimento_fala_pulados = ["a","b","c","d"];
e = L.estadoEtapa(fala, "movimento");
assert.strictEqual(e.estado, "pulado");
assert.strictEqual(e.acao, "Analisar movimento neles também");
assert.ok(e.detalhe.includes("vão para o acervo"), e.detalhe);
const linhaFala = L.linhasRelatorio(fala).filter(x => x.texto.indexOf("Movimento:") === 0)[0];
assert.strictEqual(linhaFala.texto,
  "Movimento: 4 arquivos pulados — são fala. Analisá-los encheria o acervo de takes de gente falando.");
const misto = plano({ouro:{takes:2}});
misto.saidas.movimento_fala_pulados = ["a","b"];
const linhaMista = L.linhasRelatorio(misto).filter(x => x.texto.indexOf("Movimento:") === 0)[0];
assert.strictEqual(linhaMista.texto,
  "Movimento: concluído · 2 arquivos pulados — são fala. Analisá-los encheria o acervo de takes de gente falando.");
"""
    _node(script, LARGADA_JS)


def test_um_portao_de_confianca_recusa_ember_mas_mantem_bpm_manual():
    script = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {ponte:{CANCELADO:{}}, ui:{}, estado:{}};
const contexto = {window:{VIBE}, document:{}, console, Promise, JSON, Object, Array,
  Number, String, Error, Math, Date, isFinite, setTimeout:()=>0, clearTimeout:()=>{}};
vm.createContext(contexto);
[process.argv[1],process.argv[2],process.argv[3]].forEach(p =>
  vm.runInContext(fs.readFileSync(p,"utf8"), contexto, {filename:p}));
const G = VIBE.grade, S = VIBE.som;
assert.strictEqual(typeof VIBE.portao.confiancaBatida, "function");
let chamadas = 0, real = VIBE.portao.confiancaBatida;
VIBE.portao.confiancaBatida = function (a, manual) { chamadas++; return real(a, manual); };
const ember = {sugestao:104, bpm_bruto:104, fase_s:0, dur_s:180,
  confianca_batida:0, batida_confiavel:false, aviso:"não achei batida confiável",
  drops:[], secoes:{}, fills:[]};
let st = G._aoAnalisar(G._novoEstado({}), ember);
assert.strictEqual(typeof G._podeAplicar, "function");
assert.strictEqual(G._podeAplicar(st), false,
  "confiança zero não pode oferecer o botão de aplicar");
assert.strictEqual(st.manual, true);
assert.strictEqual(st.analiseValida, false);
assert.strictEqual(st.gradeValida, false);
assert.strictEqual(st.bpm, null);
assert.strictEqual(st.bpmDetectado, null);
assert.ok(st.aviso.includes("não achei batida confiável"), st.aviso);
const mapa = {musicas:[{bpm_sugerido:104,fase_s:0,confianca_batida:0,
  batida_confiavel:false,janelas:[{inicio:0,fim:20,fonte_in:0,fonte_out:20}]}]};
assert.strictEqual(S.planejarQuantizacao([{guid:"m1",t:5}], mapa).length, 0);
assert.strictEqual(chamadas, 2, "grade e quantização precisam consultar o mesmo portão");
st = G._aoEscolherBpm(st, 128);
assert.strictEqual(G._podeAplicar(st), true, "o BPM escolhido pelo editor reabre a aplicação");
assert.strictEqual(st.manual, true);
assert.strictEqual(st.bpm, 128);
assert.strictEqual(st.analiseValida, true, "BPM digitado/TAP continua sendo uma saída honesta");
assert.strictEqual(st.gradeValida, true);
"""
    _node(script, PORTAO_JS, GRADE_JS, SOM_JS)


def test_corte_na_batida_conta_o_dump_posterior_e_avisa_parcial():
    script = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {ui:{}, icons:{}, estado:{}, ponte:{CANCELADO:{}}, env:{isCEP:true}};
const contexto = {window:{VIBE}, document:{}, console, Promise, JSON, Object, Array,
  Number, String, Error, Math, Date, isFinite, setTimeout:()=>0, clearTimeout:()=>{}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"), contexto);
const antes = {seq:{fps:30}, video:[
  {track:0,start:0,end:10,selecionado:true},
  {track:1,start:0,end:10,selecionado:true}
]};
const depois = {seq:{fps:30}, video:[
  {track:0,start:0,end:5},{track:0,start:5,end:10},
  {track:1,start:0,end:10}
]};
const itens = [
  {clip:antes.video[0],t:5,motivo:"o corte falhar"},
  {clip:antes.video[1],t:5,motivo:null}
];
const plano = [{track:0,t:5,fps:30},{track:1,t:5,fps:30}];
const r = VIBE.resultadoCortesBatida(antes, depois, itens, plano, true);
assert.strictEqual(r.aplicados, 1);
assert.strictEqual(r.falhas, 1);
assert.strictEqual(r.itens[0].motivo, null,
  "o dump mudou: a mensagem não pode repetir o falso fracasso do JSX");
assert.strictEqual(r.itens[1].motivo, "o corte não apareceu na timeline");
assert.strictEqual(r.retorno.tom, "aviso");
assert.ok(r.retorno.texto.includes("cortei 1 de 2"), r.retorno.texto);
assert.ok(r.retorno.texto.includes("1 ficou de fora"), r.retorno.texto);
"""
    _node(script, LIVRE_JS)


def test_retorno_parcial_da_livre_nao_vira_faixa_verde():
    script = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let dados = {};
function elemento() { return {children:[],style:{},classList:{add:()=>{},remove:()=>{}},
  appendChild(x){this.children.push(x);return x;},querySelector:()=>null,setAttribute:()=>{}}; }
const VIBE = {acoes:{cortebatida:{nome:"Corte na batida"}},
  ui:{h:()=>elemento(),toast:()=>{}}, icons:{},
  estado:{dados:()=>dados,patch:p=>{dados=Object.assign(dados,p);},acao:()=>{}}};
const contexto = {window:{VIBE},document:{getElementById:()=>null,createElement:()=>elemento()},
  Promise,JSON,Object,Array,Number,String,Error,Math,Date,isFinite,setTimeout:()=>0,clearTimeout:()=>{}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"), contexto);
VIBE.dock.registrarRetorno("cortebatida", {texto:"cortei 1 de 2 · 1 ficou de fora",tom:"aviso"});
assert.strictEqual(dados.retorno.texto, "cortei 1 de 2 · 1 ficou de fora");
assert.strictEqual(dados.retorno.tom, "aviso");
assert.ok(VIBE.dock.retornoHtml().startsWith("!"));
"""
    _node(script, DOCK_JS)


def test_terminal_apaga_retrato_velho_e_reidratacao_le_o_plano_primeiro():
    script = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const contexto = {window:{VIBE:{}}, JSON, Object, Array, Number, String, Math, Date, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"), contexto);
const pr = contexto.window.VIBE.largada.progressoDoPlano({estado:{fase:"concluida",
  progresso:{feitos:1,total:4,atual:"P1054582.MOV",detalhe:"gerando proxy"},
  itens:[{id:"P1054582",nome:"P1054582.MOV",estado:"aguardando"}]}});
assert.strictEqual(pr.terminou, true);
assert.strictEqual(pr.feito, 0);
assert.strictEqual(pr.total, 0);
assert.strictEqual(pr.etapa, "");
assert.strictEqual(pr.itens.length, 0);
assert.strictEqual(pr.rotulo, "Concluída");
"""
    _node(script, LARGADA_JS)

    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    fila_ui = FILA_UI_JS.read_text(encoding="utf-8")
    fila = FILA_JS.read_text(encoding="utf-8")
    assert "sincronizarPreparacao" in fluxo
    acompanhar = fluxo[
        fluxo.index("function prepAcompanhar"):
        fluxo.index("function pintarPrepProgresso")
    ]
    assert "ponte.corrente.ler(refPlano)" in acompanhar
    assert "feito: 0, total: 0" in acompanhar
    assert "plano.filaId && _prepFilaId !== plano.filaId" in acompanhar
    enfileirar = fluxo[
        fluxo.index("function enfileirarPreparacao"):
        fluxo.index("VIBE.estacoes.comecar")
    ]
    assert "VIBE.largada.progressoDoPlano(plano)" in enfileirar
    assert "progresso: { feito: pr.feito, total: pr.total }" in enfileirar
    assert "etapa: pr.etapa" in enfileirar
    inicio = fila_ui.index("function el()")
    trecho = fila_ui[inicio:fila_ui.index("function abrirFila", inicio)]
    assert trecho.index("fila.pronto") < trecho.index("sincronizarPreparacao")
    assert trecho.index("sincronizarPreparacao") < trecho.index("fila.assinar")
    assert "function reidratar(interromperRodando, silencioso, aguardarProdutores)" in fila
    assert "if (!silencioso) { avisar(); }" in fila
    assert "reidratar(true, true, true)" in fila


def test_corte_rele_o_dump_depois_da_mutacao_antes_de_escrever_a_frase():
    livre = LIVRE_JS.read_text(encoding="utf-8")
    inicio = livre.index("VIBE.acoes.cortebatida =")
    fim = livre.index("// ------------------------------------------------ COBRIR", inicio)
    acao = livre[inicio:fim]
    assert acao.index("executarLoteBatida") < acao.index("lerTimeline")
    assert acao.index("lerTimeline") < acao.index("resultadoCortesBatida")
