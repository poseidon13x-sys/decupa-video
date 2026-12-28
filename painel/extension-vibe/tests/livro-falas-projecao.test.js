"use strict";
/* FALAS — livro-falas.js: leitura, projeção e filtros (spec 2026-08-26 §4.1/§5.2).
   fs fake em memória com as fixtures de brain/tests/fixtures/falas; a
   PARIDADE com brain/falas/livro.py é pinada por test_takes_falas_js.py. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");

var raiz = require("./_carregar-vibe.js");
var fake = require("./_fs-fake.js");
var FIX = path.join(raiz.RAIZ, "brain", "tests", "fixtures", "falas");
var PASTA = "C:/proj/_decupar/p1";
var LOTE = PASTA + "/lotes/L1";
var MAN = LOTE + "/DECUPADO_FALA_manifest.json";

function fixture(nome) { return fs.readFileSync(path.join(FIX, nome), "utf8"); }
function plano(v) { return JSON.parse(JSON.stringify(v)); }

function ambiente(arquivos, extras) {
  var fsf = fake.criarFs(arquivos || {});
  var VIBE = { env: { fs: fsf, join: fake.join, dirname: fake.dirname },
    ponte: { pastaTrabalho: function () { return PASTA; }, lerMemoria: function () { return (extras && extras.mem) || {}; } } };
  var amb = raiz.carregarVibe(["fala.js", "livro-falas.js"], { VIBE: VIBE });
  amb.fs = fsf; amb.L = amb.VIBE.livroFalas; amb.F = amb.VIBE.falaCompleta;
  return amb;
}
function comLote() {
  var arquivos = {};
  arquivos[MAN] = fixture("manifesto_lote.json");
  arquivos[LOTE + "/analise_fala/transcripts/C0001.vad.json"] = fixture("C0001.vad.json");
  var amb = ambiente(arquivos);
  amb.L.publicar({ tipo: "lote", manifesto: MAN, lote: "L1", rotulo: "fila" });
  return amb;
}

test("ler() sem arquivo devolve o livro vazio e não cria nada", function () {
  var amb = ambiente();
  assert.deepEqual(plano(amb.L.ler()), { schema: 1, projetoId: "", versao: 0, atualizadoEm: "",
    entradas: {}, decisoes: { trechos: {}, pessoas: {}, orfas: [] } });
  assert.equal(amb.L.existe(), false);
  assert.equal(amb.L.caminho(), PASTA + "/falas/livro.json");
  assert.deepEqual(plano(amb.L.trechos()), []);
});

test("publicar indexa o lote: impressão, fontes e migração única dos riscos", function () {
  var amb = comLote(), livro = amb.fs._json(PASTA + "/falas/livro.json");
  var ent = livro.entradas["lote:L1"];
  assert.equal(ent.tipo, "lote"); assert.equal(ent.estado, "ok"); assert.equal(ent.rotulo, "fila");
  assert.equal(ent.manifesto, MAN);
  assert.equal(ent.pastaAnalise, LOTE + "/analise_fala");
  assert.ok(ent.impressao && ent.impressao.length <= 8);
  assert.equal(Object.keys(ent.fontes).length, 2);
  assert.equal(livro.versao, 1);
  // publicar de novo sem mudança não grava
  amb.L.publicar({ tipo: "lote", manifesto: MAN, lote: "L1" });
  assert.equal(amb.fs._json(PASTA + "/falas/livro.json").versao, 1);
});

test("trechos(): 6 trechos com id estável, runs e textoEfetivo sem decisões; VAD lazy", function () {
  var amb = comLote(), lista = amb.L.trechos();
  assert.equal(lista.length, 6);
  var man = JSON.parse(fixture("manifesto_lote.json"));
  var fontes = { C0001: amb.F.fonteId(man.originais.C0001), ABERTURA: amb.F.fonteId(man.originais.ABERTURA) };
  assert.deepEqual(plano(lista.map(function (t) { return t.id; })), plano(amb.F.idsDosTakes(man.takes, fontes)));
  lista.forEach(function (t) {
    assert.equal(t.textoEfetivo, t.texto);
    assert.equal(t.runs.length, 1);
    // sem corte o run é o BLOCO inteiro (in→out): a duração do livro e o que
    // entra na timeline são a mesma conta (bug do A4 em 26/08: 0,7 s virava 0,32 s)
    assert.equal(t.runs[0]["in"], t["in"]); assert.equal(t.runs[0].out, t.out);
    assert.ok(Math.abs((t.runs[0].out - t.runs[0]["in"]) - t.duracaoAposCortes) < 1e-9);
    assert.ok(Math.abs(t.duracaoAposCortes - t.duracao) < 1e-9);
    assert.equal(t.entradaId, "lote:L1"); assert.equal(t.estado, "ok");
    assert.deepEqual(t.decisao, {});
  });
  assert.equal(lista[5].midia, "audio"); assert.equal(lista[0].midia, "video");
  assert.deepEqual(plano(lista[2].pausas.map(function (p) { return [p.start, p.end, p.classe]; })),
    [[45, 45.6, "respiro"], [48, 49.5, "pausa_longa"]], "take sem pausas ganha o VAD (sem micro, sem fora da janela)");
  assert.deepEqual(plano(lista[4].runs), [{ "in": 70, out: 75, texto: "obrigado" }], "sem palavras: bloco inteiro");
  assert.equal(lista[0].pessoa, "Pessoa 1"); assert.equal(lista[3].pessoa, "Pessoa 2");
  assert.equal(lista[5].pessoa, "Pessoa não identificada");
  ["id", "entradaId", "fonteId", "src", "original", "arquivo", "midia", "in", "out", "duracao",
    "duracaoAposCortes", "texto", "textoEfetivo", "palavras", "pausas", "runs", "pilha", "grupo",
    "falante", "pessoaId", "pessoa", "audioId", "previewIn", "previewOut", "sprite", "escolhido",
    "favorito", "ordem", "folgaIn", "folgaOut", "estado", "score", "motivo", "scoreFonte"].forEach(function (k) {
      assert.ok(Object.prototype.hasOwnProperty.call(lista[0], k), k);
    });
});

test("decidir → risca palavra, corta pausa, encolhe a duração; folga alarga as pontas", function () {
  var amb = comLote(), t0 = amb.L.trechos()[0];
  amb.L.decidir(t0.id, { palavrasFora: [{ i: 5, word: "éé", start: t0.palavras[5].start }] });
  amb.L._flush();
  t0 = amb.L.trechos()[0];
  assert.ok(t0.textoEfetivo.indexOf("éé") < 0);
  assert.equal(t0.palavras[5].fora, true);
  assert.equal(t0.runs.length, 2);
  assert.ok(t0.duracaoAposCortes < t0.duracao);
  amb.L.decidir(t0.id, { pausasCortadas: [plano(t0.pausas[0])] }); amb.L._flush();
  t0 = amb.L.trechos()[0];
  assert.equal(t0.pausas[0].cortada, true); assert.equal(t0.runs.length, 3);
  var t1 = amb.L.trechos()[1], ini = t1.runs[0]["in"], fim = t1.runs[0].out;
  amb.L.decidir(t1.id, { folgaIn: 0.5, folgaOut: 0.2 }); amb.L._flush();
  t1 = amb.L.trechos()[1];
  assert.ok(Math.abs(t1.runs[0]["in"] - (ini - 0.5)) < 1e-6);
  assert.ok(Math.abs(t1.runs[0].out - (fim + 0.2)) < 1e-6);
  amb.L.decidir(t1.id, { folgaIn: -2, folgaOut: -2 }); amb.L._flush();
  t1 = amb.L.trechos()[1];
  assert.ok(t1.runs[0]["in"] < t1.runs[0].out, "nunca inverte");
  assert.equal(t1.folgaIn, -2);
});

test("filtros, busca normalizada, agrupar e escolhidos na ordem do livro", function () {
  var amb = comLote(), lista = amb.L.trechos();
  amb.L.reordenar([lista[4].id, lista[1].id]);
  amb.L.decidir(lista[2].id, { escolhido: true }); amb.L._flush();
  assert.deepEqual(plano(amb.L.escolhidos().map(function (t) { return t.id; })), [lista[4].id, lista[1].id, lista[2].id]);
  assert.equal(amb.L.trechos({ escolhido: true }).length, 3);
  assert.equal(amb.L.trechos({ pessoa: lista[3].pessoaId }).length, 2);
  assert.equal(amb.L.trechos({ pilha: "ouro" }).length, 4);
  assert.equal(amb.L.trechos({ pilha: ["ouro", "variacao"] }).length, 5);
  assert.equal(amb.L.trechos({ dur_min: 10 }).length, 2);
  assert.equal(amb.L.trechos({ dur_max: 5 }).length, 2);
  assert.equal(amb.L.trechos({ busca: "REALIZAÇÃO" }).length, 1);
  assert.equal(amb.L.trechos({ busca: "abertura.wav" }).length, 1);
  assert.equal(amb.L.trechos({ fonte: "ABERTURA.wav" }).length, 1);
  assert.deepEqual(plano(amb.L.trechos({ busca: "nada disso" })), []);
  var g = amb.L.agrupar(lista, "arquivo");
  assert.deepEqual(plano(g.map(function (x) { return [x.arquivo, x.trechos.length]; })), [["C0001.MP4", 5], ["ABERTURA.wav", 1]]);
  assert.deepEqual(plano(amb.L.agrupar(lista, "pessoa").map(function (x) { return x.trechos.length; })), [3, 2, 1]);
  amb.L.renomearPessoa(lista[0].pessoaId, "Noiva");
  assert.equal(amb.L.trechos()[1].pessoa, "Noiva");
});

test("impressao(), entradas() e orfas()", function () {
  var amb = comLote(), man = JSON.parse(fixture("manifesto_lote.json"));
  assert.equal(amb.L.impressao(man), amb.fs._json(PASTA + "/falas/livro.json").entradas["lote:L1"].impressao);
  var outro = plano(man); outro.takes[0].texto = "mudou";
  assert.notEqual(amb.L.impressao(outro), amb.L.impressao(man));
  var ents = amb.L.entradas();
  assert.equal(ents.length, 1); assert.equal(ents[0].id, "lote:L1"); assert.equal(ents[0].estado, "ok");
  delete amb.fs._arquivos[MAN];
  assert.equal(amb.L.entradas()[0].estado, "ausente", "manifesto que sumiu vira ausente");
  assert.deepEqual(plano(amb.L.trechos()), []);
  assert.deepEqual(plano(amb.L.orfas()), []);
});

test("melhores.json entra no trecho como score/motivo/scoreFonte", function () {
  var amb = comLote(), lista = amb.L.trechos(), m = { heuristica: {}, ia: {} };
  m.heuristica[lista[0].id] = { score: 82, motivo: "ouro, frase inteira" };
  m.ia[lista[1].id] = { score: 91, motivo: "abre o tema" };
  amb.fs._por(PASTA + "/falas/melhores.json", m);
  lista = amb.L.trechos();
  assert.deepEqual([lista[0].score, lista[0].scoreFonte], [82, "heuristica"]);
  assert.deepEqual([lista[1].score, lista[1].motivo, lista[1].scoreFonte], [91, "abre o tema", "ia"]);
  assert.equal(lista[2].score, null);
});

test("reconciliar: re-transcrição mantém, migra e cria órfã (mesma regra do Python)", function () {
  var amb = comLote(), lista = amb.L.trechos();
  var t0 = lista[0], t1 = lista[1], t2 = lista[2], t3 = lista[3], t4 = lista[4];
  amb.L.decidirLote([
    { id: t0.id, patch: { palavrasFora: [{ i: 5, word: "éé", start: t0.palavras[5].start }], escolhido: true, ordem: 0 }, ref: { "in": t0["in"], out: t0.out, texto: t0.texto } },
    { id: t1.id, patch: { palavrasFora: [{ i: 2, word: "todos", start: t1.palavras[2].start }], favorito: true }, ref: { "in": t1["in"], out: t1.out, texto: t1.texto } },
    { id: t2.id, patch: { escolhido: true, ordem: 1, nota: "melhor frase" }, ref: { "in": t2["in"], out: t2.out, texto: t2.texto } },
    { id: t3.id, patch: { escolhido: true, ordem: 2 }, ref: { "in": t3["in"], out: t3.out, texto: t3.texto } },
    { id: t4.id, patch: { favorito: true }, ref: { "in": t4["in"], out: t4.out, texto: t4.texto } }
  ]);
  amb.fs._por(MAN, fixture("retranscrito.json"));
  var novos = amb.L.trechos(), porId = {};
  novos.forEach(function (t) { porId[t.id] = t; });
  assert.ok(porId[t0.id].escolhido && porId[t0.id].palavras[5].fora === true, "tempos ±0,2 mantêm a decisão");
  assert.deepEqual(plano(porId[t1.id].palavras.filter(function (w) { return w.fora; }).map(function (w) { return w.word; })), ["todos"], "índice deslocado reaplica por word+Δstart");
  var migrado = novos.filter(function (t) { return t.texto.indexOf("maravilhosa mesmo") >= 0; })[0];
  assert.ok(migrado.escolhido && migrado.nota === "melhor frase" && migrado.decisao.migradaDe === t2.id);
  var obrigado = novos.filter(function (t) { return t.texto === "obrigado"; });
  assert.equal(obrigado.length, 1);
  assert.ok(obrigado[0].favorito && !obrigado[0].escolhido && obrigado[0].decisao.migradaDe === t4.id, "ordinal que andou segue o trecho certo");
  var orfas = amb.L.orfas();
  assert.equal(orfas.length, 1);
  assert.equal(orfas[0].trechoId, t3.id); assert.equal(orfas[0].textoAntigo, "obrigado");
  amb.L.trechos();
  assert.equal(amb.L.orfas().length, 1, "segunda leitura não duplica");
  assert.equal(amb.L.esquecerOrfa(0), true);
  assert.deepEqual(plano(amb.L.orfas()), []);
});

test("manifestoEfetivo tem o shape do lote com takes projetados", function () {
  var amb = comLote(), t0 = amb.L.trechos()[0];
  amb.L.decidir(t0.id, { palavrasFora: [{ i: 5, word: "éé", start: t0.palavras[5].start }], escolhido: true, ordem: 0 });
  amb.L._flush();
  var ef = amb.L.manifestoEfetivo();
  ["sequencia", "originais", "resolucoes", "orientacoes", "midias", "audios", "takes"].forEach(function (k) { assert.ok(ef[k], k); });
  assert.equal(ef.takes.length, 6);
  assert.equal(ef.takes[0].trecho_id, t0.id); assert.equal(ef.takes[0].escolhido, true);
  assert.equal(ef.takes[0].palavras[5].fora, true);
  assert.ok(ef.takes[0].texto_efetivo.indexOf("éé") < 0);
  assert.equal(amb.L.manifestoEfetivo({ so_escolhidos: true }).takes.length, 1);
  assert.equal(JSON.parse(amb.fs._arquivos[MAN]).takes[0].palavras[5].fora, undefined, "o manifesto no disco não muda");
});

/* ---------------- motor fala 2.0: espelho de livro.py::_projetar_entrada
   (fixture sintética manifesto_lote_v2.json; a paridade campo a campo com o
   Python é conferida pelo harness de test_takes_falas_js.py) */
var LOTE2 = PASTA + "/lotes/L2";
var MAN2 = LOTE2 + "/DECUPADO_FALA_manifest.json";
function comLoteV2() {
  var arquivos = {};
  arquivos[MAN2] = fixture("manifesto_lote_v2.json");
  var amb = ambiente(arquivos);
  amb.L.publicar({ tipo: "lote", manifesto: MAN2, lote: "L2", rotulo: "v2" });
  return amb;
}

test("fala 2.0: unidades, variante, qualidade, eventos, motivoPilha, perfilLimpeza, fonteAsr e spriteAbs", function () {
  var amb = comLoteV2(), lista = amb.L.trechos(), man = JSON.parse(fixture("manifesto_lote_v2.json"));
  assert.equal(lista.length, 6);
  lista.forEach(function (t, i) {
    var o = man.takes[i];
    assert.deepEqual(plano(t.unidades), o.unidades || [], "unidades " + i);
    assert.deepEqual(plano(t.variante), o.variante == null ? null : o.variante, "variante " + i);
    assert.deepEqual(plano(t.qualidade), o.qualidade == null ? null : o.qualidade, "qualidade " + i);
    assert.deepEqual(plano(t.eventos), o.eventos || [], "eventos " + i);
    assert.equal(t.motivoPilha, o.motivo_pilha);
    assert.equal(t.perfilLimpeza, "natural");
    assert.equal(t.sprite, o.sprite || "");
    assert.equal(t.spriteAbs, o.sprite ? LOTE2 + "/" + o.sprite : "", "sprite relativo à pasta do manifesto");
  });
  assert.deepEqual(plano(lista.map(function (t) { return t.fonteAsr; })),
    ["eleven", "eleven", "eleven", "eleven", "eleven", "whisperx"], "asr.por_audio[audio_id|src].fonte");
  assert.equal(lista[2].eventos[0].texto, "(risos)");
  // cópia funda: mexer na projeção não suja a próxima leitura
  lista[1].variante.rank = 99; lista[1].unidades.push({});
  assert.equal(amb.L.trechos()[1].variante.rank, 2);
  assert.equal(amb.L.trechos()[1].unidades.length, man.takes[1].unidades.length);
  // por palavra, os carimbos do motor chegam intactos (vêm da cópia do take)
  var w0 = lista[0].palavras[0], w7 = lista[0].palavras[7];
  assert.deepEqual([w0.vicio, w0.vicio_tipo, w0.vicio_conf, w0.vicio_regra], [true, "hesitacao", 0.95, "hes.lexico"]);
  assert.deepEqual([w7.marcador, w7.vicio, w7.vicio_tipo, w7.vicio_regra], [true, undefined, "marcador", "mrc.fim"]);
});

test("fala 2.0: família de retakes (grupoVariante, melhorDoGrupo, varianteDe, varianteN, varianteScore)", function () {
  var lista = comLoteV2().L.trechos();
  function fam(t) { return [t.grupoVariante, t.melhorDoGrupo, t.varianteDe, t.varianteN, t.varianteScore]; }
  assert.deepEqual(fam(lista[1]), ["lote:L2#g0", false, 2, 1, 0.58], "a versão antiga, que perdeu");
  assert.deepEqual(fam(lista[2]), ["lote:L2#g0", true, 2, 2, 0.91], "a que o motor escolheu");
  [0, 3, 4, 5].forEach(function (i) { assert.deepEqual(fam(lista[i]), [null, false, 0, 0, null], "sem família " + i); });
  // a pilha continua a do motor (variacao ≠ ouro): a família é só um atalho da aba
  assert.deepEqual([lista[1].pilha, lista[2].pilha], ["variacao", "ouro"]);
});

test("fala 2.0: textoLimpo = texto efetivo sem o vicio:true (o marcador fica) e respeita palavrasFora", function () {
  var amb = comLoteV2(), lista = amb.L.trechos();
  assert.equal(lista[0].textoLimpo, "a gente se conheceu na faculdade, né?", "hesitação sai, «né?» (marcador) fica");
  assert.equal(lista[0].textoEfetivo, lista[0].texto, "o texto efetivo não perde os vícios sozinho");
  assert.equal(lista[1].textoLimpo, "E o que eu mais admiro nele é a a paciência");
  assert.equal(lista[3].textoLimpo, "assim, ela sempre foi muito decidida.");
  assert.equal(lista[4].textoLimpo, lista[4].textoEfetivo, "sem vício: igual ao efetivo");
  assert.equal(lista[5].textoLimpo, "Então a gente quer agradecer a todos.");
  var t = lista[5], k = 4; /* «quer»: palavra comum, riscada à mão */
  amb.L.decidir(t.id, { palavrasFora: [{ i: k, word: t.palavras[k].word, start: t.palavras[k].start }] });
  amb.L._flush();
  t = amb.L.trechos()[5];
  assert.equal(t.textoLimpo, "Então a gente agradecer a todos.");
  assert.equal(t.textoEfetivo, "Então hum a gente agradecer a todos.");
});

test("manifesto antigo projeta os campos novos vazios (textoLimpo ainda tira o vicio:true de sempre)", function () {
  var lista = comLote().L.trechos();
  lista.forEach(function (t) {
    assert.deepEqual([plano(t.unidades), t.variante, t.qualidade, plano(t.eventos), t.motivoPilha, t.perfilLimpeza, t.fonteAsr],
      [[], null, null, [], "", "", ""]);
    assert.deepEqual([t.grupoVariante, t.melhorDoGrupo, t.varianteDe, t.varianteN, t.varianteScore], [null, false, 0, 0, null]);
    assert.equal(t.spriteAbs, "");
  });
  assert.ok(lista[0].textoEfetivo.indexOf("éé") >= 0 && lista[0].textoLimpo.indexOf("éé") < 0);
});

test("acervo: spriteAbs relativo à pasta do manifesto do acervo; absoluto fica como veio", function () {
  var arquivos = {}, doc = JSON.parse(fixture("acervo_com_fala.json")), dir = PASTA + "/acervos/noivos";
  doc.anotacoes.fala.takes[0].sprite = "sprites/fala/DEP_3_0.jpg";
  doc.anotacoes.fala.takes[1].sprite = "G:\\sprites fixos\\DEP_15.jpg";
  doc.anotacoes.fala.limpeza = { perfil: "limpo" };
  doc.anotacoes.fala.asr = { modo: "whisperx" };
  arquivos[dir + "/ACERVO_noivos_manifest.json"] = JSON.stringify(doc);
  var amb = ambiente(arquivos);
  amb.L.publicar({ tipo: "acervo", manifesto: dir + "/ACERVO_noivos_manifest.json", acervo: "noivos", rotulo: "noivos" });
  var lista = amb.L.trechos({ acervo: "noivos" });
  assert.equal(lista.length, 2);
  assert.deepEqual(plano(lista.map(function (t) { return t.spriteAbs; })),
    [dir + "/sprites/fala/DEP_3_0.jpg", "G:/sprites fixos/DEP_15.jpg"]);
  assert.deepEqual(plano(lista.map(function (t) { return [t.perfilLimpeza, t.fonteAsr]; })), [["limpo", "whisperx"], ["limpo", "whisperx"]]);
});
