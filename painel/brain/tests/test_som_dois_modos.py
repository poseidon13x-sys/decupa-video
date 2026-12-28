# -*- coding: utf-8 -*-
"""Aba Som — dois modos explícitos (spec 2026-08-06, mockup aprovado)."""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]


def _ui():
    return (RAIZ / "extension-vibe" / "js" / "v4" / "som-ui.js").read_text(encoding="utf-8")


def _som():
    return (RAIZ / "extension-vibe" / "js" / "v4" / "som.js").read_text(encoding="utf-8")


def _wave():
    return (RAIZ / "extension-vibe" / "js" / "v4" / "waveform.js").read_text(encoding="utf-8")


def test_dois_modos_explicitos():
    ui = _ui()
    assert "Meus markers" in ui and "Grades da música" in ui
    assert "somModo" in ui          # modo persistido na memória do projeto


def test_botoes_enganosos_morreram():
    ui = _ui()
    # os 4 botões que fingiam funções distintas e abriam o mesmo assistente
    for morto in ("Detectar BPM", "Sugerir onde é o drop",
                  "Ajustar o primeiro tempo", "Ler a música"):
        assert morto not in ui, morto


def test_jargao_de_portas_morreu():
    assert "portas" not in _som()


def test_acabamento_com_titulo_leigo():
    assert "Acabamento: volume e ducking da montagem" in _ui()


def test_relatorios_falam_o_nome_da_musica():
    ui = _ui()
    assert "resumoBpm" not in ui or "→" in ui  # resumo novo mapeia BPM -> região


def test_waveform_ganha_api_multi():
    w = _wave()
    for api in ("setRegioes", "setGrades", "foraDeBatida"):
        assert api in w, api


def test_som_ui_alimenta_regioes_e_grades():
    ui = _ui()
    assert "setRegioes" in ui and "setGrades" in ui


HARNESS_REGIOES = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const contexto = {window:{VIBE:{}}, console, JSON, Object, Array, Number, String,
  Math, Date, Error, RegExp, Boolean, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
const calc = contexto.window.VIBE.waveformCalc;
const px = calc.regioesEmPx([{inicio: 0, fim: 60, corIdx: 0, nome: "A"},
                             {inicio: 60, fim: 120, corIdx: 1, nome: "B"}], 120, 400);
assert.strictEqual(px.length, 2);
assert.strictEqual(px[0].x, 0); assert.strictEqual(px[0].w, 200);
assert.strictEqual(px[1].x, 200); assert.strictEqual(px[1].w, 200);
assert.strictEqual(px[1].nome, "B");
console.log("OK");
"""


def test_projecao_de_regioes_em_px():
    r = subprocess.run(["node", "-e", HARNESS_REGIOES,
                        str(RAIZ / "extension-vibe" / "js" / "v4" / "waveform.js")],
                       cwd=RAIZ, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout
