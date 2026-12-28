# -*- coding: utf-8 -*-
"""Alicerce multi-evento da aba Takes (spec 2026-07-20-eventos-na-aba-takes).
Painel e ES5 estrito: aqui a gente trava a FIACAO por contrato de fonte."""
import os
import re
import subprocess
from pathlib import Path

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
V4 = os.path.join(RAIZ, "extension-vibe", "js", "v4")
PONTE_JS = Path(V4) / "ponte.js"


def _ler(nome):
    return open(os.path.join(V4, nome), encoding="utf-8").read()


RESOLVEDOR_HARNESS = r"""
const assert = require("assert");
const fsReal = require("fs");
const vm = require("vm");
const pontePath = process.argv[1];
function norm(p) {
  return String(p).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}
const files = {};
function guardar(p, dado) { files[norm(p)] = typeof dado === "string" ? dado : JSON.stringify(dado); }
const fakeFs = {
  mkdirSync: function () {},
  existsSync: function (p) { return Object.prototype.hasOwnProperty.call(files, norm(p)); },
  readFileSync: function (p) {
    var k = norm(p);
    if (!Object.prototype.hasOwnProperty.call(files, k)) { throw new Error("ENOENT " + p); }
    return files[k];
  },
  writeFileSync: function (p, d) { files[norm(p)] = String(d); },
  copyFileSync: function () {}, renameSync: function () {}, unlinkSync: function () {},
  rmSync: function () {}, readdirSync: function () { return []; },
  statSync: function () { return {isDirectory:function(){return false;},mtime:new Date(),size:1}; }
};
function join() {
  var partes = Array.prototype.slice.call(arguments);
  return partes.join("/").replace(/\\/g, "/").replace(/([^:])\/{2,}/g, "$1/");
}
const localStorage = {getItem:function(){return null;},setItem:function(){},removeItem:function(){},
  key:function(){return null;},length:0};
const VIBE = {env:{fs:fakeFs,path:{},isCEP:true,isMac:false,
  cep:{evalScript:function(s,cb){cb("__lixo__");}},join:join,
  dirname:function(p){return String(p).replace(/\\/g,"/").replace(/\/[^\/]+$/,"");}},
  config:{TMP:"C:/tmp",JSX:"C:/jsx",BRAIN:"C:/brain",VENV_PY:"python",PY_MAIN:"py",PY_MAIN_ARGS:["-3.12"]},
  estado:{dados:function(){return {};},patch:function(){},definirProjeto:function(){}}};
const window = {VIBE:VIBE,localStorage:localStorage,
  cep_node:{require:function(){return {execFileSync:function(){return "python\n";},
    spawn:function(){throw new Error("sem spawn");},exec:function(){},execSync:function(){return "";}};}},
  addEventListener:function(){},confirm:function(){return true;}};
window.window = window;
const contexto = {window:window,localStorage:localStorage,process:{env:{}},Promise,setTimeout,clearTimeout,
  console,JSON,Array,Number,String,Math,Date};
vm.createContext(contexto);
vm.runInContext(fsReal.readFileSync(pontePath,"utf8"),contexto,{filename:pontePath});
const ponte = VIBE.ponte;
const pasta = "C:/Projeto/Trabalho";
guardar("C:/Projeto/Trabalho/ATIVO_manifest.json", {
  acervo_nome:"Ativo", seq_nome:"ATIVO DECUPADO OURO", sequencia:{fps:59.94},
  takes:[{src:"A",in:1,out:2}], lixo:[]
});
guardar("//Servidor/Share/Evento/B_manifest.json", {
  acervo_nome:"B", sequencia:{fps:30}, takes:[{src:"B1",in:1,out:2},{src:"B2",in:3,out:4}]
});
guardar("C:/Projeto/Trabalho/VAZIO_manifest.json", {acervo_nome:"Vazio",takes:[],lixo:[]});
guardar("C:/Projeto/Trabalho/ILEGIVEL_manifest.json", "null");
const mem = {
  decupagens:{movimento:"c:\\projeto\\trabalho\\ativo_manifest.json"},
  acervos:{
    AliasAtivo:"C:/PROJETO/TRABALHO/ATIVO_manifest.json/",
    Ativo:"ativo_manifest.json",
    B:"\\\\SERVIDOR\\SHARE\\EVENTO\\B_manifest.json",
    Vazio:"VAZIO_manifest.json",
    Ausente:"SUMIU_manifest.json",
    Ilegivel:"ILEGIVEL_manifest.json"
  },
  eventos_marcados:["AliasAtivo","Ativo","B","Vazio","Ausente","Ilegivel"]
};
const r = ponte.eventosSelecionados(mem,pasta);
assert.strictEqual(r.todos.length,5,"aliases do mesmo manifesto devem virar um evento");
assert.strictEqual(r.selecionados.length,5);
assert.ok(r.ativo,"o caminho ativo deve casar ignorando caixa e tipo de barra");
assert.strictEqual(r.ativo.status,"ok");
assert.strictEqual(r.ativo.contagem,1);
assert.strictEqual(r.ativo.seqNome,"ATIVO DECUPADO OURO");
const porNome = {};
r.todos.forEach(function(e){porNome[e.nome]=e;});
assert.strictEqual(porNome.B.status,"ok");
assert.strictEqual(porNome.B.contagem,2);
assert.strictEqual(porNome.Vazio.status,"vazio");
assert.strictEqual(porNome.Ausente.status,"ausente");
assert.strictEqual(porNome.Ilegivel.status,"ilegivel");
assert.ok(/^c:\/projeto\/trabalho\/ativo_manifest\.json$/i.test(r.ativo.id));
guardar("C:/Projeto/Trabalho/LOCAL_ONLY.json", {acervo_nome:"Local",takes:[{src:"L",in:0,out:1}]});
const fallback = ponte.eventosSelecionados({
  decupagens:{movimento:"D:/antigo/LOCAL_ONLY.json"},
  acervos:{Local:"d:\\ANTIGO\\local_only.json"}
},pasta);
assert.ok(fallback.ativo,"o alias gravado do ativo deve sobreviver ao fallback local confirmado");
assert.strictEqual(fallback.ativo.nome,"Local");
assert.strictEqual(fallback.ativo.status,"ok");
assert.strictEqual(norm(fallback.ativo.manifesto),norm("C:/Projeto/Trabalho/LOCAL_ONLY.json"));
"""


def test_resolvedor_unico_canonicaliza_deduplica_e_classifica_eventos():
    r = subprocess.run(
        ["node", "-e", RESOLVEDOR_HARNESS, str(PONTE_JS)],
        cwd=RAIZ, capture_output=True, text=True,
    )
    assert r.returncode == 0, r.stdout + r.stderr


def test_tres_consumidores_delegam_ao_resolvedor_unico():
    for nome in ("takes.js", "livre.js", "fluxo.js"):
        assert ".eventosSelecionados" in _ler(nome)


# ---- Task 1: etiqueta do evento no take -----------------------------------
def test_take_recebe_etiqueta_do_evento():
    src = _ler("takes.js")
    assert "o.evento = evento" in src
    assert "o.eventoManifesto = manifesto" in src
    assert "o.eventoMemPath = memPath" in src


# ---- Task 2: carga multi-evento -------------------------------------------
def test_carrega_reune_somente_eventos_marcados_explicitamente():
    src = _ler("takes.js")
    # O resolvedor continua canonico, mas a view filtra a escolha explicita e
    # nunca promove o ativo so para evitar uma tela vazia.
    assert "function eventosMarcadosDe" in src
    assert "VIBE.ponte.eventosSelecionados(mem, pasta)" in src
    assert "eventosExplicitos" in src
    # monta o mapa view.eventos
    assert "view.eventos" in src
    # a chamada de unificar passa a lista de fontes de movimento
    assert re.search(r"unificar\(\s*fontesMov", src)


def test_falha_de_um_evento_nao_derruba_os_outros():
    src = _ler("takes.js")
    # cada evento e lido dentro de try/catch, virando fonte com aviso
    assert "function carregarEvento" in src
    assert "avisoCarga" in src


def test_painel_continua_es5_estrito_takes():
    caminho = os.path.join(V4, "takes.js")
    r = subprocess.run(["node", "--check", caminho], capture_output=True, text=True)
    assert r.returncode == 0, "takes.js: " + r.stderr
    assert not re.search(r"=>", _ler("takes.js")), "takes.js tem arrow function (ES5 quebra no CEP)"


# ---- Task 3: reclassificar roteado por evento -----------------------------
def test_reclassificar_roteia_pro_manifesto_do_take():
    src = _ler("takes.js")
    # usa o manifesto/memoria DO TAKE, com queda pro ativo
    assert "t.eventoManifesto || view.movPath" in src
    assert "t.eventoMemPath || view.memPath" in src


# ---- Fase 1 UI: seletor de eventos + agrupamento --------------------------
def test_carrega_expoe_o_mapa_de_acervos_e_os_marcados_pra_ui():
    src = _ler("takes.js")
    assert "selecionados.map" in src
    assert "view.acervosMapa = mem.acervos || {}" in src


def test_seletor_de_eventos_usa_descritores_e_deixa_o_escopo_claro():
    src = _ler("takes.js")
    assert "function montarSeletorEventos" in src
    assert "view.eventosTodosDescritores" in src
    assert '"Lotes usados"' in src
    assert "Cada lote mantém nome e origem" in src
    assert "tk-procedencia" in src


def test_alternar_evento_salva_eventos_marcados_e_recarrega():
    src = _ler("takes.js")
    assert "function alternarEvento" in src
    assert "eventos_marcados: novos" in src
    assert "eventos_marcados_confirmados: true" in src
    assert "VIBE.views.takes(view._container, view._ctx)" in src


def test_grid_agrupa_por_evento_com_cabecalho_e_badge():
    src = _ler("takes.js")
    assert "function cabecalhoEvento" in src
    assert "function ordemEvento" in src
    assert "view._agrupar = true" in src
    assert "tk-evento-badge" in src


# ---- consertos do laudo SOL (XSS + evento errado no Reorganizar) -----------
def test_view_movpath_e_o_ativo_nao_a_primeira_fonte_marcada():
    """SOL #3: view.movPath tem que ser o ATIVO (dec.movimento), nunca a 1a fonte
    marcada — senao Reorganizar miraria o evento errado."""
    src = _ler("takes.js")
    assert "view.movPath = alvo.ativo ? alvo.ativo.manifesto : null" in src
    assert "var ativo = fontesMov[0]" not in src


def test_nome_de_evento_vai_por_textcontent_nao_innerhtml():
    """SOL #1: nome de evento e dado do usuario e nao pode ir por innerHTML (h()),
    senao vira XSS no CEP (Node ligado). Os tres sinks usam txt() (textContent)."""
    src = _ler("takes.js")
    assert "function txt(t, c, s)" in src
    assert "e.textContent = (s == null" in src
    assert 'txt("span", "tk-ev-nome"' in src
    assert 'txt("b", "", secao.nome)' in src
    assert 'txt("span", "tk-evento-badge"' in src
    assert 'h("span", "tk-evento-badge"' not in src


def test_usar_como_pool_exclui_fala_com_aviso():
    """Laudo SOL: a fala fica FORA da pool de proposito (a Livre usa B-roll), mas em
    vez de ser descartada calada, e excluida aqui e o editor e avisado."""
    src = _ler("takes.js")
    assert 'var soMov = V.lista.filter(function (t) { return t.origem === "movimento"; })' in src
    assert "falas ficaram" in src


def test_reorganizar_conta_so_o_evento_ativo():
    """Laudo SOL #3 (resto): o pre-voo do Reorganizar conta so os takes do ativo
    (V.movPath), nao os dos outros eventos marcados."""
    src = _ler("takes.js")
    assert "takesDoEventoAtivo(V.takes, V.movPath).length" in src
