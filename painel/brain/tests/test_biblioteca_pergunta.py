# -*- coding: utf-8 -*-
"""Item 1.1 do QA de 20/jul: guardar na biblioteca SUBSTITUÍA sem perguntar.

O caso do editor: FEIRA já está na biblioteca; ele guarda outra pasta e digita
"FEIRA" de novo — por engano, ou porque achou que ia somar. O painel mandava
`modo:"refazer"` fixo e 567 takes de curadoria viravam a decupagem nova, sem
pergunta e sem volta. Era o defeito mais grave do dia.

O conserto tem três partes, e cada uma tem teste aqui:

  1. o Python sabe RESPONDER "esse nome já existe?" sem escrever nada
     (`conferir`), usando a MESMA regra que a exportação usa pra decidir se
     substitui — é isso que os testes cobram, não o formato do caminho;
  2. antes de trocar, o manifesto anterior vira BACKUP recuperável;
  3. o painel pergunta — somar × refazer × outro nome — em vez de assumir.

Por que `conferir` mora no Python e não no painel: o alvo é
`<raiz>/<pasta_segura(nome)>/ACERVO_<slug(nome)>_manifest.json`, e slug é regra
do brain. "O painel NUNCA calcula slug" é contrato da casa (ponte.js:1467, e o
test_guardar_usa_a_ponte_e_nao_calcula_slug_no_painel cobra isso). Prever a
colisão no JS seria uma segunda cópia dessa regra, livre pra divergir em
silêncio — e divergir aqui significa não perguntar quando ia substituir.
"""
import json
import os
import re
import subprocess
import sys as _sys
from pathlib import Path

from brain import biblioteca as B

RAIZ_REPO = Path(__file__).resolve().parents[2]
V4 = RAIZ_REPO / "extension-vibe" / "js" / "v4"
PONTE_JS = V4 / "ponte.js"
TAKES_JS = V4 / "takes.js"
AJUSTES_JS = V4 / "ajustes.js"
FLUXO_JS = V4 / "fluxo.js"
UI_JS = V4 / "ui.js"
SCRIPT = os.path.join(os.path.dirname(os.path.abspath(B.__file__)), "biblioteca.py")


def _projeto(tmp_path, nome_pasta="trabalho", src="P1"):
    """Pasta de trabalho mínima e válida (manifesto com `pilha`, que o gerador de
    XML exige). `src` muda pra dar material DIFERENTE entre duas exportações."""
    pasta = tmp_path / nome_pasta
    (pasta / "sprites" / "takes").mkdir(parents=True)
    dados = {
        "sequencia": {"fps": 23.976023976024, "w": 3840, "h": 2160},
        "originais": {src: "F:/ev/%s.MOV" % src},
        "resolucoes": {"F:/ev/%s.MOV" % src: [3840, 2160]},
        "takes": [{"src": src, "in": 0, "out": 2, "pilha": "ouro",
                   "sprite": "sprites/takes/%s_0.0.jpg" % src}],
        "lixo": [],
    }
    (pasta / "DECUPADO_OURO_manifest.json").write_text(json.dumps(dados), encoding="utf-8")
    (pasta / "DECUPADO_OURO.xml").write_text("<xmeml/>", encoding="utf-8")
    (pasta / "sprites" / "takes" / ("%s_0.0.jpg" % src)).write_bytes(b"jpg")
    return pasta


# ---------------------------------------------------------------- 1) conferir

def test_conferir_nome_livre_nao_cria_nada_no_disco(tmp_path):
    """Perguntar não pode ter efeito colateral: o editor digita um nome pra ver
    se está livre e a biblioteca continua exatamente como estava."""
    raiz = tmp_path / "VIBE Acervos"

    r = B.conferir("FEIRA", str(raiz))

    assert r["existe"] is False
    assert not raiz.exists(), "conferir criou a raiz da biblioteca"


def test_conferir_nome_ocupado_devolve_o_tamanho_do_que_seria_perdido(tmp_path):
    """O modal fala em números ("já tem 567 takes"). Quem sabe a contagem é o
    manifesto que está lá — não o painel."""
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "VIBE Acervos"
    B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    r = B.conferir("FEIRA", str(raiz))

    assert r["existe"] is True
    assert r["takes"] == 1
    assert r["manifesto"].endswith("ACERVO_feira_manifest.json")


def test_conferir_e_exportar_concordam_sobre_o_que_e_substituir(tmp_path):
    """O TESTE QUE IMPORTA. `conferir` só serve pra decidir se pergunta; se ele
    discordar do `exportar`, o painel deixa de perguntar exatamente na hora em
    que ia substituir. Cobra a CONCORDÂNCIA, não o formato do caminho — assim o
    dia em que a regra de pasta/slug mudar, os dois lados mudam juntos ou este
    teste acusa."""
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "VIBE Acervos"

    # "CON" fica FORA: nome reservado do Windows estoura NotADirectoryError já na
    # exportação — defeito 2.1, cobrado por test_nome_reservado_do_windows_vira_
    # pasta_criavel em test_biblioteca_edge.py. Cobrá-lo aqui de novo faria este
    # teste ficar vermelho por um motivo que não é o dele.
    for nome in ("FEIRA", "feira", "FEIRA 2", "Mônica", "a/b", "  FEIRA  "):
        antes = B.conferir(nome, str(raiz))["existe"]
        depois = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", nome,
                            str(raiz))["substituiu"]
        assert antes == depois, (
            "conferir e exportar discordam em %r: conferir disse existe=%s e a "
            "exportação disse substituiu=%s" % (nome, antes, depois))
        # e agora que foi exportado, conferir tem que enxergar o mesmo alvo
        assert B.conferir(nome, str(raiz))["existe"] is True, nome


def test_conferir_com_manifesto_ilegivel_avisa_em_vez_de_dizer_que_esta_livre(tmp_path):
    """Manifesto quebrado no destino é o pior caso pra um "não existe": o editor
    seguiria sem pergunta e a exportação substituiria assim mesmo. Existe é
    verdade do ARQUIVO ESTAR LÁ; a contagem é que fica desconhecida."""
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "VIBE Acervos"
    r0 = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))
    Path(r0["manifesto"]).write_text("{ isto nao e json", encoding="utf-8")

    r = B.conferir("FEIRA", str(raiz))

    assert r["existe"] is True
    assert r.get("takes") in (None, 0)
    assert r.get("ilegivel") is True


# ------------------------------------------------------------------ 2) backup

def test_substituir_deixa_o_manifesto_anterior_recuperavel(tmp_path):
    """Pedido do editor no 1.1: "mais backup do manifesto anterior". Mesmo com a
    pergunta na frente, "refazer" continua sendo destrutivo — e o manifesto é o
    trabalho de curadoria inteiro (o XML é derivável dele)."""
    p1 = _projeto(tmp_path, "t1", src="P1")
    p2 = _projeto(tmp_path, "t2", src="P9")
    raiz = tmp_path / "VIBE Acervos"
    B.exportar(str(p1), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    r = B.exportar(str(p2), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz),
                   modo="refazer")

    assert r["substituiu"] is True
    bak = r.get("backup")
    assert bak and os.path.exists(bak), "não guardou o manifesto anterior"
    velho = json.loads(Path(bak).read_text(encoding="utf-8"))
    assert velho["takes"][0]["src"] == "P1", "o backup não é o acervo ANTERIOR"


def test_backup_nao_vira_um_acervo_fantasma_na_lista(tmp_path):
    """A listagem do painel pega tudo que casa ^ACERVO_.+_manifest\\.json$ na
    pasta. Um backup com esse nome apareceria como um SEGUNDO acervo na
    biblioteca — pior que não ter backup."""
    p1 = _projeto(tmp_path, "t1", src="P1")
    p2 = _projeto(tmp_path, "t2", src="P9")
    raiz = tmp_path / "VIBE Acervos"
    B.exportar(str(p1), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))
    r = B.exportar(str(p2), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    padrao = re.compile(r"^ACERVO_.+_manifest\.json$", re.I)
    achados = [n for n in os.listdir(os.path.dirname(r["manifesto"])) if padrao.match(n)]
    assert achados == ["ACERVO_feira_manifest.json"], achados


def test_primeira_exportacao_nao_inventa_backup(tmp_path):
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "VIBE Acervos"

    r = B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    assert r["substituiu"] is False
    assert not r.get("backup")


# --------------------------------------------------------------------- 3) CLI

def test_cli_conferir_responde_sem_pasta_nem_manifesto(tmp_path):
    """O painel pergunta ANTES de ter escolhido o que exportar — e antes de
    qualquer escrita. Exigir --pasta/--manifesto aqui seria pedir dado que a
    pergunta não tem."""
    pasta = _projeto(tmp_path)
    raiz = tmp_path / "VIBE Acervos"
    B.exportar(str(pasta), "DECUPADO_OURO_manifest.json", "FEIRA", str(raiz))

    r = subprocess.run([_sys.executable, SCRIPT, "--conferir",
                        "--nome", "FEIRA", "--raiz", str(raiz)],
                       capture_output=True, text=True, encoding="utf-8")

    assert r.returncode == 0, r.stderr
    linhas = [l for l in r.stdout.splitlines() if l.startswith("RESUMO ")]
    assert len(linhas) == 1, r.stdout
    resumo = json.loads(linhas[0][len("RESUMO "):])
    assert resumo["existe"] is True
    assert resumo["takes"] == 1


def test_cli_conferir_de_nome_livre_diz_que_nao_existe(tmp_path):
    r = subprocess.run([_sys.executable, SCRIPT, "--conferir",
                        "--nome", "AINDA NAO EXISTE",
                        "--raiz", str(tmp_path / "VIBE Acervos")],
                       capture_output=True, text=True, encoding="utf-8")

    assert r.returncode == 0, r.stderr
    resumo = json.loads([l for l in r.stdout.splitlines()
                         if l.startswith("RESUMO ")][0][len("RESUMO "):])
    assert resumo["existe"] is False


# ------------------------------------------------------------------ 4) painel

HARNESS = r"""
const assert = require("assert");
const fsReal = require("fs");
const pontePath = process.argv[1];
function norm(p) { return String(p).replace(/\\/g, "/").replace(/\/+$/, ""); }
const files = {}, dirs = {};
const fakeFs = {
  mkdirSync: function () {}, writeFileSync: function (p, d) { files[norm(p)] = String(d); },
  existsSync: function (p) { p = norm(p);
    return files.hasOwnProperty(p) || dirs.hasOwnProperty(p); },
  readFileSync: function (p) { p = norm(p);
    if (!files.hasOwnProperty(p)) { throw new Error("ENOENT " + p); } return files[p]; },
  copyFileSync: function () {}, renameSync: function () {}, unlinkSync: function () {},
  rmSync: function () {},
  readdirSync: function (p) { p = norm(p);
    if (!dirs.hasOwnProperty(p)) { throw new Error("ENOENT " + p); } return dirs[p].slice(); },
  statSync: function (p) { p = norm(p);
    const ehDir = dirs.hasOwnProperty(p);
    if (!ehDir && !files.hasOwnProperty(p)) { throw new Error("ENOENT " + p); }
    return { isDirectory: function () { return ehDir; },
      mtime: { getTime: function () { return 1700000000000; } }, size: 1 }; }
};
const lsStore = {};
const localStorage = {
  getItem: function (k) { return lsStore.hasOwnProperty(k) ? lsStore[k] : null; },
  setItem: function (k, v) { lsStore[k] = String(v); },
  removeItem: function (k) { delete lsStore[k]; },
  key: function (i) { return Object.keys(lsStore)[i] || null; },
  get length() { return Object.keys(lsStore).length; }
};
function join() { return Array.prototype.slice.call(arguments).join("/").replace(/\/+/g, "/"); }
const VIBE = {
  env: {fs: fakeFs, path: {}, isCEP: true, isMac: false,
    cep: {evalScript: function (s, cb) { setTimeout(function () { cb("__lixo__"); }, 1); }},
    join: join, os: {homedir: function () { return "C:/Users/dev"; }},
    dirname: function (p) { return norm(p).replace(/\/[^\/]+$/, ""); }},
  config: {TMP: "/tmp", JSX: "/jsx", BRAIN: "/brain", VENV_PY: "python",
    PY_MAIN: "py", PY_MAIN_ARGS: ["-3.12"]},
  estado: {dados: function () { return {}; }, patch: function () {}, definirProjeto: function () {}}
};
const window = {
  VIBE: VIBE, localStorage: localStorage,
  cep_node: {require: function () { return {execFileSync: function () { return "python\n"; },
    spawn: function () { throw new Error("sem spawn no teste"); }, exec: function () {},
    execSync: function () { return ""; }}; }},
  addEventListener: function () {}, confirm: function () { return true; }
};
window.window = window;
globalThis.window = window;
globalThis.localStorage = localStorage;
require("vm").runInThisContext(fsReal.readFileSync(pontePath, "utf8"), {filename: pontePath});
const ponte = VIBE.ponte;
"""


def _node(corpo):
    r = subprocess.run(["node", "-e", HARNESS + corpo, str(PONTE_JS)],
                       cwd=str(RAIZ_REPO), capture_output=True, text=True,
                       encoding="utf-8")
    assert r.returncode == 0, r.stdout + r.stderr
    return r.stdout


def test_ponte_expoe_conferir_na_biblioteca():
    src = PONTE_JS.read_text(encoding="utf-8")
    assert "conferirNaBiblioteca:" in src, "conferirNaBiblioteca não foi exportado em VIBE.ponte"


def test_conferir_manda_nome_e_raiz_pro_python_e_nao_calcula_nada_no_js():
    """A pergunta atravessa a ponte inteira: o JS só repassa o nome digitado e a
    raiz configurada, e devolve o que o brain respondeu."""
    _node(r"""
ponte.definirBibliotecaRaiz("E:/ACERVOS");
let visto = null;
ponte.rodarPython = function (script, args) {
  visto = {script: script, args: args};
  return Promise.resolve({resumo: {existe: true, takes: 567, nome: "FEIRA"}});
};
ponte.conferirNaBiblioteca("FEIRA").then(function (r) {
  assert.ok(/biblioteca\.py$/.test(visto.script), visto.script);
  assert.ok(visto.args.indexOf("--conferir") >= 0, "faltou --conferir: " + visto.args);
  assert.strictEqual(visto.args[visto.args.indexOf("--nome") + 1], "FEIRA");
  assert.strictEqual(visto.args[visto.args.indexOf("--raiz") + 1], "E:/ACERVOS");
  assert.strictEqual(r.existe, true);
  assert.strictEqual(r.takes, 567);
  process.exit(0);
}, function (e) { console.error(e && e.stack || e); process.exit(1); });
""")


def test_falha_da_conferencia_nao_pode_virar_um_livre_calado():
    """Se a pergunta falhar (Python quebrado, HD fora), responder "não existe"
    faria o painel seguir direto pro refazer — o exato defeito, agora com uma
    causa nova. Quem não sabe tem que DIZER que não sabe."""
    _node(r"""
ponte.rodarPython = function () { return Promise.reject(new Error("boom")); };
ponte.conferirNaBiblioteca("FEIRA").then(function (r) {
  assert.notStrictEqual(r.existe, false,
    "falha da conferência virou 'nome livre' — o painel não vai perguntar");
  assert.ok(r.incerto === true || r.erro, "a incerteza precisa de marcador: " + JSON.stringify(r));
  process.exit(0);
}, function () { process.exit(0); });   // rejeitar também é dizer que não sabe
""")


def test_modal_de_acervo_existente_oferece_as_tres_opcoes_do_editor():
    """O editor escolheu as três: somar, refazer, outro nome. "Outro nome" é a
    saída sem perda — e é a que falta quando o modal só tem ok/cancelar."""
    src = UI_JS.read_text(encoding="utf-8")
    assert "perguntarAcervoExistente" in src, \
        "o modal precisa morar em ui.js pra takes/ajustes/fluxo usarem UM só"
    assert "perguntarAcervoExistente:" in src, "não foi exportado em VIBE.ui"
    trecho = src[src.index("function perguntarAcervoExistente"):]
    for opcao in ('res("somar")', 'res("refazer")', 'res("outro")'):
        assert opcao in trecho, "o modal não resolve com %s" % opcao
    assert "outro nome" in trecho[:4000].lower(), "falta o botão de outro nome"


def test_guardar_pela_aba_takes_pergunta_antes_de_substituir():
    src = TAKES_JS.read_text(encoding="utf-8")
    assert 'guardarNaBiblioteca(pasta, mans[mans.length - 1], nome, "refazer")' not in src, \
        "takes.js ainda manda refazer FIXO — substitui 567 takes sem perguntar"
    assert "conferirNaBiblioteca(" in src, "takes.js não confere se o nome já existe"
    assert "perguntarAcervoExistente(" in src, "takes.js não abre o modal"


def test_guardar_pelos_ajustes_pergunta_antes_de_substituir():
    src = AJUSTES_JS.read_text(encoding="utf-8")
    assert 'nome, "refazer",' not in src, "ajustes.js ainda manda refazer FIXO"
    assert "conferirNaBiblioteca(" in src, "ajustes.js não confere se o nome já existe"
    assert "perguntarAcervoExistente(" in src, "ajustes.js não abre o modal"


def test_existe_um_modal_de_acervo_existente_so():
    """Três cópias do mesmo modal divergem — e a que divergir vira o caminho que
    não pergunta. O fluxo de decupagem já tinha o dele; passa a usar o comum."""
    corpos = 0
    for arq in (FLUXO_JS, TAKES_JS, AJUSTES_JS, UI_JS):
        corpos += len(re.findall(r"function perguntarAcervoExistente\b",
                                 arq.read_text(encoding="utf-8")))
    assert corpos == 1, "há %d definições de perguntarAcervoExistente" % corpos


def test_painel_continua_es5_estrito_depois_do_conserto():
    for arq in (PONTE_JS, TAKES_JS, AJUSTES_JS, UI_JS, FLUXO_JS):
        r = subprocess.run(["node", "--check", str(arq)], capture_output=True, text=True)
        assert r.returncode == 0, arq.name + ": " + r.stderr
        fonte = arq.read_text(encoding="utf-8")
        assert not re.search(r"=>", fonte), arq.name + " tem arrow function (ES5 quebra no CEP)"
        assert "const " not in fonte and "let " not in fonte, arq.name + " tem const/let"
