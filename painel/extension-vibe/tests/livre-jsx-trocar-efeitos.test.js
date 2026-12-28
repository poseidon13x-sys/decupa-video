"use strict";
// Fila de correções bateria R5-R8, item 6 (achado ao vivo 17/08, R8-02):
// "Trocar" (livreTrocarClipe, jsx/livre.jsx) captura TODO o tratamento
// (Motion/Opacity + efeitos) do clipe alvo antes de plantar o subclipe
// novo. _lvCapturarTratamento abortava a troca INTEIRA ("ERRO nada foi
// alterado: ...") assim que UM parâmetro de UM efeito não desse pra
// copiar com segurança — reproduzido ao vivo com "Anomalia digital para
// VR" (VR Digital Glitch, Mettle SkyBox): clipe com Glow+Bounce+Glitch
// acumulados, Trocar recusava com "não consigo copiar um parâmetro de
// Anomalia digital para VR", mesmo Motion/Opacity/Glow/Bounce sendo 100%
// capturáveis. Fix: separar "efeito ADICIONADO" (tipo==="effect": Glow,
// Bounce/Geometry2, Glitch, Lumetri...) de "intrínseco obrigatório"
// (tipo==="motion"/"opacity", exigidos por _lvReaplicarTratamento via
// viuMotion/viuOpacity) — um efeito incompatível agora é PULADO com aviso
// leigo (snap.avisos), não aborta o lote; um intrínseco incompatível
// continua abortando (mais arriscado copiar Motion/Opacity pela metade).
//
// _lvCapturarComponente é lógica PURA sobre um `comp`/`props` fake (mesmo
// contrato de .matchName/.displayName/.properties/.getValue/.setValue/
// .isTimeVarying que o Premiere real expõe) — testável fora do host. A
// única chamada host-dependente (_lvEfeitoQE, precisa de app/qe reais) só
// roda quando TODOS os parâmetros do efeito já passaram — os testes abaixo
// disparam a falha ANTES desse ponto (parâmetro ilegível), então não
// dependem do host; o caminho "efeito 100% capturável entra em
// snap.efeitos" foi reprovado ao vivo no painel (ver relatório da missão).
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var vm = require("node:vm");

var JSX = path.join(__dirname, "..", "..", "jsx", "livre.jsx");

function carregarFuncoesPuras() {
  var contexto = { console: console };
  vm.createContext(contexto);
  vm.runInContext(fs.readFileSync(JSX, "utf8"), contexto, { filename: JSX });
  return contexto;
}

function fakeParam(displayName, value, opts) {
  opts = opts || {};
  return {
    displayName: displayName,
    isTimeVarying: function () { return !!opts.timeVarying; },
    getValue: function () { return value; },
    setValue: opts.semSetValue ? undefined : function () {}
  };
}
function fakeProps(lista) {
  var arr = lista.slice();
  arr.numItems = arr.length;
  return arr;
}
function fakeComp(matchName, displayName, props) {
  return { matchName: matchName, displayName: displayName, properties: props };
}
function fakeClipe(comps) {
  var arr = comps.slice();
  arr.numItems = arr.length;
  return { components: arr };
}

// ---------------------------------------------------- _lvCapturarComponente
test("_lvCapturarComponente: componente intrínseco (motion) com parâmetro seguro e estático -> ok", function () {
  var ctx = carregarFuncoesPuras();
  var props = fakeProps([fakeParam("Position", [0, 0])]);
  var comp = fakeComp("AE.ADBE Motion", "Movimento", props);
  var r = ctx._lvCapturarComponente(comp, { matchName: "AE.ADBE Motion", displayName: "Movimento" },
    "motion", props, props.numItems);
  assert.equal(r.ok, true);
  assert.equal(r.cs.parametros.length, 1);
});

test("_lvCapturarComponente: parâmetro sem displayName (ilegível) -> ok:false com motivo leigo", function () {
  var ctx = carregarFuncoesPuras();
  var props = fakeProps([fakeParam("", 0)]);
  var comp = fakeComp("AE.Mettle SkyBox Digital Glitch", "Anomalia digital para VR", props);
  var r = ctx._lvCapturarComponente(comp, { matchName: "AE.Mettle SkyBox Digital Glitch", displayName: "Anomalia digital para VR" },
    "effect", props, props.numItems);
  assert.equal(r.ok, false);
  assert.match(r.motivo, /Anomalia digital para VR/);
});

test("_lvCapturarComponente: parâmetro com keyframe -> ok:false", function () {
  var ctx = carregarFuncoesPuras();
  var props = fakeProps([fakeParam("Master Amplitude", 50, { timeVarying: true })]);
  var comp = fakeComp("AE.Mettle SkyBox Digital Glitch", "Anomalia digital para VR", props);
  var r = ctx._lvCapturarComponente(comp, { matchName: "AE.Mettle SkyBox Digital Glitch", displayName: "Anomalia digital para VR" },
    "effect", props, props.numItems);
  assert.equal(r.ok, false);
  assert.match(r.motivo, /keyframe/);
});

// ---------------------------------------------------- _lvCapturarTratamento
// contrato mínimo pra passar o gate: 1 Motion + 1 Opacity capturáveis
// (viuMotion/viuOpacity, exigido por _lvReaplicarTratamento).
function comMotionEOpacity(extras) {
  var propsMotion = fakeProps([fakeParam("Position", [0, 0])]);
  var propsOpacity = fakeProps([fakeParam("Opacity", 100)]);
  return fakeClipe([
    fakeComp("AE.ADBE Motion", "Movimento", propsMotion),
    fakeComp("AE.ADBE Opacity", "Opacidade", propsOpacity)
  ].concat(extras || []));
}

test("_lvCapturarTratamento: efeito (Glitch) com parâmetro ilegível é PULADO com aviso — não aborta o lote", function () {
  var ctx = carregarFuncoesPuras();
  var propsGlitch = fakeProps([fakeParam("", 0)]); // dispara a falha ANTES do _lvEfeitoQE (host)
  var glitch = fakeComp("AE.Mettle SkyBox Digital Glitch", "Anomalia digital para VR", propsGlitch);
  var clipe = comMotionEOpacity([glitch]);

  var snap = ctx._lvCapturarTratamento(clipe);

  assert.equal(snap.ok, true, "o lote inteiro não pode abortar por causa de 1 efeito incompatível");
  assert.equal(snap.intrinsecos.length, 2, "Motion e Opacity, os dois capturados normalmente");
  assert.equal(snap.efeitos.length, 0, "o Glitch incompatível não entra na lista de efeitos a reaplicar");
  assert.ok(snap.avisos && snap.avisos.length >= 1, "precisa sobrar um aviso leigo sobre o que foi pulado");
  assert.ok(snap.avisos.some(function (a) { return /Anomalia digital para VR/.test(a); }),
    "o aviso precisa nomear o efeito pulado. avisos: " + JSON.stringify(snap.avisos));
});

test("_lvCapturarTratamento: efeito incompatível pulado não impede OUTRO efeito válido (parâmetro ok) de tentar entrar", function () {
  var ctx = carregarFuncoesPuras();
  var propsGlitch = fakeProps([fakeParam("", 0)]);
  var glitch = fakeComp("AE.Mettle SkyBox Digital Glitch", "Anomalia digital para VR", propsGlitch);
  // Glow com parâmetro 100% legível -- só falha depois, no _lvEfeitoQE (host,
  // indisponível neste sandbox) -- ainda assim precisa ser um SKIP (aviso),
  // nunca um abort do lote inteiro, igual ao Glitch acima.
  var propsGlow = fakeProps([fakeParam("Intensity", 60)]);
  var glow = fakeComp("AE.Impact_Wonder_Glow_FX", "Glow", propsGlow);
  var clipe = comMotionEOpacity([glitch, glow]);

  var snap = ctx._lvCapturarTratamento(clipe);

  assert.equal(snap.ok, true);
  assert.equal(snap.intrinsecos.length, 2);
  assert.equal(snap.avisos.length, 2, "os dois efeitos ficaram incompatíveis neste sandbox (sem QE real) e viram 2 avisos, não 1 abort. avisos: " + JSON.stringify(snap.avisos));
});

test("_lvCapturarTratamento: parâmetro ilegível num INTRÍNSECO (Motion) continua abortando o lote inteiro", function () {
  var ctx = carregarFuncoesPuras();
  var propsMotionRuim = fakeProps([fakeParam("", 0)]);
  var propsOpacity = fakeProps([fakeParam("Opacity", 100)]);
  var clipe = fakeClipe([
    fakeComp("AE.ADBE Motion", "Movimento", propsMotionRuim),
    fakeComp("AE.ADBE Opacity", "Opacidade", propsOpacity)
  ]);

  var snap = ctx._lvCapturarTratamento(clipe);

  assert.equal(snap.ok, false,
    "Motion/Opacity são obrigatórios pro contrato de reaplicação — continuam estritos, sem pular pela metade");
  assert.match(snap.motivo, /Movimento/);
});
