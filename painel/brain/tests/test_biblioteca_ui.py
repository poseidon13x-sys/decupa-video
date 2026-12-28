# -*- coding: utf-8 -*-
"""Contrato do painel pra biblioteca de acervos. Roda o ponte.js REAL no node
(mesmo harness de test_memoria_projeto_js.py), com um fs falso que sabe
diretórios — a listagem varre pastas, e o fake original devolvia [] sempre."""
import re
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
PONTE_JS = V4 / "ponte.js"

HARNESS = r"""
const assert = require("assert");
const fsReal = require("fs");
const vm = require("vm");
const pontePath = process.argv[1];

function norm(p) { return String(p).replace(/\\/g, "/").replace(/\/+$/, ""); }
const files = {};           // caminho -> conteudo
const dirs = {};            // caminho -> [nomes]
const fakeFs = {
  mkdirSync: function () {},
  existsSync: function (p) {
    p = norm(p);
    return Object.prototype.hasOwnProperty.call(files, p) ||
           Object.prototype.hasOwnProperty.call(dirs, p);
  },
  writeFileSync: function (p, d) { files[norm(p)] = String(d); },
  readFileSync: function (p) {
    p = norm(p);
    if (!Object.prototype.hasOwnProperty.call(files, p)) { throw new Error("ENOENT " + p); }
    return files[p];
  },
  copyFileSync: function () {}, renameSync: function () {}, unlinkSync: function () {},
  rmSync: function () {},
  readdirSync: function (p) {
    p = norm(p);
    if (!Object.prototype.hasOwnProperty.call(dirs, p)) { throw new Error("ENOENT " + p); }
    return dirs[p].slice();
  },
  statSync: function (p) {
    p = norm(p);
    const ehDir = Object.prototype.hasOwnProperty.call(dirs, p);
    if (!ehDir && !Object.prototype.hasOwnProperty.call(files, p)) { throw new Error("ENOENT " + p); }
    return { isDirectory: function () { return ehDir; },
      mtime: { getTime: function () { return 1700000000000; } }, size: 1 };
  }
};
const fakeCep = { evalScript: function (s, cb) { setTimeout(function () { cb("__lixo__"); }, 1); } };
const lsStore = {};
const localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
  setItem: function (k, v) { lsStore[k] = String(v); },
  removeItem: function (k) { delete lsStore[k]; },
  key: function (i) { return Object.keys(lsStore)[i] || null; },
  get length() { return Object.keys(lsStore).length; }
};
function join() { return Array.prototype.slice.call(arguments).join("/").replace(/\/+/g, "/"); }
const VIBE = {
  env: {fs: fakeFs, path: {}, isCEP: true, isMac: false, cep: fakeCep, join: join,
    os: {homedir: function () { return "C:/Users/dev"; }},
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
// MESMA realm do teste, de propósito. Com vm.createContext o ponte.js ganharia
// intrínsecos próprios: um [] criado lá dentro tem outro Array.prototype e
// assert.deepStrictEqual reprova duas listas idênticas (ERR_ASSERTION com
// actual e expected iguais na tela). O ponte.js é uma IIFE e só depende de
// window/localStorage globais, então rodar aqui não vaza nada.
globalThis.window = window;
globalThis.localStorage = localStorage;
vm.runInThisContext(fsReal.readFileSync(pontePath, "utf8"), {filename: pontePath});
const ponte = VIBE.ponte;
"""


def _rodar(corpo):
    r = subprocess.run(["node", "-e", HARNESS + corpo, str(PONTE_JS)],
                       cwd=str(RAIZ), capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
    return r.stdout


def test_raiz_da_biblioteca_e_global_e_nao_por_projeto():
    """Pedido do editor (20/jul): "a lista de decupagens não é global? quero que
    ele sempre leia da pasta padrão". Guardar a raiz no vibe_projeto.json daria
    uma biblioteca por projeto — apontar o HD externo num projeto e o próximo
    voltar pro padrão com a lista vazia, sem avisar."""
    _rodar(r"""
// nada configurado -> pasta padrao
assert.strictEqual(ponte.bibliotecaRaiz(), ponte.bibliotecaRaizPadrao());

// troca a raiz: grava no armazenamento GLOBAL, nao na memoria do projeto
let salvouNaMemoria = false;
ponte.salvarMemoria = function () { salvouNaMemoria = true; return {}; };
ponte.definirBibliotecaRaiz("E:/ACERVOS");
assert.strictEqual(salvouNaMemoria, false, "a raiz nao pode passar pela memoria do projeto");
assert.strictEqual(ponte.bibliotecaRaiz(), "E:/ACERVOS");
assert.ok(lsStore["vibe.biblioteca.raiz"], "a raiz mora no armazenamento global");

// vazio volta pro padrao
ponte.definirBibliotecaRaiz("");
assert.strictEqual(ponte.bibliotecaRaiz(), ponte.bibliotecaRaizPadrao());
""")


def test_ajustes_nao_grava_a_raiz_na_memoria_do_projeto():
    src = AJUSTES_JS.read_text(encoding="utf-8")
    assert "definirBibliotecaRaiz(" in src
    assert "salvarMemoria({ biblioteca:" not in src


def test_raiz_padrao_da_biblioteca_e_documents_vibe_acervos():
    _rodar(r"""
assert.strictEqual(ponte.bibliotecaRaiz(), "C:/Users/dev/Documents/DECUPA.VIDEO Acervos");
""")


def test_lista_um_acervo_por_pasta_com_nome_de_exibicao_e_contagem():
    _rodar(r"""
const R = "C:/Users/dev/Documents/DECUPA.VIDEO Acervos";
dirs[R] = ["ALFA", "FEIRA", "vazia"];
dirs[R + "/FEIRA"] = ["ACERVO_feira_manifest.json", "ACERVO_feira.xml", "sprites"];
dirs[R + "/ALFA"] = ["ACERVO_alfa_manifest.json"];
dirs[R + "/vazia"] = ["leiame.txt"];
files[R + "/FEIRA/ACERVO_feira_manifest.json"] =
  JSON.stringify({acervo_nome: "FEIRA", takes: [{src: "a"}, {src: "b"}], lixo: [{src: "c"}]});
files[R + "/ALFA/ACERVO_alfa_manifest.json"] =
  JSON.stringify({takes: [{src: "x"}], lixo: []});

const lista = ponte.listarBiblioteca();
assert.strictEqual(lista.length, 2);
// sem acervo_nome no arquivo, o nome cai no slug do proprio manifesto
assert.strictEqual(lista[0].nome, "alfa");
assert.strictEqual(lista[1].nome, "FEIRA");
assert.strictEqual(lista[1].takes, 2);
assert.strictEqual(lista[1].lixo, 1);
assert.strictEqual(lista[1].manifesto, R + "/FEIRA/ACERVO_feira_manifest.json");
""")


def test_biblioteca_em_disco_desconectado_nao_estoura():
    _rodar(r"""
const est = ponte.bibliotecaEstado();
assert.strictEqual(est.acessivel, false);
assert.deepStrictEqual(est.acervos, []);
assert.ok(est.raiz.indexOf("DECUPA.VIDEO Acervos") > 0);
""")


def test_manifesto_ilegivel_e_pulado_sem_derrubar_a_lista():
    _rodar(r"""
const R = "C:/Users/dev/Documents/DECUPA.VIDEO Acervos";
dirs[R] = ["BOM", "PODRE"];
dirs[R + "/BOM"] = ["ACERVO_bom_manifest.json"];
dirs[R + "/PODRE"] = ["ACERVO_podre_manifest.json"];
files[R + "/BOM/ACERVO_bom_manifest.json"] = JSON.stringify({acervo_nome: "BOM", takes: [{src: "a"}]});
files[R + "/PODRE/ACERVO_podre_manifest.json"] = "{ isto nao e json";

const lista = ponte.listarBiblioteca();
assert.strictEqual(lista.length, 2);        // aparece, mas com contagem zero
const podre = lista.filter(function (a) { return a.nome === "podre"; })[0];
assert.strictEqual(podre.takes, 0);
""")


def test_ponte_expoe_a_api_da_biblioteca():
    src = PONTE_JS.read_text(encoding="utf-8")
    for nome in ("bibliotecaRaiz", "listarBiblioteca", "bibliotecaEstado", "guardarNaBiblioteca"):
        assert nome + ":" in src, nome + " não foi exportado em VIBE.ponte"


def test_painel_continua_es5_estrito():
    for arq in ("ponte.js", "takes.js", "ajustes.js"):
        caminho = V4 / arq
        r = subprocess.run(["node", "--check", str(caminho)], capture_output=True, text=True)
        assert r.returncode == 0, arq + ": " + r.stderr
        fonte = caminho.read_text(encoding="utf-8")
        assert not re.search(r"=>", fonte), arq + " tem arrow function (ES5 quebra no CEP)"
        assert "const " not in fonte and "let " not in fonte, arq + " tem const/let"


def test_pares_de_proxy_saem_do_manifesto_de_decupagem():
    _rodar(r"""
files["F:/ev/Proxies/P1_Proxy.mov"] = "bin";
files["F:/ev/Proxies/P2_Proxy.mov"] = "bin";
const r = ponte._paresDeProxy({
  originais: {P1: "F:/ev/P1.MOV", P2: "F:/ev/P2.MOV", P3: "F:/ev/P3.MOV"},
  proxies:   {P1: "F:/ev/Proxies/P1_Proxy.mov", P2: "F:/ev/Proxies/P2_Proxy.mov",
              P3: "F:/ev/Proxies/P3_Proxy.mov"}
});
assert.strictEqual(r.pares.length, 2);
assert.strictEqual(r.pares[0].original, "F:/ev/P1.MOV");
assert.strictEqual(r.pares[0].proxy, "F:/ev/Proxies/P1_Proxy.mov");
// P3 tem entrada no manifesto mas o arquivo sumiu do disco -> vai pro aviso,
// nunca some em silencio (pedido explicito do editor)
assert.deepStrictEqual(r.faltando, ["P3"]);
""")


def test_original_sem_proxy_nao_entra_nem_como_falha_de_proxy():
    _rodar(r"""
const r = ponte._paresDeProxy({originais: {P1: "F:/ev/P1.MOV"}, proxies: {}});
assert.strictEqual(r.pares.length, 0);
assert.deepStrictEqual(r.faltando, []);
""")


def test_manifesto_de_coleta_nao_e_mais_confundido_com_o_de_decupagem():
    """A armadilha antiga: ponte.anexarProxies(manifest) esperava manifest.clipes e
    devolvia vazio EM SILÊNCIO com um manifesto de decupagem."""
    src = PONTE_JS.read_text(encoding="utf-8")
    assert "function anexarProxiesDaColeta" in src
    assert "function anexarProxiesDoManifesto" in src
    assert "function anexarProxies(" not in src


def test_resultado_do_attach_e_lido_do_retorno_do_jsx():
    src = PONTE_JS.read_text(encoding="utf-8")
    assert "anexados=" in src        # "OK: proxies anexados=X de Y tentativas"


def test_nenhum_chamador_antigo_de_anexar_proxies_ficou_pendurado():
    """Chamador esquecido no nome velho quebraria o wizard de proxy em silêncio."""
    for arq in V4.glob("*.js"):
        fonte = arq.read_text(encoding="utf-8")
        assert not re.search(r"\banexarProxies\s*\(", fonte), \
            arq.name + " ainda chama anexarProxies() pelo nome velho"
        assert not re.search(r"\.anexarProxies\b", fonte), \
            arq.name + " ainda referencia ponte.anexarProxies"


COLETAR_JSX = RAIZ / "jsx" / "coletar.jsx"


def test_subbin_usa_o_nome_do_acervo_quando_vem_um():
    src = COLETAR_JSX.read_text(encoding="utf-8")
    assert "$.global.importarDecupado = function (xmlPath, ativarStr, nomeBin)" in src
    # o dia continua sendo a queda: decupagem normal não muda de comportamento
    assert "getFullYear()" in src


def test_importar_xml_repassa_o_nome_da_bin():
    src = PONTE_JS.read_text(encoding="utf-8")
    assert "function importarXml(xml, ativar, nomeBin)" in src
    assert 'String(nomeBin || "")' in src


def test_jsx_continua_es3_sem_arrow_nem_const():
    fonte = COLETAR_JSX.read_text(encoding="utf-8")
    assert not re.search(r"=>", fonte)
    assert "const " not in fonte and "let " not in fonte


def test_importar_registra_caminho_absoluto_sem_copiar_nada():
    _rodar(r"""
const R = "C:/Users/dev/Documents/DECUPA.VIDEO Acervos";
const MAN = R + "/FEIRA/ACERVO_feira_manifest.json";
dirs[R] = ["FEIRA"]; dirs[R + "/FEIRA"] = ["ACERVO_feira_manifest.json", "ACERVO_feira.xml"];
files[MAN] = JSON.stringify({acervo_nome: "FEIRA", takes: [{src: "a"}], lixo: [],
  originais: {a: "F:/ev/a.MOV"}, proxies: {}});
files[R + "/FEIRA/ACERVO_feira.xml"] = "<xmeml/>";

let copiou = false;
fakeFs.copyFileSync = function () { copiou = true; };
let gravado = null;
ponte.salvarMemoria = function (patch) { gravado = patch; return patch; };
ponte.importarXml = function () { return Promise.resolve("VIBE FEIRA_01"); };

ponte.importarAcervo(MAN).then(function (r) {
  assert.strictEqual(copiou, false, "importar nao pode copiar arquivo nenhum");
  assert.strictEqual(gravado.acervos["FEIRA"], MAN, "o mapa guarda o caminho ABSOLUTO");
  assert.strictEqual(gravado.decupagens.movimento, MAN, "o importado vira o acervo ativo");
  assert.strictEqual(r.nome, "FEIRA");
  assert.strictEqual(r.takes, 1);
  process.exit(0);
}, function (e) { console.error(e && e.stack || e); process.exit(1); });
""")


def test_importar_anexa_proxies_e_devolve_o_que_falhou():
    _rodar(r"""
const R = "C:/Users/dev/Documents/DECUPA.VIDEO Acervos";
const MAN = R + "/FEIRA/ACERVO_feira_manifest.json";
dirs[R] = ["FEIRA"]; dirs[R + "/FEIRA"] = ["ACERVO_feira_manifest.json"];
files[MAN] = JSON.stringify({acervo_nome: "FEIRA", takes: [], lixo: [],
  originais: {P1: "F:/ev/P1.MOV", P2: "F:/ev/P2.MOV"},
  proxies: {P1: "F:/ev/Proxies/P1_Proxy.mov", P2: "F:/ev/Proxies/P2_Proxy.mov"}});
files["F:/ev/Proxies/P1_Proxy.mov"] = "bin";     // o do P2 sumiu do disco

ponte.salvarMemoria = function (p) { return p; };
ponte.importarXml = function () { return Promise.resolve("SEQ_01"); };

ponte.importarAcervo(MAN).then(function (r) {
  assert.deepStrictEqual(r.proxies.faltando, ["P2"]);
  process.exit(0);
}, function (e) { console.error(e && e.stack || e); process.exit(1); });
""")


def test_importar_manifesto_sumido_falha_com_recado_leigo():
    _rodar(r"""
ponte.importarAcervo("C:/nao/existe/ACERVO_x_manifest.json").then(function () {
  console.error("devia ter falhado"); process.exit(1);
}, function (e) {
  assert.ok(/não consegui ler|HD/i.test(String(e.message)), String(e.message));
  process.exit(0);
});
""")


def test_importar_usa_o_nome_do_acervo_na_bin():
    """A bin do Premiere leva o nome do acervo — mas SANEADO (item 2.5): / \\ :
    digitáveis no campo fariam uma bin torta que não casa com a pasta. O nome de
    exibição continua cru (é dado); só o rótulo da bin passa pelo `nomeBin`."""
    src = PONTE_JS.read_text(encoding="utf-8")
    assert "importarXml(xmlPath, false, nomeBin)" in src
    assert "var nomeBin =" in src


def test_ponte_expoe_importar_acervo():
    src = PONTE_JS.read_text(encoding="utf-8")
    assert "importarAcervo:" in src


TAKES_JS = V4 / "takes.js"


def test_sprite_resolve_contra_a_pasta_do_manifesto_daquele_take():
    """Acervo referenciado da biblioteca tem os sprites na pasta DELE. Resolver
    contra a pasta de trabalho ativa deixava a grade toda cinza."""
    src = TAKES_JS.read_text(encoding="utf-8")
    # assinatura virou multi-evento (spec 2026-07-20-eventos-na-aba-takes): lista de
    # fontes de movimento + fala. O INVARIANTE segue: sprite resolve contra a pasta
    # do manifesto DAQUELE take (dirMan), nunca contra a pasta de trabalho ativa.
    assert "function unificar(fontesMov, pastaFala, fala)" in src
    assert "function addManifest(man, origem, dirMan, evento, manifesto, memPath, eventoId, seqNome, procedencia)" in src
    assert "env.join(dirMan, t.sprite)" in src
    assert "env.join(pasta, t.sprite)" not in src


def test_pasta_do_manifesto_sai_do_caminho_ja_resolvido():
    src = TAKES_JS.read_text(encoding="utf-8")
    assert "function pastaDoManifest" in src
    # multi-evento: a pasta de CADA fonte de movimento sai de pastaDoManifest dentro
    # de carregarEvento; a chamada de unificar passa a lista + a pasta da fala.
    assert "dir: pastaDoManifest(pasta, descritor.manifesto)" in src
    assert "unificar(fontesMov, pastaDoManifest(pasta, falaPath), fala)" in src


AJUSTES_JS = V4 / "ajustes.js"


def test_ajustes_tem_a_secao_da_biblioteca():
    src = AJUSTES_JS.read_text(encoding="utf-8")
    assert 'ajtSec("acervos"' in src
    assert "Biblioteca de acervos" in src


def test_guardar_usa_a_ponte_e_nao_calcula_slug_no_painel():
    src = AJUSTES_JS.read_text(encoding="utf-8")
    assert "ponte().guardarNaBiblioteca(" in src
    assert "ACERVO_" not in src, "o painel NUNCA monta nome de arquivo de acervo"


def test_importar_lista_a_biblioteca_e_aceita_varios():
    takes = TAKES_JS.read_text(encoding="utf-8")
    ajustes = AJUSTES_JS.read_text(encoding="utf-8")
    assert "VIBE.ponte.bibliotecaEstado()" in takes
    assert "VIBE.ponte.importarAcervo(" in takes
    assert "bib-item" in takes
    assert "importarAcervo(" not in ajustes
    assert 'VIBE.nav.irAba("takes")' in ajustes


def test_ui_avisa_biblioteca_inacessivel_em_lingua_leiga():
    src = AJUSTES_JS.read_text(encoding="utf-8")
    assert "acessivel" in src
    assert "HD" in src


def test_ui_mostra_a_lista_de_proxies_que_ficaram_de_fora():
    """Pedido explícito do editor: nunca falhar em silêncio."""
    src = TAKES_JS.read_text(encoding="utf-8")
    assert "proxies.faltando" in src
    assert "bot" in src and "direito" in src      # instrução de relinkar pela bin


def test_lista_da_biblioteca_diz_o_que_cada_acervo_e():
    """Pedido do editor (20/jul): "quero tb ter a lista ali de todos meus
    acervos" — e dar pra entender cada um sem abrir a pasta."""
    src = AJUSTES_JS.read_text(encoding="utf-8")
    assert "bib-sub" in src            # segunda linha com descartados + data
    assert "descartados" in src
    assert "a.pasta" in src            # caminho no title, pra achar no disco


def test_aba_takes_tem_atalho_pra_trazer_acervo():
    """Escolha do editor: guardar fica em Ajustes, trazer fica na aba Takes."""
    src = TAKES_JS.read_text(encoding="utf-8")
    assert "function bibAtalho" in src
    assert "bibliotecaEstado()" in src
    assert "importarAcervo(" in src


def test_atalho_e_um_botao_so_que_sempre_abre_a_biblioteca():
    """Decisao do editor (31/jul, fim das "duas verdades"): o botao nao muda
    mais de nome quando a biblioteca esta vazia — e sempre "Trazer acervo…" e
    sempre abre o modal da biblioteca; vazia ou inacessivel, o modal explica o
    estado e oferece "Trazer um acervo de outro projeto…" (a porta de entrada
    continua a um clique, so que DENTRO da mesma conversa)."""
    src = TAKES_JS.read_text(encoding="utf-8")
    assert "Trazer decupagem de outro projeto" not in src
    assert "Trazer um acervo de outro projeto" in src
    assert "bibDeOutraPasta(aoTrazer)" in src
    corpo = src[src.index("function abrirBiblioteca"):src.index("VIBE.views.takes = function (container")]
    # os tres estados conversam: HD desligado, vazia (com a dica do ↥) e a lista
    assert "confira se está ligado" in corpo
    assert "ainda está vazia" in corpo
    assert "já neste projeto" in corpo   # idempotencia visivel, nao adivinhada


def test_atalho_aceita_pasta_de_projeto_ja_decupado():
    src = TAKES_JS.read_text(encoding="utf-8")
    assert "function bibDeOutraPasta" in src
    assert "nwdirectory" in src
    assert "manifestosDeMovimento(" in src


def test_pasta_de_fora_e_guardada_antes_de_importar():
    """Referenciar a pasta de outro projeto deixaria a decupagem pendurada nela."""
    src = TAKES_JS.read_text(encoding="utf-8")
    assert "guardarNaBiblioteca(" in src
    # guarda primeiro, importa o que voltou do Python (r.manifesto)
    assert "importarAcervo(r.manifesto)" in src
