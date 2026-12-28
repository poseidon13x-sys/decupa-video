# -*- coding: utf-8 -*-
"""Núcleo puro do mostrador de fala executado no módulo JS real."""
import json
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
MOSTRADOR_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fala_mostrador.js"


def _node(snippet):
    harness = r"""
const fs = require("fs");
const vm = require("vm");
const contexto = {window: {VIBE: {}}, JSON, Object, Array, Number, String, Error, Math};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto,
  {filename: process.argv[1]});
""" + snippet
    resultado = subprocess.run(
        ["node", "-e", harness, str(MOSTRADOR_JS)],
        cwd=RAIZ, capture_output=True, text=True, encoding="utf-8", timeout=30,
    )
    assert resultado.returncode == 0, resultado.stderr
    return json.loads(resultado.stdout.strip().splitlines()[-1])


def test_selecao_vira_bloco_word_level_com_limites_e_texto_reais():
    bloco = _node(r"""
var take = {src: "Entrevista.mov", palavras: [
  {word: "ignorar", start: 0.0, end: 0.4},
  {word: "  fala", start: 0.5, end: 0.9},
  {word: "real  ", start: 1.0, end: 1.4},
  {word: "fim", start: 1.5, end: 1.8}
]};
console.log(JSON.stringify(contexto.window.VIBE.falaSelecaoParaBloco(take, 1, 2)));
""")

    assert bloco == {
        "src": "Entrevista.mov", "in_s": 0.5, "out_s": 1.4,
        "palavras": [
            {"word": "  fala", "start": 0.5, "end": 0.9},
            {"word": "real  ", "start": 1.0, "end": 1.4},
        ],
        "texto": "fala real", "destino": None,
    }


def test_contador_soma_duracoes_e_sela_estouro_true_e_false():
    contadores = _node(r"""
var base = {blocos: [{in_s: 1, out_s: 2.25}, {in_s: 5, out_s: 6.5}]};
var cabe = {teto_s: 2.75, blocos: base.blocos};
var estoura = {teto_s: 2.5, blocos: base.blocos};
console.log(JSON.stringify([
  contexto.window.VIBE.falaContador(cabe),
  contexto.window.VIBE.falaContador(estoura)
]));
""")

    assert contadores == [
        {"usado_s": 2.75, "teto_s": 2.75, "estouro": False},
        {"usado_s": 2.75, "teto_s": 2.5, "estouro": True},
    ]


def test_projecao_respeita_destinos_fluxo_contiguo_e_escala_em_pixels():
    janelas = _node(r"""
var roteiro = {blocos: [
  {in_s: 10, out_s: 12, texto: "A", destino: 2},
  {in_s: 20, out_s: 21, texto: "B", destino: null},
  {in_s: 30, out_s: 31, texto: "C", destino: 7}
]};
console.log(JSON.stringify(
  contexto.window.VIBE.falaProjetarJanelas(roteiro, 10, 200)
));
""")

    assert janelas == [
        {"x": 40, "w": 40, "texto": "A"},
        {"x": 80, "w": 20, "texto": "B"},
        {"x": 140, "w": 20, "texto": "C"},
    ]


def test_favoritos_empilham_geracoes_e_recuperam_copia_independente():
    resultado = _node(r"""
var inicial = {
  ligado: true, modo: "manual", teto_s: 5, seed: 0,
  blocos: [{src: "A.mov", in_s: 0, out_s: 1,
    palavras: [{word: "A", start: 0, end: 1}], texto: "A", destino: null}],
  favoritos: []
};
var primeiro = contexto.window.VIBE.falaFavoritarRoteiro(inicial);
var automatico = contexto.window.VIBE.falaAdotarRoteiro(primeiro, {
  teto_s: 3,
  blocos: [{src: "B.mov", in_s: 2, out_s: 3,
    palavras: [{word: "B", start: 2, end: 3}], texto: "B", destino: null}],
  favoritos: []
}, "automatico");
var segundo = contexto.window.VIBE.falaFavoritarRoteiro(automatico);
var recuperado = contexto.window.VIBE.falaRecuperarFavorito(segundo, 0);
recuperado.blocos[0].texto = "copia alterada";
console.log(JSON.stringify({
  modos: [inicial.modo, automatico.modo, recuperado.modo],
  quantidades: [inicial.favoritos.length, primeiro.favoritos.length,
    segundo.favoritos.length, recuperado.favoritos.length],
  textosFavoritos: segundo.favoritos.map(function (f) { return f.blocos[0].texto; }),
  recuperadoOriginal: segundo.favoritos[0].blocos[0].texto,
  tetoRecuperado: recuperado.teto_s
}));
""")

    assert resultado == {
        "modos": ["manual", "automatico", "automatico"],
        "quantidades": [0, 1, 2, 2],
        "textosFavoritos": ["A", "B"],
        "recuperadoOriginal": "A",
        "tetoRecuperado": 5,
    }


def test_riscar_desriscar_intervalo_e_derivar_das_mantidas():
    resultado = _node(r"""
var V = contexto.window.VIBE;
var bloco = {src: "E.mov", in_s: 1.0, out_s: 2.4, destino: null,
  texto: "um dois tres", palavras: [
    {word: "um", start: 1.0, end: 1.4},
    {word: "dois", start: 1.4, end: 2.0},
    {word: "tres", start: 2.0, end: 2.4}
  ]};
var riscado = V.falaAlternarPalavra(bloco, 1);
var mantidas = V.falaPalavrasMantidas(riscado).map(function (w) { return w.word; });
var runs = V.falaRunsMantidos(riscado);
var voltou = V.falaAlternarPalavra(riscado, 1);
var pontas = V.falaRiscarIntervalo(bloco, 0, 1);
console.log(JSON.stringify({
  texto: riscado.texto,
  mantidas: mantidas,
  in_s: riscado.in_s, out_s: riscado.out_s,
  dur: Math.round(V.falaDuracaoBloco(riscado) * 100) / 100,
  runs: runs.length,
  runTextos: runs.map(function (r) { return r.texto; }),
  voltouTexto: voltou.texto, voltouRuns: V.falaRunsMantidos(voltou).length,
  pontasTexto: pontas.texto, pontasIn: pontas.in_s,
  originalIntacto: bloco.palavras[1].fora === undefined
}));
""")

    assert resultado == {
        "texto": "um tres",
        "mantidas": ["um", "tres"],
        "in_s": 1.0, "out_s": 2.4,
        "dur": 0.8,
        "runs": 2,
        "runTextos": ["um", "tres"],
        "voltouTexto": "um dois tres", "voltouRuns": 1,
        "pontasTexto": "tres", "pontasIn": 2.0,
        "originalIntacto": True,
    }


def test_palavras_aproximadas_interpola_o_texto_e_marca_aprox():
    resultado = _node(r"""
var V = contexto.window.VIBE;
console.log(JSON.stringify({
  quatro: V.falaPalavrasAproximadas("um dois tres quatro", 0, 4),
  espacos: V.falaPalavrasAproximadas("  a   b  ", 2, 5).map(function (w) { return w.word; }),
  vazio: V.falaPalavrasAproximadas("", 0, 3),
  soVazio: V.falaPalavrasAproximadas("   ", 1, 2)
}));
""")

    assert resultado == {
        "quatro": [
            {"word": "um", "start": 0.0, "end": 1.0, "aprox": True},
            {"word": "dois", "start": 1.0, "end": 2.0, "aprox": True},
            {"word": "tres", "start": 2.0, "end": 3.0, "aprox": True},
            {"word": "quatro", "start": 3.0, "end": 4.0, "aprox": True},
        ],
        "espacos": ["a", "b"],
        "vazio": [],
        "soVazio": [],
    }


def test_ima_gruda_na_batida_dentro_da_tolerancia():
    resultado = _node(r"""
var V = contexto.window.VIBE;
console.log(JSON.stringify({
  perto: V.falaImaBatida(0.53, 120, 0, 0.25),
  meio: V.falaImaBatida(0.7, 120, 0, 0.25),
  longe: V.falaImaBatida(12.9, 120, 0, 0.05),
  semBpm: V.falaImaBatida(3.3, 0, 0, 0.25)
}));
""")

    assert resultado == {"perto": 0.5, "meio": 0.5, "longe": 12.9, "semBpm": 3.3}


def test_aviso_de_pico_sinaliza_e_sugere_respiro():
    resultado = _node(r"""
var V = contexto.window.VIBE;
var perto = V.falaAvisoPico(8.05, [8.0], 120, 0);
var longe = V.falaAvisoPico(6.0, [8.0], 120, 0);
console.log(JSON.stringify({
  pertoSobre: perto.sobrePico, pertoDrop: perto.drop, pertoSug: perto.sugestao,
  longeSobre: longe.sobrePico, longeSug: longe.sugestao
}));
""")

    assert resultado == {
        "pertoSobre": True, "pertoDrop": 8.0, "pertoSug": 8.5,
        "longeSobre": False, "longeSug": 6.0,
    }


def test_fixar_define_destino_com_ima_e_soltar_zera():
    resultado = _node(r"""
var V = contexto.window.VIBE;
var bloco = {src: "E.mov", in_s: 1.0, out_s: 2.0, destino: null,
  texto: "oi", palavras: [{word: "oi", start: 1.0, end: 2.0}]};
var fixado = V.falaFixar(bloco, 8.05, 120, 0, 0.25);
var solto = V.falaSoltar(fixado);
console.log(JSON.stringify({
  destino: fixado.destino,
  solto: solto.destino,
  originalIntacto: bloco.destino === null
}));
""")

    assert resultado == {"destino": 8.0, "solto": None, "originalIntacto": True}


def test_alternar_manual_e_automatico_preserva_o_mesmo_roteiro_de_montagem():
    resultado = _node(r"""
var estado = {
  modo: "manual", teto_s: 8,
  blocos: [{src: "fala.mov", in_s: 1, out_s: 2,
    palavras: [{word: "fala", start: 1, end: 2}], texto: "fala", destino: 4}],
  favoritos: []
};
var manual = contexto.window.VIBE.falaMontarRoteiro(
  estado.blocos, estado.teto_s, estado.favoritos);
var automatico = contexto.window.VIBE.falaDefinirModo(estado, "automatico");
var autoRoteiro = contexto.window.VIBE.falaMontarRoteiro(
  automatico.blocos, automatico.teto_s, automatico.favoritos);
var manualOutraVez = contexto.window.VIBE.falaDefinirModo(automatico, "manual");
console.log(JSON.stringify({
  modos: [estado.modo, automatico.modo, manualOutraVez.modo],
  iguais: JSON.stringify(manual) === JSON.stringify(autoRoteiro),
  original: estado.modo
}));
""")

    assert resultado == {
        "modos": ["manual", "automatico", "manual"],
        "iguais": True,
        "original": "manual",
    }
