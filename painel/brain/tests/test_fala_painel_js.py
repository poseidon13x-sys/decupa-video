# -*- coding: utf-8 -*-
"""Contrato da Parte B: roteiro Manual e fiação da fala no painel CEP."""
import json
import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
MOSTRADOR_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fala_mostrador.js"
FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
INDEX = RAIZ / "extension-vibe" / "index4.html"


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


def test_manual_valida_teto_monta_roteiro_e_reordena_sem_mutar_selecao():
    resultado = _node(r"""
var blocos = [
  {src: "A.mov", in_s: 0, out_s: 2, palavras: [{word: "A", start: 0, end: 2}], texto: "A", destino: null},
  {src: "B.mov", in_s: 3, out_s: 4, palavras: [{word: "B", start: 3, end: 4}], texto: "B", destino: 8}
];
var reordenados = contexto.window.VIBE.falaReordenarBlocos(blocos, 1, 0);
var roteiro = contexto.window.VIBE.falaMontarRoteiro(reordenados, "12.5");
var erros = [];
[0, -1, "", "abc"].forEach(function (valor) {
  try { contexto.window.VIBE.falaNormalizarTeto(valor); }
  catch (e) { erros.push(String(e.message)); }
});
roteiro.blocos[0].texto = "mudou só a cópia";
console.log(JSON.stringify({
  teto: roteiro.teto_s,
  ordem: reordenados.map(function (b) { return b.src; }),
  original: blocos.map(function (b) { return b.src; }),
  originalTexto: reordenados[0].texto,
  favoritos: roteiro.favoritos,
  erros: erros.length
}));
""")

    assert resultado == {
        "teto": 12.5,
        "ordem": ["B.mov", "A.mov"],
        "original": ["A.mov", "B.mov"],
        "originalTexto": "B",
        "favoritos": [],
        "erros": 4,
    }


def test_argumento_da_fala_e_aditivo_e_so_entra_com_toggle_e_json():
    resultado = _node(r"""
var base = ["memoria.json", "pasta", "--modo", "batida"];
console.log(JSON.stringify({
  desligado: contexto.window.VIBE.falaArgumentosMontagem(base, false, "roteiro.json"),
  semJson: contexto.window.VIBE.falaArgumentosMontagem(base, true, ""),
  ligado: contexto.window.VIBE.falaArgumentosMontagem(base, true, "C:/tmp/roteiro.json"),
  base: base
}));
""")

    base = ["memoria.json", "pasta", "--modo", "batida"]
    assert resultado["desligado"] == base
    assert resultado["semJson"] == base
    assert resultado["base"] == base
    assert resultado["ligado"] == base + ["--roteiro-fala", "C:/tmp/roteiro.json"]


def test_redesenho_onda_palco_riscar_e_biblioteca_ouro():
    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    render = fluxo[fluxo.index("function renderFalaDiretor"):
                   fluxo.index("function renderDiretor")]

    # onda é o palco: blocos arrastáveis + ímã + aviso de pico
    assert "arraste os blocos" in render
    assert "fx-fala-bloco" in render
    assert "mousedown" in render
    assert "VIBE.falaFixar" in render
    assert "VIBE.falaSoltar" in render
    assert "VIBE.falaAvisoPico" in render
    assert "fx-fala-pico" in render
    assert "fixar na onda" in render
    assert "soltar" in render

    # editar palavras (toggle + riscar) por card, substituindo o modal
    assert "editar palavras" in render
    assert "VIBE.falaAlternarPalavra" in render
    assert "fx-fala-card" in render
    assert "fx-fala-palavra" in render
    assert "fx-fala-risc" in render

    # biblioteca ouro recolhível (âmbar ◇ + busca + [+usar]) separada do escolhido
    assert "Biblioteca de trechos ouro" in render
    assert "fx-fala-biblio" in render
    assert "◇" in render          # ◇ marcador da fonte ouro
    assert "buscar" in render
    assert "usar" in render

    # o modal antigo de escolher palavras morreu (o toggle assumiu)
    assert "Escolher as palavras" not in fluxo
    assert "abrirRecorteFala" in fluxo   # a função existe (substituto sem modal)


def test_selecao_de_frase_no_card_reusa_riscar_intervalo():
    # Parte 3: no modo "editar palavras" dá pra riscar um INTERVALO de palavras de
    # uma vez (1ª palavra marca início, última risca), reusando a pura
    # VIBE.falaRiscarIntervalo — sem perder o clique-1-palavra.
    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    card = fluxo[fluxo.index("function cardEscolhido"):
                 fluxo.index("function atualizarEscolhidos")]
    # o clique-1-palavra (toggle) continua vivo
    assert "VIBE.falaAlternarPalavra" in card
    # e agora há a seleção de intervalo reusando a função pura
    assert "VIBE.falaRiscarIntervalo" in card
    assert "riscar trecho" in card
    assert "_selIni" in card
    assert "_trecho" in card
    assert "fx-fala-sel" in card          # destaque visual do início da seleção
    assert "toque na 1ª palavra do trecho" in card
    assert "toque na última palavra do trecho para riscar tudo de uma vez" in card
    # guarda: não deixar riscar todas as palavras (reusa mantidas) também no trecho
    assert card.count("VIBE.falaPalavrasMantidas") >= 2


def test_take_fala_para_painel_nao_colapsa_em_palavra_gigante():
    # Parte 4: manifesto antigo sem word-level não vira mais 1 palavra gigante —
    # aproxima palavra a palavra e marca aprox.
    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    fn = fluxo[fluxo.index("function takeFalaParaPainel"):
               fluxo.index("function falasOuroParaPainel")]
    assert "VIBE.falaPalavrasAproximadas" in fn
    assert "aprox" in fn
    # o colapso antigo (uma palavra = texto inteiro) morreu
    assert "[{ word: texto" not in fn


def test_fiacao_da_fala_no_painel_regride_as_strings_criticas():
    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    index = INDEX.read_text(encoding="utf-8")

    assert index.index('js/v4/fala_mostrador.js') < index.index('js/v4/fluxo.js')
    # O liga/desliga da Fala (sentinela velha: `ui.toggle("Fala"`) virou um
    # seletor de 3 posições — Desligada · Camada · Espinha (fluxo.js,
    # `aplicarFalaPapel` + o `fxSeg` do campo «Papel da fala»).
    assert 'campoMontar("Papel da fala"' in fluxo
    assert '{ t: "Desligada", v: "off" }' in fluxo
    assert '{ t: "Camada", v: "camada" }' in fluxo
    assert '{ t: "Espinha", v: "espinha" }' in fluxo
    assert "diretorFala" in fluxo
    assert 'decuparFluxo(mont.host, "fala")' in fluxo
    assert 'ponte.gravarTmp("roteiro_fala_' in fluxo
    assert '"--roteiro-fala"' in fluxo
    assert "editarAplicarKeyframesVolume" in fluxo
    assert '"🤖 Automático (o sistema costura)"' in fluxo
    assert '"Regerar"' in fluxo
    assert '"⭐ Favoritar"' in fluxo
    assert '"Recuperar favorito "' in fluxo
    assert '"/editar/fala_auto_cli.py"' in fluxo
    assert "ex.ultimaJson" in fluxo
    assert "esta versão ainda não monta vídeos com fala" not in fluxo

    assert fluxo.count("VIBE.falaArgumentosMontagem(args, true, caminhoRoteiroFala)") == 1

    plantio = fluxo.index("var r = await aplicarClipsResolvendoMidias(alvoMont.id, alvoMont.nome, cj)")
    ducking = fluxo.index("await aplicarDuckingDoRascunho(cj, alvoDucking, alvoMont)")
    assert plantio < ducking
