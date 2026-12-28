# -*- coding: utf-8 -*-
"""Acervo derivado da seleção visível no mosaico (sintoma 4, 24/jul).

O take materializado de um acervo derivado deve aparecer na seção do acervo
DERIVADO (exibição), mantendo a ORIGEM em _eventoIdOrigem (identidade/fps).
Executa ponte.js + livre.js + takes.js + ui.js reais no node.
"""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
PONTE_JS = V4 / "ponte.js"
LIVRE_JS = V4 / "livre.js"
TAKES_JS = V4 / "takes.js"
UI_JS = V4 / "ui.js"

HARNESS = r"""
const assert = require("assert");
const fsReal = require("fs");
const vm = require("vm");
const pontePath = process.argv[1];
const livrePath = process.argv[2];
const takesPath = process.argv[3];
const uiPath = process.argv[4];

function norm(p) { return String(p).replace(/\\/g,"/").replace(/\/+$/,"").toLowerCase(); }
const files = {};
function guardar(p, dado) { files[norm(p)] = typeof dado === "string" ? dado : JSON.stringify(dado); }
const fakeFs = {
  mkdirSync:function(){},
  existsSync:function(p){return Object.prototype.hasOwnProperty.call(files,norm(p));},
  readFileSync:function(p){var k=norm(p);if(!Object.prototype.hasOwnProperty.call(files,k)){throw new Error("ENOENT "+p);}return files[k];},
  writeFileSync:function(p,d){files[norm(p)]=String(d);},
  copyFileSync:function(){},renameSync:function(){},unlinkSync:function(){},rmSync:function(){},
  readdirSync:function(){return [];},
  statSync:function(){return {isDirectory:function(){return false;},mtime:new Date(),size:1};}
};
function join(){return Array.prototype.slice.call(arguments).join("/").replace(/\\/g,"/").replace(/([^:])\/{2,}/g,"$1/");}
const lsStore = {};
const localStorage = {getItem:function(k){return lsStore[k]||null;},setItem:function(k,v){lsStore[k]=String(v);},
  removeItem:function(k){delete lsStore[k];},key:function(i){return Object.keys(lsStore)[i]||null;},
  get length(){return Object.keys(lsStore).length;}};
const patches = [];
const VIBE = {
  env:{fs:fakeFs,path:{},isCEP:true,isMac:false,cep:{evalScript:function(s,cb){cb("__lixo__");}},
    join:join,dirname:function(p){return String(p).replace(/\\/g,"/").replace(/\/[^\/]+$/,"");}},
  config:{TMP:"C:/tmp",JSX:"C:/jsx",BRAIN:"C:/brain",VENV_PY:"python",PY_MAIN:"py",PY_MAIN_ARGS:["-3.12"]},
  estado:{dados:function(){return {};},patch:function(p){patches.push(p);return p;},set:function(){},acao:function(){},
    definirProjeto:function(){},projetoAtual:function(){return "proj-A";}},
  ui:{toast:function(){}},icons:{},tools:{}
};
const window = {VIBE:VIBE,localStorage:localStorage,
  cep_node:{require:function(){return {execFileSync:function(){return "python\n";},spawn:function(){throw new Error("sem spawn");},exec:function(){},execSync:function(){return "";}};}},
  addEventListener:function(){},confirm:function(){return true;}};
window.window = window; globalThis.window = window; globalThis.localStorage = localStorage;
function elemento(tag) {
  const e = {tagName:String(tag).toUpperCase(),children:[],className:"",textContent:"",listeners:{},style:{},
    appendChild:function(f){this.children.push(f);f.parentNode=this;return f;},
    addEventListener:function(){},setAttribute:function(){},removeAttribute:function(){},
    classList:{add:function(){},remove:function(){},toggle:function(){}},querySelector:function(){return null;}};
  Object.defineProperty(e,"innerHTML",{get:function(){return this._html||"";},set:function(v){this._html=String(v);}});
  return e;
}
globalThis.document = {createElement:elemento,getElementById:function(){return null;},head:elemento("head"),body:elemento("body")};

vm.runInThisContext(fsReal.readFileSync(pontePath,"utf8"),{filename:pontePath});
vm.runInThisContext(fsReal.readFileSync(livrePath,"utf8"),{filename:livrePath});
vm.runInThisContext(fsReal.readFileSync(takesPath,"utf8"),{filename:takesPath});
VIBE.icons = {el:function(){return elemento("svg");},svg:function(){return "<svg></svg>";}};
vm.runInThisContext(fsReal.readFileSync(uiPath,"utf8"),{filename:uiPath});
const ponte = VIBE.ponte;

const pasta = "C:/work";
// manifesto de ORIGEM (fps 59.94), take C0001 @ in=1.0 -> inFrame 60
guardar("C:/eventos/origem.json", { acervo_nome:"Origem", sequencia:{fps:59.94},
  originais:{C0001:"F:/origem/C0001.MP4"},
  proxies:{C0001:"F:/origem/Proxies/C0001_Proxy.mov"},
  takes:[{src:"C0001", in:1.0, out:2.0, pilha:"ouro", tema:"pessoas",
    sujeito:"grupo de mulheres posando", local:"palco", gente:"grupo"}], lixo:[] });
// manifesto DERIVADO da seleção: só referências (sem sequencia.fps próprio)
guardar("C:/work/selecao_x.json", { acervo_nome:"SELECAO X",
  derivado_assunto:true, derivado_selecao:true, assunto_uuid:"",
  referencias:[ { manifestoOrigem:"C:/eventos/origem.json", orig:"F:/origem/C0001.MP4",
    inFrame:60, eventoIdOrigem:"c:/eventos/origem.json" } ] });
const mem = { decupagens:{}, acervos:{ "SELECAO X":"C:/work/selecao_x.json" }, eventos_marcados:["SELECAO X"] };
guardar("C:/work/vibe_projeto.json", mem);

// Correção de cor pode rodar sem o editor ter aberto a aba Takes nesta sessão.
// Nesse caso V.takes inexiste e as evidências precisam nascer do acervo ativo no disco.
const evidenciasCor = VIBE.takesDebug.evidenciasCorDoDisco("C:/work");
assert.strictEqual(evidenciasCor.length, 1, "cor deve ler o acervo ativo sem abrir a aba Takes");
assert.strictEqual(evidenciasCor[0].orig, "F:/origem/C0001.MP4");
assert.strictEqual(evidenciasCor[0].proxy, "F:/origem/Proxies/C0001_Proxy.mov");
assert.strictEqual(evidenciasCor[0].tema, "pessoas");
assert.strictEqual(evidenciasCor[0].sujeito, "grupo de mulheres posando");

const alvo = ponte.eventosSelecionados(mem, pasta);
const d = alvo.todos.filter(function (x) { return x.nome === "SELECAO X"; })[0];
assert.ok(d && d.contagem === 1, "descritor derivado deve materializar 1 take");
const lista = VIBE.takesDebug.unificar([{ evento: d.nome, manifesto: d.manifesto,
  memPath: pasta + "/vibe_projeto.json", man: d.man, dir: pasta, eventoId: d.id, seqNome: d.seqNome }], null, null);
assert.strictEqual(lista.length, 1);
// exibição = acervo DERIVADO (casa com a seção do grid)
assert.strictEqual(lista[0].eventoId, d.id, "take derivado deve exibir no evento derivado");
// identidade/origem preservadas
assert.ok(lista[0]._eventoIdOrigem, "origem preservada");
assert.strictEqual(lista[0].eventoFps, 59.94, "fps do take derivado deve ser o da ORIGEM");
// grid: a seção do derivado contém o take
const secoes = VIBE.eventosSecoes([d], lista);
assert.strictEqual(secoes[0].itens.length, 1, "mosaico vazio: take não caiu na seção do derivado");
// identidade v2 aponta pra origem (round-trip criar-acervo-do-derivado)
const ref = VIBE.takesDebug.refTakeV2(lista[0]);
assert.strictEqual(ref.eventoId, lista[0]._eventoIdOrigem);

// --- Task 5: seção catch-all "Fora de evento" ---
// take que não casa com seção NENHUMA nunca é descartado em silêncio
const orfao = { eventoId: "id-fantasma", evento: "Fantasma", origem: "movimento", src: "X" };
const secs = VIBE.eventosSecoes([d], [orfao]);
const fora = secs.filter(function (s) { return s.id === "__fora__"; })[0];
assert.ok(fora && fora.itens.length === 1, "take órfão precisa cair na seção Fora de evento");

// --- Task 7: snapshot tri-estado do filtro "usados" persiste e normaliza ---
assert.strictEqual(VIBE.takesEstadoUI.normalizar({ usados: "nao" }).usados, "nao");
assert.strictEqual(VIBE.takesEstadoUI.normalizar({ usados: "qualquer" }).usados, "todos");
assert.strictEqual(VIBE.takesEstadoUI.serializar({ filtros: {}, usadosFiltro: "sim" }).usados, "sim");
console.log("OK");
"""


def _run():
    return subprocess.run(
        ["node", "-e", HARNESS, str(PONTE_JS), str(LIVRE_JS), str(TAKES_JS), str(UI_JS)],
        cwd=RAIZ, check=False, capture_output=True, text=True,
    )


def test_acervo_derivado_visivel_no_mosaico():
    r = _run()
    assert r.returncode == 0, r.stdout + r.stderr
    assert "OK" in r.stdout
