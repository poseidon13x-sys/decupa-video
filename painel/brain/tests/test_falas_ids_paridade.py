# -*- coding: utf-8 -*-
"""FALAS — identidade estável do trecho: paridade JS <-> Python sobre os MESMOS
casos (`brain/tests/casos_id_trecho_fala.json`, o mesmo desenho de
`casos_runs_fala.json`). Spec 2026-08-26 §4.2 / D2."""
import json
import subprocess
from pathlib import Path

from brain.falas import ids

RAIZ = Path(__file__).resolve().parents[2]
FALA = RAIZ / "extension-vibe" / "js" / "v4" / "fala.js"
CASOS = RAIZ / "brain" / "tests" / "casos_id_trecho_fala.json"

HARNESS = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const contexto = {window:{VIBE:{}}, console, JSON, Object, Array, Number, String,
  Math, Date, Error, RegExp, Boolean, isFinite};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), contexto, {filename:process.argv[1]});
const F = contexto.window.VIBE.falaCompleta;
const d = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
for (const c of d.fnv1a32) {
  assert.strictEqual(F._fnv1a32(c.s), c.esperado, "fnv " + JSON.stringify(c.s));
}
for (const c of d.casos) {
  assert.strictEqual(F.normalizarTexto(c.texto), c.texto_normalizado, c.nome + " normalizarTexto");
  assert.strictEqual(F.fonteId(c.original), c.esperado_fonte, c.nome + " fonteId");
  assert.strictEqual(F.hashTexto(c.texto), c.esperado_hash, c.nome + " hashTexto");
  assert.strictEqual(F.idDoTrecho(c.esperado_fonte, c.texto, c.ordinal), c.esperado_id, c.nome + " id");
}
// `_hash` (o fnv por cima de caminho normalizado + minúsculas) continua o mesmo
// da identidade dos arquivos em manifestoDeArquivos
assert.strictEqual(F._hash("G:\\x\\A.MOV"), F._fnv1a32("g:/x/a.mov"));
console.log("OK");
"""


def _casos():
    return json.loads(CASOS.read_text(encoding="utf-8"))


def test_fnv1a32_bate_com_o_js():
    dados = _casos()
    assert len(dados["fnv1a32"]) >= 20
    for c in dados["fnv1a32"]:
        assert ids.fnv1a32(c["s"]) == c["esperado"], c["s"]
    r = subprocess.run(["node", "-e", HARNESS, str(FALA), str(CASOS)],
                       cwd=RAIZ, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    assert "OK" in r.stdout


def test_casos_compartilhados_de_id():
    dados = _casos()
    por_nome = {c["nome"]: c for c in dados["casos"]}
    for c in dados["casos"]:
        assert ids.normalizar_texto(c["texto"]) == c["texto_normalizado"], c["nome"]
        assert ids.fonte_id(c["original"]) == c["esperado_fonte"], c["nome"]
        assert ids.hash_texto(c["texto"]) == c["esperado_hash"], c["nome"]
        assert ids.id_do_trecho(c["esperado_fonte"], c["texto"], c["ordinal"]) == \
            "%s.%s.%d" % (c["esperado_fonte"], c["esperado_hash"], c["ordinal"]), c["nome"]
        assert ids.id_do_trecho(c["esperado_fonte"], c["texto"], c["ordinal"]) == c["esperado_id"]
    # acento/caixa/pontuação/espaços não mudam a identidade do texto
    assert por_nome["acento_caixa"]["esperado_hash"] == por_nome["mesmo_sem_acento"]["esperado_hash"]
    assert por_nome["pontuacao_e_espacos"]["esperado_hash"] == por_nome["barra_invertida"]["esperado_hash"]
    # barra invertida, caixa e barra dupla no meio: a MESMA fonte
    assert por_nome["barra_invertida"]["esperado_fonte"] == por_nome["caixa_do_caminho"]["esperado_fonte"]
    assert por_nome["barra_invertida"]["esperado_fonte"] == por_nome["barra_dupla_no_meio"]["esperado_fonte"]
    # UNC de barra invertida == UNC de barra normal (o // inicial é preservado)
    assert por_nome["unc"]["esperado_fonte"] == por_nome["unc_barra_normal"]["esperado_fonte"]
    # texto vazio tem hash do "" — nunca estoura
    assert por_nome["texto_vazio"]["esperado_hash"] == ids.fnv1a32("")
    # dois textos iguais na mesma fonte: ordinal .0/.1
    assert por_nome["segundo_obrigado"]["esperado_id"].endswith(".1")


def test_ids_dos_takes_ordena_pelo_in_e_numera_repeticoes():
    takes = [
        {"src": "C0001", "in": 30.0, "texto": "Obrigado."},   # 2º «obrigado» no tempo
        {"src": "C0001", "in": 10.0, "texto": "obrigado"},    # 1º
        {"src": "C0002", "in": 5.0, "texto": "obrigado"},     # outra fonte: .0
        {"src": "C0001", "in": 20.0, "texto": "outra frase"},
    ]
    fontes = {"C0001": "aaaa", "C0002": "bbbb"}
    lista = ids.ids_dos_takes(takes, fontes)
    h = ids.hash_texto("obrigado")
    assert lista[1] == "aaaa.%s.0" % h
    assert lista[0] == "aaaa.%s.1" % h
    assert lista[2] == "bbbb.%s.0" % h
    assert lista[3].startswith("aaaa.") and lista[3].endswith(".0")
    assert ids.fonte_do_id(lista[0]) == "aaaa"
