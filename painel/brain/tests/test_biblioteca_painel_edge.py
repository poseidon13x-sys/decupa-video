# -*- coding: utf-8 -*-
"""EDGE CASES do painel da biblioteca de acervos (commits d96ad8b..8846d10).

Caça adversarial: o painel roda dentro do Premiere, onde falha silenciosa é a
regra e o editor nunca vê o console.

CONVENÇÃO DESTE ARQUIVO (mudou — leia antes de mexer)
-----------------------------------------------------
A versão anterior PINAVA o comportamento de hoje: os testes afirmavam o defeito
e ficavam verdes por causa dele. Isso é uma armadilha — quando o conserto
entrasse, a suíte ficaria vermelha e a reação natural (deixar verde de novo)
seria RESTAURAR O BUG. A suíte protegia o defeito em vez de cobrar o conserto.

Agora vale o contrário. Existem duas espécies de teste aqui:

  · `@pytest.mark.xfail(strict=True, reason=…)` → o teste afirma o comportamento
    CORRETO, que hoje não existe. Ele falha de propósito e o `reason` diz qual
    defeito está sendo cobrado. Quando o conserto entrar o teste vira XPASS e o
    `strict=True` QUEBRA A SUÍTE até alguém remover o marcador — que é
    exatamente o efeito desejado: o verde só volta com o defeito morto.
    NUNCA "conserte" um xfail relaxando a asserção de volta pro defeito.

  · sem marcador → sonda de regressão legítima: afirma comportamento que já é
    correto hoje e precisa continuar assim. Se um desses ficar vermelho, é
    REGRESSÃO de verdade.

Onde o conserto tem mais de uma forma defensável (rejeitar × devolver campo,
nome do campo novo, faixa exata de BPM), a asserção cobra o INVARIANTE
("a falha não pode ser indistinguível de sucesso") e não uma implementação —
para não obrigar ninguém a consertar o que não está quebrado.

Harness igual ao de test_biblioteca_ui.py (ponte.js REAL no node com um fs
falso que sabe diretórios). O runInThisContext é de propósito — está explicado
lá. Aqui o subprocess ganha encoding="utf-8" explícito porque parte dos casos
carrega nome de acervo com acento, aspas curvas e payload de HTML, e o cp1252
padrão do Windows derruba a leitura do stdout antes do assert rodar.
"""
import re
import subprocess
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]
V4 = RAIZ / "extension-vibe" / "js" / "v4"
PONTE_JS = V4 / "ponte.js"
TAKES_JS = V4 / "takes.js"
AJUSTES_JS = V4 / "ajustes.js"
FLUXO_JS = V4 / "fluxo.js"
GRADE_JS = V4 / "grade.js"
UI_JS = V4 / "ui.js"

HARNESS = r"""
const assert = require("assert");
const fsReal = require("fs");
const vm = require("vm");
const pontePath = process.argv[1];

function norm(p) { return String(p).replace(/\\/g, "/").replace(/\/+$/, ""); }
const files = {};           // caminho -> conteudo
const dirs = {};            // caminho -> [nomes]
const contadores = { lidos: 0, bytes: 0, readdir: 0, stat: 0 };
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
    contadores.lidos++; contadores.bytes += files[p].length;
    return files[p];
  },
  copyFileSync: function () {}, renameSync: function () {}, unlinkSync: function () {},
  rmSync: function () {},
  readdirSync: function (p) {
    p = norm(p);
    contadores.readdir++;
    if (!Object.prototype.hasOwnProperty.call(dirs, p)) { throw new Error("ENOENT " + p); }
    return dirs[p].slice();
  },
  statSync: function (p) {
    p = norm(p);
    contadores.stat++;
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
globalThis.window = window;
globalThis.localStorage = localStorage;
vm.runInThisContext(fsReal.readFileSync(pontePath, "utf8"), {filename: pontePath});
const ponte = VIBE.ponte;

const RAIZ_BIB = "C:/Users/dev/Documents/DECUPA.VIDEO Acervos";

// monta um acervo na biblioteca falsa. `extra` entra no JSON do manifesto.
function porAcervo(pasta, nome, opts) {
  opts = opts || {};
  dirs[RAIZ_BIB] = (dirs[RAIZ_BIB] || []);
  if (dirs[RAIZ_BIB].indexOf(pasta) < 0) { dirs[RAIZ_BIB].push(pasta); }
  const arq = "ACERVO_" + pasta.toLowerCase() + "_manifest.json";
  const xml = arq.replace("_manifest.json", ".xml");
  const temXml = opts.semXml !== true;
  dirs[RAIZ_BIB + "/" + pasta] = [arq].concat(temXml ? [xml] : []);
  const corpo = { acervo_nome: nome, takes: opts.takes || [{src: "a"}],
    lixo: opts.lixo || [], originais: opts.originais || {}, proxies: opts.proxies || {} };
  files[RAIZ_BIB + "/" + pasta + "/" + arq] = opts.cru != null ? opts.cru : JSON.stringify(corpo);
  if (temXml) { files[RAIZ_BIB + "/" + pasta + "/" + xml] = "<xmeml/>"; }
  return RAIZ_BIB + "/" + pasta + "/" + arq;
}
function zerar() {
  for (const k in dirs) { delete dirs[k]; }
  for (const k2 in files) { delete files[k2]; }
  contadores.lidos = 0; contadores.bytes = 0; contadores.readdir = 0; contadores.stat = 0;
}
"""


def _rodar(corpo):
    r = subprocess.run(["node", "-e", HARNESS + corpo, str(PONTE_JS)],
                       cwd=str(RAIZ), capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    assert r.returncode == 0, (r.stdout or "") + (r.stderr or "")
    return r.stdout


# =====================================================================
#  1. CUSTO DA LISTAGEM — bibliotecaEstado() roda a cada render da aba Takes
# =====================================================================

def test_cada_manifesto_da_biblioteca_e_lido_e_parseado_DUAS_vezes():
    """DEFEITO (custo): listarBiblioteca() lê o mesmo arquivo duas vezes por
    acervo — uma em nomeDeExibicaoAcervo(dir, arq) (que abre e faz JSON.parse só
    pra pegar `acervo_nome`) e outra no laço, pro takes/lixo. O manifesto real do
    FEIRA tem ~1 MB; com 50 acervos guardados isso é 100 MB de leitura e 100
    JSON.parse a CADA render da aba Takes (bibAtalho chama bibliotecaEstado no
    caminho de render, takes.js:630).

    O teste abaixo já afirma a VERDADE DESEJADA: uma leitura por acervo."""
    saida = _rodar(r"""
zerar();
porAcervo("AC1", "UM"); porAcervo("AC2", "DOIS"); porAcervo("AC3", "TRES");
contadores.lidos = 0;
const lista = ponte.listarBiblioteca();
assert.strictEqual(lista.length, 3);
console.log("lidos=" + contadores.lidos);
assert.strictEqual(contadores.lidos, 3,
  "CONSERTO COBRADO: 1 readFileSync por acervo (nome e contagem do mesmo parse); veio " +
  contadores.lidos);
""")
    assert "lidos=3" in saida


def test_render_da_aba_takes_reparseia_a_biblioteca_inteira_toda_vez():
    """DEFEITO (custo): não existe cache nem invalidação por mtime. Trocar de
    aba 5 vezes com 50 acervos de 1 MB relê ~500 MB. O editor vê o painel
    "pensando" cada vez que volta pra Takes, sem nenhuma pista do porquê.

    Deveria: memorizar a listagem e revalidar por mtime da pasta (ou ao menos
    não repetir a leitura dentro do mesmo render).

    O que este teste COBRA é só a parte inequívoca (1 leitura por acervo). A
    medição das 5 renders vira log: se algum dia entrar cache, ela cai sozinha
    sem deixar o teste vermelho — pinar "não tem cache" seria armadilha."""
    saida = _rodar(r"""
// manifesto realista: 567 takes com métricas + 313 descartados
function gordo(nome) {
  const takes = [], lixo = [];
  for (var i = 0; i < 567; i++) {
    takes.push({src: "F:/EV/D" + (i % 4) + "/C" + i + ".MOV", ini: i * 3.5, fim: i * 3.5 + 4.2,
      sprite: "sprites/spr_" + i + ".jpg", nota: 0.5 + (i % 50) / 100,
      metricas: {mov: i % 9, foco: i % 7, luz: i % 5, rosto: i % 3, tremido: i % 2},
      motivo: "cobertura boa, movimento limpo, enquadramento fechado " + i});
  }
  for (var j = 0; j < 313; j++) { lixo.push({src: "F:/EV/X" + j + ".MOV", motivo: "tremido " + j}); }
  return JSON.stringify({acervo_nome: nome, takes: takes, lixo: lixo});
}
function montar(n) {
  zerar();
  dirs[RAIZ_BIB] = [];
  for (var i = 0; i < n; i++) {
    var p = "AC" + (100 + i), arq = "ACERVO_" + p.toLowerCase() + "_manifest.json";
    dirs[RAIZ_BIB].push(p);
    dirs[RAIZ_BIB + "/" + p] = [arq];
    files[RAIZ_BIB + "/" + p + "/" + arq] = gordo(p);
  }
}
const medidas = [];
[1, 10, 50].forEach(function (n) {
  montar(n);
  contadores.lidos = 0; contadores.bytes = 0;
  const est = ponte.bibliotecaEstado();
  assert.strictEqual(est.acervos.length, n);
  medidas.push({n: n, lidos: contadores.lidos, mb: contadores.bytes / 1048576});
});
medidas.forEach(function (m) {
  console.log(m.n + " acervo(s) -> " + m.lidos + " leituras · " + m.mb.toFixed(1) + " MB parseados");
});
// o custo cresce LINEAR e é pago inteiro em cada render — sem cache nenhum
montar(50);
contadores.bytes = 0;
for (var v = 0; v < 5; v++) { ponte.bibliotecaEstado(); }
const mb5 = contadores.bytes / 1048576;
// SEM asserção: é diagnóstico. Se entrar cache, este número despenca e está ótimo.
console.log("5 renders da aba Takes com 50 acervos -> " + mb5.toFixed(0) + " MB relidos");
medidas.forEach(function (m) {
  assert.strictEqual(m.lidos, m.n,
    "CONSERTO COBRADO: 1 leitura por acervo; com " + m.n + " acervo(s) veio " + m.lidos);
});
""")
    assert "50 acervo(s) -> 50 leituras" in saida


def test_biblioteca_com_200_acervos_ainda_lista_sem_estourar():
    """NÃO consegui quebrar: 200 acervos listam inteiros, ordenados e sem
    exceção. O problema com 200 é de custo e de UI (a lista do modal em
    takes.js:641 não tem rolagem nem busca — 200 linhas de checkbox), não de
    robustez da ponte."""
    _rodar(r"""
zerar();
dirs[RAIZ_BIB] = [];
for (var i = 0; i < 200; i++) {
  var p = "AC" + (1000 + i), arq = "ACERVO_" + p.toLowerCase() + "_manifest.json";
  dirs[RAIZ_BIB].push(p);
  dirs[RAIZ_BIB + "/" + p] = [arq];
  files[RAIZ_BIB + "/" + p + "/" + arq] =
    JSON.stringify({acervo_nome: p, takes: [{src: "a"}], lixo: []});
}
const est = ponte.bibliotecaEstado();
assert.strictEqual(est.acessivel, true);
assert.strictEqual(est.acervos.length, 200);
// ordem estável (por pasta) — mas NÃO por data: o acervo guardado hoje some no
// meio de 200 linhas. Isso é UX, não bug de robustez.
assert.strictEqual(est.acervos[0].nome, "AC1000");
""")


# =====================================================================
#  2. RAIZ DA BIBLIOTECA — arquivo, unidade solta, caminho torto
# =====================================================================

def test_raiz_que_e_ARQUIVO_finge_biblioteca_vazia_em_vez_de_avisar():
    """DEFEITO (erro visível enganoso): bibliotecaEstado() decide `acessivel`
    com fs.existsSync, que também dá true pra ARQUIVO. Apontar a raiz pra um
    .json/.txt (fácil: o seletor de pasta do CEP devolve arquivo em vários
    casos, e ajustes.js só corrige isso no fluxo de GUARDAR, não no campo da
    raiz) dá acessivel=true + lista vazia, e a UI diz "Vazia por enquanto. Use
    'Guardar na biblioteca'…" (ajustes.js:446). O editor clica em guardar e o
    Python vai tentar criar pasta dentro de um arquivo.

    Deveria: statSync().isDirectory() — "isso não é uma pasta" é uma terceira
    resposta, diferente de "vazia" e de "HD desligado"."""
    _rodar(r"""
zerar();
files["E:/isso_e_um_arquivo.txt"] = "nao sou pasta";
ponte.definirBibliotecaRaiz("E:/isso_e_um_arquivo.txt");
const est = ponte.bibliotecaEstado();
assert.deepStrictEqual(est.acervos, [], "um arquivo não tem acervos dentro");
// notStrictEqual, não strictEqual(false): se o conserto trouxer uma terceira
// resposta ("nao_e_pasta"), ela também vale. O que não pode é passar por OK.
assert.notStrictEqual(est.acessivel, true,
  "CONSERTO COBRADO: arquivo não pode passar por biblioteca acessível");
ponte.definirBibliotecaRaiz("");
""")


def test_raiz_de_unidade_perde_a_barra_e_vira_caminho_RELATIVO_do_drive():
    """DEFEITO (corrompe estado, específico do Windows): _norm() apara TODA
    barra final, então definirBibliotecaRaiz("E:\\") guarda a raiz como "E:".
    No Windows "E:" não é a raiz da unidade — é o diretório ATUAL do processo
    naquela unidade. A leitura vira readdirSync("E:") e, pior, guardarNaBiblioteca
    manda --raiz "E:" pro Python (ponte.js:1461), que copia o acervo pra onde
    quer que o cwd do E: esteja apontando.

    A sonda da barra em pasta comum (que já funciona) foi separada no teste
    abaixo, pra não ficar mascarada por este xfail."""
    _rodar(r"""
zerar();
ponte.definirBibliotecaRaiz("E:\\");
const r = ponte.bibliotecaRaiz();
ponte.definirBibliotecaRaiz("");
assert.strictEqual(r, "E:/",
  "CONSERTO COBRADO: E:\\ tem que continuar sendo a RAIZ da unidade; veio " + r);
""")


def test_barra_final_de_pasta_comum_continua_sendo_aparada():
    """SONDA DE REGRESSÃO (comportamento certo hoje): a barra final some de um
    caminho de pasta normal — é só a barra de UNIDADE que não pode sumir (teste
    acima). Separado do xfail de propósito: este aqui tem que ficar verde."""
    _rodar(r"""
zerar();
ponte.definirBibliotecaRaiz("E:/ACERVOS/");
const r = ponte.bibliotecaRaiz();
ponte.definirBibliotecaRaiz("");
assert.strictEqual(r, "E:/ACERVOS");
""")


def test_raiz_so_com_espacos_volta_pro_padrao():
    """SONDA DE REGRESSÃO (comportamento certo hoje): o trim protege o dado —
    digitar só espaços volta pro padrão em vez de gravar uma raiz de lixo. A
    mentira do toast que acompanha esse caso virou o xfail abaixo."""
    _rodar(r"""
zerar();
ponte.definirBibliotecaRaiz("   ");
assert.strictEqual(ponte.bibliotecaRaiz(), ponte.bibliotecaRaizPadrao());
ponte.definirBibliotecaRaiz("");
""")


def test_raiz_so_com_espacos_volta_pro_padrao_sem_avisar():
    """DEFEITO (erro visível enganoso): o dado está protegido (teste acima), mas
    a UI mente. ajustes.js:482 usa `novo` — o valor CRU do input — na mensagem
    de sucesso.

    Bônus: esse mesmo `novo` é um dos três pontos da cadeia de injeção de HTML
    do toast (ver test_ui_toast_e_modal_injetam_o_nome_do_acervo_como_HTML)."""
    src = AJUSTES_JS.read_text(encoding="utf-8")
    assert 'ui.toast(novo ? "Biblioteca agora em: " + novo' not in src, \
        "CONSERTO COBRADO: o toast ainda anuncia o texto cru do campo em vez da " \
        "raiz que a ponte realmente gravou"


# =====================================================================
#  3. IMPORTAR — o que falha calado
# =====================================================================

def test_acervo_sem_xml_importa_calado_e_nada_aparece_no_premiere():
    """CONSERTADO (marcador xfail removido junto com o defeito). Quando o .xml do
    acervo sumiu (só o manifesto sobreviveu), importarAcervo RESOLVE com
    semXml:true e seq:null — a referência entra na memória do projeto, mas
    nenhuma sequência e nenhuma bin aparecem no Premiere. Isso continua certo:
    o acervo REALMENTE entrou como referência.

    O que era defeito: `semXml` nascia na ponte e NINGUÉM lia. A UI disparava
    "Trouxe 1 acervo(s) · N takes. Abra a aba Takes." e o editor abria o
    Premiere, não achava nada e não tinha como saber por quê.

    Agora ajustes.js e takes.js lêem r.semXml (avisosDoAcervo) e avisam que o
    acervo entrou como referência mas a sequência não veio. Este teste guarda os
    dois lados: o contrato da ponte (abaixo) e a existência do leitor (grep)."""
    _rodar(r"""
zerar();
const man = porAcervo("SEMXML", "SEM XML", {semXml: true});
ponte.salvarMemoria = function (p) { return p; };
var chamouImport = false;
ponte.importarXml = function () { chamouImport = true; return Promise.resolve("SEQ"); };
ponte.importarAcervo(man).then(function (r) {
  assert.strictEqual(r.semXml, true);
  assert.strictEqual(r.seq, null);
  assert.strictEqual(chamouImport, false, "sem .xml nem tenta importar");
  assert.strictEqual(r.takes, 1, "…mas devolve os takes como se tivesse dado tudo certo");
  process.exit(0);
}, function (e) { console.error("devia RESOLVER, nao rejeitar: " + e); process.exit(1); });
""")
    # a ponte já devolve o aviso (asserções acima); o que falta é ALGUÉM LER.
    leitores = [arq.name for arq in (AJUSTES_JS, TAKES_JS)
                if "semXml" in arq.read_text(encoding="utf-8")]
    assert leitores, \
        "CONSERTO COBRADO: nem ajustes.js nem takes.js lêem r.semXml — o acervo sem " \
        ".xml continua dando toast de sucesso com o Premiere vazio"


def test_falha_do_premiere_ao_importar_o_xml_e_engolida_inteira():
    """CONSERTADO (marcador xfail removido junto com o defeito). ponte.js
    embrulhava o importarXml num `function () { return null; }`: se o Premiere
    recusasse o XMEML, a promessa RESOLVIA com seq:null e semXml:false —
    indistinguível de sucesso pra quem chama, porque ninguém olha seq tampouco.
    Toast de sucesso, Premiere vazio.

    Agora a rejeição vira `falhaXml` com o motivo em português, e a UI lê.

    A asserção aceita QUALQUER das duas formas defensáveis de conserto:
    rejeitar a promessa, ou resolver com um marcador explícito da falha. Só o
    silêncio de hoje é recusado. (Nota: a versão anterior deste teste também
    exigia que ajustes.js/takes.js NÃO olhassem `seq` — esse grep foi removido
    por pinar o defeito sem ter inverso contratual: se o conserto for propagar
    a rejeição, nenhuma tela precisa ler `seq`.)"""
    _rodar(r"""
zerar();
const man = porAcervo("COMXML", "COM XML");
ponte.salvarMemoria = function (p) { return p; };
ponte.importarXml = function () { return Promise.reject(new Error("Premiere recusou o XMEML")); };
// materializar:true = pedir o import do XMEML (o mecanismo que este teste cobre);
// o default agora é lazy (spec 24/jul tarde §F1), sem importão no "Trazer".
ponte.importarAcervo(man, {materializar: true}).then(function (r) {
  assert.strictEqual(r.semXml, false, "o .xml EXISTE — o que falhou foi o Premiere");
  // sucesso e fracasso não podem ter a MESMA cara. Vale qualquer campo novo que
  // o conserto invente pra sinalizar a falha; não cravamos o nome dele aqui.
  const conhecidos = {nome: 1, manifesto: 1, pasta: 1, seq: 1, takes: 1, lixo: 1,
    semXml: 1, proxies: 1};
  const marcadores = Object.keys(r).filter(function (k) { return !conhecidos[k] && r[k]; });
  assert.ok(marcadores.length > 0,
    "CONSERTO COBRADO: erro do Premiere resolveu como sucesso silencioso -> " +
    JSON.stringify(r));
  process.exit(0);
}, function () {
  // rejeitou: é a outra forma válida de propagar a falha.
  process.exit(0);
});
""")


def test_dois_acervos_com_o_MESMO_nome_de_exibicao_se_atropelam_no_mapa():
    """DEFEITO (o editor perde trabalho): mem.acervos é chaveado pelo nome de
    EXIBIÇÃO (ponte.js:1431). Duas pastas diferentes da biblioteca com o mesmo
    `acervo_nome` — trivial de acontecer: guardar "FEIRA" duas vezes com
    "refazer" em máquinas/HDs diferentes, ou juntar duas bibliotecas — se
    sobrescrevem. Importar os dois deixa o primeiro FORA do mapa: ele não é mais
    o ativo, não está registrado, e o painel diz "Trouxe 2 acervo(s)".

    Deveria: detectar a colisão e avisar (ou desambiguar o nome), nunca perder
    a referência em silêncio."""
    _rodar(r"""
zerar();
const a = porAcervo("PASTA_A", "FEIRA");
const b = porAcervo("PASTA_B", "FEIRA");
var mem = {acervos: {}};
ponte.salvarMemoria = function (p) {
  for (var n in (p.acervos || {})) { mem.acervos[n] = p.acervos[n]; }
  if (p.decupagens) { mem.decupagens = p.decupagens; }
  return p;
};
// o mock do write sem o do read modelava um mundo onde ninguem le de volta o que
// gravou — mas detectar "esse nome ja existe" e' um read-modify-write. lerMemoria
// devolve o que salvarMemoria acumulou (como a memoria real faz). A assercao
// (o primeiro nao some) continua a mesma.
ponte.lerMemoria = function () { return {acervos: mem.acervos}; };
ponte.importarXml = function () { return Promise.resolve("SEQ"); };
ponte.importarAcervo(a).then(function () { return ponte.importarAcervo(b); }).then(function () {
  const chaves = Object.keys(mem.acervos);
  const valores = chaves.map(function (k) { return mem.acervos[k]; });
  console.log("chaves=" + JSON.stringify(chaves));
  // INVARIANTE cobrado: o primeiro acervo não pode sumir do mapa. Serve tanto
  // pro conserto "desambigua o nome" (2 chaves) quanto pro "recusa a colisão"
  // (1 chave, a primeira) — o que não pode é o segundo apagar o primeiro.
  assert.ok(valores.indexOf(a) >= 0,
    "CONSERTO COBRADO: o primeiro acervo sumiu do mapa sem aviso -> " +
    JSON.stringify(mem.acervos));
  process.exit(0);
}, function () {
  // recusar a segunda importação com erro explícito também resolve a colisão,
  // desde que o primeiro tenha ficado registrado.
  assert.ok(Object.keys(mem.acervos).map(function (k) { return mem.acervos[k]; })
    .indexOf(a) >= 0, "rejeitou a colisão mas perdeu o primeiro acervo");
  process.exit(0);
});
""")


def test_importar_o_MESMO_acervo_duas_vezes_manda_dois_imports_pro_premiere():
    """DEFEITO (estado sujo, gravidade média): o mapa e o ponteiro do ativo são
    idempotentes (mesma chave, mesmo caminho — bom), mas nada segura a SEGUNDA
    importação: importarXml roda de novo com a mesma bin, e anexarProxiesDoManifesto
    também. No Premiere isso vira uma segunda sequência (o jsx desambigua com
    sufixo) dentro da mesma sub-bin do acervo. Trazer o mesmo acervo três vezes
    numa sessão longa deixa três cópias, e a decupagem certa vira loteria.

    Deveria: reconhecer "esse acervo já está neste projeto" e perguntar
    (reimportar / só ativar / cancelar) em vez de empilhar.

    NOTA: o duplo-clique no BOTÃO está protegido (ajustes.js desabilita o botão;
    o modal de takes.js fecha antes do aoOk). O que não está protegido é o
    editor trazer de novo mais tarde, ou marcar o acervo duas vezes em telas
    diferentes."""
    _rodar(r"""
zerar();
const man = porAcervo("COMXML", "COM XML");
var mem = {acervos: {}};
ponte.salvarMemoria = function (p) {
  for (var n in (p.acervos || {})) { mem.acervos[n] = p.acervos[n]; }
  return p;
};
// detectar "esse acervo ja esta neste projeto" e' um read-modify-write: o mock
// do read (lerMemoria devolve o que salvarMemoria acumulou) modela a memoria real.
ponte.lerMemoria = function () { return {acervos: mem.acervos}; };
var bins = [];
ponte.importarXml = function (x, ativar, nomeBin) { bins.push(nomeBin); return Promise.resolve("SEQ"); };
// materializar:true = este teste cobre a idempotência do importão do XMEML; o
// default virou lazy (spec 24/jul tarde §F1), então pede o import explicitamente.
ponte.importarAcervo(man, {materializar: true}).then(function () { return ponte.importarAcervo(man, {materializar: true}); }).then(function () {
  assert.deepStrictEqual(Object.keys(mem.acervos), ["COM XML"], "o mapa é idempotente (ok)");
  console.log("bins=" + JSON.stringify(bins));
  assert.strictEqual(bins.length, 1,
    "CONSERTO COBRADO: o acervo já estava neste projeto e mesmo assim foi importado " +
    "de novo no Premiere, sem perguntar nada -> " + JSON.stringify(bins));
  process.exit(0);
}, function () {
  // recusar/perguntar em vez de empilhar também satisfaz o contrato.
  assert.ok(bins.length <= 1, "empilhou import antes de recusar: " + JSON.stringify(bins));
  process.exit(0);
});
""")


def test_manifesto_corrompido_lista_como_zero_e_culpa_o_HD_na_hora_de_trazer():
    """DEFEITO (recado errado): um manifesto ilegível aparece na lista com
    "0 takes" e a linha "não consegui ler esse arquivo — o acervo pode estar
    corrompido" (ajustes.js:424) — isso está certo. Mas ele continua CLICÁVEL,
    e importarAcervo rejeita com "confira se o HD da biblioteca está ligado"
    (ponte.js:1422) — a mensagem do disco desconectado, para um arquivo que o
    painel acabou de ler e listar.

    Deveria: separar "não abri a pasta" (HD) de "abri e o JSON está quebrado"
    (arquivo), e não oferecer o botão pra um acervo que já se sabe ilegível."""
    _rodar(r"""
zerar();
const man = porAcervo("PODRE", "PODRE", {cru: "{ isto nao e json"});
const lista = ponte.listarBiblioteca();
assert.strictEqual(lista.length, 1);
assert.strictEqual(lista[0].takes, 0);
assert.strictEqual(lista[0].nome, "podre", "sem acervo_nome legível cai no slug");
ponte.importarAcervo(man).then(function () {
  console.error("um manifesto ilegível não pode importar com sucesso"); process.exit(1);
}, function (e) {
  console.log("mensagem=" + String(e.message));
  assert.ok(!/HD/.test(String(e.message)),
    "CONSERTO COBRADO: JSON quebrado continua sendo reportado como HD desligado — " +
    e.message);
  process.exit(0);
});
""")


def test_acervo_legitimamente_vazio_e_chamado_de_corrompido():
    """DEFEITO (cosmético): bibResumo() em ajustes.js:423 usa `!takes && !lixo`
    como sinônimo de "não consegui ler". Um acervo real com 0 takes (decupagem
    que ainda não rodou, ou pasta recém-guardada) recebe "o acervo pode estar
    corrompido" sendo que o JSON está perfeito.

    Deveria: distinguir "manifesto ilegível" (a leitura falhou) de "acervo sem
    takes" — a ponte já sabe a diferença, só não a devolve."""
    _rodar(r"""
zerar();
porAcervo("VAZIO", "VAZIO DE VERDADE", {takes: [], lixo: []});
const lista = ponte.listarBiblioteca();
assert.strictEqual(lista.length, 1);
assert.strictEqual(lista[0].takes, 0);
assert.strictEqual(lista[0].lixo, 0);
// invariante permanente: JSON perfeito nunca pode ser marcado como ilegível.
// (vale hoje, quando o campo nem existe, e continua valendo depois do conserto)
assert.notStrictEqual(lista[0].ilegivel, true,
  "um manifesto que parseou não pode ser marcado ilegível");
""")
    src = AJUSTES_JS.read_text(encoding="utf-8")
    assert "if (!a.takes && !a.lixo)" not in src, \
        "CONSERTO COBRADO: bibResumo ainda equipara 'acervo sem takes' a 'manifesto " \
        "ilegível' — acervo vazio legítimo continua sendo chamado de corrompido"


# =====================================================================
#  4. INJEÇÃO DE HTML — o nome do acervo é dado, não código
# =====================================================================

def test_nome_do_acervo_atravessa_a_ponte_sem_nenhum_escape():
    """Elo 1 da cadeia de injeção: `acervo_nome` sai do JSON e vira r.nome
    literal, sem sanitização — e ainda vira CHAVE do mapa de acervos gravado no
    vibe_projeto.json."""
    _rodar(r"""
zerar();
const PAYLOAD = '<img src=x onerror="alert(1)">';
const man = porAcervo("EVIL", PAYLOAD);
var mem = {acervos: {}};
ponte.salvarMemoria = function (p) {
  for (var n in (p.acervos || {})) { mem.acervos[n] = p.acervos[n]; }
  return p;
};
ponte.importarXml = function () { return Promise.resolve("SEQ"); };
ponte.importarAcervo(man).then(function (r) {
  assert.strictEqual(r.nome, PAYLOAD, "o nome sai cru da ponte");
  assert.deepStrictEqual(Object.keys(mem.acervos), [PAYLOAD],
    "…e vira chave persistida na memória do projeto");
  // nome de EXIBIÇÃO na listagem: idem
  const lista = ponte.listarBiblioteca();
  assert.strictEqual(lista[0].nome, PAYLOAD);
  process.exit(0);
}, function (e) { console.error(e && e.stack || e); process.exit(1); });
""")


def test_ui_toast_e_modal_injetam_o_nome_do_acervo_como_HTML():
    """CONSERTADO (marcador xfail removido junto com o defeito). ui.toast() montava
    `t.innerHTML = <svg> + "<span>" + msg + "</span>"` e ui.modal() jogava
    `opts.corpo` em h(...,html) → innerHTML. Os dois recebiam o nome do acervo
    por CONCATENAÇÃO DE STRING, e o nome vem de um ARQUIVO da biblioteca — que é
    exatamente o que a feature existe pra trocar entre projetos, HDs e máquinas.
    Com `--enable-nodejs --mixed-context` (CSXS/manifest.xml:22-24) um `onerror=`
    injetado tem `require()` na mão. O caso benigno já doía: um acervo chamado
    "Casamento <editor> & Ana" perdia o `<editor>` no toast.

    Agora: a mensagem do toast vai por textContent (o ícone, que é nosso,
    continua em innerHTML), e `corpo:` do modal virou TEXTO — o markup literal
    do painel mudou para `corpoHtml:`, que só recebe string escrita à mão no
    código. Os mesmos dois sinks existiam no log do sino (nav.js) e na barra de
    status (ui.js statusBar), que recebem a MESMA mensagem; ambos foram para
    textContent junto.

    Este teste roda o ui.js REAL num DOM mínimo e exige que o payload NÃO chegue
    cru no innerHTML.

    Os três greps de fonte da versão anterior (call-sites concatenando o nome e
    `t.innerHTML = icons.svg(`) foram removidos: se o toast passar a usar
    textContent, concatenar na mensagem volta a ser inofensivo e manter o svg em
    innerHTML continua correto — exigir a ausência deles cobraria a implementação,
    não o contrato. O teste comportamental abaixo é mais forte e roda o código real."""
    saida = _rodar(r"""
const fs2 = require("fs");
function Nodo(tag) {
  this.tagName = tag; this.children = []; this.innerHTML = ""; this.textContent = "";
  this.className = ""; this.style = {}; this.classList = {add: function () {}, remove: function () {}};
}
Nodo.prototype.appendChild = function (c) { this.children.push(c); c.parentNode = this; return c; };
Nodo.prototype.removeChild = function (c) { return c; };
Nodo.prototype.addEventListener = function () {};
Nodo.prototype.querySelector = function () { return null; };
Nodo.prototype.setAttribute = function () {};
globalThis.document = { createElement: function (t) { return new Nodo(t); },
  getElementById: function () { return null; }, body: new Nodo("body") };
window.document = globalThis.document;
VIBE.icons = { svg: function () { return "<svg></svg>"; }, el: function () { return new Nodo("i"); } };
VIBE.estado = { dados: function () { return {}; }, falhar: function () {} };
vm.runInThisContext(fs2.readFileSync("extension-vibe/js/v4/ui.js", "utf8"), {filename: "ui.js"});
const ui = VIBE.ui;

const PAYLOAD = '<img src=x onerror="alert(1)">';
const t = ui.toast("Trouxe [" + PAYLOAD + "] - 567 takes.", "ok");

const m = ui.modal({titulo: "x", corpo: "Guardei " + PAYLOAD});
function varrer(n, achou) {
  if (String(n.innerHTML).indexOf("<img src=x") >= 0) { achou.push(n.className || n.tagName); }
  n.children.forEach(function (c) { varrer(c, achou); });
  return achou;
}
const noModal = varrer(m.el, []);

// o log do sino guarda a mensagem: sem asserção, porque escapar na entrada do
// toast e escapar na hora de renderizar são dois consertos igualmente válidos.
console.log("log_do_sino_cru=" +
  (String(JSON.stringify(ui.notifLista())).indexOf("<img src=x") >= 0));
console.log("toast_innerHTML=" + t.innerHTML);
console.log("modal_innerHTML=" + JSON.stringify(noModal));

assert.strictEqual(t.innerHTML.indexOf("<img src=x"), -1,
  "CONSERTO COBRADO: payload cru no innerHTML do toast -> " + t.innerHTML);
assert.deepStrictEqual(noModal, [],
  "CONSERTO COBRADO: payload cru no innerHTML do corpo do modal -> " +
  JSON.stringify(noModal));
console.log("SEM_INJECAO");
""")
    assert "SEM_INJECAO" in saida


def test_a_LISTA_de_acervos_escapa_certo_e_nao_da_pra_injetar():
    """NÃO consegui quebrar (e é o padrão certo): tanto ajustes.js:460 quanto
    takes.js:653 põem o nome com `textContent`, e o caminho vai em `lin.title`
    (atributo via propriedade). A lista de acervos é imune — o buraco está
    SÓ nos toasts e no `corpo:` dos modais."""
    for arq in (AJUSTES_JS, TAKES_JS):
        src = arq.read_text(encoding="utf-8")
        assert "txt.lastChild.textContent = a.nome;" in src, \
            arq.name + ": a lista deixou de usar textContent — isso seria uma REGRESSÃO"
        assert 'h("div", "bib-nome", a.nome)' not in src, \
            arq.name + ": nome do acervo voltou pro innerHTML de h()"


def test_nome_de_acervo_com_emoji_e_acento_sobrevive_a_ponte():
    """NÃO consegui quebrar: emoji, acento e aspas curvas passam intactos pelo
    JSON.parse e pelo mapa. O problema do nome exótico é HTML (acima), não
    encoding."""
    _rodar(r"""
zerar();
const NOME = "Formatura Mônica 🎓 “2026” & cia";
const man = porAcervo("EMOJI", NOME);
ponte.salvarMemoria = function (p) { return p; };
ponte.importarXml = function () { return Promise.resolve("SEQ"); };
ponte.importarAcervo(man).then(function (r) {
  assert.strictEqual(r.nome, NOME);
  assert.strictEqual(ponte.listarBiblioteca()[0].nome, NOME);
  process.exit(0);
}, function (e) { console.error(e && e.stack || e); process.exit(1); });
""")


# =====================================================================
#  5. _paresDeProxy — manifesto com lixo dentro
# =====================================================================

def test_proxies_que_nao_e_objeto_inventa_faltantes_de_mentira():
    """DEFEITO (erro visível feio): paresDeProxy faz `for (var src in prox)` sem
    conferir o tipo. Se `proxies` vier como STRING (manifesto de outra versão,
    editado à mão, meio-gravado), o for-in itera os ÍNDICES da string e a UI
    dispara "3 proxy(s) não foram anexados (0, 1, 2). Linke pela bin…" — nomes
    de arquivo que não existem, mandando o editor caçar fantasma.

    Deveria: ignorar (ou reportar como manifesto inválido) o que não é objeto."""
    _rodar(r"""
zerar();
// número não é iterável por for-in: passa batido (mas também não avisa)
assert.deepStrictEqual(ponte._paresDeProxy({originais: {}, proxies: 42}), {pares: [], faltando: []});
// null/undefined no manifesto inteiro: seguro
assert.deepStrictEqual(ponte._paresDeProxy(null), {pares: [], faltando: []});
assert.deepStrictEqual(ponte._paresDeProxy({}), {pares: [], faltando: []});
// o conserto cobrado: string não é mapa de proxies, então não tem proxy faltando
assert.deepStrictEqual(ponte._paresDeProxy({originais: {}, proxies: "abc"}),
  {pares: [], faltando: []},
  "CONSERTO COBRADO: os ÍNDICES da string ainda viram nomes de proxy faltando");
""")


def test_proxy_nulo_vazio_ou_sem_original_vira_aviso_e_nao_some():
    """NÃO consegui quebrar: caminho vazio, null e proxy órfão (sem entrada em
    `originais`) caem todos em `faltando`. Isso é o comportamento desejado — o
    editor vê a lista em vez de perder o proxy em silêncio."""
    _rodar(r"""
zerar();
assert.deepStrictEqual(ponte._paresDeProxy({originais: {P: "F:/o.MOV"}, proxies: {P: null}}).faltando, ["P"]);
assert.deepStrictEqual(ponte._paresDeProxy({originais: {P: "F:/o.MOV"}, proxies: {P: ""}}).faltando, ["P"]);
assert.deepStrictEqual(ponte._paresDeProxy({originais: {}, proxies: {ORFAO: "F:/p.mov"}}).faltando, ["ORFAO"]);
assert.deepStrictEqual(ponte._paresDeProxy({originais: {P: ""}, proxies: {P: "F:/p.mov"}}).faltando, ["P"]);
""")


def test_mesmo_proxy_apontado_por_dois_originais_passa_sem_pio():
    """DEFEITO (corrompe estado no Premiere, gravidade média): dois `src`
    diferentes com o MESMO caminho de proxy geram DOIS pares no proxymap, e o
    aplicar_proxy.jsx anexa o mesmo arquivo de proxy a dois originais distintos.
    O editor passa a ver a imagem errada em um dos clipes na edição — e o take
    escolhido pelo Diretor não bate com o que ele viu.

    Acontece de verdade quando o transcode de proxy colide de nome (dois brutos
    C0001.MOV de câmeras diferentes → um único C0001_Proxy.mov).

    Deveria: detectar proxy repetido e mandar pro aviso em vez de anexar."""
    _rodar(r"""
zerar();
files["F:/ev/Proxies/C0001_Proxy.mov"] = "bin";
const r = ponte._paresDeProxy({
  originais: {"CAM_A/C0001": "F:/A/C0001.MOV", "CAM_B/C0001": "F:/B/C0001.MOV"},
  proxies:   {"CAM_A/C0001": "F:/ev/Proxies/C0001_Proxy.mov",
              "CAM_B/C0001": "F:/ev/Proxies/C0001_Proxy.mov"}});
console.log("pares=" + JSON.stringify(r.pares) + " faltando=" + JSON.stringify(r.faltando));
// nenhum proxy pode ser anexado a dois originais…
const vistos = {};
r.pares.forEach(function (p) {
  assert.ok(!vistos[p.proxy],
    "CONSERTO COBRADO: o mesmo proxy foi anexado a dois originais -> " + p.proxy);
  vistos[p.proxy] = 1;
});
// …e a colisão tem que aparecer pro editor em vez de sumir
assert.ok(r.faltando.length > 0,
  "CONSERTO COBRADO: proxy repetido passou sem nenhum aviso");
""")


def test_TAB_no_caminho_do_proxy_corrompe_o_arquivo_de_mapeamento():
    """DEFEITO (corrompe estado, probabilidade baixa): anexarProxiesDoManifesto
    grava o mapa como `original + "\\t" + proxy`, uma linha por par
    (ponte.js:1621). Um caminho que contenha TAB — legal no NTFS — quebra a
    linha em três campos e o jsx passa a anexar o proxy errado (ou nenhum),
    sem erro.

    Deveria: usar um formato que não dependa de o dado não conter o separador
    (JSON já é o formato de todo o resto do painel)."""
    _rodar(r"""
zerar();
files["F:/ev/com\tTAB_Proxy.mov"] = "bin";
files["/man.json"] = JSON.stringify({originais: {P: "F:/ev/P.MOV"},
  proxies: {P: "F:/ev/com\tTAB_Proxy.mov"}});
ponte.anexarProxiesDoManifesto("/man.json").then(function () {
  const chave = Object.keys(files).filter(function (k) { return k.indexOf("proxymap_acervo") >= 0; })[0];
  assert.ok(chave, "o mapa foi escrito; chaves: " + Object.keys(files).join(","));
  const mapa = files[chave];
  // sem asserção sobre número de linhas: JSON indentado também é conserto válido
  console.log("mapa=" + JSON.stringify(mapa));
  assert.notStrictEqual(mapa.split("\t").length, 3,
    "CONSERTO COBRADO: 1 par virou 3 campos separados por TAB — o jsx vai anexar o " +
    "proxy errado -> " + JSON.stringify(mapa));
  process.exit(0);
}, function (e) { console.error(e && e.stack || e); process.exit(1); });
""")


def test_manifesto_de_proxy_ilegivel_devolve_zeros_sem_contar_pro_editor():
    """CONSERTADO (marcador xfail removido junto com o defeito).
    anexarProxiesDoManifesto engolia o JSON quebrado e resolvia com
    {anexados:0, tentativas:0, faltando:[]} — a MESMA resposta de "esse acervo
    não tinha proxy nenhum". Como `faltando` ficava vazio, a UI não mostrava
    NADA, e eram 91 proxies parados no disco outra vez, exatamente o bug que o
    fab6dec tentou matar.

    Agora a resposta carrega `erro` com o motivo (vazio quando deu certo), e a
    UI distingue "não tinha proxy" de "não consegui ler o manifesto"."""
    _rodar(r"""
zerar();
files["/podre.json"] = "{ nao e json";
ponte.anexarProxiesDoManifesto("/podre.json").then(function (r) {
  console.log("resposta=" + JSON.stringify(r));
  assert.notDeepStrictEqual(r, {anexados: 0, tentativas: 0, faltando: []},
    "CONSERTO COBRADO: manifesto ilegível responde igualzinho a 'sem proxy nenhum' " +
    "e a UI não mostra nada");
  process.exit(0);
}, function () {
  // rejeitar também distingue ilegível de vazio.
  process.exit(0);
});
""")


# =====================================================================
#  6. LOTE QUE FALHA NO MEIO
# =====================================================================

def _ramo_de_erro_do_lote(src, ancora):
    """Corpo do ramo de ERRO do laço recursivo do lote, ou None se a estrutura
    mudou tanto que as âncoras sumiram (aí o teste avisa em vez de mentir)."""
    try:
        trecho = src[src.index(ancora):]
        trecho = trecho[:trecho.index("proximo(0);")]
        return trecho[trecho.index("}, function (e) {"):]
    except ValueError:
        return None


def test_falha_no_meio_do_lote_continua_o_resto_e_fecha_a_barra():
    """A implementação única de Takes conserva o conserto do lote. O laço
    `proximo(i)` é recursivo e o ramo de ERRO não pode parar: com 3 acervos
    marcados e o 2º corrompido, o acervo 1 já
    tinha sido importado mas o editor só via erro, o acervo 3 nunca era tentado,
    a barra ficava em "trazendo acervo…" pra sempre e a grade não recarregava.

    Agora o ramo de erro guarda o motivo COM O NOME do acervo, mostra na hora o
    que já entrou (refreshMem / aoTrazer) e SEGUE a fila; o ramo terminal fecha o
    estado com "Trouxe 2 de 3 · N takes. 'FORT' falhou: …".

    Prova estrutural: o ramo de erro continua o laço e fecha o estado.

    (As duas asserções finais da versão anterior — que exigiam a mensagem
    genérica "Não consegui trazer esse acervo." literal nos dois arquivos —
    saíram: essa string pode continuar existindo como fallback legítimo ao lado
    do resumo do lote, então exigir a ausência dela cobraria implementação.)"""
    aj = AJUSTES_JS.read_text(encoding="utf-8")
    tk = TAKES_JS.read_text(encoding="utf-8")
    assert "importarAcervo(" not in aj
    assert 'VIBE.nav.irAba("takes")' in aj

    # --- takes.js: ramo de erro do lote
    ramo_tk = _ramo_de_erro_do_lote(tk, "VIBE.ponte.importarAcervo(alvos[i]).then(")
    assert ramo_tk is not None, \
        "a estrutura do lote em takes.js mudou — releia o laço à mão antes de " \
        "confiar neste teste"
    assert "proximo(" in ramo_tk, \
        "CONSERTO COBRADO: takes.js ainda ABANDONA o resto do lote no primeiro erro"
    assert "aoTrazer" in ramo_tk, \
        "CONSERTO COBRADO: takes.js ainda não recarrega a grade no erro — o editor vê " \
        "o estado antigo e conclui que nada entrou"


def test_atalho_da_aba_takes_nao_recarrega_a_grade_quando_o_lote_falha():
    """CONSERTADO (marcador xfail removido junto com o defeito). Em takes.js o
    `aoTrazer()` (que recarrega a grade de takes) só existia no ramo de SUCESSO
    total, então um lote que falhava no meio deixava a grade mostrando o estado
    anterior — e o editor concluía que nada tinha entrado. Agora ele roda também
    no caminho de erro."""
    src = TAKES_JS.read_text(encoding="utf-8")
    trecho = src[src.index("function bibAtalho"):src.index("VIBE.views.takes = function (container")]
    assert trecho, "não achei o corpo de bibAtalho"
    assert trecho.count("aoTrazer(") >= 2, \
        "CONSERTO COBRADO: bibAtalho chama aoTrazer() em " + \
        str(trecho.count("aoTrazer(")) + " caminho(s) — o ramo de erro do lote " \
        "continua sem recarregar a grade"


def test_duplo_clique_no_botao_de_trazer_esta_protegido():
    """O `ok` passa pelo árbitro que fecha antes do callback e recusa a segunda
    decisão, inclusive se um listener antigo for disparado por programação."""
    aj = AJUSTES_JS.read_text(encoding="utf-8")
    assert "importarAcervo(" not in aj
    ui_src = (V4 / "ui.js").read_text(encoding="utf-8")
    assert "escolher(opts.aoOk);" in ui_src
    assert "if (!fechar()) { return false; }" in ui_src


def test_selecao_de_acervos_e_zerada_junto_com_a_lista():
    """Cada abertura da porta única cria um mapa novo de marcações. Ajustes não
    conserva mais uma segunda seleção escondida."""
    takes = TAKES_JS.read_text(encoding="utf-8")
    ajustes = AJUSTES_JS.read_text(encoding="utf-8")
    corpo = takes[takes.index("function abrirBiblioteca"):takes.index("VIBE.views.takes = function (container")]
    assert "marcados = {}" in corpo
    assert corpo.index("marcados = {}") < corpo.index("acs.forEach(")
    assert "bibMarcados" not in ajustes


# =====================================================================
#  7. MODO MANUAL DA GRADE (d5c9242)
# =====================================================================

HARNESS_MANUAL = r"""
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const VIBE = {
  estacoes: {}, views: {}, config: {PROJECT: "C:/proj"},
  ui: {}, icons: {}, estado: {}, fila: {}, proxyVigia: {}, briefing: {},
  env: {}, ponte: {CANCELADO: {}}
};
const context = {
  window: {VIBE}, document: {}, console, Promise, JSON, Object, Array, Number,
  String, Boolean, Math, Date, RegExp, Error, isFinite, parseInt, parseFloat,
  Set: Set,
  setTimeout: function () { return 0; }, clearTimeout: function () {},
  setInterval: function () { return 0; }, clearInterval: function () {}
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), context, {filename: "grade.js"});
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context, {filename: "fluxo.js"});
const gm = context.window.VIBE.gradeManual;
const tapPush = context.window.VIBE.grade._tapPush;
assert.ok(gm && tapPush, "gradeManual + grade._tapPush precisam existir");
"""


def _rodar_manual(corpo):
    r = subprocess.run(["node", "-e", HARNESS_MANUAL + corpo, str(FLUXO_JS), str(GRADE_JS)],
                       cwd=str(RAIZ), capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    assert r.returncode == 0, (r.stdout or "") + (r.stderr or "")
    return r.stdout


def test_bpm_absurdo_digitado_a_mao_e_recusado():
    """CONSERTADO (item 2.4, 20/jul): lerBpmManual passou a exigir a faixa sã
    40–300 BPM, escolhida pelo editor. 999999 fazia a régua cobrir 0,24 s "com
    sucesso"; 0,001 dava 1 marker a cada 16 min. Fora da faixa vira 0 = "não li
    um BPM válido", que o criar já barra com mensagem.

    A faixa exata (40–300) é decisão do editor — o teste abaixo a crava; este só
    exige que os valores absurdos não atravessem."""
    _rodar_manual(r"""
console.log("999999 -> " + gm.lerBpm("999999") + " · 0.001 -> " + gm.lerBpm("0.001") +
  " · 1e9 -> " + gm.lerBpm("1e9"));
assert.strictEqual(gm.lerBpm("999999"), 0, "999999 BPM tinha que ser recusado");
assert.strictEqual(gm.lerBpm("0.001"), 0, "0,001 BPM tinha que ser recusado");
assert.strictEqual(gm.lerBpm("1e9"), 0, "1e9 BPM tinha que ser recusado");
""")


def test_bpm_manual_aceita_a_faixa_sa_e_recusa_as_bordas():
    """A FAIXA, cravada: 40–300 BPM, escolha do editor (20/jul). O número não
    pode virar mágica solta no código — se alguém mexer no limite, este teste
    acusa. As pontas (40 e 300) entram; logo fora delas (39, 301) não."""
    _rodar_manual(r"""
assert.strictEqual(gm.lerBpm("120"), 120, "BPM comum tem que passar");
assert.strictEqual(gm.lerBpm("40"), 40, "40 é a ponta de baixo: entra");
assert.strictEqual(gm.lerBpm("300"), 300, "300 é a ponta de cima: entra");
assert.strictEqual(gm.lerBpm("39"), 0, "logo abaixo da faixa: recusa");
assert.strictEqual(gm.lerBpm("301"), 0, "logo acima da faixa: recusa");
assert.strictEqual(gm.lerBpm("174,5"), 174.5, "vírgula e fracionário dentro da faixa passam");
""")


def test_bpm_manual_recusa_o_lixo_digitado():
    """SONDA DE REGRESSÃO (comportamento certo hoje): zero, negativo, texto,
    null, Infinity e NaN já são recusados por lerBpmManual. Separado do xfail do
    teto/piso de propósito — este aqui tem que ficar verde."""
    _rodar_manual(r"""
assert.strictEqual(gm.lerBpm("0"), 0);
assert.strictEqual(gm.lerBpm("-40"), 0);
assert.strictEqual(gm.lerBpm("abc"), 0);
assert.strictEqual(gm.lerBpm(null), 0);
assert.strictEqual(gm.lerBpm("Infinity"), 0, "Infinity não é finito: bloqueado");
assert.strictEqual(gm.lerBpm("NaN"), 0);
""")


def test_tap_muito_rapido_nao_gera_bpm_impossivel():
    """CONSERTADO (item 2.4, 20/jul): _tapPush passou a descartar a leitura fora
    da faixa sã (40–300). Dois toques com 1 ms de diferença dariam 60000 BPM; no
    mesmo ms, mediana 0 → Infinity. Agora os dois viram `null` = "não li um TAP
    válido", e o campo não recebe lixo com o botão de criar aceso."""
    _rodar_manual(r"""
var taps = [];
tapPush(taps, 1000);
var bpm1ms = tapPush(taps, 1001);
console.log("1 ms entre toques -> " + bpm1ms);
assert.strictEqual(bpm1ms, null, "1 ms entre toques tinha que ser descartado");

var mesmo = [];
tapPush(mesmo, 5000);
var bpmMesmo = tapPush(mesmo, 5000);
console.log("mesmo ms -> " + bpmMesmo);
assert.strictEqual(bpmMesmo, null, "dois toques no mesmo ms têm que ser descartados");

// e um TAP humano de verdade (120 BPM = 500 ms) continua lendo
var bom = [];
tapPush(bom, 0);
assert.strictEqual(tapPush(bom, 500), 120, "TAP na faixa sã tem que continuar lendo");
""")


def test_tap_com_pausa_longa_zera_a_contagem():
    """SONDA DE REGRESSÃO (comportamento certo hoje): intervalo acima do reset
    (2,5 s) descarta a série em vez de inventar um BPM baixo. Aqui o motor se
    defende sozinho.

    O caso do limite (2,4 s → 25 BPM) fica como log, sem asserção: se o conserto
    do piso/teto de BPM cobrir também o TAP, 25 pode passar a ser recusado — e
    isso não pode deixar esta sonda vermelha."""
    _rodar_manual(r"""
var lento = [];
tapPush(lento, 0);
assert.strictEqual(tapPush(lento, 9000), null, "pausa longa zera a série");
assert.strictEqual(lento.length, 1);
var limite = [];
tapPush(limite, 0);
console.log("2,4 s (no limite do reset) -> " + tapPush(limite, 2400) + " BPM");
""")


def test_playhead_no_fim_da_timeline_nao_inventa_grade():
    """NÃO consegui quebrar: com o cursor depois do fim do áudio,
    extraGradeManual cai de "musica" pra "proxima" e NÃO grava objeto musica
    (fluxo.js:4800). Playhead negativo, NaN e string viram 0. A UI ainda avisa
    ("Não achei áudio depois do cursor…", fluxo.js:4897). Esta parte está bem
    fechada."""
    _rodar_manual(r"""
const fim = gm.extra({bpm: 120, playhead: 500, passo: 1, ateModo: "musica", fimAudio: 300});
assert.strictEqual(fim.duracaoModo, "proxima");
assert.ok(!fim.musica);
assert.strictEqual(gm.extra({bpm: 120, playhead: -50, ateModo: "proxima"}).primeiraBatida, 0);
assert.strictEqual(gm.extra({bpm: 120, playhead: NaN, ateModo: "proxima"}).primeiraBatida, 0);
assert.strictEqual(gm.extra({bpm: 120, playhead: Infinity, ateModo: "proxima"}).primeiraBatida, 0);
assert.strictEqual(gm.extra({bpm: 120, playhead: "12,5", ateModo: "proxima"}).primeiraBatida, 0,
  "vírgula NÃO é aceita no playhead (mas ele nunca digita playhead — vem do Premiere)");
// duração digitada negativa/absurda também é domada
assert.strictEqual(gm.extra({bpm: 120, playhead: 0, ateModo: "digitada", ateSegundos: -30}).duracaoModo, "proxima");
assert.strictEqual(gm.extra({bpm: 120, playhead: 0, ateModo: "digitada", ateSegundos: "abc"}).duracaoModo, "proxima");
// modo desconhecido cai no default seguro
assert.strictEqual(gm.extra({bpm: 120, playhead: 0, ateModo: "voadora", fimAudio: 0}).duracaoModo, "proxima");
""")


# =====================================================================
#  8. HIGIENE — ES5/ES3 e nada quebrado de sintaxe
# =====================================================================

def test_arquivos_da_biblioteca_continuam_es5_e_o_jsx_es3():
    """Guarda de regressão dos arquivos que a biblioteca tocou. fluxo.js fica
    de fora do corte de ES5 de propósito: ele já usa `async function` (36
    ocorrências, anteriores a estes commits) e o CEP roda Chromium moderno."""
    for arq in ("ponte.js", "takes.js", "ajustes.js", "grade.js", "ui.js"):
        caminho = V4 / arq
        r = subprocess.run(["node", "--check", str(caminho)], capture_output=True,
                           text=True, encoding="utf-8", errors="replace")
        assert r.returncode == 0, arq + ": " + (r.stderr or "")
        fonte = caminho.read_text(encoding="utf-8")
        assert "=>" not in fonte, arq + " tem arrow function"
        assert "const " not in fonte and "let " not in fonte, arq + " tem const/let"
        # template literal de verdade (crase com ${...}); crase solta em comentário
        # é comum no repo e não é código.
        assert not re.search(r"`[^`\n]*\$\{", fonte), arq + " tem template literal"
    jsx = (RAIZ / "jsx" / "coletar.jsx").read_text(encoding="utf-8")
    assert "=>" not in jsx and "const " not in jsx and "let " not in jsx
    assert not re.search(r"`[^`\n]*\$\{", jsx)
    # fluxo.js: sem arrow/const/let/template mesmo com async
    fluxo = FLUXO_JS.read_text(encoding="utf-8")
    assert "=>" not in fluxo and "const " not in fluxo and "let " not in fluxo


def test_bin_do_acervo_nao_e_sanitizada_pro_nome_de_pasta_do_premiere():
    """DEFEITO (cosmético/estado): rótulo de bin sem normalização.

    Deveria: normalizar o rótulo da bin (ou reusar o slug que o brain/acervos.py
    já sabe calcular).

    ATENÇÃO — este é o teste mais frágil da leva: é grep, e o conserto pode
    morar em qualquer das duas pontas. Por isso a busca aceita a sanitização
    tanto em importarAcervo (ponte.js, antes de mandar) quanto em
    importarDecupado (coletar.jsx, ao criar a bin), em qualquer formato de
    regex — só exige que exista uma troca dos separadores de caminho. Os dois
    greps de forma da versão anterior ('importarXml(xmlPath, false, nome)' e
    'String(nomeBin || \"\")') saíram: quebrariam em qualquer refatoração
    inocente, sem nada a ver com o defeito."""
    ponte = PONTE_JS.read_text(encoding="utf-8")
    jsx = (RAIZ / "jsx" / "coletar.jsx").read_text(encoding="utf-8")

    # regiões estreitas: o caminho que leva o nome do acervo até a bin
    regiao_ponte = ponte[ponte.index("function importarAcervo("):
                         ponte.index("function guardarNaBiblioteca(")]
    regiao_jsx = jsx[jsx.index("$.global.importarDecupado"):][:4000]

    # sanitizar = trocar os separadores de caminho (/, \, :) do rótulo
    sanitiza = re.compile(r"replace\(\s*/\[[^\]\n]*[\\/:][^\]\n]*\]")
    assert sanitiza.search(regiao_ponte) or sanitiza.search(regiao_jsx), \
        "CONSERTO COBRADO: o nome do acervo continua indo cru pro rótulo da bin do " \
        "Premiere, sem trocar / \\ :"
