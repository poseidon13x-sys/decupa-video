"""CPA-002/003: o runner central nao comemora retorno velho nem duplica cancelar."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
DOCK_JS = ROOT / "extension-vibe" / "js" / "v4" / "dock.js"


HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");

function classes(no) { return String(no.className || "").split(/\s+/).filter(Boolean); }
function No(tag) {
  this.tagName = String(tag || "div").toUpperCase(); this.className = "";
  this.children = []; this.parentNode = null; this.attributes = {}; this.listeners = {};
  this.style = {}; this.innerHTML = ""; this.textContent = "";
  const self = this;
  this.classList = {
    add:function (nome) { if (classes(self).indexOf(nome) < 0) { self.className += " " + nome; } },
    remove:function (nome) { self.className = classes(self).filter(x => x !== nome).join(" "); },
    contains:function (nome) { return classes(self).indexOf(nome) >= 0; },
    toggle:function (nome, on) { if (on) { this.add(nome); } else { this.remove(nome); } }
  };
}
No.prototype.appendChild = function (filho) { this.children.push(filho); filho.parentNode = this; return filho; };
No.prototype.removeChild = function (filho) {
  const i = this.children.indexOf(filho); if (i >= 0) { this.children.splice(i, 1); }
  filho.parentNode = null; return filho;
};
No.prototype.setAttribute = function (nome, valor) { this.attributes[nome] = String(valor); };
No.prototype.getAttribute = function (nome) {
  return Object.prototype.hasOwnProperty.call(this.attributes, nome) ? this.attributes[nome] : null;
};
No.prototype.removeAttribute = function (nome) { delete this.attributes[nome]; };
No.prototype.hasAttribute = function (nome) { return this.getAttribute(nome) !== null; };
No.prototype.addEventListener = function (nome, fn) { (this.listeners[nome] = this.listeners[nome] || []).push(fn); };
No.prototype.disparar = function (nome) {
  (this.listeners[nome] || []).slice().forEach(fn => fn({stopPropagation:function () {}}));
};
function combina(no, seletor) {
  if (seletor.charAt(0) === ".") { return no.classList.contains(seletor.slice(1)); }
  const m = /^\[data-acao="([^"]+)"\]$/.exec(seletor);
  if (m) { return no.getAttribute("data-acao") === m[1]; }
  return no.tagName.toLowerCase() === seletor.toLowerCase();
}
function procurar(raiz, seletor) {
  const out = [];
  function andar(no) { no.children.forEach(function (filho) { if (combina(filho, seletor)) { out.push(filho); } andar(filho); }); }
  andar(raiz); return out;
}
No.prototype.querySelectorAll = function (s) { return procurar(this, s); };
No.prototype.querySelector = function (s) { return procurar(this, s)[0] || null; };

const head = new No("head"), body = new No("body"), root = new No("div"), cab = new No("div");
root.id = "vibe-root"; cab.className = "vibe-head"; root.appendChild(cab); body.appendChild(root);
const documento = {
  head:head, body:body, createElement:tag => new No(tag),
  getElementById:function (id) {
    if (id === "vibe-root") { return root; }
    return procurar(head, "style").concat(procurar(body, "style")).filter(n => n.id === id)[0] || null;
  },
  querySelectorAll:function (s) { return procurar(body, s); }
};
const h = function (tag, cls, html) { const no = new No(tag); no.className = cls || ""; no.innerHTML = html || ""; return no; };
let projeto = "projeto-a", estado = {}, resolverTrabalho, rejeitarTrabalho;
const toasts = [], encerrados = [], patches = [], acoes = [];
let cancelamentos = 0, resolverCancelamento;
const VIBE = {
  acoes:{}, ui:{h:h, toast:function (msg, tipo, opcoes) {
    toasts.push({msg:String(msg), tipo:tipo, opcoes:opcoes});
    if (tipo === "erro") { VIBE.estado.falhar(msg, opcoes && opcoes.falha); }
  }, famClass:()=>""}, icons:{},
  estado:{dados:()=>estado, patch:function (p) { patches.push(p); estado = Object.assign(estado, p); },
    acao:x => acoes.push(x),
    falhar:function (txt, meta) { estado.falha = {id:meta && meta.id || "falha-generica", texto:String(txt), vista:false}; },
    sucessoFalha:function (id) { if (estado.falha && estado.falha.id === id) { estado.falha.vista = true; } }},
  ponte:{
    CANCELADO:"__cancelado__", lerMemoria:()=>({}), salvarMemoria:()=>{},
    projetoAtual:()=>({id:projeto}),
    cancelar:function () { cancelamentos += 1; return new Promise(resolve => { resolverCancelamento = resolve; }); }
  },
  sequenceContext:{
    pronto:()=>true,
    resolverAcao:()=>Promise.resolve({projectId:projeto, sequenceID:"seq-a"}),
    encerrarAcao:ctx => encerrados.push(ctx)
  }
};
VIBE.acoes.pesado = {id:"pesado", nome:"Trabalho pesado", padrao:{}, cancelavel:true,
  rodar:function () { return new Promise(function (resolve, reject) { resolverTrabalho = resolve; rejeitarTrabalho = reject; }); }};
VIBE.acoes.falha = {id:"falha", nome:"Trabalho com falha", padrao:{}, cancelavel:false,
  rodar:function () { return Promise.reject(new Error("falha simulada")); }};
let tentativasInstavel = 0;
VIBE.acoes.instavel = {id:"instavel", nome:"Trabalho instavel", padrao:{}, cancelavel:false,
  rodar:function () { tentativasInstavel += 1; return tentativasInstavel === 1 ?
    Promise.reject(new Error("falha recuperavel")) : Promise.resolve("recuperado"); }};
VIBE.acoes.outra = {id:"outra", nome:"Outro trabalho", padrao:{}, cancelavel:false,
  rodar:function () { return Promise.resolve("feito por outra ferramenta"); }};
const contexto = {window:{VIBE:VIBE,addEventListener:function () {}}, document:documento,
  localStorage:{getItem:()=>null,setItem:()=>{}}, console:console, Promise:Promise, JSON:JSON,
  Object:Object, Array:Array, Number:Number, String:String, Error:Error, Math:Math, Date:Date,
  isFinite:isFinite, setTimeout:setTimeout, clearTimeout:clearTimeout, requestAnimationFrame:function () {}};
contexto.window.window = contexto.window;
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});

function tile(id) { const no = new No("button"); no.setAttribute("data-acao", id || "pesado"); root.appendChild(no); return no; }
async function drenar() { for (let i = 0; i < 12; i += 1) { await Promise.resolve(); } }

(async function () {
  const primeiro = tile();
  const execucao = VIBE.dock.rodar("pesado");
  await drenar();
  assert.strictEqual(primeiro.getAttribute("disabled"), "1");
  projeto = "projeto-b";
  resolverTrabalho("resultado de A");
  await execucao;
  assert.strictEqual(patches.length, 0, "retorno de A nao pode ser salvo no estado de B");
  assert.strictEqual(acoes.length, 0, "retorno de A nao pode virar sucesso em B");
  assert.ok(toasts.some(x => /projeto.*mudou|outro projeto/i.test(x.msg)), "a recusa precisa ser explicada");
  assert.ok(!toasts.some(x => x.tipo === "erro"),
    "resultado velho de A nao pode criar falha persistente no estado de B");
  assert.strictEqual(primeiro.getAttribute("disabled"), null);

  projeto = "projeto-a";
  const trocaDuranteCancelamento = VIBE.dock.rodar("pesado");
  await drenar();
  VIBE.ultimoCancelamento = {id:"pesado", n:2};
  projeto = "projeto-b";
  rejeitarTrabalho(VIBE.ponte.CANCELADO);
  await trocaDuranteCancelamento;
  assert.strictEqual(VIBE.ultimoCancelamento, null,
    "relato parcial de A nao pode sobreviver para o proximo cancelamento em B");

  projeto = "projeto-a";
  const segundo = tile();
  const cancelavel = VIBE.dock.rodar("pesado");
  await drenar();
  const faixa = root.querySelector(".dk-flash"), cancelar = faixa.querySelector("button");
  cancelar.disparar("click"); cancelar.disparar("click");
  assert.strictEqual(cancelamentos, 1, "pedido repetido nao pode matar duas vezes");
  assert.strictEqual(segundo.getAttribute("disabled"), "1", "busy fica ate o terminal verdadeiro");
  assert.ok(faixa.parentNode, "a faixa continua visivel enquanto cancela");
  resolverCancelamento({confirmado:true, possivelmenteVivo:false});
  rejeitarTrabalho(VIBE.ponte.CANCELADO);
  await cancelavel;
  assert.strictEqual(segundo.getAttribute("disabled"), null);
  assert.strictEqual(faixa.parentNode, null);

  tile("instavel");
  await VIBE.dock.rodar("instavel");
  assert.strictEqual(estado.falha.id,"acao-instavel",
    "a falha do runner precisa ter um dono logico estavel");
  assert.strictEqual(estado.falha.vista,false);
  tile("outra");
  await VIBE.dock.rodar("outra");
  assert.strictEqual(estado.falha.vista,false,
    "sucesso de outra ferramenta nao pode apagar a falha pendente");
  await VIBE.dock.rodar("instavel");
  assert.strictEqual(estado.falha.vista,true,
    "sucesso real da mesma ferramenta precisa resolver a falha que ela criou");

  const patchOriginal = VIBE.estado.patch;
  VIBE.estado.patch = function () { throw new Error("estado indisponivel"); };
  const terceiro = tile();
  const retornoQuebrado = VIBE.dock.rodar("pesado");
  await drenar();
  resolverTrabalho("feito");
  await assert.rejects(retornoQuebrado, /estado indisponivel/);
  assert.strictEqual(terceiro.getAttribute("disabled"), null,
    "excecao ao registrar retorno nao pode deixar o botao morto");
  VIBE.estado.patch = patchOriginal;

  const toastOriginal = VIBE.ui.toast;
  VIBE.ui.toast = function () { throw new Error("toast indisponivel"); };
  const quarto = tile("falha");
  await assert.rejects(VIBE.dock.rodar("falha"), /toast indisponivel/);
  assert.strictEqual(quarto.getAttribute("disabled"), null,
    "excecao no tratamento de erro nao pode deixar o botao morto");
  VIBE.ui.toast = toastOriginal;
})().catch(function (erro) { console.error(erro.stack || erro); process.exitCode = 1; });
"""


def test_dock_recusa_resultado_de_outro_projeto_e_cancelamento_repetido():
    proc = subprocess.run(
        ["node", "-e", HARNESS, str(DOCK_JS)],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
    )
    assert proc.returncode == 0, proc.stderr
