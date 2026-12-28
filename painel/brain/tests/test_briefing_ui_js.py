"""Testes da lógica pura da UI do briefing v4 no JavaScript real do painel."""

import subprocess
from pathlib import Path


RAIZ = Path(__file__).resolve().parents[2]
BRIEFING_UI_JS = RAIZ / "extension-vibe" / "js" / "v4" / "briefing-ui.js"


def test_ui_do_briefing_decide_cartao_chip_e_projeto_virgem():
    harness = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const contexto = {window:{VIBE:{}}, JSON, Object, Array, Number, String, Math, Promise};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
const ui = contexto.window.VIBE.briefingUI;

assert.strictEqual(ui.projetoVirgem({}), true);
assert.strictEqual(ui.projetoVirgem({identidade:{id:"p1"}, briefing:{adiado:true}}), true);
assert.strictEqual(ui.projetoVirgem({setup:{concluido:true}}), false);

let m = ui.modelo({}, {adiado:false}, ["tipoEvento", "musica", "falasMarcadas"]);
assert.strictEqual(m.mostrarCartao, true);
assert.strictEqual(m.mostrarChip, false);
assert.strictEqual(m.respondidas, 0);

m = ui.modelo({identidade:{id:"p1"}, briefing:{}}, {adiado:true}, ["musica", "falasMarcadas"]);
assert.strictEqual(m.mostrarCartao, false);
assert.strictEqual(m.mostrarChip, true);
assert.strictEqual(m.textoChip, "📋 briefing 1/3 — reabrir");

m = ui.modelo({setup:{concluido:true}}, {adiado:false}, ["musica"], true);
assert.strictEqual(m.mostrarCartao, true);
assert.strictEqual(m.mostrarChip, false);

m = ui.modelo({setup:{concluido:true}}, {adiado:true}, ["musica"], true);
assert.strictEqual(m.mostrarCartao, false);
assert.strictEqual(m.mostrarChip, true);

m = ui.modelo({setup:{concluido:true}}, {adiado:false}, ["musica"], false);
assert.strictEqual(m.mostrarCartao, false);
assert.strictEqual(m.mostrarChip, false);

m = ui.modelo({briefing:{}}, {adiado:true}, []);
assert.strictEqual(m.mostrarCartao, false);
assert.strictEqual(m.mostrarChip, false);
"""
    subprocess.run(
        ["node", "-e", harness, str(BRIEFING_UI_JS)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
    )


def test_briefing_completo_no_comecar_vira_resumo_rever():
    """Porta permanente (adendo 17/jul): completo não some — vira linha-resumo."""
    harness = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const contexto = {window:{VIBE:{}}, JSON, Object, Array, Number, String, Math, Promise};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
const ui = contexto.window.VIBE.briefingUI;

const completoComFalas = {adiado:false, tipoEvento:"formatura",
  musica:{path:"C:/m.wav", tipo:"arquivo"}, falasMarcadas:{referencia:"falas_marcadas"}};

// completo + na estação Começar → resumo visível (não hidden), sem cartão/chip
let m = ui.modelo({setup:{concluido:true}}, completoComFalas, [], true);
assert.strictEqual(m.mostrarResumo, true);
assert.strictEqual(m.mostrarCartao, false);
assert.strictEqual(m.mostrarChip, false);
assert.ok(m.textoResumo.indexOf("formatura") >= 0);
assert.ok(m.textoResumo.indexOf("música ✓") >= 0);
assert.ok(m.textoResumo.indexOf("falas ✓") >= 0);
assert.ok(m.textoResumo.indexOf("rever") >= 0);

// projeto sem falas → o resumo fala a verdade
m = ui.modelo({setup:{concluido:true}},
  {adiado:false, tipoEvento:"festa", musica:{path:"C:/m.wav"},
   falasMarcadas:{referencia:"projeto_sem_falas"}}, [], true);
assert.strictEqual(m.mostrarResumo, true);
assert.ok(m.textoResumo.indexOf("sem falas") >= 0);

// fora do Começar segue oculto como hoje
m = ui.modelo({setup:{concluido:true}}, completoComFalas, [], false);
assert.strictEqual(m.mostrarResumo, false);
assert.strictEqual(m.mostrarCartao, false);
assert.strictEqual(m.mostrarChip, false);

// incompleto continua cartão/chip — o resumo não rouba a cena
m = ui.modelo({setup:{concluido:true}}, {adiado:false}, ["musica"], true);
assert.strictEqual(m.mostrarResumo, false);
assert.strictEqual(m.mostrarCartao, true);
m = ui.modelo({setup:{concluido:true}}, {adiado:true}, ["musica"], true);
assert.strictEqual(m.mostrarResumo, false);
assert.strictEqual(m.mostrarChip, true);
"""
    subprocess.run(
        ["node", "-e", harness, str(BRIEFING_UI_JS)],
        cwd=RAIZ,
        check=True,
        capture_output=True,
        text=True,
    )


def test_render_do_briefing_esta_desligado():
    """Decisão do editor (31/07; conflito 10 da auditoria de 29/07: "nunca
    uso" — o cartão só poluía o Começar): o cartão/chip/resumo NÃO são mais
    pintados — o host fica sempre hidden. O módulo continua vivo: briefing.js
    segue a fonte única e as perguntas seguem INLINE nos pontos de uso
    (passo 3 do wizard e Decupar). modelo() permanece puro e exportado —
    religar é decisão de produto, não resgate arqueológico."""
    fonte = BRIEFING_UI_JS.read_text(encoding="utf-8")
    corpo = fonte[fonte.index("function render()"):fonte.index("function projetoPronto")]
    assert '"bf-host hidden"' in corpo
    assert "montarCartao(" not in corpo
    assert "montarChip(" not in corpo
    assert "montarResumo(" not in corpo
    # as perguntas continuam exportadas pros pontos de uso (fonte única R2)
    assert "perguntaMusica: perguntaMusica" in fonte
    assert "perguntaFalas: perguntaFalas" in fonte
    assert "modelo: modelo" in fonte
