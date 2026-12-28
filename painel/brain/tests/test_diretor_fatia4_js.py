# -*- coding: utf-8 -*-
"""Fatia 4 — matriz do Diretor por origem dos cortes.

O pytest chama os módulos JavaScript reais pelo Node. Cada linha da matriz do
editor tem um teste próprio; a troca de origem também prova que o mesmo objeto
de escolhas continua vivo, sem abrir outra tela.
"""

import json
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
FLUXO = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
PREVIA = RAIZ / "extension-vibe" / "js" / "v4" / "previa.js"


_HARNESS_FLUXO = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {
  estacoes: {}, views: {}, config: {PROJECT: process.argv[2].replace(/\\/g, "/")},
  ui: {}, icons: {}, estado: {}, fila: {}, proxyVigia: {}, briefing: {}, env: {},
  previaDiretor: {estimativaCortes: function (dur, cpm) {
    return Math.max(1, Math.round(Number(dur) * Number(cpm) / 60));
  }},
  ponte: {CANCELADO: {}}
};
const context = {
  window: {VIBE}, document: {}, console, Promise, JSON, Object, Array, Number,
  String, Boolean, Math, Date, RegExp, Error, isFinite, parseInt, parseFloat,
  setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0,
  clearInterval: () => {}
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context,
  {filename: process.argv[1]});
const D = context.window.VIBE.montagemUI;
const markers = D.matrizDiretor("markers", {marcadores: 18, duracaoS: 94, bpm: 124, cpm: 41});
const musica = D.matrizDiretor("musica", {marcadores: 18, duracaoS: 94, bpm: 124, cpm: 41});
"""


def _fluxo(snippet: str) -> str:
    proc = subprocess.run(
        ["node", "-e", _HARNESS_FLUXO + snippet, str(FLUXO), str(RAIZ)],
        cwd=RAIZ,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=30,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    return proc.stdout.strip()


def test_matriz_cpm_some_nos_markers_e_aparece_na_musica():
    _fluxo("assert.strictEqual(markers.controles.cpm, false); assert.strictEqual(musica.controles.cpm, true);")


def test_matriz_ritmo_vira_energia_do_take_nos_markers():
    _fluxo("""
assert.strictEqual(markers.controles.ritmoDensidade, false);
assert.strictEqual(markers.controles.energiaTakes, true);
assert.strictEqual(musica.controles.ritmoDensidade, true);
""")


def test_matriz_ousadia_some_nos_markers_e_aparece_na_musica():
    _fluxo("assert.strictEqual(markers.controles.ousadia, false); assert.strictEqual(musica.controles.ousadia, true);")


def test_matriz_contagem_literal_markers_e_estimativa_da_musica():
    saida = _fluxo("console.log(JSON.stringify({markers: markers.quantidade, musica: musica.quantidade}));")
    dados = json.loads(saida)
    assert dados["markers"] == {
        "literal": True,
        "marcadores": 18,
        "espacos": 17,
        "texto": "18 markers → 17 espaços.",
    }
    assert dados["musica"]["literal"] is False
    assert dados["musica"]["estimados"] == 64
    assert "124 BPM" in dados["musica"]["texto"]


def test_matriz_narrativa_aparece_nas_duas_origens():
    _fluxo("assert.strictEqual(markers.controles.narrativa, true); assert.strictEqual(musica.controles.narrativa, true);")


def test_matriz_posicao_dentro_do_take_aparece_nas_duas_origens():
    _fluxo("assert.strictEqual(markers.controles.posicaoTake, true); assert.strictEqual(musica.controles.posicaoTake, true);")


def test_matriz_acervos_aparecem_nas_duas_origens():
    _fluxo("assert.strictEqual(markers.controles.acervos, true); assert.strictEqual(musica.controles.acervos, true);")


def test_matriz_efeitos_aparecem_nas_duas_origens():
    _fluxo("assert.strictEqual(markers.controles.efeitos, true); assert.strictEqual(musica.controles.efeitos, true);")


def test_matriz_receita_aparece_nas_duas_origens():
    _fluxo("assert.strictEqual(markers.controles.receita, true); assert.strictEqual(musica.controles.receita, true);")


def test_matriz_fala_aparece_nas_duas_origens():
    _fluxo("assert.strictEqual(markers.controles.fala, true); assert.strictEqual(musica.controles.fala, true);")


def test_mesmo_diretor_preserva_escolhas_ao_trocar_origem():
    _fluxo(r"""
const d = {cutOrigin:"markers", narrativa:"cronologia", corte:"fim", estilo:"intenso",
  sourceSelectionId:"acervos-casamento-drone", efeitos:{ligado:true,permitidos:["flash"]},
  criativo:{ligado:true,receita:"formatura",ousadia:0.8},
  fala:{ligado:true,blocos:[{id:"fala-1"}]}};
const antes = JSON.parse(JSON.stringify(d));
assert.strictEqual(D.trocarCutOrigin(d, "musica"), d, "a troca criou outro Diretor");
assert.strictEqual(d.cutOrigin, "musica");
delete d.cutOrigin; delete antes.cutOrigin;
assert.deepStrictEqual(JSON.parse(JSON.stringify(d)), antes,
  "acervo, narrativa, efeitos, receita ou fala se perderam na troca");
""")


def test_ui_tem_um_diretor_e_troca_origem_sem_recarregar_aba():
    fonte = FLUXO.read_text(encoding="utf-8")
    assert fonte.count("function renderDiretor()") == 1
    assert "Preencher meus cortes" in fonte
    assert "Sugerir montagem automática" in fonte
    assert "trocarCutOrigin(d" in fonte
    assert "renderMontar()" not in fonte[
        fonte.index('"Preencher meus cortes"') : fonte.index("function abaFala()")
    ]


def test_diretor_sempre_cria_ideia_irma_antes_de_plantar():
    fonte = FLUXO.read_text(encoding="utf-8")
    assert 'ui.botao("Criar ideia irmã"' in fonte
    assert "rodarDiretor(d, selCam, runner, prog, false)" not in fonte
    trecho = fonte[fonte.index("async function rodarDiretor") : fonte.index("function renderRefinar")]
    assert "irma = true;" in trecho
    assert trecho.index("await ponte.duplicarSeq") < trecho.index("aplicarClipsResolvendoMidias")


def test_previa_real_reusa_waveform_e_mostra_miniaturas_do_plano():
    harness = r"""
global.window = {};
global.document = {createElement:function(){return {style:{},appendChild:function(){}};},
  addEventListener:function(){}};
require(process.argv[1]);
const P = window.VIBE.previaDiretor;
const clips = {clips:[
  {orig:"F:/evento/A.mov", in:1.1, start:0},
  {orig:"F:/evento/B.mov", in:5.2, start:2},
  {orig:"F:/evento/A.mov", in:1.1, start:4}
]};
const catalogo = [
  {orig:"F:/evento/A.mov", in:1, out:3, spriteAbs:"F:/sprites/A.jpg", nome:"Entrada"},
  {orig:"F:/evento/B.mov", in:5, out:7, spriteAbs:"F:/sprites/B.jpg", nome:"Pista"}
];
console.log(JSON.stringify(P.miniaturasDoPlano(clips, catalogo, 6)));
"""
    proc = subprocess.run(
        ["node", "-e", harness, str(PREVIA)], cwd=RAIZ,
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr
    miniaturas = json.loads(proc.stdout.strip())
    assert [item["nome"] for item in miniaturas] == ["Entrada", "Pista"]
    fonte = PREVIA.read_text(encoding="utf-8")
    assert "VIBE.waveform.criar" in fonte
    assert "pv-miniaturas" in fonte


def test_capacidades_anteriores_continuam_no_mesmo_diretor():
    fonte = FLUXO.read_text(encoding="utf-8")
    som = (RAIZ / "extension-vibe" / "js" / "v4" / "som-ui.js").read_text(
        encoding="utf-8"
    )
    for capacidade in (
        "Minhas assinaturas — meu jeito medido",
        "Por regras (régua genérica)",
        "Narrativa — como o vídeo é contado",
        "Usar efeitos neste rascunho",
        "Papel da fala",
    ):
        assert capacidade in fonte
    # A spec de 06/ago removeu as quatro entradas enganosas, mas preserva as
    # capacidades no motor legado e dá nomes únicos às ações visíveis.
    for capacidade in (
        "Meus markers",
        "Grades da música",
        "Sugerir cortes pela música",
        "Marcar drop no playhead",
        "som-motor-legado",
        "VIBE.estacoes.montar",
    ):
        assert capacidade in som
