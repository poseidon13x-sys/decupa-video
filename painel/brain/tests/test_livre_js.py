"""Testes da logica pura compartilhada pelas ferramentas LIVRE no JS real."""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
LIVRE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "livre.js"
DOCK_JS = RAIZ / "extension-vibe" / "js" / "v4" / "dock.js"
FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
NAV_JS = RAIZ / "extension-vibe" / "js" / "v4" / "nav.js"
ICONS_JS = RAIZ / "extension-vibe" / "js" / "v4" / "icons.js"
LIVRE_JSX = RAIZ / "jsx" / "livre.jsx"


def test_alvo_da_timeline_prioriza_selecao_e_cai_no_playhead():
    harness = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const contexto = {
  window: {VIBE: {}}, Promise, JSON, Object, Array, Number, String, Error, Math, isFinite
};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
const resolver = contexto.window.VIBE.resolverAlvoTimeline;
const resolverPlural = contexto.window.VIBE.resolverAlvosTimeline;

const selecionado = {track:0, path:"F:/selecionado.mov", start:20, end:22, selecionado:true};
const selecionado2 = {track:2, path:"F:/selecionado2.mov", start:30, end:33, selecionado:true};
const sobPlayhead = {track:3, path:"F:/playhead.mov", start:5, end:8};
let plural = resolverPlural({seq:{playhead_s:6}, video:[selecionado, sobPlayhead, selecionado2]});
assert.strictEqual(plural.selecionados, true);
assert.strictEqual(plural.alvos.length, 2);
assert.strictEqual(plural.alvos[0].path, selecionado.path);
assert.strictEqual(plural.alvos[1].path, selecionado2.path);
assert.strictEqual(plural.gesto, "nos cortes selecionados");

let r = resolver({seq:{playhead_s:6}, video:[selecionado, sobPlayhead, selecionado2]});
assert.strictEqual(r.alvo.path, selecionado.path);
assert.strictEqual(r.gesto, "no corte selecionado");

const baixo = {track:1, path:"F:/baixo.mov", start:5, end:8};
const alto = {track:4, path:"F:/alto.mov", start:5, end:8};
r = resolver({seq:{playhead_s:6}, video:[baixo, alto]});
assert.strictEqual(r.alvo.path, alto.path);
assert.strictEqual(r.gesto, "no corte sob o playhead");

r = resolver({seq:{playhead_s:30}, video:[baixo]});
assert.strictEqual(r.alvo, null);
assert.strictEqual(r.gesto, "no corte sob o playhead");

let chamouFallback = false;
plural = resolverPlural({seq:{playhead_s:6}, video:[baixo, alto]}, function (vids) {
  chamouFallback = true;
  return vids[0];
});
assert.strictEqual(chamouFallback, true);
assert.strictEqual(plural.selecionados, false);
assert.strictEqual(plural.alvos.length, 1);
assert.strictEqual(plural.alvos[0].path, baixo.path);
"""
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JS)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
    )


def test_correcao_de_cor_e_acao_nativa_da_livre_com_tres_presets_editaveis():
    nav = NAV_JS.read_text(encoding="utf-8")
    livre = LIVRE_JS.read_text(encoding="utf-8")
    assert 'id: "correcao"' in nav
    assert 'nome: "CORREÇÃO DE COR"' in nav
    assert 'VIBE.acoes.correcao = {' in livre
    assert 'tipo: "chips", label: "Calibragem"' in livre
    for valor in ("conservador", "tonal", "adaptativo"):
        assert 'v: "' + valor + '"' in livre
    assert 'saturacao_pan_gopro' in livre and 'saturacao_sony' in livre
    assert 'intensidade' in livre
    assert 'livreCorColetarSelecionados' in livre
    assert 'cor_abc/livre_cli.py' in livre
    assert 'livreCorAplicarSelecionados' in livre


def test_correcao_de_cor_entra_na_fila_padrao_com_progresso_eta_e_cancelamento():
    livre = LIVRE_JS.read_text(encoding="utf-8")
    fila = (RAIZ / "extension-vibe" / "js" / "v4" / "fila.js").read_text(encoding="utf-8")
    fila_ui = (RAIZ / "extension-vibe" / "js" / "v4" / "fila-ui.js").read_text(encoding="utf-8")
    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    dock = DOCK_JS.read_text(encoding="utf-8")

    assert "correcao: true" in fila
    assert 'usaFila: true' in livre
    assert 'tipo: "correcao"' in livre
    assert "fila.registrarComInicio" in livre
    assert "VIBE.filaUI.abrir()" in livre
    assert "etaSeg" in fila and "decorridoSeg" in fila
    assert "tempoRestante" in fila_ui and "tempoDecorrido" in fila_ui
    assert "VIBE.filaAcoes.cancelar" in fluxo
    assert "def.cancelavel && !def.usaFila ? mostrarRodando(def) : null" in dock
    etapa_final = livre.index(".then(function (execucao)")
    limpar_cancelamento = livre.index(
        "if (usaFilaPropria) { VIBE.filaAcoes = null; }", etapa_final)
    aplicar_host = livre.index('evalJsx("livreCorAplicarSelecionados"', etapa_final)
    assert limpar_cancelamento < aplicar_host
    assert "termina atomicamente" not in livre
    assert "errosAplicacao" in livre
    assert "Ctrl+Z desfaz os ajustes aplicados" in livre


def test_correcao_reaproveita_proxy_e_sprite_apenas_quando_o_corte_confere():
    livre = LIVRE_JS.read_text(encoding="utf-8")
    takes = (RAIZ / "extension-vibe" / "js" / "v4" / "takes.js").read_text(encoding="utf-8")
    assert "VIBE.takesEvidenciasCor" in takes
    assert "function enriquecerCorComTakes(" in livre
    assert "Math.abs(Number(t.in) - Number(clip.inSeconds)) <= tolerancia" in livre
    assert "clip.analiseMedia = t.proxy" in livre
    assert "clip.sprite = t.sprite" in livre


def test_correcao_transporta_tags_do_take_com_maior_sobreposicao_e_campos_seguros():
    livre = LIVRE_JS.read_text(encoding="utf-8")
    takes = (RAIZ / "extension-vibe" / "js" / "v4" / "takes.js").read_text(encoding="utf-8")
    for campo in ("local", "sujeito", "cena", "framing", "balde", "tema", "gente", "foco", "camera"):
        assert campo in takes
    assert "function _corSobreposicao(" in livre
    assert "melhorSobreposicao" in livre
    assert "clip.contextoCor" in livre
    assert 'fonte: "takes"' in livre


def test_jsx_de_cor_coleta_e_aplica_somente_clipes_selecionados_com_nove_controles():
    jsx = LIVRE_JSX.read_text(encoding="utf-8")
    assert 'function livreCorColetarSelecionados' in jsx
    assert 'function livreCorAplicarSelecionados' in jsx
    assert 'cl.isSelected()' in jsx
    assert 'selecao_mudou_durante_analise' in jsx
    for campo in ("startTicks", "inTicks", "outTicks"):
        assert campo in jsx
    assert 'String(cl.start.ticks) !== String(r.startTicks)' in jsx
    assert 'String(cl.inPoint.ticks) !== String(r.inTicks)' in jsx
    assert 'String(cl.outPoint.ticks) !== String(r.outTicks)' in jsx
    assert 'AE.ADBE Lumetri' in jsx
    for idx in (14, 15, 16, 19, 20, 21, 22, 23, 24):
        assert '_corSetProp(l,' + str(idx) + ',' in jsx


def test_correcao_de_cor_nao_conta_falha_de_parametro_e_reverte_o_clipe_incompleto():
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
function prop(valor, falharEm) {
  return {valor:valor, getValue:function(){return this.valor;},
    setValue:function(v){if(v === falharEm){throw new Error("set_falhou");} this.valor=v;}};
}
function lumetri(falhar) {
  const properties=[];
  [14,15,16,19,20,21,22,23,24].forEach(i=>properties[i]=prop(i, falhar && i===20 ? 50 : null));
  return {properties};
}
function clip(nome, lum) {
  return {name:nome, lum:lum, projectItem:{getMediaPath:()=>"C:/"+nome+".mp4"},
    start:{ticks:"10"}, inPoint:{ticks:"20"}, outPoint:{ticks:"30"}, isSelected:()=>true};
}
const l1=lumetri(false), l2=lumetri(true), c1=clip("a",l1), c2=clip("b",l2);
const clips=[c1,c2]; clips.numItems=2;
const tracks=[{clips}]; tracks.numTracks=1;
const seq={sequenceID:"seq",videoTracks:tracks};
const contexto={console, JSON, Math, Number, String, Error, RegExp, Object,
  isFinite, parseFloat, isNaN, app:{project:{activeSequence:seq}}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto);
const valores={temperatura:1,tonalidade:2,saturacao:3,exposicao:4,
  contraste:50,realces:6,sombras:7,brancos:8,pretos:9};
contexto._corLerArquivo=()=>({sequenciaID:"seq",clips:[
  {id:"v0c0",media:"C:/a.mp4",startTicks:"10",inTicks:"20",outTicks:"30",valores},
  {id:"v0c1",media:"C:/b.mp4",startTicks:"10",inTicks:"20",outTicks:"30",valores}
]});
contexto._corGarantirLumetri=(seq,track,cl)=>cl.lum;
const raw=contexto.livreCorAplicarSelecionados("resultado.json");
assert.ok(raw.startsWith("OK "),raw);
const feito=JSON.parse(raw.slice(3));
assert.strictEqual(feito.aplicados,1);
assert.strictEqual(feito.parcial,true);
assert.strictEqual(feito.erros.length,1);
assert.strictEqual(l1.properties[20].valor,50);
assert.strictEqual(l2.properties[14].valor,14);
assert.strictEqual(l2.properties[20].valor,20);
'''
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JSX)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
    )


def test_correcao_de_cor_repete_a_escrita_ate_o_premiere_confirmar_o_valor():
    harness = r'''
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let escritas = 0;
const propriedade = {
  valor: 0,
  getValue:function(){return this.valor;},
  setValue:function(v){escritas++; if(escritas >= 4){this.valor=v;}}
};
const contexto={console, JSON, Math, Number, String, Error, RegExp, Object,
  isFinite, parseFloat, isNaN, app:{}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto);
assert.strictEqual(contexto._corSetProp({properties:[propriedade]},0,42),true);
assert.strictEqual(propriedade.valor,42);
assert.strictEqual(escritas,4);

const surda={valor:0,getValue:function(){return this.valor;},setValue:function(){}};
assert.strictEqual(contexto._corSetProp({properties:[surda]},0,42),false);
assert.strictEqual(surda.valor,0);
'''
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JSX)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
    )


def test_decupar_selecao_preserva_e_atualiza_proxy_no_mesmo_escopo():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {ui:{}, icons:{}, estado:{}, ponte:{CANCELADO:{}}, env:{}};
const contexto = {window:{VIBE}, document:{}, console, Promise, JSON, Object, Array,
  Number, String, Error, Math, isFinite, setTimeout:()=>0, clearTimeout:()=>{}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
let m = VIBE.manifestDecupSel({fps:24, clips:[
  {orig:"F:/b/A.MP4", proxy:"F:/b/Proxies/A_Proxy.mov"},
  {orig:"F:/b/A.MP4", proxy:"F:/b/Proxies/A_Proxy.mov"},
  {orig:"F:/b/B.MP4", proxy:""}
]}, {w:3840,h:2160});
assert.strictEqual(m.clipes.length, 2);
assert.strictEqual(m.clipes[0].proxy, "F:/b/Proxies/A_Proxy.mov");
assert.strictEqual(m.clipes[1].proxy, null);
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), contexto);
m = VIBE.gateProxies.reconciliarEscopo(m, {clipes:[
  {original:"F:/b/B.MP4", proxy:"F:/b/Proxies/B_Proxy.mov"},
  {original:"F:/b/C.MP4", proxy:"F:/b/Proxies/C_Proxy.mov"}
]});
assert.strictEqual(m.clipes.map(c => c.nome).join(","), "A,B");
assert.strictEqual(m.clipes[1].proxy, "F:/b/Proxies/B_Proxy.mov");
const protegida = VIBE.gateProxies.separarComProxy({sequencia:{fps:24}, clipes:[
  {nome:"A", original:"F:/b/A.MP4", proxy:"F:/b/Proxies/A_Proxy.mov"},
  {nome:"B", original:"F:/b/B.MP4", proxy:null}
]});
assert.strictEqual(protegida.manifest.clipes.length, 1);
assert.strictEqual(protegida.manifest.clipes[0].original, "F:/b/A.MP4");
assert.strictEqual(protegida.semProxy.join(","), "B");
"""
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JS), str(FLUXO_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )


def test_speed_ramp_registra_presets_lineares_e_limita_ajustes():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {ui:{}, icons:{}, estado:{}, ponte:{CANCELADO:{}}, env:{isCEP:false}};
const contexto = {window:{VIBE}, document:{}, console, Promise, JSON, Object, Array,
  Number, String, Error, Math, Date, isFinite, setTimeout:()=>0, clearTimeout:()=>{}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
assert.deepStrictEqual(JSON.parse(JSON.stringify(VIBE.rampPresets.assinatura)),
  {pico_pct:1200, plato_f:3, rampa_f:7});
assert.ok(VIBE.acoes.speedramp);
assert.strictEqual(VIBE.acoes.speedramp.padrao.ponta, "entrada");
assert.deepStrictEqual(JSON.parse(JSON.stringify(VIBE.acoes.speedramp.atalhos.map(a => [a.rotulo, a.patch.ponta]))),
  [["IN", "entrada"], ["OUT", "saida"]]);
assert.deepStrictEqual(JSON.parse(JSON.stringify(VIBE.acoes.speedramp.badge.ciclo)),
  ["suave", "assinatura", "agressivo"]);
assert.deepStrictEqual(JSON.parse(JSON.stringify(VIBE.acoes.speedramp.badge.patches.agressivo)),
  {pico_pct:2000, plato_f:4, rampa_f:5});
let aj = VIBE.rampAjustes({preset:"suave", pico_pct:9000, plato_f:0, rampa_f:99, ponta:"saida"});
assert.strictEqual(aj.pico_pct, 5000);
assert.strictEqual(aj.plato_f, 1);
assert.strictEqual(aj.rampa_f, 60);
assert.strictEqual(aj.ponta, "saida");
"""
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )


def test_decupar_selecao_zero_aplicados_e_erro_e_parcial_nao_vira_sucesso_limpo():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {ui:{}, icons:{}, estado:{}, ponte:{CANCELADO:{}}, env:{isCEP:false}};
const contexto = {window:{VIBE}, document:{}, console, Promise, JSON, Object, Array,
  Number, String, Error, Math, Date, isFinite, setTimeout:()=>0, clearTimeout:()=>{}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
assert.throws(() => VIBE.concluirDecupSel({aplicados:0,pulados:2,
  avisos:["razor@in falhou"],alterouTimeline:true}), /0 takes|nenhum take|razor@in/i);
const parcial = VIBE.concluirDecupSel({aplicados:1,pulados:2,
  avisos:["razor@out falhou"],alterouTimeline:true});
assert.strictEqual(parcial.parcial, true);
assert.strictEqual(parcial.alterouTimeline, true);
assert.ok(parcial.mensagem.includes("1 take aplicado"), parcial.mensagem);
assert.ok(parcial.mensagem.includes("2 pulados"), parcial.mensagem);
assert.ok(parcial.mensagem.includes("Ctrl+Z"), parcial.mensagem);
"""
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )


def test_decupar_selecao_assunto_tem_gate_visual_igual_ao_python():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {ui:{}, icons:{}, estado:{}, ponte:{CANCELADO:{}}, env:{isCEP:false}};
const contexto = {window:{VIBE}, document:{}, console, Promise, JSON, Object, Array,
  Number, String, Error, Math, Date, isFinite, setTimeout:()=>0, clearTimeout:()=>{}};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
let r = VIBE.gateAssuntoDecupSel({takes:[{src:"A"}],lixo:[]});
assert.strictEqual(r.ok, false); assert.strictEqual(r.mensagem, "Faça o Movimento primeiro.");
r = VIBE.gateAssuntoDecupSel({movimento:{estado:"concluido"},takes:[],lixo:[]});
assert.strictEqual(r.ok, false); assert.ok(r.mensagem.indexOf("não achou take") >= 0);
r = VIBE.gateAssuntoDecupSel({movimento:{estado:"concluido"},takes:[],lixo:[{src:"A"}]});
assert.strictEqual(r.ok, true); assert.strictEqual(r.total, 1);
assert.strictEqual(JSON.stringify(VIBE.argsFalaAcervoDecupSel("entrada.json","C:/p","C:/p/A.json")),
 JSON.stringify(["entrada.json","C:/p","--ordem","cronologica","--acervo-manifest","C:/p/A.json"]));
const pedido=VIBE.pedidoAssuntoDecupSel("C:/p/A.json",{assunto_nome:"Bolo",assunto_fotos:["R:/bolo.jpg"]},"C:/p");
assert.strictEqual(pedido.nome,"Bolo"); assert.strictEqual(pedido.modo,"parecido");
assert.strictEqual(JSON.stringify(pedido.fotos),JSON.stringify(["R:/bolo.jpg"])); assert.ok(/cache_assunto_imagem/.test(pedido.cache_dir));
"""
    subprocess.run(["node", "-e", harness, str(LIVRE_JS)], cwd=RAIZ,
                   check=True, capture_output=True, text=True)
    src = LIVRE_JS.read_text(encoding="utf-8")
    assert "Refazer só Fala" in src and "Refazer só Assunto" in src
    assert "if (escolha.etapa_somente)" in src


def test_speed_ramp_badge_alterna_rotulo_e_parametros_do_preset():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let memoria = {}, espelhos = [];
function elemento(tag, cls, txt) {
  return {
    tagName:tag, className:cls || "", textContent:txt || "", style:{}, children:[], listeners:{},
    setAttribute:function(k,v){ this[k]=v; },
    addEventListener:function(k,fn){ this.listeners[k]=fn; },
    appendChild:function(el){ this.children.push(el); return el; }
  };
}
const document = {
  head:{appendChild:()=>{}}, createElement:(tag)=>elemento(tag), getElementById:()=>null,
  querySelectorAll:()=>espelhos
};
const VIBE = {
  ui:{h:elemento, famClass:()=>"fam-lar"}, icons:{}, estado:{},
  ponte:{
    CANCELADO:{}, lerMemoria:()=>memoria,
    salvarMemoria:(patch)=>{ memoria.livre_ajustes = Object.assign(
      memoria.livre_ajustes || {}, patch.livre_ajustes || {}); }
  },
  env:{isCEP:false}
};
const contexto = {
  window:{VIBE, addEventListener:()=>{}}, document, localStorage:{getItem:()=>null,setItem:()=>{}},
  console, Promise, JSON, Object, Array, Number, String, Error, Math, Date, isFinite,
  setTimeout:()=>0, clearTimeout:()=>{}, requestAnimationFrame:()=>{}
};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), contexto);
const badge = VIBE.dock.badgeEl(VIBE.acoes.speedramp);
const copiaNoFavorito = {textContent:""};
espelhos = [badge, copiaNoFavorito];
assert.strictEqual(badge.textContent, "Assin.");
badge.listeners.click({stopPropagation:()=>{}});
assert.strictEqual(badge.textContent, "Agress.");
assert.strictEqual(copiaNoFavorito.textContent, "Agress.");
assert.deepStrictEqual(JSON.parse(JSON.stringify(memoria.livre_ajustes.speedramp)), {
  preset:"agressivo", pico_pct:2000, plato_f:4, rampa_f:5, ponta:"entrada"
});
badge.listeners.click({stopPropagation:()=>{}});
assert.strictEqual(badge.textContent, "Suave");
assert.strictEqual(memoria.livre_ajustes.speedramp.pico_pct, 400);
assert.strictEqual(memoria.livre_ajustes.speedramp.plato_f, 2);
assert.strictEqual(memoria.livre_ajustes.speedramp.rampa_f, 9);
const salvo = JSON.stringify(memoria.livre_ajustes.speedramp);
const paraIn = VIBE.dock.ajustesParaAtalho("speedramp", VIBE.acoes.speedramp.atalhos[0]);
const paraOut = VIBE.dock.ajustesParaAtalho("speedramp", VIBE.acoes.speedramp.atalhos[1]);
assert.strictEqual(paraIn.ponta, "entrada");
assert.strictEqual(paraOut.ponta, "saida");
assert.strictEqual(paraIn.pico_pct, 400);
assert.strictEqual(paraOut.pico_pct, 400);
assert.strictEqual(JSON.stringify(memoria.livre_ajustes.speedramp), salvo);
"""
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JS), str(DOCK_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )




def test_tapaburaco_interrompe_antes_de_inserir_quando_selecao_e_invalida():
    livre = LIVRE_JS.read_text(encoding="utf-8")
    inicio = livre.index("VIBE.acoes.tapaburaco =")
    fim = livre.index("// ------------------------------------------------ COLA", inicio)
    acao = livre[inicio:fim]

    trava = 'if (resumo.erro) { throw new Error(resumo.erro); }'
    assert trava in acao
    assert acao.index(trava) < acao.index("inserirNaTrack")


def test_efeitos_livre_registram_presets_e_enviam_alvos_reais_ao_jsx():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let timeline = null, chamadas = [];
const VIBE = {
  ui:{toast:()=>{}}, icons:{}, config:{JSX:"C:/VIBE/jsx"}, env:{isCEP:true},
  estado:{
    dados:()=>({grade:{bpm:124}, pool:{nome:"Aleatorio"}, pools:[]}),
    patch:()=>{}, acao:()=>{}, set:()=>{}, salvar:()=>{}
  },
  ponte:{
    CANCELADO:{}, projetoInfo:()=>Promise.resolve({}), pastaTrabalho:()=>null,
    lerMemoria:()=>({}),
    evalJsx:(fn,args,file,timeout)=>{
      if (fn === "editarDumpTimeline") return Promise.resolve("OK " + JSON.stringify(timeline));
      if (fn === "fxAplicar" || fn === "fxExposicaoDupla") {
        const job = JSON.parse(args[0]);
        chamadas.push({fn,args,file,timeout,job});
        const saida = {aplicados:job.alvos.length,pulados:0};
        if (fn === "fxAplicar" && job.familia === "flash") {
          saida.undo = {sequenceID:"seq-flash",antes:10,depois:13,limite:5};
        }
        return Promise.resolve("OK " + JSON.stringify(saida));
      }
      return Promise.reject(new Error("JSX inesperado: " + fn));
    },
    jsonDe:(r)=>JSON.parse(String(r).replace(/^OK:?\s*/, "")),
    parseOk:(r)=>String(r).replace(/^OK:?\s*/, "")
  }
};
const contexto = {window:{VIBE}, document:{}, console, Promise, JSON, Object, Array,
  Number, String, Error, Math, Date, RegExp, isFinite, setTimeout, clearTimeout};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);

const esperados = {
  flash:{ciclo:["suave","assinatura","cromatico"], patch:{dur_frames:7,intensidade:70,cromatismo:65,desfoque:55}},
  bounce:{ciclo:["suave","assinatura","forte"], patch:{dur_frames:6,intensidade:90,repeticoes:3}},
  glitch:{ciclo:["pulso","prisma","vhs"], patch:{dur_frames:10,intensidade:60,textura:75}},
  flicker:{ciclo:["skip","flip","jitter"], patch:{dur_frames:10,intensidade:65,passo_frames:2}}
};
Object.keys(esperados).forEach((id) => {
  const acao = VIBE.acoes[id], esperado = esperados[id];
  assert.ok(acao, "acao ausente: " + id);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(acao.badge.ciclo)), esperado.ciclo);
  const ultimo = esperado.ciclo[2];
  assert.deepStrictEqual(JSON.parse(JSON.stringify(acao.badge.patches[ultimo])), esperado.patch);
  assert.ok(acao.campos.some(c => c.k === "dur_frames"));
  assert.ok(acao.campos.some(c => c.k === "intensidade"));
});

timeline = {seq:{fps:30,playhead_s:6}, video:[
  {track:0,nodeId:"sel-1",nome:"A.mov",path:"F:/A.mov",start:20,end:22,selecionado:true},
  {track:2,nodeId:"sel-2",nome:"B.mov",path:"F:/B.mov",start:30,end:33,selecionado:true},
  {track:5,nodeId:"ph",nome:"PH.mov",path:"F:/PH.mov",start:5,end:8,selecionado:false}
]};

VIBE.acoes.flash.rodar({preset:"assinatura",dur_frames:6,intensidade:80,
  ancora:"entrada",cromatismo:15,desfoque:35}).then((msg) => {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(msg)), {
    texto:"2 clipes com flash nos cortes selecionados · 6 frames · use Desfazer tudo no painel",
    tom:"ok"
  });
  const chamada = chamadas[0], job = chamada.job;
  assert.strictEqual(chamada.fn, "fxAplicar");
  assert.strictEqual(chamada.file, "C:/VIBE/jsx/efeitos.jsx");
  assert.strictEqual(chamada.timeout, 60000);
  assert.strictEqual(job.familia, "flash");
  assert.strictEqual(job.preset, "assinatura");
  assert.deepStrictEqual(job.alvos.map(a => a.nodeId), ["sel-1", "sel-2"]);
  assert.strictEqual(JSON.stringify(job.targets), JSON.stringify(job.alvos));
  assert.deepStrictEqual(job.params, {cromatismo:15,desfoque:35});

  timeline = {seq:{fps:24,playhead_s:6}, video:[
    {track:1,nodeId:"baixo",nome:"baixo.mov",path:"F:/baixo.mov",start:5,end:8},
    {track:4,nodeId:"alto",nome:"alto.mov",path:"F:/alto.mov",start:5,end:8}
  ]};
  return VIBE.acoes.bounce.rodar({preset:"forte",dur_frames:6,intensidade:90,
    ancora:"playhead",repeticoes:3});
}).then((msg) => {
  assert.strictEqual(msg, "1 clipe com bounce no corte sob o playhead · 6 frames · Ctrl+Z desfaz");
  const job = chamadas[1].job;
  assert.strictEqual(job.fps, 24);
  assert.strictEqual(job.playhead, 6);
  assert.strictEqual(job.alvos.length, 1);
  assert.strictEqual(job.alvos[0].nodeId, "alto");
  assert.strictEqual(job.ancora, "playhead");
  assert.deepStrictEqual(job.params, {repeticoes:3});
}).catch((e) => { console.error(e); process.exitCode = 1; });
"""
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )


def test_glow_e_dupla_exposicao_reusam_tile_preset_e_contrato_video_only():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let chamadas = [];
const timeline = {seq:{fps:30,playhead_s:11}, video:[
  {track:1,clipIndex:2,nodeId:"take",nome:"Take.mov",path:"F:/Take.mov",
   start:10,end:14,selecionado:true}
]};
const VIBE = {
  ui:{toast:()=>{}}, icons:{}, config:{JSX:"C:/VIBE/jsx"}, env:{isCEP:true},
  estado:{dados:()=>({grade:{bpm:120},pool:{nome:"Aleatorio"},pools:[]}),
    patch:()=>{},acao:()=>{},set:()=>{},salvar:()=>{}},
  ponte:{CANCELADO:{},projetoInfo:()=>Promise.resolve({}),pastaTrabalho:()=>null,
    lerMemoria:()=>({}),gravarTmp:()=>"exposicao_job.json",
    rodarPython:(script,args,prog,opcoes)=>Promise.resolve({resumo:opcoes.mock.resumo || opcoes.mock}),
    jsonDe:r=>JSON.parse(String(r).replace(/^OK:?\s*/, "")),
    parseOk:r=>String(r).replace(/^OK:?\s*/, ""),
    evalJsx:(fn,args,file,timeout)=>{
      if(fn === "editarDumpTimeline") return Promise.resolve("OK "+JSON.stringify(timeline));
      chamadas.push({fn,job:JSON.parse(args[0]),file,timeout});
      return Promise.resolve("OK "+JSON.stringify({aplicados:1,pulados:0}));
    }}
};
const sandbox={window:{VIBE},document:{},console,Promise,JSON,Object,Array,Number,String,
  Error,Math,Date,RegExp,isFinite,setTimeout,clearTimeout};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox);

const glow=VIBE.acoes.glow, exp=VIBE.acoes.exposicao;
assert.ok(glow && exp);
assert.deepStrictEqual(JSON.parse(JSON.stringify(glow.badge.ciclo)),["suave","bloom","neon"]);
assert.deepStrictEqual(JSON.parse(JSON.stringify(glow.badge.patches.neon)),
  {intensidade:90,tamanho:28,realces:75});
assert.ok(!glow.campos.some(c=>c.k === "dur_frames"));
assert.ok(glow.campos.some(c=>c.k === "intensidade"));
assert.deepStrictEqual(JSON.parse(JSON.stringify(exp.badge.ciclo)),
  ["suave","equilibrada","intensa"]);
assert.strictEqual(exp.badge.patches.intensa.opacidade,75);

glow.rodar({preset:"neon",intensidade:90,tamanho:28,realces:75}).then(msg=>{
  assert.strictEqual(msg,"1 clipe com glow nos cortes selecionados · Ctrl+Z desfaz");
  assert.strictEqual(chamadas[0].fn,"fxAplicar");
  assert.strictEqual(chamadas[0].job.familia,"glow");
  assert.deepStrictEqual(chamadas[0].job.params,{tamanho:28,realces:75});
  return exp.rodar({preset:"intensa",opacidade:75});
}).then(msg=>{
  assert.strictEqual(msg,"1 camada Screen de outro take para dupla exposição · mesma duração · só vídeo · Ctrl+Z desfaz");
  assert.strictEqual(chamadas[1].fn,"fxExposicaoDupla");
  assert.strictEqual(chamadas[1].job.opacidade,75);
  assert.strictEqual(chamadas[1].job.alvos[0].clipIndex,2);
  assert.notStrictEqual(chamadas[1].job.doadores[0].orig.toLowerCase(),
    chamadas[1].job.alvos[0].path.toLowerCase());
  assert.strictEqual(chamadas[1].file,"C:/VIBE/jsx/efeitos.jsx");
}).catch(e=>{console.error(e);process.exitCode=1;});
"""
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )


def test_efeitos_mostram_aplicacao_parcial_e_avisos_do_jsx_na_ui():
    harness = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const timeline={seq:{fps:30,playhead_s:6},video:[
 {track:0,clipIndex:0,nodeId:"a",nome:"A.mov",path:"F:/A.mov",start:20,end:24,selecionado:true},
 {track:1,clipIndex:0,nodeId:"b",nome:"B.mov",path:"F:/B.mov",start:30,end:34,selecionado:true}
]};
const VIBE={ui:{toast:()=>{}},icons:{},config:{JSX:"C:/VIBE/jsx"},env:{isCEP:true},
 estado:{dados:()=>({grade:{bpm:120},pool:{nome:"Aleatorio"},pools:[]}),
  patch:()=>{},acao:()=>{},set:()=>{},salvar:()=>{}},
 ponte:{CANCELADO:{},projetoInfo:()=>Promise.resolve({}),pastaTrabalho:()=>null,
  lerMemoria:()=>({}),gravarTmp:()=>"exposicao_job.json",
  rodarPython:(script,args,prog,opcoes)=>Promise.resolve({resumo:opcoes.mock.resumo || opcoes.mock}),
  jsonDe:r=>JSON.parse(String(r).replace(/^OK:?\s*/,"")),
  parseOk:r=>String(r).replace(/^OK:?\s*/,""),evalJsx:(fn)=>{
   if(fn==="editarDumpTimeline")return Promise.resolve("OK "+JSON.stringify(timeline));
   if(fn==="fxExposicaoDupla")return Promise.resolve("OK "+JSON.stringify({
    aplicados:1,pulados:1,parcial:true,incompletos:1,residuosTimeline:1,
    avisos:["falha parcial: 1 overlay ainda aparece na timeline"]}));
   return Promise.resolve("OK "+JSON.stringify({aplicados:1,pulados:1,parcial:true,
    avisos:["V2 @ 10.000s: clipe bloqueado","componente ficou sem keyframes"],
    undo:{sequenceID:"seq-flash",antes:4,depois:7,limite:5}}));
  }}};
const sandbox={window:{VIBE},document:{},console,Promise,JSON,Object,Array,Number,String,
 Error,Math,Date,RegExp,isFinite,setTimeout,clearTimeout};
vm.createContext(sandbox);vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),sandbox);
VIBE.acoes.flash.rodar({preset:"assinatura",dur_frames:6,intensidade:80,
 ancora:"entrada",cromatismo:15,desfoque:35}).then(msg=>{
 assert.strictEqual(msg.tom,"aviso",JSON.stringify(msg));
 assert.ok(msg.texto.includes("parcial: pulei 1 clipe"),msg.texto);
 assert.ok(msg.texto.includes("aviso: V2 @ 10.000s: clipe bloqueado (+1)"),msg.texto);
 assert.ok(msg.texto.includes("use Desfazer tudo no painel"),msg.texto);
 return VIBE.acoes.exposicao.rodar({preset:"intensa",opacidade:75});
}).then(msg=>{
 assert.ok(msg.startsWith("Falha parcial: 1 camada incompleta ficou na timeline"),msg);
 assert.ok(msg.includes("revise a timeline antes de continuar"),msg);
 assert.ok(!msg.includes("Screen de outro take para dupla exposição"),msg);
}).catch(e=>{console.error(e);process.exitCode=1;});
"""
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )


def test_glow_e_dupla_exposicao_estao_no_catalogo_e_tem_icones_proprios():
    nav = NAV_JS.read_text(encoding="utf-8")
    icons = ICONS_JS.read_text(encoding="utf-8")
    livre = LIVRE_JS.read_text(encoding="utf-8")

    assert '{ id: "glow"' in nav
    assert '{ id: "exposicao"' in nav
    assert "glow: '<path" in icons
    assert "exposicao: '<rect" in icons
    assert '"flash", "glow", "exposicao", "bounce"' in livre
    assert "pulso direto no clipe" in nav
    assert "não cria cópia de mídia crua" in livre
    # A Onda D troca o nome tecnico pelo efeito que o editor enxerga.
    assert "mídia-fonte no modo clarear" in nav


    assert "outro take da pool ativa" in livre


def test_botoes_criticos_da_release_estao_registrados_e_nao_sao_em_breve():
    """Evita empacotar de novo tiles visiveis sem uma acao real por tras."""
    nav = NAV_JS.read_text(encoding="utf-8")
    livre = LIVRE_JS.read_text(encoding="utf-8")
    index = (RAIZ / "extension-vibe" / "index4.html").read_text(encoding="utf-8")

    for identificador in ("exposicao", "cortebatida", "cobrir"):
        assert f'{{ id: "{identificador}"' in nav
        assert f"VIBE.acoes.{identificador} = {{" in livre

    assert "VIBE.views.livre = function" in livre
    assert "VIBE.dock.rodar(f.id)" in livre
    assert "titulos.js" not in index
    assert index.index('src="js/v4/livre.js"') < index.index('src="js/v4/nav.js"')

    assert "em breve" not in livre.lower()


def test_mini_diretor_informa_o_playhead_no_retorno():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {
  ui:{toast:()=>{}}, icons:{}, config:{BRAIN:"brain"}, env:{isCEP:false},
  estado:{
    dados:()=>({grade:{bpm:124}, pool:{nome:"Aleat\u00f3rio"}, pools:[]}),
    patch:()=>{}, acao:()=>{}, set:()=>{}, salvar:()=>{}
  },
  ponte:{
    CANCELADO:{}, lerMemoria:()=>({camadas:[{id:"g",bpm:120,primeiraBatida:0,passo:1}]}),
    evalJsx:(nome)=> {
      if (nome === "editarDumpTimeline") return Promise.resolve("dump");
      if (nome === "editarInserirClipes") return Promise.resolve("OK track V2");
      return Promise.reject(new Error("JSX inesperado: " + nome));
    },
    jsonDe:()=>({seq:{fps:30,playhead_s:41.04},video:[]}),
    gravarTmp:()=>"livre_job.json",
    rodarPython:(script,args,prog,opcoes)=>Promise.resolve({resumo:opcoes.mock.resumo}),
    parseOk:(r)=>String(r).replace(/^OK\s*/, "")
  }
};
const contexto = {window:{VIBE}, document:{}, console, Promise, JSON, Object, Array,
  Number, String, Error, Math, Date, isFinite, setTimeout, clearTimeout};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto);
VIBE.acoes.minidiretor.rodar({compassos:4, estilo:"padrao"}, ()=>{}).then((txt) => {
  assert.ok(txt.includes("a partir do playhead 41,04s"), txt);
}).catch((e) => { console.error(e); process.exitCode = 1; });
"""
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )


def test_normalizar_take_escolhido_valida_e_coage():
    harness = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const contexto = {
  window: {VIBE: {}}, Promise, JSON, Object, Array, Number, String, Error, Math, isFinite
};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
const norm = contexto.window.VIBE.normalizarTakeEscolhido;

// payload valido: strings viram numero, nome cai no src quando ausente
let r = norm({src:"e", orig:"F:/e.mov", "in":"2", out:"6.5", score:"0.3"});
assert.strictEqual(r.orig, "F:/e.mov");
assert.strictEqual(r["in"], 2);
assert.strictEqual(r.out, 6.5);
assert.strictEqual(r.score, 0.3);
assert.strictEqual(r.nome, "e");

// nome explicito preservado
assert.strictEqual(norm({src:"e", orig:"F:/e.mov", nome:"E bonito"}).nome, "E bonito");

// sem orig / nulo -> null (armado velho e ignorado, cai no automatico)
assert.strictEqual(norm({src:"x", "in":1, out:2}), null);
assert.strictEqual(norm(null), null);
assert.strictEqual(norm({orig:""}), null);
"""
    subprocess.run(
        ["node", "-e", harness, str(LIVRE_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )
