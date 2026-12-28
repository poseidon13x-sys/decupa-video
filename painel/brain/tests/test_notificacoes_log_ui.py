"""Log de notificações (sino no topo) + consertos do modal de XML da montagem.

Pedido 2026-07-19: os toasts azuis somem em 3,2s antes do editor ler; guardar
um histórico acessível por um sino no topo. Junto, dois consertos do pipeline
de montagem que apareceram na validação ao vivo:
  - aviso ANTES de quantas vezes o Premiere vai abrir «Relatórios de tradução»
    (o FCPXML do speed ramp trava o painel até o OK);
  - foco final: a montagem termina trazendo a edição pra frente (não nos brutos).
"""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
UI = ROOT / "extension-vibe" / "js" / "v4" / "ui.js"
NAV = ROOT / "extension-vibe" / "js" / "v4" / "nav.js"
ICONS = ROOT / "extension-vibe" / "js" / "v4" / "icons.js"
FLUXO = ROOT / "extension-vibe" / "js" / "v4" / "fluxo.js"
CSS = ROOT / "extension-vibe" / "css" / "v4.css"
LIVRE = ROOT / "extension-vibe" / "js" / "v4" / "livre.js"
TAKES = ROOT / "extension-vibe" / "js" / "v4" / "takes.js"


def _regra_css(codigo: str, seletor: str) -> str:
    inicio = codigo.index(seletor)
    abre = codigo.index("{", inicio)
    return codigo[inicio:codigo.index("}", abre) + 1]


def test_store_de_notificacoes_puro_no_javascript_real():
    harness = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {};
const context = {
  window: { VIBE }, document: {}, console, Date, JSON, Object, Array, Number,
  String, Boolean, Math, RegExp, Error, isFinite, parseInt, parseFloat,
  setTimeout: () => 0, clearTimeout: () => {}
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context, {filename: process.argv[1]});
const ui = context.window.VIBE.ui;
assert.ok(ui, "VIBE.ui exposto");
assert.strictEqual(typeof ui.notifRegistrar, "function");

// começa vazio
assert.strictEqual(ui.notifLista().length, 0);
assert.strictEqual(ui.notifNaoVistos(), 0);

// registra 3 e guarda hora + tipo
ui.notifRegistrar("primeira", "ok");
ui.notifRegistrar("erro grave", "erro");
ui.notifRegistrar("um aviso", "info");
const lista = ui.notifLista();
assert.strictEqual(lista.length, 3);
// mais novo primeiro
assert.strictEqual(lista[0].msg, "um aviso");
assert.strictEqual(lista[2].msg, "primeira");
assert.strictEqual(lista[1].tipo, "erro");
assert.ok(lista[0].ts instanceof Date, "guarda o horário");
// não-vistos acumulam (é o badge)
assert.strictEqual(ui.notifNaoVistos(), 3);

// duplicata consecutiva idêntica vira ×N, sem encher a lista
ui.notifRegistrar("um aviso", "info");
ui.notifRegistrar("um aviso", "info");
const l2 = ui.notifLista();
assert.strictEqual(l2.length, 3, "duplicata consecutiva não cria item novo");
assert.strictEqual(l2[0].vezes, 3, "conta as repetições");

// visto zera o badge mas mantém o histórico
ui.notifVisto();
assert.strictEqual(ui.notifNaoVistos(), 0);
assert.strictEqual(ui.notifLista().length, 3);

// ouvinte é avisado quando algo muda (atualiza o badge ao vivo)
let chamou = 0;
ui.notifAoMudar(function () { chamou++; });
ui.notifRegistrar("nova", "ok");
assert.ok(chamou >= 1, "ouvinte notificado ao registrar");

// limpar esvazia tudo
ui.notifLimpar();
assert.strictEqual(ui.notifLista().length, 0);
assert.strictEqual(ui.notifNaoVistos(), 0);
"""
    subprocess.run(
        ["node", "-e", harness, str(UI)],
        cwd=ROOT, check=True, capture_output=True, text=True,
    )


def test_toast_alimenta_o_log():
    # o toast (que já existia) passa a registrar no log antes de mostrar
    js = UI.read_text(encoding="utf-8")
    assert "notifRegistrar(msg, tipo);" in js
    # a assinatura ganhou o 3º parâmetro (recusa com ação); quem chama com dois
    # continua tendo o toast de sempre
    assert "function toast(msg, tipo, opcoes)" in js
    # exports do store
    for nome in ["notifRegistrar:", "notifLista:", "notifNaoVistos:",
                 "notifVisto:", "notifLimpar:", "notifAoMudar:"]:
        assert nome in js, nome


def test_icone_sino_existe():
    js = ICONS.read_text(encoding="utf-8")
    assert "sino:" in js
    assert "M6 8a6 6 0 0 1 12 0" in js   # o path do sino (Lucide-style)


def test_sino_no_topbar_wiring():
    js = NAV.read_text(encoding="utf-8")
    # o sino entra no topbar, entre o logo e o ⚙
    assert "top.appendChild(montarSino());" in js
    assert "function montarSino()" in js
    assert 'icons.svg("sino"' in js
    # lê do store de VIBE.ui e zera o badge ao abrir
    assert "ui.notifLista" in js
    assert "ui.notifVisto" in js
    assert "ui.notifAoMudar" in js
    # partes visuais
    assert "sino-badge" in js
    assert "sino-painel" in js
    # clique fora fecha o painel
    assert 'sinoWrap.classList.contains("aberto")' in js


def test_superficies_flutuantes_sao_opacas_e_nao_deixam_texto_atravessar():
    css = CSS.read_text(encoding="utf-8")
    fluxo = FLUXO.read_text(encoding="utf-8")
    livre = LIVRE.read_text(encoding="utf-8")
    takes = TAKES.read_text(encoding="utf-8")

    assert "--bg-float:  #17171c;" in css
    assert "background: var(--bg-float)" in _regra_css(css, ".sino-painel")
    for seletor in (".toast-ok", ".toast-info", ".toast-erro"):
        regra = _regra_css(css, seletor)
        assert "background: #" in regra
        assert "background: rgba" not in regra

    assert "background:var(--bg-float,#1b1b1f)" in fluxo
    assert ".lvx-recusa" in livre and "background:var(--bg-float" in livre
    assert ".tk-fallback" in takes and "background:var(--bg-float" in takes


def test_fluxo_avisa_do_modal_de_traducao_e_traz_foco_no_fim():
    js = FLUXO.read_text(encoding="utf-8")
    # aviso ANTES: conta os eventos de ritmo e mostra no corpo da prévia
    assert "var avisoTraducao = ritmoPrevisto > 0" in js
    assert "Relatórios de tradução" in js
    # (02/08/2026: o aviso da trilha lida entrou logo depois, no mesmo corpo)
    assert "falaHtml + avisoTraducao + avisoTrilha," in js
    # foco final: reativa a edição montada como último passo
    assert "try { await ponte.ativarSeq(alvoMont); } catch (eFocoFim) {}" in js
    # a assinatura do motor não muda (é só UI/UX por cima)
    assert "async function rodarDiretor(d, selCam, runner, prog, irma)" in js
