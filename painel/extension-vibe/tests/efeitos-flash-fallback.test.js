"use strict";
// BUG (fila de correções, reprova viva 17/08 — c3-02, c3b-02,
// diag-flash-isolado.png e a re-reprodução 3/3 em .work/correcoes-bateria/
// fix-flash/02-01-apos-flash.png): o Flash com a âncora PADRÃO da Livre
// ("entrada", ver livre.js:3126/3189) NUNCA confirma, cai no fallback e
// deixa 4 efeitos órfãos no clipe (Cor de Lumetri, Níveis, Desvios
// cromáticos para VR, Desfoque direcional) — todos com keyframes REAIS —
// enquanto a recusa diz "Não deu: ... o Premiere nao manteve os valores do
// Flash; usando Levels". Status mentiroso + lixo.
//
// CAUSA RAIZ (medida ao vivo, sonda JSX de leitura pura em
// .work/correcoes-bateria/fix-flash/_02_repro_antes.py):
//   Exposição do Lumetri ficou com 2 keyframes -> 18.184833=2 , 18.435083=0
// O motor pediu TRÊS pontos — _fxTriplet(win, 0, pico, 0) — mas com a âncora
// "entrada" o pico cai EXATAMENTE no início da janela (_fxWindow: peak =
// start, w0 = max(start, peak - dur/2) = start; o ajuste de 1 frame só existe
// para a âncora "saída"). _fxApplyKeys DEDUPLICA por tempo (último valor
// ganha) e grava 2 keyframes — o do início com o valor do PICO, que é o
// desenho visual certo de um flash no corte. Só que _fxApplyKeysVerified
// confere a lista CRUA de 3 pontos: no ponto 0 espera 0, lê 2 (o pico),
// devolve {ok:false, gravados:0} e o Flash inteiro se declara falho.
// A ESCRITA sempre funcionou; quem estava quebrado é a LEITURA de conferência.
//
// Cobertura deste arquivo:
//   (1) _fxKeysUnicos/_fxApplyKeysVerified — a conferência tem de perguntar
//       pelo que foi GRAVADO (lista deduplicada), não pela lista crua;
//   (2) _fxResumoFlash — mensagem honesta (o que aplicou / o que saiu /
//       o que ficou órfão);
//   (3) _fxQeIdAdicionado + _fxRemoverComponenteQe — remoção da instância
//       EXATA que este código adicionou (o DOM do PP 26.2 não expõe
//       Component.remove — "comp.remove is not a function", provado no probe
//       _03_probe_remove.py; o QE expõe, e casa por id, provado no
//       _04_probe_qeid.py com dois Lumetri no mesmo clipe);
//   (4) _fxRecipeFlashCore de ponta a ponta contra um host FALSO que imita o
//       Premiere medido: cada tentativa que não confirma sai antes da
//       próxima, e o enfeite (cromático/desfoque) só entra depois que a base
//       confirmou — se nada confirmar, o clipe fica como estava.
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var JSX = path.join(__dirname, "..", "..", "jsx", "efeitos.jsx");

function carregar() {
  var contexto = { console: console };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(JSX, "utf8"), contexto, { filename: JSX });
  // o host de verdade oferece o construtor Time; $ (ExtendScript) não existe
  // aqui de propósito — todo uso no .jsx está dentro de try/catch.
  contexto.Time = function () { this.seconds = 0; };
  return contexto;
}

function clipeFake(start, end, inPoint) {
  return { start: { seconds: start }, end: { seconds: end }, inPoint: { seconds: inPoint } };
}

// Parâmetro que se comporta como o do Premiere medido ao vivo: guarda
// keyframe POR TEMPO; escrever de novo no mesmo tempo sobrescreve o valor.
// `surdo: true` imita o host que aceita a escrita e não guarda nada (o caso
// que faz o fallback existir).
function paramFake(nome, opts) {
  opts = opts || {};
  var mapa = {};
  function chave(t) { return Number(t).toFixed(6); }
  function segundos(t) {
    return (t && typeof t === "object" && t.seconds !== undefined) ? Number(t.seconds) : Number(t);
  }
  return {
    displayName: nome,
    varia: false,
    setTimeVarying: function (v) { this.varia = !!v; },
    isTimeVarying: function () { return this.varia; },
    addKey: function (t) {
      if (opts.surdo) { return; }
      var s = chave(segundos(t));
      if (!Object.prototype.hasOwnProperty.call(mapa, s)) { mapa[s] = null; }
    },
    setValueAtKey: function (t, v) {
      if (opts.surdo) { return; }
      mapa[chave(segundos(t))] = v;
    },
    getKeys: function () {
      var out = [], s;
      for (s in mapa) {
        if (Object.prototype.hasOwnProperty.call(mapa, s)) { out.push({ seconds: Number(s) }); }
      }
      out.sort(function (a, b) { return a.seconds - b.seconds; });
      return out;
    },
    getValueAtTime: function (t) {
      var s = chave(segundos(t));
      return Object.prototype.hasOwnProperty.call(mapa, s) ? mapa[s] : null;
    },
    getValue: function () { return 0; },
    setValue: function () { return true; }
  };
}

// Host falso: clipe DOM + clipe QE + qe.project, com os MESMOS nomes de
// efeito e de parâmetro que a sonda leu no Premiere desta máquina.
function hostFake(opts) {
  opts = opts || {};
  var proximoId = 1;
  var comps = [];

  function properties(lista) {
    var o = { numItems: lista.length };
    for (var i = 0; i < lista.length; i++) { o[i] = lista[i]; }
    return o;
  }
  function criar(matchName, displayName, lista) {
    return { matchName: matchName, displayName: displayName,
      qeId: String(proximoId++), properties: properties(lista) };
  }
  function enchimento(n, prefixo) {
    var out = [];
    for (var i = 0; i < n; i++) { out.push(paramFake(prefixo + i)); }
    return out;
  }

  var catalogo = {
    "Cor de Lumetri": function () {
      var lista = enchimento(19, "lum");
      lista.push(paramFake("Exposição", { surdo: !!opts.lumetriSurdo }));
      return criar("AE.ADBE Lumetri", "Cor de Lumetri", lista);
    },
    "Níveis": function () {
      return criar("PR.ADBE Levels", "Níveis", [
        paramFake("(RGB) Nível de entrada de preto"),
        paramFake("(RGB) Nível de entrada de branco", { surdo: !!opts.levelsSurdo })
      ]);
    },
    "Desvios cromáticos para VR": function () {
      var lista = enchimento(5, "vr");
      lista.push(paramFake("Desvio (vermelho)", { surdo: !!opts.cromaticoSurdo }));
      lista.push(paramFake("vr6"));
      lista.push(paramFake("Desvio (azul)", { surdo: !!opts.cromaticoSurdo }));
      return criar("AE.Mettle SkyBox Chromatic Aberrations", "Desvios cromáticos para VR", lista);
    },
    "Desfoque direcional (herdado)": function () {
      return criar("AE.ADBE Motion Blur", "Desfoque direcional (herdado)", [
        paramFake("Direção"),
        paramFake("Distância do desfoque", { surdo: !!opts.desfoqueSurdo })
      ]);
    }
  };

  comps.push(criar("AE.ADBE Opacity", "Opacidade", [paramFake("Opacidade")]));
  comps.push(criar("AE.ADBE Motion", "Movimento", [paramFake("Posição")]));

  var cl = clipeFake(4.25425, 5.67233333333333, 18.1848333333333);
  Object.defineProperty(cl, "components", { get: function () {
    var o = { numItems: comps.length };
    for (var i = 0; i < comps.length; i++) { o[i] = comps[i]; }
    return o;
  } });

  var qcl = {
    addVideoEffect: function (fx) {
      var fabrica = catalogo[fx && fx.name];
      if (!fabrica) { return; }
      // medido ao vivo (_04_probe_qeid.py): o Premiere pode inserir o novo
      // ANTES de um preexistente do mesmo tipo — o índice do fim não serve.
      var onde = (opts.inserirEm === undefined) ? comps.length : opts.inserirEm;
      comps.splice(onde, 0, fabrica());
    },
    getComponentAt: function (i) {
      var c = comps[i];
      if (!c) { return null; }
      return { id: c.qeId, matchName: c.matchName, name: c.displayName,
        remove: function () {
          for (var k = 0; k < comps.length; k++) {
            if (comps[k] === c) { comps.splice(k, 1); return; }
          }
        } };
    }
  };
  Object.defineProperty(qcl, "numComponents", { get: function () { return comps.length; } });

  return {
    cl: cl, qcl: qcl, comps: comps,
    qe: { project: {
      getVideoEffectByName: function (n) { return { name: catalogo[n] ? n : "" }; },
      getVideoEffectList: function () { return []; }
    } },
    nomes: function () {
      var out = [];
      for (var i = 0; i < comps.length; i++) { out.push(comps[i].displayName); }
      return out;
    }
  };
}

function ctxFlash(contexto, h, extra) {
  var estado = { ok: false, track: 2, start: 4.254, adicionados: [], reutilizados: [], avisos: [] };
  var ctx = {
    job: {}, alvo: {}, cl: h.cl, qcl: h.qcl,
    params: { cromatismo: 15, desfoque: 35 },
    preset: "assinatura", strength: 0.8, fps: 23.976,
    // janela REAL do Flash padrão da Livre: âncora "entrada", 6 frames
    win: contexto._fxWindow({ ancora: "entrada" }, {}, h.cl, {}, 23.976, 6),
    estado: estado
  };
  if (extra) { for (var k in extra) { if (extra.hasOwnProperty(k)) { ctx[k] = extra[k]; } } }
  return ctx;
}

// ================================================================
// (1) CAUSA RAIZ — a conferência precisa perguntar pelo que foi GRAVADO
test("_fxKeysUnicos: dois pontos no mesmo tempo de mídia viram um só, com o último valor (o pico)", function () {
  var c = carregar();
  var cl = clipeFake(4.25425, 5.67233333333333, 18.1848333333333);
  var win = c._fxWindow({ ancora: "entrada" }, {}, cl, {}, 23.976, 6);
  assert.equal(win.keyPeak, win.start, "âncora entrada: o pico cai no início da janela");
  var unicos = c._fxKeysUnicos(cl, c._fxTriplet(win, 0, 2, 0));
  assert.equal(unicos.length, 2, "3 pontos pedidos, 2 tempos distintos");
  assert.equal(unicos[0].v, 2, "no início manda o PICO (última escrita), não o 0");
  assert.equal(unicos[1].v, 0);
});

test("_fxApplyKeysVerified: Flash na ENTRADA confirma o que gravou (hoje devolve gravados=0 e mente)", function () {
  var c = carregar();
  var cl = clipeFake(4.25425, 5.67233333333333, 18.1848333333333);
  var win = c._fxWindow({ ancora: "entrada" }, {}, cl, {}, 23.976, 6);
  var param = paramFake("Exposição");
  var r = c._fxApplyKeysVerified(param, cl, c._fxTriplet(win, 0, 2, 0));
  assert.equal(r.ok, true, "os keyframes ficaram no clipe — a conferência tem de confirmar");
  assert.equal(r.gravados, 2);
  assert.equal(r.total, 2, "total é o que dá para gravar, não a lista crua de 3");
  var keys = param.getKeys();
  assert.equal(keys.length, 2);
  assert.equal(param.getValueAtTime(keys[0]), 2, "pico no primeiro frame (flash no corte)");
  assert.equal(param.getValueAtTime(keys[1]), 0);
});

test("_fxApplyKeysVerified: âncora no MEIO (3 tempos distintos) continua confirmando os 3", function () {
  var c = carregar();
  var cl = clipeFake(4.25425, 5.67233333333333, 18.1848333333333);
  var win = c._fxWindow({ ancora: "meio" }, {}, cl, {}, 23.976, 6);
  var r = c._fxApplyKeysVerified(paramFake("Exposição"), cl, c._fxTriplet(win, 0, 2, 0));
  assert.equal(r.ok, true);
  assert.equal(r.gravados, 3);
  assert.equal(r.total, 3);
});

test("_fxApplyKeysVerified: host que não guarda nada continua reprovando (sem falso positivo)", function () {
  var c = carregar();
  var cl = clipeFake(4.25425, 5.67233333333333, 18.1848333333333);
  var win = c._fxWindow({ ancora: "entrada" }, {}, cl, {}, 23.976, 6);
  var r = c._fxApplyKeysVerified(paramFake("Exposição", { surdo: true }), cl,
    c._fxTriplet(win, 0, 2, 0));
  assert.equal(r.ok, false);
  assert.equal(r.gravados, 0);
});

// ================================================================
// (2) MENSAGEM HONESTA
test("_fxResumoFlash: primeira tentativa confirmou tudo -> não enche o toast de aviso", function () {
  var c = carregar();
  assert.equal(c._fxResumoFlash([{ nome: "Cor de Lumetri", gravados: 2, total: 2, ok: true, entrou: true }]), "");
});

test("_fxResumoFlash: nada confirmou e tudo foi limpo -> diz que o clipe ficou como estava", function () {
  var c = carregar();
  var msg = c._fxResumoFlash([
    { nome: "Cor de Lumetri", gravados: 0, entrou: true, removido: true },
    { nome: "Níveis", gravados: 0, entrou: true, removido: true }
  ]);
  assert.match(msg, /Cor de Lumetri/);
  assert.match(msg, /N[íi]veis/);
  assert.match(msg, /ficou como estava/, "tem de dizer que o clipe não foi alterado");
  assert.doesNotMatch(msg, /apliquei/i, "não pode dizer que aplicou nada");
});

test("_fxResumoFlash: fallback aplicou -> diz COM O QUE aplicou e que a tentativa falha saiu", function () {
  var c = carregar();
  var msg = c._fxResumoFlash([
    { nome: "Cor de Lumetri", gravados: 0, entrou: true, removido: true },
    { nome: "Níveis", gravados: 2, total: 2, ok: true, entrou: true }
  ]);
  assert.match(msg, /apliquei o Flash com N[íi]veis/i);
  assert.match(msg, /Cor de Lumetri/);
  assert.doesNotMatch(msg, /ficou como estava/);
});

test("_fxResumoFlash: componente que NÃO saiu tem de ser denunciado (órfão nunca sem aviso)", function () {
  var c = carregar();
  var msg = c._fxResumoFlash([
    { nome: "Cor de Lumetri", gravados: 0, entrou: true, removido: false },
    { nome: "Níveis", gravados: 0, entrou: true, removido: true }
  ]);
  assert.match(msg, /Cor de Lumetri/);
  assert.match(msg, /n[ãa]o consegui tirar/i);
  assert.doesNotMatch(msg, /ficou como estava/, "com órfão no clipe, não dá para prometer que nada mudou");
});

// A recusa inline do tile passa por erroLeigo (livre.js:371), que corta em
// 120 caracteres: `if (m.length > 120) { m = m.slice(0, 118) + "…" }` — e
// fxAplicar ainda prefixa "V3 @ 4.254s: ". Reprovado ao vivo (08-r4-orfao-
// avisado-01-apos-flash.png): a recusa chegou na tela como "... (tentei Cor
// de Lumetri e Níveis); ATENÇÃO: não consegui ti…" — o editor ficou sabendo
// que ALGO sobrou, mas não O QUE sobrou. Aviso de órfão que não cabe na tela
// é órfão sem aviso.
function comoAparece(msg) {
  var naTela = "V3 @ 4.254s: " + msg;                 // prefixo de fxAplicar
  if (naTela.length > 120) { naTela = naTela.slice(0, 118) + "…"; }
  return naTela;
}

test("_fxResumoFlash: o NOME do órfão sobrevive ao corte de 120 chars da recusa", function () {
  var c = carregar();
  var naTela = comoAparece(c._fxResumoFlash([
    { nome: "Cor de Lumetri", gravados: 0, entrou: true, removido: false },
    { nome: "Níveis", gravados: 0, entrou: true, removido: false }
  ]));
  assert.match(naTela, /Cor de Lumetri/, "o editor precisa ler QUAL efeito sobrou");
  assert.match(naTela, /N[íi]veis/);
  assert.match(naTela, /n[ãa]o consegui tirar/i);
});

test("_fxResumoFlash: a promessa 'o clipe ficou como estava' sobrevive ao corte de 120 chars", function () {
  var c = carregar();
  var naTela = comoAparece(c._fxResumoFlash([
    { nome: "Cor de Lumetri", gravados: 0, entrou: true, removido: true },
    { nome: "Níveis", gravados: 0, entrou: true, removido: true }
  ]));
  assert.match(naTela, /ficou como estava/,
    "é a informação que decide se o editor precisa dar Ctrl+Z ou não");
});

test("_fxResumoFlash: confirmação parcial continua honesta (crédito parcial do R5-14)", function () {
  var c = carregar();
  var msg = c._fxResumoFlash([{ nome: "Cor de Lumetri", gravados: 2, total: 3, ok: false, entrou: true }]);
  assert.match(msg, /parte dos valores/i);
  assert.match(msg, /2 de 3/);
});

// ================================================================
// (3) REMOÇÃO DA INSTÂNCIA CERTA (só a que este código adicionou)
test("_fxQeIdAdicionado: acha o id novo mesmo quando o Premiere insere no MEIO da pilha", function () {
  var c = carregar();
  var h = hostFake({ inserirEm: 2 });
  c.qe = h.qe;
  var antes = c._fxQeComponentSnapshot(h.qcl);
  h.qcl.addVideoEffect({ name: "Cor de Lumetri" });
  var novo = c._fxQeIdAdicionado(antes, h.qcl);
  assert.equal(novo, "3", "o id da instância recém-criada");
  assert.deepEqual(h.nomes(), ["Opacidade", "Movimento", "Cor de Lumetri"]);
});

test("_fxRemoverComponenteQe: tira a instância do id pedido e confirma pelo DOM", function () {
  var c = carregar();
  var h = hostFake({});
  c.qe = h.qe;
  h.qcl.addVideoEffect({ name: "Cor de Lumetri" });   // "do editor"
  var antes = c._fxQeComponentSnapshot(h.qcl);
  h.qcl.addVideoEffect({ name: "Cor de Lumetri" });   // a do Flash
  var idNovo = c._fxQeIdAdicionado(antes, h.qcl);
  assert.equal(c._fxRemoverComponenteQe(h.qcl, h.cl, idNovo), true);
  assert.deepEqual(h.nomes(), ["Opacidade", "Movimento", "Cor de Lumetri"],
    "sobrou exatamente o Lumetri que já era do editor");
});

test("_fxRemoverComponenteQe: sem id confiável não remove nada (nunca chuta efeito do editor)", function () {
  var c = carregar();
  var h = hostFake({});
  c.qe = h.qe;
  h.qcl.addVideoEffect({ name: "Cor de Lumetri" });
  assert.equal(c._fxRemoverComponenteQe(h.qcl, h.cl, ""), false);
  assert.equal(c._fxRemoverComponenteQe(h.qcl, h.cl, "id-que-nao-existe"), false);
  assert.deepEqual(h.nomes(), ["Opacidade", "Movimento", "Cor de Lumetri"]);
});

// ================================================================
// (4) O FALLBACK INTEIRO
test("_fxRecipeFlashCore: caminho feliz aplica o brilho preferido com Níveis e NÃO tenta Lumetri", function () {
  var c = carregar();
  var h = hostFake({});
  c.qe = h.qe;
  var ctx = ctxFlash(c, h);
  assert.equal(c._fxRecipeFlashCore(ctx), true);
  var nomes = h.nomes();
  assert.ok(nomes.indexOf("Níveis") >= 0);
  assert.equal(nomes.indexOf("Cor de Lumetri"), -1,
    "não pode cair no fallback quando Níveis confirmou");
  var levelsComp = h.comps.filter(function (comp) { return comp.displayName === "Níveis"; })[0];
  var white = levelsComp.properties[1], keys = white.getKeys();
  assert.ok(white.getValueAtTime(keys[0]) <= 80,
    "Assinatura a 80% precisa baixar Input White o bastante para um clarão visível");
  assert.deepEqual(ctx.estado.avisos, [], "caminho feliz não fala nada");
});

test("_fxRecipeFlashCore: Níveis não confirma -> SAI do clipe antes de tentar Lumetri", function () {
  var c = carregar();
  var h = hostFake({ levelsSurdo: true });
  c.qe = h.qe;
  var ctx = ctxFlash(c, h);
  assert.equal(c._fxRecipeFlashCore(ctx), true, "o fallback aplicou de verdade");
  var nomes = h.nomes();
  assert.equal(nomes.indexOf("Níveis"), -1,
    "a tentativa que não confirmou não pode ficar no clipe");
  assert.ok(nomes.indexOf("Cor de Lumetri") >= 0);
  var lumetriComp = h.comps.filter(function (comp) { return comp.displayName === "Cor de Lumetri"; })[0];
  var exposure = lumetriComp.properties[19], exposureKeys = exposure.getKeys();
  assert.ok(exposure.getValueAtTime(exposureKeys[0]) >= 3,
    "o fallback também precisa manter um pico forte, não uma correção quase invisível");
  assert.equal(ctx.estado.adicionados.indexOf("Levels"), -1,
    "o que saiu não conta como adicionado");
  assert.match(ctx.estado.avisos.join(" | "), /apliquei o Flash com Cor de Lumetri/i);
});

test("_fxRecipeFlashCore: nada confirma -> clipe fica IDÊNTICO ao que era e a mensagem diz a verdade", function () {
  var c = carregar();
  var h = hostFake({ lumetriSurdo: true, levelsSurdo: true });
  c.qe = h.qe;
  var ctx = ctxFlash(c, h);
  assert.equal(c._fxRecipeFlashCore(ctx), false);
  assert.deepEqual(h.nomes(), ["Opacidade", "Movimento"],
    "nenhum órfão: nem base, nem desvio cromático, nem desfoque direcional");
  assert.deepEqual(ctx.estado.adicionados, []);
  var msg = ctx.estado.avisos.join(" | ");
  assert.match(msg, /ficou como estava/);
  assert.doesNotMatch(msg, /usando Levels/, "a mensagem velha prometia um fallback que também falhou");
});

test("_fxRecipeFlashCore: enfeite sem keyframe também não vira lixo permanente no clipe", function () {
  var c = carregar();
  var h = hostFake({ desfoqueSurdo: true });
  c.qe = h.qe;
  var ctx = ctxFlash(c, h);
  assert.equal(c._fxRecipeFlashCore(ctx), true);
  assert.equal(h.nomes().indexOf("Desfoque direcional (herdado)"), -1,
    "desfoque sem keyframe é borrão permanente na imagem — sai do clipe");
  assert.match(ctx.estado.avisos.join(" | "), /desfoque/i);
});

test("fxAplicar devolve o intervalo completo do Undo do Flash", function () {
  var c = carregar();
  var h = hostFake({});
  var undo = [];
  var addOriginal = h.qcl.addVideoEffect;
  h.qcl.addVideoEffect = function (fx) {
    var antes = h.comps.slice();
    addOriginal.call(h.qcl, fx);
    undo.push(function () {
      h.comps.splice.apply(h.comps, [0, h.comps.length].concat(antes));
    });
  };
  h.cl.projectItem = { nodeId: "midia-flash" };
  h.cl.name = "C2374.MP4";
  h.cl.isSpeedReversed = function () { return false; };
  h.cl.getSpeed = function () { return 100; };
  h.qcl.reversed = false;
  h.qcl.variableSpeed = false;
  h.qcl.speed = 100;
  var clips = { numItems: 1, 0: h.cl };
  var track = { clips: clips };
  var seq = { sequenceID: "seq-flash", videoTracks: { numTracks: 1, 0: track },
    getSettings: function () { return { videoFrameRate: { ticks: String(254016000000 / 30) } }; } };
  h.qcl.start = { seconds: 4.25425 };
  var qtrack = { numItems: 1, getItemAt: function () { return h.qcl; } };
  h.qe.project.getActiveSequence = function () {
    return { getVideoTrackAt: function () { return qtrack; } };
  };
  h.qe.project.undoStackIndex = function () { return undo.length; };
  h.qe.project.undo = function () { var passo = undo.pop(); if (passo) { passo(); } };
  c.qe = h.qe;
  c.app = { project: { activeSequence: seq }, enableQE: function () {} };

  var raw = c.fxAplicar(JSON.stringify({ familia: "flash", preset: "assinatura", fps: 30,
    dur_frames: 6, intensidade: 80, ancora: "entrada", params: { cromatismo: 15, desfoque: 35 },
    alvos: [{ track: 0, clipIndex: 0, start: 4.25425, nodeId: "midia-flash" }] }));
  var resposta = JSON.parse(String(raw).replace(/^OK\s+/, ""));

  assert.equal(resposta.aplicados, 1, String(raw));
  assert.deepEqual(JSON.parse(JSON.stringify(resposta.undo)), {
    sequenceID: "seq-flash", antes: 0, depois: undo.length, limite: undo.length + 2
  });
  assert.ok(resposta.undo.depois >= 2, "o Flash abriu mais de um passo no historico");
});
