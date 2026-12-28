"use strict";
// Etapa 4 «Música e batida» da aba «Produzir» — PARTE B (fatia F4.4b).
// SPEC-PRODUZIR §2.4 itens d/e/f, §8 ações 11-14 (inclui a 19ª), decisões 26.a
// e 26.c, resposta Q1 do orquestrador, R13 — com copy e interação do protótipo
// ratificado pelo dono no GATE F2 (prototipo/js/etapas.js, bloco Música).
//
// O que este arquivo trava com força:
//   - (d) a prova na régua é o fluxo REAL de confirmação: «Sugerir cortes pela
//     música» → «N sugestões prontas» → «Adicionar N sugestões». NUNCA escrita
//     imediata na timeline;
//   - «limpar só as sugestões» tira SÓ o que o painel plantou: os markers do
//     editor ficam (a régua do teste é MISTURADA de propósito);
//   - (e) o toggle «Onde os cortes vão cair?» é escolha visível (decisão 19b),
//     não pergunta condicional, e o braço «📍 nos meus markers» guarda as três
//     irmãs da decisão 26.c — alinhar, desfazer e apagar — a dois cliques da
//     etapa aberta;
//   - (f) decisão 26.a: «Marcar drop no playhead» faz as DUAS coisas — a marca
//     roxa (som.promoverDrop) E o drop que o Diretor lê (musica.drops da grade
//     certa) — com a conversão timeline→música PROVADA em números. O tempo que
//     o host devolve é da TIMELINE; o que a camada guarda é DENTRO DA MÚSICA.
//     Errar essa conta põe o drop no lugar errado sem ninguém perceber.
//
// A conversão, lida no código de quem escreve a camada (grade.js::_paraCamada):
//     offset_timeline = startSeq − sourceIn            (grade.js:350)
//     primeiraBatida  = offset_timeline + primeira     (grade.js:358)
// onde `primeira` é tempo DENTRO do arquivo de música (sessao.posEscuta =
// audio.currentTime, grade.js:1558). Logo timeline = musica + offset_timeline,
// e a volta é uma subtração só: musica = timeline − offset_timeline. Somar
// sourceIn de novo contaria o recorte DUAS vezes — ele já está dentro do
// offset. Os casos numéricos abaixo existem para que essa conta não possa
// voltar a ser adivinhada.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");

// ---------------------------------------------------------------- DOM fake
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.type = ""; this.id = ""; this.title = "";
  this.multiple = false; this.accept = ""; this.files = null;
  this.parentNode = null;
  this.isConnected = true;
}
Elemento.prototype.appendChild = function (f) {
  if (f.parentNode && f.parentNode !== this) { f.parentNode.removeChild(f); }
  f.parentNode = this; this.children.push(f); return f;
};
Elemento.prototype.removeChild = function (f) {
  this.children = this.children.filter(function (x) { return x !== f; });
  f.parentNode = null; return f;
};
Elemento.prototype.addEventListener = function (t, fn) { this.listeners[t] = fn; };
Elemento.prototype.removeEventListener = function () {};
Elemento.prototype.setAttribute = function (n, v) { this.attributes[n] = String(v); };
Elemento.prototype.getAttribute = function (n) {
  return Object.prototype.hasOwnProperty.call(this.attributes, n) ? this.attributes[n] : null;
};
Elemento.prototype.click = function () { if (this.listeners.click) { this.listeners.click(); } };
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});

function criarDocumento() {
  var head = new Elemento("head");
  var body = new Elemento("body");
  return {
    head: head, body: body,
    createElement: function (t) { return new Elemento(t); },
    getElementById: function (id) {
      var achado = null;
      (function varrer(no) {
        if (no.id === id) { achado = no; }
        (no.children || []).forEach(varrer);
      })(head);
      return achado;
    },
    querySelector: function () { return null; }
  };
}

function tags(no, tag, achados) {
  achados = achados || [];
  if (no.tagName === String(tag).toUpperCase()) { achados.push(no); }
  (no.children || []).forEach(function (f) { tags(f, tag, achados); });
  return achados;
}
function todos(no, achados) {
  achados = achados || [];
  (no.children || []).forEach(function (f) { achados.push(f); todos(f, achados); });
  return achados;
}
function porClasse(no, classe) {
  return todos(no).filter(function (e) {
    return String(e.className || "").split(/\s+/).indexOf(classe) >= 0;
  });
}
function texto(no) {
  return String(no.textContent || "") + (no.children || []).map(texto).join(" ") +
    " " + String(no._html || "");
}
function limpo(no) { return texto(no).replace(/\s+/g, " ").trim(); }
function botaoPorTexto(no, trecho) {
  return tags(no, "button").filter(function (b) { return texto(b).indexOf(trecho) >= 0; })[0] || null;
}
function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }
function espera(ms) { return new Promise(function (r) { setTimeout(r, ms || 0); }); }
async function assentar() { await tick(); await tick(); await tick(); }
// o painel roda num contexto de vm: objeto de lá tem OUTRO Object.prototype e
// o deepEqual estrito reprova por identidade de protótipo, não por conteúdo
function puro(v) { return JSON.parse(JSON.stringify(v)); }

// ---------------------------------------------------------------- fixtures
var MUSICA = "D:\\EVENTOS\\formatura\\aftermovie_mix.wav";

// A grade REAL, no shape que grade.js::_paraCamada grava em mem.camadas.
// startSeq = onde o clipe da música começa na TIMELINE; sourceIn/sourceOut = o
// recorte DENTRO do arquivo. offset_timeline é derivado como no _paraCamada.
function camadaMusica(op) {
  op = op || {};
  var startSeq = op.startSeq != null ? op.startSeq : 0;
  var sourceIn = op.sourceIn != null ? op.sourceIn : 0;
  var sourceOut = op.sourceOut != null ? op.sourceOut : 214.9;
  var drops = op.drops || [];
  return {
    id: op.id || "cam-1", bpm: op.bpm != null ? op.bpm : 128,
    fonteAudio: op.fonteAudio || MUSICA, primeiraBatida: (startSeq - sourceIn) + 0.12,
    origemMusica: "projeto", clipeMusicaSequenceId: "seq-1",
    clipeMusicaStartSeq: startSeq,
    duracaoModo: "musica", duracaoValor: 0,
    realizacao: op.realizacao ||
      { estado: "realized", sequenceId: "seq-1", conferidoEm: 1 },
    musica: {
      dur_s: sourceOut - sourceIn, drops: drops.slice(),
      drop_s: drops.length ? drops[0] : null, fase_s: 0.12,
      sourceIn: sourceIn, sourceOut: sourceOut,
      offset_timeline: startSeq - sourceIn,
      fim_timeline: startSeq + (sourceOut - sourceIn),
      secoes: {}, fills: [],
      analise: { bpm: 128, bpmDetectado: 128, firstBeat: 0.12,
        sourceIn: sourceIn, sourceOut: sourceOut }
    }
  };
}
// Grade LEGADA (gravada antes de o _paraCamada passar a carimbar a janela):
// tem música, mas NÃO tem sourceOut nem dur_s. Sem esses dois campos não dá
// pra saber onde a música acaba — e um drop sem teto entraria em qualquer
// tempo, por mais absurdo que fosse.
function camadaLegadaSemLimite() {
  return {
    id: "cam-velha", bpm: 128, fonteAudio: MUSICA, primeiraBatida: 0.12,
    origemMusica: "projeto", clipeMusicaSequenceId: "seq-1",
    duracaoModo: "musica", duracaoValor: 0,
    realizacao: { estado: "realized", sequenceId: "seq-1", conferidoEm: 1 },
    musica: {
      drops: [], drop_s: null, fase_s: 0.12,
      sourceIn: 0, offset_timeline: 0, secoes: {}, fills: [], analise: null
    }
  };
}
// a grade de MARKERS que o «ler meus markers» cria (fluxo.js:5567): sem bpm e
// sem objeto musica — ela nunca pode virar dona de um drop
function camadaMarkers() {
  return { id: "cam-mk", tipoGrade: "markers", bpm: null, primeiraBatida: 1,
    cutTimes: [1, 2, 3], duracaoModo: "digitada", duracaoValor: 2,
    realizacao: { estado: "realized", sequenceId: "seq-1" } };
}

// wp5h: o braço «nos meus markers» é o estado guardado do editor (o mesmo
// caminho do reload) — é dele que nascem as ferramentas dos markers e o
// «Sugerir cortes extras», que do lado da batida seriam a mesma coisa de novo.
function memoriaNoBracoDosMarkers() {
  return { devProduzir: true, produzir: { musica: { porSequencia: {
    "seq-1": { origem: "", destrave: "", regua: "markers" } } } } };
}

function trilhaDaSequencia(confiavel) {
  return {
    "seq-1": {
      path: "C:/tmp/trilha.json", sequenceId: "seq-1", lidoEm: 1,
      resumo: {
        dur_s: 214.9, sequenceId: "seq-1",
        musicas: [{
          nome: "aftermovie_mix.wav", path: MUSICA,
          janelas: [{ inicio: 0, fim: 214.9, fonte_in: 0, fonte_out: 214.9 }],
          bpm_sugerido: 128, fase_s: 0.12,
          confianca_batida: confiavel === false ? 0.11 : 0.82,
          batida_confiavel: confiavel !== false
        }]
      }
    }
  };
}

// a régua do editor, misturada: markers dele + as sugestões do painel («trilha»)
function markersDoEditor(n) {
  var out = [], i;
  for (i = 0; i < (n || 0); i++) {
    out.push({ guid: "u" + i, t: 1 + i, nome: "", cor: 0 });
  }
  return out;
}
// as guias da batida que o plantio põe na régua: nome grid_<camada> é o que
// markers-proveniencia.js reconhece como NOSSO (nunca marker do editor)
function guiasDaBatida(n, camId) {
  var out = [], i;
  for (i = 0; i < (n || 0); i++) {
    out.push({ guid: "g" + i, t: 5 + i, nome: "grid_" + (camId || "cam-1"), cor: 2 });
  }
  return out;
}
function sugestoesPlantadas(n) {
  var out = [], i;
  for (i = 0; i < (n || 0); i++) {
    out.push({ guid: "s" + i, t: 20 + i, nome: "trilha", cor: 3 });
  }
  return out;
}

function ambiente(opts) {
  opts = opts || {};
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(
    ["portao.js", "markers-proveniencia.js", "diretor-args.js", "diretor-snapshot.js",
      "produzir.js", "produzir-musica.js", "produzir-ui.js"],
    { document: doc });
  amb.doc = doc;
  amb.chamadas = {
    memoria: [], toasts: [], motor: [], analiseAutomatica: [], gradeAbrir: [],
    remontar: [], irAba: [], patch: [], som: [], aplicarCamada: [],
    recolocarGrade: []
  };
  var memoria = opts.memoria || { devProduzir: true };
  memoria.trilhasPorSequencia = opts.trilhas || trilhaDaSequencia(true);
  if (opts.regiaoArmada) { memoria.regiaoArmada = opts.regiaoArmada; }
  amb.VIBE.ponte = {
    BRAIN: "C:\\DECUPA\\brain",
    projetoAtual: function () { return { id: "proj-1" }; },
    lerMemoria: function () { return memoria; },
    salvarMemoria: function (p) {
      amb.chamadas.memoria.push(p);
      Object.keys(p || {}).forEach(function (k) {
        if (k === "produzir") {
          memoria.produzir = memoria.produzir || {};
          Object.keys(p.produzir).forEach(function (sub) { memoria.produzir[sub] = p.produzir[sub]; });
          return;
        }
        memoria[k] = p[k];
      });
      return memoria;
    }
  };
  amb.VIBE.ui = { toast: function (m) { amb.chamadas.toasts.push(String(m)); } };
  amb.VIBE.estado = {
    projetoAtual: function () { return "proj-1"; },
    patch: function (p) { amb.chamadas.patch.push(p); }
  };
  amb.VIBE.projectStore = {
    alvoMontagemAtual: function () { return null; },
    lerProjeto: function () {
      return { soundtracks: { activeId: "", byId: {} }, hostBindings: { trackItems: {} } };
    },
    salvarOrigemCortes: function (seq, origem) {
      memoria.diretorCutOrigin = String(origem);
      memoria.diretorCutOriginPorSequencia = memoria.diretorCutOriginPorSequencia || {};
      memoria.diretorCutOriginPorSequencia[String(seq)] = String(origem);
      return memoria;
    }
  };
  amb.assinantes = [];
  amb.seqAtual = "seq-1";
  amb.VIBE.sequenceContext = {
    fotografar: function () {
      return Promise.resolve({ sequenceID: amb.seqAtual, nome: "CLIENTE PILULA 03" });
    },
    resolverAcao: function () { return Promise.resolve({ sequenceID: amb.seqAtual }); },
    assinar: function (fn) {
      amb.assinantes.push(fn);
      return function () {
        amb.assinantes = amb.assinantes.filter(function (x) { return x !== fn; });
      };
    }
  };
  amb.VIBE.estacoes = { montar: function (host) {
    amb.chamadas.motor.push(host); return function () {};
  } };

  // ------------------------------------------------------------ camadas
  amb.camadas = (opts.camadas || [camadaMusica()]).slice();
  amb.VIBE.fluxoGrade = {
    camadasDaSequencia: function () { return amb.camadas.slice(); },
    gradesDaSequencia: function () { return amb.camadas.slice(); },
    // wp5h: cada grade manda da sua 1ª batida até a PRÓXIMA — com duas, as
    // regiões são DIFERENTES, e é isso que o rótulo «só de M:SS a M:SS» mostra
    regiaoDaCamada: function (id) {
      var ix = -1, i;
      for (i = 0; i < amb.camadas.length; i++) {
        if (String(amb.camadas[i].id) === String(id)) { ix = i; }
      }
      if (ix < 0) { return null; }
      if (ix === 0) {
        return { camadaId: String(id), nome: "trecho 1", inicio: 0,
          fim: amb.camadas.length > 1 ? 96 : 214.9 };
      }
      return { camadaId: String(id), nome: "trecho " + (ix + 1), inicio: 96, fim: 214.9 };
    },
    // a porta REAL de escrever numa grade que já existe (fluxo.js:6689): o
    // mesmo caminho que o assistente usa no «Atualizar a grade na sequência».
    // Com `lento`, ela imita os DOIS gaps assíncronos do original (garantir a
    // edição ativa + reconstruirTudo) ANTES do merge cego `cam[k] = extra[k]`
    // — e o 1º clique demora MAIS que o 2º, que é quando o lost update morde.
    aplicarCamada: function (extra, idExistente) {
      amb.chamadas.aplicarCamada.push({ extra: extra, id: idExistente });
      var vez = amb.chamadas.aplicarCamada.length;
      if (opts.aplicarFalha) { return Promise.resolve({ ok: false }); }
      return espera(opts.lento ? (vez === 1 ? 40 : 10) : 0).then(function () {
        var alvo = amb.camadas.filter(function (c) { return String(c.id) === String(idExistente); })[0];
        if (alvo) {
          // o merge é cego (`cam[k] = extra[k]`, fluxo.js:6703) e o que fica
          // guardado passa por serialização (salvarMem → salvarMemoria).
          // Copiar aqui reproduz isso E evita um artefato do harness: o painel
          // roda num vm com Array de outra realm, e `instanceof Array` do
          // dropsDe não reconheceria o array recém-escrito.
          Object.keys(extra || {}).forEach(function (k) { alvo[k] = puro(extra[k]); });
        }
        return { ok: true, id: idExistente };
      });
    },
    abrirAssistente: function (host, aoFechar) {
      amb.chamadas.analiseAutomatica.push({ host: host, cb: aoFechar });
    },
    // wp5e: a assinatura da grade que virou guia na régua — o card compara com
    // o carimbo do plantio (realizacao.grid) pra saber se a régua ficou velha
    assinaturaGrade: function () {
      return opts.assinaturaGrade != null ? String(opts.assinaturaGrade) : "assinatura-1";
    },
    // wp5e: a ÚNICA porta que planta guias grid_<id> (fluxo.js:5648). Ela
    // pré-limpa as guias antigas dentro do gerarGrid, então o fake substitui
    // as guias em vez de empilhar — é isso que torna a idempotência
    // observável no teste.
    recolocarGrade: function (camadaId) {
      amb.chamadas.recolocarGrade.push(String(camadaId));
      if (opts.recolocarFalha) { return Promise.reject(new Error("não deu")); }
      var n = opts.guiasPlantadas != null ? opts.guiasPlantadas : 3;
      // o gerarGrid pré-limpa as guias antigas: replantar não empilha
      amb.regua = amb.regua.filter(function (m) {
        return String(m.nome || "").indexOf("grid_") !== 0;
      }).concat(guiasDaBatida(n, String(camadaId)));
      var alvo = amb.camadas.filter(function (c) { return String(c.id) === String(camadaId); })[0];
      if (alvo) { alvo.realizacao = { estado: "realized", sequenceId: "seq-1", conferidoEm: 2 }; }
      amb.publicarSom();
      return Promise.resolve({ ok: true, id: String(camadaId) });
    }
  };

  // ---------------------------------------------------------------- som
  // o estado público da aba Som (som.js::dados) — a etapa LÊ dele; nada é
  // duplicado aqui
  amb.som = {
    ocupado: false, mensagem: "", erro: "",
    contexto: opts.somSemContexto ? null : { sequenceID: opts.somSeq || "seq-1" },
    mapa: { musicas: [] },
    markers: (opts.markers || []).slice(),
    sugestoes: (opts.sugestoes || []).slice(),
    avisos: [], ultimaQuantizacao: opts.ultimaQuantizacao || null,
    ultimoDrop: null
  };
  // A RÉGUA DE VERDADE (o que o Premiere devolveria). O `amb.som.markers` é só
  // o CACHE do painel: plantar/apagar mexem na régua e NÃO no cache — é assim
  // que o defeito do aceite vivo 2 vira teste (o eco vinha do cache velho).
  amb.regua = (opts.markers || []).slice();
  amb.sincronizarCache = function () { amb.som.markers = amb.regua.slice(); };
  var ouvintesSom = [];
  function fotoSom() { return JSON.parse(JSON.stringify(amb.som)); }
  amb.publicarSom = function () {
    ouvintesSom.slice().forEach(function (fn) { fn(fotoSom()); });
  };
  function acao(nome, efeito) {
    return function () {
      amb.chamadas.som.push(nome);
      if (efeito) { efeito(); }
      amb.publicarSom();
      return Promise.resolve(fotoSom());
    };
  }
  amb.VIBE.som = {
    dados: fotoSom,
    assinar: function (fn) {
      ouvintesSom.push(fn); fn(fotoSom());
      return function () {
        ouvintesSom = ouvintesSom.filter(function (x) { return x !== fn; });
      };
    },
    sugerirMais: acao("sugerirMais", function () {
      amb.som.sugestoes = opts.sugestoesDoMotor ||
        [{ t: 4.0, motivo: "acento" }, { t: 16.5, motivo: "virada" },
         { t: 32.0, motivo: "acento" }];
    }),
    adicionarSugestoes: acao("adicionarSugestoes", function () {
      amb.regua = amb.regua.concat(sugestoesPlantadas(amb.som.sugestoes.length));
      amb.sincronizarCache();
      amb.som.sugestoes = [];
    }),
    limparSugestoes: acao("limparSugestoes", function () {
      amb.regua = amb.regua.filter(function (m) { return String(m.nome) !== "trilha"; });
      amb.sincronizarCache();
      amb.som.sugestoes = [];
    }),
    lerMeusCortes: acao("lerMeusCortes", function () {
      amb.regua = markersDoEditor(opts.markersLidos != null ? opts.markersLidos : 7);
      amb.sincronizarCache();
    }),
    quantizar: acao("quantizar"),
    desfazerQuantizacao: acao("desfazerQuantizacao"),
    apagarMeusMarkers: acao("apagarMeusMarkers", function () {
      amb.regua = []; amb.sincronizarCache();
    }),
    apagarGuiasDoPlugin: acao("apagarGuiasDoPlugin", function () {
      // a porta real só apaga marker com a NOSSA proveniência…
      amb.regua = amb.regua.filter(function (m) {
        return String(m.nome || "").indexOf("grid_") !== 0;
      });
      // …e no caso do card hospedado (sem contexto do Som) ela nem relê: o
      // cache continua velho até alguém pedir a releitura
    }),
    // a releitura de verdade: é ela que traz a régua pro cache
    relerRegua: acao("relerRegua", function () { amb.sincronizarCache(); }),
    // o host também demora: entre pedir a promoção e ter o tempo do playhead
    // há uma ida ao Premiere. Cada chamada devolve o SEU tempo (o editor moveu
    // o playhead entre os cliques) — é o que torna a corrida observável.
    promoverDrop: function () {
      amb.chamadas.som.push("promoverDrop");
      if (opts.dropFalha) { return Promise.reject(new Error("ponha o playhead sobre um marker e tente de novo")); }
      var i = amb.chamadas.som.filter(function (x) { return x === "promoverDrop"; }).length - 1;
      var t = opts.dropTs ? opts.dropTs[Math.min(i, opts.dropTs.length - 1)]
                          : (opts.dropT != null ? opts.dropT : 72.4);
      return espera(opts.lento ? 5 : 0).then(function () {
        amb.som.ultimoDrop = { t: t, guid: "g" + i, sequenceID: opts.dropSeq || "seq-1" };
        amb.publicarSom();
        return fotoSom();
      });
    },
    abrirAnaliseAutomatica: function (host, aoFechar) {
      amb.chamadas.analiseAutomatica.push({ host: host, cb: aoFechar });
    }
  };
  amb.VIBE.grade = {
    abrir: function (host, ctx) { amb.chamadas.gradeAbrir.push({ host: host, ctx: ctx }); },
    ativa: function () { return amb.chamadas.gradeAbrir.length > 0; },
    remontar: function (host) { amb.chamadas.remontar.push(host); return true; }
  };
  amb.memoria = memoria;
  return amb;
}

async function pintar(opts) {
  var amb = ambiente(opts);
  // WP5a: o Manual saiu de MODOS — este harness monta a LINHA das etapas, e
  // reativá-lo aqui é ambiente de teste (ver _carregar-vibe.js::manualDeTeste).
  raiz.manualDeTeste(amb.VIBE);
  amb.VIBE.produzir.trocarModo("manual");
  var host = new Elemento("div");
  amb.desmontar = amb.VIBE.produzirUi.render(host, {
    irAba: function (a) { amb.chamadas.irAba.push(a); }
  });
  amb.host = host;
  await assentar();
  porClasse(porClasse(host, "pz-etapa")[3], "pz-etapa-cab")[0].click();
  amb.cliques = 0;
  return amb;
}
function corpoMusica(amb) {
  return porClasse(porClasse(amb.host, "pz-etapa")[3], "pz-etapa-corpo")[0] || null;
}
function lido(amb) { return limpo(corpoMusica(amb)); }
// clicar CONTANDO: o custo da ação em cliques é requisito (R4, densidade)
async function clicar(amb, trecho) {
  var b = botaoPorTexto(corpoMusica(amb), trecho);
  assert.ok(b, "não achei o botão «" + trecho + "» em: " + lido(amb));
  amb.cliques = (amb.cliques || 0) + 1;
  b.click();
  await assentar();
  return b;
}

// ================================================= (d) a prova na régua
test("sugerir cortes extras NUNCA escreve na hora: passa pela confirmação «Adicionar N»",
  async function () {
    // wp5h: cortes EXTRAS (acento/virada) só existem no braço dos markers
    var amb = await pintar({ memoria: memoriaNoBracoDosMarkers() });
    assert.ok(lido(amb).indexOf("Sugerir cortes extras") >= 0, lido(amb));
    await clicar(amb, "Sugerir cortes extras");
    assert.deepEqual(amb.chamadas.som, ["sugerirMais"],
      "sugerir só CALCULA — plantar marker sem o «sim» do editor é proibido");
    var txt = lido(amb);
    assert.ok(txt.indexOf("3 sugestões prontas") >= 0, txt);
    assert.ok(botaoPorTexto(corpoMusica(amb), "Adicionar 3 sugestões"),
      "a confirmação é explícita e diz QUANTAS: " + txt);
    await clicar(amb, "Adicionar 3 sugestões");
    assert.deepEqual(amb.chamadas.som, ["sugerirMais", "adicionarSugestoes"],
      "só agora os markers entram na régua (som.js::adicionarSugestoes)");
  });

test("com as sugestões na régua aparece «limpar só as sugestões», com a promessa honesta",
  async function () {
    var amb = await pintar({
      markers: markersDoEditor(4).concat(sugestoesPlantadas(3))
    });
    var txt = lido(amb);
    assert.ok(txt.indexOf("3 sugestões na régua ✓") >= 0, txt);
    // wp5h: o subtítulo «tiro os marcadores que eu sugeri; os seus ficam» saiu —
    // o próprio rótulo «limpar SÓ as sugestões» já é a promessa
    await clicar(amb, "limpar só as sugestões");
    assert.deepEqual(amb.chamadas.som, ["limparSugestoes"]);
    assert.ok(amb.chamadas.som.indexOf("apagarMeusMarkers") < 0,
      "limpar sugestão nunca pode virar apagar tudo");
  });

test("limpar as sugestões deixa os markers do editor de pé (régua misturada)",
  async function () {
    var amb = await pintar({
      memoria: memoriaNoBracoDosMarkers(),
      markers: markersDoEditor(4).concat(sugestoesPlantadas(3))
    });
    await clicar(amb, "limpar só as sugestões");
    var restantes = amb.som.markers.map(function (m) { return m.guid; });
    assert.deepEqual(restantes, ["u0", "u1", "u2", "u3"],
      "os 4 markers do editor continuam lá: " + JSON.stringify(amb.som.markers));
    var txt = lido(amb);
    assert.ok(txt.indexOf("sugestões na régua ✓") < 0, txt);
    assert.ok(botaoPorTexto(corpoMusica(amb), "Sugerir cortes extras"),
      "e a etapa volta a oferecer sugerir: " + txt);
  });

test("sugestão lida em OUTRA timeline não é mostrada como se fosse desta",
  async function () {
    var amb = await pintar({ somSeq: "seq-9", sugestoes: [{ t: 1 }, { t: 2 }] });
    var txt = lido(amb);
    assert.ok(txt.indexOf("sugestões prontas") < 0,
      "a leitura é de outra sequência — mostrar aqui seria mentira: " + txt);
  });

// ================================================= (e) o toggle da régua
test("a linha «Cortes» é UM seletor visível, com os dois lados e sem subtítulo",
  async function () {
    var amb = await pintar({});
    var txt = lido(amb);
    assert.ok(txt.indexOf("Cortes") >= 0, txt);
    assert.ok(txt.indexOf("🎼 na batida") >= 0, txt);
    assert.ok(txt.indexOf("📍 nos meus markers") >= 0, txt);
    // wp5h: a pergunta e o subtítulo por chip saíram — o rótulo da linha e os
    // dois chips já dizem tudo, e a 💡 que repetia a decisão morreu
    assert.ok(txt.indexOf("Onde os cortes vão cair?") < 0, txt);
    assert.ok(txt.indexOf("Automático: o DECUPA acha os pontos na música") < 0, txt);
    assert.ok(txt.indexOf("Achei") < 0, "a 💡 duplicada não volta: " + txt);
  });

test("sem marker nenhum, a ÚNICA dica do card ensina a tecla M e a régua da sequência",
  async function () {
    var amb = await pintar({});
    await clicar(amb, "📍 nos meus markers");
    var txt = lido(amb);
    assert.ok(txt.indexOf("Marque na RÉGUA DA SEQUÊNCIA (tecla M com a timeline " +
      "ativa), não nos clipes.") >= 0, txt);
    assert.equal((txt.match(/💡/g) || []).length, 1,
      "uma dica leiga por card, no máximo: " + txt);
  });

test("sem marker nenhum o braço não é beco: tem a saída «Já marquei — ler meus markers»",
  async function () {
    var amb = await pintar({});
    await clicar(amb, "📍 nos meus markers");
    await clicar(amb, "Já marquei — ler meus markers");
    assert.ok(amb.chamadas.som.indexOf("lerMeusCortes") >= 0,
      "a saída cai na porta real de ler a régua (som.js::lerMeusCortes)");
    // wp5h: a contagem virou o rótulo do próprio chip
    assert.ok(lido(amb).indexOf("📍 nos meus markers · 7") >= 0, lido(amb));
  });

test("sem marker seu na régua, o braço diz isso e só oferece tirar as guias do DECUPA quando há guias",
  async function () {
    var amb = await pintar({});
    await clicar(amb, "📍 nos meus markers");
    assert.ok(lido(amb).indexOf("📍 nos meus markers · ") < 0,
      "sem marker dele, o chip não inventa contagem: " + lido(amb));
    assert.ok(lido(amb).indexOf("Apagar todos os markers") < 0,
      "«apagar tudo» (levava as guias junto) não existe mais");
    assert.ok(lido(amb).indexOf("Apagar guias do DECUPA") < 0,
      "sem guia na régua, não oferece tirar guia");
    // wp5e/aceite vivo 2: escolher «Nos meus markers» JÁ retira as guias e
    // relê a régua, então o braço nunca abre com guia nossa pendurada — e a
    // oferta de «Apagar guias do DECUPA» só sobraria se alguém plantasse por
    // fora depois. Antes deste contrato o toggle era passivo e a caixa abria
    // com «2 guias da batida do DECUPA» esperando um segundo clique.
    var comGuias = await pintar({ markers: [{ guid: "g1", t: 0, nome: "grid_c1" }, { guid: "g2", t: 0.5, nome: "grid_c1" }] });
    await clicar(comGuias, "📍 nos meus markers");
    assert.ok(comGuias.chamadas.som.indexOf("apagarGuiasDoPlugin") >= 0,
      "a escolha já tira as guias: " + comGuias.chamadas.som.join(", "));
    assert.ok(comGuias.chamadas.som.indexOf("apagarMeusMarkers") < 0);
    assert.ok(lido(comGuias).indexOf("📍 nos meus markers · ") < 0,
      "guias da batida NÃO contam como markers seus: " + lido(comGuias));
    assert.ok(lido(comGuias).indexOf("Apagar guias do DECUPA") < 0,
      "e elas já saíram — não sobra oferta de apagar: " + lido(comGuias));
  });

test("wp5h: os markers do editor viram a CONTAGEM do chip — a 💡 duplicada morreu",
  async function () {
    var amb = await pintar({ markers: markersDoEditor(7) });
    var txt = lido(amb);
    assert.ok(txt.indexOf("📍 nos meus markers · 7") >= 0, txt);
    // era a MESMA decisão do seletor, perguntada uma segunda vez
    assert.ok(txt.indexOf("Achei 7 markers") < 0, txt);
    assert.ok(botaoPorTexto(corpoMusica(amb), "seguir no automático") === null, txt);
    assert.equal(amb.som.markers.length, 7, "nada do card apaga marker nenhum");
  });

test("o chip conta só os markers DELE — as sugestões que o painel plantou não entram",
  async function () {
    var amb = await pintar({
      markers: markersDoEditor(2).concat(sugestoesPlantadas(5))
    });
    var txt = lido(amb);
    assert.ok(txt.indexOf("📍 nos meus markers · 2") >= 0,
      "os 5 «trilha» são nossos, não dele: " + txt);
  });

test("o chip «nos meus markers» é o que leva pro braço dos markers", async function () {
  var amb = await pintar({ markers: markersDoEditor(7) });
  await clicar(amb, "📍 nos meus markers");
  var txt = lido(amb);
  assert.ok(txt.indexOf("Quantizar meus markers") >= 0, txt);
  assert.ok(txt.indexOf("Sugerir cortes extras") >= 0, txt);
});

test("quem destravou a batida «usando meus markers» já abre no braço dos markers",
  async function () {
    // pendência 3 do roteiro da F4.4a: a anotação por sequência tinha que ser
    // respeitada aqui
    var amb = await pintar({
      camadas: [camadaMusica()], trilhas: trilhaDaSequencia(false),
      memoria: { devProduzir: true, produzir: { musica: { porSequencia: {
        "seq-1": { origem: "", destrave: "markers" } } } } },
      markers: markersDoEditor(7)
    });
    var txt = lido(amb);
    assert.ok(txt.indexOf("📍 nos meus markers · 7") >= 0, txt);
    assert.ok(txt.indexOf("Quantizar meus markers") >= 0,
      "o seletor nasce em «nos meus markers» porque ELE já disse isso: " + txt);
  });

// ------------------------------ as 3 irmãs do braço (decisão 26.c)
test("as três irmãs moram JUNTAS no braço dos markers, e o alinhar é 2 cliques",
  async function () {
    var amb = await pintar({
      markers: markersDoEditor(7),
      ultimaQuantizacao: { sequenceID: "seq-1", plano: [{ guid: "u0", para: 1 }] }
    });
    await clicar(amb, "📍 nos meus markers");
    var txt = lido(amb);
    assert.ok(txt.indexOf("Quantizar meus markers") >= 0, txt);
    assert.ok(txt.indexOf("Desfazer quantização") >= 0, txt);
    assert.ok(txt.indexOf("Apagar meus markers") >= 0, txt);
    await clicar(amb, "Quantizar meus markers");
    assert.equal(amb.cliques, 2,
      "da etapa aberta até alinhar na batida: 2 cliques (R4 — a etapa mais densa)");
    assert.ok(amb.chamadas.som.indexOf("quantizar") >= 0,
      "e cai na porta real (som.js::quantizar), não numa régua nova");
  });

test("«Desfazer quantização» só existe quando há quantização DESTA timeline nesta sessão",
  async function () {
    var semNada = await pintar({ markers: markersDoEditor(7) });
    await clicar(semNada, "📍 nos meus markers");
    assert.ok(lido(semNada).indexOf("Desfazer quantização") < 0,
      "sem quantização, o botão seria promessa vazia: " + lido(semNada));

    var deOutra = await pintar({ markers: markersDoEditor(7),
      ultimaQuantizacao: { sequenceID: "seq-outra", plano: [{ guid: "x", para: 1 }] } });
    await clicar(deOutra, "📍 nos meus markers");
    assert.ok(lido(deOutra).indexOf("Desfazer quantização") < 0,
      "a quantização foi em OUTRA timeline: " + lido(deOutra));

    var daMinha = await pintar({ markers: markersDoEditor(7),
      ultimaQuantizacao: { sequenceID: "seq-1", plano: [{ guid: "u0", para: 1 }] } });
    await clicar(daMinha, "📍 nos meus markers");
    await clicar(daMinha, "Desfazer quantização");
    assert.ok(daMinha.chamadas.som.indexOf("desfazerQuantizacao") >= 0);
  });

test("«Apagar meus markers» é a 19ª ação e entrega a confirmação a quem a tem",
  async function () {
    var amb = await pintar({ markers: markersDoEditor(7) });
    await clicar(amb, "📍 nos meus markers");
    await clicar(amb, "Apagar meus markers");
    assert.ok(amb.chamadas.som.indexOf("apagarMeusMarkers") >= 0,
      "a porta é a de sempre — é ELA que abre o modal honesto (som.js)");
    // e nunca o contrário: a etapa não apaga por fora nem confunde as duas ações
    assert.ok(amb.chamadas.som.indexOf("limparSugestoes") < 0);
  });

test("a ação destrutiva fica longe do «limpar só as sugestões» (decisão 26.c)",
  async function () {
    var amb = await pintar({
      markers: markersDoEditor(4).concat(sugestoesPlantadas(3))
    });
    // no modo automático (padrão) o «apagar todos» nem aparece: ele mora com as
    // irmãs que gerenciam os markers DELE
    var txt = lido(amb);
    assert.ok(txt.indexOf("limpar só as sugestões") >= 0, txt);
    assert.ok(txt.indexOf("Apagar meus markers") < 0,
      "vizinhança errada: o destrutivo não pode ficar ao lado do limpar: " + txt);
  });

// ======================================================== (f) o DROP religado
test("«Marcar drop no playhead» faz as DUAS coisas: marca roxa E drop na montagem",
  async function () {
    var amb = await pintar({ camadas: [camadaMusica({ drops: [] })], dropT: 72.4 });
    var txt0 = lido(amb);
    assert.ok(txt0.indexOf("· sem drop") >= 0,
      "sem drop detectado o card diz isso na própria linha da música: " + txt0);
    await clicar(amb, "drop no playhead");
    assert.ok(amb.chamadas.som.indexOf("promoverDrop") >= 0, "a marca roxa continua");
    assert.equal(amb.chamadas.aplicarCamada.length, 1,
      "e o drop entra na grade pela porta real (fluxoGrade.aplicarCamada)");
    var esc = amb.chamadas.aplicarCamada[0];
    assert.equal(esc.id, "cam-1", "na grade da música, não numa grade qualquer");
    assert.deepEqual(puro(esc.extra.musica.drops), [72.4]);
    assert.equal(esc.extra.musica.drop_s, 72.4);
    assert.ok(amb.chamadas.toasts.join(" | ").indexOf(
      "Drop marcado no playhead: marker roxo na régua e drop na montagem.") >= 0,
      amb.chamadas.toasts.join(" | "));
  });

test("o drop aparece na linha «Música» em M:SS, com a porta ao lado", async function () {
  var amb = await pintar({ camadas: [camadaMusica({ drops: [72.4] })] });
  var txt = lido(amb);
  assert.ok(txt.indexOf("· drop 1:12") >= 0, txt);
  assert.ok(botaoPorTexto(corpoMusica(amb), "drop no playhead"));
  // wp5h: a frase longa sob o drop saiu — a linha já diz o drop e a porta
});

test("CONVERSÃO: música que começa no meio da timeline (offset≠0, sourceIn≠0)",
  async function () {
    // clipe da música começa em 30s da timeline usando o arquivo a partir de
    // 10s → offset_timeline = 20. Playhead em 45s = 15s dentro do clipe = 25s
    // dentro da MÚSICA. (Somar sourceIn de novo daria 35 — o drop cairia 10s
    // adiantado e ninguém veria.)
    var amb = await pintar({
      camadas: [camadaMusica({ startSeq: 30, sourceIn: 10, sourceOut: 214.9 })],
      dropT: 45
    });
    await clicar(amb, "drop no playhead");
    assert.equal(amb.chamadas.aplicarCamada.length, 1);
    assert.deepEqual(puro(amb.chamadas.aplicarCamada[0].extra.musica.drops), [25]);
  });

test("CONVERSÃO: recorte quebrado (startSeq 12,5 · sourceIn 4,25 · playhead 100,75)",
  async function () {
    var amb = await pintar({
      camadas: [camadaMusica({ startSeq: 12.5, sourceIn: 4.25, sourceOut: 214.9 })],
      dropT: 100.75
    });
    await clicar(amb, "drop no playhead");
    var drops = amb.chamadas.aplicarCamada[0].extra.musica.drops;
    assert.equal(drops.length, 1);
    assert.ok(Math.abs(drops[0] - 92.5) < 1e-9, "esperava 92,5 e veio " + drops[0]);
  });

test("CONVERSÃO exposta como conta pura, pra não ter que adivinhar", function () {
  var amb = ambiente({});
  var conta = amb.VIBE.produzirMusica._tempoNaMusica;
  assert.equal(typeof conta, "function");
  var cam = camadaMusica({ startSeq: 30, sourceIn: 10, sourceOut: 214.9 });
  assert.deepEqual(puro(conta(cam, 45)), { ok: true, t: 25 });
  assert.equal(conta(cam, 30).t, 10, "o começo do clipe é o sourceIn");
  assert.equal(conta(cam, 5).ok, false, "antes do clipe: fora da música");
  assert.equal(conta(cam, 300).ok, false, "depois do fim do recorte: fora da música");
  var semRecorte = camadaMusica({ startSeq: 0, sourceIn: 0, sourceOut: 214.9 });
  assert.deepEqual(puro(conta(semRecorte, 72.4)), { ok: true, t: 72.4 });
});

test("drop FORA da música é recusado em língua de gente — e nada é escrito errado",
  async function () {
    var amb = await pintar({
      camadas: [camadaMusica({ startSeq: 30, sourceIn: 10, sourceOut: 214.9 })],
      dropT: 300
    });
    await clicar(amb, "drop no playhead");
    assert.equal(amb.chamadas.aplicarCamada.length, 0,
      "escrever um drop fora do intervalo é pior que não escrever");
    var falado = amb.chamadas.toasts.join(" | ") + " " + lido(amb);
    assert.ok(falado.indexOf("fora da música") >= 0,
      "e o editor precisa saber por quê: " + falado);
    assert.ok(amb.chamadas.som.indexOf("promoverDrop") >= 0,
      "a marca roxa já aconteceu no host — a etapa conta a verdade sobre ela");
  });

test("com duas grades o drop entra na que CONTÉM o playhead", async function () {
  var amb = await pintar({
    camadas: [
      camadaMusica({ id: "cam-A", startSeq: 0, sourceIn: 0, sourceOut: 60 }),
      camadaMusica({ id: "cam-B", startSeq: 60, sourceIn: 0, sourceOut: 120,
        fonteAudio: "D:\\EVENTOS\\formatura\\encerramento.wav" })
    ],
    dropT: 90
  });
  await clicar(amb, "drop no playhead");
  assert.equal(amb.chamadas.aplicarCamada.length, 1);
  assert.equal(amb.chamadas.aplicarCamada[0].id, "cam-B",
    "o playhead em 1:30 está na segunda música");
  assert.deepEqual(puro(amb.chamadas.aplicarCamada[0].extra.musica.drops), [30]);
});

test("os drops ficam ORDENADOS e o drop_s é o primeiro (contrato do _paraCamada)",
  async function () {
    var amb = await pintar({
      camadas: [camadaMusica({ drops: [168.2, 72.4] })], dropT: 25
    });
    await clicar(amb, "drop no playhead");
    var mus = amb.chamadas.aplicarCamada[0].extra.musica;
    assert.deepEqual(puro(mus.drops), [25, 72.4, 168.2]);
    assert.equal(mus.drop_s, 25);
  });

test("marcar o MESMO drop duas vezes não duplica nada", async function () {
  var amb = await pintar({ camadas: [camadaMusica({ drops: [72.4] })], dropT: 72.42 });
  await clicar(amb, "drop no playhead");
  assert.equal(amb.chamadas.aplicarCamada.length, 0, "esse drop já estava marcado");
  var falado = amb.chamadas.toasts.join(" | ");
  assert.ok(falado.indexOf("já está marcado") >= 0, falado);
});

test("sem grade nenhuma o drop é beco HONESTO: nem promove, nem promete",
  async function () {
    var amb = ambiente({ camadas: [] });
    amb.VIBE.produzirMusica.iniciar();
    await amb.VIBE.produzirMusica.marcarDrop();
    assert.equal(amb.chamadas.som.length, 0,
      "sem grade não há onde guardar o drop — marcar de roxo seria promessa falsa");
    assert.equal(amb.chamadas.aplicarCamada.length, 0);
    var falado = amb.chamadas.toasts.join(" | ") + " " +
      JSON.stringify(amb.VIBE.produzirMusica.dados());
    assert.ok(falado.indexOf("batida") >= 0, "o beco diz o que fazer antes: " + falado);
  });

test("grade só de MARKERS nunca vira dona de drop", async function () {
  var amb = ambiente({ camadas: [camadaMarkers()] });
  amb.VIBE.produzirMusica.iniciar();
  await amb.VIBE.produzirMusica.marcarDrop();
  assert.equal(amb.chamadas.aplicarCamada.length, 0,
    "a grade de markers não tem música — escrever musica.drops nela seria inventar");
});

// ------------------------------------------- corrida de escrita (in-flight)
// Achado do review adversarial da F4.4b. `aplicarCamada` tem DOIS gaps
// assíncronos antes de mesclar (`cam[k] = extra[k]`, overwrite cego). Dois
// cliques próximos, com o playhead em tempos diferentes, leem os drops atuais
// ANTES de qualquer escrita pousar: quem resolver por último sobrescreve o
// outro, os dois markers ficam roxos e os dois avisos dizem «pronto». Drop
// perdido em silêncio é o pior tipo de bug desta etapa.
test("dois cliques no drop: o segundo é recusado e nenhuma escrita se perde",
  async function () {
    var amb = await pintar({
      camadas: [camadaMusica({ drops: [] })], lento: true, dropTs: [72.0, 72.2]
    });
    var recusas = 0;
    function pedir() {
      return amb.VIBE.produzirMusica.marcarDrop().then(function (r) { return r; },
        function () { recusas++; });
    }
    var pA = pedir(), pB = pedir();       // sem esperar o primeiro terminar
    await Promise.all([pA, pB]);
    await espera(120);
    assert.equal(recusas, 1, "o segundo clique tem que ser recusado enquanto o 1º grava");
    assert.equal(amb.chamadas.som.filter(function (x) { return x === "promoverDrop"; }).length,
      1, "nem promover de novo: o marker do 2º clique não vira roxo à toa");
    assert.equal(amb.chamadas.aplicarCamada.length, 1, "uma escrita só");
    assert.deepEqual(puro(amb.camadas[0].musica.drops), [72.0],
      "o drop do 1º clique sobreviveu inteiro: " +
      JSON.stringify(puro(amb.camadas[0].musica.drops)));
    var falado = amb.chamadas.toasts.join(" | ");
    assert.ok(falado.indexOf("drop anterior") >= 0,
      "e o editor não fica no escuro sobre o clique recusado: " + falado);
  });

test("depois que a gravação termina, o drop volta a aceitar clique",
  async function () {
    var amb = await pintar({
      camadas: [camadaMusica({ drops: [] })], lento: true, dropTs: [72.0, 90.5]
    });
    await amb.VIBE.produzirMusica.marcarDrop();
    await espera(60);
    await amb.VIBE.produzirMusica.marcarDrop();
    await espera(60);
    assert.equal(amb.chamadas.aplicarCamada.length, 2, "a guarda não pode travar pra sempre");
    assert.deepEqual(puro(amb.camadas[0].musica.drops), [72.0, 90.5],
      "os dois drops, em ordem: " + JSON.stringify(puro(amb.camadas[0].musica.drops)));
  });

test("enquanto grava o drop, o botão fica desabilitado", async function () {
  var amb = await pintar({
    camadas: [camadaMusica({ drops: [] })], lento: true, dropTs: [72.0]
  });
  var p = amb.VIBE.produzirMusica.marcarDrop();
  await tick();
  var b = botaoPorTexto(corpoMusica(amb), "drop no playhead");
  assert.ok(b, "o botão continua na tela: " + lido(amb));
  assert.equal(b.disabled, true, "clicável-mas-inerte é pior que desabilitado (R6)");
  await p;
  await espera(80);
  var b2 = botaoPorTexto(corpoMusica(amb), "drop no playhead");
  assert.equal(b2.disabled, false, "e volta a aceitar clique quando termina");
});

test("a falha do host também solta a guarda (não fica travado pra sempre)",
  async function () {
    var amb = await pintar({ camadas: [camadaMusica({ drops: [] })], dropFalha: true });
    await amb.VIBE.produzirMusica.marcarDrop();
    var b = botaoPorTexto(corpoMusica(amb), "drop no playhead");
    assert.equal(b.disabled, false, "o playhead fora de marker não pode travar o botão");
  });

// ------------------------------------- grade legada sem tamanho de música
test("grade legada sem sourceOut e sem dur_s: a conta RECUSA em vez de chutar",
  function () {
    var amb = ambiente({ camadas: [camadaLegadaSemLimite()] });
    var conta = amb.VIBE.produzirMusica._tempoNaMusica;
    var cam = camadaLegadaSemLimite();
    var r = conta(cam, 1000000);
    assert.equal(r.ok, false,
      "sem saber onde a música acaba, QUALQUER tempo passaria — inclusive 11 dias");
    assert.equal(r.motivo, "sem-limite");
    assert.equal(conta(cam, 30).ok, false,
      "nem um tempo plausível: o problema é a grade, não o tempo");
  });

test("na tela, a grade legada devolve um recado honesto e não escreve nada",
  async function () {
    var amb = await pintar({ camadas: [camadaLegadaSemLimite()], dropT: 1000000 });
    await clicar(amb, "drop no playhead");
    assert.equal(amb.chamadas.aplicarCamada.length, 0, "nada foi gravado");
    var falado = amb.chamadas.toasts.join(" | ") + " " + lido(amb);
    assert.ok(falado.indexOf("não sei o tamanho dessa música") >= 0,
      "o recado tem que dizer o que fazer, não só «deu errado»: " + falado);
    assert.ok(falado.indexOf("«ajustar»") >= 0,
      "e apontar a saída (reanalisar a faixa): " + falado);
  });

test("se a grade recusar a escrita, a etapa não mente que o drop entrou",
  async function () {
    var amb = await pintar({ camadas: [camadaMusica({ drops: [] })], dropT: 72.4,
      aplicarFalha: true });
    await clicar(amb, "drop no playhead");
    var falado = amb.chamadas.toasts.join(" | ") + " " + lido(amb);
    assert.ok(falado.indexOf("drop na montagem.") < 0,
      "a grade recusou — não dá pra anunciar sucesso: " + falado);
  });

// ================================================ estados / R13 / vizinhança
test("nada da PARTE B navega nem troca de modo (R13)", async function () {
  var amb = await pintar({
    markers: markersDoEditor(4).concat(sugestoesPlantadas(3)),
    camadas: [camadaMusica({ drops: [72.4] })]
  });
  await clicar(amb, "limpar só as sugestões");
  await clicar(amb, "📍 nos meus markers");
  await clicar(amb, "Sugerir cortes extras");
  await clicar(amb, "Adicionar 3 sugestões");
  await clicar(amb, "Quantizar meus markers");
  await clicar(amb, "🎼 na batida");
  await clicar(amb, "drop no playhead");
  assert.equal(amb.chamadas.irAba.length, 0);
  assert.equal(amb.chamadas.patch.length, 0);
});

test("o lado da régua escolhido sobrevive ao reload, e é POR SEQUÊNCIA",
  async function () {
    var amb = await pintar({});
    await clicar(amb, "📍 nos meus markers");
    var gravado = amb.chamadas.memoria.filter(function (p) {
      return p && p.produzir && p.produzir.musica;
    }).pop();
    assert.ok(gravado, "a escolha do toggle é lembrada");
    assert.equal(gravado.produzir.musica.porSequencia["seq-1"].regua, "markers");
    assert.ok(!gravado.produzir.musica.porSequencia["seq-2"],
      "outra timeline não herda: " + JSON.stringify(gravado.produzir.musica));
  });

test("a linha fechada conta a decisão da régua — e o padrão fica calado (R3)",
  async function () {
    var amb = await pintar({ camadas: [camadaMusica({ drops: [72.4] })] });
    var antes = amb.VIBE.produzirMusica.resumo();
    assert.ok(antes.indexOf("128 BPM") >= 0, antes);
    assert.ok(antes.indexOf("cortes nos seus markers") < 0,
      "o automático é o padrão: dizer isso na linha fechada seria ruído: " + antes);
    await clicar(amb, "📍 nos meus markers");
    var depois = amb.VIBE.produzirMusica.resumo();
    assert.ok(depois.indexOf("cortes nos seus markers") >= 0, depois);
    assert.ok(depois.indexOf("128 BPM") >= 0, "sem empurrar o resto pra fora: " + depois);
  });

test("a etapa verde reaberta mostra as seções novas junto com as da parte A (R3)",
  async function () {
    var amb = await pintar({ camadas: [camadaMusica({ drops: [72.4] })] });
    var st = amb.VIBE.produzir.dados();
    assert.equal(amb.VIBE.produzir.situacao("musica", st), "verde-reaberto");
    var txt = lido(amb);
    assert.ok(txt.indexOf("128 BPM") >= 0, txt);           // linha «Música»
    assert.ok(txt.indexOf("· drop 1:12") >= 0, txt);       // o drop, na mesma linha
    assert.ok(txt.indexOf("🎼 na batida") >= 0, txt);      // linha «Cortes»
    assert.ok(txt.indexOf("Trecho") >= 0, txt);            // linha «Trecho»
    assert.ok(txt.indexOf("Qual música comanda o vídeo?") < 0, txt);
  });

test("sem grade a etapa continua abrindo na pergunta — a régua não vaza pra lá",
  async function () {
    var amb = await pintar({ camadas: [] });
    var txt = lido(amb);
    assert.ok(txt.indexOf("Qual música comanda o vídeo?") >= 0, txt);
    assert.ok(txt.indexOf("Onde os cortes vão cair?") < 0,
      "sem música não há régua pra discutir: " + txt);
    assert.ok(txt.indexOf("drop no playhead") < 0, txt);
  });

test("sair da aba larga também a escuta do estado da Som", async function () {
  var amb = await pintar({});
  amb.desmontar();
  amb.som.markers = markersDoEditor(3);
  amb.publicarSom();   // não pode explodir nem repintar uma árvore morta
  assert.equal(amb.chamadas.irAba.length, 0);
});

// ============================================ WP1 — o toggle governa o Diretor de verdade
// Gravação de 25/08: «📍 nos meus markers» gravava produzir.musica.porSequencia.regua,
// campo que NENHUM gerador de args lia; o Diretor cortou na batida.
test("«📍 nos meus markers» escreve a origem única dos cortes (projectStore.salvarOrigemCortes)",
  async function () {
    var amb = await pintar({});
    var chamadas = [];
    amb.VIBE.projectStore.salvarOrigemCortes = function (seq, origem) {
      chamadas.push([String(seq), String(origem)]);
      var mem = amb.VIBE.ponte.lerMemoria();
      mem.diretorCutOriginPorSequencia = mem.diretorCutOriginPorSequencia || {};
      mem.diretorCutOriginPorSequencia[String(seq)] = String(origem);
      return {};
    };
    await clicar(amb, "📍 nos meus markers");
    assert.deepEqual(chamadas, [["seq-1", "markers"]]);
    assert.equal(amb.VIBE.produzirMusica.regua(), "markers");
    await clicar(amb, "🎼 na batida");
    assert.deepEqual(chamadas[1], ["seq-1", "musica"]);
    assert.equal(amb.VIBE.produzirMusica.regua(), "auto");
  });

test("a escolha feita na estação Montar aparece no toggle do card (uma verdade só)",
  async function () {
    var amb = await pintar({ memoria: { devProduzir: true,
      diretorCutOriginPorSequencia: { "seq-1": "markers" } } });
    assert.equal(amb.VIBE.produzirMusica.regua(), "markers");
  });

// ================================================================ wp5e
//  ONDE OS MARKERS NASCEM (decisão do dono 26/08, spec §wp5e E2/E3)
//
//    «só colocasse os markers se eu clicasse no automático ou nos meus
//    markers — senão preciso apagar os markers gerados quando chego em
//    "Onde os cortes vão cair?"»
//
//  O modal «Grade na batida» só GUARDA (pinado em wp5e-markers-nascem-na-
//  regua.test.js). Aqui: este seletor é o ÚNICO lugar onde guia nasce ou some.
// ================================================================

function grid(n) { return guiasDaBatida(n, "cam-1"); }

test("wp5e: «Automático, na batida» é o gesto que PLANTA — pela porta real (recolocarGrade)",
  async function () {
    var amb = await pintar({ camadas: [camadaMusica({ realizacao: { estado: "needs_replant", sequenceId: "seq-1" } })] });
    await clicar(amb, "📍 nos meus markers");          // sai do automático
    amb.chamadas.recolocarGrade.length = 0;
    await clicar(amb, "🎼 na batida");

    assert.deepEqual(amb.chamadas.recolocarGrade, ["cam-1"],
      "escolher «Automático» planta as guias da grade guardada, uma vez");
    var txt = lido(amb);
    assert.ok(txt.indexOf("3 guias da batida na régua") >= 0,
      "o card avisa quantas guias entraram: " + txt);
  });

test("wp5e: escolher «Automático» duas vezes é idempotente — não duplica guia",
  async function () {
    var amb = await pintar({ camadas: [camadaMusica({ realizacao: { estado: "needs_replant", sequenceId: "seq-1" } })] });
    await clicar(amb, "📍 nos meus markers");
    amb.chamadas.recolocarGrade.length = 0;
    await clicar(amb, "🎼 na batida");
    var depoisDaPrimeira = amb.som.markers.length;
    await clicar(amb, "🎼 na batida");

    assert.equal(amb.som.markers.length, depoisDaPrimeira,
      "a régua não pode ganhar guia repetida: " + JSON.stringify(amb.som.markers));
    assert.ok(lido(amb).indexOf("3 guias da batida na régua") >= 0,
      "e o aviso continua contando 3, não 6: " + lido(amb));
  });

test("wp5e: «Nos meus markers» retira as guias da batida e não encosta nos markers do editor",
  async function () {
    var amb = await pintar({ markers: markersDoEditor(4).concat(grid(3)),
      markersLidos: 4 });
    await clicar(amb, "📍 nos meus markers");

    assert.ok(amb.chamadas.som.indexOf("apagarGuiasDoPlugin") >= 0,
      "a escolha «meus markers» tira as guias do plugin: " + amb.chamadas.som.join(", "));
    assert.ok(amb.chamadas.som.indexOf("apagarMeusMarkers") < 0,
      "…e NUNCA os markers do editor: " + amb.chamadas.som.join(", "));
    var txt = lido(amb);
    assert.ok(txt.indexOf("📍 nos meus markers · 4") >= 0, txt);
    assert.ok(txt.indexOf("guias da batida retiradas") >= 0,
      "o card diz o que saiu, em língua de gente: " + txt);
  });

test("wp5e: «Nos meus markers» SEM guia na régua não apaga nada de ninguém",
  async function () {
    var amb = await pintar({ markers: markersDoEditor(4), markersLidos: 4 });
    await clicar(amb, "📍 nos meus markers");

    // a garantia é de PROVENIÊNCIA, não de contagem em cache (aceite vivo
    // 26/08, defeito 2): a porta chamada é a que só apaga guia NOSSA, e ela
    // apaga zero quando não há nenhuma — o marker do editor nunca é tocado.
    assert.ok(amb.chamadas.som.indexOf("apagarMeusMarkers") < 0,
      "a porta que apaga marker do editor não pode ser chamada: " + amb.chamadas.som.join(", "));
    assert.equal(amb.som.markers.length, 4, "os 4 markers do editor continuam lá");
    assert.equal(amb.som.markers.filter(function (m) {
      return String(m.nome || "").indexOf("grid_") === 0;
    }).length, 0, "e nenhuma guia foi inventada");
  });

test("wp5e: sem grade guardada, «Automático, na batida» avisa em língua de gente e NÃO planta",
  async function () {
    // só a grade dos MEUS MARKERS: existe card, existe seletor, mas não existe
    // batida lida pra virar guia — o caso real de quem nunca analisou a música
    var amb = await pintar({ camadas: [camadaMarkers()] });
    amb.chamadas.recolocarGrade.length = 0;
    await clicar(amb, "🎼 na batida");

    assert.deepEqual(amb.chamadas.recolocarGrade, [],
      "sem grade não existe o que plantar — e nada foi plantado");
    var txt = lido(amb);
    assert.ok(txt.indexOf("Preciso ler a batida desta música antes") >= 0,
      "o aviso é leigo e diz o que fazer: " + txt);
    await clicar(amb, "ler a batida agora");
    assert.ok(amb.chamadas.gradeAbrir.length + amb.chamadas.analiseAutomatica.length > 0,
      "e a saída abre o assistente, sem plantar nada");
    assert.deepEqual(amb.chamadas.recolocarGrade, []);
  });

test("wp5e E3: o botão solto «Usar markers da batida» saiu; quem recoloca é o próprio «Automático»",
  async function () {
    var amb = await pintar({ camadas: [camadaMusica({ realizacao: { estado: "needs_replant", sequenceId: "seq-1" } })] });
    var txt = lido(amb);
    assert.ok(txt.indexOf("Usar markers da batida") < 0,
      "o botão solto morreu (a escolha «Automático» é ele): " + txt);
    // guias fora da régua, no braço do automático: o card oferece recolocar
    assert.ok(txt.indexOf("recolocar as guias") >= 0,
      "com as guias fora da régua o card oferece recolocá-las: " + txt);
    await clicar(amb, "recolocar as guias");
    assert.deepEqual(amb.chamadas.recolocarGrade, ["cam-1"]);
  });

test("wp5e: grade re-analisada depois do plantio — o braço avisa que as guias são da leitura anterior",
  async function () {
    var amb = await pintar({
      camadas: [camadaMusica({ realizacao: { estado: "realized", sequenceId: "seq-1",
        grid: "assinatura-VELHA" } })],
      markers: grid(3),
      assinaturaGrade: "assinatura-NOVA"
    });
    var txt = lido(amb);
    assert.ok(txt.indexOf("A grade mudou — as guias na régua são da leitura anterior.") >= 0,
      "a dica tem que dizer que a régua ficou pra trás: " + txt);
    await clicar(amb, "recolocar as guias");
    assert.deepEqual(amb.chamadas.recolocarGrade, ["cam-1"],
      "e a saída é o mesmo gesto explícito de sempre");
  });

test("wp5e: guias em dia (mesma assinatura) não acendem alarme nenhum",
  async function () {
    var amb = await pintar({
      camadas: [camadaMusica({ realizacao: { estado: "realized", sequenceId: "seq-1",
        grid: "assinatura-IGUAL" } })],
      markers: grid(3),
      assinaturaGrade: "assinatura-IGUAL"
    });
    var txt = lido(amb);
    assert.ok(txt.indexOf("3 guias da batida na régua") >= 0, txt);
    assert.ok(txt.indexOf("a grade mudou") < 0, "nada mudou — nada de alarme: " + txt);
  });

test("wp5e: projeto antigo (plantio sem assinatura carimbada) não cria alarme falso",
  async function () {
    var amb = await pintar({
      camadas: [camadaMusica({ realizacao: { estado: "realized", sequenceId: "seq-1" } })],
      markers: grid(3),
      assinaturaGrade: "assinatura-NOVA"
    });
    assert.ok(lido(amb).indexOf("a grade mudou") < 0,
      "sem carimbo antigo pra comparar, o painel não inventa que a régua está velha: " + lido(amb));
  });

// ======================================= wp5e — aceite vivo 26/08 (3 defeitos)
// Sequência DECUPADO_OURO_05, 6 markers do editor, música 122 BPM já analisada.

test("wp5e/1: depois de trocarRegua(x), regua() devolve x NA HORA — e a memória que o Diretor lê também",
  async function () {
    // o aceite do wp5b deixou «markers» gravado na memória; o card mandou
    // «auto» e continuou lendo «markers» porque escrevia em OUTRA gaveta
    var amb = await pintar({ memoria: { devProduzir: true,
      diretorCutOriginPorSequencia: { "seq-1": "markers" } } });
    assert.equal(amb.VIBE.produzirMusica.regua(), "markers", "parte de markers, como no aceite");

    await clicar(amb, "🎼 na batida");
    assert.equal(amb.VIBE.produzirMusica.regua(), "auto",
      "regua() tem que virar «auto» na hora, não na próxima leitura");
    assert.equal((amb.memoria.diretorCutOriginPorSequencia || {})["seq-1"], "musica",
      "e a verdade que o Diretor lê (mem.diretorCutOriginPorSequencia) tem que ser a MESMA");

    await clicar(amb, "📍 nos meus markers");
    assert.equal(amb.VIBE.produzirMusica.regua(), "markers", "e a volta também vale na hora");
    assert.equal((amb.memoria.diretorCutOriginPorSequencia || {})["seq-1"], "markers");
  });

test("wp5e/2: «Nos meus markers» retira as guias mesmo com a contagem em cache velha",
  async function () {
    // a régua REAL tem 57 guias; o cache do card ainda é de antes do plantio
    var amb = await pintar({ markers: markersDoEditor(6), markersLidos: 6 });
    await clicar(amb, "📍 nos meus markers");
    assert.ok(amb.chamadas.som.indexOf("apagarGuiasDoPlugin") >= 0,
      "não dá pra decidir por contagem em cache — a porta (que só apaga guia nossa) " +
      "tem que ser chamada sempre: " + amb.chamadas.som.join(", "));
    assert.ok(amb.chamadas.som.indexOf("apagarMeusMarkers") < 0,
      "e nunca a porta que apaga marker do editor");
    assert.equal(amb.som.markers.length, 6, "os 6 markers do editor continuam lá");
  });

test("wp5e/3: fechar o assistente devolve o card com «Onde os cortes vão cair?» à vista",
  async function () {
    var amb = await pintar({});
    await clicar(amb, "trocar");
    assert.ok(lido(amb).indexOf("🎼 na batida") < 0, "na tela profunda o card sai de cena");
    var ctx = amb.chamadas.gradeAbrir[amb.chamadas.gradeAbrir.length - 1].ctx;
    assert.equal(typeof ctx.aoFechar, "function", "o assistente precisa saber avisar que fechou");

    ctx.aoFechar();              // é o que o «Guardar a grade» dispara
    await assentar();
    var txt = lido(amb);
    assert.ok(txt.indexOf("🎼 na batida") >= 0,
      "guardou, fechou — e o card volta com a linha «Cortes»: " + txt);
    var bloco = porClasse(corpoMusica(amb), "pzm-regua")[0];
    assert.ok(bloco, "o bloco da régua precisa ser um alvo nomeado pra rolar até ele");
    assert.equal(bloco.getAttribute("data-foco"), "regua",
      "e vir marcado pra receber o foco quando se volta da tela profunda");
  });

test("wp5e/menor: o drop mostra o MESMO tempo do assistente (absoluto na música)",
  async function () {
    // recorte 0:24→0:52 com o clipe começando em 0 na timeline: o assistente
    // diz «0:32» (tempo na música) e o card dizia «0:08»
    var amb = await pintar({ camadas: [camadaMusica({ startSeq: 0, sourceIn: 24,
      sourceOut: 52, drops: [32] })] });
    var txt = lido(amb);
    assert.ok(txt.indexOf("· drop 0:32") >= 0,
      "um número só, o mesmo do assistente: " + txt);
    assert.ok(txt.indexOf("0:08") < 0, "o número do recorte não aparece mais");
  });

// ============================== wp5e — aceite vivo 2 (26/08): o eco é da RÉGUA
// O harness tem régua VIVA: plantar/apagar mexem em `amb.regua` (o que o
// Premiere devolveria) e NÃO em `amb.som.markers` (o cache do painel). Só a
// releitura de verdade traz um pro outro — é exatamente o defeito medido: a
// régua com 57 guias e o card dizendo «as guias não estão na régua».

test("wp5e/eco: «Automático, na batida» conta as guias que ACABOU de plantar, não o cache velho",
  async function () {
    var amb = await pintar({
      camadas: [camadaMusica({ realizacao: { estado: "needs_replant", sequenceId: "seq-1" } }),
                camadaMarkers()],
      markers: markersDoEditor(6), markersLidos: 6, guiasPlantadas: 57
    });
    await clicar(amb, "📍 nos meus markers");
    var cacheAntes = amb.som.markers.length;
    await clicar(amb, "🎼 na batida");

    assert.equal(amb.regua.filter(function (m) {
      return String(m.nome || "").indexOf("grid_") === 0;
    }).length, 57, "a régua de verdade ficou com 57 guias");
    assert.ok(amb.chamadas.som.indexOf("relerRegua") >= 0,
      "plantar tem que terminar relendo a régua: " + amb.chamadas.som.join(", "));
    var txt = lido(amb);
    assert.ok(txt.indexOf("57 guias da batida na régua") >= 0,
      "o eco é o da régua pós-gesto (o cache tinha " + cacheAntes + "): " + txt);
    assert.ok(txt.indexOf("As guias da batida não estão na régua") < 0,
      "e não pode sobrar o beco de «recolocar»: " + txt);
    assert.ok(txt.indexOf("a grade mudou") < 0, "nem alarme de desatualizada: " + txt);
  });

test("wp5e/eco: «Nos meus markers» conta os markers do editor sem precisar de um «ler» na mão",
  async function () {
    // cache e régua começam com as 57 guias + os 6 markers dele
    var amb = await pintar({
      camadas: [camadaMusica(), camadaMarkers()],
      // a camada dos markers já existe na memória: o «ler meus cortes»
      // automático não entra em cena, e o eco fica por conta da releitura
      memoria: { devProduzir: true, camadas: [camadaMarkers()] },
      markers: markersDoEditor(6).concat(guiasDaBatida(57, "cam-1"))
    });
    await clicar(amb, "📍 nos meus markers");

    assert.ok(amb.chamadas.som.indexOf("relerRegua") >= 0, amb.chamadas.som.join(", "));
    assert.ok(amb.chamadas.som.indexOf("lerMeusCortes") < 0,
      "o eco certo NÃO pode depender de o editor clicar «Já marquei — ler meus markers»");
    var txt = lido(amb);
    assert.ok(txt.indexOf("📍 nos meus markers · 6") >= 0,
      "os 6 markers dele aparecem na hora: " + txt);
    assert.ok(txt.indexOf("guias da batida retiradas") >= 0, txt);
  });

test("wp5e/eco: «recolocar as guias» também relê antes de ecoar",
  async function () {
    var amb = await pintar({
      camadas: [camadaMusica({ realizacao: { estado: "needs_replant", sequenceId: "seq-1" } })],
      markers: [], guiasPlantadas: 57
    });
    assert.ok(lido(amb).indexOf("As guias da batida não estão na régua") >= 0, lido(amb));
    await clicar(amb, "recolocar as guias");
    assert.ok(amb.chamadas.som.indexOf("relerRegua") >= 0, amb.chamadas.som.join(", "));
    assert.ok(lido(amb).indexOf("57 guias da batida na régua") >= 0, lido(amb));
  });

test("wp5e/eco: voltar do «Guardar a grade» também relê a régua",
  async function () {
    var amb = await pintar({ markers: markersDoEditor(6), markersLidos: 6 });
    await clicar(amb, "trocar");
    amb.chamadas.som.length = 0;
    var ctx = amb.chamadas.gradeAbrir[amb.chamadas.gradeAbrir.length - 1].ctx;
    ctx.aoFechar();
    await assentar();
    assert.ok(amb.chamadas.som.indexOf("relerRegua") >= 0,
      "o card volta lendo a régua de verdade: " + amb.chamadas.som.join(", "));
    assert.ok(lido(amb).indexOf("🎼 na batida") >= 0, lido(amb));
  });

// =========================================================== wp5h (26/08)
// «O que dessa tela tá redundante com o contexto que ela aparece? (…) não dava
// pra ser mais direto e simples? tá meio complexo, parece tudo variação da
// mesma coisa» — print print_20260826_182633_490.png. O card virou TRÊS linhas
// (Música · Cortes · Trecho) e UMA dica; o mesmo render serve a dobra «música e
// batida» da Fila e o popup «Diretor IA» da Livre, e só o estado INICIAL muda.
// Spec: docs/superpowers/specs/2026-08-26-wp5h-card-musica-cortes-design.md.
var M = null;   // preenchido por cardDe()

// o corpo REAL como cada host o pede: a Fila manda configOnly (produzir-fila.js
// ::pintarMiniConfig), a Livre manda null (livre.js::pintarCardPopup)
function cardDe(amb, opts) {
  M = amb.VIBE.produzirEtapas.musica;
  return M.corpo("aberto", amb.VIBE.produzir.dados(), opts || null);
}
function textoDoCard(amb, opts) { return limpo(cardDe(amb, opts)); }

test("wp5h: na Fila o card nasce como resumo de UMA linha, e «ajustar» abre as três",
  async function () {
    var amb = await pintar({ camadas: [camadaMusica({ drops: [72.4] })] });
    var fechado = cardDe(amb, { configOnly: true });
    var txt = limpo(fechado);
    assert.ok(txt.indexOf("aftermovie_mix.wav") >= 0, txt);
    assert.ok(txt.indexOf("128 BPM") >= 0, txt);
    assert.ok(txt.indexOf("na batida") >= 0, txt);
    assert.ok(txt.indexOf("a música toda") >= 0, txt);
    // uma linha: nada das três linhas nem da dica aparece ainda
    assert.ok(txt.indexOf("Cortes") < 0 && txt.indexOf("Trecho") < 0, txt);
    assert.ok(txt.indexOf("💡") < 0, txt);
    var abrir = botaoPorTexto(fechado, "ajustar");
    assert.ok(abrir, "o resumo tem a porta pra abrir: " + txt);
    abrir.click();
    await assentar();
    var aberto = textoDoCard(amb, { configOnly: true });
    assert.ok(aberto.indexOf("Cortes") >= 0 && aberto.indexOf("Trecho") >= 0, aberto);
    assert.ok(aberto.indexOf("🎼 na batida") >= 0, aberto);
  });

test("wp5h: na Livre as três linhas já vêm abertas — mesmo módulo, só o estado inicial muda",
  async function () {
    var amb = await pintar({ camadas: [camadaMusica({ drops: [72.4] })] });
    var txt = textoDoCard(amb, null);
    assert.ok(txt.indexOf("Música") >= 0 && txt.indexOf("Cortes") >= 0 &&
      txt.indexOf("Trecho") >= 0, txt);
    assert.equal((txt.match(/💡/g) || []).length, 1,
      "uma dica leiga por card, no máximo: " + txt);
  });

test("wp5h: o fole da Fila sobrevive ao re-render e ao remonte da aba (aceite S4, 26/08)",
  async function () {
    // criar/ativar a sequência de trabalho re-renderiza a Fila; a dobra voltava
    // fechada no meio do passo. O fole é LEMBRADO (por sequência), não de sessão.
    var amb = await pintar({ camadas: [camadaMusica({ drops: [72.4] })] });
    amb.VIBE.produzirMusica.abrirNaFila();
    await assentar();
    assert.ok(textoDoCard(amb, { configOnly: true }).indexOf("Cortes") >= 0);
    var gravado = amb.chamadas.memoria.filter(function (p) {
      return p && p.produzir && p.produzir.musica;
    }).pop();
    assert.equal(gravado.produzir.musica.porSequencia["seq-1"].cardAberto, "sim",
      "o fole é intenção do editor e mora na memória do projeto");
    amb.VIBE.produzirEtapas.musica.parar();
    amb.VIBE.produzirEtapas.musica.iniciar();
    await assentar();
    assert.ok(textoDoCard(amb, { configOnly: true }).indexOf("Cortes") >= 0,
      "remontar a aba não pode fechar o card no meio do trabalho");
  });

test("wp5h: a tela profunda sobrevive ao remonte da aba — o assistente não some no meio",
  async function () {
    // Aceite S4 (26/08): com a sessão do assistente VIVA, retomar é REMONTAR.
    // Reabrir criaria uma segunda sessão (grade.js::abrir zera a atual na
    // primeira linha) e a confirmação da música que estivesse no ar — criando
    // a ST, inserindo o áudio — terminaria sobre uma sessão que já não é dela.
    var amb = await pintar({ camadas: [camadaMusica({ drops: [72.4] })] });
    await clicar(amb, "trocar");
    assert.ok(lido(amb).indexOf("Ajustar batida") >= 0, lido(amb));
    var abertosAntes = amb.chamadas.gradeAbrir.length;
    var remontadosAntes = amb.chamadas.remontar.length;
    amb.VIBE.produzirEtapas.musica.parar();
    amb.VIBE.produzirEtapas.musica.iniciar();
    await assentar();
    assert.equal(amb.chamadas.gradeAbrir.length, abertosAntes,
      "sessão viva: nenhuma sessão nova nasce no remonte");
    assert.ok(amb.chamadas.remontar.length > remontadosAntes,
      "a MESMA sessão se redesenha no host novo — e o redesenho conserta a " +
      "frase da sequência de trabalho que tinha ficado velha");
    assert.ok(textoDoCard(amb, null).indexOf("Ajustar batida") >= 0,
      "e a tela profunda volta no lugar do card");
  });

test("wp5h: sem sessão viva, a retomada reabre o assistente pela mesma porta",
  async function () {
    var amb = await pintar({ camadas: [camadaMusica({ drops: [72.4] })] });
    await clicar(amb, "trocar");
    var abertosAntes = amb.chamadas.gradeAbrir.length;
    // o assistente morreu junto com a aba (host derrubado): aí sim reabrir
    amb.VIBE.grade.ativa = function () { return false; };
    amb.VIBE.produzirEtapas.musica.parar();
    amb.VIBE.produzirEtapas.musica.iniciar();
    await assentar();
    assert.equal(amb.chamadas.gradeAbrir.length, abertosAntes + 1,
      "sem sessão viva a retomada reabre o MESMO assistente, pela mesma porta");
    assert.ok(textoDoCard(amb, null).indexOf("Ajustar batida") >= 0);
  });

test("wp5h: fechar o assistente de propósito não faz ele reabrir sozinho",
  async function () {
    var amb = await pintar({ camadas: [camadaMusica({ drops: [72.4] })] });
    await clicar(amb, "trocar");
    var ctx = amb.chamadas.gradeAbrir[amb.chamadas.gradeAbrir.length - 1].ctx;
    ctx.aoFechar();                       // é o que o «Guardar a grade» dispara
    await assentar();
    var abertos = amb.chamadas.gradeAbrir.length;
    amb.VIBE.produzirEtapas.musica.parar();
    amb.VIBE.produzirEtapas.musica.iniciar();
    await assentar();
    assert.equal(amb.chamadas.gradeAbrir.length, abertos,
      "guardou e fechou: a aba remontada devolve o CARD, não o assistente");
    assert.ok(textoDoCard(amb, null).indexOf("🎼 na batida") >= 0);
  });

test("wp5h: «Sugerir cortes extras» só existe no braço dos markers",
  async function () {
    var naBatida = await pintar({ camadas: [camadaMusica({ drops: [72.4] })] });
    assert.ok(lido(naBatida).indexOf("Sugerir cortes") < 0,
      "do lado da batida a régua JÁ é a batida — pedir «extras» ali era a " +
      "variação da mesma coisa: " + lido(naBatida));
    var nosMarkers = await pintar({ memoria: memoriaNoBracoDosMarkers(),
      camadas: [camadaMusica({ drops: [72.4] })] });
    assert.ok(botaoPorTexto(corpoMusica(nosMarkers), "Sugerir cortes extras"),
      lido(nosMarkers));
  });

// ===== aceite S4 (26/08, 3ª rodada): UM host só, nunca um assistente fantasma
// Medido ao vivo: `document.querySelectorAll('.gd-stepper, …').length === 2` —
// dois assistentes no DOM. O editor clicava no card VISÍVEL (o velho) e tudo o
// que o assistente desenhava («analisando a batida…», o passo 2) ia pro host
// novo, invisível: clique aparentemente mudo, sem erro e sem toast.
test("wp5h/S4: remontar a aba deixa UM host de tela profunda, nunca dois",
  async function () {
    var amb = await pintar({ camadas: [camadaMusica({ drops: [72.4] })] });
    await clicar(amb, "trocar");
    var host1 = porClasse(corpoMusica(amb), "pzm-profunda-host")[0];
    assert.ok(host1, "a tela profunda tem host: " + lido(amb));
    amb.VIBE.produzirEtapas.musica.parar();
    amb.VIBE.produzirEtapas.musica.iniciar();
    await assentar();
    var hosts = porClasse(corpoMusica(amb), "pzm-profunda-host");
    assert.equal(hosts.length, 1, "um host só depois do remonte");
    assert.equal(hosts[0], host1,
      "e é O MESMO elemento — recriá-lo era o que fazia nascer o fantasma");
    // e o assistente vivo foi redesenhado nele (nada de card órfão)
    assert.ok(amb.chamadas.remontar.length > 0, "a sessão viva se redesenha no host único");
  });
