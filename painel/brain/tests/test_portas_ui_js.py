"""Comportamento da biblioteca de Transicoes no JavaScript real do painel."""

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
PORTAS_JS = ROOT / "extension-vibe" / "js" / "v4" / "portas.js"


HARNESS = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

function classes(node) {
  return String(node.className || "").split(/\s+/).filter(Boolean);
}
function setClasses(node, values) { node.className = values.join(" "); }

function Nodo(tag) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = [];
  this.parentNode = null;
  this.className = "";
  this.attributes = {};
  this.listeners = {};
  this.style = {cssText:""};
  this._innerHTML = "";
  this._textContent = "";
  const self = this;
  this.classList = {
    add: function (name) {
      const now = classes(self); if (now.indexOf(name) < 0) { now.push(name); }
      setClasses(self, now);
    },
    remove: function (name) {
      setClasses(self, classes(self).filter(function (value) { return value !== name; }));
    },
    toggle: function (name, force) {
      const has = this.contains(name);
      const next = force === undefined ? !has : !!force;
      if (next) { this.add(name); } else { this.remove(name); }
      return next;
    },
    contains: function (name) { return classes(self).indexOf(name) >= 0; }
  };
}
Object.defineProperty(Nodo.prototype, "innerHTML", {
  get: function () { return this._innerHTML; },
  set: function (value) { this._innerHTML = String(value == null ? "" : value); this.children = []; }
});
Object.defineProperty(Nodo.prototype, "textContent", {
  get: function () { return this._textContent; },
  set: function (value) { this._textContent = String(value == null ? "" : value); }
});
Object.defineProperty(Nodo.prototype, "isConnected", {
  get: function () {
    let atual = this;
    while (atual) {
      if (atual === document.body || atual === document.head) { return true; }
      atual = atual.parentNode;
    }
    return false;
  }
});
Nodo.prototype.appendChild = function (child) {
  this.children.push(child); child.parentNode = this; return child;
};
Nodo.prototype.removeChild = function (child) {
  const i = this.children.indexOf(child);
  if (i >= 0) { this.children.splice(i, 1); }
  child.parentNode = null; return child;
};
Nodo.prototype.setAttribute = function (name, value) {
  this.attributes[name] = String(value);
};
Nodo.prototype.getAttribute = function (name) {
  return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
};
Nodo.prototype.removeAttribute = function (name) { delete this.attributes[name]; };
Nodo.prototype.addEventListener = function (name, fn) {
  (this.listeners[name] = this.listeners[name] || []).push(fn);
};
Nodo.prototype.disparar = function (name, props) {
  const ev = {stopPropagation:function () {}, preventDefault:function () {},
    target:this, currentTarget:this};
  Object.keys(props || {}).forEach(function (key) { ev[key] = props[key]; });
  (this.listeners[name] || []).slice().forEach(function (fn) { fn(ev); });
};
Nodo.prototype.querySelector = function (selector) { return procurar(this, selector)[0] || null; };
Nodo.prototype.querySelectorAll = function (selector) { return procurar(this, selector); };

function combina(node, selector) {
  if (selector.charAt(0) === ".") { return node.classList.contains(selector.slice(1)); }
  return node.tagName.toLowerCase() === selector.toLowerCase();
}
function procurar(root, selector) {
  const saida = [];
  function andar(node) {
    node.children.forEach(function (child) {
      if (combina(child, selector)) { saida.push(child); }
      andar(child);
    });
  }
  andar(root); return saida;
}
function dentro(node, ancestral) {
  let atual = node;
  while (atual) { if (atual === ancestral) { return true; } atual = atual.parentNode; }
  return false;
}

const midia = {audio:[], video:[], atribuicoes:[], rejeitarAudio:false, rejeitarVideo:false};
function criarMidia(tag) {
  const node = new Nodo(tag);
  node.paused = true; node.playCount = 0; node.pauseCount = 0;
  node.play = function () {
    node.playCount += 1; node.paused = false;
    const rejeitar = tag === "audio" ? midia.rejeitarAudio : midia.rejeitarVideo;
    if (tag === "audio") { midia.rejeitarAudio = false; } else { midia.rejeitarVideo = false; }
    if (rejeitar) { node.paused = true; return Promise.reject(new Error("codec indisponivel")); }
    return Promise.resolve();
  };
  node.pause = function () { node.pauseCount += 1; node.paused = true; };
  let src = "";
  Object.defineProperty(node, "src", {
    get: function () { return src; },
    set: function (value) {
      midia.atribuicoes.push({tag:tag, valor:String(value)});
      src = encodeURI(String(value)).replace(/%25([0-9a-f]{2})/gi, "%$1");
    }
  });
  midia[tag].push(node);
  return node;
}

const document = {
  head:new Nodo("head"), body:new Nodo("body"),
  createElement:function (tag) {
    return tag === "audio" || tag === "video" ? criarMidia(tag) : new Nodo(tag);
  },
  getElementById:function (id) {
    return procurar(document.head, "style").concat(procurar(document.body, "style")).filter(function (n) {
      return n.id === id;
    })[0] || null;
  }
};

const toasts = [];
function h(tag, cls, html) {
  const node = document.createElement(tag);
  if (cls) { node.className = cls; }
  if (html != null) { node.innerHTML = html; }
  return node;
}
const ui = {
  h:h,
  toast:function (msg, tipo) { toasts.push({msg:String(msg), tipo:tipo}); },
  chip:function (label, count, ativo, opts) {
    const node = h("button", "chip" + (ativo ? " on" : ""), String(label));
    if (opts && opts.onClick) { node.addEventListener("click", opts.onClick); }
    return node;
  },
  ajudaBtn:function () { return h("button", "help-btn", "?"); },
  sliderVivo:function (label, min, max, value) {
    const el = h("div", "sl"); let atual = Number(value); let cb = null;
    return {el:el, valor:function () { return atual; }, aoMudar:function (fn) { cb = fn; }};
  },
  botao:function (label, opts) {
    const node = h("button", "btn " + ((opts && opts.classe) || ""));
    node.appendChild(h("span", null, label));
    if (opts && opts.onClick) { node.addEventListener("click", opts.onClick); }
    return node;
  }
};
const icons = {svg:function (name) { return "<svg data-icone=\"" + name + "\"></svg>"; }};

let catalogoAtual = null;
let memoriaAtual = {};
const leiturasFs = [];
function catalogo(qtdSfx) {
  const sfx = [];
  for (let i = 0; i < qtdSfx; i += 1) {
    sfx.push({
      id:"sfx_" + i,
      desc:i === 0 ? "Som Joao #1.wav" : (i === 1 ? "Falha Joao #2.wav" : "Som " + i),
      categoria:i % 2 ? "impacto" : "whoosh",
      file:i === 0 ? "lib/sfx/Som Joao #1.wav" :
        (i === 1 ? "lib/sfx/Falha Joao #2.wav" : "lib/sfx/Som " + i + ".wav"),
      dur:1.25, grupo:"transicao", licenca:"propria"
    });
  }
  return {overlays:[{
    id:"overlay_film_Joao_#1", tags:["film"],
    file:"lib/overlays/Overlay Joao #1.mp4", thumb:"thumbs/Overlay Joao #1.jpg",
    dur:1.5, w:1920, h:1080, licenca:"propria"
  }], sfx:sfx};
}

const VIBE = {
  ui:ui, icons:icons,
  estado:{acao:function () {}},
  ponte:{lerMemoria:function () { return memoriaAtual; }, salvarMemoria:function () {}, evalJsx:function () { return Promise.resolve("OK"); }},
  env:{
    isCEP:true,
    fs:{existsSync:function (p) { leiturasFs.push({tipo:"exists", path:String(p)}); return true; },
      readFileSync:function (p) { leiturasFs.push({tipo:"read", path:String(p)}); return JSON.stringify(catalogoAtual); }},
    join:function () { return Array.prototype.slice.call(arguments).join("/"); }
  },
  config:{PROJECT:"C:/repo", JSX:"C:/repo/jsx"}
};
const context = {
  window:{VIBE:VIBE, confirm:function () { return true; }}, document:document,
  console:console, Promise:Promise, JSON:JSON, Array:Array, Object:Object, String:String,
  Number:Number, Boolean:Boolean, Math:Math, Date:Date, RegExp:RegExp, Error:Error,
  encodeURI:encodeURI, isFinite:isFinite, setTimeout:function () { return 1; }, clearTimeout:function () {}
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(process.argv[1], "utf8"), context, {filename:process.argv[1]});

function montar(qtdSfx) {
  catalogoAtual = catalogo(qtdSfx);
  memoriaAtual = {};
  leiturasFs.length = 0;
  const pop = h("div", "dk-pop");
  const host = h("div", null);
  pop.appendChild(host); document.body.appendChild(pop);
  VIBE.tools.transicoes(host);
  return {pop:pop, host:host};
}
function montarComCatalogo(cat, memoria) {
  catalogoAtual = cat;
  memoriaAtual = memoria || {};
  leiturasFs.length = 0;
  const pop = h("div", "dk-pop");
  const host = h("div", null);
  pop.appendChild(host); document.body.appendChild(pop);
  VIBE.tools.transicoes(host);
  return {pop:pop, host:host};
}
function flush() { return Promise.resolve().then(function () { return Promise.resolve(); }); }
function linhaSom(root, nome) {
  return root.querySelectorAll(".pt-sfxrow").filter(function (linha) {
    const rotulo = linha.querySelector(".pt-nm");
    return rotulo && rotulo.innerHTML === nome;
  })[0] || null;
}
"""


def _rodar(cenario: str) -> None:
    resultado = subprocess.run(
        ["node", "-e", HARNESS + cenario, str(PORTAS_JS)],
        cwd=ROOT,
        check=False,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    assert resultado.returncode == 0, resultado.stderr


def test_video_e_audio_ficam_abertos_com_scrolls_independentes_e_acoes_fixas():
    _rodar(
        r"""
const view = montarComCatalogo(catalogo(725), {
  transicoes:{secoes:{video:false, audio:false}, ajustes_abertos:true}
});
assert.strictEqual(view.pop.classList.contains("pt-pop"), true,
  "o pop-up precisa desligar o scroll externo");
assert.strictEqual(view.host.classList.contains("pt-host"), true);
const wrap = view.host.querySelector(".pt-transicoes");
const par = wrap && wrap.querySelector(".pt-par");
const biblioteca = wrap && wrap.querySelector(".pt-biblioteca");
const controles = wrap && wrap.querySelector(".pt-ctl");
const acoes = wrap && wrap.querySelector(".pt-acoes");
assert.ok(wrap && par && biblioteca && controles && acoes,
  "par, biblioteca, ajustes e acoes precisam de regioes separadas");
assert.ok(wrap.children.indexOf(par) < wrap.children.indexOf(biblioteca));
assert.ok(wrap.children.indexOf(biblioteca) < wrap.children.indexOf(controles));
assert.ok(wrap.children.indexOf(controles) < wrap.children.indexOf(acoes));
assert.strictEqual(controles.tagName, "SECTION", "ajustes usam uma barra operavel, sem details");
assert.strictEqual(controles.classList.contains("aberto"), true,
  "a memoria explicita dos ajustes continua respeitada");
assert.ok(controles.querySelector(".pt-ctl-bar"), "ajustes continuam descobriveis em uma barra curta");
assert.strictEqual(controles.querySelector("summary"), null,
  "o resumo textual antigo morre junto com o details");
const video = biblioteca.querySelector(".pt-painel-video");
const audio = biblioteca.querySelector(".pt-painel-audio");
const divisor = biblioteca.querySelector(".pt-divisor");
assert.ok(video && audio, "video e audio precisam ser listas irmas separadas");
assert.ok(divisor && biblioteca.children.indexOf(video) < biblioteca.children.indexOf(divisor) &&
  biblioteca.children.indexOf(divisor) < biblioteca.children.indexOf(audio),
  "a divisa fica entre os dois paineis");
assert.strictEqual(video.classList.contains("recolhido"), false,
  "memoria antiga nunca mais recolhe o video");
assert.strictEqual(audio.classList.contains("recolhido"), false,
  "memoria antiga nunca mais recolhe o audio");
const videoCorpo = video.querySelector(".pt-painel-corpo");
const audioCorpo = audio.querySelector(".pt-painel-corpo");
assert.ok(videoCorpo && audioCorpo && videoCorpo !== audioCorpo);
const sons = audioCorpo.querySelectorAll(".pt-sfxrow");
assert.strictEqual(sons.length, 725);
assert.strictEqual(dentro(sons[sons.length - 1], audioCorpo), true,
  "o ultimo som precisa continuar dentro do scroll exclusivo do audio");
assert.strictEqual(dentro(wrap.querySelector(".pt-ovgrid"), videoCorpo), true,
  "overlays ficam no scroll exclusivo do video");
assert.strictEqual(dentro(wrap.querySelector(".pt-ovgrid"), audioCorpo), false,
  "o video nunca pode empurrar a lista de audio");
assert.strictEqual(controles.parentNode, wrap,
  "os controles ficam fora da biblioteca e nao podem cobrir o ultimo item");
assert.strictEqual(acoes.parentNode, wrap,
  "as acoes ficam fora da biblioteca e dos ajustes");
assert.strictEqual(dentro(acoes, videoCorpo) || dentro(acoes, audioCorpo), false);
const cabVideo = video.querySelector(".pt-painel-cab");
const cabAudio = audio.querySelector(".pt-painel-cab");
assert.strictEqual(cabVideo.tagName, "HEADER", "cabecalho de video nao e mais um toggle");
assert.strictEqual(cabAudio.tagName, "HEADER", "cabecalho de audio nao e mais um toggle");
assert.strictEqual((cabVideo.listeners.click || []).length, 0);
assert.strictEqual((cabAudio.listeners.click || []).length, 0);
const css = document.head.querySelector("style").textContent;
assert.ok(/\.dk-pop\.pt-pop\{[^}]*overflow:hidden/.test(css), "sem scroll duplo no pop-up");
assert.ok(/\.pt-biblioteca\{[^}]*overflow:hidden/.test(css), "a biblioteca nao mistura os scrolls");
assert.ok(/\.pt-painel-corpo\{[^}]*overflow-y:auto/.test(css), "cada lista tem scroll proprio");
assert.ok(/\.pt-ctl\{[^}]*flex:none/.test(css), "ajustes nao entram no scroll");
assert.ok(/\.pt-acoes\{[^}]*flex:none/.test(css), "acoes nao entram no scroll");
assert.ok(/\.pt-cab\{[^}]*min-height:4[0-6]px/.test(css), "cabecalho cabe em ate 46px");
assert.ok(/\.pt-par-item\{[^}]*height:3[0-8]px/.test(css), "par fica abaixo da altura antiga");
assert.ok(/\.pt-ctl-bar\{[^}]*min-height:3[0-6]px/.test(css), "linha fechada de ajustes cabe em 36px");
assert.ok(/\.pt-acoes \.btn\{[^}]*min-height:3[0-9]px/.test(css), "acoes ficam abaixo de 44px com padding");
assert.ok(/\.vibe-content\.pt-host\{[^}]*overflow:hidden/.test(css),
  "a rota completa tambem precisa usar o viewport interno");
"""
    )


def test_ajustes_em_linha_funcionam_fechados_e_abrem_so_duracao_e_intensidade():
    _rodar(
        r"""
const view = montarComCatalogo(catalogo(2), {
  transicoes:{ajustes_abertos:false, modo:"video", blend:"Add", duracao:12, intensidade:70}
});
const ctl = view.host.querySelector(".pt-ctl");
const barra = ctl && ctl.querySelector(".pt-ctl-bar");
const toggle = ctl && ctl.querySelector(".pt-ctl-toggle");
const corpo = ctl && ctl.querySelector(".pt-ctl-corpo");
const modo = ctl && ctl.querySelector(".pt-modo");
const mistura = ctl && ctl.querySelector(".pt-select");
assert.ok(ctl && barra && toggle && corpo && modo && mistura,
  "a barra fechada contem abrir, segment e mistura");
assert.strictEqual(ctl.classList.contains("aberto"), false);
assert.strictEqual(toggle.getAttribute("aria-expanded"), "false");
assert.strictEqual(corpo.style.display, "none");
assert.strictEqual(mistura.value, "Add", "o default salvo continua visivel sem abrir");
assert.strictEqual(dentro(modo, barra), true);
assert.strictEqual(dentro(mistura, barra), true);
assert.strictEqual(dentro(modo, corpo), false);
assert.strictEqual(dentro(mistura, corpo), false);
assert.strictEqual(corpo.querySelectorAll(".pt-campo").length, 2,
  "o corpo guarda somente Duracao e Intensidade");

const soAudio = modo.querySelectorAll("button").filter(function (b) {
  return b.innerHTML === "Só áudio";
})[0];
soAudio.disparar("click");
mistura.value = "Screen"; mistura.disparar("change");
assert.strictEqual(ctl.classList.contains("aberto"), false,
  "segment e select nunca abrem o corpo");

toggle.disparar("click");
assert.strictEqual(ctl.classList.contains("aberto"), true);
assert.strictEqual(toggle.getAttribute("aria-expanded"), "true");
assert.strictEqual(corpo.style.display, "");
assert.ok(toggle.querySelector(".pt-ctl-chevron"), "o chevron mostra claramente o estado");
toggle.disparar("click");
assert.strictEqual(ctl.classList.contains("aberto"), false);
"""
    )


def test_popup_customizado_tem_cabecalho_curto_e_fecha_pela_api_do_dock():
    _rodar(
        r"""
catalogoAtual = catalogo(1);
let fechou = 0;
const pop = h("div", "dk-pop");
const host = h("div", null);
pop.appendChild(host); document.body.appendChild(pop);
assert.strictEqual(VIBE.acoes.transicoes.semCabecalhoPopup, true);
assert.strictEqual(VIBE.acoes.transicoes.semRodapePopup, true);
VIBE.acoes.transicoes.popup(host, {fechar:function () { fechou += 1; }});
const cab = host.querySelector(".pt-cab");
assert.ok(cab, "o portas.js desenha o cabecalho apenas na rota popup");
assert.ok(cab.querySelector(".pt-cab-titulo").innerHTML.indexOf("Transições") >= 0);
assert.ok(cab.querySelector(".pt-cab-apoio").innerHTML.indexOf("vídeo") >= 0);
const fechar = cab.querySelector(".pt-fechar");
assert.ok(fechar && (fechar.listeners.click || []).length === 1,
  "fechar precisa chamar a API real do dock");
fechar.disparar("click");
assert.strictEqual(fechou, 1);
"""
    )


def test_zoom_pm_g_e_acessivel_sem_reconstruir_as_bibliotecas():
    _rodar(
        r"""
const view = montar(8);
const videoZoom = view.host.querySelector(".pt-zoom-video");
const audioZoom = view.host.querySelector(".pt-zoom-audio");
const grade = view.host.querySelector(".pt-ovgrid");
const lista = view.host.querySelector(".pt-sfxlista");
assert.ok(videoZoom && audioZoom && grade && lista, "as duas bibliotecas recebem zoom proprio");
[videoZoom, audioZoom].forEach(function (range) {
  assert.strictEqual(range.tagName, "INPUT");
  assert.strictEqual(range.type, "range");
  assert.strictEqual(String(range.min), "1");
  assert.strictEqual(String(range.max), "3");
  assert.strictEqual(String(range.step), "1");
  assert.ok(range.getAttribute("aria-label"), "range tem nome leigo");
});
assert.strictEqual(String(videoZoom.value), "2", "video estreia no medio");
assert.strictEqual(String(audioZoom.value), "2", "audio estreia no medio");
assert.strictEqual(grade.getAttribute("data-zoom"), "2");
assert.strictEqual(lista.getAttribute("data-zoom"), "2");
assert.strictEqual(videoZoom.getAttribute("aria-valuetext"), "Médio");
assert.strictEqual(audioZoom.getAttribute("aria-valuetext"), "Médio, duas colunas");
const primeiroVideo = grade.querySelector(".pt-ov");
const primeiroSom = lista.querySelector(".pt-sfxrow");

videoZoom.value = "1"; videoZoom.disparar("input");
audioZoom.value = "1"; audioZoom.disparar("input");
assert.strictEqual(grade.getAttribute("data-zoom"), "1");
assert.strictEqual(lista.getAttribute("data-zoom"), "1");
assert.strictEqual(videoZoom.getAttribute("aria-valuetext"), "Pequeno");
assert.strictEqual(audioZoom.getAttribute("aria-valuetext"), "Pequeno, duas colunas");
assert.strictEqual(grade.querySelector(".pt-ov"), primeiroVideo,
  "zoom nao recria os cards de video");
assert.strictEqual(lista.querySelector(".pt-sfxrow"), primeiroSom,
  "zoom nao recria os cards de audio");

videoZoom.value = "3"; videoZoom.disparar("input");
audioZoom.value = "3"; audioZoom.disparar("input");
assert.strictEqual(videoZoom.getAttribute("aria-valuetext"), "Grande");
assert.strictEqual(audioZoom.getAttribute("aria-valuetext"), "Grande, uma coluna");
const css = document.head.querySelector("style").textContent;
assert.ok(/\.pt-ovgrid\[data-zoom="1"\]\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/.test(css));
assert.ok(/\.pt-ovgrid\[data-zoom="2"\]\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/.test(css));
assert.ok(/\.pt-ovgrid\[data-zoom="3"\]\{[^}]*grid-template-columns:minmax\(0,1fr\)/.test(css));
assert.ok(/\.pt-sfxlista\[data-zoom="1"\]\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/.test(css));
assert.ok(/\.pt-sfxlista\[data-zoom="2"\]\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/.test(css));
assert.ok(/\.pt-sfxlista\[data-zoom="3"\]\{[^}]*grid-template-columns:minmax\(0,1fr\)/.test(css));
"""
    )


def test_audio_pequeno_conserva_acoes_e_oculta_so_detalhes_visuais():
    _rodar(
        r"""
const view = montar(8);
const lista = view.host.querySelector(".pt-sfxlista");
const linha = lista.querySelector(".pt-sfxrow");
assert.ok(linha.querySelector(".pt-play"), "card compacto conserva play");
assert.ok(linha.querySelector(".pt-nm"), "card compacto conserva nome");
assert.ok(linha.querySelector(".pt-du"), "card compacto conserva duracao");
assert.ok(linha.querySelector(".pt-sfxstar"), "card compacto conserva favorito");
assert.ok(linha.querySelector(".pt-sfxsub"), "subtitulo existe para M e G");
assert.ok(linha.querySelector(".pt-sfxwave"), "visual leve existe para M e G");
assert.strictEqual(linha.querySelectorAll(".pt-inserir").length, 0,
  "o mais por linha morreu; inserir som fica no rodape");
const css = document.head.querySelector("style").textContent;
assert.ok(/\.pt-sfxlista\[data-zoom="1"\] \.pt-sfxrow\{[^}]*min-height:34px/.test(css));
assert.ok(/\.pt-sfxlista\[data-zoom="1"\] \.pt-sfxsub,\.pt-sfxlista\[data-zoom="1"\] \.pt-sfxwave\{display:none\}/.test(css),
  "P esconde somente subtitulo e visual do som");
assert.ok(/\.pt-sfxwave i\{[^}]*height:/.test(css), "a linha visual usa barras leves");
assert.strictEqual(midia.audio.length, 0, "a abertura nao decodifica audio para desenhar a linha");
"""
    )


def test_card_de_video_mostra_id_meta_e_check_apenas_quando_selecionado():
    _rodar(
        r"""
const cat = catalogo(1);
cat.overlays.push({
  id:"overlay_luz_segundo", tags:["luz"],
  file:"lib/overlays/luz.mp4", thumb:"thumbs/luz.jpg",
  dur:1.2, w:1920, h:1080, licenca:"propria"
});
const view = montarComCatalogo(cat);
view.host.querySelectorAll(".pt-ov")[1].disparar("click");
const cards = view.host.querySelectorAll(".pt-ov");
const selecionado = cards.filter(function (card) { return card.classList.contains("sel"); })[0];
assert.ok(selecionado, "a selecao visual do card continua presente");
const meta = selecionado.querySelector(".pt-ov-meta");
const nome = selecionado.querySelector(".pt-ov-nome");
assert.ok(meta && nome && nome.tagName === "STRONG",
  "cada card mostra um bloco de meta com o nome em destaque");
assert.strictEqual(nome.innerHTML, "overlay_luz_segundo",
  "o nome visivel usa o id verdadeiro do catalogo");
assert.ok(meta.querySelector("small").innerHTML.indexOf("luz · 1.2s") >= 0,
  "a segunda linha mostra categoria e duracao");
assert.strictEqual(selecionado.querySelector(".pt-tag"), null,
  "a barrinha antiga nao duplica categoria e duracao");
assert.ok(selecionado.querySelector(".pt-ov-check"),
  "o card selecionado contem o selo de confirmacao");
const css = document.head.querySelector("style").textContent;
assert.ok(/\.pt-ov::after\{[^}]*linear-gradient/.test(css),
  "o texto fica sobre um gradiente de legibilidade");
assert.ok(/\.pt-ov-check\{[^}]*display:none/.test(css),
  "o selo fica oculto por padrao");
assert.ok(/\.pt-ov\.sel \.pt-ov-check\{display:flex\}/.test(css),
  "somente o card selecionado exibe o selo");
"""
    )


def test_filtros_suspensos_nascem_fechados_rotulam_e_preservam_catalogo_misto():
    _rodar(
        r"""
function som(id, categoria, grupo, desc) {
  return {id:id, desc:desc, categoria:categoria, grupo:grupo,
    file:"lib/sfx/" + id + ".wav", dur:1.25, attack:0.1, licenca:"propria"};
}
const cat = catalogo(1);
cat.sfx = [
  som("tr_whoosh", "whoosh", "transicao", "Whoosh teste"),
  som("tr_impacto", "impacto", "transicao", "Impacto teste"),
  som("tr_click", "click", "transicao", "Clique teste"),
  som("tr_riser", "riser", "transicao", "Riser teste"),
  som("tr_glitch", "glitch", "transicao", "Glitch teste"),
  som("tr_drop", "drop_bass", "transicao", "Drop teste"),
  som("foley_papel", "papel", "foley", "Papel teste"),
  som("amb_chuva", "chuva", "ambiente", "Chuva teste"),
  som("out_textura", "textura", "textura", "Textura teste")
];
const view = montarComCatalogo(cat);
assert.strictEqual(view.host.querySelector(".pt-chips-video"), null,
  "a fileira permanente de video morreu");
assert.strictEqual(view.host.querySelector(".pt-chips-audio"), null,
  "a fileira permanente de audio morreu");
const paineis = view.host.querySelectorAll(".pt-painel");
const video = view.host.querySelector(".pt-painel-video");
const audio = view.host.querySelector(".pt-painel-audio");
const botaoVideo = video.querySelector(".pt-filtro-toggle");
const botaoAudio = audio.querySelector(".pt-filtro-toggle");
const listaVideo = video.querySelector(".pt-filtro-lista");
const listaAudio = audio.querySelector(".pt-filtro-lista");
assert.strictEqual(paineis.length, 2);
assert.ok(botaoVideo && botaoAudio && listaVideo && listaAudio,
  "cada painel recebe botao e lista de filtros");
assert.strictEqual(botaoVideo.querySelector(".pt-filtro-rotulo").innerHTML, "Filtros");
assert.strictEqual(botaoAudio.querySelector(".pt-filtro-rotulo").innerHTML, "Filtros");
assert.strictEqual(botaoVideo.getAttribute("aria-expanded"), "false");
assert.strictEqual(botaoAudio.getAttribute("aria-expanded"), "false");
assert.strictEqual(listaVideo.style.display, "none");
assert.strictEqual(listaAudio.style.display, "none");

botaoAudio.disparar("click");
assert.strictEqual(botaoAudio.getAttribute("aria-expanded"), "true");
assert.strictEqual(listaAudio.style.display, "");
const rotulos = listaAudio.querySelectorAll(".pt-filtro-nome").map(function (c) { return c.innerHTML; });
assert.deepStrictEqual(rotulos, ["Sugestões", "Whooshes", "Impactos", "Cliques", "Risers",
  "Glitches", "Graves e drops", "★ Favoritos", "Foley", "Ambientes", "Outros"]);
function item(root, nome) {
  return root.querySelectorAll(".pt-filtro-item").filter(function (b) {
    const rotulo = b.querySelector(".pt-filtro-nome");
    return rotulo && rotulo.innerHTML === nome;
  })[0];
}
const cliques = item(listaAudio, "Cliques");
assert.strictEqual(cliques.querySelector(".pt-filtro-qtd").innerHTML, "1",
  "cada opcao mostra a contagem");
cliques.disparar("click");
assert.ok(linhaSom(view.host, "Clique teste"));
assert.strictEqual(view.host.querySelectorAll(".pt-sfxrow").length, 1);
assert.strictEqual(botaoAudio.querySelector(".pt-filtro-rotulo").innerHTML, "Cliques");
assert.strictEqual(botaoAudio.getAttribute("aria-expanded"), "false",
  "escolher fecha a lista");

botaoAudio.disparar("click"); item(listaAudio, "Foley").disparar("click");
assert.ok(linhaSom(view.host, "Papel teste"));
botaoAudio.disparar("click"); item(listaAudio, "Ambientes").disparar("click");
assert.ok(linhaSom(view.host, "Chuva teste"));
botaoAudio.disparar("click"); item(listaAudio, "Outros").disparar("click");
assert.ok(linhaSom(view.host, "Textura teste"));
botaoAudio.disparar("click"); item(listaAudio, "Sugestões").disparar("click");
assert.strictEqual(view.host.querySelectorAll(".pt-sfxrow").length, cat.sfx.length,
  "nenhum som some do caminho padrao");
assert.strictEqual(botaoAudio.querySelector(".pt-filtro-rotulo").innerHTML, "Filtros",
  "Sugestoes conta como vista sem filtro");

botaoAudio.disparar("click");
view.host.querySelector(".pt-transicoes").disparar("keydown", {key:"Escape"});
assert.strictEqual(botaoAudio.getAttribute("aria-expanded"), "false", "Esc fecha a lista");
botaoAudio.disparar("click");
view.host.querySelector(".pt-transicoes").disparar("keydown", {keyCode:27, which:27});
assert.strictEqual(botaoAudio.getAttribute("aria-expanded"), "false",
  "o CEP do Mac informa Esc pelo codigo 27");
botaoVideo.disparar("click");
view.host.querySelector(".pt-transicoes").disparar("click", {target:view.host.querySelector(".pt-par")});
assert.strictEqual(botaoVideo.getAttribute("aria-expanded"), "false", "clicar fora fecha a lista");
"""
    )


def test_par_selecionado_busca_de_video_e_teclado_atualizam_sem_perder_selecao():
    _rodar(
        r"""
const cat = catalogo(2);
cat.overlays.push({
  id:"overlay_luz_segundo", tags:["luz"],
  file:"lib/overlays/luz.mp4", thumb:"thumbs/luz.jpg",
  dur:1.2, w:1920, h:1080, licenca:"propria"
});
const view = montarComCatalogo(cat);
let cards = view.host.querySelectorAll(".pt-ov");
cards[0].disparar("keydown", {key:"Enter"});
assert.ok(view.host.querySelector(".pt-par-video-nome").innerHTML.indexOf("overlay_film_Joao_#1") >= 0,
  "Enter seleciona o video e atualiza o par");
cards[1].disparar("keydown", {key:" "});
assert.ok(view.host.querySelector(".pt-par-video-nome").innerHTML.indexOf("overlay_luz_segundo") >= 0,
  "Espaco tambem seleciona o video");
const som = linhaSom(view.host, "Falha Joao #2.wav");
som.disparar("keydown", {key:"Enter"});
assert.ok(view.host.querySelector(".pt-par-audio-nome").innerHTML.indexOf("Falha Joao #2.wav") >= 0,
  "teclado seleciona o som e atualiza o par");
const buscaVideo = view.host.querySelector(".pt-busca-video");
assert.ok(buscaVideo && buscaVideo.getAttribute("aria-label") === "Buscar vídeo");
buscaVideo.value = "luz"; buscaVideo.disparar("input");
cards = view.host.querySelectorAll(".pt-ov");
assert.strictEqual(cards.length, 1, "busca de video filtra o mosaico");
assert.ok(view.host.querySelector(".pt-par-video-nome").innerHTML.indexOf("overlay_luz_segundo") >= 0,
  "buscar nao apaga o par selecionado");
"""
    )


def test_sfx_usa_um_audio_alterna_tocar_pausar_e_nomeia_o_arquivo_que_falhou():
    _rodar(
        r"""
(async function () {
  const view = montar(3);
  let linhaSomOk = linhaSom(view.host, "Som Joao #1.wav");
  linhaSomOk.children[0].disparar("click");
  await flush();
  assert.strictEqual(midia.audio.length, 1, "a view inteira reutiliza um unico audio");
  assert.strictEqual(midia.audio[0].playCount, 1);
  assert.strictEqual(midia.atribuicoes[0].valor,
    "file:///C:/repo/transicoes/lib/sfx/Som%20Joao%20%231.wav", "o caminho precisa chegar resolvido ao audio");
  linhaSomOk = linhaSom(view.host, "Som Joao #1.wav");
  assert.strictEqual(linhaSomOk.children[0].getAttribute("aria-pressed"), "true");
  assert.ok(linhaSomOk.children[0].getAttribute("title").indexOf("pausar") >= 0);

  linhaSomOk.children[0].disparar("click");
  await flush();
  assert.strictEqual(midia.audio.length, 1);
  assert.strictEqual(midia.audio[0].playCount, 1, "o segundo clique pausa, nao recomeca");
  assert.strictEqual(midia.audio[0].pauseCount, 1);
  linhaSomOk = linhaSom(view.host, "Som Joao #1.wav");
  assert.strictEqual(linhaSomOk.children[0].getAttribute("aria-pressed"), "false");
  assert.ok(linhaSomOk.children[0].getAttribute("title").indexOf("ouvir") >= 0);

  midia.rejeitarAudio = true;
  let linhaFalha = linhaSom(view.host, "Falha Joao #2.wav");
  linhaFalha.children[0].disparar("click");
  await flush();
  linhaFalha = linhaSom(view.host, "Falha Joao #2.wav");
  assert.strictEqual(linhaFalha.classList.contains("erro"), true,
    "a falha fica visivel na linha daquele arquivo");
  assert.ok(linhaFalha.querySelector(".pt-du").innerHTML.indexOf("não tocou") >= 0);
  assert.ok(toasts.some(function (item) {
    return item.msg.indexOf("Falha Joao #2.wav") >= 0 &&
      item.msg.indexOf("C:/repo/transicoes/lib/sfx/Falha Joao #2.wav") >= 0;
  }), "o erro precisa dizer qual arquivo de som falhou");
})().catch(function (error) { console.error(error.stack || error); process.exitCode = 1; });
"""
    )


def test_hover_do_overlay_carrega_sob_demanda_e_mostra_qual_arquivo_falhou():
    _rodar(
        r"""
(async function () {
  const view = montar(1);
  const overlay = view.host.querySelector(".pt-ov");
  midia.rejeitarVideo = true;
  overlay.disparar("mouseenter");
  await flush();
  assert.strictEqual(midia.video.length, 1, "video criado somente no hover");
  const atribuicao = midia.atribuicoes.filter(function (item) { return item.tag === "video"; })[0];
  assert.strictEqual(atribuicao.valor,
    "file:///C:/repo/transicoes/lib/overlays/Overlay%20Joao%20%231.mp4", "caminho resolvido do overlay");
  assert.strictEqual(overlay.classList.contains("erro"), true);
  assert.ok(overlay.querySelector(".pt-preview-erro"), "erro persistente no proprio overlay");
  assert.ok(toasts.some(function (item) {
    return item.msg.indexOf("overlay_film_Joao_#1") >= 0 &&
      item.msg.indexOf("C:/repo/transicoes/lib/overlays/Overlay Joao #1.mp4") >= 0;
  }), "a falha precisa identificar o overlay e o caminho");
})().catch(function (error) { console.error(error.stack || error); process.exitCode = 1; });
"""
    )


def test_rc_ignora_catalogo_antigo_da_memoria_e_usa_catalogo_empacotado():
    _rodar(
        r"""
const view = montarComCatalogo(catalogo(2), {
  transicoes:{catalogo:"D:/biblioteca-antiga/catalogo_transicoes.json"}
});
const lidos = leiturasFs.filter(function (item) { return item.tipo === "read"; })
  .map(function (item) { return item.path.replace(/\\/g, "/"); });
assert.deepStrictEqual(lidos, ["C:/repo/transicoes/catalogo_transicoes.json"],
  "a build comercial nao pode herdar catalogo antigo de projeto abandonado");
assert.ok(view.host.querySelector(".pt-biblioteca"), "catalogo empacotado aprovado renderiza");
"""
    )


def test_catalogo_precisa_ser_proprietario_e_com_caminhos_portateis():
    _rodar(
        r"""
const ruim = {
  overlays:[{
    id:"ov_terceiro", tags:["film"],
    file:"C:/fora/ov.mp4", thumb:"thumbs/ov.jpg", dur:1, w:1920, h:1080,
    licenca:"artgrid"
  }],
  sfx:[{
    id:"som_ok", desc:"som", categoria:"whoosh", grupo:"transicao",
    file:"lib/sfx/som.wav", dur:1, attack:0.1, licenca:"propria"
  }]
};
const view = montarComCatalogo(ruim);
assert.strictEqual(!!view.host.querySelector(".pt-biblioteca"), false,
  "catalogo nao aprovado nao pode abrir a biblioteca");
const vazio = view.host.querySelector(".pt-vazio");
assert.ok(vazio && vazio.innerHTML.indexOf("catálogo de transições") >= 0,
  "erro precisa explicar em portugues que a biblioteca nao foi aprovada");
assert.ok(vazio.innerHTML.indexOf("DECUPA.VIDEO") >= 0,
  "a mensagem publica usa a marca DECUPA.VIDEO");
"""
    )


def test_build_comercial_nao_oferece_excluir_midia_instalada():
    _rodar(
        r"""
const view = montar(3);
assert.strictEqual(view.host.querySelectorAll(".pt-del").length, 0,
  "overlays instalados nao podem ter botao de excluir");
const botoes = view.host.querySelectorAll("button");
assert.strictEqual(botoes.some(function (b) {
  return /excluir/i.test(b.getAttribute("title") || "") || /excluir/i.test(b.innerHTML || "");
}), false, "nenhum botao publico da biblioteca instalada pode excluir midia");
"""
    )


def test_abort_transacional_do_jsx_chega_ao_painel_sem_segunda_limpeza():
    _rodar(
        r"""
(async function () {
  let descartes = 0, preparos = 0;
  VIBE.env.isMac = true;
  VIBE.env.os = {tmpdir:function () { return "/tmp"; }};
  VIBE.env.fs.writeFileSync = function () {};
  VIBE.env.fs.renameSync = function () {};
  VIBE.env.fs.unlinkSync = function () {};
  VIBE.env.fs.mkdirSync = function () {};
  VIBE.rampHelperSaudavel = function () { return Promise.resolve("nonce-provado"); };
  VIBE.sequenceContext = {
    capturar:function () { return Promise.resolve({projectId:"projeto", sequenceID:"alvo"}); },
    resolverAcao:function () { return Promise.resolve({projectId:"projeto", sequenceID:"alvo"}); },
    encerrarAcao:function () {}
  };
  VIBE.ponte.jsonDe = function (raw) {
    raw = String(raw || "");
    if (/^ERRO/.test(raw)) { throw new Error(raw); }
    return JSON.parse(raw.replace(/^OK\s+/, ""));
  };
  VIBE.ponte.evalJsx = function (fn) {
    if (fn === "trPrepararAplicacao") {
      preparos += 1;
      return Promise.resolve('OK {"ok":false,"preparoAbortado":true,' +
        '"motivo":"falha controlada no preparo","limpo":false,' +
        '"residuos":["sequência técnica"],"acao":"feche este projeto sem salvar",' +
        '"cleanup":{"requestId":"transacao123","importedNodeIds":[]}}');
    }
    if (fn === "trDescartarPreparacao") { descartes += 1; }
    return Promise.resolve('OK {"ok":true,"limpo":true}');
  };
  const view = montar(2);
  view.host.querySelector(".pt-ov").disparar("click");
  view.host.querySelector(".pt-sfxrow").disparar("click");
  view.host.querySelector(".pt-acoes").querySelector(".btn").disparar("click");
  for (let i = 0; i < 12; i += 1) { await flush(); }
  assert.strictEqual(preparos, 1, "o JSX prepara uma vez");
  assert.strictEqual(descartes, 0,
    "o CEP não repete limpeza quando o abort interno já devolveu o recibo verificável");
  assert.ok(toasts.some(function (item) {
    return item.msg.indexOf("sem salvar") >= 0;
  }), "o painel mantém a ação fail-closed devolvida pelo preparo");
})().catch(function (error) { console.error(error.stack || error); process.exitCode = 1; });
"""
    )


def test_lista_de_video_expoe_tag_nova_e_sortear_respeita_filtro_e_busca_ativos():
    _rodar(
        r"""
const cat = catalogo(1);
cat.overlays.push({
  id:"overlay_prisma", tags:["prisma"],
  file:"lib/overlays/prisma.mp4", thumb:"thumbs/prisma.jpg",
  dur:1.2, w:1920, h:1080, licenca:"propria"
});
const view = montarComCatalogo(cat);
const video = view.host.querySelector(".pt-painel-video");
const toggle = video.querySelector(".pt-filtro-toggle");
const lista = video.querySelector(".pt-filtro-lista");
toggle.disparar("click");
const itens = lista.querySelectorAll(".pt-filtro-item");
const prisma = itens.filter(function (item) {
  const nome = item.querySelector(".pt-filtro-nome");
  return nome && String(nome.innerHTML || "").toLowerCase() === "prisma";
})[0];
assert.ok(prisma,
  "tag proprietaria nova precisa aparecer no menu, nao ficar escondida");
assert.strictEqual(prisma.querySelector(".pt-filtro-qtd").innerHTML, "1");
prisma.disparar("click");
assert.strictEqual(toggle.querySelector(".pt-filtro-rotulo").innerHTML, "prisma");

const busca = view.host.querySelector(".pt-busca-video");
busca.value = "overlay_prisma"; busca.disparar("input");
let sortear = view.host.querySelector(".pt-sortear-video");
assert.ok(sortear && sortear.classList.contains("pt-troca"),
  "o card de video mostra sortear com a mesma cara de trocar");
sortear.disparar("click");
assert.ok(view.host.querySelector(".pt-par-video-nome").innerHTML.indexOf("overlay_prisma") >= 0,
  "sortear usa overlaysDaVista e respeita filtro mais busca");
assert.strictEqual(view.host.querySelectorAll(".pt-dado").length, 0,
  "os dois dados avulsos morreram");

const semSelecao = montarComCatalogo(cat);
sortear = semSelecao.host.querySelector(".pt-sortear-video");
assert.ok(sortear, "sortear aparece mesmo antes de escolher um video");
assert.strictEqual(semSelecao.host.querySelectorAll(".pt-dado").length, 0);
"""
    )


def test_sortear_audio_permanece_visivel_e_selecao_sobrevive_ao_fechar_popup():
    _rodar(
        r"""
const salvamentos = [];
vm.runInContext("setTimeout = function(fn) { fn(); return 1; }", context);
VIBE.ponte.salvarMemoria = function (patch) {
  salvamentos.push(JSON.parse(JSON.stringify(patch)));
  memoriaAtual.transicoes = Object.assign(
    {}, memoriaAtual.transicoes || {}, patch.transicoes || {});
};
const view = montar(4);
let sortearAudio = view.host.querySelector(".pt-sortear-audio");
assert.ok(sortearAudio, "sortear audio aparece antes da primeira escolha");

linhaSom(view.host, "Som Joao #1.wav").disparar("click");
sortearAudio = view.host.querySelector(".pt-sortear-audio");
assert.ok(sortearAudio, "sortear audio nao pode sumir depois da escolha manual");
assert.ok(view.host.querySelector(".pt-par-audio-nome").innerHTML.indexOf("Som Joao") >= 0);

view.host.querySelector(".pt-ov").disparar("click");
const ultimo = salvamentos[salvamentos.length - 1];
assert.ok(ultimo && ultimo.transicoes &&
  ultimo.transicoes.recentes.indexOf("ov:overlay_film_Joao_#1") >= 0 &&
  ultimo.transicoes.recentes.indexOf("sfx:sfx_0") >= 0,
  "escolher ja salva o par que o botao rapido vai reutilizar: " + JSON.stringify(salvamentos));

const reaberto = montarComCatalogo(catalogo(4), memoriaAtual);
assert.ok(reaberto.host.querySelector(".pt-par-video-nome").innerHTML.indexOf("overlay_film") >= 0,
  "fechar e reabrir restaura o video selecionado");
assert.ok(reaberto.host.querySelector(".pt-par-audio-nome").innerHTML.indexOf("Som Joao") >= 0,
  "fechar e reabrir restaura o audio selecionado");
assert.ok(reaberto.host.querySelector(".pt-sortear-audio"));
"""
    )


def test_divisa_restaurada_muda_por_teclado_salva_e_respeita_limites():
    _rodar(
        r"""
let proximoTimer = 1;
const timers = {}, salvamentos = [];
context.setTimeout = function (fn, ms) {
  const id = proximoTimer; proximoTimer += 1; timers[id] = {fn:fn, ms:ms}; return id;
};
context.clearTimeout = function (id) { delete timers[id]; };
VIBE.ponte.salvarMemoria = function (patch) { salvamentos.push(patch); };
VIBE.ponte.projetoAtual = function () { return {id:"projeto-a"}; };

const view = montarComCatalogo(catalogo(8), {transicoes:{divisao:0.75}});
const divisor = view.host.querySelector(".pt-divisor");
assert.ok(divisor, "a alca existe entre Video e Audio");
assert.strictEqual(divisor.getAttribute("role"), "separator");
assert.strictEqual(divisor.getAttribute("tabindex"), "0");
assert.strictEqual(divisor.getAttribute("aria-orientation"), "horizontal");
assert.strictEqual(divisor.getAttribute("aria-valuenow"), "75",
  "a proporcao salva e restaurada ao abrir");

divisor.disparar("keydown", {key:"ArrowDown"});
assert.strictEqual(divisor.getAttribute("aria-valuenow"), "80");
divisor.disparar("keydown", {key:"ArrowDown"});
assert.strictEqual(divisor.getAttribute("aria-valuenow"), "80", "o painel de audio nao pode sumir");
for (let i = 0; i < 20; i += 1) { divisor.disparar("keydown", {key:"ArrowUp"}); }
assert.strictEqual(divisor.getAttribute("aria-valuenow"), "20", "o painel de video nao pode sumir");
assert.strictEqual(Object.keys(timers).length, 1, "a divisao usa o debounce existente");
const pendente = timers[Object.keys(timers)[0]];
assert.strictEqual(pendente.ms, 350);
pendente.fn();
assert.strictEqual(salvamentos.length, 1);
assert.strictEqual(salvamentos[0].transicoes.divisao, 0.2);
const css = document.head.querySelector("style").textContent;
assert.ok(/\.pt-divisor\{[^}]*cursor:row-resize/.test(css), "a alca mostra o gesto de arrastar");
assert.ok(/\.pt-painel-video\{[^}]*min-height:110px/.test(css));
assert.ok(/\.pt-painel-audio\{[^}]*min-height:110px/.test(css));
"""
    )
