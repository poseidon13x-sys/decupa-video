"use strict";
/* FALAS 2.0 (25/09) — a lista pelo mockup v3 aprovado (falas-2.html, «lista» e
   «card»): miniatura em todo card (clique → takesAbrirNoSource no trecho exato),
   ordem «mais fortes» pelas notas de falas/melhores.json (e o ranquear_falas_cli.py
   UMA vez por abertura via falasIA.rodarCli), «Melhores (IA) · ~US$», busca por
   pessoa e tema, chips com miniatura e «+N», ★/✕ no falasNarrativa (falso aqui),
   tag «no roteiro», família de retakes com «usar esta» = decidirLote, dobra,
   focarTrecho e o ponto de montagem da conversa. Fixture sintética:
   brain/tests/fixtures/falas/manifesto_lote_v2.json (nada de cliente). */
var test = require("node:test");
var assert = require("node:assert/strict");
var A = require("./_ambiente-falas.js");
var dom = A.dom;

function temClasse(no, nome) { return (" " + String(no.className) + " ").indexOf(" " + nome + " ") >= 0; }
function limpo(no) { return dom.texto(no).replace(/\s+/g, " ").trim(); }
function cards(amb) { return dom.tags(amb.host, "article"); }
function cardDe(amb, id) { return cards(amb).filter(function (c) { return c.getAttribute("data-trecho") === id; })[0] || null; }
function ids(amb) { return cards(amb).map(function (c) { return c.getAttribute("data-trecho"); }); }
function abrirDobra(amb) {
  var d = dom.classe(amb.host, "tkf2-dobra")[0];
  if (d && d.getAttribute("aria-expanded") === "false") { d.click(); }
}
function manV2(mexer) {
  var man = JSON.parse(A.fixture("manifesto_lote_v2.json"));
  if (mexer) { mexer(man); }
  return JSON.stringify(man);
}
/* ambiente com o lote v2; opts.antes(amb) roda antes do montar (fakes, arquivos) */
function v2(opts) {
  opts = opts || {};
  var arquivos = {};
  arquivos[A.MAN] = manV2(opts.mexer);
  var amb = A.ambiente({ comLote: false, arquivos: arquivos, jsxResposta: opts.jsxResposta });
  amb.publicarLote();
  amb.t = amb.trechos();
  if (opts.antes) { opts.antes(amb); }
  if (opts.montar !== false) { amb.montar(); }
  return amb;
}
/* VIBE.falasIA falso: rodarCli grava a chamada e devolve o envelope pedido */
function iaFalsa(amb, resposta) {
  var ia = { chamadas: [], estimativas: [],
    rodarCli: function (script, args, aoLinha, o) { ia.chamadas.push({ script: script, args: args.slice(), opts: o || {} }); return Promise.resolve(resposta || { ok: true, estado: "pronto", custo_usd: 0 }); },
    preferencia: function () { return { grosso: "openai/gpt-6-luna", forte: "anthropic/claude-opus-5.5", juiz: "typesafe/jev-1.13" }; },
    catalogo: function () { return { modelos: [] }; },
    estimar: function (plano) { ia.estimativas.push(plano); return { ok: true, min_usd: 0.01, max_usd: 0.02 }; },
    formatarPreco: function (usd, o) { return (o && o.aprox ? "~" : "") + "US$ " + usd.toFixed(2).replace(".", ","); },
    perfil: function () { return ia.perfilAtual || ""; }
  };
  amb.VIBE.falasIA = ia;
  return ia;
}
/* VIBE.falasNarrativa falso: estados por trechoId + assinantes + proposta atual */
function narrativaFalsa(amb, proposta) {
  var n = { estados: {}, marcas: [], subs: [], proposta: proposta || null,
    estadoDe: function (id) { return n.estados[id] || null; },
    marcar: function (id, e) { n.marcas.push([id, e]); if (e) { n.estados[id] = e; } else { delete n.estados[id]; } n.subs.forEach(function (f) { f(); }); },
    assinar: function (fn) { n.subs.push(fn); return function () { n.subs = n.subs.filter(function (x) { return x !== fn; }); }; },
    propostaAtual: function () { return n.proposta; }
  };
  amb.VIBE.falasNarrativa = n;
  return n;
}
function porSrcIn(amb, src, ini) { return amb.t.filter(function (t) { return t.src === src && Math.abs(t["in"] - ini) < 1e-6; })[0]; }
function melhoresCom(amb, notas, extra) {
  var doc = { schema: 1, impressao: amb.T._impressaoTextos(amb.trechos()), heuristica: {}, ia: {} }, k;
  amb.trechos().forEach(function (t) { doc.heuristica[t.id] = { score: 50, motivo: "fala comum", partes: {} }; });
  for (k in notas) { if (notas.hasOwnProperty(k)) { doc.heuristica[k] = { score: notas[k], motivo: "motivo " + notas[k], partes: {} }; } }
  for (k in (extra || {})) { if (extra.hasOwnProperty(k)) { doc[k] = extra[k]; } }
  amb.fs._por(A.PASTA + "/falas/melhores.json", doc);
  return doc;
}

test("miniatura em todo card: quadro do sprite (4×3, 6º quadro) ou iniciais na cor da pessoa; button com aria-label «ir pro quadro»", function () {
  var amb = v2();
  abrirDobra(amb);
  var todos = cards(amb);
  assert.ok(todos.length >= 5);
  todos.forEach(function (c) {
    var th = c.children[0];
    assert.ok(th.tagName === "BUTTON" && temClasse(th, "tkf2-th") && temClasse(th, "tkf2-th-g"), "miniatura grande em " + c.getAttribute("data-trecho"));
    assert.ok(/ir pro quadro no Premiere$/.test(th.getAttribute("aria-label")), th.getAttribute("aria-label"));
    assert.ok(/^tkf2-cor-\d$/.test(th.className.split(" ").filter(function (x) { return /^tkf2-cor-/.test(x); })[0] || ""), "cor por pessoa");
  });
  var t0 = porSrcIn(amb, "C0101", 3.7), th0 = cardDe(amb, t0.id).children[0];
  assert.ok(temClasse(th0, "tkf2-com-quadro"));
  assert.equal(th0.style.backgroundImage, "url('file:///C:/proj/_decupar/p1/lotes/L1/sprites/fala/C0101_3_7.jpg')");
  assert.equal(th0.style.backgroundSize, "400% 300%");
  assert.equal(th0.textContent, "", "com quadro, sem iniciais por cima");
  assert.ok(/C0101 em 0:03/.test(th0.getAttribute("aria-label")));
  var lap = porSrcIn(amb, "LAPELA", 0.5), thL = cardDe(amb, lap.id).children[0];
  assert.ok(!temClasse(thL, "tkf2-com-quadro"), "áudio sem sprite: placeholder");
  assert.equal(thL.textContent, amb.T._iniciais(lap.pessoa));
  assert.equal(amb.T._iniciais("Pessoa 3"), "P3");
  assert.equal(amb.T._iniciais("Ana · RH"), "AN");
});

test("clique na miniatura → evalJsx('takesAbrirNoSource', [original, in, out]) (o JSX que já existe); ERRO offline vira aviso leigo; sem ponte, só toca a fala", function () {
  var respostas = ["OK aberto no Source com in/out", "ERRO offline: G:/casamento ficticio/cam A/C0101.MP4"], i = 0;
  var amb = v2({ jsxResposta: function () { return respostas[i++]; } });
  var t0 = porSrcIn(amb, "C0101", 3.7);
  cardDe(amb, t0.id).children[0].click();
  assert.deepEqual(A.plano(amb.jsx), [["takesAbrirNoSource", ["G:/casamento ficticio/cam A/C0101.MP4", "3.7", "8.16"]]]);
  return Promise.resolve().then(function () { return Promise.resolve(); }).then(function () {
    assert.deepEqual(amb.toasts[amb.toasts.length - 1], ["no Source Monitor — no trecho desta fala", "ok"]);
    cardDe(amb, t0.id).children[0].click();
    return Promise.resolve().then(function () { return Promise.resolve(); });
  }).then(function () {
    var ult = amb.toasts[amb.toasts.length - 1];
    assert.equal(ult[1], "erro");
    assert.ok(/Não achei o arquivo deste take no disco/.test(ult[0]), ult[0]);
    // sem VIBE.ponte.evalJsx: nenhum JSX; o clique toca a fala (aqui sem Audio → aviso do editor)
    var amb2 = v2();
    delete amb2.VIBE.ponte.evalJsx;
    cardDe(amb2, t0.id).children[0].click();
    assert.equal(amb2.jsx.length, 0);
    assert.ok(amb2.toasts.some(function (x) { return /ouvir este trecho/.test(x[0]); }), JSON.stringify(amb2.toasts));
  });
});

test("ordem «mais fortes» = notas do falas/melhores.json (ia › heurística); nota ≥ 85 acende .forte; title diz a fonte", function () {
  var amb = v2({ montar: false });
  var t3 = porSrcIn(amb, "C0102", 2.7), t4 = porSrcIn(amb, "C0102", 11.7), t0 = porSrcIn(amb, "C0101", 3.7);
  var notas = {}; notas[t3.id] = 91; notas[t4.id] = 72;
  var ia = {}; ia[t0.id] = { score: 94, motivo: "abre bem", h: "x", modelo: "openai/gpt-6-luna" };
  melhoresCom(amb, notas, { ia: ia });
  amb.montar();
  assert.equal(amb.T.estado().ordenar, "fortes");
  assert.deepEqual(ids(amb).slice(0, 3), [t0.id, t3.id, t4.id]);
  var n0 = dom.classe(cardDe(amb, t0.id), "tkf2-nota")[0], n4 = dom.classe(cardDe(amb, t4.id), "tkf2-nota")[0];
  assert.equal(n0.textContent, "94");
  assert.ok(temClasse(n0, "forte") && temClasse(n0, "ia"));
  assert.ok(/nota 94 de 100 · da IA · abre bem/.test(n0.title), n0.title);
  assert.ok(!temClasse(n4, "forte"));
  assert.ok(/heurística/.test(n4.title));
  // cronológica volta à ordem do material
  var sel = dom.tags(amb.host, "select")[0];
  sel.value = "cronologica"; sel.disparar("change");
  assert.equal(ids(amb)[0], t0.id);
  assert.equal(ids(amb)[1], porSrcIn(amb, "C0101", 21.7).id, "a versão 1 do retake fica atrás da melhor (inline)");
});

test("notas ausentes ou velhas → UMA chamada ao ranquear_falas_cli.py (--pasta, sem --ia) por abertura; impressão atual → nenhuma; a impressão é a do Python", function () {
  // paridade: brain/falas/heuristica.py::impressao_textos(...) = "7a528b96" para estas três linhas
  var amb0 = v2({ montar: false });
  assert.equal(amb0.T._impressaoTextos([{ id: "b.2", textoEfetivo: "Olá, tudo bem?" }, { id: "a.1", textoEfetivo: "ação é já" }, { id: "c", textoEfetivo: "" }]), "7a528b96");
  var ia;
  var amb = v2({ antes: function (a) { ia = iaFalsa(a); } });
  assert.equal(ia.chamadas.length, 0, "o primeiro paint não espera o motor");
  amb.rodarTimers();
  assert.equal(ia.chamadas.length, 1);
  assert.ok(/\/falas\/ranquear_falas_cli\.py$/.test(ia.chamadas[0].script) || ia.chamadas[0].script === "falas/ranquear_falas_cli.py", ia.chamadas[0].script);
  assert.deepEqual(A.plano(ia.chamadas[0].args), ["--pasta", A.PASTA]);
  assert.equal(ia.chamadas[0].opts.silencioso, true, "a heurística roda em silêncio");
  amb.T._pintar(); amb.rodarTimers();
  assert.equal(ia.chamadas.length, 1, "uma vez por abertura");
  amb.montar(); amb.rodarTimers();
  assert.equal(ia.chamadas.length, 2, "abertura nova, notas ainda velhas: roda de novo");
  melhoresCom(amb, {});
  amb.montar(); amb.rodarTimers();
  assert.equal(ia.chamadas.length, 2, "impressão bate e toda nota existe: nada roda");
  var doc = amb.fs._json(A.PASTA + "/falas/melhores.json");
  delete doc.heuristica[amb.t[0].id];
  amb.fs._por(A.PASTA + "/falas/melhores.json", doc);
  amb.montar(); amb.rodarTimers();
  assert.equal(ia.chamadas.length, 3, "falta a nota de um trecho: roda");
  // escopo de acervo vai como --acervo (e acervo sem trechos não chama nada)
  var arquivos = {}; arquivos[A.MAN] = manV2();
  var amb2 = A.ambiente({ comLote: false, arquivos: arquivos }), ia2 = iaFalsa(amb2);
  amb2.L.publicar({ tipo: "acervo", manifesto: A.MAN, acervo: "noivos", rotulo: "noivos" });
  amb2.T.abrirEm({ acervo: "noivos" }); amb2.montar(); amb2.rodarTimers();
  assert.equal(ia2.chamadas.length, 1);
  assert.deepEqual(A.plano(ia2.chamadas[0].args), ["--pasta", A.PASTA, "--acervo", "noivos"]);
  amb2.T.abrirEm({ acervo: "outro" }); amb2.montar(); amb2.rodarTimers();
  assert.equal(ia2.chamadas.length, 1, "acervo sem trechos: nada a notar");
});

test("«Melhores (IA) · ~US$ x» no menu de ordem → ranquear_falas_cli.py --ia --modelo <grosso>; custo estimado pelo falasIA.estimar; resultado nas notas", function () {
  var ia, amb = v2({ antes: function (a) { ia = iaFalsa(a, { ok: true, estado: "pronto", custo_usd: 0.013 }); melhoresCom(a, {}); } });
  amb.rodarTimers();
  assert.equal(ia.chamadas.length, 0);
  var sel = dom.tags(amb.host, "select")[0], item = sel.children[sel.children.length - 1];
  assert.equal(item.value, "ia");
  assert.equal(item.textContent, "Melhores (IA) · ~US$ 0,02");
  assert.deepEqual(A.plano(ia.estimativas[0].etapas), ["analisar"]);
  assert.equal(ia.estimativas[0].modelos.grosso, "openai/gpt-6-luna");
  assert.ok(ia.estimativas[0].material.caracteres > 0);
  sel.value = "ia"; sel.disparar("change");
  assert.equal(ia.chamadas.length, 1);
  assert.deepEqual(A.plano(ia.chamadas[0].args), ["--pasta", A.PASTA, "--ia", "--modelo", "openai/gpt-6-luna"]);
  assert.equal(amb.T.estado().ordenar, "fortes", "o item não é uma ordem: a lista fica em «mais fortes»");
  assert.ok(dom.texto(amb.host).indexOf("pedindo as notas da IA…") >= 0);
  sel = dom.tags(amb.host, "select")[0];
  assert.equal(sel.children[sel.children.length - 1].disabled, true, "enquanto roda, o item fica apagado");
  // o motor gravou a nota da IA: a próxima repintura mostra
  var doc = amb.fs._json(A.PASTA + "/falas/melhores.json"), t5 = porSrcIn(amb, "LAPELA", 0.5);
  doc.ia[t5.id] = { score: 97, motivo: "fecha o vídeo", h: "x", modelo: "openai/gpt-6-luna" };
  amb.fs._por(A.PASTA + "/falas/melhores.json", doc);
  return Promise.resolve().then(function () {
    amb.rodarTimers();
    assert.ok(amb.toasts.some(function (x) { return x[1] === "ok" && /Notas da IA prontas \(US\$ 0,01\)/.test(x[0]); }), JSON.stringify(amb.toasts));
    assert.equal(ids(amb)[0], t5.id);
    assert.equal(dom.classe(cardDe(amb, t5.id), "tkf2-nota")[0].textContent, "97");
    assert.equal(amb.T.estado().ranque.estado, "pronto");
  });
});

test("busca acha por palavra, por pessoa e por TEMA (falas/resumo.json por pessoa + falasNarrativa.analise().temas)", function () {
  var amb = v2({ montar: false });
  var t3 = porSrcIn(amb, "C0102", 2.7), t2 = porSrcIn(amb, "C0101", 21.7), resumo = { schema: 1, porPessoa: {}, porArquivo: {} };
  resumo.porPessoa[t3.pessoaId] = { nome: t3.pessoa, resumo: "", topicos: ["Jeito decidido"], citacoes: [] };
  amb.fs._por(A.PASTA + "/falas/resumo.json", resumo);
  var n = narrativaFalsa(amb);
  n.analise = function () { return { temas: [{ tema: "Viagem inesquecível", trechoIds: [t2.id] }] }; };
  amb.montar();
  var busca = dom.classe(amb.host, "tkf-busca")[0];
  busca.value = "decidido"; busca.disparar("change");
  assert.deepEqual(ids(amb).sort(), A.plano(amb.t.filter(function (t) { return t.pessoaId === t3.pessoaId; }).map(function (t) { return t.id; })).sort(),
    "o tópico da pessoa acha todas as falas dela");
  busca = dom.classe(amb.host, "tkf-busca")[0];
  busca.value = "INESQUECIVEL"; busca.disparar("change");
  assert.deepEqual(ids(amb), [t2.id], "tema da análise da conversa, sem acento e sem caixa");
  busca = dom.classe(amb.host, "tkf-busca")[0];
  busca.value = "faculdade"; busca.disparar("change");
  assert.deepEqual(ids(amb), [porSrcIn(amb, "C0101", 3.7).id], "palavra do texto");
  busca = dom.classe(amb.host, "tkf-busca")[0];
  busca.value = "lapela"; busca.disparar("change");
  assert.deepEqual(ids(amb), [porSrcIn(amb, "LAPELA", 0.5).id], "nome do arquivo");
});

test("chips de pessoa: «todas N», 5 pessoas com miniatura (sprite) ou iniciais, «+N» abre o resto; clique filtra e acende aria-pressed", function () {
  var amb = v2({ mexer: function (man) { man.takes.forEach(function (t, i) { t.falante = "SPEAKER_0" + i; }); } });
  var grupo = dom.classe(amb.host, "tkf2-pessoas")[0], chips = dom.classe(grupo, "tkf2-pes");
  assert.equal(grupo.getAttribute("aria-label"), "filtrar por pessoa");
  assert.equal(limpo(chips[0]), "todas 6");
  assert.equal(chips.length, 7, "todas + 5 + «+1»");
  var mais = chips[6];
  assert.equal(limpo(mais), "+1");
  assert.equal(mais.getAttribute("aria-label"), "mais 1 pessoa");
  var comQuadro = dom.classe(grupo, "tkf2-av").filter(function (a) { return temClasse(a, "tkf2-com-quadro"); });
  assert.ok(comQuadro.length >= 4, "as pessoas com vídeo mostram o quadro do take");
  assert.ok(/sprites\/fala\//.test(comQuadro[0].style.backgroundImage));
  mais.click();
  chips = dom.classe(dom.classe(amb.host, "tkf2-pessoas")[0], "tkf2-pes");
  assert.equal(chips.length, 8, "todas + 6 + «menos»");
  var lap = porSrcIn(amb, "LAPELA", 0.5), chipLap = chips.filter(function (c) { return c.title.indexOf("LAPELA.wav") >= 0; })[0];
  assert.equal(limpo(dom.classe(chipLap, "tkf2-av")[0]), amb.T._iniciais(lap.pessoa), "sem sprite: iniciais");
  chipLap.click();
  assert.deepEqual(ids(amb), [lap.id]);
  chips = dom.classe(dom.classe(amb.host, "tkf2-pessoas")[0], "tkf2-pes");
  assert.equal(chips.filter(function (c) { return c.getAttribute("aria-pressed") === "true"; }).length, 1);
  assert.equal(chips[0].getAttribute("aria-pressed"), "false");
});

test("★ obrigatória / ✕ fora escrevem no falasNarrativa (falso) e se excluem; o card ganha .obrig/.fora; sem o módulo, somem", function () {
  var n, amb = v2({ antes: function (a) { n = narrativaFalsa(a); } });
  var t0 = porSrcIn(amb, "C0101", 3.7), c = cardDe(amb, t0.id);
  var ob = dom.classe(c, "tkf2-ob")[0], fo = dom.classe(c, "tkf2-fo")[0];
  assert.equal(limpo(ob), "★ obrigatória"); assert.equal(limpo(fo), "✕ fora");
  assert.equal(ob.getAttribute("aria-pressed"), "false");
  ob.click(); amb.rodarTimers();
  assert.deepEqual(A.plano(n.marcas), [[t0.id, "obrigatoria"]]);
  c = cardDe(amb, t0.id);
  assert.ok(temClasse(c, "obrig") && !temClasse(c, "fora"));
  assert.equal(dom.classe(c, "tkf2-ob")[0].getAttribute("aria-pressed"), "true");
  dom.classe(c, "tkf2-fo")[0].click(); amb.rodarTimers();
  assert.deepEqual(A.plano(n.marcas[1]), [t0.id, "fora"]);
  c = cardDe(amb, t0.id);
  assert.ok(temClasse(c, "fora") && !temClasse(c, "obrig"), "✕ troca a marca (o módulo guarda uma por trecho)");
  assert.equal(dom.classe(c, "tkf2-ob")[0].getAttribute("aria-pressed"), "false");
  dom.classe(c, "tkf2-fo")[0].click(); amb.rodarTimers();
  assert.deepEqual(A.plano(n.marcas[2]), [t0.id, null], "clicar de novo desmarca");
  assert.ok(!temClasse(cardDe(amb, t0.id), "fora"));
  // a assinatura do falasNarrativa repinta a lista (marca vinda da conversa)
  n.marcar(porSrcIn(amb, "C0102", 2.7).id, "obrigatoria"); amb.rodarTimers();
  assert.ok(temClasse(cardDe(amb, porSrcIn(amb, "C0102", 2.7).id), "obrig"));
  amb.T._desmontar();
  assert.equal(n.subs.length, 0, "desmontar solta a assinatura");
  var amb2 = v2();
  assert.equal(dom.classe(amb2.host, "tkf2-ob").length + dom.classe(amb2.host, "tkf2-fo").length, 0, "sem VIBE.falasNarrativa, sem ★/✕ e sem erro");
  assert.equal(amb2.T.estado().narrativa, false);
});

test("proposta atual do falasNarrativa: tag «no roteiro · n», card .no-roteiro, lista marca as da proposta e dobra «+ N falas · mostrar todas»", function () {
  var amb = v2({ montar: false });
  var t3 = porSrcIn(amb, "C0102", 2.7), t0 = porSrcIn(amb, "C0101", 3.7);
  narrativaFalsa(amb, { n: 1, blocos: [{ ordem: 1, trechoId: t3.id }, { ordem: 2, trecho_id: t0.id }] });
  amb.montar();
  assert.deepEqual(ids(amb), [t3.id, t0.id], "só as da proposta, na ordem dela");
  var c3 = cardDe(amb, t3.id);
  assert.ok(temClasse(c3, "no-roteiro"));
  assert.equal(limpo(dom.classe(c3, "tkf2-tag-rot")[0]), "no roteiro · 1");
  assert.equal(limpo(dom.classe(cardDe(amb, t0.id), "tkf2-tag-rot")[0]), "no roteiro · 2");
  assert.equal(dom.classe(amb.host, "tkf-conta")[0].textContent, "as 2 da proposta ficam marcadas na lista");
  var d = dom.classe(amb.host, "tkf2-dobra")[0];
  assert.equal(limpo(d), "▸ + 3 falas mostrar todas");
  d.click();
  assert.equal(cards(amb).length, 5, "abertas: as outras 3 (a versão 1 do retake fica inline)");
  assert.equal(limpo(dom.classe(amb.host, "tkf2-dobra")[0]), "▾ + 3 falas esconder");
  assert.equal(dom.classe(amb.host, "tkf2-tag-rot").length, 2);
});

test("retake: «dita 2 vezes · esta é a melhor (motivo) · ver a outra» → versão inline com miniatura; «usar esta» = UMA decidirLote (escolhida herda a posição)", function () {
  var amb = v2({ montar: false }), lotes = [], original = amb.L.decidirLote;
  amb.L.decidirLote = function (itens, pasta) { lotes.push(JSON.parse(JSON.stringify(itens))); return original(itens, pasta); };
  var v1 = porSrcIn(amb, "C0101", 13.7), v2m = porSrcIn(amb, "C0101", 21.7), t0 = porSrcIn(amb, "C0101", 3.7);
  amb.L.reordenar([t0.id, v2m.id]);
  amb.montar();
  assert.equal(cardDe(amb, v1.id), null, "a versão que o motor não escolheu não vira card");
  var c = cardDe(amb, v2m.id), ctx = dom.classe(c, "tkf2-ctx")[0];
  assert.equal(limpo(ctx), "dita 2 vezes · esta é a melhor (completa e fluente) ver a outra");
  dom.botaoPorTexto(ctx, "ver a outra").click();
  c = cardDe(amb, v2m.id);
  var linha = dom.classe(c, "tkf2-var")[0];
  assert.equal(linha.getAttribute("data-trecho"), v1.id);
  assert.equal(dom.classe(linha, "tkf2-th").length, 1, "miniatura também na versão");
  assert.ok(limpo(linha).indexOf("versão 1") >= 0 && limpo(linha).indexOf("frase incompleta (recomeço)") >= 0, limpo(linha));
  assert.ok(dom.botaoPorTexto(c, "esconder as outras"));
  dom.botaoPorTexto(linha, "usar esta").click();
  assert.equal(lotes.length, 1, "uma transação só");
  assert.deepEqual(lotes[0].map(function (i) { return [i.id, i.patch]; }), [[v1.id, { escolhido: true, ordem: 1 }], [v2m.id, { escolhido: false }]]);
  amb.rodarTimers();
  assert.deepEqual(A.plano(amb.L.escolhidos().map(function (t) { return t.id; })), [t0.id, v1.id], "a versão nova fica no lugar da antiga no rodapé");
  assert.ok(cardDe(amb, v1.id), "agora a escolhida é o card da família");
  assert.equal(cardDe(amb, v2m.id), null);
  assert.ok(limpo(dom.classe(cardDe(amb, v1.id), "tkf2-ctx")[0]).indexOf("dita 2 vezes · você escolheu esta") === 0);
});

test("dobra «+ N falas fortes · N em dúvida · N descartada · mostrar»: 5 fortes antes dela; aberta, fica no lugar com faixas «em dúvida»/«descartadas»", function () {
  var amb = v2({ mexer: function (man) {
    var base = man.takes[4];
    [["Frase extra de teste um.", "ouro", 30], ["Frase extra de teste dois.", "ouro", 40], ["Pergunta de quem filmava?", "duvida", 50], ["Tentativa cortada", "lixo", 60]].forEach(function (x) {
      var t = JSON.parse(JSON.stringify(base));
      t.texto = x[0]; t.pilha = x[1]; t["in"] = x[2]; t.out = x[2] + 3; t.preview_in = x[2]; t.preview_out = x[2] + 3; t.palavras = []; t.unidades = [];
      man.takes.push(t);
    });
  } });
  assert.equal(cards(amb).length, 5, "LIMITE_FORTES = 5 (mockup)");
  var d = dom.classe(amb.host, "tkf2-dobra")[0];
  assert.equal(d.getAttribute("aria-expanded"), "false");
  assert.equal(limpo(d), "▸ + 2 falas fortes · 1 em dúvida · 1 descartada mostrar");
  assert.equal(dom.tags(d, "b")[0].textContent, "+ 2 falas fortes");
  d.click();
  assert.equal(cards(amb).length, 9);
  d = dom.classe(amb.host, "tkf2-dobra")[0];
  assert.equal(d.getAttribute("aria-expanded"), "true");
  assert.ok(limpo(d).indexOf("esconder") >= 0);
  var secs = dom.classe(amb.host, "tkf2-sec-cat").map(limpo);
  assert.deepEqual(secs, ["em dúvida", "descartadas (perguntas e tentativas)"]);
  assert.equal(amb.T.estado().lista.dobra.fortes, 2);
  d.click();
  assert.equal(cards(amb).length, 5);
  // com filtro, as fortes aparecem todas (a dobra guarda só dúvida e descartadas)
  var busca = dom.classe(amb.host, "tkf-busca")[0];
  busca.value = "frase"; busca.disparar("change");
  assert.equal(cards(amb).length, 2);
});

test("focarTrecho: realça e rola até o card, abre a família de retake; fora da tela, abre a FALAS nele (abrirEm)", function () {
  var amb = v2();
  var v1 = porSrcIn(amb, "C0101", 13.7), t4 = porSrcIn(amb, "C0102", 11.7);
  assert.equal(amb.T.focarTrecho(t4.id), true);
  var c = cardDe(amb, t4.id);
  assert.ok(temClasse(c, "destaque") && c._rolou === true);
  assert.equal(amb.T.focarTrecho(v1.id), true, "a versão escondida da família também é achável");
  var linha = dom.classe(amb.host, "tkf2-var").filter(function (x) { return x.getAttribute("data-trecho") === v1.id; })[0];
  assert.ok(linha && linha._rolou === true);
  // busca que esconde o trecho é limpa para ele aparecer
  var busca = dom.classe(amb.host, "tkf-busca")[0];
  busca.value = "lapela"; busca.disparar("change");
  assert.equal(amb.T.focarTrecho(t4.id), true);
  assert.equal(amb.T.estado().filtros.busca, "");
  amb.T._desmontar();
  assert.equal(amb.T.focarTrecho(t4.id), false);
  assert.deepEqual(A.plano(amb.aberturas[amb.aberturas.length - 1]), ["falas", { trechoId: t4.id }]);
});

test("ponto de montagem da conversa: VIBE.falasNarrativaUI.montar(div.tkf2-conversa, api) no topo, nó que a repintura da lista não recria; sem o módulo, nada", function () {
  var chamadas = [], api = null, desmontou = 0;
  var amb = v2({ antes: function (a) {
    a.VIBE.falasNarrativaUI = {
      montar: function (host, x) { chamadas.push(host); api = x; host.appendChild(a.doc.createElement("input")); },
      desmontar: function () { desmontou++; }
    };
  } });
  assert.equal(chamadas.length, 1);
  var no = amb.host.children[0];
  assert.ok(temClasse(no, "tkf2-conversa") && no === chamadas[0], "a conversa é o 1º filho do host");
  assert.ok(temClasse(amb.host.children[1], "tkf2"), "a lista vem embaixo");
  amb.T._pintar(); amb.L.decidir(amb.t[0].id, { favorito: true }); amb.L._flush(); amb.rodarTimers();
  assert.equal(amb.host.children[0], no, "repintar a lista não recria a conversa");
  assert.equal(chamadas.length, 1, "montar uma vez por montagem");
  ["focarTrecho", "abrirEm", "miniatura", "irParaQuadro", "ouvir", "trechos", "visiveis", "trecho", "pessoas", "escopo", "repintar", "trocar"].forEach(function (k) {
    assert.equal(typeof api[k], "function", "api." + k);
  });
  assert.equal(api.escopo().pasta, A.PASTA);
  assert.equal(api.trechos().length, amb.t.length);
  var mini = api.miniatura({ trechoId: amb.t[0].id }, { tamanho: "p" });
  assert.ok(temClasse(mini, "tkf2-th") && temClasse(mini, "tkf2-th-p") && mini.tagName === "BUTTON");
  assert.equal(api.miniatura(amb.t[0], { clicavel: false }).tagName, "SPAN");
  assert.equal(api.focarTrecho(amb.t[3].id), true);
  assert.equal(amb.T.estado().conversa, true);
  amb.T._desmontar();
  assert.equal(desmontou, 1);
  var amb2 = v2();
  assert.equal(dom.classe(amb2.host, "tkf2-conversa").length, 0);
  assert.equal(amb2.T.estado().conversa, false);
});

test("ES5 da casa e o inventário do runtime: o .py do ranquear está colado na palavra BRAIN; nada de rodarPython( direto", function () {
  var fs = require("node:fs"), path = require("node:path"), raiz = require("./_carregar-vibe.js");
  var src = fs.readFileSync(path.join(raiz.V4, "takes-falas.js"), "utf8"), i = src.indexOf('"/falas/ranquear_falas_cli.py"');
  assert.ok(i > 0);
  assert.ok(src.slice(Math.max(0, i - 180), i).indexOf("BRAIN") >= 0, "BRAIN a até 180 caracteres do literal");
  assert.equal(src.indexOf("rodarPython("), -1, "o único rodarPython dos módulos novos é o do falasIA.rodarCli");
  ["=>", "const ", "let ", "class ", "`", "Object.assign", ".includes(", "startsWith", "Array.from", "finally"].forEach(function (p) {
    assert.equal(src.indexOf(p), -1, "ES5 estrito: achou " + p);
  });
});

test("tag «recuperada» (pilha ouro que o motor antigo descartou) com a linha de contexto; sem o sinal, nada", function () {
  var amb = v2({ mexer: function (man) { man.takes[3].motivo_pilha = "recuperada: cortou no meio"; } });
  var t3 = porSrcIn(amb, "C0102", 2.7), c = cardDe(amb, t3.id);
  assert.equal(limpo(dom.classe(c, "tkf2-tag-rec")[0]), "recuperada");
  assert.equal(limpo(dom.classe(c, "tkf2-ctx")[0]), "o motor antigo tinha descartado (cortou no meio)");
  assert.equal(dom.classe(amb.host, "tkf2-tag-rec").length, 1, "motivo «unica»/«vencedora» não vira recuperada");
});

test("take EM PÉ (regra wp11): a miniatura mostra o quadro inteiro — .tkf2-vert + span.tkf2-quadro na proporção real, sem esticar; o deitado continua cobrindo a caixa", function () {
  // C0102 gravado em pé: a resolução EXIBIDA do manifesto diz 1080×1920
  var amb = v2({ mexer: function (man) {
    var k;
    for (k in man.resolucoes) { if (/C0102/.test(k)) { man.resolucoes[k] = [1080, 1920]; man.orientacoes[k] = "retrato"; } }
  } });
  var em = porSrcIn(amb, "C0102", 2.7), deitado = porSrcIn(amb, "C0101", 3.7), lap = porSrcIn(amb, "LAPELA", 0.5);
  var th = cardDe(amb, em.id).children[0];
  assert.ok(temClasse(th, "tkf2-vert") && temClasse(th, "tkf2-th-g"), th.className);
  assert.equal(th.getAttribute("data-orientacao"), "vertical");
  assert.ok(!temClasse(th, "tkf2-com-quadro") && !th.style.backgroundImage, "a caixa não recebe o sprite (seria esticado)");
  var q = th.children[0];
  assert.ok(temClasse(q, "tkf2-quadro") && temClasse(q, "tkf2-com-quadro"));
  assert.equal(q.style.aspectRatio, "1080 / 1920");
  assert.ok(/sprites\/fala\/C0102_2_7\.jpg/.test(q.style.backgroundImage));
  var thD = cardDe(amb, deitado.id).children[0];
  assert.ok(!temClasse(thD, "tkf2-vert"));
  assert.equal(thD.getAttribute("data-orientacao"), "horizontal");
  assert.equal(thD.children.length, 0, "deitado: sem caixa interna");
  assert.equal(thD.style.backgroundSize, "400% 300%");
  assert.ok(!temClasse(cardDe(amb, lap.id).children[0], "tkf2-vert"));
  // os 3 tamanhos da api (P3/P5) e o chip da pessoa seguem a mesma regra
  var api = null;
  var amb2 = v2({ mexer: function (man) { var k; for (k in man.resolucoes) { if (/C0102/.test(k)) { man.resolucoes[k] = [1080, 1920]; } } },
    antes: function (a) { a.VIBE.falasNarrativaUI = { montar: function (h, x) { api = x; }, desmontar: function () {} }; } });
  ["g", "m", "p"].forEach(function (tam) {
    var m = api.miniatura({ trechoId: em.id }, { tamanho: tam });
    assert.ok(temClasse(m, "tkf2-vert") && temClasse(m, "tkf2-th-" + tam) && temClasse(m.children[0], "tkf2-quadro"), tam);
    assert.ok(!temClasse(api.miniatura({ trechoId: deitado.id }, { tamanho: tam }), "tkf2-vert"), tam);
  });
  var chip = dom.classe(dom.classe(amb2.host, "tkf2-pessoas")[0], "tkf2-pes").filter(function (c) { return c.title.indexOf("C0102") >= 0; })[0];
  assert.ok(temClasse(dom.classe(chip, "tkf2-av")[0], "tkf2-vert"), "avatar do chip também sem esticar");
});

test("em pé sem sprite (placeholder) e sem resolução no manifesto: iniciais dentro da caixa em pé; orientação medida pela célula do sprite (3W/4H) refaz no lugar", function () {
  // placeholder: sem sprite, com a resolução em pé → iniciais no span.tkf2-quadro
  var amb = v2({ mexer: function (man) {
    var k;
    man.takes[3].sprite = "";
    for (k in man.resolucoes) { if (/C0102/.test(k)) { man.resolucoes[k] = { largura: 720, altura: 1280 }; } }
  } });
  var em = porSrcIn(amb, "C0102", 2.7), th = cardDe(amb, em.id).children[0];
  assert.ok(temClasse(th, "tkf2-vert"));
  assert.equal(th.children[0].textContent, amb.T._iniciais(em.pessoa));
  assert.equal(th.children[0].style.aspectRatio, "720 / 1280");
  // sem resolução: o sprite é medido (Image do navegador) e a miniatura em pé é refeita
  var amb2 = v2({ mexer: function (man) { delete man.resolucoes; delete man.orientacoes; },
    antes: function (a) {
      a.window.Image = function () {
        var img = this;
        Object.defineProperty(img, "src", { set: function (u) {
          // mosaico 4×3 de células 1080×1920 (em pé) para C0102; 3840×2160 (deitado) no resto
          if (/C0102/.test(u)) { img.naturalWidth = 1080 * 4; img.naturalHeight = 1920 * 3; } else { img.naturalWidth = 3840 * 4; img.naturalHeight = 2160 * 3; }
          img.onload();
        } });
      };
    } });
  var em2 = porSrcIn(amb2, "C0102", 2.7), th2 = cardDe(amb2, em2.id).children[0];
  assert.ok(temClasse(th2, "tkf2-vert"), "a medida da célula (1080×1920) virou em pé");
  assert.equal(th2.getAttribute("data-orientacao"), "vertical");
  assert.ok(!temClasse(cardDe(amb2, porSrcIn(amb2, "C0101", 3.7).id).children[0], "tkf2-vert"));
});
