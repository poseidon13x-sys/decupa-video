/* midia.jsx — resolução única de caminhos para o Premiere (ExtendScript ES3).
   Quem confere a existência é o mesmo lado que importa. O painel só recebe a
   decisão e o caminho final realmente comparado. */

function _midiaJson(o) {
  if (o === null || o === undefined) { return "null"; }
  if (typeof o === "number" || typeof o === "boolean") { return String(o); }
  if (typeof o === "string") {
    return '"' + o.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
      .replace(/[\n\r\t]/g, " ") + '"';
  }
  if (o instanceof Array || Object.prototype.toString.call(o) === "[object Array]") {
    var a = []; for (var i = 0; i < o.length; i++) { a.push(_midiaJson(o[i])); }
    return "[" + a.join(",") + "]";
  }
  var p = [];
  for (var k in o) {
    if (o.hasOwnProperty(k) && k !== "item") { p.push('"' + k + '":' + _midiaJson(o[k])); }
  }
  return "{" + p.join(",") + "}";
}

function _midiaParse(s) {
  try { return eval("(" + String(s || "") + ")"); } catch (e) { return null; }
}

function _midiaCaminho(p) {
  var s = String(p == null ? "" : p).replace(/^\s+|\s+$/g, "");
  if ((s.charAt(0) === '"' && s.charAt(s.length - 1) === '"') ||
      (s.charAt(0) === "'" && s.charAt(s.length - 1) === "'")) {
    s = s.slice(1, -1);
  }
  s = s.replace(/^file:\/\/\/?/i, "");
  try { s = decodeURI(s); } catch (eDec) {}
  s = s.replace(/^\\\\\?\\UNC\\/i, "//").replace(/^\\\\\?\\/, "");
  s = s.replace(/\\/g, "/");
  if (s.indexOf("//") === 0) { s = "//" + s.slice(2).replace(/\/+/g, "/"); }
  else { s = s.replace(/\/+/g, "/"); }
  if (/^[a-z]:\//i.test(s)) { s = s.charAt(0).toUpperCase() + s.slice(1); }
  return s;
}

function _midiaCanon(p) { return _midiaCaminho(p).toLowerCase(); }
function _midiaBase(p) {
  var s = _midiaCanon(p), partes = s.split("/");
  return partes.length ? partes[partes.length - 1] : "";
}

/* Índice por caminho e por nome de arquivo. `baseContagem` conta CAMINHOS
   distintos por nome (um master e os seus subclipes compartilham o caminho e
   contam UMA vez — antes cada subclipe quebrava a unicidade do nome e o mesmo
   bruto era importado de novo em duplicata); `baseLista[b]` guarda um item por
   caminho distinto, para a identidade por tamanho decidir entre eles. */
function _midiaIndexar() {
  var indice = { full: {}, base: {}, baseContagem: {}, baseLista: {} };
  function andar(item) {
    try {
      var real = "";
      if (item && item.getMediaPath) {
        try { real = _midiaCaminho(item.getMediaPath() || ""); } catch (ePath) {}
      }
      if (real) {
        var c = _midiaCanon(real), b = _midiaBase(real);
        if (!indice.full[c]) {
          indice.full[c] = item;
          indice.baseContagem[b] = (indice.baseContagem[b] || 0) + 1;
          if (!indice.baseLista[b]) { indice.baseLista[b] = []; }
          indice.baseLista[b].push({ canon: c, caminho: real, item: item });
        }
        if (!indice.base[b]) { indice.base[b] = item; }
      }
      for (var i = 0; i < item.children.numItems; i++) { andar(item.children[i]); }
    } catch (e) {}
  }
  try { andar(app.project.rootItem); } catch (eRoot) {}
  return indice;
}

function _midiaTamanho(path) {
  try { var f = new File(path); return f.exists ? Number(f.length) : -1; } catch (e) { return -1; }
}
/* Identidade do bruto SEM importar (26/08): o caminho pedido não está no
   projeto, mas há item com o MESMO nome de arquivo e o MESMO tamanho em bytes
   (o backup copiado é o mesmo bruto) → é ele. Pedido offline: vale o único
   item com esse nome (comportamento de sempre, «projeto religado»). */
function _midiaEquivalente(pedido, indice) {
  var base = _midiaBase(pedido), lista = (indice && indice.baseLista && indice.baseLista[base]) || [];
  if (!lista.length) { return null; }
  var tamanho = _midiaTamanho(pedido), i, cand, tc, primeiroVivo = null;
  for (i = 0; i < lista.length; i++) {
    cand = lista[i];
    if (!_midiaExiste(cand.caminho)) { continue; }
    if (!primeiroVivo) { primeiroVivo = cand; }
    if (tamanho >= 0) {
      tc = _midiaTamanho(cand.caminho);
      if (tc >= 0 && tc === tamanho) { return { item: cand.item, motivo: "mesmo nome e tamanho" }; }
    }
  }
  if (tamanho < 0 && lista.length === 1 && primeiroVivo) {
    return { item: primeiroVivo.item, motivo: "pedido offline, único com esse nome" };
  }
  return null;
}

function _midiaPathItem(item) {
  try { return _midiaCaminho(item && item.getMediaPath ? item.getMediaPath() : ""); }
  catch (e) { return ""; }
}

function _midiaExiste(path) {
  try { return !!(path && (new File(path)).exists); } catch (e) { return false; }
}

function _midiaOutroDrive(path) {
  if (!/^[A-Z]:\//i.test(path)) { return ""; }
  var resto = path.slice(2), achados = [], letra;
  for (var i = 65; i <= 90; i++) {
    letra = String.fromCharCode(i) + ":" + resto;
    if (_midiaCanon(letra) !== _midiaCanon(path) && _midiaExiste(letra)) { achados.push(letra); }
  }
  return achados.length === 1 ? achados[0] : "";
}

function _midiaRegistrar(r) {
  try {
    $.global.VIBE_MIDIA_ULTIMO = r;
    $.writeln("[DECUPA.VIDEO MÍDIA] pedido: " + r.pedido + " | caminho final: " + r.final +
      " | existe: " + (r.existe ? "sim" : "não") + " | origem: " + r.origem);
  } catch (e) {}
  return r;
}

function _midiaResolverComIndice(path, indice) {
  var pedido = _midiaCaminho(path), canon = _midiaCanon(pedido), base = _midiaBase(pedido);
  indice = indice || _midiaIndexar();
  var item = indice.full[canon] || null, origemNome = "projeto religado";
  if (!item && base) {
    var eq = _midiaEquivalente(pedido, indice);
    if (eq && eq.item) { item = eq.item; origemNome = "projeto (" + eq.motivo + ")"; }
  }
  if (item) {
    var caminhoItem = _midiaPathItem(item) || pedido;
    // Um ProjectItem pode continuar cadastrado mesmo depois que o HD mudou.
    // Só vence a resolução quando o caminho que o próprio Premiere devolveu
    // também existe; caso contrário, seguimos para o arquivo real pedido.
    if (_midiaExiste(caminhoItem)) {
      return _midiaRegistrar({ pedido: pedido, "final": caminhoItem,
        existe: true, origem: indice.full[canon] ? "projeto" : origemNome, item: item });
    }
  }
  // `final` é FutureReservedWord no ES3: como nome de variável ou como chave sem
  // aspas num objeto literal, o ExtendScript recusa o ARQUIVO INTEIRO com
  // "EvalScript error." — e a ponte carrega este arquivo antes de takes.jsx, o
  // que derrubava abrir take no Source. A chave continua "final" (contrato com o
  // painel, que roda em Chromium e aceita r.final); só o literal precisa de aspas.
  var caminhoFinal = pedido;
  if (!_midiaExiste(caminhoFinal)) {
    var outro = _midiaOutroDrive(caminhoFinal);
    if (outro) { caminhoFinal = outro; }
  }
  return _midiaRegistrar({ pedido: pedido, "final": _midiaCaminho(caminhoFinal),
    existe: _midiaExiste(caminhoFinal),
    origem: _midiaExiste(caminhoFinal) ? "disco" : "não encontrado", item: null });
}

function midiaCriarSessao() { return { indice: _midiaIndexar() }; }

function midiaResolver(path, sessao) {
  return _midiaResolverComIndice(path, sessao && sessao.indice ?
    sessao.indice : _midiaIndexar());
}

function _midiaBinExistente(caminho) {
  var atual = app.project.rootItem, partes = String(caminho || "").split("/");
  for (var p = 0; p < partes.length; p++) {
    var nome = partes[p], achado = null;
    if (!nome) { continue; }
    try {
      for (var i = 0; i < atual.children.numItems; i++) {
        var child = atual.children[i];
        if (String(child.name) === nome && child.children) { achado = child; break; }
      }
    } catch (eFilhos) { return null; }
    if (!achado) { return null; }
    atual = achado;
  }
  return atual;
}

function _midiaBin(caminho) {
  var atual = app.project.rootItem, partes = String(caminho || "DECUPAGEM/IMPORTADOS").split("/");
  for (var p = 0; p < partes.length; p++) {
    var nome = partes[p], achado = null;
    if (!nome) { continue; }
    try {
      for (var i = 0; i < atual.children.numItems; i++) {
        if (String(atual.children[i].name) === nome) { achado = atual.children[i]; break; }
      }
    } catch (eFilhos) {}
    if (!achado) { try { achado = atual.createBin(nome); } catch (eBin) { achado = null; } }
    if (!achado) { return null; }
    atual = achado;
  }
  return atual;
}

function midiaAcharOuImportar(path, binCaminho, sessao, resolvido) {
  var r = resolvido || midiaResolver(path, sessao);
  if (r.item || !r.existe) { return r; }
  var alvo = _midiaBin(binCaminho);
  if (!alvo) { r.origem = "bin indisponível"; return _midiaRegistrar(r); }
  try { app.project.importFiles([r.final], true, alvo, false); }
  catch (eImport) { r.origem = "importação falhou"; return _midiaRegistrar(r); }
  var novoIndice = _midiaIndexar();
  if (sessao) { sessao.indice = novoIndice; }
  var relido = _midiaResolverComIndice(r.final, novoIndice);
  if (!relido.item) { relido.existe = false; relido.origem = "importado, mas não confirmado"; }
  return _midiaRegistrar(relido);
}

function midiaConferirCaminhos(jsonStr) {
  var paths = _midiaParse(jsonStr);
  if (!(paths instanceof Array) && Object.prototype.toString.call(paths) !== "[object Array]") {
    return "ERRO lista de caminhos inválida";
  }
  var indice = _midiaIndexar(), itens = [];
  for (var i = 0; i < paths.length; i++) {
    itens.push(_midiaResolverComIndice(paths[i], indice));
  }
  return "OK " + _midiaJson({ itens: itens });
}

function midiaPrepararCaminhos(jsonStr) {
  var paths = _midiaParse(jsonStr);
  if (!(paths instanceof Array) && Object.prototype.toString.call(paths) !== "[object Array]") {
    return "ERRO lista de caminhos inválida";
  }
  var tinhaDecupagem = !!_midiaBinExistente("DECUPAGEM");
  var tinhaImportados = !!_midiaBinExistente("DECUPAGEM/IMPORTADOS");
  var importados = 0, offline = [], itens = [], sessao = midiaCriarSessao();
  for (var i = 0; i < paths.length; i++) {
    var ja = midiaResolver(paths[i], sessao), r = ja.item ? ja :
      midiaAcharOuImportar(paths[i], "DECUPAGEM/IMPORTADOS", sessao, ja);
    if (!ja.item && r.item) { importados++; }
    if (!r.item) { offline.push(r.final || r.pedido); }
    itens.push(r);
  }
  return "OK " + _midiaJson({ importados: importados, restam: offline.length,
    offline: offline, itens: itens,
    binImportadosCriado: importados > 0 && !tinhaImportados,
    binDecupagemCriado: importados > 0 && !tinhaDecupagem });
}

try {
  $.global.midiaResolver = midiaResolver;
  $.global.midiaCriarSessao = midiaCriarSessao;
  $.global.midiaAcharOuImportar = midiaAcharOuImportar;
  $.global.midiaConferirCaminhos = midiaConferirCaminhos;
  $.global.midiaPrepararCaminhos = midiaPrepararCaminhos;
} catch (eGlobal) {}
