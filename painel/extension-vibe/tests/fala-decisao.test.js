"use strict";
/* FALAS — mutações sobre {take, decisao} (spec 2026-08-26 D4): a decisão vive
   no livro, o manifesto não é tocado. aplicarDecisao projeta; as formas antigas
   (manifesto, iTake, …) continuam como wrappers até a F2. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var raiz = require("./_carregar-vibe.js");
var CASOS = path.join(raiz.RAIZ, "brain", "tests", "casos_runs_fala.json");

function F() { return raiz.carregarVibe(["fala.js"]).VIBE.falaCompleta; }
function plano(v) { return JSON.parse(JSON.stringify(v)); }

function takeBase() {
  return { "in": 10, out: 14, texto: "a éé b c", palavras: [
    { word: "a", start: 10.0, end: 10.4 },
    { word: "éé", start: 10.6, end: 11.0, vicio: true },
    { word: "b", start: 11.2, end: 11.6 },
    { word: "c", start: 12.4, end: 12.8 }
  ], pausas: [{ start: 11.6, end: 12.4, dur: 0.8, classe: "respiro", cortada: false }] };
}

test("aplicarDecisao devolve cópia com fora/cortada aplicadas (por i+word, fallback word+Δstart, pausa ±0,05)", function () {
  var f = F(), take = takeBase(), antes = JSON.stringify(take);
  var p = f.aplicarDecisao(take, { palavrasFora: [{ i: 1, word: "éé", start: 10.6 }],
    pausasCortadas: [{ start: 11.63, end: 12.36 }] });
  assert.equal(p.palavras[1].fora, true);
  assert.equal(p.pausas[0].cortada, true);
  assert.equal(JSON.stringify(take), antes, "o take de entrada não muda");
  // índice andou: vale a palavra de mesmo texto a ≤ 0,3 s
  p = f.aplicarDecisao(take, { palavrasFora: [{ i: 0, word: "b", start: 11.0 }] });
  assert.equal(p.palavras[2].fora, true);
  assert.equal(p.palavras[0].fora, undefined);
  // longe demais: não reaplica; pausa fora da tolerância idem
  p = f.aplicarDecisao(take, { palavrasFora: [{ i: 0, word: "b", start: 13.0 }],
    pausasCortadas: [{ start: 11.7, end: 12.4 }] });
  assert.ok(!p.palavras.some(function (w) { return w.fora; }));
  assert.equal(p.pausas[0].cortada, false);
  // decisão vazia limpa riscos que vieram no take (a decisão é a verdade)
  var sujo = takeBase(); sujo.palavras[0].fora = true; sujo.pausas[0].cortada = true;
  p = f.aplicarDecisao(sujo, {});
  assert.equal(p.palavras[0].fora, undefined);
  assert.equal(p.pausas[0].cortada, false);
});

test("decisaoDoTake lê fora/cortada que já existem (migração única)", function () {
  var f = F(), sujo = takeBase(); sujo.palavras[1].fora = true; sujo.pausas[0].cortada = true;
  assert.deepEqual(plano(f.decisaoDoTake(sujo)), {
    palavrasFora: [{ i: 1, word: "éé", start: 10.6 }],
    pausasCortadas: [{ start: 11.6, end: 12.4 }] });
  assert.deepEqual(plano(f.decisaoDoTake(takeBase())), { palavrasFora: [], pausasCortadas: [] });
});

test("alternarPalavraFora / alternarPausaCortada sobre a decisão devolvem só o patch", function () {
  var f = F(), take = takeBase();
  var patch = f.alternarPalavraFora({}, 1, take.palavras[1]);
  assert.deepEqual(plano(patch), { palavrasFora: [{ i: 1, word: "éé", start: 10.6 }] });
  var d = { palavrasFora: patch.palavrasFora, escolhido: true };
  patch = f.alternarPalavraFora(d, 1, take.palavras[1]);
  assert.deepEqual(plano(patch), { palavrasFora: [] }, "liga/desliga");
  assert.equal(d.escolhido, true, "o patch não carrega nem apaga outras chaves");
  patch = f.alternarPausaCortada({}, take.pausas[0]);
  assert.deepEqual(plano(patch), { pausasCortadas: [{ start: 11.6, end: 12.4 }] });
  patch = f.alternarPausaCortada({ pausasCortadas: patch.pausasCortadas }, { start: 11.62, end: 12.41 });
  assert.deepEqual(plano(patch), { pausasCortadas: [] }, "tolerância de 0,05 no desligar");
});

test("riscarVicios e cortarRespiros sobre {take, decisao}", function () {
  var f = F(), take = takeBase();
  var d = { palavrasFora: [{ i: 3, word: "c", start: 12.4 }] };
  var patch = f.riscarVicios(take, d, true);
  assert.deepEqual(plano(patch.palavrasFora), [{ i: 3, word: "c", start: 12.4 }, { i: 1, word: "éé", start: 10.6 }],
    "liga só os vícios e mantém o que o editor riscou à mão");
  patch = f.riscarVicios(take, { palavrasFora: patch.palavrasFora }, false);
  assert.deepEqual(plano(patch.palavrasFora), [{ i: 3, word: "c", start: 12.4 }], "desliga só os vícios");
  patch = f.cortarRespiros(take, {}, true);
  assert.deepEqual(plano(patch), { pausasCortadas: [{ start: 11.6, end: 12.4 }] });
  patch = f.cortarRespiros(take, { pausasCortadas: patch.pausasCortadas }, false);
  assert.deepEqual(plano(patch), { pausasCortadas: [] });
});

test("as formas antigas (manifesto, iTake, …) continuam devolvendo um manifesto novo", function () {
  var f = F(), man = { takes: [takeBase()] }, antes = JSON.stringify(man);
  var m = f.alternarPalavraFora(man, 0, 1);
  assert.equal(m.takes[0].palavras[1].fora, true);
  m = f.alternarPausaCortada(man, 0, 0);
  assert.equal(m.takes[0].pausas[0].cortada, true);
  m = f.riscarVicios(man, 0, true);
  assert.equal(m.takes[0].palavras[1].fora, true);
  m = f.cortarRespiros(man, 0, true);
  assert.equal(m.takes[0].pausas[0].cortada, true);
  assert.equal(JSON.stringify(man), antes, "mutações são puras");
});

test("runsDoBloco(aplicarDecisao(take, d)) bate com casos_runs_fala.json", function () {
  var f = F(), casos = JSON.parse(fs.readFileSync(CASOS, "utf8")).casos;
  casos.forEach(function (c) {
    var d = f.decisaoDoTake(c.take), limpo = plano(c.take);
    (limpo.palavras || []).forEach(function (w) { delete w.fora; });
    (limpo.pausas || []).forEach(function (p) { p.cortada = false; });
    var runs = plano(f.runsDoBloco(f.aplicarDecisao(limpo, d))).map(function (r) {
      return { "in": r["in"], out: r.out, texto: r.texto };
    });
    assert.deepEqual(runs, c.runs, c.nome);
  });
});

/* ---------------- vícios por perfil (fala 2.0): o motor carimba vicio_tipo/
   vicio_conf/vicio_regra e UM de vicio:true | marcador:true (limpeza.py) */
var LEXICO = path.join(raiz.RAIZ, "brain", "falas", "lexico_pt.json");
function takeV2(comPerfil) {
  var t = { "in": 0, out: 8, texto: "éé tipo a né ele disse b uai", palavras: [
    { word: "éé", start: 0.0, end: 0.4, vicio: true, vicio_tipo: "hesitacao", vicio_conf: 0.95, vicio_regra: "hes.lexico" },
    { word: "tipo", start: 0.5, end: 0.9, marcador: true, vicio_tipo: "marcador", vicio_conf: 0.8, vicio_regra: "mrc.abertura" },
    { word: "a", start: 1.0, end: 1.2 },
    { word: "né", start: 1.3, end: 1.6, marcador: true, vicio_tipo: "marcador", vicio_conf: 0.6, vicio_regra: "mrc.fim" },
    { word: "ele", start: 2.0, end: 2.3, marcador: true, vicio_tipo: "outra_voz", vicio_conf: 0.85, vicio_regra: "ov.x" },
    { word: "disse", start: 2.4, end: 2.8, marcador: true, vicio_tipo: "outra_voz", vicio_conf: 0.95, vicio_regra: "ov.x" },
    /* repetição que o PRÓPRIO perfil do motor (natural) cortaria e ficou marcador:
       foi segurada pela trava dos 50 % — nenhum outro perfil a solta */
    { word: "b", start: 3.0, end: 3.3, marcador: true, vicio_tipo: "repeticao", vicio_conf: 0.8, vicio_regra: "rep.imediata" },
    { word: "uai", start: 3.5, end: 3.8, marcador: true, vicio_tipo: "regionalismo", vicio_conf: 0.9, vicio_regra: "reg.x" }
  ], pausas: [] };
  if (comPerfil !== false) { t.perfilLimpeza = "natural"; }
  return t;
}

test("PERFIS_VICIO é o espelho de brain/falas/lexico_pt.json «perfis» (e o padrão bate)", function () {
  var f = F(), lex = JSON.parse(fs.readFileSync(LEXICO, "utf8"));
  assert.deepEqual(plano(f.PERFIS_VICIO), lex.perfis);
  assert.equal(f.PERFIL_VICIO_PADRAO, lex.perfil_padrao);
  assert.deepEqual(plano(f.perfilVicio("Limpo ")), { nome: "limpo", cortar: lex.perfis.limpo.cortar,
    conf_min: 0.7, outra_voz_conf_min: 0.9 });
  assert.equal(f.perfilVicio("natural").outra_voz_conf_min, 0.75, "sem outra_voz_conf_min vale o conf_min");
  assert.equal(f.perfilVicio(""), null); assert.equal(f.perfilVicio("inventado"), null); assert.equal(f.perfilVicio([1]), null);
  assert.deepEqual(plano(f.perfilVicio({ cortar: ["hesitacao"], conf_min: null, cortar_regionalismos: true })),
    { nome: "custom", cortar: ["hesitacao", "regionalismo"], conf_min: 1.01, outra_voz_conf_min: 1.01 });
  assert.deepEqual(plano(f.perfilVicio({ cortar: [], cortar_regionalismos: true }).cortar), [],
    "regionalismo só soma quando o perfil corta alguma coisa (limpeza.py)");
});

test("vicioNoPerfil / viciosNoPerfil: vicio:true sempre; perfil soma o que corta ≥ limiar; trava do motor respeitada", function () {
  var f = F(), take = takeV2();
  assert.deepEqual(plano(f.viciosNoPerfil(take)), [0], "sem perfil = só o vicio:true (de sempre)");
  assert.deepEqual(plano(f.viciosNoPerfil(take, "natural")), [0], "o perfil do motor não muda nada");
  assert.deepEqual(plano(f.viciosNoPerfil(take, "verbatim")), [0], "vicio:true é decisão do motor: sai até no verbatim");
  assert.deepEqual(plano(f.viciosNoPerfil(take, "limpo")), [0, 1, 5],
    "marcador ≥ 0,70 e voz de fora ≥ 0,90 saem; «né» 0,6, «ele» 0,85 e a repetição travada ficam");
  assert.deepEqual(plano(f.viciosNoPerfil(take, { cortar: ["hesitacao"], conf_min: 0.7, cortar_regionalismos: true })), [0, 7]);
  assert.deepEqual(plano(f.viciosNoPerfil(takeV2(false), "limpo")), [0, 1, 5, 6],
    "manifesto sem limpeza.perfil: não há trava para preservar");
  assert.equal(f.vicioNoPerfil(take.palavras[3], "limpo", "natural"), false, "marcador abaixo do limiar nunca sai");
  assert.equal(f.vicioNoPerfil(take.palavras[2], "limpo"), false);
  assert.equal(f.vicioNoPerfil(null, "limpo"), false);
  assert.equal(f.vicioNoPerfil({ word: "x", vicio_tipo: "marcador" }, "limpo"), false, "sem confiança não corta");
});

test("textoSemVicios e rotuloVicio (nome leigo)", function () {
  var f = F(), take = takeV2();
  assert.equal(f.textoSemVicios(take), "tipo a né ele disse b uai");
  assert.equal(f.textoSemVicios(take, "limpo"), "a né ele b uai");
  take.palavras[2].fora = true;
  assert.equal(f.textoSemVicios(take, "limpo"), "né ele b uai", "respeita a palavra riscada à mão");
  assert.equal(f.textoSemVicios({ texto: " só texto " }), "só texto");
  assert.deepEqual(["hesitacao", "repeticao", "reinicio", "marcador", "outra_voz", "fragmento", " PISTA ", "xyz", ""].map(f.rotuloVicio),
    ["hesitação", "repetição", "reinício", "marcador", "voz de fora", "palavra cortada", "pedido para refazer", "vício de fala", "vício de fala"]);
});

test("riscarVicios(take, dec, liga, perfil): risca o que o perfil tira e mantém o riscado à mão; sem perfil = de sempre", function () {
  var f = F(), take = takeV2(), mao = { i: 2, word: "a", start: 1.0 };
  var patch = f.riscarVicios(take, { palavrasFora: [mao] }, true, "limpo");
  assert.deepEqual(plano(patch.palavrasFora.map(function (m) { return m.i; })), [2, 0, 1, 5]);
  assert.deepEqual(plano(patch.palavrasFora[2]), { i: 1, word: "tipo", start: 0.5 });
  patch = f.riscarVicios(take, { palavrasFora: patch.palavrasFora }, false, "limpo");
  assert.deepEqual(plano(patch.palavrasFora), [mao], "desligar tira só os vícios do perfil");
  patch = f.riscarVicios(take, { palavrasFora: [mao] }, true);
  assert.deepEqual(plano(patch.palavrasFora.map(function (m) { return m.i; })), [2, 0], "sem perfil: só o vicio:true");
  patch = f.riscarVicios(take, {}, true, "verbatim");
  assert.deepEqual(plano(patch.palavrasFora.map(function (m) { return m.i; })), [0]);
  // forma antiga (manifesto, iTake, liga, perfil): o perfil do motor vem de limpeza.perfil
  var man = { limpeza: { perfil: "natural" }, takes: [takeV2(false)] }, antes = JSON.stringify(man);
  var m = f.riscarVicios(man, 0, true, "limpo");
  assert.deepEqual(plano(m.takes[0].palavras.map(function (w, i) { return w.fora ? i : -1; }).filter(function (i) { return i >= 0; })), [0, 1, 5]);
  assert.equal(JSON.stringify(man), antes, "pura");
});

/* ---------------- seleção por arrasto (26/09): várias palavras numa decisão só */
test("riscarPalavras risca vários índices de uma vez sem duplicar; fora=false traz de volta; índice inválido é ignorado", function () {
  var f = F(), take = takeBase();
  var p = f.riscarPalavras({ palavrasFora: [{ i: 1, word: "éé", start: 10.6 }] }, [0, 1, 2, 9, -1, "x"], take.palavras);
  assert.deepEqual(plano(p), { palavrasFora: [
    { i: 1, word: "éé", start: 10.6 }, { i: 0, word: "a", start: 10 }, { i: 2, word: "b", start: 11.2 }
  ] }, "só o patch; a que já estava fora não duplica; 9/-1/'x' ignorados");
  var volta = f.riscarPalavras(p, [0, 1, 3], take.palavras, false);
  assert.deepEqual(plano(volta), { palavrasFora: [{ i: 2, word: "b", start: 11.2 }] }, "traz de volta só as pedidas; 3 nunca esteve fora");
  assert.deepEqual(plano(f.riscarPalavras(null, null, null)), { palavrasFora: [] }, "sem nada: patch vazio, sem estourar");
  var proj = f.aplicarDecisao(take, p);
  assert.deepEqual(proj.palavras.map(function (w) { return !!w.fora; }), [true, true, true, false], "a projeção aplica as três");
});
