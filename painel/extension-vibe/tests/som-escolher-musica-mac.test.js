"use strict";
// B4 (BUGS-MAC.md) — «Outras origens → escolher arquivo…» não deixava escolher
// a música no Mac. A porta única de escolher música do disco mora em
// som-ui.js (VIBE.somArquivo) e a etapa 4 «Música e batida» a consome.
//
// O que este arquivo trava, e por quê:
//   - no Mac a janela é a do CEP (cep.fs.showOpenDialog(Ex)), SÍNCRONA e sem
//     depender de File.path — o <input type="file"> do CEF é justamente o que
//     falha lá;
//   - o filtro de extensões do CEP vai VAZIO. Com ponto, com "*.wav" ou com
//     MIME o NSOpenPanel do Mac desabilita TODO arquivo: a janela abre e não
//     deixa selecionar nada, que é o relato literal do B4. A conferência da
//     extensão é NOSSA, depois da escolha;
//   - o caminho pode voltar como URL file:// percent-encoded — sem decodificar
//     ele não existe pra ninguém (nem pra onda, nem pro analisar_trilha.py);
//   - nada de silêncio: cancelar devolve motivo vazio (o chamador fica quieto)
//     e qualquer outra falha devolve um recado com saída pro editor;
//   - fora do Mac NADA muda: o mecanismo comprovado desta base (input +
//     File.path, largada-ui.js:185-190) continua sendo o de sempre.
var test = require("node:test");
var assert = require("node:assert/strict");

var raiz = require("./_carregar-vibe.js");

// -------------------------------------------------------------- DOM fake
// (mesmo subconjunto mínimo dos outros testes de superfície desta pasta)
function Elemento(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this.textContent = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.value = ""; this.title = ""; this.type = "";
  this.parentNode = null; this.files = null; this.cliques = 0;
}
Elemento.prototype.appendChild = function (f) { f.parentNode = this; this.children.push(f); return f; };
Elemento.prototype.removeChild = function (f) {
  this.children = this.children.filter(function (x) { return x !== f; });
  f.parentNode = null; return f;
};
Elemento.prototype.addEventListener = function (t, fn) { this.listeners[t] = fn; };
Elemento.prototype.removeEventListener = function () {};
Elemento.prototype.setAttribute = function (n, v) { this.attributes[n] = String(v); };
Elemento.prototype.getAttribute = function (n) { return this.attributes[n] == null ? null : this.attributes[n]; };
Elemento.prototype.click = function () { this.cliques++; if (this.listeners.click) { this.listeners.click(); } };
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});
function criarDocumento() {
  return {
    head: new Elemento("head"), body: new Elemento("body"),
    createElement: function (t) { return new Elemento(t); },
    createTextNode: function (t) { return { nodeType: 3, textContent: String(t) }; },
    getElementById: function () { return null; },
    querySelector: function () { return null; }
  };
}

function ambiente(cepFs, isMac) {
  var doc = criarDocumento();
  var amb = raiz.carregarVibe(["som-ui.js", "diretor-args.js", "diretor-snapshot.js",
    "produzir.js", "produzir-musica.js"],
    { document: doc });
  amb.doc = doc;
  amb.VIBE.env = { isMac: !!isMac };
  amb.window.cep = cepFs ? { fs: cepFs } : undefined;
  amb.chamadas = { gradeAbrir: [], toasts: [] };
  amb.VIBE.ponte = {
    BRAIN: "/brain",
    projetoAtual: function () { return { id: "proj-1" }; },
    lerMemoria: function () { return {}; },
    salvarMemoria: function () { return {}; }
  };
  amb.VIBE.ui = { toast: function (m) { amb.chamadas.toasts.push(String(m)); } };
  amb.VIBE.grade = {
    abrir: function (host, ctx) { amb.chamadas.gradeAbrir.push({ host: host, ctx: ctx }); },
    ativa: function () { return false; },
    remontar: function () {}
  };
  amb.VIBE.fluxoGrade = { camadasDaSequencia: function () { return []; } };
  return amb;
}

// ------------------------------------------------------------- núcleo puro
test("caminho file:// percent-encoded vira caminho de disco", function () {
  var f = ambiente(null, false).VIBE.somArquivo._caminhoDeDialogo;
  assert.equal(f("file:///Users/eu/Minha%20Trilha.wav"), "/Users/eu/Minha Trilha.wav");
  assert.equal(f("file:///Volumes/SSD%20Externo/tema.mp3"), "/Volumes/SSD Externo/tema.mp3");
  assert.equal(f("file:///C:/Musicas/x.wav"), "C:/Musicas/x.wav");
  assert.equal(f("/Users/eu/ja e caminho.aif"), "/Users/eu/ja e caminho.aif");
  assert.equal(f("D:\\EVENTOS\\mix.wav"), "D:/EVENTOS/mix.wav");
  assert.equal(f(""), "");
  assert.equal(f(null), "");
});

test("a conferência da extensão é NOSSA (por isso o filtro do CEP pode ir vazio)",
  function () {
    var p = ambiente(null, false).VIBE.somArquivo._pareceMusica;
    ["/a/b.wav", "/a/b.MP3", "/a/b.aif", "/a/b.aiff", "/a/b.m4a", "/a/b.flac"]
      .forEach(function (c) { assert.ok(p(c), "devia aceitar: " + c); });
    ["/a/b.txt", "/a/b", "/a/b.mov.txt", ""]
      .forEach(function (c) { assert.ok(!p(c), "não devia aceitar: " + c); });
  });

// -------------------------------------------------------------- Mac / CEP
test("no Mac a janela é a do CEP, com filtro VAZIO e caminho decodificado",
  function () {
    var vistos = [];
    var cepFs = {
      showOpenDialogEx: function (multi, dir, titulo, inicial, tipos) {
        vistos.push({ multi: multi, dir: dir, tipos: tipos });
        return { err: 0, data: ["file:///Users/eu/Trilha%20do%20Evento.wav"] };
      }
    };
    var amb = ambiente(cepFs, true);
    var pego = null, falhou = null;
    amb.VIBE.somArquivo.escolherMusica(function (c) { pego = c; },
      function (m) { falhou = m; });
    assert.equal(pego, "/Users/eu/Trilha do Evento.wav");
    assert.equal(falhou, null);
    assert.equal(vistos.length, 1);
    assert.equal(vistos[0].tipos.length, 0,
      "filtro com extensão desabilita TODO arquivo no NSOpenPanel do Mac");
    assert.equal(vistos[0].multi, false);
    assert.equal(vistos[0].dir, false);
    assert.equal(amb.doc.body.children.length, 0,
      "no Mac nem se cria a entrada de arquivo — a porta é a do CEP");
  });

test("cancelar o Finder não vira erro: motivo vazio e ninguém fala nada",
  function () {
    var cepFs = { showOpenDialogEx: function () { return { err: 0, data: [] }; } };
    var amb = ambiente(cepFs, true);
    var pego = null, motivo = "nunca chamou";
    amb.VIBE.somArquivo.escolherMusica(function (c) { pego = c; },
      function (m) { motivo = m; });
    assert.equal(pego, null);
    assert.equal(motivo, "");
  });

test("arquivo que não é música é recusado COM motivo, nunca em silêncio",
  function () {
    var cepFs = {
      showOpenDialogEx: function () { return { err: 0, data: ["/Users/eu/roteiro.txt"] }; }
    };
    var amb = ambiente(cepFs, true);
    var pego = null, motivo = null;
    amb.VIBE.somArquivo.escolherMusica(function (c) { pego = c; },
      function (m) { motivo = m; });
    assert.equal(pego, null);
    assert.ok(/roteiro\.txt/.test(motivo) && /\.wav/.test(motivo), motivo);
  });

test("sem cep.fs a entrada de arquivo de sempre continua valendo — e falha com nome",
  function () {
    var amb = ambiente(null, true);
    var pego = null, motivo = null;
    amb.VIBE.somArquivo.escolherMusica(function (c) { pego = c; },
      function (m) { motivo = m; });
    var inp = amb.doc.body.children[0];
    assert.ok(inp && inp.type === "file");
    assert.equal(inp.cliques, 1);
    // o CEF devolvendo o arquivo SEM path: cair no f.name era a morte calada
    inp.files = [{ name: "trilha.wav" }];
    inp.listeners.change();
    assert.equal(pego, null);
    assert.ok(/trilha\.wav/.test(motivo) && /projeto|timeline/.test(motivo), motivo);
  });

test("fora do Mac nada muda: input + File.path, o mecanismo comprovado",
  function () {
    var amb = ambiente(null, false);
    var pego = null;
    amb.VIBE.somArquivo.escolherMusica(function (c) { pego = c; }, function () {});
    var inp = amb.doc.body.children[0];
    inp.files = [{ name: "mix.wav", path: "D:\\EVENTOS\\mix.wav" }];
    inp.listeners.change();
    assert.equal(pego, "D:/EVENTOS/mix.wav");
  });

// -------------------------------------------------- a etapa 4 ponta a ponta
test("etapa 4 no Mac: «Um arquivo do computador» entrega a música JÁ resolvida",
  function () {
    var cepFs = {
      showOpenDialogEx: function () {
        return { err: 0, data: ["file:///Users/eu/Tema%20Final.mp3"] };
      }
    };
    var amb = ambiente(cepFs, true);
    amb.VIBE.produzirMusica.escolherOrigem("arquivo");
    assert.equal(amb.chamadas.gradeAbrir.length, 1,
      "a origem abre o assistente REAL (VIBE.grade.abrir), não um motor novo");
    var ctx = amb.chamadas.gradeAbrir[0].ctx;
    assert.equal(ctx.musicaBriefing.path, "/Users/eu/Tema Final.mp3",
      "o caminho já resolvido vai junto — o assistente não reabre janela nenhuma");
    assert.equal(ctx.origemInicial, "projeto",
      "é a MESMA porta do «Usar esta música e ler a batida» do passo 1");
  });

test("etapa 4 fora do Mac: segue o origemInicial de sempre, sem desvio",
  function () {
    var amb = ambiente(null, false);
    amb.VIBE.produzirMusica.escolherOrigem("arquivo");
    assert.equal(amb.chamadas.gradeAbrir.length, 1);
    assert.equal(amb.chamadas.gradeAbrir[0].ctx.origemInicial, "arquivo");
    assert.ok(!amb.chamadas.gradeAbrir[0].ctx.musicaBriefing);
  });
