# -*- coding: utf-8 -*-
"""Fala T8 — plano de inserção preserva handles ou expande cortes em runs."""
from __future__ import annotations

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
FALA = RAIZ / "extension-vibe" / "js" / "v4" / "fala.js"
JSX = RAIZ / "jsx" / "editar.jsx"

HARNESS = r"""
const assert=require("assert"),fs=require("fs"),vm=require("vm");
const contexto={window:{VIBE:{}},console,JSON,Object,Array,Number,String,
  Math,Date,Error,RegExp,Boolean,isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1],"utf8"),contexto,{filename:process.argv[1]});
const F=contexto.window.VIBE.falaCompleta;
const plano=v=>JSON.parse(JSON.stringify(v));
"""


def _node(corpo: str):
    resultado = subprocess.run(
        ["node", "-e", HARNESS + corpo, str(FALA)], cwd=RAIZ,
        capture_output=True, text=True, encoding="utf-8", timeout=60,
    )
    assert resultado.returncode == 0, resultado.stderr
    assert "OK" in resultado.stdout


def test_palavra_fora_expande_dois_runs_com_ids_midia_e_cursor_exatos():
    _node(r"""
const manifesto={originais:{N:"F:/narracao/voz.mov"},midias:{N:"audio"},takes:[{
  src:"N",in:10,out:14,texto:"a x b",palavras:[
    {word:"a",start:10,end:10.4},
    {word:"x",start:10.6,end:11,fora:true},
    {word:"b",start:11.2,end:11.6}]}]};
let estado=F.criarEstado(manifesto),bloco=estado.blocos[0];
estado=F.alternarEscolhido(estado,bloco.id);
const itens=plano(F.planoInsercao(estado,100));
assert.deepStrictEqual(itens.map(x=>({id:x.id,t:x.t,in:x.in,out:x.out,texto:x.texto,midia:x.midia})),[
  {id:bloco.id+"::run0",t:100,in:10,out:10.4,texto:"a",midia:"audio"},
  {id:bloco.id+"::run1",t:100.4,in:11.2,out:11.6,texto:"b",midia:"audio"}
]);
assert.strictEqual(new Set(itens.map(x=>x.id)).size,2,"IDs de runs são únicos");
console.log("OK");
""")


def test_pausa_cortada_usa_take_real_e_i_take_original_apos_filtro_visual():
    _node(r"""
const manifesto={originais:{D:"F:/dummy.mov",A:"F:/alvo.wav"},takes:[
  {src:"D",in:0,out:1,texto:"dummy",palavras:[{word:"dummy",start:0,end:.5}]},
  {src:"A",in:10,out:14,texto:"antes depois",palavras:[
    {word:"antes",start:10,end:10.4},{word:"depois",start:11.2,end:11.6}]}
]};
const estado=F.criarEstado(manifesto),alvo=estado.blocos[1];
assert.strictEqual(alvo.iTake,1);
assert.deepStrictEqual(plano(alvo.pausas),[],"a cópia visual nasce sem corte");
// Divergência intencional: só o take real recebe o corte depois de criarEstado.
estado.manifesto.takes[alvo.iTake].pausas=[
  {start:10.4,end:11.2,classe:"pausa_longa",cortada:true}
];
// O alvo vira índice visual zero; o plano ainda precisa consultar takes[1].
estado.blocos=[alvo];estado.escolhidos=[alvo.id];
const itens=plano(F.planoInsercao(estado,50));
assert.deepStrictEqual(itens.map(x=>[x.in,x.out,x.texto,x.t]),[
  [10,10.4,"antes",50],[11.2,11.6,"depois",50.4]
]);
console.log("OK");
""")


def test_i_take_invalido_cai_com_seguranca_para_os_dados_do_bloco():
    _node(r"""
const manifesto={originais:{F:"F:/fallback.mov"},takes:[{
  src:"F",in:10,out:14,texto:"a x b",palavras:[
    {word:"a",start:10,end:10.4},
    {word:"x",start:10.6,end:11,fora:true},
    {word:"b",start:11.2,end:11.6}]}]};
const estado=F.criarEstado(manifesto),bloco=estado.blocos[0];
bloco.iTake=999;estado.escolhidos=[bloco.id];
const itens=plano(F.planoInsercao(estado,25));
assert.deepStrictEqual(itens.map(x=>[x.in,x.out,x.texto,x.t]),[
  [10,10.4,"a",25],[11.2,11.6,"b",25.4]
],"iTake inválido usa palavras/pausas da cópia do bloco sem abortar");
console.log("OK");
""")


def test_pausa_nao_cortada_preserva_handles_texto_e_duracao_legados():
    _node(r"""
const manifesto={originais:{V:"F:/camera.mov"},takes:[{
  src:"V",in:10,out:14,texto:"texto completo do bloco",palavras:[
    {word:"texto",start:10.5,end:10.9},{word:"completo",start:11.2,end:11.6}],
  pausas:[{start:10.9,end:11.2,classe:"respiro",cortada:false}]}]};
let estado=F.criarEstado(manifesto),bloco=estado.blocos[0];
estado=F.alternarEscolhido(estado,bloco.id);
const itens=plano(F.planoInsercao(estado,7.25));
assert.strictEqual(itens.length,1,"pausa não cortada não divide");
assert.deepStrictEqual({id:itens[0].id,t:itens[0].t,in:itens[0].in,out:itens[0].out,
  texto:itens[0].texto,dur:itens[0].out-itens[0].in},
  {id:bloco.id+"::run0",t:7.25,in:10,out:14,texto:"texto completo do bloco",dur:4});
console.log("OK");
""")


def test_mapa_de_midias_vence_extensao_mov_no_plano():
    _node(r"""
const manifesto={originais:{A:"F:/captura/voz.mov"},midias:{A:"audio"},takes:[{
  src:"A",in:1,out:3,texto:"narração",palavras:[{word:"narração",start:1.2,end:2}]}]};
let estado=F.criarEstado(manifesto),bloco=estado.blocos[0];
assert.strictEqual(bloco.midia,"audio","manifesto vence a extensão .mov");
estado=F.alternarEscolhido(estado,bloco.id);
assert.strictEqual(F.planoInsercao(estado,0)[0].midia,"audio");
console.log("OK");
""")


def test_ordem_cursor_continuo_e_zero_runs_nao_avanca():
    _node(r"""
const manifesto={originais:{A:"F:/a.mov",B:"F:/b.mov",Z:"F:/zero.mov"},takes:[
  {src:"A",in:10,out:14,texto:"a x b",palavras:[
    {word:"a",start:10,end:10.4},{word:"x",start:10.6,end:11,fora:true},
    {word:"b",start:11.2,end:11.6}]},
  {src:"B",in:20,out:23,texto:"bloco inteiro",palavras:[{word:"bloco",start:20.5,end:21}]},
  {src:"Z",in:30,out:32,texto:"zero",palavras:[{word:"zero",start:30,end:31,fora:true}]}
]};
const estado=F.criarEstado(manifesto),a=estado.blocos[0],b=estado.blocos[1],z=estado.blocos[2];
estado.escolhidos=[a.id,b.id];
let itens=plano(F.planoInsercao(estado,5));
assert.deepStrictEqual(itens.map(x=>x.id),[
  a.id+"::run0",a.id+"::run1",b.id+"::run0"
]);
assert.ok(Math.abs(itens[0].t-5)<1e-9);
assert.ok(Math.abs(itens[1].t-5.4)<1e-9);
assert.ok(Math.abs(itens[2].t-5.8)<1e-9,
  "o segundo bloco começa depois da soma dos runs do primeiro");
assert.strictEqual(new Set(itens.map(x=>x.id)).size,itens.length);

estado.escolhidos=[z.id,b.id];
itens=plano(F.planoInsercao(estado,80));
assert.strictEqual(itens.length,1,"zero runs não gera item");
assert.strictEqual(itens[0].id,b.id+"::run0");
assert.strictEqual(itens[0].t,80,"zero runs não avança o cursor");
console.log("OK");
""")


def _corpo_editar_inserir_falas() -> str:
    texto = JSX.read_text(encoding="utf-8")
    return texto.split("function editarInserirFalas", 1)[1].split("\nfunction ", 1)[0]


def test_jsx_planta_sem_ripple_em_trilhas_livres():
    """Regra do dono (26/08): a fala entra em trilhas LIVRES, sem ripple e sem
    cortar o que já estava lá — overwriteClip em trilha livre, nunca insertClip."""
    corpo = _corpo_editar_inserir_falas()
    jsx = JSX.read_text(encoding="utf-8")
    assert "insertClip" not in corpo
    assert "_edTrilhaLivre(seq, seq.videoTracks" in corpo and "_edTrilhaLivre(seq, seq.audioTracks" in corpo
    assert "_edSobrescrever(" in corpo
    assert "overwriteClip" in jsx.split("function _edSobrescrever")[1].split("\nfunction ")[0]
    # áudio só (narração) continua um ramo próprio: subclipe (0, 0, 1) e nada em vídeo
    assert 'soAudio = String(it.midia || "") === "audio"' in corpo
    assert "0, 0, 1" in jsx.split("function _edSubclipeFala")[1].split("\nfunction ")[0]
    assert "0, 1, 0" in jsx.split("function _edSubclipeFala")[1].split("\nfunction ")[0]
    # órfão: metade que falhou sai na hora; reenvio completa a faixa que falta
    assert "_edRemoverClipe(clipV)" in corpo
    assert "consertados++" in corpo
    # blocos colam no fim REAL do anterior, alinhado ao frame da sequência
    assert "cursor = realFim" in corpo and "_edAlinharFrame(" in corpo


def test_jsx_mantem_tempo_em_segundos_no_subclipe():
    sub = JSX.read_text(encoding="utf-8").split("function _edSubclipeFala")[1].split("\nfunction ")[0]
    assert "t0.seconds = inicio" in sub
    assert "t1.seconds = fim" in sub


def test_coletor_da_bin_tem_modo_incluir_audio_so_no_fluxo_de_fala():
    coletar = (RAIZ / "jsx" / "coletar.jsx").read_text(encoding="utf-8")
    ponte = (RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js").read_text(encoding="utf-8")
    fluxo = (RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js").read_text(encoding="utf-8")
    assert "incluirAudio" in coletar
    assert "incluirAudio" in ponte
    assert "tipo === \"fala\"" in fluxo and "incluirAudio" in fluxo
