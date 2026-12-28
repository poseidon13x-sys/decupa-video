# -*- coding: utf-8 -*-
"""Honestidade: projeto aberto de DENTRO da pasta de cópias automáticas do
Premiere. Depois de um crash o editor reabre "o projeto" pela pasta Auto-Save
sem perceber; tudo o que ele fizer ali é descartável e o Premiere pode
sobrescrever. O painel calado é enganoso por omissão.

Contrato: a detecção é pura (só o caminho), tolerante a idioma e a barra
invertida, e CALADA quando não dá pra saber (caminho vazio = projeto não
salvo, nunca alarme falso)."""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
MOD = RAIZ / "extension-vibe" / "js" / "v4" / "projeto-autosave.js"
NAV_JS = (RAIZ / "extension-vibe" / "js" / "v4" / "nav.js")
INDEX = (RAIZ / "extension-vibe" / "index4.html")
CSS = (RAIZ / "extension-vibe" / "css" / "v4.css")

HARNESS = r"""
const assert = require("assert"); const fs = require("fs"); const vm = require("vm");
const VIBE = {}; const window = { VIBE: VIBE }; window.window = window; globalThis.window = window;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"), {filename: process.argv[1]});
const O = VIBE.projetoAutoSave;
const caso = process.argv[2];

if (caso === "conhecidos") {
  const dentro = [
    "F:/CASAMENTOS/Adobe Premiere Pro Auto-Save/festa.prproj",
    "F:\\CASAMENTOS\\Adobe Premiere Pro Auto-Save\\festa.prproj",
    "F:/CASAMENTOS/Auto-Save/festa.prproj",
    "F:/CASAMENTOS/Adobe Premiere Pro Salvamento automático/festa.prproj",
    "F:/CASAMENTOS/Adobe Premiere Pro Récupération automatique/festa.prproj",
    "F:/CASAMENTOS/Adobe Premiere Pro Guardado automático/festa.prproj",
    "F:/CASAMENTOS/Adobe Premiere Pro Automatisches Speichern/festa.prproj",
    "F:/CASAMENTOS/Adobe Premiere Pro Auto-Save/subpasta/festa.prproj"
  ];
  dentro.forEach(function (p) {
    assert.strictEqual(O.naPastaDeAutoSave(p), true, "deveria avisar: " + p);
  });
  console.log("OK");
} else if (caso === "caixa") {
  assert.strictEqual(O.naPastaDeAutoSave("f:/x/ADOBE PREMIERE PRO AUTO-SAVE/a.prproj"), true);
  assert.strictEqual(O.naPastaDeAutoSave("f:/x/adobe premiere pro auto-save/a.prproj"), true);
  assert.strictEqual(O.naPastaDeAutoSave("f:/x/Adobe Premiere Pro AUTO SAVE/a.prproj"), true);
  console.log("OK");
} else if (caso === "sem-falso-positivo") {
  const fora = [
    "F:/PROJETOS/auto-salvamento-do-cliente/x.prproj",
    "F:/PROJETOS/salvamento/x.prproj",
    "F:/PROJETOS/automatico/x.prproj",
    "F:/PROJETOS/BACKUP/x.prproj",
    "F:/PROJETOS/casamento/festa.prproj",
    "F:/PROJETOS/casamento/auto-save.prproj"
  ];
  fora.forEach(function (p) {
    assert.strictEqual(O.naPastaDeAutoSave(p), false, "nao pode avisar: " + p);
  });
  console.log("OK");
} else if (caso === "sem-caminho") {
  [null, undefined, "", "   ", 0, false].forEach(function (p) {
    assert.strictEqual(O.naPastaDeAutoSave(p), false, "sem caminho = sem aviso");
  });
  console.log("OK");
} else if (caso === "mensagem") {
  const t = O.AVISO;
  assert.strictEqual(typeof t, "string");
  assert.ok(t.indexOf("cópias automáticas") >= 0, "fala do que é a pasta, em português leigo");
  assert.ok(t.indexOf("pode se perder") >= 0, "diz o risco");
  assert.ok(t.indexOf("Salvar como") >= 0, "diz o gesto de saída");
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u2190-\u21FF\u2600-\u27BF]/u.test(t), "zero emoji na UI");
  console.log("OK");
}
"""


def _rodar(caso):
    out = subprocess.run(["node", "-e", HARNESS, "--", str(MOD), caso],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr
    assert "OK" in out.stdout


def test_reconhece_as_pastas_de_auto_save_conhecidas():
    _rodar("conhecidos")


def test_deteccao_ignora_maiusculas_e_minusculas():
    _rodar("caixa")


def test_pasta_parecida_do_editor_nao_vira_alarme_falso():
    _rodar("sem-falso-positivo")


def test_sem_caminho_o_painel_fica_calado():
    _rodar("sem-caminho")


def test_aviso_e_leigo_e_diz_o_que_fazer():
    _rodar("mensagem")


def test_modulo_novo_e_es5_estrito():
    src = MOD.read_text(encoding="utf-8")
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r" % proibido
    out = subprocess.run(["node", "--check", str(MOD)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_o_modulo_antes_do_consumidor():
    html = INDEX.read_text(encoding="utf-8")
    assert html.index("js/v4/projeto-autosave.js") < html.index("js/v4/nav.js")


def test_topo_do_painel_mostra_o_aviso_quando_o_projeto_esta_na_pasta():
    """O editor vê isso ao ABRIR o painel, junto do nome do projeto — e some
    sozinho quando ele salva em outro lugar (não é modal de uma vez só)."""
    src = NAV_JS.read_text(encoding="utf-8")
    assert "VIBE.projetoAutoSave" in src
    assert "naPastaDeAutoSave" in src
    assert "aviso-autosave" in src
    assert "ultimoPath" in src, "reaproveita o caminho que a ponte já ancorou"
    assert "alert(" not in src
    css = CSS.read_text(encoding="utf-8")
    assert ".aviso-autosave" in css
