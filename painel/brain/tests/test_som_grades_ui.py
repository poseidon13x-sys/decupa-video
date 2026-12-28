# -*- coding: utf-8 -*-
"""Lista de grades visível no modo Grades (spec 2026-08-06)."""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]


def _fluxo():
    return (RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js").read_text(encoding="utf-8")


def _ui():
    return (RAIZ / "extension-vibe" / "js" / "v4" / "som-ui.js").read_text(encoding="utf-8")


def test_fluxo_expoe_lista_de_grades():
    assert "renderListaGrades" in _fluxo()


def test_som_ui_consome_a_lista_no_modo_grades():
    ui = _ui()
    assert "renderListaGrades" in ui
    assert "+ Nova grade" in ui


def test_armar_regiao_existe():
    ui = _ui()
    assert "Montar por região" in ui
    assert "regiaoArmada" in ui
    fluxo = _fluxo()
    assert "regiaoDaCamada" in fluxo


def test_recorte_transitorio_ganhou_dono():
    css = (RAIZ / "extension-vibe" / "css" / "v4.css").read_text(encoding="utf-8")
    # o comentário deixa de prometer migração futura: registra que o Som é a
    # casa das grades e o recorte vale só pras sub-abas Fala/Diretor
    assert "Recorte transitório" not in css
    assert "recorte-diretor" in css  # as regras continuam (Fala/Diretor)


HARNESS_ADICAO = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const contexto = {window:{VIBE:{}}, console, JSON, Object, Array, Number, String,
  Math, Date, Error, RegExp, Boolean, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), contexto, {filename:process.argv[2]});
const store = contexto.window.VIBE.projectStore;

// leitura retro-compatível: projeto antigo com activeId único
const antigo = {soundtracks: {byId: {s1: {id: "s1", path: "F:/a.wav"}}, activeId: "s1"}};
const lidas = store.soundtracksAtivas(antigo);
// Array.from: a lista nasce DENTRO do vm (outro realm) — deepStrictEqual exige
// o mesmo prototype, então trazemos os ids pra cá antes de comparar.
assert.deepStrictEqual(Array.from(lidas, s => s.id), ["s1"]);

// decisão adicionar x substituir (pura, exposta pra teste)
const decidir = contexto.window.VIBE.gradeDecisao.decidirMusicaEscolhida;
// editando uma grade existente + música diferente => substituir (fluxo atual)
assert.strictEqual(decidir({editandoGradeId: "g1"},
  [{id: "g1", fonteAudio: "F:/a.wav"}], "F:/b.wav"), "substituir");
// assistente aberto SEM grade em edição + já existe grade de outra música => ADICIONAR
assert.strictEqual(decidir({editandoGradeId: null},
  [{id: "g1", fonteAudio: "F:/a.wav"}], "F:/b.wav"), "adicionar");
// mesma música da grade aberta => seguir normal (nem troca nem adiciona)
assert.strictEqual(decidir({editandoGradeId: "g1"},
  [{id: "g1", fonteAudio: "F:/a.wav"}], "F:/a.wav"), "mesma");
// MESMA música sem grade em edição (re-análise/retomada) => NÃO vira grade
// nova idêntica (regressão 17/08: re-analisar apagava recorte/BPM do editor)
assert.strictEqual(decidir({editandoGradeId: null, musica: {path: "F:/a.wav"}},
  [{id: "g1", fonteAudio: "F:/a.wav"}], "F:/a.wav"), "mesma");
// sem grade em edição e música NOVA => adicionar (multigrade)
assert.strictEqual(decidir({editandoGradeId: null, musica: {path: "F:/a.wav"}},
  [{id: "g1", fonteAudio: "F:/a.wav"}], "F:/b.wav"), "adicionar");
console.log("OK");
"""


def test_adicao_e_soundtracks_multiplos():
    r = subprocess.run(["node", "-e", HARNESS_ADICAO,
                        str(RAIZ / "extension-vibe" / "js" / "v4" / "project-store.js"),
                        str(RAIZ / "extension-vibe" / "js" / "v4" / "grade.js")],
                       cwd=RAIZ, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout


def test_reanalisar_preserva_recorte_e_estado():
    """P03 (2B): re-analisar relê a batida DIRETO (analisar_trilha) mantendo
    IN/OUT, BPM travado, drops e estado — nunca repassa por confirmarMusica,
    que pode abrir grade nova e sobrescrever o recorte pelo in/out do clipe."""
    g = (RAIZ / "extension-vibe" / "js" / "v4" / "grade.js").read_text(encoding="utf-8")
    ini = g.index("function reanalisarDoZero")
    fim = g.index("function aoTap")
    corpo = g[ini:fim]
    assert "confirmarMusica" not in corpo, \
        "re-analisar não pode passar pelo confirmarMusica (apaga recorte/BPM)"
    assert "analisar_trilha.py" in corpo and "--bpm-travado" in corpo
    assert "_aoAnalisar(sessao.st, a)" in corpo
    assert "temRecorteFeito" in g, \
        "confirmarMusica não pode sobrescrever recorte já arrastado"
