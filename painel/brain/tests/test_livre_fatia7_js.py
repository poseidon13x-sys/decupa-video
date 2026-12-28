# -*- coding: utf-8 -*-
"""Contrato de produto da Fatia 7 da Livre, exercitando os módulos JS reais."""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
NAV_JS = V4 / "nav.js"
LIVRE_JS = V4 / "livre.js"
DOCK_JS = V4 / "dock.js"
FLUXO_JS = V4 / "fluxo.js"
# a leitura da recusa saiu da Livre para o painel todo (Fatia 3A); o contrato
# de produto abaixo é o mesmo, só o arquivo que o guarda mudou de nome.
RECUSA_JS = V4 / "recusa.js"


def _node(harness):
    subprocess.run(
        ["node", "-e", harness, str(NAV_JS), str(LIVRE_JS), str(RECUSA_JS)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
        timeout=30,
    )


def test_mosaico_antigo_fica_identico_e_audio_entra_so_no_fim_do_acabamento():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {ui:{}, icons:{}, estado:{}, ponte:{CANCELADO:{}}, env:{isCEP:false}, config:{}};
const document = {readyState:"loading", addEventListener:()=>{}, getElementById:()=>null};
const sandbox = {window:{VIBE, addEventListener:()=>{}}, document, console, Promise, JSON,
  Object, Array, Number, String, Error, Math, Date, RegExp, isFinite,
  setTimeout:()=>0, clearTimeout:()=>{}, setInterval:()=>0, clearInterval:()=>{}};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), sandbox, {filename:process.argv[1]});
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), sandbox, {filename:process.argv[2]});

const antigos = [
  ["burst","Burst","burst","lar"],
  ["surpresa","Take surpresa","surpresa","tea"],
  ["trocar","Trocar","trocar","blu"],
  ["janela","Início · Meio · Fim","janela","gld"],
  ["tapaburaco","Tapa-buraco","tapaburaco","lar"],
  ["colabatida","Colar cortes na batida","colabatida","vio"],
  ["cortebatida","Corte na batida","cortebatida","vio"],
  ["cobrir","Cobrir B-roll","cobrir","tea"],
  ["minidiretor","Mini-diretor","minidiretor","ia"],
  ["decuparsel","Decupar só a seleção","decupar","lar"],
  ["speedramp","Speed ramp","speedramp","lar"],
  ["flash","Flash","flash","gld"],
  ["glow","Glow","glow","gld"],
  ["exposicao","Dupla exposição","exposicao","vio"],
  ["bounce","Bounce","bounce","tea"],
  ["glitch","Glitch","glitch","vio"],
  ["flicker","Flicker","flicker","blu"],
  ["enquadrar","Enquadrar","enquadrar","blu"],
  ["transicoes","Transições","transicoes","vio"]
];
const catalogo = VIBE.nav.FERRAMENTAS.map(f => [f.id,f.nome,f.icone,f.familia]);
assert.deepStrictEqual(JSON.parse(JSON.stringify(catalogo.slice(0, 19))), antigos,
  "um tile antigo mudou de identidade, ícone, cor ou ordem");
assert.deepStrictEqual(JSON.parse(JSON.stringify(catalogo.slice(19))),
  [["gen","Transição IA · Beta","gen","ia"],
   ["narracao","Narração","narracao","ia"],
   ["tratamentoaudio","Tratar fala + música","finalizar","blu"],
   ["correcao","CORREÇÃO DE COR","correcao","tea"],
   ["grading","Grading","grading","gld"],
   ["decuparfala","Decupar fala","fala","lar"],
   ["diretoria","Diretor IA","montar","ia"],
   ["resumoacervo","Resumo do acervo","acervos","blu"]],
  "os tiles novos entram depois dos 19 antigos, na ordem em que as rodadas chegaram");

// WP5c: a ajuda leiga dos tiles novos é a MESMA frase do verbete da Livre —
// uma copy só, num lugar só (o tile e o «?» nunca divergem).
["decuparfala","diretoria","resumoacervo"].forEach(function (id) {
  const f = VIBE.nav.FERRAMENTAS.filter(x => x.id === id)[0];
  assert.ok(f && f.ajuda && f.ajuda === VIBE.nav.AJUDA_GRUPOS_LIVRE[id],
    "a ajuda de «" + id + "» tem que sair de AJUDA_GRUPOS_LIVRE");
  assert.ok(f.desc && f.desc.length > 0, "todo tile diz numa linha o que faz");
});

// WP5c (26/08, decisão do dono depois de ver o wp5a ao vivo): as ex-etapas do
// Manual não ficam mais abertas na aba — viraram BOTÕES, todos no MESMO grupo,
// e cada um abre a janela do plugin com o card dentro. Por isso o campo `host`
// morreu e as três ferramentas novas entraram em FERRAMENTAS e em VIBE.acoes.
assert.deepStrictEqual(JSON.parse(JSON.stringify(VIBE.livreFatia7.gruposTiles())), [
  {id:"estudio",nome:"Decupar · Diretor IA · Resumo",ids:["decuparsel","decuparfala","diretoria","resumoacervo"]},
  {id:"acabamento",nome:"Acabamento",ids:["grading","speedramp","flash","glow","exposicao","bounce","glitch","flicker","transicoes","gen","narracao","tratamentoaudio"]},
  {id:"corrigir",nome:"Corrigir e refinar",ids:["correcao","tapaburaco","trocar","janela","enquadrar","colabatida","cobrir"]},
  {id:"montarritmo",nome:"Montar e ritmo",ids:["surpresa","burst","cortebatida","minidiretor"]}
], "os 4 grupos do wp5c preservam os 27 tiles e nenhum hospeda card inline");
JSON.parse(JSON.stringify(VIBE.livreFatia7.gruposTiles())).forEach(function (g) {
  assert.strictEqual(g.host, undefined, "nenhum grupo pode voltar a abrir card na aba");
});
"""
    _node(harness)


def test_previa_resume_a_selecao_e_tratamento_isola_fala_e_musica():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {ui:{}, icons:{}, estado:{}, ponte:{CANCELADO:{}}, env:{isCEP:false}, config:{}};
const document = {readyState:"loading", addEventListener:()=>{}, getElementById:()=>null};
const sandbox = {window:{VIBE, addEventListener:()=>{}}, document, console, Promise, JSON,
  Object, Array, Number, String, Error, Math, Date, RegExp, isFinite,
  setTimeout:()=>0, clearTimeout:()=>{}, setInterval:()=>0, clearInterval:()=>{}};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), sandbox, {filename:process.argv[2]});
const F = VIBE.livreFatia7;
const dump = {seq:{sequenceID:"S1",fps:30}, video:[
  {track:1,nodeId:"V1",nome:"cerimonia.mov",path:"F:/cerimonia.mov",start:10,end:14,selecionado:true},
  {track:3,nodeId:"V2",nome:"fora.mov",path:"F:/fora.mov",start:20,end:23,selecionado:false}
], audio:[
  {track:0,nodeId:"MUS",nome:"musica.wav",path:"F:/musica.wav",start:0,end:90,selecionado:true},
  {track:1,nodeId:"VOZ",nome:"fala.wav",path:"F:/fala.wav",start:8,end:28,selecionado:true},
  {track:2,nodeId:"AMB",nome:"ambiente.wav",path:"F:/ambiente.wav",start:0,end:90,selecionado:false}
]};
const previa = F.resumirSelecao(dump);
assert.strictEqual(previa.videos, 1);
assert.strictEqual(previa.audios, 2);
assert.strictEqual(previa.total, 3);
assert.strictEqual(previa.itens[0].faixa, "V2");
assert.strictEqual(previa.itens[1].faixa, "A1");
assert.ok(previa.texto.includes("1 vídeo") && previa.texto.includes("2 áudios"), previa.texto);

const preparado = F.prepararTratamentoAudio(dump, {camadas:[{clipeMusicaNodeId:"MUS"}],config:{ducking:{rampa_s:2.5}}});
assert.strictEqual(preparado.ok, true);
assert.strictEqual(preparado.musica.nodeId, "MUS");
assert.strictEqual(preparado.voz.nodeId, "VOZ");
assert.strictEqual(preparado.dump.video.length, 0, "o motor não pode tratar vídeos fora da seleção");
assert.deepStrictEqual(JSON.parse(JSON.stringify(preparado.dump.audio.map(c => c.nodeId))), ["MUS","VOZ"]);
assert.strictEqual(preparado.memoria.camadas[0].clipeMusicaNodeId, "MUS");
assert.strictEqual(preparado.memoria.config.ducking.rampa_s, 2.5,
  "a assinatura já calibrada do ducking precisa atravessar sem ser reescrita");

const insuficiente = F.prepararTratamentoAudio({seq:{},video:[],audio:[dump.audio[0]]}, {});
assert.strictEqual(insuficiente.ok, false);
assert.ok(insuficiente.motivo.includes("exatamente 2 áudios"), insuficiente.motivo);
"""
    _node(harness)


def test_toda_recusa_no_tile_tem_uma_acao_e_as_comuns_apontam_para_o_lugar_certo():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {ui:{}, icons:{}, estado:{}, ponte:{CANCELADO:{}}, env:{isCEP:false}, config:{}};
const document = {readyState:"loading", addEventListener:()=>{}, getElementById:()=>null};
const sandbox = {window:{VIBE, addEventListener:()=>{}}, document, console, Promise, JSON,
  Object, Array, Number, String, Error, Math, Date, RegExp, isFinite,
  setTimeout:()=>0, clearTimeout:()=>{}, setInterval:()=>0, clearInterval:()=>{}};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(process.argv[3], "utf8"), sandbox, {filename:process.argv[3]});
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), sandbox, {filename:process.argv[2]});
const resolver = VIBE.livreFatia7.resolverRecusa;
const casos = [
  ["Essa ferramenta corta na grade da batida e ainda não existe uma — crie a grade em Produzir ▸ Música e batida.","produzir-musica"],
  ["Selecione exatamente 2 clipes de áudio: a fala e a música.","reler-selecao"],
  ["não há outro take de fonte diferente na pool", "escolher-pool"],
  ["os originais pesados precisam de proxy", "produzir-proxies"],
  ["Abra uma sequência no Premiere primeiro.", "reler-selecao"],
  ["a faixa parece travada", "tentar-de-novo"],
  ["falha inesperada do host", "tentar-de-novo"]
];
casos.forEach(([mensagem,destino]) => {
  const r = resolver(mensagem);
  assert.strictEqual(r.destino, destino, mensagem);
  assert.ok(r.rotulo && r.rotulo.length > 2, "toda recusa precisa de botão");
  assert.ok(r.texto && r.texto.length > 2, "toda recusa precisa dizer por quê");
});
"""
    _node(harness)


def test_audio_antigo_some_da_estacao_o_tile_chama_o_motor_e_textos_nao_voltam():
    nav = NAV_JS.read_text(encoding="utf-8")
    livre = LIVRE_JS.read_text(encoding="utf-8")
    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    dock = DOCK_JS.read_text(encoding="utf-8")

    trecho_livre = nav[nav.index("function renderLivre"):nav.index("function renderConfig")]
    assert 'renderEstacaoLegada("finalizar"' not in trecho_livre
    assert "Textos e roteiro" not in trecho_livre
    assert "VIBE.acoes.tratamentoaudio" in livre
    assert "VIBE.fluxoAudioLivre.rodar" in livre
    assert "VIBE.fluxoAudioLivre" in fluxo
    assert "if (!opcoes.semAudio)" in fluxo
    assert "VIBE.livreFatia7.mostrarRecusa" in dock
