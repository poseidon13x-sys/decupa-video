"use strict";
// Micro-fatia da F4.4a: quem abre o assistente «Grade na batida» pode dizer a
// ORIGEM que o editor já escolheu lá fora — e o passo 1 dispara essa ação
// sozinho, em vez de pedir a mesma resposta de novo.
//
// Motivo: a etapa 4 «Música e batida» da aba «Produzir» abre com a pergunta
// «Qual música comanda o vídeo?» (SPEC-PRODUZIR §2.4-a) e hospeda este mesmo
// assistente dentro dela (§2.4-i / R13). Sem `origemInicial`, o editor
// respondia a origem duas vezes: uma no cartão da etapa e outra aqui dentro.
//
// O que este arquivo trava:
//   - cada origem dispara a MESMA ação do chip correspondente do passo 1;
//   - a ação acontece UMA vez: um re-render do passo 1 (remontar, voltar de
//     uma tela, redesenho da estação) não pode reabrir a janela de arquivo
//     nem reler o clipe selecionado sozinho;
//   - sem `origemInicial`, nada muda — o passo 1 continua inerte até o clique.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");
var carregarVibe = raiz.carregarVibe;

// -------------------------------------------------------------- DOM fake
// (mesmo subconjunto mínimo de tests/grade-trocar-musica.test.js)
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
  return {
    head: new Elemento("head"),
    body: new Elemento("body"),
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
function botaoPorTexto(no, trecho) {
  return tags(no, "button").filter(function (b) { return texto(b).indexOf(trecho) >= 0; })[0] || null;
}
function esperar(ms) { return new Promise(function (r) { setTimeout(r, ms || 0); }); }

var MUSICA_PROJETO = "D:/EVENTOS/formatura/aftermovie_mix.wav";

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
  amb.chamadas = { evalJsx: [], analisarTrilha: [] };
  amb.VIBE.ponte = {
    BRAIN: "C:/DECUPA/brain",
    lerMemoria: function () { return {}; },
    salvarMemoria: function () {},
    projetoAtual: function () { return { id: "proj-teste" }; },
    disponivel: function () { return false; },
    evalJsx: function (fn, args) {
      amb.chamadas.evalJsx.push({ fn: fn, args: args });
      return Promise.resolve("{}");
    },
    jsonDe: function () { return null; }
  };
  amb.VIBE.ui = { toast: function () {}, modal: function () {} };
  amb.VIBE.fluxoGrade = {
    capturarIdentidade: function () { return Promise.resolve(null); },
    gradesDaSequencia: function () { return []; },
    edicaoPronta: function () { return Promise.resolve(true); },
    passoPadrao: function () { return 1; },
    analisarTrilha: function (args) {
      amb.chamadas.analisarTrilha.push(args);
      // devolve uma análise que o portão aprova, pra não travar o passo 2
      return Promise.resolve({ sugestao: 128, bpm_bruto: 128, fase_s: 0.12,
        dur_s: 214.9, confianca_batida: 0.82, batida_confiavel: true });
    }
  };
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
function entradasDeArquivo(amb) {
  return tags(amb.doc.body, "input").filter(function (e) { return e.type === "file"; });
}

// ================================================================ arquivo
test("origemInicial «arquivo» abre a janela de arquivo sozinha, uma vez só",
  async function () {
    var amb = carregarGrade();
    var host = new Elemento("div");
    amb.VIBE.grade.abrir(host, { origemInicial: "arquivo" });
    await esperar(0);
    assert.equal(entradasDeArquivo(amb).length, 1,
      "a origem já respondida na etapa 4 dispara o «escolher arquivo…» do passo 1");
    // um redesenho do passo 1 (remontar / voltar de uma tela) NÃO repete a ação
    amb.VIBE.grade.remontar(host);
    await esperar(0);
    assert.equal(entradasDeArquivo(amb).length, 1,
      "re-render não pode reabrir a janela de arquivo sozinho");
  });

// =============================================================== timeline
test("origemInicial «timeline» lê o clipe selecionado sozinha, uma vez só",
  async function () {
    var amb = carregarGrade();
    var host = new Elemento("div");
    amb.VIBE.grade.abrir(host, { origemInicial: "timeline" });
    await esperar(0);
    var lidas = amb.chamadas.evalJsx.filter(function (c) {
      return c.fn === "editarTrilhaSelecionada";
    });
    assert.equal(lidas.length, 1, "é a MESMA porta do chip «clipe selecionado na timeline»");
    amb.VIBE.grade.remontar(host);
    await esperar(0);
    assert.equal(amb.chamadas.evalJsx.filter(function (c) {
      return c.fn === "editarTrilhaSelecionada";
    }).length, 1, "re-render não relê o clipe sozinho");
  });

// ================================================================ projeto
test("origemInicial «projeto» confirma a música do projeto e já lê a batida",
  async function () {
    var amb = carregarGrade();
    var host = new Elemento("div");
    amb.VIBE.grade.abrir(host, {
      origemInicial: "projeto",
      musicaProjeto: { id: "trilha-1", sourcePath: MUSICA_PROJETO }
    });
    await esperar(0);
    assert.equal(amb.chamadas.analisarTrilha.length, 1,
      "é o MESMO caminho do botão «Usar esta música e ler a batida»");
    assert.ok(String(amb.chamadas.analisarTrilha[0].join(" ")).indexOf(MUSICA_PROJETO) >= 0);
  });

test("origemInicial «projeto» sem música no projeto não inventa nada",
  async function () {
    var amb = carregarGrade();
    var host = new Elemento("div");
    amb.VIBE.grade.abrir(host, { origemInicial: "projeto" });
    await esperar(0);
    assert.equal(amb.chamadas.analisarTrilha.length, 0);
    assert.equal(entradasDeArquivo(amb).length, 0);
    assert.ok(botaoPorTexto(host, "escolher arquivo…"),
      "o passo 1 de sempre continua lá, com as origens à mão");
  });

// ====================================================== sem origemInicial
test("sem origemInicial o passo 1 continua exatamente como era: nada dispara sozinho",
  async function () {
    var amb = carregarGrade();
    var host = new Elemento("div");
    amb.VIBE.grade.abrir(host, {
      musicaProjeto: { id: "trilha-1", sourcePath: MUSICA_PROJETO }
    });
    await esperar(0);
    assert.equal(entradasDeArquivo(amb).length, 0);
    assert.equal(amb.chamadas.evalJsx.length, 0);
    assert.equal(amb.chamadas.analisarTrilha.length, 0);
    // e os três caminhos do passo 1 continuam clicáveis, como sempre
    assert.ok(botaoPorTexto(host, "Usar esta música e ler a batida"));
    assert.ok(botaoPorTexto(host, "escolher arquivo…"));
    assert.ok(botaoPorTexto(host, "clipe selecionado na timeline"));
    // e o clique de sempre continua funcionando
    botaoPorTexto(host, "clipe selecionado na timeline").click();
    await esperar(0);
    assert.equal(amb.chamadas.evalJsx.filter(function (c) {
      return c.fn === "editarTrilhaSelecionada";
    }).length, 1);
  });

// ============================================ wp5h — aceite S4 (26/08)
// «Depois de criar a ST no passo de música, o assistente parou no passo 1
// esperando o clique «Usar esta música e ler a batida» — mas a música já
// estava escolhida (é o que disparou a criação da ST).» Confirmar a música
// cria/ativa a sequência de trabalho, e a troca de sequência redesenha o
// assistente: o passo 1 voltava PARADO, porque a origem já tinha sido
// consumida. Na Fila («configuro tudo antes, sem gates») isso vira beco.
test("wp5h: redesenho do passo 1 com a música já escolhida segue sozinho (uma vez)",
  async function () {
    var amb = carregarGrade();
    // a 1ª confirmação para na guarda da edição (é nela que a ST nasce/ativa,
    // com o popup de formato por cima): grade.js volta calada, e o assistente
    // ficava no passo 1 com a música já escolhida esperando um clique
    var vezes = 0;
    amb.VIBE.ponte.disponivel = function () { return true; };
    amb.VIBE.env = amb.VIBE.env || {};
    amb.VIBE.env.atalhoDesfazer = function () { return "ctrl+z"; };
    amb.VIBE.fluxoGrade.edicaoPronta = function () {
      vezes++;
      return Promise.resolve(vezes > 1);
    };
    var host = new Elemento("div");
    amb.VIBE.grade.abrir(host, {
      origemInicial: "projeto",
      musicaProjeto: { id: "trilha-1", sourcePath: MUSICA_PROJETO }
    });
    await esperar(5);
    // a recusa da guarda REDESENHA o passo 1, e o redesenho já retoma sozinho:
    // a música escolhida não pode virar um gate na Fila
    assert.equal(amb.chamadas.analisarTrilha.length, 1,
      "o próprio redesenho retoma — sem depender de um clique novo");
    assert.equal(vezes, 2, "e a guarda foi consultada de novo, agora com a ST pronta");
    amb.VIBE.grade.remontar(host);
    await esperar(5);
    assert.equal(amb.chamadas.analisarTrilha.length, 1,
      "a retomada é de uma vez só — nunca um laço de re-análises");
    // e UMA vez só: a guarda impede o laço se a confirmação continuar caindo
    amb.VIBE.grade.remontar(host);
    await esperar(5);
    assert.equal(amb.chamadas.analisarTrilha.length, 1,
      "a retomada é de uma vez só — nunca um laço de re-análises");
  });

test("wp5h: a retomada NÃO vale pras origens com efeito colateral",
  async function () {
    var comArquivo = carregarGrade();
    var h1 = new Elemento("div");
    comArquivo.VIBE.grade.abrir(h1, { origemInicial: "arquivo" });
    await esperar(0);
    comArquivo.VIBE.grade.remontar(h1);
    comArquivo.VIBE.grade.remontar(h1);
    await esperar(0);
    assert.equal(entradasDeArquivo(comArquivo).length, 1,
      "re-render nunca reabre a janela de arquivo");

    var comTimeline = carregarGrade();
    var h2 = new Elemento("div");
    comTimeline.VIBE.grade.abrir(h2, { origemInicial: "timeline" });
    await esperar(0);
    comTimeline.VIBE.grade.remontar(h2);
    comTimeline.VIBE.grade.remontar(h2);
    await esperar(0);
    assert.equal(comTimeline.chamadas.evalJsx.filter(function (c) {
      return c.fn === "editarTrilhaSelecionada";
    }).length, 1, "re-render nunca relê o clipe selecionado");
  });

// ================================ wp5h/S4 — o beco medido em 26/08 (origem ARQUIVO)
// Medido ao vivo: origem «arquivo» → popup de formato → «Criar sequência» →
// toast «Criei «DECUPADO_OURO_06 [IDEIA C]»» → a música FOI parar na ST nova
// (A1, 0–224,8 s) → e o assistente ficou no passo ① Música, calado, com a
// frase de ANTES da ST nascer («moram em [IDEIA B]») e o botão «Usar esta
// música e ler a batida» inerte. Três defeitos numa cena só: a guarda recusa
// em silêncio, o catch do gdParou não redesenha, e a retomada do passo 1
// valia só pra origem «projeto».
test("wp5h/S4: origem ARQUIVO — a ST nasce, o passo 1 redesenha e a batida é lida sem novo clique",
  async function () {
    var amb = carregarGrade();
    var vezes = 0;
    amb.VIBE.ponte.disponivel = function () { return true; };
    amb.VIBE.env = amb.VIBE.env || {};
    amb.VIBE.env.atalhoDesfazer = function () { return "ctrl+z"; };
    // a 1ª passada é a que abre o popup de formato e cria a ST: a guarda
    // devolve false (o alvo ainda não estava pronto quando ela foi consultada)
    amb.VIBE.fluxoGrade.edicaoPronta = function () { vezes++; return Promise.resolve(vezes > 1); };
    // a janela do sistema já devolveu o caminho — é a rota real do Mac/Win
    amb.VIBE.somArquivo = { escolherMusica: function (ok) { ok(MUSICA_PROJETO); } };
    var host = new Elemento("div");
    amb.VIBE.grade.abrir(host, { origemInicial: "arquivo" });
    await esperar(5);
    // a recusa da guarda REDESENHA o passo 1 (é o render que atualiza a frase
    // da ST e devolve o botão vivo) e o redesenho retoma: com o caminho na
    // mão, nenhuma origem precisa de um segundo clique
    assert.equal(vezes, 2, "a guarda foi consultada de novo, agora com a ST pronta");
    assert.equal(amb.chamadas.analisarTrilha.length, 1,
      "origem ARQUIVO também segue sozinha até a leitura da batida");
    amb.VIBE.grade.remontar(host);
    await esperar(5);
    assert.equal(amb.chamadas.analisarTrilha.length, 1,
      "e uma vez só — nunca um laço");
    amb.VIBE.grade.remontar(host);
    await esperar(5);
    assert.equal(amb.chamadas.analisarTrilha.length, 1, "uma vez só — nunca um laço");
  });

test("wp5h/S4: a guarda da edição nunca recusa em silêncio (o passo 1 redesenha)",
  async function () {
    var amb = carregarGrade();
    var desenhos = 0;
    amb.VIBE.ponte.disponivel = function () { return true; };
    amb.VIBE.env = amb.VIBE.env || {};
    amb.VIBE.env.atalhoDesfazer = function () { return "ctrl+z"; };
    amb.VIBE.fluxoGrade.edicaoPronta = function () { return Promise.resolve(false); };
    var host = new Elemento("div");
    amb.VIBE.grade.abrir(host, {
      origemInicial: "projeto",
      musicaProjeto: { id: "trilha-1", sourcePath: MUSICA_PROJETO }
    });
    await esperar(5);
    // o sinal de vida: o passo 1 continua desenhado e clicável (era ele que
    // ficava congelado com o texto de antes da ST existir)
    assert.ok(botaoPorTexto(host, "Usar esta música e ler a batida"), "o card volta vivo");
    assert.ok(botaoPorTexto(host, "escolher arquivo…"), "e com as origens à mão");
  });

test("wp5h/S4: análise vazia avisa em língua de gente — nunca some calada",
  async function () {
    var amb = carregarGrade();
    var falado = [];
    amb.VIBE.ui.toast = function (msg) { falado.push(String(msg)); };
    amb.VIBE.fluxoGrade.analisarTrilha = function () { return Promise.resolve(null); };
    var host = new Elemento("div");
    amb.VIBE.grade.abrir(host, {
      origemInicial: "projeto",
      musicaProjeto: { id: "trilha-1", sourcePath: MUSICA_PROJETO }
    });
    await esperar(5);
    assert.ok(falado.join(" | ").indexOf("não recebi a batida de volta") >= 0,
      "o card tem que dizer o que houve: " + falado.join(" | "));
    assert.ok(botaoPorTexto(host, "Usar esta música e ler a batida"),
      "e voltar clicável, não congelado");
  });

test("wp5h/S4: abrir outra sessão no meio do gesto não faz a antiga escrever no card novo",
  async function () {
    var amb = carregarGrade();
    var solta = null;
    amb.VIBE.ponte.disponivel = function () { return true; };
    amb.VIBE.env = amb.VIBE.env || {};
    amb.VIBE.env.atalhoDesfazer = function () { return "ctrl+z"; };
    // a guarda fica pendurada: é a janela em que a ST nasce e o painel remonta
    amb.VIBE.fluxoGrade.edicaoPronta = function () {
      return new Promise(function (r) { solta = function () { r(true); }; });
    };
    var host = new Elemento("div");
    amb.VIBE.grade.abrir(host, {
      origemInicial: "projeto",
      musicaProjeto: { id: "trilha-1", sourcePath: MUSICA_PROJETO }
    });
    await esperar(5);
    // alguém reabre o assistente (era o que a retomada do wp5h fazia): sessão nova
    amb.VIBE.grade.abrir(host, { musicaProjeto: { id: "trilha-1", sourcePath: MUSICA_PROJETO } });
    var antes = amb.chamadas.analisarTrilha.length;
    solta();
    await esperar(5);
    assert.equal(amb.chamadas.analisarTrilha.length, antes,
      "a cadeia da sessão morta não pode analisar por cima da sessão viva");
    assert.ok(botaoPorTexto(host, "Usar esta música e ler a batida"),
      "e a sessão viva continua no passo 1, intacta");
  });

// ====== aceite S4 (26/08, 2ª rodada): ST REAPROVEITADA, sem popup ======
// Medido ao vivo: `alvoParaIdeia` devolveu reutilizar = «[IDEIA C]» (já
// existia, vazia, com a música em A1), a guarda ATIVOU essa ST — e a troca de
// sequência redesenhou o passo 1 NO MEIO do gesto. O redesenho chamava a
// retomada: dois toasts «Trabalhando em «[IDEIA C]»» com 288 ms de diferença e
// duas cadeias brigando pela mesma sessão. Enquanto o gesto está no ar,
// ninguém começa outro — quem redesenha só desenha.
test("wp5h/S4: ST reaproveitada — o redesenho no meio do gesto não abre um segundo",
  async function () {
    var amb = carregarGrade();
    var host = new Elemento("div");
    var chamadas = 0, solta = null;
    amb.VIBE.ponte.disponivel = function () { return true; };
    amb.VIBE.env = amb.VIBE.env || {};
    amb.VIBE.env.atalhoDesfazer = function () { return "ctrl+z"; };
    amb.VIBE.fluxoGrade.edicaoPronta = function () {
      chamadas++;
      // é aqui que a ST é ativada: a troca de sequência remonta a vista
      return new Promise(function (r) {
        solta = function () { r(true); };
        amb.VIBE.grade.remontar(host);
      });
    };
    amb.VIBE.grade.abrir(host, {
      origemInicial: "projeto",
      musicaProjeto: { id: "trilha-1", sourcePath: MUSICA_PROJETO }
    });
    await esperar(5);
    assert.equal(chamadas, 1,
      "o redesenho no meio do gesto não pode disparar um segundo «Trabalhando em…»");
    solta();
    await esperar(5);
    assert.equal(chamadas, 1, "e continua sendo um só depois que o gesto pousa");
    assert.equal(amb.chamadas.analisarTrilha.length, 1,
      "com a ST reaproveitada o assistente segue sozinho até ler a batida");
  });

// ===== aceite S4 (26/08, 3ª rodada): clique nunca mudo =====
test("wp5h/S4: com o gesto no ar, um clique novo é RECUSADO com voz — nunca em silêncio",
  async function () {
    var amb = carregarGrade();
    var falado = [];
    var solta = null;
    amb.VIBE.ui.toast = function (m) { falado.push(String(m)); };
    amb.VIBE.ponte.disponivel = function () { return true; };
    amb.VIBE.env = amb.VIBE.env || {};
    amb.VIBE.env.atalhoDesfazer = function () { return "ctrl+z"; };
    amb.VIBE.fluxoGrade.edicaoPronta = function () {
      return new Promise(function (r) { solta = function () { r(true); }; });
    };
    var host = new Elemento("div");
    amb.VIBE.grade.abrir(host, {
      origemInicial: "projeto",
      musicaProjeto: { id: "trilha-1", sourcePath: MUSICA_PROJETO }
    });
    await esperar(5);
    // o passo 1 continua desenhado enquanto a guarda não volta: clicar de novo
    // não pode ser um nada acontecendo
    var b = botaoPorTexto(host, "Usar esta música e ler a batida");
    if (b) { b.click(); await esperar(5); }
    assert.ok(falado.join(" | ").indexOf("Já estou lendo essa música") >= 0,
      "recusar é permitido; recusar calado, não: " + falado.join(" | "));
    solta();
    await esperar(5);
    assert.equal(amb.chamadas.analisarTrilha.length, 1, "e o gesto original chega ao fim");
  });

test("wp5h/S4: sessão trocada no meio do gesto não deixa a trava presa na sessão nova",
  async function () {
    // hipótese (a) do aceite: se soltar a trava dependesse de «a sessão ainda
    // ser a da vez», um remonte que troca a sessão deixaria a flag presa e o
    // clique seguinte seria recusado para sempre.
    var amb = carregarGrade();
    var solta = null;
    amb.VIBE.ponte.disponivel = function () { return true; };
    amb.VIBE.env = amb.VIBE.env || {};
    amb.VIBE.env.atalhoDesfazer = function () { return "ctrl+z"; };
    var host = new Elemento("div");
    var primeira = true;
    amb.VIBE.fluxoGrade.edicaoPronta = function () {
      if (!primeira) { return Promise.resolve(true); }
      primeira = false;
      return new Promise(function (r) {
        solta = function () { r(true); };
        // a ST é ativada e alguém reabre o assistente: sessão NOVA
        amb.VIBE.grade.abrir(host, { musicaProjeto: { id: "trilha-1", sourcePath: MUSICA_PROJETO } });
      });
    };
    amb.VIBE.grade.abrir(host, {
      origemInicial: "projeto",
      musicaProjeto: { id: "trilha-1", sourcePath: MUSICA_PROJETO }
    });
    await esperar(5);
    solta();
    await esperar(5);
    var antes = amb.chamadas.analisarTrilha.length;
    var b = botaoPorTexto(host, "Usar esta música e ler a batida");
    assert.ok(b, "a sessão nova está no passo 1, desenhada e clicável");
    b.click();
    await esperar(5);
    assert.equal(amb.chamadas.analisarTrilha.length, antes + 1,
      "o clique do editor na sessão nova chega à leitura da batida");
  });
