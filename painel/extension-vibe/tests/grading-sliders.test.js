"use strict";
/* «Sliders do Grading» (26/08). Os campos numéricos do lápis viram slider +
   número lado a lado, SINCRONIZADOS — mas só onde a faixa é REAL.

   O Premiere não expõe min/max por script: sondado ao vivo em 26/08 num clipe
   que já existia, um parâmetro de efeito só oferece displayName + get/setValue,
   e o QE só tem getParamList / getParamValue / getParamControlValue (que
   devolve "0", uma string). Então cada faixa aqui tem FONTE, e onde não há
   fonte o campo continua número livre, sem slider: inventar um limite cortaria
   em silêncio um valor que hoje funciona na timeline do editor. */
var test = require("node:test");
var assert = require("node:assert/strict");
var fs = require("node:fs");
var path = require("node:path");
var H = require("./_carregar-vibe");

function elementoFake(tag) {
  return {
    tagName: tag, className: "", innerHTML: "", textContent: "", style: {},
    type: "", value: "", min: "", max: "", step: "", title: "", disabled: false,
    files: [], children: [], ouvintes: {},
    appendChild: function (c) { this.children.push(c); return c; },
    addEventListener: function (n, f) { (this.ouvintes[n] = this.ouvintes[n] || []).push(f); },
    disparar: function (n) {
      var l = this.ouvintes[n] || [];
      for (var i = 0; i < l.length; i++) { l[i]({}); }
    },
    setAttribute: function () {}, click: function () {},
    getContext: function () { return null; }, querySelector: function () { return null; }
  };
}

function documentoFake() {
  return {
    readyState: "complete", addEventListener: function () {},
    getElementById: function () { return null; },
    querySelector: function () { return null; },
    head: { appendChild: function () {} }, body: elementoFake("body"),
    createElement: function (t) { return elementoFake(t); }
  };
}

function montar() {
  var VIBE = {
    config: { PROJECT: "C:/repo", JSX: "C:/repo/jsx" },
    env: { isCEP: true, fs: {
      readdirSync: function () { return ["look-exemplo-33.cube"]; },
      readFileSync: function () { return ""; },
      existsSync: function () { return true; } } },
    ui: { toast: function () {} },
    ponte: {
      lerMemoria: function () { return {}; }, salvarMemoria: function () {},
      projetoAtual: function () { return { id: "p" }; },
      jsonDe: function (s) {
        try { return JSON.parse(String(s).replace(/^OK\s*/, "")); } catch (e) { return null; }
      },
      evalJsx: function () { return Promise.resolve('OK {"presets":[],"total":325}'); }
    }
  };
  var s = H.carregarVibe(["recusa.js", "grading.js"],
    { VIBE: VIBE, document: documentoFake() });
  return s.VIBE;
}

/* Abre o lápis e devolve os pares slider/número que ele desenhou. */
function lapis(VIBE, ajustes) {
  var host = elementoFake("div");
  VIBE.acoes.grading.popup(host, {
    ajustes: ajustes || JSON.parse(JSON.stringify(VIBE.grading.PADRAO)),
    salvar: function () {}, rodar: function () {}, fechar: function () {}
  });
  return lapisDe(host);
}

/* Os pares slider/numero de um host ja montado. */
function lapisDe(host) {
  var campos = [];
  (function varrer(no) {
    for (var i = 0; i < no.children.length; i++) {
      var f = no.children[i];
      if (f.className === "gd-medida") {
        var faixa = null, numero = null;
        for (var j = 0; j < f.children.length; j++) {
          if (f.children[j].type === "range") { faixa = f.children[j]; }
          if (f.children[j].type === "text") { numero = f.children[j]; }
        }
        campos.push({ faixa: faixa, numero: numero });
      }
      varrer(f);
    }
  }(host));
  return campos;
}

function porMax(campos, max) {
  for (var i = 0; i < campos.length; i++) {
    if (campos[i].faixa && campos[i].faixa.max === max) { return campos[i]; }
  }
  return null;
}

test("cada faixa do lápis tem FONTE — nenhum limite inventado", function () {
  var lim = montar().grading.LIMITES;
  var chaves = Object.keys(lim);
  assert.ok(chaves.length >= 5, "sumiram faixas do mapa");
  chaves.forEach(function (k) {
    assert.ok(lim[k].fonte && String(lim[k].fonte).length > 10,
      k + " sem fonte: limite sem prova e limite inventado");
    assert.ok(lim[k].max > lim[k].min, k + " com faixa vazia");
    assert.ok(lim[k].step > 0, k + " sem passo");
  });
});

test("os limites são os medidos, não os óbvios", function () {
  var lim = montar().grading.LIMITES;
  // o palpite óbvio para uma «Intensidade (%)» seria 0..100; o molde do preset
  // do Lumetri diz 0..200 — é por isso que a regra é nunca inventar
  assert.deepEqual([lim.lutIntensidade.min, lim.lutIntensidade.max], [0, 200]);
  assert.match(lim.lutIntensidade.fonte, /molde_preset_lumetri/);
  assert.deepEqual([lim.halationLimiar.min, lim.halationLimiar.max], [0, 1]);
  assert.equal(lim.halationLimiar.step, 0.01);
  ["halationVermelho", "halationVerde", "halationAzul"].forEach(function (k) {
    assert.deepEqual([lim[k].min, lim[k].max, lim[k].step], [0, 255, 1]);
    assert.match(lim[k].fonte, /jsx\/grading\.jsx/);
  });
});

test("faixa conhecida vira slider + número — e agora TODO campo tem faixa", function () {
  var campos = lapis(montar());
  assert.ok(campos.length >= 18, "o popup tem 18 campos numéricos (1 look + 10 bloom + 7 halation)");
  campos.forEach(function (c) {
    assert.ok(c.numero, "todo campo continua com o número visível e digitável");
    assert.ok(c.faixa, "todo campo tem slider: as 18 faixas foram medidas ao vivo");
  });
});

test("valor fora da faixa é TRAVADO no limite do efeito", function () {
  var VIBE = montar();
  var aj = JSON.parse(JSON.stringify(VIBE.grading.PADRAO));
  var alvo = porMax(lapis(VIBE, aj), "200");
  alvo.numero.value = "250";
  alvo.numero.disparar("change");
  // os limites sao os do proprio efeito (medidos por saturacao): o Premiere
  // trava no mesmo lugar, entao deixar 250 na tela seria mentir sobre o que foi
  // para a timeline
  assert.equal(aj.lutIntensidade, 200);
  assert.equal(alvo.numero.value, "200");
  assert.equal(alvo.faixa.value, "200");
});

test("abaixo do piso também trava", function () {
  var VIBE = montar();
  var aj = JSON.parse(JSON.stringify(VIBE.grading.PADRAO));
  var alvo = porMax(lapis(VIBE, aj), "200");
  alvo.numero.value = "-40";
  alvo.numero.disparar("change");
  assert.equal(aj.lutIntensidade, 0);
  assert.equal(alvo.numero.value, "0");
});

test("mexer no slider escreve no número e no ajuste", function () {
  var VIBE = montar();
  var aj = JSON.parse(JSON.stringify(VIBE.grading.PADRAO));
  var alvo = porMax(lapis(VIBE, aj), "200");        // Intensidade do LUT
  assert.ok(alvo, "não achei o campo da Intensidade do LUT");
  alvo.faixa.value = "160";
  alvo.faixa.disparar("input");
  assert.equal(alvo.numero.value, "160");
  assert.equal(aj.lutIntensidade, 160);
});

test("digitar no número move o slider (e aceita vírgula)", function () {
  var VIBE = montar();
  var aj = JSON.parse(JSON.stringify(VIBE.grading.PADRAO));
  var alvo = porMax(lapis(VIBE, aj), "1");          // limiar do Halation
  assert.ok(alvo, "não achei o campo do limiar do Halation");
  alvo.numero.value = "0,45";
  alvo.numero.disparar("change");
  assert.equal(aj.halationLimiar, 0.45);
  assert.equal(alvo.faixa.value, "0.45");
});

test("o par slider+número tem estilo próprio", function () {
  var js = fs.readFileSync(path.join(H.V4, "grading.js"), "utf8");
  assert.match(js, /\.gd-medida\{display:flex/);
  assert.match(js, /input\[type=range\]/);
  assert.match(js, /gd-numero/);
});

/* ------------------------------------------------------- blocos minimizáveis */
/* Pedido do dono (26/08, print): o popup abre com Look, Bloom e Halation
   FECHADOS, e o cabeçalho fechado tem que dizer o que está valendo. O chip
   «ligado/desligado» continua no cabeçalho — e clicar nele não pode abrir o
   bloco: ligar/desligar é um gesto, abrir é outro. */
function blocos(VIBE, ajustes) {
  var host = elementoFake("div");
  VIBE.acoes.grading.popup(host, {
    ajustes: ajustes || JSON.parse(JSON.stringify(VIBE.grading.PADRAO)),
    salvar: function () {}, rodar: function () {}, fechar: function () {}
  });
  var achados = [];
  (function varrer(no) {
    for (var i = 0; i < no.children.length; i++) {
      var f = no.children[i];
      if (f.className === "gd-bloco") {
        var cab = null, corpo = null;
        for (var j = 0; j < f.children.length; j++) {
          if (String(f.children[j].className).indexOf("gd-cab") === 0) { cab = f.children[j]; }
          if (f.children[j].className === "gd-corpo") { corpo = f.children[j]; }
        }
        var titulo = "", resumo = null, chip = null, seta = null;
        if (cab) {
          for (var k = 0; k < cab.children.length; k++) {
            var e = cab.children[k];
            if (e.tagName === "b") { titulo = e.innerHTML; }
            if (e.className === "gd-resumo") { resumo = e; }
            if (e.className === "gd-seta") { seta = e; }
            if (String(e.className).indexOf("gd-chip") === 0) { chip = e; }
          }
        }
        achados.push({ raiz: f, cab: cab, corpo: corpo, titulo: titulo,
          resumo: resumo, chip: chip, seta: seta });
      }
      varrer(f);
    }
  }(host));
  return { host: host, blocos: achados };
}

test("os três blocos nascem MINIMIZADOS toda vez que o popup abre", function () {
  var VIBE = montar();
  var r = blocos(VIBE);
  assert.equal(r.blocos.length, 3, "Look, Bloom e Halation");
  assert.deepEqual(r.blocos.map(function (b) { return b.titulo; }),
    ["Look (LUT)", "Bloom", "Halation"]);
  r.blocos.forEach(function (b) {
    assert.ok(b.corpo, b.titulo + " sem corpo recolhível");
    assert.equal(b.corpo.style.display, "none", b.titulo + " nasceu aberto");
    assert.equal(b.seta.innerHTML, "&#9656;", "seta fechada (▸)");
  });
  // abrir um e reabrir o popup: continua fechado (nao persiste estado)
  r.blocos[1].cab.disparar("click");
  assert.equal(r.blocos[1].corpo.style.display, "");
  var outro = blocos(VIBE);
  assert.equal(outro.blocos[1].corpo.style.display, "none",
    "o popup nao pode lembrar bloco aberto");
});

test("clique no cabeçalho expande e recolhe", function () {
  var b = blocos(montar()).blocos[1];
  b.cab.disparar("click");
  assert.equal(b.corpo.style.display, "");
  assert.equal(b.seta.innerHTML, "&#9662;", "seta aberta (▾)");
  assert.match(b.cab.className, /aberto/);
  b.cab.disparar("click");
  assert.equal(b.corpo.style.display, "none");
  assert.equal(b.seta.innerHTML, "&#9656;");
});

test("o chip liga e desliga SEM abrir o bloco", function () {
  var VIBE = montar();
  var aj = JSON.parse(JSON.stringify(VIBE.grading.PADRAO));
  var b = blocos(VIBE, aj).blocos[1];      // Bloom, nasce ligado
  var parou = false;
  b.chip.ouvintes.click.forEach(function (f) {
    f({ stopPropagation: function () { parou = true; } });
  });
  assert.ok(parou, "o chip precisa parar o clique antes de virar abrir/fechar");
  assert.equal(aj.bloomLigado, false, "o chip alternou o estado");
  assert.equal(b.corpo.style.display, "none", "e nao abriu o bloco");
});

test("o cabeçalho fechado conta o que está valendo", function () {
  var VIBE = montar();
  var aj = JSON.parse(JSON.stringify(VIBE.grading.PADRAO));
  aj.lut = "look-exemplo-33";
  var r = blocos(VIBE, aj);
  assert.equal(r.blocos[0].resumo.textContent, "look-exemplo-33 · 100 %");
  assert.equal(r.blocos[1].resumo.textContent, "42 %");
  assert.equal(r.blocos[2].resumo.textContent, "0,6", "número do jeito do editor");
});

test("mexer num campo repinta o resumo do cabeçalho", function () {
  var VIBE = montar();
  var aj = JSON.parse(JSON.stringify(VIBE.grading.PADRAO));
  var r = blocos(VIBE, aj);
  var campo = porMax(lapisDe(r.host), "100");   // Intensidade do Bloom
  assert.ok(campo, "não achei um campo 0..100");
  campo.faixa.value = "70";
  campo.faixa.disparar("input");
  assert.equal(r.blocos[1].resumo.textContent, "70 %");
});

test("a linha de estado dos looks fica visível com o bloco fechado", function () {
  var r = blocos(montar());
  var look = r.blocos[0];
  // o aviso e irmao do corpo, nao filho: some so se o bloco inteiro sumir
  var noCorpo = false, naRaiz = false;
  (function varrer(no, dentroDoCorpo) {
    for (var i = 0; i < no.children.length; i++) {
      var f = no.children[i];
      if (f.className === "gd-aviso") {
        if (dentroDoCorpo) { noCorpo = true; } else { naRaiz = true; }
      }
      varrer(f, dentroDoCorpo || f.className === "gd-corpo");
    }
  }(look.raiz, false));
  assert.ok(naRaiz, "é a linha que destrava o Grading: não pode ficar escondida");
  assert.ok(!noCorpo, "e não pode estar dentro do corpo recolhível");
});
