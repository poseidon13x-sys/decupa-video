"use strict";
/* VIBE.falasNarrativaUI (Fala 2.0 · F3 do painel, fase P3): a CONVERSA da
   sub-aba FALAS, pelo mockup v3 (seção «conversa», momentos 1 e 2).

   Ambiente: livro real (livro-falas.js) sobre a fixture sintética
   manifesto_lote_v2.json num fs em memória, falas-ia.js e falas-narrativa.js
   REAIS, e a ponte falsa: rodarPython faz o papel do narrativa_cli.py e grava
   a saída do contrato. As saídas vêm da fixture gerada pela CLI real em --seco
   (brain/tests/fixtures/falas/narrativa/*). Nenhum nome ou frase é escrito
   aqui: tudo o que se confere é lido da fixture. Nada de rede, nada de Python. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");
var raiz = require("./_carregar-vibe.js");
var A = require("./_ambiente-falas.js");
var dom = A.dom;

var APP = "C:/app";
var BRAIN = APP + "/brain";
var PASTA = A.PASTA;
var FONTE = path.join(raiz.V4, "falas-narrativa-ui.js");
var FIX_NARR = path.join(raiz.RAIZ, "brain", "tests", "fixtures", "falas", "narrativa");
var SEMENTE_TXT = fs.readFileSync(path.join(raiz.RAIZ, "brain", "ia", "catalogo_modelos.json"), "utf8");
var DIR = PASTA + "/falas/narrativas/narrativa-exemplo";

function simples(v) { return JSON.parse(JSON.stringify(v)); }
function fix(nome) { return JSON.parse(fs.readFileSync(path.join(FIX_NARR, nome), "utf8")); }
function argDe(args, flag) { var i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; }
function dirDe(p) { return String(p).replace(/\\/g, "/").replace(/\/[^\/]*$/, ""); }
function esperar() {
  var p = Promise.resolve(), i;
  for (i = 0; i < 6; i++) { p = p.then(function () { return new Promise(function (r) { setImmediate(r); }); }); }
  return p;
}
function limpo(s) { return String(s).replace(/\s+/g, " ").trim(); }
function txt(no) { return limpo(dom.texto(no)); }
function porBtn(no, acao) { return dom.todos(no).filter(function (x) { return x.getAttribute && x.getAttribute("data-btn") === acao; }); }
function umBtn(no, acao) { var l = porBtn(no, acao); assert.ok(l.length, "sem botão data-btn=" + acao); return l[0]; }
function cls(no, c) { return dom.classe(no, c); }

/* motor falso: grava o arquivo do contrato ao lado do plano e devolve o RESUMO */
function motorFalso(amb) {
  return function (script, args) {
    var sub = args[0], plano = argDe(args, "--plano"), dir = plano ? dirDe(plano) : "", saida = "", dado = null, env;
    if (amb.pendurar) { return new Promise(function (res) { amb.soltar = res; }); }
    if (amb.resumoFixo) { env = amb.resumoFixo(sub, args, dir); if (env) { return Promise.resolve(env); } }
    if (sub === "analisar") { saida = dir + "/analise.json"; dado = fix("analise.json"); }
    else if (sub === "perguntar") {
      var r = Number(argDe(args, "--rodada"));
      saida = dir + "/perguntas-r" + r + ".json";
      dado = r === 1 ? fix("perguntas-r1.json") : { schema: 1, rodada: r, fim: true, questions: [], custo_usd: 0 };
    } else if (sub === "montar") {
      var n = Number(argDe(args, "--versao"));
      saida = dir + "/proposta-" + n + ".json";
      dado = amb.propostaDoMotor ? amb.propostaDoMotor(n, args) : fix(n >= 2 ? "proposta-2.json" : "proposta-1.json");
      dado.n = n;
    }
    if (dado) { amb.fs.writeFileSync(saida, JSON.stringify(dado)); }
    return Promise.resolve({ resumo: { ok: true, estado: amb.estadoOk || "pronto", motivo: amb.motivoOk || "", saida: saida,
      custo_usd: 0.01, tokens: { entrada: 100, saida: 20, raciocinio: 5 }, modelos_usados: {}, avisos: [] }, avisos: [] });
  };
}

/* plano da fixture recortado: «momento 1» = leu + perguntas da rodada 1, sem resposta e sem proposta */
function planoMomento1() {
  var p = fix("plano.json");
  p.historico = p.historico.slice(0, 2);
  p.respostas = [];
  p.propostaAtual = null;
  return p;
}
function arquivosDaFixture(nomes, plano) {
  var out = {};
  nomes.forEach(function (nome) { out[DIR + "/" + nome] = fs.readFileSync(path.join(FIX_NARR, nome), "utf8"); });
  if (plano) { out[DIR + "/plano.json"] = JSON.stringify(plano); }
  return out;
}

/* opts: {arquivos, rodar, semApi, api, modal (fn opts → handle), semModal, custos} */
function montar(opts) {
  opts = opts || {};
  var arquivos = {}, k;
  arquivos[BRAIN + "/ia/catalogo_modelos.json"] = SEMENTE_TXT;
  if (opts.custos) { arquivos[APP + "/custos.jsonl"] = opts.custos; }
  for (k in (opts.arquivos || {})) { if (Object.prototype.hasOwnProperty.call(opts.arquivos, k)) { arquivos[k] = opts.arquivos[k]; } }
  var amb = A.ambiente({ manifesto: "manifesto_lote_v2.json", arquivos: arquivos });
  amb.fs.readdirSync = function (dir) {
    var base = String(dir).replace(/\\/g, "/").replace(/\/+$/, "") + "/", vistos = {}, out = [], p, resto;
    for (p in amb.fs._arquivos) {
      if (Object.prototype.hasOwnProperty.call(amb.fs._arquivos, p) && p.indexOf(base) === 0) {
        resto = p.slice(base.length).split("/")[0];
        if (resto && !vistos[resto]) { vistos[resto] = true; out.push(resto); }
      }
    }
    if (!out.length) { var e = new Error("ENOENT"); e.code = "ENOENT"; throw e; }
    return out;
  };
  var V = amb.VIBE;
  V.config = { PROJECT: APP, BRAIN: BRAIN };
  V.ponte.CANCELADO = "__vibe_cancelado__";
  V.ponte.ocupado = function () { return false; };
  amb.chamadas = [];
  var motor = motorFalso(amb);
  V.ponte.rodarPython = function (script, args, aoProgresso, o) {
    amb.chamadas.push({ script: script, args: args.slice(), opts: o });
    if (aoProgresso) { aoProgresso(1, 2, "lendo as falas"); }
    return (opts.rodar || motor)(script, args, aoProgresso, o);
  };
  amb.enviados = 0;
  amb.T.enviar = function () { amb.enviados++; return Promise.resolve({ ok: true }); };
  amb.handles = [];
  if (opts.semModal) { delete V.ui.modal; }
  else {
    V.ui.modal = function (o) {
      var h = { opts: o, fechado: false };
      h.fechar = function () { h.fechado = true; return true; };
      h.escolher = function (cb) { h.fechado = true; if (cb) { cb(); } return true; };
      amb.modais.push(o); amb.handles.push(h);
      return h;
    };
  }
  ["falas-ia.js", "falas-narrativa.js", "falas-narrativa-ui.js"].forEach(function (nome) {
    var arq = path.join(raiz.V4, nome);
    vm.runInContext(fs.readFileSync(arq, "utf8"), amb.contexto, { filename: arq });
  });
  amb.N = V.falasNarrativa;
  amb.UI = V.falasNarrativaUI;
  amb.IA = V.falasIA;
  amb.N._relogio("2026-09-25T10:00:00.000Z");
  amb.lotes = [];
  var real = amb.L.decidirLote;
  amb.L.decidirLote = function (itens, pasta) { amb.lotes.push(simples(itens)); return real(itens, pasta); };
  amb.publicarLote();
  amb.focos = [];
  amb.apiFalsa = {
    versao: 1,
    escopo: function () { return { pasta: PASTA, acervo: "", entradaId: "" }; },
    trechos: function () { return amb.trechos(); },
    trecho: function (id) { return amb.trechos().filter(function (t) { return t.id === id; })[0] || null; },
    miniatura: function (t, o) {
      var no = new dom.Elemento(o && o.clicavel === false ? "span" : "button", amb.doc);
      no.className = "tkf2-th tkf2-th-" + ((o && o.tamanho) || "g") + " mini-da-lista";
      no._de = t; no._opts = o;
      return no;
    },
    focarTrecho: function (id) { amb.focos.push(id); return true; }
  };
  amb.host = new dom.Elemento("div", amb.doc);
  amb.abrir = function () { amb.UI.montar(amb.host, opts.semApi ? null : (opts.api || amb.apiFalsa)); return amb.host; };
  return amb;
}

// ------------------------------------------------------------------ pinos do fonte
test("fonte: ES5 estrito, node --check, sem innerHTML, sem rodarPython, botões só pela fábrica data-btn", function () {
  var src = fs.readFileSync(FONTE, "utf8");
  ["=>", "const ", "let ", "async ", "await ", "class ", "`", "Object.assign", ".includes(", "startsWith",
    "Array.from", "finally", "innerHTML", "rodarPython", "insertAdjacentHTML", "outerHTML"].forEach(function (p) {
    assert.equal(src.indexOf(p), -1, "achou " + p);
  });
  var r = require("node:child_process").spawnSync(process.execPath, ["--check", FONTE], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(src.split('createElement("button")').length - 1, 0, "botão só nasce na fábrica botao()");
  assert.ok(/function botao\(rotulo, classe, acao, dados\) \{[\s\S]{0,400}setAttribute\("data-btn", acao\)[\s\S]{0,300}addEventListener\("click"/.test(src),
    "a fábrica põe o crachá data-btn e liga o clique ao despachante");
});

// ------------------------------------------------------------------ momento 1: a IA leu e pergunta
test("momento 1: «IA · leu os N clipes» com rostos (miniatura da lista), números, temas e as perguntas como chips", function () {
  var amb = montar({ arquivos: arquivosDaFixture(["analise.json", "perguntas-r1.json"], planoMomento1()) });
  var host = amb.abrir(), an = fix("analise.json"), pg = fix("perguntas-r1.json");
  var raizCv = cls(host, "tkf2-cv")[0];
  assert.ok(raizCv, "a seção da conversa foi montada");
  assert.equal(raizCv.getAttribute("aria-label"), "conversa: montar o vídeo");
  assert.equal(txt(cls(host, "tkf2-cv-tit")[0]), "Montar o vídeo");
  var fontes = {};
  an.pessoas.forEach(function (p) { p.fontes.forEach(function (f) { fontes[f] = 1; }); });
  assert.ok(txt(cls(host, "tkf2-cv-quem")[0]).indexOf("leu os " + Object.keys(fontes).length + " clipes") >= 0);
  var rostos = cls(host, "tkf2-cv-rosto");
  assert.equal(rostos.length, an.pessoas.length);
  rostos.forEach(function (li, i) {
    var mini = cls(li, "mini-da-lista")[0];
    assert.ok(mini, "a miniatura vem da api da lista");
    assert.equal(mini._opts.clicavel, false);
    assert.equal(mini._de.pessoaId, an.pessoas[i].pessoaId, "o rosto é uma fala da própria pessoa");
    assert.equal(txt(cls(li, "tkf2-cv-nome")[0]), an.pessoas[i].nome);
  });
  var numeros = txt(cls(host, "tkf2-cv-numeros")[0]);
  assert.ok(numeros.indexOf(an.pessoas.length + " pessoas") === 0, numeros);
  assert.ok(numeros.indexOf(an.fortes.length + " falas fortes") >= 0, numeros);
  var temas = txt(cls(host, "tkf2-cv-temas")[0]);
  assert.ok(temas.indexOf("Temas") === 0);
  an.temas.forEach(function (t) { assert.ok(temas.indexOf(t.tema) >= 0, t.tema); });
  var pergs = cls(host, "tkf2-cv-perg");
  assert.equal(pergs.length, pg.questions.length);
  pergs.forEach(function (d, i) {
    var q = pg.questions[i], ops = porBtn(d, "responder");
    assert.ok(txt(d).indexOf(q.question) >= 0);
    assert.equal(ops.length, q.options.length + 1, "opções + «decida por mim»");
    assert.equal(ops[ops.length - 1].className, "tkf2-cv-op tkf2-cv-deixa");
    ops.forEach(function (b) { assert.equal(b.getAttribute("aria-pressed"), "false"); });
    assert.equal((" " + d.className + " ").indexOf(" ok "), -1);
  });
  assert.equal(txt(cls(host, "tkf2-cv-prog-tx")[0]), "0 de " + pg.questions.length + " respondidas");
  assert.equal(cls(host, "tkf2-cv-pips")[0].children.length, pg.questions.length);
  assert.ok(txt(cls(host, "tkf2-cv-custo")[0]).indexOf("até agora US$ 0,00") === 0);
  assert.equal(cls(host, "tkf2-cv-proposta").length, 0);
  var montarBtn = umBtn(host, "montar");
  assert.ok(txt(montarBtn).indexOf("Montar ▸") === 0);
  assert.ok(/US\$/.test(txt(montarBtn)), "o Montar mostra a estimativa do falasIA");
  assert.equal(txt(cls(montarBtn, "tkf2-cv-preco")[0]), amb.N.estimativa().texto);
  var chip = umBtn(host, "modelos");
  assert.equal(txt(chip), limpo("modelos: " + amb.IA.rotuloModelos() + " ⚙︎"));
});
test("momento 1 sem a api da lista: miniatura = placeholder de iniciais numa cor por pessoa", function () {
  var amb = montar({ semApi: true, arquivos: arquivosDaFixture(["analise.json", "perguntas-r1.json"], planoMomento1()) });
  var host = amb.abrir(), an = fix("analise.json");
  var minis = dom.todos(cls(host, "tkf2-cv-rostos")[0]).filter(function (x) { return / tkf2-th /.test(" " + x.className + " "); });
  assert.equal(minis.length, an.pessoas.length);
  minis.forEach(function (m, i) {
    assert.equal(m.tagName, "SPAN");
    assert.ok(/tkf2-th-p/.test(m.className) && /tkf2-cor-[0-7]/.test(m.className), m.className);
    assert.equal(m.textContent, an.pessoas[i].nome.slice(0, 2).toUpperCase());
  });
});
test("sem VIBE.falasNarrativa a conversa não aparece e nada quebra", function () {
  var amb = montar();
  delete amb.VIBE.falasNarrativa;
  amb.abrir();
  assert.equal(amb.host.children.length, 0);
  assert.equal(amb.UI.estado().montado, false);
  amb.UI.desmontar();
});

test("chips: uma escolha por grupo, a respondida fica «ok», a rodada completa grava no plano e puxa a próxima rodada", async function () {
  var amb = montar({ arquivos: arquivosDaFixture(["analise.json", "perguntas-r1.json"], planoMomento1()) });
  var host = amb.abrir(), pg = fix("perguntas-r1.json"), q0 = pg.questions[0];
  var ops = function (i) { return porBtn(cls(host, "tkf2-cv-perg")[i], "responder"); };
  ops(0)[1].click();                                   // 2ª opção da 1ª pergunta
  assert.equal(ops(0)[1].getAttribute("aria-pressed"), "true");
  assert.equal(ops(0)[0].getAttribute("aria-pressed"), "false");
  ops(0)[0].click();                                   // troca: uma escolha por grupo
  assert.equal(ops(0)[0].getAttribute("aria-pressed"), "true");
  assert.equal(ops(0)[1].getAttribute("aria-pressed"), "false");
  assert.ok(/ ok /.test(" " + cls(host, "tkf2-cv-perg")[0].className + " "), "a respondida recolhe (classe ok)");
  assert.equal(txt(cls(host, "tkf2-cv-prog-tx")[0]), "1 de " + pg.questions.length + " respondidas");
  assert.equal(cls(cls(host, "tkf2-cv-pips")[0], "on").length, 1);
  assert.equal(amb.chamadas.length, 0, "rodada incompleta não chama o motor");
  assert.equal(amb.N.atual().respostas.length, 0, "nem grava a rodada pela metade");
  var i;
  for (i = 1; i < pg.questions.length; i++) { var l = ops(i); l[l.length - 1].click(); }   // «decida por mim» no resto
  var plano = amb.fs._json(DIR + "/plano.json");
  assert.equal(plano.respostas.length, 1);
  assert.deepEqual(simples(plano.respostas[0].respostas[0]), { id: q0.id, escolhas: [q0.options[0].label] });
  assert.equal(plano.respostas[0].respostas[1].decidaPorMim, true);
  assert.equal(plano.alvo_s, q0.options[0].valor_s, "a opção de duração preenche o alvo (P2)");
  assert.equal(amb.UI.estado().trabalho.sub, "perguntar", "a próxima rodada já está rodando");
  await esperar();
  assert.equal(amb.chamadas.length, 1);
  assert.equal(amb.chamadas[0].args[0], "perguntar");
  assert.equal(argDe(amb.chamadas[0].args, "--rodada"), "2");
  var eus = cls(host, "tkf2-cv-eu");
  assert.equal(eus.length, 1);
  assert.equal(eus[0].textContent, q0.options[0].label + " · o resto você decide");
  assert.ok(txt(host).indexOf("Já sei o suficiente") >= 0, "a rodada 2 veio com fim:true");
  var passo = amb.N.proximoPasso();
  assert.equal(passo.sub, "montar");
});
test("progresso: linha «IA · etapa (k de n)» enquanto roda, com «cancelar» que grava o arquivo do contrato", async function () {
  var amb = montar({ arquivos: arquivosDaFixture(["analise.json", "perguntas-r1.json"], planoMomento1()) });
  var host = amb.abrir();
  amb.pendurar = true;
  umBtn(host, "montar").click();
  await esperar();
  var linha = cls(host, "tkf2-cv-rodando")[0];
  assert.ok(linha, "a linha do trabalho aparece");
  assert.equal(txt(cls(linha, "tkf2-cv-etapa")[0]), "IA · lendo as falas (1 de 2)…");
  assert.equal(cls(host, "tkf2-cv-barra")[0].children[0].style.width, "50%");
  assert.equal(umBtn(host, "montar").disabled, true, "Montar fica desligado enquanto roda");
  assert.equal(amb.UI.estado().rodando, true);
  umBtn(host, "cancelar").click();
  assert.equal(amb.fs.readFileSync(DIR + "/cancelar"), "", "o arquivo «cancelar» vazio na pasta da narrativa");
  assert.ok(txt(host).indexOf("cancelando…") >= 0);
  assert.equal(porBtn(host, "cancelar").length, 0);
  amb.soltar({ resumo: { ok: false, estado: "cancelado", motivo: "você cancelou; nada foi gravado desta vez" }, avisos: [] });
  await esperar();
  assert.equal(cls(host, "tkf2-cv-rodando").length, 0);
  var caixa = cls(host, "tkf2-cv-erro")[0];
  assert.ok(caixa);
  assert.equal(caixa.getAttribute("data-estado"), "cancelado");
  assert.equal(umBtn(host, "montar").disabled, false);
  umBtn(host, "dispensar").click();
  assert.equal(cls(host, "tkf2-cv-erro").length, 0);
});

// ------------------------------------------------------------------ Montar e o campo de texto
test("Montar chama rodar('montar') com o texto como --pedido; o que faltou responder vira «decida por mim»", async function () {
  var amb = montar({ arquivos: arquivosDaFixture(["analise.json", "perguntas-r1.json"], planoMomento1()) });
  var host = amb.abrir(), pg = fix("perguntas-r1.json"), entrada = cls(host, "tkf2-cv-campo")[0];
  porBtn(cls(host, "tkf2-cv-perg")[0], "responder")[0].click();      // só a 1ª pergunta
  entrada.digitar("  tira a última fala  ");
  umBtn(host, "montar").click();
  assert.equal(entrada.value, "", "o campo esvazia depois de mandar");
  var plano = amb.N.atual();
  var resp = plano.respostas[0].respostas;
  assert.equal(resp.length, pg.questions.length);
  assert.deepEqual(simples(resp[0].escolhas), [pg.questions[0].options[0].label]);
  resp.slice(1).forEach(function (r) { assert.equal(r.decidaPorMim, true); });
  var ult = plano.historico[plano.historico.length - 1];
  assert.equal(ult.papel, "eu"); assert.equal(ult.tipo, "texto"); assert.equal(ult.texto, "tira a última fala");
  await esperar();
  var ch = amb.chamadas.filter(function (c) { return c.args[0] === "montar"; });
  assert.equal(ch.length, 1);
  assert.equal(argDe(ch[0].args, "--pedido"), "tira a última fala");
  assert.equal(argDe(ch[0].args, "--versao"), "1");
  assert.equal(cls(host, "tkf2-cv-proposta").length, 1, "a proposta 1 aparece na conversa");
  assert.equal(txt(umBtn(host, "montar")), "Enviar", "com proposta, o botão do campo vira «Enviar» (mockup, momento 2)");
  // Enter no campo = o mesmo botão; vazio com proposta não roda nada
  entrada.digitar("");
  entrada.disparar("keydown", { key: "Enter", preventDefault: function () {} });
  await esperar();
  assert.equal(amb.chamadas.filter(function (c) { return c.args[0] === "montar"; }).length, 1);
  assert.ok(amb.toasts.some(function (t) { return t[0] === "Escreva o que você quer mudar."; }));
  entrada.digitar("mais curto");
  entrada.disparar("keydown", { key: "Enter", preventDefault: function () {} });
  await esperar();
  ch = amb.chamadas.filter(function (c) { return c.args[0] === "montar"; });
  assert.equal(ch.length, 2);
  assert.equal(argDe(ch[1].args, "--pedido"), "mais curto");
  assert.equal(argDe(ch[1].args, "--versao"), "2");
});
test("«Ler as falas» roda analisar e, com a leitura pronta, a 1ª rodada de perguntas", async function () {
  var amb = montar();
  var host = amb.abrir();
  assert.ok(txt(host).indexOf("Ainda não li as falas deste material.") >= 0);
  var ler = umBtn(host, "ler");
  assert.ok(txt(ler).indexOf("Ler as falas ▸") === 0);
  ler.click();
  await esperar();
  assert.deepEqual(amb.chamadas.map(function (c) { return c.args[0]; }), ["analisar"]);
  assert.equal(cls(host, "tkf2-cv-rosto").length, fix("analise.json").pessoas.length);
  amb.rodarTimers();                                   // o encadeamento sai no tick seguinte
  await esperar();
  assert.deepEqual(amb.chamadas.map(function (c) { return c.args[0]; }), ["analisar", "perguntar"]);
  assert.equal(argDe(amb.chamadas[1].args, "--rodada"), "1");
  assert.equal(cls(host, "tkf2-cv-perg").length, fix("perguntas-r1.json").questions.length);
  assert.equal(porBtn(host, "ler").length, 0);
});

// ------------------------------------------------------------------ momento 2: propostas em etapas
test("propostas 1 e 2 empilhadas: «mudou» dourado, partes em maiúsculas, blocos com miniatura; a atual com borda", function () {
  var amb = montar({ arquivos: arquivosDaFixture(["plano.json", "analise.json", "perguntas-r1.json", "proposta-1.json", "proposta-2.json"]) });
  var host = amb.abrir(), p1 = fix("proposta-1.json"), p2 = fix("proposta-2.json"), plano = fix("plano.json");
  var props = cls(host, "tkf2-cv-proposta");
  assert.equal(props.length, 2);
  assert.equal(props[0].getAttribute("data-n"), "1");
  assert.equal(props[1].getAttribute("data-n"), "2");
  assert.equal(/ atual /.test(" " + props[0].className + " "), false);
  assert.equal(/ atual /.test(" " + props[1].className + " "), true, "a proposta atual tem a borda teal");
  assert.equal(cls(props[0], "tkf2-cv-mudou").length, 0);
  var mud = cls(props[1], "tkf2-cv-mudou")[0];
  assert.equal(txt(mud), limpo("mudou: " + p2.mudou.join(" · ")));
  assert.equal(mud.children[0].tagName, "B");
  [[props[0], p1], [props[1], p2]].forEach(function (par) {
    var box = par[0], p = par[1], bls = cls(box, "tkf2-cv-bl"), pessoas = {};
    p.blocos.forEach(function (b) { pessoas[b.pessoa_id] = 1; });
    assert.ok(txt(cls(box, "tkf2-cv-pc")[0]).indexOf("Proposta " + p.n) === 0);
    assert.equal(txt(cls(box, "tkf2-cv-n")[0]), p.blocos.length + " falas · " + Object.keys(pessoas).length + " pessoas");
    assert.equal(txt(cls(box, "tkf2-cv-total")[0]), limpo(amb.UI._fmt.fmtS(p.duracao_s) + " alvo " + amb.UI._fmt.mmss(p.alvo_s)));
    assert.deepEqual(cls(box, "tkf2-cv-parte").map(function (x) { return x.textContent; }),
      p.partes.filter(function (pt) { return p.blocos.some(function (b) { return b.parte === pt.id; }); })
        .map(function (pt) { return pt.rotulo.toUpperCase(); }));
    assert.equal(bls.length, p.blocos.length);
    bls.forEach(function (bl, i) {
      var b = p.blocos[i];
      assert.equal(bl.getAttribute("data-trecho"), b.trechoId);
      assert.equal(cls(bl, "tkf2-cv-ftx")[0].textContent, b.texto, "o texto é o da proposta, por textContent");
      assert.ok(txt(cls(bl, "tkf2-cv-fmeta")[0]).indexOf(b.pessoa + " · " + b.src + " " + amb.UI._fmt.mmss(b.in_s)) === 0);
      assert.equal(cls(bl, "tkf2-cv-d")[0].textContent, amb.UI._fmt.fmtS(b.dur_s));
      var mini = cls(bl, "mini-da-lista")[0];
      assert.ok(mini && mini.tagName === "BUTTON", "a miniatura do bloco é a da lista, clicável (vai pro quadro)");
      assert.equal(mini._de.id, b.trechoId);
    });
  });
  // o que entrou na 2 e não estava na 1 leva o selo «entrou»
  var ids1 = p1.blocos.map(function (b) { return b.trechoId; });
  cls(props[1], "tkf2-cv-bl").forEach(function (bl, i) {
    var entrou = ids1.indexOf(p2.blocos[i].trechoId) < 0;
    assert.equal(/ entrou /.test(" " + bl.className + " "), entrou, p2.blocos[i].trechoId);
  });
  // a mensagem do editor entre as duas (o «pedido» da fixture), por textContent
  var eus = cls(host, "tkf2-cv-eu").map(function (x) { return x.textContent; });
  var pedido = plano.historico.filter(function (h) { return h.tipo === "texto"; })[0].texto;
  assert.ok(eus.indexOf(pedido) >= 0);
  // cabeçalho do momento 2: resumo (alvo) no lugar das pips
  assert.equal(cls(host, "tkf2-cv-prog").length, 0);
  assert.ok(txt(cls(host, "tkf2-cv-resumo")[0]).indexOf(amb.UI._fmt.fmtAlvo(p2.alvo_s)) === 0);
  // clicar numa fala da proposta foca o card na lista
  umBtn(props[1], "focar").click();
  assert.deepEqual(amb.focos, [p2.blocos[0].trechoId]);
  // só a atual tem fecho + chips + ações
  assert.equal(porBtn(props[0].parentNode, "aprovar").length, 0);
  assert.equal(cls(props[1].parentNode, "tkf2-cv-fecho")[0].textContent, p2.fecho);
  ["Aprovar", "Mais emoção", "Trocar uma fala…", "Aprovar e enviar pra sequência", "Aprovar (vira escolhidos)", "Copiar texto"]
    .forEach(function (r) { assert.ok(dom.botaoPorTexto(props[1].parentNode, r), r); });
});

// ------------------------------------------------------------------ aceite
function comPropostas(extra) {
  return montar(Object.assign({ arquivos: arquivosDaFixture(["plano.json", "analise.json", "perguntas-r1.json", "proposta-1.json", "proposta-2.json"]) }, extra || {}));
}
test("«Aprovar (vira escolhidos)» = aceitar({enviar:false}) direto em «substituir» quando não há outros escolhidos; depois «desfazer»", async function () {
  var amb = comPropostas(), host = amb.abrir(), p2 = fix("proposta-2.json"), chamadas = [];
  var real = amb.N.aceitar;
  amb.N.aceitar = function (p, o) { chamadas.push({ n: p && p.n, opts: simples(o) }); return real(p, o); };
  dom.botaoPorTexto(host, "Aprovar (vira escolhidos)").click();
  assert.equal(amb.modais.length, 0, "sem escolhidos fora da proposta, não pergunta");
  await esperar();
  assert.deepEqual(chamadas, [{ n: 2, opts: { enviar: false, modo: "substituir" } }]);
  assert.equal(amb.lotes.length, 1, "UMA decidirLote");
  var porId = {};
  amb.trechos().forEach(function (t) { porId[t.id] = t; });
  p2.blocos.forEach(function (b, i) { assert.equal(porId[b.trechoId].escolhido, true); assert.equal(porId[b.trechoId].ordem, i); });
  assert.ok(amb.fs.existsSync(DIR + "/aprovada.json"));
  var ok = cls(host, "tkf2-cv-ok")[0];
  assert.equal(txt(ok), "Aprovada: " + p2.blocos.length + " falas viraram escolhidas");
  assert.equal(dom.botaoPorTexto(host, "Aprovar (vira escolhidos)"), null, "aprovada: os botões de aprovar dão lugar ao «desfazer»");
  umBtn(host, "desfazer").click();
  assert.equal(amb.fs.existsSync(DIR + "/aprovada.json"), false);
  assert.equal(amb.lotes.length, 2);
  assert.ok(dom.botaoPorTexto(host, "Aprovar (vira escolhidos)"));
  assert.ok(amb.toasts.some(function (t) { return /Desfeito/.test(t[0]); }));
});
test("«Aprovar e enviar pra sequência» = aceitar({enviar:true}) e manda pela aba (takesFalas.enviar)", async function () {
  var amb = comPropostas(), host = amb.abrir();
  dom.botaoPorTexto(host, "Aprovar e enviar pra sequência").click();
  await esperar();
  assert.equal(amb.enviados, 1);
  assert.ok(txt(cls(host, "tkf2-cv-ok")[0]).indexOf("e foram pra sequência") > 0);
});
test("com escolhidos fora da proposta, pergunta antes: substituir | somar | cancelar (VIBE.ui.modal, corpo por textContent)", async function () {
  var amb = comPropostas(), host = amb.abrir(), p2 = fix("proposta-2.json");
  var ids = p2.blocos.map(function (b) { return b.trechoId; });
  var outro = amb.trechos().filter(function (t) { return ids.indexOf(t.id) < 0 && amb.N.estadoDe(t.id) !== "fora"; })[0];
  amb.L.decidir(outro.id, { escolhido: true });
  // cancelar: nada muda
  dom.botaoPorTexto(host, "Aprovar (vira escolhidos)").click();
  assert.equal(amb.modais.length, 1);
  var o = amb.modais[0];
  assert.equal(o.ok, "substituir"); assert.equal(o.cancelar, "cancelar");
  assert.ok(/1 fala escolhida fora desta proposta/.test(txt(o.corpoEl)));
  assert.equal(dom.todos(o.corpoEl).some(function (x) { return !!x._html; }), false);
  o.aoCancelar();
  await esperar();
  assert.equal(amb.lotes.length, 0);
  // somar: o botão «somar» do corpo fecha o modal e soma
  dom.botaoPorTexto(host, "Aprovar (vira escolhidos)").click();
  var h = amb.handles[1];
  dom.botaoPorTexto(amb.modais[1].corpoEl, "somar").click();
  assert.equal(h.fechado, true);
  await esperar();
  assert.equal(amb.lotes.length, 1);
  var porId = {};
  amb.trechos().forEach(function (t) { porId[t.id] = t; });
  assert.equal(porId[outro.id].escolhido, true, "somar mantém o que já estava escolhido");
  assert.equal(amb.N.atual().desfazer.modo, "somar");
  umBtn(host, "desfazer").click();
  // substituir: o «ok» do modal
  dom.botaoPorTexto(host, "Aprovar (vira escolhidos)").click();
  amb.modais[2].aoOk();
  await esperar();
  porId = {};
  amb.trechos().forEach(function (t) { porId[t.id] = t; });
  assert.equal(porId[outro.id].escolhido, false, "substituir desmarca o que estava fora");
  assert.equal(amb.N.atual().desfazer.modo, "substituir");
});
test("sem VIBE.ui.modal, a mesma pergunta aparece dentro da conversa", async function () {
  var amb = comPropostas({ semModal: true }), host = amb.abrir(), p2 = fix("proposta-2.json");
  var ids = p2.blocos.map(function (b) { return b.trechoId; });
  var outro = amb.trechos().filter(function (t) { return ids.indexOf(t.id) < 0 && amb.N.estadoDe(t.id) !== "fora"; })[0];
  amb.L.decidir(outro.id, { escolhido: true });
  dom.botaoPorTexto(host, "Aprovar e enviar pra sequência").click();
  var modo = cls(host, "tkf2-cv-modo")[0];
  assert.ok(modo);
  ["substituir", "somar", "cancelar"].forEach(function (r) { assert.ok(dom.botaoPorTexto(modo, r), r); });
  umBtn(modo, "modo-cancelar").click();
  assert.equal(cls(host, "tkf2-cv-modo").length, 0);
  dom.botaoPorTexto(host, "Aprovar e enviar pra sequência").click();
  umBtn(cls(host, "tkf2-cv-modo")[0], "modo-substituir").click();
  await esperar();
  assert.equal(amb.lotes.length, 1);
  assert.equal(amb.enviados, 1);
});
test("«Copiar texto» usa textoRoteiro da proposta atual", function () {
  var amb = comPropostas(), host = amb.abrir(), pedidos = [], copiados = [];
  var real = amb.N.textoRoteiro;
  amb.N.textoRoteiro = function (p) { pedidos.push(p && p.n); return real(p); };
  amb.doc.execCommand = function (c) { copiados.push([c, amb.doc.body.children[amb.doc.body.children.length - 1].value]); return true; };
  dom.botaoPorTexto(host, "Copiar texto").click();
  var esperado = real(amb.N.propostaAtual());
  assert.deepEqual(pedidos, [2]);
  assert.deepEqual(copiados, [["copy", esperado]]);
  assert.equal(amb.UI.estado().copiado, esperado);
  assert.ok(amb.toasts.some(function (t) { return t[0] === "Texto da proposta copiado."; }));
  assert.equal(esperado.split("\n")[0], fix("proposta-2.json").partes[0].rotulo.toUpperCase());
  // sem área de transferência: mostra o texto num modal (corpo = texto puro)
  delete amb.doc.execCommand;
  dom.botaoPorTexto(host, "Copiar texto").click();
  var m = amb.modais[amb.modais.length - 1];
  assert.ok(m.corpo.indexOf(esperado) > 0);
});

// ------------------------------------------------------------------ texto de IA nunca vira HTML
test("texto de IA (tema, pergunta, opção, fecho, mudou, sugestão, fala) com <img onerror> aparece como TEXTO", function () {
  var X = "<img src=x onerror=alert(1)>";
  var an = fix("analise.json"), pg = fix("perguntas-r1.json"), p1 = fix("proposta-1.json"), p2 = fix("proposta-2.json");
  an.temas[0].tema = X; an.pessoas[0].nome = X + "nome";
  pg.questions[0].question = X + "?"; pg.questions[0].options[0].label = X + "op"; pg.questions[0].options[0].description = X;
  p2.fecho = X + "fecho"; p2.mudou = [X + "mudou"]; p2.sugestoes = [{ rotulo: X + "sug", pedido: X }];
  p2.blocos[0].texto = X + "fala"; p2.blocos[0].aviso = X;
  var arquivos = arquivosDaFixture(["plano.json"]);
  arquivos[DIR + "/analise.json"] = JSON.stringify(an); arquivos[DIR + "/perguntas-r1.json"] = JSON.stringify(pg);
  arquivos[DIR + "/proposta-1.json"] = JSON.stringify(p1); arquivos[DIR + "/proposta-2.json"] = JSON.stringify(p2);
  var amb = montar({ arquivos: arquivos, semApi: true }), host = amb.abrir();
  var nos = dom.todos(host);
  assert.equal(nos.filter(function (x) { return x.tagName === "IMG" || x.tagName === "SCRIPT"; }).length, 0, "nenhum <img>");
  assert.equal(nos.filter(function (x) { return !!x._html; }).length, 0, "nenhum innerHTML");
  ["nome", "?", "op", "fecho", "mudou", "sug", "fala"].forEach(function (suf) {
    assert.ok(nos.some(function (x) { return x.textContent.indexOf(X + suf) >= 0 || (x.textContent === X && suf === ""); }), "texto literal: " + suf);
  });
  assert.ok(nos.some(function (x) { return x.textContent === X; }), "o tema literal");
  assert.ok(nos.some(function (x) { return x.title === X; }), "descrição/aviso só em title (atributo, não HTML)");
});

// ------------------------------------------------------------------ estados de erro leigos
function comErro(estado, extra) {
  var amb = montar({ arquivos: arquivosDaFixture(["analise.json", "perguntas-r1.json"], planoMomento1()) });
  amb.resumoFixo = function () { return Object.assign({ resumo: { ok: false, estado: estado, motivo: "motivo do motor" }, avisos: [] }, extra || {}); };
  return amb;
}
test("erro sem_chave: mensagem leiga + «abrir Ajustes» (nav.irAba('config'))", async function () {
  var amb = comErro("sem_chave"), host = amb.abrir();
  umBtn(host, "montar").click();
  await esperar();
  var caixa = cls(host, "tkf2-cv-erro")[0];
  assert.equal(caixa.getAttribute("data-estado"), "sem_chave");
  assert.ok(txt(caixa).length > 10);
  umBtn(caixa, "ajustes").click();
  assert.deepEqual(amb.navs[amb.navs.length - 1], ["irAba", "config"]);
});
test("erro modelo_indisponivel: «trocar os modelos» abre a linha dos 3 papéis; cada um abre o seletor do falasIA", async function () {
  var amb = comErro("modelo_indisponivel"), host = amb.abrir(), seletor = [];
  amb.IA.abrirSeletor = function (papel, fn, o) { seletor.push({ papel: papel, plano: simples(o.plano) }); fn(); return {}; };
  umBtn(host, "montar").click();
  await esperar();
  var caixa = cls(host, "tkf2-cv-erro")[0];
  assert.equal(caixa.getAttribute("data-estado"), "modelo_indisponivel");
  var linha = cls(host, "tkf2-cv-modelos-linha")[0];
  assert.equal(linha.hidden, true);
  umBtn(caixa, "modelos-abrir").click();
  assert.equal(linha.hidden, false);
  var papeis = porBtn(linha, "modelo").map(function (b) { return b.getAttribute("data-papel"); });
  assert.deepEqual(papeis, ["grosso", "forte", "juiz"]);
  porBtn(linha, "modelo")[1].click();
  assert.equal(seletor.length, 1);
  assert.equal(seletor[0].papel, "forte");
  assert.ok(seletor[0].plano.material.caracteres > 0, "o seletor recebe o material para mostrar o custo por modelo");
  // o chip «modelos:» abre e fecha a mesma linha
  umBtn(host, "modelos").click();
  assert.equal(linha.hidden, true);
  assert.equal(umBtn(host, "modelos").getAttribute("aria-expanded"), "false");
});
test("erro contexto_excedido: «marque menos falas» + trocar os modelos; ocupado e sem_credito com a mensagem leiga", async function () {
  var amb = comErro("contexto_excedido"), host = amb.abrir();
  umBtn(host, "montar").click();
  await esperar();
  var caixa = cls(host, "tkf2-cv-erro")[0];
  assert.ok(/marque menos falas/.test(txt(caixa)));
  assert.ok(umBtn(caixa, "modelos-abrir"));
  amb = comErro("sem_credito"); host = amb.abrir();
  umBtn(host, "montar").click();
  await esperar();
  caixa = cls(host, "tkf2-cv-erro")[0];
  assert.equal(caixa.getAttribute("data-estado"), "sem_credito");
  assert.ok(umBtn(caixa, "ajustes"));
  // ocupado: outro rodarCli em curso — recusa sem chamar o Python
  amb = montar({ arquivos: arquivosDaFixture(["analise.json", "perguntas-r1.json"], planoMomento1()) });
  host = amb.abrir();
  amb.VIBE.ponte.ocupado = function () { return true; };
  umBtn(host, "montar").click();
  await esperar();
  caixa = cls(host, "tkf2-cv-erro")[0];
  assert.equal(caixa.getAttribute("data-estado"), "ocupado");
  assert.equal(amb.chamadas.length, 0);
});
test("ok:true com estado ≠ pronto = «saiu pela reserva»: a proposta aparece + o motivo", async function () {
  var amb = montar({ arquivos: arquivosDaFixture(["analise.json", "perguntas-r1.json"], planoMomento1()) });
  amb.estadoOk = "sem_credito"; amb.motivoOk = "a conta ficou sem crédito no meio";
  // CONTRATO do narrativa_cli (M3): ok:true + estado ≠ pronto = arquivo gravado pela reserva.
  // Hoje o falasIA.rodarCli (P1) faz ok = (estado === "pronto") e perde o ok:true do RESUMO;
  // aqui o envelope é corrigido como o contrato pede (pendência registrada para o P1).
  var real = amb.IA.rodarCli;
  amb.IA.rodarCli = function () {
    return real.apply(null, arguments).then(function (env) { if (env && env.resumo && env.resumo.ok === true) { env.ok = true; } return env; });
  };
  var host = amb.abrir();
  umBtn(host, "montar").click();
  await esperar();
  assert.equal(cls(host, "tkf2-cv-proposta").length, 1, "a proposta gravada aparece");
  var av = cls(host, "tkf2-cv-aviso")[0];
  assert.ok(av, "aviso da reserva");
  assert.equal(av.getAttribute("data-estado"), "sem_credito");
  assert.ok(/^Saiu pela reserva/.test(txt(av)));
  assert.equal(cls(host, "tkf2-cv-erro").length, 0);
  // o aviso sobrevive a uma remontagem (vem do plano.trabalho)
  amb.UI.desmontar();
  amb.abrir();
  assert.ok(cls(amb.host, "tkf2-cv-aviso")[0]);
});

// ------------------------------------------------------------------ Diretor
test("origem_alvo diretor: linha «alvo vindo do Diretor: m:ss (música m:ss − folga m:ss)» e «regerar com respiros» chama regerarComRespiros", async function () {
  var plano = fix("plano.json"), pd = fix("proposta-diretor.json");
  plano.propostaAtual = 3;
  plano.historico.push({ papel: "ia", tipo: "proposta", rodada: 2, ref: "proposta-3.json" });
  var arquivos = arquivosDaFixture(["analise.json", "perguntas-r1.json", "proposta-1.json", "proposta-2.json"], plano);
  arquivos[DIR + "/proposta-3.json"] = JSON.stringify(pd);
  var amb = montar({ arquivos: arquivos }), host = amb.abrir(), chamou = 0;
  var fmt = amb.UI._fmt, cd = pd.contexto_diretor;
  var linha = cls(host, "tkf2-cv-diretor")[0];
  assert.ok(linha, "a linha do Diretor aparece no cabeçalho");
  assert.equal(txt(cls(linha, "tkf2-cv-diretor-tx")[0]), "alvo vindo do Diretor: " + fmt.mmss(cd.musica_s - cd.folga_s) +
    " (música " + fmt.mmss(cd.musica_s) + " − folga " + fmt.mmss(cd.folga_s) + ")");
  var real = amb.N.regerarComRespiros;
  amb.N.regerarComRespiros = function (e) { chamou++; return real(e); };
  umBtn(linha, "respiros").click();
  assert.equal(chamou, 1);
  await esperar();
  var ch = amb.chamadas.filter(function (c) { return c.args[0] === "montar"; })[0];
  assert.equal(argDe(ch.args, "--alvo-s"), String(Math.round((cd.musica_s - cd.folga_s) * 0.92 * 10) / 10));
  assert.equal(argDe(ch.args, "--contexto-diretor"), "@" + DIR + "/contexto-diretor.json");
});
test("sem Diretor, nada de linha do alvo nem de «regerar com respiros»", function () {
  var amb = comPropostas(), host = amb.abrir();
  assert.equal(cls(host, "tkf2-cv-diretor").length, 0);
  assert.equal(porBtn(host, "respiros").length, 0);
});

// ------------------------------------------------------------------ chips da proposta, sugestões e «por que»
test("chips da proposta: «Mais curto (N s)» e «Mais emoção» viram --pedido; sugestão da IA sem repetir os fixos; «Trocar uma fala…» foca o campo", async function () {
  var amb = comPropostas(), host = amb.abrir(), p2 = fix("proposta-2.json"), N = amb.UI._fmt.alvoCurto(p2.alvo_s);
  var curto = dom.botaoPorTexto(host, "Mais curto (");
  assert.equal(txt(curto), "Mais curto (" + N + " s)");
  curto.click();
  await esperar();
  var ch = amb.chamadas.filter(function (c) { return c.args[0] === "montar"; });
  assert.equal(argDe(ch[0].args, "--pedido"), "versão de " + N + " s");
  assert.equal(argDe(ch[0].args, "--versao"), "3");
  var sugs = porBtn(cls(host, "tkf2-cv-sugs")[0], "pedir").map(function (b) { return b.textContent; });
  var fixos = ["mais emoção", "trocar uma fala"];
  p2.sugestoes.forEach(function (s) {
    var repete = fixos.indexOf(s.rotulo.toLowerCase()) >= 0;
    assert.equal(sugs.indexOf(s.rotulo) >= 0, !repete, s.rotulo);
  });
  dom.botaoPorTexto(host, "Trocar uma fala…").click();
  var entrada = cls(host, "tkf2-cv-campo")[0];
  assert.equal(amb.doc.activeElement, entrada);
  assert.ok(/qual fala trocar/.test(entrada.getAttribute("placeholder")));
  assert.equal(amb.UI.estado().trocando, true);
});
test("«ver por que a IA escolheu cada uma» abre os dados do juiz e as emendas, em palavras", function () {
  var amb = comPropostas(), host = amb.abrir(), p2 = fix("proposta-2.json");
  var b = umBtn(host, "porque");
  assert.equal(b.getAttribute("aria-expanded"), "false");
  b.click();
  var box = cls(host, "tkf2-cv-porque")[0];
  assert.ok(box);
  var linhas = cls(box, "tkf2-cv-porque-l");
  var emendas = p2.emendas.filter(function (e) {
    var ids = p2.blocos.map(function (x) { return x.trechoId; });
    return ids.indexOf(e.de) >= 0 && ids.indexOf(e.para) >= 0;
  });
  assert.equal(linhas.length, p2.blocos.length + emendas.length);
  var j = p2.dados_juiz.filter(function (d) { return d.trecho_id === p2.blocos[0].trechoId && d.parte === p2.blocos[0].parte; })[0];
  assert.ok(txt(linhas[0]).indexOf("se sustenta sozinha " + Math.round(j.autossuficiente * 100) + " %") >= 0, txt(linhas[0]));
  assert.ok(txt(linhas[0]).indexOf("força " + String(j.forca).replace(".", ",")) >= 0);
  assert.ok(/faz sentido 0,80/.test(txt(box)));
  assert.equal(umBtn(host, "porque").getAttribute("aria-expanded"), "true");
  umBtn(host, "porque").click();
  assert.equal(cls(host, "tkf2-cv-porque").length, 0);
});
test("custo «até agora» = custoReal().texto (custos.jsonl filtrado pela narrativa)", function () {
  var linhas = [
    { ferramenta: "falas_narrativa", modelo: "openai/gpt-6-luna", unidade: "usd", valor: 0.012, detalhe: { narrativa: "narrativa-exemplo", etapa: "analisar" } },
    { ferramenta: "narrativa_juiz", modelo: "typesafe/jev-1.13", unidade: "usd", valor: 0.018, detalhe: { narrativa: "narrativa-exemplo", etapa: "juiz" } },
    { ferramenta: "falas_narrativa", modelo: "openai/gpt-6-luna", unidade: "usd", valor: 5, detalhe: { narrativa: "outra", etapa: "analisar" } }
  ].map(function (l) { return JSON.stringify(l); }).join("\n");
  var amb = comPropostas({ custos: linhas }), host = amb.abrir();
  assert.equal(txt(cls(host, "tkf2-cv-custo")[0]), "até agora " + amb.N.custoReal().texto);
  assert.equal(amb.N.custoReal().texto, "US$ 0,03");
  assert.equal(cls(host, "tkf2-cv-custo")[0].title, "gasto de IA nesta conversa");
});

// ------------------------------------------------------------------ integração com a lista (takes-falas.js real)
test("montada pela FALAS: div.tkf2-conversa no topo, miniaturas da lista, foco no card; desmontar solta tudo", function () {
  var amb = comPropostas(), p2 = fix("proposta-2.json");
  amb.montar();                                        // takes-falas._montar → falasNarrativaUI.montar(no, api)
  var no = amb.host.children[0];
  assert.equal(no.className, "tkf2-conversa");
  var sec = cls(no, "tkf2-cv")[0];
  assert.ok(sec, "a conversa mora no nó próprio da FALAS");
  assert.equal(cls(no, "tkf2-cv-proposta").length, 2);
  var bl = cls(no, "tkf2-cv-bl")[cls(no, "tkf2-cv-bl").length - 1];
  var mini = dom.todos(bl).filter(function (x) { return / tkf2-th /.test(" " + x.className + " "); })[0];
  assert.equal(mini.tagName, "BUTTON", "miniatura do takes-falas (clique vai pro quadro)");
  assert.ok(/: ir pro quadro no Premiere$/.test(mini.getAttribute("aria-label")));
  umBtn(bl, "focar").click();
  var alvo = p2.blocos[p2.blocos.length - 1].trechoId;
  var card = dom.todos(amb.host).filter(function (x) { return x.getAttribute && x.getAttribute("data-trecho") === alvo && x.tagName === "ARTICLE"; })[0];
  assert.ok(card && / destaque /.test(" " + card.className + " "), "o card da fala fica realçado na lista");
  amb.T._desmontar();
  assert.equal(amb.UI.estado().montado, false);
});
test("repintura parcial: o campo de texto com foco não é recriado (valor e cursor ficam) quando o motor ou a lista mudam", async function () {
  var amb = comPropostas();
  amb.montar();
  var entrada = cls(amb.host, "tkf2-cv-campo")[0];
  entrada.digitar("abre com a primeira pessoa");
  entrada.setSelectionRange(3, 7);
  var t = amb.trechos()[0];
  amb.N.marcar(t.id, "obrigatoria");                   // evento «marcar» → conversa e lista repintam
  amb.rodarTimers();
  var depois = cls(amb.host, "tkf2-cv-campo")[0];
  assert.equal(depois, entrada, "o mesmo <input>");
  assert.equal(depois.value, "abre com a primeira pessoa");
  assert.equal(amb.doc.activeElement, entrada, "o foco continua no campo");
  assert.equal(entrada.selectionStart, 3);
  // um botão com foco volta a ter foco depois da repintura
  var aprovar = umBtn(amb.host, "aprovar");
  aprovar.focus();
  amb.N.marcar(t.id, null);
  var novo = umBtn(amb.host, "aprovar");
  assert.notEqual(novo, aprovar, "o fio foi repintado");
  assert.equal(amb.doc.activeElement, novo, "e o foco voltou ao botão equivalente");
});

test("opção com trecho_ids reais vira «fala»: miniatura da lista + rótulo + duração; id inventado não ganha miniatura", function () {
  var pg = fix("perguntas-r1.json"), amb0 = montar(), ts = amb0.trechos();
  pg.questions[1].options[0].trecho_ids = [ts[1].id];
  pg.questions[1].options[1].trecho_ids = ["inventado.0000"];
  var arquivos = arquivosDaFixture(["analise.json"], planoMomento1());
  arquivos[DIR + "/perguntas-r1.json"] = JSON.stringify(pg);
  var amb = montar({ arquivos: arquivos }), host = amb.abrir();
  var ops = porBtn(cls(host, "tkf2-cv-perg")[1], "responder");
  assert.ok(/ tkf2-cv-fala /.test(" " + ops[0].className + " "));
  var mini = cls(ops[0], "mini-da-lista")[0];
  assert.ok(mini && mini.tagName === "SPAN" && mini._opts.clicavel === false, "dentro do chip a miniatura é decorativa (sem botão dentro de botão)");
  assert.equal(mini._de.id, ts[1].id);
  assert.equal(cls(ops[0], "tkf2-cv-dur")[0].textContent, amb.UI._fmt.fmtS(ts[1].duracaoAposCortes));
  assert.equal(cls(ops[0], "tkf2-cv-op-rot")[0].textContent, pg.questions[1].options[0].label);
  assert.equal(/ tkf2-cv-fala /.test(" " + ops[1].className + " "), false);
  assert.equal(cls(ops[1], "mini-da-lista").length, 0);
});

test("a FALAS monta a conversa num nó ainda fora do documento e com a lista vazia: pinta assim mesmo e acha as falas no livro", function () {
  var amb = comPropostas(), p2 = fix("proposta-2.json");
  amb.apiFalsa.trechos = function () { return []; };            // a lista ainda não pintou
  amb.apiFalsa.trecho = function () { return null; };
  amb.host.isConnected = false;                                  // o nó entra no documento depois
  amb.abrir();
  assert.equal(txt(cls(amb.host, "tkf2-cv-tit")[0]), "Montar o vídeo");
  assert.equal(cls(amb.host, "tkf2-cv-proposta").length, 2);
  var bls = cls(amb.host, "tkf2-cv-bl"), ult = bls[bls.length - 1];
  assert.equal(cls(ult, "tkf2-cv-d")[0].textContent, amb.UI._fmt.fmtS(p2.blocos[p2.blocos.length - 1].dur_s), "sem ⚠ de fala sumida");
  assert.equal(cls(cls(amb.host, "tkf2-cv-rosto")[0], "mini-da-lista")[0]._de.id !== undefined, true, "o rosto é uma fala do livro");
  assert.ok(txt(umBtn(amb.host, "modelos")).indexOf(amb.IA.rotuloModelos()) > 0);
});
