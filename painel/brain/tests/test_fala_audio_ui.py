# -*- coding: utf-8 -*-
"""Aba Fala — contrato visual do mockup aprovado + contratos puros (Node).

Duas famílias no mesmo arquivo: o CSS/UI do mockup de 06/08 (lido do fonte, via
`_decls`/`_accept`) e os helpers puros de `fala.js`, rodados de verdade num
contexto `vm` do Node (spec 2026-08-06).
"""
import re
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
FALA = RAIZ / "extension-vibe" / "js" / "v4" / "fala.js"

# os escopos que precisam domar o .btn global (100% de largura + margin-top:8px)
ESCOPOS = (".fala-fonte-linha .btn", ".fala-acoes .btn", ".fala-escolhidos .btn")

_COMENTARIO = re.compile(r"/\*.*?\*/", re.S)
_REGRA = re.compile(r"([^{}]*)\{([^{}]*)\}")

HARNESS_MIDIA = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const contexto = {window:{VIBE:{}}, console, JSON, Object, Array, Number, String,
  Math, Date, Error, RegExp, Boolean, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
const F = contexto.window.VIBE.falaCompleta;
assert.strictEqual(F.tipoDeMidia("F:/brutos/C0001.MOV"), "video");
assert.strictEqual(F.tipoDeMidia("F:/narra/ABERTURA.wav"), "audio");
assert.strictEqual(F.tipoDeMidia("f:/x/loc.MP3"), "audio");
assert.strictEqual(F.tipoDeMidia("F:/x/sem_extensao"), "video");
// mapa `midias` do manifesto vence a extensão (verdade do pipeline) — nas duas
// direções: .bin que é áudio, e .wav que na verdade tinha vídeo dentro.
assert.strictEqual(F.tipoDeMidia("F:/x/estranho.bin", {n1:"audio"}, "n1"), "audio");
assert.strictEqual(F.tipoDeMidia("F:/x/voz.wav", {n1:"video"}, "n1"), "video");
// Paridade deliberada com o accept: tudo que o seletor oferece é reconhecido;
// .wma é a exceção documentada porque chega pela rota da timeline.
for (const ext of ["mp3","wav","m4a","aac","flac","ogg","aif","aiff","wma"]) {
  assert.strictEqual(F.tipoDeMidia("F:/x/voz."+ext),"audio",ext);
}
console.log("OK");
"""

HARNESS_UI_T7 = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
function El(tag,cls){this.tagName=tag;this.className=cls||"";this.children=[];this.listeners={};this.textContent="";}
El.prototype.appendChild=function(x){this.children.push(x);x.parentNode=this;return x;};
El.prototype.addEventListener=function(nome,fn){this.listeners[nome]=fn;};
const document={createElement:(tag)=>new El(tag,""),createTextNode:(s)=>({tagName:"#text",textContent:String(s)})};
const ui={h:(tag,cls,html)=>{const e=new El(tag,cls);if(html!=null)e.innerHTML=String(html);return e;}};
const VIBE={ui:ui,ponte:{lerMemoria:()=>({})},env:{}};
const contexto={window:{VIBE},document,console,JSON,Object,Array,Number,String,Math,Date,Error,RegExp,Boolean,isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
vm.runInContext(fs.readFileSync(process.argv[2],"utf8"),contexto,{filename:process.argv[2]});
const F=VIBE.falaCompleta,U=VIBE.falaUI;
const payload='<img src=x onerror="roubou()">';
let man={takes:[{palavras:[
  {word:"primeira",start:0,end:.2},{word:payload,start:.3,end:.5}],
  pausas:[{start:.2,end:.3,dur:.1,classe:"pausa_longa",cortada:false}]}]};
const aplicados=[];
const el=U._textoRiscavel(man,{iTake:0},m=>aplicados.push(m));
assert.deepStrictEqual(el.children.filter(x=>x.tagName==="button").map(x=>x.className),
  ["fala-palavra","fala-pausa","fala-palavra"]);
const botoes=el.children.filter(x=>x.tagName==="button");
assert.strictEqual(botoes[2].textContent,payload,"payload é texto, não innerHTML");
assert.strictEqual(botoes[2].innerHTML,undefined);
botoes[0].listeners.click();
botoes[1].listeners.click();
botoes[2].listeners.click();
assert.strictEqual(aplicados[0].takes[0].palavras[0].fora,true,"primeiro handler captura índice 0");
assert.strictEqual(aplicados[1].takes[0].pausas[0].cortada,true,"handler da pausa captura seu índice");
assert.strictEqual(aplicados[2].takes[0].palavras[1].fora,true,"último handler captura índice 1");

const cab=U._cabecalhoGrupo({arquivo:payload,midia:"audio",blocos:[{},{}]});
assert.deepStrictEqual(cab.children.map(x=>x.className),
  ["fala-fonte-tipo audio","fala-grupo-arquivo","fala-grupo-conta"],"selo → filename → contagem");
assert.deepStrictEqual(cab.children.map(x=>x.textContent),["ÁUDIO",payload,"2 blocos"]);
assert.ok(cab.children.every(x=>x.innerHTML===undefined),"dados do manifesto nunca passam por ui.h(html)");
console.log("OK");
"""

HARNESS_ATOMICO = r"""
const assert=require("assert"),fsReal=require("fs"),vm=require("vm");
let eventos=[],arquivos={"C:/fala.json":true},falha="";
const fs={
 writeFileSync:(p,c,e)=>{eventos.push(["write",p,e]);arquivos[p]=true;if(falha==="write")throw Error("write");},
 existsSync:p=>!!arquivos[p],
 copyFileSync:(a,b)=>{eventos.push(["copy",a,b]);if(falha==="bak")throw Error("bak");arquivos[b]=true;},
 renameSync:(a,b)=>{eventos.push(["rename",a,b]);if(falha==="rename")throw Error("rename");delete arquivos[a];arquivos[b]=true;},
 unlinkSync:p=>{eventos.push(["unlink",p]);delete arquivos[p];}
};
const VIBE={ui:{h:()=>({})},falaCompleta:{},ponte:{lerMemoria:()=>({decupagens:{fala:"C:/fala.json"}})},env:{fs}};
const contexto={window:{VIBE},console,JSON,Object,Array,Number,String,Math,Date,Error,RegExp,Boolean,isFinite};
vm.createContext(contexto);vm.runInContext(fsReal.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
const salvar=VIBE.falaUI._salvarManifesto;
assert.strictEqual(salvar({takes:[]}),true);
assert.deepStrictEqual(eventos.map(x=>x[0]),["write","copy","rename"],"tmp → backup → replace");
assert.deepStrictEqual(eventos[0].slice(1),["C:/fala.json.tmp","utf8"]);
assert.deepStrictEqual(eventos[1].slice(1),["C:/fala.json","C:/fala.json.bak"]);
assert.deepStrictEqual(eventos[2].slice(1),["C:/fala.json.tmp","C:/fala.json"]);

eventos=[];arquivos={"C:/fala.json":true};falha="bak";
assert.strictEqual(salvar({takes:[]}),true,"falha no backup não bloqueia replace");
assert.deepStrictEqual(eventos.map(x=>x[0]),["write","copy","rename"]);

for (const onde of ["write","rename"]) {
  eventos=[];arquivos={"C:/fala.json":true};falha=onde;
  assert.strictEqual(salvar({takes:[]}),false,onde);
  assert.strictEqual(arquivos["C:/fala.json.tmp"],undefined,"limpa tmp após "+onde);
  assert.ok(eventos.some(x=>x[0]==="unlink"),"cleanup best-effort após "+onde);
}
console.log("OK");
"""

HARNESS_APLICAR_MUDANCA = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
function El(tag,cls){
  this.tagName=tag;this.className=cls||"";this.children=[];this.listeners={};
  this._texto="";this.style={};this.disabled=false;this.value="";this.isConnected=true;
  const self=this;
  this.classList={
    add:n=>{if (!(" "+self.className+" ").includes(" "+n+" ")) self.className+=(self.className?" ":"")+n;},
    toggle:(n,liga)=>{let xs=self.className.split(/\s+/).filter(Boolean).filter(x=>x!==n);if(liga)xs.push(n);self.className=xs.join(" ");}
  };
}
Object.defineProperty(El.prototype,"textContent",{
  get:function(){return this._texto+this.children.map(x=>x.textContent||"").join("");},
  set:function(v){this._texto=String(v==null?"":v);this.children=[];}
});
Object.defineProperty(El.prototype,"innerHTML",{
  get:function(){return this._texto;},set:function(v){this._texto=String(v||"");this.children=[];}
});
El.prototype.appendChild=function(x){this.children.push(x);x.parentNode=this;return x;};
El.prototype.removeChild=function(x){this.children=this.children.filter(y=>y!==x);x.parentNode=null;};
El.prototype.addEventListener=function(n,fn){this.listeners[n]=fn;};
El.prototype.click=function(){if(!this.disabled&&this.listeners.click)this.listeners.click();};
El.prototype.querySelector=function(sel){return todos(this).find(x=>x.tagName===sel)||null;};
function todos(raiz){let out=[];(raiz.children||[]).forEach(x=>{out.push(x);out=out.concat(todos(x));});return out;}
function classe(raiz,n){return todos(raiz).filter(x=>(" "+x.className+" ").includes(" "+n+" "));}
function botao(raiz,rotulo){return todos(raiz).find(x=>x.tagName==="button"&&x.textContent===rotulo);}
const document={
  body:new El("body",""),
  createElement:tag=>new El(tag,""),
  createTextNode:s=>{let e=new El("#text","");e.textContent=String(s);return e;}
};
const original={originais:{A:"F:/fala.wav"},midias:{A:"audio"},takes:[
  {src:"A",in:0,out:2,texto:"alvo resta",pilha:"ouro",palavras:[
    {word:"alvo",start:0,end:.4},{word:"resta",start:.6,end:1}]},
  {src:"A",in:3,out:5,texto:"outro bloco",pilha:"lixo",palavras:[
    {word:"outro",start:3,end:3.4}]}
]};
let arquivos={"C:/fala.json":JSON.stringify(original)},falhaWrite=false,toasts=[];
const fakeFs={
  existsSync:p=>Object.prototype.hasOwnProperty.call(arquivos,p),
  readFileSync:p=>arquivos[p],
  writeFileSync:(p,c)=>{arquivos[p]=String(c);if(falhaWrite)throw Error("disco cheio");},
  copyFileSync:(a,b)=>{arquivos[b]=arquivos[a];},
  renameSync:(a,b)=>{arquivos[b]=arquivos[a];delete arquivos[a];},
  unlinkSync:p=>{delete arquivos[p];}
};
const ui={
  h:(tag,cls,html)=>{let e=new El(tag,cls);if(html!=null)e.innerHTML=String(html);return e;},
  botao:(rotulo,opts)=>{opts=opts||{};let b=new El("button","btn "+(opts.classe||""));
    let s=new El("span","");s.textContent=rotulo;b.appendChild(s);if(opts.onClick)b.addEventListener("click",opts.onClick);return b;},
  toast:(m,t)=>toasts.push([m,t]),modal:()=>{}
};
const VIBE={ui,env:{fs:fakeFs,join:(...xs)=>xs.join("/")},
  ponte:{lerMemoria:()=>({decupagens:{fala:"C:/fala.json"}}),pastaTrabalho:()=>"C:/work",salvarMemoria:()=>{}},
  sequenceContext:{capturar:()=>Promise.reject(Error("não usado"))}};
const contexto={window:{VIBE},document,Audio:function(){},Promise,console,JSON,Object,Array,
  Number,String,Math,Date,Error,RegExp,Boolean,isFinite,encodeURI,setTimeout};
vm.createContext(contexto);
/* fala.js, fala-vazio.js e fala-ui.js — a tela vazia da Fala virou módulo
   próprio e a UI lê a decisão dele em toda pintura. */
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
vm.runInContext(fs.readFileSync(process.argv[2],"utf8"),contexto,{filename:process.argv[2]});
vm.runInContext(fs.readFileSync(process.argv[3],"utf8"),contexto,{filename:process.argv[3]});

const host=new El("main","");VIBE.falaUI.render(host);
const busca=classe(host,"fala-busca")[0];busca.value="alvo";busca.listeners.input();
const filtrosAtivos=[botao(host,"Pessoa: todas"),botao(host,"Duração: qualquer"),
  botao(host,"Sugestão IA: desligada")];
filtrosAtivos.forEach(x=>x.click());
botao(host,"Escolher").click();
assert.ok(classe(host,"fala-escolhidos-conta")[0].textContent.startsWith("1 bloco"));

let palavras=classe(host,"fala-palavra"),alvo=palavras.find(x=>x.textContent==="alvo");
alvo.click();
let salvo=JSON.parse(arquivos["C:/fala.json"]);
assert.strictEqual(salvo.takes[0].palavras[0].fora,true,"o manifesto persistido usa o valor novo");
alvo=classe(host,"fala-palavra").find(x=>x.textContent==="alvo");
assert.ok((" "+alvo.className+" ").includes(" fora "),"a UI repintada usa o manifesto novo");
assert.strictEqual(busca.value,"alvo","a busca sobrevive sem render(host)");
filtrosAtivos.forEach(b=>assert.ok((" "+b.className+" ").includes(" on "),
  b.textContent+" continua ligado"));
assert.ok(classe(host,"fala-escolhidos-conta")[0].textContent.startsWith("1 bloco"),
  "escolha ainda válida sobrevive");

let resta=classe(host,"fala-palavra").find(x=>x.textContent==="resta");resta.click();
assert.ok(classe(host,"fala-escolhidos-conta")[0].textContent.startsWith("0 blocos"),
  "escolha com zero runs é removida");
assert.strictEqual(botao(host,"Escolher").disabled,true,"zero runs não volta a ser selecionável");

const originalFalha=JSON.parse(JSON.stringify(original));
originalFalha.takes[0].texto="alvo";originalFalha.takes[0].palavras=[originalFalha.takes[0].palavras[0]];
arquivos={"C:/fala.json":JSON.stringify(originalFalha)};falhaWrite=true;toasts=[];
const hostFalha=new El("main","");VIBE.falaUI.render(hostFalha);
const cardAntes=classe(hostFalha,"fala-bloco")[0];
classe(hostFalha,"fala-palavra").find(x=>x.textContent==="alvo").click();
assert.strictEqual(classe(hostFalha,"fala-bloco")[0],cardAntes,"falha ao salvar não repinta o DOM");
assert.ok(!classe(hostFalha,"fala-palavra").find(x=>x.textContent==="alvo").className.includes("fora"));
assert.strictEqual(JSON.parse(arquivos["C:/fala.json"]).takes[0].palavras[0].fora,undefined,
  "falha ao salvar não altera o manifesto vigente");
assert.strictEqual(toasts.length,1);assert.strictEqual(toasts[0][1],"erro");
botao(hostFalha,"Escolher").click();
assert.ok(classe(hostFalha,"fala-escolhidos-conta")[0].textContent.startsWith("1 bloco"),
  "falha ao salvar também preserva o estado interno selecionável");
console.log("OK");
"""


def _css():
    return (RAIZ / "extension-vibe" / "css" / "v4.css").read_text(encoding="utf-8")


def _ui():
    return (RAIZ / "extension-vibe" / "js" / "v4" / "fala-ui.js").read_text(encoding="utf-8")


def _decls(css, seletor):
    """Declarações das regras cuja LISTA de seletores contém `seletor` exato.

    Lê só o que está entre as chaves daquela regra — uma declaração apagada não
    pode ser salva pelo texto da regra seguinte (era o furo das janelas de
    largura fixa). Junta base + especializações, que é como o bloco é escrito.
    """
    achadas = [corpo for alvo, corpo in _REGRA.findall(_COMENTARIO.sub("", css))
               if seletor in [s.strip() for s in alvo.split(",")]]
    return ";".join(achadas)


def _accept(ui):
    """O valor de `inp.accept`, com a concatenação de strings já resolvida.

    Mesmo espírito do `_decls`: lê só o que está DENTRO da declaração. Procurar
    ".wav" no arquivo inteiro não morderia — ele também aparece no caminho do
    preview de áudio, e o teste passaria com o accept vazio de áudio.
    """
    trecho = re.search(r"\.accept\s*=\s*(.+?);", ui, re.S)
    assert trecho, "o seletor de arquivos precisa declarar accept"
    return "".join(re.findall(r'"([^"]*)"', trecho.group(1)))


def test_botoes_da_fala_nao_engolem_a_linha():
    # o .btn global é 100% de largura: sem override ele esmaga o nome do arquivo
    # (bug do print de 06/08) e estica os botões de cada linha da aba.
    css = _css()
    for seletor in ESCOPOS:
        decls = _decls(css, seletor)
        assert decls, seletor
        assert "width:auto" in decls, seletor
        assert "flex:none" in decls, seletor


def test_rodape_reserva_espaco_na_lista():
    # a lista reserva a altura do rodapé sticky — nada fica escondido atrás dele.
    # O valor em px é decisão de layout (mockup), não contrato de teste.
    decls = _decls(_css(), ".fala-resultados")
    assert decls
    assert "padding-bottom" in decls


def test_filtros_sao_chips():
    # pílula apagada em repouso, teal quando ligada. As cores de repouso só valem
    # se a regra ganhar de .btn.sec (mesma especificidade, mas mais abaixo no
    # arquivo) — por isso o seletor precisa de 3 classes, não 2.
    css, ui = _css(), _ui()

    repouso = _decls(css, ".fala-filtros .btn.fala-chip")
    assert repouso, "chip em repouso precisa vencer .btn.sec"
    assert "border-radius:20px" in repouso         # pílula, não retângulo
    assert "color:var(--mut2)" in repouso          # apagado até ser ligado
    assert "flex:none" in repouso                  # não estica na linha de filtros

    ligado = _decls(css, ".fala-filtros .btn.fala-chip.on")
    assert ligado, "chip ligado precisa vencer o chip em repouso"
    assert "--cor-tea" in ligado

    assert ui.count('"sec fala-chip"') >= 3        # os três filtros são chips
    # ...e os três ACENDEM: filtro ativo tem que parecer ligado (UI stateful)
    assert ui.count('classList.toggle("on"') >= 3
    for alvo in ("pessoa.classList.toggle", "duracao.classList.toggle",
                 "ia.classList.toggle"):
        assert alvo in ui, alvo


def test_botoes_da_fala_nao_herdam_a_margem_do_btn_global():
    # o .btn global também traz margin-top:8px — nos flex rows (align-items:center)
    # isso desalinha o botão em relação ao nome/chip e engorda a linha.
    css = _css()
    for seletor in ESCOPOS + (".fala-filtros .btn.fala-chip",):
        decls = _decls(css, seletor)
        assert decls, seletor
        assert "margin:0" in decls, seletor


def test_cta_do_rodape_nao_esmaga_o_contador():
    # o rodapé é sticky (por isso a lista reserva espaço) e o CTA de inserir
    # ("inserir agora ⚠ abre espaço", rebatizado na fatia F4.6) é .btn.cta
    # (width:100%) — sem override ele espreme o contador de blocos.
    css = _css()
    assert "position:sticky" in _decls(css, ".fala-escolhidos")
    assert "width:auto" in _decls(css, ".fala-escolhidos .btn")


def test_remover_e_um_x_compacto():
    # mockup: a linha da fonte é NOME + ✕ pequeno. O rótulo leigo sobrevive no
    # title — botão de ícone mudo não passa no contrato de UI do painel.
    ui = _ui()
    assert "fala-fonte-x" in ui and "fala-fonte-x" in _css()
    assert '"✕"' in ui
    assert '"Remover"' in ui


def test_tipo_de_midia_por_extensao_e_manifesto():
    # narração/voz gravada chega como .wav/.mp3: a fonte precisa saber o que é
    # antes de qualquer sondagem de vídeo. O mapa do manifesto manda; sem ele,
    # a extensão decide (e sem extensão a aposta segura é vídeo).
    r = subprocess.run(["node", "-e", HARNESS_MIDIA, str(FALA)], cwd=RAIZ,
                       capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout


def test_seletor_aceita_audio():
    # o seletor de arquivos filtrava só vídeo — arquivo de narração nem aparecia
    # na janela do sistema. Extensões soltas porque accept="audio/*" sozinho não
    # cobre tudo que o CEP entrega. O vídeo entra na mesma lista de exigências:
    # abrir pra áudio não pode ter custado a metade que já funcionava.
    # Token exato, não substring: `.aif` não pode ser dado por satisfeito pelo
    # `.aiff` do vizinho (era o mutante que passava).
    tokens = [t.strip() for t in _accept(_ui()).split(",")]
    for exigido in ("video/*", ".mov", "audio/*", ".mp3", ".wav", ".m4a",
                    ".aac", ".flac", ".ogg", ".aif"):
        assert exigido in tokens, exigido


def test_t7_dom_captura_indices_texto_seguro_e_ordem_dos_selos():
    r = subprocess.run(
        ["node", "-e", HARNESS_UI_T7, str(FALA),
         str(RAIZ / "extension-vibe" / "js" / "v4" / "fala-ui.js")],
        cwd=RAIZ, capture_output=True, text=True, timeout=60,
    )
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout


def test_t7_persistencia_atomica_e_falhas():
    r = subprocess.run(
        ["node", "-e", HARNESS_ATOMICO,
         str(RAIZ / "extension-vibe" / "js" / "v4" / "fala-ui.js")],
        cwd=RAIZ, capture_output=True, text=True, timeout=60,
    )
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout


def test_t7_aplicar_mudanca_atualiza_visual_preserva_estado_e_aborta_na_falha():
    r = subprocess.run(
        ["node", "-e", HARNESS_APLICAR_MUDANCA, str(FALA),
         str(RAIZ / "extension-vibe" / "js" / "v4" / "fala-vazio.js"),
         str(RAIZ / "extension-vibe" / "js" / "v4" / "fala-ui.js")],
        cwd=RAIZ, capture_output=True, text=True, timeout=60,
    )
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout


def test_t7_ui_tem_controles_estado_local_e_css_tematico():
    ui, css = _ui(), _css()
    for marca in ("fala-palavra", "fala-pausa", "tirar respiros", "tirar vícios",
                  "salvarManifesto", "F.reconciliarEstado"):
        assert marca in ui, marca
    aplicar = ui[ui.index("function aplicarMudanca"):
                 ui.index("function cardBloco")]
    assert "render(host)" not in aplicar
    assert "pintarResultados()" in aplicar and "pintarEscolhidos()" in aplicar
    assert "estado.filtro.busca" in ui and "busca.value" in ui
    ler = ui[ui.index("function lerManifesto"):ui.index("function salvarManifesto")]
    render = ui[ui.index("function render(host)"):ui.index("VIBE.falaUI =")]
    assert "F.enriquecerComVad" in ler
    assert render.index("lerManifesto()") < render.index("F.criarEstado")

    fontes = ui[ui.index("function pintarFontes"):ui.index("var status =")]
    assert fontes.index('"fala-fonte-tipo " + tipo') < fontes.index('"fala-fonte-nome"')
    assert 'tipo === "audio" ? "ÁUDIO" : "VÍDEO"' in fontes

    for seletor in (".fala-palavra", ".fala-palavra.fora", ".fala-pausa",
                    ".fala-pausa.cortada"):
        assert _decls(css, seletor), seletor
    for seletor, token in ((".fala-fonte-tipo.video", "--cor-vio2"),
                           (".fala-fonte-tipo.audio", "--cor-tea2")):
        decls = _decls(css, seletor)
        assert token in decls, (seletor, decls)
    video = _decls(css, ".fala-fonte-tipo.video")
    assert "--rgb-vio" in video
    assert "#b3a7ff" not in video and "108,92,231" not in video


def test_t7_dados_do_manifesto_nao_sao_passados_ao_helper_innerhtml():
    ui = _ui()
    proibidos = (
        'h("span", "fala-fonte-nome", F.basename(p))',
        'h("h3", "fala-grupo-titulo", grupo.arquivo',
        'h("button", "fala-palavra"',
    )
    for trecho in proibidos:
        assert trecho not in ui, trecho
    assert "elementoTexto" in ui
