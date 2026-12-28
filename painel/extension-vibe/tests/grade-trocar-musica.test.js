"use strict";
// BUG (achado na Rodada 3 de testes de usuário, ao vivo no Premiere): trocar a
// música no passo 1 do assistente "Grade na batida" — quando já existe uma
// música carregada na sessão (ex.: candidata "do projeto") e o editor escolhe
// OUTRO arquivo — deveria abrir o modal "Trocar música" pedindo confirmação.
// Em vez disso, grade.js chamava `ui.modal(...)` (global solto, que não
// existe) em vez de `VIBE.ui.modal(...)` (o namespace real do arquivo, já
// usado por `toast()` logo abaixo). O clique real fica MUDO: sem modal, sem
// erro visível pro editor, sem troca — a sessão trava no passo 1 com a
// música velha. Reproduzido ao vivo no painel (ver .work/evidencias-r3/).
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");
var carregarVibe = raiz.carregarVibe;

// -------------------------------------------------------------- DOM fake
// (mesmo subconjunto mínimo usado por tests/som-visual-padronizado.test.js)
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.value = ""; this.title = ""; this.type = "";
  this.parentNode = null; this.files = null;
}
Elemento.prototype.appendChild = function (f) { f.parentNode = this; this.children.push(f); return f; };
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
Elemento.prototype.removeAttribute = function (n) { delete this.attributes[n]; };
Elemento.prototype.click = function () { if (this.listeners.click) { this.listeners.click(); } };
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});

function criarDocumento() {
  var corpo = new Elemento("body");
  return {
    head: new Elemento("head"),
    body: corpo,
    createElement: function (t) { return new Elemento(t); },
    createTextNode: function (t) { return { nodeType: 3, tagName: "#text", textContent: String(t) }; },
    getElementById: function () { return null; },
    querySelector: function () { return null; }
  };
}

function tags(no, tag, achados) {
  achados = achados || [];
  if (no.tagName === String(tag).toUpperCase()) { achados.push(no); }
  (no.children || []).forEach(function (f) { tags(f, tag, achados); });
  return achados;
}
function texto(no) {
  return String(no.textContent || "") + (no.children || []).map(texto).join(" ");
}
function botoes(no) { return tags(no, "button"); }
function botaoPorTexto(no, trecho) {
  return botoes(no).filter(function (b) { return texto(b).indexOf(trecho) >= 0; })[0] || null;
}
function esperar(ms) { return new Promise(function (r) { setTimeout(r, ms || 0); }); }
// binding REAL (trackItemId de verdade na timeline) — usado nos testes que
// simulam uma música JÁ CONFIRMADA/plantada (a troca de verdade precisa
// proteger este clipe). Sem isso é só uma candidata "do projeto" ainda não
// confirmada (ver BUG3 abaixo), que não deve pedir confirmação nenhuma.
var BINDING_REAL = {
  trackItemId: "ti-original-1", sequenceId: "seq-real-1", mediaNodeId: "no-original-1",
  trackIndex: 0, startSeq: 10, sourceIn: 0, sourceOut: 30
};

// ------------------------------------------------------------ carregador
function carregarGrade() {
  var doc = criarDocumento();
  var amb = carregarVibe(["portao.js", "grade.js"], {
    document: doc,
    requestAnimationFrame: function () { return 0; },
    cancelAnimationFrame: function () {},
    Audio: function () { return { play: function () { return null; }, pause: function () {} }; },
    setInterval: setInterval, clearInterval: clearInterval
  });
  amb.VIBE.ponte = {
    lerMemoria: function () { return {}; },
    salvarMemoria: function () {},
    projetoAtual: function () { return { id: "proj-teste" }; },
    disponivel: function () { return false; },
    evalJsx: function () { return Promise.resolve("{}"); },
    jsonDe: function () { return null; }
  };
  amb.VIBE.ui = { toast: function () {} };
  amb.VIBE.env = { atalhoDesfazer: function () { return "Ctrl+Z"; } };
  // passo 2 sempre monta a onda (manual ou automático) — este teste não
  // cobre o editor visual da onda, só o fluxo de troca de música, então um
  // fake "aceita qualquer chamada" evita ter que adivinhar cada método
  // (setJanela/setGrade/aoMexerJanela/...) que renderPasso2 usa.
  amb.VIBE.waveform = {
    criar: function () {
      return new Proxy({}, {
        get: function (_alvo, prop) {
          if (prop === "luzEl") { return null; }
          return function () {};
        }
      });
    }
  };
  amb.doc = doc;
  return amb;
}

// ================================================================
test("trocar a música no passo 1 (já com uma carregada) abre o modal em vez de estourar 'ui is not defined'", function () {
  var amb = carregarGrade();
  var chamadasModal = [];
  amb.VIBE.ui.modal = function (cfg) { chamadasModal.push(cfg); };

  var host = new Elemento("div");
  amb.VIBE.grade.abrir(host, { musicaProjeto: { path: "F:/musicas/original.mp3" }, musicaBinding: BINDING_REAL });

  var chipArquivo = botaoPorTexto(host, "escolher arquivo");
  assert.ok(chipArquivo, "o chip 'escolher arquivo…' existe no passo 1");
  chipArquivo.click();

  // escolherArquivo() cria um <input type=file> oculto e anexa no body
  var input = amb.doc.body.children[amb.doc.body.children.length - 1];
  assert.ok(input && input.tagName === "INPUT", "um input de arquivo foi anexado ao body");
  input.files = [{ path: "F:/musicas/outra.mp3", name: "outra.mp3" }];

  assert.doesNotThrow(function () {
    input.listeners.change();
  }, "escolher OUTRO arquivo com uma música já carregada não pode estourar exceção não tratada");

  assert.equal(chamadasModal.length, 1, "o modal 'Trocar música' deveria ter sido chamado exatamente 1x");
  assert.equal(chamadasModal[0].titulo, "Trocar música");
  assert.match(chamadasModal[0].corpo, /substituir original por outra/);
  assert.equal(chamadasModal[0].ok, "Substituir e analisar");
  assert.equal(chamadasModal[0].cancelar, "Voltar");
  assert.equal(typeof chamadasModal[0].aoOk, "function", "o modal precisa de um jeito de confirmar a troca");
});

test("confirmar a troca no modal (aoOk) efetiva a música nova sem reabrir o bug", async function () {
  var amb = carregarGrade();
  var chamadasModal = [];
  amb.VIBE.ui.modal = function (cfg) { chamadasModal.push(cfg); };

  var host = new Elemento("div");
  amb.VIBE.grade.abrir(host, { musicaProjeto: { path: "F:/musicas/original.mp3" }, musicaBinding: BINDING_REAL });

  var chipArquivo = botaoPorTexto(host, "escolher arquivo");
  chipArquivo.click();
  var input = amb.doc.body.children[amb.doc.body.children.length - 1];
  input.files = [{ path: "F:/musicas/outra.mp3", name: "outra.mp3" }];
  input.listeners.change();

  assert.equal(chamadasModal.length, 1, "modal apareceu 1x antes de confirmar");
  assert.doesNotThrow(function () { chamadasModal[0].aoOk(); },
    "confirmar a troca (aoOk) não pode estourar exceção não tratada");

  await esperar(30); // deixa o Promise.all([prep, projetoP]).then(...) da confirmarMusica rodar

  assert.equal(chamadasModal.length, 1, "confirmar a troca não deve reabrir o modal de novo");
});

// ================================================================
// BUG 2 (achado ao reproduzir o BUG 1 ao vivo, mesma sessão): quando o
// binding da música "do projeto" está órfão (activeId aponta pra um
// trackItem que já não existe na timeline — ex.: depois de um Ctrl+Z), o
// Premiere recusa a troca com "ERRO não achei a música que seria
// substituída; nada foi alterado" (jsx/editar.jsx:212 — recusa correta,
// idempotência de propósito). O BUG é como isso chega no editor: essa
// string vem OK-prefixada nunca, e VIBE.ponte.jsonDe (ver ponte.js:323-326)
// TROWS pra qualquer resposta que não comece com "OK" — mas grade.js só
// tratava esse throw quando vinha de uma REJEIÇÃO da promise do evalJsx
// (`.then(sucesso, falha)`), não de uma exceção dentro do PRÓPRIO handler
// de sucesso. O resultado: a recusa boa (`gdTroca`, que restaura a música
// antiga e avisa "Não troquei a música...") nunca dispara — o editor cai
// direto no passo 2 modo manual com "não consegui ler a batida", um
// diagnóstico errado (o problema não é a batida, é a troca).
function carregarGradeParaTrocaReal() {
  var amb = carregarGrade();
  amb.VIBE.ponte.disponivel = function () { return true; };
  // reimplementação fiel de ponte.js: parseOk/jsonDe estouram pra qualquer
  // resposta que não comece com "OK" (contrato real, não um stub tolerante).
  amb.VIBE.ponte.jsonDe = function (r) {
    var s = (r == null) ? "" : String(r);
    if (s.indexOf("OK") !== 0) { throw new Error(s || "sem resposta do Premiere"); }
    return JSON.parse(s.replace(/^OK:?\s?/, "").trim());
  };
  amb.VIBE.fluxoGrade = {
    edicaoPronta: function () { return true; },
    capturarIdentidade: function () { return Promise.resolve(null); },
    gradesDaSequencia: function () { return []; }
  };
  return amb;
}

test("BUG2 RED->GREEN: trackItem órfão (Ctrl+Z apagou o clipe antigo) — a troca recupera com aviso claro, não vira 'não consegui ler a batida'", async function () {
  var amb = carregarGradeParaTrocaReal();
  var chamadasModal = [];
  amb.VIBE.ui.modal = function (cfg) { chamadasModal.push(cfg); };
  var toasts = [];
  amb.VIBE.ui.toast = function (msg, tipo) { toasts.push({ msg: msg, tipo: tipo }); };
  // sem musicaBinding: exatamente o caso "do projeto" pré-preenchido cujo
  // trackItem nunca existiu (ou já foi desfeito) na timeline atual.
  amb.VIBE.ponte.evalJsx = function (fn) {
    if (fn === "editarInserirMusica") {
      return Promise.resolve("ERRO não achei a música que seria substituída; nada foi alterado");
    }
    return Promise.resolve("OK {}");
  };

  var host = new Elemento("div");
  // binding REAL, mas que o mock do JSX abaixo não vai achar na timeline —
  // exatamente "havia um clipe, o Ctrl+Z desfez, o projeto ainda lembra".
  amb.VIBE.grade.abrir(host, { musicaProjeto: { path: "F:/musicas/original.mp3" }, musicaBinding: BINDING_REAL });

  var chipArquivo = botaoPorTexto(host, "escolher arquivo");
  chipArquivo.click();
  var input = amb.doc.body.children[amb.doc.body.children.length - 1];
  input.files = [{ path: "F:/musicas/outra.mp3", name: "outra.mp3" }];
  input.listeners.change();

  assert.equal(chamadasModal.length, 1, "modal 'Trocar música' apareceu antes de confirmar");
  chamadasModal[0].aoOk();

  await esperar(30); // deixa o prep (evalJsx -> jsonDe) e o catch da confirmarMusica rodarem

  var stepper = (host.children || []).map(texto).join(" ");
  assert.ok(!/não consegui ler a batida/.test(stepper),
    "não pode cair no diagnóstico errado de 'não consegui ler a batida' — o problema foi a troca, não a batida. HTML: " +
    stepper.slice(0, 200));
  assert.ok(toasts.some(function (t) { return /Não troquei a música/.test(t.msg); }),
    "o editor precisa ver 'Não troquei a música...' (recuperação nomeada gdTroca), não um erro cru. toasts: " +
    JSON.stringify(toasts));
  // 17/08 (fila de correções bateria R5-R8, item 1): a autocura (ver BUG5/6
  // abaixo) já tentou de novo como inserção fresca antes de desistir — neste
  // teste o mock de editarInserirMusica falha SEMPRE (ignora args), então a
  // autocura também falha e cai no gdTroca de sempre. Mesmo nesse fundo de
  // poço, o texto cru "ERRO ..." do JSX não pode vazar pro editor (regra da
  // casa: mensagem sempre leiga).
  assert.ok(!toasts.some(function (t) { return /ERRO/.test(t.msg); }),
    "a mensagem crua do JSX ('ERRO ...') não pode vazar pro toast do editor. toasts: " + JSON.stringify(toasts));
});

// ================================================================
// BUG 3 (raiz do BUG 2 — mesma sessão ao vivo): mesmo depois do BUG 2
// corrigido, repetir a troca TRAVA PRA SEMPRE em loop: a candidata "do
// projeto" nunca foi de fato confirmada nesta sessão (sem musicaBinding —
// activeId órfão, aponta pro trackItem que o Ctrl+Z desfez), então
// `sessao.st.info` nunca tem trackItemId/sequenceId real. `_planoTrocaMusica`
// só olha `st.musica.path` pra decidir "trocar" — não confere se existe
// CLIPE DE VERDADE por trás. Resultado: toda tentativa de escolher outra
// música vira um "trocar" que o Premiere sempre recusa (nada real pra
// substituir), pro sempre — o fluxo NÃO se recupera sozinho, exatamente a
// pendência que a missão pediu pra tratar. Fix: só é "trocar" (com modal +
// substituir por identidade) quando há um clipe real por trás
// (info.trackItemId ou info.sequenceId); sem isso é só uma inserção nova.
test("BUG3 RED->GREEN: candidata 'do projeto' sem trackItem real (activeId órfão) não trava em loop de recusa — insere direto, sem modal", async function () {
  var amb = carregarGradeParaTrocaReal();
  var chamadasModal = [];
  amb.VIBE.ui.modal = function (cfg) { chamadasModal.push(cfg); };
  var toasts = [];
  amb.VIBE.ui.toast = function (msg, tipo) { toasts.push({ msg: msg, tipo: tipo }); };
  var chamadasInserir = [];
  amb.VIBE.ponte.evalJsx = function (fn, args) {
    if (fn === "editarInserirMusica") {
      chamadasInserir.push(args);
      // sem "substituir" (3º arg vazio) simula o insert fresco de sempre
      return Promise.resolve("OK " + JSON.stringify({
        path: args[0], trackItemId: "ti-nova-9", mediaNodeId: "no-9",
        sequenceId: "seq-1", track: 0, startSeq: 0, sourceIn: 0, sourceOut: 30, dur: 30
      }));
    }
    return Promise.resolve("OK {}");
  };

  var host = new Elemento("div");
  // musicaProjeto SEM musicaBinding == exatamente a candidata "do projeto"
  // nunca confirmada nesta sessão (o mesmo estado visto ao vivo no painel).
  amb.VIBE.grade.abrir(host, { musicaProjeto: { path: "F:/musicas/original.mp3" } });
  assert.equal(amb.VIBE.grade.ativa(), true);

  var chipArquivo = botaoPorTexto(host, "escolher arquivo");
  chipArquivo.click();
  var input = amb.doc.body.children[amb.doc.body.children.length - 1];
  input.files = [{ path: "F:/musicas/outra.mp3", name: "outra.mp3" }];
  input.listeners.change();

  await esperar(30);

  assert.equal(chamadasModal.length, 0,
    "sem clipe real por trás da candidata, não há nada pra proteger — não devia pedir confirmação nenhuma");
  assert.equal(chamadasInserir.length, 1, "o insert da música nova precisa ter sido chamado");
  assert.equal(chamadasInserir[0][2], "",
    "3º arg (substituir) tem que vir vazio — é insert fresco, não substituição por identidade");
  assert.ok(!toasts.some(function (t) { return /não achei a música que seria substituída/.test(t.msg); }),
    "não pode aparecer a recusa de substituição pra um caso que nunca devia pedir substituição. toasts: " +
    JSON.stringify(toasts));
});

// ================================================================
// BUG 4 (achado na Rodada 4, ao vivo no Premiere, reabrindo "+ Nova grade"
// numa sequência onde uma grade anterior já foi removida): o BUG2 corrigiu
// o DIAGNÓSTICO do primeiro "não achei a música que seria substituída"
// (vira "Não troquei a música..." em vez de "não consegui ler a batida").
// Mas o catch do gdTroca só reverte `sessao.st.musica` — `sessao.st.info`
// (que carrega o trackItemId/sequenceId órfãos) fica intocado. Reproduzido
// ao vivo: reabrir "Nova grade" reidrata um rascunho persistido
// (gradeAssistentePorSequencia[seq::nova]) cujo `info.trackItemId` aponta
// pra um clipe que a rodada anterior já removeu da timeline. A 1ª troca
// falha (esperado, BUG2 cobre). Mas QUALQUER tentativa seguinte — mesmo
// escolhendo um terceiro arquivo — recalcula `_planoTrocaMusica` com o
// MESMO `info` velho, vê `temClipeReal===true` de novo e tenta trocar de
// novo: o assistente trava pra sempre, exatamente o loop que o BUG3 disse
// que ia eliminar (mas só eliminou pro caso "nunca teve binding nenhum").
// ATUALIZADO 17/08 (fila de correções bateria R5-R8, item 1 — "Criação de
// grade quebrada nos 2 caminhos", achado ao vivo na R5-PRE-GRADE): o BUG4
// original garantia que uma 2ª escolha de música não reabria o loop de
// recusa — mas ainda exigia esse 2º clique manual pro editor, com um toast
// de erro cru ("ERRO não achei a música que seria substituída...") no meio
// do caminho. A autocura nova (grade.js, aplicarJanelaNoHostComAutocura +
// retry dentro do catch de confirmarMusica) resolve isso JÁ NO 1º clique:
// quando a troca não acha o clipe antigo (binding órfão), tenta a música
// NOVA como inserção fresca na hora, sem esperar o editor tentar de novo. O
// teste abaixo passa a validar essa garantia mais forte — e repete 2x pra
// provar que não é um acaso de uma tentativa só.
test("BUG4 RED->GREEN: binding órfão autocura JÁ NO 1º clique — sem 'Não troquei a música', sem erro cru, sem exigir 2ª escolha", async function () {
  var amb = carregarGradeParaTrocaReal();
  amb.VIBE.fluxoGrade.analisarTrilha = function () {
    return Promise.resolve({ sugestao: 129, bpm_bruto: 129, dur_s: 170.79, fase_s: 0.163,
      confianca_batida: 0.82, batida_confiavel: true,
      secoes: { pre_drop: [0, 62.624], drop: [62.624, 166.81], fade: [166.81, 170.79] }, fills: [] });
  };
  var chamadasModal = [];
  amb.VIBE.ui.modal = function (cfg) { chamadasModal.push(cfg); };
  var toasts = [];
  amb.VIBE.ui.toast = function (msg, tipo) { toasts.push({ msg: msg, tipo: tipo }); };
  var chamadasInserir = [];
  amb.VIBE.ponte.evalJsx = function (fn, args) {
    if (fn === "editarInserirMusica") {
      chamadasInserir.push(args);
      var substituir = args && args[2];
      if (substituir) {
        // exatamente o trackItem órfão do BUG2: qualquer troca por
        // identidade falha sempre (o alvo não existe mais na timeline)
        return Promise.resolve("ERRO não achei a música que seria substituída; nada foi alterado");
      }
      // sem "substituir": insert fresco, sempre funciona
      return Promise.resolve("OK " + JSON.stringify({
        path: args[0], trackItemId: "ti-nova-9", mediaNodeId: "no-9",
        sequenceId: "seq-real-1", track: 0, startSeq: 0, sourceIn: 0, sourceOut: 30, dur: 30
      }));
    }
    return Promise.resolve("OK {}");
  };

  var host = new Elemento("div");
  amb.VIBE.grade.abrir(host, { musicaProjeto: { path: "F:/musicas/original.mp3" }, musicaBinding: BINDING_REAL });

  // 1ª tentativa: escolhe "outra.mp3" — pede confirmação (parece um clipe
  // real), confirma, a troca por identidade falha (binding órfão) e a
  // autocura entra em ação NO MESMO clique.
  var chipArquivo1 = botaoPorTexto(host, "escolher arquivo");
  chipArquivo1.click();
  var input1 = amb.doc.body.children[amb.doc.body.children.length - 1];
  input1.files = [{ path: "F:/musicas/outra.mp3", name: "outra.mp3" }];
  input1.listeners.change();
  assert.equal(chamadasModal.length, 1, "1ª troca pediu confirmação");
  chamadasModal[0].aoOk();
  await esperar(30);

  assert.equal(chamadasInserir.length, 2,
    "a troca (1) + a autocura em insert fresco (2) têm que ter rodado as duas, no mesmo clique");
  assert.notEqual(chamadasInserir[0][2], "", "a 1ª chamada É a troca por identidade (3º arg preenchido)");
  assert.equal(chamadasInserir[1][2], "",
    "a autocura é insert fresco (3º arg vazio) — não tenta 'substituir' um fantasma de novo");
  assert.ok(!toasts.some(function (t) { return /Não troquei a música/.test(t.msg); }),
    "autocurou sozinho — não pode aparecer 'Não troquei a música' pra um binding que só estava órfão. toasts: " +
    JSON.stringify(toasts));
  assert.ok(!toasts.some(function (t) { return /ERRO/.test(t.msg); }),
    "nenhuma mensagem crua do JSX pode vazar pro editor. toasts: " + JSON.stringify(toasts));

  // CORREÇÃO 17/08 (passo 0 da fila de correções, suíte estava 231/232): a
  // autocura bem-sucedida chama render() com sessao.st.passo=2 (_aoAnalisar
  // avançou — "quando terminar de ler a batida, o passo 2 abre pronto",
  // igual a qualquer troca sem problema nenhum). render() faz
  // host.innerHTML="" a cada passo (grade.js:744), então o chip "escolher
  // arquivo…" (só existe em renderPasso1) some do host — não é regressão,
  // é o mesmo fluxo dos testes BUG2/BUG3 acima. A garantia real de
  // "navegável" é o link "‹ trocar música" do passo 2 (grade.js:1031)
  // voltar pro passo 1 sem travar; dali sim o chip aparece de novo.
  var voltar = botaoPorTexto(host, "trocar música");
  assert.ok(voltar, "depois da autocura, dá pra voltar e trocar a música de novo (sem travar no passo 2)");
  voltar.click();

  // repete com uma SEGUNDA troca independente (não é fluke de uma vez só)
  var chipArquivo2 = botaoPorTexto(host, "escolher arquivo");
  assert.ok(chipArquivo2, "o passo 1/2 continua navegável depois da autocura");
  chipArquivo2.click();
  var input2 = amb.doc.body.children[amb.doc.body.children.length - 1];
  input2.files = [{ path: "F:/musicas/terceira.mp3", name: "terceira.mp3" }];
  input2.listeners.change();
  // desta vez o binding É real (fruto da 1ª autocura) — pede confirmação de
  // novo, corretamente, antes de tentar substituir "outra.mp3" por
  // "terceira.mp3". Confirma pra chegar na troca de verdade.
  assert.equal(chamadasModal.length, 2, "2ª troca também pede confirmação (agora com um clipe real por trás)");
  chamadasModal[1].aoOk();
  await esperar(30);

  assert.ok(!toasts.some(function (t) { return /Não troquei a música|ERRO/.test(t.msg); }),
    "a 2ª troca independente também autocura sozinha, sem erro cru. toasts: " + JSON.stringify(toasts));
});

// ================================================================
// BUG5 (achado ao vivo, bateria rápida R5-R8, item R5-PRE-GRADE-2, 17/08):
// mesma doença do BUG2/3/4 (binding de música órfão), mas no PASSO 3
// ("Colocar/Atualizar a grade na sequência"), não no passo 1. Reproduzido ao
// vivo num fluxo ÚNICO, sem tentativa anterior no meio: "Nova grade" → "Usar
// esta música e ler a batida" (origem "projeto", com um musicaBinding
// memorizado que parecia real) → passo 2 "conferir" ok (BPM detectado,
// análise válida — a análise só precisa do ARQUIVO, não do trackItem, então
// não denuncia nada) → passo 3 "Colocar grade na sequência" → aplicarCamada
// nunca roda: aplicarJanelaNoHost chama editarAplicarJanelaTrilha com o
// trackItemId memorizado, o Premiere não acha esse clipe de verdade (foi
// removido da timeline por uma sessão/limpeza anterior sem o projeto saber)
// e devolve "ERRO o clipe da música mudou; selecione-o de novo" — cru, sem
// tradução, e o assistente fica plantado no passo 3 (o botão nunca some).
// Fix: aplicarJanelaNoHostComAutocura (grade.js) — ao reconhecer esse erro
// como "identidade órfã", replanta a MESMA música (editarInserirMusica,
// idempotente por caminho) e tenta aplicar a janela de novo com a
// identidade fresca, no MESMO clique.
function carregarGradeParaAplicarReal() {
  var amb = carregarGradeParaTrocaReal();
  amb.VIBE.fluxoGrade.analisarTrilha = function () {
    return Promise.resolve({ sugestao: 129, bpm_bruto: 129, dur_s: 170.79, fase_s: 0.163,
      confianca_batida: 0.82, batida_confiavel: true,
      secoes: { pre_drop: [0, 62.624], drop: [62.624, 166.81], fade: [166.81, 170.79] }, fills: [] });
  };
  amb.VIBE.fluxoGrade.aplicarCamada = function (extra) {
    amb.aplicarCamadaChamadas = amb.aplicarCamadaChamadas || [];
    amb.aplicarCamadaChamadas.push(extra);
    return Promise.resolve({ ok: true });
  };
  return amb;
}
// binding fantasma: sequenceId bate com a sequência real, mas o trackItemId
// não existe mais de verdade na timeline (exatamente o que o dump ao vivo do
// projeto mostrou: hostBindings.trackItems sobrevive a uma remoção manual).
var BINDING_FANTASMA = {
  trackItemId: "ti-fantasma-1", sequenceId: "seq-real-1", mediaNodeId: "no-fantasma-1",
  trackIndex: 0, startSeq: 10, sourceIn: 0, sourceOut: 30
};

test("BUG5 RED->GREEN: 'Colocar grade na sequência' com binding órfão autocura sozinho (replanta a música e aplica), sem 'clipe da música mudou' pro editor", async function () {
  var amb = carregarGradeParaAplicarReal();
  var toasts = [];
  amb.VIBE.ui.toast = function (msg, tipo) { toasts.push({ msg: msg, tipo: tipo }); };
  var chamadasEvalJsx = [];
  amb.VIBE.ponte.evalJsx = function (fn, args) {
    chamadasEvalJsx.push({ fn: fn, args: args });
    if (fn === "editarAplicarJanelaTrilha") {
      if (args[1] === "ti-fantasma-1") {
        return Promise.resolve("ERRO o clipe da música mudou; selecione-o de novo");
      }
      return Promise.resolve("OK " + JSON.stringify({
        path: args[3], sequenceId: args[0], trackItemId: args[1], mediaNodeId: args[2],
        track: Number(args[4]), startSeq: Number(args[5]), sourceIn: Number(args[6]), sourceOut: Number(args[7])
      }));
    }
    if (fn === "editarInserirMusica") {
      return Promise.resolve("OK " + JSON.stringify({
        path: args[0], trackItemId: "ti-fresco-2", mediaNodeId: "no-fresco-2",
        sequenceId: "seq-real-1", track: 0, startSeq: Number(args[1]) || 0,
        sourceIn: 0, sourceOut: 30, dur: 30
      }));
    }
    return Promise.resolve("OK {}");
  };

  var host = new Elemento("div");
  amb.VIBE.grade.abrir(host, { musicaProjeto: { path: "F:/musicas/original.mp3" },
    musicaBinding: BINDING_FANTASMA,
    aoFechar: function (info) { amb.confirmacaoGrade = info; } });

  var botaoUsar = botaoPorTexto(host, "Usar esta música");
  assert.ok(botaoUsar, "passo 1 oferece 'Usar esta música e ler a batida' pra música do projeto");
  botaoUsar.click();
  await esperar(30);

  var botaoContinuar = botaoPorTexto(host, "Continuar");
  assert.ok(botaoContinuar, "passo 2 'conferir' ficou ok (análise só depende do arquivo, não do trackItem) — " +
    (host.children || []).map(texto).join(" ").slice(0, 300));
  botaoContinuar.click();

  // wp5e: o passo 3 virou «Guardar» e o botão perdeu o «na sequência» — ele
  // grava a grade no projeto e NÃO encosta na régua da timeline
  var botaoColocar = botaoPorTexto(host, "Guardar a grade");
  assert.ok(botaoColocar, "passo 3 mostra 'Guardar a grade' (analisar não planta)");
  botaoColocar.click();
  await esperar(30);

  assert.ok(!toasts.some(function (t) { return /clipe da m.sica mudou|ERRO/i.test(t.msg); }),
    "o editor não pode ver 'ERRO o clipe da música mudou' cru — autocurou sozinho. toasts: " + JSON.stringify(toasts));
  var chamadasInserir = chamadasEvalJsx.filter(function (c) { return c.fn === "editarInserirMusica"; });
  assert.equal(chamadasInserir.length, 1, "a autocura tem que ter replantado a música (editarInserirMusica)");
  assert.equal(chamadasInserir[0].args[2], "", "replantar é insert fresco (3º arg vazio), não substituição");
  var chamadasAplicar = chamadasEvalJsx.filter(function (c) { return c.fn === "editarAplicarJanelaTrilha"; });
  assert.equal(chamadasAplicar.length, 2, "1ª tentativa (fantasma, falha) + retry (identidade fresca, sucesso)");
  assert.equal(chamadasAplicar[1].args[1], "ti-fresco-2", "o retry usa o trackItemId FRESCO, não o fantasma");
  assert.ok(amb.aplicarCamadaChamadas && amb.aplicarCamadaChamadas.length === 1,
    "aplicarCamada precisa ter rodado 1x, com a grade de verdade");
  assert.equal(amb.aplicarCamadaChamadas[0].clipeMusicaTrackItemId, "ti-fresco-2",
    "a camada salva tem que apontar pro trackItem FRESCO (não o fantasma que nunca existiu de verdade)");
  assert.equal(amb.VIBE.grade.ativa(), false, "a grade aplicou com sucesso — o assistente fecha (não fica plantado no passo 3)");
  assert.equal(amb.confirmacaoGrade.gradeGuardada, true,
    "o card recebe a confirmação da grade que acabou de ser guardada");
  assert.equal(amb.confirmacaoGrade.bpm, 129,
    "o card recebe o BPM real da grade que acabou de ser guardada");
});
