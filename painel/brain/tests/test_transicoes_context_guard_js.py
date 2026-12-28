"""CPA-004/005: Transicoes nao atravessam projeto ou sequencia."""

import json
import subprocess

from brain.tests.test_portas_ui_js import HARNESS, PORTAS_JS, ROOT


def _rodar_porta(cenario: str) -> None:
    resultado = subprocess.run(
        ["node", "-e", HARNESS + cenario, str(PORTAS_JS)],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
    )
    assert resultado.returncode == 0, resultado.stderr


def test_porta_aberta_em_a_recusa_projeto_ou_sequencia_b_sem_mutar():
    _rodar_porta(
        r"""
function botao(root, inicio) {
  return root.querySelectorAll("button").filter(function (b) {
    return b.children[0] && String(b.children[0].innerHTML).indexOf(inicio) === 0;
  })[0] || null;
}
async function drenar() { for (let i = 0; i < 12; i += 1) { await Promise.resolve(); } }

(async function () {
  let projeto = "projeto-a";
  let contexto = {projectId:"projeto-a", sequenceID:"seq-a", nome:"A"};
  const mutacoes = [], encerrados = [];
  VIBE.ponte.projetoAtual = function () { return {id:projeto}; };
  VIBE.ponte.jsonDe = function (raw) { return raw; };
  VIBE.ponte.evalJsx = function (fn, args) {
    mutacoes.push({fn:fn, args:args});
    return Promise.resolve({ok:true, pontos:1, falhas:0, avisos:[]});
  };
  VIBE.sequenceContext = {
    capturar:function () { return Promise.resolve(Object.assign({}, contexto)); },
    resolverAcao:function () { return Promise.resolve(Object.assign({}, contexto)); },
    encerrarAcao:function (ctx) { encerrados.push(ctx); }
  };

  let view = montar(2);
  await drenar();
  view.host.querySelector(".pt-ov").disparar("click");
  projeto = "projeto-b";
  contexto = {projectId:"projeto-b", sequenceID:"seq-b", nome:"B"};
  let aplicar = botao(view.host, "Aplicar nos cortes");
  aplicar.disparar("click");
  await drenar();
  assert.strictEqual(mutacoes.length, 0, "a porta de A nao pode aplicar no projeto B");
  assert.strictEqual(aplicar.getAttribute("disabled"), null, "a recusa precisa liberar o botao");
  assert.strictEqual(encerrados.length, 1, "o contexto recusado tambem precisa ser encerrado");
  assert.ok(toasts.some(function (item) { return item.tipo === "info" && /projeto|sequ.ncia/i.test(item.msg); }),
    "troca de contexto precisa ser explicada sem criar falha persistente em B");
  assert.ok(!toasts.some(function (item) { return item.tipo === "erro" && /projeto|sequ.ncia/i.test(item.msg); }));

  projeto = "projeto-a";
  contexto = {projectId:"projeto-a", sequenceID:"seq-a", nome:"A"};
  view = montar(2);
  await drenar();
  view.host.querySelector(".pt-ov").disparar("click");
  contexto = {projectId:"projeto-a", sequenceID:"seq-outra", nome:"Outra"};
  aplicar = botao(view.host, "Aplicar nos cortes");
  aplicar.disparar("click");
  await drenar();
  assert.strictEqual(mutacoes.length, 0, "a porta de seq-a nao pode aplicar na outra sequencia");
  assert.strictEqual(aplicar.getAttribute("disabled"), null);
  assert.strictEqual(encerrados.length, 2);
  assert.ok(!toasts.some(function (item) { return item.tipo === "erro" && /projeto|sequ.ncia/i.test(item.msg); }),
    "troca de sequencia e recusa de contexto, nao falha persistente do projeto");
})().catch(function (error) { console.error(error.stack || error); process.exitCode = 1; });
"""
    )


def test_aplicar_e_sfx_usam_contexto_sequence_id_encerram_e_bloqueiam_duplo_clique():
    _rodar_porta(
        r"""
function botao(root, inicio) {
  return root.querySelectorAll("button").filter(function (b) {
    return b.children[0] && String(b.children[0].innerHTML).indexOf(inicio) === 0;
  })[0] || null;
}
async function drenar() { for (let i = 0; i < 12; i += 1) { await Promise.resolve(); } }

(async function () {
  const contexto = {projectId:"projeto-a", sequenceID:"seq-a", nome:"A"};
  const chamadas = [], resolvidas = [], encerradas = [];
  VIBE.ponte.projetoAtual = function () { return {id:"projeto-a"}; };
  VIBE.ponte.jsonDe = function (raw) { return raw; };
  VIBE.ponte.evalJsx = function (fn, args) {
    chamadas.push({fn:fn, args:args.slice()});
    return Promise.resolve(fn === "trAplicar" ?
      {ok:true, pontos:1, falhas:0, avisos:[]} : {ok:true, track:"A3", avisos:[]});
  };
  VIBE.sequenceContext = {
    capturar:function () { return Promise.resolve(Object.assign({}, contexto)); },
    resolverAcao:function (nome) { resolvidas.push(nome); return Promise.resolve(Object.assign({}, contexto)); },
    encerrarAcao:function (ctx) { encerradas.push(ctx); }
  };

  const view = montar(2);
  await drenar();
  view.host.querySelector(".pt-ov").disparar("click");
  const aplicar = botao(view.host, "Aplicar nos cortes");
  aplicar.disparar("click");
  aplicar.disparar("click");
  await drenar();
  assert.strictEqual(chamadas.length, 1, "duplo clique deve gerar no maximo uma aplicacao");
  assert.strictEqual(chamadas[0].fn, "trAplicar");
  assert.strictEqual(chamadas[0].args[chamadas[0].args.length - 1], "seq-a");
  assert.strictEqual(aplicar.getAttribute("disabled"), null, "sucesso libera o botao");

  const playhead = botao(view.host, "Som no playhead");
  playhead.disparar("click");
  playhead.disparar("click");
  await drenar();
  assert.strictEqual(chamadas.length, 2, "duplo clique deve gerar no maximo um SFX");
  assert.strictEqual(chamadas[1].fn, "trSfxPlayhead");
  assert.strictEqual(chamadas[1].args[chamadas[1].args.length - 1], "seq-a");
  assert.strictEqual(playhead.getAttribute("disabled"), null);
  assert.deepStrictEqual(resolvidas, ["Aplicar transições", "Colocar SFX no playhead"]);
  assert.strictEqual(encerradas.length, 2);
  assert.ok(encerradas.every(function (ctx) { return ctx.sequenceID === "seq-a"; }));
})().catch(function (error) { console.error(error.stack || error); process.exitCode = 1; });
"""
    )


def test_busy_libera_em_resultado_parcial_erro_e_recusa_de_contexto():
    _rodar_porta(
        r"""
function botao(root, inicio) {
  return root.querySelectorAll("button").filter(function (b) {
    return b.children[0] && String(b.children[0].innerHTML).indexOf(inicio) === 0;
  })[0] || null;
}
async function drenar() { for (let i = 0; i < 16; i += 1) { await Promise.resolve(); } }

(async function () {
  const contexto = {projectId:"projeto-a", sequenceID:"seq-a", nome:"A"};
  let resposta = "parcial", recusar = false, chamadas = 0;
  VIBE.ponte.projetoAtual = function () { return {id:"projeto-a"}; };
  VIBE.ponte.jsonDe = function (raw) { return raw; };
  VIBE.ponte.evalJsx = function () {
    chamadas += 1;
    if (resposta === "erro") { return Promise.reject(new Error("Premiere recusou")); }
    return Promise.resolve({ok:false, parcial:true, pontos:1, falhas:1, avisos:["um corte falhou"]});
  };
  VIBE.sequenceContext = {
    capturar:function () { return Promise.resolve(Object.assign({}, contexto)); },
    resolverAcao:function () {
      return recusar ? Promise.reject(new Error("Acao cancelada. Nada foi alterado.")) :
        Promise.resolve(Object.assign({}, contexto));
    },
    encerrarAcao:function () {}
  };

  let view = montar(2);
  await drenar();
  view.host.querySelector(".pt-ov").disparar("click");
  let aplicar = botao(view.host, "Aplicar nos cortes");
  aplicar.disparar("click");
  aplicar.disparar("click");
  await drenar();
  assert.strictEqual(chamadas, 1, "parcial tambem bloqueia duplo clique");
  assert.strictEqual(aplicar.getAttribute("disabled"), null, "parcial libera o botao");

  resposta = "erro";
  view = montar(2);
  await drenar();
  view.host.querySelector(".pt-ov").disparar("click");
  aplicar = botao(view.host, "Aplicar nos cortes");
  aplicar.disparar("click");
  await drenar();
  assert.strictEqual(chamadas, 2);
  assert.strictEqual(aplicar.getAttribute("disabled"), null, "erro do Premiere libera o botao");

  recusar = true;
  view = montar(2);
  await drenar();
  view.host.querySelector(".pt-ov").disparar("click");
  aplicar = botao(view.host, "Aplicar nos cortes");
  aplicar.disparar("click");
  await drenar();
  assert.strictEqual(chamadas, 2, "recusa de contexto nao chama o JSX");
  assert.strictEqual(aplicar.getAttribute("disabled"), null, "recusa libera o botao");
})().catch(function (error) { console.error(error.stack || error); process.exitCode = 1; });
"""
    )


def test_debounce_criado_em_a_nunca_salva_na_memoria_de_b():
    _rodar_porta(
        r"""
let projeto = "projeto-a", proximoTimer = 1;
const timers = {}, salvamentos = [];
context.setTimeout = function (fn, ms) {
  const id = proximoTimer; proximoTimer += 1; timers[id] = {fn:fn, ms:ms}; return id;
};
context.clearTimeout = function (id) { delete timers[id]; };
function rodarTimers() {
  const lista = Object.keys(timers).map(function (id) { return timers[id]; });
  Object.keys(timers).forEach(function (id) { delete timers[id]; });
  lista.forEach(function (item) { assert.strictEqual(item.ms, 350); item.fn(); });
}
VIBE.ponte.projetoAtual = function () { return {id:projeto}; };
VIBE.ponte.salvarMemoria = function (patch) { salvamentos.push({projeto:projeto, patch:patch}); };
VIBE.sequenceContext = {
  capturar:function () { return Promise.resolve({projectId:projeto, sequenceID:"seq-a"}); },
  resolverAcao:function () { return Promise.resolve({projectId:projeto, sequenceID:"seq-a"}); },
  encerrarAcao:function () {}
};

const view = montar(2);
const favorito = view.host.querySelector(".pt-star");
assert.ok(favorito && (favorito.listeners.click || []).length > 0,
  "o gatilho do debounce precisa ser um favorito realmente clicavel");
favorito.disparar("click");
assert.ok(Object.keys(timers).length > 0, "favoritar precisa criar a pendencia de salvamento");
projeto = "projeto-b";
rodarTimers();
assert.deepStrictEqual(salvamentos, [], "ajuste pendente de A nao pode cair na memoria de B");
"""
    )


def test_helper_antigo_nao_intercepta_aplicar_transicoes_cep():
    _rodar_porta(
        r"""
function botao(root, inicio) {
  return root.querySelectorAll("button").filter(function (b) {
    return b.children[0] && String(b.children[0].innerHTML).indexOf(inicio) === 0;
  })[0] || null;
}
async function drenar() { for (let i = 0; i < 24; i += 1) { await Promise.resolve(); } }

(async function () {
  const contexto = {projectId:"projeto-a", sequenceID:"seq-a", nome:"A"};
  const chamadas = [], encerradas = [], arquivosTransicao = [];
  let helperTocado = 0;
  VIBE.ponte.projetoAtual = function () { return {id:"projeto-a"}; };
  VIBE.env.isMac = false;
  VIBE.ponte.jsonDe = function (raw) { return raw; };
  VIBE.ponte.evalJsx = function (fn, args) {
    chamadas.push({fn:fn, args:args.slice()});
    return Promise.resolve({ok:true, pontos:1, falhas:0, avisos:[]});
  };
  VIBE.sequenceContext = {
    capturar:function () { return Promise.resolve(Object.assign({}, contexto)); },
    resolverAcao:function () { return Promise.resolve(Object.assign({}, contexto)); },
    encerrarAcao:function (ctx) { encerradas.push(ctx); }
  };
  VIBE.env.os = {tmpdir:function () { return "C:/Temp"; }};
  VIBE.env.fs.writeFileSync = function (path) { arquivosTransicao.push(String(path)); };
  VIBE.env.fs.renameSync = function (origem, destino) {
    arquivosTransicao.push(String(origem)); arquivosTransicao.push(String(destino));
  };
  VIBE.rampHelperSaudavel = function () {
    helperTocado += 1;
    return Promise.reject(new Error("helper antigo sem transicao_commit_v1"));
  };

  const view = montar(2);
  await drenar();
  view.host.querySelector(".pt-ov").disparar("click");
  const aplicar = botao(view.host, "Aplicar nos cortes");
  aplicar.disparar("click");
  aplicar.disparar("click");
  await drenar();

  assert.strictEqual(helperTocado, 0, "Transicoes nao pode consultar o Helper reservado ao Speed Ramp");
  assert.strictEqual(chamadas.length, 1, "um CTA gera uma unica chamada CEP mesmo com Helper antigo");
  assert.strictEqual(chamadas[0].fn, "trAplicar");
  assert.strictEqual(chamadas[0].args.length, 13, "trAplicar recebe os 12 argumentos e o sequenceID");
  assert.strictEqual(chamadas[0].args[12], "seq-a");
  assert.deepStrictEqual(arquivosTransicao.filter(function (path) {
    return /transicao_commit|resultado_transicao_commit/i.test(path);
  }), [], "a rota CEP nao cria job, trigger ou result de transicao_commit");
  assert.strictEqual(encerradas.length, 1, "o guard encerra exatamente o contexto usado pelo CTA");
  assert.strictEqual(aplicar.getAttribute("disabled"), null, "o CTA volta ao estado pronto");
})().catch(function (error) { console.error(error.stack || error); process.exitCode = 1; });
"""
    )




def test_abertura_superada_refotografa_antes_do_cta_e_aplica_no_mesmo_contexto():
    """Quebra protegida: guardar o erro transitório da abertura e matar o CTA."""
    _rodar_porta(
        r"""
function botao(root, inicio) {
  return root.querySelectorAll("button").filter(function (b) {
    return b.children[0] && String(b.children[0].innerHTML).indexOf(inicio) === 0;
  })[0] || null;
}
async function drenar() { for (let i = 0; i < 24; i += 1) { await Promise.resolve(); } }

(async function () {
  const contexto = {projectId:"projeto-a", sequenceID:"seq-a", nome:"A"};
  let capturas = 0, resolvidas = 0, mutacoes = 0;
  VIBE.ponte.projetoAtual = function () { return {id:"projeto-a"}; };
  VIBE.ponte.evalJsx = function () {
    mutacoes += 1;
    return Promise.resolve({ok:true, pontos:1, falhas:0, avisos:[]});
  };
  VIBE.sequenceContext = {
    capturar:function () {
      capturas += 1;
      if (capturas === 1) {
        const erro = new Error("A leitura da sequência ficou desatualizada. Tente de novo.");
        erro.leituraSuperada = true;
        return Promise.reject(erro);
      }
      return Promise.resolve(Object.assign({}, contexto));
    },
    resolverAcao:function () {
      resolvidas += 1;
      return Promise.resolve(Object.assign({}, contexto));
    },
    encerrarAcao:function () {}
  };

  const view = montar(2);
  await drenar();
  view.host.querySelector(".pt-ov").disparar("click");
  botao(view.host, "Aplicar nos cortes").disparar("click");
  await drenar();

  assert.strictEqual(capturas, 2,
    "a abertura transitória precisa refotografar uma vez antes de virar erro persistido");
  assert.strictEqual(resolvidas, 1, "o CTA chega ao resolverAcao real");
  assert.strictEqual(mutacoes, 1, "o contexto estável chega à aplicação");
  assert.ok(!toasts.some(function (item) { return /leitura da sequ.ncia ficou desatualizada/i.test(item.msg); }),
    "a corrida já resolvida não pode reaparecer no clique");
})().catch(function (error) { console.error(error.stack || error); process.exitCode = 1; });
"""
    )


def test_abertura_continuamente_superada_para_em_tres_fotos_sem_chamar_acao():
    """Quebra protegida: transformar refotografia da porta em loop sem limite."""
    _rodar_porta(
        r"""
function botao(root, inicio) {
  return root.querySelectorAll("button").filter(function (b) {
    return b.children[0] && String(b.children[0].innerHTML).indexOf(inicio) === 0;
  })[0] || null;
}
async function drenar() { for (let i = 0; i < 32; i += 1) { await Promise.resolve(); } }

(async function () {
  let capturas = 0, resolvidas = 0, mutacoes = 0;
  VIBE.ponte.projetoAtual = function () { return {id:"projeto-a"}; };
  VIBE.ponte.evalJsx = function () { mutacoes += 1; return Promise.resolve({ok:true, pontos:1}); };
  VIBE.sequenceContext = {
    capturar:function () {
      capturas += 1;
      const erro = new Error("A leitura da sequência ficou desatualizada. Tente de novo.");
      erro.leituraSuperada = true;
      return Promise.reject(erro);
    },
    resolverAcao:function () {
      resolvidas += 1;
      return Promise.resolve({projectId:"projeto-a", sequenceID:"seq-a", nome:"A"});
    },
    encerrarAcao:function () {}
  };

  const view = montar(2);
  await drenar();
  view.host.querySelector(".pt-ov").disparar("click");
  botao(view.host, "Aplicar nos cortes").disparar("click");
  await drenar();

  assert.strictEqual(capturas, 3, "uma abertura tem no máximo duas refotografias");
  assert.strictEqual(resolvidas, 0, "sem fotografia da abertura não existe ação segura");
  assert.strictEqual(mutacoes, 0);
  assert.strictEqual(toasts.filter(function (item) {
    return /leitura da sequ.ncia ficou desatualizada/i.test(item.msg);
  }).length, 1, "a falha bounded aparece uma vez somente no gesto do editor");
})().catch(function (error) { console.error(error.stack || error); process.exitCode = 1; });
"""
    )


def test_timeout_do_helper_descarta_preparo_e_informa_recuperacao():
    _rodar_porta(
        r"""
function botao(root, inicio) {
  return root.querySelectorAll("button").filter(function (b) {
    return b.children[0] && String(b.children[0].innerHTML).indexOf(inicio) === 0;
  })[0] || null;
}
async function drenar() { for (let i = 0; i < 24; i += 1) { await Promise.resolve(); } }

(async function () {
  const contexto = {projectId:"projeto-a", sequenceID:"seq-a", nome:"A"};
  const disco = {"C:/Temp/decupa_video_bridge_v1":true};
  const chamadas = [];
  let limpezaOk = true;
  let agora = 1000, poll = null;
  VIBE.ponte.projetoAtual = function () { return {id:"projeto-a"}; };
  VIBE.env.isMac = true;
  VIBE.sequenceContext = {capturar:function () { return Promise.resolve(contexto); },
    resolverAcao:function () { return Promise.resolve(contexto); }, encerrarAcao:function () {}};
  const view = montar(2); await drenar();
  context.Date = {now:function () { return agora; }};
  context.setInterval = function (fn) { poll = fn; return 1; };
  context.clearInterval = function () {};
  VIBE.env.os = {tmpdir:function () { return "C:/Temp"; }};
  VIBE.env.fs.existsSync = function (p) { return Object.prototype.hasOwnProperty.call(disco, String(p)); };
  VIBE.env.fs.mkdirSync = function (p) { disco[String(p)] = true; };
  VIBE.env.fs.unlinkSync = function (p) { delete disco[String(p)]; };
  VIBE.env.fs.renameSync = function (a, b) { disco[String(b)] = disco[String(a)]; delete disco[String(a)]; };
  VIBE.env.fs.readFileSync = function (p) { return disco[String(p)]; };
  VIBE.env.fs.writeFileSync = function (p, texto) { disco[String(p)] = String(texto); };
  VIBE.rampHelperSaudavel = function (capacidade) {
    assert.strictEqual(capacidade, "transicao_commit_v1");
    return Promise.resolve("nonce_transicao_123");
  };
  VIBE.ponte.jsonDe = function (raw) { return raw; };
  VIBE.ponte.evalJsx = function (fn, args) {
    chamadas.push({fn:fn, args:args.slice()});
    if (fn === "trPrepararAplicacao") {
      return Promise.resolve({ok:true, schema:1, requestId:args[args.length - 1],
        targetSequenceGuid:"seq-a", donorSequenceGuid:"doadora", expectedVideoTracks:2,
        expectedAudioTracks:2, pontos:1, avisos:[],
        cleanup:{requestId:args[args.length - 1], importedNodeIds:["ov-1", "sfx-1"], binCreated:true},
        clones:[{media:"video", donorTrack:0, donorStartTicks:"0", targetTrack:2, targetStartTicks:"100"}]});
    }
    if (fn === "trDescartarPreparacao") {
      return Promise.resolve({ok:true, limpo:limpezaOk, sequenciasRemovidas:limpezaOk ? 1 : 0,
        itensRemovidos:limpezaOk ? 2 : 0, binRemovido:limpezaOk,
        residuos:limpezaOk ? [] : ["sequência técnica"]});
    }
    throw new Error("chamada inesperada: " + fn);
  };
  view.host.querySelector(".pt-ov").disparar("click");
  botao(view.host, "Aplicar nos cortes").disparar("click");
  await drenar();
  assert.ok(poll, "o resultado do helper precisa entrar em polling");
  agora = 32050;
  poll();
  await drenar();
  assert.deepStrictEqual(chamadas.map(function (item) { return item.fn; }),
    ["trPrepararAplicacao", "trDescartarPreparacao"],
    "timeout depois do preparo precisa chamar limpeza verificável do JSX");
  assert.strictEqual(chamadas[1].args[0], "seq-a");
  assert.ok(String(chamadas[1].args[2] || "").indexOf("ov-1") >= 0,
    "a limpeza precisa receber o recibo exato dos imports criados");
  assert.ok(toasts.some(function (t) {
    return /preparo t.cnico foi removido|nada foi mantido/i.test(t.msg) && /tente de novo|helper/i.test(t.msg);
  }), "o erro precisa dizer que a limpeza foi confirmada e oferecer uma ação recuperável");

  limpezaOk = false; poll = null; agora = 40000; chamadas.length = 0;
  botao(view.host, "Aplicar nos cortes").disparar("click");
  await drenar();
  assert.ok(poll, "a segunda tentativa controlada também precisa chegar ao polling");
  agora = 71050; poll(); await drenar();
  assert.ok(toasts.some(function (t) {
    return /res.duos t.cnicos/i.test(t.msg) && /Desfazer|sem salvar/i.test(t.msg);
  }), "limpeza inconclusiva não pode afirmar sucesso; precisa indicar rollback recuperável");
})().catch(function (error) { console.error(error.stack || error); process.exitCode = 1; });
"""
    )


JSX_CONTEXT_HARNESS = r"""
const fs = require("fs");
const vm = require("vm");
const codigo = fs.readFileSync(process.argv[1], "utf8").replace(/^#target[^\n]*\n/m, "");
let sequencia = {sequenceID:"seq-b"};
const ctx = {$:{global:{}}, app:{project:{}, enableQE:function () {}}};
Object.defineProperty(ctx.app.project, "activeSequence", {
  get:function () { return sequencia; }, set:function (valor) { sequencia = valor; }
});
vm.createContext(ctx);
vm.runInContext(codigo, ctx, {filename:process.argv[1]});

let importacoes = 0, videos = 0, audios = 0;
ctx._trTpf = function () { return 1; };
ctx._trColetarSel = function () { return []; };
ctx._trPontos = function () { return {pontos:[1, 2], maxTrack:0}; };
ctx._trImportar = function () { importacoes += 1; return {}; };
ctx._trAparOverlay = function () { return 8; };
ctx._trColocarVideo = function () { videos += 1; return {clip:null}; };
ctx._trColocarAudio = function () { audios += 1; return {clip:null}; };
ctx._trAudioLivre = function () { return 0; };

const aplicarErrado = ctx.$.global.trAplicar(
  "overlay.mov", "som.wav", "Screen", 8, false, 1.5, 1, 1920, 1080, 0, 100, "ambos", "seq-a"
);
const playheadErrado = ctx.$.global.trSfxPlayhead("som.wav", 1, 100, "seq-a");
const recusado = {aplicar:aplicarErrado, playhead:playheadErrado,
  importacoes:importacoes, videos:videos, audios:audios};

sequencia = {sequenceID:"seq-a"};
importacoes = 0; videos = 0; audios = 0;
ctx._trColocarVideo = function () {
  videos += 1;
  sequencia = {sequenceID:"seq-b"};
  return {clip:null};
};
const trocaNoMeio = ctx.$.global.trAplicar(
  "overlay.mov", "", "Screen", 8, false, 1.5, 1, 1920, 1080, 0, 100, "video", "seq-a"
);

process.stdout.write(JSON.stringify({recusado:recusado, trocaNoMeio:trocaNoMeio,
  importacoesDepois:importacoes, videosDepois:videos, audiosDepois:audios}));
"""


def test_jsx_verifica_sequence_id_antes_e_entre_mutacoes():
    transicoes_jsx = ROOT / "jsx" / "transicoes.jsx"
    resultado = subprocess.run(
        ["node", "-e", JSX_CONTEXT_HARNESS, str(transicoes_jsx)],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    prova = json.loads(resultado.stdout)

    assert prova["recusado"]["aplicar"].startswith("ERRO ")
    assert prova["recusado"]["playhead"].startswith("ERRO ")
    assert prova["recusado"]["importacoes"] == 0
    assert prova["recusado"]["videos"] == 0
    assert prova["recusado"]["audios"] == 0
    assert prova["videosDepois"] == 1
    assert prova["audiosDepois"] == 0
    assert "sequ" in prova["trocaNoMeio"].lower()
