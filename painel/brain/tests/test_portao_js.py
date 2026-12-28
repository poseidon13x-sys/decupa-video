"""R1/R2 (confiabilidade 2026-07-17): portões que consertam re-conferem antes de desistir.

O helper puro VIBE.portao roda no node (módulo real, padrão test_fila_js.py);
os asserts de fonte garantem que o fluxo usa o caminho insistente nos pontos do
mapa docs/cep/mapa-portoes-e-verdades-2026-07-17.md §3.
"""

import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
PORTAO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "portao.js"
FLUXO_JS = RAIZ / "extension-vibe" / "js" / "v4" / "fluxo.js"
PONTE_JS = RAIZ / "extension-vibe" / "js" / "v4" / "ponte.js"
INDEX4 = RAIZ / "extension-vibe" / "index4.html"

HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const caso = process.argv[1];
const contexto = {window: {VIBE: {}}, JSON, Array, Number, String, Math, Date,
  Promise, setTimeout, clearTimeout, console};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(process.argv[2], "utf8"), contexto, {filename: process.argv[2]});
const portao = contexto.window.VIBE.portao;

function fim(p) {
  p.then(() => process.exit(0), (e) => { console.error(e && e.stack || e); process.exit(1); });
}

if (caso === "conferiu-de-primeira") {
  let tentativas = 0, conferencias = 0;
  fim(portao.insistir(function () { tentativas += 1; }, function () {
    conferencias += 1;
    return { ok: true, valor: 42 };
  }, [5, 5]).then(function (r) {
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.valor, 42);
    assert.strictEqual(tentativas, 1);
    assert.strictEqual(conferencias, 1);
  }));
} else if (caso === "conferiu-na-espera") {
  let conferencias = 0;
  fim(portao.insistir(function () {}, function () {
    conferencias += 1;
    return conferencias >= 3 ? { ok: true, valor: "agora" } : { ok: false };
  }, [5, 5]).then(function (r) {
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.valor, "agora");
    assert.strictEqual(conferencias, 3);
  }));
} else if (caso === "falha-real") {
  let conferencias = 0;
  fim(portao.insistir(function () {}, function () {
    conferencias += 1;
    return { ok: false, motivo: "sumiu" };
  }, [5, 5]).then(function (r) {
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.motivo, "sumiu");
    assert.strictEqual(conferencias, 3);
  }));
} else if (caso === "tentar-lanca") {
  let conferencias = 0;
  fim(portao.insistir(function () { throw new Error("host caiu"); }, function () {
    conferencias += 1;
    return { ok: true };
  }, [5, 5]).then(function (r) {
    assert.strictEqual(r.ok, false);
    assert.ok(String(r.erro).indexOf("host caiu") >= 0);
    assert.strictEqual(conferencias, 0);
  }));
} else if (caso === "conferir-lanca-e-recupera") {
  // conferir que LANÇA conta como "ainda não conferiu": espera e tenta de
  // novo — o transiente do host é exatamente o que se está atravessando.
  let conferencias = 0;
  fim(portao.insistir(function () {}, function () {
    conferencias += 1;
    if (conferencias < 3) { throw new Error("transiente"); }
    return { ok: true, valor: "recuperou" };
  }, [5, 5]).then(function (r) {
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.valor, "recuperou");
    assert.strictEqual(conferencias, 3);
  }));
} else if (caso === "conferir-lanca-ate-o-fim") {
  fim(portao.insistir(function () {}, function () {
    throw new Error("morreu de vez");
  }, [5]).then(function (r) {
    assert.strictEqual(r.ok, false);
    assert.ok(String(r.erro).indexOf("morreu de vez") >= 0);
  }));
} else if (caso === "derivar-feitas") {
  const d = portao.derivarFeitas;
  const zerado = JSON.stringify({comecar: false, decupar: false, montar: false, refinar: false, finalizar: false});
  // projeto virgem (JSON.stringify: objetos nascem no realm do vm — o
  // deepStrictEqual entre realms compara protótipos e falha à toa)
  assert.strictEqual(JSON.stringify(d({}, {})), zerado);
  // a contradição viva do mapa §6.1: cache diz feito, memória diz não —
  // o ✓ deriva da memória e a contradição morre na exibição
  const cacheTudo = {nav: {feitas: {comecar: true, decupar: true, montar: true, refinar: true, finalizar: true}}};
  assert.strictEqual(JSON.stringify(d({setup: {concluido: false}}, cacheTudo)), zerado);
  // setup completo na memória
  const setupOk = {concluido: true, origem: {binNodeId: "b1"}};
  let r = d({setup: setupOk}, {});
  assert.strictEqual(r.comecar, true);
  assert.strictEqual(r.decupar, false);
  // decupagem apontada na memória prova o decupar
  r = d({setup: setupOk, decupagens: {movimento: "DECUPADO_OURO_manifest.json"}}, {});
  assert.strictEqual(r.decupar, true);
  // cadeia: decupagem sem setup não conta
  r = d({decupagens: {movimento: "m.json"}}, {});
  assert.strictEqual(r.decupar, false);
  // pool real contada no estado também prova o decupar
  r = d({setup: setupOk}, {pool: {count: 12}});
  assert.strictEqual(r.decupar, true);
  // receita salva sem markers NÃO conta o montar (R7: needs_replant)
  r = d({setup: setupOk, camadas: [{id: "c1"}]}, {});
  assert.strictEqual(r.montar, false);
  r = d({setup: setupOk, camadas: [{id: "c1", realizacao: {estado: "needs_replant"}}]}, {});
  assert.strictEqual(r.montar, false);
  // só a grade conferida na timeline prova o montar
  r = d({setup: setupOk, camadas: [{id: "c1", realizacao: {estado: "realized", sequenceId: "s1"}}]}, {});
  assert.strictEqual(r.montar, true);
  // montagem sem batida não deixa rastro na memória — vale o cache, na cadeia
  r = d({setup: setupOk}, {nav: {feitas: {montar: true}}});
  assert.strictEqual(r.montar, true);
  // refinar/finalizar só existem no host — valem pelo cache, NA CADEIA
  r = d({setup: setupOk, camadas: [{id: "c1", realizacao: {estado: "realized", sequenceId: "s1"}}]}, {nav: {feitas: {refinar: true, finalizar: true}}});
  assert.strictEqual(r.refinar, true);
  assert.strictEqual(r.finalizar, true);
  r = d({setup: setupOk}, {nav: {feitas: {refinar: true}}});
  assert.strictEqual(r.refinar, false);
  // fallback: setup só no estado (memória ilegível) ainda conta
  r = d(null, {setup: setupOk});
  assert.strictEqual(r.comecar, true);
  process.exit(0);
} else if (caso === "wiz-do-setup") {
  const base = function () {
    return {passo: 1, modo: "bin", pastaPath: "", bin: null, bins: null, scan: null,
      orient: "horizontal", resol: "1080p", customW: 1920, customH: 1080, resolTocada: false,
      fpsMode: "material", fpsCustom: 30, temFala: true, temMusica: false, proxies: true,
      seqCriada: null};
  };
  const setupCheio = {
    concluido: true, seqNome: "VIBE ▸ BRUTOS (não edite aqui)", seqEdicao: "VIBE ▸ EDIÇÃO A",
    orientacao: "vertical", w: 1080, h: 1920, fps: 59.94,
    tem_fala: false, tem_musica: true, proxies: false,
    origem: {tipo: "bin", binNodeId: "b7", binNome: "BRUTOS", binCaminho: "CASAMENTO/BRUTOS"}
  };
  let w = portao.wizDoSetup(setupCheio, base());
  // voltar = editar: abre no passo 1, PREENCHIDO, sem re-escanear
  assert.strictEqual(w.passo, 1);
  assert.strictEqual(w.deSetup, true);
  assert.strictEqual(w.scan, null);
  assert.strictEqual(w.modo, "bin");
  assert.strictEqual(w.bin.nodeId, "b7");
  assert.strictEqual(w.bin.caminho, "CASAMENTO/BRUTOS");
  assert.strictEqual(w.orient, "vertical");
  assert.strictEqual(w.resol, "1080p");        // 1080x1920 = 1080p em pé
  assert.strictEqual(w.resolTocada, true);     // a escolha salva manda; o scan não sobrescreve
  assert.strictEqual(w.fpsMode, "outro");
  assert.strictEqual(w.fpsCustom, 59.94);
  assert.strictEqual(w.temFala, false);
  assert.strictEqual(w.temMusica, true);
  assert.strictEqual(w.proxies, false);
  assert.strictEqual(w.seqCriada.nome, setupCheio.seqNome);
  assert.strictEqual(w.seqCriada.reusada, true);
  // resolução fora dos presets vira custom
  w = portao.wizDoSetup({w: 2560, h: 1440, origem: {binNodeId: "b1"}}, base());
  assert.strictEqual(w.resol, "custom");
  assert.strictEqual(w.customW, 2560);
  assert.strictEqual(w.customH, 1440);
  // campos ausentes ficam nos defaults do base
  w = portao.wizDoSetup({}, base());
  assert.strictEqual(w.bin, null);
  assert.strictEqual(w.temFala, true);
  assert.strictEqual(w.proxies, true);
  assert.strictEqual(w.resolTocada, false);
  assert.strictEqual(w.seqCriada, null);
  assert.strictEqual(w.deSetup, true);
  process.exit(0);
} else {
  throw new Error("caso desconhecido: " + caso);
}
"""


def _rodar(caso):
    subprocess.run(
        ["node", "-e", HARNESS, caso, str(PORTAO_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True,
    )


def test_insistir_conferiu_de_primeira_nao_espera():
    _rodar("conferiu-de-primeira")


def test_insistir_conferiu_na_segunda_espera():
    _rodar("conferiu-na-espera")


def test_insistir_admite_falha_real_depois_das_esperas():
    _rodar("falha-real")


def test_insistir_devolve_o_erro_de_um_tentar_que_lanca():
    _rodar("tentar-lanca")


def test_insistir_atravessa_conferir_que_lanca_transitoriamente():
    _rodar("conferir-lanca-e-recupera")


def test_insistir_expoe_o_erro_se_o_conferir_lanca_ate_o_fim():
    _rodar("conferir-lanca-ate-o-fim")


def test_derivar_feitas_e_a_verdade_derivada_em_cadeia():
    _rodar("derivar-feitas")


def test_wiz_do_setup_reconstroi_o_wizard_preenchido():
    _rodar("wiz-do-setup")


def test_comecar_conclui_numa_transacao_unica_e_volta_preenchido():
    src = FLUXO_JS.read_text(encoding="utf-8")
    # transação única: memória → conferência insistente → estado → cache do ✓
    trans = src[src.index("async function concluirComecar"):src.index("function erroLeigo")]
    assert "salvarMemoria({ setup: setup })" in trans
    assert "VIBE.portao.insistir" in trans
    assert "configuracaoSalvaConfere(setup)" in trans
    ordem_mem = trans.index("salvarMemoria({ setup: setup })")
    ordem_conf = trans.index("configuracaoSalvaConfere(setup)")
    ordem_patch = trans.index("est.patch({ setup: setup })")
    ordem_feito = trans.index('marcarFeito("comecar", true, false)')
    assert ordem_mem < ordem_conf < ordem_patch < ordem_feito
    # falhou no meio = desfaz o concluído na memória (nada de meio-estado)
    assert trans.index("concluido: false") < ordem_patch
    assert "await concluirComecar(setup)" in src
    # Refazer desfaz as TRÊS verdades juntas e reabre PREENCHIDO
    refazer = src[src.index('"Refazer configuração"'):src.index("function wsteps")]
    assert "concluido: false" in refazer
    assert "wizDoSetup" in refazer
    # entrada do Começar com setup gravado reabre o wizard preenchido
    entrada = src[src.index("VIBE.estacoes.comecar"):src.index("function renderResumoProjeto")]
    assert "wizDoSetup" in entrada


def test_modulos_reaproveitam_estacoes_que_derivam_o_feito_da_memoria():
    nav = (RAIZ / "extension-vibe" / "js" / "v4" / "nav.js").read_text(encoding="utf-8")
    src = FLUXO_JS.read_text(encoding="utf-8")
    # A casca plana não desenha um segundo indicador de conclusão. Depois do
    # cutover F6 nenhuma estação legada tem superfície pública; elas
    # continuam existindo como MOTOR, alcançadas por
    # caminhos internos ou hospedadas invisíveis por quem precisa delas.
    assert "function renderEstacaoLegada" in nav
    assert 'renderEstacaoLegada("finalizar"' not in nav
    assert "ui.stepper" not in nav
    for estacao in ("comecar", "decupar", "montar", "refinar"):
        assert f"VIBE.estacoes.{estacao}" in src, \
            f"a estação {estacao} continua definida em fluxo.js (o motor não foi podado)"
    musica = (RAIZ / "extension-vibe" / "js" / "v4" / "produzir-musica.js").read_text(encoding="utf-8")
    assert "VIBE.estacoes.montar(" in musica, \
        "a etapa 4 hospeda o Montar invisível pra usar fluxoGrade.aplicarCamada"
    assert "function feitasDerivadas" in src
    feitas = src[src.index("function feitasDerivadas"):src.index("function marcarFeito")]
    assert "VIBE.portao.derivarFeitas" in feitas
    # nenhuma decisão de exibição lê mais o cache cru nav.feitas
    assert ".feitas || {}).decupar" not in src
    assert ".feitas || {}).montar" not in src
    assert ".feitas || {}).refinar" not in src
    assert ".feitas || {}).finalizar" not in src


def test_entrar_no_decupar_nunca_e_bloqueado():
    src = FLUXO_JS.read_text(encoding="utf-8")
    dec = src[src.index("VIBE.estacoes.decupar"):src.index("function renderDecupar")]
    # o que falta vira AVISO com botão de resolver — entrar sempre pode
    assert "Termine a etapa Material antes de decupar." in dec
    assert "Resolver no Preparar" in dec
    # o redirect forçado (que zerava o wizard — beco do mapa §6.7) morreu
    assert "wizFresh" not in dec
    assert "irEstacao(\"comecar\"); }, 0)" not in dec


PONTE_HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const caso = process.argv[1];
const pontePath = process.argv[2];

// fila de respostas do host: cada evalScript consome uma ("__lixo__" = resposta
// ilegível; o BOOT do ponte.js consome a primeira). Fila vazia -> lixo.
const respostas = [];
const fakeCep = {
  evalScript: function (script, cb) {
    const r = respostas.length ? respostas.shift() : "__lixo__";
    setTimeout(function () { cb(r); }, 1);
  }
};
const fakeFs = {
  mkdirSync: function () {}, existsSync: function () { return false; },
  writeFileSync: function () {}, readFileSync: function () { throw new Error("ENOENT"); },
  unlinkSync: function () {}, readdirSync: function () { return []; },
  statSync: function () { throw new Error("ENOENT"); }
};
function join() { return Array.prototype.slice.call(arguments).join("/").replace(/\/+/, "/"); }
const VIBE = {
  env: {fs: fakeFs, path: {}, isCEP: true, isMac: false, cep: fakeCep,
    join: join, dirname: function (p) { return String(p).replace(/\/[^\/]+$/, ""); }},
  config: {TMP: "/tmp", JSX: "/jsx", BRAIN: "/brain", VENV_PY: "python",
    PY_MAIN: "py", PY_MAIN_ARGS: ["-3.12"]},
  estado: {dados: function () { return {}; }, patch: function () {},
    definirProjeto: function () {}}
};
const window = {
  VIBE: VIBE,
  cep_node: {require: function () { return {execFileSync: function () { return "python\n"; },
    spawn: function () { throw new Error("sem spawn no teste"); },
    exec: function () {}, execSync: function () { return ""; }}; }},
  addEventListener: function () {}, confirm: function () { return true; }
};
window.window = window;
const contexto = {window: window, process: {env: {}}, Promise, setTimeout, clearTimeout,
  console, JSON, Array, Number, String, Math, Date};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(pontePath, "utf8"), contexto, {filename: pontePath});
const ponte = VIBE.ponte;

function fim(p) {
  p.then(() => process.exit(0), (e) => { console.error(e && e.stack || e); process.exit(1); });
}
const OK_PROJ = 'OK {"path":"C:/proj/meu.prproj","documentID":"DOC1"}';
const OK_SEM_PATH = 'OK {"path":"","documentID":""}';

if (caso === "classificar") {
  const c = ponte._classificarProjeto;
  const antes = {ultimoId: "DOC1", ultimoPath: "C:/proj/meu.prproj", ultimoDir: "C:/proj"};
  // engasgo NUNCA vira carimbo "nao-salvo"
  assert.strictEqual(c({erro: true}, antes), "sem-host");
  assert.strictEqual(c({erro: true}, null), "sem-host");
  assert.strictEqual(c(null, antes), "sem-host");
  // path vazio DE VERDADE (host respondeu) continua nao-salvo
  assert.strictEqual(c({path: ""}, antes), "nao-salvo");
  // ramos atuais INALTERADOS (regressão)
  assert.strictEqual(c({path: "C:/proj/meu.prproj", id: "DOC1"}, {}), "igual");
  assert.strictEqual(c({path: "C:/proj/meu.prproj", dir: "C:/proj", id: "DOC1"}, antes), "igual");
  assert.strictEqual(c({path: "C:/proj/novo.prproj", dir: "C:/proj", id: "DOC1"}, antes), "rename");
  assert.strictEqual(c({path: "D:/outra/meu.prproj", dir: "D:/outra", id: "DOC1"}, antes), "save-as");
  assert.strictEqual(c({path: "C:/proj/outro.prproj", dir: "C:/proj", id: "DOC2"}, antes), "outro-projeto");
  assert.strictEqual(c({path: "C:/proj/meu.prproj", dir: "C:/proj", id: "DOC2"}, antes), "igual");
  process.exit(0);
} else if (caso === "info-erro") {
  // resposta ilegível -> {erro:true}, nunca mais path vazio silencioso
  respostas.push("__lixo__");
  fim(ponte.projetoInfo().then(function (info) {
    assert.strictEqual(info.erro, true);
    assert.strictEqual(info.path, "");
    assert.strictEqual(info.fonte, "erro");
  }));
} else if (caso === "reconciliar-recupera") {
  // 1ª leitura engasga, a re-tentativa (~400ms) lê o projeto -> evento real
  respostas.push("__lixo__", OK_PROJ);
  fim(ponte.reconciliarProjeto().then(function (rec) {
    assert.strictEqual(rec.evento, "igual");
    assert.strictEqual(rec.path, "C:/proj/meu.prproj");
    assert.strictEqual(rec.id, "DOC1");
  }));
} else if (caso === "reconciliar-sem-host") {
  // engasgo persistente -> sem-host (não "nao-salvo")
  respostas.push("__lixo__", "__lixo__");
  fim(ponte.reconciliarProjeto().then(function (rec) {
    assert.strictEqual(rec.evento, "sem-host");
  }));
} else if (caso === "reconciliar-nao-salvo-real") {
  // host RESPONDE com path vazio -> nao-salvo de verdade (sem re-tentativa)
  respostas.push(OK_SEM_PATH);
  fim(ponte.reconciliarProjeto().then(function (rec) {
    assert.strictEqual(rec.evento, "nao-salvo");
  }));
} else {
  throw new Error("caso desconhecido: " + caso);
}
"""


def _rodar_ponte(caso):
    subprocess.run(
        ["node", "-e", PONTE_HARNESS, caso, str(PONTE_JS)],
        cwd=RAIZ, check=True, capture_output=True, text=True, timeout=30,
    )


def test_classificador_do_projeto_distingue_engasgo_de_nao_salvo():
    _rodar_ponte("classificar")


def test_projetoinfo_marca_erro_em_resposta_ilegivel():
    _rodar_ponte("info-erro")


def test_reconciliar_re_tenta_uma_vez_e_recupera_o_projeto():
    _rodar_ponte("reconciliar-recupera")


def test_reconciliar_persiste_engasgo_como_sem_host():
    _rodar_ponte("reconciliar-sem-host")


def test_reconciliar_mantem_nao_salvo_quando_o_host_responde_path_vazio():
    _rodar_ponte("reconciliar-nao-salvo-real")


def test_fork_de_projeto_com_documentid_continua_isolado_apos_releitura():
    """O GUID gravado por forkProjeto precisa vencer o documentID herdado do Save As."""
    src = PONTE_JS.read_text(encoding="utf-8")
    fn = src[src.index("function resolverId"):src.index("\n  function ", src.index("function resolverId") + 1)]
    assert fn.index("mapa[pp]") < fn.index("if (documentID)")


def test_guarda_do_projeto_nao_sermoneia_com_host_mudo():
    src = FLUXO_JS.read_text(encoding="utf-8")
    guarda = src[src.index("function guardaProjeto"):src.index("function avisoSaveAs")]
    # sem-host: toast honesto + re-tentativa via insistir; o sermão do Ctrl+S
    # fica SÓ no ramo nao-salvo (host respondendo com path vazio de verdade).
    assert "sem-host" in guarda
    assert "Não consegui conferir o projeto — tento de novo sozinho." in guarda
    assert "VIBE.portao.insistir" in guarda
    sermao = "Salve o projeto (Ctrl+S) antes"
    assert guarda.count(sermao) == 1
    assert guarda.index('"nao-salvo"') < guarda.index(sermao)


def test_grade_sem_meia_verdade_markers_antes_da_memoria():
    src = FLUXO_JS.read_text(encoding="utf-8")
    # plantarCamada: os markers (reconstruir) vêm ANTES do salvarMem, e a
    # camada SAI da lista se o plantio falhar (rollback) — mapa §6.6
    pl = src[src.index("async function plantarCamada"):src.index("async function aplicarCamada")]
    assert pl.index("reconstruirTudo()") < pl.index("salvarMem()")
    assert "splice" in pl
    # aplicarCamada (nova): passa pelo plantio transacional
    ap = src[src.index("async function aplicarCamada"):src.index("function confirmarPosicao")]
    assert "plantarCamada(nova, ancora, opcoes)" in ap
    # edição de camada existente: mesma ordem (reconstruir → salvar) + desfazer
    assert ap.index("await reconstruirTudo()") < ap.index("salvarMem()")
    assert "antesCam" in ap
    # reconstruirTudo NUNCA desiste em silêncio e reporta por camada
    rt = src[src.index("async function reconstruirTudo"):src.index("function atualizarSelectDiretor")]
    assert "porCam" in rt
    assert "Não consegui refazer as grades" in rt
    # resultado pendente de grade também só fica com markers plantados
    rp = src[src.index('item.acao === "grade"'):src.index('item.acao === "audio"')]
    assert "plantarCamada" in rp
    assert "salvarMem();" not in rp


def test_index4_carrega_o_portao_antes_da_ponte_e_do_fluxo():
    html = INDEX4.read_text(encoding="utf-8")
    assert '<script src="js/v4/portao.js"></script>' in html
    assert html.index("js/v4/portao.js") < html.index("js/v4/ponte.js")


def test_fluxo_re_confere_antes_de_desistir_nos_portoes_do_mapa():
    src = FLUXO_JS.read_text(encoding="utf-8")
    # F9A substituiu o portão que trazia a timeline lembrada para frente: agora
    # o gesto resolve a fotografia ativa e não cria/renomeia/ativa por conta própria.
    corpo = src[src.index("async function garantirEdicaoAtiva"):src.index("function diretorConfigAtual")]
    assert "sequenceContext.resolverAcao" in corpo
    assert "ponte.renomearSeq" not in corpo
    assert "ponte.criarSequencia" not in corpo
    assert "ponte.ativarSeq" not in corpo
    # garantirEdicao confirma a criação com insistência (§3.4)
    ged = src[src.index("function garantirEdicao("):src.index("function wizPasso2")]
    assert "VIBE.portao.insistir" in ged
    # wizard passo 3 insiste na ativação (§3.5)
    p3 = src[src.index("function wizPasso3"):src.index("function erroLeigo")]
    assert "VIBE.portao.insistir" in p3
    assert "timeline de edição não ficou ativa" in p3
    # "Confirmar e rodar" atravessa a listagem transiente (§3.14)
    cr = src[src.index('var confirmar = ui.botao("Confirmar e rodar"'):]
    cr = cr[:cr.index("runner.registrar(confirmar)")]
    assert "VIBE.portao.insistir" in cr
    assert "Nada foi montado." in cr
    # o padrão antigo (ativa e desiste sem re-conferir) morreu
    assert "ativarEdicaoConfirmada" not in src
