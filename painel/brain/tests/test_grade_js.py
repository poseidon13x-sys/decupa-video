# -*- coding: utf-8 -*-
"""grade.js: candidatos de BPM, regra de reancoragem e resumo leigo."""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
GRADE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "grade.js"
PORTAO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "portao.js"

HARNESS = r"""
const assert = require("assert");
global.window = {};
require(process.argv[1]);
require(process.argv[2]);
const G = window.VIBE.grade;

// caso real da formatura: detectado 93, verdadeiro 140
const cands = G._candidatosBpm(93);
const valores = cands.map(function (c) { return c.bpm; });
assert(valores.indexOf(140) >= 0, "140 (x1.5) precisa estar: " + valores);
assert(valores.indexOf(186) >= 0, "186 (x2) precisa estar");
assert(valores.indexOf(62) >= 0, "62 (x2/3) precisa estar");
assert(valores.every(function (b) { return b >= 60 && b <= 200; }), "faixa 60-200");
assert(new Set(valores).size === valores.length, "dedup");
assert(cands.some(function (c) { return c.detectado && c.bpm === 93; }));
assert(cands.length <= 6);

// regra de custo: multiplo exato = local; proporcao = reanalise travada
assert.strictEqual(G._precisaReanalise(93, 186), false);   // x2
assert.strictEqual(G._precisaReanalise(140, 70), false);   // /2
assert.strictEqual(G._precisaReanalise(93, 140), true);    // x1.5
assert.strictEqual(G._precisaReanalise(93, 100), true);    // digitado qualquer

// resumo leigo do passo 3
const r = G._resumoLeigo({ bpm: 140, primeira: 0.115, drops: [69.6], ateOndeTxt: "fim da música", durS: 251.4 });
assert(r.indexOf("140") >= 0 && r.indexOf("0,1") >= 0 && r.indexOf("1 drop") >= 0);

// máquina de estados do assistente
var st = G._novoEstado({ musicaBriefing: { path: "C:/m.mp3" } });
assert.strictEqual(st.passo, 1);
assert.strictEqual(st.musica.path, "C:/m.mp3");           // briefing pré-selecionado
st = G._aoAnalisar(st, { sugestao: 93, bpm_bruto: 92.91, fase_s: 0.115, dur_s: 251.45,
                         batida_confiavel: true, confianca_batida: 0.9,
                         drop_s: 69.613, secoes: {}, fills: [] });
assert.strictEqual(st.passo, 2);                          // auto-avança
assert.strictEqual(st.bpm, 93);
assert(Math.abs(st.drops[0] - 69.613) < 1e-9);            // drop detectado = sugestão editável
st = G._aoEscolherBpm(st, 186);                           // múltiplo exato: local
assert.strictEqual(st.bpm, 186);
assert.strictEqual(st.reanalisando, false);
st = G._aoEscolherBpm(st, 140);                           // proporção: pede reanálise
assert.strictEqual(st.reanalisando, true);
st = G._aoAnalisar(st, { sugestao: 140, fase_s: 0.118, dur_s: 251.45,
                         batida_confiavel: true, confianca_batida: 0.9 });
assert.strictEqual(st.bpm, 140);
assert.strictEqual(st.reanalisando, false);
st = G._aoMexerPrimeira(st, 0.5);
assert(Math.abs(st.primeira - 0.5) < 1e-9);
st = G._aoMexerDrop(st, 0, 70.0);
assert(Math.abs(st.drops[0] - 70.0) < 1e-9);
// análise falhou → passo 2 em modo manual com aviso
var st2 = G._novoEstado({});
st2 = G._aoFalhaAnalise(st2, "sem leitura");
assert.strictEqual(st2.passo, 2);
assert.strictEqual(st2.manual, true);
// camada final = contrato atual (mesmo shape do addPorMusica de hoje)
var cam = G._paraCamada(st, { startSeq: 3.0, inPoint: 0.0, dur: 251.45, nodeId: "n1", origemMusica: "briefing", path: "C:/m.mp3" });
assert.strictEqual(cam.bpm, 140);
assert(Math.abs(cam.primeiraBatida - (3.0 + 0.5)) < 1e-9);   // offset timeline + 1ª local
assert.strictEqual(cam.musica.offset_timeline, 3.0);
assert(Math.abs(cam.musica.drops[0] - 70.0) < 1e-9);
assert.strictEqual(typeof cam.musica.fase_s, "number");
assert.strictEqual(cam.fonteAudio, "C:/m.mp3");
console.log("OK");
"""


def _rodar():
    r = subprocess.run(["node", "-e", HARNESS, str(PORTAO_JS), str(GRADE_JS)],
                       capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout


def test_candidatos_reanalise_e_resumo():
    _rodar()


def test_gestos_unificados_sem_playhead_do_premiere():
    # 17/jul: uma ferramenta, uma régua — 1ª batida e drop marcam na posição da
    # pré-escuta DO PAINEL; o botão "pegar do playhead" (Premiere) morre.
    src = GRADE_JS.read_text(encoding="utf-8")
    assert "pegar do playhead" not in src
    assert "pegarPrimeiraDoPlayhead" not in src
    assert "editarPlayhead" not in src
    assert "marcar 1ª batida onde a música está" in src
    assert "marcarPrimeiraAgora" in src
    # o gesto do drop continua e agora tem irmão simétrico
    assert "marcar drop onde a música está" in src


def test_passo2_v2_hero_resumo_ajustes_finos_e_cta_unico():
    # mockup-contrato v2 (2026-07-17, commit 583107e): transporte em 1 linha
    # com a contagem à direita, BPM protagonista (gd-hero), resumo de 1 linha,
    # accordion "ajustes finos" FECHADO por padrão (estado só na sessão),
    # CTA único e links discretos. Nenhuma funcionalidade removida.
    src = GRADE_JS.read_text(encoding="utf-8")
    assert "gd-transporte" in src
    assert "luzinha = batida prevista" in src
    assert "gd-hero" in src
    assert "O BPM tá certo? ouça — não casou, troque:" in src
    assert "gd-resumo" in src
    assert "ajustes finos" in src
    assert "gd-finos" in src
    assert "finosAberto" in src
    assert "marcar aqui" in src
    assert "‹ trocar música" in src
    assert "re-analisar" in src
    # wp5e (26/08): o passo 3 virou «Guardar» — o CTA acompanhou
    assert "Continuar › guardar" in src
    assert "Continuar › aplicar" not in src
    # textos longos viraram micro-legendas
    assert "a luzinha pisca na batida PREVISTA" not in src
    assert "atualizam à medida que você ajusta" not in src
    # handlers atuais continuam, só realocados
    for fn in ("tocarPausar", "aoTap", "mostrarDigitarBpm", "marcarPrimeiraAgora",
               "marcarDropAgora", "reanalisarDoZero", "montarChipsDrops", "montarChipsAte"):
        assert fn in src, f"handler sumiu: {fn}"
    css = (RAIZ / "extension-vibe" / "css" / "v4.css").read_text(encoding="utf-8")
    for cls in (".gd-transporte", ".gd-direita", ".gd-hero", ".gd-resumo", ".gd-abrir",
                ".gd-finos", ".gd-rot", ".gd-cta", ".gd-links", ".gd-chip.ghost"):
        assert cls in css, f"v4.css sem {cls}"


def test_fluxo_delega_grade_pro_assistente():
    src = (RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js").read_text(encoding="utf-8")
    assert "Grade na batida" in src                       # botão único novo
    assert "VIBE.grade.abrir" in src                      # delega pro assistente
    assert "VIBE.fluxoGrade" in src                       # reuso exportado
    assert "Gerar grade" not in src                       # UI antiga morreu
    assert "Adicionar no playhead" not in src
    assert "function addPorMusica" not in src
    assert "function addPorPlayhead" not in src


def test_paineis_carregam_waveform_e_grade_antes_do_fluxo():
    # index.html é o painel v3 (main.js, sem módulos v4) — o contrato de ordem
    # dos scripts vale pro painel v4 de verdade: index4.html.
    html = (RAIZ / "extension-vibe" / "index4.html").read_text(encoding="utf-8")
    for mod in ("js/v4/waveform.js", "js/v4/grade.js"):
        assert mod in html, f"index4.html sem {mod}"
    assert html.index("js/v4/waveform.js") < html.index("js/v4/fluxo.js")
    assert html.index("js/v4/grade.js") < html.index("js/v4/fluxo.js")


def test_assistente_sobrevive_ao_redesenho_e_ctas_tem_caixa():
    # 17/jul (noite): o dono perdeu a tela do assistente no meio do caminho —
    # renderMontar global engolia o assistente; e 3 CTAs sem classe de família
    # renderizavam como texto pelado (var(--c) sem valor).
    src = GRADE_JS.read_text(encoding="utf-8")
    assert "function remontar" in src
    assert "ativa: function () { return !!sessao; }" in src
    fluxo = (RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js").read_text(encoding="utf-8")
    trecho = fluxo[fluxo.index("function renderMontar()"):fluxo.index("function renderMontar()") + 700]
    assert "VIBE.grade.remontar" in trecho
    css = (RAIZ / "extension-vibe" / "css" / "v4.css").read_text(encoding="utf-8")
    assert "var(--c, #2f7d46)" in css
    assert "var(--c-rgb, 47,125,70)" in css


# =====================================================================
#  MODO MANUAL (20/jul) — o caminho de fazer a grade "na mao"
#
#  Historia: o commit 87bca6a ("ui antiga morre") matou o bloco PREPARAR
#  inteiro junto com o addPorPlayhead. O assistente cobre o caso comum
#  (ler a batida da musica), mas nao cobre "eu ja sei o BPM, quero a grade
#  comecando exatamente AQUI". O editor precisou disso e fez gambiarra.
#
#  Volta como caminho SECUNDARIO: botao embaixo do principal. O assistente
#  continua sendo o botao de cima; a UI antiga (PREPARAR como caminho
#  padrao, addPorMusica/addPorPlayhead) permanece morta — ver o teste
#  test_fluxo_delega_grade_pro_assistente, que segue valendo.
# =====================================================================

FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"

HARNESS_MANUAL = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {
  estacoes: {}, views: {}, config: {PROJECT: "C:/proj"},
  ui: {}, icons: {}, estado: {}, fila: {}, proxyVigia: {}, briefing: {},
  env: {}, ponte: {CANCELADO: {}}
};
const context = {
  window: {VIBE}, document: {}, console, Promise, JSON, Object, Array, Number,
  String, Boolean, Math, Date, RegExp, Error, isFinite, parseInt, parseFloat,
  setTimeout: function () { return 0; }, clearTimeout: function () {},
  setInterval: function () { return 0; }, clearInterval: function () {}
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context, {filename: process.argv[1]});
const gm = context.window.VIBE.gradeManual;
assert.ok(gm, "VIBE.gradeManual precisa estar exposto pro teste");

// --- (c) a grade comeca A PARTIR DO PLAYHEAD -------------------------------
var e = gm.extra({ bpm: 128, playhead: 12.5, passo: 0.5, ateModo: "musica", fimAudio: 200 });
assert.strictEqual(e.bpm, 128);
assert.strictEqual(e.primeiraBatida, 12.5, "a 1a batida nasce no playhead");
assert.strictEqual(e.passo, 0.5);
assert.strictEqual(e.duracaoModo, "musica");
assert.strictEqual(e.duracaoValor, 0);
assert.strictEqual(e.musica.fim_timeline, 200, "teto = fim do audio da timeline");

// sem audio depois do playhead, "ate o fim da musica" nao tem teto: cai pra
// "proxima" (mesma regra do addPorPlayhead antigo) e NAO inventa musica
var semAudio = gm.extra({ bpm: 120, playhead: 30, ateModo: "musica", fimAudio: 0 });
assert.strictEqual(semAudio.duracaoModo, "proxima");
assert.ok(!semAudio.musica, "sem teto real nao existe objeto musica");

// audio que termina ANTES do playhead tambem nao serve de teto
var audioAtras = gm.extra({ bpm: 120, playhead: 30, ateModo: "musica", fimAudio: 10 });
assert.strictEqual(audioAtras.duracaoModo, "proxima");

// --- (a) duracao/passo que ELE define --------------------------------------
var dig = gm.extra({ bpm: 90, playhead: 0, passo: 4, ateModo: "digitada", ateSegundos: 45 });
assert.strictEqual(dig.duracaoModo, "digitada");
assert.strictEqual(dig.duracaoValor, 45);
assert.strictEqual(dig.passo, 4);

// "digitada" em branco/0 nao e uma duracao (mesma armadilha do fix M1 em
// regioes(): sem isso a grade nascia ate +5 min)
var vazio = gm.extra({ bpm: 90, playhead: 0, ateModo: "digitada", ateSegundos: 0 });
assert.strictEqual(vazio.duracaoModo, "proxima");
assert.strictEqual(vazio.duracaoValor, 0);

var prox = gm.extra({ bpm: 100, playhead: 5, ateModo: "proxima", fimAudio: 999 });
assert.strictEqual(prox.duracaoModo, "proxima");
assert.ok(!prox.musica, "'ate a proxima grade' nao carrega teto de musica");

// passo ausente cai no padrao (1 = a cada batida)
assert.strictEqual(gm.extra({ bpm: 120, playhead: 0, ateModo: "proxima" }).passo, 1);

// lixo no playhead nao vira NaN na regua
assert.strictEqual(gm.extra({ bpm: 120, playhead: "abc", ateModo: "proxima" }).primeiraBatida, 0);

// --- (b) BPM digitado a mao ------------------------------------------------
assert.strictEqual(gm.lerBpm("128"), 128);
assert.strictEqual(gm.lerBpm("123,5"), 123.5, "virgula e o separador que ele digita");
assert.strictEqual(gm.lerBpm("123.5"), 123.5);
assert.strictEqual(gm.lerBpm(""), 0);
assert.strictEqual(gm.lerBpm("abc"), 0);
assert.strictEqual(gm.lerBpm("-40"), 0, "BPM negativo nao existe");

// --- (b) BPM por TAP: o motor e o MESMO do assistente ----------------------
const G = context.window.VIBE.grade;
assert.strictEqual(typeof gm.tap, "function");
console.log("OK");
"""

HARNESS_TAP = r"""
const assert = require("assert");
global.window = {};
require(process.argv[1]);
const tap = window.VIBE.grade._tapPush;

// 5 batidas de meio segundo = 120 BPM
var taps = [], bpm = null, t0 = 1000000;
for (var i = 0; i < 5; i++) { bpm = tap(taps, t0 + i * 500); }
assert.strictEqual(bpm, 120, "500ms entre taps = 120 BPM, veio " + bpm);

// a primeira batida sozinha nao da BPM nenhum
var solo = [];
assert.strictEqual(tap(solo, 1), null);

// parou de bater por mais de 2,5s -> recomeca a contagem do zero
var reinicio = [];
tap(reinicio, 0); tap(reinicio, 500);
assert.strictEqual(tap(reinicio, 500 + 3000), null, "pausa longa zera o TAP");
assert.strictEqual(reinicio.length, 1);

// mediana ignora uma batida torta no meio
var torto = [], b = null, base = 0;
[0, 500, 1000, 1650, 2000, 2500].forEach(function (t) { b = tap(torto, t); });
assert.ok(b >= 110 && b <= 130, "uma batida torta nao derruba o BPM: " + b);
console.log("OK");
"""


def test_modo_manual_monta_a_camada_do_jeito_que_o_editor_pediu():
    r = subprocess.run(["node", "-e", HARNESS_MANUAL, str(FLUXO_JS)],
                       capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout


def test_tap_vira_bpm_com_o_motor_que_sobreviveu_no_assistente():
    r = subprocess.run(["node", "-e", HARNESS_TAP, str(GRADE_JS)],
                       capture_output=True, text=True, timeout=30)
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout


def test_botao_manual_fica_embaixo_do_principal_e_nao_o_substitui():
    src = FLUXO_JS.read_text(encoding="utf-8")
    bloco = src[src.index("function renderAddGrade()"):src.index("function abrirAssistenteGrade")]
    # o principal (assistente) continua sendo o CTA de cima, intocado
    assert "abrirAssistenteGrade(null)" in bloco
    assert "cta: true" in bloco
    # o manual entra DEPOIS dele, como caminho secundario
    assert bloco.index("abrirAssistenteGrade(null)") < bloco.index("Prefiro fazer na mão")
    assert "renderGradeManual" in bloco


def test_manual_tem_os_tres_controles_pedidos():
    src = FLUXO_JS.read_text(encoding="utf-8")
    bloco = src[src.index("function renderGradeManual()"):src.index("function criarGradeManual")]
    # (b) BPM digitado + TAP
    assert "Batidas por minuto (BPM)" in bloco
    assert "TAP" in bloco
    # (a) passo e duracao
    assert "Marcar a cada" in bloco
    assert "compasso (4 batidas)" in bloco
    assert "Até onde vai a grade" in bloco
    assert "quantos segundos eu digitar" in bloco
    # (c) o CTA diz que comeca no playhead
    assert "playhead" in bloco


def test_manual_reusa_o_motor_e_nao_reescreve_a_aplicacao():
    src = FLUXO_JS.read_text(encoding="utf-8")
    bloco = src[src.index("async function criarGradeManual"):src.index("function confirmarPosicao")]
    assert "editarPlayhead" in bloco          # le a posicao no Premiere
    assert "edicaoProntaPraGrade()" in bloco  # grade cai na EDICAO, nunca nos brutos
    assert "aplicarCamada(" in bloco          # mesma aplicacao do assistente (A5)
    assert "capturarIdentidadeProjeto()" in bloco
    # nao ressuscita o gerador proprio: quem planta markers segue sendo gerarGrid
    assert "editarGerarGrid" not in bloco


def test_o_modo_manual_nasce_fechado_de_verdade():
    """Armadilha real: NAO existe regra .hidden global no v4.css — cada
    componente declara a sua (.fq-host.hidden, .bf-host.hidden, .fx-adv.hidden).
    Sem a regra propria o caminho opcional renderiza sempre aberto e passa a
    competir com o botao principal, que e exatamente o que o 87bca6a matou."""
    src = FLUXO_JS.read_text(encoding="utf-8")
    assert '".fx-manual.hidden{display:none}"' in src
    bloco = src[src.index("function renderAddGrade()"):src.index("function abrirAssistenteGrade")]
    assert '"fx-manual hidden"' in bloco, "a caixa manual precisa nascer fechada"
