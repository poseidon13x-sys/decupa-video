# -*- coding: utf-8 -*-
"""FALAS — gates de repositório do lado do PAINEL (spec 2026-08-26 §4.3/§5.8,
plano Tasks 1.11/1.16/1.21) + PARIDADE JS ↔ Python da projeção do livro.

O comportamento dos módulos é testado em Node (`extension-vibe/tests/livro-falas-*`,
`fala-editor.test.js`, `takes-falas-*.test.js`). Aqui ficam só os pinos que o
pytest segura: ES5 estrito + `node --check` nos módulos novos, a ordem de carga
no `index4.html`, a ÚNICA costura em `takes.js`, o livro fora da memória do
projeto, nada de `innerHTML` com variável — e a projeção igual dos dois lados.
"""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from brain.falas import livro

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
INDEX = RAIZ / "extension-vibe" / "index4.html"
TAKES_JS = V4 / "takes.js"
FIX = RAIZ / "brain" / "tests" / "fixtures" / "falas"
MODULOS_NOVOS = ("livro-falas.js", "fala-editor.js", "takes-falas.js",
                 # Fala 2.0 (25/09): IA da fala, estado da conversa e a conversa na FALAS
                 "falas-ia.js", "falas-narrativa.js", "falas-narrativa-ui.js")


def _src(nome):
    return (V4 / nome).read_text(encoding="utf-8")


@pytest.mark.parametrize("nome", MODULOS_NOVOS)
def test_modulo_novo_e_es5_estrito(nome):
    src = _src(nome)
    for proibido in ("=>", "const ", "let ", "async ", "await ", "class ", "`"):
        assert proibido not in src, "ES5 estrito no painel: achou %r em %s" % (proibido, nome)
    out = subprocess.run(["node", "--check", str(V4 / nome)],
                         capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stdout + out.stderr


def test_index4_carrega_os_modulos_na_ordem_certa():
    html = INDEX.read_text(encoding="utf-8")
    pos = {n: html.index("js/v4/" + n) for n in
           ("fala.js", "livro-falas.js", "fala-editor.js", "fala-ui.js", "takes-resumo.js",
            "takes-falas.js", "takes.js", "nav.js")}
    assert pos["fala.js"] < pos["livro-falas.js"] < pos["fala-editor.js"] < pos["fala-ui.js"]
    assert pos["fala.js"] < pos["fala-ui.js"] < pos["nav.js"]
    assert pos["takes-resumo.js"] < pos["takes-falas.js"] < pos["takes.js"]


def test_index4_carrega_a_conversa_da_fala_entre_o_resumo_e_a_falas():
    """Fala 2.0 (25/09): falas-ia.js < falas-narrativa.js < falas-narrativa-ui.js,
    todos depois do takes-resumo.js e antes do takes-falas.js (que monta a conversa)."""
    html = INDEX.read_text(encoding="utf-8")
    ordem = ("takes-resumo.js", "falas-ia.js", "falas-narrativa.js", "falas-narrativa-ui.js",
             "takes-falas.js")
    pos = [html.index('src="js/v4/' + n + '"') for n in ordem]
    assert pos == sorted(pos), dict(zip(ordem, pos))
    for n in ordem[1:4]:
        assert html.count('src="js/v4/' + n + '"') == 1, n


def test_so_o_falas_ia_chama_rodar_python_nos_modulos_da_conversa():
    """rodarCli do falas-ia.js é o ÚNICO call site de ponte.rodarPython nos módulos novos."""
    assert _src("falas-ia.js").count("rodarPython(") == 1
    assert "rodarPython(" not in _src("falas-narrativa.js")
    assert "rodarPython(" not in _src("falas-narrativa-ui.js")


def test_a_unica_costura_em_takes_js_continua_sendo_montar_sub_aba():
    src = TAKES_JS.read_text(encoding="utf-8")
    assert "VIBE.takesResumo.montarSubAba" in src
    assert "takesFalas" not in src and "livroFalas" not in src, \
        "a aba FALAS entra pelo registro plugável, não por linha nova em takes.js"


def test_takes_falas_nao_importa_fala_ui_e_o_livro_nao_mora_na_memoria():
    assert "falaUI" not in _src("takes-falas.js")
    assert "fala-ui" not in _src("takes-falas.js")
    assert ".salvarMemoria(" not in _src("livro-falas.js")


@pytest.mark.parametrize("nome", MODULOS_NOVOS)
def test_nenhum_modulo_novo_faz_innerhtml_com_variavel(nome):
    src = _src(nome)
    for linha in src.splitlines():
        if "innerHTML" not in linha or "=" not in linha.split("innerHTML", 1)[1]:
            continue
        direita = linha.split("innerHTML", 1)[1].split("=", 1)[1].strip().rstrip(";")
        assert direita in ('""', "''"), "innerHTML com variável em %s: %s" % (nome, linha.strip())


HARNESS_PARIDADE = r"""
const fs = require("fs"), vm = require("vm"), path = require("path");
const V4 = process.argv[1], PASTA = process.argv[2].replace(/\\/g, "/"), MAN = process.argv[3].replace(/\\/g, "/");
const contexto = {window:{VIBE:{env:{fs, join:(...xs)=>xs.join("/"), dirname:(p)=>path.dirname(p)},
  ponte:{pastaTrabalho:()=>PASTA, lerMemoria:()=>({})}}}, console, JSON, Object, Array, Number, String,
  Math, Date, Error, RegExp, Boolean, isFinite, setTimeout, clearTimeout, process};
vm.createContext(contexto);
for (const nome of ["fala.js", "livro-falas.js"]) {
  vm.runInContext(fs.readFileSync(path.join(V4, nome), "utf8"), contexto, {filename: nome});
}
const L = contexto.window.VIBE.livroFalas;
const modo = process.argv[4];
if (modo === "publicar") { L.publicar({tipo: "lote", manifesto: MAN, lote: "L1"}); }
if (modo === "decidir") {
  const t = L.trechos()[Number(process.argv[5])];
  L.decidirLote([{id: t.id, patch: JSON.parse(process.argv[6]), ref: {"in": t["in"], out: t.out, texto: t.texto}}]);
}
const lista = L.trechos().map(t => ({id: t.id, textoEfetivo: t.textoEfetivo, runs: t.runs,
  duracaoAposCortes: t.duracaoAposCortes, pessoa: t.pessoa, pessoaId: t.pessoaId, escolhido: t.escolhido,
  ordem: t.ordem, pausas: t.pausas.map(p => [p.start, p.end, p.classe, p.cortada])}));
process.stdout.write(JSON.stringify(lista));
"""


def _lote(tmp_path):
    lote = tmp_path / "lotes" / "L1"
    (lote / "analise_fala" / "transcripts").mkdir(parents=True)
    shutil.copy(FIX / "manifesto_lote.json", lote / "DECUPADO_FALA_manifest.json")
    shutil.copy(FIX / "C0001.vad.json", lote / "analise_fala" / "transcripts" / "C0001.vad.json")
    return lote / "DECUPADO_FALA_manifest.json"


def _js(tmp_path, man, *args):
    r = subprocess.run(["node", "-e", HARNESS_PARIDADE, str(V4), str(tmp_path), str(man)] + list(args),
                       cwd=RAIZ, capture_output=True, text=True, timeout=120, encoding="utf-8")
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def _py(tmp_path):
    return [{"id": t["id"], "textoEfetivo": t["textoEfetivo"], "runs": t["runs"],
             "duracaoAposCortes": t["duracaoAposCortes"], "pessoa": t["pessoa"], "pessoaId": t["pessoaId"],
             "escolhido": t["escolhido"], "ordem": t["ordem"],
             "pausas": [[p["start"], p["end"], p["classe"], p["cortada"]] for p in t["pausas"]]}
            for t in livro.trechos(tmp_path)]


def _igual(a, b):
    assert len(a) == len(b)
    for x, y in zip(a, b):
        assert x["id"] == y["id"]
        for k in ("textoEfetivo", "pessoa", "pessoaId", "escolhido", "ordem", "pausas"):
            assert x[k] == y[k], (x["id"], k, x[k], y[k])
        assert abs(x["duracaoAposCortes"] - y["duracaoAposCortes"]) < 1e-6, x["id"]
        assert len(x["runs"]) == len(y["runs"]), x["id"]
        for ra, rb in zip(x["runs"], y["runs"]):
            assert abs(ra["in"] - rb["in"]) < 1e-6 and abs(ra["out"] - rb["out"]) < 1e-6, x["id"]
            assert ra["texto"] == rb["texto"], x["id"]


def test_projecao_js_bate_com_py(tmp_path):
    """O painel publica e projeta; o Python lê o MESMO livro e projeta igual —
    ids, texto efetivo, runs, duração, pessoas, pausas do VAD lazy."""
    man = _lote(tmp_path)
    js = _js(tmp_path, man, "publicar")
    py = _py(tmp_path)
    assert len(js) == 6
    _igual(js, py)
    # decisão gravada pelo JS (risco + pausa + escolha) lida igual pelo Python
    t0 = py[0]
    patch = json.dumps({"palavrasFora": [{"i": 5, "word": "éé", "start": 12.0 + 5 * 0.42}],
                        "pausasCortadas": [{"start": t0["pausas"][0][0], "end": t0["pausas"][0][1]}],
                        "escolhido": True, "ordem": 0, "folgaOut": 0.3})
    js = _js(tmp_path, man, "decidir", "0", patch)
    py = _py(tmp_path)
    assert js[0]["escolhido"] and len(js[0]["runs"]) == 3 and "éé" not in js[0]["textoEfetivo"]
    _igual(js, py)
    # decisão gravada pelo Python lida igual pelo JS
    t2 = livro.trechos(tmp_path)[2]
    livro.decidir(tmp_path, t2["id"], {"pausasCortadas": [dict(t2["pausas"][1])], "escolhido": True, "ordem": 1})
    livro.renomear_pessoa(tmp_path, t2["pessoaId"], "Noiva")
    _igual(_js(tmp_path, man, "ler"), _py(tmp_path))
    assert _js(tmp_path, man, "ler")[2]["pessoa"] == "Noiva"

# ---------------------------------------------------------------------------
# Fala 2.0 (25/09): paridade dos campos NOVOS da projeção com manifesto_lote_v2.json
# (unidades, variante, qualidade, eventos, motivoPilha, perfilLimpeza, fonteAsr,
# spriteAbs e as palavras com vicio/marcador). O pino antigo acima (v1) não muda.
HARNESS_PARIDADE_V2 = r"""
const fs = require("fs"), vm = require("vm"), path = require("path");
const V4 = process.argv[1], PASTA = process.argv[2].replace(/\\/g, "/");
const contexto = {window:{VIBE:{env:{fs, join:(...xs)=>xs.join("/"), dirname:(p)=>path.dirname(p)},
  ponte:{pastaTrabalho:()=>PASTA, lerMemoria:()=>({})}}}, console, JSON, Object, Array, Number, String,
  Math, Date, Error, RegExp, Boolean, isFinite, setTimeout, clearTimeout, process};
vm.createContext(contexto);
for (const nome of ["fala.js", "livro-falas.js"]) {
  vm.runInContext(fs.readFileSync(path.join(V4, nome), "utf8"), contexto, {filename: nome});
}
const L = contexto.window.VIBE.livroFalas;
if (process.argv[3] === "decidir") {
  const t = L.trechos()[Number(process.argv[4])];
  L.decidirLote([{id: t.id, patch: JSON.parse(process.argv[5]), ref: {"in": t["in"], out: t.out, texto: t.texto}}]);
}
process.stdout.write(JSON.stringify(L.trechos()));
"""

CAMPOS_V2 = ("id", "textoEfetivo", "pessoa", "pessoaId", "escolhido", "ordem", "duracaoAposCortes",
             "unidades", "variante", "qualidade", "eventos", "motivoPilha", "perfilLimpeza",
             "fonteAsr", "sprite", "spriteAbs", "palavras", "pausas", "runs", "pilha", "grupo",
             "audioId", "previewIn", "previewOut", "midia", "arquivo", "original", "fonteId",
             "entradaId", "in", "out", "duracao", "texto", "score", "motivo", "scoreFonte")


def _js_v2(pasta, *args):
    r = subprocess.run(["node", "-e", HARNESS_PARIDADE_V2, str(V4), str(pasta)] + list(args),
                       cwd=RAIZ, capture_output=True, text=True, timeout=120, encoding="utf-8")
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def _igual_v2(a, b, rotulo):
    assert len(a) == len(b), (rotulo, len(a), len(b))
    difs = []
    for x, y in zip(a, b):
        for k in CAMPOS_V2:
            vx, vy = x.get(k, "<ausente>"), y.get(k, "<ausente>")
            if isinstance(vx, float) or isinstance(vy, float):
                if vx is None or vy is None or abs(float(vx) - float(vy)) > 1e-6:
                    difs.append((x["id"], k, vx, vy))
            elif k == "runs":
                if len(vx) != len(vy) or any(abs(r1["in"] - r2["in"]) > 1e-6 or abs(r1["out"] - r2["out"]) > 1e-6
                                             or r1["texto"] != r2["texto"] for r1, r2 in zip(vx, vy)):
                    difs.append((x["id"], k, vx, vy))
            elif vx != vy:
                difs.append((x["id"], k, vx, vy))
    assert not difs, (rotulo, difs[:5])


def test_projecao_js_bate_com_py_nos_campos_da_fala_2(tmp_path):
    """Lote v2 (sem decisão, decisão do JS, decisão do Python) e um acervo com sprite
    relativo e absoluto: os campos novos da projeção saem iguais dos dois lados."""
    lote = tmp_path / "lotes" / "L2"
    (lote / "analise_fala" / "transcripts").mkdir(parents=True)
    shutil.copy(FIX / "manifesto_lote_v2.json", lote / "DECUPADO_FALA_manifest.json")
    livro.publicar(tmp_path, "lote", str(lote / "DECUPADO_FALA_manifest.json"), lote="L2", rotulo="v2")
    _igual_v2(_js_v2(tmp_path, "ler"), livro.trechos(tmp_path), "lote v2 sem decisão")
    t1 = livro.trechos(tmp_path)[1]
    i = next(k for k, w in enumerate(t1["palavras"]) if w.get("vicio_tipo") == "fragmento")
    patch = {"palavrasFora": [{"i": i, "word": t1["palavras"][i]["word"], "start": t1["palavras"][i]["start"]}],
             "escolhido": True, "ordem": 0, "folgaOut": 0.2}
    _js_v2(tmp_path, "decidir", "1", json.dumps(patch))
    _igual_v2(_js_v2(tmp_path, "ler"), livro.trechos(tmp_path), "lote v2 com decisão do JS")
    t0 = livro.trechos(tmp_path)[0]
    livro.decidir(tmp_path, t0["id"], {"pausasCortadas": [dict(t0["pausas"][0])], "escolhido": True, "ordem": 1})
    _igual_v2(_js_v2(tmp_path, "ler"), livro.trechos(tmp_path), "lote v2 com decisão do Python")
    ac_dir = tmp_path / "acervos" / "exemplo"
    ac_dir.mkdir(parents=True)
    doc = json.loads((FIX / "acervo_com_fala.json").read_text(encoding="utf-8"))
    fala = doc["anotacoes"]["fala"]
    fala["takes"][0]["sprite"] = "sprites/fala/DEP_3_0.jpg"
    fala["takes"][1]["sprite"] = "G:/sprites fixos/DEP_15.jpg"
    fala["limpeza"] = {"perfil": "limpo"}
    fala["asr"] = {"modo": "whisperx"}
    (ac_dir / "ACERVO_exemplo_manifest.json").write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
    livro.publicar(tmp_path, "acervo", str(ac_dir / "ACERVO_exemplo_manifest.json"), acervo="exemplo",
                   rotulo="exemplo")
    js = _js_v2(tmp_path, "ler")
    _igual_v2(js, livro.trechos(tmp_path), "lote v2 + acervo")
    ac = [t for t in js if t["entradaId"] == "acervo:exemplo"]
    assert [t["spriteAbs"] for t in ac] == [str(ac_dir / "sprites/fala/DEP_3_0.jpg").replace("\\", "/"),
                                            "G:/sprites fixos/DEP_15.jpg"]
    assert [t["perfilLimpeza"] for t in ac] == ["limpo", "limpo"]
    assert [t["fonteAsr"] for t in ac] == ["whisperx", "whisperx"]
