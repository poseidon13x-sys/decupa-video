"use strict";
/* DOM mínimo para os testes da sub-aba FALAS (mesmo espírito do fake de
   takes-resumo-estados.test.js): elementos com children, textContent,
   className, listeners, atributos, value/disabled, foco (activeElement,
   focus/blur, seleção) e um document com body. */
function Elemento(tag, doc) {
  this.tagName = String(tag || "div").toUpperCase();
  this.children = []; this.className = ""; this._texto = ""; this._html = "";
  this.style = {}; this.listeners = {}; this.attributes = {};
  this.disabled = false; this.type = ""; this.id = ""; this.title = ""; this.value = "";
  this.parentNode = null; this.isConnected = true; this.selected = false;
  this.ownerDocument = doc || null; this.selectionStart = 0; this.selectionEnd = 0; this._rolou = false;
}
Object.defineProperty(Elemento.prototype, "textContent", {
  get: function () { return this._texto; },
  set: function (v) { this._texto = String(v == null ? "" : v); this.children = []; }
});
Object.defineProperty(Elemento.prototype, "innerHTML", {
  get: function () { return this._html || ""; },
  set: function (v) { this._html = String(v); this.children = []; }
});
Object.defineProperty(Elemento.prototype, "firstChild", { get: function () { return this.children[0] || null; } });
Elemento.prototype.appendChild = function (f) { f.parentNode = this; this.children.push(f); return f; };
Elemento.prototype.insertBefore = function (f, ref) {
  var i = this.children.indexOf(ref); f.parentNode = this;
  if (i < 0) { this.children.push(f); } else { this.children.splice(i, 0, f); }
  return f;
};
Elemento.prototype.removeChild = function (f) { this.children = this.children.filter(function (x) { return x !== f; }); f.parentNode = null; return f; };
Elemento.prototype.replaceChild = function (novo, antigo) { this.insertBefore(novo, antigo); this.removeChild(antigo); return antigo; };
Elemento.prototype.addEventListener = function (t, fn) { this.listeners[t] = fn; };
Elemento.prototype.removeEventListener = function () {};
Elemento.prototype.setAttribute = function (n, v) { this.attributes[n] = String(v); };
Elemento.prototype.getAttribute = function (n) { return Object.prototype.hasOwnProperty.call(this.attributes, n) ? this.attributes[n] : null; };
Elemento.prototype.click = function () { if (!this.disabled && this.listeners.click) { this.listeners.click(); } };
Elemento.prototype.disparar = function (tipo, ev) { if (this.listeners[tipo]) { this.listeners[tipo](ev || {}); } };
Elemento.prototype.focus = function () {
  var doc = this.ownerDocument;
  if (doc) { if (doc.activeElement && doc.activeElement !== this && doc.activeElement.listeners && doc.activeElement.listeners.blur) { var antigo = doc.activeElement; doc.activeElement = this; antigo.listeners.blur({}); return; } doc.activeElement = this; }
};
Elemento.prototype.blur = function () {
  var doc = this.ownerDocument;
  if (doc && doc.activeElement === this) { doc.activeElement = doc.body; }
  if (this.listeners.blur) { this.listeners.blur({}); }
};
Elemento.prototype.setSelectionRange = function (a, b) { this.selectionStart = a; this.selectionEnd = b; };
Elemento.prototype.scrollIntoView = function () { this._rolou = true; };
/* digitar como o editor digita: valor novo + evento input, com o campo focado */
Elemento.prototype.digitar = function (valor) {
  this.focus(); this.value = String(valor); this.selectionStart = this.selectionEnd = this.value.length;
  this.disparar("input");
};

function criarDocumento() {
  var doc = { head: null, body: null, activeElement: null,
    createElement: function (t) { return new Elemento(t, doc); },
    createTextNode: function (s) { var e = new Elemento("#text", doc); e.textContent = String(s); return e; },
    getElementById: function () { return null; }, querySelector: function () { return null; } };
  doc.head = new Elemento("head", doc); doc.body = new Elemento("body", doc); doc.activeElement = doc.body;
  return doc;
}
function todos(no, out) {
  out = out || [];
  (no.children || []).forEach(function (f) { out.push(f); todos(f, out); });
  return out;
}
function tags(no, tag) { return todos(no).filter(function (x) { return x.tagName === String(tag).toUpperCase(); }); }
function classe(no, nome) { return todos(no).filter(function (x) { return (" " + x.className + " ").indexOf(" " + nome + " ") >= 0; }); }
function texto(no) {
  return String(no.textContent || "") + (no.children || []).map(texto).join(" ") + " " + String(no._html || "");
}
function botaoPorTexto(no, trecho) {
  return tags(no, "button").filter(function (b) { return texto(b).replace(/\s+/g, " ").trim().indexOf(trecho) >= 0; })[0] || null;
}
function botoesPorTexto(no, trecho) {
  return tags(no, "button").filter(function (b) { return texto(b).replace(/\s+/g, " ").trim().indexOf(trecho) >= 0; });
}

module.exports = { Elemento: Elemento, criarDocumento: criarDocumento, todos: todos, tags: tags, classe: classe,
  texto: texto, botaoPorTexto: botaoPorTexto, botoesPorTexto: botoesPorTexto };
