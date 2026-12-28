"use strict";
// Bateria rápida R5-R8, item 4 da fila de correções (R5-14 / R8-06, 17/08):
// "Flash" tem 2 problemas na mesma família de causa (jsx/efeitos.jsx):
//
// (a) STATUS MENTIROSO (R5-14): _fxRecipeFlashCore só contava baseOk>0
//     quando a verificação "todos os pontos do keyframe batem" (.ok) vinha
//     true — uma tentativa que confirmou 2 de 3 pontos (gravados=2) virava
//     baseOk=0, e o clipe (que teve componentes + keyframes REAIS
//     adicionados, confirmado por leitura JSX independente ao vivo)
//     reportava "Não deu" pro editor. Fix: se nenhuma tentativa bateu
//     100%, mas alguma confirmou keyframes de verdade (gravados>0), conta
//     como aplicado (com aviso honesto de confirmação parcial) — não como
//     zero. Reprovado ao vivo (sem harness de unidade — depende de
//     app/qe do Premiere).
//
// (b) APAGA EFEITOS ALHEIOS SEM AVISAR (R8-06): clipe com Glitch/Bounce/
//     Glow (efeitos de outras ferramentas, alguns da família Mettle
//     SkyBox — mesma família do "Chromatic Aberrations" que o Flash
//     adiciona) perdia esses 3 efeitos ao aplicar Flash, sem qualquer
//     aviso. jsx/efeitos.jsx não tinha nenhuma linha que REMOVE
//     componente — o desaparecimento é uma interação nativa do Premiere/
//     plugin Mettle (efeitos SkyBox parecem exclusivos por clipe), fora
//     do controle do código. Fix: já que não dá pra PREVENIR com
//     segurança, pelo menos AVISA — fxAplicar tira um snapshot dos
//     componentes antes/depois de cada alvo e relata quais preexistentes
//     sumiram (_fxComponentesSumidos), em vez de silêncio.
//
// Este teste cobre a parte (b) que é lógica PURA (diff de duas listas de
// snapshot de componente, no MESMO formato que _fxComponentSnapshot
// devolve) — testável fora do host Premiere/QE. ExtendScript com app/qe
// não tem harness de unidade neste repo; (a) e o resultado end-to-end de
// (b) foram reprovados ao vivo no painel (CDP), documentados no relatório
// da missão.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var JSX = path.join(__dirname, "..", "..", "jsx", "efeitos.jsx");

function carregarFuncoesPuras() {
  var contexto = { console: console };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(JSX, "utf8"), contexto, { filename: JSX });
  return contexto;
}

// mesmo formato que _fxComponentSnapshot devolve: {ref, signature,
// matchName, displayName} — signature computada com a MESMA fórmula de
// _fxCompSignature (matchName +  + _fxNorm(displayName)), pra o
// teste validar a função de verdade, não uma versão fictícia do contrato.
function compSnap(ctx, matchName, displayName) {
  return { ref: {}, signature: matchName + "" + ctx._fxNorm(displayName),
    matchName: matchName, displayName: displayName };
}
// o vm sandbox tem seu próprio Array (outro realm) — assert.deepEqual
// recusa comparar por reference-equal de construtor. Converte pro Array
// deste realm antes de comparar.
function plano(arr) { return Array.prototype.slice.call(arr); }

test("_fxComponentesSumidos: nenhuma mudança -> lista vazia", function () {
  var ctx = carregarFuncoesPuras();
  var antes = [compSnap(ctx, "AE.ADBE Opacity", "Opacidade"), compSnap(ctx, "AE.ADBE Motion", "Movimento")];
  var depois = antes.concat([compSnap(ctx, "AE.ADBE Lumetri", "Cor de Lumetri")]);
  assert.equal(ctx._fxComponentesSumidos(antes, depois).length, 0);
});

test("_fxComponentesSumidos: componente preexistente que sai (Glitch) aparece na lista, com o nome de exibição", function () {
  var ctx = carregarFuncoesPuras();
  var antes = [
    compSnap(ctx, "AE.ADBE Opacity", "Opacidade"),
    compSnap(ctx, "AE.Mettle SkyBox Digital Glitch", "Anomalia digital para VR"),
    compSnap(ctx, "AE.Impact_Wonder_Glow_FX", "Glow")
  ];
  var depois = [
    compSnap(ctx, "AE.ADBE Opacity", "Opacidade"),
    compSnap(ctx, "PR.ADBE Levels", "Níveis")
  ];
  var sumiram = plano(ctx._fxComponentesSumidos(antes, depois)).sort();
  assert.deepEqual(sumiram, ["Anomalia digital para VR", "Glow"]);
});

test("_fxComponentesSumidos: cenário real R8-06 — Glitch + Geometry(Bounce) + Glow somem, Flash entra", function () {
  var ctx = carregarFuncoesPuras();
  var antes = [
    compSnap(ctx, "AE.ADBE Opacity", "Opacidade"),
    compSnap(ctx, "AE.ADBE Motion", "Movimento"),
    compSnap(ctx, "AE.Mettle SkyBox Digital Glitch", "Anomalia digital para VR"),
    compSnap(ctx, "AE.ADBE Geometry2", "Transformar"),
    compSnap(ctx, "AE.Impact_Wonder_Glow_FX", "Glow"),
    compSnap(ctx, "AE.ADBE Lumetri", "Cor de Lumetri")
  ];
  var depois = [
    compSnap(ctx, "AE.ADBE Opacity", "Opacidade"),
    compSnap(ctx, "AE.ADBE Motion", "Movimento"),
    compSnap(ctx, "AE.ADBE Motion Blur", "Desfoque direcional"),
    compSnap(ctx, "AE.Mettle SkyBox Chromatic Aberrations", "Desvios cromáticos para VR"),
    compSnap(ctx, "PR.ADBE Levels", "Níveis"),
    compSnap(ctx, "AE.ADBE Lumetri", "Cor de Lumetri")
  ];
  var sumiram = plano(ctx._fxComponentesSumidos(antes, depois)).sort();
  assert.deepEqual(sumiram, ["Anomalia digital para VR", "Glow", "Transformar"]);
});

test("_fxComponentesSumidos: duplicatas — só acusa sumiço se a CONTAGEM cair (2 Opacity -> 1 Opacity)", function () {
  var ctx = carregarFuncoesPuras();
  var antes = [compSnap(ctx, "AE.ADBE Opacity", "Opacidade"), compSnap(ctx, "AE.ADBE Opacity", "Opacidade")];
  var depois = [compSnap(ctx, "AE.ADBE Opacity", "Opacidade")];
  assert.deepEqual(plano(ctx._fxComponentesSumidos(antes, depois)), ["Opacidade"]);
});

test("_fxComponentesSumidos: duplicatas que se mantêm (2 Opacity -> 2 Opacity) não acusam nada", function () {
  var ctx = carregarFuncoesPuras();
  var antes = [compSnap(ctx, "AE.ADBE Opacity", "Opacidade"), compSnap(ctx, "AE.ADBE Opacity", "Opacidade")];
  var depois = antes.concat([compSnap(ctx, "AE.ADBE Lumetri", "Cor de Lumetri")]);
  assert.equal(ctx._fxComponentesSumidos(antes, depois).length, 0);
});

// ================================================================
// BUG (fila de correções bateria R5-R8, item 5, achado ao vivo 17/08):
// Flicker promete "Ctrl+Z desfaz" (mesmo sufixo genérico dos outros 4
// efeitos-assinatura, ver livre.js:3122) mas o preset padrão ("skip",
// _fxPreset flicker->skip) só ESCREVE keyframes num componente que JÁ
// EXISTIA (Opacity, efeito fixo — _fxFindComponent, nunca
// qeClip.addVideoEffect()). Os outros 4 efeitos (e os outros presets do
// próprio Flicker) sempre passam por _fxEnsureComponent, que ADICIONA um
// componente novo via QE — confirmado ao vivo que é essa ADIÇÃO que o
// Premiere registra na pilha de Undo (Ctrl+Z remove o componente inteiro,
// keyframes junto). Escrever keyframe num componente preexistente NÃO
// registra undo (mesma família de lacuna de seq.markers e
// TrackItem.move(), já conhecidas neste código) — 5x Ctrl+Z confirmados ao
// vivo sem remover os keyframes de Opacidade.
//
// _fxOutUndoavel(resultados) é a lógica PURA (testável fora do host): dado
// o array out.resultados que fxAplicar já monta (cada item com .ok e
// .adicionados, ver linha ~1904), decide se a promessa de Ctrl+Z é
// honesta — só quando TODO alvo aplicado com sucesso adicionou pelo menos
// um componente de verdade.
test("_fxOutUndoavel: nenhum resultado -> true (vácuo, out.ok já cobre o caso vazio)", function () {
  var ctx = carregarFuncoesPuras();
  assert.equal(ctx._fxOutUndoavel([]), true);
});

test("_fxOutUndoavel: todos os aplicados adicionaram componente (Glow/Bounce/Glitch/Flash) -> true", function () {
  var ctx = carregarFuncoesPuras();
  var resultados = [
    { ok: true, adicionados: ["Glow"] },
    { ok: true, adicionados: ["VR Digital Glitch"] },
    { ok: false, adicionados: [] } // alvo que falhou não conta
  ];
  assert.equal(ctx._fxOutUndoavel(resultados), true);
});

test("_fxOutUndoavel: aplicado com sucesso mas SEM adicionar nada (Flicker skip reaproveitando Opacity) -> false", function () {
  var ctx = carregarFuncoesPuras();
  var resultados = [{ ok: true, adicionados: [], reutilizados: ["Opacity"] }];
  assert.equal(ctx._fxOutUndoavel(resultados), false);
});

test("_fxOutUndoavel: lote misto — 1 alvo reaproveitou sem adicionar -> false pro lote inteiro (honesto, não promete Ctrl+Z parcial)", function () {
  var ctx = carregarFuncoesPuras();
  var resultados = [
    { ok: true, adicionados: ["Transform"] },
    { ok: true, adicionados: [], reutilizados: ["Opacity"] }
  ];
  assert.equal(ctx._fxOutUndoavel(resultados), false);
});

// ================================================================
// BUG (passo 0 da fila de correções, reprova ao vivo do Flash 17/08 pós
// resync do CEP): clipe com Glitch+Glow, Flash falhou por completo (0 de 3
// pontos confirmados em Lumetri E em Levels — nem o crédito parcial do
// R5-14 se aplica) E o Premiere tirou Glitch/Glow do clipe do mesmo jeito
// (mesma causa do R8-06). _fxComponentesSumidos roda e grava
// estado.componentesRemovidos normalmente (função já testada acima) — mas
// quando a família INTEIRA falha (out.ok=false), _fxResposta (livre.js) só
// mostra 1 string (out.motivo = out.avisos[0], o motivo TÉCNICO de por que
// o Flash em si não confirmou) — o aviso de componente sumido fica
// enterrado em out.avisos[1+] e NUNCA chega ao editor. Reproduzido ao vivo:
// toast leu só "o Premiere não manteve os valores do Flash; usando Levels",
// sem menção nenhuma a Glitch/Glow terem sumido do clipe.
test("_fxMotivoComSumico: sem componente sumido -> motivo principal intacto", function () {
  var ctx = carregarFuncoesPuras();
  var resultados = [{ ok: false, adicionados: ["Lumetri"] }];
  assert.equal(ctx._fxMotivoComSumico("o Premiere não manteve os valores do Flash; usando Levels", resultados),
    "o Premiere não manteve os valores do Flash; usando Levels");
});

test("_fxMotivoComSumico: componente sumido some MESMO quando a família inteira falhou — não pode ficar enterrado", function () {
  var ctx = carregarFuncoesPuras();
  var resultados = [{ ok: false, adicionados: ["Lumetri"], componentesRemovidos: ["Anomalia digital para VR", "Glow"] }];
  var msg = ctx._fxMotivoComSumico("o Premiere não manteve os valores do Flash; usando Levels", resultados);
  assert.match(msg, /não manteve os valores do Flash/, "motivo técnico original continua presente");
  assert.match(msg, /Anomalia digital para VR/, "precisa nomear o efeito alheio que sumiu");
  assert.match(msg, /Glow/);
});
