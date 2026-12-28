"use strict";
// wp7d / D1 (spec docs/superpowers/specs/2026-08-26-wp7-job-model-observabilidade-design.md).
//
// O card da Narrativa em Ajustes só sabia dizer "instalada" ou "não
// instalada". Numa máquina com DOIS layouts possíveis (o componente remoto em
// narrativa_root e a venv instalada em %LOCALAPPDATA%\DECUPA.VIDEO) isso
// esconde exatamente a pergunta que o editor faz quando a fala demora: QUAL
// motor está valendo, e ele usa a placa de vídeo? "Instalada" não responde
// nenhuma das duas.
//
// A resposta não pode ser um palpite do painel: quem sabe se o torch tem CUDA
// é o próprio interpretador que rodaria a transcrição. Daí o botão "conferir o
// motor" -> brain/narrativa/diagnostico.py DENTRO da venv da Narrativa
// (rodarPython com {venv: true}), que imprime uma linha de JSON puro colhida
// por ponte.js em retorno.ultimaJson.
//
// Nada aqui baixa ou instala coisa alguma: o CTA "Como instalar" continua sendo o
// único caminho de instalação, e "conferir o motor" só relata a verdade.
var test = require("node:test");
var assert = require("node:assert/strict");
var H = require("./_carregar-vibe");

// ---------------------------------------------------------------- DOM fake
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.className = "";
  this.children = [];
  this.disabled = false;
  this.listeners = {};
  this._texto = "";
}
Object.defineProperty(Elemento.prototype, "textContent", {
  get: function () {
    return this._texto + this.children.map(function (c) { return c.textContent; }).join("");
  },
  set: function (v) { this._texto = String(v == null ? "" : v); this.children = []; }
});
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return ""; },
  set: function () { this._texto = ""; this.children = []; }
});
Elemento.prototype.appendChild = function (el) { this.children.push(el); return el; };
Elemento.prototype.setAttribute = function () {};
Elemento.prototype.addEventListener = function (tipo, fn) { this.listeners[tipo] = fn; };
Elemento.prototype.click = function () { if (this.listeners.click) { this.listeners.click({}); } };

function todos(raiz, saida) {
  saida = saida || [];
  saida.push(raiz);
  raiz.children.forEach(function (filho) { todos(filho, saida); });
  return saida;
}
function botoes(raiz) {
  return todos(raiz).filter(function (el) { return el.tagName === "BUTTON"; });
}
function rotulos(raiz) {
  return botoes(raiz).map(function (el) { return el.textContent; });
}
function acharBotao(raiz, rotulo) {
  return botoes(raiz).filter(function (el) { return el.textContent === rotulo; })[0] || null;
}
// só a linha do resultado do diagnóstico (o caminho resolvido, que é um
// caminho de arquivo legítimo, mora em outro elemento)
function linhaDiagnostico(raiz) {
  var achados = todos(raiz).filter(function (el) {
    return /(^|\s)cr-diag(\s|$)/.test(String(el.className));
  });
  return achados.length ? achados[0].textContent : "";
}

// Estado do painel de mentira, com a MESMA superfície que estado.js expõe
// (get/patch) -- é onde o último diagnóstico fica guardado pra reaparecer
// quando o editor abre Ajustes de novo.
function estadoFake(inicial) {
  var dados = inicial || {};
  return {
    dados: function () { return dados; },
    get: function (k) { return k ? dados[k] : dados; },
    patch: function (obj) {
      for (var k in obj) { if (obj.hasOwnProperty(k)) { dados[k] = obj[k]; } }
    }
  };
}

var VENV = "C:/Users/editor/AppData/Local/DECUPA.VIDEO/current/.venv-narrativa/Scripts/python.exe";
var BRAIN = "J:/DECUPA-WORKTREES/beta/brain";

// opts: {instalada, venvId, candidatos, rodarPython, estado, semPonte}
function montar(opts) {
  opts = opts || {};
  var instalada = opts.instalada !== false;
  var chamadas = [];
  var toasts = [];
  var doc = {
    head: new Elemento("head"),
    createElement: function (tag) { return new Elemento(tag); },
    getElementById: function () { return null; }
  };
  var ponte = null;
  if (!opts.semPonte) {
    ponte = {
      rodarPython: function (script, args, aoProgresso, cfgOpts) {
        chamadas.push({ script: script, args: args, aoProgresso: aoProgresso, opts: cfgOpts });
        if (opts.rodarPython) { return opts.rodarPython(script, args, aoProgresso, cfgOpts); }
        return Promise.resolve({ ultimaJson: null });
      },
      buscarComponentesRemotos: function () { return Promise.resolve({ ok: true }); }
    };
  }
  var amb = H.carregarVibe(["componentes-remotos-estado.js"], {
    document: doc,
    setInterval: setInterval,
    clearInterval: clearInterval,
    VIBE: {
      env: {
        isCEP: true,
        fs: { existsSync: function (p) { return instalada && String(p) === VENV; } },
        dirname: function (p) { return String(p).replace(/\/[^\/]*$/, ""); },
        join: function (a, b) { return a + "/" + b; }
      },
      config: {
        PROJECT: "J:/DECUPA-WORKTREES/beta",
        BRAIN: BRAIN,
        VENV_PY: VENV,
        VENV_PY_ID: opts.hasOwnProperty("venvId") ? opts.venvId : "instalado-local",
        NARRATIVA_PY_CANDIDATES: opts.candidatos || null
      },
      ui: {
        botao: function (rotulo, cfgOpts) {
          var b = new Elemento("button");
          b.textContent = rotulo;
          if (cfgOpts && cfgOpts.onClick) { b.addEventListener("click", cfgOpts.onClick); }
          return b;
        },
        toast: function (msg, tipo) { toasts.push([msg, tipo]); }
      },
      estado: opts.estado === null ? undefined : (opts.estado || estadoFake()),
      ponte: ponte
    }
  });
  var host = new Elemento("div");
  amb.VIBE.componentesRemotos.render(host);
  return { VIBE: amb.VIBE, host: host, chamadas: chamadas, toasts: toasts };
}

// espera a fila de microtasks virar (o clique dispara uma Promise)
function assentar() {
  return Promise.resolve().then(function () {}).then(function () {}).then(function () {});
}

// ------------------------------------------------------------ (a) caminho
test("instalada: o card mostra em qual caminho e por qual candidato a Narrativa foi encontrada", function () {
  var m = montar({ instalada: true, venvId: "instalado-local" });
  var texto = m.host.textContent;
  assert.ok(texto.indexOf("em " + VENV + " (instalado-local)") >= 0,
    "o editor precisa ler o caminho resolvido e o id do candidato: " + texto);
});

test("sem VENV_PY_ID, o id sai da lista de candidatos (nada de inventar nome)", function () {
  var m = montar({
    instalada: true,
    venvId: "",
    candidatos: [
      { id: "instalado-remoto", caminho: "C:/outro/python.exe" },
      { id: "instalado-local", caminho: VENV }
    ]
  });
  assert.ok(m.host.textContent.indexOf("(instalado-local)") >= 0, m.host.textContent);
});

test("não instalada: nem caminho nem 'conferir o motor' — só o CTA de baixar", function () {
  var m = montar({ instalada: false });
  var texto = m.host.textContent;
  assert.equal(texto.indexOf("em " + VENV), -1, texto);
  assert.equal(rotulos(m.host).indexOf("conferir o motor"), -1, JSON.stringify(rotulos(m.host)));
  assert.ok(rotulos(m.host).indexOf("Como instalar") >= 0, JSON.stringify(rotulos(m.host)));
});

// --------------------------------------------------- (b) conferir o motor
test("'conferir o motor' roda brain/narrativa/diagnostico.py DENTRO da venv da Narrativa", function () {
  var m = montar({ instalada: true });
  var botao = acharBotao(m.host, "conferir o motor");
  assert.ok(botao, "o botão precisa existir quando a Narrativa está instalada");
  botao.click();
  assert.equal(m.chamadas.length, 1);
  assert.equal(m.chamadas[0].script, BRAIN + "/narrativa/diagnostico.py");
  assert.equal(m.chamadas[0].args.length, 0, "o diagnóstico não recebe argumento nenhum");
  assert.equal(m.chamadas[0].opts.venv, true,
    "sem {venv:true} o diagnóstico rodaria no Python principal e mentiria sobre o motor da fala");
});

test("'conferir o motor' NUNCA baixa nem instala nada", function () {
  var buscas = [];
  var m = montar({ instalada: true });
  m.VIBE.ponte.buscarComponentesRemotos = function (id) { buscas.push(id); return Promise.resolve({}); };
  acharBotao(m.host, "conferir o motor").click();
  assert.equal(buscas.length, 0);
});

test("com CUDA: diz a placa pelo nome", function () {
  var m = montar({
    instalada: true,
    rodarPython: function () {
      return Promise.resolve({ ultimaJson: {
        ok: true, python: "3.12.8", interpretador: VENV, torch: "2.13.0",
        cuda: true, device: "NVIDIA GeForce RTX 3070", whisperx: "3.8.6", ffmpeg: true, motivo: ""
      } });
    }
  });
  acharBotao(m.host, "conferir o motor").click();
  return assentar().then(function () {
    assert.ok(m.host.textContent.indexOf("torch 2.13.0 · GPU: NVIDIA GeForce RTX 3070") >= 0,
      m.host.textContent);
  });
});

test("sem CUDA: fala CPU e explica que a build não tem CUDA (não promete GPU)", function () {
  var m = montar({
    instalada: true,
    rodarPython: function () {
      return Promise.resolve({ ultimaJson: {
        ok: true, python: "3.12.8", interpretador: VENV, torch: "2.13.0",
        cuda: false, device: "CPU", whisperx: "3.8.6", ffmpeg: true, motivo: ""
      } });
    }
  });
  acharBotao(m.host, "conferir o motor").click();
  return assentar().then(function () {
    var texto = m.host.textContent;
    assert.ok(texto.indexOf("torch 2.13.0 · CPU — a build instalada não tem CUDA; a GPU entra na próxima etapa") >= 0,
      texto);
  });
});

test("ok=false: mostra o motivo leigo do brain, em tom de aviso", function () {
  var m = montar({
    instalada: true,
    rodarPython: function () {
      return Promise.resolve({ ultimaJson: {
        ok: false, python: "3.12.8", interpretador: VENV, torch: null,
        cuda: false, device: "CPU", whisperx: null, ffmpeg: false,
        motivo: "faltou o ffmpeg no ambiente da fala"
      } });
    }
  });
  acharBotao(m.host, "conferir o motor").click();
  return assentar().then(function () {
    assert.ok(m.host.textContent.indexOf("faltou o ffmpeg no ambiente da fala") >= 0, m.host.textContent);
    var aviso = todos(m.host).filter(function (el) {
      return String(el.className).indexOf("cr-diag-aviso") >= 0;
    });
    assert.equal(aviso.length, 1, "o resultado ruim tem que ficar visualmente diferente do bom");
  });
});

test("ok=true com motivo (ffmpeg faltando) não vira card verde: o recado continua visível", function () {
  var m = montar({
    instalada: true,
    rodarPython: function () {
      return Promise.resolve({ ultimaJson: {
        ok: true, python: "3.12.8", interpretador: VENV, torch: "2.13.0",
        cuda: false, device: "CPU", whisperx: "3.8.6", ffmpeg: false,
        motivo: "o motor de fala carregou, mas não achei o ffmpeg — a Narrativa precisa dele pra tirar o áudio do vídeo"
      } });
    }
  });
  acharBotao(m.host, "conferir o motor").click();
  return assentar().then(function () {
    var texto = linhaDiagnostico(m.host);
    assert.ok(texto.indexOf("torch 2.13.0 · CPU") >= 0, texto);
    assert.ok(texto.indexOf("não achei o ffmpeg") >= 0,
      "engolir o motivo deixaria o card bonito numa máquina onde a fala vai falhar: " + texto);
    var aviso = todos(m.host).filter(function (el) {
      return String(el.className).indexOf("cr-diag-aviso") >= 0;
    });
    assert.equal(aviso.length, 1);
  });
});

test("ponte ocupada: diz que não deu pra conferir agora, sem colar erro técnico na cara", function () {
  var m = montar({
    instalada: true,
    rodarPython: function () {
      return Promise.reject(new Error(
        "Já existe um processamento em andamento — espere terminar ou cancele antes de rodar de novo."
      ));
    }
  });
  acharBotao(m.host, "conferir o motor").click();
  return assentar().then(function () {
    var texto = m.host.textContent;
    assert.ok(texto.indexOf("não consegui conferir agora:") >= 0, texto);
    assert.ok(texto.indexOf("Já existe um processamento em andamento") >= 0, texto);
  });
});

test("erro cru do Python vira frase leiga — caminho de arquivo e Errno nunca aparecem", function () {
  var m = montar({
    instalada: true,
    rodarPython: function () {
      return Promise.reject(new Error(
        "C:/Users/editor/python.exe: can't open file " +
        "'J:\\beta\\brain\\narrativa\\diagnostico.py': [Errno 2] No such file or directory"
      ));
    }
  });
  acharBotao(m.host, "conferir o motor").click();
  return assentar().then(function () {
    var texto = linhaDiagnostico(m.host);
    assert.ok(texto.indexOf("não consegui conferir agora:") >= 0, texto);
    assert.ok(!/Errno/.test(texto), texto);
    assert.ok(!/\.py/.test(texto), texto);
    assert.ok(!/[A-Za-z]:[\\\/]/.test(texto), texto);
  });
});

test("resposta sem JSON nenhum não vira sucesso silencioso", function () {
  var m = montar({
    instalada: true,
    rodarPython: function () { return Promise.resolve({ ultimaJson: null }); }
  });
  acharBotao(m.host, "conferir o motor").click();
  return assentar().then(function () {
    var texto = m.host.textContent;
    assert.ok(texto.indexOf("não consegui conferir agora:") >= 0, texto);
    assert.equal(texto.indexOf("torch"), -1, texto);
  });
});

test("enquanto roda: 'conferindo…' e o botão desabilitado (nada de disparar duas vezes)", function () {
  var solta = null;
  var m = montar({
    instalada: true,
    rodarPython: function () { return new Promise(function (res) { solta = res; }); }
  });
  acharBotao(m.host, "conferir o motor").click();
  assert.ok(m.host.textContent.indexOf("conferindo…") >= 0, m.host.textContent);
  var botao = acharBotao(m.host, "conferir o motor");
  assert.equal(botao.disabled, true, "botão habilitado durante a conferência = dois processos disputando a venv");
  botao.click();
  assert.equal(m.chamadas.length, 1, "clique no botão desabilitado não pode disparar de novo");
  solta({ ultimaJson: { ok: true, torch: "2.13.0", cuda: false, device: "CPU" } });
  return assentar().then(function () {
    assert.equal(m.host.textContent.indexOf("conferindo…"), -1, m.host.textContent);
    assert.equal(acharBotao(m.host, "conferir o motor").disabled, false);
  });
});

// -------------------------------------------- (c) o resultado sobrevive
test("o resultado fica guardado no estado do painel, com a hora (ISO)", function () {
  var est = estadoFake();
  var m = montar({
    instalada: true,
    estado: est,
    rodarPython: function () {
      return Promise.resolve({ ultimaJson: { ok: true, torch: "2.13.0", cuda: false, device: "CPU" } });
    }
  });
  acharBotao(m.host, "conferir o motor").click();
  return assentar().then(function () {
    var salvo = est.get("narrativaDiagnostico");
    assert.ok(salvo, "sem guardar, o editor teria que rodar de novo a cada visita a Ajustes");
    assert.ok(salvo.texto.indexOf("torch 2.13.0") >= 0, JSON.stringify(salvo));
    assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(String(salvo.em)), "a hora precisa ser ISO: " + salvo.em);
  });
});

test("ao reabrir Ajustes o último resultado reaparece com a hora, sem rodar o Python de novo", function () {
  var est = estadoFake({
    narrativaDiagnostico: {
      texto: "torch 2.13.0 · CPU — a build instalada não tem CUDA; a GPU entra na próxima etapa",
      tom: "ok",
      em: "2026-08-26T14:07:00.000Z"
    }
  });
  var m = montar({
    instalada: true,
    estado: est,
    rodarPython: function () { throw new Error("não podia ter rodado nada só por abrir Ajustes"); }
  });
  assert.equal(m.chamadas.length, 0);
  var texto = m.host.textContent;
  assert.ok(texto.indexOf("torch 2.13.0 · CPU") >= 0, texto);
  assert.ok(/conferido às \d{2}:\d{2}/.test(texto), texto);
  assert.ok(acharBotao(m.host, "conferir o motor"), "e o botão continua ali pra conferir de novo");
});

test("sem VIBE.estado (harness magro) o painel não quebra e ainda mostra o resultado da sessão", function () {
  var m = montar({
    instalada: true,
    estado: null,
    rodarPython: function () {
      return Promise.resolve({ ultimaJson: { ok: true, torch: "2.13.0", cuda: true, device: "RTX 3070" } });
    }
  });
  acharBotao(m.host, "conferir o motor").click();
  return assentar().then(function () {
    assert.ok(m.host.textContent.indexOf("torch 2.13.0 · GPU: RTX 3070") >= 0, m.host.textContent);
  });
});

test("sem ponte que rode Python, o botão nem aparece (não oferece o que não dá pra fazer)", function () {
  var m = montar({ instalada: true, semPonte: true });
  assert.equal(rotulos(m.host).indexOf("conferir o motor"), -1, JSON.stringify(rotulos(m.host)));
  assert.ok(m.host.textContent.indexOf("em " + VENV) >= 0, "o caminho resolvido continua honesto");
});
