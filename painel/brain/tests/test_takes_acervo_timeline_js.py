# -*- coding: utf-8 -*-
"""Casador clipes da timeline <-> takes de todos os acervos (spec 2026-08-06).

Roda o modulo REAL do painel em Node (mesmo padrao dos demais test_*_js.py):
o preludio monta window/VIBE num vm e injeta clips+descritores de mentira.
Contrato puro - sem DOM, sem ponte, sem Premiere.
"""
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
MODULO = RAIZ / "extension-vibe" / "js" / "v4" / "takes-acervo-timeline.js"

PRELUDIO = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
// mesmo realm do harness (sem contexto isolado): deepStrictEqual compara
// prototipos, e um Array nascido em outro realm nunca seria "igual".
globalThis.window = {}; window.window = window;
vm.runInThisContext(fs.readFileSync(process.argv[1], "utf8"));
const M = window.VIBE.takesAcervoTimeline;
function acervo(nome, takes, extra) {
  const d = { id: "id_" + nome, nome: nome,
    manifesto: "C:/proj/" + nome + "_manifest.json", status: "ok",
    man: { sequencia: { fps: 30 }, originais: {}, proxies: {},
           takes: takes || [], lixo: [] } };
  return Object.assign(d, extra || {});
}
function takeMan(src, tIn, tOut, extra) {
  return Object.assign({ src: src, "in": tIn, out: tOut, pilha: "ouro" }, extra || {});
}
function clip(orig, srcIn, srcOut) {
  return { orig: orig, srcIn: srcIn, srcOut: srcOut,
           t0: 0, t1: srcOut - srcIn, track: 0 };
}
"""


def _node(script):
    r = subprocess.run(
        ["node", "-e", PRELUDIO + script, str(MODULO)],
        capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == 0, (r.stdout or "") + "\n" + (r.stderr or "")


def test_modulo_existe_e_exporta_contrato():
    _node(r"""
assert.strictEqual(typeof M.cruzar, "function");
assert.ok(M.CORTE_SOBREPOSICAO > 0 && M.CORTE_SOBREPOSICAO < 1);
""")


def test_sem_clipes_e_sem_acervos_legiveis_da_erro():
    _node(r"""
const vazio = M.cruzar([], [acervo("a", [])]);
assert.ok(vazio.erro, "sem clipes tem que dar erro");
const semAcervo = M.cruzar([clip("F:/m/C1.MP4", 0, 5)],
  [{ id: "x", nome: "quebrado", manifesto: "C:/p/x.json", status: "ilegivel", man: null }]);
assert.ok(semAcervo.erro, "zero acervos legiveis tem que dar erro");
assert.deepStrictEqual(semAcervo.acervosPulados, ["quebrado"]);
""")


def test_nivel1_exato_com_tolerancia_de_1_frame():
    _node(r"""
const a = acervo("praia", [takeMan("C1.MP4", 10, 20)]);
a.man.originais["C1.MP4"] = "F:/media/C1.MP4";
// 0.03s de folga a 30fps: dentro da tolerancia 1.1/30=0.0366
const r = M.cruzar([clip("F:/media/C1.MP4", 10.03, 19.98)], [a]);
assert.strictEqual(r.erro, null);
assert.strictEqual(r.vinculados.length, 1);
assert.deepStrictEqual(r.vinculados[0], {
  eventoIdOrigem: "id_praia", orig: "F:/media/C1.MP4",
  inFrame: 300, manifestoOrigem: "C:/proj/praia_manifest.json" });
assert.deepStrictEqual(r.porAcervo, { praia: 1 });
// fora da tolerancia E fora dos outros niveis: comeca 2s antes do take
const longe = M.cruzar([clip("F:/media/C1.MP4", 8, 9)], [a]);
assert.strictEqual(longe.vinculados.length, 0);
""")


def test_lixo_do_manifesto_tambem_casa():
    _node(r"""
const a = acervo("praia", []);
a.man.lixo = [takeMan("C2.MP4", 0, 4, { pilha: "lixo" })];
a.man.originais["C2.MP4"] = "F:/media/C2.MP4";
const r = M.cruzar([clip("F:/media/C2.MP4", 0, 4)], [a]);
assert.strictEqual(r.vinculados.length, 1);
""")


def test_nivel2_clipe_aparado_dentro_do_take_casa():
    _node(r"""
const a = acervo("show", [takeMan("C3.MP4", 10, 30)]);
a.man.originais["C3.MP4"] = "F:/media/C3.MP4";
const r = M.cruzar([clip("F:/media/C3.MP4", 14, 22)], [a]);
assert.strictEqual(r.vinculados.length, 1, "aparado dentro do take tem que casar");
assert.strictEqual(r.vinculados[0].inFrame, 300);
""")


def test_nivel3_sobreposicao_acima_do_corte_vincula():
    _node(r"""
const a = acervo("festa", [takeMan("C4.MP4", 10, 20)]);
a.man.originais["C4.MP4"] = "F:/media/C4.MP4";
// clipe 8..16: overlap 6s, menor lado = clipe (8s) -> 75% >= 50%
const r = M.cruzar([clip("F:/media/C4.MP4", 8, 16)], [a]);
assert.strictEqual(r.vinculados.length, 1);
""")


def test_clipe_esticado_cobre_dois_takes_vincula_os_dois():
    _node(r"""
const a = acervo("festa", [takeMan("C4.MP4", 10, 20), takeMan("C4.MP4", 20, 30)]);
a.man.originais["C4.MP4"] = "F:/media/C4.MP4";
const r = M.cruzar([clip("F:/media/C4.MP4", 12, 28)], [a]);
assert.strictEqual(r.vinculados.length, 2, "os dois takes cobertos entram");
""")


def test_sobreposicao_abaixo_do_corte_vira_quase_match_com_melhor_candidato():
    _node(r"""
const a = acervo("festa", [takeMan("C5.MP4", 10, 20), takeMan("C5.MP4", 30, 60)]);
a.man.originais["C5.MP4"] = "F:/media/C5.MP4";
// clipe 18..38: overlap take1 = 2/10 = 20%; take2 = 8/20 = 40% -> ambos < 50%
const r = M.cruzar([clip("F:/media/C5.MP4", 18, 38)], [a]);
assert.strictEqual(r.vinculados.length, 0);
assert.strictEqual(r.quase.length, 1);
assert.strictEqual(r.quase[0].ref.inFrame, 900, "melhor candidato = take2 (40%)");
assert.ok(Math.abs(r.quase[0].fracao - 0.4) < 0.01);
assert.strictEqual(typeof r.quase[0].chave, "string");
assert.strictEqual(r.semNada.length, 0);
""")


def test_dois_clipes_no_mesmo_take_geram_uma_referencia():
    _node(r"""
const a = acervo("casorio", [takeMan("C6.MP4", 0, 10)]);
a.man.originais["C6.MP4"] = "F:/media/C6.MP4";
const r = M.cruzar([clip("F:/media/C6.MP4", 0, 4), clip("F:/media/C6.MP4", 5, 9)], [a]);
assert.strictEqual(r.vinculados.length, 1, "mesmo take = 1 referencia");
""")


def test_take_presente_na_origem_e_no_derivado_deduplica():
    _node(r"""
const origem = acervo("bruto", [takeMan("C7.MP4", 0, 10)]);
origem.man.originais["C7.MP4"] = "F:/media/C7.MP4";
// derivado materializado: o take carrega _eventoIdOrigem/_manifestoOrigem
const derivado = acervo("curado", [takeMan("C7.MP4", 0, 10, {
  _eventoIdOrigem: "id_bruto",
  _manifestoOrigem: "C:/proj/bruto_manifest.json" })]);
derivado.man.originais["C7.MP4"] = "F:/media/C7.MP4";
const r = M.cruzar([clip("F:/media/C7.MP4", 0, 10)], [origem, derivado]);
assert.strictEqual(r.vinculados.length, 1, "origem x derivado = mesma identidade");
assert.strictEqual(r.vinculados[0].eventoIdOrigem, "id_bruto");
""")


def test_fallback_basename_unico_casa_niveis_1_e_2():
    _node(r"""
const a = acervo("antigo", [takeMan("C8.MP4", 5, 15)]);
a.man.originais["C8.MP4"] = "F:/media/C8.MP4";
// timeline aponta I: (drive trocou); janela exata -> casa
const r = M.cruzar([clip("I:/media/C8.MP4", 5, 15)], [a]);
assert.strictEqual(r.vinculados.length, 1, "basename unico + janela exata casa");
// mesma troca de drive mas so sobreposicao (nivel 3): NAO casa por basename
const r3 = M.cruzar([clip("I:/media/C8.MP4", 3, 12)], [a]);
assert.strictEqual(r3.vinculados.length, 0, "nivel 3 por basename e proibido");
""")


def test_fallback_basename_ambiguo_nao_casa():
    _node(r"""
const a = acervo("a", [takeMan("C9.MP4", 0, 10)]);
a.man.originais["C9.MP4"] = "F:/evento1/C9.MP4";
const b = acervo("b", [takeMan("C9.MP4", 0, 10)]);
b.man.originais["C9.MP4"] = "F:/evento2/C9.MP4";
const r = M.cruzar([clip("I:/outro/C9.MP4", 0, 10)], [a, b]);
assert.strictEqual(r.vinculados.length, 0, "dois caminhos com mesmo basename = ambiguo");
assert.strictEqual(r.semNada.length, 1);
""")


def test_acervo_de_fala_nao_vincula_e_gera_aviso():
    _node(r"""
// Movimento sobre Fala: manifesto inteiro carimbado origem_takes=fala
const falaAcv = acervo("entrevistas", [takeMan("F1.MP4", 0, 30)]);
falaAcv.man.origem_takes = "fala";
falaAcv.man.originais["F1.MP4"] = "F:/media/F1.MP4";
const r = M.cruzar([clip("F:/media/F1.MP4", 0, 30)], [falaAcv]);
assert.strictEqual(r.vinculados.length, 0, "take de fala nunca vincula");
assert.strictEqual(r.avisosFala.length, 1);
assert.strictEqual(r.semNada.length, 0);
""")


def test_fontes_de_fala_em_anotacoes_geram_aviso():
    _node(r"""
const a = acervo("imagem", [takeMan("C10.MP4", 0, 10)]);
a.man.originais["C10.MP4"] = "F:/media/C10.MP4";
a.man.anotacoes = { fala: { originais: { "F2.MP4": "F:/media/F2.MP4" }, takes: [] } };
const r = M.cruzar([clip("F:/media/F2.MP4", 0, 5)], [a]);
assert.strictEqual(r.vinculados.length, 0);
assert.strictEqual(r.avisosFala.length, 1, "arquivo que e fonte de fala avisa");
""")
