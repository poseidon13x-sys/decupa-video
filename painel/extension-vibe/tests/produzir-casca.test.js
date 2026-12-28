"use strict";
// Casca da aba «Produzir» (fatia F3 do plano-mestre) — SPEC-PRODUZIR §1, §2.0,
// §3.1 e R13. Aqui só existe a FUNDAÇÃO: o topo na ordem da decisão 18, a linha
// das 8 etapas com os 6 estados como estrutura e a prévia viva hospedada. O
// conteúdo real de cada etapa chega nas fatias F4.x.
//
// Duas coisas que este arquivo trava com força:
//   - SEM a flag de dev a aba é AUSENTE, não «desabilitada»: zero superfície;
//   - o interruptor de modos é o ÚNICO lugar que troca de modo (R13/decisão 27).
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");

// ---------------------------------------------------------------- DOM fake
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.type = ""; this.id = "";
  this.parentNode = null;
  this.isConnected = true;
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
Elemento.prototype.click = function () { if (this.listeners.click) { this.listeners.click(); } };
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});

function criarDocumento() {
  var head = new Elemento("head");
  return {
    head: head, body: new Elemento("body"),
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
// as listas vêm do vm (outro realm): comparar por texto evita o falso negativo
// de deepEqual entre Arrays de realms diferentes
function lista(arr, campo) {
  return Array.prototype.slice.call(arr).map(function (item) {
    return String(campo ? item[campo] : item);
  }).join(" | ");
}

// ---------------------------------------------------------------- ambiente
var CTX_ALVO = { sequenceID: "seq-1", nome: "CLIENTE PILULA 03", fps: 30, w: 1920, h: 1080 };
var CTX_OUTRA = { sequenceID: "seq-2", nome: "CASAMENTO V2", fps: 30, w: 1920, h: 1080 };
var ALVO_SALVO = { sequenceId: "seq-1", sequenceName: "CLIENTE PILULA 03", provenance: "user" };

function ambiente(opts) {
  opts = opts || {};
  var doc = criarDocumento();
  var modulos = ["produzir.js", "produzir-ui.js"];
  if (opts.comPrevia) { modulos = ["previa.js"].concat(modulos); }
  var amb = raiz.carregarVibe(modulos, { document: doc });
  amb.doc = doc;
  amb.chamadas = { resolverAcao: [], fotografar: [], irAba: [], patch: [], toasts: [],
    lerMemoria: 0, lerProjeto: 0 };
  amb.VIBE.ponte = {
    lerMemoria: function () {
      amb.chamadas.lerMemoria++;
      if (opts.memoriaQuebrada) { throw new Error("disco ruim"); }
      return opts.memoria || {};
    },
    salvarMemoria: function () {}
  };
  amb.VIBE.ui = { toast: function (m) { amb.chamadas.toasts.push(String(m)); } };
  // UMA memória só: o project-store normaliza a MESMA leitura de disco que o
  // painel faz pra flag de dev — um dublê que devolvesse alvo por uma porta e
  // memória por outra esconderia justamente a leitura que se quer contar.
  amb.VIBE.projectStore = {
    alvoMontagemAtual: function () {
      var p = amb.VIBE.projectStore.lerProjeto();
      return (p.hostBindings && p.hostBindings.editingTarget) || null;
    },
    // as EDIÇÕES que o painel criou moram no MESMO lugar de sempre: um
    // binding «realized» por plano (vincularEditPlanAoHost)
    lerProjeto: function () {
      amb.chamadas.lerProjeto++;
      var mem = amb.VIBE.ponte.lerMemoria() || {};
      var projeto = { hostBindings: { sequences: opts.bindings || {},
        editingTarget: opts.alvo === undefined ? null : opts.alvo } };
      for (var k in mem) {
        if (Object.prototype.hasOwnProperty.call(mem, k)) { projeto[k] = mem[k]; }
      }
      return projeto;
    }
  };
  amb.VIBE.sequenceContext = {
    fotografar: function (acao) {
      amb.chamadas.fotografar.push(acao);
      if (opts.semSequencia) { return Promise.reject(new Error("Não consegui consultar a sequência ativa.")); }
      return Promise.resolve(opts.contexto === undefined ? CTX_ALVO : opts.contexto);
    },
    resolverAcao: function (acao, o) {
      amb.chamadas.resolverAcao.push({ acao: acao, opts: o });
      return Promise.resolve(CTX_ALVO);
    }
  };
  amb.VIBE.estado = { patch: function (p) { amb.chamadas.patch.push(p); } };
  return amb;
}

function pintar(opts) {
  var amb = ambiente(opts);
  if (opts && opts.modoInicial) {
    // WP5a: o Manual saiu de MODOS — quem pede `modoInicial: "manual"` está
    // pedindo a LINHA das etapas, que continua no código. Reativar o modo é
    // ambiente de teste (ver _carregar-vibe.js::manualDeTeste); o produto
    // nasce com um modo só e sem interruptor.
    if (opts.modoInicial !== "fila") { raiz.manualDeTeste(amb.VIBE); }
    amb.VIBE.produzir.trocarModo(opts.modoInicial);
  }
  var host = new Elemento("div");
  var desmontar = amb.VIBE.produzirUi.render(host, {
    irAba: function (a) { amb.chamadas.irAba.push(a); }
  });
  amb.host = host;
  amb.desmontar = desmontar;
  return amb;
}

// donos de etapa FALSOS registrados ANTES do render (é no render que a casca
// acorda os donos): é assim que se prova o contrato do plugue sem carregar as
// fatias F4.x de verdade.
function pintarComDonos(donos) {
  var amb = ambiente({ memoria: { devProduzir: true } });
  amb.VIBE.produzirEtapas = donos;
  // WP5a: o Manual saiu de MODOS — este harness monta a LINHA das etapas, e
  // reativá-lo aqui é ambiente de teste (ver _carregar-vibe.js::manualDeTeste).
  raiz.manualDeTeste(amb.VIBE);
  amb.VIBE.produzir.trocarModo("manual");
  var host = new Elemento("div");
  amb.desmontar = amb.VIBE.produzirUi.render(host, {});
  amb.host = host;
  return amb;
}
function cabs(amb) { return porClasse(amb.host, "pz-etapa-cab"); }

// ------------------------------------------------- o barramento DE VERDADE
// Decisão 29: o vínculo da linha segue sozinho a sequência que o editor abre
// no Premiere — igual ao bloco verde do topo do painel. Quem avisa é o
// sequence-context.js, então aqui ele é carregado DE VERDADE (na mesma ordem
// do index4.html: barramento antes de quem o escuta) e ninguém o substitui por
// dublê. O «clique no Premiere» é a fotografia real chegando pela ponte.
function ambienteBarramento(opts) {
  opts = opts || {};
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(["sequence-context.js", "produzir.js", "produzir-ui.js"],
    { document: doc });
  amb.doc = doc;
  amb.aberta = opts.aberta === undefined ? CTX_ALVO : opts.aberta;
  amb.salvo = opts.alvo === undefined ? null : opts.alvo;
  amb.chamadas = { salvarAlvo: [], patch: [], toasts: [], evalJsx: [], ativarSeq: [],
    lerMemoria: 0, lerProjeto: 0 };
  amb.VIBE.ponte = {
    lerMemoria: function () { amb.chamadas.lerMemoria++; return opts.memoria || {}; },
    salvarMemoria: function () { return {}; },
    projetoAtual: function () { return { id: opts.projeto || "proj-1" }; },
    // «voltar para aquela» é o Premiere abrindo a sequência de volta — o
    // mesmo gesto que o editor faria com dois cliques na janela dele
    ativarSeq: function (seq) {
      amb.chamadas.ativarSeq.push(String(seq && seq.id));
      // o Premiere também sabe dizer NÃO: sequência apagada, id órfão, ou host
      // que aceita e não troca. Sem dublê pra isso, a recusa nunca era testada
      // — e era justamente onde o botão morria calado.
      if (opts.ativarFalha) { return Promise.reject(new Error(opts.ativarFalha)); }
      amb.aberta = String(seq && seq.id) === CTX_ALVO.sequenceID ? CTX_ALVO : CTX_OUTRA;
      return Promise.resolve(true);
    },
    evalJsx: function (nome) { amb.chamadas.evalJsx.push(String(nome)); return Promise.resolve("{}"); },
    jsonDe: function () {
      var c = amb.aberta || {};
      return { seq: { sequenceID: c.sequenceID, nome: c.nome, w: c.w, h: c.h,
        fps: c.fps, playhead_s: 0 } };
    }
  };
  amb.VIBE.ui = { toast: function (m) { amb.chamadas.toasts.push(String(m)); } };
  amb.VIBE.estado = { patch: function (p) { amb.chamadas.patch.push(p); } };
  amb.bindings = opts.bindings || {};
  // uma memória só: vínculo, bindings e flag de dev saem da MESMA leitura,
  // como no project-store de verdade
  amb.VIBE.projectStore = {
    alvoMontagemAtual: function () { return amb.salvo; },
    lerProjeto: function () {
      amb.chamadas.lerProjeto++;
      var mem = amb.VIBE.ponte.lerMemoria() || {};
      var projeto = { hostBindings: { sequences: amb.bindings, editingTarget: amb.salvo } };
      for (var k in mem) {
        if (Object.prototype.hasOwnProperty.call(mem, k)) { projeto[k] = mem[k]; }
      }
      return projeto;
    },
    salvarAlvoMontagem: function (a) {
      amb.chamadas.salvarAlvo.push({ sequenceId: String(a.sequenceId),
        sequenceName: String(a.sequenceName || ""), provenance: String(a.provenance || "user") });
      amb.salvo = amb.chamadas.salvarAlvo[amb.chamadas.salvarAlvo.length - 1];
      return amb.salvo;
    }
  };
  return amb;
}
// o editor clica noutra timeline DENTRO do Premiere: nenhum gesto no painel
function clicarNoPremiere(amb, ctx) {
  amb.aberta = ctx;
  return amb.VIBE.sequenceContext.fotografar("o editor abriu outra sequência");
}

// ================================================================ a aba nasce ligada
test("a aba nasce LIGADA — memória limpa mostra a aba (ordem do dono, 20/08)", function () {
  var amb = ambiente({});
  assert.equal(amb.VIBE.produzir.ligado(), true, "memória limpa = aba presente");

  var host = new Elemento("div");
  amb.VIBE.produzirUi.render(host, {});
  assert.ok(host.children.length > 0, "com o padrão ligado a aba é desenhada");
});

test("o interruptor de emergência: só `false` explícito desliga a aba", function () {
  assert.equal(ambiente({ memoria: { devProduzir: false } }).VIBE.produzir.ligado(), false,
    "devProduzir: false esconde a aba");
  assert.equal(ambiente({ memoria: { devProduzir: true } }).VIBE.produzir.ligado(), true);
  assert.equal(ambiente({ memoria: { devProduzir: "sim" } }).VIBE.produzir.ligado(), true,
    "valor torto não desliga — só o false de verdade");
  assert.equal(ambiente({ memoria: {} }).VIBE.produzir.ligado(), true);
  assert.equal(ambiente({ memoriaQuebrada: true }).VIBE.produzir.ligado(), true,
    "memória ilegível segue o padrão: ligada");
});

test("com devProduzir false nada é desenhado (ausente, não desabilitado)", function () {
  var amb = ambiente({ memoria: { devProduzir: false } });
  var host = new Elemento("div");
  amb.VIBE.produzirUi.render(host, {});
  assert.equal(host.children.length, 0, "desligada de propósito = zero superfície");
  assert.equal(limpo(host), "", "nem um aviso, nem um botão inerte");
});

// ================================================================ topo (decisão 18)
test("o topo sai na ordem da decisão 18: chip da sequência → switch → prévia", function () {
  var amb = pintar({ memoria: { devProduzir: true } });
  var topo = porClasse(amb.host, "pz-topo")[0];
  assert.ok(topo, "o topo é um bloco só (fica fixo por cima da linha)");
  var ordem = (topo.children || []).map(function (e) { return String(e.className).split(" ")[0]; });
  assert.deepEqual(ordem.slice(0, 3), ["pz-chip", "pz-switch", "pz-previa"]);
});

// ========================================= decisão 31 — o chip segue com os OLHOS
// «O chip ACOMPANHA com os olhos (contexto) sempre; a CANETA
// (hostBindings.editingTarget) só se move por intenção inequívoca.»
// São 4 casos — e três deles NÃO são alarme: são recados calmos, sem ⚠ e sem
// pergunta. Por isso NENHUM deles pode sair com estado «divergencia»: a etapa
// 8 trata qualquer estado != "normal" como pendência VERMELHA e joga fora o
// apoio (produzir-ideia.js::itensPreVoo). Quem separa os casos é o campo
// `divergencia` — lido só por quem precisa (o chip e o gate da FILA).
test("chip caso 1: aberta == vínculo — o estado normal, sem saída nenhuma", function () {
  var P = ambiente({ memoria: { devProduzir: true } }).VIBE.produzir;

  var normal = P.chip(CTX_ALVO, ALVO_SALVO);
  assert.equal(normal.estado, "normal");
  assert.equal(normal.divergencia, "", "sem divergência nenhuma");
  assert.equal(normal.titulo, '🎬 "CLIENTE PILULA 03" · aberta agora, vinculada');
  // decisão 31: o apoio promete só o que o painel cumpre — MOSTRAR a
  // sequência aberta. O vínculo não anda sozinho atrás dela.
  assert.equal(normal.apoio,
    'mostro a sequência que você abrir no Premiere · suas ideias nascem em cópias ("EDIÇÃO B", "C"…)');
  assert.equal(lista(normal.saidas, "rotulo"), "",
    "no estado normal não sobra saída nenhuma: abrir a outra timeline É a troca");

  var vazio = P.chip(null, ALVO_SALVO);
  assert.equal(vazio.estado, "vazio");
  assert.equal(vazio.titulo, "Nenhuma sequência aberta no Premiere.");
  assert.equal(vazio.apoio, "abra a timeline que tem seu material e clique aqui");
  assert.equal(lista(vazio.saidas, "rotulo"), "Ler a sequência aberta");
});

test("chip caso 2: a aberta é a EDIÇÃO que o painel criou — calmo, sem ⚠, com a volta em 1 clique",
  function () {
    var P = ambiente({ memoria: { devProduzir: true } }).VIBE.produzir;
    var c = P.chip(CTX_OUTRA, ALVO_SALVO, false, true);
    assert.equal(c.estado, "normal",
      "F5: a etapa 8 não pode ler o recado da cópia como pendência vermelha");
    assert.equal(c.divergencia, "copia");
    assert.equal(c.titulo, '🎬 "CASAMENTO V2" · aberta agora');
    assert.equal(c.titulo.indexOf("⚠"), -1, "nada de alarme onde não há problema");
    assert.ok(c.apoio.indexOf("sua ideia nasceu aqui") >= 0, c.apoio);
    assert.ok(c.apoio.indexOf('"CLIENTE PILULA 03"') >= 0,
      "e diz onde o projeto continua trabalhando: " + c.apoio);
    // o beco: sem saída nenhuma aqui, o editor que fosse armar outra fila
    // levava o CTA desabilitado dizendo «resolva no quadro de cima» — e o
    // quadro de cima não tinha nada pra resolver. Uma ação, e ela é a volta.
    assert.equal(lista(c.saidas, "rotulo"), 'voltar para a "CLIENTE PILULA 03"',
      "1 clique pra sair do estado — e a volta não move o vínculo, só o olho");
    assert.equal(lista(c.saidas, "escolha"), "aquela");
  });

// Item 1 da re-revisão: o beco pós-rodada é o fluxo MAIS COMUM. O botão do
// caso 2 tem que POUSAR de verdade na sequência de origem — o painel já sabe
// abrir uma sequência no Premiere (ponte.ativarSeq, usada por
// sequence-context::voltarParaAquela). Sem barramento real este teste não
// valeria nada: foi exatamente um dublê que deixou o F2 passar antes.
test("caso 2: o botão «voltar para a X» leva DE VERDADE pra sequência de origem",
  async function () {
    var amb = ambienteBarramento({ alvo: ALVO_SALVO,
      bindings: { plano1: { targetSequenceId: "seq-2", targetSequenceName: "CASAMENTO V2",
        state: "realized" } } });
    var P = amb.VIBE.produzir;
    await clicarNoPremiere(amb, CTX_OUTRA);     // a EDIÇÃO nasceu e ficou na frente
    var st = P.dados();
    var c = P.chip(st.contexto, st.alvo);
    assert.equal(c.divergencia, "copia");
    assert.equal(c.saidas.length, 1);

    await P.escolherSequencia(c.saidas[0].escolha, "voltar para a sequência do projeto");
    assert.deepEqual(amb.chamadas.ativarSeq, ["seq-1"],
      "o Premiere é quem abre a sequência de volta — pela porta que já existe");
    st = P.dados();
    assert.equal(st.contexto.sequenceID, "seq-1", "e o chip pousa na origem");
    assert.equal(st.alvo.sequenceId, "seq-1");
    assert.equal(amb.chamadas.salvarAlvo.length, 0,
      "voltar não move a caneta: o vínculo já estava aqui");
    assert.equal(P.chip(st.contexto, st.alvo).divergencia, "",
      "sem divergência sobrando, a fila volta a poder disparar");
  });

// O caminho da recusa é o que transforma o conserto do beco em beco de novo:
// se o Premiere diz não e ninguém conta, o editor clica, nada muda, e o chip
// segue travando a fila apontando aquele mesmo botão. O token de geração
// protege a FOTOGRAFIA (leitura velha não volta atrás), nunca o recado — e
// este caminho SEMPRE bumpa a geração antes de a falha chegar.
test("caso 2: quando o Premiere recusa abrir a origem, o editor FICA SABENDO",
  async function () {
    var amb = ambienteBarramento({ alvo: ALVO_SALVO,
      ativarFalha: "ERRO nao achei a sequencia id seq-1",
      bindings: { plano1: { targetSequenceId: "seq-2", targetSequenceName: "CASAMENTO V2",
        state: "realized" } } });
    var P = amb.VIBE.produzir;
    await clicarNoPremiere(amb, CTX_OUTRA);
    var st = P.dados();
    var c = P.chip(st.contexto, st.alvo);
    assert.equal(c.divergencia, "copia");

    await P.escolherSequencia(c.saidas[0].escolha, "voltar para a sequência do projeto");
    st = P.dados();
    assert.notEqual(st.erro, "", "a recusa do Premiere não pode ser engolida");
    assert.equal(st.erro.indexOf("ERRO"), -1,
      "e chega em português de gente, não em recado de máquina");
    assert.ok(st.erro.indexOf("apagada") >= 0 || st.erro.indexOf("renomeada") >= 0,
      "dizendo o motivo provável, que é o que o editor precisa pra agir");
    assert.equal(amb.chamadas.salvarAlvo.length, 0,
      "e uma falha jamais move a caneta");
  });

test("chip caso 3: o editor abriu outra timeline — calmo, com UMA ação explícita",
  function () {
    var P = ambiente({ memoria: { devProduzir: true } }).VIBE.produzir;
    var c = P.chip(CTX_OUTRA, ALVO_SALVO, false, false);
    assert.equal(c.estado, "normal");
    assert.equal(c.divergencia, "gesto");
    assert.equal(c.titulo, '🎬 "CASAMENTO V2" · aberta agora');
    assert.equal(c.titulo.indexOf("⚠"), -1);
    assert.ok(c.apoio.indexOf('continua trabalhando na "CLIENTE PILULA 03"') >= 0, c.apoio);
    assert.equal(lista(c.saidas, "rotulo"), 'passar a trabalhar na "CASAMENTO V2"',
      "UMA ação só — e o botão «continuar na X», que fazia o oposto do rótulo, morreu");
    assert.equal(lista(c.saidas, "escolha"), "esta");
    // Item 5 da re-revisão: o hook é PRÉ-RESPONDIDO (produzir.js:427) — não
    // existe modal de confirmação depois do clique. Então a consequência real
    // (a grade mora na outra; a etapa 4 volta pro branco) tem que estar ANTES,
    // na frase que o editor lê enquanto decide.
    assert.ok(c.apoio.indexOf("Música e batida") >= 0,
      "a frase precisa nomear a etapa que vai perder o verde: «" + c.apoio + "»");
    assert.ok(/branco|zero|do come/.test(c.apoio),
      "e dizer o que acontece com ela, em português leigo: «" + c.apoio + "»");
  });

test("chip caso 4: trabalho em voo — ecoa a aberta e NÃO promete seguir depois",
  function () {
    var P = ambiente({ memoria: { devProduzir: true } }).VIBE.produzir;
    var c = P.chip(CTX_OUTRA, ALVO_SALVO, true, false);
    assert.equal(c.estado, "normal");
    assert.equal(c.divergencia, "voo");
    assert.equal(c.titulo, '🎬 "CASAMENTO V2" · aberta agora');
    assert.ok(c.apoio.indexOf('a rodada em andamento continua na "CLIENTE PILULA 03"') >= 0, c.apoio);
    assert.equal(c.apoio.indexOf("quando terminar"), -1,
      "o painel NÃO segue sozinho: prometer isso seria mentira («" + c.apoio + "»)");
    assert.equal(lista(c.saidas, "rotulo"), "", "em voo não se oferece troca nenhuma");
  });

test("em voo manda sobre a cópia: a rodada congelada é o recado, não o nascimento",
  function () {
    var P = ambiente({ memoria: { devProduzir: true } }).VIBE.produzir;
    assert.equal(P.chip(CTX_OUTRA, ALVO_SALVO, true, true).divergencia, "voo");
  });

test("sem vínculo salvo o chip não mente a palavra «vinculada»", function () {
  var P = ambiente({ memoria: { devProduzir: true } }).VIBE.produzir;
  var semVinculo = P.chip(CTX_ALVO, null);
  assert.equal(semVinculo.estado, "normal");
  assert.equal(semVinculo.divergencia, "");
  assert.equal(semVinculo.titulo, '🎬 "CLIENTE PILULA 03" · aberta agora');
});

test("a escolha explícita é resolvida ANTES, pelo hook — nada de modal-emboscada",
  async function () {
    var amb = pintar({ memoria: { devProduzir: true }, contexto: CTX_OUTRA, alvo: ALVO_SALVO });
    await tick();
    var chip = porClasse(amb.host, "pz-chip")[0];
    assert.ok(limpo(chip).indexOf('continua trabalhando na "CLIENTE PILULA 03"') >= 0, limpo(chip));
    assert.equal(limpo(chip).indexOf('continuar na "CLIENTE PILULA 03"'), -1,
      "o botão que fazia o oposto do rótulo não existe mais");

    botaoPorTexto(chip, 'passar a trabalhar na "CASAMENTO V2"').click();
    assert.equal(amb.chamadas.resolverAcao.length, 1, "a porta é o resolverAcao que já existe");
    var pedido = amb.chamadas.resolverAcao[0];
    assert.equal(typeof pedido.opts.confirmarDivergencia, "function",
      "o hook injetável do sequence-context.js é o caminho (nenhum arquivo dele muda)");
    return Promise.resolve(pedido.opts.confirmarDivergencia("mensagem que não vira modal"))
      .then(function (escolha) {
        assert.equal(escolha, "esta", "a escolha do editor já estava feita quando o motor perguntou");
      });
  });

// F5 do review: a etapa 8 (produzir-ideia.js) trata QUALQUER chip com estado
// != "normal" como falta vermelha e mostra só o titulo, jogando o apoio fora.
// Os três recados calmos da decisão 31 não podem virar bloqueio.
test("F5 + item 4: o pré-voo da etapa 8 não bloqueia nos recados calmos — mas também não mente ✓",
  function () {
    var doc = criarDocumento();
    var amb = raiz.carregarVibe(["produzir.js", "produzir-ideia.js"], { document: doc });
    var P = amb.VIBE.produzir;
    function linhaDaSeq(chip) {
      var itens = amb.VIBE.produzirIdeia.itensPreVoo({ pasta: "C:/ev", chip: chip });
      return Array.prototype.filter.call(itens, function (i) {
        return i.id === "sequencia";
      })[0];
    }
    // caso 1: nada a dizer — ✓ limpo
    var ok = linhaDaSeq(P.chip(CTX_ALVO, ALVO_SALVO, false, false));
    assert.equal(ok.tipo, "ok");
    assert.equal(ok.texto, '🎬 "CLIENTE PILULA 03" · aberta agora, vinculada');

    // casos 2/3/4: NÃO bloqueiam (F5) — mas um ✓ verde com o nome da OUTRA
    // timeline faria o editor clicar «Gerar ideia» e levar o modal «Qual
    // sequência devo usar?» no meio do trabalho, que é o modal-emboscada que
    // o cabeçalho do produzir.js diz querer evitar.
    [
      P.chip(CTX_OUTRA, ALVO_SALVO, false, true),    // caso 2 — a cópia do painel
      P.chip(CTX_OUTRA, ALVO_SALVO, false, false),   // caso 3 — gesto do editor
      P.chip(CTX_OUTRA, ALVO_SALVO, true, false)     // caso 4 — trabalho em voo
    ].forEach(function (c) {
      var seq = linhaDaSeq(c);
      assert.ok(seq, "o pré-voo tem sempre a linha da sequência");
      assert.notEqual(seq.tipo, "falta",
        "recado calmo não pode virar pendência vermelha: «" + c.apoio + "»");
      assert.notEqual(seq.tipo, "toggle", "e não pode travar o botão de gerar");
      assert.equal(seq.tipo, "aviso",
        "com duas timelines em jogo o pré-voo avisa, sem bloquear: «" + c.apoio + "»");
      assert.ok(String(seq.texto).indexOf(c.titulo) >= 0, seq.texto);
      assert.ok(String(seq.texto).indexOf("CLIENTE PILULA 03") >= 0,
        "e a outra sequência tem que estar escrita ali: " + seq.texto);
      assert.equal(seq.conserto, undefined, "aviso não inventa botão de conserto");
    });

    // e o estado VAZIO continua sendo falta de verdade (a régua não afrouxou)
    var linhaVazia = linhaDaSeq(P.chip(null, null));
    assert.equal(linhaVazia.tipo, "falta", "sem sequência aberta continua bloqueando");
  });

test("sem sequência aberta o chip oferece a saída e ela relê de verdade", async function () {
  var amb = pintar({ memoria: { devProduzir: true }, semSequencia: true });
  await tick();
  var chip = porClasse(amb.host, "pz-chip")[0];
  assert.ok(limpo(chip).indexOf("Nenhuma sequência aberta no Premiere.") >= 0);
  assert.ok(limpo(chip).indexOf("Não consegui consultar a sequência ativa.") >= 0,
    "«não consegui ler» não vira silêncio: o motivo real do Premiere fica na tela");
  var antes = amb.chamadas.fotografar.length;
  botaoPorTexto(chip, "Ler a sequência aberta").click();
  assert.equal(amb.chamadas.fotografar.length, antes + 1, "o botão relê a sequência ativa");
});

test("leitura atrasada não apaga a sequência que já chegou (corrida do fotografar)",
  async function () {
    // o sequence-context tem contador próprio e REJEITA a leitura superada
    // («A leitura da sequência ficou desatualizada»). Essa rejeição chega DEPOIS
    // da leitura boa — se ela escrevesse no estado, o chip passaria a mentir
    // «Nenhuma sequência aberta no Premiere.» com a timeline aberta na cara.
    var amb = ambiente({ memoria: { devProduzir: true }, alvo: ALVO_SALVO });
    var pendentes = [];
    amb.VIBE.sequenceContext.fotografar = function (acao) {
      return new Promise(function (res, rej) { pendentes.push({ acao: acao, res: res, rej: rej }); });
    };
    var P = amb.VIBE.produzir;

    P.lerSequencia("primeira");
    P.lerSequencia("segunda");
    assert.equal(pendentes.length, 2);

    pendentes[1].res(CTX_ALVO);
    await tick();
    assert.equal(P.dados().contexto.sequenceID, "seq-1");
    assert.equal(P.dados().lendo, false);

    pendentes[0].rej(new Error("A leitura da sequência ficou desatualizada. Tente de novo."));
    await tick();
    assert.ok(P.dados().contexto, "a resposta atrasada não pode apagar o contexto novo");
    assert.equal(P.dados().contexto.sequenceID, "seq-1");
    assert.equal(P.dados().erro, "", "nem plantar um erro que já não vale");
    assert.equal(P.chip(P.dados().contexto, P.dados().alvo).estado, "normal");
  });

test("resposta atrasada também não sobrescreve a sequência que o editor escolheu",
  async function () {
    var amb = ambiente({ memoria: { devProduzir: true }, alvo: ALVO_SALVO });
    var pendentes = [];
    amb.VIBE.sequenceContext.fotografar = function () {
      return new Promise(function (res, rej) { pendentes.push({ res: res, rej: rej }); });
    };
    var P = amb.VIBE.produzir;

    P.lerSequencia("leitura que vai demorar");
    await P.escolherSequencia("esta", "trocar a sequência da montagem");
    assert.equal(P.dados().contexto.sequenceID, "seq-1");

    pendentes[0].res(CTX_OUTRA);
    await tick();
    assert.equal(P.dados().contexto.sequenceID, "seq-1",
      "a escolha explícita do editor manda sobre a leitura velha");
  });

// ============================================ decisão 29 — o chip é DINÂMICO
// «quero que o watcher de sequencia e projeto seja dinamico como o selecionado
// em verde, ele detecta automaticamente ao eu clicar, prefiro assim» (dono,
// 2026-08-20). O bloco verde do topo do painel não faz polling: ele escuta o
// sequence-context. A linha da Produzir passa a escutar o MESMO barramento.
test("A1: o chip segue sozinho a sequência que o editor abre no Premiere — sem gesto no painel",
  async function () {
    var amb = ambienteBarramento({ alvo: null });
    var P = amb.VIBE.produzir;
    assert.equal(P.dados().contexto, null, "a linha começa sem fotografia nenhuma");

    await clicarNoPremiere(amb, CTX_OUTRA);
    assert.ok(P.dados().contexto, "o barramento avisou e a linha seguiu");
    assert.equal(P.dados().contexto.sequenceID, "seq-2");
    assert.equal(P.dados().contexto.nome, "CASAMENTO V2");
    assert.equal(P.dados().lendo, false);
    assert.equal(P.dados().erro, "");

    await clicarNoPremiere(amb, CTX_ALVO);
    assert.equal(P.dados().contexto.sequenceID, "seq-1", "e continua seguindo a cada clique");
  });

test("A2: decisão 31 — o barramento NUNCA regrava o vínculo; a caneta só anda por gesto",
  async function () {
    var amb = ambienteBarramento({ alvo: ALVO_SALVO });
    var P = amb.VIBE.produzir;

    await clicarNoPremiere(amb, CTX_OUTRA);
    assert.equal(amb.chamadas.salvarAlvo.length, 0,
      "escrever o alvo de dentro do evento matava a pergunta de divergência do painel inteiro");
    var st = P.dados();
    assert.equal(st.contexto.sequenceID, "seq-2", "o olho acompanha");
    assert.equal(st.alvo.sequenceId, "seq-1", "a caneta fica onde estava");
    var c = P.chip(st.contexto, st.alvo);
    assert.equal(c.estado, "normal", "e o recado é calmo, não um alarme");
    assert.equal(c.divergencia, "gesto");

    await clicarNoPremiere(amb, CTX_ALVO);
    assert.equal(amb.chamadas.salvarAlvo.length, 0, "nem na volta");
    assert.equal(P.chip(P.dados().contexto, P.dados().alvo).divergencia, "");
  });

test("A2b: sem vínculo salvo nada é gravado — o vínculo continua nascendo na 1ª ação de verdade",
  async function () {
    var amb = ambienteBarramento({ alvo: null });
    await clicarNoPremiere(amb, CTX_OUTRA);
    assert.equal(amb.chamadas.salvarAlvo.length, 0);
    assert.equal(amb.VIBE.produzir.dados().contexto.sequenceID, "seq-2",
      "o chip mostra a sequência aberta do mesmo jeito");
  });

// O sinal do caso 2 já existe e é de OUTRO dono: toda EDIÇÃO criada pelo
// painel ganha um binding «realized» no project-store (vincularEditPlanAoHost,
// gravado no fim de rodarDiretor e na aterrissagem da FILA). Nenhum campo novo.
test("caso 2 se descobre sozinho: o binding «realized» do project-store diz quem nasceu aqui",
  async function () {
    var amb = ambienteBarramento({ alvo: ALVO_SALVO,
      bindings: { editPlan1: { targetSequenceId: "seq-2", targetSequenceName: "CASAMENTO V2",
        state: "realized" } } });
    var P = amb.VIBE.produzir;
    await clicarNoPremiere(amb, CTX_OUTRA);
    var st = P.dados();
    assert.equal(P.chip(st.contexto, st.alvo).divergencia, "copia",
      "a sequência com binding do painel é a EDIÇÃO que a geração criou");

    amb.bindings = {};                       // uma timeline que o editor fez na mão
    await clicarNoPremiere(amb, CTX_OUTRA);
    st = P.dados();
    assert.equal(P.chip(st.contexto, st.alvo).divergencia, "gesto");
  });

// Item 8 da re-revisão: o binding só conta como «nasceu aqui» enquanto ele
// está REALIZADO. Um binding em outro estado é plano sem cópia na mão.
test("caso 2 exige o binding «realized» — qualquer outro estado cai no caso 3",
  function () {
    var P = ambiente({ memoria: { devProduzir: true } }).VIBE.produzir;
    var amb = ambienteBarramento({ alvo: ALVO_SALVO,
      bindings: { p1: { targetSequenceId: "seq-2", state: "planned" } } });
    return clicarNoPremiere(amb, CTX_OUTRA).then(function () {
      var st = amb.VIBE.produzir.dados();
      assert.equal(amb.VIBE.produzir.chip(st.contexto, st.alvo).divergencia, "gesto",
        "binding não-realizado não prova cópia na tela");
      assert.equal(P.chip(CTX_OUTRA, ALVO_SALVO, false, false).divergencia, "gesto");
    });
  });

// Item 2 da re-revisão: o evento «contexto» dispara a cada fotografar() de
// QUALQUER aba do painel, e a assinatura daqui é de MÓDULO — nasce no boot e
// nunca desassina. Três leituras síncronas de disco + dois normalizar() por
// aviso é imposto cobrado das outras abas.
test("um aviso do barramento = UMA leitura de memória (nada de imposto por evento)",
  async function () {
    var amb = ambienteBarramento({ alvo: ALVO_SALVO, memoria: { devProduzir: true } });
    var P = amb.VIBE.produzir;
    await clicarNoPremiere(amb, CTX_ALVO);          // aquece
    // a contagem é feita na PORTA do módulo (a mesma que a assinatura de
    // barramento alimenta): o fotografar do sequence-context tem leitura
    // própria, anterior a nós, e misturá-la aqui mediria o custo do vizinho
    amb.chamadas.lerMemoria = 0;
    amb.chamadas.lerProjeto = 0;
    P.noticiaDeSequencia({ tipo: "contexto", contexto: CTX_OUTRA });
    assert.equal(P.dados().contexto.sequenceID, "seq-2", "o aviso foi processado de verdade");
    assert.equal(amb.chamadas.lerProjeto, 1,
      "o project-store normaliza a memória inteira: uma vez por aviso, não duas");
    assert.equal(amb.chamadas.lerMemoria, 1,
      "e o disco é aberto UMA vez — flag de dev, vínculo e bindings saem da mesma leitura");

    // e um evento que não é nosso não paga nada
    amb.chamadas.lerMemoria = 0;
    P.noticiaDeSequencia({ tipo: "seja-la-o-que-for" });
    assert.equal(amb.chamadas.lerMemoria, 0, "evento de outro assunto não toca disco");

    // com a aba ausente o custo é o MESMO de antes (ligado() já lia a memória
    // a cada aviso): nunca mais que uma leitura, e zero mudança de estado
    var off = ambienteBarramento({ alvo: ALVO_SALVO, memoria: { devProduzir: false } });
    off.chamadas.lerMemoria = 0;
    off.VIBE.produzir.noticiaDeSequencia({ tipo: "contexto", contexto: CTX_OUTRA });
    assert.ok(off.chamadas.lerMemoria <= 1, "aba desligada não paga mais que antes");
    assert.equal(off.VIBE.produzir.dados().contexto, null);
  });

// F1 do review (ALTA): gravar editingTarget de dentro do evento «contexto»
// fazia resolverVinculo achar sempre que estava tudo igual — e a pergunta de
// divergência do PAINEL INTEIRO (fluxo.js::garantirEdicaoAtiva e os 8 sítios
// de mutação do Montar, dock.js, portas.js, som.js) parava de existir.
test("F1: com a aba Produzir carregada, a pergunta de divergência do painel CONTINUA viva",
  async function () {
    var amb = ambienteBarramento({ alvo: ALVO_SALVO });
    await clicarNoPremiere(amb, CTX_OUTRA);      // o editor abriu a outra timeline

    var perguntas = [];
    var ctx = await amb.VIBE.sequenceContext.resolverAcao("montar nesta sequência", {
      confirmarDivergencia: function (msg) { perguntas.push(String(msg)); return "aquela"; }
    });
    assert.equal(perguntas.length, 1,
      "o hook do sequence-context tem que ser chamado — sem ele o painel monta calado");
    assert.ok(perguntas[0].indexOf("CLIENTE PILULA 03") >= 0, perguntas[0]);
    assert.equal(String(ctx && ctx.sequenceID), "seq-1",
      "«voltar para aquela» leva de verdade pra sequência do projeto");
  });

test("A3: com a fila viva o chip ecoa e conta a verdade, sem troca e sem promessa falsa",
  async function () {
    var amb = ambienteBarramento({ alvo: ALVO_SALVO });
    var P = amb.VIBE.produzir;
    P.marcarFila({ viva: true, fase: "rodando" });

    await clicarNoPremiere(amb, CTX_OUTRA);
    assert.equal(amb.chamadas.salvarAlvo.length, 0, "a rodada em voo não muda de alvo");
    var st = P.dados();
    assert.equal(st.contexto.sequenceID, "seq-2", "o chip ecoa a sequência aberta");
    assert.equal(st.alvo.sequenceId, "seq-1", "o vínculo congelado continua onde estava");

    var c = P.chip(st.contexto, st.alvo);
    assert.equal(c.divergencia, "voo");
    assert.equal(c.saidas.length, 0, "em voo o chip não oferece troca nenhuma");
    assert.ok(c.apoio.indexOf('a rodada em andamento continua na "CLIENTE PILULA 03"') >= 0,
      "a nota diz onde o trabalho está: «" + c.apoio + "»");

    var host = new Elemento("div");
    amb.VIBE.produzirUi.render(host, {});
    await tick();
    var chipEl = porClasse(host, "pz-chip")[0];
    var lido = limpo(chipEl);
    assert.ok(lido.indexOf('a rodada em andamento continua na "CLIENTE PILULA 03"') >= 0,
      "a nota leiga está na tela: «" + lido + "»");
    assert.equal(lido.indexOf("quando terminar"), -1,
      "nada de prometer o que o painel não faz: «" + lido + "»");
    assert.equal(tags(chipEl, "button").length, 0,
      "nenhum botão de troca no chip enquanto a rodada corre");
  });

test("A3b: montagem manual em curso é «em voo» — e o fim dela devolve a ação explícita",
  async function () {
    var amb = ambienteBarramento({ alvo: ALVO_SALVO });
    var montando = true;
    amb.VIBE.montagemUI = { montando: function () { return montando; } };
    var P = amb.VIBE.produzir;

    await clicarNoPremiere(amb, CTX_OUTRA);
    assert.equal(amb.chamadas.salvarAlvo.length, 0, "a montagem em curso segura o vínculo");
    assert.equal(P.dados().contexto.sequenceID, "seq-2", "e o chip ecoa mesmo assim");
    assert.equal(P.chip(P.dados().contexto, P.dados().alvo).divergencia, "voo");

    montando = false;
    assert.equal(P.chip(P.dados().contexto, P.dados().alvo).divergencia, "gesto",
      "terminou a montagem, o chip volta a oferecer a ação explícita");
    assert.equal(amb.chamadas.salvarAlvo.length, 0, "e mesmo assim nada foi gravado sozinho");
  });

// F4 do review: «em voo» tem que ser a definição da CASA — a mesma do gate do
// disparo (produzir-fila.js::montagemManualViva || resumoManualVivo), mais a
// fresta entre o clique em «Disparar» e o plano existir em disco.
test("F4: «em voo» é a definição da casa — o dono do modo FILA responde por ela",
  async function () {
    var amb = ambienteBarramento({ alvo: ALVO_SALVO });
    var voando = false;
    amb.VIBE.produzirFila = { trabalhoEmVoo: function () { return voando; } };
    var P = amb.VIBE.produzir;
    await clicarNoPremiere(amb, CTX_OUTRA);
    assert.equal(P.chip(P.dados().contexto, P.dados().alvo).divergencia, "gesto");

    voando = true;   // o resumo manual rodando / a fresta do disparo
    assert.equal(P.chip(P.dados().contexto, P.dados().alvo).divergencia, "voo",
      "a casca pergunta ao dono do modo FILA em vez de ter uma definição própria, mais estreita");
  });

// F7 do review: com a escrita automática viva, resolverVinculo nunca via
// divergência — e a escolha EXPLÍCITA do editor gravava «auto» (ou nada).
test("F7: a escolha explícita grava o vínculo com provenance «user», pelo caminho de sempre",
  async function () {
    var amb = ambienteBarramento({ alvo: ALVO_SALVO });
    var P = amb.VIBE.produzir;
    await clicarNoPremiere(amb, CTX_OUTRA);

    await P.escolherSequencia("esta", "trocar a sequência da montagem");
    assert.equal(amb.chamadas.salvarAlvo.length, 1, "salvarEsta do sequence-context rodou");
    assert.equal(amb.chamadas.salvarAlvo[0].sequenceId, "seq-2");
    assert.equal(amb.chamadas.salvarAlvo[0].provenance, "user",
      "quem escolheu foi o editor, no botão — isso não é «auto»");
    var st = P.dados();
    assert.equal(st.alvo.sequenceId, "seq-2", "e a linha já publica o vínculo novo");
    assert.equal(P.chip(st.contexto, st.alvo).divergencia, "",
      "o chip volta ao normal na hora, sem esperar o próximo foco");
  });

// F3 do review: o interruptor de emergência tem que desligar TUDO — com a aba
// ausente, nem o barramento move o estado, nem nada toca disco.
test("F3: com devProduzir:false o módulo não reage a evento nenhum", async function () {
  var amb = ambienteBarramento({ alvo: ALVO_SALVO, memoria: { devProduzir: false } });
  var P = amb.VIBE.produzir;
  assert.equal(P.ligado(), false);

  await clicarNoPremiere(amb, CTX_OUTRA);
  assert.equal(P.dados().contexto, null, "aba ausente: o estado da linha não se mexe");
  assert.equal(amb.chamadas.salvarAlvo.length, 0, "e nada é escrito em disco");

  amb.VIBE.sequenceContext.suspenderProjeto("proj-2");
  assert.equal(P.dados().contexto, null);
});

test("A6: trocar de projeto limpa o contexto — o chip volta ao neutro sem explodir",
  async function () {
    var amb = ambienteBarramento({ alvo: ALVO_SALVO });
    var P = amb.VIBE.produzir;
    await clicarNoPremiere(amb, CTX_ALVO);
    assert.ok(P.dados().contexto);

    amb.VIBE.sequenceContext.suspenderProjeto("proj-2");
    var st = P.dados();
    assert.equal(st.contexto, null, "projeto trocando: a fotografia velha não vale mais");
    assert.equal(st.alvo, null);
    assert.equal(st.lendo, false, "e o chip não fica preso em «lendo…»");
    var c = P.chip(st.contexto, st.alvo);
    assert.equal(c.estado, "vazio");
    assert.equal(lista(c.saidas, "rotulo"), "Ler a sequência aberta",
      "o gesto manual sobrevive como FALLBACK do barramento (decisão 29)");

    amb.VIBE.sequenceContext.projetoPronto("proj-2");
    assert.equal(P.dados().contexto, null, "o projeto novo ainda não publicou sequência");
    await clicarNoPremiere(amb, CTX_OUTRA);
    assert.equal(P.dados().contexto.sequenceID, "seq-2", "e o passo automático continua vivo");
  });

test("a assinatura do barramento não depende da casca montada — evento sem tela não explode",
  async function () {
    var amb = ambienteBarramento({ alvo: ALVO_SALVO });
    await clicarNoPremiere(amb, CTX_OUTRA);          // nenhum render() aconteceu
    assert.equal(amb.VIBE.produzir.dados().contexto.sequenceID, "seq-2");
  });

test("A15: leituras de vitrine não esgotam a fotografia de uma ação", async function () {
  // RED físico A15: ao voltar da Timeline para clicar Aplicar, as leituras do
  // topo/painel venceram as três tentativas do resolverAcao. O CTA terminou
  // sem tocar a sequência e mandou o editor "tentar de novo".
  var amb = ambienteBarramento({ alvo: null });
  var pendentes = [];
  amb.VIBE.ponte.evalJsx = function () {
    return new Promise(function (res, rej) { pendentes.push({ res: res, rej: rej }); });
  };

  var terminou = false, falha = null, resultado = null;
  var acao = amb.VIBE.sequenceContext.resolverAcao("Aplicar Transições")
    .then(function (ctx) { resultado = ctx; terminou = true; },
      function (erro) { falha = erro; terminou = true; });
  await tick();
  assert.equal(pendentes.length, 1, "a leitura da ação entrou no host");
  var indiceAcao = 0;

  // Reproduz o host lento: a cada tentativa da ação, uma leitura de vitrine
  // começa depois e termina por último. A ação não pode perder prioridade.
  for (var i = 0; i < 3 && !terminou; i++) {
    var indiceVitrine = pendentes.length;
    amb.VIBE.sequenceContext.fotografar("mostrar no topo " + i).catch(function () {});
    await tick();
    pendentes[indiceAcao].res("{}");
    await tick();
    if (!terminou) { indiceAcao = pendentes.length - 1; }
    pendentes[indiceVitrine].res("{}");
    await tick();
  }
  await acao;

  assert.ifError(falha);
  assert.equal(String(resultado && resultado.sequenceID), "seq-1");
});

test("review 475: ação iniciada em A nunca refotografa nem resolve em B", async function () {
  var amb = ambienteBarramento({ alvo: null });
  var projeto = "proj-A", pendentes = [];
  amb.VIBE.ponte.projetoAtual = function () { return { id: projeto }; };
  amb.VIBE.ponte.evalJsx = function () {
    return new Promise(function (res, rej) { pendentes.push({ res: res, rej: rej }); });
  };

  var falha = null, resultado = null;
  var acao = amb.VIBE.sequenceContext.resolverAcao("Aplicar Transições")
    .then(function (ctx) { resultado = ctx; }, function (erro) { falha = erro; });
  await tick();
  assert.equal(pendentes.length, 1, "a fotografia nasceu no projeto A");

  projeto = "proj-B";
  amb.aberta = CTX_OUTRA;
  amb.VIBE.sequenceContext.suspenderProjeto("proj-B");
  amb.VIBE.sequenceContext.projetoPronto("proj-B");
  pendentes[0].res("{}");
  await acao;

  assert.equal(resultado, null, "a ação de A não pode aterrissar em B");
  assert.ok(falha && String(falha.message).indexOf("O projeto mudou durante a ação") >= 0,
    falha && falha.message);
  assert.equal(pendentes.length, 1, "falha fechada: nenhuma refotografia em B");
  assert.equal(amb.VIBE.sequenceContext.acaoAtual(), null);
});

test("review 234: prontidão repetida do mesmo projeto refotografa e resolve em A", async function () {
  var amb = ambienteBarramento({ alvo: null });
  var projeto = "proj-A", pendentes = [];
  amb.VIBE.ponte.projetoAtual = function () { return { id: projeto }; };
  amb.VIBE.ponte.evalJsx = function () {
    return new Promise(function (res, rej) { pendentes.push({ res: res, rej: rej }); });
  };

  var falha = null, resultado = null;
  var acao = amb.VIBE.sequenceContext.resolverAcao("Aplicar Transições")
    .then(function (ctx) { resultado = ctx; }, function (erro) { falha = erro; });
  await tick();
  assert.equal(pendentes.length, 1, "a primeira fotografia nasceu no projeto A");

  amb.VIBE.sequenceContext.projetoPronto("proj-A");
  pendentes[0].res("{}");
  await tick();
  assert.equal(pendentes.length, 2,
    "readiness do mesmo A invalida a foto transitória, sem fingir troca de identidade");
  pendentes[1].res("{}");
  await acao;

  assert.ifError(falha);
  assert.equal(String(resultado && resultado.projectId), "proj-A");
  assert.equal(String(resultado && resultado.sequenceID), "seq-1");
  assert.equal(pendentes.length, 2, "somente uma refotografia em A");
});

test("identidade: ação unknown com lifecycle unknown→B recusa sem refotografar", async function () {
  var amb = ambienteBarramento({ alvo: null });
  var projeto = "", pendentes = [];
  amb.VIBE.ponte.projetoAtual = function () { return projeto ? { id: projeto } : null; };
  amb.VIBE.ponte.evalJsx = function () {
    return new Promise(function (res, rej) { pendentes.push({ res: res, rej: rej }); });
  };

  var falha = null, resultado = null;
  var acao = amb.VIBE.sequenceContext.resolverAcao("Aplicar Transições")
    .then(function (ctx) { resultado = ctx; }, function (erro) { falha = erro; });
  await tick();
  assert.equal(pendentes.length, 1, "a ação unknown entrou em uma única leitura");

  projeto = "proj-B";
  amb.VIBE.sequenceContext.suspenderProjeto("proj-B");
  amb.VIBE.sequenceContext.projetoPronto("proj-B");
  pendentes[0].res("{}");
  await acao;

  assert.equal(resultado, null);
  assert.match(String(falha && falha.message), /O projeto mudou durante a ação/);
  assert.equal(pendentes.length, 1, "lifecycle torna a semente ambígua: sem retry em B");
  assert.equal(amb.VIBE.sequenceContext.diagnostico().tokensAtivos, 0);
});

test("identidade: ação unknown estável aceita a primeira identidade coerente sem lifecycle",
  async function () {
    var amb = ambienteBarramento({ alvo: null });
    var projeto = "", pendentes = [];
    amb.VIBE.ponte.projetoAtual = function () { return projeto ? { id: projeto } : null; };
    amb.VIBE.ponte.evalJsx = function () {
      return new Promise(function (res, rej) { pendentes.push({ res: res, rej: rej }); });
    };

    var acao = amb.VIBE.sequenceContext.resolverAcao("Aplicar Transições");
    await tick();
    projeto = "proj-A"; // oracle ficou conhecido, sem suspender/pronto/troca
    pendentes[0].res("{}");
    var resultado = await acao;

    assert.equal(resultado.projectId, "proj-A");
    assert.equal(resultado.sequenceID, "seq-1");
    var identidade = amb.VIBE.sequenceContext.diagnostico().identidade;
    assert.equal(identidade.known, true);
    assert.equal(identidade.id, "proj-A");
    assert.equal(identidade.epoch, 1);
    assert.equal(amb.VIBE.sequenceContext.diagnostico().tokensAtivos, 0);
  });

test("identidade: A→B→A durante a mesma ação continua sendo troca e recusa", async function () {
  var amb = ambienteBarramento({ alvo: null });
  var projeto = "proj-A", pendentes = [];
  amb.VIBE.ponte.projetoAtual = function () { return { id: projeto }; };
  amb.VIBE.ponte.evalJsx = function () {
    return new Promise(function (res, rej) { pendentes.push({ res: res, rej: rej }); });
  };

  var falha = null;
  var acao = amb.VIBE.sequenceContext.resolverAcao("Aplicar Transições")
    .then(function () {}, function (erro) { falha = erro; });
  await tick();
  projeto = "proj-B";
  amb.VIBE.sequenceContext.suspenderProjeto("proj-B");
  amb.VIBE.sequenceContext.projetoPronto("proj-B");
  projeto = "proj-A";
  amb.VIBE.sequenceContext.suspenderProjeto("proj-A");
  amb.VIBE.sequenceContext.projetoPronto("proj-A");
  pendentes[0].res("{}");
  await acao;

  assert.match(String(falha && falha.message), /O projeto mudou durante a ação/);
  assert.equal(pendentes.length, 1, "voltar ao mesmo texto não apaga o epoch da troca");
  assert.equal(amb.VIBE.sequenceContext.diagnostico().tokensAtivos, 0);
});

test("identidade: A→unknown durante a ação recusa sem consumir o dump", async function () {
  var amb = ambienteBarramento({ alvo: null });
  var projeto = "proj-A", pendentes = [], parses = 0;
  amb.VIBE.ponte.projetoAtual = function () { return projeto ? { id: projeto } : null; };
  amb.VIBE.ponte.evalJsx = function () {
    return new Promise(function (res, rej) { pendentes.push({ res: res, rej: rej }); });
  };
  amb.VIBE.ponte.jsonDe = function () { parses++; return { seq: CTX_ALVO }; };

  var falha = null;
  var acao = amb.VIBE.sequenceContext.resolverAcao("Aplicar Transições")
    .then(function () {}, function (erro) { falha = erro; });
  await tick();
  projeto = "";
  amb.VIBE.sequenceContext.suspenderProjeto("");
  amb.VIBE.sequenceContext.projetoPronto("");
  pendentes[0].res("dump-que-nao-pode-ser-consumido");
  await acao;

  assert.match(String(falha && falha.message), /O projeto mudou durante a ação/);
  assert.equal(parses, 0, "o dump não vira fotografia depois de perder a identidade");
  assert.equal(amb.VIBE.sequenceContext.diagnostico().tokensAtivos, 0);
});

test("identidade: ações concorrentes não misturam snapshots mesmo concluindo fora de ordem",
  async function () {
    var amb = ambienteBarramento({ alvo: null });
    var pendentes = [];
    amb.VIBE.ponte.projetoAtual = function () { return { id: "proj-A" }; };
    amb.VIBE.ponte.evalJsx = function () {
      return new Promise(function (res, rej) { pendentes.push({ res: res, rej: rej }); });
    };
    amb.VIBE.ponte.jsonDe = function (raw) { return JSON.parse(raw); };
    var dumpA = JSON.stringify({ seq: CTX_ALVO });
    var dumpB = JSON.stringify({ seq: CTX_OUTRA });

    var acaoA = amb.VIBE.sequenceContext.resolverAcao("ação A");
    var acaoB = amb.VIBE.sequenceContext.resolverAcao("ação B");
    await tick();
    assert.equal(pendentes.length, 2);
    pendentes[1].res(dumpB);
    var resultadoB = await acaoB;
    pendentes[0].res(dumpA);
    var resultadoA = await acaoA;

    assert.equal(resultadoA.sequenceID, "seq-1");
    assert.equal(resultadoB.sequenceID, "seq-2");
    assert.equal(resultadoA.projectId, "proj-A");
    assert.equal(resultadoB.projectId, "proj-A");
    assert.equal(amb.VIBE.sequenceContext.diagnostico().tokensAtivos, 0);
  });

test("identidade: tokens em voo têm limite e são limpos após sucesso", async function () {
  var amb = ambienteBarramento({ alvo: null });
  var pendentes = [], acoes = [], i;
  amb.VIBE.ponte.projetoAtual = function () { return { id: "proj-A" }; };
  amb.VIBE.ponte.evalJsx = function () {
    return new Promise(function (res, rej) { pendentes.push({ res: res, rej: rej }); });
  };
  for (i = 0; i < 32; i++) { acoes.push(amb.VIBE.sequenceContext.resolverAcao("ação " + i)); }
  await tick();
  assert.equal(amb.VIBE.sequenceContext.diagnostico().tokensAtivos, 32);
  await assert.rejects(amb.VIBE.sequenceContext.resolverAcao("ação excedente"),
    /outra ação em andamento/);
  assert.equal(pendentes.length, 32, "a ação excedente nem consulta o host");
  for (i = 0; i < pendentes.length; i++) { pendentes[i].res("{}"); }
  await Promise.all(acoes);
  assert.equal(amb.VIBE.sequenceContext.diagnostico().tokensAtivos, 0,
    "nenhum token fica retido depois das resoluções");
});

// ================================================================ switch de modos (R13)
// WP5a: Produzir é SÓ a Fila. O interruptor de dois botões morreu — e o que
// morre não pode deixar cadáver na tela: com um modo só o host fica VAZIO
// (nem o rótulo «em obra», nem o role de tablist). A cobertura do modo único
// mora em `produzir-modo-unico.test.js`; aqui fica a parte que este arquivo
// sempre guardou: a tela do modo não navega nem grava navegação.
test("com um modo só o interruptor não nasce — e a linha continua sem navegar",
  function () {
    var amb = pintar({ memoria: { devProduzir: true } });
    var interruptor = porClasse(amb.host, "pz-switch")[0];
    assert.ok(interruptor, "o lugar do interruptor continua no topo (decisão 18)");
    assert.equal(interruptor.children.length, 0, "mas ele nasce VAZIO");
    assert.equal(limpo(interruptor), "", "nada de «em obra» pendurado na faixa");
    assert.equal(interruptor.getAttribute("role"), "",
      "leitor de tela não anuncia uma escolha que não existe");
    assert.equal(amb.VIBE.produzir.dados().modo, "fila", "a linha nasce na Fila");
    assert.equal(botaoPorTexto(amb.host, "✍ Manual"), null,
      "e não sobra botão nenhum do modo que saiu");

    assert.deepEqual(amb.chamadas.irAba, [], "a tela do modo não navega de aba");
    assert.deepEqual(amb.chamadas.patch, [], "e não mexe na navegação salva do painel");
  });

// F5a: quem desenha o modo FILA é o produzir-fila.js. ESTE harness não o
// carrega de propósito — o que se prova aqui é o fallback honesto da casca:
// sem o módulo, um aviso em português e NENHUMA superfície fingida.
test("modo FILA sem o módulo da fila: aviso honesto, sem botão inerte mudo", function () {
  var amb = pintar({ memoria: { devProduzir: true } });
  var lido = limpo(amb.host);
  assert.ok(lido.indexOf("a FILA não abriu desta vez") >= 0,
    "o fallback diz a verdade em vez de virar caixa de marcar morta");
  assert.equal(porClasse(amb.host, "pz-etapa").length, 0,
    "R6: nada de 8 etapas clicáveis-mas-inertes dentro da FILA sem dono");
  // WP5a: o fallback não pode mandar o editor pra um modo que não existe mais
  assert.ok(lido.indexOf("Manual") < 0,
    "o modo Manual saiu do produto — o fallback não o cita");
  assert.ok(lido.indexOf("volte ao Manual") < 0 && lido.indexOf("vá para o Manual") < 0,
    "R13: o copy da FILA nunca manda o editor ir ao Manual");
});

test("clicar dentro de um modo nunca troca o modo (R13/decisão 27)", async function () {
  var amb = pintar({ memoria: { devProduzir: true }, alvo: ALVO_SALVO,
    modoInicial: "manual" });
  await tick();
  porClasse(amb.host, "pz-etapa-cab")[3].click();
  assert.equal(amb.VIBE.produzir.dados().modo, "manual");
  botaoPorTexto(amb.host, "⚡ FILA AUTOMATIZADA").click();
  var alvos = tags(amb.host, "button").filter(function (b) {
    return texto(b).indexOf("Manual") < 0 && texto(b).indexOf("FILA") < 0;
  });
  alvos.forEach(function (b) { b.click(); });
  assert.equal(amb.VIBE.produzir.dados().modo, "fila",
    "nenhum clique de dentro da FILA devolve o editor pro Manual");
});

// ================================================================ as 8 etapas
test("as 8 etapas da §1.2 aparecem numeradas e na ordem", function () {
  var amb = pintar({ memoria: { devProduzir: true }, modoInicial: "manual" });
  var cabs = porClasse(amb.host, "pz-etapa-cab").map(limpo);
  assert.equal(cabs.length, 8);
  // A lista REAL de hoje (produzir.js::ETAPAS): a 1 e a 2 foram renomeadas de
  // propósito na rodada 25-26/ago — «Brutos» -> «IMPORTAR VÍDEOS» e
  // «Proxies» -> «PROXY». Os ids (brutos/proxies) e a ordem não mudaram.
  [
    "1 · IMPORTAR VÍDEOS", "2 · PROXY", "3 · Decupagem", "4 · Música e batida",
    "5 · Estilo", "6 · Fala", "7 · Resumo do evento", "8 · Gerar ideia"
  ].forEach(function (rotulo, i) {
    assert.ok(cabs[i].indexOf(rotulo) === 0, "etapa " + (i + 1) + ": «" + cabs[i] + "»");
  });
});

test("clicar numa etapa expande o placeholder honesto (nenhuma é clicável-mas-inerte)",
  function () {
    var amb = pintar({ memoria: { devProduzir: true }, modoInicial: "manual" });
    var etapas = porClasse(amb.host, "pz-etapa");
    assert.equal(limpo(etapas[4]).indexOf("esta parte ainda está em construção") >= 0, false,
      "fechada, a etapa não despeja o placeholder na linha");

    porClasse(amb.host, "pz-etapa-cab")[4].click();
    assert.equal(amb.VIBE.produzir.dados().aberta, "estilo");
    var corpo = porClasse(amb.host, "pz-etapa-corpo");
    assert.equal(corpo.length, 1, "uma etapa aberta por vez");
    assert.ok(limpo(corpo[0]).indexOf("esta parte ainda está em construção") >= 0);

    porClasse(amb.host, "pz-etapa-cab")[4].click();
    assert.equal(amb.VIBE.produzir.dados().aberta, "", "clicar de novo fecha");
  });

test("os 6 estados da §3.1 são a estrutura da linha", function () {
  var P = ambiente({ memoria: { devProduzir: true } }).VIBE.produzir;
  assert.equal(lista(P.ESTADOS),
    "travado | aberto | rodando | falhou | verde | verde-reaberto");

  var vazio = { etapas: {}, aberta: "" };
  assert.equal(P.situacao("brutos", vazio), "aberto");
  assert.equal(P.situacao("proxies", vazio), "aberto",
    "a casca ainda não sabe nada dos brutos — travar seria chute");

  var comBrutosPendentes = { etapas: { brutos: { estado: "aberto" } }, aberta: "" };
  assert.equal(P.situacao("proxies", comBrutosPendentes), "travado");
  assert.equal(P.travaDe("proxies", comBrutosPendentes),
    "ainda não há material neste projeto — importe vídeos (cartão, pasta ou bin) ou traga um acervo na aba Takes",
    "WP4: a trava fala do MATERIAL (capacidade), não da etapa percorrida");
  assert.equal(P.travaDe("decup", { etapas: { proxies: { estado: "falhou" } } }),
    "A decupagem de movimento precisa de proxies: marque PROXY.",
    "copy REAL do motor (largada.js), não uma frase nova");

  var st = { etapas: { brutos: { estado: "verde" }, proxies: { estado: "rodando" } }, aberta: "" };
  assert.equal(P.situacao("brutos", st), "verde");
  assert.equal(P.situacao("proxies", st), "rodando");
  st.etapas.proxies = { estado: "falhou" };
  assert.equal(P.situacao("proxies", st), "falhou");
  st.aberta = "brutos";
  assert.equal(P.situacao("brutos", st), "verde-reaberto",
    "R3: etapa concluída reabre mostrando o objeto, não a etapa em branco");
});

// ================================================== o hook recolher() do plugue
// A etapa que DEIXA de ser a aberta precisa ser avisada — é ela quem pendurou
// tela profunda e áudio. O hook é OPCIONAL: etapa sem ele é no-op, e um hook
// quebrado não pode travar a troca de etapa.
test("trocar de etapa recolhe a que saiu — no dono certo, e sem hook é no-op", function () {
  var recolhidas = [];
  var amb = pintarComDonos({
    musica: { corpo: function () { return new Elemento("div"); },
      recolher: function () { recolhidas.push("musica"); } },
    fala: { corpo: function () { return new Elemento("div"); },
      recolher: function () { recolhidas.push("fala"); } },
    estilo: { corpo: function () { return new Elemento("div"); } } // sem o hook
  });
  cabs(amb)[5].click();                     // abre a 6 (Fala); sai a 1, sem dono
  assert.equal(recolhidas.join(" | "), "",
    "abrir não recolhe ninguém que não pendurou nada — e etapa sem dono é no-op");
  cabs(amb)[3].click();                     // abre a 4: a Fala saiu
  assert.equal(recolhidas.join(" | "), "fala", "o hook é chamado no dono que SAIU");
  cabs(amb)[4].click();                     // abre a 5 (sem hook): a Música saiu
  assert.equal(recolhidas.join(" | "), "fala | musica");
  cabs(amb)[3].click();                     // o Estilo sai SEM hook — nada explode
  assert.equal(amb.VIBE.produzir.dados().aberta, "musica",
    "etapa sem o hook não explode a troca");
  assert.equal(recolhidas.join(" | "), "fala | musica");
});

test("colapsar a própria etapa também recolhe — e hook quebrado não trava a troca",
  function () {
    var recolhidas = 0;
    var amb = pintarComDonos({
      fala: { corpo: function () { return new Elemento("div"); },
        recolher: function () { recolhidas++; } },
      musica: { corpo: function () { return new Elemento("div"); },
        recolher: function () { throw new Error("boom"); } }
    });
    cabs(amb)[5].click();                   // abre a Fala
    cabs(amb)[5].click();                   // colapsa a própria
    assert.equal(recolhidas, 1, "colapsar avisa a etapa que fechou");
    assert.equal(amb.VIBE.produzir.dados().aberta, "");
    cabs(amb)[3].click();                   // abre a Música
    cabs(amb)[5].click();                   // a Música sai e o hook dela explode
    assert.equal(amb.VIBE.produzir.dados().aberta, "fala",
      "hook quebrado não impede a troca de etapa");
  });

// ================================================================ prévia viva
test("a prévia viva sticky é a do previa.js — hospedada, não reimplementada",
  function () {
    var amb = pintar({ memoria: { devProduzir: true }, comPrevia: true });
    var previa = porClasse(amb.host, "pz-previa")[0];
    assert.ok(previa, "o topo reserva o lugar fixo da prévia");
    assert.ok(porClasse(previa, "pv-host").length === 1,
      "quem desenha é o VIBE.previaDiretor (montarSimulacao), não a casca");
  });

test("a prévia é montada uma vez só e morre junto com a aba", function () {
  var montagens = 0, destruicoes = 0;
  var amb = ambiente({ memoria: { devProduzir: true } });
  amb.VIBE.previaDiretor = {
    montarSimulacao: function () {
      montagens++;
      var el = new Elemento("div");
      el.className = "pv-host";
      return { el: el, atualizar: function () {}, destruir: function () { destruicoes++; } };
    }
  };
  var host = new Elemento("div");
  var desmontar = amb.VIBE.produzirUi.render(host, {});
  assert.equal(montagens, 1);
  // duas repinturas da linha (WP5a: sem interruptor, quem repinta é o estado —
  // abrirEtapa é toggle, então dois cliques voltam ao ponto de partida)
  amb.VIBE.produzir.abrirEtapa("proxies");
  amb.VIBE.produzir.abrirEtapa("proxies");
  assert.equal(montagens, 1, "repintar a linha não recria a prévia (ela é sticky)");
  assert.equal(destruicoes, 0);
  desmontar();
  assert.equal(destruicoes, 1, "sair da aba desmonta a prévia");
});

test("sem o previa.js carregado a casca continua de pé e diz a verdade", function () {
  var amb = pintar({ memoria: { devProduzir: true }, modoInicial: "manual" });
  var previa = porClasse(amb.host, "pz-previa")[0];
  assert.ok(previa);
  assert.ok(limpo(previa).indexOf("A prévia não abriu") >= 0,
    "estado-com-saída em vez de retângulo vazio");
  assert.equal(porClasse(amb.host, "pz-etapa").length, 8, "e a linha inteira segue na tela");
});
