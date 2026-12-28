"use strict";
// Etapa 4 «Música e batida» da aba «Produzir» — PARTE A (fatia F4.4a).
// SPEC-PRODUZIR §2.4 itens a/b/c/g/h/i, §3.1, §3.4, §4.2, §4.3 e R2/R3/R4/R7/R13,
// com copy e interação do protótipo ratificado pelo dono no GATE F2
// (docs/ux-produzir/prototipo/js/etapas.js, bloco Música; profundas.js, tela
// «Ajustar batida»).
//
// O que este arquivo trava com força:
//   - R2: a etapa abre com UMA pergunta («Qual música comanda o vídeo?») e as
//     três origens do protótipo, e cada resposta cai na PORTA REAL de análise
//     (o assistente da grade, que roda analisar_trilha.py) — nunca num segundo
//     motor de batida escrito aqui;
//   - o anúncio é feito com DADO REAL da grade (mem.camadas): arquivo, BPM,
//     drops e «grade plantada na régua ✓» só quando a grade está mesmo plantada;
//   - a batida difícil é o portão REAL (VIBE.portao.confiancaBatida sobre a
//     análise da trilha), com as três saídas do protótipo — e qualquer uma
//     destrava o resto;
//   - o escopo arma/desarma o MESMO mem.regiaoArmada do cartão «Montar por
//     região» (som-ui.js:291-308), com o eco visível na etapa (R7) — e sem a
//     navegação que aquele cartão faz (R13);
//   - «＋ adicionar outra música» é a porta real da 2ª grade;
//   - a tela profunda «ajustar batida» é o assistente ATUAL hospedado DENTRO
//     da etapa: entra e volta sem trocar de aba nem de modo (R13);
//   - R3: a etapa verde reabre no OBJETO dela (anúncio + lista de músicas).
//
// A PARTE B (prova na régua, toggle/braço markers, drop) chegou na F4.4b e tem
// arquivo próprio: extension-vibe/tests/produzir-musica-regua-e-drop.test.js.
// Aqui ela só é conferida como VIZINHA — entrou sem empurrar a parte A pra fora
// (o último teste deste arquivo).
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
async function assentar() { await tick(); await tick(); await tick(); }

// ---------------------------------------------------------------- fixtures
var MUSICA = "D:\\EVENTOS\\formatura\\aftermovie_mix.wav";

// a grade REAL, no shape que grade.js::_paraCamada grava em mem.camadas
function camada(extra) {
  var c = {
    id: "cam-1", bpm: 128, fonteAudio: MUSICA, primeiraBatida: 0.12,
    origemMusica: "projeto", clipeMusicaSequenceId: "seq-1",
    duracaoModo: "musica", duracaoValor: 0,
    realizacao: { estado: "realized", sequenceId: "seq-1", conferidoEm: 1 },
    musica: {
      dur_s: 214.9, drops: [72.4, 168.2], drop_s: 72.4, fase_s: 0.12,
      sourceIn: 0, sourceOut: 214.9, offset_timeline: 0, fim_timeline: 214.9,
      secoes: {}, fills: [],
      analise: { bpm: 128, bpmDetectado: 128, firstBeat: 0.12,
        dropTimes: [72.4, 168.2], sourceIn: 0, sourceOut: 214.9, sourceDuration: 214.9 }
    }
  };
  Object.keys(extra || {}).forEach(function (k) { c[k] = extra[k]; });
  return c;
}
function segundaCamada() {
  return camada({ id: "cam-2", bpm: 96,
    fonteAudio: "D:\\EVENTOS\\formatura\\encerramento.wav" });
}

// o mapa da trilha lido da timeline (som.js::salvarMapa → trilha_timeline.py)
function trilhaDe(seq, confiavel) {
  var m = {};
  m[seq] = {
    path: "C:/tmp/trilha.json", sequenceId: seq, lidoEm: 1,
    resumo: {
      dur_s: 214.9, sequenceId: seq,
      musicas: [{
        nome: "aftermovie_mix.wav", path: MUSICA,
        janelas: [{ inicio: 0, fim: 214.9, fonte_in: 0, fonte_out: 214.9 }],
        bpm_sugerido: 128, fase_s: 0.12,
        confianca_batida: confiavel ? 0.82 : 0.11,
        batida_confiavel: !!confiavel
      }]
    }
  };
  return m;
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
          confianca_batida: confiavel ? 0.82 : 0.11,
          batida_confiavel: !!confiavel
        }]
      }
    }
  };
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
    memoria: [], toasts: [], motor: [], motorDesmontado: 0,
    analiseAutomatica: [], gradeAbrir: [], remontar: [], irAba: [], patch: []
  };
  var memoria = opts.memoria || { devProduzir: true };
  if (opts.trilhas) { memoria.trilhasPorSequencia = opts.trilhas; }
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
      return {
        soundtracks: { activeId: "trilha-1",
          byId: { "trilha-1": { id: "trilha-1", sourcePath: MUSICA } } },
        hostBindings: { trackItems: { "trilha-1": { trackItemId: "ti-1", sequenceId: "seq-1" } } }
      };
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
    resolverAcao: function () { return Promise.resolve({ sequenceID: "seq-1" }); },
    assinar: function (fn) {
      amb.assinantes.push(fn);
      return function () {
        amb.assinantes = amb.assinantes.filter(function (x) { return x !== fn; });
      };
    }
  };
  // o motor legado do Montar, hospedado como SERVIÇO invisível (precedente
  // som-ui.js:96-98): sem ele o assistente da grade não tem onde aplicar
  amb.VIBE.estacoes = {
    montar: function (host) {
      amb.chamadas.motor.push(host);
      return function () { amb.chamadas.motorDesmontado++; };
    }
  };
  amb.VIBE.fluxoGrade = {
    camadasDaSequencia: function () { return (opts.camadas || []).slice(); },
    gradesDaSequencia: function () { return (opts.camadas || []).slice(); },
    // wp5h: cada grade manda da sua 1ª batida até a PRÓXIMA (fluxo.js::regioes)
    // — com duas músicas as regiões são DIFERENTES, e é isso que o rótulo
    // «só de M:SS a M:SS» da linha «Trecho» mostra. Com uma só, a região é a
    // música inteira: não há duas coisas pra escolher.
    regiaoDaCamada: function (id) {
      var lista = (opts.camadas || []), ix = -1, i;
      for (i = 0; i < lista.length; i++) {
        if (String(lista[i].id) === String(id)) { ix = i; }
      }
      if (ix < 0) { return null; }
      if (ix === 0) {
        return { camadaId: String(id), nome: "trecho 1", inicio: 0,
          fim: lista.length > 1 ? 96 : 214.9 };
      }
      return { camadaId: String(id), nome: "trecho " + (ix + 1), inicio: 96, fim: 214.9 };
    },
    abrirAssistente: function (host, aoFechar) {
      amb.chamadas.analiseAutomatica.push({ host: host, cb: aoFechar });
    }
  };
  amb.VIBE.som = {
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
  return amb;
}
function corpoMusica(amb) {
  return porClasse(porClasse(amb.host, "pz-etapa")[3], "pz-etapa-corpo")[0] || null;
}
function lido(amb) { return limpo(corpoMusica(amb)); }

// ============================================================ (a) a pergunta
test("a etapa 4 abre com UMA pergunta e as três origens do protótipo",
  async function () {
    var amb = await pintar({});
    var txt = lido(amb);
    assert.ok(txt.indexOf("Qual música comanda o vídeo?") >= 0, txt);
    assert.ok(txt.indexOf("Uma que está no projeto") >= 0, txt);
    assert.ok(txt.indexOf("Um arquivo do computador") >= 0, txt);
    assert.ok(txt.indexOf("O clipe selecionado na timeline") >= 0, txt);
  });

test("cada origem cai na PORTA REAL da análise da trilha, LEVANDO a resposta junto",
  async function () {
    var amb = await pintar({});
    botaoPorTexto(corpoMusica(amb), "Um arquivo do computador").click();
    await assentar();
    assert.equal(amb.chamadas.gradeAbrir.length, 1,
      "a origem abre o assistente REAL (VIBE.grade.abrir), não um motor novo");
    var ctx = amb.chamadas.gradeAbrir[0].ctx;
    assert.equal(ctx.origemInicial, "arquivo",
      "a resposta do cartão vai junto — ninguém pergunta a origem duas vezes");
    assert.ok(amb.chamadas.gradeAbrir[0].host,
      "o assistente é hospedado num host DESTA etapa (R13: nada navega)");
    var gravado = amb.chamadas.memoria.filter(function (p) {
      return p && p.produzir && p.produzir.musica;
    }).pop();
    assert.ok(gravado, "a resposta sobrevive ao reload (mem.produzir.musica)");
    assert.equal(gravado.produzir.musica.porSequencia["seq-1"].origem, "arquivo",
      "a resposta é DESTA sequência — outra timeline não herda a escolha");
  });

test("a origem «do projeto» entrega ao assistente a música que o projeto já tem",
  async function () {
    var amb = await pintar({});
    botaoPorTexto(corpoMusica(amb), "Uma que está no projeto").click();
    await assentar();
    var ctx = amb.chamadas.gradeAbrir[0].ctx;
    assert.equal(ctx.origemInicial, "projeto");
    assert.ok(ctx.musicaProjeto && String(ctx.musicaProjeto.sourcePath).indexOf(
      "aftermovie_mix.wav") >= 0, "sem a trilha ativa o assistente não teria o que confirmar");
    assert.ok(ctx.musicaBinding, "o vínculo do clipe vai junto, como no assistente de sempre");
  });

test("a origem escolhida hospeda o assistente DENTRO da etapa, sem navegar (R13)",
  async function () {
    var amb = await pintar({});
    botaoPorTexto(corpoMusica(amb), "O clipe selecionado na timeline").click();
    await assentar();
    assert.equal(amb.chamadas.gradeAbrir[0].ctx.origemInicial, "timeline");
    var hospedado = amb.chamadas.gradeAbrir[0].host;
    // o host do assistente tem que estar pendurado no corpo da etapa
    var dentro = todos(corpoMusica(amb)).indexOf(hospedado) >= 0;
    assert.ok(dentro, "o assistente mora DENTRO da etapa, não em outra aba");
    assert.equal(amb.chamadas.irAba.length, 0);
    assert.equal(amb.chamadas.patch.length, 0);
  });

// ================================================= (b) a LINHA 1 «Música»
// wp5h: o anúncio de três blocos (título + apoio + três botões pra mesma tela
// + nota) virou UMA linha. O drop entrou nela, no relógio da MÚSICA.
test("a linha «Música» conta o dado REAL: arquivo, BPM e o drop, com UMA porta",
  async function () {
    var amb = await pintar({ camadas: [camada()], trilhas: trilhaDaSequencia(true) });
    var txt = lido(amb);
    assert.ok(txt.indexOf("aftermovie_mix.wav") >= 0, txt);
    assert.ok(txt.indexOf("128 BPM") >= 0, txt);
    assert.ok(txt.indexOf("drop 1:12") >= 0,
      "um número só pro drop, o da música (o mesmo do assistente): " + txt);
    assert.ok(botaoPorTexto(corpoMusica(amb), "trocar"), txt);
    assert.ok(botaoPorTexto(corpoMusica(amb), "drop no playhead"), txt);
    // os três rótulos pra MESMA tela profunda viraram um
    assert.ok(txt.indexOf("▶ ouvir com a batida") < 0, txt);
    assert.ok(txt.indexOf("Reanalisar este trecho") < 0, txt);
    // «confiança alta» é o normal e não vira texto (só o BPM da mão dele vira)
    assert.ok(txt.indexOf("confiança alta") < 0, txt);
  });

test("grade guardada mas FORA da régua: o card diz isso e oferece recolocar",
  async function () {
    var amb = await pintar({
      camadas: [camada({ realizacao: { estado: "needs_replant", sequenceId: "seq-1" } })],
      trilhas: trilhaDaSequencia(true)
    });
    var txt = lido(amb);
    assert.ok(txt.indexOf("As guias da batida não estão na régua desta timeline.") >= 0, txt);
    assert.ok(botaoPorTexto(corpoMusica(amb), "recolocar as guias"), txt);
    // wp5h: sem guia na régua não existe eco — dizer «está lá» seria mentira,
    // e era um dos três lugares que falavam da mesma coisa
    assert.ok(txt.indexOf("guias da batida na régua") < 0, txt);
  });

test("a linha fechada da etapa verde é o resumo REAL da grade", async function () {
  var amb = await pintar({ camadas: [camada()], trilhas: trilhaDaSequencia(true) });
  assert.equal(amb.VIBE.produzirMusica.situacao(), "verde");
  var resumo = amb.VIBE.produzirMusica.resumo();
  assert.ok(resumo.indexOf("128 BPM") >= 0, resumo);
  assert.ok(resumo.indexOf("aftermovie_mix.wav") >= 0, resumo);
});

// ================================================== (c) batida difícil (R2)
test("batida reprovada no portão REAL vira estado-com-saídas, com as três do protótipo",
  async function () {
    var amb = await pintar({ trilhas: trilhaDaSequencia(false) });
    var txt = lido(amb);
    assert.ok(txt.indexOf("Não achei a batida com confiança nessa faixa.") >= 0, txt);
    assert.ok(botaoPorTexto(corpoMusica(amb), "👆 bater o TAP no ritmo"));
    assert.ok(botaoPorTexto(corpoMusica(amb), "digitar o BPM"));
    assert.ok(botaoPorTexto(corpoMusica(amb), "usar meus markers como régua"));
    assert.ok(txt.indexOf("qualquer um dos três destrava o resto") >= 0, txt);
  });

test("«usar meus markers como régua» grava a escolha e destrava o resto",
  async function () {
    var amb = await pintar({ trilhas: trilhaDaSequencia(false) });
    botaoPorTexto(corpoMusica(amb), "usar meus markers como régua").click();
    await assentar();
    var gravado = amb.chamadas.memoria.filter(function (p) {
      return p && p.produzir && p.produzir.musica;
    }).pop();
    assert.equal(gravado.produzir.musica.porSequencia["seq-1"].destrave, "markers");
    var txt = lido(amb);
    assert.ok(txt.indexOf("Não achei a batida com confiança nessa faixa.") < 0,
      "destravado, o beco sai da frente: " + txt);
  });

test("destravar a batida vale SÓ pra sequência onde foi destravada",
  async function () {
    // duas timelines, as duas com faixa difícil: o que o editor decidiu numa
    // não pode calar o aviso da outra (o chip do topo promete que trocar de
    // sequência limpa o que era daquela)
    var trilhas = trilhaDe("seq-1", false);
    var deB = trilhaDe("seq-2", false);
    trilhas["seq-2"] = deB["seq-2"];
    var amb = await pintar({ trilhas: trilhas });
    assert.equal(amb.VIBE.produzirMusica.situacao(), "falhou", "seq-1 nasce difícil");
    botaoPorTexto(corpoMusica(amb), "usar meus markers como régua").click();
    await assentar();
    assert.equal(amb.VIBE.produzirMusica.situacao(), "aberto", "destravou a seq-1");

    amb.seqAtual = "seq-2";
    await amb.VIBE.produzir.lerSequencia("trocar de sequência");
    await assentar();
    assert.equal(amb.VIBE.produzirMusica.situacao(), "falhou",
      "a seq-2 é difícil e ninguém destravou ELA — o aviso tem que voltar");
    assert.ok(lido(amb).indexOf("Não achei a batida com confiança nessa faixa.") >= 0);

    amb.seqAtual = "seq-1";
    await amb.VIBE.produzir.lerSequencia("voltar pra sequência de antes");
    await assentar();
    assert.equal(amb.VIBE.produzirMusica.situacao(), "aberto",
      "voltando, o destrave da seq-1 continua valendo");

    var gravado = amb.chamadas.memoria.filter(function (p) {
      return p && p.produzir && p.produzir.musica;
    }).pop();
    assert.equal(gravado.produzir.musica.porSequencia["seq-1"].destrave, "markers");
    assert.ok(!gravado.produzir.musica.porSequencia["seq-2"],
      "a seq-2 não ganhou marca nenhuma: " + JSON.stringify(gravado.produzir.musica));
  });

test("«bater o TAP» e «digitar o BPM» levam pra tela profunda, onde eles existem",
  async function () {
    var amb = await pintar({ trilhas: trilhaDaSequencia(false) });
    botaoPorTexto(corpoMusica(amb), "👆 bater o TAP no ritmo").click();
    await assentar();
    assert.equal(amb.chamadas.analiseAutomatica.length + amb.chamadas.gradeAbrir.length, 1,
      "o TAP mora no assistente — a etapa abre a tela profunda, não reimplementa o TAP");
    assert.equal(amb.chamadas.irAba.length, 0, "R13: sem navegação");
  });

// ============================================ (g) a LINHA 3 «Trecho» / R7 / §4.3
// wp5h: o toggle «a música toda / só esta parte» dizia QUE havia uma parte e
// nunca QUAL. Agora o rótulo é o intervalo real — e a escolha só existe quando
// há mesmo o que escolher (duas grades ou mais).
test("o trecho arma o MESMO mem.regiaoArmada do cartão da Som, e o rótulo diz QUAL parte",
  async function () {
    var amb = await pintar({
      camadas: [camada(), segundaCamada()], trilhas: trilhaDaSequencia(true)
    });
    var txt0 = lido(amb);
    assert.ok(txt0.indexOf("a música toda") >= 0, txt0);
    assert.ok(txt0.indexOf("só de 0:00 a 1:36") >= 0,
      "wp5h: o rótulo diz o intervalo REAL, não «só esta parte»: " + txt0);
    assert.ok(txt0.indexOf("só esta parte") < 0, txt0);
    botaoPorTexto(corpoMusica(amb), "só de 0:00 a 1:36").click();
    await assentar();
    var armou = amb.chamadas.memoria.filter(function (p) {
      return p && Object.prototype.hasOwnProperty.call(p, "regiaoArmada") && p.regiaoArmada;
    }).pop();
    assert.ok(armou, "a etapa arma pela MESMA escrita do som-ui.js:300");
    assert.equal(armou.regiaoArmada.camadaId, "cam-1");
    assert.equal(armou.regiaoArmada.inicio, 0);
    assert.equal(armou.regiaoArmada.fim, 96);
    assert.ok(amb.chamadas.toasts.join(" ").indexOf(
      "Região armada — o Diretor vai montar só trecho 1.") >= 0,
      amb.chamadas.toasts.join(" | "));
    // R7: o eco é obrigatório — aqui ele é o próprio chip aceso
    var chip = botaoPorTexto(corpoMusica(amb), "só de 0:00 a 1:36");
    assert.ok(String(chip.className).indexOf("on") >= 0, lido(amb));
    assert.equal(amb.chamadas.irAba.length, 0, "R13: armar região não navega");
  });

test("«a música toda» desarma a região e diz isso", async function () {
  var amb = await pintar({
    camadas: [camada(), segundaCamada()], trilhas: trilhaDaSequencia(true),
    regiaoArmada: { camadaId: "cam-1", nome: "trecho 1", inicio: 0, fim: 96 }
  });
  var aceso = botaoPorTexto(corpoMusica(amb), "só de 0:00 a 1:36");
  assert.ok(String(aceso.className).indexOf("on") >= 0, "R7: eco de quem já estava armado");
  botaoPorTexto(corpoMusica(amb), "a música toda").click();
  await assentar();
  var desarmou = amb.chamadas.memoria.filter(function (p) {
    return p && Object.prototype.hasOwnProperty.call(p, "regiaoArmada");
  }).pop();
  assert.equal(desarmou.regiaoArmada, null);
  assert.ok(String(botaoPorTexto(corpoMusica(amb), "a música toda").className).indexOf("on") >= 0,
    lido(amb));
});

// wp5h: com UMA grade só não existe escolha (a região da camada É a música
// toda), então a linha é uma frase honesta com o intervalo. Se alguém armou
// a região por fora, o eco e a saída continuam obrigatórios (R7).
test("com uma música só, «Trecho» é frase com o intervalo — e região armada tem saída",
  async function () {
    var amb = await pintar({ camadas: [camada()], trilhas: trilhaDaSequencia(true) });
    var txt = lido(amb);
    assert.ok(txt.indexOf("a música toda · 0:00 → 3:35") >= 0, txt);
    assert.ok(txt.indexOf("só esta parte") < 0, "escolha falsa não aparece: " + txt);

    var armado = await pintar({
      camadas: [camada()], trilhas: trilhaDaSequencia(true),
      regiaoArmada: { camadaId: "cam-1", nome: "trecho 1", inicio: 0, fim: 214.9 }
    });
    assert.ok(lido(armado).indexOf("só de 0:00 a 3:35 · trecho 1") >= 0, lido(armado));
    botaoPorTexto(corpoMusica(armado), "✕ desarmar").click();
    await assentar();
    var desarmou = armado.chamadas.memoria.filter(function (p) {
      return p && Object.prototype.hasOwnProperty.call(p, "regiaoArmada");
    }).pop();
    assert.equal(desarmou.regiaoArmada, null);
  });

// ==================================================== (h) lista de músicas
test("a lista mostra as músicas desta sequência e abre a 2ª grade pela porta real",
  async function () {
    var amb = await pintar({
      camadas: [camada(), segundaCamada()], trilhas: trilhaDaSequencia(true)
    });
    var txt = lido(amb);
    assert.ok(txt.indexOf("aftermovie_mix.wav") >= 0, txt);
    assert.ok(txt.indexOf("encerramento.wav") >= 0, txt);
    assert.ok(txt.indexOf("96 BPM") >= 0, txt);
    botaoPorTexto(corpoMusica(amb), "＋ outra música").click();
    await assentar();
    assert.equal(amb.chamadas.analiseAutomatica.length, 1,
      "a 2ª grade é a porta real (VIBE.som.abrirAnaliseAutomatica), não um motor novo");
  });

// ================================================ (i) tela profunda / R13
test("«ajustar batida» hospeda o assistente ATUAL na etapa, com «‹ voltar» e sem navegar",
  async function () {
    var amb = await pintar({ camadas: [camada()], trilhas: trilhaDaSequencia(true) });
    botaoPorTexto(corpoMusica(amb), "trocar").click();
    await assentar();
    assert.equal(amb.chamadas.gradeAbrir.length, 1,
      "é o assistente de sempre (VIBE.grade.abrir), reenquadrado — nada foi reescrito");
    var chamada = amb.chamadas.gradeAbrir[0];
    assert.equal(chamada.ctx.camada.id, "cam-1", "abre NA grade clicada (passo Conferir)");
    assert.ok(typeof chamada.ctx.aoFechar === "function",
      "o fechar do assistente devolve a etapa, não a estação legada");
    assert.ok(todos(corpoMusica(amb)).indexOf(chamada.host) >= 0,
      "o host do assistente mora dentro do corpo da etapa");
    var txt = lido(amb);
    assert.ok(txt.indexOf("Ajustar batida") >= 0, txt);
    assert.ok(botaoPorTexto(corpoMusica(amb), "‹ voltar"));
    assert.equal(amb.chamadas.irAba.length, 0);
    assert.equal(amb.chamadas.patch.length, 0);
  });

test("card: guardar a grade abre o card e mostra a confirmação real por sequência", async function () {
  var amb = await pintar({ camadas: [camada({ bpm: 122 })], trilhas: trilhaDaSequencia(true) });
  var guias = [];
  for (var i = 0; i < 458; i++) { guias.push({ nome: "grid_cam-1", guid: "g" + i, t: i }); }
  amb.VIBE.som.dados = function () {
    return { contexto: { sequenceID: "seq-1" }, markers: guias };
  };
  amb.VIBE.som.relerRegua = function () { return Promise.resolve(); };
  botaoPorTexto(corpoMusica(amb), "trocar").click();
  await assentar();
  amb.chamadas.gradeAbrir[0].ctx.aoFechar({ gradeGuardada: true, bpm: 122 });
  await assentar();
  assert.equal(amb.VIBE.produzirMusica.cardAberto(), true);
  var marca = amb.VIBE.produzirMusica.dados().porSequencia["seq-1"];
  assert.equal(marca.ultimaConfirmacao.texto, "✓ grade guardada · 122 BPM · 458 guias");
  var fila = amb.VIBE.produzirMusica.corpo("aberto", {}, { configOnly: true });
  assert.ok(limpo(fila).indexOf("✓ grade guardada · 122 BPM · 458 guias") >= 0, limpo(fila));
  amb.VIBE.produzirMusica.recolher();
  assert.equal(amb.VIBE.produzirMusica.dados().porSequencia["seq-1"].ultimaConfirmacao, null,
    "fechar a dobra apaga a confirmação");
});

test("«‹ voltar» sai da tela profunda e cala a escuta do assistente", async function () {
  var amb = await pintar({ camadas: [camada()], trilhas: trilhaDaSequencia(true) });
  botaoPorTexto(corpoMusica(amb), "trocar").click();
  await assentar();
  botaoPorTexto(corpoMusica(amb), "‹ voltar").click();
  await assentar();
  assert.ok(amb.chamadas.remontar.length >= 1,
    "voltar redesenha o assistente (grade.render), que é o que PÁRA a música tocando");
  var txt = lido(amb);
  assert.ok(txt.indexOf("Ajustar batida") < 0, txt);
  assert.ok(txt.indexOf("128 BPM") >= 0, "de volta ao anúncio: " + txt);
});

test("sair da aba com a tela profunda aberta cala a escuta antes de largar tudo",
  async function () {
    var amb = await pintar({ camadas: [camada()], trilhas: trilhaDaSequencia(true) });
    botaoPorTexto(corpoMusica(amb), "trocar").click();
    await assentar();
    var antes = amb.chamadas.remontar.length;
    amb.desmontar();
    assert.ok(amb.chamadas.remontar.length > antes,
      "trocar de aba com a música tocando tem que parar a música (grade.render → pararAudio)");
  });

test("abrir OUTRA etapa com a tela profunda aberta recolhe: cala a escuta e " +
  "reabrir mostra o cartão", async function () {
    var amb = await pintar({ camadas: [camada()], trilhas: trilhaDaSequencia(true) });
    botaoPorTexto(corpoMusica(amb), "trocar").click();
    await assentar();
    var antes = amb.chamadas.remontar.length;
    // a etapa 5 entra no lugar da 4 — a casca avisa quem saiu (o hook recolher)
    porClasse(porClasse(amb.host, "pz-etapa")[4], "pz-etapa-cab")[0].click();
    await assentar();
    assert.ok(amb.chamadas.remontar.length > antes,
      "sair da etapa com a música tocando PÁRA a música (grade.render → pararAudio)");
    // reabrir a 4: o anúncio da grade (R3), nunca o assistente pendurado
    porClasse(porClasse(amb.host, "pz-etapa")[3], "pz-etapa-cab")[0].click();
    await assentar();
    var txt = lido(amb);
    assert.ok(txt.indexOf("Ajustar batida") < 0,
      "a tela profunda não fica presa entre as trocas: " + txt);
    assert.ok(txt.indexOf("128 BPM") >= 0, "de volta ao anúncio: " + txt);
  });

test("colapsar a própria etapa 4 com a tela profunda aberta também recolhe",
  async function () {
    var amb = await pintar({ camadas: [camada()], trilhas: trilhaDaSequencia(true) });
    botaoPorTexto(corpoMusica(amb), "trocar").click();
    await assentar();
    var antes = amb.chamadas.remontar.length;
    porClasse(porClasse(amb.host, "pz-etapa")[3], "pz-etapa-cab")[0].click(); // colapsa
    await assentar();
    assert.ok(amb.chamadas.remontar.length > antes, "colapsar também cala a escuta");
    assert.equal(amb.VIBE.produzir.dados().aberta, "");
    porClasse(porClasse(amb.host, "pz-etapa")[3], "pz-etapa-cab")[0].click(); // reabre
    await assentar();
    var txt = lido(amb);
    assert.ok(txt.indexOf("Ajustar batida") < 0, txt);
    assert.ok(txt.indexOf("128 BPM") >= 0, txt);
  });

test("o motor legado do Montar entra como SERVIÇO invisível e sai com a aba",
  async function () {
    var amb = await pintar({ camadas: [camada()], trilhas: trilhaDaSequencia(true) });
    assert.equal(amb.chamadas.motor.length, 1,
      "o assistente precisa do motor do Montar vivo pra aplicar a grade (som-ui.js:96-98)");
    assert.equal(amb.chamadas.motor[0].style.display, "none",
      "serviço invisível: ele não desenha nada na etapa");
    amb.desmontar();
    assert.equal(amb.chamadas.motorDesmontado, 1, "o serviço morre com a aba");
  });

test("sair e voltar pra aba devolve a etapa inteira (assinatura + serviço invisível)",
  async function () {
    var amb = await pintar({ camadas: [camada()], trilhas: trilhaDaSequencia(true) });
    assert.equal(amb.assinantes.length, 1,
      "a etapa ouve a leitura da sequência — é ela que muda a lista de grades");
    amb.desmontar();
    assert.equal(amb.assinantes.length, 0, "sair da aba larga a assinatura");
    var host2 = new Elemento("div");
    amb.VIBE.produzirUi.render(host2, {});
    await assentar();
    assert.equal(amb.assinantes.length, 1, "voltar pra aba assina de novo");
    porClasse(porClasse(host2, "pz-etapa")[3], "pz-etapa-cab")[0].click();
    assert.equal(amb.chamadas.motor.length, 2, "e remonta o serviço invisível");
  });

// ==================================================== estados (§3.1 / §3.4)
test("a etapa 4 nunca nasce travada: a música não depende da decupagem (§3.4)",
  async function () {
    var amb = await pintar({});
    var st = amb.VIBE.produzir.dados();
    assert.equal(amb.VIBE.produzir.travaDe("musica", st), "");
    assert.notEqual(amb.VIBE.produzir.situacao("musica", st), "travado");
  });

test("verde reaberto é o OBJETO da etapa: as três linhas vivas (R3)", async function () {
  var amb = await pintar({ camadas: [camada()], trilhas: trilhaDaSequencia(true) });
  var st = amb.VIBE.produzir.dados();
  assert.equal(amb.VIBE.produzir.situacao("musica", st), "verde-reaberto");
  var txt = lido(amb);
  assert.ok(txt.indexOf("128 BPM") >= 0, txt);
  assert.ok(txt.indexOf("Cortes") >= 0 && txt.indexOf("Trecho") >= 0, txt);
  // wp5h: com UMA música a lista era a linha «Música» escrita de novo
  assert.ok(txt.indexOf("músicas desta sequência") < 0, txt);
  assert.ok(txt.indexOf("Qual música comanda o vídeo?") < 0,
    "verde reaberto NÃO é a etapa em branco de novo: " + txt);
});

// ==================================================== o que a PARTE B trouxe
// (invertido na F4.4b: o que aqui era proibido virou obrigatório. O
// comportamento das seções novas mora em produzir-musica-regua-e-drop.test.js;
// este teste só garante que elas ENTRARAM na mesma etapa, sem empurrar nada
// da parte A pra fora.)
test("a PARTE B convive com a parte A na mesma etapa — em TRÊS linhas (wp5h)",
  async function () {
    var amb = await pintar({ camadas: [camada()], trilhas: trilhaDaSequencia(true) });
    var txt = lido(amb);
    var esperados = ["Música", "🎼 na batida", "📍 nos meus markers",
      "drop no playhead", "Cortes", "Trecho"];
    for (var i = 0; i < esperados.length; i++) {
      assert.ok(txt.indexOf(esperados[i]) >= 0, "faltou a linha do card: " + esperados[i]);
    }
    assert.ok(txt.indexOf("aftermovie_mix.wav") >= 0, txt);
    // a ordem é a do desenho: Música → Cortes → Trecho → a dica
    assert.ok(txt.indexOf("Música") < txt.indexOf("Cortes"), txt);
    assert.ok(txt.indexOf("Cortes") < txt.indexOf("Trecho"), txt);
    assert.ok(txt.indexOf("Trecho") < txt.indexOf("💡"), txt);
    // e o que era a mesma coisa dita duas/três vezes não voltou
    var mortos = ["ver os cortes na régua", "Onde os cortes vão cair?",
      "O que vai virar montagem?", "Sugerir cortes pela música",
      "Automático: o DECUPA acha os pontos na música"];
    for (var j = 0; j < mortos.length; j++) {
      assert.ok(txt.indexOf(mortos[j]) < 0, "redundância de volta: " + mortos[j]);
    }
    // UMA dica leiga por card, no máximo
    assert.equal((txt.match(/💡/g) || []).length, 1, txt);
  });
